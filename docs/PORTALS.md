# Portals

SpareKey has three groups of users. Each one gets its own portal, and each portal is served by one server. The
endpoints behind every page are listed in [`ENDPOINTS.md`](ENDPOINTS.md).

| Portal      | Who                                | Start page                        | Server              |
| ----------- | ---------------------------------- | --------------------------------- | ------------------- |
| Arbio team  | Arbio developers and operations    | http://localhost:8000/            | case brain (8000)   |
| Hausmeister | Building managers and caretakers   | http://localhost:5173/hausmeister | web app (5173)      |
| Guest       | Tenants and guests, on their phone | http://localhost:3100/            | SpareKey API (3100) |

`make up` starts all three; `make web-dev` starts the web app on its own.

## Arbio team: how the brain decides

Pages from `frontend/brain-dashboard`, served by the case brain. The top navigation links them:

| Page                | Path       | Use it to                                                                                                                                    |
| ------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Command and control | `/`        | Brain performance, live guest call transcripts, team scenarios, and a chat as guest or operator with every agent, guard and tool in the run. |
| Decision trace      | `/trace`   | Read one run step by step: what each agent saw, what it proposed, which guard allowed it.                                                    |
| Log history         | `/history` | Browse every run and event; filter by run, case id, event type and actor.                                                                    |
| Tickets             | `/tickets` | The case board: owner team, priority, approve, resolve, reopen, budget.                                                                      |
| Call lab            | `/voice`   | Softphone call to the guest line; guest app invites; ring booked call-backs now.                                                             |
| Guest simulator     | `/guest`   | Type or talk as a guest with every step timed.                                                                                               |

## Hausmeister: the buildings

`frontend/web/src/hausmeister`, served by the web app. The page talks to the case brain through the dev proxy
(`/brain` → `CASE_BRAIN_URL`).

- Choose the Hausmeister; their buildings appear in 3D (the Blender model in `frontend/web/public`).
- Flats with open tickets light up by priority; click a flat or a ticket to focus it.
- Each ticket shows its note, booked jobs, web alternatives and the full trace of changes.
- Every change asks for an argument and optional reasoning steps: change status, hand to another Hausmeister,
  change priority, add a note, remove, archive. "New ticket" opens one by hand for the building or the flat in focus.
- The page follows `/brain/api/stream` and reloads when a `hm.ticket.*` event arrives.

`/hausmeister` and `/twin/` on the case brain redirect here (`WEB_APP_URL`).

## Guest: Poppy on the phone

Pages from `frontend/sparekey-web`, served by the SpareKey API. They are built for phones and install as web apps.

| Page     | Path     | What the guest does                                                                                                                                                               |
| -------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Poppy    | `/`      | Report a problem or leave a note by voice or text with the property code; check progress; confirm fixed.                                                                          |
| Call app | `/guest` | Opened from the one-use invite link (`/guest#pass=…`): pick a username, call Poppy, take Poppy's calls and call-backs, play voice messages. Rings with the app closed (Web Push). |

The invite link comes from the case brain (`POST /api/channels/sparekey/invite`, or the Call lab) and works once.
The guest never gives a phone number or email.

Staff pages on the same server: `/worker` (Poppy Worker, passkey sign-in), `/operator-login` and `/sparekey.html`
(office console, office account only).

## Login per portal (planned)

Today the SpareKey API and the TypeScript API check who is signed in; the case brain and the web app do not. The plan for one login page that sends each user to their
portal:

| Role        | Signs in with                                     | Lands on       | Must protect                                                                              |
| ----------- | ------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------- |
| Arbio team  | staff account with 2FA (TypeScript API `/auth/*`) | team portal    | every case brain page and `/api/*` except intake, webhooks and the SpareKey channel       |
| Hausmeister | staff account bound to one Hausmeister id         | `/hausmeister` | `/api/hausmeister/*`: only their own buildings; `by` taken from the session, not the form |
| Guest       | one-use invite pass, then username (exists today) | `/guest`       | `/api/tenant/*` (already session-checked)                                                 |

Until then, keep the case brain and the web app bound to localhost and set `VOICE_ADMIN_TOKEN` on any deployment
reachable from outside.
