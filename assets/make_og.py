#!/usr/bin/env python3
"""Generate the social-share (Open Graph) card with Pillow. Run once;
the PNG is committed. Re-run if branding/copy changes."""
from PIL import Image, ImageDraw, ImageFont
import os

W, H = 1200, 630
img = Image.new("RGB", (W, H))
px = img.load()

# Diagonal amber -> dark-slate gradient
top = (224, 133, 47)   # #e0852f
bot = (16, 18, 24)     # #101218
for y in range(H):
    for x in range(0, W, 1):
        t = (x / W * 0.32 + y / H * 0.68)
        r = int(top[0] + (bot[0] - top[0]) * t)
        g = int(top[1] + (bot[1] - top[1]) * t)
        b = int(top[2] + (bot[2] - top[2]) * t)
        px[x, y] = (r, g, b)

draw = ImageDraw.Draw(img, "RGBA")

# faint grid
for gx in range(0, W, 60):
    draw.line([(gx, 0), (gx, H)], fill=(255, 255, 255, 7), width=1)
for gy in range(0, H, 60):
    draw.line([(0, gy), (W, gy)], fill=(255, 255, 255, 7), width=1)

# Signature rising cost curve, lower right (evokes the in-app context-growth chart)
import math
ox, oy, cw, ch = 690, 470, 430, 150  # origin x/y (baseline), width, height
# "no caching" curve (steep, super-linear)
off_pts, on_pts = [], []
for i in range(13):
    fx = ox + cw * (i / 12)
    off_v = (i / 12) ** 1.55           # convex growth
    on_v = (i / 12) * 0.42 + (i / 12) ** 1.2 * 0.12
    off_pts.append((fx, oy - ch * off_v))
    on_pts.append((fx, oy - ch * on_v))
# area under the cached curve
area = on_pts + [(ox + cw, oy), (ox, oy)]
draw.polygon(area, fill=(240, 149, 74, 40))
draw.line(off_pts, fill=(150, 162, 178, 230), width=4, joint="curve")
draw.line(on_pts, fill=(240, 149, 74, 245), width=4, joint="curve")
draw.ellipse([off_pts[-1][0] - 6, off_pts[-1][1] - 6, off_pts[-1][0] + 6, off_pts[-1][1] + 6], fill=(150, 162, 178, 255))
draw.ellipse([on_pts[-1][0] - 6, on_pts[-1][1] - 6, on_pts[-1][0] + 6, on_pts[-1][1] + 6], fill=(240, 149, 74, 255))


def font(paths, size):
    for p in paths:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


bold = ["/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/HelveticaNeue.ttc", "/Library/Fonts/Arial Bold.ttf"]
reg = ["/System/Library/Fonts/Supplemental/Arial.ttf",
       "/System/Library/Fonts/Helvetica.ttc", "/Library/Fonts/Arial.ttf"]
mono = ["/System/Library/Fonts/Menlo.ttc", "/System/Library/Fonts/Courier.ttc"]

f_brand = font(bold, 40)
f_h1 = font(bold, 72)
f_sub = font(reg, 33)
f_mono = font(mono, 26)

M = 72

# Brand mark (three tally bars) + name
draw.rounded_rectangle([M, 60, M + 48, 108], radius=12, fill=(255, 255, 255, 26))
draw.rounded_rectangle([M + 11, 86, M + 19, 100], radius=2, fill=(255, 255, 255, 240))
draw.rounded_rectangle([M + 21, 76, M + 29, 100], radius=2, fill=(255, 255, 255, 200))
draw.rounded_rectangle([M + 31, 82, M + 39, 100], radius=2, fill=(255, 255, 255, 150))
draw.text((M + 62, 64), "TokenTally", font=f_brand, fill=(255, 255, 255, 255))

# Headline
draw.text((M, 210), "LLM API cost,", font=f_h1, fill=(255, 255, 255))
draw.text((M, 292), "modelled properly.", font=f_h1, fill=(255, 255, 255))

# Subline
draw.text((M, 404), "Prompt caching, batch discounts, and the agent", font=f_sub, fill=(232, 224, 214))
draw.text((M, 444), "context tax, not just tokens times price.", font=f_sub, fill=(232, 224, 214))

# mono chips
chips = ["caching", "batch", "agent loops", "9 providers"]
cx = M
for c in chips:
    bbox = draw.textbbox((0, 0), c, font=f_mono)
    w = bbox[2] - bbox[0]
    draw.rounded_rectangle([cx, 516, cx + w + 28, 560], radius=22, outline=(255, 255, 255, 90), width=2)
    draw.text((cx + 14, 522), c, font=f_mono, fill=(255, 255, 255, 230))
    cx += w + 28 + 14

img.save(os.path.join(os.path.dirname(__file__), "og.png"))
print("wrote og.png", img.size)
