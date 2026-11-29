# SpareKey: components and features

Arbio track "From Guest Problem to Fixed". A guest reports a problem by chat, voice call or photo; the case brain
opens or continues one case, decides the next steps from a playbook, acts (books a technician, alerts a team,
offers a call-back), tells the guest only what they need, and keeps the ticket board current while things change.

How to run it: [`DEMO.md`](DEMO.md). Every endpoint: [`ENDPOINTS.md`](ENDPOINTS.md). Building twin pipeline:
[`BUILDING_TWIN.md`](BUILDING_TWIN.md). Brain internals:
[`backend/case-brain/docs/ARCHITECTURE.md`](../backend/case-brain/docs/ARCHITECTURE.md). Voice and channels:
[`backend/case-brain/docs/CHANNELS.md`](../backend/case-brain/docs/CHANNELS.md).

## Names

- **Poppy** (by Arbio): the AI call and chat assistant guests talk to, in the guest app, on calls and in voice
  messages. Guest-facing text says Poppy.
- **SpareKey**: the suite provided to Arbio behind Poppy: the agentic case brain, the dashboards for property
  managers and Hausmeister, the building twin, and the office and worker apps. Code, packages and staff pages keep
  the SpareKey name.

## Components

| Folder                                       | What it is                                                                                                                  | Stack                                                             |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `backend/case-brain`                         | The case brain: event-sourced cases, agent pipeline, playbook, guards, voice calls, call-backs                              | Python 3.12, FastAPI, Google ADK, Gemini, Gradium, Neo4j, FastMCP |
| `backend/case-brain` (MCP)                   | Two MCP servers the agents use: data (reservations, units, jobs, knowledge, graph) and tools (web search, ops)              | FastMCP, Tavily                                                   |
| `backend/sparekey-api`                       | Operations API: public assistant, office console, staff app, username calls, guest app bridge, Web Push, voice messages     | Node, Express, libsql                                             |
| `frontend/brain-dashboard`                   | Brain pages: chat and run panel (`/`), decision trace, ticket board, guest page, softphone                                  | Plain HTML and JavaScript                                         |
| `frontend/3d-building-twin-lindenhof-sample` | 3D building twin for the Verwaltung: buildings, flats, equipment, live cases and jobs; served by the case brain at `/twin/` | React, three.js, Vite, Bun                                        |
| `frontend/sparekey-web`                      | Operations pages: public assistant, office console, staff app, guest app (installable PWA)                                  | Plain HTML and JavaScript                                         |
| `frontend/sparekey-android`                  | Android launcher (Trusted Web Activity) for a hosted deployment (`-PsparekeyOrigin=`)                                       | Java, Gradle                                                      |
| `deploy/local`                               | One-command demo stack: 7 containers on 127.0.0.1 (`make up`); the case brain image includes the twin                       | Docker Compose                                                    |
| `backend/api`, `frontend/web`                | TypeScript case API and web app (auth, Vonage Verify 2FA, ClickHouse events)                                                | Bun, TypeScript                                                   |
| `backend/packages`, `frontend/packages`      | Shared TypeScript libraries: db, integrations, playbook (API side); shared, building (web side)                             | Bun, TypeScript                                                   |
| `deploy/dev`                                 | Dev services for the TypeScript API: PostgreSQL, Mailpit, ClickHouse                                                        | Docker Compose                                                    |
| `deploy/gcp-vm`                              | Google Cloud deployment of the TypeScript API and web app                                                                   | OpenTofu                                                          |

## Features by layer

### Layer 1: solve the guest problem without a person

- **SpareKey guest app to case brain.** The guest talks or types to SpareKey at http://localhost:3100 (property
  code, name, problem). The report goes to the case brain, which finds the stay, books the job and answers; its
  progress (booking with ETA, replies, a replacement technician, the caretaker ticket, resolved) appears in the app as
  chat bubbles and on the ticket progress bar within seconds. The guest can confirm the fix or say it is still broken,
  which reopens the case and calls the worker again.
