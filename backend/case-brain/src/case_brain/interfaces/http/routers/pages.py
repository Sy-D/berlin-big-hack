"""HTML pages served by the brain."""

from fastapi import APIRouter
from fastapi.responses import FileResponse, RedirectResponse

from case_brain.config import SETTINGS

STATIC = SETTINGS.dashboard_dir
router = APIRouter()


@router.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC / "index.html")


@router.get("/trace")
def trace_page() -> FileResponse:
    return FileResponse(STATIC / "trace.html")


@router.get("/tickets")
def tickets_page() -> FileResponse:
    return FileResponse(STATIC / "tickets.html")


@router.get("/history")
def history_page() -> FileResponse:
    """Log history: every run and event the brain recorded, filterable by run, case, type and actor."""
    return FileResponse(STATIC / "history.html")


@router.get("/hausmeister", include_in_schema=False)
def hausmeister_redirect() -> RedirectResponse:
    """The Hausmeister portal is the web app's 3D view; the old board page is gone."""
    return RedirectResponse(f"{SETTINGS.web_app_url}/hausmeister")


@router.get("/guest")
def guest_page() -> FileResponse:
    """Guest mode: type or talk to the brain; speech-to-text before it, text-to-speech after it, every step timed."""
    return FileResponse(STATIC / "guest.html")


@router.get("/voice")
def voice_page() -> FileResponse:
    """Softphone: a live call to the guest line over the open media protocol."""
    return FileResponse(STATIC / "voice.html")


@router.get("/twin", include_in_schema=False)
@router.get("/twin/{path:path}", include_in_schema=False)
def twin_redirect(path: str = "") -> RedirectResponse:
    """The old /twin/ link: the building view is now the Hausmeister 3D view in the web app (frontend/web)."""
    return RedirectResponse(f"{SETTINGS.web_app_url}/hausmeister")
