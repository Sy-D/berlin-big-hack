"""Vendor booking: search the directory for a job within what is left of the ticket budget and of the day's
repair budget (guardrails `spend.daily_repair_budget_eur`, over all tickets), whichever is tighter."""

from case_brain.application.pipeline.context import RunContext
from case_brain.domain import vendors
from case_brain.domain.money import repair_spend
from case_brain.infrastructure.data_pack import pack, snapshot_now
from case_brain.infrastructure.guardrail_store import guardrails


def day_left(ctx: RunContext) -> float | None:
    """Repair money left today over all tickets, or None without a daily limit."""
    budget = guardrails().spend.daily_repair_budget_eur
    if not budget:
        return None
    return round(budget - repair_spend(ctx.store.list(), snapshot_now().date().isoformat()), 2)


def book_vendor(
    ctx: RunContext,
    category: str,
    city: str,
    prio: str,
    money_left: float,
    exclude: set[str],
    unit_id: str | None = None,
) -> tuple[vendors.Option | None, str]:
    """(vendor or None, blocked reason or ''). No options at all means the internal team takes the job. A vendor who
    already repaired the flat is preferred for urgent work when it can still come the same day."""
    ticket_left, today_left = money_left, day_left(ctx)
    if today_left is not None and today_left < money_left:
        money_left = max(0.0, today_left)  # the daily repair budget is the tighter limit
    chosen, options = vendors.search(
        category,
        city,
        snapshot_now(),
        priority=prio,
        budget_left=money_left,
        exclude=exclude,
        known=pack().past_vendors(unit_id),
    )
    if not options:
        return None, ""
    ctx.emit(
        "vendor.search",
        "dispatcher",
        f"{len(options)} option(s) for a {category} job, {money_left:.0f} EUR left: "
        + (f"chose {chosen.name} ({chosen.why})" if chosen else "none fits"),
        {
            "category": category,
            "budget_left_eur": money_left,
            "chosen": chosen.vendor_id if chosen else None,
            "options": [o.to_dict() for o in options],
            "ticket_left_eur": ticket_left,
            "day_left_eur": today_left,
        },
    )
    if chosen:
        return chosen, ""
    priced = [o for o in options if o.available and o.est_cost_eur is not None]
    if priced:
        cheapest = min(priced, key=lambda o: o.est_cost_eur)
        which = "the daily repair budget" if money_left < ticket_left else "the ticket budget"
        return None, (
            f"no vendor fits {which} (cheapest {cheapest.name} about {cheapest.est_cost_eur:.0f} EUR, "
            f"{money_left:.0f} EUR left): needs human approval for more budget"
        )
    return None, "no vendor available in the next 7 days: needs a human decision"


def job_payload(job_id: str, team: str, category: str, title: str, vendor: vendors.Option | None, **extra) -> dict:
    """The `job.created` payload, with or without an external vendor."""
    return {
        "job_id": job_id,
        **({"replaces": extra.pop("replaces")} if "replaces" in extra else {}),
        "team": team,
        "category": category,
        "title": title,
        "sla_minutes": extra.pop("sla_minutes"),
        "due": extra.pop("due"),
        "vendor_id": vendor.vendor_id if vendor else None,
        "vendor": vendor.name if vendor else None,
        "eta": vendor.eta if vendor else None,
        "est_cost_eur": vendor.est_cost_eur if vendor else 0,
        "price_assumed": vendor.assumed_price if vendor else False,
        "booked_on": snapshot_now().date().isoformat(),  # the operational day the money is committed
        **extra,
    }
