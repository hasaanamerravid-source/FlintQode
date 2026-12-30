#!/usr/bin/env python3
"""FlintQode brand icon generator — chiseled flint `</>` mark.

Bold angular amber brackets with a light code slash on a matte graphite
squircle. Geometric and flat so it stays legible at 16px. Supersampled 4x.
"""
import math
import sys
from PIL import Image, ImageDraw, ImageFilter

SS = 4
N = 1024
W = N * SS

TOP = (34, 37, 45)
MID = (23, 26, 32)
BOT = (12, 14, 18)
AMBER_HI = (247, 199, 84)
AMBER_LO = (222, 150, 30)
INK = (238, 242, 247)


def v(x):
    return x * SS


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def vertical_gradient(size, stops):
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        t = y / (size - 1)
        c = stops[-1][1]
        for i in range(len(stops) - 1):
            p0, c0 = stops[i]
            p1, c1 = stops[i + 1]
            if p0 <= t <= p1:
                c = lerp(c0, c1, (t - p0) / max(1e-6, p1 - p0))
                break
        for x in range(size):
            px[x, y] = c
    return img


def rounded_mask(box, radius):
    m = Image.new("L", (W, W), 0)
    d = ImageDraw.Draw(m)
    x0, y0, x1, y1 = [v(c) for c in box]
    d.rounded_rectangle([x0, y0, x1, y1], radius=v(radius), fill=255)
    return m


def bracket_polys():
    # Left `<` and right `>` as thick chiseled chevrons (1024 space).
    left = [
        (196, 512),
        (392, 316),
        (452, 376),
        (322, 512),
        (452, 648),
        (392, 708),
    ]
    right = [(1024 - x, y) for (x, y) in left]
    return left, right


def slash_poly():
    # `/` parallelogram, shorter than the brackets, centred.
    tx, ty = 548, 408
    bx, by = 500, 632
    half = 25
    dx, dy = bx - tx, by - ty
    length = math.hypot(dx, dy)
    nx, ny = -dy / length * half, dx / length * half
    return [
        (tx + nx, ty + ny),
        (bx + nx, by + ny),
        (bx - nx, by - ny),
        (tx - nx, ty - ny),
    ]


MARK_SCALE = 1.12
MCX, MCY = 512.0, 512.0


def scale_poly(poly):
    out = []
    for x, y in poly:
        x = MCX + (x - MCX) * MARK_SCALE
        y = MCY + (y - MCY) * MARK_SCALE
        out.append((v(x), v(y)))
    return out


def build():
    # ---- squircle tile --------------------------------------------------
    tile_box = (56, 56, 968, 968)
    tile_r = 224
    tile_mask = rounded_mask(tile_box, tile_r)

    grad = vertical_gradient(W, [(0.0, TOP), (0.55, MID), (1.0, BOT)]).convert("RGBA")
    base = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    base.paste(grad, (0, 0), tile_mask)

    # subtle warm glow behind the mark, clipped to the tile
    glow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gcx, gcy, gr = v(512), v(520), v(430)
    for i in range(40, 0, -1):
        t = i / 40
        r = gr * t
        a = int(22 * (1 - t) ** 1.7)
        gd.ellipse([gcx - r, gcy - r, gcx + r, gcy + r], fill=(229, 169, 60, a))
    glow = glow.filter(ImageFilter.GaussianBlur(v(16)))
    glow.putalpha(Image.composite(glow.getchannel("A"), Image.new("L", (W, W), 0), tile_mask))
    base.alpha_composite(glow)

    # ---- amber brackets (gradient fill through a mask) ------------------
    mark_mask = Image.new("L", (W, W), 0)
    md = ImageDraw.Draw(mark_mask)
    left, right = bracket_polys()
    md.polygon(scale_poly(left), fill=255)
    md.polygon(scale_poly(right), fill=255)

    amber = vertical_gradient(W, [(0.0, AMBER_HI), (1.0, AMBER_LO)]).convert("RGBA")
    amber.putalpha(mark_mask)
    base.alpha_composite(amber)

    # ---- light code slash ----------------------------------------------
    slash_layer = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    sd = ImageDraw.Draw(slash_layer)
    sd.polygon(scale_poly(slash_poly()), fill=INK + (255,))
    base.alpha_composite(slash_layer)

    # ---- tile hairline ---------------------------------------------------
    line = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    ld = ImageDraw.Draw(line)
    x0, y0, x1, y1 = [v(c) for c in tile_box]
    ld.rounded_rectangle([x0 + v(2), y0 + v(2), x1 - v(2), y1 - v(2)],
                         radius=v(tile_r - 2), outline=(255, 255, 255, 22), width=v(3))
    base.alpha_composite(line)

    return base.resize((N, N), Image.LANCZOS)


def contact_sheet(icon, path):
    sheet = Image.new("RGB", (1280, 620), (28, 30, 35))
    d = ImageDraw.Draw(sheet)
    big = icon.resize((520, 520), Image.LANCZOS)
    sheet.paste(big, (50, 70), big)
    d.text((50, 36), "FlintQode — flint </> mark", fill=(230, 232, 236))

    sizes = [128, 64, 48, 32, 24, 16]
    # dark row
    d.rectangle([620, 60, 1240, 250], fill=(17, 18, 20))
    d.text((640, 74), "graphite taskbar", fill=(125, 133, 144))
    x = 648
    for s in sizes:
        im = icon.resize((s * 2, s * 2), Image.LANCZOS).resize((s, s), Image.LANCZOS)
        sheet.paste(im, (x, 150 - s // 2), im)
        d.text((x, 210), str(s), fill=(125, 133, 144))
        x += s + 30
    # light row
    d.rectangle([620, 300, 1240, 490], fill=(244, 244, 242))
    d.text((640, 314), "light surface", fill=(90, 94, 104))
    x = 648
    for s in sizes:
        im = icon.resize((s * 2, s * 2), Image.LANCZOS).resize((s, s), Image.LANCZOS)
        sheet.paste(im, (x, 390 - s // 2), im)
        d.text((x, 450), str(s), fill=(90, 94, 104))
        x += s + 30
    # solid tiles row (no transparency context)
    d.rectangle([620, 520, 1240, 590], fill=(40, 43, 50))
    x = 648
    for s in [48, 32, 24, 16]:
        im = icon.resize((s, s), Image.LANCZOS)
        sheet.paste(im, (x, 555 - s // 2), im)
        x += s + 30
    sheet.save(path)


if __name__ == "__main__":
    icon = build()
    out = sys.argv[1] if len(sys.argv) > 1 else "/tmp/opencode/flint-icon-1024.png"
    icon.save(out)
    contact_sheet(icon, "/tmp/opencode/flint-icon-sheet.png")
    print("wrote", out)
