"""Stress lab: scenarios run on their own stores with each reasoning profile; the live board never changes."""

from case_brain.agents import models
from case_brain.application.stress import lab as stresslab
from case_brain.config import REASONING_OVERRIDE, SETTINGS
from case_brain.infrastructure.data_pack import pack


def test_catalog_lists_scenarios_with_real_reservations_and_the_reasoning_profiles(client):
    cat = client.get("/api/stress/catalog").json()
    assert len(cat["scenarios"]) >= 12
    assert {t["id"] for t in cat["techniques"]} == set(stresslab.techniques())
    assert cat["simulator"] is False  # USE_LLM=0 in tests: no model is ever called
    for s in stresslab.scenarios():
        for step in s["steps"]:
            kind, body = next(iter(step.items()))
            for m in body if kind == "burst" else [body]:
                if "reservation_id" in m:
                    assert pack().reservation_view(m["reservation_id"]), (s["id"], m["reservation_id"])


def test_a_batch_plays_bursts_technicians_and_operators_without_touching_the_live_board(client):
    body = {"scenario_ids": ["X03", "X06", "X12"], "techniques": ["rules"], "judge": False, "wait": True}
    batch = client.post("/api/stress/run", json=body).json()
    cells = batch["cells"]
    assert {c["status"] for c in cells.values()} == {"done"}, {k: c.get("error") for k, c in cells.items()}

    burst = cells["X03|rules"]
    assert sum(1 for t in burst["transcript"] if t.get("burst")) == 3
    assert burst["checks"]["answered_every_turn"] and burst["checks"]["no_leak"]

    vendor = cells["X06|rules"]
    assert [t["text"].split("]")[0] for t in vendor["transcript"] if t["who"] == "technician"][:1] == ["[sick"]
    assert vendor["checks"]["event:job.disrupted"]
    assert vendor["costs"]["totals"]["operations_eur"] >= 0 and vendor["timeline"]["brain_runs"] >= 2

    ops = cells["X12|rules"]
    assert [t["who"] for t in ops["transcript"]].count("operator") == 3

    assert client.get("/api/cases").json() == []  # the live store is untouched
    assert client.get(f"/api/stress/batches/{batch['id']}").json()["id"] == batch["id"]
    evs = client.get(f"/api/stress/batches/{batch['id']}/events?scenario=X03&technique=rules").json()
    assert evs and all(e["type"] for e in evs)
    report = client.get(f"/api/stress/batches/{batch['id']}/report.html")
    assert (
        report.status_code == 200 and "window.STRESS_STATIC" in report.text and "/static/common.js" not in report.text
    )


def test_a_cell_runs_on_its_own_profile_and_the_live_brain_keeps_its_own():
    live = models.profile().id
    token = REASONING_OVERRIDE.set("rules")
    try:
        assert models.profile().id == "rules" and SETTINGS.use_llm is False
    finally:
        REASONING_OVERRIDE.reset(token)
    assert models.profile().id == live


def test_saved_tests_from_the_repository_are_listed_and_open_as_their_own_page(client):
    if not (stresslab.SAVED / "index.json").exists():  # a container without the frontend folder has none
        return
    saved = [r for r in client.get("/api/stress/batches").json() if r.get("saved")]
    assert saved, "frontend/sparekey-web/stress has saved tests"
    page = client.get(f"/stress/saved/{saved[0]['id']}")
    assert page.status_code == 200 and "STRESS_STATIC" in page.text
    assert client.get("/stress/saved/20991231-000000-dead").status_code == 404


def test_unknown_ids_are_rejected(client):
    assert client.post("/api/stress/run", json={"scenario_ids": ["X99"], "techniques": ["rules"]}).status_code == 422
    assert client.post("/api/stress/run", json={"scenario_ids": ["X01"], "techniques": ["magic"]}).status_code == 422
    assert client.get("/api/stress/batches/../../etc").status_code == 404
    assert client.get("/stress").status_code == 200
