"""Build the Spare Key hero apartment (issue #16) inside Blender 5.2.

Run headless from the repo root:
    blender -b --factory-startup -P assets3d/build_apartment.py
Add `-- --no-stills` to skip the renders and `-- --save-blend` to also write
assets3d/apartment.blend (git-ignored: Blender stores local paths in it).
or inside a running Blender (Blender MCP): runpy.run_path(".../assets3d/build_apartment.py",
run_name="__main__"). Each layer is also callable on its own (shell, lighting_and_cameras,
furniture, assets, export).

Plan (metres, Z up, origin at the south-west inner corner, ~45 m2):
    living + kitchenette  x 0.0-4.6, y 0.0-3.6 plus x 0.0-3.0, y 3.6-6.0   23.8 m2
    entrance hall         x 3.0-4.6, y 3.6-6.0                              3.8 m2
    bathroom              x 4.6-7.5, y 3.6-6.0                              7.0 m2
    bedroom               x 4.6-7.5, y 0.0-3.6                             10.4 m2
The north (y = 6) and east (x = 7.5) walls are full height; the south and west walls are cut
open for the isometric view. One storey is 2.75 m (slab 0.25 + room 2.5), so Asset_Riser
spans exactly one storey and stacks through a building.
"""

import math
import sys
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import importlib  # noqa: E402

import room_helpers as h  # noqa: E402

importlib.reload(h)

MODELS = HERE.parent / "apps" / "web" / "public" / "models"
BLEND = HERE / "apartment.blend"

WALL_H = 2.5  # full-height back walls
CUT_H = 1.1  # interior partitions, cut down like a Sims "walls cut" view
OPEN_H = 0.3  # stub of the two open (camera-side) walls
SLAB = 0.25
EXT = 0.2  # exterior wall thickness
INT = 0.1  # interior wall thickness
DOOR_H = 2.1

# Calm modern palette: name -> (linear RGB, roughness, metallic, emission strength).
P = {
    "slab": ((0.42, 0.42, 0.42), 0.8, 0.0, 0.0),
    "oak": ((0.62, 0.45, 0.29), 0.6, 0.0, 0.0),
    "tile": ((0.48, 0.55, 0.60), 0.4, 0.0, 0.0),
    "stone": ((0.55, 0.53, 0.50), 0.6, 0.0, 0.0),
    # Mid-tone walls and a blue-grey tile keep white fixtures and highlights readable.
    "wall": ((0.70, 0.67, 0.62), 0.8, 0.0, 0.0),
    "cap": ((0.16, 0.16, 0.17), 0.8, 0.0, 0.0),
    "glass": ((0.55, 0.70, 0.78), 0.08, 0.0, 0.0),
    "door": ((0.20, 0.28, 0.27), 0.5, 0.0, 0.0),
    "brass": ((0.80, 0.60, 0.30), 0.3, 1.0, 0.0),
    "sofa": ((0.30, 0.40, 0.33), 0.9, 0.0, 0.0),
    "cushion": ((0.45, 0.55, 0.46), 0.9, 0.0, 0.0),
    "rug": ((0.75, 0.68, 0.55), 1.0, 0.0, 0.0),
    "walnut": ((0.28, 0.17, 0.10), 0.6, 0.0, 0.0),
    "light_wood": ((0.70, 0.55, 0.38), 0.6, 0.0, 0.0),
    "front": ((0.36, 0.44, 0.52), 0.5, 0.0, 0.0),
    "counter": ((0.80, 0.80, 0.78), 0.4, 0.0, 0.0),
    "white": ((0.88, 0.88, 0.87), 0.45, 0.0, 0.0),
    "porcelain": ((0.90, 0.90, 0.89), 0.25, 0.0, 0.0),
    "black": ((0.03, 0.03, 0.035), 0.25, 0.0, 0.0),
    "steel": ((0.62, 0.63, 0.64), 0.35, 1.0, 0.0),
    "linen": ((0.85, 0.82, 0.74), 0.9, 0.0, 0.0),
    "bedding": ((0.78, 0.80, 0.82), 0.9, 0.0, 0.0),
    "throw": ((0.65, 0.38, 0.26), 1.0, 0.0, 0.0),
    "leaf": ((0.17, 0.33, 0.18), 0.8, 0.0, 0.0),
    "pot": ((0.55, 0.32, 0.22), 0.7, 0.0, 0.0),
    "charcoal": ((0.08, 0.085, 0.09), 0.6, 0.0, 0.0),
    "copper": ((0.72, 0.40, 0.24), 0.35, 0.8, 0.0),
    "valve_red": ((0.62, 0.08, 0.06), 0.4, 0.0, 0.0),
    "led_green": ((0.10, 0.90, 0.30), 0.4, 0.0, 4.0),
    "display": ((0.10, 0.45, 0.80), 0.4, 0.0, 2.0),
}


