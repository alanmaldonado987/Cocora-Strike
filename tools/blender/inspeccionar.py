# tools/blender/inspeccionar.py
# Informe de un personaje (.glb) desde Blender: mallas, triángulos, huesos, grupos de vértices y calidad de los pesos.
# Uso: blender -b --python tools/blender/inspeccionar.py -- <archivo.glb> [salida.json]
import bpy, sys, json, os

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if not argv:
    raise SystemExit('uso: blender -b --python inspeccionar.py -- archivo.glb [salida.json]')
path = os.path.abspath(argv[0])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)

rep = {'archivo': os.path.basename(path), 'mallas': [], 'armaduras': []}
for o in bpy.context.scene.objects:
    if o.type == 'ARMATURE':
        rep['armaduras'].append({'nombre': o.name, 'huesos': len(o.data.bones), 'escala': [round(v, 4) for v in o.scale]})
    if o.type != 'MESH':
        continue
    me = o.data
    me.calc_loop_triangles()
    tris = len(me.loop_triangles)
    infl = [0] * 9
    sin_peso = 0
    suma_mala = 0
    for v in me.vertices:
        gs = [g for g in v.groups if g.weight > 1e-4]
        infl[min(len(gs), 8)] += 1
        if not gs:
            sin_peso += 1
        else:
            s = sum(g.weight for g in gs)
            if abs(s - 1.0) > 0.02:
                suma_mala += 1
    xs = [v.co for v in me.vertices]
    mn = [min(c[i] for c in xs) for i in range(3)]
    mx = [max(c[i] for c in xs) for i in range(3)]
    rep['mallas'].append({
        'nombre': o.name, 'vertices': len(me.vertices), 'triangulos': tris,
        'grupos': len(o.vertex_groups), 'materiales': len(me.materials),
        'influencias_por_vertice': {str(i): n for i, n in enumerate(infl) if n},
        'sin_peso': sin_peso, 'suma_distinta_de_1': suma_mala,
        'caja_min': [round(v, 3) for v in mn], 'caja_max': [round(v, 3) for v in mx],
    })
out = argv[1] if len(argv) > 1 else None
txt = json.dumps(rep, indent=1, ensure_ascii=False)
if out:
    with open(out, 'w', encoding='utf8') as f:
        f.write(txt)
print(txt)
