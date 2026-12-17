# Paquete de Animaciones 3D: Movimiento, Nado, Parkour, Puertas/Ventanas y Cobertura (`Meshy`)

> **Alcance de esta entrega:** Generación con Meshy, limpieza de malla/texturas (`0` triángulos, solo esqueleto en reposo + `AnimationClip`), normalización *in-place* y validación matemática de *retargeting* sobre los **20 personajes jugables** del proyecto.  
> **Código del juego intacto:** No se modificó ningún archivo de `client/js/`, `server/` ni `shared/`, dejando la escena lista para la siguiente fase de integración con `docs/ANIMACIONES_NADO.md`, `tpVault.js`, `tpSwim.js` y `coverPose.js`.

---

## 1. Inventario Exacto de Archivos `.glb` y `AnimationClip`

Se entregan **dos formatos complementarios** construidos con `tools/build_parkour_anims.mjs` (comprimidos con `meshopt`, `0` mallas duplicadas, `0` texturas):
1. **Archivos individuales por acción** en `client/assets/models/animations/*.glb` (carga modular bajo demanda o inspección independiente con `meshy view <ruta> --detach`).
2. **Paquete unificado de una sola petición HTTP** en `client/assets/models/characters/soldier_parkour.anim.glb` (`237.2 KB`, 11 clips en total), siguiendo exactamente la misma convención de `soldier_moves.anim.glb`, `soldier_weapons.anim.glb` y `emotes.anim.glb`.

| # | Bloque | Ruta del `.glb` individual | Nombre exacto del `AnimationClip` | Duración (`s`) | Frames (`@30 FPS`) | Tracks | Peso | Origen Meshy (`action_id` / tarea) |
|---|---|---|---|---:|---:|---:|---:|---|
| 1 | Locomoción | `client/assets/models/animations/anim_sprint_fluido.glb` | `anim_sprint_fluido` | `0.567 s` | `18` (`f0–f17`) | `25` | `15.6 KB` | Catálogo `#644` (`Lean_Forward_Sprint_inplace`) |
| 2 | Locomoción | `client/assets/models/animations/anim_salto_inicio_aire_caida.glb` | `anim_salto_inicio_aire_caida` | `1.867 s` | `57` (`f0–f56`) | `25` | `25.2 KB` | Catálogo `#466` (`Regular_Jump`) |
| 3a | Nado | `client/assets/models/animations/anim_nado_superficie_corriente.glb` | `anim_nado_superficie_corriente` | `4.500 s` | `136` (`f0–f135`) | `25` | `64.3 KB` | Catálogo `#569` (`Swim_Forward`, 2 ciclos cerrados) |
| 3b | Nado (flotación) | `client/assets/models/animations/anim_nado_superficie_corriente.glb` | `anim_nado_flotacion_sitio` | `3.000 s` | `91` (`f0–f90`) | `25` | *(incluido)* | Catálogo `#568` (`Swim_Idle`, *treading water*) |
| 4 | Parkour | `client/assets/models/animations/anim_saltar_muro_reja.glb` | `anim_saltar_muro_reja` | `1.167 s` | `36` (`f0–f35`) | `25` | `20.6 KB` | Catálogo `#431` (`Parkour_Vault_1`) |
| 5 | Parkour | `client/assets/models/animations/anim_saltar_sobre_carro.glb` | `anim_saltar_sobre_carro` | `1.167 s` | `36` (`f0–f35`) | `25` | `20.5 KB` | Catálogo `#432` (`Parkour_Vault_2`, *speed vault*) |
| 6 | Puertas | `client/assets/models/animations/anim_abrir_puerta_normal.glb` | `anim_abrir_puerta_normal` | `2.000 s` | `61` (`f0–f60`) | `25` | `25.5 KB` | Catálogo `#288` (`open_door_3`, tramo `0.90–2.90 s`) |
| 7 | Puertas | `client/assets/models/animations/anim_abrir_puerta_golpe_sprint.glb` | `anim_abrir_puerta_golpe_sprint` | `1.300 s` | `40` (`f0–f39`) | `25` | `21.4 KB` | Catálogo `#206` (`Spartan_Kick`, tramo `0.05–1.35 s`) |
| 8 | Ventanas | `client/assets/models/animations/anim_saltar_ventana_cerrada.glb` | `anim_saltar_ventana_cerrada` | `1.700 s` | `52` (`f0–f51`) | `25` | `24.8 KB` | Catálogo `#426` (`Roll_Behind_Cover`, tramo `0.15–1.85 s`) |
| 9 | Cobertura | `client/assets/models/animations/anim_cubrirse_bajo.glb` | `anim_cubrirse_bajo` | `3.600 s` | `109` (`f0–f108`) | `25` | `33.5 KB` | Catálogo `#258` (`CrouchLookAroundBow`, tramo `0.90–4.50 s`) |
| 10 | Cobertura | `client/assets/models/animations/anim_cubrirse_alto_asomarse.glb` | `anim_cubrirse_alto_asomarse` | `3.467 s` | `105` (`f0–f104`) | `25` | `33.2 KB` | `text-to-motion` (`prime`) + `animate` retarget |
| — | **Bundle 1-HTTP** | `client/assets/models/characters/soldier_parkour.anim.glb` | *(Contiene los 11 clips anteriores)* | — | — | `25 × 11` | `237.2 KB` | Consolidado para `preloadSoldierModel()` |

