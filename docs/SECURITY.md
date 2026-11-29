# SpareKey security

## Threat model

Extend this STRIDE table as application and infrastructure trust boundaries land.

| STRIDE category        | Asset or trust boundary | Threat scenario | Mitigation and verification |
| ---------------------- | ----------------------- | --------------- | --------------------------- |
| Spoofing               | TBD                     | TBD             | TBD                         |
| Tampering              | TBD                     | TBD             | TBD                         |
| Repudiation            | TBD                     | TBD             | TBD                         |
| Information disclosure | TBD                     | TBD             | TBD                         |
| Denial of service      | TBD                     | TBD             | TBD                         |
| Elevation of privilege | TBD                     | TBD             | TBD                         |

## Controls and standards

| Control                                                                                                                                                        | Standard or reference                                                                      | File                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Read-only workflow defaults and job-scoped CodeQL and Scorecard write permissions                                                                              | NIST SP 800-53 Rev. 5 AC-6 (Least Privilege)                                               | `.github/workflows/`                                                      |
| Full-SHA action pins, checksum-verified scanner downloads, frozen Bun installs, three-day minimum dependency release age, and weekly grouped updates           | OWASP Top 10 2025 A03 (Software Supply Chain Failures)                                     | `.github/workflows/`, `bunfig.toml`, `bun.lock`, `.github/dependabot.yml` |
| Gitleaks scans the full history reachable from the checked-out commit                                                                                          | NIST SSDF PW.7 (Review or Analyze Human-Readable Code)                                     | `.github/workflows/security.yml`, `.gitleaks.toml`                        |
| Semgrep fails on findings in the OWASP, TypeScript, and secrets packs                                                                                          | NIST SSDF PW.7 and OWASP Top 10 2025 A05 (Injection)                                       | `.github/workflows/security.yml`                                          |
| Trivy scans the repository root for high and critical vulnerabilities, secrets, and misconfigurations, including supported config files under `deploy/gcp-vm/` | OWASP Top 10 2025 A02 (Security Misconfiguration) and A03 (Software Supply Chain Failures) | `.github/workflows/security.yml`                                          |
| Bun audit checks the full lockfile at the high severity threshold. Dependency Review checks PR dependency changes when available.                              | NIST SSDF RV.1 (Identify and Confirm Vulnerabilities on an Ongoing Basis)                  | `.github/workflows/security.yml`                                          |
| Non-blocking CodeQL analysis for JavaScript and TypeScript                                                                                                     | NIST SSDF PW.7                                                                             | `.github/workflows/codeql.yml`                                            |
| OpenSSF Scorecard publication on a weekly schedule and pushes to public `main`                                                                                 | OpenSSF Scorecard checks                                                                   | `.github/workflows/scorecard.yml`                                         |
| CodeRabbit review instructions for infrastructure, API, and web changes                                                                                        | NIST SSDF PW.7                                                                             | `.coderabbit.yaml`                                                        |

Dependency Review and CodeQL run on public repositories. For a private repository with the corresponding GitHub features enabled, set `ENABLE_PRIVATE_DEPENDENCY_REVIEW` and `ENABLE_PRIVATE_CODEQL` to `true` in Actions variables as applicable. Verify that Dependency Review sees a known transitive `bun.lock` change before requiring that check. Bun audit runs in both repository modes. Scorecard publishes only after the repository is public.

Dependabot version updates have a seven-day cooldown. Bun uses the project's three-day minimum release age. The Semgrep rule that checks for seven days is suppressed on that one setting.

## Case brain API access

The case brain (`backend/case-brain`) accepts nothing on `/api/*` without a credential, and every check fails closed:
a token that is unset or shorter than 32 characters makes the routes it guards answer 503. Tokens are compared with
`hmac.compare_digest`. Code: `backend/case-brain/src/case_brain/interfaces/http/auth.py`.

| Routes                                                                                     | Credential                                                                   |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| every other `/api/*` route (operator API: cases, events, graph, guardrails, reset, speech) | `Authorization: Bearer $BRAIN_API_TOKEN`; GET and HEAD also take a cookie    |
| `/api/channels/{channel}/answer`, `/event`, `/messages`                                    | the provider's webhook signature (Vonage JWT, Twilio HMAC, self-hosted HMAC) |
| `/api/channels/{channel}/ws`                                                               | a single-use stream grant in the handshake                                   |
| `/api/intake`, `/api/intake/{case_id}`, `/api/channels/sparekey/session`                   | `SPAREKEY_BRAIN_TOKEN`, server to server from the SpareKey API               |
| `/api/channels/sparekey/invite`, `/api/calls/outbound`, `/api/callbacks/{id}/now`          | `Authorization: Bearer $VOICE_ADMIN_TOKEN`                                   |

