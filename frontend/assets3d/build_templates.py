"""Build the studio and two-room apartment templates (issue #4) inside Blender 5.2.

Run headless from the repo root, one Blender process per template:
    blender -b --factory-startup -P frontend/assets3d/build_templates.py -- --template studio
    blender -b --factory-startup -P frontend/assets3d/build_templates.py -- --template two_room
Add `--no-bake` to skip the lightmap bake (about 7 s instead of minutes), `--no-stills` to skip
the renders and `--save-blend` to also write frontend/assets3d/<template>.blend (git-ignored).

Both templates use the conventions of build_apartment.py: metres, Z up, origin at the inner
south-west corner, depth 6.0 m inside (6.4 m with the exterior walls), one storey 2.75 m (slab
0.25 + room 2.5), the north and east walls full height, the south and west walls cut to a stub.
Only the width changes:
    studio    4.2 x 6.0 m inside = 25.2 m2   (outer 4.6 x 6.4 m)
    two_room 10.0 x 6.0 m inside = 60.0 m2   (outer 10.4 x 6.4 m)

Outputs in frontend/web/public/models/templates/<template>/:
    <template>.glb                         flat colours, lit by the web scene ("Clean ops")
    <template>_unit.png, _fault_bathroom.png, _technician_entrance.png   stills, 960 x 720
    <template>_baked.glb + <template>_lightmap.png   baked light ("Baked dollhouse"); the GLB
                                           references the lightmap PNG by a relative URI
    <template>_baked_unit.png              Cam_Unit still of the baked look

With `--textured`, the run writes only the "Textured dollhouse" look the landing page draws:
the baked lightmap plus the tiling detail textures of bake_variants.py, as
frontend/web/public/models/textured/<template>_textured.glb + <template>_lightmap.png. The detail
textures are the apartment's (apartment_planks.png, ...), so all models share one set of files.
"""

import json
import math
import runpy
import struct
import sys
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import importlib  # noqa: E402

import lightmap  # noqa: E402

importlib.reload(lightmap)

A = runpy.run_path(str(HERE / "build_apartment.py"), run_name="layers")
h, m = A["h"], A["m"]
_legs, _chair, _plant = A["_legs"], A["_chair"], A["_plant"]
WALL_H, CUT_H, OPEN_H = A["WALL_H"], A["CUT_H"], A["OPEN_H"]
SLAB, EXT, INT, DOOR_H = A["SLAB"], A["EXT"], A["INT"], A["DOOR_H"]

TEMPLATES_DIR = HERE.parent / "web" / "public" / "models" / "templates"
TEXTURED_DIR = HERE.parent / "web" / "public" / "models" / "textured"
DEPTH = 6.0


# --------------------------------------------------------------------------- shared shell
def shell(width, floors, north, east, partitions):
    """Slab, one floor mesh per room, exterior and interior walls, windows and front door.

    floors: {"Floor_Living": ("oak", [(x0, y0, x1, y1), ...]), ...}
    north / east: openings as (start, end, sill, head) in absolute x (north) or y (east);
        sill 0 on the north wall is the front door.
    partitions: (name, axis, fixed, start, end, openings) with openings as (start, end).
    """
    coll = h.collection("Shell")
    h.box("Shell_Slab", -EXT, -EXT, -SLAB, width + EXT, DEPTH + EXT, -0.02, m("slab"), coll)
    for name, (material, rects) in floors.items():
        parts = [h.box(f"{name}_{i}", x0, y0, -0.02, x1, y1, 0, m(material), coll)
                 for i, (x0, y0, x1, y1) in enumerate(rects)]
        h.join(name, parts)

    wall, cap = m("wall"), m("cap")
    walls = h.wall(
        "north", "x", DEPTH + EXT / 2, -EXT, width + EXT, EXT, WALL_H, wall, coll,
        openings=[(a + EXT, b - a, sill, head) for a, b, sill, head in north], cap=cap,
    )
    walls += h.wall(
        "east", "y", width + EXT / 2, -EXT, DEPTH, EXT, WALL_H, wall, coll,
        openings=[(a + EXT, b - a, sill, head) for a, b, sill, head in east], cap=cap,
    )
    walls += h.wall("south", "x", -EXT / 2, -EXT, width, EXT, OPEN_H, wall, coll, cap=cap)
    walls += h.wall("west", "y", -EXT / 2, 0.0, DEPTH, EXT, OPEN_H, wall, coll, cap=cap)
    for name, axis, fixed, start, end, openings in partitions:
        walls += h.wall(
            name, axis, fixed, start, end, INT, CUT_H, wall, coll,
            openings=[(a - start, b - a, 0.0, DOOR_H) for a, b in openings], cap=cap,
        )
    h.join("Shell_Walls", walls)

    glass, white = m("glass"), m("white")
    panes = []
    for i, (a, b, sill, head) in enumerate(north):
        if sill > 0:
            panes.append(h.box(f"win_n{i}", a, 6.08, sill, b, 6.12, head, glass, coll))
            panes.append(h.box(f"sill_n{i}", a - 0.02, 5.95, sill - 0.05, b + 0.02, 6.05, sill,
                               white, coll))
    for i, (a, b, sill, head) in enumerate(east):
        panes.append(h.box(f"win_e{i}", width + 0.08, a, sill, width + 0.12, b, head, glass,
                           coll))
        panes.append(h.box(f"sill_e{i}", width - 0.08, a - 0.02, sill - 0.05, width + 0.02,
                           b + 0.02, sill, white, coll))
    h.join("Shell_Windows", panes)

    a, b, _, _ = next(o for o in north if o[2] == 0)
    h.join(
        "Shell_FrontDoor",
        [
            h.box("leaf", a + 0.02, 6.05, 0.0, b - 0.02, 6.1, 2.08, m("door"), coll),
            h.cyl("handle", b - 0.07, 6.0, 0.98, 1.02, 0.05, m("brass"), coll, axis="Y"),
        ],
    )


