"""tools/optimize_glb.py

Optimiza modelos .glb (p. ej. los generados con Meshy del repo CocoraStrike) para el juego web en LAN.

- Deja solo la textura de color (baseColor): el juego es cel-shaded (MeshToonMaterial) y no usa rugosidad,
  metalicidad ni mapas de normales. Eso solo ya quita ~2/3 del peso.
- Redimensiona la textura a --tex píxeles (lado mayor) y la recodifica en JPEG (PNG si tiene alfa).
- --anim-only: conserva únicamente la jerarquía de nodos y las animaciones (para cargar clips extra que se
  aplican al esqueleto de otro modelo con los mismos nombres de hueso).
- Reempaqueta el buffer binario con solo lo que se usa (alineado a 4 bytes, como exige glTF).

Uso: python -I tools/optimize_glb.py ENTRADA.glb SALIDA.glb [--tex 1024] [--quality 82] [--anim-only]
Solo lee archivos: no ejecuta nada del modelo.
"""

import argparse
import io
import json
import struct
import sys

from PIL import Image

GLB_MAGIC = b'glTF'
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942


def read_glb(path):
    data = open(path, 'rb').read()
    if data[:4] != GLB_MAGIC:
        raise SystemExit(f'{path}: no es un GLB (¿puntero de Git LFS sin descargar?)')
    offset = 12
    gltf, binary = None, b''
    while offset < len(data):
        length, ctype = struct.unpack('<II', data[offset:offset + 8])
        chunk = data[offset + 8:offset + 8 + length]
        if ctype == CHUNK_JSON:
            gltf = json.loads(chunk)
        elif ctype == CHUNK_BIN:
            binary = chunk
        offset += 8 + length
    return gltf, binary


def write_glb(path, gltf, binary):
    js = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    binary += b'\x00' * ((4 - len(binary) % 4) % 4)
    total = 12 + 8 + len(js) + (8 + len(binary) if binary else 0)
    with open(path, 'wb') as fh:
        fh.write(struct.pack('<4sII', GLB_MAGIC, 2, total))
        fh.write(struct.pack('<II', len(js), CHUNK_JSON) + js)
        if binary:
            fh.write(struct.pack('<II', len(binary), CHUNK_BIN) + binary)


def view_bytes(gltf, binary, view_index):
    bv = gltf['bufferViews'][view_index]
    start = bv.get('byteOffset', 0)
    return binary[start:start + bv['byteLength']]


def recode_image(raw, max_side, quality):
    img = Image.open(io.BytesIO(raw))
    has_alpha = img.mode in ('RGBA', 'LA') or (img.mode == 'P' and 'transparency' in img.info)
    if has_alpha:
        img = img.convert('RGBA')
        if img.getchannel('A').getextrema()[0] >= 250:  # alfa totalmente opaco: no hace falta
            has_alpha = False
    img = img.convert('RGBA' if has_alpha else 'RGB')
    scale = min(1.0, max_side / max(img.size))
    if scale < 1.0:
        img = img.resize((max(1, round(img.width * scale)), max(1, round(img.height * scale))), Image.LANCZOS)
    out = io.BytesIO()
    if has_alpha:
        img.save(out, 'PNG', optimize=True)
        return out.getvalue(), 'image/png', img.size
    img.save(out, 'JPEG', quality=quality, optimize=True, progressive=False)
    return out.getvalue(), 'image/jpeg', img.size


