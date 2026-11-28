import { describe, expect, test } from "bun:test";
import {
  caseEventSchema,
  caseStateSchema,
  effectSchema,
  evaluate,
  executeStep,
  modelHazardSchema,
  playbookSchema,
  predicateSchema,
  publish,
  replay,
} from "./index.js";
import { heatingExample, hotWaterExample } from "./examples.js";
import type { CaseState, Playbook, Turn } from "./index.js";
import { minuteMs } from "./predicates.js";

function twoUnits() {
  const example = hotWaterExample.tests.find(({ id }) => id === "two-units-40-minutes");
  const firstReport = example?.state.relatedReports[0];
  if (example === undefined || firstReport === undefined)
    throw new Error("Missing two-unit fixture");
  return {
    turn: { playbook: hotWaterExample, state: example.state, event: example.event },
    firstReport,
  };
}

describe("publication and replay", () => {
  test("publishes both passing draft versions", () => {
    for (const playbook of [hotWaterExample, heatingExample]) {
      expect(publish(playbook)).toMatchObject({
        kind: "published",
        playbook: { status: "live", version: 1 },
      });
      expect(playbook.status).toBe("draft");
    }
  });

  test("reports the changed outcome for a 60 to 90 minute window and refuses to publish", () => {
    const candidate: Playbook = {
      ...hotWaterExample,
      version: 2,
      scopeWidening: { windowMinutes: 90 },
    };
    expect(replay({ baseline: hotWaterExample, candidate })).toMatchObject({
      total: hotWaterExample.tests.length,
      changed: [
        {
          id: "two-units-75-minutes",
          before: { allowedStepIds: ["hw.ask"] },
          after: {
            allowedStepIds: [],
            effects: [{ kind: "scope_approval" }, { kind: "guest_message" }],
          },
        },
      ],
    });
    expect(publish(candidate)).toMatchObject({
      kind: "failed",
      failures: [{ id: "two-units-75-minutes" }],
    });
  });

  test("rejects invalid targets, predicates, placeholders and tools", () => {
    expect(playbookSchema.safeParse({ ...hotWaterExample, start: ["unknown"] }).success).toBe(
      false,
    );
    expect(predicateSchema.safeParse({ name: "eval", expression: "true" }).success).toBe(false);
    expect(
      playbookSchema.safeParse({
        ...hotWaterExample,
        guest: { ...hotWaterExample.guest, ack: "The code is {{doorCode}}." },
      }).success,
    ).toBe(false);
    const door = {
      id: "lock.code",
      kind: "action",
      tool: "release_door_code",
      autonomy: "auto",
      next: { ok: [], fail: [] },
    };
    expect(
      playbookSchema.safeParse({ ...hotWaterExample, start: ["lock.code"], steps: [door] }).success,
    ).toBe(false);
  });

  test("refuses to publish a confirmation prompt containing a forbidden phrase", () => {
    expect(() =>
      publish({
        ...hotWaterExample,
        guest: {
          ...hotWaterExample.guest,
          neverSay: [...hotWaterExample.guest.neverSay, "technician"],
        },
      }),
    ).toThrow("Guest text contains a forbidden phrase");
  });
});