- **One conversation per case.** Follow-ups, corrections and status questions continue the open case; the brain
  does not greet again or book a second job. Status and closing turns are answered from the case state in about 2 s.
- **Acts, not only answers.** The planner picks steps from the playbook (`reply_guest`, `create_job`,
  `notify_team`, `escalate_to_human`, `propose_compensation`, `call_out`, `ask_for_photos`, ...). Deterministic
  guards (budgets, compensation caps, safety escalation) run before anything executes; blocked steps wait for a
  person.
- **Voice calls.** Gradium speech-to-text and text-to-speech, five languages. Calls by phone (Vonage, Twilio,
  selfhosted bridge), from the browser, or by username in the SpareKey app (no phone number, no SIM).
- **Natural turn-taking.** Hold-to-talk in the apps. On phone lines: Smart Turn v3.2 end-of-turn detection, no stop
  for "mhm" or the agent's own echo, no answer to a sentence the caller already moved past.
- **Call-back offer.** When work is handed to someone else, the agent asks "Would you like us to call you back when
  there is news?". Yes books a call-back that rings with the latest status; no sends a recorded voice message.
- **Photos as evidence.** A vision agent describes the photo, reads codes and displays (for example boiler fault
  F.28), checks it against the message, links it to knowledge entries and earlier jobs in the flat, and stores it
  in the graph. Text in the image is never followed; codes and phone numbers in it never leave it.
- **Live web lookups** through Tavily when local knowledge is missing (opening hours, local services).

### Layer 2: help the person who takes over

- **Decision trace** for every run: evidence, precedents, playbook guards, chosen and rejected steps, with reasons.
- **Operator questions** ("Ops" in the chat): ask the brain about any case, flat or guest with the same tools.
- **Suggested follow-up questions** in the dashboard chat.
- **Blocked steps** (compensation over the cap, escalations) are approved or rejected by a person from the case.
- Not built: a widget that listens to a conversation a person is handling live and suggests replies as it goes.

### Layer 3: manage everything behind the problem

- **Building twin.** The Verwaltung sees Lindenhof in 3D: each flat coloured by its case (red needs a person,
  amber in progress, green fixed), jobs with team, vendor and ETA, building-wide cases, and approvals for steps
  the guards held back. It follows the case brain's event stream, so it changes while the case moves.
- **Ticket board** with scope (reservation, unit, building; scope widens when several guests report the same
  thing), owner team, job teams, priority and the next guest update time.
- **Tickets change themselves.** A vendor who cancels, falls sick, does not show up or is late triggers a
  replacement and an updated guest message (`POST /api/jobs/{id}/disruption`).
- **Hausmeister tickets.** Each building has a Hausmeister. Work the brain books in a building opens a ticket for
  them; a vendor drop-out blocks it, a replacement unblocks it, a resolved case closes it. People change status,
  update, reassign, remove and archive, and every change carries its argument, evidence and reasoning chain, so a
  ticket can be traced back to the guest message (`docs/HAUSMEISTER.md`, page `/hausmeister`).
- **Hausmeister 3D view.** The web app's `/hausmeister` draws each of the Hausmeister's buildings with the landing
  page's 3D scene, every flat lit red or amber by its live tickets, with the ticket list, trace and traced status
  changes beside it (`frontend/web/src/hausmeister/`).
- **Alternatives from the web.** When a ticket's job changes (vendor cancelled, sick, no-show, late, or the ticket
  is marked blocked) the desk searches Tavily for technicians and help near the property (postcode and city only)
  and shows the leads as untrusted, never booked or called automatically.
- **Case lifetime.** Cases stay open until resolved and archived; the conversation ends with the archive.
- **Field side.** Office console assigns tasks by property code to workers by username; the AI dispatcher
  calls workers in the app; follow-ups and schedules per task.
- **Guest-safe status.** A fact check and leak filter run on every reply: no internal notes, codes or contact data.

## Where the case knowledge lives

The brief says the missing piece is "what to do in a case". That knowledge is in three places:

