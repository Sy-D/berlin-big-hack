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

## React Aria under the CSP

The UI components come from shadcn/ui on React Aria Components. The policy has no `style-src`, so `default-src 'self'` blocks `<style>` elements and `style` attributes in markup. React's `style` prop and React Aria's `element.style` writes go through the CSSOM, which the policy allows.

- React Aria's `usePress` injects a `<style id="react-aria-pressable-style">` for `touch-action`. It skips the injection when an element with that id exists. `index.html` holds an empty `<template>` with the id, and `base.css` carries the same rule. If a React Aria upgrade renames the id, the injection returns and the CSP fixture in the Playwright tests fails.
- On iOS WebKit, React Aria's `usePreventScroll` (used by every modal and modal popover) injects `* { overscroll-behavior: contain }` as a `<style>` element when an overlay opens. The CSP blocks it and reports one `style-src-elem` violation. The overlay still works; only overscroll containment inside it is lost. There is no id guard for this one. The fix is a team decision: add the exact hash `'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='` to `style-src` (re-check on every React Aria upgrade), or accept the blocked rule. Reproduce it in Chromium by overriding `navigator.platform` to `iPhone`, `navigator.userAgentData` to `undefined` and the user agent to iOS Safari, then opening the note dialog.

Set `RENDERER` to `redact` or `react-dom` before running the checks from `apps/web`.

```sh
bun run test:env
bun run build
bun run budget
bun run test
```

The Playwright server reads the CSP from the production Caddyfile and applies it to the built assets. The overview test checks the exact response header. CI publishes a trace artifact for a failing renderer job. The test server reserves `POST /api/vitals` as an expected 404 until the application endpoint exists.

## Landing prototype `/proto/landing-immersive`

Negative controls for the checks this prototype adds, run locally on 2026-11-28 with Bun 1.4.4 and the default (Redact) build. Each temporary change was removed after its run.

| Gate                           | Temporary change                                                                        | Result                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 3D chunk budget line           | Lowered the `3D scene JS` limit in `scripts/budget.ts` from 160,000 to 100,000.         | `bun run budget` exited 1 with `/proto/landing-immersive 3D scene JS: 128111 / 100000 Brotli bytes`. |
| CSP on the 3D scene            | Set an inline `style` attribute on the canvas with `setAttribute` in `scene.ts`.        | The fixture found one `securitypolicyviolation` and the Playwright test exited 1.                    |
| Accessibility                  | Lightened the caption colour `--li-ink-3` from `oklch(0.5 …)` to `oklch(0.72 …)`.       | axe reported `color-contrast` and the phone test exited 1.                                           |
| Reduced motion                 | Replaced `Math.round(target)` with `target` in the reduced-motion branch of `page.tsx`. | The test read a map zoom of 2.82 where the resting frame has 1, and exited 1.                        |
| Phones never load the 3D chunk | Lowered the wide-viewport query from `56.25rem` to `1rem`.                              | The 390 px test saw `data-mode="immersive"` instead of `stills` and exited 1.                        |

The reduced-motion test also caught a real defect while it was written: with reduced motion on, the page redrew the scene on every animation frame. The test ran for 29 s against a 30 s limit until the loop was fixed.