### Trazabilidad de Tareas Meshy (`meshy.cli/v1`)
- **Rig base (`rigging`):** `01a2753f-4c43-760e-84f2-914d9fb3a5ce` (`--height-meters 1.78`, `5` créditos).
- **Movimiento táctico generado (`text-to-motion`):** `01a2753f-a7ae-7244-982b-8033177ba0fc` (`mode: prime`, `3.5 s`, `10` créditos).
- **Lote de 10 clips de captura de movimiento (`animate`):** `01a27540-ade1-7751-bf29-222cb0de3c3d` (`--action-ids 644,466,569,568,431,432,288,206,426,258`, `30` créditos).
- **Retarget de cobertura alta + *peek* (`animate`):** `01a27540-b88b-7215-8a09-af9066a59aaf` (`3` créditos).

---

## 2. Jerarquía de Esqueleto, Escala y Verificación Universal de Retargeting

### 2.1 Convención espacial y escala del avatar en Three.js (`soldierAvatar.js`)
- **Altura normalizada:** `SOLDIER_HEIGHT_M = 1.78 m` (`scale = 1.78 / bboxHeight`), pies apoyados en `Y = 0`.
- **Orientación:** frente del personaje mirando hacia **`+Z`** (`SOLDIER_YAW = 0`), mano derecha hacia `-X` y mano izquierda hacia `+X` en vista frontal.
- **Unidades internas de `Armature`:** el nodo `Armature` de Meshy usa factor `0.01` (centímetros internos; `Hips.position.y ≈ 91.4–100.6` unidades locales ≈ `0.91–1.01 m` en mundo).

### 2.2 Jerarquía exacta de los 24 huesos animados (`100 %` idéntica en todos los skins)

```text
Armature
 └── Hips                         [traslación Y + rotación quaternion]
      ├── Spine02                 [columna baja, junto a la cadera]
      │    └── Spine01            [columna media]
      │         └── Spine         [pecho / columna alta]
      │              ├── neck
      │              │    └── Head
      │              │         ├── head_end
      │              │         └── headfront
      │              ├── LeftShoulder
      │              │    └── LeftArm
      │              │         └── LeftForeArm
      │              │              └── LeftHand  ──► (+ LeftHandFingers1 → LeftHandFingers2, LeftHandThumb1)
      │              └── RightShoulder
      │                   └── RightArm
      │                        └── RightForeArm
      │                             └── RightHand ──► (+ RightHandFingers1 → RightHandFingers2, RightHandThumb1)
      ├── LeftUpLeg
      │    └── LeftLeg
      │         └── LeftFoot
      │              └── LeftToeBase
      └── RightUpLeg
           └── RightLeg
                └── RightFoot
                     └── RightToeBase
```

> **Nota crítica sobre nomenclatura de columna:** A diferencia de Mixamo crudo (`Spine` → `Spine1` → `Spine2` desde la cadera), el rig nativo de Meshy en este proyecto enumera **`Hips` → `Spine02` → `Spine01` → `Spine` → `neck` → `Head`**. Todos los `.glb` generados ya traen exactamente estos nombres nativos sin prefijos `mixamorig:`.

### 2.3 Por qué cada clip tiene exactamente `25` tracks y funciona sin deformación en los 20 personajes
Siguiendo las reglas de `client/js/player/clipRetarget.js` (`retargetClipsToBody`):
1. **`24` pistas `.quaternion`** (una por cada hueso del rig de 24 articulaciones) + **`1` pista `Hips.position`**.
2. **Eliminación de traslaciones fuera de `Hips` y de pistas `.scale`:** Si un clip conserva `.position` en huesos hijos (`LeftArm`, `Spine01`, `RightLeg`, etc.), impone las longitudes óseas del soldado base sobre personajes más bajos o altos (estirando cuellos o extremidades). Al dejar únicamente `Hips.position`, cada personaje conserva intacta su propia proporción anatómica, y `retargetClipsToBody` escala `Hips.position` por `rest.hipsY / packRest.hipsY`.
3. **Corrección automática Pose T vs Pose A:** Los archivos `.glb` generados conservan los 24 nodos del esqueleto en su pose de enlace (*bind/rest pose*) sin malla (`0` triángulos). Al cargar con:
   ```js
   const packRest = readRestPose(parkourGltf.scene, (o) => baseRest.quats.has(o.name));
   const retargeted = retargetClipsToBody(parkourClips, characterScene, packRest);
   ```
   `clipRetarget.js` calcula por hueso `A = packRest⁻¹ · R · bodyRest` y transforma cada clave como `A_padre⁻¹ · q · A`.
