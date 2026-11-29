import { and, asc, desc, eq, inArray, ne, or, schema, type Transaction } from "@spare-key/db";
import { caseStateSchema, type CaseState, type Playbook } from "@spare-key/playbook";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";

const { buildings, units, reservations, cases, tickets, caseTickets, caseEvents, approvals } =
  schema;

export type Site = Awaited<ReturnType<typeof reservationSite>>;
export type CaseRow = typeof cases.$inferSelect;
export type TicketRow = typeof tickets.$inferSelect;

export async function reservationSite(tx: Transaction, reservationId: string) {
  const [site] = await tx
    .select({
      reservation: { id: reservations.id, seed: reservations.seed },
      unit: units,
      building: buildings,
    })
    .from(reservations)
    .innerJoin(units, eq(units.id, reservations.unitId))
    .innerJoin(buildings, eq(buildings.id, units.buildingId))
    .where(eq(reservations.id, reservationId));
  if (!site) throw new HTTPException(404);
  return site;
}

export async function lockBuilding(tx: Transaction, id: string) {
  await tx.select({ id: buildings.id }).from(buildings).where(eq(buildings.id, id)).for("update");
}

export async function ownCase(tx: Transaction, caseId: string, reservationId: string) {
  const row = await tx.query.cases.findFirst({ where: eq(cases.id, caseId) });
  if (!row || row.reservationId !== reservationId) throw new HTTPException(403);
  return row;
}

export async function guestProjection(tx: Transaction, row: CaseRow) {
  const updates = await tx
    .select({ text: caseEvents.guestText, at: caseEvents.occurredAt })
    .from(caseEvents)
    .where(and(eq(caseEvents.caseId, row.id), ne(caseEvents.guestText, "")))
    .orderBy(asc(caseEvents.sequence));
  return { id: row.id, status: row.status, seed: row.seed, updates };
}

export function engineTicket(row: TicketRow) {
  return {
    id: row.id,
    team: row.ownerTeam,
    scope: row.scope,
    status: row.status,
    openedAt: row.openedAt.getTime(),
    acknowledgedAt: row.acknowledgedAt?.getTime(),
    ackDueAt: row.ackDueAt.getTime(),
    resolveDueAt: row.resolveDueAt.getTime(),
    dueAt: row.dueAt.getTime(),
  };
}

export async function linkedCases(tx: Transaction, ticketId: string) {
  return tx
    .select({ row: cases })
    .from(caseTickets)
    .innerJoin(cases, eq(cases.id, caseTickets.caseId))
    .where(eq(caseTickets.ticketId, ticketId))
    .orderBy(asc(caseTickets.linkedAt), asc(cases.id));
}

export async function linkedTicket(tx: Transaction, caseId: string) {
  const [link] = await tx
    .select({ ticket: tickets })
    .from(caseTickets)
    .innerJoin(tickets, eq(tickets.id, caseTickets.ticketId))
    .where(eq(caseTickets.caseId, caseId))
    .orderBy(asc(caseTickets.linkedAt), asc(tickets.id))
    .limit(1);
  return link?.ticket;
}

export async function loadState(
  tx: Transaction,
  row: CaseRow,
  site: Site,
  playbook: Playbook,
  ticket?: TicketRow,
): Promise<CaseState> {
  const pending = await tx.query.approvals.findFirst({
    where: and(eq(approvals.caseId, row.id), eq(approvals.status, "pending")),
  });
  const relatedReports =
    ticket || !row.caseType
      ? []
      : await tx
          .select({
            caseId: cases.id,
            caseType: cases.caseType,
            unitId: units.id,
            reportedAt: cases.reportedAt,
            ticket: tickets,
          })
          .from(tickets)
          .innerJoin(caseTickets, eq(tickets.id, caseTickets.ticketId))
          .innerJoin(cases, eq(cases.id, caseTickets.caseId))
          .innerJoin(reservations, eq(reservations.id, cases.reservationId))
          .innerJoin(units, eq(units.id, reservations.unitId))
          .where(
            and(
              eq(tickets.buildingId, site.building.id),
              or(
                eq(units.id, site.unit.id),
                site.unit.riserId ? eq(units.riserId, site.unit.riserId) : undefined,
              ),
              eq(units.buildingId, site.building.id),
              ne(tickets.scope, "reservation"),
              eq(cases.caseType, row.caseType),
              eq(cases.status, "open"),
              inArray(tickets.status, ["open", "assigned", "blocked"]),
            ),
          );
  const ticketState = ticket && (await loadTicketState(tx, ticket, playbook));
  return caseStateSchema.parse({
    id: row.id,
    reservationId: row.reservationId,
    unitId: site.unit.id,
    buildingId: site.building.id,
    reportedAt: row.reportedAt.getTime(),
    caseType: row.caseType ?? undefined,
    status: row.status,
    verifiedIdentity: false,
    guestFacts: {},
    escalatedRuleIds: ticketState?.escalatedRuleIds ?? [],
    pendingScopeTicketId: pending?.kind === "scope" ? pending.ticketId : undefined,
    pending: pending?.kind === "action" ? { kind: "approval", stepId: pending.stepId } : undefined,
    ticket: ticketState?.ticket,
    relatedReports: relatedReports.map((report) => ({
      ...report,
      buildingId: site.building.id,
      reportedAt: report.reportedAt.getTime(),
      ticket: engineTicket(report.ticket),
    })),
  });
}

async function loadTicketState(tx: Transaction, ticket: TicketRow, playbook: Playbook) {
  const updates = tx
    .select({ causedBy: caseEvents.causedBy })
    .from(caseEvents)
    .where(and(eq(caseEvents.ticketId, ticket.id), eq(caseEvents.kind, "ticket_updated")));
  // A second guest can reject a repair after the shared ticket was already reopened.
  const reopened = await tx.query.caseEvents.findFirst({
    columns: { occurredAt: true, sequence: true },
    where: and(
      eq(caseEvents.ticketId, ticket.id),
      eq(caseEvents.kind, "case_reopened"),
      inArray(caseEvents.causedBy, updates),
    ),
    orderBy: desc(caseEvents.sequence),
  });
  const acknowledgmentRules = new Set(
    playbook.escalate.filter(({ when }) => when.name === "no_ack").map(({ id }) => id),
  );
  const escalations = await tx
    .select({ id: caseEvents.stepId, sequence: caseEvents.sequence })
    .from(caseEvents)
    .where(and(eq(caseEvents.ticketId, ticket.id), eq(caseEvents.kind, "ticket_escalated")));
  return {
    ticket: { ...engineTicket(ticket), ackStartedAt: reopened?.occurredAt.getTime() },
    escalatedRuleIds: escalations.flatMap(({ id, sequence }) => {
      if (id === null || (reopened && sequence < reopened.sequence && acknowledgmentRules.has(id)))
        return [];
      return [id];
    }),
  };
}

export const caseId = z.uuid();
export async function lockTicket(tx: Transaction, id: string) {
  const initial = await tx.query.tickets.findFirst({ where: eq(tickets.id, id) });
  if (!initial) throw new HTTPException(404);
  await lockBuilding(tx, initial.buildingId);
  const ticket = await tx.query.tickets.findFirst({ where: eq(tickets.id, id) });
  if (!ticket) throw new HTTPException(404);
  return ticket;
}
