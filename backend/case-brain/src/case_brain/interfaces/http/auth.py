"""Bearer tokens for the brain's HTTP API. Every check fails closed: a token that is not configured opens nothing.

BRAIN_API_TOKEN gates the operator API: every `/api/*` route except those that check their own credential (provider
webhook signatures, single-use stream grants, the SpareKey shared token, VOICE_ADMIN_TOKEN). Callers send
`Authorization: Bearer <token>`. EventSource, <img> and <audio> cannot send headers, so GET and HEAD requests may
carry the token in the `brain_api_token` cookie instead. State-changing methods need the header, which a cross-site
form or image cannot add. Same-site pages on other ports (localhost:3100) do send the cookie on GETs, but the browser
withholds the response from them because CORS never allows credentials (app.py); keep it that way.
"""

import hmac
import json
import logging

from fastapi import HTTPException, Request

MIN_TOKEN_LENGTH = 32
COOKIE = "brain_api_token"
COOKIE_METHODS = frozenset({"GET", "HEAD"})

log = logging.getLogger("case_brain.auth")


def _supplied(request: Request, cookie: bool) -> str:
    scheme, _, value = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() == "bearer" and value:
        return value.strip()
    if cookie and request.method in COOKIE_METHODS:
        return request.cookies.get(COOKIE, "")
    return ""


def check_token(request: Request, expected: str, name: str, cookie: bool = False) -> None:
    """503 when `name` is unset or shorter than 32 characters, 401 when the caller's token differs."""
    route = getattr(request.scope.get("route"), "path", "unmatched")
    if len(expected) < MIN_TOKEN_LENGTH:
        log.warning(json.dumps({"event": "auth.token_unset", "token": name, "route": route}))
        raise HTTPException(503, f"{name} is not set on the case brain (32+ characters; make env generates it)")
    if not hmac.compare_digest(_supplied(request, cookie).encode(), expected.encode()):
        log.warning(json.dumps({"event": "auth.token_rejected", "token": name, "route": route}))
        raise HTTPException(401, f"{name} required", headers={"WWW-Authenticate": "Bearer"})


def require_api_token(request: Request) -> None:
    """Router dependency for the operator API (BRAIN_API_TOKEN)."""
    check_token(request, request.app.state.api_token, "BRAIN_API_TOKEN", cookie=True)


def require_voice_admin(request: Request) -> None:
    """Route dependency for invites, outbound calls and call-backs (VOICE_ADMIN_TOKEN)."""
    check_token(request, request.app.state.voice.admin_token, "VOICE_ADMIN_TOKEN")