4. **Compatibilidad con dedos (`handModel.js` / `handGrip.js`):** Los 6 huesos adicionales de dedos (`*HandFingers1/2`, `*HandThumb1`, presentes en los modelos jugables para empuñar armas) **no** son sobrescritos por ninguno de los 11 clips, por lo que `applyHandGrip` (`grip`, `flat`, `relaxed`) sigue funcionando encima sin conflicto.

### 2.4 Matriz de Validación Ejecutada (`20 / 20` Personajes Aprobados)
Se ejecutó `retargetClipsToBody` + `THREE.AnimationMixer` sobre los 20 modelos de `client/js/player/characterModels.js` verificando `25/25` tracks válidos, cuaterniones unitarios (`|q| = 1`) y `0` valores `NaN`/`Infinity`:

| ID (`shared/loadout.js`) | Archivo `.glb` | `hipsY` reposo | Estado retarget (`11/11` clips) |
|---|---|---:|---|
| `base` | `characters/soldier.glb` | `99.55` | Validado (`0` deformaciones) |
| `selva` | `characters/soldier_selva.glb` | `97.17` | Validado (`0` deformaciones) |
| `oficial` | `characters/soldier_oficial.glb` | `95.28` | Validado (`0` deformaciones) |
| `montana` | `characters/soldier_montana.glb` | `98.30` | Validado (`0` deformaciones) |
| `paisa` | `characters/character_paisa.glb` | `99.55` | Validado (`0` deformaciones) |
| `guerrillero` | `characters/character_guerrillero.glb` | `99.55` | Validado (`0` deformaciones) |
| `Abelardo` | `characters/character_alan.glb` | `96.41` | Validado (`0` deformaciones) |
| `Petro` | `characters/character_daniel.glb` | `92.92` | Validado (`0` deformaciones) |
| `Uribe` | `characters/character_luis.glb` | `94.76` | Validado (`0` deformaciones) |
| `garra` | `characters/character_garra.glb` | `100.33` | Validado (`0` deformaciones) |
| `bollo` | `characters/character_bollo.glb` | `97.32` | Validado (`0` deformaciones) |
| `neblina` | `characters/character_neblina.glb` | `97.69` | Validado (`0` deformaciones) |
| `cunado` | `characters/character_cunado.glb` | `100.56` | Validado (`0` deformaciones) |
| `maga` | `characters/character_maga.glb` | `91.41` | Validado (`0` deformaciones) |
| `drifter` | `characters/character_drifter.glb` | `98.00` | Validado (`0` deformaciones) |
| `pibe` | `characters/character_pibe.glb` | `93.54` | Validado (`0` deformaciones) |
| `scout` | `characters/character_scout.glb` | `97.99` | Validado (`0` deformaciones) |
| `ejecutiva` | `characters/character_ejecutiva.glb` | `98.47` | Validado (`0` deformaciones) |
| `novia` | `characters/character_novia.glb` | `95.49` | Validado (`0` deformaciones) |
| `operadora` | `characters/character_operadora.glb` | `94.37` | Validado (`0` deformaciones) |

---

## 3. Tiempos, Fases y Keyframes Recomendados para Física, Hitboxes y Audio (`@ 30 FPS`)

Todos los tiempos (`t` en segundos y `f = round(t × 30)`) fueron medidos directamente sobre las trayectorias mundiales de `Hips`, `Head`, `RightHand`, `LeftHand`, `RightFoot` y `LeftFoot` en Three.js.

### 3.1 Locomoción Fluida y Nado

