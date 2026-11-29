# Endpoints and hooks

Every HTTP, WebSocket and server-sent-events endpoint of SpareKey, and every hook: the events one part publishes and
another part reacts to. Who uses which page is in [`PORTALS.md`](PORTALS.md); configuration is the root
[`.env.example`](../.env.example).

## Contents

1. [Servers at a glance](#servers-at-a-glance)
2. [Conventions](#conventions)
3. [Case brain API (port 8000)](#case-brain-api-port-8000)
4. [SpareKey API (port 3100)](#sparekey-api-port-3100)
5. [TypeScript API (port 3000)](#typescript-api-port-3000)
6. [Web app (port 5173)](#web-app-port-5173)
7. [Hooks](#hooks)
8. [Data shapes](#data-shapes)

## Servers at a glance

| Server         | Code                   | Port | Portal it serves                                      | Interactive docs               |
| -------------- | ---------------------- | ---- | ----------------------------------------------------- | ------------------------------ |
| Case brain     | `backend/case-brain`   | 8000 | Arbio team: pipeline, decision trace, log history     | http://localhost:8000/docs     |
| SpareKey API   | `backend/sparekey-api` | 3100 | Guests (Poppy app, call app), workers, office console | none; this file                |
| TypeScript API | `backend/api`          | 3000 | Staff sign-in with 2FA, case API on Postgres (`/app`) | `docs/FRONTEND_INTEGRATION.md` |
| Web app        | `frontend/web`         | 5173 | Hausmeister: 3D buildings and tickets; landing page   | none; this file                |

How they talk to each other:

```
guest phone ──► SpareKey API ──(POST /api/intake, bearer token)──► case brain
                     ▲                                                │
                     └──(POST /api/brain/calls, /messages, /passes)───┘   calls and voice messages back to the guest
web app /hausmeister ──(/brain proxy)──► case brain /api/hausmeister/*, /api/stream
web app /app         ──(/api, /auth proxy)──► TypeScript API
```

## Conventions

- **Bodies** are JSON unless a row says otherwise (`audio/wav`, raw PCM, image bytes).
- **Errors**: `422` invalid input (the case brain returns FastAPI's `detail` list), `401` not signed in or wrong
  token, `403` signed in but not allowed, `404` unknown id, `409` conflicts with the current state (an illegal
  status move, a reused run id), `429` rate limited, `503` the needed provider (Gradium, a channel) is not set up.
- **Untrusted text**: guest messages, team notes, web search results and model output. Render every string as
  text, never as HTML.
- **No personal data in logs**: no phone numbers, emails, codes, transcripts, tokens or request bodies.
- **Ids** have fixed shapes, checked on input:

  | Id                      | Pattern                       | Example            |
  | ----------------------- | ----------------------------- | ------------------ |
  | reservation             | `rsv-` + 12 hex               | `rsv-3eeb36b503f1` |
  | case                    | `case-` + up to 34 characters | `case-5127d78f`    |
  | run                     | 12 hex, or `human-<ts>`       | `9fbeeb9d4a98`     |
  | brain job               | `job-sk-` + hex               | `job-sk-356a6e`    |
  | building / unit         | `bld-…` / `unt-…`             | `bld-650cdd7b0c00` |
  | Hausmeister             | `hm-` + slug                  | `hm-lindenhof`     |
  | Hausmeister ticket      | `hmt-` + 10 hex               | `hmt-1a2b3c4d5e`   |
  | call-back               | `cb-` + 12 hex                | `cb-0f1e2d3c4b5a`  |
  | person (`by`)           | `[\w .@-]{1,40}`              | `Klaus Becker`     |
  | listing (property code) | listing `idReference`         | `LST-7304`         |

### Authentication today

| Server         | Who is checked                                                                                                                                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Case brain     | No user login yet (binds to 127.0.0.1). `SPAREKEY_BRAIN_TOKEN` guards the SpareKey channel and intake; `VOICE_ADMIN_TOKEN`, when set, guards outbound calls, invites and "ring now" (_admin_ below). Phone webhooks are signature-checked. |
| SpareKey API   | Session cookie. Guests: one-use pass then username. Workers: passkey (or emailed code in development). Office: the account whose email is `SPAREKEY_OFFICE_EMAIL`. The brain: `SPAREKEY_BRAIN_TOKEN`.                                      |
| TypeScript API | better-auth session with TOTP-first 2FA and Vonage Verify step-up.                                                                                                                                                                         |
| Web app        | None yet; `/hausmeister` picks the Hausmeister from the roster. The login per portal is planned in `PORTALS.md`.                                                                                                                           |

---

## Case brain API (port 8000)

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/`. Every write becomes an event in an append-only
log; case views, tickets, the decision tree and the graph are computed from that log, so after a write re-read the
view you show (or follow `/api/stream`).

### Messages and photos (`messages.py`, `photos.py`)

| Method | Path                            | What it does                                                                                                                      |
| ------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/ask`                      | A guest message or an operator question; runs the whole pipeline and returns the reply.                                           |
| POST   | `/api/jobs/{job_id}/disruption` | The booked vendor dropped out: find an alternative within budget, tell the supervisor, update the guest. Body `{kind, note, by}`. |
| POST   | `/api/photos/extract`           | Read a photo on its own: what it shows and whether it matches the text. Body `{photo, text, reservation_id}`.                     |
| GET    | `/api/photos/{photo_id}`        | The stored photo bytes.                                                                                                           |
| GET    | `/api/units/{unit_id}/photos`   | A flat's photo evidence, newest first.                                                                                            |

`POST /api/ask` takes 10 to 40 seconds with models on; follow `/api/stream?run_id=` to show progress.

| Field            | Type                      | Rules                                                                              |
| ---------------- | ------------------------- | ---------------------------------------------------------------------------------- |
| `text`           | string                    | 2 to 2000 characters                                                               |
| `role`           | `"guest"` or `"operator"` | default `"guest"`                                                                  |
| `reservation_id` | string or null            | required for `guest`                                                               |
| `budget_eur`     | number or null            | 0 to 10000; ticket budget when a case opens                                        |
| `photo`          | object or null            | `{"mime": "image/jpeg"\|"image/png"\|"image/webp", "data_b64": "…"}`, at most 5 MB |
| `run_id`         | string or null            | 12 hex chosen by the client to follow the run live; reuse returns 409              |
| `channel`        | `"chat"` or `"voice"`     | `"voice"`: the reply is spoken on a call that already greeted the guest            |

```json
{
  "role": "guest",
  "reservation_id": "rsv-3eeb36b503f1",
  "text": "The heating has been off since this morning."
}
```

Response: `{run_id, case_id, answer, trace_id, events, mode, llm, notes, meter: {tokens, input_tokens,
output_tokens, cost_usd, seconds, tripped}, timings: {total_ms, stages[]}}`, plus `photo` when one was sent. `mode`
is `case` (opened or continued a case), `question` (operator question) or `fallback` (no model or a run limit hit).

### Cases and tickets (`cases.py`)

| Method | Path                             | What it does                                                                                                   |
| ------ | -------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/cases`                     | Every case view ([shape](#case-view)).                                                                         |
| GET    | `/api/cases/{case_id}/evolution` | How the case changed run by run.                                                                               |
| GET    | `/api/cases/{case_id}/decisions` | Decisions with step, outcome, reason and evidence.                                                             |
| GET    | `/api/cases/{case_id}/branches`  | The decision tree: branches taken and not taken.                                                               |
| POST   | `/api/cases/{case_id}/action`    | A person acts on the case: `{action, step, note, by}`; `action` is approve, resolve, reopen, wait or archive.  |
| POST   | `/api/cases/{case_id}/budget`    | Set the ticket budget: `{amount_eur, note, by}`.                                                               |
| GET    | `/api/tickets`                   | The ticket board (cases with owner team, priority, next guest update); `include_pruned=true` adds pruned ones. |

### Event log and live stream (`events.py`)

| Method | Path          | Query               | What it does                                                                                                         |
| ------ | ------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/stream` | `after`, `run_id`   | Server-sent events: every new event (`event: brain`, data = [event](#event)); see [Hooks](#case-brain-event-stream). |
| GET    | `/api/events` | `run_id`, `case_id` | The event log, oldest first.                                                                                         |
| GET    | `/api/runs`   | `limit` (1 to 200)  | Recent runs, newest first: first message, case, meter, mode. Feeds the log history page.                             |

### Hausmeister tickets (`hausmeister.py`)

The building-side work that follows from a case, plus tickets people open by hand (`docs/HAUSMEISTER.md`). Every
write carries a trace: `by`, `reason` (the argument, 3 to 500 characters), `evidence` (up to 10
`{kind, ref, quote}`, kind one of event, job, photo, web, note, case, inspection) and `reasoning` (up to 8 steps).

| Method | Path                                         | Body                                                                                  | What it does                                                                                |
| ------ | -------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| GET    | `/api/hausmeister`                           |                                                                                       | The roster: each Hausmeister, their buildings, open and blocked counts.                     |
| GET    | `/api/hausmeister/statuses`                  |                                                                                       | Statuses and the allowed transitions.                                                       |
| GET    | `/api/hausmeister/tickets`                   | query `hausmeister`, `building`, `status`, `include` (active, removed, archived, all) | Tickets, newest first.                                                                      |
| GET    | `/api/hausmeister/tickets/{id}`              |                                                                                       | One ticket with its full history (every change and its trace).                              |
| POST   | `/api/hausmeister/tickets`                   | trace + `title, building_id, unit_id?, case_id?, category, priority, hausmeister_id?` | Open a ticket (201).                                                                        |
| POST   | `/api/hausmeister/tickets/{id}/status`       | trace + `to`                                                                          | Change status; illegal moves return 409. `blocked` starts a web search.                     |
| POST   | `/api/hausmeister/tickets/{id}/update`       | trace + any of `title, priority, category, note, due`                                 | Change details.                                                                             |
| POST   | `/api/hausmeister/tickets/{id}/reassign`     | trace + `to` (a Hausmeister id)                                                       | Hand the ticket over.                                                                       |
| POST   | `/api/hausmeister/tickets/{id}/remove`       | trace                                                                                 | Remove (kept in the log, listed with `include=removed`).                                    |
| POST   | `/api/hausmeister/tickets/{id}/archive`      | trace                                                                                 | Archive; archived tickets are read only.                                                    |
| POST   | `/api/hausmeister/tickets/{id}/alternatives` | trace                                                                                 | Search the web (Tavily) now for other technicians near the building; results are untrusted. |

Statuses: `open → acknowledged → in_progress → waiting / blocked → done`, and `cancelled`.

### Guest app intake (`intake.py`), server to server

`Authorization: Bearer <SPAREKEY_BRAIN_TOKEN>`. Called by the SpareKey API, never by a browser.

| Method | Path                    | What it does                                                                                                                                                              |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/intake`           | `{property_code, guest_name, text}`: the listing reference (`LST-7304`) and first name find the stay, then the pipeline runs. Returns `{matched, case_id, unit, answer}`. |
| GET    | `/api/intake/{case_id}` | Guest-safe progress: status label, priority, jobs (who, ETA) and milestones with stable ids (`brain-{seq}`, `hm-{ticket}-{n}`).                                           |

### Voice, channels, call-backs (`voice.py`)

| Method | Path                                                | What it does                                                                                                                 |
| ------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/channels`                                     | Which voice and message channels are configured (no secrets).                                                                |
| POST   | `/api/channels/{channel}/answer`                    | Inbound call webhook (Vonage, Twilio, selfhosted): signature checked; returns a media grant.                                 |
| POST   | `/api/channels/{channel}/event`                     | Call status webhook (signature checked, logged).                                                                             |
| WS     | `/api/channels/{channel}/ws`                        | Live call media: 16 kHz PCM both ways, transcripts, `clear`, `hangup`, push-to-talk `talk` frames. Needs a single-use grant. |
| POST   | `/api/channels/browser/session`                     | Start a softphone call from the browser: `{reservation_id}` → grant.                                                         |
| POST   | `/api/channels/sparekey/session`                    | The guest calls from the SpareKey app; only the SpareKey API may ask (brain token).                                          |
| POST   | `/api/channels/sparekey/invite`                     | _admin_. A one-use join link for the guest app: `{reservation_id}` → link.                                                   |
| POST   | `/api/channels/{channel}/messages`                  | Inbound text message (signature checked), answered by the brain.                                                             |
| POST   | `/api/calls/outbound`                               | _admin_. Call a guest about their stay: `{reservation_id, channel, message}`.                                                |
| GET    | `/api/callbacks`                                    | Booked call-backs and when each rings (default 20 s after booking).                                                          |
| POST   | `/api/callbacks/{callback_id}/now`                  | _admin_. Ring a booked call-back now.                                                                                        |
| GET    | `/api/reservations/{reservation_id}/voice-messages` | Voice messages recorded for a stay.                                                                                          |
| GET    | `/api/voice-messages/{message_id}`                  | One voice message as `audio/wav`.                                                                                            |
| POST   | `/api/speech/stt`                                   | Body: raw `pcm_16000` (16-bit LE mono), at most 60 s; query `language`. Returns the transcript.                              |
| POST   | `/api/speech/tts`                                   | `{text, language}` → `audio/wav` in the guest's language.                                                                    |

### Knowledge graph, versions, scenarios, evaluation (`graph.py`, `versions.py`, `scenarios.py`, `evals.py`)

| Method | Path                        | What it does                                                              |
| ------ | --------------------------- | ------------------------------------------------------------------------- |
| GET    | `/api/graph`                | Graph view; query `run_id`, `case_id`, `scope`, `gv` (graph version).     |
| GET    | `/api/graph/stats`          | Node and edge counts, growth.                                             |
| GET    | `/api/graph/node/{node_id}` | One node with its neighbours.                                             |
| POST   | `/api/graph/tag`            | Tag a node: `{node_id, tag, by}`.                                         |
| POST   | `/api/graph/prune`          | Prune a node: `{node_id, reason, mode, by}`.                              |
| POST   | `/api/graph/restore`        | Undo a prune: `{node_id, tag, by}`.                                       |
| GET    | `/api/graph/candidates`     | Nodes the janitor would prune.                                            |
| POST   | `/api/graph/prune/auto`     | Prune the candidates: `{dry_run, by}`.                                    |
| POST   | `/api/graph/janitor`        | Run a hygiene cycle now: `{dry_run}`.                                     |
| POST   | `/api/memory/compact`       | Summarise old chat lines.                                                 |
| GET    | `/api/versions`             | Graph versions.                                                           |
| POST   | `/api/versions`             | Start a new graph version: `{label, note}`.                               |
| GET    | `/api/scenarios`            | Golden scenarios (scored by `make eval`) and custom ones.                 |
| POST   | `/api/scenarios`            | Save a custom scenario: `{title, tags, turns, followups}`.                |
| DELETE | `/api/scenarios/{id}`       | Delete a custom scenario.                                                 |
| POST   | `/api/eval/run`             | Run golden scenarios: `{case_ids, fresh, publish, maintain, wait}`.       |
| GET    | `/api/eval/latest`          | The last evaluation result.                                               |
| GET    | `/api/eval/golden`          | The golden set with expectations.                                         |
| POST   | `/api/eval/check`           | Score dashboard runs against one golden scenario: `{golden_id, run_ids}`. |
| POST   | `/api/eval/followup`        | Check one follow-up reply: `{golden_id, case_id, run_id}`.                |

### System (`system.py`, `metrics.py`)

| Method | Path                         | What it does                                                                       |
| ------ | ---------------------------- | ---------------------------------------------------------------------------------- |
| GET    | `/api/status`                | Health and setup: models per agent, reasoning profile, graph, speech, tracing.     |
| GET    | `/api/reservations`          | Current and upcoming stays from the data pack (no contact data).                   |
| POST   | `/api/reset`                 | Clear the event log and local state (demo reset).                                  |
| GET    | `/api/guardrails`            | Budgets, run limits, janitor and eval settings.                                    |
| PUT    | `/api/guardrails`            | Change guardrails at runtime (validated).                                          |
| POST   | `/api/guardrails/reset`      | Restore the defaults.                                                              |
| GET    | `/api/guardrails/compliance` | Every guardrail measured over the active version: limit, measured, within or over. |
| GET    | `/api/metrics/inference`     | Latency and cost of the last `runs` runs per stage and agent; query `reasoning`.   |

### Pages: the Arbio team portal (`pages.py`)

| Path                     | Page                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `/`                      | Command and control: brain performance, live call transcripts, team scenarios, chat, decision tree, graph. |
| `/trace`                 | Decision trace of one run (`?run=<id>`): every agent, tool call, guard and decision.                       |
| `/history`               | Log history: every run and event, filterable by run, case, type and actor.                                 |
| `/tickets`               | Case ticket board.                                                                                         |
| `/voice`                 | Call lab: softphone, guest app invites, booked call-backs.                                                 |
| `/guest`                 | Guest simulator: type or talk as a guest, every step timed.                                                |
| `/hausmeister`, `/twin/` | Redirect to the Hausmeister portal (`WEB_APP_URL` + `/hausmeister`).                                       |
| `/static/*`              | Page assets.                                                                                               |

---

## SpareKey API (port 3100)

Source: `backend/sparekey-api/server/`. Session cookie auth; inputs checked by hand at each route.

### Public Poppy agent, no account (`sparekey-public.js`)

Rate limited per client. The guest keeps `{reference, token}` from the report; the property code alone reveals nothing.

| Method | Path                                  | Body                                             | What it does                                                                                                                                       |
| ------ | ------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/sparekey-public/status`         |                                                  | `{voice}`: whether speech is available.                                                                                                            |
| POST   | `/api/sparekey-public/voice/stt`      | `{audio: base64 WAV}`                            | `{text}`.                                                                                                                                          |
| POST   | `/api/sparekey-public/voice/tts`      | `{text}` (max 500)                               | `audio/wav`.                                                                                                                                       |
| POST   | `/api/sparekey-public/cases`          | `{propertyCode, guestName, problem, imageData?}` | 201 `{reference, token, status, role, officeConnected, brain}`. Also forwards the report to the case brain (`POST /api/intake`) in the background. |
| POST   | `/api/sparekey-public/cases/lookup`   | `{reference, token}`                             | Status and updates; first pulls new case brain milestones in as guest updates (at most every 4 s).                                                 |
| POST   | `/api/sparekey-public/cases/feedback` | `{reference, token, fixed}`                      | Fixed closes the case; not fixed reopens it and calls the worker again.                                                                            |
| POST   | `/api/sparekey-public/cases/message`  | `{reference, token, message}` (max 1000)         | A message for the assigned worker; spoken on their next call.                                                                                      |

### Guest call app, by username (`brain-bridge.js`)

Guests never give a phone number or email. Routes marked _brain_ need `Authorization: Bearer <SPAREKEY_BRAIN_TOKEN>`.

| Method | Path                             | Who     | What it does                                                                        |
| ------ | -------------------------------- | ------- | ----------------------------------------------------------------------------------- |
| GET    | `/api/brain/status`              | any     | Whether the bridge is configured.                                                   |
| POST   | `/api/brain/passes`              | _brain_ | One-use join link for a reservation: `{link: <origin>/guest#pass=…, expiresAt}`.    |
| POST   | `/api/tenant/join`               | guest   | Redeem the pass and choose a username; starts the session.                          |
| GET    | `/api/tenant/me`                 | guest   | Their account and whether calls are on.                                             |
| POST   | `/api/brain/calls`               | _brain_ | Ring the guest of a reservation (open app via the feed, closed app via push; 45 s). |
| GET    | `/api/tenant/calls/:id/media`    | guest   | After accepting: media WebSocket URL and grant, once.                               |
| POST   | `/api/tenant/call`               | guest   | Call Poppy; the bridge asks the brain for a session.                                |
| POST   | `/api/brain/messages`            | _brain_ | Deliver a recorded voice message (WAV) to the guest's app.                          |
| GET    | `/api/tenant/messages`           | guest   | Their voice messages.                                                               |
| GET    | `/api/tenant/messages/:id/audio` | guest   | Play one (marks it heard).                                                          |

### Calls and notifications, guests and workers (`calls.js`, `push.js`)

| Method     | Path                    | What it does                                                                                                                                |
| ---------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| GET        | `/api/events`           | The polling feed (`after=<cursor>`, or `latest=1` for the cursor only); see [Hooks](#sparekey-polling-feed). Polling marks the user online. |
| GET        | `/api/calls/incoming`   | Calls ringing for the signed-in user.                                                                                                       |
| POST       | `/api/lookup`           | Find a worker by username: online, accepts AI calls, rings with the app closed.                                                             |
| GET, PATCH | `/api/settings`         | Whether the user accepts calls from Poppy.                                                                                                  |
| POST       | `/api/signal`           | Call control: accept, decline, end.                                                                                                         |
| GET        | `/api/push/config`      | Web Push public key.                                                                                                                        |
| POST       | `/api/push/subscribe`   | Register this device for notifications.                                                                                                     |
| POST       | `/api/push/unsubscribe` | Remove this device.                                                                                                                         |

### Accounts (`auth.js`, `native-workers.js`)

| Method | Path                                     | Who    | What it does                                                                |
| ------ | ---------------------------------------- | ------ | --------------------------------------------------------------------------- |
| GET    | `/api/auth/me`                           | any    | The signed-in user, or none.                                                |
| GET    | `/api/auth/config`                       | any    | `{production, officeReady, officeEmail}`.                                   |
| POST   | `/api/auth/setup`                        | any    | Create the office account once, with `SPAREKEY_SETUP_TOKEN` (hosted).       |
| POST   | `/api/auth/password`, `/office-password` | any    | Sign in with email and password (`/office-password`: office only).          |
| POST   | `/api/auth/logout`                       | user   | End the session.                                                            |
| POST   | `/api/auth/invites`                      | office | One-use worker invite, optionally for a role and route slot.                |
| POST   | `/api/auth/register`                     | any    | Accept an invite; the role route is filled from the invite.                 |
| POST   | `/api/auth/email/start`                  | any    | Send a sign-in code (shown on screen in development).                       |
| POST   | `/api/auth/email/verify`                 | any    | Check the code; `{needsHandle}` asks for a username first.                  |
| GET    | `/api/native-workers`                    | office | Worker accounts with role and passkey state.                                |
| POST   | `/api/native-workers`                    | office | Create a worker for a role slot; returns a one-time setup code.             |
| POST   | `/api/native-workers/setup-code`         | office | A new setup code for a worker.                                              |
| POST   | `/api/native-workers/web/options`        | worker | Passkey registration (with setup code) or sign-in options.                  |
| POST   | `/api/native-workers/web/verify`         | worker | Verify the passkey; starts the session. Bound to `SPAREKEY_PASSKEY_ORIGIN`. |

### Office console and worker tasks (`sparekey-ops.js`)

| Method | Path                                | Who                   | What it does                                                                            |
| ------ | ----------------------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| GET    | `/api/sparekey/snapshot`            | office, worker        | Issues, routes, updates and jobs (`scope=field` or `worker` for the worker's own view). |
| POST   | `/api/sparekey/routes`              | office                | Which worker and backup handle a role.                                                  |
| POST   | `/api/sparekey/issues`              | office                | Create a task by property code; dispatch is queued.                                     |
| POST   | `/api/sparekey/issues/:id/retry`    | office                | Call the assigned worker again.                                                         |
| POST   | `/api/sparekey/issues/:id/status`   | office, worker        | Change a task's state.                                                                  |
| POST   | `/api/sparekey/issues/:id/update`   | office                | Post an update (reaches the guest if the task came from a report).                      |
| POST   | `/api/sparekey/issues/:id/followup` | office                | When to follow up (within 90 days).                                                     |
| POST   | `/api/sparekey/issues/:id/schedule` | office                | Schedule the visit (within a year).                                                     |
| GET    | `/api/sparekey/issues/:id/image`    | office, worker, guest | The task's photo.                                                                       |

### Other routes and pages

`GET /api/health`, `GET /api/status` (`{gradium: {enabled}}`). Pages: `/` Poppy app (guests), `/guest` guest call
app (also `/sparekey-guest.html`), `/worker` Poppy Worker (also `/sparekey-staff.html`), `/operator-login` office
sign-in, `/sparekey.html` office console with the Stress lab tab (office account only). `/stress/index.json` and
`/stress/<batch>.html`: saved stress tests of the case brain, office account only.

---

## TypeScript API (port 3000)

Source: `backend/api/src/` (Hono on Bun). Request and response contracts with file and line citations are in
[`FRONTEND_INTEGRATION.md`](FRONTEND_INTEGRATION.md); this is the map.

| Method | Path                                                                      | What it does                                                          |
| ------ | ------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| POST   | `/auth/login`, `/auth/logout`                                             | Staff sign-in and sign-out.                                           |
| GET    | `/auth/session`, `/auth/protected`                                        | Current session; a route that needs one.                              |
| POST   | `/auth/setup/totp`, `/auth/setup/totp/confirm`                            | Enrol an authenticator app.                                           |
| POST   | `/auth/change/password`, `/auth/change/totp`, `/auth/change/totp/confirm` | Change password or authenticator.                                     |
| POST   | `/auth/phone/start`, `/auth/phone/cancel`, `/auth/verify/phone`           | Vonage Verify step-up.                                                |
| POST   | `/auth/enroll/phone`, `/auth/enroll/phone/confirm`, `/auth/verify/`       | Phone enrolment and verification.                                     |
| POST   | `/guest/cases`                                                            | A guest reports a problem; the playbook runs.                         |
| GET    | `/guest/cases/:id`                                                        | The guest's case.                                                     |
| POST   | `/guest/cases/:id/confirmation`                                           | The guest confirms the fix.                                           |
| GET    | `/guest/step-up`; POST `/guest/step-up/start`, `/cancel`                  | Guest step-up before sensitive steps.                                 |
| POST   | `/guest/verify/key-box`                                                   | Release a key-box code after step-up.                                 |
| GET    | `/ops/board`                                                              | Operations board snapshot.                                            |
| GET    | `/ops/stream`                                                             | Server-sent board changes; see [Hooks](#typescript-api-board-stream). |
| POST   | `/ops/approvals/:id/decision`                                             | Approve or reject a step.                                             |
| POST   | `/ops/tickets/:id/assignment`                                             | Assign a ticket.                                                      |
| POST   | `/tech/tickets/:id/report`, `/tech/tickets/:id/key-box`                   | Technician report; key-box access with step-up.                       |
| WS     | `/api/voice/:mode`                                                        | Gradium speech (`stt` or `tts`) for signed-in users.                  |
| POST   | `/api/vitals`                                                             | Web vitals from the web app (sampled).                                |

---

## Web app (port 5173)

`frontend/web` (React, TanStack Router). The Vite dev server proxies `/api` and `/auth` to the TypeScript API and
`/brain/*` to the case brain (`CASE_BRAIN_URL`, prefix removed).

| Route                              | Portal      | Reads                                                                                                                      |
| ---------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/hausmeister`                     | Hausmeister | `/brain/api/hausmeister`, `/tickets`, `/tickets/{id}`, `/statuses`, writes the traced actions, follows `/brain/api/stream` |
| `/`                                | public      | Landing page with the 3D building and chat (no backend)                                                                    |
| `/app`, `/units`, `/units/$unitId` | staff       | TypeScript API; fixtures for units                                                                                         |

---

## Hooks

A hook is an event one part publishes and another part reacts to. Subscribe to these instead of polling views.

### Case brain event stream

`GET /api/stream?after=<seq>&run_id=<id>` sends every event appended to the log as server-sent events named
`brain`, data = one [event](#event) as JSON. `after` resumes from a sequence number; `run_id` limits the stream to
one run. Event types, grouped:

| Group       | Types                                                                                                                                                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intake      | `message.received`, `message.rejected`, `entity.resolved`, `memory.loaded`, `classified`, `photo.received`, `photo.unread`, `photo.analysed`, `photo.attached`, `photo.matched`                                                                                                                   |
| Agents      | `agent.started`, `agent.output`, `tool.called`, `tool.result`, `usage.recorded`                                                                                                                                                                                                                   |
| Case        | `case.opened`, `case.updated`, `case.linked`, `scope.widened`, `case.similar`, `case.state`, `conversation.turn`                                                                                                                                                                                  |
| Evidence    | `detector.fired`, `conflict.detected`, `fact.recorded`                                                                                                                                                                                                                                            |
| Decisions   | `step.proposed`, `guard.passed`, `guard.blocked`, `decision.recorded`, `decision.flagged`, `step.skipped`, `step.executed`, `plan.amended`                                                                                                                                                        |
| Money       | `budget.set`, `budget.checked`, `budget.status`, `vendor.search`                                                                                                                                                                                                                                  |
| Jobs        | `job.created`, `job.disrupted`, `supervisor.notified`                                                                                                                                                                                                                                             |
| Replies     | `reply.reviewed`, `reply.sent`, `answer.sent`                                                                                                                                                                                                                                                     |
| People      | `human.approved`, `case.resolved`, `case.reopened`, `case.waiting`, `case.archived`                                                                                                                                                                                                               |
| Calls       | `call.dialing`, `call.started`, `call.identify`, `call.turn`, `call.handoff`, `call.reply_dropped`, `call.brain_failed`, `call.ended`, `call.callback_offered`, `call.callback_answer`, `callback.scheduled`, `callback.placed`, `callback.failed`, `callback.cancelled`, `voice_message.created` |
| Hausmeister | `hm.ticket.created`, `hm.ticket.status`, `hm.ticket.updated`, `hm.ticket.reassigned`, `hm.ticket.removed`, `hm.ticket.archived`, `hm.ticket.alternatives`                                                                                                                                         |
| Run         | `run.completed`, `guardrail.tripped`                                                                                                                                                                                                                                                              |
| Upkeep      | `graph.tagged`, `graph.pruned`, `graph.restored`, `graph.version_created`, `janitor.started`, `janitor.completed`, `memory.compacted`, `eval.completed`                                                                                                                                           |

Model-written payload values may be strings where you expect numbers.

### Reactors inside the case brain

Background tasks started with the app (`interfaces/http/app.py`) that follow the log and write new events:

| Reactor                                              | Listens to                                                                        | Writes                                                                                                                                                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hausmeister desk (`application/hausmeister_desk.py`) | `job.created`, `job.disrupted`, `case.resolved`, `case.reopened`, `case.archived` | `hm.ticket.*`: opens a ticket for booked work, blocks it and searches the web when a vendor drops out, closes or reopens it with the case. Idempotent per source event. |
| Call-backs (`application/voice/callbacks.py`)        | `callback.scheduled` (a guest said yes on a call)                                 | `callback.placed` or `callback.failed`; rings through the SpareKey API (`POST /api/brain/calls`)                                                                        |
| Graph janitor (`application/janitor.py`)             | a timer (`guardrails.janitor.interval_minutes`)                                   | `janitor.*`, `graph.pruned`                                                                                                                                             |

### Webhooks the servers call on each other

| From                    | To                                                                 | When                                                                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SpareKey API            | case brain `POST /api/intake`                                      | A guest reports in the Poppy app (`brain-intake.js` `forward`).                                                                                                                                        |
| SpareKey API            | case brain `GET /api/intake/{case_id}`                             | The guest checks the case (`brain-intake.js` `sync`, every 4 s at most); new milestones become guest updates (`kind: brain_progress`), the issue state follows (jobs → `progress`, resolved → `done`). |
| SpareKey API            | case brain `POST /api/channels/sparekey/session`                   | The guest taps Call in the guest app.                                                                                                                                                                  |
| case brain              | SpareKey API `POST /api/brain/passes`                              | An invite link is asked for (call lab, outbound call).                                                                                                                                                 |
| case brain              | SpareKey API `POST /api/brain/calls`                               | Outbound call or call-back to a guest by reservation.                                                                                                                                                  |
| case brain              | SpareKey API `POST /api/brain/messages`                            | A voice message for a guest who did not take the call-back.                                                                                                                                            |
| Vonage, Twilio, own PBX | case brain `/api/channels/{channel}/answer`, `/event`, `/messages` | Phone calls and texts (signed).                                                                                                                                                                        |

All server-to-server calls use `SPAREKEY_BRAIN_TOKEN` (32+ characters, `make env` generates it).

### SpareKey polling feed

`GET /api/events?after=<cursor>` returns `{cursor, events[]}` for the signed-in user; apps poll it every few
seconds (`sparekey-transport.js` resumes from a cursor). Event types: `call` (incoming, accepted, declined, ended,
with `callId` and state) and `voice-message` (`messageId`). Workers' jobs inside the SpareKey API run on a
10-second loop (`automation.js`): `dispatch` calls the routed worker (retried twice, then flagged for the office),
`followup` calls again at the scheduled time; routes queue them through `hooks.enqueue(issueId, kind, at?)`.

### Push notifications

Sent with Web Push to subscribed devices when the app is closed (`push.js`, handled in `sparekey-sw.js`):

| `type`          | Fields      | Shown as                         | Opens                 |
| --------------- | ----------- | -------------------------------- | --------------------- |
| `call`          | `callId`    | Incoming Poppy call (worker)     | `/worker?call=<id>`   |
| `message`       | `issueId`   | New Poppy worker message         | `/worker`             |
| `guest-call`    | `callId`    | Poppy is calling (guest)         | `/guest?call=<id>`    |
| `voice-message` | `messageId` | Voice message from Poppy (guest) | `/guest?message=<id>` |

Payloads carry ids only; the app fetches the rest after sign-in.

### TypeScript API board stream

`GET /ops/stream` (staff session): first event `board` with the snapshot, then one event per change, named by its
kind: `reported`, `guest_confirmation`, `scope_decision`, `action_decision`, `ticket_progress`, `handover`.

---

## Data shapes

### Event

`{seq, id, at, type, case_id, run_id, actor, summary, payload, refs}`. `actor` is a component or agent
(`classifier`, `triage_agent`, `guards`, `human:<by>`); `refs` point to other events, jobs or photos.

### Case view

Returned by `/api/cases` and the case write routes.

| Field                                                         | Meaning                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------- |
| `id`, `case_type`, `priority`, `status`                       | status: `triaged`, `in_progress`, `needs_human`, `resolved` |
| `scope`, `scope_id`                                           | `reservation` or `building`, and its id                     |
| `owner_team`, `reservations`, `unit_id`, `building_id`        |                                                             |
| `facts`, `conflicts`                                          | what the brain learned and what disagrees                   |
| `jobs`, `steps`, `decisions`                                  | booked work, playbook steps, decisions with evidence        |
| `replies`, `reviews`                                          | replies sent and how each was checked                       |
| `because`                                                     | plain-English reasons for the current state                 |
| `linked_cases`, `flags`, `followups`, `pending`               | `pending`: who must act next                                |
| `budget_eur`, `committed_eur`, `disruptions`                  |                                                             |
| `opened_at`, `first_reply_at`, `last_event_at`, `resolved_at` |                                                             |

### Hausmeister ticket

`{id, title, building_id, hausmeister_id, status, category, priority, unit_id, case_id, source, note, jobs[],
alternatives: {area, trust, results[]}, removed, archived, updated_at}`; the single-ticket route adds `history[]`
with `{seq, at, type, actor, summary, reason, evidence[], reasoning[]}` per change.
