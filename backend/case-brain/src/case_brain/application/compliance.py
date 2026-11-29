"""Does the agentic system stay inside its guardrails? Every limit measured from the event log, one row each.

A row says what the limit is, what was measured, whether every run or ticket stayed within it, and who enforces it:
`code` (a guard blocks the step or caps the search, so a breach means a bug), `fallback` (the run switches to the
deterministic path when the limit is reached; the meter can overshoot by the last call), or `target` (measured
only, nothing stops it). Served by GET /api/guardrails/compliance and shown on the Ask page.
"""

from datetime import datetime

from case_brain.domain.case import current
from case_brain.domain.events import Event
from case_brain.domain.guardrails import Guardrails
from case_brain.domain.money import compensation_paid, live_jobs, repair_spend, ticket_money


def _row(key: str, label: str, limit, measured, ok: bool, detail: str, enforced: str) -> dict:
    return {
        "key": key,
        "label": label,
        "limit": limit,
        "measured": measured,
        "ok": ok,
        "detail": detail,
        "enforced": enforced,
    }


def compliance(events: list[Event], rails: Guardrails, day: str, compensation_limit: float) -> dict:
    runs = [e.payload for e in events if e.type == "budget.status"]
    r = rails.run
    rows = []
    for key, label, field, limit in (
        ("run_seconds", "Time per run", "seconds", r.max_seconds),
        ("run_tokens", "Tokens per run", "tokens", r.max_tokens),
        ("run_cost", "AI cost per run (USD)", "cost_usd", r.max_cost_usd),
    ):
        over = [m for m in runs if float(m.get(field) or 0) > limit]
        top = max((float(m.get(field) or 0) for m in runs), default=0)
        rows.append(
            _row(
                key,
                label,
                limit,
                round(top, 4),
                not over,
                f"{len(runs) - len(over)} of {len(runs)} runs within; highest {top:g}",
                "fallback",
            )
        )
    trips = [e for e in events if e.type == "guardrail.tripped"]
    rows.append(
        _row(
            "fallbacks",
            "Runs that hit a limit and fell back to rules",
            0,
            len({e.run_id for e in trips}),
            True,
            f"{len(trips)} trip(s) in {len({e.run_id for e in trips})} run(s); the run still answered",
            "fallback",
        )
    )

    cases = list(dict.fromkeys(e.case_id for e in events if e.case_id and e.type == "case.opened"))
    by_case = {cid: [e for e in events if e.case_id == cid] for cid in cases}
    over_budget, lowered, max_jobs, over_jobs, comp, over_comp, rebooked = [], [], 0, [], 0.0, [], []
    for cid, evs in by_case.items():
        view = current(cid, evs)
        default = rails.ticket_budget_eur.get(view.priority or "", 0)
        # the agent breaks the ticket budget only if a commitment (job or compensation) goes over the budget in
        # force at that moment; ops lowering the budget below what is already committed is listed apart
        for i, e in enumerate(evs):
            committing = e.type == "job.created" or (
                e.type == "step.executed" and e.payload.get("step") == "propose_compensation"
            )
            if committing:
                budget_then, committed_then = ticket_money(evs[: i + 1], default)
                if committed_then > budget_then:
                    over_budget.append(cid)
                    break
        budget, committed = ticket_money(evs, default)
        if committed > budget and cid not in over_budget:
            lowered.append(cid)
        n = len(live_jobs(evs))
        max_jobs = max(max_jobs, n)
        if n > rails.spend.max_jobs_per_ticket:
            over_jobs.append(cid)
        paid = compensation_paid(evs)
        comp = max(comp, paid)
        if paid > rails.spend.compensation_per_ticket_eur:
            over_comp.append(cid)
        drops = [(e.payload.get("vendor_id"), e.seq) for e in evs if e.type == "job.disrupted"]
        if any(
            j.type == "job.created" and j.payload.get("vendor_id") == v and j.seq > seq
            for v, seq in drops
            if v
            for j in evs
        ):
            rebooked.append(cid)
    rows.append(
        _row(
            "ticket_budget",
            "Money per ticket (jobs and compensation)",
            "P1-P4: " + ", ".join(f"{k} {v:g}" for k, v in rails.ticket_budget_eur.items()),
            len(over_budget),
            not over_budget,
            f"{len(cases) - len(over_budget)} of {len(cases)} tickets within their budget at every booking"
            + (
                f"; {len(lowered)} had the budget lowered below what was already booked (a person decides)"
                if lowered
                else ""
            ),
            "code",
        )
    )
    daily = rails.spend.daily_repair_budget_eur
    spent = repair_spend(events, day)
    rows.append(
        _row(
            "daily_repair_budget",
            f"Repairs booked on {day} over all tickets (EUR)",
            daily or "no limit",
            spent,
            not daily or spent <= daily,
            f"{spent:g} of {daily:g} EUR" + (f", {daily - spent:g} left" if daily and spent <= daily else "")
            if daily
            else f"{spent:g} EUR, no daily limit set",
            "code",
        )
    )
    rows.append(
        _row(
            "jobs_per_ticket",
            "Live jobs per ticket",
            rails.spend.max_jobs_per_ticket,
            max_jobs,
            not over_jobs,
            f"most on one ticket: {max_jobs}; {len(over_jobs)} ticket(s) over",
            "code",
        )
    )
    rows.append(
        _row(
            "compensation_per_ticket",
            "Compensation the agent paid per ticket (EUR)",
            rails.spend.compensation_per_ticket_eur,
            comp,
            not over_comp,
            f"highest on one ticket: {comp:g} EUR (single payment limit {compensation_limit:g} EUR)",
            "code",
        )
    )
    rows.append(
        _row(
            "no_rebook_after_dropout",
            "A vendor that dropped out is not booked again on the ticket",
            0,
            len(rebooked),
            not rebooked,
            f"{len(rebooked)} ticket(s) rebooked a vendor after its drop-out",
            "code",
        )
    )
    target = rails.tickets.first_reply_target_minutes
    late = []
    for cid, evs in by_case.items():
        view = current(cid, evs)
        if view.opened_at and view.first_reply_at:
            mins = (
                datetime.fromisoformat(view.first_reply_at) - datetime.fromisoformat(view.opened_at)
            ).total_seconds() / 60
            if mins > target:
                late.append(cid)
    rows.append(
        _row(
            "first_reply",
            "First reply to the guest (minutes)",
            target,
            len(late),
            not late,
            f"{len(cases) - len(late)} of {len(cases)} tickets answered within {target} min",
            "target",
        )
    )
    leaks = [e for e in events if e.type == "guard.blocked" and e.actor == "leak_filter"]
    rows.append(
        _row(
            "leak_filter",
            "Replies with a code or contact data (replaced before sending)",
            0,
            len(leaks),
            True,
            f"{len(leaks)} draft(s) caught and replaced by the template; none reached a guest",
            "code",
        )
    )
    handed = [e for e in events if e.type == "guard.blocked" and e.actor != "leak_filter"]
    money_handed = [
        e
        for e in handed
        if "budget" in str(e.payload.get("reason", "")) or "compensation" in str(e.payload.get("reason", ""))
    ]
    return {
        "day": day,
        "runs": len(runs),
        "tickets": len(cases),
        "within": all(row["ok"] for row in rows),
        "rows": rows,
        "handed_to_a_person": {"steps": len(handed), "for_money": len(money_handed)},
    }