#### 1) `anim_sprint_fluido` (`0.567 s`, `18` frames, bucle continuo *in-place*)
- **Política de raíz:** `Hips.X = 0`, `Hips.Z = 0` (*pinXZ*); conserva rebote vertical atlético (`Hips.Y ∈ [0.91 m .. 1.00 m]`) e inclinación frontal del torso (`Head.Z ≈ +0.21 m` delante de `Hips`).
- **Escalado de velocidad sugerido:** a velocidad base de sprint (`6.6–7.0 m/s`), reproducir con `timeScale = clamp(horizSpeed / 6.4, 0.75, 1.35)` dentro del `SyncGroup` de locomoción.
- **Eventos clave por ciclo:**
  - **`t = 0.03 s` (`f1`):** Contacto de pie derecho en el suelo (`RFootY = 0.17 m`) → disparar SFX de paso derecho (`audio.playFootstep`) + huella derecha en arena (`decals.addFootprint(..., false)`).
  - **`t = 0.20 s` (`f6`):** Máximo impulso aéreo de zancada derecha (`Hips.Y = 0.98 m`).
  - **`t = 0.30 s` (`f9`):** Contacto de pie izquierdo en el suelo (`LFootY = 0.17 m`, `Hips.Y = 0.91 m`) → disparar SFX de paso izquierdo + huella izquierda en arena (`decals.addFootprint(..., true)`).

#### 2) `anim_salto_inicio_aire_caida` (`1.867 s`, `57` frames, dividido en 3 sub-fases claras)
- **Política de raíz:** `Hips.X = 0`, `Hips.Z = 0` (*pinXZ*). Si la física compartida ya eleva `avatar.root.position.y`, en la fase aérea conviene amortiguar o descontar el delta positivo de `Hips.Y` sobre `0.97 m` para no duplicar la altura visual del salto.
- **Sub-fases para máquina de estados (`JUMP` → `FALL` → `LAND`):**
  - **Fase A — Impulso / Despegue (`0.00 s – 0.50 s`, `f0–f15`):**
    - `t = 0.30 s` (`f9`): Flexión máxima previa (`Hips.Y = 0.70 m`).
    - **`t = 0.50 s` (`f15`):** **Despegue de ambos pies** (`RFootY/LFootY > 0.15 m`, `Hips.Y = 0.97 m`) → sincronizar con el impulso vertical `vy` de salto y SFX `playJump`.
  - **Fase B — Suspensión en el Aire (`0.50 s – 1.07 s`, `f15–f32`):**
    - **`t = 0.80 s` (`f24`):** **Ápice del salto** (`Hips.Y = 1.50 m`, rodillas recogidas). Mientras `onGround === false`, mantener/hacer *ping-pong* suave entre `t = 0.67 s` (`f20`) y `t = 0.93 s` (`f28`).
  - **Fase C — Caída y Amortiguación (`1.07 s – 1.867 s`, `f32–f56`):**
    - **`t = 1.10 s` (`f33`):** **Impacto de pies contra el suelo** (`LFootY = 0.14 m`, `Hips.Y = 0.93 m`) → disparar al aterrizar (`onGround` pasa a `true`) junto con SFX de aterrizaje y partículas de polvo.
    - **`t = 1.30 s` (`f39`):** **Máxima compresión de rodillas** (`Hips.Y = 0.68 m`, absorción de caída) → recuperación erguida completa en `t = 1.867 s` (`f56`).

#### 3) `anim_nado_superficie_corriente` (`4.500 s`, `136` frames) + `anim_nado_flotacion_sitio` (`3.000 s`, `91` frames)
- **Relación con `docs/ANIMACIONES_NADO.md` (`tpSwim.js`):**
  - `anim_nado_superficie_corriente` tiene el cuerpo ya horizontalizado de fábrica (`Hips.Y ≈ 0.45 m`, `Head.Y ≈ 0.60 m`, `Head.Z = +0.51 m` delante de la cadera, pies batiendo detrás a `Z = -0.50..-0.74 m`). Si reemplaza a `ual_swim_fwd`, **reducir o desactivar `SWIM_CRAWL_PITCH` en `tpSwim.js`** para no inclinar dos veces la cadera.
  - Contiene **2 ciclos completos cerrados** (`2.250 s` por ciclo completo de crol intenso; pose inicial `f0` = pose final `f135`). Escalar ritmo con `timeScale = 1.0` en `MOVE_MODE.SWIM` y `timeScale = 1.45` en `MOVE_MODE.SWIM_FAST` luchando contra la corriente de `3.5–4.2 m/s` del Río Magdalena.
- **Eventos clave de audio/salpicadura en `anim_nado_superficie_corriente`:**
  - **`t = 0.70 s` (`f21`) y `t = 2.80 s` (`f84`):** Entrada y extensión máxima delantera de brazada (`Z_rel = +0.76 m`) → SFX de chapoteo / entrada de mano al agua + espuma superficial.
  - **`t = 1.25 s` (`f38`) y `t = 3.35 s` (`f101`):** Pico de tracción subacuática (`X_rel = ±0.64 m`) → sonido grave de empuje de agua.
