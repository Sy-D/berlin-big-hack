"""Ticket money: the budget of a case and what is already committed, computed from its events."""

from case_brain.domain.events import Event


def live_jobs(events: list[Event]) -> list[dict]:
    """Jobs that still count: not dropped out and not replaced by a later job."""
    dropped = {e.payload.get("job_id") for e in events if e.type == "job.disrupted"}
    replaced = {e.payload.get("replaces") for e in events if e.type == "job.created"}
    return [e.payload for e in events if e.type == "job.created" and e.payload.get("job_id") not in dropped | replaced]


def repair_spend(events: list[Event], day: str) -> float:
    """What the technicians and vendors booked on an operational day cost (jobs that were not dropped).
    Jobs without `booked_on` (older events) count for every day, so the limit errs on the safe side."""
    dropped = {e.payload.get("job_id") for e in events if e.type == "job.disrupted"}
    return round(
        sum(
            float(e.payload.get("est_cost_eur") or 0)
            for e in events
            if e.type == "job.created"
            and e.payload.get("job_id") not in dropped
            and e.payload.get("booked_on", day) == day
        ),
        2,
    )


def compensation_paid(events: list[Event]) -> float:
    """Compensation the agent executed on a ticket, over all turns."""
    return round(
        sum(
            float((e.payload.get("args") or {}).get("amount_eur") or 0)
            for e in events
            if e.type == "step.executed" and e.payload.get("step") == "propose_compensation"
        ),
        2,
    )


def ticket_money(events: list[Event], default_budget: float) -> tuple[float, float]:
    """(budget, committed). Budget: the latest `budget.set`, else the priority default.
    Committed: estimated cost of jobs that were not disrupted, plus executed compensation."""
    budget = float(default_budget)
    for e in events:
        if e.type == "budget.set":
            budget = float(e.payload["budget_eur"])
    disrupted = {e.payload.get("job_id") for e in events if e.type == "job.disrupted"}
    committed = sum(
        float(e.payload.get("est_cost_eur") or 0)
        for e in events
        if e.type == "job.created" and e.payload.get("job_id") not in disrupted
    )
    committed += sum(
        float((e.payload.get("args") or {}).get("amount_eur") or 0)
        for e in events
        if e.type == "step.executed" and e.payload.get("step") == "propose_compensation"
    )
    return budget, round(committed, 2)
