import { randomUUID } from "node:crypto";
import { eq, schema, sql, type Transaction } from "@spare-key/db";
import { caseEventCitySchema, type CaseEventWriter } from "@spare-key/integrations";
import {
  evaluate,
  executeStep,
  type CaseEvent,
  type Effect,
  type TicketPatch,
} from "@spare-key/playbook";
import { linkedCases, loadState, type CaseRow, type Site, type TicketRow } from "./case-state";
import { demoPlaybook } from "./demo-playbook";

const { approvals, cases, tickets, caseTickets, caseEvents } = schema;
type Analytics = Parameters<CaseEventWriter["enqueue"]>[0];
export type CaseChanges = { event: Analytics; stepId: string | undefined }[];
type EventKind = Analytics["event_type"];
type EventFields = {
  id?: string;
  ticket?: TicketRow | undefined;
  causedBy?: string;
  guestText?: string;
  stepId?: string;
};
type Change = {
  tx: Transaction;
  site: Site;
  row: CaseRow;
  actorId: string | null;
  at: Date;
  output: CaseChanges;
};

export function startChange(
  tx: Transaction,
  site: Site,
  row: CaseRow,
  actorId: string | null,
  at: Date,
  output: CaseChanges,
): Change {
  return { tx, site, row, actorId, at, output };
}

export async function append(
  change: Change,
  kind: EventKind,
  because: string,
  fields: EventFields = {},
) {
  const { tx, row, site, at, actorId, output } = change;
  const id = fields.id ?? randomUUID();
  if (output.length === 0) {
    // Allocate stream cursors in commit order across all buildings.
    await tx.execute(sql`select pg_advisory_xact_lock(117381329, 13)`);
  }
  await tx.insert(caseEvents).values({
    id,
    caseId: row.id,
    ticketId: fields.ticket?.id,
    causedBy: fields.causedBy,
    because,
    kind,
    occurredAt: at,
    guestText: fields.guestText,
    stepId: fields.stepId,
    actorId,
    seed: row.seed,
  });
  const city = caseEventCitySchema.safeParse(site.building.city);
  const event: Analytics = {
    event_id: id,
    case_id: row.id,
    building_id: site.building.id,
    ticket_id: fields.ticket?.id ?? null,
    city: city.success ? city.data : null,
    scope: fields.ticket?.scope ?? null,
    event_type: kind,
    occurred_at: at.toISOString(),
  };
  output.push({ event, stepId: fields.stepId });
  return id;
}

async function link(change: Change, ticket: TicketRow, because: string, causedBy: string) {
  await change.tx.insert(caseTickets).values({
    caseId: change.row.id,
    ticketId: ticket.id,
    linkedAt: change.at,
    seed: change.row.seed,
  });
  await append(change, "ticket_linked", because, { ticket, causedBy });
}

async function createTicket(
  change: Change,
  data: Pick<
    typeof tickets.$inferInsert,
    "ownerTeam" | "scope" | "title" | "ackDueAt" | "resolveDueAt" | "dueAt" | "priority"
  >,
  because: string,
  causedBy: string,
) {
  const [ticket] = await change.tx
    .insert(tickets)
    .values({
      ...data,
      buildingId: change.site.building.id,
      openedAt: change.at,
      waitingOn: "operations",
      seed: change.row.seed,
    })
    .returning();
  if (!ticket) throw new Error("Ticket insert returned no row");
  await link(change, ticket, because, causedBy);
  return ticket;
}

async function applyPatch(change: Change, patch: TicketPatch, because: string, causedBy: string) {
  const ackMinutes = demoPlaybook(
    change.row.caseType,
    change.row.playbookVersion,
  )?.escalate.flatMap(({ when }) => (when.name === "no_ack" ? [when.minutes] : []));
  const firstAckCheck = ackMinutes?.length
    ? change.at.getTime() + Math.min(...ackMinutes) * 60_000
    : undefined;
  if (patch.kind === "create") {
    return createTicket(
      change,
      {
        title: patch.template,
        ownerTeam: patch.team,
        scope: patch.scope,
        ackDueAt: new Date(Math.min(patch.ackDueAt, firstAckCheck ?? patch.ackDueAt)),
        resolveDueAt: new Date(patch.resolveDueAt),
        dueAt: new Date(patch.dueAt),
      },
      because,
      causedBy,
    );
  }
  const updates =
    patch.kind === "status"
      ? ((patch.status === "open"
          ? {
              status: patch.status,
              waitingOn: "operations",
              assigneeId: null,
              acknowledgedAt: null,
              ...(firstAckCheck !== undefined && {
                ackDueAt: new Date(firstAckCheck),
              }),
            }
          : { status: patch.status, waitingOn: "guest" }) satisfies Partial<
          typeof tickets.$inferInsert
        >)
      : { dueAt: new Date(patch.dueAt), scope: patch.kind === "widen" ? patch.scope : undefined };
  const [ticket] = await change.tx
    .update(tickets)
    .set(updates)
    .where(eq(tickets.id, patch.ticketId))
    .returning();
  if (!ticket) throw new Error("Engine referenced a missing ticket");
  if (patch.kind === "link" || patch.kind === "widen")
    await link(change, ticket, because, causedBy);
  if (patch.kind === "widen") {
    await append(change, "scope_widened", because, { ticket, causedBy });
    for (const { row } of await linkedCases(change.tx, ticket.id)) {
      if (row.id === change.row.id || row.status !== "open") continue;
      await append({ ...change, row }, "guest_updated", because, {
        ticket,
        causedBy,
        guestText: "We linked your report to a known issue in your building.",
      });
    }
  }
  if (patch.kind === "deadline" || (patch.kind === "status" && patch.status === "open")) {
    await append(change, "ticket_updated", because, { ticket, causedBy });
  }
  return ticket;
}