# -------------------------------------------------------------------- lights and cameras
def iso(target, d=30.0):
    """Camera position for a true isometric view (35.264 deg elevation) from the south-west."""
    elev = math.atan(1 / math.sqrt(2))
    return (
        target[0] - d * math.cos(elev) / math.sqrt(2),
        target[1] - d * math.cos(elev) / math.sqrt(2),
        target[2] + d * math.sin(elev),
    )


def lighting_and_cameras(t):
    scene = bpy.context.scene
    lights = h.collection("Lights")
    h.sun("Sun", (48, 0, -38), 2.2, angle_deg=6, coll=lights)
    for name, location, size, power in t["fills"]:
        h.area(name, location, size, power, coll=lights)

    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.78, 0.83, 0.90, 1.0)
    bg.inputs["Strength"].default_value = 0.4

    cams = h.collection("Cameras")
    centre, scale = t["unit_view"]
    h.camera("Cam_Unit", iso(centre), centre, ortho_scale=scale, coll=cams)
    # Same direction as Cam_Unit, so unit -> bathroom is a pure zoom.
    bath, bath_scale = t["bathroom_view"]
    h.camera("Cam_Fault_Bathroom", iso(bath), bath, ortho_scale=bath_scale, coll=cams)
    position, target, lens = t["entrance_view"]
    h.camera("Cam_Technician_Entrance", position, target, lens=lens, coll=cams)
    scene.camera = bpy.data.objects["Cam_Unit"]

    render = scene.render
    try:
        render.engine = "BLENDER_EEVEE"
    except TypeError as err:
        print("engine:", err)
    render.resolution_x, render.resolution_y = 960, 720
    render.resolution_percentage = 100
    render.film_transparent = True
    render.dither_intensity = 0.0
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError as err:
        print("view_transform:", err)
    eevee = scene.eevee
    if hasattr(eevee, "taa_render_samples"):
        eevee.taa_render_samples = 128
    if hasattr(eevee, "use_shadows"):
        eevee.use_shadows = True


# ------------------------------------------------------------------- furniture pieces
def sofa_west(x0, y0, y1, coll):
    """Sofa against the open west side, facing east (as in the apartment)."""
    sofa, cushion = m("sofa"), m("cushion")
    mid = (y0 + y1) / 2
    return [
        h.box("sofa_base", x0, y0, 0.05, x0 + 0.9, y1, 0.42, sofa, coll),
        h.box("sofa_back", x0, y0, 0.42, x0 + 0.22, y1, 0.85, sofa, coll),
        h.box("sofa_arm_s", x0 + 0.22, y0, 0.42, x0 + 0.9, y0 + 0.18, 0.62, sofa, coll),
        h.box("sofa_arm_n", x0 + 0.22, y1 - 0.18, 0.42, x0 + 0.9, y1, 0.62, sofa, coll),
        h.box("cush_a", x0 + 0.24, y0 + 0.2, 0.42, x0 + 0.86, mid - 0.01, 0.52, cushion, coll),
        h.box("cush_b", x0 + 0.24, mid + 0.01, 0.42, x0 + 0.86, y1 - 0.2, 0.52, cushion, coll),
        h.box("sofa_throw", x0 + 0.22, y1 - 0.65, 0.52, x0 + 0.7, y1 - 0.28, 0.55, m("throw"),
              coll),
    ]


def sofa_south(x0, x1, y0, coll):
    """Sofa against the open south side, facing north."""
    sofa, cushion = m("sofa"), m("cushion")
    mid = (x0 + x1) / 2
    return [
        h.box("sofa_base", x0, y0, 0.05, x1, y0 + 0.85, 0.42, sofa, coll),
        h.box("sofa_back", x0, y0, 0.42, x1, y0 + 0.22, 0.85, sofa, coll),
        h.box("sofa_arm_w", x0, y0 + 0.22, 0.42, x0 + 0.18, y0 + 0.85, 0.62, sofa, coll),
        h.box("sofa_arm_e", x1 - 0.18, y0 + 0.22, 0.42, x1, y0 + 0.85, 0.62, sofa, coll),
        h.box("cush_a", x0 + 0.2, y0 + 0.24, 0.42, mid - 0.01, y0 + 0.81, 0.52, cushion, coll),
        h.box("cush_b", mid + 0.01, y0 + 0.24, 0.42, x1 - 0.2, y0 + 0.81, 0.52, cushion, coll),
        h.box("sofa_throw", x0 + 0.28, y0 + 0.22, 0.52, x0 + 0.65, y0 + 0.7, 0.55, m("throw"),
              coll),
    ]


