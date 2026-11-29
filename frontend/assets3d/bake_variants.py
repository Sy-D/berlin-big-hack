"""Bake look variants of the hero apartment for a design comparison (issue #4).

Run headless from the repo root (Blender 5.2, about 11 min on an M3 Max CPU):
    blender -b --factory-startup -P frontend/assets3d/bake_variants.py
Add `-- --no-stills` to skip the comparison renders. Add `-- --gpu` to bake on the GPU (about
2 min). GPU bakes differ from run to run in a handful of lightmap texels by one 8-bit step, so
the committed files come from the CPU, which is bit-exact between runs.

Every variant rebuilds the scene with build_apartment.py, so object names (Asset_*, Floor_*,
Cam_*) and shapes are the same in all of them. Outputs, in frontend/web/public/models/textured/:
    apartment_flat.glb      the current GLB, unchanged                 (git-ignored)
    apartment_ao.glb        AO in COLOR_0 (vertex colours)             (git-ignored)
    apartment_baked.glb     shared lightmap on TEXCOORD_1              (git-ignored)
    apartment_textured.glb  lightmap + small tiling textures: the landing page draws this one
    apartment_lightmap.png  the lightmap those two reference
    apartment_<planks|tiles|fabric>.png  the tiling textures
and frontend/assets3d/variants/<flat|ao|baked|textured>.png, Cam_Unit stills, 960 x 720 (git-ignored).
The other looks were a design comparison (PR #40); the team chose the textured one.

The two lightmapped GLBs hold geometry and materials only. Their images are separate PNGs beside
them, named by relative URI. The web app's Content Security Policy is `default-src 'self'`, and
a browser can only read an image embedded in a GLB through a `blob:` URL, which that policy
blocks. A separate PNG is fetched from the same origin.

The lightmap travels in the glTF occlusion slot (occlusionTexture, texCoord 1) because glTF has
no lightmap slot; the web moves it to material.lightMap (see frontend/assets3d/README.md, Textured dollhouse). It stores
lighting / LIGHT_SCALE, sRGB encoded. Cycles uses a fixed seed.
"""

import json
import math
import runpy
import shutil
import struct
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
BUILD = runpy.run_path(str(HERE / "build_apartment.py"), run_name="layers")
h = BUILD["h"]

VARIANTS = HERE.parent / "web" / "public" / "models" / "textured"
STILLS = HERE / "variants"

AO_EDGE = 0.25  # metres: longest edge after subdividing for vertex AO
AO_DISTANCE = 0.6  # metres: AO ray length for the vertex-colour variant
LIGHTMAP_SIZE = 2048
LIGHTMAP_SAMPLES = 512
LIGHT_SCALE = 1.5  # stored lightmap = lighting / LIGHT_SCALE, so 1.0 white can still brighten
TEXTURE_SIZE = 512
# Material name -> (texture, metres covered by one repeat of the texture).
TEXTURED = {
    "Oak": ("planks", 2.0),
    "Tile": ("tiles", 1.2),
    "Sofa": ("fabric", 0.5),
    "Cushion": ("fabric", 0.5),
    "Linen": ("fabric", 0.5),
    "Bedding": ("fabric", 0.5),
    "Throw": ("fabric", 0.5),
}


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


# ------------------------------------------------------------------------------ setup
def use_gpu():
    """Cycles on the GPU when there is one (Metal, OptiX, CUDA, HIP), else the CPU."""
    scene = bpy.context.scene
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = backend
        except TypeError:
            continue
        prefs.refresh_devices()
        gpus = [d for d in prefs.devices if d.type == backend]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == backend
            scene.cycles.device = "GPU"
            return
    scene.cycles.device = "CPU"


def cycles(samples):
    scene = bpy.context.scene
    try:
        scene.render.engine = "CYCLES"
    except TypeError as err:
        print("engine:", err)
    scene.cycles.device = "CPU"
    if "--gpu" in sys.argv:
        use_gpu()
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.seed = 0
    scene.cycles.use_animated_seed = False


