# tools/build_foliage_textures.py
# Texturas de la cobertura del suelo (client/js/world/groundCover.js), dibujadas por código: mata de pasto y flor
# silvestre con canal alfa. Uso: python tools/build_foliage_textures.py  (requiere Pillow)
# - grass_clump.png: hojas curvas, base oscura y punta clara, algunas secas (amarillas).
# - wildflower.png: tres flores en sus tallos con hojas. Los pétalos son casi blancos (sin saturación): el juego
#   los tiñe con el color de cada flor; el centro amarillo y los tallos verdes conservan su color.
import math
import os
import random
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), '..', 'client', 'assets', 'textures', 'foliage')
SS = 4  # sobremuestreo para bordes suaves


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))


def bezier(p0, p1, p2, t):
    u = 1 - t
    return (u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1])


def blade(draw, base, tip, ctrl, w0, c0, c1, steps=14):
    """Hoja como tira de cuadriláteros a lo largo de una curva, afinándose hasta la punta."""
    prev = None
    for i in range(steps + 1):
        t = i / steps
        x, y = bezier(base, ctrl, tip, t)
        x2, y2 = bezier(base, ctrl, tip, min(1, t + 0.02))
        dx, dy = x2 - x, y2 - y
        ln = math.hypot(dx, dy) or 1
        nx, ny = -dy / ln, dx / ln
        w = w0 * (1 - t) ** 0.85 + 0.6 * SS
        l = (x - nx * w / 2, y - ny * w / 2)
        r = (x + nx * w / 2, y + ny * w / 2)
        if prev:
            draw.polygon([prev[0], prev[1], r, l], fill=lerp(c0, c1, t) + (255,))
        prev = (l, r)


def grass(size=512, seed=7):
    rnd = random.Random(seed)
    S = size * SS
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    blades = []
    for _ in range(64):
        bx = S * (0.18 + rnd.random() * 0.64)
        h = S * (0.42 + rnd.random() * 0.55)
        lean = (rnd.random() - 0.5) * S * 0.3 + (bx - S / 2) * 0.4
        tip = (min(S * 0.95, max(S * 0.05, bx + lean)), S - h)
        lean = tip[0] - bx
        ctrl = (bx + lean * 0.15, S - h * 0.55)
        dry = rnd.random() < 0.13
        dark = rnd.random() * 0.35
        c0 = lerp((38, 86, 30), (24, 58, 22), dark)
        c1 = (176, 168, 82) if dry else lerp((132, 196, 74), (96, 160, 56), dark)
        blades.append((h, (bx, S), tip, ctrl, S * (0.016 + rnd.random() * 0.014), c0, c1))
    # Primero las altas (detrás), delante las bajas
    for h, base, tip, ctrl, w, c0, c1 in sorted(blades, key=lambda b: -b[0]):
        blade(d, base, tip, ctrl, w, c0, c1)
    return im.resize((size, size), Image.LANCZOS)


def flower_head(d, cx, cy, r, rnd, petals):
    rot = rnd.random() * math.pi
    for k in range(petals):
        a = rot + k * 2 * math.pi / petals
        # Pétalo: elipse girada, como polígono
        pts = []
        for j in range(24):
            t = j / 24 * 2 * math.pi
            px, py = math.cos(t) * r * 0.5, math.sin(t) * r * 0.2
            px += r * 0.55
            pts.append((cx + px * math.cos(a) - py * math.sin(a), cy + px * math.sin(a) * 0.8 + py * math.cos(a) * 0.8))
        shade = 225 + rnd.randint(0, 25)
        d.polygon(pts, fill=(shade, shade, shade - 6, 255))
        # Vena más oscura (gris): sigue sin saturación, así se tiñe igual
        d.line([(cx, cy), (cx + r * 0.85 * math.cos(a), cy + r * 0.85 * math.sin(a) * 0.8)], fill=(204, 204, 202, 255), width=max(1, int(r * 0.03)))
    d.ellipse([cx - r * 0.24, cy - r * 0.2, cx + r * 0.24, cy + r * 0.2], fill=(236, 178, 34, 255))
    d.ellipse([cx - r * 0.12, cy - r * 0.1, cx + r * 0.08, cy + r * 0.06], fill=(250, 214, 80, 255))


def wildflower(size=512, seed=11):
    rnd = random.Random(seed)
    S = size * SS
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    heads = [(0.5, 0.2, 0.17), (0.27, 0.42, 0.13), (0.74, 0.36, 0.14)]
    for hx, hy, hr in heads:
        base = (S * (0.5 + (hx - 0.5) * 0.3), S)
        top = (S * hx, S * hy)
        ctrl = (S * (hx + (rnd.random() - 0.5) * 0.12), S * (hy + 0.45))
        blade(d, base, top, ctrl, S * 0.016, (40, 92, 34), (70, 130, 48))
        # Hojas en el tallo
        for side in (-1, 1):
            ly = S * (0.72 + rnd.random() * 0.18)
            lx = base[0] + (top[0] - base[0]) * (S - ly) / (S - top[1])
            blade(d, (lx, ly), (lx + side * S * 0.16, ly - S * 0.12), (lx + side * S * 0.1, ly - S * 0.01), S * 0.035, (38, 90, 32), (88, 150, 58))
    for hx, hy, hr in heads:
        flower_head(d, S * hx, S * hy, S * hr, rnd, rnd.choice([5, 6, 8]))
    return im.resize((size, size), Image.LANCZOS)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    grass().save(os.path.join(OUT, 'grass_clump.png'), optimize=True)
    wildflower().save(os.path.join(OUT, 'wildflower.png'), optimize=True)
    print('listo:', OUT)
