import { playbookSchema } from "./playbook.js";
import type { Example, Playbook } from "./playbook.js";
import type { CaseState, Ticket } from "./case.js";
import { minuteMs } from "./predicates.js";

const ticket: Ticket = {
  id: "ticket-4",
  team: "maintenance",
  scope: "unit",
  status: "open",
  openedAt: 0,
  resolveDueAt: 240 * minuteMs,
};

const baseState: CaseState = {
  id: "case-7",
  caseType: "heating.no_hot_water",
  buildingId: "building-a",
  unitId: "unit-7",
  reservationId: "booking-7",
  reportedAt: 40 * minuteMs,
  status: "open",
  verifiedIdentity: false,
  guestFacts: { nextUpdateTime: "14:00" },
  escalatedRuleIds: [],
  relatedReports: [],
};

const otherReport: CaseState["relatedReports"][number] = {
  caseId: "case-4",
  caseType: "heating.no_hot_water",
  buildingId: "building-a",
  unitId: "unit-4",
  reportedAt: 0,
  ticket,
};

const reported: Example["event"] = {
  id: "report-7",
  kind: "reported",
  message: "The shower is cold.",
  at: 40 * minuteMs,
};
const guestAck = "We received your report.";
const guestProgress = "We will update you at {{nextUpdateTime}}.";
const guestResolved = "Thanks for confirming it is working again.";
const reportCause = { caseId: "case-7", causedByEventId: "report-7" };
const ack = {
  ...reportCause,
  kind: "guest_message",
  because: "A new case was reported.",
  text: guestAck,
} satisfies Example["expect"]["effects"][number];

