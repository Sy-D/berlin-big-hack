import { hotWaterExample, publish, type Playbook } from "@spare-key/playbook";

const hotWaterTicket = hotWaterExample.steps.find((step) => step.id === "hw.ticket");
if (hotWaterTicket?.kind !== "ticket") throw new Error("Demo requires the hot-water ticket step");

function live(document: Playbook) {
  const result = publish(document);
  if (result.kind !== "published") throw new Error("Demo playbook examples failed");
  return result.playbook;
}

const hotWater = live({
  ...hotWaterExample,
  version: 2,
  start: [hotWaterTicket.id],
  steps: [hotWaterTicket],
  guest: {
    ...hotWaterExample.guest,
    progress: "The maintenance team is looking into your report.",
  },
  tests: hotWaterExample.tests.map((example) => {
    switch (example.id) {
      case "first-report":
        return {
          ...example,
          choice: { stepId: "hw.ticket" },
          expect: {
            allowedStepIds: ["hw.ticket"],
            selection: "applied",
            effects: [
              ...example.expect.effects.filter(({ kind }) => kind === "guest_message"),
              {
                caseId: example.state.id,
                causedByEventId: example.event.id,
                because: "Playbook step hw.ticket was selected.",
                kind: "ticket_patch",
                patch: {
                  kind: "create",
                  team: "maintenance",
                  template: "No hot water",
                  scope: "unit",
                  ackDueAt: 70 * 60_000,
                  resolveDueAt: 280 * 60_000,
                  dueAt: 280 * 60_000,
                },
              },
            ],
          },
        };
      case "two-units-75-minutes":
        return { ...example, expect: { ...example.expect, allowedStepIds: ["hw.ticket"] } };
      case "guest-still-cold":
        return {
          ...example,
          expect: {
            ...example.expect,
            effects: example.expect.effects.map((effect) =>
              effect.kind === "guest_message"
                ? { ...effect, text: "The maintenance team is looking into your report." }
                : effect,
            ),
          },
        };
      case "safety-page":
        return { ...example, choice: { stepId: "hw.ticket" } };
      default:
        return example;
    }
  }),
});

const heater = live({
  caseType: "heating.temporary_heater",
  version: 1,
  status: "draft",
  defaultScope: "reservation",
  start: ["heater.offer"],
  steps: [
    {
      id: "heater.offer",
      kind: "action",
      tool: "offer_heater",
      autonomy: "approve",
      next: { ok: [], fail: ["heater.support"] },
    },
    { id: "heater.support", kind: "handover", reason: "Guest requested a temporary heater." },
  ],
  escalate: [],
  guest: hotWater.guest,
  tests: [
    {
      id: "heater-approval",
      state: {
        id: "demo-case",
        caseType: "heating.temporary_heater",
        buildingId: "demo-building",
        unitId: "demo-unit",
        reservationId: "demo-reservation",
        reportedAt: 0,
        status: "open",
        verifiedIdentity: false,
        guestFacts: {},
        escalatedRuleIds: [],
        relatedReports: [],
      },
      event: { kind: "reported", id: "heater-report", at: 0, message: "Temporary heater please" },
      choice: { stepId: "heater.offer" },
      expect: {
        allowedStepIds: ["heater.offer"],
        selection: "applied",
        effects: [
          {
            caseId: "demo-case",
            causedByEventId: "heater-report",
            kind: "guest_message",
            because: "A new case was reported.",
            text: "We received your report.",
          },
          {
            caseId: "demo-case",
            causedByEventId: "heater-report",
            kind: "action_approval",
            stepId: "heater.offer",
            tool: "offer_heater",
            because: "Playbook step heater.offer was selected.",
          },
        ],
      },
    },
  ],
});

export function classifyDemoReport(message: string) {
  if (
    /\b(?:hot water|cold (?:water|shower)|(?:shower|water) (?:is |stays )?cold)\b/iu.test(message)
  )
    return hotWater;
  if (/\btemporary heater\b/iu.test(message)) return heater;
}

export function demoPlaybook(caseType: string | null, version: number | null) {
  return [hotWater, heater, manual].find(
    (book) => book.caseType === caseType && book.version === version,
  );
}

const manual = live({
  ...heater,
  caseType: "operations.manual",
  start: ["manual.handover"],
  steps: [{ id: "manual.handover", kind: "handover", reason: "The report needs staff triage." }],
  tests: heater.tests.map((example) => ({
    ...example,
    id: "manual-handover",
    state: { ...example.state, caseType: "operations.manual" },
    choice: { stepId: "manual.handover" },
    expect: {
      allowedStepIds: ["manual.handover"],
      selection: "applied",
      effects: [
        ...example.expect.effects.filter(({ kind }) => kind === "guest_message"),
        {
          caseId: example.state.id,
          causedByEventId: example.event.id,
          kind: "handover",
          team: "operations",
          reason: "The report needs staff triage.",
          because: "Playbook step manual.handover was selected.",
        },
      ],
    },
  })),
});

export function selectPlaybook(message: string, seed: "demo" | null) {
  return (seed === "demo" ? classifyDemoReport(message) : undefined) ?? manual;
}
