import type { CaseEvent, CaseState, RelatedReport, Ticket } from "./case.js";
import { isActive } from "./case.js";
import type { Effect, TicketPatch } from "./effects.js";
import { hazardLevel } from "./hazards.js";
import type { HazardLevel } from "./hazards.js";
import type { Playbook } from "./playbook.js";
import { buildingReports, matches, minuteMs, withinWindow } from "./predicates.js";
import { renderGuestText } from "./templates.js";

export type Turn = {
  playbook?: Playbook;
  state: CaseState;
  event: CaseEvent;
  modelHazard?: HazardLevel;
};
export type KnownTurn = Turn & { playbook: Playbook };

const safetyMessage =
  "Move to a safe place if you can. If anyone is in danger, call 112 now and do not wait for our reply. Your report is marked as an emergency for our team.";

export function cause({ state, event }: Turn, because: string) {
  return { caseId: state.id, causedByEventId: event.id, because };
}

export function safetyEffects(turn: Turn): Effect[] {
  const { event } = turn;
  if (event.kind !== "reported" && event.kind !== "guest_message") return [];
  const level = hazardLevel(event.message, turn.modelHazard);
  if (level === "none") return [];
  if (level === "possible") {
    const reason = "Possible hazard mention";
    return [
      {
        ...cause(turn, reason),
        kind: "guest_message",
        text: "We received your report and marked it as urgent for our team. If anyone is in danger, move to a safe place and call 112.",
      },
      { ...cause(turn, reason), kind: "handover", team: "operations", priority: "urgent", reason },
    ];
  }

  const reason = "Guest reported a possible immediate safety hazard.";
  return [
    { ...cause(turn, reason), kind: "guest_message", text: safetyMessage },
    { ...cause(turn, reason), kind: "page", team: "ops_lead", reason },
  ];
}

export function guestText(turn: KnownTurn, template: string): string | undefined {
  return renderGuestText({
    template,
    facts: turn.state.guestFacts,
    neverSay: turn.playbook.guest.neverSay,
  });
}

export function guestMessage(turn: KnownTurn, template: string, because: string): Effect[] {
  const text = guestText(turn, template);
  return text === undefined ? [] : [{ ...cause(turn, because), kind: "guest_message", text }];
}

export function ticketPatch(turn: Turn, patch: TicketPatch, because: string): Effect {
  return { ...cause(turn, because), kind: "ticket_patch", patch };
}

export function resolutionDeadline(state: CaseState, resolveDueAt: number): number {
  return Math.min(state.nextCheckInAt ?? resolveDueAt, resolveDueAt);
}

function attachmentDeadline(state: CaseState, ticket: Ticket): number {
  return Math.min(
    ticket.dueAt ?? ticket.resolveDueAt,
    resolutionDeadline(state, ticket.resolveDueAt),
  );
}

function orderedReports(state: CaseState): RelatedReport[] {
  return buildingReports(state)
    .filter((report) => report.reportedAt <= state.reportedAt)
    .toSorted((a, b) => {
      const recency = b.reportedAt - a.reportedAt;
      if (recency !== 0) return recency;
      if (a.ticket.id !== b.ticket.id) return a.ticket.id < b.ticket.id ? -1 : 1;
      if (a.unitId !== b.unitId) return a.unitId < b.unitId ? -1 : 1;
      return 0;
    });
}

function crossUnitCandidate(turn: KnownTurn, reports: RelatedReport[]): RelatedReport | undefined {
  const { state, playbook } = turn;
  const windowMinutes = playbook.scopeWidening?.windowMinutes;
  if (windowMinutes === undefined) return undefined;
  return reports.find(
    (report) =>
      report.unitId !== state.unitId &&
      report.ticket.scope !== "reservation" &&
      withinWindow({ earlier: report.reportedAt, later: state.reportedAt, minutes: windowMinutes }),
  );
}

function widenedUnits(state: CaseState, candidate: RelatedReport): string[] {
  const linkedUnits = state.relatedReports
    .filter(({ ticket }) => ticket.id === candidate.ticket.id)
    .map(({ unitId }) => unitId);
  return [...new Set([...linkedUnits, state.unitId])].toSorted();
}

