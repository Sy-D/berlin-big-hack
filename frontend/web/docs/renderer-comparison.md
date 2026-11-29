# Renderer comparison

Redact 0.3.1 is the default. To switch builds, set `RENDERER=react-dom`. Both variants use
the same React imports, React Compiler configuration, routes, assets, and deterministic data.

## Chromium replay

Measured commit `76a0a133677606a580c788b868f482b139b2eb7d` on an Apple M3 Max with
Bun 1.4.4 and Playwright 1.65.1 Chromium at 4× CPU throttling. Each renderer ran two
discarded warm-ups and 12 measured samples. Both builds ran in the same replay,
with the renderer order reversed every round.

Cold overview and direct units loads each start in a separate browser context with an
empty HTTP cache. Time to usable content runs from navigation start to the first
animation frame after the route heading commits. The overview LCP entry is the
overview image. Warm navigation runs from the click to the first frame with the list
status after hovering and waiting for both the route and fixtures to load.

Each run applies four filter edits and waits for the expected result count before the
next edit. Counts change from 2,000 to 1,271, 128, 11, then 1. The input metric times
the first frame after each input event. The result metric times the first frame after
the new status commits, from the same event. In both compiled renderers, the filter
calculation and row creation are keyed to the deferred search, page, and units data.

| Metric                                  | React DOM 19.3.1 | Redact 0.3.1 |
| --------------------------------------- | ---------------: | -----------: |
| Cold overview to usable content, median |           107 ms |        73 ms |
| Cold overview image LCP, median         |           160 ms |        96 ms |
| Cold units to usable content, median    |           140 ms |        74 ms |
| Hover-preloaded overview → units, p75   |            49 ms |        54 ms |
| Filter input to next frame, p75         |            10 ms |        11 ms |
| Filter input to committed result, p75   |            12 ms |        11 ms |
| Browser flow checks                     |         7 passed |     7 passed |

## Bundle sizes

Values are Brotli bytes from the built manifest and HTML preloads. The total includes shared
assets and conservatively includes the sampled vitals chunk. Route bytes are additional
startup JavaScript beyond the shared assets. The chart loads after intent or activation.

| Route            | React DOM cold JS | Redact cold JS | React DOM route JS | Redact route JS | CSS, each renderer |
| ---------------- | ----------------: | -------------: | -----------------: | --------------: | -----------------: |
| `/`              |            99,573 |         61,909 |                326 |             306 |                366 |
| `/units`         |           103,461 |         65,739 |              4,214 |           4,136 |                366 |
| `/units/$unitId` |           103,835 |         66,195 |              4,588 |           4,592 |                366 |
| Limit            |           150,000 |        150,000 |             50,000 |          50,000 |             20,000 |

Run the comparison from `frontend/web`.

```sh
bun x --no-install playwright install chromium
for renderer in react-dom redact; do
  export RENDERER="$renderer"
  bun run build && bun run budget && bun run test || exit
done
bun run measure
```

The requested stack versions installed as pinned, including stable Bun 1.4.5.
The additional Babel packages use `@babel/core` 7.29.13 and
`@rolldown/plugin-babel` 0.3.1. The next releases were within the repository's
three-day package age window at installation.

## Field targets

Ten percent of production page loads register the attribution observers after first render.
LCP uses the entry route template. INP and CLS use the route template at the attributed
interaction and largest shift. Same-document revisits report revisit navigation time from
the router's navigation event to the first frame after render. Beacons include a release
from `VITE_PUBLIC_RELEASE` and go to `/api/vitals`, which is pending.

| Field metric       | p75 target |
| ------------------ | ---------: |
| LCP                |    ≤ 2.5 s |
| INP                |   ≤ 200 ms |
| CLS                |      ≤ 0.1 |
| Revisit navigation |   ≤ 200 ms |
