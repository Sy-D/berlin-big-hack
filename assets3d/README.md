# Hero apartment (3D)

One furnished apartment template for the Spare Key cutaway view (issue #16, design in #4). It is
modelled in Blender 5.2 from low-poly primitives and exported as glTF for the web app.

| File                 | What it is                                                                        |
| -------------------- | --------------------------------------------------------------------------------- |
| `room_helpers.py`    | Small bpy helpers: `box`, `cyl`, `sphere`, `wall`, `mat`, `join`, cameras, lights |
| `build_apartment.py` | Builds the whole scene in layers, exports GLB and stills                          |

Outputs in `apps/web/public/models/`:

| File                                | Size limit | Notes                                                                           |
| ----------------------------------- | ---------- | ------------------------------------------------------------------------------- |
| `apartment.glb`                     | 3 MB       | glTF binary, no Draco, no KTX2, no textures, Y-up, cameras included, lights not |
| `apartment_unit.png`                | 400 KB     | `Cam_Unit`, 960 x 720, transparent background                                   |
| `apartment_fault_bathroom.png`      | 400 KB     | `Cam_Fault_Bathroom`                                                            |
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
room. A dark cap on each wall top makes the cut edges read at small sizes. One storey is 2.75 m
(0.25 m slab + 2.5 m room).

## Named objects

Each asset is a separate mesh with its origin at its bounding-box centre. Positions are Blender
world coordinates (glTF: x, z, -y).

| Object              | Room          | Centre (x, y, z) | Note                                                                                 |
| ------------------- | ------------- | ---------------- | ------------------------------------------------------------------------------------ |
| `Asset_Boiler`      | Kitchen       | 2.71, 5.83, 1.48 | Wall-hung gas boiler with pipes, north wall                                          |
| `Asset_WaterHeater` | Bathroom      | 7.22, 4.30, 1.50 | Hot-water tank above the toilet, east wall                                           |
| `Asset_Radiator`    | Living room   | 4.49, 0.72, 0.41 | Panel radiator on the living/bedroom wall                                            |
| `Asset_Router`      | Living room   | 4.29, 2.60, 0.64 | On the TV stand, green status LED                                                    |
| `Asset_Stopcock`    | Bathroom      | 5.78, 5.91, 0.26 | Red-lever valve on a branch off the riser                                            |
| `Asset_KeyBox`      | Entrance hall | 4.33, 5.95, 1.35 | Key safe beside the front door                                                       |
| `Asset_Riser`       | Bathroom      | 5.60, 5.92, 1.12 | Copper riser, z -0.25 to 2.5: exactly one storey, so copies stack through a building |

Other meshes: `Shell_Floor`, `Shell_Walls`, `Shell_Windows`, `Shell_FrontDoor`, and one merged
mesh per room: `Furniture_Living`, `Furniture_Kitchen`, `Furniture_Hall`, `Furniture_Bathroom`,
`Furniture_Bedroom`.

Cameras: `Cam_Unit` (orthographic, true isometric from the south-west, 35.26° elevation),
`Cam_Fault_Bathroom` (perspective into the bathroom), `Cam_Technician_Entrance` (perspective at
the front door and key box). Lights (one sun, two area fills, sky-coloured world) are not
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