export function initialScopeEffects(turn: KnownTurn): Effect[] {
  const reports = orderedReports(turn.state);
  const sameUnit = reports.find(
    (report) => report.unitId === turn.state.unitId && report.ticket.scope !== "reservation",
  );
  if (sameUnit !== undefined) {
    const because = "An active ticket covers the same unit and category.";
    return [
      ticketPatch(
        turn,
        {
          kind: "link",
          ticketId: sameUnit.ticket.id,
          dueAt: attachmentDeadline(turn.state, sameUnit.ticket),
        },
        because,
      ),
      ...guestMessage(turn, turn.playbook.guest.progress, because),
    ];
  }

  const candidate = crossUnitCandidate(turn, reports);
  if (candidate === undefined) return [];
  const elapsed = Math.ceil((turn.state.reportedAt - candidate.reportedAt) / minuteMs);
  return [
    {
      ...cause(
        turn,
        `Two units in the same building reported the same category within ${elapsed} ${elapsed === 1 ? "minute" : "minutes"}.`,
      ),
      kind: "scope_approval",
      ticketId: candidate.ticket.id,
      unitIds: widenedUnits(turn.state, candidate),
    },
    ...guestMessage(turn, turn.playbook.guest.ack, "A new case was reported."),
  ];
}

export function scopeDecisionEffects(turn: KnownTurn): Effect[] {
  const { event, state, playbook } = turn;
  if (event.kind !== "scope_decision" || event.decision !== "approve") return [];
  const candidate = crossUnitCandidate(
    turn,
    orderedReports(state).filter((report) => report.ticket.id === event.ticketId),
  );
  if (candidate === undefined) return [];

  const because = "An operator approved linking the case and widening the existing ticket.";
  return [
    ticketPatch(
      turn,
      {
        kind: "widen",
        ticketId: candidate.ticket.id,
        scope: "multi_unit",
        unitIds: widenedUnits(state, candidate),
        dueAt: attachmentDeadline(state, candidate.ticket),
      },
      because,
    ),
    ...guestMessage(turn, playbook.guest.progress, because),
  ];
}

export function timerEffects(turn: KnownTurn): Effect[] {
  const { state, event, playbook } = turn;
  if (state.status !== "open" || state.ticket === undefined || !isActive(state.ticket)) return [];
  return playbook.escalate.flatMap((rule): Effect[] => {
    if (state.escalatedRuleIds.includes(rule.id) || !matches(rule.when, { state, at: event.at }))
      return [];
    return [
      {
        ...cause(turn, `Escalation rule ${rule.id} matched.`),
        kind: "escalation",
        ruleId: rule.id,
        team: rule.team,
      },
    ];
  });
}

export function completionEffects(turn: KnownTurn): Effect[] {
  const { state, event, playbook } = turn;
  const ticket = state.ticket;
  if (ticket === undefined || ticket.status === "merged" || ticket.status === "cancelled")
    return [];
  if (event.kind === "technician_done" && state.status === "open") {
    const because = "The technician reported the work complete.";
    const ticketEffects =
      ticket.status === "done" || ticket.status === "confirmed"
        ? []
        : [ticketPatch(turn, { kind: "status", ticketId: ticket.id, status: "done" }, because)];
    const confirmation = guestMessage(turn, playbook.guest.confirm, because);
    if (confirmation.length === 0) {
      const reason = "The guest confirmation prompt could not be rendered.";
      return [
        ...ticketEffects,
        { ...cause(turn, reason), kind: "handover", team: "operations", reason },
      ];
    }
    return [
      ...ticketEffects,
      { ...cause(turn, because), kind: "case_status", status: "awaiting_confirmation" },
      ...confirmation,
    ];
  }

  if (event.kind !== "guest_confirmation" || state.status !== "awaiting_confirmation") return [];
  if (event.fixed) {
    const because = "The guest confirmed the issue was fixed.";
    return [
      { ...cause(turn, because), kind: "case_status", status: "confirmed" },
      ...guestMessage(turn, playbook.guest.resolved, because),
    ];
  }

  const because = "The guest reported that the issue persists.";
  return [
    ticketPatch(turn, { kind: "status", ticketId: ticket.id, status: "open" }, because),
    { ...cause(turn, because), kind: "case_status", status: "open" },
    ...guestMessage(turn, playbook.guest.progress, because),
  ];
}
