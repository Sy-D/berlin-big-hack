import { z } from "zod";

export const idSchema = z.string().min(1).max(128);
export const ruleIdSchema = z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/);
export const caseTypeSchema = z
  .templateLiteral([z.string(), ".", z.string()])
  .refine(
    (value) => /^[a-z][a-z0-9_]{0,31}\.[a-z][a-z0-9_]{0,31}$/.test(value),
    "Use category.subtype",
  );
export const teamSchema = z.enum([
  "maintenance",
  "housekeeping",
  "guest_support",
  "operations",
  "ops_lead",
]);
export const scopeSchema = z.enum(["reservation", "unit", "multi_unit"]);
export const autonomySchema = z.enum(["auto", "approve"]);
export const toolSchema = z.enum(["release_door_code", "offer_credit", "offer_heater"]);
export const maxInstant = 8_640_000_000_000_000;
export const instantSchema = z.int().min(0).max(maxInstant);
export const minutesSchema = z
  .int()
  .min(1)
  .max(365 * 24 * 60);

const timeLabelSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const ticketSchema = z
  .strictObject({
    id: idSchema,
    team: teamSchema,
    scope: scopeSchema,
    status: z.enum([
      "open",
      "assigned",
      "acknowledged",
      "in_progress",
      "blocked",
      "done",
      "confirmed",
      "merged",
      "cancelled",
    ]),
    openedAt: instantSchema,
    ackStartedAt: instantSchema.optional(),
    acknowledgedAt: instantSchema.optional(),
    ackDueAt: instantSchema.optional(),
    resolveDueAt: instantSchema,
    dueAt: instantSchema.optional(),
  })
  .refine((ticket) => ticket.status !== "acknowledged" || ticket.acknowledgedAt !== undefined, {
    path: ["acknowledgedAt"],
    message: "Acknowledged tickets require an acknowledgment time",
  });

export const caseStateSchema = z.strictObject({
  id: idSchema,
  caseType: caseTypeSchema.optional(),
  buildingId: idSchema,
  unitId: idSchema,
  reservationId: idSchema,
  reportedAt: instantSchema,
  status: z.enum(["open", "awaiting_confirmation", "confirmed"]),
  verifiedIdentity: z.boolean(),
  outsideTempC: z.number().optional(),
  nextCheckInAt: instantSchema.optional(),
  guestFacts: z.strictObject({
    appointmentTime: timeLabelSchema.optional(),
    nextUpdateTime: timeLabelSchema.optional(),
  }),
  pending: z
    .strictObject({ kind: z.enum(["result", "approval"]), stepId: ruleIdSchema })
    .optional(),
  pendingScopeTicketId: idSchema.optional(),
  ticket: ticketSchema.optional(),
  escalatedRuleIds: z.array(ruleIdSchema),
  relatedReports: z.array(
    z.strictObject({
      caseId: idSchema,
      caseType: caseTypeSchema,
      buildingId: idSchema,
      unitId: idSchema,
      reportedAt: instantSchema,
      ticket: ticketSchema,
    }),
  ),
});

const eventFields = { id: idSchema, at: instantSchema };
const message = z.string().trim().min(1).max(16_000);
export const caseEventSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...eventFields, kind: z.literal("reported"), message }),
  z.strictObject({ ...eventFields, kind: z.literal("guest_message"), message }),
  z.strictObject({
    ...eventFields,
    kind: z.literal("step_result"),
    stepId: ruleIdSchema,
    outcome: z.enum(["ok", "fail"]),
  }),
  z.strictObject({ ...eventFields, kind: z.literal("action_approved"), stepId: ruleIdSchema }),
  z.strictObject({
    ...eventFields,
    kind: z.literal("action_decision"),
    stepId: ruleIdSchema,
    decision: z.enum(["approve", "decline"]),
  }),
  z.strictObject({
    ...eventFields,
    kind: z.literal("scope_decision"),
    ticketId: idSchema,
    decision: z.enum(["approve", "decline"]),
  }),
  z.strictObject({ ...eventFields, kind: z.literal("timer") }),
  z.strictObject({ ...eventFields, kind: z.literal("reservation_changed") }),
  z.strictObject({ ...eventFields, kind: z.literal("ticket_progress") }),
  z.strictObject({ ...eventFields, kind: z.literal("technician_done") }),
  z.strictObject({ ...eventFields, kind: z.literal("guest_confirmation"), fixed: z.boolean() }),
]);

export const stepChoiceSchema = z.strictObject({ stepId: ruleIdSchema });

export type CaseState = z.infer<typeof caseStateSchema>;
export type CaseEvent = z.infer<typeof caseEventSchema>;
export type StepChoice = z.infer<typeof stepChoiceSchema>;
export type Ticket = z.infer<typeof ticketSchema>;
export type RelatedReport = CaseState["relatedReports"][number];

export function isActive(ticket: Ticket): boolean {
  return (
    ticket.status !== "done" &&
    ticket.status !== "confirmed" &&
    ticket.status !== "merged" &&
    ticket.status !== "cancelled"
  );
}