def write_glb(name, export_format="GLB", **options):
    VARIANTS.mkdir(parents=True, exist_ok=True)
    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj.type in {"MESH", "CAMERA"})
    bpy.ops.export_scene.gltf(
        filepath=str(VARIANTS / name),
        export_format=export_format,
        use_selection=True,
        export_cameras=True,
        export_lights=False,
        export_apply=True,
        export_yup=True,
        export_draco_mesh_compression_enable=False,
        **options,
    )


def write_glb_with_separate_images(name):
    """<name>.glb with geometry and materials inside, and one PNG per image beside it.

    The exporter cannot write this directly. Its GLTF_SEPARATE format writes <name>.gltf,
    <name>.bin and the PNGs, each PNG named after its Blender image. This packs the .gltf and
    the .bin into a GLB container and leaves the image URIs as they are, so two models that use
    the same image share one file.
    """
    write_glb(
        f"{name}.gltf",
        export_format="GLTF_SEPARATE",
        export_image_format="AUTO",
        export_keep_originals=False,
        export_texture_dir="",
    )
    gltf_path = VARIANTS / f"{name}.gltf"
    doc = json.loads(gltf_path.read_text(encoding="utf-8"))
    (buffer,) = doc["buffers"]
    bin_path = VARIANTS / buffer.pop("uri")  # a buffer without a URI is the GLB's own chunk
    chunks = (
        (b"JSON", json.dumps(doc, separators=(",", ":")).encode("utf-8"), b" "),
        (b"BIN\0", bin_path.read_bytes(), b"\0"),
    )
    body = b""
    for kind, data, padding in chunks:
        data += padding * (-len(data) % 4)
        body += struct.pack("<I4s", len(data), kind) + data
    header = struct.pack("<4sII", b"glTF", 2, 12 + len(body))
    (VARIANTS / f"{name}.glb").write_bytes(header + body)
    gltf_path.unlink()
    bin_path.unlink()


def render_still(name):
    """Cam_Unit still with the build's render settings (EEVEE, 960 x 720, no stamps)."""
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError as err:
        print("engine:", err)
    for prop in scene.render.bl_rna.properties:
        if prop.identifier.startswith("use_stamp"):
            setattr(scene.render, prop.identifier, False)
    settings = scene.render.image_settings
    settings.file_format = "PNG"
    settings.color_mode = "RGBA"
    settings.color_depth = "8"
    settings.compression = 100
    STILLS.mkdir(parents=True, exist_ok=True)
    scene.camera = bpy.data.objects["Cam_Unit"]
    scene.render.filepath = str(STILLS / name)
    bpy.ops.render.render(write_still=True)


# ------------------------------------------------------------------------- 1: flat
def variant_flat(stills):
    VARIANTS.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(VARIANTS.parent / "apartment.glb", VARIANTS / "apartment_flat.glb")
    BUILD["build"]()
    if stills:
        render_still("flat.png")