- **Eventos clave en `anim_nado_flotacion_sitio` (`MOVE_MODE.SWIM_IDLE`):**
  - Bucle cerrado de `3.000 s` (`Hips.Y ∈ [0.94 m .. 0.96 m]`), manos remando al frente (`Y ≈ 1.20–1.26 m`, `Z ≈ +0.50 m`) y patada alternada vertical (`t = 0.80 s / f24` y `t = 2.30 s / f69`).

---

### 3.2 Parkour y Superación de Obstáculos

> **Coordinación con `tpVault.js` (`docs/ANIMACIONES_NADO.md` §3):** Actualmente `soldierClips.js` usa `Jump_Run_inplace` como base para `VAULT`, `VAULT_CLIMB` y `VAULT_HOOD` y `tpVault.js` sobreescribe muslos, rodillas y brazos por IK. Al activar estos dos clips dedicados en la siguiente fase, conviene usar estos clips como animación principal del cuerpo completo y dejar `tpVault.js` solo para ajuste fino de contacto de manos (IK ligero) o desactivar la sobreescritura de piernas de `tpVault.js`.

#### 4) `anim_saltar_muro_reja` (`1.167 s`, `36` frames — para `MOVE_MODE.VAULT` y `MOVE_MODE.VAULT_CLIMB`)
- **Escalado de duración:** Para baranda estándar (`VAULT_DURATION.vault = 0.50 s` o ajustable a `0.75 s`) usar `timeScale = 1.167 / duration`; para reja alta (`VAULT_DURATION.climb = 1.15 s`) corre casi `1:1` (`timeScale ≈ 1.01`).
- **Eventos clave:**
  - **`t = 0.20 s` (`f6`, `17 %` del clip):** **Apoyo firme de ambas manos sobre el borde superior** del muro/baranda (`RHand_rel.Y = 1.67 m`, `LHand_rel.Y = 1.43 m`, `Z = +0.39 m`) → SFX de golpe de palmas en metal/concreto.
  - **`t = 0.35 s` (`f11`, `30 %`):** **Ápice de cadera** (`Hips.Y = 1.28 m`).
  - **`t = 0.57 s` (`f17`, `49 %`):** **Punto más alto de cruce de piernas sobre la reja/muro** (`RFootY = 1.56 m`, `LFootY = 1.35 m`) → instante exacto en que la cápsula cruza el plano vertical del obstáculo.
  - **`t = 0.90 s` (`f27`, `77 %`):** **Aterrizaje del pie delantero (`LeftFoot`)** al otro lado (`LFootY = 0.16 m`) → SFX de caída controlada; pie trasero apoya en `t = 1.10 s` (`f33`).

#### 5) `anim_saltar_sobre_carro` (`1.167 s`, `36` frames — *speed vault* para `MOVE_MODE.VAULT_HOOD`)
- **Escalado de duración:** Para `VAULT_DURATION.hood = 0.62 s` (o `0.75 s`), aplicar `timeScale = 1.167 / duration` (`~1.88×` a `0.62 s`).
- **Eventos clave:**
  - **`t = 0.30 s` (`f9`, `26 %`):** **Apoyo de mano guía sobre el capó** (`LHand_rel.Z = +0.62 m`, `Y = 1.21 m`) → SFX de palma sobre lámina metálica del vehículo.
  - **`t = 0.57 s` (`f17`, `49 %`):** **Ápice del barrido lateral sobre el capó** (`Hips.Y = 1.29 m`, `RFootY = 1.28 m`, `LFootY = 1.15 m`, cuerpo inclinado de costado sin perder inercia).
  - **`t = 0.90 s` (`f27`, `77 %`):** **Recepción con pie izquierdo en carrera** (`LFootY = 0.17 m`) → SFX de pisada en asfalto retomando el sprint.

---

### 3.3 Interacción con Puertas y Ventanas

#### 6) `anim_abrir_puerta_normal` (`2.000 s`, `61` frames — detenido o caminando)
- **Nota de mezcla:** Puede reproducirse como *upper-body mask* (`Spine02` hacia arriba + brazo derecho) si el personaje camina, o cuerpo completo si está detenido. Para interacción rápida en combate, `timeScale = 1.35` reduce la acción a `~1.48 s`.
- **Eventos clave:**
  - **`t = 0.30 s` (`f9`):** Extensión del brazo derecho hacia la cerradura (`RHand_rel.Z = +0.41 m`, `Y = 1.00 m`).
  - **`t = 0.60 s` (`f18`):** **Agarre y giro de manija** (`RHand_rel = (+0.09, 1.09, +0.50 m)`) → disparar SFX de pestillo/manija.
  - **`t = 0.90 s` (`f27`):** **Empuje máximo de apertura de hoja** (`RHand_rel.Z = +0.57 m`) → **frame exacto para emitir el cambio de estado `toggleDoor` / rotación de bisagra de la puerta y SFX `playDoorToggle`**.
  - **`t = 1.40 s – 2.00 s` (`f42–f60`):** Retorno natural del brazo derecho a guardia.