def m(name):
    color, roughness, metallic, glow = P[name]
    return h.mat(
        name.capitalize(), color, roughness, metallic,
        emission=color if glow else None, emission_strength=glow,
    )


# --------------------------------------------------------------------------- layer 1: shell
def shell():
    coll = h.collection("Shell")
    h.box("Shell_Slab", -EXT, -EXT, -SLAB, 7.5 + EXT, 6.0 + EXT, -0.02, m("slab"), coll)
    # One floor mesh per room, so the web app can tint a single room as a highlight.
    h.box("Floor_Living", 0, 0, -0.02, 4.6, 3.6, 0, m("oak"), coll)
    h.box("Floor_Kitchen", 0, 3.6, -0.02, 3.0, 6.0, 0, m("oak"), coll)
    h.box("Floor_Hall", 3.0, 3.6, -0.02, 4.6, 6.0, 0, m("stone"), coll)
    h.box("Floor_Bathroom", 4.6, 3.6, -0.02, 7.5, 6.0, 0, m("tile"), coll)
    h.box("Floor_Bedroom", 4.6, 0, -0.02, 7.5, 3.6, 0, m("oak"), coll)

    wall, cap = m("wall"), m("cap")
    walls = []
    # Back walls, full height. North: kitchen window and the front door.
    walls += h.wall(
        "north", "x", 6.0 + EXT / 2, -EXT, 7.5 + EXT, EXT, WALL_H, wall, coll,
        openings=[(1.0, 0.9, 1.05, 2.0), (3.35, 0.95, 0.0, DOOR_H)], cap=cap,
    )
    # East: bedroom window.
    walls += h.wall(
        "east", "y", 7.5 + EXT / 2, -EXT, 6.0, EXT, WALL_H, wall, coll,
        openings=[(0.5, 1.2, 0.8, 2.1)], cap=cap,
    )
    # Open camera-side walls, cut to a stub.
    walls += h.wall("south", "x", -EXT / 2, -EXT, 7.5, EXT, OPEN_H, wall, coll, cap=cap)
    walls += h.wall("west", "y", -EXT / 2, 0.0, 6.0, EXT, OPEN_H, wall, coll, cap=cap)
    # Interior partitions, cut down.
    walls += h.wall("kitchen_hall", "y", 3.0, 3.6, 6.0, INT, CUT_H, wall, coll, cap=cap)
    walls += h.wall(
        "living_hall", "x", 3.6, 3.0, 4.6, INT, CUT_H, wall, coll,
        openings=[(0.15, 0.9, 0.0, DOOR_H)], cap=cap,
    )
    walls += h.wall(
        "spine", "y", 4.6, 0.0, 6.0, INT, CUT_H, wall, coll,
        openings=[(2.65, 0.8, 0.0, DOOR_H), (4.0, 0.8, 0.0, DOOR_H)], cap=cap,
    )
    walls += h.wall("bed_bath", "x", 3.6, 4.6, 7.5, INT, CUT_H, wall, coll, cap=cap)
    h.join("Shell_Walls", walls)

    glass = m("glass")
    h.join(
        "Shell_Windows",
        [
            # Kitchen window (north) and bedroom window (east), with sills.
            h.box("win_k", 1.0 - EXT, 6.08, 1.05, 1.9 - EXT, 6.12, 2.0, glass, coll),
            h.box("sill_k", 0.78, 5.95, 1.0, 1.72, 6.05, 1.05, m("white"), coll),
            h.box("win_b", 7.58, 0.3, 0.8, 7.62, 1.5, 2.1, glass, coll),
            h.box("sill_b", 7.42, 0.28, 0.75, 7.52, 1.52, 0.8, m("white"), coll),
        ],
    )

    door = m("door")
    h.join(
        "Shell_FrontDoor",
        [
            h.box("leaf", 3.17, 6.05, 0.0, 4.08, 6.1, 2.08, door, coll),
            h.cyl("handle", 3.98, 6.0, 0.98, 1.02, 0.05, m("brass"),
                  coll, axis="Y"),
        ],
    )


