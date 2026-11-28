# Hero apartment (3D)

One furnished apartment template for the Spare Key cutaway view (issue #16, design in #4). It is
modelled in Blender 5.2 from low-poly primitives and exported as glTF for the web app.

| File                 | What it is                                                                        |
| -------------------- | --------------------------------------------------------------------------------- |
| `room_helpers.py`    | Small bpy helpers: `box`, `cyl`, `sphere`, `wall`, `mat`, `join`, cameras, lights |
| `build_apartment.py` | Builds the whole scene in layers, exports GLB and stills                          |
| `bake_variants.py`   | Bakes look variants (AO, lightmap, textured) of the same scene for comparison     |

Outputs in `apps/web/public/models/`:

| File                                | Size limit | Notes                                                                           |
| ----------------------------------- | ---------- | ------------------------------------------------------------------------------- |
| `apartment.glb`                     | 3 MB       | glTF binary, no Draco, no KTX2, no textures, Y-up, cameras included, lights not |
| `apartment_unit.png`                | 400 KB     | `Cam_Unit`, 960 x 720, transparent background                                   |
| `apartment_fault_bathroom.png`      | 400 KB     | `Cam_Fault_Bathroom`, 960 x 720, transparent background                         |
| `apartment_technician_entrance.png` | 400 KB     | `Cam_Technician_Entrance`                                                       |

## Rebuild

From the repo root, with Blender 5.2 on the path:

```sh
blender -b --factory-startup -P assets3d/build_apartment.py
```

This rebuilds the scene from nothing and overwrites the GLB and the three PNGs (about 7 s). Add
`-- --no-stills` to skip the renders. Add `-- --save-blend` to also write `assets3d/apartment.blend`
for editing by hand. The `.blend` is git-ignored because Blender stores local directory paths in
it. Render stamps are switched off, so the PNGs carry no text metadata (no file path, no date).

In a running Blender (Blender MCP), call the layers one at a time to check each step:

```python
import runpy
ns = runpy.run_path("assets3d/build_apartment.py", run_name="layers")
ns["h"].reset_scene()
ns["shell"]()                 # then look
ns["lighting_and_cameras"]()  # then look through Cam_Unit
ns["furniture"]()             # then look
ns["assets"]()                # then look
ns["export"]()
```

## Look variants

`bake_variants.py` rebuilds the scene with `build_apartment.py` and writes four GLBs of the same
geometry and names to `apps/web/public/models/variants/`: flat (a copy of `apartment.glb`), AO in
vertex colours, a Cycles-baked lightmap, and the lightmap plus small tiling textures. The two
lightmapped GLBs hold geometry and materials only. Their images are separate PNGs in the same
folder, named by relative URI, so the web app can load them under its Content Security Policy.
Both GLBs reference the same `apartment_lightmap.png`. The script also writes one `Cam_Unit` still
per variant to `assets3d/variants/`. How to load each variant in three.js and its byte size:
`apps/web/public/models/variants/README.md`.

```sh
blender -b --factory-startup -P assets3d/bake_variants.py
```

This takes about 11 minutes on an M3 Max CPU, mostly the 2048² lightmap at 512 samples. Add
`-- --gpu` to bake on the GPU (about 2 minutes). GPU bakes differ between runs by one 8-bit step in
a few texels, so the committed files come from the CPU, which gives the same bytes on every run.
Add `-- --no-stills` to skip the renders. Like `build_apartment.py`, it writes no `.blend`, and
its PNGs carry no text chunks. The GLBs hold relative image URIs only, and no path or date.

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
