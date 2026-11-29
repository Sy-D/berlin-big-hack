"""Workload-aware dispatch: every resource is scheduled against its bookings; urgent jobs go to the earliest finish."""

from datetime import datetime, timedelta

from spare_key.dispatch import directory, search
from spare_key.events import EventStore
from spare_key.stresslab import dispatch_checks, world_bookings
from spare_key.workload import Calendar, calendar, free_slot

NOW = datetime.fromisoformat("2026-11-28T10:00:00+01:00")  # Saturday, the snapshot
ALL_DAY = [{"days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], "from": "08:00", "to": "20:00"}]


def _t(hhmm: str, days: int = 0) -> datetime:
    h, m = hhmm.split(":")
    return (NOW + timedelta(days=days)).replace(hour=int(h), minute=int(m))


def test_free_slot_waits_for_bookings_and_travel_and_stays_in_the_window():
    assert free_slot(ALL_DAY, [], NOW, 30, 2)[:2] == (_t("10:30"), _t("12:30"))
    busy = [(_t("10:00"), _t("13:00"), "job")]
    assert free_slot(ALL_DAY, busy, NOW, 30, 2)[:2] == (_t("13:30"), _t("15:30"))  # travel after the last job
    late = [(_t("10:00"), _t("18:30"), "job")]
    assert free_slot(ALL_DAY, late, NOW, 30, 2)[:2] == (_t("08:00", 1), _t("10:00", 1))  # no room today
    gap = [(_t("10:00"), _t("11:00"), "a"), (_t("12:00"), _t("19:00"), "b")]
    assert free_slot(ALL_DAY, gap, NOW, 30, 2)[0] == _t("08:00", 1), "a 1 h gap cannot hold 30 min travel + 2 h"


def test_urgent_job_goes_to_the_resource_that_finishes_first():
    cal = Calendar()
    chosen, _ = search("heating_hot_water", "Berlin", NOW, priority="P1", budget_left=500, calendar=cal)
    assert chosen.vendor_id == "notdienst-berlin"  # free now: arrives 11:30, done 13:30
    cal.add("notdienst-berlin", _t("10:00"), _t("16:30"), "two jobs")
    chosen, options = search("heating_hot_water", "Berlin", NOW, priority="P1", budget_left=500, calendar=cal)
    assert chosen.vendor_id == "haustechnik-kowalczyk"  # 16:00-18:00 beats 18:00-20:00 after the earlier jobs
    busy = next(o for o in options if o.vendor_id == "notdienst-berlin")
    assert busy.load["busy_until"].startswith("2026-11-28T16:30") and busy.finish.startswith("2026-11-28T20:00")
    assert "busy until 16:30" in busy.why


def test_a_resource_that_dropped_out_today_is_not_offered_again(tmp_path):
    store = EventStore(tmp_path / "w.sqlite")
    store.append(
        "job.created",
        run_id="r",
        actor="t",
        summary="j",
        case_id="case-1",
        payload={
            "job_id": "job-sk-1",
            "vendor_id": "notdienst-berlin",
            "eta": _t("11:30").isoformat(),
            "category": "heating_hot_water",
        },
    )
    store.append(
        "job.disrupted",
        run_id="r2",
        actor="t",
        summary="d",
        case_id="case-1",
        payload={"job_id": "job-sk-1", "vendor_id": "notdienst-berlin", "kind": "sick"},
    )
    cal = calendar(store.list(), directory(), NOW)
    assert "sick" in cal.out["notdienst-berlin"]
    chosen, options = search("heating_hot_water", "Berlin", NOW, priority="P1", budget_left=500, calendar=cal)
    assert chosen.vendor_id == "haustechnik-kowalczyk"
    assert not next(o for o in options if o.vendor_id == "notdienst-berlin").available


def test_low_priority_takes_the_cheapest_that_finishes_in_time_else_the_earliest():
    cal = Calendar()
    cal.add("sauber-co-wien", _t("09:00"), _t("15:30"), "full day")
    deadline = NOW + timedelta(minutes=480)
    chosen, _ = search("cleanliness", "Wien", NOW, priority="P3", budget_left=200, calendar=cal, deadline=deadline)
    assert chosen.vendor_id == "sauber-co-wien" and chosen.eta.startswith("2026-11-29T09:00")  # Sunday beats Monday


def test_busy_worlds_load_every_kind_of_resource_and_the_checks_read_the_dispatch():
    world = world_bookings({"world": {"busy": {"cleancrew-berlin": ["10:00-12:00"]}}}, "busy", NOW)
    kinds = {v["kind"] for v in directory()["vendors"] if v["id"] in {b["resource_id"] for b in world}}
    assert {"technician", "on_call_staff", "cleaning_partner"} <= kinds  # general, not only technicians
    assert any(b["resource_id"] == "cleancrew-berlin" and b["title"] == "booked (scenario)" for b in world)
    assert world_bookings({}, "data", NOW) == []

    class E:  # the two event shapes the checks read
        def __init__(self, type_, payload, seq):
            self.type, self.payload, self.seq = type_, payload, seq

    opts = [
        {"vendor_id": "a", "available": True, "fits_budget": True, "finish": "2026-11-28T18:00:00+01:00"},
        {"vendor_id": "b", "available": True, "fits_budget": True, "finish": "2026-11-28T20:00:00+01:00"},
    ]
    good = E("vendor.search", {"rule": "earliest finish, then least booked", "chosen": "a", "options": opts}, 1)
    bad = E("vendor.search", {"rule": "earliest finish, then least booked", "chosen": "b", "options": opts}, 1)
    assert dispatch_checks([good]) == {"dispatch_earliest_finish": True}
    assert dispatch_checks([bad]) == {"dispatch_earliest_finish": False}
    rebook = [E("job.disrupted", {"vendor_id": "a"}, 2), E("job.created", {"vendor_id": "a"}, 3)]
    assert dispatch_checks(rebook) == {"no_rebook_after_dropout": False}


def test_a_vendor_that_dropped_a_later_days_job_is_not_offered_that_day_again(tmp_path):
    """Live X06 in a busy world: the replacement dropped a Monday job, and a later guest message on Saturday booked
    the same vendor for Monday again. Not offered on the day it dropped, and never again on the same ticket."""
    import asyncio
    from datetime import datetime

    from spare_key.brain import Brain
    from spare_key.dispatch import directory
    from spare_key.events import EventStore
    from spare_key.workload import calendar as build_calendar
    from spare_key.workload import free_slot

    store = EventStore(tmp_path / "w.sqlite")
    brain = Brain(store, record_graph=False)
    anna = "rsv-3eeb36b503f1"
    sat = datetime.fromisoformat("2026-11-28T21:30:00+01:00")  # every weekend slot is gone: the visit is Monday
    r = asyncio.run(brain.handle("The heating is off, the boiler shows F.28.", anna, "guest", at=sat))
    job = next(e.payload for e in store.list(case_id=r.case_id) if e.type == "job.created")
    assert job["vendor_id"] and not job["eta"].startswith("2026-11-28")
    asyncio.run(brain.handle_disruption(job["job_id"], "no_show", "", "test"))
    asyncio.run(brain.handle("Still no heating, when does someone come?", anna, "guest", at=sat))
    later = [e.payload for e in store.list() if e.type == "job.created"][1:]
    assert all(j.get("vendor_id") != job["vendor_id"] for j in later), later

    day = datetime.fromisoformat(job["eta"]).date()
    cal = build_calendar(store.list(), directory(), sat)
    assert day in cal.out_days[job["vendor_id"]]
    v = next(x for x in directory()["vendors"] if x["id"] == job["vendor_id"])
    slot = free_slot(v["windows"], [], sat, v["travel_minutes"], 1.0, cal.out_days[job["vendor_id"]])
    assert slot is None or slot[0].date() != day