# ------------------------------------------------------------- layer 2: lights and cameras
def lighting_and_cameras():
    scene = bpy.context.scene
    lights = h.collection("Lights")
    h.sun("Sun", (48, 0, -38), 2.2, angle_deg=6, coll=lights)
    h.area("Fill_Living", (2.2, 2.4, 3.6), 4.0, 50, coll=lights)
    h.area("Fill_Back", (5.8, 4.6, 3.6), 3.0, 38, coll=lights)

    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.78, 0.83, 0.90, 1.0)
    bg.inputs["Strength"].default_value = 0.4

    cams = h.collection("Cameras")

    def iso(target, d=30.0):
        """Camera position for a true isometric view (35.264 deg elevation) from the south-west."""
        elev = math.atan(1 / math.sqrt(2))
        return (
            target[0] - d * math.cos(elev) / math.sqrt(2),
            target[1] - d * math.cos(elev) / math.sqrt(2),
            target[2] + d * math.sin(elev),
        )

    centre = (3.75, 3.0, 1.0)
    h.camera("Cam_Unit", iso(centre), centre, ortho_scale=11.5, coll=cams)
    # Orthographic crop in the Cam_Unit direction, so unit -> bathroom is a pure zoom.
    bath = (6.15, 4.95, 1.2)  # raised so the riser top fits and less of the bedroom shows
    h.camera("Cam_Fault_Bathroom", iso(bath), bath, ortho_scale=4.0, coll=cams)
    h.camera("Cam_Technician_Entrance", (3.75, 2.7, 2.0), (3.95, 5.9, 1.05), lens=30, coll=cams)
    scene.camera = bpy.data.objects["Cam_Unit"]

    render = scene.render
    try:
        render.engine = "BLENDER_EEVEE"
    except TypeError as err:
        print("engine:", err)
    # Stills are the mobile fallback: 960 x 720 keeps each PNG under 400 KB.
    render.resolution_x, render.resolution_y = 960, 720
    render.resolution_percentage = 100
    render.film_transparent = True
    render.dither_intensity = 0.0  # dither noise roughly doubles PNG size
    # "Standard" keeps the palette as authored (matches three.js sRGB output).
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError as err:
        print("view_transform:", err)
    eevee = scene.eevee
    if hasattr(eevee, "taa_render_samples"):
        eevee.taa_render_samples = 128
    if hasattr(eevee, "use_shadows"):
        eevee.use_shadows = True


# ---------------------------------------------------------------------- layer 3: furniture
def _legs(prefix, x0, y0, x1, y1, z1, material, coll, r=0.02, inset=0.05):
    return [
        h.cyl(f"{prefix}_leg{i}", x, y, 0.0, z1, r, material, coll, segments=8)
        for i, (x, y) in enumerate(
            [(x0 + inset, y0 + inset), (x1 - inset, y0 + inset),
             (x0 + inset, y1 - inset), (x1 - inset, y1 - inset)]
        )
    ]


