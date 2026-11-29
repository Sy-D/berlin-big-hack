# Endpoints

Every HTTP and WebSocket endpoint of the demo stack. The case brain listens on port 8000 (interactive docs at
`/docs`), the SpareKey API on port 3100. The brain tables below are generated from the running application's routes
and handler docstrings; the SpareKey tables are kept by hand.

Shared rules: inputs are validated at the boundary (pydantic in the brain, explicit checks in SpareKey); guest text,
photos, model output and web results are treated as untrusted; logs carry no phone numbers, emails, codes,
transcripts or request bodies. Endpoints marked _admin_ need `Authorization: Bearer $VOICE_ADMIN_TOKEN` when that
variable is set (it is unset in local demos).

## Case brain (port 8000)

### Guest and operator messages

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/messages.py`

| Method | Path                            | What it does                                                                                                                                                                                    |
| ------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/ask`                      | A guest message (opens or continues a case) or an operator question; optional `photo`, `run_id`, `channel` (`chat`/`voice`). Returns the reply, case id, timings and what the vision agent saw. |
| POST   | `/api/jobs/{job_id}/disruption` | The booked vendor dropped out: find an alternative within budget, tell the supervisor, update the guest.                                                                                        |

### Photo evidence

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/photos.py`

| Method | Path                          | What it does                                                                                                                                                                                                      |
| ------ | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/photos/extract`         | Image extraction on its own: what the photo shows, whether it matches the text, and (with a reservation) which knowledge entries and earlier jobs in that flat it relates to. Stores the photo, writes no events. |
| GET    | `/api/photos/{photo_id}`      | A stored guest photo (by content hash).                                                                                                                                                                           |
| GET    | `/api/units/{unit_id}/photos` | A flat's photo evidence, newest first: from the knowledge graph, or from the event log when Neo4j is off.                                                                                                         |

### Inference metrics

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/metrics.py`

| Method | Path                     | What it does                                                                                     |
| ------ | ------------------------ | ------------------------------------------------------------------------------------------------ |
| GET    | `/api/metrics/inference` | The last `runs` completed runs (optionally of one reasoning profile) and the active model setup. |

### Cases and tickets

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/cases.py`

| Method | Path                             | What it does                                                                                         |
| ------ | -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| GET    | `/api/cases`                     | All cases with status, scope, priority and owner team.                                               |
| GET    | `/api/cases/{case_id}/evolution` | How a case changed over time, event by event.                                                        |
| POST   | `/api/cases/{case_id}/budget`    | Set the spend budget for one case (guards compensation and call-outs).                               |
| POST   | `/api/cases/{case_id}/action`    | Human actions on a ticket. Each one is an event (actor human:<by>), so the board and graph follow.   |
| GET    | `/api/cases/{case_id}/decisions` | The decision tree of a case: every planned step, executed or blocked, with its reason and evidence.  |
| GET    | `/api/cases/{case_id}/branches`  | Alternative branches the planner considered for a case.                                              |
| GET    | `/api/tickets`                   | The ticket board: open work per team, scope (reservation, unit, building), owner, next guest update. |

