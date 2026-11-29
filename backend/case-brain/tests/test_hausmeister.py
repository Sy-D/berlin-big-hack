"""Hausmeister tickets: brain-made tickets, traced changes by people, and the web search for alternatives."""

import time

from case_brain.application import local_search

ANNA_LOFT_31 = "rsv-3eeb36b503f1"  # Loft 31, Lindenhof Hinterhaus, heating (S01)
LINDENHOF_BACK = "bld-650cdd7b0c00"
KANALBLICK = "bld-51c890fc63a9"
TRACE = {
    "by": "Klaus Becker",
    "reason": "Checked the boiler on site",
    "evidence": [{"kind": "inspection", "ref": "boiler room", "quote": "F.28 on the display"}],
    "reasoning": ["Display shows F.28", "F.28 is an ignition fault", "Needs the gas technician"],
}


def _fake_search(calls: list[str]):
    def run(query: str, n: int) -> list[dict]:
        calls.append(query)
        return [
            {
                "title": f"Notdienst {len(calls)}",
                "url": f"https://example.org/{len(calls)}",
                "content": "24h service",
                "score": 0.8,
            },
            {"title": "off topic", "url": "https://example.org/clinic", "content": "dentist", "score": 0.1},
            {"title": "no url", "url": "javascript:alert(1)", "content": "dropped"},
        ]

    return run


def _wait(fn, timeout: float = 5.0):
    end = time.time() + timeout
    while time.time() < end:
        out = fn()
        if out:
            return out
        time.sleep(0.05)
    raise AssertionError("timed out")


def _brain_ticket(client, case_id: str) -> dict:
    return _wait(
        lambda: next((t for t in client.get("/api/hausmeister/tickets").json() if t["case_id"] == case_id), None)
    )


def test_roster_maps_every_data_pack_building(client):
    from case_brain.infrastructure.data_pack import pack

    people = client.get("/api/hausmeister").json()
    covered = {b["id"] for h in people for b in h["buildings"]}
    buildings = {n["resourceId"] for n in pack().nodes.values() if n.get("layer") == "building"}
    assert covered == buildings
    assert any(b["name"].startswith("Lindenhof") for h in people for b in h["buildings"])


def test_booked_job_opens_a_traced_ticket_and_a_drop_out_blocks_it_and_searches(client):
    calls: list[str] = []
    local_search._cache.clear()
    client.app.state.hausmeister.search = _fake_search(calls)
    r = client.post("/api/ask", json={"reservation_id": ANNA_LOFT_31, "text": "The heating is broken, F.28."}).json()
    t = _brain_ticket(client, r["case_id"])
    assert t["hausmeister_id"] == "hm-lindenhof" and t["building_id"] == LINDENHOF_BACK
    assert t["source"] == "brain" and t["status"] == "open" and len(t["jobs"]) == 1
    full = client.get(f"/api/hausmeister/tickets/{t['id']}").json()
    created = full["history"][0]
    assert created["reason"] and created["reasoning"] and created["evidence"]
    assert any(e["kind"] == "event" for e in created["evidence"])

    job = t["jobs"][0]["job_id"]
    assert (
        client.post(f"/api/jobs/{job}/disruption", json={"kind": "sick", "note": "called in sick"}).status_code == 200
    )
    after = _wait(lambda: (x := client.get(f"/api/hausmeister/tickets/{t['id']}").json())["alternatives"] and x)
    replaced = any(e["payload"].get("replaces") == job for e in client.get("/api/events").json())
    # a replacement booked by the brain unblocks the ticket; without one it stays blocked with the web leads
    assert (after["status"], len(after["jobs"])) == (("in_progress", 2) if replaced else ("blocked", 1))
    kinds = [h["type"] for h in after["history"]]
    assert "status" in kinds and "alternatives" in kinds
    alt = after["alternatives"]
    assert alt["available"] and alt["area"] == "10437 Berlin" and "untrusted" in alt["trust"]
    assert all(x["url"].startswith("https://") for x in alt["results"])
    assert "off topic" not in {x["title"] for x in alt["results"]}
    assert calls and all("10437 Berlin" in q and "Lindenhofer" not in q for q in calls)