def _chair(prefix, x0, y0, back_side, coll):
    wood = m("light_wood")
    x1, y1 = x0 + 0.42, y0 + 0.42
    parts = [h.box(f"{prefix}_seat", x0, y0, 0.43, x1, y1, 0.47, wood, coll)]
    if back_side == "west":
        parts.append(h.box(f"{prefix}_back", x0, y0, 0.47, x0 + 0.04, y1, 0.88, wood, coll))
    else:
        parts.append(h.box(f"{prefix}_back", x1 - 0.04, y0, 0.47, x1, y1, 0.88, wood, coll))
    parts += _legs(prefix, x0, y0, x1, y1, 0.43, wood, coll, r=0.015, inset=0.03)
    return parts


def _plant(prefix, x, y, coll, scale=1.0):
    return [
        h.cyl(f"{prefix}_pot", x, y, 0.0, 0.38 * scale, 0.16 * scale, m("pot"), coll),
        h.sphere(f"{prefix}_leaf", x, y, 0.72 * scale, 0.34 * scale, m("leaf"),
                 coll),
    ]


def furniture():
    coll = h.collection("Furniture")
    sofa, cushion, walnut = m("sofa"), m("cushion"), m("walnut")

    living = [
        h.box("rug", 0.9, 0.7, 0.0, 3.4, 2.9, 0.015, m("rug"), coll),
        # Sofa against the open west side, facing east.
        h.box("sofa_base", 0.2, 0.9, 0.05, 1.1, 2.9, 0.42, sofa, coll),
        h.box("sofa_back", 0.2, 0.9, 0.42, 0.42, 2.9, 0.85, sofa, coll),
        h.box("sofa_arm_s", 0.42, 0.9, 0.42, 1.1, 1.08, 0.62, sofa, coll),
        h.box("sofa_arm_n", 0.42, 2.72, 0.42, 1.1, 2.9, 0.62, sofa, coll),
        h.box("cush_a", 0.44, 1.1, 0.42, 1.06, 1.89, 0.52, cushion, coll),
        h.box("cush_b", 0.44, 1.91, 0.42, 1.06, 2.7, 0.52, cushion, coll),
        h.box("sofa_throw", 0.42, 2.25, 0.52, 0.9, 2.62, 0.55, m("throw"), coll),
        # Coffee table.
        h.box("ct_top", 1.6, 1.45, 0.36, 2.45, 2.35, 0.4, walnut, coll),
        *_legs("ct", 1.6, 1.45, 2.45, 2.35, 0.36, walnut, coll),
        # TV stand and wall-mounted TV on the spine wall, below the 1.1 m cut.
        h.box("tv_stand", 4.1, 1.3, 0.05, 4.55, 2.9, 0.5, m("light_wood"), coll),
        h.box("tv", 4.5, 1.55, 0.55, 4.55, 2.65, 1.1, m("black"), coll),
        # Floor lamp.
        h.cyl("lamp_base", 0.45, 3.25, 0.0, 0.03, 0.15, m("charcoal"), coll),
        h.cyl("lamp_pole", 0.45, 3.25, 0.03, 1.45, 0.015, m("charcoal"), coll, segments=8),
        h.cyl("lamp_shade", 0.45, 3.25, 1.35, 1.62, 0.19, m("linen"), coll),
        *_plant("plant_l", 0.4, 0.4, coll),
        *_plant("plant_tv", 4.3, 0.95, coll, scale=0.6),
    ]
    h.join("Furniture_Living", living)

    front, counter, white = m("front"), m("counter"), m("white")
    steel = m("steel")
    kitchen = [
        h.box("fridge", 0.05, 5.35, 0.0, 0.68, 6.0, 1.95, white, coll),
        h.box("fridge_split", 0.05, 5.34, 1.2, 0.68, 5.35, 1.22, m("steel"), coll),
        h.box("base_units", 0.7, 5.42, 0.08, 2.95, 6.0, 0.86, front, coll),
        h.box("plinth", 0.7, 5.47, 0.0, 2.95, 6.0, 0.08, m("charcoal"), coll),
        h.box("worktop", 0.68, 5.38, 0.86, 2.95, 6.0, 0.9, counter, coll),
        h.box("sink", 1.0, 5.5, 0.88, 1.6, 5.88, 0.905, steel, coll),
        h.cyl("tap", 1.3, 5.92, 0.9, 1.12, 0.015, steel, coll, segments=8),
        h.box("hob", 1.85, 5.5, 0.9, 2.4, 5.92, 0.91, m("black"), coll),
        h.box("upper_units", 1.8, 5.65, 1.45, 2.42, 6.0, 2.15, front, coll),
        # Dining table with two chairs.
        h.box("table_top", 1.0, 4.1, 0.72, 1.85, 4.95, 0.76, m("light_wood"), coll),
        *_legs("table", 1.0, 4.1, 1.85, 4.95, 0.72, m("light_wood"), coll),
        *_chair("chair_w", 0.5, 4.32, "west", coll),
        *_chair("chair_e", 1.93, 4.32, "east", coll),
    ]
    h.join("Furniture_Kitchen", kitchen)

    hall = [
        h.box("doormat", 3.3, 5.35, 0.0, 4.0, 5.95, 0.012, m("charcoal"), coll),
        h.box("shoe_cab", 3.05, 4.0, 0.05, 3.4, 5.3, 0.9, m("light_wood"), coll),
    ]
    h.join("Furniture_Hall", hall)

    porcelain = m("porcelain")
    glass = m("glass")
    bath = [
        # Vanity with basin and mirror (north wall, west end).
        h.box("vanity", 4.75, 5.55, 0.45, 5.45, 6.0, 0.82, walnut, coll),
        h.box("basin", 4.8, 5.58, 0.82, 5.4, 5.97, 0.92, porcelain, coll),
        h.cyl("btap", 5.1, 5.93, 0.92, 1.05, 0.012, steel, coll, segments=8),
        h.box("mirror", 4.82, 5.98, 1.2, 5.38, 6.0, 1.85, glass, coll),
        # Washing machine.
        h.box("washer", 6.0, 5.4, 0.0, 6.45, 6.0, 0.85, white, coll),
        h.cyl("washer_door", 6.225, 5.38, 0.45, 0.47, 0.15, m("charcoal"), coll, axis="Y"),
        # Shower in the north-east corner.
        h.box("shower_tray", 6.5, 5.0, 0.0, 7.5, 6.0, 0.06, porcelain, coll),
        h.box("shower_glass", 6.5, 5.0, 0.06, 6.52, 6.0, 2.0, glass, coll),
        h.cyl("shower_head", 7.0, 5.92, 1.95, 2.0, 0.09, steel, coll),
        # Toilet on the east wall.
        h.cyl("wc_bowl", 7.12, 4.3, 0.0, 0.4, 0.19, porcelain, coll),
        h.box("wc_tank", 7.32, 4.1, 0.3, 7.5, 4.5, 0.8, porcelain, coll),
        h.box("bath_mat", 5.3, 4.2, 0.0, 6.1, 4.7, 0.012, m("linen"), coll),
    ]
    h.join("Furniture_Bathroom", bath)

    bedding, linen = m("bedding"), m("linen")
    bed = [
        h.box("bed_frame", 5.6, 1.55, 0.05, 7.1, 3.55, 0.35, m("light_wood"), coll),
        h.box("headboard", 5.6, 3.47, 0.05, 7.1, 3.55, 1.0, m("light_wood"), coll),
        h.box("mattress", 5.65, 1.6, 0.35, 7.05, 3.47, 0.55, bedding, coll),
        h.box("duvet", 5.62, 1.57, 0.5, 7.08, 2.8, 0.6, linen, coll),
        h.box("blanket", 5.61, 1.57, 0.55, 7.09, 1.95, 0.62, m("throw"), coll),
        h.box("pillow_a", 5.75, 3.0, 0.55, 6.3, 3.4, 0.68, m("white"), coll),
        h.box("pillow_b", 6.4, 3.0, 0.55, 6.95, 3.4, 0.68, m("white"), coll),
        h.box("night_a", 5.15, 3.1, 0.0, 5.55, 3.5, 0.5, walnut, coll),
        h.box("night_b", 7.13, 3.1, 0.0, 7.45, 3.5, 0.5, walnut, coll),
        h.cyl("lamp_a", 5.35, 3.3, 0.5, 0.75, 0.08, linen, coll),
        # Low dresser, so the cut-away view still sees the bed.
        h.box("dresser", 4.66, 0.3, 0.06, 5.1, 1.5, 0.8, m("white"), coll),
        h.box("dresser_plinth", 4.68, 0.32, 0.0, 5.08, 1.48, 0.06, walnut, coll),
        h.box("dresser_gap", 5.1, 0.3, 0.42, 5.105, 1.5, 0.44, m("charcoal"), coll),
        h.box("bed_rug", 5.4, 0.6, 0.0, 7.2, 1.45, 0.012, m("rug"), coll),
        *_plant("plant_b", 7.2, 0.25, coll, scale=0.8),
    ]
    h.join("Furniture_Bedroom", bed)