def coffee_table(x0, y0, x1, y1, coll):
    walnut = m("walnut")
    return [h.box("ct_top", x0, y0, 0.36, x1, y1, 0.4, walnut, coll),
            *_legs("ct", x0, y0, x1, y1, 0.36, walnut, coll)]


def floor_lamp(x, y, coll):
    return [
        h.cyl("lamp_base", x, y, 0.0, 0.03, 0.15, m("charcoal"), coll),
        h.cyl("lamp_pole", x, y, 0.03, 1.45, 0.015, m("charcoal"), coll, segments=8),
        h.cyl("lamp_shade", x, y, 1.35, 1.62, 0.19, m("linen"), coll),
    ]


def bed(prefix, x0, y0, x1, y1, head, coll):
    """Bed on a frame; head is "north" (headboard at y1) or "east" (headboard at x1)."""
    wood, bedding, linen, white = m("light_wood"), m("bedding"), m("linen"), m("white")
    parts = [h.box(f"{prefix}_frame", x0, y0, 0.05, x1, y1, 0.35, wood, coll)]
    if head == "north":
        parts += [
            h.box(f"{prefix}_head", x0, y1 - 0.08, 0.05, x1, y1, 1.0, wood, coll),
            h.box(f"{prefix}_mattress", x0 + 0.05, y0 + 0.05, 0.35, x1 - 0.05, y1 - 0.08, 0.55,
                  bedding, coll),
            h.box(f"{prefix}_duvet", x0 + 0.02, y0 + 0.02, 0.5, x1 - 0.02, y1 - 0.75, 0.6,
                  linen, coll),
            h.box(f"{prefix}_blanket", x0 + 0.01, y0 + 0.02, 0.55, x1 - 0.01, y0 + 0.4, 0.62,
                  m("throw"), coll),
        ]
        w = (x1 - x0 - 0.35) / 2
        parts += [
            h.box(f"{prefix}_pillow{i}", px, y1 - 0.55, 0.55, px + w, y1 - 0.15, 0.68, white,
                  coll)
            for i, px in enumerate((x0 + 0.15, x0 + 0.2 + w))
        ]
    else:
        parts += [
            h.box(f"{prefix}_head", x1 - 0.08, y0, 0.05, x1, y1, 1.0, wood, coll),
            h.box(f"{prefix}_mattress", x0 + 0.05, y0 + 0.05, 0.35, x1 - 0.08, y1 - 0.05, 0.55,
                  bedding, coll),
            h.box(f"{prefix}_duvet", x0 + 0.02, y0 + 0.02, 0.5, x1 - 0.75, y1 - 0.02, 0.6,
                  linen, coll),
            h.box(f"{prefix}_blanket", x0 + 0.02, y0 + 0.01, 0.55, x0 + 0.4, y1 - 0.01, 0.62,
                  m("throw"), coll),
        ]
        w = (y1 - y0 - 0.35) / 2
        parts += [
            h.box(f"{prefix}_pillow{i}", x1 - 0.55, py, 0.55, x1 - 0.15, py + w, 0.68, white,
                  coll)
            for i, py in enumerate((y0 + 0.15, y0 + 0.2 + w))
        ]
    return parts


def nightstand(prefix, x0, y0, coll, lamp=True):
    parts = [h.box(prefix, x0, y0, 0.0, x0 + 0.4, y0 + 0.4, 0.5, m("walnut"), coll)]
    if lamp:
        parts.append(h.cyl(f"{prefix}_lamp", x0 + 0.2, y0 + 0.2, 0.5, 0.75, 0.08, m("linen"),
                           coll))
    return parts


def dresser_west(x0, y0, y1, coll):
    """Low dresser against a wall on its west side."""
    walnut = m("walnut")
    return [
        h.box("dresser", x0, y0, 0.06, x0 + 0.44, y1, 0.8, m("white"), coll),
        h.box("dresser_plinth", x0 + 0.02, y0 + 0.02, 0.0, x0 + 0.42, y1 - 0.02, 0.06, walnut,
              coll),
        h.box("dresser_gap", x0 + 0.44, y0, 0.42, x0 + 0.445, y1, 0.44, m("charcoal"), coll),
    ]


def shower(x0, y0, x1, y1, glass_x, head, coll):
    porcelain, steel = m("porcelain"), m("steel")
    return [
        h.box("shower_tray", x0, y0, 0.0, x1, y1, 0.06, porcelain, coll),
        h.box("shower_glass", glass_x, y0, 0.06, glass_x + 0.02, y1, 2.0, m("glass"), coll),
        h.cyl("shower_head", head[0], head[1], 1.95, 2.0, 0.09, steel, coll),
    ]


def toilet_north(x, coll):
    """Toilet with its tank on the north wall, bowl facing south."""
    porcelain = m("porcelain")
    return [
        h.cyl("wc_bowl", x, 5.62, 0.0, 0.4, 0.19, porcelain, coll),
        h.box("wc_tank", x - 0.2, 5.82, 0.3, x + 0.2, 6.0, 0.8, porcelain, coll),
    ]


def vanity(x0, y0, x1, y1, tap, coll):
    porcelain = m("porcelain")
    return [
        h.box("vanity", x0, y0, 0.45, x1, y1, 0.82, m("walnut"), coll),
        h.box("basin", x0 + 0.04, y0 + 0.03, 0.82, x1 - 0.04, y1 - 0.03, 0.92, porcelain, coll),
        h.cyl("btap", tap[0], tap[1], 0.92, 1.05, 0.012, m("steel"), coll, segments=8),
    ]


