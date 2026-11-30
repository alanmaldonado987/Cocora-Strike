"""tools/build_terrain_textures.py

Texturas de suelo CC0 (ambientCG, incluidas en el repo CocoraStrike) reducidas a 512 px JPEG para el terreno del
juego: adoquín de calles, tierra de senderos, arena y grava del río, roca y pasto.
Uso: python -I tools/build_terrain_textures.py "<CocoraStrike>/Assets/Resources/Textures/Terrain"
"""
import os
import sys

from PIL import Image

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'client', 'assets', 'textures', 'terrain')
MAP = {
    'cobble': 'PavingStones150',
    'trail': 'Ground068',
    'sand': 'Ground080',
    'riverbed': 'Gravel041',
    'rock': 'Rock058',
    'soil': 'Ground048',
    'grass': 'Grass004',
}
os.makedirs(OUT, exist_ok=True)
for name, src in MAP.items():
    im = Image.open(os.path.join(SRC, f'{src}_Color.jpg')).convert('RGB')
    if im.height * 2 == im.width:
        # Textura 2:1 (adoquín): se apila dos veces para una tesela cuadrada sin deformar las piedras
        stacked = Image.new('RGB', (im.width, im.width))
        stacked.paste(im, (0, 0))
        stacked.paste(im, (0, im.height))
        im = stacked
    im = im.resize((512, 512), Image.LANCZOS)
    path = os.path.join(OUT, f'{name}.jpg')
    im.save(path, 'JPEG', quality=80, optimize=True)
    print(f'{name}.jpg <- {src} ({os.path.getsize(path) // 1024} KB)')
