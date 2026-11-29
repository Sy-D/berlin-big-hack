<img src="assets/sparekey-logo.svg" width="72" height="72" alt="SpareKey logo">

# SpareKey

**From guest problem to fixed, without the chase.** Berlin Big Hack 2026, Arbio track "From Guest Problem to Fixed".

Arbio runs 2,000+ furnished short-stay flats in Germany and Austria. Today, when a guest's heating fails on a
Saturday, one person reads the whole chat, opens tickets, calls technicians, the owner and the building management,
and chases them until it is fixed. SpareKey takes that work over:

- Guests talk to **Poppy**, Arbio's AI assistant, by chat, voice call or photo, in five languages, at any hour.
- Behind Poppy, the SpareKey **case brain** opens one case, decides the next steps from Arbio's own playbook and
  guardrails, books the right team, and tells the guest only what they need to know.
- The **Hausmeister** sees the job on the phone and the building in 3D, every flat lit by its live tickets.
- A case closes only when the fix is confirmed **and** the guest says it works. "Still cold" reopens it.

> Others automate replies. SpareKey automates the next move, and keeps every party in sync until it is fixed.

**For the jury:** 2-minute deck with the live apps embedded: [`presentation/`](presentation/) · demo step by step:
[`docs/DEMO.md`](docs/DEMO.md) · every feature: [`docs/FEATURES.md`](docs/FEATURES.md) · every endpoint:
[`docs/ENDPOINTS.md`](docs/ENDPOINTS.md).

---

## The story we demo