The HTML pages (`/`, `/guest`, `/voice`, `/tickets`, `/hausmeister`, `/trace`) carry no data. They ask for the
operator token once per tab and keep it in `sessionStorage`. `fetch` sends it as a bearer header. EventSource, images
and audio cannot send headers, so the page also sets the `brain_api_token` cookie (`Path=/api`, `SameSite=Strict`).
The brain honours that cookie for GET and HEAD only, so a cross-site form or image cannot change state with it. The
token never goes into a query string, because uvicorn's access log records query strings.

`make env` generates `BRAIN_API_TOKEN` and sets `VOICE_ADMIN_TOKEN` to the same value when it is empty, so one token
opens the dashboard. A request carries one bearer token, so the three voice admin routes check `VOICE_ADMIN_TOKEN`
in place of the operator token. Give it its own value only when the caller sends it itself; the dashboard then cannot
invite, dial or ring a call-back.

The web app's Hausmeister view reaches the brain under `/brain`. Locally the Vite dev proxy adds the operator token on
the server side (`frontend/web/vite.config.ts`). On the GCP VM, Caddy forwards exactly the five calls that
`frontend/web/src/hausmeister/api.ts` makes:

| Method | Path                                                 |
| ------ | ---------------------------------------------------- |
| GET    | `/brain/api/hausmeister` (roster)                    |
| GET    | `/brain/api/hausmeister/statuses`                    |
| GET    | `/brain/api/hausmeister/tickets` (with a query)      |
| GET    | `/brain/api/hausmeister/tickets/hmt-<10 hex>`        |
| POST   | `/brain/api/hausmeister/tickets/hmt-<10 hex>/status` |

Caddy sets the `Authorization` header from `BRAIN_API_TOKEN` in its environment (`/etc/caddy/brain.env`), replacing
any header the client sent. It answers 503 while the token is unset and 404 for everything else under `/brain`. That
includes the other ticket writes (create, update, reassign, remove, archive), `POST …/alternatives` (a paid web
search) and `/brain/api/stream`: the stream carries every case's events, so the hosted Hausmeister view has no live
updates until a stream scoped to Hausmeister events exists. When the web app calls a new brain route, add it to the
`@hausmeister` matcher in `deploy/gcp-vm/host/Caddyfile`.

Caddy's token proves the proxy, not the user: anyone who reaches the VM can read the roster and tickets and change a
ticket's status, limited only by Cloud Armor's throttle. Before a case brain is hosted behind this route, put IAP or
a session check in front of it.

`tests/test_api_auth.py` covers the attacks: no token (503), a short token (503), a wrong token or missing `Bearer`
scheme (401), the cookie on a POST (401), signed Vonage and self-hosted webhooks without the operator token (204), a
forged Vonage signature (403), and voice admin routes with the admin token unset (503) or with the operator token in
its place (401). One test sends every `/api` route in the OpenAPI schema without a token and expects 503 unless the
route is in a named exempt set, so a new route is gated by default. On 2026-11-29 that test was seen to fail: with
the Hausmeister router temporarily included without the dependency, it reported
`GET /api/hausmeister answered 500 without BRAIN_API_TOKEN` (the handler ran and failed for lack of state). The router was restored and all 8 tests passed.

The Caddy route was checked on 2026-11-29 with `caddy:2` in Docker and a stub upstream. With the token unset,
`/brain/api/hausmeister/tickets` answered 503. With it set, the five calls above reached the stub as
`/api/hausmeister…` (query kept) with Caddy's bearer token in place of the client's. These answered 404: ticket
create, update, reassign, remove, archive and alternatives; `GET …/status` and `POST …/statuses` (wrong method); an
upper-case or trailing-slash ticket id; an encoded `/` or `..` in the ticket id; `/brain/api/stream`,
`/brain/api/reset`, `/brain` and `/brain/api/hausmeisterX`. Caddy cleans `..` and `//` segments before matching, so
`/brain/api/hausmeister/x/../tickets` reached the stub as `/api/hausmeister/tickets`, an allowed path. `/` still
reached the app.

## Deploy checklist

Check these before a URL is shared. They come from the security review of `stage` on 2026-11-29.

