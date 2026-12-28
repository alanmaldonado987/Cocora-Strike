# Encargo a artista 3D: pulido de los personajes jugables

Documento para quien modele en Blender. Origen: [AUDITORIA_INDIVIDUAL_SKINS.md](AUDITORIA_INDIVIDUAL_SKINS.md) y [PROGRESO_AJUSTES_SKINS.md](PROGRESO_AJUSTES_SKINS.md). Los scripts no pueden hacer lo que se pide aquí: se probó el reparto automático de pesos (por sectores y por calor de Blender) y el vestido corto con piernas generadas, y empeoraron o no mejoraron la piel (ver «Qué ya se probó»).

## 1. Reglas del juego (no negociables)

- **Esqueleto base compartido** de 30 huesos (24 en La Garra), con los nombres exactos de `soldier.glb`: `Hips`, `Spine02`, `Spine01`, `Spine`, `neck`, `Head`, `head_end`, `LeftShoulder`, `LeftArm`, `LeftForeArm`, `LeftHand` (y dedos `LeftHandFingers1/2`, `LeftHandThumb1`), el lado derecho igual, `LeftUpLeg`, `LeftLeg`, `LeftFoot`, `LeftToeBase`, el derecho igual, y `headfront`. No renombrar ni borrar huesos: los clips de animación se adaptan por nombre.
- **Huesos extra permitidos** (colgantes, los mueve un resorte en el cliente: `client/js/player/secondaryBones.js`): `Skirt_0`..`Skirt_N` hijos de `Hips`, con giro de reposo sin rotación y orientados hacia abajo. Para pelo o capa, avisar antes: hay que ampliar el patrón del módulo.
- **Triángulos:** ≤ 25 000 por personaje. **Una sola malla con piel, un material y una textura** (los 20 son así hoy).
- **Pesos:** máximo 4 influencias por vértice, suma 1. Las piernas deben conservar el peso en la falda salvo en el borde inferior.
- **Altura:** el hueso `head_end` queda a 1,744 m en el juego (el cargador escala solo). El sombrero, el moño y el pelo pueden sobresalir.
- **Orientación y unidades:** modelo mirando a +Z (glTF), armadura a escala 0,01 con huesos en centímetros, como los `.glb` actuales. Partir del `.glb` del juego, no del original de Meshy.
- **Entrega:** `.glb` con la misma ruta y nombre (`client/assets/models/characters/character_<id>.glb`). Sin mover ni renombrar archivos (CDN y pruebas dependen de la ruta).

## 2. Qué hacer, por personaje (de más a menos urgente)

| # | Personaje | Trabajo |
|---|---|---|
| 1 | **novia** | Acortar el vestido (hasta la rodilla o al tobillo) o separar la falda en dos mitades que sigan cada pierna; modelar piernas y zapatos con la textura de piel y calzado; pintar pesos de falda y mangas anchas; manos separadas de las mangas (hoy los guantes se funden con el velo al apuntar). Meta: ≤ 12 láminas, ≤ 10 cm. |
| 2 | **paisa** | Rehacer con más triángulos (hoy 4 122, caras enormes: 80 láminas, 17,9 cm); poncho con huesos colgantes; brazos más largos (alcance +8 cm antes de la corrección). |
| 3 | **drifter** (El Vago) | Pesos del tronco y la chaqueta (25 cm al trepar); pies simétricos. |
| 4 | **guerrillero** | Rehacer con más triángulos (3 829); tronco alto y mano izquierda; brazos de igual largo (42,5 y 48,5 cm). |
| 5 | **Petro**, **montana**, **pibe** | Pesos de brazo derecho y tronco (Petro), trepar (montana, 24 cm), fusil que cruza la cara al apuntar (pibe). |
| 6 | **ejecutiva** | Reposo simétrico del brazo derecho (giro 41° mayor que el izquierdo). |
| 7 | **maga**, **operadora**, **neblina**, **scout** | Brazos largos: el alcance es 5-8 cm corto con el fusil. Cola y capas con huesos colgantes si se quiere movimiento. |

Los demás (soldado base, selva, oficial, Abelardo, Uribe, garra, bollo, cuñado) no necesitan trabajo urgente; los uniformes tienen 40-45 láminas en reposo y se pueden revisar al final.

## 3. Cómo comprobar el trabajo

Con Blender 4.5 instalado en `C:\Program Files\Blender Foundation\Blender 4.5\` y Node:

```powershell
# El juego comprime los .glb (meshopt) y Blender 4.5 no los lee: descomprimir para abrirlos...
node tools/blender/convertir.mjs abrir client/assets/models/characters/character_novia.glb novia_plano.glb
# ...y comprimir al terminar antes de dejarlo en la carpeta del juego
node tools/blender/convertir.mjs cerrar novia_blender.glb client/assets/models/characters/character_novia.glb

# Informe de influencias por vértice: blender -b --python tools/blender/inspeccionar.py -- plano.glb
node tools/measure_skin_stretch.mjs --dir <carpeta con los .glb nuevos> novia   # láminas y cm máx. en 23 posturas
node tools/capture_personajes.mjs capturas/novia --ids novia --poses sprint,trepar,apuntar_fusil --vistas frente,lado
npm run check
```

Criterio de «hecho» por personaje: `head_end` entre 1,73 y 1,78 m · alcance ≤ 5 cm · ≤ 12 láminas y ≤ 10 cm en todas las posturas (vault, trepar y abatido incluidas) · asimetría de reposo en brazos y pies ≤ 10° · ≤ 25 000 triángulos · `npm run check` en verde.

## 4. Qué ya se probó y no funcionó (no repetir)

- **Huesos de falda por sectores con pesos repartidos por script** (`tools/add_skirt_bones.mjs`): con el 20 % del peso en los huesos nuevos, las láminas de la Novia pasaron de 145 a 767.
- **Pesos por calor de Blender** (`tools/blender/pesos_automaticos.py`): más de 3 900 láminas, estiramientos de más de 1 m: el vestido no tiene piernas dentro y el calor asigna la tela a huesos lejanos.
- **Vestido corto con piernas generadas por script** (`tools/blender/vestido_corto.py`): corta y anima bien, pero las piernas salen como cajas blancas (la textura elegida cayó en un blanco) y las láminas no bajan (150 frente a 145): lo que falla está sobre todo en el torso y la cadera del vestido, en el baile «raya» y al trepar.
- Reparación automática de pesos (`tools/fix_skin_weights.mjs`): ya aplicada; mejora poco y no llega a la meta.
