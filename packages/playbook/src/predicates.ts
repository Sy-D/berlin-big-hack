import { z } from "zod";
import { isActive, minutesSchema } from "./case.js";
import type { CaseState, RelatedReport } from "./case.js";

export const predicateSchema = z.discriminatedUnion("name", [
  z.strictObject({
    name: z.literal("reports_in_building"),
    windowMinutes: minutesSchema,
    min: z.int().min(2),
  }),
  z.strictObject({ name: z.literal("no_ack"), minutes: minutesSchema }),
  z.strictObject({ name: z.literal("unresolved_for"), minutes: minutesSchema }),
  z.strictObject({ name: z.literal("outside_temp_below"), celsius: z.number() }),
]);

export type Predicate = z.infer<typeof predicateSchema>;

export const minuteMs = 60_000;

function category(caseType: string | undefined): string | undefined {
  return caseType?.split(".")[0];
}

export function buildingReports(state: CaseState): RelatedReport[] {
  return state.relatedReports.filter(
    (report) =>
      report.caseId !== state.id &&
      report.buildingId === state.buildingId &&
      category(report.caseType) === category(state.caseType) &&
      isActive(report.ticket),
  );
}

type Window = { earlier: number; later: number; minutes: number };

export function withinWindow({ earlier, later, minutes }: Window): boolean {
  const elapsed = later - earlier;
  return elapsed >= 0 && elapsed <= minutes * minuteMs;
}

type PredicateContext = { state: CaseState; at: number };

export function matches(predicate: Predicate, { state, at }: PredicateContext): boolean {
  switch (predicate.name) {
    case "reports_in_building": {
      const recent = (earlier: number) =>
        withinWindow({ earlier, later: at, minutes: predicate.windowMinutes });
      const reports = buildingReports(state).filter((report) => recent(report.reportedAt));
      const count = new Set(reports.map((report) => report.caseId)).size;
      return count + Number(recent(state.reportedAt)) >= predicate.min;
    }
    case "no_ack":
      return (
        state.ticket !== undefined &&
        isActive(state.ticket) &&
        state.ticket.acknowledgedAt === undefined &&
        at - (state.ticket.ackStartedAt ?? state.ticket.openedAt) >= predicate.minutes * minuteMs
      );
    case "unresolved_for":
      return (
        state.ticket !== undefined &&
        isActive(state.ticket) &&
        at - state.ticket.openedAt >= predicate.minutes * minuteMs
      );
    case "outside_temp_below":
      return state.outsideTempC !== undefined && state.outsideTempC < predicate.celsius;
  }
}
