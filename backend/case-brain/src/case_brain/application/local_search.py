"""Search the web (Tavily) for alternative technicians and help near a building, when a ticket's job changes.

The query holds only a job category and the property's postcode and city; no street, guest or reservation. Results
are untrusted web text: the Hausmeister sees them as leads, nothing is booked or called automatically.
"""

import json
import logging
import re
import time
from collections.abc import Callable
from urllib.parse import urlparse

from case_brain.config import SETTINGS
from case_brain.domain.hausmeister import search_settings
from case_brain.infrastructure.data_pack import pack

log = logging.getLogger("case_brain")
TRUST = "untrusted web results: check before calling; nothing was booked or contacted automatically"
_cache: dict[str, tuple[float, list[dict]]] = {}

SearchFn = Callable[[str, int], list[dict]]
MARKUP = re.compile(r"[#*_|`>\[\]]+|!?\(https?://[^)]*\)")  # markdown left in page extracts


def area_of(building_id: str) -> str:
    """'10437 Berlin' for a building: the property's postcode and city from the data pack."""
    prop = pack().ancestor(building_id, "property") or {}
    addr = (prop.get("profile") or {}).get("address") or {}
    return " ".join(x for x in (addr.get("zipCode"), addr.get("city")) if x).strip()


def queries_for(category: str, area: str) -> list[str]:
    table = search_settings()["queries"]
    return [q.format(area=area) for q in table.get(category) or table["default"]]


def tavily(query: str, max_results: int) -> list[dict]:
    from tavily import TavilyClient

    resp = TavilyClient(api_key=SETTINGS.tavily_api_key).search(query=query[:300], max_results=max_results)
    return resp.get("results", [])


def _clean(raw: dict, query: str) -> dict:
    url = str(raw.get("url") or "")
    return {
        "title": str(raw.get("title") or "")[:140],
        "url": url[:300] if url.startswith(("https://", "http://")) else "",
        "site": urlparse(url).netloc[:80],
        "snippet": " ".join(MARKUP.sub(" ", str(raw.get("content") or "")).split())[:300],
        "query": query,
        "score": round(float(raw.get("score") or 0), 3),
    }


def alternatives(category: str, building_id: str, search: SearchFn | None = None) -> dict:
    """Run the category's queries for the building's area. Returns the payload of `hm.ticket.alternatives`."""
    area = area_of(building_id)
    queries = queries_for(category, area) if area else []
    base = {"area": area, "query": " | ".join(queries), "trust": TRUST}
    if not area:
        return base | {"available": False, "results": [], "note": "no address for this building"}
    if search is None and not SETTINGS.tavily_api_key:
        return base | {"available": False, "results": [], "note": "TAVILY_API_KEY not set"}
    run = search or tavily
    cfg = search_settings()
    results: list[dict] = []
    t0 = time.perf_counter()
    for q in queries:
        hit = _cache.get(q)
        if hit and time.time() - hit[0] < cfg.get("cache_minutes", 15) * 60:
            results += hit[1]
            continue
        try:
            found = [_clean(r, q) for r in run(q, int(cfg.get("max_results", 4)))]
        except Exception as exc:  # noqa: BLE001 - a failed lookup must never stop the ticket change
            log.warning(json.dumps({"event": "hm.search_failed", "error": type(exc).__name__}))
            continue
        _cache[q] = (time.time(), found)
        results += found
    seen: set[str] = set()
    floor = float(cfg.get("min_score", 0))
    ranked = sorted((r for r in results if r["url"] and r["score"] >= floor), key=lambda r: -r["score"])
    unique = [r for r in ranked if not (r["url"] in seen or seen.add(r["url"]))]
    log.info(json.dumps({"event": "hm.search", "results": len(unique), "ms": round((time.perf_counter() - t0) * 1000)}))
    return base | {"available": True, "results": unique[:8]}
