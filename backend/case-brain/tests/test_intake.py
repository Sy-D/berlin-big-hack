"""Guest reports from the SpareKey app: property code and name find the stay; progress comes back guest-safe."""

import pytest

TOKEN = "t" * 40
AUTH = {"authorization": f"Bearer {TOKEN}"}
LOFT_31 = "LST-7304"  # Lindenhof Loft 31; Anna's stay rsv-3eeb36b503f1 (S01)


@pytest.fixture
def app_client(client, monkeypatch):
    monkeypatch.setenv("SPAREKEY_API_URL", "http://sparekey-api.test")
    monkeypatch.setenv("SPAREKEY_BRAIN_TOKEN", TOKEN)
    from case_brain.interfaces.http.routers import voice

    voice.setup(client.app)
    return client


def test_property_code_and_first_name_find_the_stay():
    from case_brain.interfaces.http.routers.intake import find_stay

    assert find_stay(LOFT_31, "anna Schmidt")["id"] == "rsv-3eeb36b503f1"
    assert find_stay(LOFT_31, "Nobody") is None
    assert find_stay("LST-0000", "Anna") is None


def test_report_runs_the_brain_and_progress_is_guest_safe(app_client):
    body = {"property_code": LOFT_31, "guest_name": "Anna", "text": "The heating is broken, F.28, it is cold."}
    assert app_client.post("/api/intake", json=body).status_code == 401
    r = app_client.post("/api/intake", json=body, headers=AUTH).json()
    assert r["matched"] and r["case_id"].startswith("case-") and r["answer"]
    s = app_client.get(f"/api/intake/{r['case_id']}", headers=AUTH).json()
    assert s["label"] and s["jobs"] and s["milestones"][0]["kind"] == "case.opened"
    assert len({m["id"] for m in s["milestones"]}) == len(s["milestones"])
    text = " ".join(m["body"] for m in s["milestones"])
    assert "@" not in text and "+49" not in text


def test_unknown_guest_is_not_matched_and_input_is_validated(app_client):
    miss = {"property_code": LOFT_31, "guest_name": "Nobody", "text": "Heating broken"}
    assert app_client.post("/api/intake", json=miss, headers=AUTH).json() == {
        "matched": False,
        "case_id": None,
        "answer": None,
    }
    assert app_client.post("/api/intake", json={**miss, "property_code": "lst 7304"}, headers=AUTH).status_code == 422
    assert app_client.get("/api/intake/../etc", headers=AUTH).status_code == 404
    assert app_client.get("/api/intake/case-nope", headers=AUTH).status_code == 404


def test_eta_reads_as_a_day_and_time():
    from case_brain.interfaces.http.routers.intake import _when

    assert _when("2026-11-28T16:00:00+01:00") == "Sat 28 Nov, 16:00"
    assert _when("soon") == "soon"
