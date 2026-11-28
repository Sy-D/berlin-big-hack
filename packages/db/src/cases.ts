import { sql } from "drizzle-orm";
import {
  bigserial,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const demo = () => text({ enum: ["demo"] });
const instant = () => timestamp({ withTimezone: true });
const id = () => uuid().defaultRandom().primaryKey();

export const buildings = pgTable("buildings", {
  id: id(),
  name: text().notNull(),
  city: text().notNull(),
  seed: demo(),
});

export const units = pgTable(
  "units",
  {
    id: id(),
    buildingId: uuid()
      .notNull()
      .references(() => buildings.id),
    label: text().notNull(),
    riserId: uuid(),
    uplinkId: uuid(),
    seed: demo(),
  },
  (t) => [unique().on(t.buildingId, t.label)],
);

export const reservations = pgTable("reservations", {
  id: id(),
  unitId: uuid()
    .notNull()
    .references(() => units.id),
  phone: text().notNull(),
  channel: text({ enum: ["sms", "whatsapp"] }).notNull(),
  guestTokenHash: text().unique().notNull(),
  guestTokenExpiresAt: instant().notNull(),
  seed: demo(),
});

export const cases = pgTable(
  "cases",
  {
    id: id(),
    reservationId: uuid()
      .notNull()
      .references(() => reservations.id),
    requestId: uuid().notNull(),
    caseType: text(),
    playbookVersion: integer(),
    message: text().notNull(),
    status: text({ enum: ["open", "awaiting_confirmation", "confirmed"] })
      .notNull()
      .default("open"),
    reportedAt: instant().notNull().defaultNow(),
    seed: demo(),
  },
  (t) => [unique().on(t.reservationId, t.requestId)],
);

export const tickets = pgTable(
  "tickets",
  {
    id: id(),
    buildingId: uuid()
      .notNull()
      .references(() => buildings.id),
    scope: text({ enum: ["reservation", "unit", "multi_unit"] }).notNull(),
    ownerTeam: text({
      enum: ["maintenance", "housekeeping", "guest_support", "operations", "ops_lead"],
    }).notNull(),
    waitingOn: text({ enum: ["operations", "technician", "guest", "closed"] }).notNull(),
    status: text({ enum: ["open", "assigned", "blocked", "done"] })
      .notNull()
      .default("open"),
    priority: text({ enum: ["normal", "urgent", "emergency"] })
      .notNull()
      .default("normal"),
    title: text().notNull(),
    assigneeId: text(),
    openedAt: instant().notNull(),
    acknowledgedAt: instant(),
    ackDueAt: instant().notNull(),
    resolveDueAt: instant().notNull(),
    dueAt: instant().notNull(),
    seed: demo(),
  },
  (t) => [index().on(t.buildingId)],
);

export const caseTickets = pgTable(
  "case_tickets",
  {
    caseId: uuid()
      .notNull()
      .references(() => cases.id),
    ticketId: uuid()
      .notNull()
      .references(() => tickets.id),
    linkedAt: instant().notNull().defaultNow(),
    seed: demo(),
  },
  (t) => [primaryKey({ columns: [t.caseId, t.ticketId] }), index().on(t.ticketId)],
);

export const caseEvents = pgTable(
  "case_events",
  {
    id: id(),
    sequence: bigserial({ mode: "number" }).notNull().unique(),
    caseId: uuid()
      .notNull()
      .references(() => cases.id),
    ticketId: uuid().references(() => tickets.id),
    kind: text().notNull(),
    causedBy: uuid().references((): import("drizzle-orm/pg-core").AnyPgColumn => caseEvents.id),
    because: text().notNull(),
    actorId: text(),
    occurredAt: instant().notNull(),
    guestText: text(),
    stepId: text(),
    seed: demo(),
  },
  (t) => [
    index().on(t.caseId, t.sequence),
    index().on(t.ticketId, t.sequence),
    check(
      "case_events_because",
      sql`length(trim(${t.because})) > 0 and ${t.because} !~ '[[:cntrl:]]'`,
    ),
  ],
);

export const approvals = pgTable(
  "approvals",
  {
    id: id(),
    caseId: uuid()
      .notNull()
      .references(() => cases.id),
    ticketId: uuid().references(() => tickets.id),
    eventId: uuid()
      .notNull()
      .references(() => caseEvents.id),
    kind: text({ enum: ["scope", "action"] }).notNull(),
    unitIds: uuid().array(),
    stepId: text(),
    status: text({ enum: ["pending", "approved", "declined", "superseded"] })
      .notNull()
      .default("pending"),
    decidedBy: text(),
    decidedAt: instant(),
    seed: demo(),
  },
  (t) => [
    uniqueIndex("one_pending_approval_per_case")
      .on(t.caseId)
      .where(sql`${t.status} = 'pending'`),
    check(
      "approval_target",
      sql`
    (${t.kind} = 'scope' and ${t.ticketId} is not null and ${t.unitIds} is not null and ${t.stepId} is null)
    or (${t.kind} = 'action' and ${t.stepId} is not null and ${t.unitIds} is null)
  `,
    ),
  ],
);
