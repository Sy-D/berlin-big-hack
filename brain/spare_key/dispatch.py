"""Vendor search under a ticket budget. Deterministic: the planner says *that* a job is needed, this module says
*who* can do it, *when* and *for how much*, and refuses options that do not fit the money left on the ticket.

Every resource is scheduled against its calendar (workload.py): working windows, jobs already booked, travel after
the previous job, and the job's estimated hours. A resource that dropped out of a job today is not offered.

Choice: P1/P2 take the option that finishes first (so the resource is free for the next task soonest), then the least
booked hours today, then price. P3/P4 take the cheapest option that still finishes before the deadline, else the one
that finishes first. Every option considered is returned with its load, start, finish and the reason it was kept or
dropped, so the trace shows the search, not only the winner."""

from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from functools import cache
from pathlib import Path

import yaml

from .workload import Calendar, free_slot

PATH = Path(__file__).with_name("vendors.yaml")
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


@cache
def directory() -> dict:
    return yaml.safe_load(PATH.read_text(encoding="utf-8"))


def supervisor_for(team: str) -> dict:
    sup = directory()["supervisors"]
    key = next((k for k in sup if team and team.startswith(k)), None)
    return sup.get(key or "default", sup["default"])


@dataclass
class Option:
    vendor_id: str
    name: str
    team: str
    available: bool
    eta: str | None
    est_cost_eur: float | None
    fits_budget: bool
    assumed_price: bool
    why: str
    finish: str | None = None
    travel_minutes: int | None = None
    load: dict = field(default_factory=dict)  # jobs_today, booked_hours_today, busy_until
    kind: str = ""

    def to_dict(self) -> dict:
        return asdict(self)


def _hm(s: str) -> tuple[int, int]:
    h, m = s.split(":")
    return int(h), int(m)


def price(vendor: dict, category: str, window: dict) -> float:
    hours = directory()["estimated_hours"].get(category, directory()["estimated_hours"]["default"])
    call_out = window.get("surcharge_call_out_eur", vendor["call_out_eur"])
    return round(float(call_out) + hours * float(vendor["hourly_eur"]), 2)


def fmt_when(t: datetime, now: datetime) -> str:
    day = "today" if t.date() == now.date() else "tomorrow" if t.date() == (now + timedelta(days=1)).date() else None
    return f"{day} {t:%H:%M}" if day else f"{t:%a %d %b %H:%M}"


def search(
    category: str,
    city: str,
    now: datetime,
    *,
    priority: str,
    budget_left: float | None,
    exclude: set[str] = frozenset(),
    calendar: Calendar | None = None,
    deadline: datetime | None = None,
) -> tuple[Option | None, list[Option]]:
    cal = calendar or Calendar()
    hours = directory()["estimated_hours"].get(category, directory()["estimated_hours"]["default"])
    options: list[tuple[datetime | None, Option]] = []
    for v in directory()["vendors"]:
        if category not in v["categories"] or v["city"].lower() != (city or "").lower():
            continue
        load = cal.load(v["id"], now)
        base = {"travel_minutes": v["travel_minutes"], "load": load, "kind": v.get("kind", "")}
        out_why = "dropped out" if v["id"] in exclude else cal.out.get(v["id"])
        if out_why:
            options.append(
                (None, Option(v["id"], v["name"], v["team"], False, None, None, False, v["assumed"], out_why, **base))
            )
            continue
        slot = free_slot(
            v["windows"], cal.busy.get(v["id"], []), now, v["travel_minutes"], hours, cal.out_days.get(v["id"], set())
        )
        if not slot:
            options.append(
                (None, Option(v["id"], v["name"], v["team"], False, None, None, False, v["assumed"], "no slot", **base))
            )
            continue
        start, finish, window = slot
        cost = price(v, category, window)
        fits = budget_left is None or cost <= budget_left
        busy = (
            f"busy until {datetime.fromisoformat(load['busy_until']):%H:%M} with {load['jobs_today']} job(s) today, "
            if load["busy_until"]
            else "free now, "
        )
        why = (
            busy
            + f"starts {fmt_when(start, now)} after {v['travel_minutes']} min travel, finishes {finish:%H:%M}, "
            + f"about {cost:.0f} EUR"
            + (" (price assumed)" if v["assumed"] else "")
            + ("" if fits else f"; over the {budget_left:.0f} EUR budget left")
        )
        options.append(
            (
                finish,
                Option(
                    v["id"],
                    v["name"],
                    v["team"],
                    True,
                    start.isoformat(),
                    cost,
                    fits,
                    v["assumed"],
                    why,
                    finish=finish.isoformat(),
                    **base,
                ),
            )
        )
    usable = [(f, o) for f, o in options if o.available and o.fits_budget]
    if priority in ("P1", "P2"):
        usable.sort(key=lambda x: (x[0], x[1].load.get("booked_hours_today", 0), x[1].est_cost_eur))
    else:
        in_time = [u for u in usable if deadline is None or u[0] <= deadline]
        rest = [u for u in usable if u not in in_time]
        in_time.sort(key=lambda x: (x[1].est_cost_eur, x[0]))
        rest.sort(key=lambda x: (x[0], x[1].est_cost_eur))
        usable = in_time + rest
    chosen = usable[0][1] if usable else None
    return chosen, [o for _, o in options]
