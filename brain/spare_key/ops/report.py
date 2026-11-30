"""KPI report: the 14 situations replayed with and without the morning check.

Run: make eval   (or: ARBIO_DATA_DIR=... uv run python -m spare_key.ops.report)
Assumption printed with the numbers: planned jobs are done when the dispatch plan finishes them.
"""

from .replay import replay, summary
from .world import load


def main() -> None:
    w = load()
    rows = []
    for plan in (False, True):
        _, recs = replay(w, plan=plan)
        s = summary(recs)
        rows.append(("with the morning check" if plan else "without it (cases open only when someone writes)", s))
    print("Replay of the 14 situations (73 timed events)")
    for name, s in rows:
        print(
            f"  {name}:\n"
            f"    'if nothing is done' outcomes that happened: {s['bad_outcomes_happened']}"
            f" of {s['bad_outcomes_possible']}\n"
            f"    problems found from the data before any guest wrote: {s['found_before_any_guest_wrote']}"
            f" (median {s['median_lead_hours_of_those']} h ahead)\n"
            f"    events that arrived to a case with a plan: {s['landed_in_planned_case']} of {s['problem_events']}"
        )
    print(f"  assumption: {rows[1][1]['assumption']}")


if __name__ == "__main__":
    main()
