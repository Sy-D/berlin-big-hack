# Zoom explorer

A demo route at `/proto/explore`, linked as "Explore" from the landing page's top bar. It is one continuous zoom over the portfolio with five levels. From the closest:

1. **Close-up**: one fitting in one apartment (riser, stopcock, key box or front door).
2. **Apartment**: one unit of the demo building, with the floors above it moved aside.
3. **Building**: the whole demo building. Tap a unit to look inside it.
4. **City map**: building pins for one city.
5. **Globe**: MapLibre's globe projection with one pin per city.

The guest moves between levels in several ways:

- the breadcrumb at the top
- the + and − buttons
- the `+` and `-` keys
- the mouse wheel or a trackpad pinch over the 3D levels
- a two-finger pinch on the 3D levels
- MapLibre's own wheel and pinch zoom on the map levels

A map zoom past a threshold changes the level. Below zoom 4.5 the map is the globe. Pushing the wheel in at the closest
map zoom opens the nearest building.

Changes between the map and the 3D view combine a crossfade and a scale with the map's `flyTo`. The layer you leave
shrinks away or grows past the camera, so each change reads as one camera move. Under `prefers-reduced-motion` every
change is a cut: the map uses `jumpTo`, the 3D cameras jump, and the CSS transitions are off.

| File               | Role                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------ |
| `levels.ts`        | The level state machine (`explore`), the breadcrumb (`trail`) and the fittings per unit. `levels.test.ts`.   |
| `places.ts`        | Demo cities and buildings, and the nearest city or building to a map centre.                                 |
| `explore.tsx`      | The page: breadcrumb, zoom buttons, keys, the tray of choices per level and the live region.                 |
| `map-layer.tsx`    | Levels 5 and 4. Pins are React portals into MapLibre markers, so they are buttons in the tab order.          |
| `map-scene.ts`     | MapLibre, loaded as its own chunk (see "Map and CSP" below).                                                 |
| `scene-layers.tsx` | Levels 3 to 1. The building layer runs the landing page's `createSplitScene`; the close-up has its own one.  |
| `closeup-scene.ts` | A small three.js scene. It loads the same `apartment.glb` and eases from the whole apartment to one fitting. |
| `landing.ts`       | The only import path into `src/landing/`. A change there touches this adapter and nothing else.              |
| `gestures.ts`      | Wheel, trackpad and two-finger pinch turned into one step per gesture; `useReducedMotion`.                   |
| `card-button.tsx`  | A pin or choice with a hover card (`components/ui/hover-card.tsx`). It loads as its own chunk.               |
| `place-button.tsx` | Draws a plain button until `card-button.tsx` has loaded, so the page works before the cards arrive.          |

All the demo buildings open the same 3D building. The counts on the hover cards are illustrative.

## Map and CSP

MapLibre runs under the production CSP without any new directive:

- The worker is a same-origin file (`maplibre-gl-worker.mjs?url` with `setWorkerUrl`). MapLibre then starts it with
  `new Worker(url)` and never builds a `blob:` URL.
- `transformRequest` rewrites every OpenFreeMap URL (style, TileJSON, tiles, glyphs, sprites) to `/api/map/`. The API
  proxies these through an allowlist (`backend/api/src/map-proxy.ts`). `connect-src` stays `'self'`.
- No built-in MapLibre controls are used, because their icons are `data:` URLs in `maplibre-gl.css`. The page draws its
  own attribution: OpenFreeMap, OpenMapTiles and OpenStreetMap.
- Markers and the canvas are positioned through the CSSOM, so `style-src-attr 'none'` holds.

`e2e/explore.pw.ts` serves the built app with the Caddyfile CSP and the real proxy, which calls OpenFreeMap. It fails
on any CSP report or console error. This includes reports from MapLibre's worker and `securitypolicyviolation` events.
