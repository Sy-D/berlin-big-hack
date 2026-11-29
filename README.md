<img src="assets/sparekey-logo.svg" width="72" height="72" alt="SpareKey logo">

# SpareKey

**From guest problem to fixed, without the chase.** Berlin Big Hack 2026, Arbio track "From Guest Problem to Fixed".

**Live demo:** [https://34-49-226-54.sslip.io/](https://34-49-226-54.sslip.io/)

> **`stage` is our main branch.** All current work, the demo deployment and the presentation live on
> [`stage`](https://github.com/Sy-D/berlin-big-hack/tree/stage). `main` holds an earlier state; open pull requests against `stage`.

Arbio operates 2,000+ furnished short-stay flats in Germany and Austria. When heating fails on a Saturday, one operations
manager reads the chat, opens tickets, calls technicians, owners and building management, and chases everyone until the
flat is warm again. SpareKey splits that work across three roles:

- **Guest:** reports the issue on `/` or talks to **Poppy** by chat, voice call or photo in five languages, and gets
  clear next-update times without internal details leaking.
- **Operations manager / caretaker (Hausmeister):** signs in with 2FA to `/ops` to inspect buildings and flats in 3D,
  review live tickets, approve gated actions and jump to Poppy or the case-brain dashboard.
- **Technician:** receives scoped jobs on the staff app and Hausmeister board, marks work done or blocked, and triggers
  vendor fallback when a contractor drops out.

A case closes only when the repair is confirmed and the guest says it works; "still cold" reopens it.

## Demo story

Saturday 10:20, Lindenhof Loft 31 in Berlin (Arbio data pack). Anna, her partner and their two-year-old have no
heating and the boiler shows fault F.28 for the second time in two weeks.

1. Anna opens the guest surface (`/` or Poppy on `:3100`) and reports the cold flat by chat, hold-to-talk call or photo.
2. Poppy resolves her stay, spots the prior repair, and replies with a concrete ETA: technician today at 16:00 and a
   portable heater earlier.
3. The case brain runs triage -> investigate (MCP tools + web search) -> plan (playbook steps only) -> deterministic
   guards -> book -> write, with every step traced on `:8000`.
4. The job lands on the caretaker's 3D `/ops` view (Loft 31 lit by ticket status) and the technician's staff app.
5. After the repair, Poppy asks Anna whether the heating works; "it's fixed" closes the case, while a vendor cancel
   marks the ticket blocked and searches nearby alternatives.

## Surfaces and architecture

| Surface                                                          | What it does                                                                                                                                                                                                                                                                                                               | Stack                                                       |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| **Web app (`frontend/web`)**                                     | Public landing `/` (hero, 3D apartment, docked prompt bar) with 2FA login (password + TOTP) -> protected `/ops` (object -> apartment -> building -> city map -> globe explorer; Chat \| Tickets; 3D ticket status; toasts; header links to Poppy, Dashboard, Log out). `/guest`, `/caretaker` and `/hausmeister` redirect. | React 19, Vite, TanStack Router & Query, three.js, MapLibre |
| **Poppy apps (`backend/sparekey-api`, `frontend/sparekey-web`)** | Guest terminal PWA (chat, voice calls, photo upload), worker/staff app, and office console (including the Stress lab tab).                                                                                                                                                                                                 | Node, Express, libsql, Web Push, plain HTML/JS              |
| **Case brain (`backend/case-brain`)**                            | Event-sourced cases, Google ADK + Gemini agents, YAML playbook (9 case types), deterministic guards, Neo4j knowledge graph, FastMCP servers, and stress lab.                                                                                                                                                               | Python 3.12, FastAPI, ADK, Gemini, Gradium, Neo4j           |
| **Brain dashboard (`frontend/brain-dashboard`)**                 | Run panel with decision tree and graph, decision trace, ticket board, guest page, softphone and Hausmeister board.                                                                                                                                                                                                         | Plain HTML/JS, SSE                                          |
| **Case API (`backend/api`)**                                     | Staff auth (Better Auth + TOTP), Vonage Verify 2FA step-up, guest key-box verification, cases, ClickHouse event writer.                                                                                                                                                                                                    | Bun 1.4.5, Hono, Drizzle ORM, PostgreSQL 17                 |
| **Deployment (`deploy/`)**                                       | Local Docker Compose (`deploy/local`, `deploy/dev`) and hardened GCP VM (`deploy/gcp-vm`: GCE, Caddy strict CSP, Cloud Armor, Cloud SQL, IAP, Wazuh).                                                                                                                                                                      | Docker Compose, OpenTofu, Caddy                             |

```mermaid
flowchart LR
  subgraph Edge["Edge & Web (frontend/web)"]
    LAND["/ Landing<br/>hero, 3D flat, prompt bar"]
    OPS["/ops (2FA protected)<br/>3D explorer, map, globe<br/>Chat | Tickets"]
  end
  subgraph Poppy["Poppy (sparekey-api + sparekey-web)"]
    PG["Guest PWA<br/>chat, call, photo"]
    PO["Office console &<br/>Staff app"]
  end
  subgraph API["Case API (backend/api, Bun)"]
    AUTH["Better Auth + TOTP<br/>Vonage Verify 2FA"]
    CH[("ClickHouse<br/>case events")]
    PGDB[("PostgreSQL 17")]
  end
  subgraph Brain["Case Brain (backend/case-brain, Python)"]
    PIPE["Intake -> Investigate (MCP)<br/>-> Plan (playbook) -> Guards<br/>-> Act -> Write/Review"]
    DASH["Brain Dashboard<br/>trace, graph, tickets"]
    NEO[("Neo4j<br/>knowledge graph")]
    PHX["Arize Phoenix<br/>traces"]
  end

  LAND -- "2FA login" --> AUTH
  AUTH --> OPS
  AUTH --> PGDB
  AUTH --> CH
  PG -- "voice (Gradium) / chat / photo" --> PIPE
  PIPE -- "reply, ETA, call-back" --> PG
  PIPE -- "jobs, tickets" --> PO
  PIPE -- "live status" --> OPS
  PIPE --- DASH
  PIPE --- NEO
  PIPE --- PHX
```

## Screenshots

| Public landing (`/`)                                                           | Protected `/ops` explorer & tickets                                                          |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| ![Landing page with 3D apartment and prompt bar](docs/screenshots/landing.png) | ![Ops 3D building explorer with selected flat and ticket](docs/screenshots/ops-explorer.png) |

| City map view (MapLibre dots)                                      | Globe overview                                                  |
| ------------------------------------------------------------------ | --------------------------------------------------------------- |
| ![City map with property pins](docs/screenshots/explore-city.webp) | ![Globe view of properties](docs/screenshots/explore-globe.png) |

| Poppy guest call                                            | Poppy office console                                        |
| ----------------------------------------------------------- | ----------------------------------------------------------- |
| ![Poppy guest voice call](docs/screenshots/poppy-guest.png) | ![Poppy office overview](docs/screenshots/poppy-office.png) |

| Case brain dashboard                                                             |
| -------------------------------------------------------------------------------- |
| ![Case brain run panel and decision trace](docs/screenshots/brain-dashboard.png) |

## Run locally

Prerequisites: [Bun 1.4.5](https://bun.sh/), Python 3.12 with [uv](https://docs.astral.sh/uv/), Docker or OrbStack,
Node.js 22 (for Poppy), and Arbio's data pack repository (`Namainchick/arbio-bbh-2026`, not committed) cloned next to
this repo at `../arbio-bbh-2026`.

```sh
# 1. TypeScript API + Web app
cp .env.example .env
bun install --frozen-lockfile
bun run dev:services    # PostgreSQL 17 (:15432), Mailpit (:8025), ClickHouse (:8123)
bun run db:migrate
bun run db:seed         # writes staff TOTP URI & recovery codes to .env.staff-enrollment.json
bun run dev             # API (:3000) + Vite web app (:5173)

# 2. Case brain (in a second terminal)
cd backend/case-brain
cp .env.example .env    # add GEMINI_API_KEY / GRADIUM_API_KEY, or leave empty for deterministic fallback
make run DATA=../../../arbio-bbh-2026/data   # offline / in-memory on :8000
# or `make dev` with Neo4j + Phoenix started via `make up` at repo root
```

> **Poppy path note:** Do not run `backend/sparekey-api` from a directory path containing a dot-prefixed folder (such as
> `~/.t3/...`); static file serving rejects dot-path segments. Clone or run it from a normal path without leading dots.

### Test credentials (local)

These are the local demo values from `.env.example`; they only work against your own local stack.

| Field         | Value                                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| URL           | http://localhost:5173/ → **Log in**                                                                                        |
| Email         | `staff@sparekey.example`                                                                                                   |
| Password      | `local-demo-password`                                                                                                      |
| Second factor | `123456` (local demo code from `.env`; otherwise the TOTP from `.env.staff-enrollment.json`, created by `bun run db:seed`) |

The live demo at https://34-49-226-54.sslip.io/ uses a separate staff account with a strong password and a real second
factor. Ask the team for access; its credentials are deliberately not in this public repository. Never commit `.env` or
`.env.staff-enrollment.json`.

| Port    | Service                                   |
| ------- | ----------------------------------------- |
| `5173`  | Web app (`/` landing, `/ops` 2FA console) |
| `3000`  | TypeScript Case API (`backend/api`)       |
| `3100`  | Poppy API + Guest/Staff/Office web apps   |
| `8000`  | Case brain API + Brain dashboard          |
| `6006`  | Arize Phoenix traces                      |
| `7474`  | Neo4j browser                             |
| `8025`  | Mailpit (captured local email)            |
| `15432` | PostgreSQL 17 (host port)                 |

Full setup, Docker Compose demo stack (`make up`), environment variables and troubleshooting are in
[`docs/GUIDE.md`](docs/GUIDE.md).

## Quality, security and known gaps

- **Security gates:** `gitleaks`, `semgrep` (OWASP Top 10, TypeScript, secrets), `trivy` (vuln/secret/misconfig),
  `bun run audit`, and Aikido dependency scanning via `yarn.lock` generated from `bun.lock` (`bun run lockfile:yarn`).
  Production Caddy (`deploy/gcp-vm/host/Caddyfile`) enforces a strict CSP (`default-src 'self'; base-uri 'none';
  object-src 'none'; frame-ancestors 'none'; form-action 'self'; style-src-attr 'none'`).
- **Performance:** Vite bundle budgets enforced in CI (150 kB cold JS, 50 kB route JS, 20 kB first-view CSS Brotli),
  lazy-loaded 3D and MapLibre chunks, 1024 px lightmaps on small screens, WebP stills, `zod/mini` to keep shared chunks
  small, and a custom digit-roll component instead of NumberFlow so no inline style attributes are needed under CSP.
- **Accessibility & testing:** `@axe-core/playwright` checks, `prefers-reduced-motion` support, 44 px minimum touch
  targets, unit tests across all backends, and Playwright end-to-end tests running under the production CSP.
- **Known gaps:**
  - Open security hardening PRs: [#76](https://github.com/Sy-D/berlin-big-hack/pull/76) (`sparekey-api` production
    defaults, atomic guest pass claim, POST credential forms) and [#78](https://github.com/Sy-D/berlin-big-hack/pull/78)
    (fail-closed brain API token and Hausmeister-only Caddy route).
  - Lint debt remains in Poppy (`backend/sparekey-api` and `frontend/sparekey-web`).
  - The final closing beat between Poppy and the case brain is still being wired end to end.
  - The TypeScript API (`backend/api`) and Python case brain (`backend/case-brain`) still maintain separate case models.

## Credits

Built at Berlin Big Hack 2026 for the **Arbio** track.

Wired partner and platform technologies: **Arbio** (domain brief & data pack), **Google DeepMind Gemini** (via Google
ADK agents), **Gradium** (streaming STT/TTS voice calls), **Tavily** (web search in the investigator agent), **Vonage**
(Verify 2FA step-up in `backend/api`), **ClickHouse** (case event analytics), and **Aikido** (lockfile dependency
scanning via `yarn.lock`).

## Documentation

| Document                                                                                 | Contents                                                       |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [`docs/GUIDE.md`](docs/GUIDE.md)                                                         | Local setup, ports, architecture details, gates and known gaps |
| [`docs/DEMO.md`](docs/DEMO.md)                                                           | Step-by-step laptop demo runbook                               |
| [`docs/FEATURES.md`](docs/FEATURES.md)                                                   | Features by layer, brief alignment and knowledge model         |
| [`docs/ENDPOINTS.md`](docs/ENDPOINTS.md)                                                 | HTTP/WS endpoints across all services                          |
| [`docs/CARETAKER.md`](docs/CARETAKER.md)                                                 | Caretaker / Hausmeister tickets, traced history and 3D view    |
| [`docs/FRONTEND_INTEGRATION.md`](docs/FRONTEND_INTEGRATION.md)                           | Frontend and backend integration contract                      |
| [`docs/SECURITY.md`](docs/SECURITY.md)                                                   | Security controls, standards and gate evidence                 |
| [`backend/case-brain/docs/ARCHITECTURE.md`](backend/case-brain/docs/ARCHITECTURE.md)     | Case brain architecture, workflow and latency measurements     |
| [`backend/case-brain/docs/AGENTIC_SYSTEM.md`](backend/case-brain/docs/AGENTIC_SYSTEM.md) | Agents, MCP tools, guardrails and evaluation                   |
| [`presentation/`](presentation/)                                                         | 2-minute jury deck and script                                  |

## License

SpareKey is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). You may use, copy, change and share
it for any noncommercial purpose: personal projects, study, research, teaching, and use by charities, public bodies and
educational institutions. Commercial use needs a separate license from the SpareKey team.

Third-party parts keep their own licenses: the vendored anti-slop Oxlint plugin in `tools/oxlint/anti-slop/`, the fonts
(SIL Open Font License, see the licence files next to them) and all dependencies. Arbio's data pack is owned by Arbio and
is not part of this repository.
