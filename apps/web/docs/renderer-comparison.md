# Renderer comparison

Redact 0.3.1 is the default. To switch builds, set `RENDERER=react-dom`. Both variants use
the same React imports, React Compiler configuration, routes, assets, and deterministic data.

## Chromium replay

Playwright 1.65.1 Chromium ran on an Apple M3 Max with Bun 1.4.5 and 4× Chrome CPU throttling.
Each variant ran 12 samples on localhost with a fresh browser context for each sample.
The overview starts with an empty HTTP cache. The direct units load disables Chrome's network
cache after the warm navigation. Time to usable content is measured from navigation start to
the first frame after the route heading is committed. The warm sample starts at the click on
the intent-preloaded overview link. Input latency is measured from each input event to the
next animation frame while typing “Apartment 1999” and verifying the filtered result.
All 2,000 fixture units are searched on each applied filter.

| Metric                                  | React DOM 19.3.1 | Redact 0.3.1 |
| --------------------------------------- | ---------------: | -----------: |
| Cold overview to usable content, median |           130 ms |        88 ms |
| Cold units to usable content, median    |            72 ms |        59 ms |
| Warm overview → units, p75              |            45 ms |        51 ms |
| Filter input to next frame, p75         |            11 ms |        12 ms |
| Browser flow checks                     |         5 passed |     5 passed |

Cold entry improved on both routes. Warm navigation and filter input stayed within one
60 Hz frame of the React DOM baseline. The browser checks exercised direct links, cold
touch navigation, secondary Suspense content, a POST form in a portal, and chart loading
by intent and touch. They passed the strict CSP and WCAG-tagged axe checks with both builds.

## Bundle sizes

Values are Brotli bytes from the built manifest and HTML preloads. The total includes shared
assets and conservatively includes the sampled vitals chunk. Route bytes are additional
startup JavaScript beyond the shared assets. The chart loads after intent or activation.

| Route            | React DOM cold JS | Redact cold JS | React DOM route JS | Redact route JS | CSS, each renderer |
| ---------------- | ----------------: | -------------: | -----------------: | --------------: | -----------------: |
| `/`              |            99,581 |         61,863 |                327 |             306 |                366 |
| `/units`         |           103,371 |         65,595 |              4,117 |           4,038 |                366 |
| `/units/$unitId` |           103,841 |         66,161 |              4,587 |           4,604 |                366 |
| Limit            |           150,000 |        150,000 |             50,000 |          50,000 |             20,000 |

Run the comparison from `apps/web`.

```sh
bun x --no-install playwright install chromium
for renderer in react-dom redact; do
  export RENDERER="$renderer"
  bun run build && bun run budget && bun run test && bun run measure || exit
done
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
