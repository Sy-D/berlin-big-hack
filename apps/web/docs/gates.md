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
