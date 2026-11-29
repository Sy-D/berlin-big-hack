import { z } from "zod";
import {
  autonomySchema,
  caseEventSchema,
  caseStateSchema,
  caseTypeSchema,
  minutesSchema,
  ruleIdSchema,
  scopeSchema,
  stepChoiceSchema,
  teamSchema,
  toolSchema,
} from "./case.js";
import { effectSchema } from "./effects.js";
import { predicateSchema } from "./predicates.js";
import { containsForbiddenText, guestTemplateSchema } from "./templates.js";

const textSchema = z.string().trim().min(1).max(2_000);
const common = { id: ruleIdSchema, when: z.array(predicateSchema).optional() };
const interactive = {
  ...common,
  next: z.strictObject({ ok: z.array(ruleIdSchema), fail: z.array(ruleIdSchema) }),
};
const stepSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...interactive,
    kind: z.literal("ask"),
    slot: ruleIdSchema,
    text: guestTemplateSchema,
  }),
  z.strictObject({
    ...interactive,
    kind: z.literal("self_help"),
    text: guestTemplateSchema,
    confirm: guestTemplateSchema,
    risk: z.literal("none"),
  }),
  z.strictObject({
    ...interactive,
    kind: z.literal("lookup"),
    source: z.enum(["unit", "reservation", "web"]),
    query: textSchema,
  }),
  z.strictObject({
    ...interactive,
    kind: z.literal("action"),
    tool: toolSchema,
    autonomy: autonomySchema,
    requires: z.array(z.literal("verified_identity")).optional(),
  }),
  z.strictObject({
    ...common,
    kind: z.literal("ticket"),
    team: teamSchema,
    template: textSchema,
    scope: scopeSchema,
    sla: z.strictObject({ ackMinutes: minutesSchema, resolveMinutes: minutesSchema }),
  }),
  z.strictObject({ ...common, kind: z.literal("handover"), reason: textSchema }),
]);

export const outcomeSchema = z.strictObject({
  allowedStepIds: z.array(ruleIdSchema),
  selection: z.enum(["none", "applied", "rejected"]),
  effects: z.array(effectSchema),
});

const exampleSchema = z.strictObject({
  id: ruleIdSchema,
  state: caseStateSchema,
  event: caseEventSchema,
  choice: stepChoiceSchema.optional(),
  expect: outcomeSchema,
});

export const playbookSchema = z
  .strictObject({
    caseType: caseTypeSchema,
    version: z.int().min(1),
    status: z.enum(["draft", "live"]),
    start: z.array(ruleIdSchema).min(1),
    steps: z.array(stepSchema).min(1),
    defaultScope: scopeSchema,
    scopeWidening: z.strictObject({ windowMinutes: minutesSchema }).optional(),
    escalate: z.array(
      z.strictObject({ id: ruleIdSchema, when: predicateSchema, team: teamSchema }),
    ),
    guest: z.strictObject({
      ack: guestTemplateSchema,
      progress: guestTemplateSchema,
      resolved: guestTemplateSchema,
      confirm: guestTemplateSchema.default(
        "The technician marked the work complete. Is it working now?",
      ),
      neverSay: z.array(z.string().trim().min(1).max(200)),
    }),
    tests: z.array(exampleSchema).min(1),
  })
  .superRefine((playbook, context) => {
    const issue = (path: (string | number)[], message: string) =>
      context.addIssue({ code: "custom", path, message });
    for (const key of ["steps", "escalate", "tests"] satisfies (keyof typeof playbook)[]) {
      const ids = playbook[key].map(({ id }) => id);
      if (new Set(ids).size !== ids.length) issue([key], "IDs must be unique");
    }

    const stepIds = new Set(playbook.steps.map(({ id }) => id));
    const checkTransitions = (ids: string[], path: (string | number)[]) => {
      if (new Set(ids).size !== ids.length || ids.some((id) => !stepIds.has(id))) {
        issue(path, "Transitions must reference distinct steps in this playbook");
      }
    };
    checkTransitions(playbook.start, ["start"]);
    for (const [index, step] of playbook.steps.entries()) {
      if ("next" in step) {
        checkTransitions(step.next.ok, ["steps", index, "next", "ok"]);
        checkTransitions(step.next.fail, ["steps", index, "next", "fail"]);
      }
      if (step.kind === "ask" || step.kind === "self_help") {
        if (containsForbiddenText(step.text, playbook.guest.neverSay)) {
          issue(["steps", index, "text"], "Guest text contains a forbidden phrase");
        }
        if (
          step.kind === "self_help" &&
          containsForbiddenText(step.confirm, playbook.guest.neverSay)
        ) {
          issue(["steps", index, "confirm"], "Guest text contains a forbidden phrase");
        }
      }
      if (step.kind === "action") {
        if (step.tool === "release_door_code" && !step.requires?.includes("verified_identity")) {
          issue(["steps", index, "requires"], "Door code release requires verified identity");
        }
        if (step.tool !== "release_door_code" && step.autonomy !== "approve") {
          issue(["steps", index, "autonomy"], "This tool requires approval");
        }
      }
      if (step.kind === "ticket" && step.sla.ackMinutes > step.sla.resolveMinutes) {
        issue(["steps", index, "sla"], "Acknowledgment must be due by the resolution deadline");
      }
    }
    for (const key of [
      "ack",
      "progress",
      "resolved",
      "confirm",
    ] satisfies (keyof typeof playbook.guest)[]) {
      if (containsForbiddenText(playbook.guest[key], playbook.guest.neverSay)) {
        issue(["guest", key], "Guest text contains a forbidden phrase");
      }
    }
  });

export type Playbook = z.infer<typeof playbookSchema>;
export type Step = Playbook["steps"][number];
export type Example = Playbook["tests"][number];
export type Outcome = z.infer<typeof outcomeSchema>;
