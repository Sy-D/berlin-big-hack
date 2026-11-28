# Apartment look prototype

A design exploration for the 3D unit view (issue #4). It answers one question: which rendering
direction should the unit view take? It is throwaway code. Nothing in the app imports it, and no
page links to it.

Open `/proto/apartment`. Keys `1` to `5` switch the variant, and the choice is in the URL as
`?v=flat`, `?v=studio`, `?v=baked`, `?v=textured` or `?v=ops`. `Escape` clears the selected asset.

| File                                 | What it holds                                                      |
| ------------------------------------ | ------------------------------------------------------------------ |
| `looks/flat.ts`                      | Variant 1, the baseline                                            |
| `looks/studio.ts`                    | Variant 2, real-time key, fill and shadow map over vertex AO       |
| `looks/baked.ts`                     | Variants 3 and 4, the dollhouse mood from a baked lightmap         |
| `looks/ops.ts`                       | Variant 5, toon ramp and ink edges                                 |
| `stage.ts`                           | three.js scene shared by all variants: cameras, picking, highlight |
| `Harness.tsx`                        | Page chrome: variant toggle, camera presets, asset buttons, tile   |
| `Controls.tsx`                       | Sliders for the three undecided numbers, with a line to copy       |
| `registry.ts`                        | Variant names and model files, asset names, camera presets         |
| `../../routes/proto.apartment.tsx`   | The route                                                          |
| `../../../e2e/proto-apartment.pw.ts` | Playwright checks                                                  |

Every variant runs the same demo states, so they are compared on the job: three camera presets
from the model plus a derived building view, click or tap an asset for a highlight and a label, a
"scope widened" state that lights the riser and the floors of two stacked units, and a 320 px
tile beside the full view.

## Models

Each variant draws its own model from `public/models/variants/` (built by
`assets3d/bake_variants.py`, loading notes in the README beside the files). Variant 5 draws the
production `public/models/apartment.glb`.

| Variant              | Model                    | What the browser does with it                                                 |
| -------------------- | ------------------------ | ----------------------------------------------------------------------------- |
| 1 Flat               | `apartment_flat.glb`     | Lights it with one hemisphere light and one sun                               |
| 2 Soft studio        | `apartment_ao.glb`       | Lights it in real time. `GLTFLoader` multiplies the vertex AO into the colour |
| 3 Baked dollhouse    | `apartment_baked.glb`    | Moves the lightmap from the occlusion slot to `lightMap`. No scene light      |
| 4 Textured dollhouse | `apartment_textured.glb` | As variant 3, with the tiling detail textures as `map`                        |
| 5 Clean ops          | `../apartment.glb`       | Replaces every material with a toon ramp and draws ink edges                  |

Under the variant toggle the page prints an "Asset" note: the model file, then what the stage
found in the drawn materials, with the pixel size of each decoded image. It is measured, not
copied from `registry.ts`, so a lightmap that failed to load cannot be reported as present.
`looks/baked.ts` also refuses to draw a model whose materials have no lightmap.

The lightmapped variants draw `base colour x detail texture x lightmap x 1.5 + emissive` with
`MeshLambertMaterial`, the same formula as the stills in `assets3d/variants/`. The bake has no
ground plane, so the shadow on the backdrop behind the unit still comes from one shadow map. The
sun that casts it has zero intensity and adds no light to the baked surfaces.

## Constraints it keeps

- Plain three.js. No React Three Fiber, no drei, no post-processing passes.
- The production CSP is `default-src 'self'`, unchanged. `GLTFLoader` reads an image embedded in a
  GLB through a `blob:` URL, which that policy blocks. The lightmapped GLBs therefore name their
  images by relative URI, the PNGs are separate files on this origin, and the stage gives the
  loader the model's folder as the resource path.
- The 3D code is one lazy chunk behind `import("./stage")`. `scripts/budget.ts` gives it its own
  line (150,000 Brotli bytes) and keeps it out of every route's startup budget.
- Model files and textures are fetched by the stage only. The Playwright spec checks that the
  overview route fetches nothing under `/models/`, and that each variant fetches only its own
  files.
- Frames are drawn on demand: on a state change, on resize and during a camera tween.
- With `prefers-reduced-motion: reduce` the camera jumps instead of tweening.

## Known limits

- Every switch parses the model again and decodes its images again. The stage disposes the old
  textures. A product view would keep one parsed model.
- The lightmap is uploaded once per canvas, so twice on this page (full view and tile).
- `apartment_baked.glb` and `apartment_textured.glb` hold the same geometry. A product build
  would ship one model.

## When the decision is made

Write down the chosen variant, its slider values (the "Copy values" line) and why the others
lost. Then delete `src/proto/apartment/`, the route file, the Playwright spec, the `lazyChunks`
and `/proto/apartment` entries in `scripts/budget.ts`, and build the chosen look where it belongs.
Delete the model files of the variants that lost from `public/models/variants/`.
