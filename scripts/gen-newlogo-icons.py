"""Generate the new-logo ("small mark") favicon + app icon set.

The new logo is the DEFAULT since 13 Dec 2026. Plain run: writes the
source set into public/brand/newmark/. With --default it also writes the
same art to the standard icon filenames the app, manifest and browsers use
(these replaced the Spotlight & Crowd icons from scripts/gen-pwa-icons.py,
which is now legacy):
  public/icon-192x192.png, public/icon-512x512.png   rounded tile, 78% mark
  public/icon-maskable-192.png, icon-maskable-512.png full-bleed tile, 60% mark
  public/apple-touch-icon.png (180)                   full-bleed tile, 78% mark
  public/favicon-16x16.png, public/favicon-32x32.png  rounded tile, sharpened
  src/app/favicon.ico (16 + 32)
src/app/icon.svg was removed (13 Dec): it was the old mark as vector, and
without it Next serves src/app/favicon.ico as the tab icon.

Source: docs/brand/small-mark-source.png (2048x2048 RGBA, approved by
Hitesh, Gemini "small mark"). Brand rule: the mark is only scaled and
placed, never recoloured, redrawn or cropped into. The source is trimmed
to the mark's own bounding box (alpha >= 8), which leaves out the small
Gemini sparkle watermark in the bottom-right corner (outside the mark),
and near-zero alpha noise (< 8/255) is cleared so the transparent gaps
between the parts stay fully transparent and the tile colour shows through.

Generated into public/brand/newmark/ (checked by scripts/newlogo-icons.test.ts):
  favicon-16.png, favicon-32.png, favicon.ico (16 + 32)   rounded tile, 78% mark, light unsharp mask
  apple-touch-icon.png (180)                              full-bleed square tile (iOS rounds it), 78% mark
  icon-192.png, icon-512.png                              rounded tile (radius 22%), 78% mark
  icon-maskable-192.png, icon-maskable-512.png            full-bleed square tile, 60% mark (inside 80% safe zone)
  splash-mark-512.png                                     mark only, transparent, 78% (future Android splash)

Run: python3 scripts/gen-newlogo-icons.py [--default]   (needs Pillow)

Batch 4 A2 item 8 (25 Dec 2026) - --badge writes ONLY the Android
notification badge, public/push-badge-mark-96.png: the same small mark as
icon-192x192.png as a white silhouette on transparent (Android draws a
badge from its alpha only), no tile, mark at 92% of the 96 box. The mark's
own alpha is kept (its transparent gaps stay gaps); only the colour is
white, which is what a badge is. The old push-badge-96.png (the detailed
mark with the birds) is no longer used by public/sw.js.
  python3 scripts/gen-newlogo-icons.py --badge
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "docs", "brand", "small-mark-source.png")
OUT = os.path.join(ROOT, "public", "brand", "newmark")

TILE = (0x0A, 0x0A, 0x0A, 255)  # #0A0A0A
RADIUS = 0.22  # corner radius, fraction of tile size
ANY_MARK = 0.78  # mark bbox, fraction of tile (any-purpose)
MASKABLE_MARK = 0.60  # mark bbox, fraction of tile (maskable, inside the 80% safe zone)
ALPHA_NOISE = 8  # alpha below this in the source is background noise
SS = 4  # tile/rounding supersampling factor


def load_mark():
    src = Image.open(SRC).convert("RGBA")
    alpha = src.getchannel("A")
    solid = alpha.point(lambda v: 255 if v >= ALPHA_NOISE else 0)
    # The mark sits in the middle; the watermark sparkle sits alone in the
    # bottom-right corner, outside the mark's box. Find the mark's box
    # without the corner, then make sure nothing else is outside it.
    w, h = src.size
    corner = (int(w * 0.9), int(h * 0.9))
    box = solid.crop((0, 0, corner[0], corner[1])).getbbox()
    mark = src.crop(box)
    a = mark.getchannel("A").point(lambda v: v if v >= ALPHA_NOISE else 0)
    mark.putalpha(a)
    return mark


def scaled_mark(mark, px):
    """Scale the mark so its longer side is px (Lanczos), keeping aspect."""
    mw, mh = mark.size
    k = px / max(mw, mh)
    return mark.resize((max(1, round(mw * k)), max(1, round(mh * k))), Image.LANCZOS)


def tile(size, rounded):
    if not rounded:
        return Image.new("RGBA", (size, size), TILE)
    big = size * SS
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, big - 1, big - 1], radius=round(big * RADIUS), fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    t = Image.new("RGBA", (size, size), TILE)
    t.putalpha(mask)
    return t


def place(base, mark_img):
    x = (base.width - mark_img.width) // 2
    y = (base.height - mark_img.height) // 2
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    layer.paste(mark_img, (x, y))
    return Image.alpha_composite(base, layer)


def sharpen_rgb(img):
    """Light unsharp mask on colour only; the alpha (tile shape) is kept."""
    rgb = img.convert("RGB").filter(ImageFilter.UnsharpMask(radius=0.6, percent=60, threshold=2))
    out = rgb.convert("RGBA")
    out.putalpha(img.getchannel("A"))
    return out


def icon(mark, size, rounded, frac, sharpen=False):
    m = scaled_mark(mark, round(size * frac))
    if sharpen:
        # Sharpen the mark itself (not the tile edge) after downsampling.
        m = sharpen_rgb(m)
    return place(tile(size, rounded), m)


def write_defaults(mark, f16, f32):
    """The standard icon filenames (same images as the newmark set)."""
    pub = lambda name: os.path.join(ROOT, "public", name)
    f16.save(pub("favicon-16x16.png"), optimize=True)
    f32.save(pub("favicon-32x32.png"), optimize=True)
    f32.save(os.path.join(ROOT, "src", "app", "favicon.ico"), format="ICO", sizes=[(16, 16), (32, 32)], append_images=[f16])
    icon(mark, 180, False, ANY_MARK).save(pub("apple-touch-icon.png"), optimize=True)
    for s in (192, 512):
        icon(mark, s, True, ANY_MARK).save(pub(f"icon-{s}x{s}.png"), optimize=True)
        icon(mark, s, False, MASKABLE_MARK).save(pub(f"icon-maskable-{s}.png"), optimize=True)
    print("default icon files written")


BADGE_SIZE = 96
BADGE_MARK = 0.92  # mark bbox, fraction of the badge box
BADGE_FILE = os.path.join(ROOT, "public", "push-badge-mark-96.png")


def badge(mark, size=BADGE_SIZE):
    """White silhouette of the mark on transparent (alpha = the mark's alpha)."""
    m = scaled_mark(mark, round(size * BADGE_MARK))
    white = Image.new("RGBA", m.size, (255, 255, 255, 0))
    white.putalpha(m.getchannel("A"))
    return place(Image.new("RGBA", (size, size), (255, 255, 255, 0)), white)


def main():
    if "--badge" in sys.argv[1:]:
        badge(load_mark()).save(BADGE_FILE, optimize=True)
        print(os.path.basename(BADGE_FILE), os.path.getsize(BADGE_FILE), "bytes")
        return
    os.makedirs(OUT, exist_ok=True)
    mark = load_mark()
    out = lambda name: os.path.join(OUT, name)

    f16 = icon(mark, 16, True, ANY_MARK, sharpen=True)
    f32 = icon(mark, 32, True, ANY_MARK, sharpen=True)
    f16.save(out("favicon-16.png"), optimize=True)
    f32.save(out("favicon-32.png"), optimize=True)
    f32.save(out("favicon.ico"), format="ICO", sizes=[(16, 16), (32, 32)], append_images=[f16])

    icon(mark, 180, False, ANY_MARK).save(out("apple-touch-icon.png"), optimize=True)
    for s in (192, 512):
        icon(mark, s, True, ANY_MARK).save(out(f"icon-{s}.png"), optimize=True)
        icon(mark, s, False, MASKABLE_MARK).save(out(f"icon-maskable-{s}.png"), optimize=True)

    if "--default" in sys.argv[1:]:
        write_defaults(mark, f16, f32)

    splash = place(Image.new("RGBA", (512, 512), (0, 0, 0, 0)), scaled_mark(mark, round(512 * ANY_MARK)))
    splash.save(out("splash-mark-512.png"), optimize=True)

    for name in sorted(os.listdir(OUT)):
        print(name, os.path.getsize(out(name)), "bytes")


if __name__ == "__main__":
    main()