# ------------------------------------------------------------------------- shared assets
def asset(name, parts):
    obj = h.join(name, parts)
    h.set_origin_to_geometry(obj)
    return obj


def water_heater(x, y, coll):
    """Hot-water tank on the north wall (tank centre x, y), pipes down behind it."""
    copper = m("copper")
    asset(
        "Asset_WaterHeater",
        [
            h.cyl("wh_tank", x, y, 1.3, 2.15, 0.24, m("white"), coll, segments=20),
            h.cyl("wh_cap", x, y, 1.25, 1.3, 0.12, m("charcoal"), coll),
            h.cyl("wh_pipe_a", x - 0.08, y + 0.04, 0.85, 1.25, 0.015, copper, coll, segments=8),
            h.cyl("wh_pipe_b", x + 0.08, y + 0.04, 0.85, 1.25, 0.015, copper, coll, segments=8),
        ],
    )


def radiator(x0, x1, y_face, coll):
    """Panel radiator on a wall whose south face is at y_face (the radiator faces south)."""
    white, steel = m("white"), m("steel")
    n = int((x1 - x0 - 0.06) / 0.1)
    ribs = [
        h.box(f"rad_rib{i}", x0 + 0.03 + i * 0.1, y_face - 0.1, 0.17, x0 + 0.09 + i * 0.1,
              y_face - 0.07, 0.73, white, coll)
        for i in range(n)
    ]
    asset(
        "Asset_Radiator",
        [
            h.box("rad_panel", x0, y_face - 0.07, 0.15, x1, y_face, 0.75, white, coll),
            *ribs,
            h.cyl("rad_pipe_a", x0 + 0.06, y_face - 0.04, 0.0, 0.15, 0.012, steel, coll,
                  segments=8),
            h.cyl("rad_pipe_b", x1 - 0.06, y_face - 0.04, 0.0, 0.15, 0.012, steel, coll,
                  segments=8),
            h.cyl("rad_valve", x1 - 0.06, y_face - 0.04, 0.72, 0.82, 0.025, white, coll,
                  segments=10),
        ],
    )


def radiator_west_facing(x_face, y0, y1, coll):
    """Panel radiator on a wall whose west face is at x_face (as in the apartment)."""
    white, steel = m("white"), m("steel")
    n = int((y1 - y0 - 0.06) / 0.1)
    ribs = [
        h.box(f"rad_rib{i}", x_face - 0.1, y0 + 0.03 + i * 0.1, 0.17, x_face - 0.07,
              y0 + 0.09 + i * 0.1, 0.73, white, coll)
        for i in range(n)
    ]
    asset(
        "Asset_Radiator",
        [
            h.box("rad_panel", x_face - 0.07, y0, 0.15, x_face, y1, 0.75, white, coll),
            *ribs,
            h.cyl("rad_pipe_a", x_face - 0.04, y0 + 0.06, 0.0, 0.15, 0.012, steel, coll,
                  segments=8),
            h.cyl("rad_pipe_b", x_face - 0.04, y1 - 0.06, 0.0, 0.15, 0.012, steel, coll,
                  segments=8),
            h.cyl("rad_valve", x_face - 0.04, y1 - 0.06, 0.72, 0.82, 0.025, white, coll,
                  segments=10),
        ],
    )


def router(x0, y0, x1, y1, z, led_side, coll):
    """Wi-Fi router on a surface at height z; led_side "west" or "south"."""
    charcoal, led = m("charcoal"), m("led_green")
    parts = [h.box("router_body", x0, y0, z, x1, y1, z + 0.06, charcoal, coll)]
    if led_side == "west":
        parts.append(h.box("router_led", x0 - 0.005, y0 + 0.07, z + 0.025, x0, y1 - 0.07,
                           z + 0.035, led, coll))
        ants = [(x1 - 0.04, y0 + 0.04), (x1 - 0.04, y1 - 0.04)]
    else:
        parts.append(h.box("router_led", x0 + 0.07, y0 - 0.005, z + 0.025, x1 - 0.07, y0,
                           z + 0.035, led, coll))
        ants = [(x0 + 0.04, y1 - 0.04), (x1 - 0.04, y1 - 0.04)]
    parts += [h.cyl(f"router_ant{i}", ax, ay, z + 0.06, z + 0.28, 0.008, charcoal, coll,
                    segments=6) for i, (ax, ay) in enumerate(ants)]
    asset("Asset_Router", parts)