### Hausmeister tickets

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/hausmeister.py`. Every write takes `by`, `reason`
(the argument), `evidence` (up to 10 of `{kind, ref, quote}`) and `reasoning` (up to 8 steps). See `docs/HAUSMEISTER.md`.

| Method | Path                                         | What it does                                                                                             |
| ------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| GET    | `/api/hausmeister`                           | The roster: each Hausmeister, their buildings, open and blocked ticket counts.                           |
| GET    | `/api/hausmeister/statuses`                  | Ticket statuses and the allowed transitions.                                                             |
| GET    | `/api/hausmeister/tickets`                   | Tickets, filtered by `hausmeister`, `building`, `status` and `include` (active, removed, archived, all). |
| GET    | `/api/hausmeister/tickets/{id}`              | One ticket with its full trace: every change with argument, evidence and reasoning.                      |
| POST   | `/api/hausmeister/tickets`                   | Open a ticket for a building (the building's Hausmeister unless `hausmeister_id` is given).              |
| POST   | `/api/hausmeister/tickets/{id}/status`       | Change status; only allowed transitions (409 otherwise). `blocked` starts a web search for alternatives. |
| POST   | `/api/hausmeister/tickets/{id}/update`       | Change title, priority, category, note or due date.                                                      |
| POST   | `/api/hausmeister/tickets/{id}/reassign`     | Hand the ticket to another Hausmeister.                                                                  |
| POST   | `/api/hausmeister/tickets/{id}/remove`       | Remove the ticket (kept in the log, listed with `include=removed`).                                      |
| POST   | `/api/hausmeister/tickets/{id}/archive`      | Archive a done, cancelled or removed ticket; archived tickets are read only.                             |
| POST   | `/api/hausmeister/tickets/{id}/alternatives` | Search the web (Tavily) now for other technicians and help near the building.                            |

### Guest app intake (SpareKey API to case brain)

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/intake.py`. Server to server, `Authorization: Bearer
<SPAREKEY_BRAIN_TOKEN>`.

| Method | Path                    | What it does                                                                                                                                                                           |
| ------ | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/intake`           | A report from the guest app: the property code (listing reference such as `LST-7304`) and first name find the stay, then the case brain runs. Returns `matched`, `case_id`, `answer`.  |
| GET    | `/api/intake/{case_id}` | Guest-safe progress: status label, priority, jobs (who, ETA) and milestones with stable ids (case opened, booked, vendor dropped out, replies, call-back, resolved, caretaker ticket). |

### Event log and live stream

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/events.py`

| Method | Path          | What it does                                                                                             |
| ------ | ------------- | -------------------------------------------------------------------------------------------------------- |
| GET    | `/api/stream` | Every new event as SSE; with `run_id`, only that run's events (the guest page follows its own run live). |
| GET    | `/api/events` | The event log, filterable by `run_id`, `case_id` and type.                                               |
| GET    | `/api/runs`   | Recent runs with their first message, case, meter and duration (newest first).                           |

### Knowledge graph

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/graph.py`

| Method | Path                        | What it does                                                                                                                |
| ------ | --------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/graph`                | Graph for the dashboard: whole overview, one case (`case_id`) or one run (`run_id`); Neo4j or the in-memory graph.          |
| GET    | `/api/graph/stats`          | Node counts per label (with pruned counts) and learned relations for the active graph version (Neo4j only; 503 without it). |
| GET    | `/api/graph/node/{node_id}` | One node: label, properties, up to 40 links, and whether it may be pruned or deleted.                                       |
| POST   | `/api/graph/tag`            | Tag a node (for example `wrong`, `outdated`); logged as a human event.                                                      |
| POST   | `/api/graph/prune`          | Prune a node with a reason: `soft` hides it, `hard` deletes it where allowed; logged as a human event.                      |
| POST   | `/api/graph/restore`        | Bring back a pruned node.                                                                                                   |
| GET    | `/api/graph/candidates`     | Nodes the graph policy would prune: low-confidence facts, old resolved cases, tagged nodes.                                 |
| POST   | `/api/graph/prune/auto`     | Prune all candidates, or list them with `dry_run`.                                                                          |
| POST   | `/api/graph/janitor`        | Run the janitor agent over the graph now (`dry_run` to only report).                                                        |
| POST   | `/api/memory/compact`       | Compact long conversation threads: keeps the newest lines and records a `memory.compacted` event per thread.                |

### Scenarios

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/scenarios.py`

| Method | Path                           | What it does                                                                                     |
| ------ | ------------------------------ | ------------------------------------------------------------------------------------------------ |
| GET    | `/api/scenarios`               | Golden scenarios (scored by `make eval`) and custom ones (written in the dashboard, not scored). |
| POST   | `/api/scenarios`               | Save a custom multi-turn scenario for the eval.                                                  |
| DELETE | `/api/scenarios/{scenario_id}` | Delete a custom scenario.                                                                        |

### Evaluation

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/evals.py`