def test_people_change_status_update_reassign_remove_and_archive_with_a_trace(client):
    t = client.post(
        "/api/hausmeister/tickets",
        json={"title": "Stairwell light out", "building_id": KANALBLICK, "category": "safety", **TRACE},
    )
    assert t.status_code == 201
    tid = t.json()["id"]
    assert t.json()["hausmeister_id"] == "hm-kanalblick"
    base = f"/api/hausmeister/tickets/{tid}"

    assert client.post(f"{base}/status", json={"to": "in_progress", **TRACE}).json()["status"] == "in_progress"
    assert (
        client.post(f"{base}/status", json={"to": "open", **TRACE}).status_code == 409
    )  # not allowed from in_progress
    up = client.post(f"{base}/update", json={"priority": "P2", "note": "two floors dark", **TRACE}).json()
    assert up["priority"] == "P2" and up["note"] == "two floors dark"
    moved = client.post(f"{base}/reassign", json={"to": "hm-lindenhof", **TRACE}).json()
    assert moved["hausmeister_id"] == "hm-lindenhof"
    assert client.post(f"{base}/reassign", json={"to": "hm-nobody", **TRACE}).status_code == 422
    assert client.post(f"{base}/archive", json=TRACE).status_code == 409  # still open
    assert client.post(f"{base}/status", json={"to": "done", **TRACE}).status_code == 200
    assert client.post(f"{base}/archive", json=TRACE).status_code == 200
    assert client.post(f"{base}/status", json={"to": "open", **TRACE}).status_code == 409  # archived is read-only

    full = client.get(base).json()
    assert [h["type"] for h in full["history"]] == ["created", "status", "updated", "reassigned", "status", "archived"]
    assert full["history"][3]["changes"]["hausmeister_id"] == ["hm-kanalblick", "hm-lindenhof"]
    assert all(h["reason"] and h["reasoning"] and h["evidence"] for h in full["history"])
    assert tid not in {x["id"] for x in client.get("/api/hausmeister/tickets").json()}
    assert tid in {x["id"] for x in client.get("/api/hausmeister/tickets?include=archived").json()}


def test_remove_keeps_the_ticket_traceable(client):
    tid = client.post(
        "/api/hausmeister/tickets", json={"title": "Duplicate of heating", "building_id": KANALBLICK, **TRACE}
    ).json()["id"]
    gone = client.post(f"/api/hausmeister/tickets/{tid}/remove", json={**TRACE, "reason": "Duplicate ticket"}).json()
    assert gone["removed"] and gone["history"][-1]["reason"] == "Duplicate ticket"
    assert tid in {x["id"] for x in client.get("/api/hausmeister/tickets?include=removed").json()}
    assert client.post(f"/api/hausmeister/tickets/{tid}/archive", json=TRACE).status_code == 200


def test_input_is_validated(client):
    ok = {"title": "Door", "building_id": KANALBLICK, **TRACE}
    assert client.post("/api/hausmeister/tickets", json={**ok, "reason": ""}).status_code == 422
    assert client.post("/api/hausmeister/tickets", json={**ok, "building_id": "bld-nope"}).status_code == 422
    assert client.post("/api/hausmeister/tickets", json={**ok, "unit_id": "unt-a80ad179fd0b"}).status_code == 422
    bad = {**ok, "evidence": [{"kind": "rumour", "ref": "x"}]}
    assert client.post("/api/hausmeister/tickets", json=bad).status_code == 422
    assert client.get("/api/hausmeister/tickets/../../etc").status_code == 404
    assert client.get("/api/hausmeister/tickets/hmt-0000000000").status_code == 404


def test_search_without_key_is_reported_not_raised(monkeypatch):
    from dataclasses import replace

    monkeypatch.setattr(local_search, "SETTINGS", replace(local_search.SETTINGS, tavily_api_key=""))
    out = local_search.alternatives("heating_hot_water", LINDENHOF_BACK)
    assert out["available"] is False and out["results"] == [] and "TAVILY" in out["note"]
