# Plantilla de personaje base (cuerpo + ropa aparte)

Modelo maestro para hacer y riggear los personajes nuevos. Es un cuerpo base entero, cerrado y con traje ceñido, y encima la ropa como malla aparte. Las dos mallas comparten el esqueleto. Se generó con la API v2 de Meshy y se ajustó con herramientas del repo, sin Blender.

Datos medidos el 30 de diciembre de 2026 sobre la plantilla de prueba (un hombre con licra y chaqueta táctica oliva).

## 1. Especificación del modelo

### Archivos

| Archivo | Qué es |
|---|---|
| `tools/_tmp_meshy_test/personaje_modular.glb` | Plantilla sin comprimir, con nombres de Mixamo (`mixamorig:Hips`…). Es la que se abre en Blender |
| `client/assets/models/characters/character_comando.glb` | Versión del juego: nombres del juego, armadura en centímetros, dedos, meshopt (568 KB). Es **El Comando** del selector (`comando`) |
| `client/assets/models/fp/outfit/comando.jpg` | Muestra de la manga de la chaqueta para los brazos de primera persona |

El primero está fuera de git (`tools/_tmp_*`), junto con lo que dejó Meshy (`estado.json`, imágenes y modelos). Para cambiar El Comando: rehacer en esa carpeta y volver a armar el segundo (paso 3 de la sección 2).

### Medidas

| | Valor |
|---|---|
| Ejes | +Y arriba, de frente a +Z, la izquierda del personaje en +X |
| Escala | `1, 1, 1` en todos los nodos con malla. La armadura no lleva escala (Meshy v2 entrega en metros) |
| Altura hasta `head_end` | 1,740 m sobre la planta del pie. El juego escala a 1,744 m (`HEAD_END_GAME_M`, factor 1,0025) |
| Triángulos del cuerpo (`cuerpo_base`) | 12.394, cerrado: 0 aristas abiertas, 0 aristas raras, 0 caras degeneradas |
| Triángulos de la ropa (`chaqueta`) | 8.571 |
| Total | 20.965 (tope: 25.000) |
| `doubleSided` | `false` en el cuerpo; `true` en la chaqueta (puños, cuello y bajo quedan abiertos) |
| Holgura de la ropa | 15 mm como mínimo en la pose de enlace |
| Texturas | Una por malla, 1024 px JPEG, sin mapas de normales ni de metal |

### Jerarquía de huesos (38)

Son los 28 de Meshy, más 4 de torsión (★) y 6 de dedos que agrega `tools/build_meshy_character.mjs` (·).

```
Hips
  Spine02                     (Mixamo: Spine)
    Spine01                   (Mixamo: Spine1)
      Spine                   (Mixamo: Spine2)
        neck                  (Mixamo: Neck)
          Head
            head_end          (Mixamo: HeadTop_End; mide la altura)
            headfront
        LeftShoulder
          LeftArm
            LeftForeArm
              LeftHand
                LeftHandMiddle4
                LeftHandFingers1 ·
                  LeftHandFingers2 ·
                LeftHandThumb1 ·
              LeftForeArmTwist ★  (a media altura del antebrazo)
            LeftArmTwist ★        (a un cuarto del brazo, junto al hombro)
        RightShoulder
          (igual que el lado izquierdo, con Right)
  LeftUpLeg
    LeftLeg
      LeftFoot
        LeftToeBase
          LeftToe_End
  RightUpLeg
    (igual, con Right)
```

Meshy cuenta la columna desde la cadera (Spine, Spine1, Spine2) y el juego desde el cuello. `normalizeMixamoNames` hace el cambio al armar el `.glb` del juego.

### Empuñadura (palma) y sitios de la espalda y el cinto

El juego no tiene nodos `PalmSocket` ni `back_socket`. Los dos sitios se miden sobre la malla al cargar el cuerpo, así que se ajustan solos a cada personaje:

- **Empuñadura:** es el centro de la palma en el espacio del hueso de la mano (`calibrateHandMount` y `measurePalm` en `soldierAvatar.js`). En la plantilla queda en `RightHand [0,006, 0,108, −0,003]`, a 10,9 cm de la muñeca, y en `LeftHand [−0,013, 0,114, 0,001]`, a 11,5 cm. Si hiciera falta forzarla, se usa `handMount` en `rigRegistry.js`.
- **Espalda, escudo, muslo y cinto:** los calcula `measureHolsterFit` (`tpHolster.js`) sobre todas las mallas con piel, ropa incluida. Posición en el espacio del hueso (unidades del modelo):

