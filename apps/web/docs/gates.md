# Web scaffold gate evidence

The original negative controls ran locally with Bun 1.4.5. The follow-up verification ran with Bun 1.4.4. Temporary changes were removed after each run.

| Gate                  | Temporary change                                                                                    | Result                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bundle budget         | Imported a 160,000-byte deterministic random payload, encoded as base64, into the split units list. | `bun run budget` exited 1. The list used 225,661 cold JS bytes and 164,108 route JS bytes after Brotli, exceeding 150,000 and 50,000.                |
| Environment allowlist | Temporarily widened Vite's prefix from `VITE_PUBLIC_` to `VITE_`.                                   | `bun run test:env` exited 1 and identified the private marker in the emitted entry JS. The paired public marker checks that the build transform ran. |
| CSP                   | Added a temporary inline stylesheet to the built HTML and opened it under the production CSP.       | Chromium emitted a `securitypolicyviolation`. The Playwright test exited 1 and wrote a trace.                                                        |
| Accessibility         | Removed the decorative overview image's empty alt attribute and rebuilt.                            | The WCAG-tagged axe check found `image-alt`. The Playwright test exited 1 and wrote a trace.                                                         |

With `'unsafe-inline'` temporarily added to both `script-src` and `style-src`, `bun run test -g 'CSP blocks'` exited 1. Both probes failed because the inline tag was accepted instead of rejected. Both passed with the strict policy restored. After switching to the production Caddyfile as the policy source, the same temporary directives in the Caddyfile made both probes fail again.

The follow-up run also confirmed that the environment check rejected the private canary, the inline stylesheet tripped the CSP fixture, and removing the overview image alt attribute triggered axe's `image-alt` rule. Each control exited 1. Temporary single-quoted `rel='preload'` links to oversized assets caused `bun run budget` to exit 1 for both types. The script preload raised the overview cold JavaScript to 232,377 Brotli bytes, and the style preload raised its first-view CSS to 170,834 Brotli bytes.

Set `RENDERER` to `redact` or `react-dom` before running the checks from `apps/web`.

```sh
bun run test:env
bun run build
bun run budget
bun run test
```

The Playwright server reads the CSP from the production Caddyfile and applies it to the built assets. The overview test checks the exact response header. CI publishes a trace artifact for a failing renderer job. The test server reserves `POST /api/vitals` as an expected 404 until the application endpoint exists.

## Apartment look prototype (`/proto/apartment`)

Negative controls for the checks added with the prototype, run locally with Bun 1.4.5 and
Playwright 1.65.1. Each temporary change was removed after its run.

| Gate                 | Temporary change                                                             | Result                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Canvas is drawn      | Removed the `renderer.render` call from the stage and rebuilt.               | `every look draws the apartment…` exited 1. The screenshot of the canvas held 4 distinct colours, below the required 25.                |
| CSP on the 3D route  | Made the stage fetch a `blob:` URL and rebuilt.                              | Chromium emitted a `securitypolicyviolation`. The proto spec's page fixture found `data-csp-violation` and the test exited 1.           |
| Lazy 3D chunk budget | Lowered the `3D stage` limit in `scripts/budget.ts` from 150,000 to 100,000. | `bun run budget` exited 1 at 128,571 Brotli bytes.                                                                                      |
| Accessibility        | None needed: the first run caught a real defect.                             | axe reported `color-contrast` on a toggle button sampled during its colour transition. The transition was removed and the check passed. |

Two defects in the first push were found by these checks and by CI, then fixed:

- The proto spec's page fixture had dropped the scaffold's exemption for the sampled
  `POST /api/vitals` beacon, so one session in ten failed on its reserved 404. CI caught it on
  `Web (react-dom)`. With the sampler forced on for the entry script, 8 beacons returned 404 and
  all 5 proto tests passed.
- A look could report itself drawn before the canvas had a size, because the size came only from
  a `ResizeObserver`. A screenshot taken at that moment was blank, about one run in five. The
  canvases are now sized when the stage is created. The proto spec then passed 30 of 30 runs
  (`--repeat-each 6`).
