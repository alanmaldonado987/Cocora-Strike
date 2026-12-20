# tools/blender/pesos_automaticos.py
# Pesos de piel nuevos con el reparto automático de Blender (calor, ARMATURE_AUTO) para el cuerpo de un personaje, sin tocar
# el .glb: escribe un JSON {huesos: [...], pesos: [[[indice_hueso, peso], ...] por vértice]} (hasta 4 por vértice, suma 1,
# mismo orden de vértices que la malla del .glb). tools/blender/aplicar_pesos.mjs los mezcla con los del juego.
# Uso: blender -b --python tools/blender/pesos_automaticos.py -- <plano.glb> <salida.json>
#   (<plano.glb>: el del juego descomprimido con tools/blender/convertir.mjs abrir)
import bpy, sys, json, os

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if len(argv) < 2:
    raise SystemExit('uso: blender -b --python pesos_automaticos.py -- plano.glb salida.json')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(argv[0]))

arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.data.vertices) > 1000]
if len(meshes) != 1:
    raise SystemExit(f'se esperaba una malla de cuerpo, hay {len(meshes)}')
original = meshes[0]
# El calor falla en mallas con costuras de UV partidas: se calcula en una copia soldada y se traslada por posición
body = original.copy()
body.data = original.data.copy()
bpy.context.scene.collection.objects.link(body)
import bmesh
bm = bmesh.new()
bm.from_mesh(body.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.to_mesh(body.data)
bm.free()
for o in list(bpy.context.scene.objects):
    if o.type == 'MESH' and o is not body and o is not original:
        bpy.data.objects.remove(o, do_unlink=True)  # formas de hueso del importador

# Fuera los pesos y el modificador de armadura de antes; se vuelve a emparentar con pesos automáticos
body.vertex_groups.clear()
for m in list(body.modifiers):
    if m.type == 'ARMATURE':
        body.modifiers.remove(m)
body.parent = None
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

huesos = [b.name for b in arm.data.bones]
from mathutils.kdtree import KDTree
kd = KDTree(len(body.data.vertices))
for i, v in enumerate(body.data.vertices):
    kd.insert(v.co, i)
kd.balance()
pesos = []
vacios = 0
for ov in original.data.vertices:
    _, near, _ = kd.find(ov.co)
    v = body.data.vertices[near]
    gs = sorted(((g.group, g.weight) for g in v.groups if g.weight > 1e-4), key=lambda p: -p[1])[:4]
    s = sum(w for _, w in gs)
    if s <= 0:
        vacios += 1
        pesos.append([])
        continue
    pesos.append([[huesos.index(body.vertex_groups[g].name) if body.vertex_groups[g].name in huesos else -1, round(w / s, 5)] for g, w in gs])
with open(argv[1], 'w', encoding='utf8') as f:
    json.dump({'huesos': huesos, 'pesos': pesos, 'vacios': vacios}, f)
print(f'pesos automáticos: {len(pesos)} vértices, {vacios} sin peso, {len(body.vertex_groups)} grupos')
