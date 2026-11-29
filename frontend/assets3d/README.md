# Apartments (3D)

Furnished apartment templates for the SpareKey cutaway view (issue #16, design in #4): the hero
apartment (45 m²) plus a studio (25 m²) and a two-room apartment (60 m², see
[Templates](#templates)). They are modelled in Blender 5.2 from low-poly primitives and exported
as glTF for the web app.

| File                     | What it is                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `room_helpers.py`        | Small bpy helpers: `box`, `cyl`, `sphere`, `wall`, `mat`, `join`, cameras, lights       |
| `build_apartment.py`     | Builds the whole scene in layers, exports GLB and stills                                |
| `build_templates.py`     | Builds the `studio` and `two_room` templates (see [Templates](#templates))              |
| `lightmap.py`            | Bakes the lighting into one shared lightmap for the baked look                          |
| `bake_variants.py`       | Bakes the hero apartment's looks of PR #40, among them the textured one in use          |
| `downscale_lightmaps.py` | Writes the 1024 px lightmaps for phones (see [Textured dollhouse](#textured-dollhouse)) |

Outputs in `frontend/web/public/models/`:

| File                                | Size limit | Notes                                                                           |
| ----------------------------------- | ---------- | ------------------------------------------------------------------------------- |
| `apartment.glb`                     | 3 MB       | glTF binary, no Draco, no KTX2, no textures, Y-up, cameras included, lights not |
| `apartment_unit.png`                | 400 KB     | `Cam_Unit`, 960 x 720, transparent background                                   |
| `apartment_fault_bathroom.png`      | 400 KB     | `Cam_Fault_Bathroom`, 960 x 720, transparent background                         |
| `apartment_technician_entrance.png` | 400 KB     | `Cam_Technician_Entrance`                                                       |

## Rebuild

From the repo root, with Blender 5.2 on the path:

```sh
blender -b --factory-startup -P frontend/assets3d/build_apartment.py
```

This rebuilds the scene from nothing and overwrites the GLB and the three PNGs (about 7 s). Add
`-- --no-stills` to skip the renders. Add `-- --save-blend` to also write `frontend/assets3d/apartment.blend`
for editing by hand. The `.blend` is git-ignored because Blender stores local directory paths in
it. Render stamps are switched off, so the PNGs carry no text metadata (no file path, no date).

In a running Blender (Blender MCP), call the layers one at a time to check each step:

```python
import runpy
ns = runpy.run_path("frontend/assets3d/build_apartment.py", run_name="layers")
ns["h"].reset_scene()
ns["shell"]()                 # then look
ns["lighting_and_cameras"]()  # then look through Cam_Unit
ns["furniture"]()             # then look
ns["assets"]()                # then look
ns["export"]()
```

## Plan

Units are metres, Z up in Blender (the glTF export converts to Y-up). Origin is the inner south-west
corner of the floor.

| Room                 | Extent (x, y)                     | Area    |
| -------------------- | --------------------------------- | ------- |
| Living + kitchenette | 0-4.6 x 0-3.6 and 0-3.0 x 3.6-6.0 | 23.8 m² |
| Entrance hall        | 3.0-4.6 x 3.6-6.0                 | 3.8 m²  |
| Bathroom             | 4.6-7.5 x 3.6-6.0                 | 7.0 m²  |
| Bedroom              | 4.6-7.5 x 0-3.6                   | 10.4 m² |

The north and east walls are full height (2.5 m). The south and west walls are cut to a 0.3 m stub
(the isometric cutaway), and interior partitions are cut to 1.1 m so the camera sees into every
room. A dark cap (the top 15 mm of each wall) makes the cut edges read at small sizes. No wall
rises above 2.5 m. One storey is 2.75 m (0.25 m slab + 2.5 m room).

Walls are a mid-tone warm grey (linear 0.70) and the bathroom tile is blue-grey, so white fixtures
(tank, boiler, toilet) stand out and a highlight colour still has headroom.

## Named objects

Each asset is a separate mesh with its origin at its bounding-box centre. Positions are Blender
world coordinates (glTF: x, z, -y).

In three.js, look each asset up by name with `scene.getObjectByName("Asset_Boiler")`. Every
`Asset_*` mesh has 2-4 materials, so `GLTFLoader` loads it as a `THREE.Group` with one child
`THREE.Mesh` per material (`Asset_Boiler_1`, ...). Traverse the children to change materials. Do
not filter on `isMesh` and the `Asset_` prefix. The `Floor_*` meshes have one material each and
load as a plain `THREE.Mesh`.

| Object              | Room          | Centre (x, y, z) | Note                                                                                 |
| ------------------- | ------------- | ---------------- | ------------------------------------------------------------------------------------ |
| `Asset_Boiler`      | Kitchen       | 2.71, 5.83, 1.48 | Wall-hung gas boiler with pipes, north wall                                          |
| `Asset_WaterHeater` | Bathroom      | 7.22, 4.30, 1.50 | Hot-water tank above the toilet, east wall                                           |
| `Asset_Radiator`    | Living room   | 4.49, 0.72, 0.41 | Panel radiator on the living/bedroom wall                                            |
| `Asset_Router`      | Living room   | 4.29, 2.60, 0.64 | On the TV stand, green status LED                                                    |
| `Asset_Stopcock`    | Bathroom      | 5.78, 5.91, 0.26 | Red-lever valve on a branch off the riser                                            |
| `Asset_KeyBox`      | Entrance hall | 4.33, 5.95, 1.35 | Key safe beside the front door                                                       |
| `Asset_Riser`       | Bathroom      | 5.60, 5.92, 1.12 | Copper riser, z -0.25 to 2.5: exactly one storey, so copies stack through a building |

One floor mesh per room, so the app can tint one room as a highlight: `Floor_Living`,
`Floor_Kitchen`, `Floor_Hall`, `Floor_Bathroom`, `Floor_Bedroom`. Other meshes: `Shell_Slab`,
`Shell_Walls`, `Shell_Windows`, `Shell_FrontDoor`, and one merged mesh per room:
`Furniture_Living`, `Furniture_Kitchen`, `Furniture_Hall`, `Furniture_Bathroom`,
`Furniture_Bedroom`.

Cameras: `Cam_Unit` (orthographic, true isometric from the south-west, 35.26° elevation, ortho
scale 11.5), `Cam_Fault_Bathroom` (orthographic crop in the same direction, ortho scale 4, centred
on the bathroom, so unit to bathroom is a pure zoom), `Cam_Technician_Entrance` (perspective at
the front door and key box). A building camera is not in the GLB. It belongs in the web scene, in
the `Cam_Unit` direction with a larger ortho scale. Lights (one sun, two area fills, sky-coloured world) are not
exported; the web scene sets its own lights.

## Templates

Two more unit types for the building view (issue #4): `studio` and `two_room`. They use the same
primitives, palette, wall heights, cut-away rule, asset names and camera names as the hero
apartment. Each template comes in both looks of the team decision in #4: "Clean ops" (flat
colours, lit by the web scene) and "Baked dollhouse" (lighting baked into a lightmap).

```sh
blender -b --factory-startup -P frontend/assets3d/build_templates.py -- --template studio
blender -b --factory-startup -P frontend/assets3d/build_templates.py -- --template two_room
```

Run one Blender process per template. Each run takes 7 to 9 minutes on a 16-core CPU, almost all of it
the lightmap bake. Add `--no-bake` to build only the flat GLB and its stills (about 7 s), which is
the loop to use while changing a layout. `--no-stills` skips the renders, `--save-blend` also
writes `frontend/assets3d/<template>.blend` (git-ignored). The bake runs on the CPU with a fixed seed, and
two runs give the same bytes for every output file.

### Footprint and ports

All three unit types share the depth, the origin, the storey and the wall rules. Only the width
changes. Coordinates are Blender world space (glTF: x, z, -y), origin at the inner south-west
corner.

| Template    | Inside (x × y) | Area    | Outside (with 0.2 m walls) | Riser (x, y) | Boiler (x, y) | Uplink (x, y) |
| ----------- | -------------- | ------- | -------------------------- | ------------ | ------------- | ------------- |
| `apartment` | 7.5 × 6.0 m    | 45.0 m² | 7.9 × 6.4 m                | 5.60, 5.92   | 2.71, 5.83    | 5.95, 5.92    |
| `studio`    | 4.2 × 6.0 m    | 25.2 m² | 4.6 × 6.4 m                | 0.85, 5.92   | 4.03, 3.71    | 1.20, 5.92    |
| `two_room`  | 10.0 × 6.0 m   | 60.0 m² | 10.4 × 6.4 m               | 5.60, 5.92   | 2.71, 5.83    | 5.95, 5.92    |

- Storey pitch 2.75 m (0.25 m slab + 2.5 m room) in all three. `Asset_Riser` runs from z -0.25
  to 2.5, exactly one storey, so copies stack through a building.
- `two_room` keeps the apartment's riser, stopcock and boiler positions, so its ports match
  `assetPorts` in `frontend/packages/building` as they are.
- `studio` cannot: it is 4.2 m wide. Its riser is in the bathroom on the north wall at x 0.85.
  The uplink is not a mesh; the value above keeps the apartment's offset from the riser
  (+0.35 m in x).
- `frontend/packages/building` makes each position as wide as its template and routes shared assets to
  each template's ports (the table above). Every unit in one position uses the same template.

### Rooms

| Template   | Room           | Floor mesh       | Extent (x, y)                             | Area    |
| ---------- | -------------- | ---------------- | ----------------------------------------- | ------- |
| `studio`   | Living + bed   | `Floor_Living`   | 0-2.2 × 0-4.2 and 2.2-4.2 × 0-2.8         | 14.8 m² |
| `studio`   | Kitchenette    | `Floor_Kitchen`  | 2.2-4.2 × 2.8-4.6                         | 3.6 m²  |
| `studio`   | Entrance       | `Floor_Hall`     | 2.2-4.2 × 4.6-6.0                         | 2.8 m²  |
| `studio`   | Bathroom       | `Floor_Bathroom` | 0-2.2 × 4.2-6.0                           | 4.0 m²  |
| `two_room` | Living room    | `Floor_Living`   | 0-3.4 × 0-4.4                             | 15.0 m² |
| `two_room` | Kitchen        | `Floor_Kitchen`  | 0-3.4 × 4.4-6.0 (open to the living room) | 5.4 m²  |
| `two_room` | Hall           | `Floor_Hall`     | 3.4-4.6 × 3.2-6.0 and 4.6-7.4 × 3.2-4.2   | 6.2 m²  |
| `two_room` | Bathroom       | `Floor_Bathroom` | 4.6-7.4 × 4.2-6.0                         | 5.0 m²  |
| `two_room` | Bedroom        | `Floor_Bedroom`  | 3.4-7.4 × 0-3.2                           | 12.8 m² |
| `two_room` | Second bedroom | `Floor_Bedroom2` | 7.4-10.0 × 0-6.0                          | 15.6 m² |

The studio's sleeping corner is part of `Floor_Living` and `Furniture_Living`. Every room has one
`Floor_*` mesh and one merged `Furniture_*` mesh with the same suffix. The shell meshes are the
same as in the apartment: `Shell_Slab`, `Shell_Walls`, `Shell_Windows`, `Shell_FrontDoor`.

### Assets and cameras

Both templates have all seven assets, with the same names, the same material setup (one
`THREE.Group` per asset, one child mesh per material) and the origin at the bounding-box centre.

| Object              | `studio` centre (x, y, z)                     | `two_room` centre (x, y, z)                   |
| ------------------- | --------------------------------------------- | --------------------------------------------- |
| `Asset_Boiler`      | 4.03, 3.71, 1.48 (kitchenette, east wall)     | 2.71, 5.83, 1.48 (kitchen, north wall)        |
| `Asset_WaterHeater` | 0.42, 5.76, 1.50 (bathroom, above the toilet) | 6.30, 5.76, 1.50 (bathroom, above the toilet) |
| `Asset_Radiator`    | 1.83, 4.10, 0.41 (living, bathroom partition) | 3.30, 0.72, 0.41 (living, bedroom partition)  |
| `Asset_Router`      | 1.20, 3.91, 0.64 (TV stand)                   | 3.09, 2.60, 0.64 (TV stand)                   |
| `Asset_Stopcock`    | 1.02, 5.91, 0.26 (bathroom)                   | 5.78, 5.91, 0.26 (bathroom)                   |
| `Asset_KeyBox`      | 3.66, 5.95, 1.35 (entrance, east of the door) | 3.60, 5.95, 1.35 (hall, west of the door)     |
| `Asset_Riser`       | 0.85, 5.92, 1.12                              | 5.60, 5.92, 1.12                              |

Cameras, as in the apartment: `Cam_Unit` (orthographic, true isometric from the south-west;
ortho scale 9.0 for `studio`, 13.2 for `two_room`), `Cam_Fault_Bathroom` (orthographic crop in the
same direction, so unit to bathroom is a pure zoom; ortho scale 3.6 and 4.2) and
`Cam_Technician_Entrance` (perspective, 30 mm, at the front door and the key box).

### Files

A run without `--textured` writes these to `frontend/web/public/models/templates/<template>/`. They
are not committed on `main`; the landing page draws the textured look (next section). The sizes
are from the `feat/apartment-templates` branch:

| File                          | `studio`    | `two_room`  | What it is                                                         |
| ----------------------------- | ----------- | ----------- | ------------------------------------------------------------------ |
| `<t>.glb`                     | 167,916 B   | 237,960 B   | Clean ops: flat colours, no textures, cameras, no lights           |
| `<t>_unit.png`                | 268,203 B   | 293,993 B   | `Cam_Unit` still, 960 x 720, transparent                           |
| `<t>_fault_bathroom.png`      | 273,537 B   | 353,661 B   | `Cam_Fault_Bathroom` still                                         |
| `<t>_technician_entrance.png` | 232,453 B   | 309,899 B   | `Cam_Technician_Entrance` still                                    |
| `<t>_baked.glb`               | 265,648 B   | 379,152 B   | Baked dollhouse: same meshes and names, lightmap UVs on TEXCOORD_1 |
| `<t>_lightmap.png`            | 1,325,488 B | 1,393,037 B | 2048² sRGB lightmap, referenced by `<t>_baked.glb` (relative URI)  |
| `<t>_baked_unit.png`          | 379,489 B   | 384,973 B   | `Cam_Unit` still of the baked look                                 |

The flat GLB is the same kind of file as `apartment.glb`. The PNG stills have no text chunks
(render stamps are off).

### Loading the baked look

The baked GLB embeds no image. Its one image has `uri: "<t>_lightmap.png"`, so `GLTFLoader`
fetches it from the same directory as the GLB. That keeps the strict CSP (`default-src 'self'`):
images embedded in a GLB would be decoded through `blob:` URLs, which the CSP blocks.

glTF has no lightmap slot, so the lightmap sits in each material's `occlusionTexture` with
`texCoord: 1`. `GLTFLoader` loads it as `material.aoMap` on `channel = 1`, as linear data. Move it
to `lightMap`, mark it sRGB, scale it by 1.5 and draw the meshes without scene lights:

```ts
import { Mesh, MeshLambertMaterial, MeshStandardMaterial, SRGBColorSpace } from "three";

const LIGHT_SCALE = 1.5; // the lightmap stores lighting / 1.5, so bright spots fit in 8 bits
const converted = new Map<MeshStandardMaterial, MeshLambertMaterial>();

gltf.scene.traverse((object) => {
  if (!(object instanceof Mesh) || !(object.material instanceof MeshStandardMaterial)) return;
  const source = object.material;
  let target = converted.get(source);
  if (!target) {
    const lightMap = source.aoMap; // channel 1 = TEXCOORD_1, set by GLTFLoader
    if (lightMap) lightMap.colorSpace = SRGBColorSpace;
    target = new MeshLambertMaterial({
      name: source.name,
      color: source.color,
      lightMap,
      lightMapIntensity: LIGHT_SCALE * Math.PI, // three.js divides lightmaps by PI
      emissive: source.emissive,
      emissiveIntensity: source.emissiveIntensity,
    });
    converted.set(source, target);
  }
  object.material = target;
});
// No lights needed. An AmbientLight or HemisphereLight would add on top of the bake.
```

`MeshLambertMaterial` drops metalness. That is intended: with a lightmap and no environment map, a
metallic `MeshStandardMaterial` renders black. Per pixel the result is
`baseColor x lightmap x 1.5 + emissive`, the same formula as `<t>_baked_unit.png`. Use
`renderer.outputColorSpace = SRGBColorSpace` and `NoToneMapping`, as the stills use Blender's
"Standard" view transform.

The bake light is a low warm sun from the south-east, a lavender sky, a cool overhead area fill and
warm point lights at the floor lamp and the bedside lamps. Cycles bakes direct and indirect diffuse
plus a 0.35 m AO pass, multiplied in at 55 %. The same setup made the look exploration in draft
PR #34; `lightmap.py` is that code, with the light positions passed in per template.

## Textured dollhouse

The landing page (`/`) draws the "Textured dollhouse" look chosen in PR #40 for every unit of the
demo building: the hero apartment on the riser (Units 1, 4, 7), the two-room flat (Units 2, 5, 8)
and the studio (Units 3, 6, 9). The files are in `frontend/web/public/models/textured/`:

| File                          | Bytes     | What it is                                         |
| ----------------------------- | --------- | -------------------------------------------------- |
| `apartment_textured.glb`      | 320,672   | Hero apartment, 7.9 m wide outside                 |
| `two_room_textured.glb`       | 379,780   | Two-room flat, 10.4 m wide                         |
| `studio_textured.glb`         | 266,280   | Studio, 4.6 m wide                                 |
| `apartment_lightmap.png`      | 1,504,235 | 2048² lightmap of the apartment                    |
| `two_room_lightmap.png`       | 1,393,037 | 2048² lightmap of the two-room flat                |
| `studio_lightmap.png`         | 1,325,488 | 2048² lightmap of the studio                       |
| `apartment_lightmap_1024.png` | 522,842   | The apartment lightmap at 1024², for small screens |
| `two_room_lightmap_1024.png`  | 518,319   | The two-room lightmap at 1024²                     |
| `studio_lightmap_1024.png`    | 482,150   | The studio lightmap at 1024²                       |
| `apartment_planks.png`        | 7,077     | Oak planks, 512², one repeat = 2 m                 |
| `apartment_tiles.png`         | 5,439     | Bathroom tiles, 512², one repeat = 1.2 m           |
| `apartment_fabric.png`        | 24,185    | Plain weave, 512², one repeat = 0.5 m              |

All three GLBs name the same three detail textures, so a browser fetches each once.

- **No embedded images.** A GLB holds geometry and materials only and names its images by
  relative URI. The production CSP is `default-src 'self'` without `blob:`, and `GLTFLoader` reads
  an image embedded in a GLB through a `blob:` URL; the policy blocks it, and the loader then
  builds the material without the image and reports no error. `loader.loadAsync(url)` resolves
  the URIs against the model's folder, so every image is a same-origin PNG fetch.
- **Lightmap.** As in [Loading the baked look](#loading-the-baked-look), plus the detail texture
  as `map`. Per pixel: base colour x detail texture x lightmap x 1.5 + emissive
  (`frontend/web/src/landing/scene.ts`).
- **Small screens.** Under `(max-width: 768px), (pointer: coarse)` the scene rewrites
  `*_lightmap.png` to `*_lightmap_1024.png` with `LoadingManager.setURLModifier`. The UVs are the
  same; only the file is smaller.

`frontend/web/src/landing/models.test.ts` checks every GLB: the parts a guest can mark exist, every
material has its lightmap on the second UV set, and every image is a PNG in that folder with a
1024 px lightmap beside it.

Rebuild from the repo root (Blender 5.2; on macOS `/Applications/Blender.app/Contents/MacOS/Blender`):

```sh
blender -b --factory-startup -P frontend/assets3d/bake_variants.py -- --no-stills
blender -b --factory-startup -P frontend/assets3d/build_templates.py -- --template two_room --textured
blender -b --factory-startup -P frontend/assets3d/build_templates.py -- --template studio --textured
blender -b --factory-startup -P frontend/assets3d/downscale_lightmaps.py
```

`--textured` bakes the template's lightmap as without it, then adds the detail textures of
`bake_variants.py` (the same seeds, so the same PNG bytes) with UVs scaled to each texture's
repeat, and writes only the textured GLB and its lightmap. The bakes run on the CPU with a fixed
seed and give the same bytes on every run. `bake_variants.py` also writes the flat, AO and baked
looks of the PR #40 comparison; they are git-ignored. `downscale_lightmaps.py` averages each
2 x 2 block of every `*_lightmap.png` in linear light and writes `*_lightmap_1024.png`; two runs
give the same bytes.

## Build log

Built by Claude Code driving Blender 5.2 over the Blender MCP add-on, one layer at a time, with a
render check after each layer. No asset libraries or AI generation were used.

1. Shell: slab, per-room floors, walls with door and window openings, cut walls with dark caps.
   The first render was washed out (AgX view transform, strong lights); switched to the
   `Standard` view transform and lowered the sun and fills.
2. Lighting and cameras: sun from the south-west, two soft area fills, world at 0.6.
3. Furniture: merged per room. A tall wardrobe hid the bedroom in the isometric view and was
   replaced with a low dresser; a hall coat and coat rail read as floating beams in the entrance
   view and were removed.
4. Assets: seven named meshes. The stopcock and riser sit on the north bathroom wall because the
   cut partitions hide anything low near the south and west sides of a room.
5. Cameras tuned until each close-up framed its subject (bathroom fixtures; door and key box).
6. Export: GLB 200 KB. PNG stills first came out at 660-790 KB at 1200 x 900; render dither
   noise was most of that. Dither off, 128 samples and 960 x 720 bring them to 300-390 KB.
7. Review fixes (PR #23): render stamps off (the PNGs had the local file path in text chunks),
   `.blend` no longer committed, walls 0.86 to 0.70 and blue-grey tile, fills and world down
   about 35 %, `Cam_Unit` target raised and ortho scale 11 to 11.5 so the north corner is not
   clipped, bathroom close-up changed from a 24 mm perspective to an orthographic crop, floor
   split per room, wall caps inset below 2.5 m, TV lowered below the cut partition. GLB 202 KB,
   stills 277-362 KB.

### Templates

Built by Claude Code with headless Blender runs of `build_templates.py`. Every still was checked
with the Blender MCP `look` tool. No asset libraries or AI generation were used.

1. Layouts first with `--no-bake`. In the first studio render, the shower glass stood between the
   camera and the riser, so the shower moved to the bathroom's north-east corner. In the first
   two-room render, the hall partition sat 0.2 m from the riser and hid the stopcock, so the hall
   moved west and the bathroom wall is now 1.0 m from the riser, as in the apartment.
2. The baked glTF first came out as `.gltf` + `.bin`. `oxfmt` reformats `.gltf` JSON, so the
   committed file could never match a rebuild. The build now packs JSON and buffer into one GLB
   and leaves the lightmap as an external PNG.
3. The first baked studio still was 401 KB. The lightmap now gets two 3 x 3 smoothing passes
   inside each UV island instead of one: the baked stills are 379-385 KB and the lightmaps are
   about 1.3 MB each.
4. Two full runs per template gave the same bytes for all 14 output files.
