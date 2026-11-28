"""Small bpy helpers for building low-poly rooms from primitives.

Coordinates are Blender world space: metres, Z up. Every helper returns the new object,
links it into the active collection and gives the mesh data the same name as the object,
so the glTF export keeps the names.
"""

import math

import bmesh
import bpy
from mathutils import Vector

_MATERIALS = {}


def reset_scene():
    """Remove every object, mesh, material, camera and light, then purge orphans."""
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for block in list(coll):
            coll.remove(block)
    for child in list(bpy.context.scene.collection.children):
        bpy.context.scene.collection.children.unlink(child)
        bpy.data.collections.remove(child)
    _MATERIALS.clear()
    bpy.context.view_layer.update()


def collection(name):
    """Get or create a collection under the scene collection."""
    coll = bpy.data.collections.get(name)
    if coll is None:
        coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(coll)
    return coll


def mat(name, color, roughness=0.6, metallic=0.0, emission=None, emission_strength=0.0):
    """Principled material with a base color (linear RGB). Cached by name."""
    if name in _MATERIALS:
        return _MATERIALS[name]
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    material.diffuse_color = (*color, 1.0)
    _MATERIALS[name] = material
    return material


def _link(obj, coll):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def _object_from_bmesh(name, bm, material, coll):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    if material is not None:
        mesh.materials.append(material)
    return _link(obj, coll)


def box(name, x0, y0, z0, x1, y1, z1, material=None, coll=None):
    """Axis-aligned box between two corners."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    size = Vector((x1 - x0, y1 - y0, z1 - z0))
    centre = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    for v in bm.verts:
        v.co = Vector((v.co.x * size.x, v.co.y * size.y, v.co.z * size.z)) + centre
    return _object_from_bmesh(name, bm, material, coll)


def cyl(name, x, y, z0, z1, radius, material=None, coll=None, segments=16, axis="Z"):
    """Cylinder from z0 to z1 along Z (or along X / Y starting at x or y)."""
    bm = bmesh.new()
    length = z1 - z0
    bmesh.ops.create_cone(
        bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=length
    )
    obj = _object_from_bmesh(name, bm, material, coll)
    if axis == "Z":
        obj.location = (x, y, z0 + length / 2)
    elif axis == "X":
        obj.rotation_euler = (0, math.pi / 2, 0)
        obj.location = (x + length / 2, y, z0)
    else:
        obj.rotation_euler = (math.pi / 2, 0, 0)
        obj.location = (x, y + length / 2, z0)
    return obj


def sphere(name, x, y, z, radius, material=None, coll=None, subdivisions=1):
    """Low-poly icosphere."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius)
    obj = _object_from_bmesh(name, bm, material, coll)
    obj.location = (x, y, z)
    return obj


def wall(
    name, axis, fixed, start, end, thickness, height, material, coll=None, openings=(), cap=None
):
    """Axis-aligned wall with rectangular openings, built from solid segments.

    axis "x": the wall runs along X at y = fixed. axis "y": it runs along Y at x = fixed.
    openings: (offset_from_start, width, sill, head) tuples, sill 0 for a door.
    cap: optional material for a thin dark strip on top of each full-height segment, which
    makes cut walls read clearly in the isometric view.
    Returns the list of segment objects (caller usually joins them).
    """
    half = thickness / 2
    parts = []

    def seg(a0, a1, z0, z1):
        if a1 - a0 < 1e-4 or z1 - z0 < 1e-4:
            return
        label = f"{name}_{len(parts)}"
        # The cap takes the top 15 mm of the wall, so walls never rise above `height`.
        capped = cap is not None and abs(z1 - height) < 1e-4
        top = z1 - 0.015 if capped else z1
        if axis == "x":
            parts.append(box(label, a0, fixed - half, z0, a1, fixed + half, top, material, coll))
        else:
            parts.append(box(label, fixed - half, a0, z0, fixed + half, a1, top, material, coll))
        if capped:
            t0, t1 = top, z1
            if axis == "x":
                parts.append(box(label + "_cap", a0, fixed - half, t0, a1, fixed + half, t1, cap,
                                 coll))
            else:
                parts.append(box(label + "_cap", fixed - half, a0, t0, fixed + half, a1, t1, cap,
                                 coll))

    cursor = start
    for offset, width, sill, head in sorted(openings):
        o0 = start + offset
        o1 = o0 + width
        seg(cursor, o0, 0.0, height)
        seg(o0, o1, 0.0, sill)
        seg(o0, o1, head, height)
        cursor = o1
    seg(cursor, end, 0.0, height)
    return parts


def _select_only(objects):
    for o in bpy.context.view_layer.objects:
        if o is not None:
            o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def join(name, objects):
    """Join objects into one mesh named `name` (materials are kept per face)."""
    objects = [o for o in objects if o is not None]
    if not objects:
        return None
    _select_only(objects)
    if len(objects) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    apply_transforms(obj)
    return obj


def apply_transforms(obj):
    """Bake location/rotation/scale into the mesh so exported nodes sit at the origin."""
    _select_only([obj])
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def set_origin_to_geometry(obj):
    """Move the object origin to its bounding-box centre (assets need a usable pivot)."""
    _select_only([obj])
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")


def camera(name, location, target, ortho_scale=None, lens=35.0, coll=None):
    """Camera at `location` looking at `target`; orthographic when ortho_scale is set."""
    data = bpy.data.cameras.new(name)
    if ortho_scale is not None:
        data.type = "ORTHO"
        data.ortho_scale = ortho_scale
    else:
        data.lens = lens
    data.clip_start = 0.05
    data.clip_end = 200.0
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    direction = Vector(target) - Vector(location)
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return _link(obj, coll)


def sun(name, rotation_deg, strength, angle_deg=8.0, color=(1.0, 0.97, 0.92), coll=None):
    """Sun light with soft shadows."""
    data = bpy.data.lights.new(name, type="SUN")
    data.energy = strength
    data.angle = math.radians(angle_deg)
    data.color = color
    obj = bpy.data.objects.new(name, data)
    obj.rotation_euler = tuple(math.radians(a) for a in rotation_deg)
    return _link(obj, coll)


def area(name, location, size, power, color=(1.0, 0.96, 0.9), coll=None):
    """Downward-facing area light (a ceiling fill)."""
    data = bpy.data.lights.new(name, type="AREA")
    data.energy = power
    data.size = size
    data.color = color
    obj = bpy.data.objects.new(name, data)
    obj.location = location
    return _link(obj, coll)
