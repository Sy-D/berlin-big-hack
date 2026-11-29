"""HTML pages served by the brain."""

from fastapi import APIRouter
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse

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


@router.get("/hausmeister")
def hausmeister_page() -> FileResponse:
    return FileResponse(STATIC / "hausmeister.html")


@router.get("/guest")
def guest_page() -> FileResponse:
    """Guest mode: type or talk to the brain; speech-to-text before it, text-to-speech after it, every step timed."""
    return FileResponse(STATIC / "guest.html")


@router.get("/voice")
def voice_page() -> FileResponse:
    """Softphone: a live call to the guest line over the open media protocol."""
    return FileResponse(STATIC / "voice.html")


@router.get("/twin", include_in_schema=False)
def twin_redirect() -> RedirectResponse:
    return RedirectResponse("/twin/")


@router.get("/twin/{path:path}", response_model=None)
def twin_page(path: str = "") -> FileResponse | HTMLResponse:
    """3D building twin of Lindenhof: flats, equipment, open cases and job status, live from this case brain.

    Serves the built twin (`make twin-build`) from `TWIN_DIR`; unknown paths get the app's index page.
    """
    root = SETTINGS.twin_dir.resolve()
    target = (root / path).resolve() if path else root / "index.html"
    if target.is_relative_to(root) and target.is_file():
        return FileResponse(target)
    index = root / "index.html"
    if index.is_file() and "." not in path.rsplit("/", 1)[-1]:
        return FileResponse(index)
    if index.is_file():
        return HTMLResponse("not found", status_code=404)
    return HTMLResponse(
        "<!doctype html><title>SpareKey twin</title><p>The building twin is not built yet. "
        "Run <code>make twin-build</code> at the repository root, or use <code>make up</code>.</p>",
        status_code=404,
    )