const hotWater: Playbook = {
  caseType: "heating.no_hot_water",
  version: 1,
  status: "draft",
  defaultScope: "unit",
  scopeWidening: { windowMinutes: 60 },
  start: ["hw.ask"],
  steps: [
    {
      id: "hw.ask",
      kind: "ask",
      slot: "fixtures",
      text: "Is the water cold at the sink too?",
      next: { ok: ["hw.check_heater"], fail: ["hw.ticket"] },
    },
    {
      id: "hw.check_heater",
      kind: "self_help",
      risk: "none",
      text: "Try the hot tap at the bathroom sink.",
      confirm: "Does hot water come through?",
      next: { ok: [], fail: ["hw.ticket"] },
    },
    {
      id: "hw.ticket",
      kind: "ticket",
      team: "maintenance",
      scope: "unit",
      template: "No hot water",
      sla: { ackMinutes: 30, resolveMinutes: 240 },
    },
  ],
  escalate: [
    { id: "hw.no_ack", when: { name: "no_ack", minutes: 30 }, team: "ops_lead" },
    { id: "hw.unresolved", when: { name: "unresolved_for", minutes: 240 }, team: "ops_lead" },
  ],
  guest: {
    ack: guestAck,
    progress: guestProgress,
    resolved: guestResolved,
    confirm: "The technician marked the work complete. Is it working now?",
    neverSay: ["vendor", "other guests", "cost"],
  },
  tests: [
    {
      id: "first-report",
      state: baseState,
      event: reported,
      choice: { stepId: "hw.ask" },
      expect: {
        allowedStepIds: ["hw.ask"],
        selection: "applied",
        effects: [
          ack,
          {
            kind: "ask",
            ...reportCause,
            because: "Playbook step hw.ask was selected.",
            stepId: "hw.ask",
            slot: "fixtures",
            text: "Is the water cold at the sink too?",
          },
        ],
      },
    },
    {
      id: "two-units-40-minutes",
      state: { ...baseState, relatedReports: [otherReport] },
      event: reported,
      expect: {
        allowedStepIds: [],
        selection: "none",
        effects: [
          {
            kind: "scope_approval",
            ...reportCause,
            because: "Two units in the same building reported the same category within 40 minutes.",
            ticketId: "ticket-4",
            unitIds: ["unit-4", "unit-7"],
          },
          ack,
        ],
      },
    },
    {
      id: "two-units-75-minutes",
      state: { ...baseState, reportedAt: 75 * minuteMs, relatedReports: [otherReport] },
      event: { ...reported, at: 75 * minuteMs },
      expect: { allowedStepIds: ["hw.ask"], selection: "none", effects: [ack] },
    },
    {
      id: "guest-confirms",
      state: {
        ...baseState,
        ticket: { ...ticket, status: "done" },
        status: "awaiting_confirmation",
      },
      event: { kind: "guest_confirmation", id: "confirmation", at: 120 * minuteMs, fixed: true },
      expect: {
        allowedStepIds: [],
        selection: "none",
        effects: [
          {
            kind: "case_status",
            caseId: "case-7",
            causedByEventId: "confirmation",
            because: "The guest confirmed the issue was fixed.",
            status: "confirmed",
          },
          {
            kind: "guest_message",
            caseId: "case-7",
            causedByEventId: "confirmation",
            because: "The guest confirmed the issue was fixed.",
            text: guestResolved,
          },
        ],
      },
    },
    {
      id: "guest-still-cold",
      state: {
        ...baseState,
        ticket: { ...ticket, scope: "multi_unit", status: "done" },
        status: "awaiting_confirmation",
      },
      event: { kind: "guest_confirmation", id: "confirmation", at: 120 * minuteMs, fixed: false },
      expect: {
        allowedStepIds: [],
        selection: "none",
        effects: [
          {
            kind: "ticket_patch",
            caseId: "case-7",
            causedByEventId: "confirmation",
            because: "The guest reported that the issue persists.",
            patch: { kind: "status", ticketId: "ticket-4", status: "open" },
          },
          {
            kind: "case_status",
            caseId: "case-7",
            causedByEventId: "confirmation",
            because: "The guest reported that the issue persists.",
            status: "open",
          },
          {
            kind: "guest_message",
            caseId: "case-7",
            causedByEventId: "confirmation",
            because: "The guest reported that the issue persists.",
            text: "We will update you at 14:00.",
          },
        ],
      },
    },
    {
      id: "unknown-case",
      state: { ...baseState, caseType: "appliance.unknown" },
      event: { ...reported, message: "The appliance has a symbol I have never seen." },
      expect: {
        allowedStepIds: [],
        selection: "none",
        effects: [
          {
            kind: "handover",
            ...reportCause,
            because: "No playbook matches this case.",
            reason: "No playbook matches this case.",
            team: "operations",
          },
        ],
      },
    },
    {
      id: "safety-page",
      state: baseState,
      event: { ...reported, message: "I smell gas near the heater." },
      choice: { stepId: "hw.ask" },
      expect: {
        allowedStepIds: [],
        selection: "rejected",
        effects: [
          {
            kind: "guest_message",
            ...reportCause,
            because: "Guest reported a possible immediate safety hazard.",
            text: "Move to a safe place if you can. If anyone is in immediate danger, call local emergency services. We have marked your report as an emergency for our operations team.",
          },
          {
            kind: "page",
            ...reportCause,
            because: "Guest reported a possible immediate safety hazard.",
            team: "ops_lead",
            reason: "Guest reported a possible immediate safety hazard.",
          },
        ],
      },
    },
  ],
};

const heating: Playbook = {
  caseType: "heating.no_heat",
  version: 1,
  status: "draft",
  start: ["heat.ask", "heat.urgent"],
  steps: [
    {
      id: "heat.ask",
      kind: "ask",
      slot: "room",
      text: "Which room is cold?",
      next: { ok: ["heat.ticket"], fail: ["heat.ticket"] },
    },
    {
      id: "heat.urgent",
      kind: "ticket",
      team: "maintenance",
      template: "No heat in cold weather",
      scope: "unit",
      when: [{ name: "outside_temp_below", celsius: 5 }],
      sla: { ackMinutes: 15, resolveMinutes: 60 },
    },
    {
      id: "heat.ticket",
      kind: "ticket",
      team: "maintenance",
      template: "No heat",
      scope: "unit",
      sla: { ackMinutes: 30, resolveMinutes: 240 },
    },
  ],
  defaultScope: "unit",
  scopeWidening: { windowMinutes: 60 },
  escalate: [{ id: "heat.no_ack", when: { name: "no_ack", minutes: 15 }, team: "ops_lead" }],
  guest: hotWater.guest,
  tests: [
    {
      id: "cold-weather",
      state: { ...baseState, caseType: "heating.no_heat", outsideTempC: 3 },
      event: { ...reported, message: "The bedroom radiator is cold." },
      expect: { allowedStepIds: ["heat.ask", "heat.urgent"], selection: "none", effects: [ack] },
    },
  ],
};

export const hotWaterExample = playbookSchema.parse(hotWater);
export const heatingExample = playbookSchema.parse(heating);