| Method | Path                 | What it does                                                                          |
| ------ | -------------------- | ------------------------------------------------------------------------------------- |
| POST   | `/api/eval/run`      | Run the golden eval (all or chosen cases) in the background.                          |
| GET    | `/api/eval/latest`   | Result of the latest eval run: score per case and check.                              |
| GET    | `/api/eval/golden`   | The golden scenarios and what each one expects.                                       |
| POST   | `/api/eval/check`    | Score runs made from the dashboard against one golden scenario's expectations.        |
| POST   | `/api/eval/followup` | Automatic checks for one follow-up reply; the human compares it with the `good` note. |

### Graph versions

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/versions.py`

| Method | Path            | What it does                                                      |
| ------ | --------------- | ----------------------------------------------------------------- |
| GET    | `/api/versions` | Graph versions (each eval run can start one) and which is active. |
| POST   | `/api/versions` | Start a new graph version.                                        |

### System, guardrails, data

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/system.py`

| Method | Path                    | What it does                                                                           |
| ------ | ----------------------- | -------------------------------------------------------------------------------------- |
| GET    | `/api/status`           | Health and configuration: models per agent, reasoning profile, graph, speech, tracing. |
| GET    | `/api/reservations`     | Current and upcoming stays from the data pack (no contact data).                       |
| POST   | `/api/reset`            | Clear the event log and local state (demo reset).                                      |
| GET    | `/api/guardrails`       | Current guardrails: budgets, compensation caps, janitor settings.                      |
| PUT    | `/api/guardrails`       | Change guardrails at runtime (validated).                                              |
| POST   | `/api/guardrails/reset` | Restore the default guardrails.                                                        |

### Voice, channels, call-backs, voice messages

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/voice.py`

| Method | Path                                                | What it does                                                                                                                                               |
| ------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/channels`                                     | Which voice and message channels are configured (no secrets).                                                                                              |
| POST   | `/api/channels/{channel}/answer`                    | Inbound call webhook (Vonage, Twilio, selfhosted): verifies the signature, returns a media grant.                                                          |
| POST   | `/api/channels/{channel}/event`                     | Call status webhook (signature checked, logged).                                                                                                           |
| WS     | `/api/channels/{channel}/ws`                        | Live call media: open media protocol (16 kHz PCM both ways, transcripts, `clear`, `hangup`, push-to-talk `talk` frames). Needs a single-use grant.         |
| POST   | `/api/channels/browser/session`                     | Start a softphone call from the browser; returns a single-use grant.                                                                                       |
| POST   | `/api/channels/sparekey/session`                    | The guest calls in from the SpareKey app. Only the SpareKey API may ask (shared token); it vouches for the user.                                           |
| POST   | `/api/channels/sparekey/invite`                     | A one-use link for the guest to join the SpareKey app with a username (no phone number, no e-mail). Needs the admin token when `VOICE_ADMIN_TOKEN` is set. |
| POST   | `/api/channels/{channel}/messages`                  | Inbound text message from a channel (signature checked), answered by the brain.                                                                            |
| POST   | `/api/calls/outbound`                               | Call a guest about their reservation (SpareKey app by username, or a phone channel). Needs the admin token when `VOICE_ADMIN_TOKEN` is set.                |
| GET    | `/api/callbacks`                                    | Booked call-backs and when each one rings.                                                                                                                 |
| POST   | `/api/callbacks/{callback_id}/now`                  | Demo: place a booked call-back now instead of waiting for it. Needs the admin token when `VOICE_ADMIN_TOKEN` is set.                                       |
| GET    | `/api/reservations/{reservation_id}/voice-messages` | Voice messages recorded for a stay.                                                                                                                        |
| GET    | `/api/voice-messages/{message_id}`                  | One voice message as WAV.                                                                                                                                  |
| POST   | `/api/speech/stt`                                   | Body: raw pcm_16000 (16-bit LE mono, 16 kHz), at most 60 s. Returns the transcript.                                                                        |
| POST   | `/api/speech/tts`                                   | Speak a reply in the guest's language (English if Gradium has no voice for it). Returns WAV.                                                               |

