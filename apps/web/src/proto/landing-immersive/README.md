# Landing page prototype: Immersive zoom

Route `/proto/landing-immersive`. One of several landing-page directions for Spare Key (issue #4). This is an exploration, not the chosen design.

The page is one camera move tied to the scroll position: Europe, then a building in Berlin, then unit 4, then the fault in its bathroom. The picture is pinned to the viewport and the text panels scroll over it. After the journey the page continues as ordinary sections.

## How it is built

| File                 | Role                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `page.tsx`           | The page. Chooses between the 3D scene and stills, reads the scroll position and drives the map and the scene.   |
| `journey.ts`         | Pure timeline maths: scroll position to step, what is lit at each position, the map zoom. Covered by `bun test`. |
| `scene.ts`           | The three.js scene. Loaded as its own chunk after first paint, and only on wide screens with WebGL 2.            |
| `moments.tsx`        | The product moments in the panels: guest messages, the operator's card, the technician's checklist.              |
| `landing.module.css` | All styles and colour tokens for the page. Nothing here reaches other routes.                                    |
| `europe.ts`          | The dot map as one SVG path, generated from Natural Earth 1:50m land (public domain).                            |
| `demo-building.ts`   | The demo building as input for `@spare-key/building`: 3 floors of 3 units, one riser through units 1, 4 and 7.   |
| `building-layout.ts` | Generated. The building package's layout for the demo building, and the node IDs the ticket highlights.          |
| `generate-layout.ts` | Writes `building-layout.ts`.                                                                                     |
| `capture-stills.ts`  | Renders the two building stills in `public/proto/landing-immersive/` from the live scene.                        |

Three modes, chosen before the first render:

- **Immersive**: viewport at least 900 px wide and WebGL 2 available. The scene is plain three.js with `GLTFLoader`. No React Three Fiber, no Draco or KTX2, no workers, no blob URLs. It draws only when the scroll position changes.
- **Reduced motion**: the same scene, but the picture rests on one frame per step and cuts to the next at the halfway point.
- **Stills**: phones and browsers without WebGL 2. The steps stack and each shows a PNG still. The 3D chunk and the GLB are never requested.

The camera follows the scroll position 1:1 with a short lag that smooths wheel steps. Nothing fades in when it enters the viewport and the scroll is never taken over.

## Regenerating

From `apps/web`:

```sh
# After a change to the building package or the demo building:
bun src/proto/landing-immersive/generate-layout.ts && bun run fmt

# After a change to the scene's look:
bun run build && bun scripts/serve.ts &
bun src/proto/landing-immersive/capture-stills.ts
```

`building-layout.ts` is generated ahead of time because the building package validates its input with zod. Calling it in the browser moved 10 kB of zod into a chunk that every route loads. A unit test fails when the committed layout differs from what the package produces.

## Budgets

Measured with `bun run budget` (Brotli bytes, Redact build): cold JS 71,124 of 150,000, route JS 8,324 of 50,000, first-view CSS 9,509 of 20,000, and the 3D chunk 128,105 of its own 160,000 limit. Other routes are unchanged apart from 372 bytes of cold JS for the route entry and the bare shell.
