<img src="assets/sparekey-logo.svg" width="72" height="72" alt="SpareKey logo">

# SpareKey

SpareKey is a suite that takes a guest problem from first message to fixed, provided to Arbio for its short-stay
flats (Berlin Big Hack, Arbio track "From Guest Problem to Fixed"). Guests talk to **Poppy**, Arbio's AI call and chat
assistant; behind Poppy the SpareKey suite runs the agentic case brain, the dashboards for property managers and
Hausmeister, the 3D building view and the operations apps. A guest writes to or calls Poppy, or sends a photo. The case brain opens one case, decides
the next steps from a playbook and guardrails, books the right team, and tells the guest only what they need to
know. Each Hausmeister sees their buildings in 3D, every flat lit by its live tickets, and staff take over in the
dashboard and the operations apps.

What each part does: [`docs/FEATURES.md`](docs/FEATURES.md). Every endpoint: [`docs/ENDPOINTS.md`](docs/ENDPOINTS.md).
The demo,
step by step: [`docs/DEMO.md`](docs/DEMO.md). Hausmeister tickets per building, with a traced history and web
alternatives, and the 3D view: [`docs/HAUSMEISTER.md`](docs/HAUSMEISTER.md).

## Repository layout

```
backend/
  case-brain/       Python case brain (FastAPI, Google ADK, Gemini, Gradium, Neo4j, MCP tools)
  sparekey-api/     Node operations API: public assistant, office console, staff app, guest app bridge
  api/              TypeScript case API (Bun): auth, Vonage Verify 2FA, cases, ClickHouse events
  packages/         API-side libraries: db, integrations, playbook
frontend/
  brain-dashboard/  case brain pages: chat, decision trace, tickets, guest page, softphone
  sparekey-web/     operations pages, served by sparekey-api
  sparekey-android/ Android launcher for a hosted deployment
  web/              TypeScript web app (Vite, React): landing, Hausmeister 3D view
  packages/         web-side libraries: shared, building
  assets3d/         Blender script that builds the 3D apartment models for frontend/web
deploy/
  local/            the demo stack in containers: case brain, MCP servers, SpareKey API, Neo4j, Phoenix
  dev/              dev services for the TypeScript API: PostgreSQL, Mailpit, ClickHouse
  gcp-vm/           Google Cloud deployment (OpenTofu)
docs/               features, endpoints, Hausmeister, demo, security evidence
tools/              brand (logo generator), vendored anti-slop lint plugin
Makefile            build, test and run everything (`make help`)
```

| Stack                                      | Start                                   | Test                                       |
| ------------------------------------------ | --------------------------------------- | ------------------------------------------ |
| Demo stack: case brain, operations apps    | `make env up`, 3D view: `make web-dev`  | `make test`                                |
| Demo stack with hot reload (no containers) | `make sk-install` once, then `make dev` |                                            |
| TypeScript API and web app                 | `make sk-install sk-env sk-db sk-run`   | `make sk-test`, all gates: `make sk-gates` |
| Everything                                 |                                         | `make test-all`                            |

## TypeScript API and web app

Install Docker with Docker Compose and Bun 1.4.5. From the repository root, run:

```sh
bun install --frozen-lockfile
cp .env.example .env
bun run dev:services
bun run db:migrate
bun run db:seed
```

Compose starts PostgreSQL 17, Mailpit and ClickHouse on loopback. PostgreSQL listens on host port 15432 and creates
`spare_key` for the app and `spare_key_test` for auth tests. ClickHouse applies
`backend/packages/integrations/case_events.sql` when its volume is initialized. Use
`CLICKHOUSE_LOCAL_URL` (`http://127.0.0.1:8123`) to query the local schema. The app's
ClickHouse writer reads `CLICKHOUSE_URL`, which requires an HTTPS endpoint.

The seed command creates the demo staff account and writes its authenticator URI and
recovery codes to the gitignored enrollment file named by `ENROLLMENT_FILE`.

Start the API and the web app together from the repository root:

```sh
bun run dev
```

`scripts/dev.ts` runs the API in watch mode and the Vite dev server. Vite forwards `/api` and
`/auth` (including WebSockets) to the API on `PORT` (default 3000) and sends `AUTH_ORIGIN` as the
Origin header, so the API's origin check accepts requests from the http dev server. This applies
to local development only. Ctrl+C stops both.

The example environment binds the API to `127.0.0.1:3000`. Send the configured
`AUTH_ORIGIN` in the Origin header on API POST requests. Browser auth requires an HTTPS
origin for secure cookies. Phone verification needs Vonage credentials, while the auth tests
use a fake provider.
Vite prints the web app's local URL.

Mailpit captures SMTP on port 1025. View messages at [Mailpit](http://127.0.0.1:8025).
Local SMTP transport is available. Production relay settings are not wired yet.

- Run `bun test` with Compose running. Auth tests use `AUTH_TEST_DATABASE_URL` and migrate
  the dedicated test database themselves.
- Run `bun run test:mailpit` to send a message to `ON_CALL_EMAIL` over SMTP and verify it
  through Mailpit's HTTP API.
- Run `bun run dev:services:down` to stop the services. Named volumes retain databases and mail.

## Demo stack: case brain, 3D view, operations apps

Requirements: Docker, Node.js 22, Python 3.12 with [uv](https://docs.astral.sh/uv/), and the Arbio data pack
(default `../arbio-bbh-2026/data` next to this repository; pass `DATA=/path/to/data` otherwise). The data pack is
not part of this repository.

```sh
make env        # .env files, shared brain token, Web Push keys (all in ignored files)
make up         # build and start 7 containers on 127.0.0.1
make web-dev    # web app on :5173: the Hausmeister 3D view at /hausmeister
make test       # case brain and SpareKey API tests (no keys needed)
make -C backend/case-brain smart-turn   # optional: Smart Turn v3.2 end-of-turn model (8.7 MB) for calls
```

Keys in `backend/case-brain/.env`: `GEMINI_API_KEY` (agents), `GRADIUM_API_KEY` (speech), optionally
`TAVILY_API_KEY` (web search) and `OPENROUTER_API_KEY` (fast classifier).

The :8000 pages ask once per browser tab for the case brain's API token: paste `BRAIN_API_TOKEN` from
`backend/case-brain/.env` (`make env` creates it).

| URL                                       | What                                                                |
| ----------------------------------------- | ------------------------------------------------------------------- |
| http://localhost:8000/                    | case brain dashboard: chat, decision tree, graph                    |
| http://localhost:8000/guest               | guest page: type, hold to talk or send a photo; every step timed    |
| http://localhost:8000/voice               | softphone, guest app invites and calls, booked call-backs           |
| http://localhost:8000/tickets             | ticket board                                                        |
| http://localhost:5173/hausmeister         | Hausmeister 3D view: buildings lit by live tickets (`make web-dev`) |
| http://localhost:8000/hausmeister         | Hausmeister tickets per building: status, trace, web alternatives   |
| http://localhost:8000/docs                | case brain API (OpenAPI)                                            |
| http://localhost:3100/                    | SpareKey public assistant                                           |
| http://localhost:3100/sparekey.html       | SpareKey office console                                             |
| http://localhost:3100/sparekey-guest.html | guest app (opened from an invite link)                              |
| http://localhost:6006                     | Phoenix traces                                                      |
| http://localhost:7474                     | Neo4j browser                                                       |

Checks against the running stack, in `backend/case-brain`: `make eval` (12 golden scenarios), `make photo-check` (photo use case) and `make call-check` (turn-taking;
`ARGS=--ptt=yes` or `--ptt=no` for the call-back offer).
