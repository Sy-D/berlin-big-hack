"""End-to-end check of the building twin pipeline against a running case brain (make up):

    guest message -> POST /api/ask -> case on a Lindenhof flat -> GET /api/cases -> SSE /api/stream -> /twin/

It sends one normal guest message for a current Lindenhof stay (the same thing the /guest page does), then checks
that the case lands on a flat the twin draws, that the event stream carries it and that the twin is served.

    uv run python scripts/twin_check.py [--brain http://127.0.0.1:8000] [--text "..."]
"""

import argparse
import json
import sys
import threading

import httpx

# The flats the twin draws (frontend/3d-building-twin-lindenhof-sample/src/twin/lindenhofData.ts).
TWIN_UNITS = {"unt-a80ad179fd0b": "Loft 31", "unt-6afae923ccc8": "Balcony 21", "unt-04d1cfc2733a": "Studio 11"}
TEXT = "Hi, the radiator in the living room is cold and the flat is getting chilly. Can someone have a look?"


def watch_stream(brain: str, after: int, seen: list[dict], stop: threading.Event) -> None:
    """Collect `brain` SSE events until `stop` is set (the twin listens to the same stream)."""
    try:
        with (
            httpx.Client(timeout=httpx.Timeout(10.0, read=30.0)) as c,  # the stream pings every 15 s
            c.stream("GET", f"{brain}/api/stream", params={"after": after}) as r,
        ):
            event = ""
            for line in r.iter_lines():
                if stop.is_set():
                    return
                if line.startswith("event:"):
                    event = line.split(":", 1)[1].strip()
                elif line.startswith("data:") and event == "brain":
                    seen.append(json.loads(line.split(":", 1)[1]))
    except httpx.HTTPError:
        return


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--brain", default="http://127.0.0.1:8000")
    ap.add_argument("--text", default=TEXT)
    args = ap.parse_args()
    rows: list[tuple[str, bool, str]] = []

    def row(name: str, ok: bool, detail: str = "") -> None:
        rows.append((name, bool(ok), detail))

    with httpx.Client(timeout=180) as c:
        twin = c.get(f"{args.brain}/twin/")
        row(
            "twin page served at /twin/",
            twin.status_code == 200 and '<div id="root">' in twin.text,
            str(twin.status_code),
        )

        stays = c.get(f"{args.brain}/api/reservations").json()["reservations"]
        stay = next((s for s in stays if s.get("unitId") in TWIN_UNITS and s.get("state") == "during_stay"), None)
        stay = stay or next((s for s in stays if s.get("unitId") in TWIN_UNITS), None)
        row("a current stay in a twin flat", stay is not None, stay and TWIN_UNITS[stay["unitId"]] or "none")
        if stay is None:
            return report(rows)

        after = max((e["seq"] for e in c.get(f"{args.brain}/api/events").json()), default=0)
        seen: list[dict] = []
        stop = threading.Event()
        watcher = threading.Thread(target=watch_stream, args=(args.brain, after, seen, stop), daemon=True)
        watcher.start()

        out = c.post(
            f"{args.brain}/api/ask",
            json={"role": "guest", "reservation_id": stay["id"], "text": args.text, "channel": "chat"},
        )
        out.raise_for_status()
        answer = out.json()
        case_id = answer.get("case_id")
        row("guest message answered", bool(answer.get("answer")), f"{answer.get('answer', '')[:70]}…")

        cases = {x["id"]: x for x in c.get(f"{args.brain}/api/cases").json()}
        case = cases.get(case_id or "")
        row("case listed by /api/cases", case is not None, case_id or "no case")
        if case:
            row(
                "case is on the flat the twin draws",
                case.get("unit_id") == stay["unitId"],
                f"{TWIN_UNITS.get(case.get('unit_id') or '', case.get('unit_id'))}",
            )
            row(
                "case carries what the twin shows",
                all(k in case for k in ("status", "priority", "pending", "jobs", "because", "steps")),
                f"status={case.get('status')} priority={case.get('priority')} pending={case.get('pending')} "
                f"jobs={len(case.get('jobs') or [])}",
            )
        stop.set()
        watcher.join(timeout=3)
        on_case = [e for e in seen if e.get("case_id") == case_id]
        row("live stream carried the case's events", bool(on_case), f"{len(on_case)} events")
    return report(rows)


def report(rows: list[tuple[str, bool, str]]) -> int:
    for name, ok, detail in rows:
        print(f"{'PASS' if ok else 'FAIL'}  {name:<40} {detail}")
    failed = sum(not ok for _, ok, _ in rows)
    print(f"\n{len(rows) - failed}/{len(rows)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