### Pages

Source: `backend/case-brain/src/case_brain/interfaces/http/routers/pages.py`

| Method | Path           | What it does                                                                                                                         |
| ------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/`            | Dashboard: chat, run panel, decision tree, graph.                                                                                    |
| GET    | `/trace`       | Decision trace page.                                                                                                                 |
| GET    | `/tickets`     | Ticket board page.                                                                                                                   |
| GET    | `/hausmeister` | Hausmeister board: tickets per caretaker by status, trace, changes, web alternatives.                                                |
| GET    | `/guest`       | Guest mode: type or talk to the brain; speech-to-text before it, text-to-speech after it, every step timed.                          |
| GET    | `/voice`       | Softphone: a live call to the guest line over the open media protocol.                                                               |
| GET    | `/twin/`       | Old link: redirects to the Hausmeister 3D view in the web app (`WEB_APP_URL`, default `http://localhost:5173`, path `/hausmeister`). |

## SpareKey API (port 3100)

### Accounts and sessions

Source: `backend/sparekey-api/server/auth.js`. Staff sign in with an emailed code (shown on screen locally) or a password.

| Method | Path                     | What it does                          |
| ------ | ------------------------ | ------------------------------------- |
| GET    | `/api/auth/me`           | The signed-in user, or none.          |
| GET    | `/api/auth/config`       | Which sign-in methods are on.         |
| POST   | `/api/auth/setup`        | Create the first office account.      |
| POST   | `/api/auth/password`     | Sign in with a password.              |
| POST   | `/api/auth/invites`      | Invite a worker (office only).        |
| POST   | `/api/auth/register`     | Accept an invite and pick a username. |
| POST   | `/api/auth/email/start`  | Send a sign-in code by email.         |
| POST   | `/api/auth/email/verify` | Check the code and start a session.   |

### Calls by username and notifications

Source: `backend/sparekey-api/server/calls.js`, `push.js`.

| Method     | Path                    | What it does                                                                                                                                                              |
| ---------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET        | `/api/events`           | Event feed the apps poll (`after=` cursor, or `latest=1` for the current cursor only): incoming calls, call state, voice messages. Polling also marks the user as online. |
| GET        | `/api/calls/incoming`   | Calls ringing for the signed-in user.                                                                                                                                     |
| POST       | `/api/lookup`           | Find a worker by username: online, accepts AI calls, rings with the app closed.                                                                                           |
| GET, PATCH | `/api/settings`         | Whether the worker accepts calls from the AI dispatcher.                                                                                                                  |
| POST       | `/api/signal`           | Call control: accept, decline, end.                                                                                                                                       |
| GET        | `/api/push/config`      | Web Push public key (VAPID).                                                                                                                                              |
| POST       | `/api/push/subscribe`   | Register this device for call and message notifications.                                                                                                                  |
| POST       | `/api/push/unsubscribe` | Remove this device.                                                                                                                                                       |

### Worker accounts and passkeys (Poppy Worker)

Source: `backend/sparekey-api/server/native-workers.js`. Office routes need the office account
(`SPAREKEY_OFFICE_EMAIL`); passkeys are bound to `SPAREKEY_PASSKEY_ORIGIN` (default `ORIGIN`).

| Method | Path                              | What it does                                                                     |
| ------ | --------------------------------- | -------------------------------------------------------------------------------- |
| GET    | `/api/native-workers`             | Office: worker accounts with their role and passkey state.                       |
| POST   | `/api/native-workers`             | Office: create a worker username for a role slot; returns a one-time setup code. |
| POST   | `/api/native-workers/setup-code`  | Office: issue a new setup code for a worker.                                     |
| POST   | `/api/native-workers/web/options` | Worker: passkey registration (with setup code) or sign-in options.               |
| POST   | `/api/native-workers/web/verify`  | Worker: verify the passkey; starts the session.                                  |

### Brain bridge: guests by username, no phone number

