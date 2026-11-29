import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  schema,
  type Database,
  type Transaction,
} from "@spare-key/db";
import type { CaseEventWriter } from "@spare-key/integrations";
import { caseEventSchema } from "@spare-key/playbook";
import type { GuestAccess } from "./app";
import { append, applyTurn, deliver, startChange, type CaseChanges } from "./case-actions";
import {
  caseId,
  guestProjection,
  linkedCases,
  linkedTicket,
  lockBuilding,
  lockTicket,
  ownCase,
  reservationSite,
} from "./case-state";
import { selectPlaybook } from "./demo-playbook";
import { resolveGuest } from "./reservations";
import { staffTransaction, type StaffSession } from "./staff";

const { approvals, cases, caseEvents, caseTickets, reservations, tickets, units } = schema;
export type RouteEnv = {
  Variables: {
    userId: string;
    errorName: string;
    caseId: string;
    ticketId: string;
    playbookStep: string;
    vital: { metric: string; value: number; page: string; release: string };
    // Replaces the default event name of the request's canonical log line.
    securityEvent: "keybox.released" | "auth.mfa_failed";
  };
};
type Config = {
  db: Database;
  guest: GuestAccess;
  writer: CaseEventWriter | undefined;
  cookie: string;
  // Accepts a current TOTP code once per time step across all sessions and records misses.
  freshTotp: (tx: Transaction, session: StaffSession, code: string) => Promise<boolean>;
};

const report = z.strictObject({
  message: z.string().trim().min(1).max(3500),
  requestId: z.uuid().optional(),
});
const confirmation = z.strictObject({ fixed: z.boolean() });
const decision = z.strictObject({ decision: z.enum(["approve", "decline"]) });
const reportWork = z.strictObject({ status: z.enum(["done", "blocked"]) });
const keyBoxRelease = z.strictObject({ unitId: z.uuid(), code: z.string().regex(/^\d{6}$/) });
const keyBoxSeconds = 60;

async function read<T extends z.ZodType>(c: Context, validator: T) {
  return validator.parse(await c.req.json().catch(() => null));
}

const snapshotOptions = { isolationLevel: "repeatable read", accessMode: "read only" } as const;

async function board(tx: Transaction) {
  const jobs = await tx.select().from(tickets).orderBy(desc(tickets.openedAt), desc(tickets.id));
  const links = await tx
    .select({
      caseId: cases.id,
      ticketId: caseTickets.ticketId,
      unitId: units.id,
      unitLabel: units.label,
      message: cases.message,
      status: cases.status,
    })
    .from(caseTickets)
    .innerJoin(cases, eq(cases.id, caseTickets.caseId))
    .innerJoin(reservations, eq(reservations.id, cases.reservationId))
    .innerJoin(units, eq(units.id, reservations.unitId));
  const latest = await tx
    .selectDistinctOn([caseEvents.ticketId], {
      ticketId: caseEvents.ticketId,
      because: caseEvents.because,
    })
    .from(caseEvents)
    .where(
      inArray(caseEvents.kind, [
        "ticket_linked",
        "scope_widened",
        "ticket_updated",
        "ticket_escalated",
        "safety_paged",
        "staff_handover",
        "action_queued",
      ]),
    )
    .orderBy(caseEvents.ticketId, desc(caseEvents.sequence));
  const pending = await tx
    .select({ approval: approvals, because: caseEvents.because, message: cases.message })
    .from(approvals)
    .innerJoin(caseEvents, eq(caseEvents.id, approvals.eventId))
    .innerJoin(cases, eq(cases.id, approvals.caseId))
    .where(eq(approvals.status, "pending"))
    .orderBy(asc(caseEvents.sequence));
  const linksByTicket = Map.groupBy(links, (link) => link.ticketId);
  const reasonByTicket = new Map(latest.map((event) => [event.ticketId, event.because]));
  const cards = jobs.map((ticket) => ({
    ...ticket,
    cases: linksByTicket.get(ticket.id) ?? [],
    because: reasonByTicket.get(ticket.id),
  }));
  return {
    groups: {
      operations: cards.filter(({ waitingOn }) => waitingOn === "operations"),
      technician: cards.filter(({ waitingOn }) => waitingOn === "technician"),
      guest: cards.filter(({ waitingOn }) => waitingOn === "guest"),
      closed: cards.filter(({ waitingOn }) => waitingOn === "closed"),
    },
    approvals: pending.map(({ approval, because, message }) => ({ ...approval, because, message })),
  };
}

