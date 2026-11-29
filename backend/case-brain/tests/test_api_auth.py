"""The operator API fails closed: no BRAIN_API_TOKEN, no access; webhooks keep their own credential.

These tests build the app without its lifespan, so they need neither the data pack nor containers.
"""

import hashlib
import re
import secrets
import time

import jwt
import pytest
from fastapi.testclient import TestClient

from case_brain.application.voice.grants import load_voice_settings
from case_brain.interfaces.http.app import create_app
from case_brain.interfaces.http.channels import build_registry
from case_brain.shared.signing import sign

API_TOKEN = "a" * 40
ADMIN_TOKEN = "v" * 40
VONAGE_SECRET = secrets.token_hex(20)
SELFHOSTED_SECRET = "s" * 40
SARAH = "rsv-03585cf0370c"

SIGNED_OR_GRANTED = {
    "/api/channels/{channel}/answer",
    "/api/channels/{channel}/event",
    "/api/channels/{channel}/ws",
    "/api/channels/{channel}/messages",
}
SPAREKEY_TOKEN_ROUTES = {"/api/channels/sparekey/session", "/api/intake", "/api/intake/{case_id}"}
VOICE_ADMIN_ROUTES = {"/api/channels/sparekey/invite", "/api/calls/outbound", "/api/callbacks/{callback_id}/now"}


def _app(monkeypatch, api_token: str = API_TOKEN, admin_token: str = ADMIN_TOKEN) -> TestClient:
    monkeypatch.setenv("BRAIN_API_TOKEN", api_token)
    monkeypatch.setenv("VOICE_ADMIN_TOKEN", admin_token)
    monkeypatch.setenv("VONAGE_APPLICATION_ID", "app-test")
    monkeypatch.setenv("VONAGE_PRIVATE_KEY_PATH", "/nonexistent/key")
    monkeypatch.setenv("VONAGE_NUMBER", "+4930000000")
    monkeypatch.setenv("VONAGE_SIGNATURE_SECRET", VONAGE_SECRET)
    monkeypatch.setenv("SELFHOSTED_SECRET", SELFHOSTED_SECRET)
    app = create_app()
    app.state.voice = load_voice_settings()
    app.state.channels = build_registry(app.state.voice)
    app.state.speech_enabled = False
    return TestClient(app, raise_server_exceptions=False)  # an ungated handler without state is a 500, not a crash


def _bearer(token: str) -> dict[str, str]:
    return {"authorization": f"Bearer {token}"}


@pytest.mark.parametrize("unset", ["", "short-token"])
def test_operator_api_is_refused_when_the_token_is_unset_or_short(monkeypatch, unset):
    c = _app(monkeypatch, api_token=unset)
    assert c.get("/api/channels").status_code == 503
    assert c.get("/api/channels", headers=_bearer(unset)).status_code == 503, "a short token never opens the API"
    assert c.post("/api/reset").status_code == 503


def test_wrong_or_missing_token_is_401_and_the_right_one_is_200(monkeypatch):
    c = _app(monkeypatch)
    assert c.get("/api/channels").status_code == 401
    assert c.get("/api/channels", headers=_bearer("x" * 40)).status_code == 401
    assert c.get("/api/channels", headers={"authorization": API_TOKEN}).status_code == 401, "Bearer scheme required"
    assert c.post("/api/reset", headers=_bearer("x" * 40)).status_code == 401
    r = c.get("/api/channels", headers=_bearer(API_TOKEN))
    assert r.status_code == 200 and "channels" in r.json()


def test_the_cookie_opens_reads_but_never_writes(monkeypatch):
    """EventSource, images and audio send the cookie; a cross-site form must not reset the brain with it."""
    c = _app(monkeypatch)
    c.cookies.set("brain_api_token", API_TOKEN)
    assert c.get("/api/channels").status_code == 200
    assert c.post("/api/reset").status_code == 401
    c.cookies.set("brain_api_token", "x" * 40)
    assert c.get("/api/channels").status_code == 401


def test_signed_webhooks_are_reachable_without_the_operator_token(monkeypatch):
    c = _app(monkeypatch)
    body = b'{"status":"answered"}'
    claims = {"iat": int(time.time()), "payload_hash": hashlib.sha256(body).hexdigest()}
    vonage = {"authorization": "Bearer " + jwt.encode(claims, VONAGE_SECRET, algorithm="HS256")}
    assert c.post("/api/channels/vonage/event", content=body, headers=vonage).status_code == 204
    forged = {"authorization": "Bearer " + jwt.encode(claims, secrets.token_hex(20), algorithm="HS256")}
    assert c.post("/api/channels/vonage/event", content=body, headers=forged).status_code == 403
    ts = str(int(time.time()))
    signed = {"x-sparekey-timestamp": ts, "x-sparekey-signature": sign(SELFHOSTED_SECRET, ts, body)}
    assert c.post("/api/channels/selfhosted/event", content=body, headers=signed).status_code == 204


def test_voice_admin_routes_are_refused_when_the_admin_token_is_unset(monkeypatch):
    c = _app(monkeypatch, admin_token="")
    for path in ("/api/calls/outbound", "/api/channels/sparekey/invite", "/api/callbacks/cb-0123456789ab/now"):
        r = c.post(path, json={"reservation_id": "rsv-unknown"}, headers=_bearer(API_TOKEN))
        assert r.status_code == 503, (path, r.status_code)


def test_voice_admin_routes_need_the_admin_token_not_the_operator_token(monkeypatch):
    c = _app(monkeypatch)
    body = {"reservation_id": "rsv-unknown"}
    assert c.post("/api/calls/outbound", json=body).status_code == 401
    assert c.post("/api/calls/outbound", json=body, headers=_bearer(API_TOKEN)).status_code == 401
    r = c.post("/api/channels/sparekey/invite", json={"reservation_id": SARAH}, headers=_bearer(ADMIN_TOKEN))
    assert r.status_code == 404, "past the gate: the SpareKey channel is not configured here"


def test_every_api_route_is_gated_unless_it_checks_its_own_credential(monkeypatch):
    """With BRAIN_API_TOKEN unset, every /api route answers 503 unless it is in an exempt set here on purpose."""
    c = _app(monkeypatch, api_token="")
    exempt = SIGNED_OR_GRANTED | SPAREKEY_TOKEN_ROUTES | VOICE_ADMIN_ROUTES
    paths = {p: ops for p, ops in c.app.openapi()["paths"].items() if p.startswith("/api/")}
    assert exempt - {"/api/channels/{channel}/ws"} <= paths.keys(), "an exempt route was renamed"
    for path, ops in paths.items():
        url = re.sub(r"\{[^}]+\}", "x", path)
        for method in ops:
            status = c.request(method, url).status_code
            if path in exempt:
                assert status != 503, f"{method} {path} must not depend on BRAIN_API_TOKEN"
            else:
                assert status == 503, f"{method.upper()} {path} answered {status} without BRAIN_API_TOKEN"