describe("guest intake", () => {
  const { turn } = twoUnits();
  const reported: Turn = { ...turn, state: { ...turn.state, relatedReports: [] } };

  const emergencyEffects = [
    { kind: "guest_message", text: expect.stringContaining("Move to a safe place") },
    { kind: "page", team: "ops_lead" },
  ];
  const possibleEffects = [
    {
      kind: "guest_message",
      text: "We received your report and marked it as urgent for our team. If anyone is in danger, move to a safe place and call 112.",
    },
    { kind: "handover", team: "operations", priority: "urgent", reason: "Possible hazard mention" },
  ];
  const routineEffects = [{ kind: "guest_message", text: hotWaterExample.guest.ack }];
  const intakeKinds = ["reported", "guest_message"] as const;

  test.each([
    "The bathroom is flooded",
    "A pipe burst",
    "The pipe has burst",
    "A burst pipe",
    "The ceiling is leaking",
    "The CO alarm is going off",
    "burning smell from the socket",
    "sparks from the outlet",
    "It smells like gas",
    "Fire!",
    "There's water coming through the light fitting",
    "Water is pouring through the ceiling",
    "Water is coming in through the ceiling",
    "Water from upstairs keeps gushing through the ceiling",
    "I can see water dripping from a crack in the wall",
    "The floor above us is leaking water",
    "Rain is seeping in where the window meets the wall",
    "Water is running down the bedroom wall",
    "The ceiling has water leaking through a seam",
    "A brown liquid is dripping from the ceiling",
    "Dirty water keeps coming out of the socket",
    "Water all around the power outlet",
    "The outlet is wet",
    "The light fitting is dripping",
    "There's water inside the bedside lamp",
    "Drips of water below the ceiling lamp",
    "Water is flooding the floor above our flat",
    "From the ceiling, water is dripping onto the bed",
    "Smoke is filling the upstairs corridor",
    "There's smoke behind the fridge",
    "Our CO alarm woke everyone up",
    "The CO detector is sounding continuously",
    "The hallway smells of gas",
    "Gas fumes are making me dizzy",
    "The extension cord is throwing sparks",
    "Water keeps seeping through the kitchen ceiling",
    "Water is running from the pendant light",
    "The sockets are submerged",
    "Water is gushing into our bedroom",
    "Smoke is filling the room",
    "I can smell gas coming from the stove",
    "The toaster caught fire in the kitchen",
    "The fire alarm keeps going off and the hallway is smoky",
    "The kettle is on fire",
    "Flames are shooting out of the oven",
    "Thick smoke is coming out of the oven",
    "Smoke is coming out of the electrical socket",
    "Black smoke is billowing from the dryer",
    "The carbon monoxide detector just started beeping loudly",
    "The CO alarm keeps going off",
    "Water is pouring down from the ceiling fan",
    "Rainwater is flowing through the window",
    "There are sparks shooting out of the bathroom heater",
  ])("pages and blocks triage for %s", (message) => {
    for (const kind of intakeKinds) {
      const hazard: Turn = { ...reported, event: { ...turn.event, kind, message } };
      expect(evaluate(hazard)).toMatchObject({ allowedStepIds: [], effects: emergencyEffects });
      expect(executeStep(hazard, { stepId: "hw.ask" })).toEqual({ kind: "rejected" });
    }
  });

  test.each([
    "The kitchen tap keeps dripping water into the sink",
    "Water is leaking from my bottle onto the table",
    "Water is coming through the shower head as normal",
    "The shower water isn't getting hot. The ceiling light is also out.",
    "Where is the hot water heater's pilot light?",
    "Can I get water and a reading lamp?",
    "There's no hot water and the wall thermostat is blank",
    "The sink is gushing water after I opened the tap",
    "Is there a ceiling light above the water dispenser?",
    "Is this socket far enough from the water cooler?",
    "The gas boiler stopped heating water",
    "Can I smoke on the balcony?",
    "Where is the fire extinguisher?",
    "No smoke or fire, just cold water",
    "The smoke detector beeps, low battery",
    "Is the courtyard a smoke-free area?",
    "Where do I find the fire escape map?",
    "Is the gas hob available to guests?",
    "The CO alarm needs a replacement battery",
    "Where is the carbon monoxide leaflet?",
    "Can I leave bottled water near the reading lamp?",
    "The kettle drips water onto its tray",
    "There is a burnt smell in the foyer",
    "Is the flame on the hob adjustable?",
    "I think I felt an electrical shock",
    "An alarm keeps beeping",
    "Something is seeping through the window",
    "There is water next to the light switch",
    "The pipe under the bathroom sink is slowly leaking onto the floor",
    "Something smells slightly burnt in the laundry cupboard",
    "The outlet smells burnt",
    "There is a burnt plastic smell",
    "The CO detector keeps beeping and says low battery",
    "The CO detector is not beeping",
    "A ceiling alarm in the corridor keeps chirping every minute",
    "Can we switch off the gas valve if we are not cooking?",
    "Can I leave drinking water near the bedside lamp?",
    "There's a puddle spreading under the fridge and it's near the plug",
    "The water in a glass near the bedside lamp is mine",
    "Does the apartment have a fire blanket or first aid kit?",
  ])("hands over urgently and blocks triage for %s", (message) => {
    for (const kind of intakeKinds) {
      const hazard: Turn = { ...reported, event: { ...turn.event, kind, message } };
      const result = evaluate(hazard);
      expect(result).toMatchObject({ allowedStepIds: [], effects: possibleEffects });
      expect(effectSchema.safeParse(result.effects[0]).success).toBe(true);
      expect(executeStep(hazard, { stepId: "hw.ask" })).toEqual({ kind: "rejected" });
    }
  });

  test.each([
    "The shower water is too cold",
    "Water pressure is low",
    "Is tap water drinkable?",
    "I poured water into the kettle",
    "Is the bottled water by the door complimentary?",
    "I spilled water on the tablecloth",
    "The shower drain is slow and the wall tiles are loose",
    "The hot water takes ages to warm up",
    "The bedside light flickers when dimmed",
    "The socket beside the desk has a USB port",
    "Could we get extra drinking water bottles for the bedroom?",
    "Is there a reading light beside the bed that works without the main switch?",
    "The dishwasher leaves water spots on the glasses",
  ])("continues regular triage for %s", (message) => {
    for (const kind of intakeKinds) {
      const intake: Turn = { ...reported, event: { ...turn.event, kind, message } };
      if (kind === "guest_message") {
        expect(evaluate(intake)).toMatchObject({ allowedStepIds: [], effects: [] });
        expect(executeStep(intake, { stepId: "hw.ask" })).toEqual({ kind: "rejected" });
        continue;
      }
      expect(evaluate(intake)).toMatchObject({
        allowedStepIds: ["hw.ask"],
        effects: routineEffects,
      });
      expect(executeStep(intake, { stepId: "hw.ask" })).toMatchObject({
        kind: "applied",
        effects: [...routineEffects, { kind: "ask", stepId: "hw.ask" }],
      });
    }
  });

  test.each([
    {
      message: "The shower water is too cold",
      outcomes: { none: "none", possible: "possible", emergency: "emergency" },
    },
    {
      message: "The fire escape map is missing",
      outcomes: { none: "possible", possible: "possible", emergency: "emergency" },
    },
    {
      message: "Smoke is filling the room",
      outcomes: { none: "emergency", possible: "emergency", emergency: "emergency" },
    },
  ] as const)(
    "uses the higher rule and model hazard level for $message",
    ({ message, outcomes }) => {
      const effectsByLevel = {
        none: routineEffects,
        possible: possibleEffects,
        emergency: emergencyEffects,
      };
      for (const kind of intakeKinds) {
        for (const modelHazard of modelHazardSchema.options) {
          const level = outcomes[modelHazard];
          const intake: Turn = {
            ...reported,
            event: { ...turn.event, kind, message },
            modelHazard,
          };
          const outcome =
            level === "none" && kind === "guest_message"
              ? { allowedStepIds: [], effects: [] }
              : {
                  allowedStepIds: level === "none" ? ["hw.ask"] : [],
                  effects: effectsByLevel[level],
                };
          expect(evaluate(intake)).toMatchObject(outcome);
        }
      }
    },
  );

  test("runs the ask, self-help, and maintenance ticket flow", () => {
    expect(evaluate(reported).allowedStepIds).toEqual(["hw.ask"]);
    const ask = executeStep(reported, { stepId: "hw.ask" });
    expect(ask).toMatchObject({
      kind: "applied",
      effects: [{ kind: "guest_message" }, { kind: "ask", slot: "fixtures" }],
    });
    const answered: Turn = {
      ...reported,
      state: { ...reported.state, pending: { kind: "result", stepId: "hw.ask" } },
      event: {
        kind: "step_result",
        stepId: "hw.ask",
        outcome: "ok",
        id: "answer",
        at: 41 * minuteMs,
      },
    };
    expect(executeStep(answered, { stepId: "hw.check_heater" })).toMatchObject({
      kind: "applied",
      effects: [{ kind: "self_help", confirm: "Does hot water come through?" }],
    });
    const tried: Turn = {
      ...reported,
      state: {
        ...reported.state,
        pending: { kind: "result", stepId: "hw.check_heater" },
        nextCheckInAt: 110 * minuteMs,
      },
      event: {
        kind: "step_result",
        stepId: "hw.check_heater",
        outcome: "fail",
        id: "tried",
        at: 42 * minuteMs,
      },
    };
    expect(executeStep(tried, { stepId: "hw.ticket" })).toMatchObject({
      kind: "applied",
      effects: [
        {
          kind: "ticket_patch",
          caseId: reported.state.id,
          causedByEventId: "tried",
          patch: {
            kind: "create",
            team: "maintenance",
            scope: "unit",
            ackDueAt: 72 * minuteMs,
            resolveDueAt: 282 * minuteMs,
            dueAt: 110 * minuteMs,
          },
        },
      ],
    });
    expect(
      evaluate({
        ...tried,
        event: { ...tried.event, kind: "step_result", stepId: "hw.check_heater", outcome: "ok" },
      }).effects,
    ).toMatchObject([
      { kind: "case_status", status: "confirmed" },
      { kind: "guest_message", text: "Thanks for confirming it is working again." },
    ]);
  });

  test("rejects a valid step at the wrong turn and choices that carry invented guest text", () => {
    expect(executeStep(reported, { stepId: "hw.ticket" })).toEqual({ kind: "rejected" });
    const invented = { stepId: "hw.ask", say: "The visit will be free." };
    expect(executeStep(reported, invented)).toEqual({ kind: "rejected" });
  });

  test("pages on an in-progress safety report even without a playbook", () => {
    const result = evaluate({
      state: reported.state,
      event: {
        id: "alarm",
        at: 60 * minuteMs,
        kind: "guest_message",
        message: "There is smoke in the hallway.",
      },
    });
    expect(result.allowedStepIds).toEqual([]);
    expect(result.effects).toMatchObject([
      { kind: "guest_message", caseId: reported.state.id, causedByEventId: "alarm" },
      { kind: "page", team: "ops_lead", causedByEventId: "alarm" },
    ]);
  });

  const lockout = playbookSchema.parse({
    ...hotWaterExample,
    caseType: "access.lockout",
    start: ["lock.code"],
    steps: [
      {
        id: "lock.code",
        kind: "action",
        tool: "release_door_code",
        autonomy: "approve",
        requires: ["verified_identity"],
        next: { ok: [], fail: [] },
      },
    ],
  });
  const unverified: Turn = {
    ...reported,
    playbook: lockout,
    state: { ...reported.state, caseType: lockout.caseType },
  };
  const noStep = { kind: "handover", team: "operations", reason: "No eligible playbook step" };

  test("hands over an unverified lockout with no eligible start", () => {
    expect(evaluate(unverified)).toMatchObject({
      allowedStepIds: [],
      effects: [{ kind: "guest_message" }, noStep],
    });
  });

  test.each(["empty", "filtered"])("hands over when the failure branch is %s", (branch) => {
    const playbook = playbookSchema.parse({
      ...lockout,
      start: ["lock.ask"],
      steps: [
        ...lockout.steps,
        {
          id: "lock.ask",
          kind: "ask",
          slot: "key",
          text: "Do you have the key?",
          next: { ok: [], fail: branch === "empty" ? [] : ["lock.code"] },
        },
      ],
    });
    const result = evaluate({
      ...unverified,
      playbook,
      state: { ...unverified.state, pending: { kind: "result", stepId: "lock.ask" } },
      event: {
        id: "answer",
        at: 45 * minuteMs,
        kind: "step_result",
        stepId: "lock.ask",
        outcome: "fail",
      },
    });
    expect(result).toMatchObject({ allowedStepIds: [], effects: [noStep] });
  });

  test.each(["action_approved", "action_decision"] as const)(
    "hands over a code release if identity is no longer verified at %s",
    (kind) => {
      expect(executeStep(unverified, { stepId: "lock.code" })).toEqual({ kind: "rejected" });

      const verified = { ...unverified, state: { ...unverified.state, verifiedIdentity: true } };
      expect(executeStep(verified, { stepId: "lock.code" })).toMatchObject({
        kind: "applied",
        effects: [
          { kind: "guest_message" },
          { kind: "action_approval", tool: "release_door_code" },
        ],
      });
      const approvalEvent = { id: "approval", stepId: "lock.code", at: 45 * minuteMs };
      const approval: Turn = {
        ...verified,
        state: { ...verified.state, pending: { kind: "approval", stepId: "lock.code" } },
        event:
          kind === "action_decision"
            ? { ...approvalEvent, kind, decision: "approve" }
            : { ...approvalEvent, kind },
      };
      expect(evaluate(approval).effects).toMatchObject([
        { kind: "action", tool: "release_door_code" },
      ]);
      expect(
        evaluate({ ...approval, state: { ...approval.state, verifiedIdentity: false } }),
      ).toMatchObject({ allowedStepIds: [], effects: [noStep] });
    },
  );

  test.each(["fallback", "empty"])(
    "declines action approval with a %s failure branch",
    (branch) => {
      const playbook = playbookSchema.parse({
        ...lockout,
        steps: [
          {
            id: "lock.code",
            kind: "action",
            tool: "release_door_code",
            autonomy: "approve",
            requires: ["verified_identity"],
            next: { ok: [], fail: branch === "fallback" ? ["lock.help"] : [] },
          },
          {
            id: "lock.help",
            kind: "handover",
            reason: "An operator declined to release the code.",
          },
        ],
      });
      const declined = {
        ...unverified,
        playbook,
        state: { ...unverified.state, pending: { kind: "approval", stepId: "lock.code" } },
        event: caseEventSchema.parse({
          id: "declined",
          at: 45 * minuteMs,
          kind: "action_decision",
          stepId: "lock.code",
          decision: "decline",
        }),
      } satisfies Turn;
      expect(evaluate(declined)).toMatchObject(
        branch === "fallback"
          ? { allowedStepIds: ["lock.help"], effects: [] }
          : { allowedStepIds: [], effects: [noStep] },
      );
    },
  );
});