#### 7) `anim_abrir_puerta_golpe_sprint` (`1.300 s`, `40` frames — brecha en carrera)
- **Eventos clave:**
  - **`t = 0.25 s` (`f8`):** Elevación explosiva de rodilla derecha (`RFootY = 0.35 m`, brazos en guardia alta protegiendo el torso).
  - **`t = 0.57 s` (`f17`, ventana `0.55–0.62 s`):** **IMPACTO MÁXIMO CONTRA LA PUERTA CERRADA** (`RFootY = 1.29 m` a altura de cerradura/pecho, extensión frontal máxima `RFoot_rel.Z = +0.76 m`) → **frame exacto para abrir de golpe o fracturar/derribar la puerta en servidor, disparar `audio.playDoorBreak`, astillas (`spawnDoorBreakFX`) y micro-*camera shake***.
  - **`t = 1.05 s` (`f32`):** Apoyo del pie derecho de vuelta al piso (`RFootY = 0.16 m`) para enlazar sin pausa con `anim_sprint_fluido`.

#### 8) `anim_saltar_ventana_cerrada` (`1.700 s`, `52` frames — cruce y rotura de cristal en movimiento)
- **Eventos clave:**
  - **`t = 0.15 s` (`f5`):** Brazos suben delante del pecho/rostro (`RHand_rel.Z = +0.59 m`, `LHand_rel.Z = +0.50 m`) y despegue hacia el vano (`t = 0.25 s / f8`).
  - **`t = 0.43 s` (`f13`, ventana `0.40–0.47 s`):** **IMPACTO DE HOMBRO/ANTEBRAZOS Y ROTURA DEL VIDRIO** (`Hips.Y = 1.37 m`, `Head.Y = 1.70 m` cubierta por brazo derecho a `Y = 1.27 m, Z = +0.29 m`) → **frame exacto para disparar `onWindowBroken`, `audio.playGlassBreak` y partículas de fragmentos de cristal**.
  - **`t = 0.62 s` (`f19`):** **Ápice de cruce del marco de ventana** (`Hips.Y = 1.51 m`, ambos pies recogidos a `Y = 1.10 m` librando el antepecho sin engancharse).
  - **`t = 1.30 s` (`f39`):** **Aterrizaje amortiguado en el interior** (`RFootY/LFootY = 0.22 m`) → SFX de caída sobre fragmentos de vidrio; incorporación lista en `t = 1.70 s` (`f51`).

---

### 3.4 Cobertura Táctica (`shared/physics/cover.js`)

> **Coordinación con `coverPose.js` (`docs/ANIMACIONES_NADO.md` §2):** El estado `cover` (`COVER_MODE.LOW = 1`, `COVER_MODE.WALL = 2`, `COVER_PEEK.NONE/OVER/SIDE`) ya viaja empaquetado en 16 bits en los snapshots del servidor. En la siguiente fase estos dos clips pueden sustituir la base `Idle`/`Crouch` cuando `coverMode !== 0`, reduciendo la rotación procedural manual en `coverPose.js`.

#### 9) `anim_cubrirse_bajo` (`3.600 s`, `109` frames — bucle en `COVER_MODE.LOW`)
- **Geometría de hitbox verificada:** Mantiene `Hips.Y ∈ [0.54 m .. 0.56 m]` y **`Head.Y ∈ [1.00 m .. 1.03 m]`**, quedando completamente oculto detrás de muros bajos, jardineras y capós (`lowMin = 0.72 m .. lowMax = 1.48 m`, coincidiendo con `coverHitHeight` de `shared/physics/cover.js`).
- **Eventos clave:**
  - **`t = 0.00 s – 1.20 s` (`f0–f36`):** Postura compacta agachada pegado al obstáculo.
  - **`t = 1.80 s – 2.40 s` (`f54–f72`):** Micro-escaneo táctico de vigilancia (`Head.X` se desplaza `8 cm` hacia el borde sin elevar la coronilla por encima del muro), retornando suavemente al bucle en `t = 3.60 s` (`f108`).