def riser_and_stopcock(x, y, coll):
    """Copper riser at (x, y), z -0.25 to 2.5 (one storey), and its stopcock branch."""
    copper, steel = m("copper"), m("steel")
    asset(
        "Asset_Stopcock",
        [
            h.cyl("sc_branch", x, y + 0.01, 0.42, 0.77, 0.02, copper, coll, segments=10,
                  axis="X"),
            h.cyl("sc_body", x + 0.12, y + 0.01, 0.42, 0.52, 0.04, m("brass"), coll, segments=12,
                  axis="X"),
            h.cyl("sc_stem", x + 0.17, y + 0.01, 0.42, 0.5, 0.008, steel, coll, segments=6),
            h.box("sc_lever", x + 0.08, y - 0.06, 0.5, x + 0.32, y + 0.04, 0.53, m("valve_red"),
                  coll),
            h.cyl("sc_drop", x + 0.32, y + 0.01, 0.0, 0.42, 0.02, copper, coll, segments=10),
        ],
    )
    asset(
        "Asset_Riser",
        [
            h.cyl("riser_pipe", x, y, -SLAB, WALL_H, 0.055, copper, coll, segments=16),
            h.cyl("riser_collar_low", x, y, 0.0, 0.04, 0.08, steel, coll, segments=16),
            h.cyl("riser_collar_high", x, y, 2.3, 2.34, 0.08, steel, coll, segments=16),
        ],
    )


def key_box(x0, coll):
    """Key safe on the north wall, x0 is its west edge."""
    steel = m("steel")
    asset(
        "Asset_KeyBox",
        [
            h.box("kb_body", x0, 5.92, 1.22, x0 + 0.22, 6.0, 1.48, m("charcoal"), coll),
            h.box("kb_pad", x0 + 0.04, 5.915, 1.3, x0 + 0.18, 5.92, 1.44, steel, coll),
            h.box("kb_handle", x0 + 0.07, 5.91, 1.25, x0 + 0.15, 5.915, 1.27, steel, coll),
        ],
    )


def boiler_parts(body, panel, display, pipes, coll):
    copper = m("copper")
    return [
        h.box("boiler_body", *body, m("white"), coll),
        h.box("boiler_panel", *panel, m("charcoal"), coll),
        h.box("boiler_display", *display, m("display"), coll),
        *[h.cyl(f"boiler_pipe{i}", px, py, 0.9, 1.3, 0.015, copper, coll, segments=8)
          for i, (px, py) in enumerate(pipes)],
    ]


# ------------------------------------------------------------------------------ studio
def studio_shell():
    shell(
        4.2,
        {
            "Floor_Living": ("oak", [(0, 0, 2.2, 4.2), (2.2, 0, 4.2, 2.8)]),
            "Floor_Kitchen": ("oak", [(2.2, 2.8, 4.2, 4.6)]),
            "Floor_Hall": ("stone", [(2.2, 4.6, 4.2, 6.0)]),
            "Floor_Bathroom": ("tile", [(0, 4.2, 2.2, 6.0)]),
        },
        north=[(2.5, 3.4, 0.0, DOOR_H)],
        east=[(0.55, 1.75, 0.8, 2.1)],
        partitions=[
            ("bath_hall", "y", 2.2, 4.15, 6.0, [(4.62, 5.22)]),
            ("bath_living", "x", 4.2, 0.0, 2.25, []),
        ],
    )


def studio_furniture():
    coll = h.collection("Furniture")
    living = [
        h.box("rug", 0.35, 1.25, 0.0, 2.05, 3.35, 0.015, m("rug"), coll),
        *sofa_south(0.25, 2.0, 0.15, coll),
        *coffee_table(0.75, 1.7, 1.55, 2.25, coll),
        # TV stand on the bathroom partition, below the 1.1 m cut.
        h.box("tv_stand", 0.2, 3.72, 0.05, 1.45, 4.13, 0.5, m("light_wood"), coll),
        h.box("tv", 0.3, 4.08, 0.55, 1.0, 4.13, 1.05, m("black"), coll),
        *floor_lamp(1.95, 3.6, coll),
        *_plant("plant_l", 0.3, 3.35, coll, scale=0.7),
        # Sleeping corner: bed along the east wall, headboard as a low room divider.
        *bed("bed", 2.75, 0.3, 4.15, 2.38, "north", coll),
        *nightstand("night", 2.3, 1.95, coll),
        h.box("bed_rug", 2.3, 0.2, 0.0, 2.72, 1.6, 0.012, m("linen"), coll),
        *_plant("plant_b", 2.45, 0.4, coll, scale=0.6),
    ]
    h.join("Furniture_Living", living)

    front, counter, white, steel = m("front"), m("counter"), m("white"), m("steel")
    wood = m("light_wood")
    kitchen = [
        # Kitchenette along the east wall.
        h.box("base_units", 3.62, 2.9, 0.08, 4.2, 4.0, 0.86, front, coll),
        h.box("plinth", 3.67, 2.9, 0.0, 4.2, 4.0, 0.08, m("charcoal"), coll),
        h.box("worktop", 3.58, 2.88, 0.86, 4.2, 4.0, 0.9, counter, coll),
        h.box("hob", 3.68, 3.0, 0.9, 4.1, 3.42, 0.91, m("black"), coll),
        h.box("sink", 3.7, 3.52, 0.88, 4.06, 3.92, 0.905, steel, coll),
        h.cyl("tap", 4.12, 3.72, 0.9, 1.12, 0.015, steel, coll, segments=8),
        h.box("upper_units", 3.85, 2.9, 1.45, 4.2, 3.42, 2.15, front, coll),
        h.box("fridge", 3.55, 4.0, 0.0, 4.2, 4.58, 1.95, white, coll),
        h.box("fridge_split", 3.54, 4.0, 1.2, 3.55, 4.58, 1.22, steel, coll),
        # Small table with one chair.
        h.box("table_top", 2.6, 3.25, 0.72, 3.25, 3.95, 0.76, wood, coll),
        *_legs("table", 2.6, 3.25, 3.25, 3.95, 0.72, wood, coll),
        *_chair("chair", 2.12, 3.39, "west", coll),
    ]
    h.join("Furniture_Kitchen", kitchen)

    hall = [
        h.box("doormat", 2.55, 5.35, 0.0, 3.35, 5.95, 0.012, m("charcoal"), coll),
        h.box("shoe_cab", 3.85, 4.68, 0.05, 4.18, 5.6, 0.9, wood, coll),
    ]
    h.join("Furniture_Hall", hall)

    bath = [
        # Shower in the north-east corner, so its glass hides nothing behind it.
        *shower(1.3, 5.3, 2.15, 6.0, 1.28, (1.75, 5.9), coll),
        *toilet_north(0.42, coll),
        *vanity(0.95, 4.25, 1.55, 4.7, (1.25, 4.29), coll),
        h.box("bath_mat", 0.7, 4.85, 0.0, 1.25, 5.2, 0.012, m("linen"), coll),
    ]
    h.join("Furniture_Bathroom", bath)


