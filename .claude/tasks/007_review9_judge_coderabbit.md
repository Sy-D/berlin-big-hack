# PR #9 judge ruling: CodeRabbit findings

Judge: Opus 5.5, read-only. Commit `e6a7a1a` (`origin/chore/skeleton-ci`), temporary worktree. The evidence comes from fixtures run with the repo scripts, from the CI log of run 46153531978 and from `ossf/scorecard-action` at the pinned SHA. All fixtures were deleted afterwards.

## Repo-owned files

| id | Ruling | Evidence | Minimal fix | Sev |
|---|---|---|---|---|
| 4727400154 package.json runtime | **agree** | `bun run lint` follows the `#!/usr/bin/env node` shebang of `oxlint`. With a fake `node` first on PATH, the fake ran and the lint exited 42. With type stripping off (`NODE_OPTIONS=--no-experimental-strip-types`), loading the plugin failed with exit 1. So the gate fails closed. CI has no setup-node step, so it depends on the image's unpinned default Node. That Node can strip types, which I inferred from the green Lint job. | In `bunfig.toml`, add `[run]` with `bun = true`. Verified with the fake node on PATH: the fake was never called. The lint fixture gave 5 anti-slop diagnostics, and the clean tree exited 0. `fmt:check`, `check` (clean 0, planted type error 1), `test` and `audit` all still work. | should |
| 4727370889 scorecard.yml | **agree** | `action.yaml` marks both inputs required, but the runner only warns about that. The actual failure is `options/options.go` `Validate()`: an empty `ResultsFile` returns `errResultsPathEmpty`. The problem is latent, because the job is skipped while the repo is private. | Add `results_file: results.sarif` and `results_format: sarif`. | should |
| 4727400147 negative checks | **agree** | AGENTS.md: "A new gate counts only after it has been seen to fail once". I planted a format violation, `const n: number = "x"` and `expect(1).toBe(2)`. `fmt:check`, `check` and `test` each exited 1. | Re-run these and add three rows to the evidence table. | should |
| 4727400149 Gitleaks row | **agree** | CI uses `--config .gitleaks.toml` (`useDefault = true`). The row cites an unrecorded fixture config. With the repo config, a random `AKIA…` key in a temp repo gave "leaks found: 1". | Re-run with `.gitleaks.toml` and fix the row. | nit |
| 4727370895 SECURITY.md contact | **partial** | It is true that private reporting is not available on a private repo. But only collaborators can see the repo now, and nobody should invent an email address. | Add one sentence: "While the repository is private, contact the maintainers through their GitHub profiles." | nit |
| 4727400141 .oxfmtrc ignore | **partial** | The fact is right: the directory is outside the format gate. The remedy is wrong. Under `printWidth: 100`, oxfmt would rewrite **13 of the 22** vendored files. That breaks the byte-identical copy (`diff -rq` against the skill's `assets/anti-slop` is clean). | Keep the ignore. Write the vendored exception into AGENTS.md. | nit |

## Vendored plugin: policy

**Decision:** exclude the directory from CodeRabbit with `reviews.path_filters: ["!tools/oxlint/anti-slop/**"]`, report the bugs upstream and leave the copy unchanged. Local fixes would break the copy that other repos share. None of the findings can hang CI without limit: the crash fails closed, and the job's `timeout-minutes: 10` caps the exponential case. No current code hits either one. If real code here hits 4727400187, patch it upstream and re-vendor.

| id | Ruling | Evidence | Sev (upstream) |
|---|---|---|---|
| 4727400187 substitution recursion | **agree, crash** | `type Pass<T>=T; type Wrapped<T>=Pass<Readonly<T>>; const x: Wrapped<Record<string,number>> = {x:1}` gives `RangeError: Maximum call stack size exceeded` and lint exit 1 on valid code. | should |
| 4727400160 no-object-parameters exponential | **agree** | `A_i = A_{i-1} \| A_{i-1}`: n=20 took 0.34 s, n=22 1.18 s and n=24 4.54 s, so the time doubles with each level. With the rule off, n=24 took 0.11 s. The input is unusual. | should |
| 4727400159 Bun `mock.module` | **agree** | `mock.module(...)` from `bun:test` gives no diagnostic. Bun is the only test runner here, so AGENTS.md's ban on module mocking is not enforced. Watch for it in review until upstream fixes it. | should |

The other 14 vendored comments are all **nit (upstream)**:

- **Agree, reproduced:** 4727400155 (`require-safety-comment` still fires), 4727400156 (`unicorn/no-useless-spread` fires on the sample), 4727400158, 4727400171, 4727400174, 4727400178 (the suggested patch looks right), 4727400189 and 4727400197 (contrived case).
- **Agree, reproduced, but not a problem in this repo:** 4727400164 and 4727400169. `eslint(no-shadow)` and `no-unknown-type-aliases` already block the code that triggers them.
- **Agree in principle, not reproduced:** 4727400183 and 4727400191 (both need an `unknown` alias, which is banned here) and 4727400185 (plausible).
- **Disagree locally:** 4727400195. The directory is excluded from lint, and the repo rule covers repo code only.

## Ordered fix checklist

- [ ] 1. In `bunfig.toml`, add `[run]` with `bun = true` (4727400154). Add one line to AGENTS.md saying that scripts run under Bun.
- [ ] 2. In `scorecard.yml`, add `results_file: results.sarif` and `results_format: sarif` (4727370889).
- [ ] 3. In `.coderabbit.yaml`, add `reviews.path_filters: ["!tools/oxlint/anti-slop/**"]`. In AGENTS.md, name `tools/oxlint/anti-slop/` as vendored, unchanged and excluded from fmt, lint and review, and say that changes go upstream (4727400141, vendored policy).
- [ ] 4. In `docs/SECURITY.md`, re-run Gitleaks with `.gitleaks.toml` (4727400149). Add the format, typecheck and test negative-check rows (4727400147).
- [ ] 5. In `SECURITY.md`, add the contact sentence for private mode (4727370895).
- [ ] 6. Open an upstream anti-slop issue: 4727400187, 4727400160 and 4727400159 first, then the nits. Reply "vendored; reported upstream" on each vendored thread and resolve it.
