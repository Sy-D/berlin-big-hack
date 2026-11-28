# Apartment look prototype

A design exploration for the 3D unit view (issue #4). It answers one question: which rendering
direction should the unit view take? It is throwaway code. Nothing in the app imports it, and no
page links to it.

Open `/proto/apartment`. Keys `1` to `4` switch the variant, and the choice is in the URL as
`?v=flat`, `?v=studio`, `?v=baked` or `?v=ops`. `Escape` clears the selected asset.

| File                                 | What it holds                                                      |
| ------------------------------------ | ------------------------------------------------------------------ |
| `looks/flat.ts`                      | Variant 1, the baseline                                            |
| `looks/studio.ts`                    | Variant 2, real-time key, fill and shadow map                      |
| `looks/baked.ts`                     | Variant 3, the dollhouse mood                                      |
| `looks/ops.ts`                       | Variant 4, toon ramp and ink edges                                 |
| `stage.ts`                           | three.js scene shared by all variants: cameras, picking, highlight |
| `Harness.tsx`                        | Page chrome: variant toggle, camera presets, asset buttons, tile   |
| `Controls.tsx`                       | Sliders for the three undecided numbers, with a line to copy       |
| `registry.ts`                        | Variant names, asset names, camera presets                         |
| `../../routes/proto.apartment.tsx`   | The route                                                          |
| `../../../e2e/proto-apartment.pw.ts` | Playwright checks                                                  |

Every variant runs the same demo states, so they are compared on the job: three camera presets
from the GLB plus a derived building view, click or tap an asset for a highlight and a label, a
"scope widened" state that lights the riser and the floors of two stacked units, and a 320 px
tile beside the full view.

## Constraints it keeps

- Plain three.js. No React Three Fiber, no drei, no post-processing passes.
- The production CSP is `default-src 'self'`. `GLTFLoader` turns a texture embedded in a GLB into
  a `blob:` URL, which that policy blocks. A GLB with a lightmap must reference the image as a
  separate file on this origin, or the loader needs a plugin that decodes the buffer view with
  `createImageBitmap`.
- The 3D code is one lazy chunk behind `import("./stage")`. `scripts/budget.ts` gives it its own
  line (150,000 Brotli bytes) and keeps it out of every route's startup budget.
- Frames are drawn on demand: on a state change, on resize and during a camera tween.
- With `prefers-reduced-motion: reduce` the camera jumps instead of tweening.

## Pending assets

Variants 2 and 3 are designed for GLBs that another branch (`assets/apartment-variants`) produces:
`public/models/variants/apartment_ao.glb` (vertex-colour ambient occlusion) and
`public/models/variants/apartment_baked.glb` (lightmap). Until they are on main both variants load
`apartment.glb` and the page says "Asset pending".

To wire one in, set `model` to the new path and `pending` to `null` for that variant in
`registry.ts`, then follow the README that ships with the files. `GLTFLoader` multiplies vertex
colours into the base colour without further code. For the lightmap, replace the lights in
`looks/baked.ts` with unlit materials that carry the map.

## When the decision is made

Write down the chosen variant, its slider values (the "Copy values" line) and why the others
lost. Then delete `src/proto/apartment/`, the route file, the Playwright spec, the `lazyChunks`
and `/proto/apartment` entries in `scripts/budget.ts`, and build the chosen look where it belongs.