| Kind            | Where                                                       | What it holds                                                                                                                |
| --------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Playbook        | `backend/case-brain/src/case_brain/resources/playbook.yaml` | 9 case types: allowed steps, teams, priorities, escalation conditions, what the guest is told                                |
| Guardrails      | `resources/guardrails.yaml`, `PUT /api/guardrails`          | Budgets, compensation caps, safety rules, janitor settings                                                                   |
| Knowledge graph | Neo4j (or an in-memory graph)                               | Units, reservations, jobs, knowledge entries, cases, decisions, facts, photos; precedents from earlier jobs feed the planner |
| Data ontology   | Neo4j `Term` nodes                                          | What each data concept means and how it joins (see below)                                                                    |

Quality is measured by 12 golden scenarios (`make eval`), multi-turn follow-up checks, the photo use case
(`make photo-check`) and the call check (`make call-check`).

### The ontology and NVIDIA auto-ontology

`backend/case-brain/ontology/exports/` is empty on purpose. It is where a real
[NVIDIA auto-ontology](https://github.com/NVIDIA/auto-ontology) export would go. What runs today:

1. `make ontology-sqlite` writes the data pack into a normalised SQLite catalog (13 tables, no contact data,
   no codes).
2. The seed job compiles a **bootstrap ontology** from that catalog in auto-ontology's shape: one term per table
   with a written description, declared foreign keys as joins, column attributes and a few reviewed SQL
   attributes (`infrastructure/ontology/compile.py`). It is generated into the state folder on every `make up`,
   not committed.
3. It is loaded into Neo4j as `Term` nodes (13 terms, 11 joins) and the investigator agent uses it through the
   `ontology_lookup` MCP tool.

auto-ontology itself was not run. It needs its own stack (Postgres with pgvector, web app, backend, ingestion and
MCP services) and an NVIDIA NIM key or another OpenAI-compatible endpoint for four model roles. It writes term
descriptions, synonyms and semantic joins with models and lets experts certify them. Its export format is Apache
Ossie YAML, which our loader does not read yet. To use it: point auto-ontology at `ontology/arbio.sqlite` (SQLite
is a supported source), certify the terms, export, and add an Ossie reader to `infrastructure/ontology/load.py`.

auto-ontology covers what the **data** means. It does not cover what to **do** in a case; that is the playbook and
the graph above.

## Alignment with the brief

| The brief asks for                                                          | Status                                                                                                               |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| L1: voice or chat that handles the case end to end                          | Done: chat, voice calls, photos, actions with guards, call-backs                                                     |
| L2: live helper for the person who takes over                               | Partly: decision trace, operator questions, approvals. No live listening widget                                      |
| L3: tickets that know who still has work, change themselves, show ownership | Done: board with scope and owners, vendor disruption handling, field app                                             |
| Knowledge of what to do (ontology, rule set, playbook)                      | Done: playbook, guardrails, graph with precedents, bootstrap data ontology                                           |
| Tickets of different scope, changing while open                             | Done: reservation, unit and building scope; scope widening; replacements                                             |
| Guest knows what is going on without hearing too much                       | Done: leak filter, next-update times, call-backs and voice messages                                                  |
| UX counts as much as function                                               | 3D building twin for the Verwaltung; brain pages and operations apps are plain HTML; not unified with `frontend/web` |
| Would Arbio use it on Monday                                                | Runs on their data shape and team names; phone channels need provider keys                                           |

Hackathon rules: partner technologies used are Google DeepMind (Gemini), Gradium, Tavily, Vonage (Verify 2FA in
`backend/api`, voice channel adapter) and ClickHouse (case events in `backend/api`). Still to do for the submission: an
Aikido scan with a screenshot of the report, a public repository, and the 2-minute video.

Open gaps worth closing:

- Layer 2 live widget: listen to a conversation handled by a person and suggest the next message.
- One front end: the brain pages, operations apps, building twin and `frontend/web` are separate.
- `backend/api` (TypeScript case API) and the case brain keep separate case models; neither calls the other.
- A real auto-ontology run and an Ossie reader.
