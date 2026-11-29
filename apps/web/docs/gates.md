# Web scaffold gate evidence

The original negative controls ran locally with Bun 1.4.5. The follow-up verification ran with Bun 1.4.4. Temporary changes were removed after each run.

| Gate                  | Temporary change                                                                                                      | Result                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bundle budget         | Imported a 160,000-byte deterministic random payload, encoded as base64, into the split units list.                   | `bun run budget` exited 1. The list used 225,661 cold JS bytes and 164,108 route JS bytes after Brotli, exceeding 150,000 and 50,000.                |
| CSS budget            | Imported a 127,500-byte stylesheet of 2,500 random, unique rules from `src/main.tsx` (2026-11-28, Tailwind v4 build). | `bun run budget` exited 1. Every route reported 59,874 first-view CSS Brotli bytes, exceeding 20,000. The import and file were removed.              |
| Environment allowlist | Temporarily widened Vite's prefix from `VITE_PUBLIC_` to `VITE_`.                                                     | `bun run test:env` exited 1 and identified the private marker in the emitted entry JS. The paired public marker checks that the build transform ran. |
| CSP                   | Added a temporary inline stylesheet to the built HTML and opened it under the production CSP.                         | Chromium emitted a `securitypolicyviolation`. The Playwright test exited 1 and wrote a trace.                                                        |
| Accessibility         | Removed the decorative overview image's empty alt attribute and rebuilt.                                              | The WCAG-tagged axe check found `image-alt`. The Playwright test exited 1 and wrote a trace.                                                         |

With `'unsafe-inline'` temporarily added to both `script-src` and `style-src`, `bun run test -g 'CSP blocks'` exited 1. Both probes failed because the inline tag was accepted instead of rejected. Both passed with the strict policy restored. After switching to the production Caddyfile as the policy source, the same temporary directives in the Caddyfile made both probes fail again.

The follow-up run also confirmed that the environment check rejected the private canary, the inline stylesheet tripped the CSP fixture, and removing the overview image alt attribute triggered axe's `image-alt` rule. Each control exited 1. Temporary single-quoted `rel='preload'` links to oversized assets caused `bun run budget` to exit 1 for both types. The script preload raised the overview cold JavaScript to 232,377 Brotli bytes, and the style preload raised its first-view CSS to 170,834 Brotli bytes.

## Landing scene budget exemption

Owner decision on PR #59 (2026-11-29): the landing page at `/` loads its 3D scene at once when WebGL 2 is available
and shows a still otherwise. The building is the point of the page, so it does not wait for a tap. `scripts/budget.ts`
skips exactly one module, `src/landing/scene.ts`. Skipping it also skips the chunks only it pulls in (three.js with
GLTFLoader, the demo building layout), whose file names carry build hashes. No pattern exempts other scene files.

| Route | Exemption     | Route JS (Brotli bytes) | Cold JS (Brotli bytes) | Budget |
| ----- | ------------- | ----------------------- | ---------------------- | ------ |
| `/`   | none          | 159,761 / 50,000        | 232,699 / 150,000      | exit 1 |
| `/`   | landing scene | 32,246 / 50,000         | 105,184 / 150,000      | passes |

