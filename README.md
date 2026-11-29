<img src="assets/icon.svg" width="64" height="64" alt="">

# berlin big hack

## Repository layout

```
backend/
  api/              Spare Key TypeScript API (Bun): auth, Vonage Verify 2FA, cases, ClickHouse events
  packages/         API-side libraries: db, integrations, playbook
  case-brain/       Python case brain (FastAPI, Google ADK, Gemini, Gradium, Neo4j, MCP tools)
  poppy-api/        Node API for Poppy: office console, staff app, username calls, guest app bridge
frontend/
  web/              Spare Key web app (Vite, React)
  packages/         web-side libraries: shared, building
  assets3d/         Blender script that builds the 3D apartment models for frontend/web
  brain-dashboard/  case brain pages (served by case-brain)
  poppy-web/        Poppy pages (served by poppy-api)
  poppy-android/    Android launcher for a hosted Poppy
deploy/
  dev/              Spare Key dev services: PostgreSQL, Mailpit, ClickHouse
  local/            case brain and Poppy stack in containers
  gcp-vm/           Google Cloud deployment (OpenTofu)
docs/               features, endpoints, demo, security evidence
tools/oxlint/       vendored anti-slop lint plugin
Makefile            build, test and run everything (`make help`)
```

| Stack | Start | Test |
| --- | --- | --- |
| Spare Key (TypeScript) | `make sk-install sk-env sk-db sk-run` | `make sk-test`, all gates: `make sk-gates` |
| Case brain and Poppy | `make env up` | `make test` |
| Everything | | `make test-all` |

## Local development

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

Run the API and web app in separate terminals from the repository root:

```sh
bun backend/api/src/index.ts
bun run --cwd frontend/web vite --host 127.0.0.1
```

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

## Case brain and Poppy (demo stack)

The case brain turns guest messages, calls and photos into managed cases: triage, playbook-driven steps with
guards, vendor booking within a budget, reviewed replies, call-backs and voice messages. Poppy is the operations
side: public assistant, office console, staff app and a guest app that calls the brain by username (no phone
number). What each part does and how it maps to the Arbio brief: [`docs/FEATURES.md`](docs/FEATURES.md). Every
endpoint: [`docs/ENDPOINTS.md`](docs/ENDPOINTS.md). The demo, step by step: [`docs/DEMO.md`](docs/DEMO.md).

```
backend/case-brain/     Python 3.12 case brain (FastAPI, Google ADK, Gemini, Gradium, Neo4j, MCP tools)
backend/poppy-api/      Node 22 API (Express, libsql): office console, staff app, username calls, Web Push,
                        bridge to the case brain
frontend/brain-dashboard/  brain pages: chat and run panel, decision trace, tickets, guest page, softphone
frontend/poppy-web/     Poppy pages, served by poppy-api (backend/poppy-api/public links here)
frontend/poppy-android/ Android launcher for a hosted Poppy
deploy/local/           Docker Compose for the whole stack on one machine
Makefile                build, test and run the stack
```

Requirements: Docker, Node.js 22, Python 3.12 with [uv](https://docs.astral.sh/uv/), and the Arbio data pack
(default `../arbio-bbh-2026/data` next to this repository; pass `DATA=/path/to/data` otherwise). The data pack is
not part of this repository.

```sh
make env        # .env files, shared brain token, Web Push keys (all in ignored files)
make up         # build and start 7 containers on 127.0.0.1
make test       # Node tests and the case brain's tests (no keys needed)
make -C backend/case-brain smart-turn   # optional: Smart Turn v3.2 end-of-turn model (8.7 MB) for calls
```

Keys in `backend/case-brain/.env`: `GEMINI_API_KEY` (agents), `GRADIUM_API_KEY` (speech), optionally
`TAVILY_API_KEY` (web search) and `OPENROUTER_API_KEY` (fast classifier).

| URL | What |
| --- | --- |
| http://localhost:8000/ | case brain dashboard: chat, decision tree, graph |
| http://localhost:8000/guest | guest page: type, hold to talk or send a photo; every step timed |
| http://localhost:8000/voice | softphone, guest app invites and calls, booked call-backs |
| http://localhost:8000/tickets | ticket board |
| http://localhost:8000/docs | case brain API (OpenAPI) |
| http://localhost:3100/ | Poppy public assistant |
| http://localhost:3100/poppy.html | Poppy office console |
| http://localhost:3100/poppy-guest.html | guest app (opened from an invite link) |
| http://localhost:6006 | Phoenix traces |
| http://localhost:7474 | Neo4j browser |

Checks against the running stack: `make -C backend/case-brain eval` (12 golden scenarios), `photo-check` (photo
use case), `call-check` (turn-taking; `ARGS=--ptt=yes` or `--ptt=no` for the call-back offer).
