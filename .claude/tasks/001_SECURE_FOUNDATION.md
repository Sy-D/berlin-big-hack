# 001 Secure foundation: stack, security baseline, auth + Vonage 2FA backend, sponsor integrations

Status: **REVISED after council (gemini-4-neon high, gpt-6.2-astra). Waiting for user approval. No implementation yet.**

> **2026-11-28 superseded parts (user decisions + research 004):** hosting is **Google Cloud + OpenTofu with full host
> hardening** (see GitHub issue #2, not Fly.io / managed hosting). Auth is **better-auth, TOTP primary**, staff SMS/WhatsApp
> via Vonage Messages, guest step-up via Vonage Verify v2 (issue #3). D2 ok (public after CI gates), D3 ok (HIBP),
> D4 = TOTP + optional SMS/WhatsApp. Track product scope: issues #1, #4, #6. Round-1 product cuts (no public signup,
> no phone replacement flow) apply. Rewrite this file as `005_IMPLEMENTATION_PLAN.md` after user go.
Date: 2026-11-28. Session: `context_session_6c66e3dd-2218-4584-ba66-fb3559f930fa.md`.
Council reports: `001_council_neon.md`, `001_council_astra.md`. Reconciliation: section "Council changes" at the end.

## Goal

Set up the new hackathon repo (`berlin-big-hack`, will be a **public** GitHub repo) so that:

1. The stack from the brief runs: Vite 8.3.8 + Rolldown, React 19.3.1, React Compiler 1.0.0, TanStack Router/Query,
   StyleX, TanStack Redact 0.3.1 as default renderer with a React DOM switch, Bun canary, strict TS 7.0.2.
   All pins verified to exist (Astra, npm registry); Bun canary must be pinned as `1.4.5-canary.20261127.1`.
2. The security lessons from the tendigo repo (plans 014, 029, 030, 034, `docs/security-audit-2026-11.md`) apply
   from the first public commit. Only app/CI-level lessons; host hardening (SSH, auditd, cloud-init, Caddy,
   pg_hba) does not apply with managed hosting.
3. Side challenges are prepared: Aikido (Most Secure Build), Vonage 2FA (backend now, UI later), Gemini (core path),
   Tavily, Gradium voice, ClickHouse. CodeRabbit reviews every PR.

## Out of scope (MVP)

- Host hardening, signed images / SLSA, SIEM, EDR.
- TOTP / passkeys. WhatsApp and Silent Auth channels (need Meta verification / break on Wi-Fi demos).
- 2FA UI and product UI beyond a smoke route. Real product features for Gemini/Tavily/Gradium/ClickHouse.
- OpenSSF Scorecard **badge** (scores low on a new repo); the workflow runs on schedule only.

## Architecture

```
apps/web         Vite SPA (stack from brief). envPrefix = VITE_PUBLIC_.
apps/api         Bun + Hono. Serves /api/* and the built SPA from one origin. All secrets here.
packages/db      Drizzle schema + migrations (Neon Postgres).
packages/shared  zod request/response contracts.
Dockerfile       multi-stage, prod deps only, non-root USER bun, base image by digest, .dockerignore.
```

- **Hosting**: one Bun container (D1), one origin, one header layer. API serves the SPA static files.
- **Postgres = Neon** + Drizzle. Roles `app` (DML only) and `migrator` (DDL). `sslmode=verify-full`.
- **ClickHouse**: append-only `security_events` (+ later analytics). Write path is an `AuditSink` interface owned
  by W3; W4 implements the ClickHouse sink. Fail-open with a bounded queue: ClickHouse down never blocks login.

## Security baseline

| Control | Source | Implementation |
|---|---|---|
| CI least privilege | 3.68-7 | `permissions: contents: read`; jobs opt in |
| Actions + tools pinned | 3.64-16 | full-SHA `uses:`, downloaded tool binaries pinned by version + checksum; Dependabot (bun + actions, weekly, grouped) |
| Blocking scanners | 3.68-6/34/39 | gitleaks (full history, `fetch-depth: 0`), Semgrep `--error` (owasp-top-ten, typescript, secrets), Trivy fs `--scanners vuln,secret,misconfig --exit-code 1 --severity HIGH,CRITICAL` (covers the Dockerfile), `bun audit --audit-level=high` |
| CodeQL | public repo | runs on PRs + main; **non-blocking** at first (Neon: slow); made required with a severity threshold once green (Astra) |
| Dependency review | public repo | `dependency-review-action` on PRs **only if R1 proves GitHub's dependency graph parses `bun.lock`** (test PR with a transitive change); `bun audit` stays the whole-lock gate either way |
| Gates proven to fire | verification SOP | each gate is made to fail once with a **temporary** fixture on a throwaway branch / local run (never a real-looking secret committed to public history); result recorded in the security doc. Pinned Bun binary: high fails, moderate passes |
| Supply-chain delay | audit #19 | `minimumReleaseAge` 3 days, with the exact brief pins excluded if they are newer (R1 checks ages); `--frozen-lockfile` |
| GitHub settings | 3.68-14/21/30/31 | branch protection on `main` (PR, CI green, CodeRabbit), no force push, secret scanning + push protection, private vulnerability reporting, collaborator 2FA. Required contexts set only after they were seen on a real PR. **User action** (admin), I prepare `gh api` commands |
| No secrets in bundle | 3.61-17 | `envPrefix: 'VITE_PUBLIC_'`; test references a synthetic `VITE_PRIVATE_CANARY` and asserts it is absent from `dist/` |
| Security headers | 3.06-4/11/14/56/57 | CSP `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' <gradium wss>; frame-ancestors 'none'; base-uri 'none'; form-action 'self'` (no inline scripts; Vite module scripts need no hashes — Neon), HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy: microphone=(self)`, COOP. `Cache-Control: no-store` on `/api/*`. Same headers on error responses |
| Request limits | 3.03-19, 3.59-7/8 | Hono `bodyLimit` (16 KB auth), method allowlist → 405, server timeouts |
| Client IP | audit #7, council | only the platform edge header (`Fly-Client-IP` or the trusted hop), never leftmost `X-Forwarded-For`; IPv4-mapped IPv6 normalised; IPv6 bucket /64, IPv4 /32 for limits |
| Outbound calls | audit #8/#9/#13 | `AbortSignal.timeout`, response size cap, no cross-origin redirects, pinned origin |
| Error leakage | 3.03-16 | generic JSON error + request id |
| Privacy-safe logs | audit #5, 911.34-3 | wide events: route template, status, duration, user id. No IP, phone, email, OTP, query string |
| LLM safety | council | Tavily content in `<untrusted_search_result>` blocks separate from `systemInstruction`; zod output; only `https:` URLs that came from Tavily results; no raw HTML, no external Markdown images (`img-src 'self'`); `maxOutputTokens` + per-user limits |
| Docs | Neon cut | **one** `docs/SECURITY.md`: threat model (STRIDE), control → OWASP ASVS 5.0 L2 / Top 10 2025 / NIST 800-63B-4 → file, gate evidence, Aikido findings table. Plus root `SECURITY.md` (disclosure) |
| DAST | Neon | Aikido DAST (or ZAP baseline) against the deployed URL, findings logged |

## Auth + Vonage 2FA backend (B)

Own auth (no Clerk: its built-in 2FA would hide the Vonage part).

- **B1 Accounts**: email lowercased + trimmed; Argon2id via `Bun.password`; min 15 chars (NIST 800-63B-4 for a
  password that may be the only factor before enrolment), max 128; HIBP k-anonymity with `Add-Padding`, 2 s
  timeout, fail-open + log (D3). Unknown email → verify a dummy Argon2id hash at the same cost (timing). Bounded
  concurrent hashing (semaphore). Signup rate limit; identical responses for "exists" and "created" paths.
  Email ownership is **not** verified in this MVP → recorded as known gap; email is not a recovery channel.
- **B2 Sessions**: server-side rows, 256-bit token, SHA-256 stored. Cookie `__Host-sid; HttpOnly; Secure;
  SameSite=Strict; Path=/`, no Domain. Tests run on `http://localhost` (Secure cookies allowed there).
  States:
  - `enroll_required` — password ok, account has **no** factor. Allowed: enrol routes only.
  - `mfa_pending` — password ok, account has a factor. Allowed: 2FA start/check, recovery. **Never** enrol.
  - `full` — records `factor_method` + `factor_verified_at`.
  Token rotated on every state change; the old token is invalid immediately. Idle 30 min, absolute 12 h.
  `last_seen_at` written at most every 60 s.
  CSRF: on every mutation (incl. login, logout) require `Origin === APP_ORIGIN`; absent/`null` Origin rejected;
  JSON content type on routes with a body.
- **B3 Challenges** (`mfa_challenges`): `user_id, session_id, purpose (enrol|login|step_up|replace_old|replace_new),
  target_phone (canonical E.164), vonage_request_id, attempts, status, expires_at`. A check succeeds only for the
  calling session and purpose. Consume atomically:
  `UPDATE … SET status='used' WHERE id=$1 AND session_id=$2 AND status='pending' AND attempts<3 AND expires_at>now() RETURNING *`,
  then rotate the session in the same transaction.
- **B4 Vonage Verify v2** (facts from Astra, link in report): JWT auth with application id + private key; mint a
  short-lived JWT (60 s, unique `jti`) per call. One server-chosen workflow: SMS → voice (D4); the client never
  passes a channel. 3 code attempts per request (Vonage limit) — local cap also 3. Provider termination is final.
  Cancel only after 30 s and before the second workflow step; if cancel fails, keep the active request.
  Vonage rejects concurrent verifications per number → one active challenge per phone. Ambiguous start timeout →
  no new send until reconciled or expired. Status callbacks (if used) are authenticated, deduplicated and never
  promote a session.
- **B5 Enrolment + replacement**: initial enrolment only in `enroll_required` (or with no factor), pending phone
  bound to the challenge, installed with a conditional update (`WHERE phone IS NULL`). Replacing a phone needs
  `full` + step-up ≤ 5 min with the **old** factor (`replace_old`), then verify the new one (`replace_new`), then
  revoke all other sessions and regenerate recovery codes. Masked phone in responses (`+49•••••89`).
- **B6 SMS spend controls** (Postgres, survive restarts): quota reserved atomically **before** each Vonage call;
  limits per account, per canonical phone (HMAC), per IP bucket, and a **global daily cap** (env, e.g. 100).
  `libphonenumber-js/max`: mobile numbers only, country allowlist (DE + demo countries). Vonage account fraud
  controls / destination permissions enabled (user action in the dashboard).
- **B7 Recovery codes**: 10 codes, ≥ 80 bit, 16-char base32, stored as `HMAC-SHA256(pepper, code)` (O(1)
  lookup, no Argon2 CPU burn). `POST /api/2fa/recover` in `mfa_pending`, throttled, atomic single use
  (`… WHERE used_at IS NULL RETURNING id`). Returned once with `no-store`. A recovery-only session cannot replace
  the phone without a fresh factor.
- **B8 Password change**: needs `full` + step-up; revokes other sessions.
- **B9 Events**: every auth event → `AuditSink` (ClickHouse) + wide log. IP stored only as HMAC of the /24 (v4) or
  /64 (v6) with a **daily-rotating** key; TTL 30 days (tendigo 30-day IP rule). No phone, no email.
- **B10 Testability**: `VerifyProvider` interface; in-memory fake that mirrors Vonage outcomes (3 attempts,
  30 s cancel rule, concurrent-number rejection, timeout). One manual live run, recorded without identifiers.
- **B11 Tests** (outcome-based, against the **built container** with freshly migrated Postgres):
  - Happy path: signup → enrol → confirm → logout → login → `mfa_pending` gets 401 on `/api/me` → check → 200.
  - Attacks: `mfa_pending` calls enrol → 403; replay of old cookie after rotation → 401; two parallel checks →
    exactly one wins; code from session A used in session B → fail; check after expiry / after logout → fail;
    3 wrong codes → challenge dead; recovery code reuse and parallel redemption → one wins; non-allowlisted or
    landline number → 422; global SMS cap reached → 429 and no provider call; spoofed `X-Forwarded-For` does not
    change the bucket; IPv4-mapped IPv6 == IPv4; limits survive a restart; missing/foreign Origin → 403;
    413 / 405 / CSP + `no-store` headers present on errors.

## Integrations (C) — setup only

Typed env (zod, fail fast), client in `apps/api/src/integrations/<name>.ts`, timeout + size cap, fake for tests.
`/api/health/integrations`: admin allowlist only, 60 s cache, non-billable probes.

- **C1 Gemini** (`@google/genai`, model id verified at build time): structured-output helper, LLM safety rules
  above. Later core feature gets its own acceptance test.
- **C2 Tavily** (`@tavily/core`): search helper, output only as untrusted data to Gemini.
- **C3 Gradium**: token minting / WS upgrade only for `full` sessions; per-user rate limit; Origin check on
  upgrade; max 2 sockets per user, 64 KB frames, 10 min TTL; exact `wss://` host in `connect-src`.
  R1 confirms whether Gradium has ephemeral client tokens; else proxy the WebSocket through the API.
- **C4 ClickHouse** (`@clickhouse/client`): least-privilege insert-only user, typed `JSONEachRow`,
  `security_events` MergeTree with TTL, implements `AuditSink`.

## Frontend scaffold (W2)

- Plugin order exactly as the brief: TanStack Router (autoCodeSplitting) → StyleX (`runtimeInjection: false`) →
  `react()` → Babel `reactCompilerPreset()` → `redact()`. Build switch `RENDERER=redact|react-dom`.
- Loader + shared `QueryClient` + one `queryOptions` per resource; `defaultPreload: 'intent'`, 50 ms, staleTime 0.
- Budgets (Brotli, from the Vite manifest): 150 kB cold-entry JS, 50 kB route JS, 20 kB first-view CSS. Kept
  (brief requires them), but simple; if Redact or the budget script stalls > 2 h, report and fall back to React DOM.
- Scripts: `bun ci`, `bun lint` (oxlint + anti-slop), `bun fmt --check`, `bun check`, `bun test`, `bun run build`.
  React Doctor pinned. Playwright against the **production container**: cold entry and deep link, warm navigation,
  lazy route, both renderers, 0 console errors, 0 CSP violations, 0 4xx/5xx, visible content + computed styles.

## Sequence and models

```
R1 research ─► T1 root skeleton + lockfile (main thread) ─► W1 slim CI ─► public repo + CodeRabbit + Aikido
   ─► W3a contracts, DB schema, AuditSink, Dockerfile, headers ─► parallel: W2 web | W3b auth/2FA | W4 integrations
```

| # | Paths | Implementer | Review |
|---|---|---|---|
| R1 | report only | gpt-6.2-sol read-only | — |
| W1 | `.github/`, root configs, `bunfig.toml`, `.coderabbit.yaml`, `SECURITY.md`, `docs/SECURITY.md` | gpt-6.2-sol | CodeRabbit + Aikido |
| W3a/W3b | `apps/api/` (not `integrations/`), `packages/db`, `packages/shared`, `Dockerfile`, `.dockerignore` | gpt-6.2-astra | full pipeline: CodeRabbit + Astra + Neon → fresh opus-5.5 judge |
| W2 | `apps/web/` | gpt-6.2-sol | CodeRabbit + Aikido + opus-5.5 taste check |
| W4 | `apps/api/src/integrations/` | gpt-6.2-sol | CodeRabbit + Aikido |

Only T1 touches root `package.json` / `bun.lock`. Later workstreams that need a dependency add it in their own
package; lockfile conflicts are resolved by the main thread at merge (rerun `bun install`).

**R1 checks**: (1) Aikido SCA and GitHub dependency graph parse `bun.lock` (else: CycloneDX SBOM for Aikido);
(2) publish dates of brief pins vs `minimumReleaseAge`; (3) Vonage Verify v2 details (workflow, fraud controls,
callbacks); (4) Gradium ephemeral tokens; (5) Aikido CI/DAST options; (6) Fly vs Railway edge IP header.

## Tasks

- [x] 0. Council review (gemini-4-neon high, gpt-6.2-astra) and revision
- [ ] 0b. User approval + D1–D4
- [ ] 1. R1 research report
- [ ] 2. T1 root skeleton, `.gitignore`, `.env.example`, LICENSE, SECURITY.md, lockfile
- [ ] 3. W1 slim CI + gate proofs
- [ ] 4. Public repo, branch protection, secret scanning; user connects CodeRabbit + Aikido (**needs user OK**)
- [ ] 5. W3a skeleton, Dockerfile, headers, AuditSink, DB schema
- [ ] 6. Parallel W2 / W3b / W4
- [ ] 7. Deploy, Aikido DAST, fix and log findings
- [ ] 8. Docs, README, CHANGELOG, CLAUDE.md, context file

## Decisions for the user

- **D1 Hosting**: Fly.io single Bun container in `fra` (recommended by me and both reviewers; WebSocket proxy for
  Gradium, one edge IP header) vs Vercel.
- **D2 Public repo**: right after W1 (both reviewers), so every feature PR gets CodeRabbit + Aikido.
- **D3 HIBP check**: yes.
- **D4 2FA channels**: SMS → voice fallback only.

## Council changes (reconciliation)

Accepted from both: state split `enroll_required` / `mfa_pending`; bound + atomically consumed challenges;
durable SMS quotas + global cap; trusted edge IP; Dockerfile + headers owned by W3; repo public after W1;
`Origin` pinning incl. logout; revoke sessions on factor/password change.
Accepted from Astra: Vonage facts (3 attempts, cancel window, one verification per number), scanner exit flags,
test against the built container, `VITE_PUBLIC_` + canary test, full Bun canary pin, NIST 15-char minimum.
Accepted from Neon: HMAC recovery codes, `no-store`, LLM output rules, Gradium socket limits, daily-rotating IP
HMAC + 30-day TTL, admin-only integration health, one security doc, Scorecard badge cut, server-chosen channel,
`script-src 'self'` without hashes.
Partly accepted: Neon "cut planted-violation drills" vs Astra/SOP "prove each gate" → keep the proofs, but with
temporary fixtures, never committed. Neon "drop CodeQL" vs Astra "require with threshold" → run non-blocking,
require once green.