Ingress:

- [ ] The internet reaches only Caddy, through the load balancer and Cloud Armor. Nothing forwards `/brain/*`
      wholesale; only the five Hausmeister calls are forwarded (`deploy/gcp-vm/host/Caddyfile`).
- [ ] A tunnel for phone channels exposes only `/api/channels/{vonage,twilio}/{answer,event,ws}` (and `selfhosted`
      if used), never `/`, `/guest`, `/voice`, `/tickets`, `/hausmeister` or the rest of `/api/*`.
- [ ] MCP (8101, 8102), Neo4j (7474, 7687) and Phoenix (6006) stay on loopback or the compose network.
- [ ] sparekey-api is loopback-only (the laptop demo) or runs with the production settings below.

Case brain environment:

- [ ] `BRAIN_API_TOKEN` and `VOICE_ADMIN_TOKEN` are 32 or more random characters, from Secret Manager or an ignored
      `.env`. On the VM, Caddy's copy lives in `/etc/caddy/brain.env` (root, mode 0600).
- [ ] `VOICE_BROWSER_ENABLED=0` whenever the brain can be reached from outside.
- [ ] `VOICE_ALLOW_UNSIGNED` is unset or 0. `VONAGE_SIGNATURE_SECRET` or `TWILIO_AUTH_TOKEN` is set for every channel
      that is on.
- [ ] `SPAREKEY_BRAIN_TOKEN` is 32 or more characters and the same in both `.env` files (`make env` does this).
- [ ] `CORS_ORIGINS` lists exact origins, no wildcard.
- [ ] `VOICE_DIAL_GUESTS` is unset (outbound calls go to the demo number only).

sparekey-api, if it can be reached from outside:

- [ ] `NODE_ENV=production`, `SPAREKEY_OFFICE_EMAIL`, `SPAREKEY_SETUP_TOKEN` (32 or more characters),
      `PUSH_PUBLIC_KEY`, `PUSH_PRIVATE_KEY`, `GRADIUM_API_KEY` and an https `ORIGIN` are set. The office account is
      created through `/setup` before the URL is shared.
- [ ] `HOST=127.0.0.1` behind a local proxy.

backend/api: `AUTH_ORIGIN` is the https origin, the database is set up through Cloud SQL as in
`deploy/gcp-vm/README.md`, and only `VITE_PUBLIC_*` values reach the bundle.

Smoke checks:

- [ ] `curl -s -o /dev/null -w '%{http_code}' -X POST https://<host>/brain/api/reset` returns 404.
- [ ] `curl -s -o /dev/null -w '%{http_code}' https://<host>/brain/api/stream` returns 404.
- [ ] On the brain itself, `POST /api/reset` and `POST /api/calls/outbound` without a bearer token return 401
      (503 means the token is not set).
- [ ] `curl https://<host>/api/auth/email/start` (sparekey-api) returns 503.

## Gate evidence

Local negative checks run on 2026-11-28 using temporary directories. The directories were deleted after the runs. The synthetic key was committed only to a temporary Git repository.

| Gate                      | Command                                                                                                                                                    | Exit code | Result                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------- |
| Gitleaks 8.30.1           | `gitleaks git --redact --config .gitleaks.toml "$fixture"` (repository config, random synthetic AWS-style key committed to a temporary Git repository)     | 1         | Detected one leak (`aws-access-token`); temporary repository deleted.            |
| Semgrep 1.187.0           | `SEMGREP_SEND_METRICS=off semgrep scan --error --config p/owasp-top-ten --config p/typescript --config p/secrets "$fixture"`                               | 1         | Flagged a TypeScript options object that disabled TLS certificate verification.  |
| Trivy 0.76.2              | `trivy fs --scanners vuln,secret,misconfig --severity HIGH,CRITICAL --exit-code 1 "$fixture"`                                                              | 1         | Reported high-severity check DS-0002 for a Dockerfile ending with the root user. |
| Bun 1.4.5                 | `bun install --ignore-scripts --lockfile-only && bun audit --audit-level=high`                                                                             | 1         | Reported two high-severity advisories for the fixture lockfile's Lodash version. |
| Oxlint 1.95.0 + anti-slop | `bun run lint` with a temporary `frontend/packages/shared/src/slop-fixture.ts` (`(x as string) as unknown as number`, `unknown` parameter)                 | 1         | Six anti-slop diagnostics; fixture deleted afterwards.                           |
| Oxfmt                     | `bun run fmt:check` with a temporary badly formatted `frontend/packages/shared/src/fmt-fixture.ts`                                                         | 1         | Reported the unformatted file; fixture deleted.                                  |
| TypeScript                | `bun run check` with a temporary `frontend/packages/shared/src/type-fixture.ts` assigning a string to `number`                                             | 1         | Reported one type error; fixture deleted.                                        |
| Bun test                  | `bun test` with a temporary failing `frontend/packages/shared/src/fail-fixture.test.ts`                                                                    | 1         | One failing test; fixture deleted.                                               |
| Lint under Bun            | `bun run lint` with a non-Node `PATH` and the anti-slop fixture (after `[run] bun = true`)                                                                 | 1         | The TypeScript plugin loaded under Bun and reported the violations.              |
| Oxlint redact imports     | `bun run --cwd frontend/web lint` with a temporary `frontend/web/src/planted-violation.tsx` importing `ComboBox` from `react-aria-components` (2026-11-29) | 1         | One `no-restricted-imports` error naming the hooks rule; fixture deleted.        |