def optimize(gltf, binary, max_side, quality, anim_only):
    # 1) Materiales: solo color base, sin metal ni rugosidad (look toon)
    if anim_only:
        for node in gltf.get('nodes', []):
            node.pop('mesh', None)
            node.pop('skin', None)
        for key in ('meshes', 'skins', 'materials', 'textures', 'images', 'samplers'):
            gltf.pop(key, None)
    for mat in gltf.get('materials', []):
        pbr = mat.setdefault('pbrMetallicRoughness', {})
        pbr.pop('metallicRoughnessTexture', None)
        pbr['metallicFactor'] = 0.0
        pbr['roughnessFactor'] = 1.0
        for key in ('normalTexture', 'occlusionTexture', 'emissiveTexture'):
            mat.pop(key, None)

    # 2) Texturas e imágenes realmente usadas (remapeo de índices)
    used_tex = sorted({m['pbrMetallicRoughness']['baseColorTexture']['index']
                       for m in gltf.get('materials', [])
                       if 'baseColorTexture' in m.get('pbrMetallicRoughness', {})})
    tex_map = {old: new for new, old in enumerate(used_tex)}
    textures = [gltf['textures'][i] for i in used_tex] if used_tex else []
    used_img = sorted({t['source'] for t in textures if 'source' in t})
    img_map = {old: new for new, old in enumerate(used_img)}
    for t in textures:
        if 'source' in t:
            t['source'] = img_map[t['source']]
    for mat in gltf.get('materials', []):
        bc = mat['pbrMetallicRoughness'].get('baseColorTexture')
        if bc:
            bc['index'] = tex_map[bc['index']]

    # 3) Accesores usados por mallas, pieles y animaciones (remapeo de índices)
    used_acc = set()
    for mesh in gltf.get('meshes', []):
        for prim in mesh.get('primitives', []):
            used_acc.update(prim.get('attributes', {}).values())
            if 'indices' in prim:
                used_acc.add(prim['indices'])
            for target in prim.get('targets', []):
                used_acc.update(target.values())
    for skin in gltf.get('skins', []):
        if 'inverseBindMatrices' in skin:
            used_acc.add(skin['inverseBindMatrices'])
    for anim in gltf.get('animations', []):
        for s in anim.get('samplers', []):
            used_acc.update((s['input'], s['output']))
    used_acc = sorted(used_acc)
    acc_map = {old: new for new, old in enumerate(used_acc)}
    accessors = [gltf['accessors'][i] for i in used_acc]
    for mesh in gltf.get('meshes', []):
        for prim in mesh.get('primitives', []):
            prim['attributes'] = {k: acc_map[v] for k, v in prim['attributes'].items()}
            if 'indices' in prim:
                prim['indices'] = acc_map[prim['indices']]
            prim['targets'] = [{k: acc_map[v] for k, v in t.items()} for t in prim.get('targets', [])]
            if not prim['targets']:
                del prim['targets']
            if 'material' in prim and prim['material'] >= len(gltf.get('materials', [])):
                del prim['material']
    for skin in gltf.get('skins', []):
        if 'inverseBindMatrices' in skin:
            skin['inverseBindMatrices'] = acc_map[skin['inverseBindMatrices']]
    for anim in gltf.get('animations', []):
        for s in anim.get('samplers', []):
            s['input'] = acc_map[s['input']]
            s['output'] = acc_map[s['output']]
    for a in accessors:
        if 'sparse' in a:
            raise SystemExit('accesores dispersos (sparse) no soportados')

    # 4) Reempaquetar el binario: vistas de accesores + imágenes recodificadas
    new_bin = bytearray()
    new_views = []

    def add_view(raw, extra):
        while len(new_bin) % 4:
            new_bin.append(0)
        view = {'buffer': 0, 'byteOffset': len(new_bin), 'byteLength': len(raw), **extra}
        new_bin.extend(raw)
        new_views.append(view)
        return len(new_views) - 1

    view_map = {}
    for a in accessors:
        if 'bufferView' not in a:
            continue
        old = a['bufferView']
        if old not in view_map:
            bv = gltf['bufferViews'][old]
            extra = {k: v for k, v in bv.items() if k in ('byteStride', 'target')}
            view_map[old] = add_view(view_bytes(gltf, binary, old), extra)
        a['bufferView'] = view_map[old]

    images = []
    for old in used_img:
        im = gltf['images'][old]
        raw = view_bytes(gltf, binary, im['bufferView']) if 'bufferView' in im else None
        if raw is None:
            raise SystemExit('imágenes externas (uri) no soportadas')
        data, mime, size = recode_image(raw, max_side, quality)
        images.append({'bufferView': add_view(data, {}), 'mimeType': mime, **({'name': im['name']} if 'name' in im else {})})
        print(f'    textura {size[0]}x{size[1]} {mime} {len(data) // 1024} KB', file=sys.stderr)

    gltf['accessors'] = accessors
    gltf['bufferViews'] = new_views
    gltf['buffers'] = [{'byteLength': len(new_bin)}] if new_bin else []
    for key, value in (('textures', textures), ('images', images)):
        if value:
            gltf[key] = value
        else:
            gltf.pop(key, None)
    if not textures:
        gltf.pop('samplers', None)
    for key in ('extensionsUsed', 'extensionsRequired'):
        gltf.pop(key, None)  # el modelo no usa extensiones tras la limpieza (Meshy no las requiere)
    return gltf, bytes(new_bin)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--tex', type=int, default=1024)
    ap.add_argument('--quality', type=int, default=82)
    ap.add_argument('--anim-only', action='store_true')
    args = ap.parse_args()
    gltf, binary = read_glb(args.src)
    if gltf.get('extensionsRequired'):
        raise SystemExit(f'extensiones requeridas no soportadas: {gltf["extensionsRequired"]}')
    gltf, binary = optimize(gltf, binary, args.tex, args.quality, args.anim_only)
    write_glb(args.dst, gltf, binary)


if __name__ == '__main__':
    main()