| Sitio | Hueso | Posición en el hueso | En el cuerpo (m) |
|---|---|---|---|
| `back` (arma a la espalda) | `Spine` | 0,02, −0,06, −0,20 | 0,015, 1,267, −0,226 |
| `backOver` (arma sobre el escudo) | `Spine` | 0,00, −0,06, −0,22 | −0,004, 1,268, −0,249 |
| `shield` | `Spine` | 0,00, −0,33, −0,17 | −0,004, 1,002, −0,190 |
| `thigh` (funda del muslo) | `RightUpLeg` | −0,13, 0,04, 0,02 | −0,229, 0,846, −0,021 |
| `belt` (machete) | `LeftUpLeg` | 0,08, −0,11, 0,08 | 0,170, 0,989, −0,108 |

Con chaqueta, el machete se apoyaba en el bajo, que se abre en la cadera, y la hoja bajaba en diagonal apartándose del muslo. Por eso la plantilla lleva esta entrada en `rigRegistry.js` (un personaje nuevo con ropa parecida, la suya):

```js
'characters/character_comando.glb': Object.freeze({ holster: Object.freeze({ beltSlope: 0.04, beltMaxOut: 0.14 }) }),
```

Con eso la hoja cuelga recta y pegada al muslo, también al correr (visto en el visor). No lleva `reachScale`: los brazos de la plantilla llegan al guardamanos sin ayuda.

## 2. Flujo para un personaje nuevo

Necesitas la clave de Meshy en `.env` (`MESHY_API_KEY`; git lo ignora). Cada paso guarda su avance, así que repetirlo no vuelve a cobrar.

1. **Generar con Meshy** (unos 86 créditos):
   ```powershell
   node --env-file=.env tools/meshy_modular.mjs <carpeta>
   ```
   Los textos de los dos personajes están arriba en el script (`BODY_PROMPT`, `JACKET_PROMPT`). Para otro personaje se cambian los textos, nada más.
   - `POST /openapi/v2/text-to-image` (`gpt-image-2`, `pose_mode: a-pose`): el cuerpo con traje ceñido, sin sombrero.
   - `POST /openapi/v2/image-to-image` sobre esa imagen: el mismo personaje con la ropa encima, misma pose y mismo encuadre.
   - `POST /openapi/v2/image-to-3d` de cada imagen (`meshy-7.5`, `pose_mode: a-pose`, `should_remesh`, `topology: triangle`; 12.000 triángulos el cuerpo, 20.000 el vestido).
   - `POST /openapi/v2/rigging` del cuerpo (`skeleton_template: mixamo`, `height_meters: 1.75`). Trae además caminar y correr.
   - Las tareas se leen en `GET /openapi/v2/tasks/{id}`.

   Meshy no separa la ropa del cuerpo: ningún endpoint lo hace (Auto Split es para impresión y devuelve una sola malla). Por eso se piden dos personajes casi iguales y se separa la ropa en el paso 2.

2. **Separar la ropa y aplicar los ajustes:**
   ```powershell
   node tools/meshy_modular_fit.mjs <carpeta>
   ```
   En este orden:
   1. Ajustes del cuerpo (`tools/lib/plantillaPesos.mjs`): anillos en las articulaciones, pesos suavizados y huesos de torsión (sección 3).
   2. Alinea el vestido sobre el cuerpo usando piernas y cabeza, que son iguales en los dos (ICP con escala; error medio de 2,6 mm).
   3. Toma la ropa: caras del color de la prenda (`isOlive`) cuyo hueso más cercano está en `JACKET_BONES`. Limpia el borde con un filtro de mayoría y quita las islas.
   4. Empuja la ropa hasta dejarla a 15 mm del cuerpo (`--holgura`).
   5. Le copia los pesos del cuerpo: transferencia de datos (sección 3.1).
   6. Mide los bordes abiertos y la holgura, en reposo y con los clips de caminar y correr de Meshy.

   Opciones: `--sin-ajustes`, `--sin-torsion` y `--vueltas-hombro N` sirven para comparar; `--salida archivo.glb` cambia el nombre del resultado.

   **Para otra prenda** hay que cambiar el color (`isOlive`) y los huesos (`JACKET_BONES`) de la regla del paso 3. Hoy esa regla está hecha para una chaqueta: un pantalón o un poncho necesitan la suya.