The Compose Trivy check scans `deploy/dev/compose.yaml` as YAML with
`deploy/dev/local-services.rego`. On 2026-11-28, a temporary copy with PostgreSQL
published on `0.0.0.0` and Mailpit using `:latest` exited 1 and reported two high-severity
`SPAREKEY-COMPOSE-001` findings. The fixture was deleted and the actual file passed.

The landing-page Playwright suite (`frontend/web/e2e/landing.pw.ts`) also counts `securitypolicyviolation` events,
because a violation the page catches, such as zod's `new Function` probe, logs no "Content Security Policy" console
text. On 2026-11-29, a temporary `frontend/web/src/zod-config.ts` that skipped `z.config({ jitless: true })` made the
split-view test fail with `CSP violation: script-src`. The file was restored and the test passed.

The [web gate evidence](../frontend/web/docs/gates.md) records the negative controls for bundle budgets (JavaScript and CSS), environment variable exposure, CSP enforcement and axe checks. It also records how React Aria's injected styles meet the CSP.

The CSP allows one inline stylesheet by hash: React Aria's iOS scroll lock, `* { overscroll-behavior: contain }` inside `@layer`. `style-src-elem 'self' 'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='` permits only that exact text, and `style-src-attr 'none'` keeps `style` attributes blocked. `'unsafe-inline'` stays absent. Two Playwright tests guard it, and both were seen to fail on 2026-11-28 (Chromium, Playwright 1.65.1, Caddyfile restored after each run):

| Temporary Caddyfile change                           | Test                                                           | Result                                                                                                                  |
| ---------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| First hash character changed from `g` to `h`         | `iOS WebKit › the dialog scroll lock applies its hashed style` | Exited 1. `overscroll-behavior` stayed `auto` instead of `contain`, and the fixture saw one `style-src-elem` violation. |
| `style-src-attr 'none'` changed to `'unsafe-inline'` | `CSP blocks inline style attributes`                           | Exited 1. The probe's `style` attribute applied `rgb(255, 0, 0)`.                                                       |

If a React Aria upgrade changes the injected text, the hash stops matching and the iOS test fails. Recompute the hash from the new text before merging the upgrade.

## Map tiles and the CSP

The zoom explorer (`/proto/explore`) draws a MapLibre map with OpenFreeMap tiles. The owner approved loosening the
CSP for the map if it needed that. It does not: the Caddyfile policy is unchanged, and `style-src-attr` stays `'none'`.

| What MapLibre needs    | What would have widened the CSP             | What the explorer does instead                                                                                             |
| ---------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| A web worker           | `worker-src blob:` for the inlined worker   | `setWorkerUrl` with the same-origin `maplibre-gl-worker.mjs`. A same-origin URL starts as `new Worker(url)`, with no blob. |
| Style, tiles, glyphs   | `connect-src https://tiles.openfreemap.org` | `transformRequest` rewrites every OpenFreeMap URL to `/api/map/`, so `connect-src 'self'` holds.                           |
| Control icons          | `img-src data:`                             | No built-in controls. The page draws its own zoom buttons and attribution.                                                 |
| Marker and canvas size | `style-src-attr 'unsafe-inline'`            | Not needed: MapLibre sets these through the CSSOM, which the policy allows.                                                |

`GET /api/map/*` (`backend/api/src/map-proxy.ts`) is the only route that fetches from outside. It accepts one host,
`tiles.openfreemap.org`, and only what the positron style loads:

