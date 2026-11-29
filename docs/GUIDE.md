# SpareKey Developer & Operator Guide

This guide covers local setup, environment configuration, ports, quality gates, performance budgets and deployment
details for SpareKey. For the project overview and demo story, see [`README.md`](../README.md).

## Prerequisites

- **Bun 1.4.5** (`packageManager` in [`package.json`](../package.json))
- **Python 3.12** and **[uv](https://docs.astral.sh/uv/)** (for `backend/case-brain`)
- **Node.js 22** (for `backend/sparekey-api`)
- **Docker** or **OrbStack** (for local PostgreSQL, Mailpit, ClickHouse, Neo4j and Phoenix)
- **Arbio data pack:** clone `Namainchick/arbio-bbh-2026` next to this repository (`../arbio-bbh-2026/data`), or pass
  `DATA=/path/to/data` when running `backend/case-brain`. The data pack is not committed to this repository.

## Environment setup

Never commit `.env`, `.env.staff-enrollment.json`, or any real credentials.

1. **Root `.env`** (TypeScript API and Web app):
   ```sh
   cp .env.example .env
   ```
   Key variables in [`.env.example`](../.env.example):
   - `DATABASE_URL` / `AUTH_TEST_DATABASE_URL`: local PostgreSQL 17 on `127.0.0.1:15432`.
   - `STAFF_EMAIL` (`staff@sparekey.example`) and `STAFF_PASSWORD` (`local-demo-password`): seeded demo staff login.
   - `ENROLLMENT_FILE` (`.env.staff-enrollment.json`): gitignored file written by `bun run db:seed` containing the
     staff TOTP `otpauth://` URI and single-use recovery codes.
   - `VONAGE_APPLICATION_ID` / `VONAGE_PRIVATE_KEY`: placeholder values allow local startup; real credentials are
     required for live SMS/WhatsApp verification.
   - `VITE_PUBLIC_POPPY_URL` and `VITE_PUBLIC_BRAIN_DASHBOARD_URL`: header links shown in `/ops`.

2. **Case brain `.env`**:
   ```sh
   cp backend/case-brain/.env.example backend/case-brain/.env
   ```
   Add `GEMINI_API_KEY` (agents), `GRADIUM_API_KEY` (voice), and optionally `TAVILY_API_KEY` and `OPENROUTER_API_KEY`.
   Without keys, every agent falls back to its deterministic implementation (`USE_LLM=0`).

## Running locally

### 1. TypeScript Case API + Web app

```sh
bun install --frozen-lockfile
bun run dev:services    # PostgreSQL 17 (:15432), Mailpit (:8025), ClickHouse (:8123)
bun run db:migrate
bun run db:seed         # creates demo staff user and writes .env.staff-enrollment.json
bun run dev             # API on :3000 + Vite web app on :5173
```

- Open `http://localhost:5173/` for the public landing page (hero, 3D apartment, docked prompt bar).
- Click **Log in** and enter `STAFF_EMAIL`, `STAFF_PASSWORD`, and a 6-digit TOTP code generated from the URI in
  `.env.staff-enrollment.json` to enter `/ops`.
- `/guest`, `/caretaker`, and `/hausmeister` redirect to the current routes.
- Stop local containers with `bun run dev:services:down`.

### 2. Case brain & Brain dashboard

```sh
cd backend/case-brain
make setup
# Offline / in-memory graph, no API keys required:
make run DATA=../../../arbio-bbh-2026/data
# Or with hot reload + keys from backend/case-brain/.env (requires Neo4j/Phoenix from `make up`):
make dev DATA=../../../arbio-bbh-2026/data
```

### 3. Poppy (SpareKey API + Guest/Staff/Office apps)

```sh
# From repo root (full 7-container demo stack: case brain, 2 MCP servers, SpareKey API, Neo4j, Phoenix):
make env
make up
```

> **Important path constraint for Poppy:** Do not run `backend/sparekey-api` from a path containing a dot-prefixed
> directory (such as `~/.t3/...`). Express static file serving rejects requests under dot-segments. Run it from a path
> without leading dots.

## Ports

| Port    | Service                                  | Notes                                              |
| ------- | ---------------------------------------- | -------------------------------------------------- |
| `5173`  | `frontend/web` (Vite)                    | `/` landing, `/ops` 2FA console                    |
| `3000`  | `backend/api` (Bun + Hono)               | Auth, TOTP, Vonage Verify, cases                   |
| `3100`  | `backend/sparekey-api` + `sparekey-web`  | Guest PWA (`/`), office (`/sparekey.html`), staff  |
| `8000`  | `backend/case-brain` + `brain-dashboard` | FastAPI, OpenAPI (`/docs`), dashboard, `/tickets`  |
| `6006`  | Arize Phoenix                            | OpenTelemetry / OpenInference traces               |
| `7474`  | Neo4j Browser                            | Knowledge graph UI (Bolt on `7687`)                |
| `8025`  | Mailpit                                  | Local SMTP capture UI (SMTP on `1025`)             |
| `8123`  | ClickHouse HTTP                          | Local case events inspection                       |
| `15432` | PostgreSQL 17                            | Host port for `backend/api`                        |

## Quality, security and performance

### Security gates

All gates must pass with zero findings before merge (see [`docs/SECURITY.md`](SECURITY.md) for planted-violation
verification evidence):

| Gate             | Command                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------- |
| Format           | `bun run fmt:check`                                                                      |
| Lint + anti-slop | `bun run lint` (`oxlint --deny-warnings .`)                                              |
| Types            | `bun run check`                                                                          |
| Unit tests       | `bun test`                                                                               |
| Dependencies     | `bun run audit` + Aikido scanning via `yarn.lock` (`bun run lockfile:yarn`)              |
| Secrets          | `gitleaks git --log-opts=--all .`                                                        |
| SAST             | `semgrep scan --error --config p/owasp-top-ten --config p/typescript --config p/secrets` |
| Vuln / misconfig | `trivy fs --scanners vuln,secret,misconfig --severity HIGH,CRITICAL --exit-code 1 .`     |

### Strict CSP

[`deploy/gcp-vm/host/Caddyfile`](../deploy/gcp-vm/host/Caddyfile) sets the production headers:

```text
Content-Security-Policy: default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; style-src-elem 'self' 'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='; style-src-attr 'none'
```

Playwright end-to-end tests in `frontend/web` run against the built app under this CSP.

### Frontend performance and accessibility

- **Bundle budgets** ([`frontend/web/scripts/budget.ts`](../frontend/web/scripts/budget.ts)): 150 kB cold JS, 50 kB
  route JS, and 20 kB first-view CSS (Brotli).
- **Lazy chunks:** 3D scenes (`three.js`), MapLibre city/globe explorer, and hover cards load on demand behind working
  fallbacks.
- **Asset optimization:** 1024 px lightmaps on small viewports, WebP stills for non-WebGL fallback, `zod/mini` to keep
  shared validation chunks small, and a custom digit-roll component instead of NumberFlow to avoid inline style
  attributes disallowed by `style-src-attr 'none'`.
- **Accessibility:** `@axe-core/playwright` audits, `prefers-reduced-motion` support, and 44 px minimum interactive
  targets.

## Deployment (`deploy/gcp-vm`)

The production demo at [https://34-49-226-54.sslip.io/](https://34-49-226-54.sslip.io/) is provisioned with OpenTofu
in [`deploy/gcp-vm/`](../deploy/gcp-vm/): Google Cloud external HTTPS load balancer, Cloud Armor WAF, private Shielded
GCE VM running Caddy as reverse proxy, Cloud SQL, Identity-Aware Proxy (IAP), Wazuh SIEM, and Cloud Logging.

## Known gaps

- **Open security PRs:** [#76](https://github.com/Sy-D/berlin-big-hack/pull/76) (`sparekey-api` production-by-default,
  atomic guest pass claim, POST credential forms) and [#78](https://github.com/Sy-D/berlin-big-hack/pull/78)
  (fail-closed brain API token and Hausmeister-only Caddy route) are open for review.
- **Poppy lint debt:** `backend/sparekey-api` and `frontend/sparekey-web` still have lint debt outside the strict
  workspace gates.
- **Closing beat:** the final confirmation loop between Poppy and the case brain is still being wired end to end.
- **Split case models:** `backend/api` (PostgreSQL) and `backend/case-brain` (SQLite event log + Neo4j) still store
  cases separately.
- **Stress lab runner:** saved stress runs are viewable in the office console; triggering new runs from the current
  layout still needs the runner ported.