def studio_assets():
    coll = h.collection("Assets")
    # Wall-hung boiler above the sink (kitchenette, east wall).
    asset("Asset_Boiler", boiler_parts(
        (3.88, 3.5, 1.3, 4.2, 3.92, 2.05),
        (3.87, 3.55, 1.38, 3.88, 3.87, 1.5),
        (3.865, 3.62, 1.42, 3.87, 3.75, 1.46),
        [(4.1, y) for y in (3.58, 3.68, 3.78, 3.86)],
        coll,
    ))
    water_heater(0.42, 5.76, coll)
    radiator(1.5, 2.15, 4.15, coll)
    router(1.05, 3.8, 1.35, 4.02, 0.5, "south", coll)
    riser_and_stopcock(0.85, 5.92, coll)
    key_box(3.55, coll)


# ---------------------------------------------------------------------------- two-room
def two_room_shell():
    shell(
        10.0,
        {
            "Floor_Living": ("oak", [(0, 0, 3.4, 4.4)]),
            "Floor_Kitchen": ("oak", [(0, 4.4, 3.4, 6.0)]),
            "Floor_Hall": ("stone", [(3.4, 3.2, 4.6, 6.0), (4.6, 3.2, 7.4, 4.2)]),
            "Floor_Bathroom": ("tile", [(4.6, 4.2, 7.4, 6.0)]),
            "Floor_Bedroom": ("oak", [(3.4, 0, 7.4, 3.2)]),
            "Floor_Bedroom2": ("oak", [(7.4, 0, 10.0, 6.0)]),
        },
        north=[(0.8, 1.7, 1.05, 2.0), (3.75, 4.55, 0.0, DOOR_H), (8.7, 9.6, 0.8, 2.1)],
        east=[(1.0, 2.2, 0.8, 2.1)],
        partitions=[
            ("living_east", "y", 3.4, 0.0, 6.0, [(3.3, 4.1)]),
            ("bed_hall", "x", 3.2, 3.35, 7.45, [(3.6, 4.35)]),
            ("hall_bath", "x", 4.2, 4.55, 7.45, [(5.2, 5.9)]),
            ("entry_bath", "y", 4.6, 4.2, 6.0, []),
            ("bed2_west", "y", 7.4, 0.0, 6.0, [(3.3, 4.1)]),
        ],
    )


