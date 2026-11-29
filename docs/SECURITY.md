# SpareKey security

## Threat model

Extend this STRIDE table as application and infrastructure trust boundaries land.

| STRIDE category        | Asset or trust boundary                  | Threat scenario                                                                              | Mitigation and verification                                                                                                                                                     |
| ---------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spoofing               | Staff login, guest step-up, GitHub CI    | Stolen password or forged guest identity; compromised GitHub Action tag                      | Staff TOTP 2FA (`backend/api/src/staff.ts`), single-use Vonage guest step-up bound to booked phone (`backend/api/src/verify.ts`, `step-up.test.ts`), full-SHA pinned actions.   |
| Tampering              | Browser DOM/scripts, DB guest passes     | XSS or inline script/style injection; replaying or racing a guest pass claim                 | Strict Caddyfile CSP with Playwright `securitypolicyviolation` tests (`deploy/gcp-vm/host/Caddyfile`, `landing.pw.ts`, `explore.pw.ts`); atomic guest pass claim (PR #76).      |
| Repudiation            | Staff actions and key-box releases       | Unattributed or unlogged sensitive operations                                                | Wide-event structured JSON logging per request/action with actor/case IDs (`backend/api/src/app.ts`), verified in `step-up.test.ts`.                                            |
| Information disclosure | Secrets, logs, key-box codes, map proxy  | Leaked credentials in git or logs; SSRF via `/api/map/*` to internal metadata or hosts       | Gitleaks full-history scan (`.github/workflows/security.yml`), Secret Manager (`deploy/gcp-vm/data.tf`), PII-free wide events (`step-up.test.ts`), strict `/api/map/*` allowlist (`map-proxy.ts`, `map-proxy.test.ts`). |
| Denial of service      | Edge proxy, map tile proxy, auth routes  | Oversized request bodies, unbounded upstream tile fetches, or brute-force step-up requests   | Cloud Armor (`deploy/gcp-vm/edge.tf`), Caddy 8 MB body cap and timeouts (`Caddyfile`), `/api/map/*` 2 MB body cap, 8 s timeout, 120-fetch token bucket and 64 MB cache (`map-proxy.ts`), auth quotas (`auth.test.ts`). |
| Elevation of privilege | GCE host, app container, `case-brain` API | Container escape or root execution; unauthenticated access to internal `case-brain` routes  | Shielded VM + OS Login 2FA (`deploy/gcp-vm/hosts.tf`), non-root `--read-only` `--cap-drop ALL` container (`host/app.sh.tftpl`); fail-closed `case-brain` token pending in PR #78. |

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

Full scanner baseline and Aikido challenge report live in [AIKIDO.md](./AIKIDO.md). Live Aikido dashboard export is pending; local baseline on `origin/stage` (`11f84e1`, 2026-11-29) is recorded below.

| Finding | Severity | Affected component | Status | Evidence |
| --- | --- | --- | --- | --- |
| `esbuild` dev-server CORS advisory (`GHSA-67mh-4wv8-2f99`) | Moderate | Root workspace dev dependencies (`drizzle-kit`, `vite`, `@tanstack/router-plugin`) | Open (dev-only) | `bun audit` on `11f84e1` (2026-11-29); 0 high/critical. |
| `minimatch` globparts amplification (`GHSA-g3hv-75wg-m249`) | Moderate | Root workspace dev/lint dependencies (`shadcn`, `react-doctor`) | Open (dev-only) | `bun audit` on `11f84e1` (2026-11-29); 0 high/critical. |
| `uv-missing-dependency-cooldown` | Low / info | `backend/case-brain` (`uv` config) | Open | `semgrep scan` on `11f84e1` (2026-11-29). |
| `java.android.security.exported_activity` | Medium | Android manifest | Open | `semgrep scan` on `11f84e1` (2026-11-29). |
| Public Android signing-certificate hash (`generic-api-key`) | False positive | `tests/native-workers.test.js`, `backend/sparekey-api/tests/native-workers.test.js` | Ignored by exact fingerprint | `.gitleaksignore` (PR #65); `gitleaks git --log-opts=--all --redact .` exits 0. |
| Live Aikido dashboard scan | Pending | Full repository (`yarn.lock` generated via PR #71) | Pending export | Placeholder in `docs/AIKIDO.md#aikido-dashboard-scan`. |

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