# --------------------------------------------------------------------------- 2: AO
def subdivide(obj, max_edge):
    """Split long edges until none is longer than max_edge, so vertex AO has room to vary."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for _ in range(8):
        long_edges = [e for e in bm.edges if e.calc_length() > max_edge]
        if not long_edges:
            break
        bmesh.ops.subdivide_edges(bm, edges=long_edges, cuts=1, use_grid_fill=True)
    bm.to_mesh(obj.data)
    bm.free()


def variant_ao(stills):
    BUILD["build"]()
    objs = meshes()
    for obj in objs:
        subdivide(obj, AO_EDGE)
        attr = obj.data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        obj.data.color_attributes.active_color = attr
        obj.data.color_attributes.render_color_index = obj.data.color_attributes.active_color_index

    scene = bpy.context.scene
    cycles(256)
    scene.world.light_settings.distance = AO_DISTANCE
    bake = scene.render.bake
    bake.target = "VERTEX_COLORS"
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")

    # Soften: AO 0 (fully enclosed) keeps 35 % of the base colour, so corners never go black.
    for obj in objs:
        data = obj.data.color_attributes["Color"].data
        ao = np.empty(len(data) * 4, dtype=np.float32)
        data.foreach_get("color", ao)
        ao = ao.reshape(-1, 4)
        shade = 0.35 + 0.65 * ao[:, 0]
        ao[:, 0] = ao[:, 1] = ao[:, 2] = shade
        ao[:, 3] = 1.0
        data.foreach_set("color", ao.ravel())

    # glTF: COLOR_0 multiplies baseColorFactor. Same in Blender: base colour x attribute.
    for material in {s.material for o in objs for s in o.material_slots if s.material}:
        nt = material.node_tree
        bsdf = principled(material)
        attr = nt.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Color"
        color = tuple(bsdf.inputs["Base Color"].default_value[:3])
        nt.links.new(multiply_node(nt, attr.outputs["Color"], color), bsdf.inputs["Base Color"])

    write_glb(
        "apartment_ao.glb",
        export_vertex_color="NAME",
        export_vertex_color_name="Color",
        export_all_vertex_colors=False,
        export_image_format="NONE",
    )
    if stills:
        render_still("ao.png")


# ------------------------------------------------------------------- 3 + 4: lightmap
def project_uv0(obj):
    """World-space box projection in units of each material's texture repeat (TEXTURED)."""
    me = obj.data
    me.uv_layers.new(name="UVMap")
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv["UVMap"]
    world = obj.matrix_world
    rot = world.to_3x3()
    for face in bm.faces:
        material = me.materials[face.material_index] if me.materials else None
        repeat = TEXTURED.get(material.name, (None, 1.0))[1] if material else 1.0
        n = rot @ face.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        a, b = {0: (1, 2), 1: (0, 2), 2: (0, 1)}[axis]
        for loop in face.loops:
            p = world @ loop.vert.co
            loop[uv].uv = (p[a] / repeat, p[b] / repeat)
    bm.to_mesh(me)
    bm.free()


def lightmap_uvs(objs):
    """Second UV set: one shared atlas, islands scaled by surface area, packed together."""
    for obj in objs:
        project_uv0(obj)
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


