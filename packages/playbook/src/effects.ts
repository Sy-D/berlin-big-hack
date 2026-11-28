import { z } from "zod";
import {
  idSchema,
  instantSchema,
  ruleIdSchema,
  scopeSchema,
  teamSchema,
  toolSchema,
} from "./case.js";

const patchSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("create"),
    team: teamSchema,
    template: z.string(),
    scope: scopeSchema,
    ackDueAt: instantSchema,
    resolveDueAt: instantSchema,
    dueAt: instantSchema,
  }),
  z.strictObject({ kind: z.literal("link"), ticketId: idSchema, dueAt: instantSchema }),
  z.strictObject({
    kind: z.literal("widen"),
    ticketId: idSchema,
    scope: z.literal("multi_unit"),
    unitIds: z.array(idSchema).min(2),
    dueAt: instantSchema,
  }),
  z.strictObject({ kind: z.literal("deadline"), ticketId: idSchema, dueAt: instantSchema }),
  z.strictObject({
    kind: z.literal("status"),
    ticketId: idSchema,
    status: z.enum(["open", "done"]),
  }),
]);

const cause = {
  caseId: idSchema,
  causedByEventId: idSchema,
  because: z
    .string()
    .min(1)
    .regex(/^[^\r\n]+$/),
};
const step = { ...cause, stepId: ruleIdSchema };

export const effectSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...cause, kind: z.literal("guest_message"), text: z.string() }),
  z.strictObject({
    ...cause,
    kind: z.literal("handover"),
    team: teamSchema,
    priority: z.literal("urgent").optional(),
    reason: z.string(),
  }),
  z.strictObject({ ...cause, kind: z.literal("page"), team: teamSchema, reason: z.string() }),
  z.strictObject({
    ...cause,
    kind: z.literal("escalation"),
    ruleId: ruleIdSchema,
    team: teamSchema,
  }),
  z.strictObject({ ...cause, kind: z.literal("ticket_patch"), patch: patchSchema }),
  z.strictObject({
    ...cause,
    kind: z.literal("scope_approval"),
    ticketId: idSchema,
    unitIds: z.array(idSchema).min(2),
  }),
  z.strictObject({
    ...cause,
    kind: z.literal("case_status"),
    status: z.enum(["open", "awaiting_confirmation", "confirmed"]),
  }),
  z.strictObject({ ...step, kind: z.literal("ask"), slot: ruleIdSchema, text: z.string() }),
  z.strictObject({ ...step, kind: z.literal("self_help"), text: z.string(), confirm: z.string() }),
  z.strictObject({
    ...step,
    kind: z.literal("lookup"),
    source: z.enum(["unit", "reservation", "web"]),
    query: z.string(),
  }),
  z.strictObject({ ...step, kind: z.literal("action"), tool: toolSchema }),
  z.strictObject({ ...step, kind: z.literal("action_approval"), tool: toolSchema }),
]);

export type Effect = z.infer<typeof effectSchema>;
export type TicketPatch = z.infer<typeof patchSchema>;