# ------------------------------------------------------------------------- layer 4: assets
def assets():
    coll = h.collection("Assets")
    white, charcoal = m("white"), m("charcoal")
    steel = m("steel")
    copper = m("copper")

    def asset(name, parts):
        obj = h.join(name, parts)
        h.set_origin_to_geometry(obj)
        return obj

    # Wall-hung gas boiler in the kitchen, next to the upper units (north wall).
    asset(
        "Asset_Boiler",
        [
            h.box("boiler_body", 2.5, 5.68, 1.3, 2.92, 6.0, 2.05, white, coll),
            h.box("boiler_panel", 2.55, 5.67, 1.38, 2.87, 5.68, 1.5, charcoal, coll),
            h.box("boiler_display", 2.62, 5.665, 1.42, 2.75, 5.67, 1.46,
                  m("display"), coll),
            *[h.cyl(f"boiler_pipe{i}", x, 5.9, 0.9, 1.3, 0.015, copper, coll, segments=8)
              for i, x in enumerate((2.58, 2.68, 2.78, 2.86))],
        ],
    )
    # Electric hot-water tank above the toilet (bathroom, east wall).
    asset(
        "Asset_WaterHeater",
        [
            h.cyl("wh_tank", 7.22, 4.3, 1.3, 2.15, 0.24, white, coll, segments=20),
            h.cyl("wh_cap", 7.22, 4.3, 1.25, 1.3, 0.12, charcoal, coll),
            h.cyl("wh_pipe_a", 7.18, 4.22, 0.85, 1.25, 0.015, copper, coll, segments=8),
            h.cyl("wh_pipe_b", 7.18, 4.38, 0.85, 1.25, 0.015, copper, coll, segments=8),
        ],
    )
    # Panel radiator in the living room, on the spine wall.
    ribs = [
        h.box(f"rad_rib{i}", 4.44, 0.3 + i * 0.1, 0.17, 4.47, 0.36 + i * 0.1, 0.73, white, coll)
        for i in range(9)
    ]
    asset(
        "Asset_Radiator",
        [
            h.box("rad_panel", 4.47, 0.27, 0.15, 4.54, 1.17, 0.75, white, coll),
            *ribs,
            h.cyl("rad_pipe_a", 4.5, 0.33, 0.0, 0.15, 0.012, steel, coll, segments=8),
            h.cyl("rad_pipe_b", 4.5, 1.11, 0.0, 0.15, 0.012, steel, coll, segments=8),
            h.cyl("rad_valve", 4.5, 1.11, 0.72, 0.82, 0.025, white, coll, segments=10),
        ],
    )
    # Wi-Fi router on the TV stand.
    asset(
        "Asset_Router",
        [
            h.box("router_body", 4.18, 2.45, 0.5, 4.4, 2.75, 0.56, charcoal, coll),
            h.box("router_led", 4.175, 2.52, 0.525, 4.18, 2.68, 0.535,
                  m("led_green"), coll),
            h.cyl("router_ant_a", 4.36, 2.49, 0.56, 0.78, 0.008, charcoal, coll, segments=6),
            h.cyl("router_ant_b", 4.36, 2.71, 0.56, 0.78, 0.008, charcoal, coll, segments=6),
        ],
    )
    # Main water stopcock on a branch off the riser (bathroom, north wall).
    red = m("valve_red")
    asset(
        "Asset_Stopcock",
        [
            h.cyl("sc_branch", 5.6, 5.93, 0.42, 0.42 + 0.35, 0.02, copper, coll, segments=10,
                  axis="X"),
            h.cyl("sc_body", 5.72, 5.93, 0.42, 0.42 + 0.1, 0.04, m("brass"), coll, segments=12, axis="X"),
            h.cyl("sc_stem", 5.77, 5.93, 0.42, 0.5, 0.008, steel, coll, segments=6),
            h.box("sc_lever", 5.68, 5.86, 0.5, 5.92, 5.96, 0.53, red, coll),
            h.cyl("sc_drop", 5.92, 5.93, 0.0, 0.42, 0.02, copper, coll, segments=10),
        ],
    )
    # Key safe next to the front door (entrance hall, north wall).
    asset(
        "Asset_KeyBox",
        [
            h.box("kb_body", 4.22, 5.92, 1.22, 4.44, 6.0, 1.48, charcoal, coll),
            h.box("kb_pad", 4.26, 5.915, 1.3, 4.4, 5.92, 1.44, m("steel"), coll),
            h.box("kb_handle", 4.29, 5.91, 1.25, 4.37, 5.915, 1.27, m("steel"), coll),
        ],
    )
    # Vertical riser through slab and full room height, one storey (z -0.25 to 2.5).
    asset(
        "Asset_Riser",
        [
            h.cyl("riser_pipe", 5.6, 5.92, -SLAB, WALL_H, 0.055, copper, coll, segments=16),
            h.cyl("riser_collar_low", 5.6, 5.92, 0.0, 0.04, 0.08, steel, coll, segments=16),
            h.cyl("riser_collar_high", 5.6, 5.92, 2.3, 2.34, 0.08, steel, coll, segments=16),
        ],
    )


