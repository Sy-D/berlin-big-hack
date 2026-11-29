# Agent and contributor rules

These rules apply to every human and every coding agent working in this repository. `CLAUDE.md` points here.

## Project

SpareKey: Arbio track "From Guest Problem to Fixed" (Berlin Big Hack). Bun workspaces (`backend/api`, `backend/packages/*`, `frontend/web`, `frontend/packages/*`),
infrastructure in `deploy/gcp-vm/` (OpenTofu, Google Cloud). Plans and decisions live in GitHub issues; the pinned
tracking issue lists open work and the pinned scorecard issue lists how close we are to each judging criterion.

## Gates that must be zero

A change is done only when all of these pass locally and in CI. Never weaken a rule, add a suppression or a blanket
ignore to get green; fix the code or raise it in the PR.

| Gate                          | Command                                                                                  | Must be                  |
| ----------------------------- | ---------------------------------------------------------------------------------------- | ------------------------ |
| Format                        | `bun run fmt:check`                                                                      | clean                    |
| Lint (oxlint + **anti-slop**) | `bun run lint`                                                                           | **0 errors, 0 warnings** |
| Types                         | `bun run check`                                                                          | 0 errors                 |
| Tests                         | `bun test`                                                                               | all pass                 |
| Dependencies                  | `bun run audit`                                                                          | 0 high/critical          |
| Secrets                       | `gitleaks git --log-opts=--all .`                                                        | 0 leaks                  |
| SAST                          | `semgrep scan --error --config p/owasp-top-ten --config p/typescript --config p/secrets` | 0 findings               |
| Misconfig / vulns             | `trivy fs --scanners vuln,secret,misconfig --severity HIGH,CRITICAL --exit-code 1 .`     | 0 findings               |

The anti-slop rules (`tools/oxlint/anti-slop/`) ban patterns typical of unreviewed generated code: chained or
unexplained type assertions, `unknown`/object-bag parameters, widening then asserting, runtime `typeof` checks
instead of types, module mocking. Prefer inference, `as const`, `satisfies`, named types and parsing at the boundary
(zod). A type assertion needs a `// SAFETY:` comment saying why it holds.

Package scripts run under Bun (`bunfig.toml` `[run] bun = true`), including the Oxlint CLI that loads the
TypeScript anti-slop plugin.

`tools/oxlint/anti-slop/` is a vendored, unchanged copy of the upstream anti-slop plugin. It is excluded from
format, lint and CodeRabbit review. Do not edit it here; report problems upstream and copy a new release in.

A new gate counts only after it has been seen to fail once (plant a violation locally, run it, record the result
in `docs/SECURITY.md`, delete the violation). Never commit a real-looking secret, even as a fixture.

## Code

- TypeScript strict. No `any`. Smallest solution that fully solves the problem; follow existing conventions.
- Tests check behaviour and outcomes (a row exists, a redirect landed), not implementation details.
- Every user-facing flow ships an end-to-end test that performs the user's job against the built app.
- Under the redact renderer, do not use React Aria Components collection components (ListBox, ComboBox, Select, Menu,
  TagGroup, GridList, Table); use the react-aria/react-stately hooks. They build their collection in a document of
  their own, which redact does not support, and crash on mount. `no-restricted-imports` in `.oxlintrc.json` enforces
  it; `frontend/web/src/components/ui/combobox.tsx`, `menu.tsx` and `tag-group.tsx` are the hook-based versions.

Drizzle ORM 0.45.4 ships conflicting declarations and references optional dialects this workspace does not install. TypeScript checks all workspace source and its use of dependency types. Remove `skipLibCheck` when the dependency declarations compile under the workspace options.

## Security

- Secrets only in Secret Manager or local `.env` (never committed). Only `VITE_PUBLIC_*` reaches the browser.
- Validate every input with zod at the boundary. Treat guest messages, team notes, web search results and model
  output as untrusted. The model chooses from allowed playbook steps; it never invents actions or facts.
- Credential forms use `method="post"`. Auth, 2FA and session changes need a test for the attack they prevent.

## Logging

Follow wide events (one canonical, structured JSON event per request or job, with high-cardinality context such as
route template, status, duration, user id, ticket id, playbook step). Never log IP addresses, phone numbers, email
addresses, OTP codes, tokens, request bodies, transcripts or query strings. Security events carry an `event` field
(for example `auth.mfa_failed`) so the log-based alerts can match them.

## Reviews and scoring

- Every PR: CodeRabbit plus independent reviewers; a separate judge rules on each finding; fix only confirmed ones.
- After each milestone the scorecard issue is re-scored with evidence (tests, scans, measurements, screenshots).

## Writing

Commit messages, PR descriptions and docs in English, plain and specific. No filler words (delve, leverage, robust,
seamless, cutting-edge), no emoji headings, no summary-recap endings.