#### 10) `anim_cubrirse_alto_asomarse` (`3.467 s`, `105` frames — pared/columna alta `COVER_MODE.WALL` + `COVER_PEEK.SIDE`)
- **Uso recomendado por tramos (scrubbing o 3 sub-clips en el grafo):**
  - **Postura cubierta en pared (`COVER_PEEK.NONE`):** Mantener o ciclar suavemente **`t = 0.00 s – 0.33 s` (`f0–f10`)** (`Hips.Y = 1.02 m`, hombro apoyado contra el muro, `Head_rel.X = +0.12 m`, pies anclados detrás del borde).
  - **Transición de asomado lateral (`peek-in` al pulsar ADS en esquina):** Reproducir **`t = 0.33 s → 1.80 s` (`f10 → f54`)** (con `timeScale = 2.5` toma `~0.58 s` ágiles).
  - **Pico de exposición / Disparo desde esquina (`COVER_PEEK.SIDE` sostenido):** **`t = 1.80 s` (`f54`, ventana `1.60–2.00 s`)** → la cabeza y hombro superior se inclinan lateralmente hasta `Head_rel.X = +0.20 m` y la mano de arma sube a `Z = +0.23 m`, mientras los pies (`RFootY = 0.20 m, LFootY = 0.14 m`) permanecen resguardados detrás de la esquina (alineado con `coverPeekPart` en `shared/physics/cover.js`).
  - **Retorno a cobertura (`peek-out` al soltar ADS):** Reproducir **`t = 2.00 s → 3.467 s` (`f60 → f104`)** (con `timeScale = 2.5` vuelve a cubrirse en `~0.58 s`).
  - **Esquina izquierda vs derecha (`coverSide = ±1`):** El clip base asoma hacia `+X` local; cuando `coverSide < 0`, basta espejar el signo de `x` y los cuaterniones `(qy, qz)` entre huesos `Left*` y `Right*` al construir la variante izquierda en memoria.

---

## 4. Guía Rápida para la Siguiente Fase de Integración

1. **Carga única en `preloadSoldierModel` (`client/js/player/soldierAvatar.js`):**
   - Añadir `loadCocoraGltf('characters/soldier_parkour.anim.glb')` al `Promise.all` junto a `soldier_weapons.anim.glb` y `soldier_ual.anim.glb`.
   - Pasar sus clips por `retargetClipsToBody(parkourClips, scene, parkourRest)` dentro de `buildBodyTemplate` exactamente igual que `emotes` y `ual`.
2. **Registro en `SOLDIER_CLIPS` (`client/js/player/soldierClips.js`):**
   - Mapear los 11 nombres exactos (`anim_sprint_fluido`, `anim_salto_inicio_aire_caida`, `anim_nado_superficie_corriente`, `anim_nado_flotacion_sitio`, `anim_saltar_muro_reja`, `anim_saltar_sobre_carro`, `anim_abrir_puerta_normal`, `anim_abrir_puerta_golpe_sprint`, `anim_saltar_ventana_cerrada`, `anim_cubrirse_bajo`, `anim_cubrirse_alto_asomarse`).
3. **Reconstrucción reproducible:**
   - El script `tools/build_parkour_anims.mjs` permite re-recortar tramos `from`/`to` o políticas `inPlace` en cualquier momento sin gastar créditos adicionales.

---

## 5. Integración en el juego (hecha)

Las animaciones ya están conectadas al juego y se adaptan a **los 20 personajes**. No hay commit.

### Cómo se cargan

- `soldierAvatar.js` (`preloadSoldierModel`) descarga `characters/soldier_parkour.anim.glb` junto a los otros paquetes. Es opcional: si falla, se juega con las animaciones de antes.
- `client/js/player/parkourClips.js` (nuevo) prepara los clips **una vez** y después `retargetClipsToBody` los adapta a cada cuerpo con el reposo del paquete, igual que los gestos y la Universal Animation Library:
  - **Recortes** al tramo que cuadra con lo que dura la acción en el juego:
    - salto: 0,45–1,10 s;
    - muro/reja: 0,10–1,00 s;
    - carro: 0,20–1,00 s;
    - ventana: 0,20–1,30 s;
    - puerta: 0,15–1,35 s.

    Cada pista se remuestrea a 30 fps, porque el paquete quita claves y un corte solo por claves dejaba pistas cojas.
  - **Salto normal:** la cadera no puede pasar de la altura de pie, porque la altura ya la pone la simulación.
  - **Puerta:** se crea `anim_abrir_puerta_normal_upper`, que mueve solo el torso y los brazos.

### Qué usa cada situación

