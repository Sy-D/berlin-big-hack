# Judge ruling: PR #31 (head 4f1da16)

Judge: opus-5.5, read-only. Evidence comes from a temporary worktree at 4f1da16, removed afterwards. Build and budget passed. Playwright probes ran on Chromium and WebKit (webkit-2388) on port 4199. WCAG contrast was computed from the OKLCH tokens (sRGB, alpha blended over white).

## CSP decision: option (a)

Measured with the current header in both engines: the iOS-emulated dialog raised one `style-src-elem` violation, and its `overscroll-behavior` stayed `auto`. The hash is `sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg=`. I recomputed it from the `.trim()`med text in `react-aria@3.53.1` `usePreventScroll.mjs:107`, and it matches.

I tested both forms. `style-src-elem 'self' 'sha256-…'; style-src-attr 'none'` and `style-src 'self' 'sha256-…'` gave the same results in both engines: 0 violations, `contain` applied, `setAttribute("style")` still blocked, and a foreign `<style>` still rejected.

Security reasoning:
- The hash allows one exact byte string. An attacker who can inject HTML can only add this same rule, `overscroll-behavior: contain`. That rule cannot be used for selector-based exfiltration, it loads no remote content, and it does not affect scripts. `'unsafe-inline'` stays absent, and attributes stay blocked.
- A nonce would need per-response generation in Caddy (React Aria reads `<meta property="csp-nonce">`), and that does not fit the static deploy. A nonce is also weaker than a hash if a page is cached.
- Option (b) has a security cost. A violation that is always present forces the zero-violation fixture to skip or tolerate iOS. A tolerated violation hides the next, real one. Option (b) also loses the scroll-chaining guard on the guest phone page (#6). React Aria notes that from iOS 26 on, the rule must exist before touchstart, so the touchmove fallback does not cover it.
- Use the split form: it states the intent and locks attributes against later edits. Safari before 15.4 falls back to `default-src` (status quo). `scripts/serve.ts` reads the Caddyfile, so the test servers follow automatically.

## Findings

| # | Source | Finding | Ruling | Reason / measurement | Minimal fix | Sev |
|---|---|---|---|---|---|---|
| 1 | Astra, Neon | iOS scroll-lock `<style>` blocked by CSP | **Agree** | Reproduced in both engines (above) | Option (a), split form. Add Astra's iOS dialog test to `scaffold.pw.ts` (it inherits the violation listener and asserts `contain`). Add a `base("CSP blocks inline style attributes")` probe. Watch both tests fail once (alter one byte of the hash), and record that in `docs/SECURITY.md`. Update `docs/gates.md` | Blocker |
| 2 | Astra | 200-char unbroken note widens dialog | **Agree** | Measured 2,827 px dialog and status inside a 358 px modal on a 390 px viewport, both engines. Guest messages and technician notes are untrusted input, and they will appear in dialogs | `wrap-anywhere` on `data-slot=dialog-content` (fixes every future dialog, not only this preview). Add an e2e assertion that the status box right edge stays inside the modal | Should |
| 3 | Neon | Coarse-pointer 44 px rule misses targets | **Partial** | Measured: "Browse units" is 108×36 and the close button is 27×42 (oblong). Both pass WCAG 2.5.8 (24 px), so this breaks the project's own 44 px rule, not AA. The DismissButton at 1×44 is visually hidden and harmless | Delete the global `button, input` rule. Add `pointer-coarse:min-h-11` to the `buttonVariants` base and to Input. Add `pointer-coarse:min-w-11` to the `icon*` sizes. This also covers router links that use `buttonVariants` | Should |
| 4a | Neon | Destructive variant contrast | **Agree** | 3.99:1 on `/10`, 3.31:1 on hover `/20` (fails 4.5). The variant is unused today, but hazard and cancel actions will use it | Darken light `--destructive` (L≈0.50 gives 4.95 on `/10`), then re-measure hover | Should |
| 4b | Neon | `muted-foreground` fails | **Disagree** | 4.73 on white and 4.53 on DialogFooter `muted/50` (both pass). 4.34 on solid `muted` occurs on no surface today: ghost hover switches to `foreground` | Optional: L 0.556→0.52 (5.05 on `muted`) for margin before chips and badges | Nit |
| 4c | Neon | `--input` / `--border` 1.26:1 | **Partial** | The Input background is transparent, so its border is the only boundary, and 1.26 fails SC 1.4.11. `--border` draws dividers and outline buttons that are identified by their text, so it is exempt | `--input` → `oklch(0.64 0 0)` (3.36). Keep `--border` | Should |
| 4d | Neon | Focus ring 1.54 / 2.59 | **Agree** | `ring-ring/50` gives 1.54. At 50 % alpha no grey reaches 3:1 (L 0.45 gives 2.32) | Drop `/50` in `buttonVariants`, Input and the base `outline-ring/50`. `--ring` → `oklch(0.556 0 0)` (4.73) | Should |
| 4e | Neon | `.dark` primary link 1.97:1 | **Disagree** | Measured 1.96, but nothing ever applies `.dark` (no class toggle, no `prefers-color-scheme`) | None now. Fix it when dark mode ships | Nit |
| 5a | Neon | `cn@0.5.2` runtime ≈12 kB; headroom 8.3 kB | **Partial** | Measured engine 7.9 kB + tables 4.4 kB Brotli. Route JS is 41,706/50,000. The `cn/vite` saving is unmeasured (it compiles tables, but the engine stays). `cn/lite` drops conflict merging that the className overrides rely on | Not in this PR. In the first screen PR, try `cn/vite` or lazy-load the dialog (Astra), and record the budget before and after. Reject `cn/lite` | Later |
| 5b | Neon | `button.tsx` re-exports `buttonVariants` | **Agree** | Nothing imports it from there. The re-export risks pulling React Aria into the shell and triggers the react-doctor warning | Remove it from the export list | Nit |
| 5c | Neon | Import `cn` via `@/lib/utils` | **Disagree** | Either convention works; a later switch is a find-and-replace | None | — |
| 6a | Neon | Dialog `...props` lands on overlay | **Partial** | The type is `ModalOverlayProps`, so `role` and `aria-label` cannot be passed at all (they do not reach the backdrop). TOTP step-up and confirmation dialogs need `role="alertdialog"` | Pick `role` and `aria-label` from the props and pass them to `DialogPrimitive` | Should (low) |
| 6b | Neon | Close × overlaps long titles | **Agree** | The × covers 8–36 px from the right, and the title ends at 16 px from the right: a 20 px overlap at 390 px | `pr-6` on `DialogHeader` | Should (low) |
| 6c | Neon | Animations ignore reduced motion | **Partial** | 100 ms fade plus 5 % zoom. SC 2.3.3 is AAA | `motion-reduce:animate-none` on the overlay and the content | Nit |
| 7 | Neon | Only `:disabled` is styled | **Partial** | `LinkButton isDisabled` and `Button isPending` set `data-disabled`/`data-pending` and `aria-disabled`, with no visual state. Pending submits (OTP, ticket) are coming | Add `data-disabled:pointer-events-none data-disabled:opacity-50 data-pending:opacity-70` to the base | Nit |
| 8 | Neon | Placeholder `ring-1`, wordmark link, CSS deps in `dependencies` | **Disagree** | Taste on a placeholder; private app, so dependency classification has no effect | None | — |
| 9 | Neon | Add success/warning/info tokens, wider shell | **Partial** | The board needs them; unused tokens get no contrast check or test | Add in the board PR, contrast measured | Later |
| 10 | Neon | 1 failing `auth.test.ts` | **Disagree** | Local Postgres; Astra ran 193/193 with an isolated database | None | — |

## Ordered fix checklist

1. [x] Caddyfile: append `style-src-elem 'self' 'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='; style-src-attr 'none'`.
2. [x] `scaffold.pw.ts`: add the iOS dialog test (asserts `contain` and no violation) and the inline-style-attribute probe. Watch both fail once with a changed hash. Record this in `docs/SECURITY.md`. Update the React Aria section of `docs/gates.md` with the decision and "re-check on React Aria upgrade".
3. [x] `dialog.tsx`: add `wrap-anywhere` on the content and `pr-6` on `DialogHeader`, and pass `role` and `aria-label` through to `DialogPrimitive`. Add an e2e test that the 200-"W" status stays inside the modal.
4. [x] Tokens: `--input` 0.64, `--ring` 0.556, and darken `--destructive`. Remove `/50` from the ring and outline utilities. Re-measure (target ≥3:1 for non-text, ≥4.5:1 for text, hover included).
5. [x] Touch targets: use `pointer-coarse:min-h-11` in `buttonVariants` and Input, `min-w-11` on the icon sizes, and delete the global rule. Assert ≥44 px for the CTA and the close button in a `hasTouch` context.
6. [x] Nits: remove the `buttonVariants` re-export, style the disabled and pending states, add `motion-reduce:animate-none`, and optionally set `muted-foreground` to 0.52.
7. [x] Rerun the gates under both renderers: fmt, lint, check, test, budget, Playwright.

Deferred to the screen PRs: `cn/vite` or a lazy dialog chunk measured against the budget, the semantic status tokens, the wider shell container, and the `.dark` palette.

## Implementation (2026-11-28, opus-5.5 sub-agent, head ad9c4a9)

Commits on `feat/shadcn-aria` after merging origin/main (f7c95c9):
- Steps 1–2: ab010bc. Caddyfile split form; iOS dialog test and style-attribute probe; both seen to fail (hash byte; `style-src-attr 'unsafe-inline'`). SECURITY.md and gates.md updated.
- Step 3: b046d02. `wrap-anywhere`, `pr-6`, role/aria-label passthrough, long-note e2e. `motion-reduce` also landed here (scoped to data-entering/data-exiting; a bare `motion-reduce:animate-none` lost on specificity), because the step-5 touch test runs with reduced motion.
- Step 4: b496a35. `--input` 0.64, `--ring` 0.556, `--destructive` oklch(0.47 0.2 27.325) (L 0.50/C 0.245 left the hover at 4.09), /50 removed, destructive focus ring /20 removed.
- Step 5: 43294cb. pointer-coarse sizes; global rule deleted; `pointer-coarse:pr-10` on DialogHeader (44 px × overlapped titles by 12 px with pr-6 alone).
- Step 6: 9433251. Re-export removed, data-disabled/data-pending styles, muted-foreground 0.52.
- Step 7: all gates green locally under both renderers; WebKit 12/13 (CLS test needs `layout-shift`, absent in WebKit).
- Second merge of origin/main (#35, Docker Compose) as ad9c4a9: conflicts in `bun.lock` (main's lock, regenerated with `bun install`) and `docs/SECURITY.md` (kept the Compose paragraph and the CSP section). Gates re-run green on ad9c4a9; PR comment posted with commit mapping, contrast and budgets.
- Re-check regression (017_review31_recheck_astra.md): 9be85da caps the dialog at `max-h-[calc(100dvh-2rem)]` with `overflow-y-auto overscroll-contain`; new 667×320 touch test failed before (modal y = −39) and passes after. Gates green on both renderers (14/14), WebKit 13/14 (CLS only). PR comment posted.
