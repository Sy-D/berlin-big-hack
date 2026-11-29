"""Bake the scene lighting into one shared lightmap for the "Baked dollhouse" look.

Ported from the look exploration (draft PR #34, bake_variants.py). Used by build_templates.py.

The lightmap travels in the glTF occlusion slot (occlusionTexture, texCoord 1) because glTF has
no lightmap slot; the web moves it to material.lightMap (see frontend/assets3d/README.md). It stores
lighting / LIGHT_SCALE, sRGB encoded. Cycles runs on the CPU with a fixed seed, so two runs give
the same bytes.
"""

import math

import bmesh
import bpy
import numpy as np

LIGHTMAP_SIZE = 2048
LIGHTMAP_SAMPLES = 512
LIGHT_SCALE = 1.5  # stored lightmap = lighting / LIGHT_SCALE, so 1.0 white can still brighten


def meshes():
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def principled(material):
    return next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def socket(sockets, identifier):
    return next(s for s in sockets if s.identifier == identifier)


def multiply_node(nt, a, b):
    """Colour multiply; a and b are output sockets or RGB tuples. Returns the result socket."""
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    for identifier, value in (("A_Color", a), ("B_Color", b)):
        target = socket(mix.inputs, identifier)
        if isinstance(value, tuple):
            target.default_value = (*value, 1.0)
        else:
            nt.links.new(value, target)
    return socket(mix.outputs, "Result_Color")


def cycles(samples):
    scene = bpy.context.scene
    try:
        scene.render.engine = "CYCLES"
    except TypeError as err:
        print("engine:", err)
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.seed = 0
    scene.cycles.use_animated_seed = False


def project_uv0(obj, repeats=None):
    """World-space box projection, so TEXCOORD_0 exists and the lightmap lands on TEXCOORD_1.

    repeats: material name -> metres covered by one repeat of its detail texture (the textured
    look). Other faces get one UV unit per metre.
    """
    repeats = repeats or {}
    me = obj.data
    me.uv_layers.new(name="UVMap")
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv["UVMap"]
    world = obj.matrix_world
    rot = world.to_3x3()
    for face in bm.faces:
        material = me.materials[face.material_index] if me.materials else None
        repeat = repeats.get(material.name, 1.0) if material else 1.0
        n = rot @ face.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        a, b = {0: (1, 2), 1: (0, 2), 2: (0, 1)}[axis]
        for loop in face.loops:
            p = world @ loop.vert.co
            loop[uv].uv = (p[a] / repeat, p[b] / repeat)
    bm.to_mesh(me)
    bm.free()


def lightmap_uvs(objs, repeats=None):
    """Second UV set: one shared atlas, islands scaled by surface area, packed together."""
    for obj in objs:
        project_uv0(obj, repeats)
        lm = obj.data.uv_layers.new(name="Lightmap")
        obj.data.uv_layers.active = lm
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=0.004)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_lighting(h, fill, lamps):
    """Warm key, cool fill: a low warm sun, a lavender sky and warm lamp glows.

    fill: (location, size, power) of the cool overhead area light.
    lamps: [(name, location, power)] warm point lights at the lamp shades.
    """
    lights = bpy.data.collections["Lights"]
    for obj in list(lights.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    h.sun("Key", (50, 0, 40), 3.0, angle_deg=8, color=(1.0, 0.82, 0.62), coll=lights)
    location, size, power = fill
    h.area("Fill_Cool", location, size, power, color=(0.78, 0.84, 1.0), coll=lights)
    for name, location, power in lamps:
        data = bpy.data.lights.new(name, type="POINT")
        data.energy = power
        data.color = (1.0, 0.66, 0.38)
        data.shadow_soft_size = 0.08
        obj = bpy.data.objects.new(name, data)
        obj.location = location
        lights.objects.link(obj)
    bg = next(n for n in bpy.context.scene.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.62, 0.64, 0.86, 1.0)
    bg.inputs["Strength"].default_value = 0.45


def bake_image(objs, name, bake_type, distance=None, **passes):
    """Bake every mesh into one float atlas image and return its pixels (H, W, 4)."""
    image = bpy.data.images.new(name, LIGHTMAP_SIZE, LIGHTMAP_SIZE, alpha=True, float_buffer=True)
    image.generated_color = (0.0, 0.0, 0.0, 0.0)
    nodes = []
    for material in {s.material for o in objs for s in o.material_slots if s.material}:
        node = material.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        material.node_tree.nodes.active = node
        nodes.append((material, node))
    for obj in objs:
        obj.data.uv_layers.active = obj.data.uv_layers["Lightmap"]
    scene = bpy.context.scene
    if distance is not None:
        scene.world.light_settings.distance = distance
    bake = scene.render.bake
    bake.target = "IMAGE_TEXTURES"
    bake.margin = 0
    bake.use_clear = True
    for key, value in passes.items():
        setattr(bake, key, value)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type=bake_type, target="IMAGE_TEXTURES", margin=0, use_clear=True)
    pixels = np.empty(LIGHTMAP_SIZE * LIGHTMAP_SIZE * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    for material, node in nodes:
        material.node_tree.nodes.remove(node)
    bpy.data.images.remove(image)
    return pixels.reshape(LIGHTMAP_SIZE, LIGHTMAP_SIZE, 4)


def smooth_and_dilate(rgb, mask, blur_passes=2, iterations=10):
    """Blur only inside the islands (removes bake noise), then grow islands into the margin.

    Two 3 x 3 passes instead of the exploration's one: the leftover noise kept the baked stills
    above 400 KB.
    """
    weight = mask.astype(np.float32)

    def box(a):
        p = np.pad(a, ((1, 1), (1, 1)) + ((0, 0),) * (a.ndim - 2), mode="edge")
        return sum(p[1 + dy : p.shape[0] - 1 + dy, 1 + dx : p.shape[1] - 1 + dx]
                   for dy in (-1, 0, 1) for dx in (-1, 0, 1))

    out = np.where(mask[..., None], rgb, 0.0)
    for _ in range(blur_passes):
        blurred = box(out * weight[..., None]) / np.maximum(box(weight), 1e-6)[..., None]
        out = np.where(mask[..., None], blurred, 0.0)
    filled = mask.copy()
    for _ in range(iterations):
        grown = box(filled.astype(np.float32))
        total = box(out * filled[..., None])
        edge = (~filled) & (grown > 0)
        out[edge] = total[edge] / grown[edge][..., None]
        filled |= edge
    return out


def srgb_encode(linear):
    linear = np.clip(linear, 0.0, 1.0)
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)


