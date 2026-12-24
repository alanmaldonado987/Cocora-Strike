# tools/blender/aplicar_pose.py
# Pone la armadura de Blender en la pose de una postura del juego (tools/blender/exportar_pose.mjs la saca a un JSON), para
# comprobar cómo se deforma la malla justo en esa pose. Los giros son los del juego en el espacio del modelo, pasados a los
# ejes de Blender (glTF Y arriba y +Z de frente -> Blender Z arriba y -Y de frente).
# En Blender: pestaña Scripting -> Open -> este archivo -> Run Script (Alt+P). Lee «pose_curarse.json» junto al .blend
# (cambia POSE_JSON abajo para otra postura). Para volver al reposo: Pose Mode, A, Alt+G, Alt+R, Alt+S.
import bpy, json, os
from mathutils import Matrix, Quaternion, Vector

POSE_JSON = '//pose_curarse.json'   # relativo al .blend; también vale una ruta completa

path = bpy.path.abspath(POSE_JSON)
if not os.path.exists(path):
    raise SystemExit(f'No encuentro {path}. Pon el JSON junto al .blend o cambia POSE_JSON.')
data = json.load(open(path, encoding='utf8'))
arm = bpy.data.objects['Armature']
if bpy.context.object is not None and bpy.context.object.mode != 'OBJECT':
    bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')

# glTF (x, y, z) -> Blender (x, -z, y)
C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
Ci = C.inverted()
escala = arm.matrix_world.to_scale()[0]          # 0,01: la armadura está en cm
por_nombre = {h['nombre']: h for h in data['huesos']}


def quat_gltf(q):                                 # [x, y, z, w] de three -> Quaternion de mathutils
    return Quaternion((q[3], q[0], q[1], q[2]))


def pasar(q_delta):
    return (C @ q_delta.to_matrix() @ Ci)


hechos = set()


def poner(pb):
    if pb.name in hechos:
        return
    h = por_nombre.get(pb.name)
    if pb.parent:
        poner(pb.parent)
    hechos.add(pb.name)
    if not h:
        return
    q_pose, q_rest = quat_gltf(h['q']), quat_gltf(h['qReposo'])
    delta = pasar(q_pose @ q_rest.inverted())     # giro del hueso en el mundo respecto a su reposo
    rest = pb.bone.matrix_local                    # reposo en el espacio de la armadura
    objetivo = delta @ rest.to_3x3()
    if pb.parent:
        cabeza = pb.parent.matrix @ (pb.parent.bone.matrix_local.inverted() @ rest).translation
    else:
        d = Vector(h['pos']) - Vector(h['posReposo'])
        cabeza = rest.translation + (C @ d) / escala
    pb.matrix = Matrix.Translation(cabeza) @ objetivo.to_4x4()
    bpy.context.view_layer.update()


for pb in arm.pose.bones:
    poner(pb)

# Comprobación: distancia (cm) entre la cabeza de cada hueso y la del juego
peor = 0.0
for pb in arm.pose.bones:
    h = por_nombre.get(pb.name)
    if not h:
        continue
    esperado = C @ Vector(h['pos'])
    real = (arm.matrix_world @ pb.head)
    peor = max(peor, (esperado - real).length * 100)
print(f'Pose «{data["postura"]}» aplicada. Diferencia máxima con el juego: {peor:.1f} cm')
