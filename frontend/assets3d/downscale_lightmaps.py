"""Write the 1024 px lightmaps the landing page loads on phones and touch screens.

Run headless from the repo root (Blender 5.2, a few seconds):
    blender -b --factory-startup -P frontend/assets3d/downscale_lightmaps.py

For every <name>_lightmap.png in frontend/web/public/models/textured/, this averages each 2 x 2 block
of texels in linear light and writes <name>_lightmap_1024.png beside it. The GLBs keep their UVs
and name only the full-size file; the web app swaps the URL on small screens
(frontend/web/src/landing/scene.ts). The same input gives the same bytes, and the PNGs carry no
text chunks.
"""

from pathlib import Path

import bpy
import numpy as np

TEXTURED = Path(__file__).resolve().parent.parent / "web" / "public" / "models" / "textured"


def srgb_decode(encoded):
    return np.where(encoded <= 0.04045, encoded / 12.92, ((encoded + 0.055) / 1.055) ** 2.4)


def srgb_encode(linear):
    linear = np.clip(linear, 0.0, 1.0)
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)


def downscale(path):
    source = bpy.data.images.load(str(path))
    source.colorspace_settings.name = "sRGB"
    width, height = source.size
    pixels = np.empty(width * height * 4, dtype=np.float32)
    source.pixels.foreach_get(pixels)
    bpy.data.images.remove(source)
    # Byte images hand out their stored (sRGB-encoded) values; average the light, not the code values.
    linear = srgb_decode(pixels.reshape(height, width, 4)[..., :3].astype(np.float64))
    half = linear.reshape(height // 2, 2, width // 2, 2, 3).mean(axis=(1, 3))
    rgba = np.ones((height // 2, width // 2, 4), dtype=np.float32)
    rgba[..., :3] = srgb_encode(half)

    target = path.with_name(f"{path.stem}_{width // 2}.png")
    image = bpy.data.images.new(target.stem, width // 2, height // 2, alpha=False)
    image.colorspace_settings.name = "sRGB"
    image.pixels.foreach_set(rgba.ravel())
    image.filepath_raw = str(target)
    image.file_format = "PNG"
    image.save()
    bpy.data.images.remove(image)
    print(f"{target.name}: {target.stat().st_size} bytes")


for lightmap in sorted(TEXTURED.glob("*_lightmap.png")):
    downscale(lightmap)