# ------------------------------------------------------------------------- layer 5: export
STILLS = {
    "Cam_Unit": "apartment_unit.png",
    "Cam_Fault_Bathroom": "apartment_fault_bathroom.png",
    "Cam_Technician_Entrance": "apartment_technician_entrance.png",
}


def export(render_stills=True, save_blend=False):
    MODELS.mkdir(parents=True, exist_ok=True)
    if save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=str(BLEND), compress=True)

    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj.type in {"MESH", "CAMERA"})
    bpy.ops.export_scene.gltf(
        filepath=str(MODELS / "apartment.glb"),
        export_format="GLB",
        use_selection=True,
        export_cameras=True,
        export_lights=False,
        export_apply=True,
        export_yup=True,
        export_draco_mesh_compression_enable=False,
        export_image_format="AUTO",
    )

    if render_stills:
        scene = bpy.context.scene
        # Stamps write PNG text chunks (file path, date, render time); the stills are public.
        for prop in scene.render.bl_rna.properties:
            if prop.identifier.startswith("use_stamp"):
                setattr(scene.render, prop.identifier, False)
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = "RGBA"
        scene.render.image_settings.color_depth = "8"
        scene.render.image_settings.compression = 100
        for cam, filename in STILLS.items():
            scene.camera = bpy.data.objects[cam]
            scene.render.filepath = str(MODELS / filename)
            bpy.ops.render.render(write_still=True)
        scene.camera = bpy.data.objects["Cam_Unit"]


def build():
    h.reset_scene()
    shell()
    lighting_and_cameras()
    furniture()
    assets()


if __name__ == "__main__":
    build()
    export(render_stills="--no-stills" not in sys.argv, save_blend="--save-blend" in sys.argv)