Saturday 10:20, Lindenhof Loft 31 in Berlin (Arbio's data pack). Anna, her partner and their two-year-old have no
heating; the boiler shows F.28 for the second time in two weeks.

| #   | What happens                                                                                                                               | Where you see it               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| 1   | Anna opens the SpareKey guest terminal and **calls Poppy** (no phone number needed, hold to talk)                                          | guest app, `:3100`             |
| 2   | Poppy finds her stay, sees the earlier repair, answers with a time: technician today 16:00, a second heater before                         | guest app                      |
| 3   | The **case brain plans the fix**: triage → investigate (MCP tools) → plan (playbook steps only) → guards → book → write, every step traced | brain dashboard, `:8000`       |
| 4   | The **job appears on the Hausmeister's device** and Loft 31 lights up in the 3D view                                                       | `:5173/hausmeister`, staff app |
| 5   | The technician finishes; Poppy asks Anna "Is the heating working again?" "It's fixed" closes the case                                      | guest app                      |

If the vendor cancels, the ticket turns blocked, alternatives near 10437 Berlin are found on the web, and the guest
gets an updated time. If two flats in the same building report cold water, both join one building case with one job.

## System design

```mermaid
flowchart LR
  subgraph Guest["Guest UI"]
    G["SpareKey guest terminal<br/>(Poppy: chat, call, photo)"]
    W["Landing page<br/>3D building + chat"]
  end
  subgraph Brain["Case brain (Python, FastAPI)"]
    direction TB
    IN["Intake: resolve stay,<br/>classify (Jev), triage"] --> CM["Case manager<br/>one case, scope widening"]
    CM --> DET["Detectors<br/>lock battery, double booking,<br/>conflicting facts, ops mail"]
    DET --> INV["Investigator agent<br/>MCP tools + web search"]
    INV --> PL["Planner agent<br/>playbook steps only"]
    PL --> GU["Guards<br/>budget, compensation caps,<br/>safety, night rules"]
    GU --> ACT["Act: book vendor,<br/>notify team, call back"]
    ACT --> WR["Writer + reviewer<br/>claim check, leak filter"]
  end
  subgraph Team["Technician / staff UI"]
    H["Hausmeister 3D view<br/>+ ticket board"]
    S["Staff app + office console"]
  end
  G -- "voice (Gradium) / chat / photo" --> IN
  WR -- "reply, progress, call-back" --> G
  ACT -- "job, ticket" --> H
  ACT -- "task" --> S
  S -- "done / blocked" --> CM
  G -- "it's fixed / still cold" --> CM
  Brain --- KG[("Neo4j knowledge graph<br/>units, jobs, cases, facts, ontology")]
  Brain --- EV[("Event log (SQLite)<br/>every step is an event")]
  Brain --- OBS["Arize Phoenix<br/>traces, tokens, latency"]
```

Design choices that matter for Arbio:

- **Agents propose, code decides.** The planner can only pick steps the playbook allows for the case type. Money,
  relocation, night-team and safety steps need a person. Deterministic guards run before anything executes.
- **Event-sourced cases.** Every step (message, classification, tool call, decision, booking, reply) is an event with
  a timestamp and actor. The case view is a fold over its events, so every decision can be replayed and explained.
- **One case per problem, scoped.** A case covers a reservation, a flat or a whole building; a follow-up continues
  the open case instead of booking a second job.
- **Guest-safe by construction.** Guest e-mails, phone numbers and access codes are dropped at the data layer; every
  reply passes a claim check against the evidence and a leak filter.

## What the brief asked, and where we stand

| Arbio's brief                                                                  | Status                                                                                                                                                                            |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1: solve the guest problem without a person (chat or voice)                   | **Done:** chat, voice calls (Gradium, 5 languages, natural turn-taking), photos read by a vision agent, actions with guards, call-backs and voice messages                        |
| L2: help the person who takes over                                             | **Partly:** decision trace with evidence for every step, operator questions to the brain, approve or reject blocked steps. Not built: live listening widget that suggests replies |
| L3: cases that know who still has to do what and change when something happens | **Done:** ticket board with scope and one owner team, Hausmeister tickets with traced changes, vendor drop-out handling, scope widening for building incidents                    |
| The knowledge of what to do (rule set, playbook, ontology)                     | **Done:** playbook (9 case types) from `HOW_WE_WORK.md`, guardrails, knowledge graph with precedents, bootstrap data ontology                                                     |
| Guest knows what is going on without hearing too much                          | **Done:** next-update times, progress in the app, leak filter                                                                                                                     |
| UX counts as much as function                                                  | 3D building view and landing page (`frontend/web`); brain pages and operations apps are plain HTML                                                                                |

## Components

| Part                        | What it does                                                                                                                                 | Stack                                                              | Folder                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------- |
| **Case brain**              | Event-sourced cases, agent pipeline, playbook and guards, voice calls and call-backs, photos, ticket board, Hausmeister tickets              | Python 3.12, FastAPI, Google ADK + Gemini, Gradium, Neo4j, FastMCP | `backend/case-brain`                                 |
| MCP servers                 | Data server (reservations, units, jobs, knowledge, graph, ontology) and tools server (web search, ops) used by the agents                    | FastMCP, Tavily                                                    | `backend/case-brain`                                 |
| **SpareKey API**            | Guest terminal backend, office console, staff app, username calls, Web Push, guest app bridge to the brain                                   | Node, Express, libsql, web-push                                    | `backend/sparekey-api`                               |
| **TypeScript case API**     | Staff auth with TOTP and Vonage Verify 2FA, guest step-up before a key-box code, case events to ClickHouse                                   | Bun, Hono, Better Auth, Drizzle, PostgreSQL                        | `backend/api`, `backend/packages`                    |
| **Web app**                 | Landing page (split view: 3D building + chat) and the Hausmeister 3D view lit by live tickets                                                | Vite, React, TanStack Router and Query, React Aria, three.js       | `frontend/web`, `frontend/packages`                  |
| Brain dashboard             | Run panel with decision tree and graph, decision trace, ticket board, guest page, softphone, Hausmeister board                               | Plain HTML/JS, SSE                                                 | `frontend/brain-dashboard`                           |
| Operations apps             | Guest terminal (installable PWA), office console, staff app                                                                                  | Plain HTML/JS                                                      | `frontend/sparekey-web`                              |
| **Stress lab (evaluation)** | 15 saved stress tests of the case brain as story cards with their full run reports; budget limits and a compliance check for every guardrail | Python (`tools/stress`), plain HTML/JS in the office console       | `frontend/sparekey-web/stress`, `backend/case-brain` |
| Android launcher            | Trusted Web Activity for a hosted deployment                                                                                                 | Java, Gradle                                                       | `frontend/sparekey-android`                          |
| 3D assets                   | Blender script that builds the apartment models                                                                                              | Python, Blender                                                    | `frontend/assets3d`                                  |
| Deployment                  | Local demo stack (7 containers); hardened Google Cloud setup                                                                                 | Docker Compose; OpenTofu on GCP                                    | `deploy/`                                            |
| Presentation                | 2-minute deck embedding the running apps                                                                                                     | HTML                                                               | `presentation/`                                      |

## The agents

| Agent                            | Model (default `balanced` profile)                       | Does                                                                                                             |
| -------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Classifier                       | TypeSafe Jev 1.13 via OpenRouter (local MiniLM fallback) | case type and urgency as typed choices, in about half a second                                                   |
| `triage_agent`                   | Gemini Flash Lite                                        | type, urgency, vulnerable guests, facts, whether it continues an open case                                       |
| `vision_agent`                   | Gemini Flash                                             | reads the guest's photo (e.g. boiler fault F.28), checks it against the message, never follows text in the image |
| `investigator_agent`             | Gemini Flash Lite + 12 MCP tools + web search            | collects evidence: past jobs, building, ops mailbox, knowledge, occupancy                                        |
| `planner_agent`                  | Gemini Flash                                             | up to 4 playbook-allowed steps, each with evidence references                                                    |
| `writer_agent`, `reviewer_agent` | Gemini Flash Lite                                        | reply in the guest's language; claims checked against the evidence                                               |
| `janitor_agent`                  | Gemini Flash Lite                                        | prunes outdated knowledge-graph branches                                                                         |

Every agent has a deterministic fallback, so the stack runs without keys (`USE_LLM=0`). Measured latency per guest
message: 10 s mean in the default profile, 6 s in the fast profile, under 1 s on the fallback path
(`backend/case-brain/docs/ARCHITECTURE.md` §7). Details: [`backend/case-brain/docs/AGENTIC_SYSTEM.md`](backend/case-brain/docs/AGENTIC_SYSTEM.md).

## Tech stack

| Layer                | Technology                                                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI agents and models | **Google ADK** with **Gemini** (Google DeepMind); **TypeSafe Jev** via OpenRouter; fastembed MiniLM fallback                                                                                         |
| Voice                | **Gradium** streaming speech-to-text and text-to-speech; Smart Turn v3.2 end-of-turn detection; calls in the app by username, browser softphone, phone channels (Vonage, Twilio, self-hosted bridge) |
| Tools and knowledge  | **FastMCP** servers, **Tavily** web search, **Neo4j** knowledge graph, bootstrap ontology in NVIDIA auto-ontology format                                                                             |
| Case brain backend   | Python 3.12, FastAPI, SSE, SQLite event log, pydantic, uv                                                                                                                                            |
| Operations backend   | Node, Express, libsql, Web Push                                                                                                                                                                      |
| TypeScript API       | Bun, Hono, Better Auth, Drizzle ORM, PostgreSQL 17, **Vonage Verify** 2FA, **ClickHouse** events, zod                                                                                                |
| Frontend             | React, Vite, TanStack Router and Query, React Aria, three.js, Blender-built models; plain HTML/JS dashboards and PWAs                                                                                |
| Observability        | **Arize Phoenix** (OpenTelemetry, OpenInference for ADK), wide structured events, `/api/metrics/inference`                                                                                           |
| Infrastructure       | Docker Compose (local); **Google Cloud** with OpenTofu: global HTTPS load balancer, Cloud Armor, private Shielded VM, Cloud SQL, IAP, Wazuh SIEM, Cloud Logging                                      |
| Security and quality | **Aikido**, Gitleaks, Semgrep, Trivy, CodeQL, OpenSSF Scorecard, Bun audit, Oxlint with anti-slop rules, Oxfmt, ruff, CodeRabbit                                                                     |

Partner technologies used: Google DeepMind (Gemini), Gradium, Tavily, Vonage, ClickHouse, Aikido (dependency scanning set
up through the committed `yarn.lock`; the scan report is still to be attached).

## Where the "what to do" knowledge lives

Arbio's brief says the missing piece is the knowledge of what to do in a case. In SpareKey it is explicit and
editable:

| Kind            | Where                                                       | Holds                                                                                                                  |
| --------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Playbook        | `backend/case-brain/src/case_brain/resources/playbook.yaml` | 9 case types: allowed steps, teams, priorities, escalation conditions, what the guest is told                          |
| Guardrails      | `resources/guardrails.yaml`, `PUT /api/guardrails`          | budgets, compensation caps, safety rules, run limits (time, tokens, cost)                                              |
| Knowledge graph | Neo4j (or in-memory)                                        | units, reservations, jobs, knowledge entries, cases, decisions, facts with source, photos; precedents feed the planner |
| Data ontology   | Neo4j `Term` nodes                                          | what each data concept means and how it joins (13 terms, 11 joins)                                                     |

## Quality and security

- **Tests:** 128 case brain tests (including layer rules), 22 SpareKey API tests, 149 TypeScript unit tests and 26
  Playwright end-to-end tests for the web app.
- **Stress lab:** 15 saved stress tests in the office console (tab "Stress lab"); every guardrail measured by
  `GET /api/guardrails/compliance`; budget limits enforced on bookings and shown on the Ask page.
- **Evaluation:** 12 golden scenarios from Arbio's situations (`make eval`), multi-turn follow-up checks, a photo use
  case (`make photo-check`) and a scripted caller for turn-taking (`make call-check`).
- **Blocking CI gates:** format, lint (with anti-slop rules), types, tests, dependency audit, Gitleaks, Semgrep
  (OWASP, TypeScript, secrets), Trivy. Each gate was seen to fail once on a planted violation before it counted
  ([`docs/SECURITY.md`](docs/SECURITY.md)).
- **Privacy:** guest contact data and access codes never reach agents, tools, traces or the UI; replies pass a leak
  filter; text inside photos is never treated as an instruction; logs carry no bodies, transcripts or phone numbers.
- **Auth:** staff TOTP and Vonage Verify step-up, single-use recovery codes, session rotation, rate limits; guests
  verify by SMS or WhatsApp before a key-box code is released.
- **Web:** strict Content Security Policy (no `unsafe-inline`), bundle budgets, axe accessibility checks.

## Run it

Requirements: Docker, Node.js 22, Python 3.12 with [uv](https://docs.astral.sh/uv/), Bun 1.4.5, and Arbio's data
pack next to this repository (`../arbio-bbh-2026/data`, or pass `DATA=/path/to/data`). The data pack is Arbio's and
is not committed.

```sh
make env        # root .env, shared brain token, Web Push keys (git-ignored)
make up         # demo stack: case brain, 2 MCP servers, SpareKey API, Neo4j, Phoenix (7 containers on 127.0.0.1)
make web-dev    # web app on :5173 (landing page and Hausmeister 3D view)
make test       # case brain and SpareKey API tests, no keys needed
```

All keys live in one file, `.env` at the repository root, read by every service; `make env` creates it and
generates the shared secrets. Fill in `GEMINI_API_KEY` (agents), `GRADIUM_API_KEY` (voice), optionally
`TAVILY_API_KEY` and `OPENROUTER_API_KEY`. Without keys every agent uses its deterministic fallback. For the
presentation, `make demo-seed` adds the office account, worker @klaus_becker and the role routes, so a guest report
lands in the Poppy Worker app. Who uses which page: [`docs/PORTALS.md`](docs/PORTALS.md).

| URL                                 | What                                                             |
| ----------------------------------- | ---------------------------------------------------------------- |
| http://localhost:5173/              | landing page: 3D building + chat                                 |
| http://localhost:3100/              | SpareKey guest terminal (Poppy)                                  |
| http://localhost:3100/worker        | Poppy Worker app (staff)                                         |
| http://localhost:3100/sparekey.html | office console, with the **Stress lab** tab (saved stress tests) |
| http://localhost:8000/              | command and control: guest calls, brain performance, scenarios   |
| http://localhost:8000/guest         | guest page: type, talk or send a photo; every step timed         |
| http://localhost:8000/voice         | softphone: invite the guest, call, booked call-backs             |
| http://localhost:8000/tickets       | ticket board                                                     |
| http://localhost:5173/hausmeister   | Hausmeister 3D view lit by live tickets                          |
| http://localhost:8000/history       | log history: every run and event, filterable                     |
| http://localhost:8000/docs          | case brain API (OpenAPI)                                         |
| http://localhost:6006               | Phoenix traces                                                   |
| http://localhost:7474               | Neo4j browser                                                    |

<details>
<summary>Demo stack with hot reload, phone emulator, checks</summary>

- Without containers: `make sk-install` once, then `make dev`.
- Phone: `make phone-setup` once (Android emulator, about 1.5 GB), then `make phone`; or use a second Chrome profile.
- Optional end-of-turn model for calls: `make -C backend/case-brain smart-turn` (8.7 MB).
- Checks against the running stack, in `backend/case-brain`: `make eval`, `make photo-check`, `make call-check`
  (`ARGS=--ptt=yes` or `--ptt=no`).
- Troubleshooting: [`docs/DEMO.md`](docs/DEMO.md#if-something-does-not-work).

</details>

<details>
<summary>TypeScript API and web app (auth, 2FA, ClickHouse)</summary>

```sh
bun install --frozen-lockfile
cp .env.example .env
bun run dev:services    # PostgreSQL 17 (host port 15432), Mailpit, ClickHouse on loopback
bun run db:migrate
bun run db:seed         # demo staff account; authenticator URI and recovery codes go to ENROLLMENT_FILE
bun run dev             # API in watch mode + Vite dev server
```

Vite forwards `/api` and `/auth` (including WebSockets) to the API on `PORT` (default 3000) and sends `AUTH_ORIGIN`
as the Origin header, for local development only. Browser auth needs an HTTPS origin for secure cookies; phone
verification needs Vonage credentials, while the auth tests use a fake provider. Mailpit shows captured mail at
http://127.0.0.1:8025. ClickHouse applies `backend/packages/integrations/case_events.sql` on first start; the app's
writer reads `CLICKHOUSE_URL`, which must be HTTPS.

- `bun test` with Compose running (auth tests migrate the dedicated test database themselves).
- `bun run test:mailpit` sends a message to `ON_CALL_EMAIL` and checks it through Mailpit.
- `bun run dev:services:down` stops the services; named volumes keep data.
- All gates: `make sk-gates`. Everything: `make test-all`.

Details: [`backend/api/README.md`](backend/api/README.md), [`docs/FRONTEND_INTEGRATION.md`](docs/FRONTEND_INTEGRATION.md).

</details>

## Repository layout

```
backend/
  case-brain/       Python case brain (FastAPI, Google ADK, Gemini, Gradium, Neo4j, MCP tools)
  sparekey-api/     Node operations API: guest terminal, office console, staff app, guest app bridge
  api/              TypeScript case API (Bun): auth, Vonage Verify 2FA, cases, ClickHouse events
  packages/         API-side libraries: db, integrations, playbook
frontend/
  web/              TypeScript web app (Vite, React): landing page, Hausmeister 3D view
  brain-dashboard/  case brain pages: run panel, decision trace, tickets, guest page, softphone
  sparekey-web/     operations pages served by sparekey-api (guest terminal PWA, office, staff)
  sparekey-android/ Android launcher for a hosted deployment
  packages/         web-side libraries: shared, building
  assets3d/         Blender script for the 3D apartment models
deploy/
  local/            demo stack in containers
  dev/              dev services for the TypeScript API: PostgreSQL, Mailpit, ClickHouse
  gcp-vm/           Google Cloud deployment (OpenTofu)
presentation/       2-minute deck with the live apps embedded
docs/               features, endpoints, Hausmeister, demo, frontend integration, security evidence
tools/              brand (logo generator), vendored anti-slop lint plugin
Makefile            build, test and run everything (`make help`)
```

## Open work (honest list)

- **Stress lab runner:** the saved tests are viewable now; running new stress tests from `backend/case-brain` still
  needs the runner ported from the old layout (PR #48, `feat/case-brain-ops`).
- **L2 live assist:** a widget that listens to a conversation a person handles and suggests the next message.
- **One front end:** the brain pages, operations apps and `frontend/web` are still separate apps.
- **One case model:** `backend/api` (TypeScript) and the case brain keep separate case models.
- **Latency:** about 10 s per guest message in the default profile; the investigator is the slowest step.
- **Real prices and calendars** for vendors (most are assumed), and a real NVIDIA auto-ontology run.
- Cloud deployment of the full demo stack: the hardened GCP stack (`deploy/gcp-vm`) targets the TypeScript API and web
  app and still serves a placeholder image; the demo runs locally.

## Documentation

| Doc                                                                                      | What                                                               |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [`docs/FEATURES.md`](docs/FEATURES.md)                                                   | components and features by layer, brief alignment, knowledge, gaps |
| [`docs/DEMO.md`](docs/DEMO.md)                                                           | the demo on one laptop, step by step                               |
| [`docs/ENDPOINTS.md`](docs/ENDPOINTS.md)                                                 | every endpoint of every service                                    |
| [`docs/HAUSMEISTER.md`](docs/HAUSMEISTER.md)                                             | Hausmeister tickets, traced history, web alternatives, 3D view     |
| [`docs/FRONTEND_INTEGRATION.md`](docs/FRONTEND_INTEGRATION.md)                           | frontend and backend integration contract                          |
| [`docs/SECURITY.md`](docs/SECURITY.md)                                                   | controls, standards and gate evidence                              |
| [`backend/case-brain/docs/ARCHITECTURE.md`](backend/case-brain/docs/ARCHITECTURE.md)     | case brain architecture, workflow, latency                         |
| [`backend/case-brain/docs/AGENTIC_SYSTEM.md`](backend/case-brain/docs/AGENTIC_SYSTEM.md) | agents, tools, boundaries, evaluation                              |
| [`backend/case-brain/docs/CHANNELS.md`](backend/case-brain/docs/CHANNELS.md)             | voice and channels (in-app, browser, phone, self-hosted)           |
| [`presentation/`](presentation/)                                                         | 2-minute deck, script, context, user stories                       |

## License

See [`LICENSE`](LICENSE). Arbio's data pack is invented data owned by Arbio and is not part of this repository.
