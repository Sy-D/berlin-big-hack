import { isActive, maxInstant, stepChoiceSchema } from "./case.js";
import type { StepChoice } from "./case.js";
import type { Effect } from "./effects.js";
import type { Step } from "./playbook.js";
import { matches, minuteMs } from "./predicates.js";
import {
  cause,
  completionEffects,
  guestMessage,
  guestText,
  initialScopeEffects,
  resolutionDeadline,
  safetyEffects,
  scopeDecisionEffects,
  ticketPatch,
  timerEffects,
} from "./reconcile.js";
import type { KnownTurn, Turn } from "./reconcile.js";

type Evaluation = { allowedStepIds: string[]; effects: Effect[] };
type Execution = { kind: "applied"; effects: Effect[] } | { kind: "rejected" };
type Decision = { steps: Step[]; effects: Effect[] };

function decide(turn: Turn): Decision {
  const { playbook, state, event } = turn;
  const safety = safetyEffects(turn);
  if (safety.some(({ kind }) => kind === "page") || event.at < state.reportedAt)
    return { steps: [], effects: safety };
  if (playbook !== undefined && state.caseType === playbook.caseType) {
    const { steps, effects } = decideKnown({ playbook, state, event });
    return { steps, effects: [...safety, ...effects] };
  }
  if (event.kind !== "reported" || safety.length > 0) return { steps: [], effects: safety };

  const reason = "No playbook matches this case.";
  return {
    steps: [],
    effects: [{ ...cause(turn, reason), kind: "handover", team: "operations", reason }],
  };
}

function allowed(turn: KnownTurn, ids: string[]): Step[] {
  return ids.flatMap((id) => {
    const step = turn.playbook.steps.find((candidate) => candidate.id === id);
    if (
      step === undefined ||
      step.when?.some((condition) => !matches(condition, { state: turn.state, at: turn.event.at }))
    ) {
      return [];
    }
    if (step.kind === "action" && !canRunAction(turn, step)) return [];
    if (
      (step.kind === "ask" || step.kind === "self_help") &&
      guestText(turn, step.text) === undefined
    )
      return [];
    if (step.kind === "self_help" && guestText(turn, step.confirm) === undefined) return [];
    if (step.kind === "ticket" && turn.state.ticket !== undefined && isActive(turn.state.ticket))
      return [];
    return [step];
  });
}

function canRunAction(turn: KnownTurn, step: Extract<Step, { kind: "action" }>): boolean {
  const needsIdentity =
    step.tool === "release_door_code" || step.requires?.includes("verified_identity");
  return !needsIdentity || turn.state.verifiedIdentity;
}

function continueWith(turn: KnownTurn, ids: string[], effects: Effect[] = []): Decision {
  const steps = allowed(turn, ids);
  if (steps.length === 0) {
    const reason = "No eligible playbook step";
    return {
      steps,
      effects: [
        ...effects,
        { ...cause(turn, reason), kind: "handover", team: "operations", reason },
      ],
    };
  }
  return { steps, effects };
}