Source: `backend/sparekey-api/server/brain-bridge.js`. The brain authenticates with `SPAREKEY_BRAIN_TOKEN`; it knows reservations, never usernames.

| Method | Path                             | What it does                                                                                    |
| ------ | -------------------------------- | ----------------------------------------------------------------------------------------------- |
| GET    | `/api/brain/status`              | Whether the bridge is configured.                                                               |
| POST   | `/api/brain/passes`              | Brain: one-use join link for a reservation (the pass travels in the URL fragment).              |
| POST   | `/api/tenant/join`               | Guest: redeem the pass and pick a username (no email, no phone).                                |
| GET    | `/api/tenant/me`                 | Guest: their account and whether calls to SpareKey are on.                                      |
| POST   | `/api/brain/calls`               | Brain: ring the guest of a reservation (open app via the feed, closed app via push; 45 s ring). |
| GET    | `/api/tenant/calls/:id/media`    | Guest: media WebSocket URL and grant after accepting, once.                                     |
| POST   | `/api/tenant/call`               | Guest: call SpareKey; the bridge asks the brain for a session.                                  |
| POST   | `/api/brain/messages`            | Brain: deliver a recorded voice message (WAV) to the guest's app.                               |
| GET    | `/api/tenant/messages`           | Guest: their voice messages.                                                                    |
| GET    | `/api/tenant/messages/:id/audio` | Guest: play one voice message (marks it heard).                                                 |

### Office console and field tasks

Source: `backend/sparekey-api/server/sparekey-ops.js`. Office account only.

| Method | Path                                | What it does                                                                  |
| ------ | ----------------------------------- | ----------------------------------------------------------------------------- |
| GET    | `/api/sparekey/snapshot`            | Tasks, workers and routes for the console; claims public reports.             |
| POST   | `/api/sparekey/routes`              | Which worker (and backup) handles a role.                                     |
| POST   | `/api/sparekey/issues`              | Create a field task by property code.                                         |
| POST   | `/api/sparekey/issues/:id/retry`    | Call the assigned worker again.                                               |
| POST   | `/api/sparekey/issues/:id/status`   | Change a task's state.                                                        |
| POST   | `/api/sparekey/issues/:id/update`   | Post an update (shared with the guest if the task came from a public report). |
| POST   | `/api/sparekey/issues/:id/followup` | Set when to follow up.                                                        |
| POST   | `/api/sparekey/issues/:id/schedule` | Schedule the visit.                                                           |
| GET    | `/api/sparekey/issues/:id/image`    | The photo attached to a task.                                                 |

### Public agent (no account)

Source: `backend/sparekey-api/server/sparekey-public.js`. Rate limited per client.

| Method | Path                                  | What it does                                                                                                                                                                                                              |
| ------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/sparekey-public/status`         | Whether speech is available.                                                                                                                                                                                              |
| POST   | `/api/sparekey-public/voice/stt`      | Speech to text for the public agent.                                                                                                                                                                                      |
| POST   | `/api/sparekey-public/voice/tts`      | Text to speech for the public agent.                                                                                                                                                                                      |
| POST   | `/api/sparekey-public/cases`          | Report a problem by property code (optional photo); returns a reference and access token. With `SPAREKEY_BRAIN_TOKEN` and `BRAIN_URL` set, the report also goes to the case brain (`POST /api/intake`) in the background. |
| POST   | `/api/sparekey-public/cases/lookup`   | Check a report's status with reference and token; new case brain milestones are added as guest updates first.                                                                                                             |
| POST   | `/api/sparekey-public/cases/feedback` | The guest confirms the problem is fixed (closes the case) or still there (reopens it and calls the worker again).                                                                                                         |
| POST   | `/api/sparekey-public/cases/message`  | Add a message to a report.                                                                                                                                                                                                |

Also: `GET /api/health`, `GET /api/status`, pages `/` (public assistant), `/sparekey.html` (office console), `/worker` and `/sparekey-staff.html` (Poppy Worker), `/operator-login` (office sign-in), `/sparekey-guest.html` (guest app).