3. **Armar el `.glb` del juego:**
   ```powershell
   node tools/build_meshy_character.mjs <carpeta>/personaje_modular.glb <salida.glb> --sin-separar
   ```
   Siempre con `--sin-separar`. Los «despegues» de pesos de ese script se aplican a cada malla por su cuenta, y el cuerpo y la ropa se doblarían distinto. El rigging v2 de Meshy entrega la armadura en metros; el script la pasa a centímetros bajo un nodo a ×0,01, como los demás cuerpos (`armatureToCentimetres`), sin mover nada en el mundo.

   **No pasarlo por `tools/fix_skin_weights.mjs`:** corta la piel en axilas e ingles (abre el cuerpo cerrado) y solo repara el cuerpo, así que la ropa quedaría con pesos viejos. Probado en El Comando: de 96 a 66 láminas, pero con 26 cortes y el peor caso de 13 a 16 cm.

4. **Meterlo al juego:**
   - Copiar el `.glb` a `client/assets/models/characters/character_<id>.glb` y agregar una línea en `characterModels.js` y otra en `shared/loadout.js` (con `bots: false`).
   - Su entrada en `rigRegistry.js` si el machete se aparta del muslo.
   - Brazos de primera persona: el material de la prenda en `SLEEVE_MATERIAL` de `tools/build_fp_outfits.mjs`, correr `node tools/build_fp_outfits.mjs characters --ids <id>` y copiar sus valores a `OUTFITS` de `fpArmsOutfit.js`.
   - Su límite en `test/skinStretch.test.js` si no entra en el común, y su archivo en la lista de `test/handRig.test.js`.
   - La novedad en `client/novedades.json`.

5. **Medir y mirar** (sección 4).

## 3. Los cuatro ajustes

### 3.1 Transferencia de pesos del cuerpo a la ropa

La ropa no trae pesos propios. Cada vértice toma los del **punto más cercano de la superficie del cuerpo**, interpolados dentro de su triángulo con las coordenadas baricéntricas (`closestOnBody` y `blendWeights` en `meshy_modular_fit.mjs`). Es lo mismo que el modificador *Data Transfer* de Blender con *Nearest Face Interpolated*. Se copian después de los ajustes del cuerpo, así la ropa hereda también la torsión y el suavizado.

Dos excepciones:
- **Mangas:** los pesos se suavizan 6 vueltas más. La tela no se pliega tan cerrada como la piel en el codo.
- **Bajo de la chaqueta:** sigue al muslo como la piel de abajo (`--bajo 1`). Si sigue solo a la cadera, el muslo lo atraviesa al correr (−37 mm medidos).

En Blender, para hacerlo a mano: modificador *Data Transfer* en la ropa → *Source*: el cuerpo → *Vertex Data* → *Vertex Groups* → *Nearest Face Interpolated* → *Generate Data Layers* → *Apply*.

### 3.2 Suavizado de pesos y conservación de volumen

`smoothJointWeights` hace lo de *Weights → Smooth* de Blender: en cada vuelta, cada vértice se acerca un 50 % a la media de sus vecinos. Los vértices repetidos por las costuras de la textura cuentan como uno, para que la costura no se abra.

- **Codos y rodillas:** poco, 3 vueltas en 7 y 8 cm. Suavizar más ahí pellizca más al doblar: la rodilla pasó de 172 a 306 cm² aplastados al probarlo.
- **Hombros, cuello y cadera:** mucho, 8 vueltas en 13 a 16 cm. El cuello pasó de 4 a 1,9 cm de estiramiento y la cadera de 342 a 231 cm² aplastados.

***Preserve Volume* (piel por cuaterniones duales):** el juego no lo usa. three.js r187 solo trae piel lineal en `SkinnedMesh`. Godot 4 tampoco lo trae de serie: su `Skeleton3D` también es lineal. En Blender es la casilla *Preserve Volume* del modificador *Armature*, pero eso no se exporta al glTF.

Se midió cuánto ganaría con `node tools/medir_plantilla.mjs <plantilla sin comprimir> --dqs`:

