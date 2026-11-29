"""SpareKey logo: a house-shaped key bow on a violet tile, with a lime spark for the agent.

One geometry, written as SVG (web, README, twin, dashboard), PNG app icons (Pillow, drawn at 8x and scaled down)
and an Android vector drawable. Run from the repository root after changing the design:

    backend/case-brain/.venv/bin/python tools/brand/make_logo.py
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
VIOLET_LIGHT, VIOLET_DARK, LAVENDER, LIME = "#8B5CF6", "#3B0D8C", "#E9E1FF", "#C6F432"

# Geometry in a 64 x 64 box.
HOUSE = [(32, 7.5), (46.5, 20.5), (46.5, 33.5), (17.5, 33.5), (17.5, 20.5)]
RING = (32, 22.2, 3.7)  # the round top of the keyhole in the bow: cx, cy, r
SLOT = [(30.3, 24.2), (33.7, 24.2), (34.9, 30.4), (29.1, 30.4)]  # the keyhole slot below it
SHAFT = (29.6, 32, 34.4, 56.5)  # x0, y0, x1, y1; the bottom end is rounded
TEETH = [(34.4, 43.5, 40.5, 47.4), (34.4, 50.2, 38.8, 54)]
SPARK = (50.5, 12.5, 7.0)  # big four-point star: cx, cy, radius
SPARK_SMALL = (13.5, 47, 3.6)


def star(cx: float, cy: float, r: float, steps: int = 12) -> list[tuple[float, float]]:
    """A four-point star with concave sides (quadratic curves through the centre), as a polygon."""
    tips = [(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)]
    pts: list[tuple[float, float]] = []
    for i in range(4):
        (x0, y0), (x1, y1) = tips[i], tips[(i + 1) % 4]
        for s in range(steps):
            t = s / steps
            # control point pulled to the centre gives the pinched sparkle shape
            px = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t**2 * x1
            py = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t**2 * y1
            pts.append((px, py))
    return pts


def star_path(cx: float, cy: float, r: float) -> str:
    return (
        f"M{cx:g} {cy - r:g}Q{cx:g} {cy:g} {cx + r:g} {cy:g}Q{cx:g} {cy:g} {cx:g} {cy + r:g}"
        f"Q{cx:g} {cy:g} {cx - r:g} {cy:g}Q{cx:g} {cy:g} {cx:g} {cy - r:g}Z"
    )


def key_path() -> str:
    house = "M" + "L".join(f"{x:g} {y:g}" for x, y in HOUSE) + "Z"
    cx, cy, r = RING
    ring = f"M{cx - r:g} {cy:g}a{r:g} {r:g} 0 1 0 {2 * r:g} 0a{r:g} {r:g} 0 1 0 {-2 * r:g} 0Z"
    ring += "M" + "L".join(f"{x:g} {y:g}" for x, y in reversed(SLOT)) + "Z"
    x0, y0, x1, y1 = SHAFT
    w = (x1 - x0) / 2
    shaft = f"M{x0:g} {y0:g}H{x1:g}V{y1 - w:g}a{w:g} {w:g} 0 0 1 {-2 * w:g} 0Z"
    teeth = "".join(f"M{a:g} {b:g}H{c:g}V{d:g}H{a:g}Z" for a, b, c, d in TEETH)
    return house + ring + shaft + teeth


def svg() -> str:
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="SpareKey">
  <defs>
    <linearGradient id="sk-tile" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="{VIOLET_LIGHT}"/>
      <stop offset="1" stop-color="{VIOLET_DARK}"/>
    </linearGradient>
    <linearGradient id="sk-key" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset="1" stop-color="{LAVENDER}"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="15" fill="url(#sk-tile)"/>
  <path d="M15 1h34a14 14 0 0 1 14 14v6C44 12 20 12 1 21v-6A14 14 0 0 1 15 1Z" fill="#FFFFFF" opacity=".08"/>
  <path fill="url(#sk-key)" fill-rule="evenodd" d="{key_path()}"/>
  <path fill="{LIME}" d="{star_path(*SPARK)}"/>
  <path fill="{LIME}" opacity=".75" d="{star_path(*SPARK_SMALL)}"/>
</svg>
"""


