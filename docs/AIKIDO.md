# Aikido Security Report — SpareKey

Evidence-based security report for the Aikido "Most Secure Build" side challenge.

- Repository: `Sy-D/berlin-big-hack` (public)
- Branch / commit audited: `origin/stage` at `11f84e121ff7905d989ae699e49990949ca0c226`
- Scan date: `2026-11-29`

## Automated scanner baseline

All commands below were run locally against a clean checkout of `origin/stage` (`11f84e1`) on `2026-11-29`.

| Scanner | Version | Command | Exit | Result |
| --- | --- | --- | --- | --- |
| Gitleaks | 8.30.1 | `gitleaks git --log-opts=--all --redact .` | 0 | 448 commits scanned (~37.42 MB); 0 leaks found. Two public Android signing-certificate hash fingerprints are ignored by exact fingerprint in `.gitleaksignore` (see below). |
| Semgrep | 1.187.0 | `semgrep scan --config p/owasp-top-ten --config p/typescript --config p/javascript --config p/python --config p/secrets` | 0 | 423 rules across 572 tracked files; 2 findings total (0 in TS/JS/Python/secrets app code). Breakdown by rule below. |
| Trivy (gate) | 0.76.2 | `trivy fs --scanners vuln,secret,misconfig --severity HIGH,CRITICAL .` | 0 | 0 HIGH/CRITICAL vulnerabilities, 0 secrets, 0 misconfigurations. |
| Trivy (all severities) | 0.76.2 | `trivy fs --scanners vuln,secret,misconfig .` | 0 | 2 vulnerabilities (2 MEDIUM), 0 secrets, 14 misconfigurations (9 MEDIUM, 5 LOW). |
| Bun audit (root) | 1.4.4 | `bun audit` | 1 | 2 moderate vulnerabilities (`esbuild` GHSA-67mh-4wv8-2f99, `minimatch` GHSA-g3hv-75wg-m249), both in dev/build/lint dependencies. 0 high/critical (`bun audit --audit-level=high` exits 0). |
| Bun audit (`backend/sparekey-api`) | 1.4.4 | `cd backend/sparekey-api && bun audit` | 0 | 0 vulnerabilities across 101 packages (evaluated from `package-lock.json`). |
| pip-audit (`backend/case-brain`) | via `uvx` | `cd backend/case-brain && uv export --frozen --no-hashes --no-emit-project \| uvx pip-audit -r /dev/stdin --disable-pip --no-deps` | 0 | 0 known vulnerabilities. |

### Gitleaks exceptions

`.gitleaksignore` contains exactly two commit-pinned fingerprints and no path, rule, or regex allowlists:

- `1feb88f7815ba48d509c6c1e0882840ba28ae64d:tests/native-workers.test.js:generic-api-key:12`
- `4b6a8ab562fb0545d996df3f78b43dcf16f7d92b:backend/sparekey-api/tests/native-workers.test.js:generic-api-key:12`

Both point to the same Android signing-certificate hash (`android:apk-key-hash:...`), which is public by design (Digital Asset Links) and grants no access. Both entries are scheduled for removal once those commits are no longer reachable from any ref. See `docs/SECURITY.md` for the review record.

### Semgrep findings by rule

| Count | Rule ID | Notes |
| --- | --- | --- |
| 1 | `package_managers.uv.uv-missing-dependency-cooldown.uv-missing-dependency-cooldown` | `backend/case-brain` uv config does not set a release-age cooldown. |
| 1 | `java.android.security.exported_activity.exported_activity` | Android manifest exported activity flag. |

## Security controls