async function queueWork(
  change: Change,
  effect: Extract<Effect, { kind: "handover" | "page" | "action" }>,
) {
  const data =
    effect.kind === "action"
      ? ({
          title: "Arrange temporary heater",
          ownerTeam: "guest_support",
          priority: "normal",
        } satisfies Partial<TicketRow>)
      : ({
          title: effect.kind === "page" ? "Emergency report" : "Needs staff triage",
          ownerTeam: effect.team,
          priority: effect.kind === "page" ? "emergency" : (effect.priority ?? "normal"),
        } satisfies Partial<TicketRow>);
  const deadline = effect.kind === "page" ? change.at : new Date(change.at.getTime() + 30 * 60_000);
  const ticket = await createTicket(
    change,
    {
      ...data,
      scope: "reservation",
      ackDueAt: deadline,
      resolveDueAt: deadline,
      dueAt: deadline,
    },
    effect.because,
    effect.causedByEventId,
  );
  const kind =
    effect.kind === "page"
      ? "safety_paged"
      : effect.kind === "action"
        ? "action_queued"
        : "staff_handover";
  await append(change, kind, effect.because, { ticket, causedBy: effect.causedByEventId });
  return ticket;
}

async function applyEffects(change: Change, effects: Effect[], initial?: TicketRow) {
  let ticket = initial;
  for (const effect of effects) {
    const { because, causedByEventId: causedBy } = effect;
    switch (effect.kind) {
      case "ticket_patch":
        if (
          effect.patch.kind === "status" &&
          effect.patch.status === "open" &&
          ticket?.status !== "done"
        )
          break;
        ticket = await applyPatch(change, effect.patch, because, causedBy);
        break;
      case "guest_message":
        await append(change, "guest_updated", because, {
          ticket,
          causedBy,
          guestText: effect.text,
        });
        break;
      case "case_status":
        await change.tx
          .update(cases)
          .set({ status: effect.status })
          .where(eq(cases.id, change.row.id));
        await append(
          change,
          effect.status === "confirmed"
            ? "case_resolved"
            : effect.status === "open"
              ? "case_reopened"
              : "confirmation_requested",
          because,
          { ticket, causedBy },
        );
        break;
      case "scope_approval":
      case "action_approval": {
        const target =
          effect.kind === "scope_approval"
            ? await change.tx.query.tickets.findFirst({ where: eq(tickets.id, effect.ticketId) })
            : ticket;
        const eventId = await append(change, "approval_requested", because, {
          ticket: target,
          causedBy,
        });
        await change.tx.insert(approvals).values({
          caseId: change.row.id,
          kind: effect.kind === "scope_approval" ? "scope" : "action",
          ticketId: target?.id,
          unitIds: effect.kind === "scope_approval" ? effect.unitIds : null,
          stepId: effect.kind === "action_approval" ? effect.stepId : null,
          eventId,
          seed: change.row.seed,
        });
        break;
      }
      case "action":
        if (effect.tool !== "offer_heater") throw new Error("Unsupported demo action");
        ticket = await queueWork(change, effect);
        await append(change, "guest_updated", because, {
          ticket,
          causedBy,
          guestText: "Our guest support team will follow up about a temporary heater.",
        });
        break;
      case "page":
      case "handover":
        ticket = await queueWork(change, effect);
        break;
      case "escalation":
        if (!ticket) throw new Error("Escalation requires a ticket");
        await change.tx
          .update(tickets)
          .set({ ownerTeam: effect.team, waitingOn: "operations" })
          .where(eq(tickets.id, ticket.id));
        await append(change, "ticket_escalated", because, {
          ticket,
          causedBy,
          stepId: effect.ruleId,
        });
        break;
      case "ask":
      case "self_help":
      case "lookup":
        throw new Error("Unsupported step in a live demo playbook");
      default: {
        const exhaustive: never = effect;
        return exhaustive;
      }
    }
  }
  return ticket;
}

export async function applyTurn(change: Change, event: CaseEvent, ticket?: TicketRow) {
  const { tx, row, site } = change;
  const playbook = demoPlaybook(row.caseType, row.playbookVersion);
  if (!playbook) throw new Error("Case references an unavailable playbook version");
  const state = await loadState(tx, row, site, playbook, ticket);
  const turn = { event, playbook, state };
  const evaluation = evaluate(turn);
  const [stepId] = evaluation.allowedStepIds;
  if (!stepId) return applyEffects(change, evaluation.effects, ticket);
  const execution = executeStep(turn, { stepId });
  if (execution.kind !== "applied") throw new Error("Engine rejected its allowed step");
  const updated = await applyEffects(change, execution.effects, ticket);
  await append(change, "playbook_step_completed", `Playbook step ${stepId} was selected.`, {
    ticket: updated,
    causedBy: event.id,
    stepId,
  });
  return updated;
}

export function deliver(output: CaseChanges, writer: CaseEventWriter | undefined) {
  if (!writer) return;
  for (const { event } of output) {
    try {
      writer.enqueue(event);
    } catch {
      console.info(
        JSON.stringify({ event: "clickhouse.drop", status: "error", event_id: event.event_id }),
      );
    }
  }
}
