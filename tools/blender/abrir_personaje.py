# tools/blender/abrir_personaje.py
# Abre un personaje del juego (ya descomprimido con convertir.mjs abrir) listo para trabajar en Blender:
#  - escena vacía (sin cubo, cámara ni luz) y sin la esfera «Icosphere» del importador (rodea al personaje y lo tapa);
#  - huesos con su largo real: el importador de glTF dibuja las colas de los huesos 100 veces más largas cuando la armadura
#    está a escala 0,01 (la posición de las articulaciones es correcta; solo cambia el dibujo). Se conserva la dirección y el giro;
#  - huesos como líneas finas y por delante del cuerpo (Stick + In Front), sin las esferas de las formas de hueso;
#  - vista encuadrada.
# Uso (con interfaz): blender --python tools/blender/abrir_personaje.py -- trabajo_blender/petro/petro_plano.glb
# Uso (guardar un .blend): blender -b --python tools/blender/abrir_personaje.py -- plano.glb --guardar personaje.blend
import bpy, sys, os

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if not argv:
    raise SystemExit('uso: blender --python abrir_personaje.py -- plano.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(argv[0]))

# La esfera de 2 m que el importador usa como forma de hueso rodea al personaje y lo tapa: fuera (los huesos se dibujan sin formas)
for o in [o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.data.vertices) < 100]:
    bpy.data.objects.remove(o, do_unlink=True)
for c in [c for c in bpy.data.collections if c.name == 'glTF_not_exported']:
    bpy.data.collections.remove(c)

arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
scale = arm.matrix_world.to_scale()[0] or 1.0
for b in eb:
    d = (b.tail - b.head)
    if d.length < 1e-9:
        continue
    hijos = [c for c in b.children]
    largo_m = min((c.head - b.head).length for c in hijos) * scale if hijos else 0.06
    largo_m = max(0.02, min(largo_m, 0.2))
    b.tail = b.head + d.normalized() * (largo_m / scale)
bpy.ops.object.mode_set(mode='OBJECT')

arm.data.display_type = 'STICK'
arm.data.show_bone_custom_shapes = False
arm.show_in_front = True
bpy.ops.object.select_all(action='DESELECT')


def encuadrar():
    for win in bpy.context.window_manager.windows:
        for area in win.screen.areas:
            if area.type == 'VIEW_3D':
                with bpy.context.temp_override(window=win, area=area, region=next(r for r in area.regions if r.type == 'WINDOW')):
                    bpy.ops.view3d.view_all()
                return None
    return 0.5


# Con --guardar <archivo.blend> (modo sin interfaz) deja la escena lista en un .blend que se abre con doble clic
if '--guardar' in argv:
    for img in bpy.data.images:
        if img.source == 'FILE' and not img.packed_file:
            img.pack()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(argv[argv.index('--guardar') + 1]))
else:
    bpy.app.timers.register(encuadrar, first_interval=1.0)