| Pose extrema | Piel lineal (juego) | Cuaterniones duales |
|---|---|---|
| Codo a 130° | 80,9 cm² aplastados | 23,4 cm² |
| Brazos arriba | 131,4 | 6,3 |
| Brazo al frente, codo a 120° | 159,5 | 89,2 |
| Apuntar extremo | 177,4 | 79,4 |
| Cadera a 100° | 230,6 | 68,2 |

Le quitaría entre la mitad y casi todo el pellizco. Llevarlo al juego exige un sombreador de piel propio para estos cuerpos. Eso toca el precalentado de programas (`warmUpGpu`, `avatarWarmUp.js`), la pasada de sombras (`shadowDepthMaterialFor`) y el borde de silueta (`avatarOutline.js`). Queda como siguiente paso.

### 3.3 Huesos de torsión

Hay dos por lado:
- `ForeArmTwist`, hijo del antebrazo, a media altura.
- `ArmTwist`, hijo del brazo, a un cuarto, junto al hombro.

Los agrega `addTwistBones`, con giro de reposo igual al del padre.

**Pesos:**
- Del peso del antebrazo pasa a `ForeArmTwist` una parte que sube de 0 (20 % del antebrazo) a toda (90 %, cerca de la muñeca).
- Del peso del brazo pasa a `ArmTwist` la parte junto al hombro: empieza en la articulación, se apaga hacia el 75 % del brazo y solo a menos de 7–11 cm del eje.

Esto último importa. En la primera versión la piel del costado y del pecho, que pesaba algo al brazo, pasaba entera al hueso de torsión. El contragiro la cizallaba y apuntar o estar quieto estiraba medio centímetro más.

**En el juego** ningún clip los mueve. `client/js/player/twistBones.js` los coloca en cada fotograma, después de la animación y del IK (`poseWithTwist` en `soldierAvatar.js`):
- `ForeArmTwist` toma el 50 % (`TWIST_SHARE`) del giro de la mano alrededor del antebrazo.
- `ArmTwist` deshace el 50 % del giro del brazo sobre sí mismo.

Los cuerpos sin estos huesos no cambian. Prueba: `node --test test/huesosTorsion.test.js`.

En Blender sería una restricción *Copy Rotation* solo en Y con *Influence* 0,5. Pero las restricciones no se exportan al glTF, y habría que hornear cada clip. Hacerlo en el juego evita eso y vale para todos los clips.

### 3.4 Anillos en las articulaciones

Meshy entrega mallas trianguladas sin anillos. Lo que se mide es cuántas aristas caben, a lo largo del hueso, en la zona que se dobla: ±4 cm en el codo y ±5 cm en la rodilla y el hombro.

`refineJointLoops` parte por la mitad las aristas que cruzan esa zona hasta que caben 3,3. Las costuras de la textura se parten igual a los dos lados y la malla sigue cerrada. Con eso el cuerpo pasó de 12.000 a 12.394 triángulos. La chaqueta ya traía 4,5 o más y no se tocó.

| Zona | Antes | Después |
|---|---|---|
| Codos | 2,3 – 2,6 | 4,3 – 4,4 |
| Rodillas | 2,3 – 2,4 | 4,1 – 4,4 |
| Hombros | 3,6 – 3,7 | 4,4 – 4,8 |

Otra forma, desde Meshy: `topology: quad` con `meshy-t3-preview` entrega cuadriláteros con anillos de verdad. No se probó.

## 4. Resultados

Comparación entre la v1 (sin ajustes) y la plantilla final, con piel lineal como en el juego (`tools/medir_plantilla.mjs`).

| Pose extrema | Estira cm (v1 → final) | Aplastado cm² (v1 → final) | Ropa dentro del cuerpo, propia/pliegue (v1 → final) |
|---|---|---|---|
| Codo a 130° | 1,5 → 1,8 | 81,8 → 80,9 | 74/200 → 58/185 |
| Brazos arriba | 9,8 → 9,8 | 142,9 → 131,4 | 7/0 → 15/26 |
| Brazo al frente, codo 120° | 6,7 → 5,3 | 199,7 → 159,5 | 129/184 → 86/305 |
| Muñeca girada 90° | 1,0 → 0,7 | 1,9 → 0 | 0/0 → 0/0 |
| Brazo girado 60° | 3,0 → 3,0 | 25,8 → 4,1 | 8/0 → 15/3 |
| Apuntar extremo | 7,1 → 5,6 | 226,0 → 177,4 | 133/228 → 75/293 |
| Cuello | 4,0 → 1,9 | 1,0 → 7,0 | 0/4 → 0/0 |
| Rodilla a 130° | 1,2 → 1,6 | 162,4 → 172,3 | — |
| Cadera a 100° | 7,3 → 7,3 | 342,1 → 230,6 | 4/2 → 11/9 |

