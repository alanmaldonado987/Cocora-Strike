# tools/blender/vestido_corto.py
# Acorta el vestido de un personaje (corta la malla a la altura de la rodilla + un margen) y le modela piernas y pies sencillos
# (tubos con el color de piel de la mano en la textura), con pesos a los huesos de la pierna. Es un prototipo: un artista
# lo haría mejor (ver ENCARGO_ARTISTA_3D.md), pero deja medir si un vestido que no abraza las piernas se estira menos.
# Uso: blender -b --python tools/blender/vestido_corto.py -- <plano.glb> <salida.glb> [margen_m=0.02]
#   (plano.glb: tools/blender/convertir.mjs abrir; salida.glb: pasarlo por convertir.mjs cerrar)
import bpy, bmesh, sys, os, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if len(argv) < 2:
    raise SystemExit('uso: blender -b --python vestido_corto.py -- plano.glb salida.glb [margen]')
margen = float(argv[2]) if len(argv) > 2 else 0.02
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(argv[0]))

arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
body = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.data.vertices) > 1000)
for o in list(bpy.context.scene.objects):
    if o.type == 'MESH' and o is not body:
        bpy.data.objects.remove(o, do_unlink=True)
bpy.context.view_layer.update()

def joint(name):
    return arm.matrix_world @ arm.data.bones[name].head_local

MW = body.matrix_world
MWi = MW.inverted()
me = body.data
bm = bmesh.new()
bm.from_mesh(me)
dl = bm.verts.layers.deform.verify()
uvl = bm.loops.layers.uv.active
gidx = {vg.name: vg.index for vg in body.vertex_groups}

# Color de piel: UV mediana de las caras cuyos vértices pesan sobre la mano izquierda
hand = gidx['LeftHand']
us, vs = [], []
for f in bm.faces:
    if all(max(v[dl].items(), key=lambda p: p[1])[0] == hand for v in f.verts if v[dl]) and all(v[dl] for v in f.verts):
        for l in f.loops:
            us.append(l[uvl].uv.x)
            vs.append(l[uvl].uv.y)
us.sort(); vs.sort()
skin_uv = (us[len(us) // 2], vs[len(vs) // 2]) if us else (0.5, 0.5)

zmin = min((MW @ v.co).z for v in bm.verts)
knee_z = joint('LeftLeg').z
zcut = knee_z + margen
# Corte: se queda lo de arriba
geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
bmesh.ops.bisect_plane(bm, geom=geom, plane_co=MWi @ Vector((0, 0, zcut)), plane_no=(MWi.to_3x3() @ Vector((0, 0, 1))).normalized(), clear_inner=True, clear_outer=False)
# Sueltos que dejó el corte (los pies del vestido original, bajo la rodilla)
for v in [v for v in bm.verts if not v.link_faces]:
    bm.verts.remove(v)

def set_w(v, pairs):
    v[dl].clear()
    for name, w in pairs:
        v[dl][gidx[name]] = w

def add_leg(side):
    up, kn, an, toe = (joint(f'{side}{n}') for n in ('UpLeg', 'Leg', 'Foot', 'ToeBase'))
    def center(z):
        if z >= kn.z:
            t = (z - kn.z) / max(1e-6, up.z - kn.z)
            return kn.lerp(up, t)
        t = (kn.z - z) / max(1e-6, kn.z - an.z)
        return kn.lerp(an, t)
    rings = []
    n_rings = 9
    for i in range(n_rings):
        z = zcut - (zcut - an.z) * i / (n_rings - 1)
        c = center(z)
        k = i / (n_rings - 1)
        r = 0.058 - 0.026 * k if k < 0.75 else 0.039 - 0.007 * (k - 0.75) / 0.25
        ring = []
        for s in range(10):
            a = s / 10 * math.tau
            p = Vector((c.x + math.cos(a) * r, c.y + math.sin(a) * r, z))
            v = bm.verts.new(MWi @ p)
            if z > kn.z + 0.02:
                set_w(v, [(f'{side}UpLeg', 0.6), (f'{side}Leg', 0.4)])
            elif z > an.z + 0.06:
                set_w(v, [(f'{side}Leg', 1.0)])
            else:
                set_w(v, [(f'{side}Leg', 0.5), (f'{side}Foot', 0.5)])
            ring.append(v)
        rings.append(ring)
    faces = []
    for i in range(n_rings - 1):
        for s in range(10):
            faces.append(bm.faces.new((rings[i][s], rings[i][(s + 1) % 10], rings[i + 1][(s + 1) % 10], rings[i + 1][s])))
    # Pie: caja del tobillo a la punta (adelante = −Y en Blender)
    fwd = Vector((0, -1, 0))
    back = an - fwd * 0.05
    front = toe + fwd * 0.03
    w = 0.04
    pts = []
    for z in (zmin, an.z + 0.01):
        for (p, dx) in ((back, -w), (back, w), (front, w), (front, -w)):
            pts.append(Vector((p.x + dx, p.y, z)))
    fv = []
    for p in pts:
        v = bm.verts.new(MWi @ p)
        set_w(v, [(f'{side}Foot', 1.0)])
        fv.append(v)
    for quad in ((0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
        faces.append(bm.faces.new([fv[i] for i in quad]))
    for f in faces:
        for l in f.loops:
            l[uvl].uv = skin_uv

add_leg('Left')
add_leg('Right')
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(me)
bm.free()

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.abspath(argv[1]), export_format='GLB', export_animations=False, export_skins=True, export_apply=False)
print(f'vestido corto: corte a {zcut:.3f} m, rodilla {knee_z:.3f} m, UV de piel {skin_uv}')