def two_room_furniture():
    coll = h.collection("Furniture")
    walnut, wood = m("walnut"), m("light_wood")
    living = [
        h.box("rug", 0.85, 0.7, 0.0, 2.75, 2.9, 0.015, m("rug"), coll),
        *sofa_west(0.2, 0.9, 2.9, coll),
        *coffee_table(1.45, 1.45, 2.25, 2.35, coll),
        # TV stand and TV on the living / bedroom partition, below the 1.1 m cut.
        h.box("tv_stand", 2.9, 1.3, 0.05, 3.35, 2.9, 0.5, wood, coll),
        h.box("tv", 3.3, 1.55, 0.55, 3.35, 2.65, 1.05, m("black"), coll),
        *floor_lamp(0.45, 3.25, coll),
        *_plant("plant_l", 0.4, 0.4, coll),
        *_plant("plant_tv", 3.05, 3.05, coll, scale=0.6),
    ]
    h.join("Furniture_Living", living)

    front, counter, white, steel = m("front"), m("counter"), m("white"), m("steel")
    kitchen = [
        # Same kitchen run as the apartment, so Asset_Boiler keeps its port.
        h.box("fridge", 0.05, 5.35, 0.0, 0.68, 6.0, 1.95, white, coll),
        h.box("fridge_split", 0.05, 5.34, 1.2, 0.68, 5.35, 1.22, steel, coll),
        h.box("base_units", 0.7, 5.42, 0.08, 3.3, 6.0, 0.86, front, coll),
        h.box("plinth", 0.7, 5.47, 0.0, 3.3, 6.0, 0.08, m("charcoal"), coll),
        h.box("worktop", 0.68, 5.38, 0.86, 3.32, 6.0, 0.9, counter, coll),
        h.box("sink", 1.0, 5.5, 0.88, 1.6, 5.88, 0.905, steel, coll),
        h.cyl("tap", 1.3, 5.92, 0.9, 1.12, 0.015, steel, coll, segments=8),
        h.box("hob", 1.85, 5.5, 0.9, 2.4, 5.92, 0.91, m("black"), coll),
        h.box("upper_units", 1.8, 5.65, 1.45, 2.42, 6.0, 2.15, front, coll),
        h.box("table_top", 1.0, 4.1, 0.72, 1.85, 4.95, 0.76, wood, coll),
        *_legs("table", 1.0, 4.1, 1.85, 4.95, 0.72, wood, coll),
        *_chair("chair_w", 0.5, 4.32, "west", coll),
        *_chair("chair_e", 1.93, 4.32, "east", coll),
    ]
    h.join("Furniture_Kitchen", kitchen)

    hall = [
        h.box("doormat", 3.75, 5.35, 0.0, 4.55, 5.95, 0.012, m("charcoal"), coll),
        h.box("shoe_cab", 4.2, 4.3, 0.05, 4.53, 5.2, 0.9, wood, coll),
    ]
    h.join("Furniture_Hall", hall)

    bath = [
        *shower(6.6, 5.1, 7.4, 6.0, 6.58, (7.0, 5.9), coll),
        *toilet_north(6.3, coll),
        *vanity(4.66, 4.4, 5.08, 5.0, (4.7, 4.7), coll),
        h.box("washer", 6.85, 4.27, 0.0, 7.35, 4.82, 0.85, white, coll),
        h.cyl("washer_door", 7.1, 4.83, 0.45, 0.47, 0.15, m("charcoal"), coll, axis="Y"),
        h.box("bath_mat", 5.95, 4.5, 0.0, 6.6, 4.95, 0.012, m("linen"), coll),
    ]
    h.join("Furniture_Bathroom", bath)

    bedroom = [
        *bed("bed", 5.0, 1.15, 6.5, 3.15, "north", coll),
        *nightstand("night_a", 4.55, 2.7, coll),
        *nightstand("night_b", 6.55, 2.7, coll, lamp=False),
        *dresser_west(3.46, 0.3, 1.5, coll),
        h.box("bed_rug", 4.6, 0.3, 0.0, 6.9, 1.1, 0.012, m("rug"), coll),
        *_plant("plant_b", 7.15, 0.3, coll, scale=0.8),
    ]
    h.join("Furniture_Bedroom", bedroom)

    bedroom2 = [
        *bed("bed2", 7.95, 3.9, 9.97, 5.3, "east", coll),
        *nightstand("night_c", 9.5, 5.4, coll),
        # Desk under the east window, chair facing it.
        h.box("desk_top", 9.4, 0.8, 0.72, 9.98, 2.2, 0.76, walnut, coll),
        *_legs("desk", 9.4, 0.8, 9.98, 2.2, 0.72, walnut, coll),
        *_chair("desk_chair", 8.9, 1.3, "west", coll),
        h.box("lowboard", 7.5, 5.5, 0.06, 8.5, 5.98, 0.8, m("white"), coll),
        h.box("lowboard_plinth", 7.52, 5.52, 0.0, 8.48, 5.96, 0.06, walnut, coll),
        h.box("bed2_rug", 8.0, 2.5, 0.0, 9.6, 3.75, 0.012, m("rug"), coll),
        *_plant("plant_b2", 7.7, 0.35, coll, scale=0.8),
    ]
    h.join("Furniture_Bedroom2", bedroom2)


def two_room_assets():
    coll = h.collection("Assets")
    # Same position as in the apartment (north wall of the kitchen).
    asset("Asset_Boiler", boiler_parts(
        (2.5, 5.68, 1.3, 2.92, 6.0, 2.05),
        (2.55, 5.67, 1.38, 2.87, 5.68, 1.5),
        (2.62, 5.665, 1.42, 2.75, 5.67, 1.46),
        [(x, 5.9) for x in (2.58, 2.68, 2.78, 2.86)],
        coll,
    ))
    water_heater(6.3, 5.76, coll)
    radiator_west_facing(3.35, 0.27, 1.17, coll)
    router(2.98, 2.45, 3.2, 2.75, 0.5, "west", coll)
    riser_and_stopcock(5.6, 5.92, coll)
    key_box(3.49, coll)


# ---------------------------------------------------------------------------- registry
TEMPLATES = {
    "studio": {
        "width": 4.2,
        "shell": studio_shell,
        "furniture": studio_furniture,
        "assets": studio_assets,
        "fills": [("Fill_Room", (1.6, 2.0, 3.6), 3.0, 40), ("Fill_Back", (2.4, 4.8, 3.6), 2.0, 22)],
        "unit_view": ((2.1, 3.0, 1.0), 9.0),
        "bathroom_view": ((1.1, 5.1, 1.2), 3.6),
        "entrance_view": ((2.75, 2.6, 2.0), (3.05, 5.9, 1.05), 30),
        "bake_fill": ((2.1, 3.0, 4.5), 4.0, 50),
        "bake_lamps": [("Lamp_Floor", (1.95, 3.6, 1.30), 30),
                       ("Lamp_Bedside", (2.5, 2.15, 0.85), 12)],
    },
    "two_room": {
        "width": 10.0,
        "shell": two_room_shell,
        "furniture": two_room_furniture,
        "assets": two_room_assets,
        "fills": [("Fill_Living", (2.0, 2.4, 3.6), 4.0, 50), ("Fill_Back", (5.7, 4.4, 3.6), 3.0, 38),
                  ("Fill_East", (8.7, 2.8, 3.6), 3.0, 38)],
        "unit_view": ((5.0, 3.0, 1.0), 13.2),
        "bathroom_view": ((6.0, 5.1, 1.2), 4.2),
        "entrance_view": ((4.0, 2.4, 2.0), (4.05, 5.9, 1.05), 30),
        "bake_fill": ((5.0, 3.0, 4.5), 8.0, 110),
        "bake_lamps": [("Lamp_Floor", (0.45, 3.25, 1.30), 30),
                       ("Lamp_Bedside", (4.75, 2.9, 0.85), 12),
                       ("Lamp_Bedside2", (9.7, 5.6, 0.85), 12)],
    },
}