function decideKnown(turn: KnownTurn): Decision {
  const { event, playbook, state } = turn;
  switch (event.kind) {
    case "reported": {
      if (
        state.status !== "open" ||
        state.ticket !== undefined ||
        state.pending !== undefined ||
        state.pendingScopeTicketId !== undefined
      ) {
        return { steps: [], effects: [] };
      }
      const scope = playbook.defaultScope === "reservation" ? [] : initialScopeEffects(turn);
      return scope.length > 0
        ? { steps: [], effects: scope }
        : continueWith(
            turn,
            playbook.start,
            guestMessage(turn, playbook.guest.ack, "A new case was reported."),
          );
    }
    case "scope_decision": {
      if (
        state.status !== "open" ||
        state.ticket !== undefined ||
        state.pendingScopeTicketId !== event.ticketId
      ) {
        return { steps: [], effects: [] };
      }
      const scope = scopeDecisionEffects(turn);
      if (scope.length > 0) return { steps: [], effects: scope };
      return continueWith(
        turn,
        playbook.start,
        event.decision === "approve"
          ? guestMessage(turn, playbook.guest.ack, "This case will be handled separately.")
          : [],
      );
    }
    case "step_result": {
      if (
        state.status !== "open" ||
        state.pending?.kind !== "result" ||
        state.pending.stepId !== event.stepId
      ) {
        return { steps: [], effects: [] };
      }
      const step = playbook.steps.find(({ id }) => id === event.stepId);
      if (step === undefined || !("next" in step)) return { steps: [], effects: [] };
      const next = step.next[event.outcome];
      if (step.kind === "self_help" && event.outcome === "ok" && next.length === 0) {
        const because = "The guest confirmed that self-help fixed the issue.";
        return {
          steps: [],
          effects: [
            { ...cause(turn, because), kind: "case_status", status: "confirmed" },
            ...guestMessage(turn, playbook.guest.resolved, because),
          ],
        };
      }
      return continueWith(turn, next);
    }
    case "action_approved":
    case "action_decision": {
      if (
        state.status !== "open" ||
        state.pending?.kind !== "approval" ||
        state.pending.stepId !== event.stepId
      ) {
        return { steps: [], effects: [] };
      }
      const step = playbook.steps.find(({ id }) => id === event.stepId);
      if (step?.kind !== "action" || step.autonomy !== "approve") return { steps: [], effects: [] };
      if (event.kind === "action_decision" && event.decision === "decline")
        return continueWith(turn, step.next.fail);
      if (allowed(turn, [step.id]).length === 0) return { steps: [], effects: [] };
      return {
        steps: [],
        effects: [
          {
            ...cause(turn, "An operator approved the action."),
            kind: "action",
            stepId: step.id,
            tool: step.tool,
          },
        ],
      };
    }
    case "timer":
      return { steps: [], effects: timerEffects(turn) };
    case "reservation_changed": {
      const { ticket } = state;
      if (ticket === undefined || !isActive(ticket)) return { steps: [], effects: [] };
      return {
        steps: [],
        effects: [
          ticketPatch(
            turn,
            {
              kind: "deadline",
              ticketId: ticket.id,
              dueAt: resolutionDeadline(state, ticket.resolveDueAt),
            },
            "The next check-in changed.",
          ),
        ],
      };
    }
    case "ticket_progress":
      return {
        steps: [],
        effects:
          state.status === "open" && state.ticket !== undefined && isActive(state.ticket)
            ? guestMessage(turn, playbook.guest.progress, "The work ticket was updated.")
            : [],
      };
    case "technician_done":
    case "guest_confirmation":
      return { steps: [], effects: completionEffects(turn) };
    case "guest_message":
      return { steps: [], effects: [] };
    default: {
      const exhaustive: never = event;
      return exhaustive;
    }
  }
}

function performStep(turn: KnownTurn, step: Step): Effect[] {
  const audit = cause(turn, `Playbook step ${step.id} was selected.`);
  const selected = { ...audit, stepId: step.id };
  switch (step.kind) {
    case "ask": {
      const text = guestText(turn, step.text);
      return text === undefined ? [] : [{ ...selected, kind: "ask", slot: step.slot, text }];
    }
    case "self_help": {
      const text = guestText(turn, step.text);
      const confirm = guestText(turn, step.confirm);
      return text === undefined || confirm === undefined
        ? []
        : [{ ...selected, kind: "self_help", text, confirm }];
    }
    case "lookup":
      return [{ ...selected, kind: "lookup", source: step.source, query: step.query }];
    case "action":
      if (step.autonomy === "approve")
        return [{ ...selected, kind: "action_approval", tool: step.tool }];
      return [{ ...selected, kind: "action", tool: step.tool }];
    case "ticket": {
      const ackDueAt = Math.min(maxInstant, turn.event.at + step.sla.ackMinutes * minuteMs);
      const resolveDueAt = Math.min(maxInstant, turn.event.at + step.sla.resolveMinutes * minuteMs);
      return [
        {
          ...audit,
          kind: "ticket_patch",
          patch: {
            kind: "create",
            team: step.team,
            template: step.template,
            scope: step.scope,
            ackDueAt,
            resolveDueAt,
            dueAt: resolutionDeadline(turn.state, resolveDueAt),
          },
        },
      ];
    }
    case "handover":
      return [{ ...audit, kind: "handover", team: "operations", reason: step.reason }];
    default: {
      const exhaustive: never = step;
      return exhaustive;
    }
  }
}

export function evaluate(turn: Turn): Evaluation {
  const { steps, effects } = decide(turn);
  return { allowedStepIds: steps.map(({ id }) => id), effects };
}

export function executeStep(turn: Turn, choice: StepChoice): Execution {
  const parsed = stepChoiceSchema.safeParse(choice);
  if (!parsed.success || turn.playbook === undefined) return { kind: "rejected" };
  const { steps, effects } = decide(turn);
  const step = steps.find(({ id }) => id === parsed.data.stepId);
  if (step === undefined) return { kind: "rejected" };
  return {
    kind: "applied",
    effects: [...effects, ...performStep({ ...turn, playbook: turn.playbook }, step)],
  };
}
