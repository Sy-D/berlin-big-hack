# Apartment look variants (exploration)

Four GLBs of the same apartment for a side-by-side look comparison (issue #4). All four share the
object names of `../apartment.glb` (`Asset_*`, `Floor_*`, `Shell_*`, `Furniture_*`, `Cam_*`), so
`scene.getObjectByName("Asset_Boiler")` and the camera presets work the same in each. None uses
Draco, KTX2, external files or texture-transform extensions. Rebuild them with
`assets3d/bake_variants.py` (see `assets3d/README.md`).

| File                     | Bytes     | Look                                                   | Extra data in the GLB                                         |
| ------------------------ | --------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| `apartment_flat.glb`     | 201,576   | Baseline: flat colours, lit by the web scene           | none (byte copy of `../apartment.glb`)                        |
| `apartment_ao.glb`       | 1,143,952 | Baked AO and contact shadows, lit by the web scene     | `COLOR_0` per vertex, mesh subdivided to 0.25 m edges         |
| `apartment_baked.glb`    | 1,824,744 | Fully baked warm key / cool fill light, no live lights | one 2048² RGB PNG lightmap on `TEXCOORD_1`                    |
| `apartment_textured.glb` | 1,862,188 | As `baked`, plus wood planks, floor tiles, fabric      | the lightmap plus three 512² grey detail PNGs on `TEXCOORD_0` |

Comparison stills (`Cam_Unit`, 960 x 720) are in `assets3d/variants/`.

## Shared setup

```ts
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = NoToneMapping; // the stills use Blender's "Standard" view transform
```

The meshes keep their colours in `baseColorFactor`, and no stored lighting goes above 1.0 of a
white surface after the scale below. So `material.emissive` still adds a glow on top in every
variant, and a highlight tint can still brighten a floor or asset.

## `apartment_flat.glb`

Load as today. `MeshStandardMaterial`, lit by the web scene's own lights.

## `apartment_ao.glb`

`GLTFLoader` sees `COLOR_0` and sets `material.vertexColors = true`. three.js then multiplies the
base colour by the vertex colour. That colour is grey AO: 1.0 in the open and down to 0.35 in
tight corners and under furniture. No code change is needed. Light it like the flat variant. The
still `ao.png` uses Blender's lights, a warm sun from the south-west plus two soft overhead fills
and a pale blue sky. Good starting points are a `DirectionalLight(0xfff7eb, 2.2)` from the same
direction and a `HemisphereLight(0xc7d3e6, 0x6b6259, 1.0)`. Tune them by eye against the still.
The GLB has about 27,800 vertices (flat: 6,000). Shapes and names are unchanged.

## `apartment_baked.glb` and `apartment_textured.glb`

The lighting is baked into one shared lightmap. glTF has no lightmap slot, so the image sits in
each material's `occlusionTexture` with `texCoord: 1`. `GLTFLoader` loads it as `material.aoMap`
on `channel = 1`, as linear data. Move it to `lightMap`, mark it sRGB, scale it by 1.5 and draw
the meshes without scene lights:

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
      map: source.map, // textured variant only: tiling detail on TEXCOORD_0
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

`MeshLambertMaterial` drops metalness. That is intended: with a lightmap and no environment map,
a metallic `MeshStandardMaterial` renders black. The result per pixel is
`baseColor x texture x lightmap x 1.5 + emissive`, the same formula the stills use (`baked.png`,
`textured.png`). To stay with `MeshStandardMaterial` instead, set `metalness = 0`, move the
texture the same way and use the same `lightMapIntensity`.

Light in the bake is a warm sun from the south-east, so shadows fall to the north-west, where the
camera sees them.
A lavender sky (strength 0.45) and a cool 80 W overhead area fill the shade, and two warm lamp
glows sit at the floor lamp and the bedside lamp. Cycles bakes direct and indirect diffuse plus a
0.35 m AO pass, multiplied in at 55 %.

The textured variant adds three tiling grey detail images on `TEXCOORD_0` as `baseColorTexture`:
oak planks on the living, kitchen and bedroom floors (one repeat = 2 m), 30 cm tiles on the
bathroom floor (1.2 m), and a plain weave (0.5 m) on the sofa, cushions, bedding and throws and
on the linen material, which also covers the duvet, lamp shades and bath mat. `baseColorFactor` is the old colour divided by the
mean of the texture, so each surface keeps its average colour. Sampler wrap is `REPEAT`.

### CSP

`infra/gcp-vm/host/Caddyfile` sends `default-src 'self'` with no `img-src` or `connect-src`.
`GLTFLoader` decodes images embedded in a GLB through `blob:` URLs: `ImageBitmapLoader` fetches
them (`connect-src`) and the `TextureLoader` fallback loads them into an `<img>` (`img-src`).
Under the current policy the two lightmapped variants load without their images. The flat and AO
variants carry no images and need no change. The options for the lightmapped variants:

1. Allow `blob:` for images only: `img-src 'self' blob:; connect-src 'self' blob:`. This is a
   CSP relaxation, which issue #4 rules out without a decision.
2. Keep the CSP. Register a small `GLTFLoaderPlugin` whose `loadTexture` reads the image buffer
   view, decodes it with `createImageBitmap(new Blob([bytes], { type: mimeType }))`, which
   needs no URL, and returns a `Texture` with `flipY = false` and `RepeatWrapping`. This is an
   untested sketch. Check it against the three.js version in use.
