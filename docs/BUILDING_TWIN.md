# Building twin: the first full-stack pipeline

The building twin is a 3D model of the Lindenhof property (Lindenhofer Str. 38, Berlin) for the Verwaltung
(property management) team. It shows both buildings, every flat, the equipment in them (boilers, radiators, smart
locks, the gate), and for each flat the open case, its priority, who works on it and the state of each job. It is a
prototype: the model covers one property and three flats, and the layout is illustrative.

Code: [`frontend/3d-building-twin-lindenhof-sample`](../frontend/3d-building-twin-lindenhof-sample). Stack: React
19, three.js, Tailwind, Vite, built with Bun.

## The pipeline

```
guest (chat, call, photo)                                   Verwaltung (browser)
        │                                                          ▲
        ▼                                                          │  http://localhost:8000/twin/
POST /api/ask ──► case brain ──► event log ──┬──► GET /api/cases ──┤  flats coloured by case state
                 (agents, playbook,          │                     │
                  guards, jobs)              └──► SSE /api/stream ─┘  refresh on every new event
                                                                   │
                         POST /api/cases/{id}/action  ◄────────────┘  approve a step the guards held back
```

1. A guest reports a problem: the `/guest` page, a call, the SpareKey guest app or a photo all end in
   `POST /api/ask`.
2. The case brain opens or continues the case on the guest's flat, plans steps from the playbook, books jobs and
   writes every step to its event log.
3. The twin loads `GET /api/cases` when it starts. It then follows `GET /api/stream` (server-sent events named
   `brain`) and loads the cases again, at most every 400 ms, whenever events arrive.
4. Each case lands on the flat whose data-pack ID it carries (`unit_id`, for example `unt-a80ad179fd0b` = Loft 31).
   Building-wide cases (`scope: building`) mark the whole building.
5. If the guards blocked a step (compensation over the cap, an escalation), the flat shows an approval. Approving
   sends `POST /api/cases/{id}/action` with `{"action": "approve", "by": "verwaltung"}`. The brain records it as a
   human decision, and the stream updates every open twin.

The case brain serves the built twin from its own origin (`/twin/`), so the browser needs no CORS and no extra
port. When the case brain does not answer, the twin plays a recorded day in Lindenhof instead. The header shows
**● LIVE** or **REPLAY**.

### How a case is drawn

| Case brain field | Twin |
| --- | --- |
| `pending: needs_human` or `status: needs_human` | red, "needs human"; an approval when a step is `blocked` |
| `priority: P1` (open) | red |
| `pending: waiting_guest` | blue |
| other open cases | amber |
| `status: resolved` or `archived` | green |
| `jobs[]` | job list per flat: team, vendor, ETA, cost; `disrupted` when a vendor cancels, is sick, late or a no-show |
| `because[]` | headline and the evidence list (latest decisions) |
| `replies[]` | the guest's view: the last three replies |
| `scope: building` with `building_id` | building case banner on the Vorderhaus or Hinterhaus |

When a flat has several cases, an open case wins over a closed one, then the most recent. The mapping is in
`src/twin/liveOverlay.ts`, and its tests are in `src/twin/liveOverlay.test.ts`.

## Run it

| What | Command | Where |
| --- | --- | --- |
| Whole stack, twin built into the case brain image | `make up` | http://localhost:8000/twin/ |
| Check the pipeline end to end | `make twin-check` | sends one guest message, checks case, flat, stream and page |
| Work on the twin with hot reload | `make twin-install` once, then `make dev` | http://localhost:5174/twin/ (API forwarded to :8000) |
| Build the twin for a case brain started with `make run` | `make twin-build` | http://localhost:8000/twin/ |
| Unit tests | `make twin-test` | replay engine, lenses, live overlay |
| Force the replay | add `?replay=1` | |
| Twin hosted elsewhere | build with `VITE_CASE_BRAIN_URL=https://brain.host` and allow its origin in the case brain's `CORS_ORIGINS` | |

`make twin-check` prints one line per check:

```
PASS  twin page served at /twin/                 200
PASS  a current stay in a twin flat              Loft 31
PASS  guest message answered                     …
PASS  case listed by /api/cases                  case-…
PASS  case is on the flat the twin draws         Loft 31
PASS  case carries what the twin shows           status=… priority=… pending=… jobs=…
PASS  live stream carried the case's events      … events
```

## What changed in the prototype

The prototype came from Google AI Studio. To connect it to the case brain:

| Found | Change |
| --- | --- |
| Live mode only with `VITE_CASE_BRAIN_URL` or `?live=1` | Live by default against the serving origin; `?replay=1` forces the replay |
| Listened with `onmessage`, but the brain names its SSE events `brain`, so no live update ever arrived | Listens to `brain` events, starts after the last event it already shows, bunches refreshes together |
| Read `status === 'needs_human'`; the brain sets `pending`, so a case waiting for a person never turned red | Mapping table above |
| Last case per flat won, so an old resolved case could hide an open one | Open first, then most recent |
| Live data changed only the colour; jobs, headline and guest view stayed from the replay | Jobs, headline, evidence, next move, guest replies and building cases come from the live case |
| Sent `alternative`, which the brain does not accept, and reported success when the request failed | Sends only `approve`, `resolve` or `reopen`, validates the case ID and reports failures |
| No sign of live or replay | **● LIVE** / **REPLAY** badge |
| Unused server dependencies (Express, `@google/genai`, dotenv, motion) and AI Studio export files | Removed. The AI Studio files (screenshots, design notes, data dumps with guest first names) were moved out of the repository, not deleted, to `../twin-aistudio-export/` next to it |
| Floating versions (`^`) | Exact versions, like the rest of the repository |

## Open questions for the next round

- **More properties.** The geometry (`src/twin/lindenhofData.ts`) is written by hand for one property. Options: a
  generator from the data pack (`properties.json` and `units.json` give buildings, floors and units), or the
  procedural layout in `frontend/packages/building`, which the web app already plans to use. The two overlap and
  should become one.
- **Equipment state.** Lock battery levels and boiler state are replay data. The data pack has `smart_locks.json`;
  a case brain endpoint for equipment would make them live.
- **Where it lives.** Today the twin is served by the case brain. The Verwaltung may want it inside
  `frontend/web`, behind its sign-in, instead.
- **Access.** `/twin/` and `/api/cases` have no sign-in, like the rest of the local demo. Before real data, the twin
  needs the staff sign-in, and the case list needs filtering by property.
- **Gates.** The twin is not in the Bun workspace, so `bun run lint`, `fmt:check` and `check` at the root skip
  its dependencies but still lint its source. The prototype code uses runtime `typeof` checks and type
  assertions that the anti-slop rules ban; these need cleaning up before it joins the workspace.
