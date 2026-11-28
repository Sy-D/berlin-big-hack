# PR #21 auth review

| Severity | Location | Problem and failure scenario | Smallest fix |
| --- | --- | --- | --- |
| Blocker | `packages/db/package.json:12`, `.github/workflows/ci.yml:41` | Required typecheck fails. I reproduced 72 errors per consuming workspace, all in Drizzle 0.45.4 declarations. | Use a corrected compatible pin with the issue owner's agreement, or apply a reviewed upstream declaration fix. Keep the type gate intact. |
| Blocker | `apps/api/src/staff.ts:160`, `apps/api/src/auth.test.ts:228` | TOTP consumption is session-local. The same authenticator output can elevate multiple sessions within its validity window. The replacement test already relies on successive TOTP uses within that window. | Record the accepted time step per authenticator in the same transaction as elevation. Apply the same replay policy to old-factor proofs. [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html#multi-factor-otp-verifiers) |
| Should | `apps/api/src/app.ts:111`, `apps/api/src/staff.ts:141` | Hono calls `auth.api` directly, outside Better Auth's HTTP rate limiter. Repeated password attempts can contend on the account lock and consume scrypt capacity. SMS quotas cover sends only. | Apply a login limit before password hashing, keyed by trusted client bucket and normalized account, or require an equivalent deployed control. [Better Auth rate limiting](https://better-auth.com/docs/concepts/rate-limit) |
| Should | `apps/api/src/app.ts:193`, `apps/api/src/staff.ts:190` | Phone replacement proves TOTP and the new destination, leaving the existing phone unproved. TOTP replacement commits before the new authenticator is confirmed, so a lost response or failed setup can strand staff. | Decide explicitly which existing factor can authorize phone replacement. Stage new TOTP enrollment until proof of possession, then switch factors and revoke sessions. |
| Should | `apps/api/src/verify.ts:127`, `apps/api/src/verify.ts:137` | Provider state and PostgreSQL can diverge. Accepted sends can lose their provider ID if persistence fails. A transient check error counts as a wrong PIN and can exhaust the valid challenge. | Retain conservative spend accounting, distinguish rejected PINs from provider errors, and reconcile ambiguous requests or expose a bounded restart path. |
| Should | `apps/api/package.json:10`, `apps/api/src/auth.test.ts:171` | CI bundles a test entry point with fakes, leaving production startup/config untested. One IP-cap test cannot establish the account, destination, and global caps independently. | Add a shipped-entry smoke test and independent cap assertions covering status and provider calls. |

Reviewed [PR #21](https://github.com/Sy-D/berlin-big-hack/pull/21) at `c81bdb763cdb6fc7b3691e4d30b44402af793005` against #12 and the decisions in #3. **Hold for typecheck and TOTP replay protection.**

## Requirements

| Requirement | Status | Evidence |
| --- | --- | --- |
| Bun/Hono shell, auth-only Drizzle schema and migration | Met | Applied migration on fresh PostgreSQL. |
| Dependency pins and cookie cache | Partly | All requested pins except Hono 4.13.22 vs 4.13.23. PR reports Bun's release cooldown. Cookie cache disabled. |
| Seeded email/password, no public signup, scrypt | Met | Seed stores Better Auth's scrypt hash. Hono exposes no signup. |
| HIBP padding, two-second timeout, fail-open log | Met | Prefix-only request, local suffix check, padding ignored. Timeout configured. Fake lookup covers results and outage. |
| Better Auth TOTP default, backup codes, trusted devices off | Partly | TOTP first, backup single-use, no externally supplied trust flag. TOTP replay gap above. |
| Enrolled SMS/WhatsApp and server-side eligibility/channel | Met | Enrolled channel selected server-side. SDK imports and starts on Bun. Live delivery unverified. |
| Challenge binding, atomic consumption, three attempts, one active number, cancellation | Partly | PostgreSQL serializes local consumption and binds subject, session, purpose, and destination. Active unique index and 30-second cancel floor. Provider failure handling above. |
| Accountless reservation step-up before key-box release | Met | `GuestAccess` stubs token verification and key lookup as requested. Standalone runtime denies guest access until wired. |
| Three states, no password-only factor changes, old factor, revoke sessions | Partly | Pending session guards and revocations present. Phone replacement uses existing TOTP instead of the replaced phone. |
| Host cookie flags and exact mutation Origin | Met | Secure, HttpOnly, Strict, Path=/, host prefix, no Domain. Middleware covers login and logout. |
| Durable spend and trusted-edge IP; allowlisted mobile only | Met | Four caps reserve before sending. Destination HMAC, IPv6 /64, mapped IPv4 normalization. Deployment must overwrite the configured header and isolate origin. |
| Wide security logs without PII | Partly | Canonical route/status/duration/event and no observed PII. Logs omit subject IDs on authenticated requests and classify failed factor changes as generic requests. |
| PostgreSQL CI, SHA-pinned actions, negative evidence | Partly | Existing HTTP tests passed. CI uses a PostgreSQL service. Documented blanket 503 made every test fail, but does not establish each assertion catches its intended regression. |
| Required gates | Missing | Local and CI typecheck red. CodeQL aggregate red and CodeRabbit pending at review time. |

## Verification and CodeQL

Bun 1.4.4 and local PostgreSQL 16.14 passed **13 source tests and 10 bundled HTTP tests**. Existing defensive assertions covered old-cookie 401, pending access/enrollment/replacement 403, parallel Verify and backup redemption with one winner, cross-session staff/guest binding, expiry, three misses, cap 429 with unchanged provider calls, ignored X-Forwarded-For, foreign/landline 422, and missing/foreign Origin 403. I ran the existing suite and used source review for additional security findings. Production bundle started and returned 401 for an unauthenticated session request. Format, lint, audit, Gitleaks, Semgrep and Trivy passed.

**CodeQL alert #1 is a false positive for password storage.** SHA-1 at `password.ts:6` supplies HIBP's range index. Only five hex characters leave the server, and the suffix comparison is local. The stored password uses Better Auth scrypt. Record that rationale on the individual alert and retain the query. [Alert](https://github.com/Sy-D/berlin-big-hack/security/code-scanning/1) · [CodeQL query](https://codeql.github.com/codeql-query-help/javascript/js-insufficient-password-hash/) · [HIBP range protocol](https://haveibeenpwned.com/api/v3#SearchingPwnedPasswordsByRange)

**Score: 6/10**