def build(name):
    t = TEMPLATES[name]
    h.reset_scene()
    for image in list(bpy.data.images):
        bpy.data.images.remove(image)
    t["shell"]()
    lighting_and_cameras(t)
    t["furniture"]()
    t["assets"]()


def select_export_objects():
    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj.type in {"MESH", "CAMERA"})


def export_gltf(path, export_format):
    select_export_objects()
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format=export_format,
        use_selection=True,
        export_cameras=True,
        export_lights=False,
        export_apply=True,
        export_yup=True,
        export_draco_mesh_compression_enable=False,
        export_image_format="AUTO",
    )


def pack_glb(gltf_path):
    """Pack <name>.gltf + <name>.bin into <name>.glb; images stay external files.

    The page CSP (default-src 'self', no blob:) blocks images embedded in a GLB, because
    GLTFLoader decodes them through blob: URLs. An image referenced by a relative uri loads from
    our own origin instead. The .gltf and .bin are removed afterwards.
    """
    gltf = json.loads(gltf_path.read_text())
    (buffer,) = gltf["buffers"]
    bin_path = gltf_path.with_name(buffer.pop("uri"))
    data = bin_path.read_bytes()
    data += b"\0" * (-len(data) % 4)
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    chunks = struct.pack("<I4s", len(text), b"JSON") + text
    chunks += struct.pack("<I4s", len(data), b"BIN\0") + data
    glb = gltf_path.with_suffix(".glb")
    glb.write_bytes(struct.pack("<4sII", b"glTF", 2, 12 + len(chunks)) + chunks)
    gltf_path.unlink()
    bin_path.unlink()
    return glb


def render_still(path, camera):
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError as err:
        print("engine:", err)
    # Stamps write PNG text chunks (file path, date, render time); the stills are public.
    for prop in scene.render.bl_rna.properties:
        if prop.identifier.startswith("use_stamp"):
            setattr(scene.render, prop.identifier, False)
    settings = scene.render.image_settings
    settings.file_format = "PNG"
    settings.color_mode = "RGBA"
    settings.color_depth = "8"
    settings.compression = 100
    scene.camera = bpy.data.objects[camera]
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    scene.camera = bpy.data.objects["Cam_Unit"]


STILLS = {
    "Cam_Unit": "unit",
    "Cam_Fault_Bathroom": "fault_bathroom",
    "Cam_Technician_Entrance": "technician_entrance",
}


def main(argv):
    name = argv[argv.index("--template") + 1]
    stills = "--no-stills" not in argv
    textured = "--textured" in argv
    out = TEXTURED_DIR if textured else TEMPLATES_DIR / name
    out.mkdir(parents=True, exist_ok=True)

    build(name)
    if "--save-blend" in argv:
        bpy.ops.wm.save_as_mainfile(filepath=str(HERE / f"{name}.blend"), compress=True)
    if not textured:
        export_gltf(out / f"{name}.glb", "GLB")
        if stills:
            for camera, suffix in STILLS.items():
                render_still(out / f"{name}_{suffix}.png", camera)
        if "--no-bake" in argv:
            return
    t = TEMPLATES[name]
    objs = lightmap.meshes()
    materials = {s.material for o in objs for s in o.material_slots if s.material}
    variants = runpy.run_path(str(HERE / "bake_variants.py"), run_name="variants") if textured else None
    repeats = {key: repeat for key, (_, repeat) in variants["TEXTURED"].items()} if variants else None
    lightmap.lightmap_uvs(objs, repeats)
    lightmap.bake_lighting(h, t["bake_fill"], t["bake_lamps"])
    image = lightmap.make_lightmap(objs, materials, f"{name}_lightmap")
    lightmap.attach_lightmap(objs, image)
    if variants:
        variants["attach_textures"]()
        export_gltf(out / f"{name}_textured.gltf", "GLTF_SEPARATE")
        pack_glb(out / f"{name}_textured.gltf")
        return
    export_gltf(out / f"{name}_baked.gltf", "GLTF_SEPARATE")
    pack_glb(out / f"{name}_baked.gltf")
    if stills:
        for material in materials:
            lightmap.stills_surface(material, unlit=True)
        render_still(out / f"{name}_baked_unit.png", "Cam_Unit")
        for material in materials:
            lightmap.stills_surface(material, unlit=False)


if __name__ == "__main__":
    main(sys.argv)