| Situación | Clip | Dónde |
|---|---|---|
| Sprint (más de 5,6 m/s) | `anim_sprint_fluido` | ancla nueva a 6,4 m/s en el árbol `loco`, en fase con caminar y correr; el ritmo sigue continuo (`locomotionRate`) |
| Salto y caída | `anim_salto_inicio_aire_caida` (recortado) | nodo `jump` |
| Nadar avanzando | `anim_nado_superficie_corriente` | nodo `swimFwd`; `tpSwim.js` lo sube a ras del agua (`SWIM_CRAWL_SINK_MESHY = -0.75`, cabeceo 0,04) |
| Flotar quieto | `anim_nado_flotacion_sitio` | nodo `swim` |
| Baranda y reja trepada | `anim_saltar_muro_reja` | nodo nuevo `vault`; ritmo = duración del clip / duración del salto (`VAULT_DURATION`) |
| Capó de un carro | `anim_saltar_sobre_carro` | nodo nuevo `vaultHood` |
| Ventana cerrada | `anim_saltar_ventana_cerrada` | nodo nuevo `vaultWindow` y modo nuevo `MOVE_MODE.VAULT_WINDOW` (`'vault_window'`, tipo `window` en `shared/physics/vault.js`, misma duración que la baranda) |
| Cubierto tras un obstáculo bajo, sin asomarse | `anim_cubrirse_bajo` | nodo nuevo `coverLow`; `coverPose.js` aplica solo el 35 % de su inclinación y no baja el cuerpo |
| Abrir una puerta (tecla E; lo ven también los demás) | `anim_abrir_puerta_normal_upper` | `playInteract('door')`: golpe de 0,9 s sobre la marcha |

- **Altura en los saltos de obstáculos:** la cadera del clip ya pasa un muro de unos 1,3 m. El avatar descuenta el arco de la simulación hasta ese alto (`VAULT_CLIP_CLEAR`: muro 1,3 m, carro 1,15 m, ventana 1,3 m). Solo lo que sobra, como en las rejas de 2 m, sube el cuerpo entero.
  - La altura de partida es la de los pies justo antes de saltar.
  - En el último 15 % del clip se suelta el descuento, para aterrizar donde diga la simulación.
  - Al salir del agua trepando no se aplica: eso lo lleva `tpSwim.js`.
- Con el clip cargado, la pose procedural de `tpVault.js` no se aplica. Queda solo de respaldo, si falta el paquete.
- La entrada a los saltos se funde en 0,08 s (`VAULT_FADE_S`), no en 0,18 s, para que el clip mande desde el despegue.
- **Sin el paquete**, el grafo vuelve a lo de antes:
  - saltos → `jump` a su ritmo normal;
  - cobertura → agachado;
  - nado → clips de antes.

### Medidas en el juego (Gran Malecón, la simulación paso a paso a 50 fps)

- **Baranda** (1,2 m), a mitad del salto: pies a 1,5–1,7 m, manos a 1,1–1,3 m (sobre la baranda) y cadera a 1,28 m.
- **Reja** (2,05 m): pies a 2,35–2,5 m y manos a 1,97–2,14 m (en el borde).
- **Capó** (~1 m): pies a 1,14–1,33 m y manos a 0,95–1,28 m.
- **Crol:** cabeza a +0,10 m sobre el agua, cadera a −0,03 m y pies a −0,18 m.
- **Cobertura baja:** cabeza a 1,01 m. Antes, con el agachado y su bajada, estaba a 1,10 m.
- Capturas: `docs/anim_parkour_baranda_3p.jpg`, `anim_parkour_reja_3p.jpg`, `anim_parkour_capo_3p.jpg`, `anim_parkour_sprint_3p.jpg`, `anim_parkour_nado_3p.jpg` y `anim_parkour_cobertura_3p.jpg`.

### Pruebas

- `test/parkourClips.test.js` (6 pruebas):
  - el paquete trae los 11 clips;
  - recortes y cadera;
  - cada salto con su clip y su duración;
  - cobertura;
  - el ritmo continuo del sprint;
  - el grafo con y sin el paquete.
- `test/soldierClips.test.js` comprueba también que existen los clips del paquete.
- `npm run check`: lint y tipos sin errores; 1757 de 1758 pruebas. Falla a ratos `botsMalecon` (un bot nada unos segundos), que ya era inestable antes: al repetirlo pasa.

### Pendiente

- **Sin usar:** la patada a la puerta (`anim_abrir_puerta_golpe_sprint`) y la pared alta con asomado (`anim_cubrirse_alto_asomarse`).
  - El juego no tiene una acción de derribar puertas corriendo.
  - En la pared hace falta decidir hacia qué lado se asoma el clip respecto a la pared y espejarlo con `coverSide`.

  Ahí siguen el gesto y la cobertura procedural.
- **Ventanas:** en los mapas actuales no hay colisionadores `sill` (alféizar), así que el salto por ventana no se da todavía. El modo, el clip y su altura están listos.
- **Primera persona** sin cambios: estos clips son del cuerpo en tercera persona, que también ven los demás jugadores.
- **Falta verlo a FPS normales y con otro jugador mirando.** Con el panel del navegador oculto (2–6 FPS) el clip va un fotograma por detrás de la simulación.
