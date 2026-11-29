# Caretaker tickets

Each building has a caretaker (Hausmeister) who looks after it. The case brain decides what to do about a guest
problem; the caretaker ticket is the building-side work that follows from it, plus anything the caretaker or the
Verwaltung opens by hand. This is the base for the caretaker portal for Arbio partners: one login per caretaker,
their buildings' tickets, and a 3D view of each of their buildings. The case brain's API, its board and its roster
file keep the German name (`/api/hausmeister`, `/hausmeister` on :8000, `hausmeister.yaml`).

Pages: http://localhost:8000/hausmeister (plain board) and http://localhost:5173/caretaker (3D view, below; the old
address `/hausmeister` redirects there and keeps the query string). API: `docs/ENDPOINTS.md`, section "Hausmeister
tickets".

## 3D view

`frontend/web/src/caretaker/` (route `/caretaker` in the web app) draws each of a caretaker's buildings with the
landing page's scene (`src/landing/scene.ts`, the same textured apartment model and glows; it fetches only the
templates a building uses, so here the apartment and its lightmap) and lights each flat by its live tickets:

| Ticket                                             | Model                                      |
| -------------------------------------------------- | ------------------------------------------ |
| `blocked`, or `open` with P1                       | flat glows red, label shows the open count |
| any other active status                            | flat glows amber                           |
| heating or hot water on a flat with a shared riser | the riser lights up                        |
| no flat (building-wide)                            | every flat gets a soft outline             |
| `done`, `cancelled`, removed, archived             | dark                                       |

Click a flat (in the model or the list) to filter the tickets; open a ticket to see its jobs, web alternatives and
trace, and to change its status with an argument and reasoning steps. The page refreshes on every `hm.ticket.*`
event from the case brain's stream. Without WebGL 2 the flat list does the same job. `e2e/caretaker.pw.ts` answers
the case brain's API with one caretaker and one ticket, and checks under the production CSP that the textured
apartment loads with no failed fetch and that a tap on the model selects the flat.

### Search and filters

Above the buildings, one field searches the caretaker's buildings, flats and tickets
(`frontend/web/src/components/search/`, fed by `src/caretaker/search.ts`). Four filter menus narrow the results, each
option with the number of tickets it would leave:

| Filter   | Values                                                                                  |
| -------- | --------------------------------------------------------------------------------------- |
| Building | the caretaker's buildings                                                               |
| Status   | the seven statuses below                                                                |
| Problem  | the ticket categories present (`hausmeister.yaml` search queries name the known ones)   |
| Urgency  | P1 Immediately, P2 Within 2 hours, P3 Within 8 hours, P4 Within a day (`playbook.yaml`) |

Choosing a flat or a ticket selects its building and flat, so the camera frames the flat; a ticket also opens. Each
flat in the list has a hover card with its open tickets (also on keyboard focus and long press), and the pointer over
a flat in the model shows the same card. `e2e/caretaker.pw.ts` covers the redirect, typing a flat, filtering Open and
picking a result at 1440 and 390 px, the keyboard-only path, the hover card, axe, and zero CSP violations.

Layouts are generated ahead of time from the Arbio data pack, like the landing's demo building, so zod and the data
pack stay out of the browser: `cd frontend/web && ARBIO_DATA_DIR=/path/to/data bun
src/caretaker/generate-buildings.ts && bun run fmt` writes `buildings-layout.ts` (unit ids, floors and listing
names only). Floor and position come from the unit SKU; flats stacked in one column are assumed to share a riser,
because the data pack has no plumbing plan.

The page reaches the case brain under `/brain`: the Vite dev server proxies it to `CASE_BRAIN_URL` (default
`http://127.0.0.1:8000`) and adds `BRAIN_API_TOKEN` on the server side (`make web-dev` reads it from
`backend/case-brain/.env`; `bun run dev` from the root `.env`, where `make env` copies it). On the GCP VM, Caddy
forwards only the five calls this page makes (roster, statuses, tickets, one ticket, status change) and adds the token from `/etc/caddy/brain.env`. The VM does
not run the case brain yet, so the page shows "not reachable" there. The event stream (`/brain/api/stream`) is not
forwarded, because it carries every case's events: the hosted view has no live updates until the stream is scoped to
Hausmeister events.

## Who looks after which building

`backend/case-brain/src/case_brain/resources/hausmeister.yaml`. The data pack has no caretakers, so the roster is
invented for the demo and holds no contact data. Building IDs are the data pack's; every building has exactly one
caretaker (a test checks this).