- the style and the TileJSON
- vector tiles at zoom 0–14 and shaded-relief PNGs at zoom 0–6, with x and y below 2^z. Out of range, OpenFreeMap
  answers 200 with an empty body.
- vector tiles only under the timestamp that the current TileJSON names. An invented timestamp still returns a full
  tile upstream, so every invented one would be a forced miss.
- glyphs for the three Noto Sans stacks the style uses, in 256-code-point blocks
- the sprite

A raw `%2F` is refused before decoding. The path is then percent-decoded once and matched by zod against anchored
patterns. Anything else is a 404 with `no-store`, and the upstream is never called. The proxy also:

- times out after 8 s, including a body that stalls; that is a 502 with `no-store`
- rejects redirects, any status but 200, and content types outside the resource's list (for example `text/html`)
- reads at most 2 MB of a body and stops there
- shares one upstream fetch among parallel misses for the same path
- spends a global budget of 120 upstream fetches, regaining 30 per second. Past it the answer is a 503 with `no-store`.
- caches at most 64 MB in memory, oldest entries first. Each entry counts its body, its key and 256 bytes of
  overhead, so empty tiles cannot grow the cache without bound.
- sets its own `Content-Type` and `Cache-Control`, and passes no upstream header on

It rewrites no response body, so no `Host` or forwarded header can steer a URL. `backend/api/src/map-proxy.test.ts`
covers the allowlist, the ranges, the timestamp, the cache, the shared misses, the budget and the failure paths with
an injected `fetch`. `auth.test.ts` checks the route through `createApp`: 200 with `public, max-age=86400` behind the
global `no-store` middleware. On 2026-11-29, with the route line deleted from `app.ts`, that test exited 1 (404
instead of 200); with the line restored, all 37 tests passed.

`frontend/web/e2e/explore.pw.ts` serves the built app under the Caddyfile CSP with this proxy in front of the real
OpenFreeMap. It fails on any of these:

- a `securitypolicyviolation` event
- a console error or a "Content Security Policy" message from the page or from MapLibre's workers
- a page error

On 2026-11-29 (Chromium, Playwright 1.65.1) the gate was seen to fail. The page proxied the style but let the
TileJSON, glyphs and sprites go straight to `tiles.openfreemap.org`. The 1280x720 explorer test then exited 1 with
`connect-src` reports ("Connecting to 'https://tiles.openfreemap.org/backup_planet' violates ... default-src 'self'")
and MapLibre `AJAXError`s. With the rewrite restored, the test passed.

## Aikido findings

| Finding | Severity | Affected component | Status | Evidence |
| ------- | -------- | ------------------ | ------ | -------- |

On 2026-11-28, a temporary local Hono middleware returned HTTP 503 before the authentication routes. All 10 PostgreSQL HTTP integration tests failed. Removing the middleware restored all 10 tests, including session rotation, single-use recovery, concurrent verification, factor replacement, quotas, cancellation and Origin enforcement. The middleware was removed before commit.

## Gitleaks exceptions

| Fingerprint                                                                                                                   | Why it is not a secret                                                                                                                                               | Review                                                                                      | Removal                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `1feb88f…:tests/native-workers.test.js:generic-api-key:12` (branch `poppy-agent`)                                             | Android signing-certificate hash (`android:apk-key-hash:…`). It identifies the app's signing key and is public by design (Digital Asset Links). It grants no access. | Value inspected masked on 2026-11-29; the author was asked to replace it with a fake value. | Delete the `.gitleaksignore` line when that commit is no longer reachable from any ref. |
| `4b6a8ab…:backend/sparekey-api/tests/native-workers.test.js:generic-api-key:12` (branch `feat/sparekey-suite-3d-hausmeister`) | Same line as above, moved into `backend/sparekey-api`: the identical public Android signing-certificate hash.                                                        | Line content compared against the reviewed finding (identical) on 2026-11-29.               | Delete the line when that commit is no longer reachable from any ref.                   |

Only exact fingerprints go into `.gitleaksignore`. No path, rule or regex allowlists.

## Lockfile for dependency scanners

`bun.lock` is the source of truth. Aikido does not read it, so `yarn.lock` (v1) is generated from it with
`bun run lockfile:yarn` and committed. The `Bun audit` job regenerates it and fails when it differs, so the two
never drift. Never edit `yarn.lock` by hand and never install with yarn or npm.