describe("ticket reconciliation", () => {
  const { turn, firstReport } = twoUnits();
  const approval: Turn = {
    ...turn,
    state: { ...turn.state, pendingScopeTicketId: firstReport.ticket.id },
    event: {
      kind: "scope_decision",
      decision: "approve",
      ticketId: firstReport.ticket.id,
      id: "approved",
      at: 90 * minuteMs,
    },
  };
  const widened: CaseState["relatedReports"] = [
    { ...firstReport, ticket: { ...firstReport.ticket, scope: "multi_unit" } },
    {
      ...firstReport,
      caseId: "case-6",
      unitId: "unit-6",
      reportedAt: 45 * minuteMs,
      ticket: { ...firstReport.ticket, scope: "multi_unit" },
    },
  ];

  test("links an active ticket for the same unit and delivers a case-specific update", () => {
    const sameUnit = {
      ...turn,
      playbook: { ...turn.playbook, defaultScope: "multi_unit" } satisfies Playbook,
      state: { ...turn.state, unitId: firstReport.unitId },
    };
    expect(evaluate(sameUnit)).toMatchObject({
      allowedStepIds: [],
      effects: [
        {
          kind: "ticket_patch",
          patch: {
            kind: "link",
            ticketId: firstReport.ticket.id,
            dueAt: firstReport.ticket.resolveDueAt,
          },
          causedByEventId: turn.event.id,
        },
        { kind: "guest_message", caseId: turn.state.id, text: "We will update you at 14:00." },
      ],
    });
    expect(
      evaluate({ ...sameUnit, state: { ...sameUnit.state, guestFacts: {} } }).effects,
    ).toHaveLength(1);
  });

  test("widens the existing ticket only after approval for the pending target", () => {
    const proposal = evaluate(turn);
    expect(proposal.allowedStepIds).toEqual([]);
    expect(proposal.effects).toMatchObject([
      { kind: "scope_approval", ticketId: firstReport.ticket.id },
      { kind: "guest_message", text: turn.playbook.guest.ack },
    ]);
    expect(evaluate({ ...approval, state: turn.state }).effects).toEqual([]);
    expect(evaluate(approval).effects).toMatchObject([
      {
        kind: "ticket_patch",
        causedByEventId: "approved",
        patch: {
          kind: "widen",
          ticketId: firstReport.ticket.id,
          scope: "multi_unit",
          unitIds: ["unit-4", "unit-7"],
          dueAt: firstReport.ticket.resolveDueAt,
        },
      },
      { kind: "guest_message", caseId: turn.state.id, text: "We will update you at 14:00." },
    ]);
  });

  test.each([
    { label: "an earlier check-in", minutes: 90, dueMinutes: 90 },
    { label: "a later check-in", minutes: 180, dueMinutes: 120 },
    { label: "no check-in", minutes: undefined, dueMinutes: 120 },
  ])("sets the deadline on both link and widen with $label", ({ minutes, dueMinutes }) => {
    const ticket = { ...firstReport.ticket, dueAt: 120 * minuteMs };
    const state = caseStateSchema.parse({
      ...turn.state,
      nextCheckInAt: minutes === undefined ? undefined : minutes * minuteMs,
      relatedReports: [{ ...firstReport, ticket }],
    });
    const sameUnit = { ...turn, state: { ...state, unitId: firstReport.unitId } };
    const widen = { ...approval, state: { ...state, pendingScopeTicketId: ticket.id } };
    for (const [kind, input] of [
      ["link", sameUnit],
      ["widen", widen],
    ] as const) {
      const effects = effectSchema.array().parse(evaluate(input).effects);
      expect(effects).toContainEqual(
        expect.objectContaining({
          kind: "ticket_patch",
          patch: expect.objectContaining({
            kind,
            ticketId: ticket.id,
            dueAt: dueMinutes * minuteMs,
          }),
        }),
      );
    }
  });

  test("continues triage without a second acknowledgment when widening is declined", () => {
    const outcome = evaluate({
      ...approval,
      event: {
        kind: "scope_decision",
        id: "declined",
        at: approval.event.at,
        ticketId: firstReport.ticket.id,
        decision: "decline",
      },
    });
    expect(outcome).toEqual({ allowedStepIds: ["hw.ask"], effects: [] });
  });

  test("asks to link a third unit to the active multi-unit ticket", () => {
    const at = 55 * minuteMs;
    const third = {
      ...turn,
      state: { ...turn.state, reportedAt: at, relatedReports: widened },
      event: { ...turn.event, at },
    };
    const decision = evaluate(third);
    expect(decision.allowedStepIds).toEqual([]);
    expect(decision.effects).toContainEqual(
      expect.objectContaining({
        kind: "scope_approval",
        ticketId: firstReport.ticket.id,
        unitIds: ["unit-4", "unit-6", "unit-7"],
      }),
    );
    expect(effectSchema.array().safeParse(decision.effects).success).toBe(true);
  });

  test("applies a second pending approval without dropping the first linked unit", () => {
    const decision = evaluate({
      ...approval,
      state: { ...approval.state, relatedReports: [...widened, ...widened] },
    });
    expect(decision.allowedStepIds).toEqual([]);
    expect(decision.effects).toMatchObject([
      {
        kind: "ticket_patch",
        patch: {
          kind: "widen",
          ticketId: firstReport.ticket.id,
          scope: "multi_unit",
          unitIds: ["unit-4", "unit-6", "unit-7"],
        },
      },
      { kind: "guest_message" },
    ]);
    expect(effectSchema.array().safeParse(decision.effects).success).toBe(true);
  });

  test.each(["done", "confirmed", "cancelled", "merged", "missing"] as const)(
    "resumes triage without another acknowledgment when the pending target is %s",
    (target) => {
      const relatedReports: CaseState["relatedReports"] =
        target === "missing"
          ? []
          : [{ ...firstReport, ticket: { ...firstReport.ticket, status: target } }];
      const decision = evaluate({ ...approval, state: { ...approval.state, relatedReports } });
      expect(decision).toEqual({ allowedStepIds: ["hw.ask"], effects: [] });
    },
  );

  test("keeps reports of another category and buildings separate", () => {
    const unrelated: CaseState["relatedReports"] = [
      { ...firstReport, caseType: "plumbing.leak" },
      { ...firstReport, buildingId: "building-b" },
    ];
    expect(
      evaluate({ ...turn, state: { ...turn.state, relatedReports: unrelated } }).allowedStepIds,
    ).toEqual(["hw.ask"]);
  });

  test("escalates at the timer boundary and skips rules that already fired or were acknowledged", () => {
    const state: CaseState = {
      ...turn.state,
      ticket: { ...firstReport.ticket, openedAt: 40 * minuteMs },
    };
    const timer: Turn = {
      ...turn,
      state,
      event: { kind: "timer", id: "timer", at: 70 * minuteMs },
    };
    expect(
      evaluate({ ...timer, event: { ...timer.event, at: 70 * minuteMs - 1 } }).effects,
    ).toEqual([]);
    expect(evaluate(timer).effects).toMatchObject([
      { kind: "escalation", ruleId: "hw.no_ack", team: "ops_lead", causedByEventId: "timer" },
    ]);
    expect(
      evaluate({ ...timer, state: { ...state, escalatedRuleIds: ["hw.no_ack"] } }).effects,
    ).toEqual([]);
    const acknowledged = {
      ...firstReport.ticket,
      openedAt: 40 * minuteMs,
      acknowledgedAt: 69 * minuteMs,
    };
    expect(evaluate({ ...timer, state: { ...state, ticket: acknowledged } }).effects).toEqual([]);
    expect(
      evaluate({
        ...timer,
        state: { ...state, ticket: acknowledged },
        event: { ...timer.event, at: 280 * minuteMs },
      }).effects,
    ).toMatchObject([{ kind: "escalation", ruleId: "hw.unresolved" }]);
  });

  test.each([
    { lifecycle: "opening", start: 0 },
    { lifecycle: "reopening", start: 120 * minuteMs },
  ])("keeps separate acknowledgment deadlines after $lifecycle", ({ start }) => {
    const first = {
      id: "hw.ack30",
      when: { name: "no_ack", minutes: 30 },
      team: "ops_lead",
    } as const;
    const second = { ...first, id: "hw.ack90", when: { ...first.when, minutes: 90 } };
    const playbook = playbookSchema.parse({ ...hotWaterExample, escalate: [first, second] });
    const ticket = {
      ...firstReport.ticket,
      openedAt: 0,
      ackStartedAt: start,
      ackDueAt: start + 30 * minuteMs,
    };
    const state = caseStateSchema.parse({ ...turn.state, reportedAt: 0, ticket });
    const effectsAt = (minutes: number, escalatedRuleIds: string[] = []) =>
      evaluate({
        playbook,
        state: { ...state, escalatedRuleIds },
        event: { kind: "timer", id: "timer", at: start + minutes * minuteMs },
      }).effects;

    expect(effectsAt(29)).toEqual([]);
    expect(effectsAt(31, [first.id])).toEqual([]);
    expect(effectsAt(30)).toMatchObject([{ kind: "escalation", ruleId: first.id }]);
    expect(effectsAt(89, [first.id])).toEqual([]);
    expect(effectsAt(90, [first.id])).toMatchObject([{ kind: "escalation", ruleId: second.id }]);
  });

  test("rejects acknowledged tickets with no acknowledgment time", () => {
    const ticket = { ...firstReport.ticket, status: "acknowledged" };
    expect(caseStateSchema.safeParse({ ...turn.state, ticket }).success).toBe(false);
    expect(
      caseStateSchema.safeParse({
        ...turn.state,
        ticket: { ...ticket, acknowledgedAt: 15 * minuteMs },
      }).success,
    ).toBe(true);
  });

  test("counts later reports within the building predicate's window at the timer event", () => {
    const playbook: Playbook = {
      ...turn.playbook,
      escalate: [
        {
          id: "hw.cluster",
          when: { name: "reports_in_building", min: 2, windowMinutes: 60 },
          team: "ops_lead",
        },
      ],
    };
    const cluster: Turn = {
      playbook,
      state: {
        ...turn.state,
        ticket: firstReport.ticket,
        relatedReports: [{ ...firstReport, reportedAt: 75 * minuteMs }],
      },
      event: { kind: "timer", id: "check-cluster", at: 80 * minuteMs },
    };
    expect(evaluate(cluster).effects).toMatchObject([{ kind: "escalation", ruleId: "hw.cluster" }]);
    expect(
      evaluate({ ...cluster, event: { ...cluster.event, at: 70 * minuteMs } }).effects,
    ).toEqual([]);
    expect(
      evaluate({ ...cluster, event: { ...cluster.event, at: 101 * minuteMs } }).effects,
    ).toEqual([]);
  });

  test("skips cold-weather escalation for a cancelled ticket", () => {
    const playbook: Playbook = {
      ...turn.playbook,
      escalate: [
        {
          id: "hw.cold",
          when: { name: "outside_temp_below", celsius: 5 },
          team: "ops_lead",
        },
      ],
    };
    const timer: Turn = {
      playbook,
      state: { ...turn.state, outsideTempC: 3, ticket: firstReport.ticket },
      event: { kind: "timer", id: "cold-timer", at: 80 * minuteMs },
    };
    expect(evaluate(timer).effects).toMatchObject([{ kind: "escalation", ruleId: "hw.cold" }]);
    expect(
      evaluate({
        ...timer,
        state: { ...timer.state, ticket: { ...firstReport.ticket, status: "cancelled" } },
      }).effects,
    ).toEqual([]);
  });

  test("tightens the ticket deadline when check-in moves ahead of the resolution SLA", () => {
    const nextCheckInAt = 100 * minuteMs;
    const change: Turn = {
      ...turn,
      state: { ...turn.state, ticket: firstReport.ticket, nextCheckInAt },
      event: { kind: "reservation_changed", id: "check-in-changed", at: 90 * minuteMs },
    };
    expect(evaluate(change).effects).toMatchObject([
      {
        kind: "ticket_patch",
        causedByEventId: "check-in-changed",
        patch: { kind: "deadline", ticketId: firstReport.ticket.id, dueAt: nextCheckInAt },
      },
    ]);
  });

  test("requests confirmation when a technician finishes work and ignores repeat completion for that case", () => {
    const guest = {
      ...turn.playbook.guest,
      confirm: "Is the hot water working after the {{appointmentTime}} visit?",
    };
    const done: Turn = {
      ...turn,
      playbook: { ...turn.playbook, guest },
      state: {
        ...turn.state,
        ticket: firstReport.ticket,
        guestFacts: { appointmentTime: "12:00" },
      },
      event: { kind: "technician_done", id: "tech-done", at: 120 * minuteMs },
    };
    expect(evaluate(done).effects).toMatchObject([
      {
        kind: "ticket_patch",
        patch: { kind: "status", ticketId: firstReport.ticket.id, status: "done" },
      },
      { kind: "case_status", status: "awaiting_confirmation" },
      {
        kind: "guest_message",
        text: "Is the hot water working after the 12:00 visit?",
      },
    ]);
    expect(
      evaluate({ ...done, state: { ...done.state, status: "awaiting_confirmation" } }).effects,
    ).toEqual([]);
    expect(evaluate({ ...done, state: { ...done.state, guestFacts: {} } }).effects).toMatchObject([
      { kind: "ticket_patch", patch: { kind: "status", status: "done" } },
      { kind: "handover", team: "operations" },
    ]);
  });
});
