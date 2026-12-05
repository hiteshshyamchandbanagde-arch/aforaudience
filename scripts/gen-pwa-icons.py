"""Generate PWA icons from the AforAudience logo mark.

Icons are drawn programmatically (not from the SVG) so we control
each size exactly. The mark is "Crowd in the light" (Option 1, locked
5 Dec 2026): an A-shaped spotlight beam with six audience heads lit at
its foot, on a dark background, matching src/app/icon.svg. Geometry and
colours mirror src/lib/brand-logo.ts (64-unit box);
scripts/brand-logo.test.ts checks they still match. Drawn at 4x and
downsampled for smooth edges.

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
BG = "#0E0C0A"           # LOGO_COLORS.tile
BEAM = "#C8441A"         # LOGO_COLORS.beam
HEAD = "#F7F3EE"         # LOGO_COLORS.head
HEAD_ACCENT = "#C9973A"  # LOGO_COLORS.headAccent
BEAM_POINTS = [(32, 8), (51, 45), (13, 45)]  # LOGO_BEAM_PATH
HEAD_RING = 1.6                              # LOGO_HEAD_RING_WIDTH
HEADS = [(24.5, 39.5, 3.2, HEAD), (32, 39.5, 3.2, HEAD), (39.5, 39.5, 3.2, HEAD), (19.5, 50, 4.2, HEAD), (32, 50, 4.2, HEAD_ACCENT), (44.5, 50, 4.2, HEAD)]  # LOGO_HEADS
# --------------------------------------------------------------------

SS = 4  # supersampling factor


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

    draw.polygon([tx(p) for p in BEAM_POINTS], fill=BEAM)
    for cx, cy, r0, col in HEADS:
        x, y = tx((cx, cy))
        ring = (r0 + HEAD_RING / 2) * unit  # ring in the background colour
        r = (r0 - HEAD_RING / 2) * unit
        draw.ellipse([x - ring, y - ring, x + ring, y + ring], fill=BG)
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