| Caretaker                     | Buildings                                                                |
| ----------------------------- | ------------------------------------------------------------------------ |
| `hm-lindenhof` Klaus Becker   | Lindenhof Vorderhaus `bld-c4dd6b9eba2c`, Hinterhaus `bld-650cdd7b0c00`   |
| `hm-kanalblick` Mehmet Yilmaz | Kanalblick `bld-51c890fc63a9`                                            |
| `hm-wien` Andrea Pichler      | Hofgarten Residenz `bld-9582c4544209`, Stadtbahnbogen `bld-2f30329d5c94` |

## Statuses

`open`, `acknowledged`, `in_progress`, `waiting`, `blocked`, `done`, `cancelled`. Allowed moves are in
`domain/hausmeister.py` (`TRANSITIONS`) and at `GET /api/hausmeister/statuses`; any other move returns 409. `done`
and `cancelled` can only go back to `open`.

Besides status, a ticket can be **removed** (a duplicate or a mistake; it stays in the log and is listed with
`include=removed`) and **archived** (only when done, cancelled or removed; archived tickets are read only).

## Traceability

A ticket is never edited in place. Each change is an `hm.ticket.*` event in the case brain's event log, and the
ticket with its history is rebuilt from those events (`domain/hausmeister.py` `fold`). Every change carries:

- `reason`: the argument for the change ("Duplicate of the heating ticket");
- `evidence`: what it rests on, up to 10 items of `{kind, ref, quote}`; `kind` is event, job, photo, web, note, case
  or inspection;
- `reasoning`: the chain of steps from evidence to decision, up to 8 short lines;
- `actor`, time and, for status, reassign and update, the field change as `[old, new]`.

Events: `hm.ticket.created`, `status`, `updated`, `reassigned`, `removed`, `archived`, `alternatives`.

## What the case brain changes by itself

`application/hausmeister_desk.py` follows the event log. It takes the reason, evidence and reasoning of each change
from the case's own events (case opened, steps proposed, decisions, jobs, photos), so a ticket leads back to the guest
message.

| Case brain event                                 | Ticket change                                                             |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| `job.created`, no ticket yet for the case        | Open a ticket for the building's caretaker with the job                   |
| `job.created`, ticket exists                     | Add the job; a blocked ticket moves to `in_progress` (replacement booked) |
| `job.disrupted` (cancelled, sick, no-show, late) | Move to `blocked` and search the web for alternatives                     |
| `case.resolved`                                  | Move to `done`                                                            |
| `case.reopened`                                  | A done or cancelled ticket moves back to `open`                           |
| `case.archived`                                  | Archive a closed ticket                                                   |

Each source event is handled once, also across restarts: on start the desk replays the log without searching the web.

## Alternatives from the web

When a ticket's job changes (the disruption above, a person marking it `blocked`, or
`POST /api/hausmeister/tickets/{id}/alternatives`), the desk searches Tavily with the queries for the ticket's
category from `hausmeister.yaml`, for example "Heizung Notdienst Installateur 10437 Berlin".

- The query holds only the category and the property's postcode and city: no street, guest or reservation.
- Results are ranked by Tavily's relevance score; anything under `min_score` is dropped, at most 8 are kept, and the
  same query is cached for `cache_minutes`.
- Results are untrusted web text. They are stored as the ticket's `alternatives` and as `web` evidence, escaped on
  the page, and links open with `rel="noopener noreferrer nofollow"`. Nothing is booked or called automatically.
- Without `TAVILY_API_KEY` the search is recorded as skipped and the ticket change still happens.

Live run on 2026-11-29: a hot water case in Balcony 21 opened `hmt-710b4f4345` for Klaus Becker; marking the plumber
sick moved it to `blocked` and returned 8 leads near 10437 Berlin (heating emergency services first, then fan heater
shops).

## Tests

`backend/case-brain/tests/test_hausmeister.py`: every building has a caretaker; a booked job opens a traced ticket
and a drop-out blocks it and searches (with a fake search); people change status, update, reassign, remove and
archive with a trace; disallowed moves return 409; input validation; a missing key is reported, not raised.

## Open for the portal

- Login per caretaker. Today `by` names the actor and anyone can change any ticket; the portal will take the
  caretaker from the session and only show and change tickets of their buildings.
- The roster from Arbio's partner list instead of `hausmeister.yaml`.
- Host the case brain where Caddy on the VM reaches it (`BRAIN_UPSTREAM`), so the 3D view works outside dev.
- A stream of Hausmeister events only, so the hosted view gets live updates without exposing every case.
- Real floor plans and riser data per building instead of the SKU-based layout.