async function finishIfConfirmed(tx: Transaction, id: string) {
  const links = await linkedCases(tx, id);
  if (!links.every(({ row }) => row.status === "confirmed")) return undefined;
  const [closed] = await tx
    .update(tickets)
    .set({ waitingOn: "closed" })
    .where(eq(tickets.id, id))
    .returning();
  return closed;
}

export function caseRoutes({ db, guest, writer, cookie, freshTotp }: Config) {
  const app = new Hono<RouteEnv>();
  const staff = <T>(
    c: Context<RouteEnv>,
    work: (tx: Transaction, session: StaffSession) => Promise<T>,
  ) =>
    staffTransaction(db, getCookie(c, cookie) ?? "", (tx, session) => {
      c.set("userId", session.userId);
      if (session.state !== "full") throw new HTTPException(403);
      return work(tx, session);
    });

  function committed(c: Context<RouteEnv>, output: CaseChanges) {
    deliver(output, writer);
    const last = output.at(-1)?.event;
    if (last) c.set("caseId", last.case_id);
    const ticket = output.findLast(({ event }) => event.ticket_id !== null)?.event.ticket_id;
    const step = output.findLast(({ stepId }) => stepId !== undefined)?.stepId;
    if (step) c.set("playbookStep", step);
    if (ticket) c.set("ticketId", ticket);
  }

  app.post("/guest/cases", async (c) => {
    const { reservation } = await resolveGuest(c, guest);
    const { message, requestId = randomUUID() } = await read(c, report);
    const output: CaseChanges = [];
    const result = await db.transaction(async (tx) => {
      const site = await reservationSite(tx, reservation.reservationId);
      await lockBuilding(tx, site.building.id);
      const prior = await tx.query.cases.findFirst({
        where: and(eq(cases.reservationId, site.reservation.id), eq(cases.requestId, requestId)),
      });
      if (prior) {
        if (prior.message !== message) throw new HTTPException(409);
        return { projection: await guestProjection(tx, prior), status: 200 } as const;
      }
      const playbook = selectPlaybook(message, site.reservation.seed);
      const at = new Date();
      const [row] = await tx
        .insert(cases)
        .values({
          reservationId: site.reservation.id,
          requestId,
          caseType: playbook.caseType,
          playbookVersion: playbook.version,
          message,
          reportedAt: at,
          seed: site.reservation.seed,
        })
        .returning();
      if (!row) throw new Error("Case insert returned no row");
      const change = startChange(tx, site, row, null, at, output);
      const id = await append(change, "case_opened", "A guest submitted a report.");
      await applyTurn(
        change,
        caseEventSchema.parse({ id, kind: "reported", at: at.getTime(), message }),
      );
      return { projection: await guestProjection(tx, row), status: 201 } as const;
    });
    committed(c, output);
    c.set("caseId", result.projection.id);
    return c.json(result.projection, result.status);
  });

  app.get("/guest/cases/:id", async (c) => {
    const { reservation } = await resolveGuest(c, guest);
    const id = caseId.parse(c.req.param("id"));
    const projection = await db.transaction(
      async (tx) => guestProjection(tx, await ownCase(tx, id, reservation.reservationId)),
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
    c.set("caseId", id);
    return c.json(projection);
  });

  app.post("/guest/cases/:id/confirmation", async (c) => {
    const { reservation } = await resolveGuest(c, guest);
    const id = caseId.parse(c.req.param("id"));
    const { fixed } = await read(c, confirmation);
    const output: CaseChanges = [];
    const result = await db.transaction(async (tx) => {
      const site = await reservationSite(tx, reservation.reservationId);
      await lockBuilding(tx, site.building.id);
      const row = await ownCase(tx, id, reservation.reservationId);
      const ticket = await linkedTicket(tx, id);
      if (!ticket || row.status !== "awaiting_confirmation") throw new HTTPException(409);
      const at = new Date();
      const change = startChange(tx, site, row, null, at, output);
      const eventId = await append(
        change,
        "confirmation_received",
        fixed ? "The guest said the issue is fixed." : "The guest said the issue still persists.",
        { ticket },
      );
      await applyTurn(
        change,
        { id: eventId, kind: "guest_confirmation", at: at.getTime(), fixed },
        ticket,
      );
      const closed = fixed ? await finishIfConfirmed(tx, ticket.id) : undefined;
      if (closed) {
        await append(change, "ticket_updated", "All linked cases are confirmed.", {
          ticket: closed,
          causedBy: eventId,
        });
      }
      return guestProjection(tx, await ownCase(tx, id, reservation.reservationId));
    });
    committed(c, output);
    return c.json(result);
  });

  app.get("/ops/board", async (c) => {
    await staff(c, async () => undefined);
    return c.json(await db.transaction(board, snapshotOptions));
  });

  // Staff who can take work: assignment requires an account with an active second factor. Only IDs
  // and display names leave the server.
  app.get("/ops/staff", async (c) => {
    const people = await staff(c, (tx) =>
      tx
        .select({ id: schema.user.id, name: schema.user.name })
        .from(schema.user)
        .where(eq(schema.user.twoFactorEnabled, true))
        .orderBy(asc(schema.user.name), asc(schema.user.id)),
    );
    return c.json({ staff: people });
  });

  app.post("/ops/approvals/:id/decision", async (c) => {
    const id = caseId.parse(c.req.param("id"));
    const input = await read(c, decision);
    const output: CaseChanges = [];
    const result = await staff(c, async (tx, session) => {
      const [initial] = await tx
        .select({ case: cases })
        .from(approvals)
        .innerJoin(cases, eq(cases.id, approvals.caseId))
        .where(eq(approvals.id, id));
      if (!initial) throw new HTTPException(404);
      const site = await reservationSite(tx, initial.case.reservationId);
      await lockBuilding(tx, site.building.id);
      const approval = await tx.query.approvals.findFirst({ where: eq(approvals.id, id) });
      if (!approval || approval.status !== "pending") throw new HTTPException(409);
      const at = new Date();
      const change = startChange(tx, site, initial.case, session.userId, at, output);
      const target = approval.ticketId
        ? await tx.query.tickets.findFirst({ where: eq(tickets.id, approval.ticketId) })
        : undefined;
      const approved = input.decision === "approve";
      const eventId = await append(
        change,
        "approval_decided",
        approved ? "An operator approved the proposal." : "An operator declined the proposal.",
        { ticket: target, causedBy: approval.eventId },
      );
      const act =
        approval.kind === "scope"
          ? { kind: "scope_decision", ticketId: approval.ticketId }
          : { kind: "action_decision", stepId: approval.stepId };
      const ticket = await applyTurn(
        change,
        caseEventSchema.parse({
          ...act,
          id: eventId,
          at: at.getTime(),
          decision: input.decision,
        }),
      );
      const status = !approved
        ? "declined"
        : approval.kind === "scope" && ticket?.id !== approval.ticketId
          ? "superseded"
          : "approved";
      await tx
        .update(approvals)
        .set({ status, decidedAt: at, decidedBy: session.userId })
        .where(eq(approvals.id, id));
      return { id, status };
    });
    committed(c, output);
    return c.json(result);
  });

  app.post("/ops/tickets/:id/assignment", async (c) => {
    const id = caseId.parse(c.req.param("id"));
    const { assigneeId } = await read(
      c,
      z.strictObject({ assigneeId: z.string().min(1).max(128) }),
    );
    const output: CaseChanges = [];
    const ticket = await staff(c, async (tx, session) => {
      const job = await lockTicket(tx, id);
      if (job.status === "done") throw new HTTPException(409);
      const assignee = await tx.query.user.findFirst({
        columns: { id: true },
        where: and(eq(schema.user.id, assigneeId), eq(schema.user.twoFactorEnabled, true)),
      });
      if (!assignee) throw new HTTPException(404);
      const at = new Date();
      const [updated] = await tx
        .update(tickets)
        .set({
          status: "assigned",
          waitingOn: "technician",
          assigneeId,
          acknowledgedAt: job.acknowledgedAt ?? at,
        })
        .where(eq(tickets.id, id))
        .returning();
      for (const { row } of await linkedCases(tx, id)) {
        if (row.status !== "open") continue;
        const site = await reservationSite(tx, row.reservationId);
        const change = startChange(tx, site, row, session.userId, at, output);
        const eventId = await append(
          change,
          "ticket_updated",
          "An operator assigned the work to a technician.",
          { ticket: updated },
        );
        await applyTurn(
          change,
          { id: eventId, at: at.getTime(), kind: "ticket_progress" },
          updated,
        );
      }
      return updated;
    });
    committed(c, output);
    return c.json(ticket);
  });

  app.post("/tech/tickets/:id/report", async (c) => {
    const id = caseId.parse(c.req.param("id"));
    const { status } = await read(c, reportWork);
    const output: CaseChanges = [];
    await staff(c, async (tx, session) => {
      let ticket = await lockTicket(tx, id);
      if (ticket.assigneeId !== session.userId) throw new HTTPException(403);
      if (ticket.status === status || ticket.status === "done") throw new HTTPException(409);
      const at = new Date();
      if (status === "blocked") {
        const [blocked] = await tx
          .update(tickets)
          .set({ status, waitingOn: "operations" })
          .where(eq(tickets.id, id))
          .returning();
        if (!blocked) throw new Error("Ticket update returned no row");
        ticket = blocked;
      }
      for (const { row } of await linkedCases(tx, id)) {
        if (row.status !== "open") continue;
        const site = await reservationSite(tx, row.reservationId);
        const change = startChange(tx, site, row, session.userId, at, output);
        const eventId = await append(
          change,
          "ticket_updated",
          status === "done"
            ? "The technician reported the work complete."
            : "The technician reported a blocker.",
          { ticket },
        );
        ticket =
          (await applyTurn(
            change,
            {
              id: eventId,
              at: at.getTime(),
              kind: status === "done" ? "technician_done" : "ticket_progress",
            },
            ticket,
          )) ?? ticket;
      }
    });
    committed(c, output);
    return c.json({ id, status });
  });

  app.post("/tech/tickets/:id/key-box", async (c) => {
    const id = caseId.parse(c.req.param("id"));
    const { unitId, code } = await read(c, keyBoxRelease);
    c.set("ticketId", id);
    const keyBoxCode = await staff(c, async (tx, session) => {
      // Locked like reassignment, so a technician who just lost the ticket cannot release.
      const ticket = await lockTicket(tx, id);
      if (ticket.assigneeId !== session.userId) throw new HTTPException(403);
      if (ticket.status === "done") throw new HTTPException(409);
      const [unit] = await tx
        .select({ id: reservations.unitId })
        .from(caseTickets)
        .innerJoin(cases, eq(cases.id, caseTickets.caseId))
        .innerJoin(reservations, eq(reservations.id, cases.reservationId))
        .where(and(eq(caseTickets.ticketId, id), eq(reservations.unitId, unitId)))
        .limit(1);
      if (!unit) throw new HTTPException(404);
      // Refuse a unit without a key box before the TOTP step is spent on it.
      const box = await guest.unitKeyBox(unit.id, tx);
      if (box === null) throw new HTTPException(404);
      // A miss is committed so the lockout counts it; a spent step is refused like a wrong code.
      return (await freshTotp(tx, session, code)) ? box : undefined;
    });
    if (keyBoxCode === undefined) {
      c.set("securityEvent", "auth.mfa_failed");
      return c.json({ error: "invalid_factor" }, 401);
    }
    c.set("securityEvent", "keybox.released");
    return c.json({ keyBoxCode, expiresInSeconds: keyBoxSeconds });
  });

  app.get("/ops/stream", async (c) => {
    await staff(c, async () => undefined);
    const initial = await db.transaction(async (tx) => {
      const [latest] = await tx
        .select({ sequence: caseEvents.sequence })
        .from(caseEvents)
        .orderBy(desc(caseEvents.sequence))
        .limit(1);
      return { cursor: latest?.sequence ?? 0, snapshot: await board(tx) };
    }, snapshotOptions);
    return streamSSE(c, async (stream) => {
      let cursor = initial.cursor;
      await stream.writeSSE({ event: "board", data: JSON.stringify(initial.snapshot) });
      const deadline = Date.now() + 60_000;
      while (!stream.aborted && Date.now() < deadline) {
        await stream.sleep(1000);
        if (stream.aborted) return;
        try {
          const changes = await staff(c, (tx) =>
            tx
              .select({
                sequence: caseEvents.sequence,
                kind: caseEvents.kind,
                caseId: caseEvents.caseId,
                ticketId: caseEvents.ticketId,
              })
              .from(caseEvents)
              .where(gt(caseEvents.sequence, cursor))
              .orderBy(asc(caseEvents.sequence))
              .limit(100),
          );
          if (changes.length === 0) await stream.write(": keepalive\n\n");
          for (const change of changes) {
            await stream.writeSSE({ event: change.kind, data: JSON.stringify(change) });
            cursor = change.sequence;
          }
        } catch (error) {
          if (error instanceof HTTPException && (error.status === 401 || error.status === 403))
            return;
          throw error;
        }
      }
    });
  });
  return app;
}