| Control | Implementation | Evidence / file reference |
| --- | --- | --- |
| Strict Content Security Policy | `default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; style-src-elem 'self' 'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='; style-src-attr 'none'`. No `'unsafe-inline'`, no `'unsafe-eval'`. Tested in Playwright for `securitypolicyviolation` events and console errors, including negative controls. | `deploy/gcp-vm/host/Caddyfile`, `frontend/web/e2e/landing.pw.ts`, `frontend/web/e2e/explore.pw.ts`, `docs/SECURITY.md` |
| Edge WAF and reverse proxy | Cloud Armor security policy attached to the backend service; Caddy terminates internal HTTP on loopback with HSTS, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, 8 MB body limit, explicit method allowlist, and `trusted_proxies` restricted to GCP load balancer CIDRs. | `deploy/gcp-vm/edge.tf`, `deploy/gcp-vm/host/Caddyfile` |
| Hardened GCE host and container | Shielded VM (`shielded_instance_config`), OS Login with 2FA enforced (`enable-oslogin`, `enable-oslogin-2fa`), Docker container run as non-root (`--user 65532:65532`), `--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges`, loopback-only port publish (`127.0.0.1:18080:8080`). | `deploy/gcp-vm/hosts.tf`, `deploy/gcp-vm/host/app.sh.tftpl` |
| Secret management | Runtime and database secrets stored in Google Secret Manager with per-secret IAM bindings; no secrets committed to git. | `deploy/gcp-vm/data.tf`, `deploy/gcp-vm/lab-sql.tf` |
| Staff 2FA | TOTP via Better Auth with single-use step-up enforcement and session invalidation on factor replacement; Vonage Verify provider wired for SMS/WhatsApp verification. In local demo mode, a mocked 6-digit code from env (`DEMO_TOTP_CODE`, localhost-only) / mocked WhatsApp code from env is accepted so live demos work without external telecom delivery. | `backend/api/src/staff.ts`, `backend/api/src/verify.ts`, `backend/api/src/index.ts`, `backend/api/src/step-up.test.ts` |
| Guest step-up | Guest verification endpoints (`/guest/step-up`, `/guest/step-up/start`, `/guest/step-up/cancel`) bind step-up proofs to the reservation's booked phone and accept each proof once. | `backend/api/src/app.ts`, `backend/api/src/step-up.test.ts`, `backend/api/src/cases.test.ts` |
| Fail-closed brain API token | PR #78 adds a fail-closed token check on `case-brain` and a Hausmeister-only Caddy route. **Status: open, not yet merged into `stage`.** | PR #78 (open) |
| `sparekey-api` production default and atomic guest pass | PR #76 (**merged**) makes production mode the default, enforces atomic single-use guest pass claims in the database adapter, and uses `POST` for credential forms. | `backend/sparekey-api/server/auth.js`, `backend/sparekey-api/server/database-adapter.js`, `backend/sparekey-api/tests/auth-production.test.js`, `frontend/sparekey-web/sparekey-staff.js` |
| Map proxy SSRF hardening | `GET /api/map/*` restricts upstream fetches to `tiles.openfreemap.org`, rejects raw `%2F`, validates paths with anchored zod schemas, enforces tile zoom/coordinate bounds and current TileJSON timestamp, blocks redirects, caps body size at 2 MB and timeout at 8 s, rate-limits upstream misses, and bounds memory cache to 64 MB. | `backend/api/src/map-proxy.ts`, `backend/api/src/map-proxy.test.ts` |
| Wide-event logging without PII | Structured wide events per request/action; tests assert that sensitive values such as key-box codes are omitted from logs. Policy bans logging IPs, phones, emails, OTPs, tokens, bodies, transcripts, and query strings. | `backend/api/src/app.ts`, `backend/api/src/step-up.test.ts`, `AGENTS.md` |
| Lockfiles for scanners | `bun.lock` is the source of truth; `yarn.lock` (v1) is generated from it via `bun run lockfile:yarn` so Aikido can parse workspace dependencies, and CI fails if the two drift (PR #71 merged). | `bun.lock`, `yarn.lock`, `.github/workflows/security.yml` |
| Pinned GitHub Actions | All workflow actions are pinned to full commit SHAs with read-only default `permissions`. | `.github/workflows/ci.yml`, `.github/workflows/security.yml`, `.github/workflows/codeql.yml`, `.github/workflows/scorecard.yml` |
| Repository gates | Format (`bun run fmt:check`), lint (`bun run lint`, Oxlint + anti-slop), types (`bun run check`), tests (`bun test`), dependency audit (`bun run audit`), Gitleaks, Semgrep, and Trivy. Each gate has documented negative-control evidence in `docs/SECURITY.md`. | `AGENTS.md`, `docs/SECURITY.md` |

## Council audit history

An internal security council audited `stage` using two independent reviewers (GPT-6.2 Astra and Gemini 4 Neon) with findings ruled on by an independent judge (Opus 5.5).

### Fixes landed and pending

| PR | Status | Summary |
| --- | --- | --- |
| #65 | Merged | Ignore verified public Android signing-hash false positive in `.gitleaksignore` by exact fingerprint. |
| #71 | Merged | Generate `yarn.lock` from `bun.lock` for Aikido dependency scanning with CI drift check. |
| #76 | Merged | `sparekey-api` production mode by default, atomic guest pass claim, `POST` credential forms. |
| #83 | Merged | Merge `main` into `stage` bringing in `#65` and `#68`. |
| #78 | Open | Fail-closed `case-brain` API token and Hausmeister-only Caddy route. |

### Dimension scores (Before -> Now)

Scores below reflect only verified evidence on `origin/stage` (`11f84e1`).

| Dimension | Before | Now | Evidence |
| --- | --- | --- | --- |
| Authorization (AuthZ) | 2/10 | 6/10 | PR #76 fixed `sparekey-api` default-prod auth and atomic guest pass claims; `backend/api` enforces staff 2FA and guest step-up. Held back from higher score until PR #78 merges to close unauthenticated `case-brain` routes. |
| Secret hygiene | 7/10 | 9/10 | Gitleaks 0 leaks across 448 commits (2 verified public Android hash fingerprints in `.gitleaksignore` via #65); Secret Manager used in `deploy/gcp-vm/`. |
| Supply chain & CI | 8/10 | 9/10 | Full-SHA pinned actions, `yarn.lock` drift-checked for Aikido (#71), 0 HIGH/CRITICAL vulns in Trivy, `bun audit --audit-level=high`, `sparekey-api`, and `pip-audit`. |
| Edge & browser hardening | 9/10 | 9/10 | Strict Caddyfile CSP (no `'unsafe-inline'`), Playwright CSP tests with negative controls, Cloud Armor, Shielded VM, non-root read-only container, SSRF-hardened `/api/map/*`. |

## Known gaps

1. **Open `case-brain` routes until PR #78 merges:** `backend/case-brain` does not yet enforce a fail-closed API token on `origin/stage`. PR #78 implements this and restricts the Caddy route, and is awaiting merge.
2. **Lint debt in Poppy code:** `backend/sparekey-api` and `frontend/sparekey-web` are not yet covered by the workspace Oxlint + anti-slop gate.
3. **Demo-only mocked second factor:** Local demo runs accept a mocked 6-digit code from env (`DEMO_TOTP_CODE` on localhost in `backend/api/src/staff.ts` / mocked WhatsApp code from env) instead of requiring live Vonage Verify delivery. Production deployments must omit this variable.
4. **No live Aikido dashboard export yet:** Local scanners (Gitleaks, Semgrep, Trivy, `bun audit`, `pip-audit`) are recorded above, but the Aikido cloud dashboard export has not yet been pasted into this report.
5. **Minor scanner findings:** 2 moderate dev-dependency advisories in root `bun audit` (`esbuild`, `minimatch`), 2 Semgrep findings (`uv-missing-dependency-cooldown`, Android `exported_activity`), and 14 medium/low Trivy misconfigurations.

## Aikido dashboard scan

_Pending owner paste: export the live Aikido Security dashboard summary (repository scan date, critical/high/medium/low counts, and any triaged items) and paste it here._
