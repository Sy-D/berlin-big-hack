import { evaluate, executeStep } from "./engine.js";
import { outcomeSchema, playbookSchema } from "./playbook.js";
import type { Example, Outcome, Playbook } from "./playbook.js";

type FailedExample = { id: string; expected: Outcome; actual: Outcome };
type Publication =
  | { kind: "published"; playbook: Playbook & { status: "live" } }
  | { kind: "failed"; failures: FailedExample[] };

function runExample(playbook: Playbook, { state, event, choice }: Example): Outcome {
  const turn = { playbook, state, event };
  const evaluation = evaluate(turn);
  if (choice === undefined) return { ...evaluation, selection: "none" };
  const result = executeStep(turn, choice);
  return {
    allowedStepIds: evaluation.allowedStepIds,
    effects: result.kind === "applied" ? result.effects : evaluation.effects,
    selection: result.kind,
  };
}

function sameOutcome(first: Outcome, second: Outcome): boolean {
  return JSON.stringify(outcomeSchema.parse(first)) === JSON.stringify(outcomeSchema.parse(second));
}

export function publish(document: Playbook): Publication {
  const playbook = playbookSchema.parse(document);
  const failures = playbook.tests.flatMap((example): FailedExample[] => {
    const actual = runExample(playbook, example);
    return sameOutcome(example.expect, actual)
      ? []
      : [{ id: example.id, expected: example.expect, actual }];
  });
  return failures.length === 0
    ? { kind: "published", playbook: { ...playbook, status: "live" } }
    : { kind: "failed", failures };
}

type Replay = { baseline: Playbook; candidate: Playbook };
type Change = { id: string; before: Outcome; after: Outcome };

export function replay({ baseline, candidate }: Replay) {
  const before = playbookSchema.parse(baseline);
  const after = playbookSchema.parse(candidate);
  if (before.caseType !== after.caseType)
    throw new Error("Replay requires versions of the same case type");

  const changed = before.tests.flatMap((example): Change[] => {
    const previous = runExample(before, example);
    const next = runExample(after, example);
    return sameOutcome(previous, next) ? [] : [{ id: example.id, before: previous, after: next }];
  });
  return { total: before.tests.length, changed };
}