The neon prototype route (`/proto/landing-prompt-neon`) also loaded a scene and went over budget. The owner kept it out
of `main`; it stays on its own branch (PR #56).

## Explorer budget exemption (pending owner decision)

`/proto/explore` (`src/explore/`) loads three things after its first paint, each behind a part of the page that
already works:

- MapLibre (`src/explore/map-scene.ts`) loads the first time the guest zooms out to the map.
- The close-up scene (`src/explore/closeup-scene.ts`) loads the first time the guest zooms in to a fitting.
- The hover cards (`src/explore/card-button.tsx`) load behind plain buttons that already select the city, building
  or unit.

`scripts/budget.ts` skips exactly these three modules (`EXPLORER_LAZY`), by name, not by pattern. The building scene
is `src/landing/scene.ts`, which the landing decision above already covers. The owner has not yet ruled on this
exemption; the draft PR asks for that decision.

| Route            | Exemption        | Route JS (Brotli bytes) | Cold JS (Brotli bytes) | Budget |
| ---------------- | ---------------- | ----------------------- | ---------------------- | ------ |
| `/proto/explore` | landing scene    | 425,721 / 50,000        | 498,950 / 150,000      | exit 1 |
| `/proto/explore` | + explorer three | 19,751 / 50,000         | 92,980 / 150,000       | passes |

Measured on 2026-11-29 with `maplibre-gl` 6.18.0. MapLibre alone is about 290 KB gzip, so the map cannot fit the
startup budget on any route. It can only load after the page is up.

## React Aria under the CSP

The UI components come from shadcn/ui on React Aria Components. The policy blocks `<style>` elements except one hashed stylesheet (`style-src-elem`) and blocks every `style` attribute in markup (`style-src-attr 'none'`). React's `style` prop and React Aria's `element.style` writes go through the CSSOM, which the policy allows.

- React Aria's `usePress` injects a `<style id="react-aria-pressable-style">` for `touch-action`. It skips the injection when an element with that id exists. `index.html` holds an empty `<template>` with the id, and `base.css` carries the same rule. If a React Aria upgrade renames the id, the injection returns and the CSP fixture in the Playwright tests fails.
- On iOS WebKit, React Aria's `usePreventScroll` (used by every modal and modal popover) injects `* { overscroll-behavior: contain }` as a `<style>` element when an overlay opens. From iOS 26 the rule must exist before `touchstart`, so a script fallback does not replace it. The team chose to allow this exact text by hash: `'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='` in `style-src-elem`, computed from the trimmed text in `react-aria@3.53.1` `usePreventScroll.mjs`. A nonce would need per-response generation, which the static deploy cannot do. **Re-check the hash on every React Aria upgrade.** The test `iOS WebKit › the dialog scroll lock applies its hashed style under CSP` emulates iOS in Chromium (`navigator.platform` set to `iPhone`, `navigator.userAgentData` removed, iOS Safari user agent). It asserts `overscroll-behavior: contain` while the dialog is open, and the CSP fixture asserts zero violations. A changed string makes it fail.

| Gate             | Temporary change                                       | Result                                                                                                                                |
| ---------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| iOS scroll lock  | Changed the first hash character in the Caddyfile.     | The iOS test exited 1: `overscroll-behavior` stayed `auto`, and the fixture recorded one `style-src-elem` violation (2026-11-28).     |
| Style attributes | Set `style-src-attr 'unsafe-inline'` in the Caddyfile. | `CSP blocks inline style attributes` exited 1: the probe's `style` attribute applied `rgb(255, 0, 0)` (2026-11-28).                   |
| Long note        | Ran the new test before adding `wrap-anywhere`.        | On a 390 px viewport the status box ended at 2,859 px, past the modal edge at 374 px. The test exited 1.                              |
| Phone landscape  | Ran the new 667×320 test before the height cap.        | Exit 1: a 200-character note put the dialog at y = −39 px, and the modal had no scroll range (2026-11-28).                            |
| Touch targets    | Ran the new test before the `pointer-coarse` sizes.    | "Browse units" was 36 px high. With `pointer-coarse:pr-10` removed, the title edge (334 px) passed the close button (322 px). Exit 1. |
| Reduced motion   | Ran the new test before `motion-reduce` utilities.     | The dialog content and overlay animated with `enter` under `prefers-reduced-motion: reduce`. The test exited 1.                       |

WebKit (Playwright `webkit-2388`, run locally with `bun run test --browser=webkit`) passes every scaffold test except the buffered CLS test. WebKit has no `layout-shift` entry type, so that test cannot pass there. CI runs Chromium.

Set `RENDERER` to `redact` or `react-dom` before running the checks from `apps/web`.

```sh
bun run test:env
bun run build
bun run budget
bun run test
```

The Playwright server reads the CSP from the production Caddyfile and applies it to the built assets. The overview test checks the exact response header. CI publishes a trace artifact for a failing renderer job. The test server reserves `POST /api/vitals` as an expected 404 until the application endpoint exists.
