# Frontend integration contract

On this branch `apps/web` is `frontend/web`, `apps/api` is `backend/api`, `packages/*` are under `backend/packages`
and `frontend/packages`, and `infra/gcp-vm` is `deploy/gcp-vm`. Citations below keep the paths of the refs they
quote.

This document is for the coding agents that wire the new web frontend to the API (Fynn: auth and case API) and to
the case brain (Oussema). It states what each screen does, what call it makes today, what is missing, and what blocks
integration. The proposed split is: the brain proposes allowed playbook step ids; the TypeScript API is the system of
record and executes them.

## Refs and citation format

Citations use `ref:path:line`. All refs are on `origin`, read on 2026-11-29.

| Short ref     | Branch                  | Commit    | What it holds                                                   |
| ------------- | ----------------------- | --------- | --------------------------------------------------------------- |
| `main`        | `main`                  | `4b51ac0` | API (`apps/api`), DB schema, playbook engine, building package  |
| `landing`     | `proto/landing-split`   | `c8f9896` | New landing at `/` (PR #59), includes `landing-prompt-neon`     |
| `ops`         | `feat/operator-board`   | `f5cae45` | Operator board at `/ops` (PR #54), adds `GET /api/ops/staff`    |
| `auth-ui`     | `feat/auth-ui`          | `ea91327` | Sign-in, TOTP setup, guest step-up, technician key box (PR #58) |
| `dev`         | `chore/dev-script`      | `b93cb4f` | `bun run dev` and the Vite proxy (PR #55)                       |
| `cloud-build` | `infra/cloud-build`     | `30d2873` | Lab Caddyfile routing and Dockerfile (PR #49)                   |
| `brain`       | `feat/case-brain-agent` | `1c9b868` | Python case brain (FastAPI, Google ADK)                         |

PR #50 has the head `feat/brain-into-main` (`f072ae7`), not `feat/case-brain-agent`. The two branches have diverged;
`feat/case-brain-agent` is newer. This document reads `feat/case-brain-agent`. See open question 14.

## 1. Screens, roles and the data they need

### Guest: landing chat and 3D marking (`/`)

`landing:apps/web/src/routes/index.tsx:5-7` mounts `LandingSplitPage` at `/`. The page shows the 3D demo building
next to a chat (`landing:apps/web/src/proto/landing-split/README.md:11-16`).

What the guest does:

1. Taps an apartment to look inside, then taps a part to mark it: `unit`, `riser`, `stopcock`, `keyBox` or
   `frontDoor` (`landing:apps/web/src/proto/landing-split/parts.ts:6`), with status `broken` or `attention`
   (`parts.ts:9`). Only units on the shared riser have a riser part (`parts.ts:57-62`).
2. Sends text and marks as one request: `{ text, marks }` (`landing:apps/web/src/proto/landing-split/page.tsx:85-102`),
   schema `chatRequestSchema` with `text` up to 500 characters and up to 24 marks
   (`landing:apps/web/src/proto/landing-split/reply.ts:7-10`).
3. Reads a reply: an intro line, ticket cards and an optional invite to mark the part
   (`landing:apps/web/src/proto/landing-split/reply.ts:99-108`). Each card shows title, summary, urgency, the marked
   parts, next step, technician and arrival (`reply.ts:90-97`, `landing:apps/web/src/proto/landing-split/chat.tsx:190-215`).
4. The model lights the units on the reply's tickets and the riser when it is on a ticket (`reply.ts:104-107`,
   `page.tsx:30-33`).
5. Speaks instead of typing. The mic uses the browser Web Speech API, not Gradium
   (`landing:apps/web/src/proto/landing-prompt-neon/mic.tsx:5-6`, `mic.tsx:51-53`).

All of this is demo data today. `planReply` is keyword triage over fixed playbooks with invented technicians and
arrival times (`reply.ts:26-32`, `reply.ts:57-88`, `reply.ts:162-273`). It runs after a fixed 1.1 s pause
(`page.tsx:11`, `page.tsx:96-101`). The top bar says "Demo building, Torstrasse 112" and has an empty account slot
for the sign-in button (`page.tsx:151-153`). The neon chat (`landing-prompt-neon/use-chat.ts:67-97`) uses
`matchResolutionPlan` from `scenarios.ts`, which names three addresses
(`landing:apps/web/src/proto/landing-prompt-neon/scenarios.ts:35`, `:50`, `:65`); `landing-split` does not use
`useChat` (`landing-split/README.md:37-38`).

Data the guest screen needs from the backend:

- Who the guest is: a reservation, its unit and building.
- The building layout in the ids the 3D model uses (see "Building, unit and part ids").
- On send: the created case and its triage result (playbook step, urgency, units on the ticket, owner, next update).
- After send: status changes and guest-visible updates.
- Optional: key-box code after a phone step-up, and server voice.

### Technician: job and key-box step-up (`/tech`, `/tech/$ticketId`)

The API already accepts web-vitals beacons for `/tech` and `/tech/$ticketId` (`main:apps/api/src/app.ts:368-378`),
but no route file exists on any ref read here. `auth-ui` has the key-box step-up component and its client:
`releaseKeyBox(ticketId, unitId)` posts a TOTP code and gets the code for 60 s
(`auth-ui:apps/web/src/auth/api.ts:101-125`).

Data the technician screen needs: the jobs assigned to me, for each job its title, priority, deadlines, building and
the linked units with **UUID** unit ids (the key-box route requires `unitId: z.uuid()`,
`main:apps/api/src/case-routes.ts:65`), and actions "done", "blocked" and "release key box".

### Operator: board (`/ops`)

`ops:apps/web/src/routes/ops.tsx` is already wired to the real API, not to demo data. It reads the session
(`ops:apps/web/src/ops/board-api.ts:98-110`), the board (`board-api.ts:114-120`), the assignable staff
(`board-api.ts:126-130`), and posts approval decisions and assignments (`board-api.ts:132-138`). A stream hook keeps
the board current (`ops:apps/web/src/ops/use-board-stream.ts:26-77`). The 2D cutaway hard-codes the demo layout from
unit labels because the API stores no floor plan (`ops:apps/web/src/ops/cutaway.tsx:6-9`, `cutaway.tsx:21-29`).
Unauthenticated users go to `/sign-in` (`ops:apps/web/src/routes/ops.tsx:24-25`), which `auth-ui` adds
(`auth-ui:apps/web/src/routes/sign-in.tsx`).

## 2. API calls per UI action

### Common rules (all routes)

- Two prefixes. Case routes are mounted under `/api` (`main:apps/api/src/app.ts:385-394`). Auth and guest step-up are
  at the root: `/auth/*` (`app.ts:173-305`) and `/guest/step-up*`, `/guest/verify/key-box` (`app.ts:331-361`).
  Voice is `/api/voice/:mode` (`main:apps/api/src/voice.ts:11`).
- Every non-GET request must send `Origin` equal to `AUTH_ORIGIN`, or the API returns `403 {"error":"origin"}`
  (`app.ts:107-108`). `AUTH_ORIGIN` must be an `https` origin (`main:apps/api/src/config.ts:9`).
- Body limit is 4096 bytes (`app.ts:159`).
- Errors: an `HTTPException` returns `{"error":"request_failed"}` with its status, a zod failure returns 422 with the
  same body, anything else 500 (`app.ts:160-166`). Wrong factor codes return `401 {"error":"invalid_factor"}`, with
  `attemptsLeft` for Vonage checks (`app.ts:67-68`); an expired Verify request returns `401 {"error":"expired"}`
  (`app.ts:273`, `app.ts:356`).
- Responses carry `Cache-Control: no-store` (`app.ts:106`). Timestamps are serialised `Date` values (ISO strings);
  the board client parses them with `z.iso.datetime()` (`ops:apps/web/src/ops/board-api.ts:27-29`).
- Guest auth: `Authorization: Bearer <token>` (`main:apps/api/src/reservations.ts:8`, `:15-20`). The token is 43
  base64url characters and is checked against a SHA-256 hash and expiry on each request (`reservations.ts:32-47`).
  Any failure is 401 (`reservations.ts:16-17`, `:23-24`).
- Staff auth: the `__Host-sparekey` cookie, `Secure`, `HttpOnly`, `SameSite=Strict` (`app.ts:33-34`). Case routes
  need session state `full`, else 403 (`main:apps/api/src/case-routes.ts:145-153`). A full session lasts 8 hours
  (`main:apps/api/src/staff.ts:37`).

### Guest actions

| UI action                      | Call today                                                                                                 | Request                                                                                 | Response                                                                                                                                                              | Auth                        | Errors                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------- |
| Open landing as a known guest  | **MISSING**, see "Guest identity"                                                                          |                                                                                         |                                                                                                                                                                       |                             |                                                                                    |
| Load building for the 3D model | **MISSING**, see "Building, unit and part ids"                                                             |                                                                                         |                                                                                                                                                                       |                             |                                                                                    |
| Send text                      | `POST /api/guest/cases` (`case-routes.ts:165-205`)                                                         | `{ message: string 1-3500 trimmed, requestId?: uuid }`, strict (`case-routes.ts:58-61`) | `{ id, status, seed, updates: [{ text, at }] }` (`main:apps/api/src/case-state.ts:38-45`). 201 new, 200 replay of same `requestId` (`case-routes.ts:175-177`, `:200`) | Bearer                      | 401, 409 same `requestId` with another message (`case-routes.ts:176`), 422, 413    |
| Send marks with the text       | **MISSING**: the strict schema rejects a `marks` field with 422 (`case-routes.ts:58-61`)                   | proposed below                                                                          |                                                                                                                                                                       |                             |                                                                                    |
| Read status and updates        | `GET /api/guest/cases/:id` (`case-routes.ts:207-216`)                                                      |                                                                                         | same projection                                                                                                                                                       | Bearer                      | 401, 403 not own case (`case-state.ts:32-36`), 422 bad id                          |
| Show triage card               | **MISSING**: the projection has no step, urgency, units, owner or next-update time (`case-state.ts:38-45`) | proposed below                                                                          |                                                                                                                                                                       |                             |                                                                                    |
| "Fixed" / "Still broken"       | `POST /api/guest/cases/:id/confirmation` (`case-routes.ts:218-253`)                                        | `{ fixed: boolean }` (`case-routes.ts:62`)                                              | projection                                                                                                                                                            | Bearer                      | 409 unless `awaiting_confirmation` with a ticket (`case-routes.ts:228`)            |
| Key-box: show masked phone     | `GET /guest/step-up` (`app.ts:331-334`)                                                                    |                                                                                         | `{ phoneHint, channel }`                                                                                                                                              | Bearer                      | 401                                                                                |
| Key-box: send code             | `POST /guest/step-up/start` (`app.ts:335-339`)                                                             | `{ channel?: "sms" \| "whatsapp" }`                                                     | `{ id }`                                                                                                                                                              | Bearer                      | 409 busy, 429 cap (`auth-ui:apps/web/src/auth/api.ts:159-165`)                     |
| Key-box: cancel                | `POST /guest/step-up/cancel` (`app.ts:340-343`)                                                            | `{ id: uuid }`                                                                          | 204 or 409                                                                                                                                                            | Bearer                      |                                                                                    |
| Key-box: check code            | `POST /guest/verify/key-box` (`app.ts:344-361`)                                                            | `{ id: uuid, code: 6 digits }`                                                          | `{ keyBoxCode }`                                                                                                                                                      | Bearer                      | 401 `invalid_factor` (+`attemptsLeft`) or `expired`, 404 no key box (`app.ts:359`) |
| Speak (server STT)             | WebSocket `GET /api/voice/stt`                                                                             | see "Voice"                                                                             |                                                                                                                                                                       | Bearer token in subprotocol | 401, 403, 426, 429, 503                                                            |

The guest step-up client already exists: `auth-ui:apps/web/src/auth/api.ts:127-183`.

### Guest identity on the public landing

The landing at `/` is public. Every guest case route requires a reservation bearer token
(`case-routes.ts:166`, `:208`, `:219`). Today tokens come only from `seed:demo`, which prints two 24-hour tokens
(`main:apps/api/src/seed-demo.ts:29`, `:69`). The vitals enum names a `/g/$token` route
(`main:apps/api/src/app.ts:375`), so a guest link is planned but not built.

Proposal:

- A visitor without a token gets the current demo triage (`planReply`). No API call. The page says it is a demo.
- A guest opens `/g/$token`. The route reads the token, keeps it in memory (and `sessionStorage` for reloads), and
  replaces the URL with `/` so the token is not left in the address bar or history. `Referrer-Policy: no-referrer`
  is already set (`main:infra/gcp-vm/host/Caddyfile:19`). The web client sends the token as a bearer header, never
  as a query string (the logging rules forbid logging query strings, `main:AGENTS.md`).
- No public endpoint that mints guest tokens. A token unlocks SMS step-ups that cost money (`main:apps/api/src/config.ts:21-24`).

Open question 1.

### Marks as structured context

Proposed change to `report` in `case-routes.ts:58-61`:

```ts
const partKind = z.enum(["unit", "riser", "stopcock", "keyBox", "frontDoor"]);
const mark = z.strictObject({
  kind: partKind,
  unitLabel: z.string().regex(/^[0-9A-Za-z.-]{1,16}$/),
  status: z.enum(["broken", "attention"]),
});
const report = z
  .strictObject({
    message: z.string().trim().max(3500), // min(1) moves to the refine below
    marks: z.array(mark).max(12).default([]),
    requestId: z.uuid().optional(),
  })
  .refine((r) => r.message.length > 0 || r.marks.length > 0);
```

Rules for the server:

- Marks use unit **labels**, the ids the 3D model knows (see below). The server resolves labels to unit UUIDs
  inside the reservation's building only. An unknown label is 422.
- A guest may mark parts of their own unit and shared assets that run through their unit (`units.riserId`,
  `main:packages/db/src/cases.ts:27-40`). The landing today lets a guest mark any unit (`parts.ts:57-62`). Marks
  on other units are untrusted hints at most. Open question 2.
- Twelve marks, not 24. A 3500-character message plus 24 marks can pass the 4096-byte body limit
  (`app.ts:159`); the landing caps text at 500 (`reply.ts:8`).
- Store marks with the case (new `case_marks` table or a `jsonb` column on `cases`), write them into the
  `case_opened` event context, and pass them to `selectPlaybook` and the brain. Today `selectPlaybook` sees only the
  message (`main:apps/api/src/case-routes.ts:179`, `main:apps/api/src/demo-playbook.ts:133-139`, `:175-177`). A
  `riser` or `stopcock` mark with `broken` should select the hot-water playbook as the keywords do.

### Triage result shape

The landing card needs: title, summary, urgency, units, next step, technician, arrival
(`landing:apps/web/src/proto/landing-split/reply.ts:90-97`). The API has the data for most of it, but the guest
projection returns only `{ id, status, seed, updates }` (`case-state.ts:38-45`). `guestFacts` is always empty
(`case-state.ts:131`), and the next-update time is tracked in issue #39 (`main:apps/api/README.md:66`).

Proposed addition to `guestProjection`, built from the first linked ticket (`case-state.ts:70-79`) and the last
`playbook_step_completed` event (`main:apps/api/src/case-actions.ts:330-334`):

```ts
triage: null | {
  playbookStep: { id: string; label: string };        // label from the playbook, never model text
  urgency: "normal" | "urgent" | "emergency";          // tickets.priority, cases.ts:89-91
  scope: "reservation" | "unit" | "multi_unit";         // tickets.scope, cases.ts:81
  unitLabels: string[];                                 // units linked to the ticket, labels only
  sharedAssets: ("riser")[];                            // lights the riser when scope is multi_unit
  ownerTeam: "maintenance" | "housekeeping" | "guest_support" | "operations" | "ops_lead"; // cases.ts:82-84
  waitingOn: "operations" | "technician" | "guest" | "closed"; // cases.ts:85
  nextUpdateAt: string | null;                          // ISO; from ackDueAt/dueAt until #39 lands
  technician: null | { firstName: string };             // only once assigned; open question 3
}
```

The landing groups marks into several tickets per message (`reply.ts:200-259`). The API makes one case per POST
and shows its first linked ticket (`case-state.ts:70-79`). Proposal: one message is one case and one card; the UI
stops splitting. Open question 4.

Urgency mapping for the card: `emergency` and `urgent` show "Immediate", `normal` shows "Same-day" (the labels in
`reply.ts:96`).

### Building, unit and part ids

| Thing    | 3D model (landing)                                                                             | Database (main)                                                         |
| -------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Building | `"berlin-demo"` (`landing:apps/web/src/proto/landing-prompt-neon/building/demo-building.ts:9`) | UUID, `name`, `city` only (`main:packages/db/src/cases.ts:20-25`)       |
| Unit     | `"1"`..`"9"`, floor order, 3 per floor (`demo-building.ts:10-16`)                              | UUID with `label` `"1"`..`"9"` (`main:apps/api/src/seed-demo.ts:19-28`) |
| Riser    | `"riser-1"` through units 1, 4, 7 (`demo-building.ts:5`, `:17`)                                | `units.riserId` UUID shared by labels 1, 4, 7 (`seed-demo.ts:24`)       |
| Floor    | `floor`, `position` per unit (`main:packages/building/src/input.ts:7-19`)                      | not stored                                                              |
| Parts    | `stopcock`, `keyBox`, `frontDoor` per unit (`parts.ts:6`)                                      | not stored                                                              |
| Address  | "Torstrasse 112" (`landing:apps/web/src/proto/landing-split/page.tsx:151`)                     | `name: "Demo building"`, `city: "Berlin"` (`seed-demo.ts:18`)           |

The labels match the 3D ids, so labels are the join key. Proposal (**MISSING**):

`GET /api/guest/site` (bearer) returns

```ts
{
  building: {
    id: string; /* uuid */
    name: string;
    city: string;
    address: string | null;
  }
  unitLabel: string; // the guest's unit
  layout: BuildingInput; // main:packages/building/src/input.ts:26-35, ids = unit labels
}
```

The server builds `layout` from stored floor and position values (new columns or a `jsonb` layout per building) and
validates it with `buildingInputSchema`. Until then it can derive the demo layout from labels as the ops cutaway
does (`ops:apps/web/src/ops/cutaway.tsx:6-9`). The client never sees unit UUIDs on the guest side. Staff screens
already get both `unitId` and `unitLabel` per case on the board (`main:apps/api/src/case-routes.ts:76-88`).

### Map locations

`buildings` stores `name` and `city` only (`main:packages/db/src/cases.ts:20-25`); `city` must match
`^[\p{L} .'-]{1,64}$` for analytics (`main:packages/integrations/src/clickhouse.ts:29-32`). There are no addresses or
coordinates. **MISSING**: `address`, `lat`, `lng` columns, and `GET /api/ops/buildings` (staff, full session) returning
`{ buildings: [{ id, name, city, address, lat, lng, openTickets }] }` for a map of several buildings and cities.
Open question 5.

### Technician actions

| UI action       | Call today                                                                                                                    | Request                                                      | Response                                        | Errors                                                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| List my jobs    | **MISSING**. Interim: `GET /api/ops/board` and filter `assigneeId === me` (`case-routes.ts:255-258`, `:116-120`)              |                                                              |                                                 |                                                                                                                      |
| Open one job    | **MISSING**. Proposed `GET /api/tech/tickets/:id`, assignee only, returns the board card shape plus `building { name, city }` |                                                              |                                                 |                                                                                                                      |
| Done / blocked  | `POST /api/tech/tickets/:id/report` (`case-routes.ts:363-407`)                                                                | `{ status: "done" \| "blocked" }` (`case-routes.ts:64`)      | `{ id, status }`                                | 403 not assignee (`:369`), 409 same status or done (`:370`)                                                          |
| Release key box | `POST /api/tech/tickets/:id/key-box` (`case-routes.ts:409-438`)                                                               | `{ unitId: uuid, code: 6-digit TOTP }` (`case-routes.ts:65`) | `{ keyBoxCode, expiresInSeconds: 60 }` (`:437`) | 401 `invalid_factor` (`:432-435`), 403 not assignee, 404 unit not on ticket or no key box (`:425`, `:428`), 409 done |

`staff_user` has no role column (`main:packages/db/src/schema.ts:18-26`). Any full session can approve, assign and
read the board; only `assigneeId` limits technician routes. Open question 6.

### Operator actions

| UI action             | Call                                                                                       | Request                                            | Response                                                                                                                                                        | Errors                                      |
| --------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Check session         | `GET /auth/protected` (`main:apps/api/src/app.ts:182-189`)                                 |                                                    | `{ userId }`                                                                                                                                                    | 401, 403                                    |
| Load board            | `GET /api/ops/board` (`case-routes.ts:255-258`)                                            |                                                    | `{ groups: { operations, technician, guest, closed }: Ticket[], approvals }` (`case-routes.ts:121-129`); client schema `ops:apps/web/src/ops/board-api.ts:7-54` | 401, 403                                    |
| Live board            | `GET /api/ops/stream` (`case-routes.ts:440-483`)                                           |                                                    | SSE, see below                                                                                                                                                  | 401, 403                                    |
| Staff to assign       | `GET /api/ops/staff`, only on `ops` (`ops:apps/api/src/case-routes.ts:260-271`)            |                                                    | `{ staff: [{ id, name }] }`                                                                                                                                     | 401, 403                                    |
| Approve / decline     | `POST /api/ops/approvals/:id/decision` (`case-routes.ts:260-313`)                          | `{ decision: "approve" \| "decline" }` (`:63`)     | `{ id, status: "approved" \| "declined" \| "superseded" }` (`:300-309`)                                                                                         | 404, 409 not pending (`:274`)               |
| Assign                | `POST /api/ops/tickets/:id/assignment` (`case-routes.ts:315-361`)                          | `{ assigneeId: string 1-128 }`                     | updated ticket row                                                                                                                                              | 404 no 2FA user (`:329`), 409 done (`:324`) |
| Sign in, TOTP, logout | `/auth/login`, `/auth/verify/totp`, `/auth/setup/totp*`, `/auth/logout` (`app.ts:173-242`) | client in `auth-ui:apps/web/src/auth/api.ts:61-99` |                                                                                                                                                                 | 401, 422, 429                               |

### Live updates

Operators: `GET /api/ops/stream` sends one `board` event with the full snapshot, then one event per new case event,
named by its `kind`, with data `{ sequence, kind, caseId, ticketId }` (`case-routes.ts:450-475`). It polls once a
second, sends `: keepalive` comments, rechecks the session each poll, and ends after 60 s
(`case-routes.ts:453-480`). Events carry no SSE `id`, so there is no `Last-Event-ID` resume; the snapshot on
reconnect covers gaps. The `ops` hook does exactly this: snapshot into the query cache, invalidate on other events,
reconnect with backoff (`ops:apps/web/src/ops/use-board-stream.ts:37-73`). Use `fetch`, not `EventSource`, so 401 and
403 are visible (`use-board-stream.ts:38-42`).

Guests: no stream. Poll `GET /api/guest/cases/:id` every 5 s while `status` is `open` or `awaiting_confirmation`, and
stop at `confirmed`. A guest SSE is not needed for the demo. Open question 8.

### Voice

- Route: `GET /api/voice/stt` and `/api/voice/tts` as a WebSocket upgrade (`main:apps/api/src/voice.ts:11-12`,
  `voice.ts:88-94`). Enabled only when `GRADIUM_API_KEY` is set (`main:apps/api/src/index.ts:37-40`), else 503
  (`voice.ts:95`).
- Guest: open with protocols `["spare-key.voice.v1", "reservation." + token]` (`voice.ts:13-19`, `:100-104`;
  `main:apps/api/README.md:76-79`). So voice needs the same bearer token as the case routes.
- Staff: the full-session cookie, and `Origin` must equal `AUTH_ORIGIN` (`main:apps/api/src/app.ts:306-316`).
- Every origin must be in `GRADIUM_BROWSER_ORIGINS` (`voice.ts:97-98`, `apps/api/README.md:74-77`).
- Frames: wait for `ready`; STT sends base64 PCM16 mono 16 kHz, TTS returns PCM16 24 kHz; 16 KiB cap; two sockets
  per subject, two-minute TTL (`apps/api/README.md:81-86`).
- Proposal: keep the Web Speech mic for visitors without a token; use Gradium STT when a token is present. Load any
  `AudioWorklet` from a same-origin file, because the CSP allows no `blob:` URLs
  (`landing:apps/web/src/proto/landing-split/README.md:40`).

## 3. Brain integration

### What exists

The brain is a standalone FastAPI service with its own event store, data and executors. `POST /api/ask` runs the
whole pipeline (triage, investigator, planner, guards, actions, writer) and takes 10 to 40 s with the LLM on
(`brain:brain/docs/API.md:79-82`, `brain:brain/README.md:10-19`). It has no authentication; it relies on
`127.0.0.1` binding and a CORS list (`brain:brain/docs/API.md:16-21`). Its request is
`{ text 2-2000, role, reservation_id, budget_eur }` (`brain:brain/spare_key/api.py:98-110`) and its response is
`RunResult` (`brain:brain/spare_key/brain.py:81-91`).

The planner already does what the split needs: it picks at most four steps only from `allowed_steps(case_type)`, and
code rejects anything else (`brain:brain/spare_key/agents.py:63-75`, `brain:brain/spare_key/playbook.py:21-51`).
Steps for money, relocation and the night phone always need a human (`brain:brain/spare_key/playbook.yaml:207-209`).

The vocabularies do not overlap:

| Concept     | TS API                                                                                                                                   | Brain                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Case type   | `category.subtype`, e.g. `heating.no_hot_water` (`main:packages/playbook/src/case.ts:5-10`, `main:packages/playbook/src/examples.ts:56`) | `heating_hot_water`, `access`, ... (`brain:brain/spare_key/playbook.yaml:7-8`, `:43`) |
| Step id     | `hw.ticket`, `heater.offer`, `heater.support`, `manual.handover` (`main:apps/api/src/demo-playbook.ts:3`, `:80-86`, `:151`)              | `create_job`, `notify_team`, `offer_heater`, ... (`playbook.yaml:31-42`)              |
| Team        | `maintenance`, `guest_support`, ... (`main:packages/playbook/src/case.ts:11-17`)                                                         | `property_management`, `guest_comm_de_at` (`playbook.yaml:4`, `:30`)                  |
| Urgency     | `normal`, `urgent`, `emergency` (`main:packages/db/src/cases.ts:89-91`)                                                                  | `P1`..`P4` (`brain:brain/spare_key/agents.py:51`)                                     |
| Reservation | UUID                                                                                                                                     | `rsv-` + 12 hex from the Arbio data pack (`brain:brain/docs/API.md:44-46`)            |

### Where the TS API calls the brain

Two places choose what happens, both inside the transaction that holds the building lock
(`main:apps/api/src/case-routes.ts:169-171`):

1. Case type: `selectPlaybook(message, seed)` at `case-routes.ts:179`.
2. Step: `const [stepId] = evaluation.allowedStepIds` at `main:apps/api/src/case-actions.ts:325`; the engine then
   rejects any step not allowed (`main:packages/playbook/src/engine.ts:260-270`).

Never call the brain inside that transaction: a 10 s call would hold the building row lock.

Proposal, in two phases:

- **Phase 1, synchronous, unchanged.** `POST /api/guest/cases` keeps the deterministic path: keyword or mark
  selection, falling back to `operations.manual`, which opens a "Needs staff triage" ticket
  (`demo-playbook.ts:147-151`, `:175-177`; `case-actions.ts:194-198`). The guest gets 201 in milliseconds.
- **Phase 2, after commit.** The API calls the brain with the committed case and the step ids the engine allows
  now. The answer becomes an operator approval, never a direct action.

### Proposed brain endpoint (server to server)

`POST {BRAIN_URL}/v1/proposals`. Propose only: it must not write jobs, notices or replies in the brain's own store.

```ts
// Request, built by the TS API
{
  requestId: string;              // uuid, idempotency key = the case_events id that triggered the call
  caseId: string;                 // uuid
  message: string;                // guest text, untrusted, <= 3500
  marks: { kind: PartKind; unitLabel: string; status: "broken" | "attention" }[];
  site: { city: string; unitLabel: string; riserUnitLabels: string[] };
  options: {                      // what the brain may choose from; ids are opaque to the brain
    caseType: string;             // e.g. "heating.no_hot_water"
    playbookVersion: number;
    allowedStepIds: string[];     // from evaluate(), case-actions.ts:324
    steps: { id: string; kind: "action" | "ticket" | "handover" | "ask" | "self_help" | "lookup"; label: string }[];
  }[];
  state: { status: "open" | "awaiting_confirmation" | "confirmed"; ticket: null | { scope: string; status: string; priority: string }; relatedReports: number };
}

// Response, parsed with a zod strictObject in the TS API
{
  caseType: string | null;        // must equal one offered options[].caseType
  stepId: string | null;          // must be in that option's allowedStepIds
  urgency: "normal" | "urgent" | "emergency";
  reason: string;                 // <= 300 chars, untrusted, shown as plain text
  refs: string[];                 // <= 8 evidence ids, for display only
  fallback: boolean;              // true when the brain used its rule-based path
}
```

The TS API drops the proposal when `caseType` or `stepId` is not one it offered. It never executes model text.

### Timeouts and fallback

- TS client: `AbortSignal.timeout(20_000)` for phase 2. The brain's own agent limits are 10 s triage and 15 s planner,
  45 s per run (`brain:brain/spare_key/guardrails.yaml:4-14`); the proposal endpoint should skip the investigator and
  writer to stay under 20 s.
- Brain down, slow or invalid answer: no approval is created. The phase 1 ticket stays on the board under
  `operations`. The API writes one wide event `brain.proposal` with `case_id`, `status` (`ok`, `timeout`, `error`,
  `rejected`), `duration_ms` and `step_id`, and no message text (`main:AGENTS.md` logging rules).
- Config: add `BRAIN_URL` and `BRAIN_TOKEN` to `configSchema` (`main:apps/api/src/config.ts:2-25`), with the token in
  Secret Manager. The brain checks the token or a Google identity token. Open question 9.

### How proposals become operator approvals

The board already lists pending approvals with `stepId`, `because` and the guest message
(`main:apps/api/src/case-routes.ts:107-113`, `:128`), and the `ops` card renders `because` as plain text with Approve
and Decline (`ops:apps/web/src/routes/ops.tsx:405-438`). So the board needs no change if a brain proposal is an
`approvals` row with `kind: "action"` and `stepId` (`main:packages/db/src/cases.ts:147-179`), and its
`approval_requested` event carries the brain's `reason` in `because`.

Two constraints from the current code:

- One pending approval per case (`cases.ts:169-171`). If the engine already has one pending, the brain proposal is
  dropped.
- On approve, the engine runs the step only when the pending approval's `stepId` matches, the step is `kind:
  "action"` and `autonomy: "approve"` (`main:packages/playbook/src/engine.ts:140-149`). Today only `heater.offer`
  qualifies (`demo-playbook.ts:79-85`). A brain proposal for `hw.ticket` (a `ticket` step) or `manual.handover` would
  be approved and then do nothing. Either the engine gains a "proposed step" decision that re-runs `executeStep` with
  the chosen id at decision time, or the brain is limited to `action` steps. Open question 10.

## 4. Typed client plan for `apps/web`

### Layout

One folder, `apps/web/src/api/`, one file per audience. Each file holds its zod response schemas, fetch functions and
`queryOptions`. Move the `ops` and `auth-ui` clients there instead of keeping three copies of fetch and error mapping.

| File        | Contents                                                                                                               | Source to move                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `client.ts` | `request()` with `credentials: "same-origin"`, guest bearer header, `SignedOutError`, `RequestError`, error body parse | `ops:apps/web/src/ops/board-api.ts:60-94`, `auth-ui:apps/web/src/auth/api.ts:11-38` |
| `auth.ts`   | `staffAuth`, `releaseKeyBox`, `guestStepUp`                                                                            | `auth-ui:apps/web/src/auth/api.ts:40-183`                                           |
| `ops.ts`    | board, staff, decisions, assignment, stream hook                                                                       | `ops:apps/web/src/ops/board-api.ts`, `use-board-stream.ts`                          |
| `guest.ts`  | site, cases, confirmation                                                                                              | new                                                                                 |
| `tech.ts`   | my jobs, job, report work                                                                                              | new                                                                                 |

Use the small zod build the `ops` branch uses (`ops:apps/web/src/ops/zod.ts`) and keep `z.config({ jitless: true })`,
because the production CSP has no `'unsafe-eval'` and zod's JIT probe reports a violation
(`landing:apps/web/src/proto/landing-prompt-neon/use-chat.ts:36-38`). The full zod build in a shared chunk breaks the
bundle budget (`ops:apps/web/src/ops/cutaway.tsx:11-14`).

### Hooks per endpoint

| Hook                                 | Endpoint                                   | Notes                                                                                  |
| ------------------------------------ | ------------------------------------------ | -------------------------------------------------------------------------------------- |
| `useGuestToken()`                    | none                                       | reads the token captured by `/g/$token`; `null` means demo mode                        |
| `useGuestSite()`                     | `GET /api/guest/site` (MISSING)            | `staleTime: Infinity`; feeds `layout` to the 3D scene                                  |
| `useReportCase()`                    | `POST /api/guest/cases`                    | mutation; one `requestId` per send, reused on retry; puts the result in the case cache |
| `useGuestCase(id)`                   | `GET /api/guest/cases/:id`                 | `refetchInterval: 5000` until `confirmed`                                              |
| `useConfirmFix(id)`                  | `POST /api/guest/cases/:id/confirmation`   | invalidates `useGuestCase(id)`                                                         |
| `useGuestStepUp()`                   | `/guest/step-up*`, `/guest/verify/key-box` | wraps `guestStepUp(token)`                                                             |
| `useSession()`                       | `GET /auth/protected`                      | as `sessionQuery`                                                                      |
| `useBoard()`, `useBoardStream()`     | `GET /api/ops/board`, `/api/ops/stream`    | as on `ops`                                                                            |
| `useStaff()`                         | `GET /api/ops/staff`                       | lands with PR #54                                                                      |
| `useDecideApproval()`, `useAssign()` | `POST /api/ops/...`                        | invalidate the board                                                                   |
| `useMyJobs()`, `useJob(id)`          | MISSING tech GETs                          | interim: derive from `useBoard()`                                                      |
| `useReportWork(id)`                  | `POST /api/tech/tickets/:id/report`        |                                                                                        |
| `useReleaseKeyBox(id, unitId)`       | `POST /api/tech/tickets/:id/key-box`       | never cache the code; hide after `expiresInSeconds`                                    |

### Where demo data gets replaced

- `landing:apps/web/src/proto/landing-split/page.tsx:85-102`: `send()` calls `useReportCase()` when a token exists.
  The reply card renders from `triage` instead of `planReply()`. Without a token, `planReply()` stays as the demo.
- `page.tsx:30-33`: lit units come from `triage.unitLabels` and `triage.sharedAssets`.
- `page.tsx:151`: the building tag comes from `useGuestSite().building`.
- `landing:apps/web/src/proto/landing-prompt-neon/building/demo-building.ts:8-18`: replaced by `layout` from
  `useGuestSite()` when a token exists.
- `page.tsx:134-145`: reopening an earlier chat replays `planReply`; with a token it should read the stored cases.
- `main:apps/web/src/queries.ts:5-28`: the `/units` pages still read fixtures. Out of scope here.

### CSP and `connect-src`

The production CSP has no `connect-src`, so it falls back to `default-src 'self'`
(`main:infra/gcp-vm/host/Caddyfile:21`). Same-origin `fetch`, the SSE stream and same-origin WebSockets are allowed.
`Permissions-Policy` allows the microphone for the page itself (`Caddyfile:20`). Consequences:

- The browser must never call the brain. It is another origin, has no auth, and `'self'` blocks it. All brain calls go
  through the TS API.
- Do not add `connect-src` for third parties. Gradium is reached through `/api/voice/*`.
- The lab Caddyfile sends only `/api/*`, `/auth/*` and `/guest/*` to the API and serves everything else as the SPA
  (`cloud-build:infra/gcp-vm/host/Caddyfile:15-21`, `:35-43`). New routes must stay under those prefixes.

### Vite dev proxy (PR #55)

PR #55 proxies `/api`, `/auth`, `/guest`, `/ops` and `/tech` to the API with WebSocket support
(`dev:apps/web/vite.config.ts:9-10`, `:30-32`). Two problems:

1. `/ops` and `/tech` are SPA routes (`ops:apps/web/src/routes/ops.tsx`, `main:apps/api/src/app.ts:376-377`). The
   API has no root `/ops` or `/tech` routes; they are under `/api` (`app.ts:385-394`). Vite matches proxy keys by
   prefix, so a reload on `/ops` or `/tech/<id>` goes to the API and returns 404. Proxy only `/api`, `/auth` and
   `/guest`, the same set as the lab Caddyfile.
2. The API rejects non-GET requests whose `Origin` is not `AUTH_ORIGIN` (`app.ts:107-108`), and `AUTH_ORIGIN` must
   be `https` (`config.ts:9`). The example value is `https://localhost:3000` (`main:.env.example:7`). A browser on
   Vite's `http://localhost:5173` sends that origin, so every POST gets 403. The `ops` e2e server avoids this by
   serving the built app and the API on one origin and passing that origin to `createApp`
   (`ops:apps/web/scripts/serve-ops.ts:59-61`, `:79-83`). For `bun run dev`, either serve Vite over HTTPS and set
   `AUTH_ORIGIN` to the Vite origin, or relax the `https` rule for a dev-only origin. Open question 7.

## 5. Open questions

1. **Fynn**: How does a real guest get a token on the public landing? Is `/g/$token` (token moved out of the URL into
   memory) the agreed entry, and is "no token means demo triage, no API call" acceptable for `/`?
2. **Fynn**: May `POST /api/guest/cases` take `marks` (schema in section 2), with labels resolved inside the
   reservation's building, at most 12 marks, and marks outside the guest's own unit and its shared assets rejected
   with 422? Where do marks live: a `case_marks` table or `jsonb` on `cases`?
3. **Fynn**: May the guest projection gain the `triage` object? Specifically: may a guest see other unit labels on a
   shared ticket ("Units 4 and 7"), and may they see the assigned technician's first name?
4. **Fynn**: One message makes one case with one card. Do we accept that, or should one message with marks in
   several rooms open several cases?
5. **Fynn**: Where do floor, position, part and address data live (new columns or a `jsonb` layout per building), and
   will you add `GET /api/guest/site` and `GET /api/ops/buildings` with `lat`/`lng` for the map?
6. **Fynn**: Will you add `GET /api/tech/tickets` and `GET /api/tech/tickets/:id` (assignee only)? Do staff need roles,
   so that a technician cannot approve proposals on the board?
7. **Fynn**: For `bun run dev`: HTTPS Vite with `AUTH_ORIGIN` set to it, or a dev-only exception to the `https` rule?
   And will PR #55 drop `/ops` and `/tech` from the proxy?
8. **Fynn**: Is 5-second guest polling of `GET /api/guest/cases/:id` acceptable, or do you want a rate limit or a guest
   stream?
9. **Fynn**: Will `configSchema` take `BRAIN_URL` and `BRAIN_TOKEN` (Secret Manager), and how does the API prove its
   identity to the brain on Google Cloud (shared token or identity token)?
10. **Fynn and Oussema**: A brain proposal for a non-`action` step does nothing on approve today
    (`main:packages/playbook/src/engine.ts:140-149`). Extend the engine with a "proposed step" decision, or limit
    brain proposals to `action` steps with `autonomy: "approve"`?
11. **Oussema**: Will the brain expose a stateless, propose-only `POST /v1/proposals` (section 3) that takes the TS
    options as opaque ids, returns one `caseType` and one `stepId`, and writes no jobs, notices or replies?
12. **Oussema**: Who maps vocabularies? The proposal makes the brain choose from TS ids (`heating.no_hot_water`,
    `hw.ticket`) passed in the request. Does your planner work with ids and labels it did not load from
    `playbook.yaml`?
13. **Oussema**: Can a proposal return in under 20 s without the investigator and writer agents? What context does
    the brain need from the TS API (marks, related reports, riser units), and can it run for the TS demo building,
    which has no entry in the Arbio data pack (`rsv-` ids)?
14. **Oussema**: Which branch is canonical: `feat/brain-into-main` (PR #50) or `feat/case-brain-agent` (newer,
    diverged)? This document reads the second.
15. **Oussema**: Should writer-agent text ever reach the guest? Today guest text comes only from playbook templates
    (`main:apps/api/src/case-actions.ts:236-241`, `:283-287`). The proposal keeps it that way and shows the brain's
    `reason` to operators only.
