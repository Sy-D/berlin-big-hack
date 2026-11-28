# Review PR #23 (hero apartment) — visual and product, fable-5.2

Read-only. Basis: the three stills (viewed at 960 px, and scaled to 320 px on white and on `#111318`), PR
description, `assets3d/README.md`, `build_apartment.py` at `c4cb0ec`, issues #1, #4, #6, #16. Blender not driven.

**Taste: 6.5 / 10** (unit still 7.5, the two close-ups 5). With fixes 1–4 below: 8.

## 1. Legibility and assets

`Cam_Unit` reads as "furnished flat, four rooms" at 320 px, on light and dark. The dark wall caps carry the
silhouette; that decision is right. The two close-ups do not read at 320 px: you see a door, a white cylinder and
diagonal grey bars.

| Asset       | At 320 px (unit still)       | Recognisable at full size       | Placement                                                         |
| ----------- | ---------------------------- | ------------------------------- | ----------------------------------------------------------------- |
| Riser       | Yes, best asset              | Yes                             | Correct (bathroom wall, collars, stack height)                    |
| WaterHeater | Yes                          | Yes                             | Correct (tank above WC)                                           |
| Boiler      | White box on white wall      | Yes (display, four pipes)       | Correct (kitchen, wall-hung)                                      |
| Radiator    | Half hidden, white on white  | Yes                             | Atypical (interior partition, not under a window); acceptable     |
| KeyBox      | Dark dot                     | No: reads as thermostat/intercom | Wrong side of the door, see 3e                                    |
| Router      | About 3 px, dark on black TV | Barely                          | Plausible room, bad contrast                                      |
| Stopcock    | 2 px red speck               | In the fault still it reads as a small table with a red book | Correct (branch off riser) |

Three assets cannot carry a highlight by their own pixels. The app needs room-level highlight and marker pins.

Domain note: the flat has a gas boiler and an electric tank, and demo #6 adds a basement boiler. A mentor may ask
which one heats the water. Decide the story in the mock data; the model can keep both.

## 2. Quality and taste

Good: restrained palette (sage, teal door, blue-grey fronts, oak, copper), no gloss, no gradient, no stock assets.
It does not look AI-generic. The icosphere plants are the only stock low-poly tell.

Weak:

- **Overexposed and flat.** Walls, tile, fridge, bed, boiler, tank, radiator and washing machine all render near
  white. The bathroom is one white blob; the toilet is invisible. Both wall faces have the same value, so the
  Sims-like three-tone shading is missing. Cause: wall albedo 0.86, sun 2.2 plus two fills plus world 0.6.
- **No headroom for highlights.** A glow on clipped white shows only as a tint. The same albedos go into the GLB,
  so three.js will blow out as well.
- **Warm hues are taken.** Copper, terracotta, oak and the red lever compete with amber or red alert colours.
- **Style break.** The unit view is orthographic; the close-ups are perspective (24 and 30 mm) and look like
  viewport grabs. The tank leans from lens distortion; a third of each frame is foreground clutter.
- **Framing.** `Cam_Unit` clips the north corner at the top edge and leaves about 8 % empty at the bottom.
- **Floating.** No contact shadow under the slab.

## 3. Open questions

a. **Building camera:** Agree, do not build it in Blender. Define it in the web scene with the direction of
`Cam_Unit` (south-west, 35.26°) and a larger ortho scale, so unit → building is a pure zoom. Move the preset to the
building issue, so "Closes #16" is true.

b. **Transparent background:** Keep it for `Cam_Unit`. The page must supply a tinted card (on pure white the walls
disappear) and a CSS `drop-shadow`. The close-ups have stray transparent corners; fix 2 removes them.

c. **Bathroom still size:** 385 KB is 4 % under the limit; any relight breaks it. If it grows, render WebP or let
the web image pipeline convert. Keep 960 × 720. The real problem is the framing, not the bytes.

d. **Router:** Keep it on the TV stand (a technician looks there first). Make the body white with dark antennae,
scale it about 1.5×, and move it clear of the TV silhouette.

e. **Key box:** Outside. A technician needs the key to get in, and demo #6 releases the code before entry. Put it
on the corridor face of the north wall beside the door, add a keypad or dial row, add a 1 m landing slab, and shoot
`Cam_Technician_Entrance` from the landing. In the unit view, draw the highlight through the wall
(`depthTest: false`) or pin it to the door. Ask a mentor where Arbio mounts key boxes (flat door or house door).

## 4. Improvements, ranked by demo impact (all cheap)

1. **Value separation.** Walls to about 0.60–0.65 warm grey, bathroom tile to a distinct blue-grey about 0.50,
   fills and world down about 40 %, sun unchanged. White assets then stand out and highlights get headroom.
2. **Close-ups as orthographic crops** of the same isometric direction (ortho scale about 4–4.5, centred on
   bathroom and hall). Removes distortion and clutter, matches the style, gives a zoom transition.
3. **Split `Shell_Floor` per room** (`Floor_Bathroom`, …). A tinted room floor is the only highlight that reads at
   320 px. The script already builds floors per room.
4. **Marker data for the PNG fallback.** Project each asset centre through each camera and write normalised x, y
   to a JSON next to the stills. Without it the phone view cannot show where the fault is.
5. **Key box outside** with keypad detail and landing (3e).
6. **Fix `Cam_Unit` framing** (raise the target z, or ortho scale to about 11.5).
7. **Router and stopcock 1.5×**, router white; give the stopcock a clear T-lever or handwheel.
8. **Web side:** tinted card plus `drop-shadow`; dim non-affected meshes on highlight.

Merge recommendation: mergeable as a base (budgets, names, reproducible build are sound). Do items 1–4 before the
demo recording; 1 and 6 change only constants.
