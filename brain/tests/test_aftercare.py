"""After the visit: a case is solved only when the guest confirms the fix (HOW_WE_WORK.md); no answer is not a yes."""

import asyncio
from datetime import datetime, timedelta

from spare_key import aftercare
from spare_key.brain import Brain
from spare_key.events import EventStore, current

ANNA = "rsv-3eeb36b503f1"  # Lindenhof Loft 31, boiler F.28, P1 heating
VIENNA = "rsv-42e3c5922f83"  # dirty flat in Vienna, cheap cleaning job


def _case_with_job(tmp_path, rid=ANNA, text="The heating is off since the night, the boiler shows F.28."):
    store = EventStore(tmp_path / "a.sqlite")
    brain = Brain(store, record_graph=False)
    r = asyncio.run(brain.handle(text, rid, "guest"))
    job = next(e.payload for e in store.list(case_id=r.case_id) if e.type == "job.created")
    return store, brain, r.case_id, job


def _types(store, case_id):
    return [e.type for e in store.list(case_id=case_id)]


def test_the_rule_reader_understands_yes_and_no_in_four_languages_and_no_wins():
    for text in [
        "Yes, it works again now. Thank you!",
        "Ja, jetzt funktioniert es wieder.",
        "Oui, ça marche !",
        "Sì, ora funziona.",
        "All good, the heating is warm again",
    ]:
        assert aftercare.read_answer(text) == "yes", text
    for text in [
        "No, it is still not working.",
        "Thanks, but it is still cold",
        "Es funktioniert immer noch nicht",
        "Non, ça ne marche toujours pas.",
        "Ancora non funziona",
        "It doesn't work",
        "broken again",
    ]:
        assert aftercare.read_answer(text) == "no", text
    assert aftercare.read_answer("When does my check-out start?") == "unclear"


def test_a_fixed_report_asks_the_guest_and_only_the_guests_yes_closes_the_case(tmp_path):
    store, brain, cid, job = _case_with_job(tmp_path)
    r = asyncio.run(brain.handle_visit_report(job["job_id"], "fixed", "Replaced the pressure sensor", "test"))
    assert "fixed" in r.answer and "?" in r.answer  # the guest is told and asked
    view = current(cid, store.list(case_id=cid))
    assert view.status != "resolved" and view.pending == "waiting_guest"
    assert aftercare.outcome(store.list(case_id=cid))["state"] == "fixed, waiting for the guest to confirm"

    reported = datetime.fromisoformat(next(e.payload["at"] for e in store.list() if e.type == "visit.reported"))
    asyncio.run(brain.handle("Yes, it works again now. Thank you!", ANNA, "guest", at=reported + timedelta(minutes=20)))
    types = _types(store, cid)
    assert types.index("fix.confirmed") < types.index("case.resolved")
    assert types.index("reply.sent", types.index("fix.confirmed")) < types.index("case.resolved")  # told, then closed
    out = aftercare.outcome(store.list(case_id=cid))
    assert out["solved"] is True and out["at"] == (reported + timedelta(minutes=20)).isoformat()
    assert current(cid, store.list(case_id=cid)).status == "resolved"


def test_silence_gets_a_reminder_then_a_person_calls_and_the_case_stays_open(tmp_path):
    store, brain, cid, job = _case_with_job(tmp_path)
    asyncio.run(brain.handle_visit_report(job["job_id"], "fixed", "", "test"))
    info = aftercare.waiting(store.list(case_id=cid))
    due = datetime.fromisoformat(info["confirm_by"])
    assert asyncio.run(brain.confirmation_check(at=due - timedelta(minutes=1))) == []  # not yet
    first = asyncio.run(brain.confirmation_check(at=due))
    assert len(first) == 1 and first[0].answer  # a reminder to the guest
    due2 = datetime.fromisoformat(aftercare.waiting(store.list(case_id=cid))["confirm_by"])
    asyncio.run(brain.confirmation_check(at=due2))
    types = _types(store, cid)
    assert types.index("reminder.sent") < types.index("confirmation.missing")
    assert "case.resolved" not in types
    assert aftercare.outcome(store.list(case_id=cid))["state"] == "fixed, guest not answering: a person calls"
    assert asyncio.run(brain.confirmation_check(at=due2 + timedelta(hours=5))) == []  # nothing more after the call
    # a late yes still closes the case
    asyncio.run(brain.handle("Sorry, was out. Yes, it works!", ANNA, "guest", at=due2 + timedelta(hours=1)))
    assert aftercare.outcome(store.list(case_id=cid))["solved"] is True


def test_a_failed_fix_books_the_next_visit_and_still_broken_reopens(tmp_path):
    store, brain, cid, job = _case_with_job(tmp_path, VIENNA, "The flat was not cleaned, hair in the shower.")
    asyncio.run(brain.handle_visit_report(job["job_id"], "not_fixed", "Ran out of time, the kitchen is left", "t"))
    jobs = [e.payload for e in store.list(case_id=cid) if e.type == "job.created"]
    assert jobs[-1]["follows"] == job["job_id"] and jobs[-1]["visit"] == 2
    assert aftercare.outcome(store.list(case_id=cid))["state"] == "not fixed on the visit: next visit booked"

    asyncio.run(brain.handle_visit_report(jobs[-1]["job_id"], "fixed", "", "t"))
    at = datetime.fromisoformat(aftercare.waiting(store.list(case_id=cid))["reported_at"]) + timedelta(minutes=10)
    asyncio.run(brain.handle("No, the bathroom is still dirty.", VIENNA, "guest", at=at))
    types = _types(store, cid)
    assert "fix.rejected" in types and "case.reopened" in types and "case.resolved" not in types
    third = [e.payload for e in store.list(case_id=cid) if e.type == "job.created"][-1]
    assert third["visit"] == 3  # booked again, with the same workload rules


def test_the_report_and_reminder_endpoints_validate_at_the_boundary(client):
    assert client.post("/api/jobs/job-sk-abc123/report", json={"outcome": "maybe"}).status_code == 422
    assert client.post("/api/jobs/job-sk-abc123/report", json={"outcome": "fixed", "by": "<script>"}).status_code == 422
    assert client.post("/api/jobs/../../x/report", json={"outcome": "fixed"}).status_code in (404, 422)
    assert client.post("/api/jobs/job-sk-abc123/report", json={"outcome": "fixed"}).status_code == 404
    assert client.post("/api/confirmations/check", json={}).json() == {"runs": []}
