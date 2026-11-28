# PR #31 recheck at ad9c4a9

**One regression requires a fix.** In Chromium and WebKit at 667×320 with a coarse pointer, previewing 200 “W” characters places the dialog at y=−39…359 and the preview at y=143…343. The last 23 px of the preview fall below the screen. The fixed modal has no vertical scroll range. At 4f1da16 the same modal fit vertically (y=41…279). At the new head, applying a viewport height cap and vertical scrolling in the browser placed the modal at y=16…304 and provided 110 px of scroll range.

| Judge step | Verdict and evidence at ad9c4a9 |
|---|---|
| 1. Production CSP | Verified. The digest recomputed from the installed React Aria stylesheet matches `infra/gcp-vm/host/Caddyfile:21`. Both Playwright configurations launch `scripts/serve.ts`, which reads that header at line 4 and serves it on responses. The cold-overview test checks the response header. |
| 2. CSP tests and documentation | Verified. In `apps/web/e2e/scaffold.pw.ts:59` and line 167, each negative control failed only its intended test. Changing one hash byte left overscroll at `auto` and triggered the violation fixture. Allowing inline attributes applied the probe’s red color. Approve the separate attribute mutation because the element hash cannot exercise attribute enforcement. Evidence and upgrade instructions appear in `docs/SECURITY.md:57` and `apps/web/docs/gates.md:22`. |
| 3. Dialog | Verified for the ordered portrait case. At 390×844 the status ended at x=358 inside the modal edge at x=374 in both engines. Additional cases fit at 320 px (200 W), 360 px (200 CJK characters) and 375 px (100 emoji). See `scaffold.pw.ts:186`. Role and label reach the dialog primitive at `dialog.tsx:85` by inspection. The new landscape failure is at `dialog.tsx:81`. |
| 4. Contrast | Verified from Chromium canvas pixels using the shipped light tokens in `apps/web/src/base.css:20`. Destructive text measured 6.08:1 normally and 4.98:1 on hover. Approve the adjusted lightness/chroma and the solid destructive focus ring (7.37:1). Input boundary measured 3.36:1, standard ring 4.74:1 and muted text 5.04:1 on solid muted. |
| 5. Touch | Verified. At 390 px both engines measured Browse units at 108×44, Close at 44×44 and the input at 326×44. Approve coarse-pointer header padding in `dialog.tsx:108`. The title-clearance assertion at `scaffold.pw.ts:234` passed. |
| 6. Component details | Verified. `button.tsx:53` drops the re-export. `button-variants.ts:5` styles disabled and pending states. Approve placing the motion change in the dialog commit and matching entering/exiting specificity. The reduced-motion test at `scaffold.pw.ts:201` passed in both engines. |
| 7. Gates and budgets | Verified locally. Format, lint, types, audit, Gitleaks, Semgrep and Trivy passed. Isolated PostgreSQL yielded 213/213 Bun tests. Both renderers passed environment, build, budget and 13/13 Chromium tests. All five targeted WebKit tests passed. Unit detail cold/route JS measured 104,302/41,835 Brotli bytes on redact and 140,543/40,823 on react-dom. React-dom has 9,457 cold bytes left. CSS was 6,408 bytes on every route. |

GitHub reported 14 successful checks, CodeRabbit pending and zero unresolved review threads at inspection.

**Score 9/10. Ready to merge: no.**

**Remaining required changes**

1. Cap the modal height and enable vertical scrolling at `dialog.tsx:81`. I verified `max-height: calc(100dvh - 2rem)` with `overflow-y: auto` in both engines.
2. Extend the long-note e2e test with a 667×320 touch viewport. Verify the user can read the end of the preview and reach Close.