def bake_lighting():
    """Warm key, cool fill: a low warm sun, a lavender sky and two warm lamp glows."""
    for obj in list(bpy.data.collections["Lights"].objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    lights = bpy.data.collections["Lights"]
    h.sun("Key", (50, 0, 40), 3.0, angle_deg=8, color=(1.0, 0.82, 0.62), coll=lights)
    h.area("Fill_Cool", (3.75, 3.0, 4.5), 6.0, 80, color=(0.78, 0.84, 1.0), coll=lights)
    for name, location, power in (
        ("Lamp_Floor", (0.45, 3.25, 1.30), 30),
        ("Lamp_Bedside", (5.35, 3.3, 0.85), 12),
    ):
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


def smooth_and_dilate(rgb, mask, iterations=10):
    """Blur only inside the islands (removes bake noise), then grow islands into the margin."""
    weight = mask.astype(np.float32)

    def box(a):
        p = np.pad(a, ((1, 1), (1, 1)) + ((0, 0),) * (a.ndim - 2), mode="edge")
        return sum(p[1 + dy : p.shape[0] - 1 + dy, 1 + dx : p.shape[1] - 1 + dx]
                   for dy in (-1, 0, 1) for dx in (-1, 0, 1))

    blurred = box(rgb * weight[..., None]) / np.maximum(box(weight), 1e-6)[..., None]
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


def make_lightmap(objs, materials):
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
    image = bpy.data.images.new("apartment_lightmap", LIGHTMAP_SIZE, LIGHTMAP_SIZE, alpha=False)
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


def attach_lightmap(objs, lightmap):
    """Lightmap -> occlusion slot on TEXCOORD_1 for export, plus an emission path for stills."""
    group = gltf_output_group()
    for material in {s.material for o in objs for s in o.material_slots if s.material}:
        nt = material.node_tree
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "Lightmap"
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.name = "Lightmap"
        tex.image = lightmap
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
    base = bsdf.inputs["Base Color"]
    albedo = base.links[0].from_socket if base.links else tuple(base.default_value[:3])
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


# ---------------------------------------------------------------- procedural textures
def tex_planks(size, rng):
    """Oak planks along U: 8 rows, boards half a repeat long, staggered, dark seams."""
    rows, img = 8, np.zeros((size, size), dtype=np.float32)
    row_h = size // rows
    v = np.arange(size)
    for r in range(rows):
        offset = int(rng.integers(0, size // 2))
        for board in range(2):
            tone = 0.84 + 0.14 * rng.random()
            start = (offset + board * size // 2) % size
            cols = (start + np.arange(size // 2)) % size
            grain = 1.0 + 0.035 * np.sin(v[cols] * (2 * np.pi * rng.integers(3, 7) / size)
                                         + rng.random() * 6.28)
            img[r * row_h : (r + 1) * row_h, cols] = tone * grain[None, :]
            img[r * row_h : (r + 1) * row_h, start] = 0.55  # board end joint
        img[r * row_h, :] = 0.55  # seam between rows
    return img


def tex_tiles(size, rng):
    """Four by four square tiles with light grout and a slight per-tile tone."""
    n, img = 4, np.zeros((size, size), dtype=np.float32)
    cell = size // n
    for i in range(n):
        for j in range(n):
            img[i * cell : (i + 1) * cell, j * cell : (j + 1) * cell] = 0.94 + 0.05 * rng.random()
    grout = np.zeros(size, dtype=bool)
    for k in range(n):
        grout[k * cell : k * cell + 3] = True
    img[grout, :] = 0.74
    img[:, grout] = 0.74
    return img


def tex_fabric(size, rng):
    """Plain weave: 4 px cells, alternating warp and weft, each thread shaded across."""
    cell = 4
    y, x = np.mgrid[0:size, 0:size]
    across = np.where(((x // cell) + (y // cell)) % 2 == 0, x % cell, y % cell)
    shade = 0.93 + 0.05 * np.sin(np.pi * (across + 0.5) / cell)
    blotch = 1.0 + 0.015 * np.sin(2 * np.pi * x / size) * np.cos(2 * np.pi * 2 * y / size)
    return (shade * blotch).astype(np.float32)


def make_texture(kind):
    rng = np.random.default_rng({"planks": 11, "tiles": 12, "fabric": 13}[kind])
    gray = {"planks": tex_planks, "tiles": tex_tiles, "fabric": tex_fabric}[kind](TEXTURE_SIZE, rng)
    gray = np.clip(gray, 0.0, 1.0)
    rgba = np.ones((TEXTURE_SIZE, TEXTURE_SIZE, 4), dtype=np.float32)
    rgba[..., :3] = srgb_encode(gray)[..., None]
    image = bpy.data.images.new(f"apartment_{kind}", TEXTURE_SIZE, TEXTURE_SIZE, alpha=False)
    image.colorspace_settings.name = "sRGB"
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    return image, float(gray.mean())


def attach_textures():
    """Base colour = texture (UVMap) x factor; factor = colour / texture mean, same average."""
    cache = {}
    for name, (kind, _repeat) in TEXTURED.items():
        material = bpy.data.materials.get(name)
        if material is None:
            continue
        if kind not in cache:
            cache[kind] = make_texture(kind)
        image, mean = cache[kind]
        nt = material.node_tree
        bsdf = principled(material)
        color = tuple(min(c / mean, 1.0) for c in bsdf.inputs["Base Color"].default_value[:3])
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "UVMap"
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(multiply_node(nt, tex.outputs["Color"], color), bsdf.inputs["Base Color"])


def variant_lightmapped(stills):
    BUILD["build"]()
    objs = meshes()
    materials = {s.material for o in objs for s in o.material_slots if s.material}
    lightmap_uvs(objs)
    bake_lighting()
    attach_lightmap(objs, make_lightmap(objs, materials))
    for name, textured in (("baked", False), ("textured", True)):
        if textured:
            attach_textures()
        write_glb_with_separate_images(f"apartment_{name}")
        if stills:
            for material in materials:
                stills_surface(material, unlit=True)
            render_still(f"{name}.png")
            for material in materials:
                stills_surface(material, unlit=False)


def main():
    stills = "--no-stills" not in sys.argv
    variant_flat(stills)
    variant_ao(stills)
    variant_lightmapped(stills)


if __name__ == "__main__":
    main()