- **«Pliegue»** son vértices de la manga dentro del otro tramo del brazo (antebrazo contra brazo, en el codo). Quedan escondidos en el doblez.
- **«Propia»** son vértices dentro de su propio tramo. En el visor no se ven en ninguna de estas poses, pero el número sigue alto en el codo doblado.

En las posturas del juego (`node tools/blender/medir.mjs`, el avatar de verdad):
- Ninguna empeora frente a la v1 y 16 mejoran. Por ejemplo: agachado 8,4 → 6,4 cm, recargar 6,6 → 4,9, pistola 9,1 → 7,5, apuntar 7,6 → 6,6.
- El peor caso sigue siendo trepar, con 15,7 cm.
- Hay más láminas (112 → 126), todas en los brazos: la torsión reparte el giro en más triángulos, con estiramientos moderados.

## 5. Lista de revisión antes de meter un personaje al juego

- [ ] **Cuerpo cerrado:** 0 aristas abiertas en `cuerpo_base`. Lo dice `meshy_modular_fit.mjs` («Cuerpo: 0 aristas abiertas»). Sin caras borradas bajo la ropa.
- [ ] **Sin huecos negros:** en el visor, con la chaqueta apagada, el cuerpo se ve entero en todos los movimientos.
- [ ] **Holgura en reposo:** ≥ 15 mm y 0 vértices de ropa dentro del cuerpo (informe del ajuste).
- [ ] **Anillos:** 3 o más en codos, rodillas y hombros, en cuerpo y ropa (`node tools/medir_plantilla.mjs <glb>`).
- [ ] **Torsión:** muñeca girada 90° y brazo girado 60° con menos de 5 cm² aplastados.
- [ ] **Muñecas:** `node tools/medir_munecas.mjs --glb <glb>` dentro del límite (la plantilla: 3,3 y 3,6 cm para el 10 % del peso de la mano).
- [ ] **Codo y hombro a más de 90°:** que no estire más que la plantilla (tabla de arriba) y que en el visor no se vea el cuerpo por fuera de la manga.
- [ ] **Posturas del juego:** `node tools/blender/medir.mjs <glb> <id> --base <plantilla>`, sin posturas que empeoren más de 1 cm.
- [ ] **Triángulos:** ≤ 25.000 entre cuerpo y ropa. Escala `1, 1, 1` y +Y arriba.
- [ ] **`doubleSided`:** `false` en el cuerpo, `true` solo en la ropa con bordes abiertos.
- [ ] **Machete y armas a la espalda:** mirarlos en el visor de lado. Si la hoja se aparta del muslo, poner `holster` en `rigRegistry.js`.
- [ ] **Movimientos del juego:** recorrer los 33 del visor y las 9 poses extremas.

El visor: `node tools/_tmp_meshy_visor.mjs` y abrir `http://localhost:3197/__modular.html`. Arranca un servidor del juego en el 3196, sin cuentas. Muestra a El Comando con el `.glb` que esté en `tools/_tmp_meshy_test/character_modular.glb` (lo último armado, antes de copiarlo al juego), y su entrada de `rigRegistry.js` se puede probar desde `rig_override.json`. Solo en esa página. Ciérralo al terminar.

## 6. Lo que falta

- **Piel por cuaterniones duales en el juego** (sección 3.2). Es lo que más bajaría el pellizco de codo, hombro y cadera.
- **Separar otras prendas.** La regla de la ropa (color y huesos) está hecha para una chaqueta.
- **Pesos de la piel del cuerpo.** El Comando queda en 13,1 cm y 96 láminas en `skinStretch` (la Operadora, ya reparada: 4,8 cm y 0). Son axilas y brazos del rigging de Meshy. Hace falta una reparación que no corte la piel y que después vuelva a copiar los pesos a la ropa.
- **Borde de silueta.** Hoy se dibuja una silueta por malla con piel: el cuerpo y la chaqueta. No se revisó si se nota doble.