def hex_rgb(h: str) -> tuple[int, int, int]:
    return int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)


def gradient(size: int, a: str, b: str, diagonal: bool) -> Image.Image:
    ra, rb = hex_rgb(a), hex_rgb(b)
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = ((x + y) / (2 * (size - 1))) if diagonal else y / (size - 1)
            px[x, y] = tuple(round(ra[i] + (rb[i] - ra[i]) * t) for i in range(3))
    return img


def png(size: int) -> Image.Image:
    big = 1024
    s = big / 64
    sc = lambda pts: [(x * s, y * s) for x, y in pts]  # noqa: E731
    tile_mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(tile_mask).rounded_rectangle((0, 0, big - 1, big - 1), radius=15 * s, fill=255)
    out = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    out.paste(gradient(big, VIOLET_LIGHT, VIOLET_DARK, diagonal=True), mask=tile_mask)

    key_mask = Image.new("L", (big, big), 0)
    d = ImageDraw.Draw(key_mask)
    d.polygon(sc(HOUSE), fill=255)
    cx, cy, r = RING
    d.ellipse(((cx - r) * s, (cy - r) * s, (cx + r) * s, (cy + r) * s), fill=0)
    d.polygon(sc(SLOT), fill=0)
    x0, y0, x1, y1 = SHAFT
    w = (x1 - x0) / 2
    d.rectangle((x0 * s, y0 * s, x1 * s, (y1 - w) * s), fill=255)
    d.ellipse((x0 * s, (y1 - 2 * w) * s, x1 * s, y1 * s), fill=255)
    for a, b, c, e in TEETH:
        d.rectangle((a * s, b * s, c * s, e * s), fill=255)
    out.paste(gradient(big, "#FFFFFF", LAVENDER, diagonal=False), mask=key_mask)

    sparks = ImageDraw.Draw(out)
    sparks.polygon(sc(star(*SPARK)), fill=LIME)
    small = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    ImageDraw.Draw(small).polygon(sc(star(*SPARK_SMALL)), fill=(*hex_rgb(LIME), 191))
    out = Image.alpha_composite(out, small)
    return out.resize((size, size), Image.LANCZOS)


def android_vector() -> str:
    return f"""<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="48dp" android:height="48dp" android:viewportWidth="64" android:viewportHeight="64">
    <path android:fillColor="{VIOLET_DARK}" android:pathData="M15,0H49A15,15 0,0 1,64 15V49A15,15 0,0 1,49 64H15A15,15 0,0 1,0 49V15A15,15 0,0 1,15 0Z"/>
    <path android:fillColor="#FFFFFF" android:fillType="evenOdd" android:pathData="{key_path()}"/>
    <path android:fillColor="{LIME}" android:pathData="{star_path(*SPARK)}"/>
    <path android:fillColor="{LIME}" android:fillAlpha="0.75" android:pathData="{star_path(*SPARK_SMALL)}"/>
</vector>
"""


def main() -> None:
    logo = svg()
    for path in (
        "assets/sparekey-logo.svg",
        "frontend/sparekey-web/sparekey-icon.svg",
        "frontend/brain-dashboard/sparekey-logo.svg",
        "frontend/3d-building-twin-lindenhof-sample/public/sparekey-logo.svg",
        "frontend/web/public/sparekey-logo.svg",
    ):
        (ROOT / path).write_text(logo)
    for size in (192, 512):
        png(size).save(ROOT / f"frontend/sparekey-web/sparekey-icon-{size}.png", optimize=True)
    (ROOT / "frontend/sparekey-android/src/main/res/drawable/ic_sparekey.xml").write_text(android_vector())
    print("logo written")


if __name__ == "__main__":
    main()
