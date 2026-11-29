"""Who is busy until when: one calendar for every resource that does work, built from the event log.

A resource is anyone the dispatcher can send: a vendor's technician, Arbio's own on-call staff, a cleaning or pest
control partner (all listed in vendors.yaml). Bookings come from three places, so the same rule works for every kind
of task, not only technicians:

- jobs the brain booked (`job.created` with `vendor_id`, from `eta` for the category's estimated hours, or to `end`);
- jobs the morning check assigned to a person (`job.created` with `assignee`, `start` and `end`), matched to a
  resource by name;
- outside bookings written as `resource.booked` (a vendor's own calendar; the stress lab's busy worlds).

A resource that dropped out of a job (`job.disrupted`) is not offered again on the day of that job, whichever day
that is (`out` when it is today, `out_days` for any day; `free_slot` skips those days). `free_slot`
finds the first start at or after now plus travel that lies inside a working window, leaves room for travel after the
previous booking, and finishes before the window closes.
"""

from dataclasses import dataclass, field
from datetime import datetime, timedelta

from .events import Event

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


@dataclass
class Calendar:
    busy: dict[str, list[tuple[datetime, datetime, str]]] = field(default_factory=dict)
    out: dict[str, str] = field(default_factory=dict)  # resource id -> why it is not offered today
    out_days: dict[str, set] = field(default_factory=dict)  # resource id -> days it dropped a job (not offered)

    def add(self, rid: str, start: datetime, end: datetime, what: str) -> None:
        if end > start:
            self.busy.setdefault(rid, []).append((start, end, what))

    def day(self, rid: str, now: datetime) -> list[tuple[datetime, datetime, str]]:
        return sorted(b for b in self.busy.get(rid, []) if b[0].date() == now.date())

    def load(self, rid: str, now: datetime) -> dict:
        """Today's load: jobs, booked hours, and until when the resource is busy from now on."""
        today = self.day(rid, now)
        ahead = [b for b in today if b[1] > now]
        return {
            "jobs_today": len(today),
            "booked_hours_today": round(sum((e - s).total_seconds() for s, e, _ in today) / 3600, 2),
            "busy_until": max(e for _, e, _ in ahead).isoformat() if ahead else None,
        }


def _hours(category: str, directory: dict) -> float:
    est = directory["estimated_hours"]
    return float(est.get(category or "", est["default"]))


def _dt(value) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value)) if value else None
    except ValueError:
        return None


def calendar(events: list[Event], directory: dict, now: datetime) -> Calendar:
    cal = Calendar()
    by_name = {v["name"].lower(): v["id"] for v in directory["vendors"]}
    vendor_of_job: dict[str, str] = {}
    job_day: dict[str, object] = {}  # the operational day each job was planned for
    for e in events:
        p = e.payload
        if e.type == "job.created":
            rid = p.get("vendor_id") or by_name.get(str(p.get("assignee") or "").lower())
            start = _dt(p.get("eta")) or _dt(p.get("start"))
            if not rid or not start:
                continue
            end = _dt(p.get("end")) or start + timedelta(hours=_hours(p.get("category"), directory))
            cal.add(rid, start, end, str(p.get("title") or p.get("category") or "job"))
            if p.get("job_id"):
                vendor_of_job[p["job_id"]] = rid
                job_day[p["job_id"]] = start.date()
        elif e.type == "resource.booked":
            start, end = _dt(p.get("start")), _dt(p.get("end"))
            if p.get("resource_id") and start and end:
                cal.add(p["resource_id"], start, end, str(p.get("title") or "booked"))
    for e in events:
        if e.type == "job.disrupted":
            p = e.payload
            rid = p.get("vendor_id") or vendor_of_job.get(p.get("job_id") or "")
            # out on the day of the job it dropped (operational time), not on the day the event was recorded:
            # the brain runs on the snapshot clock, while event timestamps are wall-clock time
            day = job_day.get(p.get("job_id") or "")
            if rid and day is not None:
                cal.out_days.setdefault(rid, set()).add(day)
            if rid and (day is None or day == now.date()):
                cal.out[rid] = f"dropped out of a job today ({p.get('kind', 'unknown')})"
                # the job it dropped no longer blocks its calendar; it is not offered again today anyway
                cal.busy[rid] = [b for b in cal.busy.get(rid, []) if vendor_of_job.get(p.get("job_id") or "") != rid]
    return cal


def _hm(s: str) -> tuple[int, int]:
    h, m = s.split(":")
    return int(h), int(m)


def free_slot(
    windows: list[dict],
    busy: list[tuple[datetime, datetime, str]],
    now: datetime,
    travel_min: int,
    hours: float,
    skip_days: set | frozenset = frozenset(),
) -> tuple[datetime, datetime, dict] | None:
    """Earliest (start, finish, window) within 7 days for a job of `hours`, after travel and existing bookings,
    on none of `skip_days` (days the resource dropped out of a job)."""
    need = timedelta(hours=hours)
    travel = timedelta(minutes=travel_min)
    for day in range(8):
        d = now + timedelta(days=day)
        if d.date() in skip_days:
            continue
        for w in windows:
            if DAYS[d.weekday()] not in w["days"]:
                continue
            w_start = d.replace(hour=_hm(w["from"])[0], minute=_hm(w["from"])[1], second=0, microsecond=0)
            w_end = d.replace(hour=_hm(w["to"])[0], minute=_hm(w["to"])[1], second=0, microsecond=0)
            first = max(w_start, now + travel) if day == 0 else w_start
            # candidates: the first moment of the window, and the end of every booking plus travel
            starts = sorted({first, *(e + travel for _, e, _ in busy if first <= e + travel <= w_end)})
            for s in starts:
                f = s + need
                if f <= w_end and not any(s < b_end and f > b_start for b_start, b_end, _ in busy):
                    return s, f, w
    return None
