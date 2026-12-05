"""Generate PWA icons from the AforAudience logo mark.

Icons are drawn programmatically (not from the SVG) so we control
each size exactly. The mark is the "Audience A" (chosen 5 Dec 2026):
an orange A whose crossbar is three audience heads, on a dark
background, matching src/app/icon.svg. Geometry and colours mirror
src/lib/brand-logo.ts (64-unit box); scripts/brand-logo.test.ts
checks they still match. Drawn at 4x and downsampled for smooth edges.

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
import math

# --- mirrors src/lib/brand-logo.ts ---------------------------------
BG = "#0E0C0A"          # LOGO_COLORS.tile
A_COLOR = "#C8441A"     # LOGO_COLORS.a
HEAD_SIDE = "#F7F3EE"   # LOGO_COLORS.headSide
HEAD_MIDDLE = "#C9973A" # LOGO_COLORS.headMiddle
A_POINTS = [(13, 53), (32, 13), (51, 53)]  # LOGO_A_PATH
A_STROKE = 6                               # LOGO_A_STROKE_WIDTH
HEAD_R = 3.4                               # LOGO_HEAD_RADIUS
HEADS = [(24, 47.5, HEAD_SIDE), (32, 44.5, HEAD_MIDDLE), (40, 47.5, HEAD_SIDE)]  # LOGO_HEADS
# --------------------------------------------------------------------

SS = 4  # supersampling factor


def _a_outline():
    """Polygon of the stroked A (butt ends, miter apex), 64-unit box."""
    (x0, y0), (x1, y1), (x2, y2) = A_POINTS
    w = A_STROKE / 2

    def normal(ax, ay, bx, by):
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy)
        return (-dy / L, dx / L)

    def intersect(p, d, q, e):
        # p + t*d = q + s*e
        den = d[0] * e[1] - d[1] * e[0]
        t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den
        return (p[0] + t * d[0], p[1] + t * d[1])

    nA = normal(x0, y0, x1, y1)
    nB = normal(x1, y1, x2, y2)
    dA = (x1 - x0, y1 - y0)
    dB = (x2 - x1, y2 - y1)
    pts = []
    for sgn in (1, -1):
        a0 = (x0 + sgn * nA[0] * w, y0 + sgn * nA[1] * w)
        b0 = (x1 + sgn * nB[0] * w, y1 + sgn * nB[1] * w)
        apex = intersect(a0, dA, b0, dB)
        b2 = (x2 + sgn * nB[0] * w, y2 + sgn * nB[1] * w)
        pts.append((a0, apex, b2))
    (o0, oapex, o2), (i0, iapex, i2) = pts
    return [o0, oapex, o2, i2, iapex, i0]


def draw_icon(size, maskable=False):
    """Draw the mark at the given size.

    For maskable icons, the PWA spec reserves an outer safe zone of
    ~10% on each side (Android may crop to a circle/squircle), so the
    mark is drawn inside the inner 80%.
    """
    big = size * SS
    img = Image.new("RGB", (big, big), BG)
    draw = ImageDraw.Draw(img)
    inset = big * (0.10 if maskable else 0.05)
    unit = (big - 2 * inset) / 64.0

    def tx(p):
        return (inset + p[0] * unit, inset + p[1] * unit)

    draw.polygon([tx(p) for p in _a_outline()], fill=A_COLOR)
    for cx, cy, col in HEADS:
        x, y = tx((cx, cy))
        r = HEAD_R * unit
        draw.ellipse([x - r, y - r, x + r, y + r], fill=col)
    return img.resize((size, size), Image.LANCZOS)


out_dir = "public"

# Regular (any-purpose) icons — used by Chrome / Firefox / Safari
for size in (16, 32, 192, 512):
    img = draw_icon(size, maskable=False)
    name = {
        16: "favicon-16x16.png",
        32: "favicon-32x32.png",
        192: "icon-192x192.png",
        512: "icon-512x512.png",
    }[size]
    img.save(f"{out_dir}/{name}", "PNG", optimize=True)
    print(f"  wrote {out_dir}/{name}")

# Apple touch icon — 180x180 is the iOS convention
img = draw_icon(180, maskable=False)
img.save(f"{out_dir}/apple-touch-icon.png", "PNG", optimize=True)
print(f"  wrote {out_dir}/apple-touch-icon.png")

# Maskable icons for Android adaptive icons / Play Store
for size in (192, 512):
    img = draw_icon(size, maskable=True)
    name = f"icon-maskable-{size}.png"
    img.save(f"{out_dir}/{name}", "PNG", optimize=True)
    print(f"  wrote {out_dir}/{name}")

# favicon.ico fallback (16 + 32), used by browsers that ask for /favicon.ico
draw_icon(32).save("src/app/favicon.ico", sizes=[(16, 16), (32, 32)])
print("  wrote src/app/favicon.ico")