def make_lightmap(objs, materials, name):
    cycles(LIGHTMAP_SAMPLES)
    # A colour-free DIFFUSE bake divides by the diffuse colour, which is 0 for metals: bake
    # brass, steel and copper as dielectrics, then restore them for the export.
    metallic = {m: principled(m).inputs["Metallic"].default_value for m in materials}
    for material in materials:
        principled(material).inputs["Metallic"].default_value = 0.0
    diffuse = bake_image(
        objs, "LM_Diffuse", "DIFFUSE",
        use_pass_direct=True, use_pass_indirect=True, use_pass_color=False,
    )
    ao = bake_image(objs, "LM_AO", "AO", distance=0.35)
    for material, value in metallic.items():
        principled(material).inputs["Metallic"].default_value = value
    mask = diffuse[..., 3] > 0.5
    light = diffuse[..., :3] * (0.45 + 0.55 * ao[..., :1])
    stored = smooth_and_dilate(light / LIGHT_SCALE, mask)
    print(f"lightmap: p99 {np.percentile(stored[mask], 99):.3f}, clipped "
          f"{np.mean(stored[mask].max(axis=-1) > 1.0) * 100:.2f} %")
    rgba = np.ones((LIGHTMAP_SIZE, LIGHTMAP_SIZE, 4), dtype=np.float32)
    rgba[..., :3] = srgb_encode(stored)
    image = bpy.data.images.new(name, LIGHTMAP_SIZE, LIGHTMAP_SIZE, alpha=False)
    image.colorspace_settings.name = "sRGB"
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    return image


def gltf_output_group():
    """The node group the glTF exporter reads extra slots from (here: Occlusion)."""
    group = bpy.data.node_groups.get("glTF Material Output")
    if group is None:
        group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return group


def attach_lightmap(objs, image):
    """Lightmap -> occlusion slot on TEXCOORD_1 for export, plus an emission path for stills."""
    group = gltf_output_group()
    for material in {s.material for o in objs for s in o.material_slots if s.material}:
        nt = material.node_tree
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "Lightmap"
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.name = "Lightmap"
        tex.image = image
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        split = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex.outputs["Color"], split.inputs["Color"])
        out = nt.nodes.new("ShaderNodeGroup")
        out.node_tree = group
        nt.links.new(split.outputs[0], out.inputs["Occlusion"])


def stills_surface(material, unlit):
    """Switch the output between the exported Principled BSDF and an unlit still shader.

    Unlit: emission = base colour x lightmap x LIGHT_SCALE (+ the material's own glow). That
    is what three.js draws for MeshLambertMaterial with only the lightMap
    (lightMapIntensity = LIGHT_SCALE * PI, no scene lights).
    """
    nt = material.node_tree
    for node in [n for n in nt.nodes if n.label == "still"]:
        nt.nodes.remove(node)
    bsdf = principled(material)
    output = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    if not unlit:
        nt.links.new(bsdf.outputs[0], output.inputs["Surface"])
        return
    before = set(nt.nodes)
    albedo = tuple(bsdf.inputs["Base Color"].default_value[:3])
    scale = nt.nodes.new("ShaderNodeVectorMath")
    scale.operation = "SCALE"
    nt.links.new(nt.nodes["Lightmap"].outputs["Color"], scale.inputs[0])
    scale.inputs["Scale"].default_value = LIGHT_SCALE
    emit = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(multiply_node(nt, albedo, scale.outputs[0]), emit.inputs["Color"])
    shader = emit.outputs[0]
    glow = bsdf.inputs["Emission Strength"].default_value
    if glow > 0:
        own = nt.nodes.new("ShaderNodeEmission")
        own.inputs["Color"].default_value = bsdf.inputs["Emission Color"].default_value
        own.inputs["Strength"].default_value = glow
        add = nt.nodes.new("ShaderNodeAddShader")
        nt.links.new(shader, add.inputs[0])
        nt.links.new(own.outputs[0], add.inputs[1])
        shader = add.outputs[0]
    nt.links.new(shader, output.inputs["Surface"])
    for node in set(nt.nodes) - before:
        node.label = "still"
