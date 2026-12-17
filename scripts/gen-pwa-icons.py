"""LEGACY (13 Dec 2026): the arch-A new logo is the default; the standard icon
files are now written by scripts/gen-newlogo-icons.py --default. Do not run
this script unless reverting to the old mark (it would overwrite them).

Generate PWA icons and favicons from the AforAudience logo mark.

The mark is Gemini's "Spotlight & Crowd" (Option 1, locked 5 Dec 2026):
a spotlight cone shaped like an A with a curved base, three heads inside
and the crowd below. Geometry and colours mirror src/lib/brand-logo.ts
exactly (copied from Gemini's master SVGs); scripts/brand-logo.test.ts
checks they still match. Drawn at 4x and downsampled for smooth edges.

  full mark (512 box)  -> app / home-screen icons (180, 192, 512, maskable)
  small mark (32 box)  -> favicons (16, 32, favicon.ico), where 13 heads
                          would blur

Generated:
  public/icon-192x192.png       (any-purpose, primary Android)
  public/icon-512x512.png       (any-purpose, Play Store / TWA)
  public/icon-maskable-192.png  (maskable, safe-zone padded)
  public/icon-maskable-512.png  (maskable, safe-zone padded)
  public/apple-touch-icon.png   (180x180, iOS home-screen)
  public/favicon-32x32.png      (browser tab)
  public/favicon-16x16.png      (browser tab)
  src/app/favicon.ico           (16 + 32, browser tab fallback)
"""
from PIL import Image, ImageDraw

# --- mirrors src/lib/brand-logo.ts ---------------------------------
TILE = "#0E0C0A"   # LOGO_COLORS.tile
BEAM = "#C8441A"   # LOGO_COLORS.beam
CREAM = "#F7F3EE"  # LOGO_COLORS.cream
AMBER = "#C9973A"  # LOGO_COLORS.amber
# LOGO_BEAM_PATH 'M256 64 L104 376 Q256 322 408 376 Z' (512 box)
BEAM_APEX, BEAM_LEFT, BEAM_CTRL, BEAM_RIGHT = (256, 64), (104, 376), (256, 322), (408, 376)
HEADS = [(256, 276, 22, CREAM), (192, 304, 20, CREAM), (320, 304, 20, CREAM), (256, 356, 28, AMBER), (176, 376, 23, AMBER), (336, 376, 23, AMBER), (114, 364, 19, CREAM), (398, 364, 19, CREAM), (256, 434, 32, AMBER), (174, 430, 24, AMBER), (338, 430, 24, AMBER), (102, 422, 21, CREAM), (410, 422, 21, CREAM)]  # LOGO_HEADS
# LOGO_SMALL (32 box): 'M16 3.5 L5.5 21.5 Q16 18.2 26.5 21.5 Z', tile rx 7
SMALL_APEX, SMALL_LEFT, SMALL_CTRL, SMALL_RIGHT = (16, 3.5), (5.5, 21.5), (16, 18.2), (26.5, 21.5)
SMALL_TILE_RADIUS = 7
SMALL_HEADS = [(16, 14.5, 2.3, CREAM), (8.5, 24.5, 2.6, CREAM), (16, 24.8, 3.2, AMBER), (23.5, 24.5, 2.6, CREAM)]  # LOGO_SMALL.heads
# --------------------------------------------------------------------

SS = 4  # supersampling factor


def _beam(apex, left, ctrl, right, steps=48):
    """Cone outline: apex, left base corner, quadratic curve to the right corner."""
    pts = [apex, left]
    for i in range(1, steps + 1):
        t = i / steps
        x = (1 - t) ** 2 * left[0] + 2 * (1 - t) * t * ctrl[0] + t ** 2 * right[0]
        y = (1 - t) ** 2 * left[1] + 2 * (1 - t) * t * ctrl[1] + t ** 2 * right[1]
        pts.append((x, y))
    return pts


def _draw_mark(draw, ox, oy, unit, apex, left, ctrl, right, heads):
    tx = lambda p: (ox + p[0] * unit, oy + p[1] * unit)
    draw.polygon([tx(p) for p in _beam(apex, left, ctrl, right)], fill=BEAM)
    for cx, cy, r0, col in heads:
        x, y = tx((cx, cy))
        r = r0 * unit
        draw.ellipse([x - r, y - r, x + r, y + r], fill=col)


def draw_icon(size, maskable=False):
    """Full mark on a full-bleed dark square (the OS rounds the corners).

    Maskable icons keep the mark inside the inner 80% (PWA safe zone).
    """
    big = size * SS
    img = Image.new("RGB", (big, big), TILE)
    draw = ImageDraw.Draw(img)
    scale = 0.80 if maskable else 1.0
    unit = big * scale / 512.0
    off = (big - 512 * unit) / 2
    _draw_mark(draw, off, off, unit, BEAM_APEX, BEAM_LEFT, BEAM_CTRL, BEAM_RIGHT, HEADS)
    return img.resize((size, size), Image.LANCZOS)


def draw_favicon(size):
    """Small mark with its own rounded tile, transparent corners."""
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    unit = big / 32.0
    draw.rounded_rectangle([0, 0, big - 1, big - 1], radius=SMALL_TILE_RADIUS * unit, fill=TILE)
    _draw_mark(draw, 0, 0, unit, SMALL_APEX, SMALL_LEFT, SMALL_CTRL, SMALL_RIGHT, SMALL_HEADS)
    return img.resize((size, size), Image.LANCZOS)


out_dir = "public"

for size, name in ((192, "icon-192x192.png"), (512, "icon-512x512.png")):
    draw_icon(size).save(f"{out_dir}/{name}", "PNG", optimize=True)
    print(f"  wrote {out_dir}/{name}")

draw_icon(180).save(f"{out_dir}/apple-touch-icon.png", "PNG", optimize=True)
print(f"  wrote {out_dir}/apple-touch-icon.png")

for size in (192, 512):
    draw_icon(size, maskable=True).save(f"{out_dir}/icon-maskable-{size}.png", "PNG", optimize=True)
    print(f"  wrote {out_dir}/icon-maskable-{size}.png")

for size in (16, 32):
    draw_favicon(size).save(f"{out_dir}/favicon-{size}x{size}.png", "PNG", optimize=True)
    print(f"  wrote {out_dir}/favicon-{size}x{size}.png")

draw_favicon(32).save("src/app/favicon.ico", sizes=[(16, 16), (32, 32)])
print("  wrote src/app/favicon.ico")
