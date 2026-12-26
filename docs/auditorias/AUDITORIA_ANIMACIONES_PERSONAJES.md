# Auditoría Técnica de Animaciones y Rigs de Personajes (`Cocora Strike`)

> **Modo:** Auditoría estricta de código y activos `.glb` (cero archivos de juego modificados).
> **Fecha de corte:** 17 de diciembre de 2026 (`feat/texturas-casas-ventanas-puertas-paracaidas`, `110/110` tests unitarios de animación en verde).
> **Objetivo:** Diagnosticar por qué las animaciones en tercera persona se degradaron tras los últimos cambios, mapear cada movimiento contra su clip o capa procedural en los **20 personajes jugables**, inventariar todos los clips `.glb` y definir la arquitectura limpia de implementación manteniendo **≥ 30 FPS estables**.

---

## 1. Auditoría de Regresión: Qué se rompió y por qué

### 1.1 Contexto en Git y por qué los tests unitarios no detectaron el fallo
- `git diff --ignore-cr-at-eol HEAD -- client/js/player shared/physics` confirma que **no hay cambios sin commitear** en el subsistema de animación (los cambios abiertos en el árbol de trabajo pertenecen solo a `client/js/world/`).
- La regresión visual nació de la **superposición de tres commits recientes** sobre `client/js/player/soldierAvatar.js`:
  1. **`a51b4ac`** (*15-dic — Gran Malecón del Río: mapa, atracciones, vehículos civiles, nado, saltos y cobertura*): introdujo `parkourClips.js` (`soldier_parkour.anim.glb`), `tpVault.js`, `tpSwim.js`, `coverPose.js` y `fpInteract.js`, modificando `soldierAvatar.js`, `soldierAnimGraph.js`, `soldierClips.js` y `tpCarry.js`.
  2. **`715899a`** (*15-dic — Combate por zonas, abatidos y modo Resurgimiento*): añadió `downedPose.js` encima de la tubería procedural.
  3. **`1983abd`** (*16-dic — Carguero con contenedores destructibles*): amplió `shared/physics/vault.js` para trepar contenedores de **`2,75 m`** (`MOVE_MODE.VAULT_CLIMB`), cuando `tpVault.js` ya había quedado desactivado por `hasVaultClips = true`.
- **Por qué pasan las `110/110` pruebas unitarias:** los tests evalúan `pickSoldierClip`, `createSoldierAnimGraph`, `prepareParkourClips` y `retargetClipsToBody` por separado, pero **ningún test ejecuta el pipeline completo de un fotograma en `soldierAvatar.js#L2956-L2980`**:
  $$\text{Restaurar } \texttt{mixerPose} \longrightarrow \texttt{graph.update(stepDt)} \text{ (Animouse + Mixer)} \longrightarrow \texttt{applyProceduralPose(stepDt)}$$
  Es precisamente en **`applyProceduralPose`** donde las capas procedurales de torso, mirada y brazos con arma **sobreescriben en el mismo fotograma** los huesos recién animados por los nuevos `AnimationClip` de Meshy.

---

### 1.2 Fallos encontrados (con archivo y línea exacta)

#### FALLO CRÍTICO 1 — `st.choice.aim` está desconectado y `tpCarry.js` pisa ambos brazos durante TODO el parkour y la cobertura baja
- **Archivos y líneas:**
  - `client/js/player/soldierClips.js#L238` y `#L262`
  - `client/js/player/soldierAvatar.js#L1329-L1330`, `#L1553-L1557`, `#L1584-L1632` y `#L1680-L1718`
  - `client/js/player/tpCarry.js#L237-L253`
- **Causa exacta:**
  - En `pickSoldierClip` (`soldierClips.js#L238`), el selector pone explícitamente `out.aim = 0` en los saltos de obstáculos (*"sin arma en guardia: las manos van al borde"*).
  - **Sin embargo, `soldierAvatar.js` jamás lee `st.choice.aim`.** En `soldierAvatar.js#L1329-L1330`, `st.aimBlend` se calcula exclusivamente desde **`carryTarget.arms`** (`stepCarry(dt)` → `selectCarryPose` en `tpCarry.js`).
  - En `tpCarry.js#L248`:
    ```js
    if (m === 'jump' || m === 'fall' || m === 'vault' || m === 'vault_climb' || m === 'vault_hood' || m === 'vault_window') return 'jump';
    ```
    Y en todos los perfiles de armas de fuego (`pistol`, `smg`, `carbine`, `rifle`, `heavy`, `launcher`), la postura `'jump'` tiene **`arms: 1, left: 1`** (y en `melee` tiene `arms: 0.7`)!
- **Efecto visual roto:**
  - Mientras `THREE.AnimationMixer` reproduce `anim_saltar_muro_reja`, `anim_saltar_sobre_carro` o `anim_saltar_ventana_cerrada`, los pasos `2b`, `3`, `4` y `5` de `applyProceduralPose` fuerzan `slerp(tpl.aimPose, 1.0)` sobre los **11 huesos de `AIM_BONES`** (`Spine02`, `Spine01`, `Spine`, clavículas, brazos, antebrazos y manos) y clavan ambas manos al fusil con `solveTwoBoneIK` + `weaponMount.visible = true`.
  - Resultado: el jugador salta barandas, muros, carros y ventanas **con el fusil pegado al pecho y brazos rígidos**, anulando el apoyo de manos en la baranda/capó y la protección de cara en la ventana. Lo mismo ocurre en `anim_cubrirse_bajo` (`coverLow`), donde `tpCarry` selecciona `'crouch'` (`arms: 1, left: 1`) y aplasta la postura de brazos del clip de cobertura.

#### FALLO CRÍTICO 2 — `lookWeight` retuerce la columna y el cuello en ejes verticales del mundo cuando el personaje está horizontal (`prone`, `dive`, `swimFwd`) o saltando muros
- **Archivo y líneas:** `client/js/player/soldierAvatar.js#L1509-L1545`
- **Causa exacta:**
  - En `#L1509`, el peso de mirada libre/apuntado del torso es:
    ```js
    const lookWeight = isDead ? 0 : Math.max(0, 1 - st.flyBlend) * (1 - st.emoteBlend);
    ```
  - Esto deja **`lookWeight = 1.0`** cuando el jugador está **cuerpo a tierra** (`prone_idle`, `prone_crawl`, `dive`), **nadando a crol** (`anim_nado_superficie_corriente`) o en **parkour** (`vault*`).
  - Acto seguido (`#L1531-L1545`), rota `Spine02`, `Spine01`, `Spine`, `neck` y `Head` alrededor de `_lateral` con `-clampedPitch` y alrededor de **`_upVec` (eje `+Y` vertical del mundo)** con `totalUpperYaw`.
- **Efecto visual roto:**
  - En una pose horizontal boca abajo (crol en el río o cuerpo a tierra), el eje `+Y` del mundo es **perpendicular a la espalda** (atraviesa el pecho hacia el cielo), no longitudinal a la columna. Cualquier desfase de `lowerYaw` / `turnTwist` o `pitch` dobla las 3 vértebras y el cuello **de lado como un sacacorchos**.

#### FALLO CRÍTICO 3 — Nombres de huesos inexistentes en `downedPose.js` (jugador abatido en modo Equipos / Resurgimiento)
- **Archivo y líneas:** `client/js/player/downedPose.js#L60-L72` (llamado en `soldierAvatar.js#L1734`)
- **Causa exacta:**
  - `downedPose.js` intenta orientar huesos con nombres de Mixamo estándar que **no existen en el rig de `soldier.glb` ni en ninguno de los 20 personajes**:
    1. Busca `b('Neck')` (con `N` mayúscula, líneas `62-63`) → en los 20 personajes el hueso se llama **`'neck'`** (minúscula). Ambas llamadas a `aim()` hacen `return` sin efecto.
    2. Busca `b('${side}HandMiddle1')` (línea `68`) → ningún personaje tiene `HandMiddle1` (los 19 con dedos usan `*HandFingers1`, `*HandFingers2`, `*HandThumb1`, y `La Garra` tiene 0 huesos de dedos).
    3. Hace `aim(hips, b('Spine'), 0, 0.2, 1)` (línea `61`) → en este rig la cadena es `Hips → Spine02 → Spine01 → Spine → neck → Head`. Al inclinar `Hips` directamente hacia delante para tumbar el torso, **vuelca toda la pelvis**, arrastrando las caderas (`LeftUpLeg`/`RightUpLeg`) y dejando `Spine02`/`Spine01` con la curvatura residual del clip anterior + `lookWeight`.

#### FALLO CRÍTICO 4 — Trepar rejas altas (`2,25 m`) y contenedores (`2,75 m`) perdió su animación de trepada y flota con un clip de valla baja (`1,3 m`)
- **Archivos y líneas:**
  - `shared/physics/vault.js#L41-L59` y `#L167-L197`
  - `client/js/player/soldierClips.js#L162-L163`
  - `client/js/player/soldierAvatar.js#L1058`, `#L1374-L1395`, `#L1405` y `#L1746`
- **Causa exacta:**
  - `shared/physics/vault.js` distingue obstáculos bajos (`VAULT_LOW_MAX = 1.38 m`, `0.50 s`, `MOVE_MODE.VAULT`) de trepadas altas: rejas del malecón (`VAULT_CLIMB_MAX = 2.25 m`, `1.15 s`) y **contenedores del Carguero (`CONTAINER_CLIMB_MAX = 2.75 m`, `1.15 s`)**, ambos bajo `MOVE_MODE.VAULT_CLIMB`.
  - En `soldierClips.js#L162-L163`, tanto `VAULT` como `VAULT_CLIMB` fueron asignados al **mismo clip `anim_saltar_muro_reja`** (un *step-vault* de muro de `~1,3 m` recortado a `0,90 s`).
  - Al cargarse `soldier_parkour.anim.glb`, `hasVaultClips` vale `true` (`soldierAvatar.js#L1058`), lo que **apaga por completo `tpVault.js`** (`stepVaultPose(st.vault, null, dt)` en `#L1374`), cuya clave `KEYS[MOVE_MODE.VAULT_CLIMB]` sí subía ambas manos por encima de la cabeza para trepar.
- **Efecto visual roto:**
  - Al subir un contenedor de `2,60–2,75 m` o una reja de `2,1 m`, el personaje ejecuta a cámara lenta (`rate = 0.90 / 1.15 = 0.78×`) una postura de saltar una baranda a la altura de la cintura (con el fusil en las manos por el Fallo 1) mientras su raíz asciende `2,7 m` levitando por la pared vertical del contenedor.

#### FALLO CRÍTICO 5 — Desajuste severo entre velocidades físicas (`5,5` y `8,2 m/s`), árbol `loco` y balanceo de brazos (`gaitPhase`)
- **Archivos y líneas:**
  - `shared/config.js#L762-L765` (`walkSpeed: 5.5`, `sprintSpeed: 8.2`, `crouchSpeed: 3.4`)
  - `client/js/player/soldierClips.js#L51-L56`, `#L76-L81` y `#L260-L263`
  - `client/js/player/soldierAnimGraph.js#L107-L115`
  - `client/js/player/soldierAvatar.js#L1296-L1300`
- **Causa exacta:**
  1. **Caminar (`5,5 m/s`) usa casi 100 % el clip de correr (`5,6 m/s`):** el BlendTree 1D `loco` tiene anclas en `0` (`Idle`), `1.6` (`walking_2_inplace`), `5.6` (`run_fast_3_inplace`) y `6.4` (`anim_sprint_fluido`), alimentado directamente con `blend = horizSpeed`. Como `walkSpeed` en el juego es **`5,5 m/s`**, al caminar normal el árbol mezcla **`97,5 %` `run_fast_3_inplace`** y solo `2,5 %` `walking_2_inplace`, pero con `carryKey = 'ready'` (fusil apuntando al frente). El personaje nunca camina salvo en los primeros `80 ms` de aceleración, y cuando pasa de caminar (`5,5 m/s`) a sprint (`8,2 m/s`) cruza de golpe de `run_fast_3_inplace` (rig T-pose, ciclo `0,733 s`, `Hips.z = -5,5 cm`) a `anim_sprint_fluido` (rig A-pose Meshy, ciclo `0,567 s`, `Hips.z = 0 cm`).
  2. **Sprint acelerado + brazos fuera de fase:** `anim_sprint_fluido` dura apenas **`0,567 s`** (`18` fotogramas). A `8,2 m/s`, `locomotionRate` aplica `8.2 / 6.4 = 1.281×`, dejando una zancada completa en **`0,44 s` (~4,5 pasos/segundo, efecto pataleo rápido)**; mientras tanto, `stepCarry` (`soldierAvatar.js#L1297`) satura su longitud de ciclo en `speed >= 5.6 ? GAIT_CYCLE_RUN (4.1 m)` en vez del ciclo real del sprint (`3.63 m`), **desincronizando el braceo/balanceo del arma respecto al apoyo de los pies**.
  3. **Agachado a tope (`3,4 m/s`) patina en el suelo:** `CROUCH_CLIP_SPEED = 1.4 m/s` (`soldierClips.js#L55`), por lo que a `3,4 m/s` requeriría `rate = 3.4 / 1.4 = 2.43×`, pero `clampRate` (`#L79`) lo topa en **`1.6×`** (`2,24 m/s` aparentes → **`1,16 m/s` de deslizamiento de pies / *foot sliding***).

#### FALLO CRÍTICO 6 — Clips nuevos de Meshy desconectados, truncados o diluidos en el `AnimationMixer`
- **Archivos y líneas:**
  - **Cobertura alta (`anim_cubrirse_alto_asomarse`):** existe en `parkourClips.js#L28`, pero **no está registrado en `SOLDIER_CLIPS` (`soldierClips.js#L39-L48`) ni tiene nodo en `soldierAnimGraph.js#L134-L137`**. En `COVER_MODE.WALL` (`mode === 2`), el avatar reproduce `Idle` normal con apenas `0.08 rad` (`~4,5°`) de inclinación en `coverPose.js#L47`.
  - **Abrir puerta normal (`DOOR_OPEN_UPPER_CLIP`):** `soldierAvatar.js#L2593-L2595` llama `playOneShot(DOOR_OPEN_UPPER_CLIP, 0.9)` y hace `return;` (anulando `tpInteract.js`). En `playOneShot` (`#L1310`), `action.setEffectiveWeight(1.6)` compite en `THREE.AnimationMixer` con la acción activa del grafo `loco` (`weight = 1.0`). Como Three.js **promedia** pesos cuando la suma supera `1` en pistas compartidas, el brazo derecho solo recibe $\frac{1.6}{1.0 + 1.6} = 61,5\%$ del gesto de abrir puerta y `38,5 %` de locomoción (quedándose corto sin tocar la manija), y además **`weaponMount.visible` sigue en `true`** (`#L2865`), por lo que si lleva un fusil, M60 o RPG-7 en la mano derecha, **el arma entera sale disparada hacia delante atravesando la hoja de la puerta**.
  - **Abrir puerta de golpe en sprint (`anim_abrir_puerta_golpe_sprint`):** cargado en `parkourClips.js#L25`, pero **sin ningún disparador en cliente ni servidor** (`0` llamadas en todo el código).
  - **Saltar por ventana cerrada (`anim_saltar_ventana_cerrada`):** conectado a `MOVE_MODE.VAULT_WINDOW` y `shared/physics/vault.js#L156` (`bestObstacle.tag === 'sill'`), pero **ningún edificio de Cocora ni del Malecón registra colisionadores con `tag: 'sill'`** (`0` emisores en `shared/map/`), por lo que jamás se activa en partida.
  - **Salto y caída (`anim_salto_inicio_aire_caida`):** `parkourClips.js#L43` recorta el clip de `1,867 s` a **`[0.45, 1.10]` (`0,65 s`)**, **borrando por completo la fase de aterrizaje y amortiguación de rodillas (`1.10–1.867 s`)**. En el nodo `jump` (`LoopOnce`, `clampWhenFinished = true`), durante cualquier caída de más de `0,54 s` (`MOVE_MODE.FALL`) el personaje queda **congelado como estatua** en el fotograma `1.10 s` y aterriza en seco pasando directo a `loco` sin flexión.
  - **Plancha / Dolphin Dive (`MOVE_MODE.DIVE`):** cuando el jugador se lanza en el aire (`shared/physics/playerController.js#L1344`), `soldierClips.js#L246` agrupa `MOVE_MODE.DIVE` con `PRONE_CRAWL`/`PRONE_IDLE`, haciendo que el personaje **gatee en el aire** como si estuviera arrastrándose sobre el pasto antes de tocar el suelo.

#### FALLO CRÍTICO 7 — Desfase de `Hips.position.z` y choque T-pose vs. A-pose entre los 20 personajes
- **Archivos y líneas:**
  - `client/js/player/clipRetarget.js#L51-L103`
  - `client/js/player/parkourClips.js#L121-L129`
  - `client/js/player/soldierAvatar.js#L244-L271` y `#L2964-L2972`
- **Causa exacta verificada con `GLTFLoader` sobre los 20 `.glb`:**
  1. **Salto horizontal de cadera (`Hips.z`):** en reposo, `soldier.glb` tiene `Hips.z = -5,5 cm`, pero `character_novia.glb` tiene **`+11,9 cm`**, `soldier_montana.glb` **`+10,8 cm`**, `character_guerrillero.glb` **`+8,1 cm`** y `character_maga.glb` **`+5,1 cm`**. `pinRootMotion` (`soldierAvatar.js#L595`) fija `Hips.z = -5,48 cm` en los clips base y `clipRetarget.js#L99` solo multiplica por `hipsY / sourceHipsY` sin trasladar al `Hips.x/z` propio de cada variante; en cambio, `prepareHips` (`parkourClips.js#L126-L128`) fuerza `Hips.z = 0`. Al pasar de `run_fast_3_inplace` a `anim_sprint_fluido` o `vault`, la pelvis da un **tirón horizontal de `5,5 cm`**, y en `Novia` / `Montaña` el cuerpo entero corre **`11 a 17 cm` desplazado hacia atrás** respecto a su caja de pies y a las armas enfundadas (`measureHolsterFit` se midió en el reposo `+11,9 cm`, dejando las armas de espalda/muslo flotando separadas o hundidas en el vestido/mochila).
  2. **Reset aéreo a `bindPose` heterogéneo (`soldierAvatar.js#L2964-L2972`):** en caída libre y paracaídas (`inFreefallOrChute`), el código sobreescribe los huesos con `bindPose` (la pose cruda del `.glb`). Pero **4 skins están en T-pose** (`soldier`, `paisa`, `guerrillero`, `scout`) y **16 skins están en A-pose** (`selva`, `oficial`, `montana`, `Petro`, `Uribe`, `Abelardo`, `garra`, `bollo`, `neblina`, `cunado`, `maga`, `drifter`, `pibe`, `ejecutiva`, `novia`, `operadora`), con diferencias de hasta `19°` en pies (`scout`, `operadora`) y `17°` en columna (`guerrillero`) sobre las cuales se suman rotaciones incrementales `rotateBoneWorld`.
  3. **Giro axial (`zTwist`) entre clips A-pose y mallas T-pose (y viceversa):** `clipRetarget.js#L58` usa `Quaternion.setFromUnitVectors(dirV, dirS)` solo sobre el eje longitudinal `+Y` del hueso. Aunque alinea al `0°` la dirección del hueso, entre el paquete `soldier_parkour.anim.glb` (A-pose) y los 4 cuerpos T-pose (`soldier`, `paisa`, `guerrillero`, `scout`) queda una diferencia de giro axial sobre el eje del brazo de **`43°–52°` en `Arm`**, **`62°–71°` en `ForeArm`** y **`90°–118°` en `Hand`** cuando los brazos van libres (sin IK de arma, p. ej. sprint con machete/granada, nado crol y parkour).

---

## 2. Mapeo Completo: Movimiento del Juego vs. Animación Asignada

| # | Estado / Movimiento | Fuente actual (`.glb` / Meshy / Procedural) | Fallo actual observado y causa técnica | ¿Igual en los 20 skins o falla en específicos? |
|---|---|---|---|---|
| 1 | **Reposo de pie (`IDLE` / `STAND`)** + mirada cada `7 s` | Clip `.glb` `Idle` (`soldier.glb`) + `Rifle_Aim_Turn_Right` (`soldier_combat`) + guardia `tpCarry` + respiración procedural (`#L1515`) | Con arma de fuego, `AIM_BONES` pisa torso/brazos con `tpl.aimPose` + IK. Estable, salvo desfase de fundas `tpHolster` por `Hips.z`. | **Falla leve en 4 skins** (`novia`, `montana`, `guerrillero`, `maga`): `Hips.z` pasa de `+5..+11.9 cm` a `-5.5 cm`, desalineando armas enfundadas. |
| 2 | **Reposo agachado (`CROUCH_IDLE`)** | Frame congelado (`holdAt: 0.15 s`, `timeScale: 0`) de `Cautious_Crouch_Walk_Forward_inplace` + `tpCarry` (`'crouch'`) | Totalmente estático de cintura para abajo (sin micro-respiración en piernas/pelvis); transición desde `slide` corta seco en `0.18 s`. | Igual en los 20 skins (mismo desfase `Hips.z` en los 4 citados). |
| 3 | **Reposo cuerpo a tierra (`PRONE_IDLE`)** | Clip `.glb` `prone_idle` (`soldier_weapons.anim.glb`) + `tpCarry` (`'prone'`) + `lookWeight` | **Torso/cuello retorcidos al apuntar o girar** (`Fallo 2`: `lookWeight = 1` rota vértebras sobre `+Y` del mundo estando horizontal). | Igual en los 19 skins con dedos; en `La Garra` mano sin flexión de dedos. |
| 4 | **Abatido / Herido gateando (`downedPose`, Equipos/Resurgimiento)** | Clip base + procedural `applyDownedPose` (`downedPose.js`) | **Cuello, cabeza y manos muertos + pelvis volcada** (`Fallo 3`: busca `'Neck'` y `'*HandMiddle1'` que no existen en el rig; rota `Hips -> Spine` saltándose `Spine02/01`). | **Falla en los 20 skins** (ninguno tiene `'Neck'` mayúscula ni `'HandMiddle1'`). |
| 5 | **Caminar (`WALK`, hasta `5,5 m/s`)** | BlendTree 1D `loco`: `Idle` (`0`), `walking_2_inplace` (`1,6`), `run_fast_3_inplace` (`5,6`) + `tpCarry` (`'ready'`) | **No parece caminar:** a velocidad normal de caminata (`5,5 m/s`), el BlendTree mezcla **`97,5 %` de carrera (`run_fast_3_inplace`)** con el torso clavado apuntando al frente (`Fallo 5`). | Igual en los 20 skins. |
| 6 | **Sprint / Correr (`SPRINT`, `8,2 m/s`)** | BlendTree `loco` ancla `6,4 m/s`: clip Meshy `anim_sprint_fluido` (`0,567 s`) a `rate = 1.28×` + `tpCarry` (`'sprint'`) | **Pataleo acelerado (~4,5 pasos/s), tirón de cadera al cruzar `5,6 → 6,4 m/s` y brazos desincronizados** (`GAIT_CYCLE_RUN = 4,1 m` fijo en `stepCarry` vs. `3,63 m` del clip). Con machete/granada, muñecas/antebrazos rotados axialmente en skins T-pose. | **Peor en 4 skins T-pose** (`soldier`, `paisa`, `guerrillero`, `scout`: `zTwist` `67°–112°` en brazos sin IK) y **tirón `Hips.z`** de `5,5 cm` en todos al entrar a sprint. |
| 7 | **Caminar agachado (`CROUCH_WALK`, `3,4 m/s`)** | Clip `.glb` `Cautious_Crouch_Walk_Forward_inplace` (`ancla 1,4 m/s`) + `footIK` + `tpCarry` | **Deslizamiento evidente de pies (*foot sliding*):** a `3,4 m/s` necesita `2,43×`, pero `clampRate` lo frena en `1,6×` (`1,16 m/s` de patinaje sobre el piso). | Igual en los 20 skins. |
| 8 | **Deslizarse (`SLIDE`, `12,6 → 4,2 m/s`)** | Clip `.glb` `slide_light` (`LoopOnce`, `rate 1,25`) + `tpCarry` (`'slide'`) | Si el deslizamiento cuesta abajo (`SLIDE_FEEL_CONFIG.maxDownhillSpeed = 16,5 m/s`) dura más de `1,2 s`, queda clavado en el último frame; el torso gira en `+Y` mundial con `lookWeight`. | Igual en los 20 skins. |
| 9 | **Plancha en carrera (`MOVE_MODE.DIVE`, *dolphin dive*)** | Reutiliza `prone_crawl` / `prone_idle` (`soldierClips.js#L246`) | **Clip incorrecto en el aire:** el jugador **gatea en pleno vuelo** antes de tocar tierra en lugar de estirarse en plancha aérea. | Falla igual en los 20 skins. |
| 10 | **Salto — Despegue y suspensión (`JUMP`)** | Clip Meshy `anim_salto_inicio_aire_caida` recortado a `[0.45, 1.10]` (`0,65 s`, `LoopOnce`) + `tpCarry` (`'jump'`) | **Sin anticipación ni brazos libres:** `tpCarry` fuerza `arms: 1` (fusil rígido en el pecho) y el recorte corta la fase de aterrizaje. | Igual en los 20 skins. |
| 11 | **Caída libre desde altura / Salto largo (`FALL`, sin paracaídas)** | Mismo nodo `jump` (`anim_salto_inicio_aire_caida` `[0.45, 1.10]`, `clampWhenFinished = true`) | **Congelado en estatua aérea + cero amortiguación al aterrizar** (`Fallo 6`: tras `0,54 s` queda fijo en el frame `1,10 s` y al tocar suelo pasa directo a `loco` sin flexión de rodillas `1.10–1.867 s`). | Falla igual en los 20 skins. |
| 12 | **Caída libre de avión (`SKYDIVING`) y Paracaídas (`PARACHUTING`)** | Reset a `bindPose` (`#L2967`) + pose procedural `aerodynamicFall.js` + IK de manos a bandas | El reset parte de `bindPose` crudo (T-pose en 4 skins, A-pose en 16 skins), dejando ligeras diferencias angulares en tobillos/espalda entre familias de rig. | Diferencia menor de pies/columna en `scout`, `operadora` y `guerrillero`. |
| 13 | **Nado en superficie / contra corriente (`SWIM` / `SWIM_FAST`)** | Clip Meshy `anim_nado_superficie_corriente` (`4,5 s`) + inmersión/cabeceo `tpSwim.js` (`-0,75 m`) | **Columna retorcida al mirar a los lados/arriba** (`Fallo 2`: `lookWeight = 1` aplica guiñada sobre `+Y` del mundo estando horizontal) y antebrazos con `zTwist` en los 4 skins T-pose. | **Peor giro de muñeca/antebrazo en los 4 skins T-pose** (`soldier`, `paisa`, `guerrillero`, `scout`). |
| 14 | **Flotación en el agua (`SWIM_IDLE`, *treading water*)** | Clip Meshy `anim_nado_flotacion_sitio` (`3,0 s`) + meceo vertical `tpSwim.js` (`-1,18 m`) | Funciona fluido al estar vertical; el arma se oculta correctamente (`weaponMount.visible = false`). | Igual en los 20 skins (leve `zTwist` de manos en los 4 T-pose). |
| 15 | **Salir del agua trepando orilla/baranda (`swim.climbing()`)** | Transición grafo + IK procedural de ambas manos en el borde (`tpSwim.js` `applyClimb`) | Funcional: `weaponMount` oculto y `tpCarry` devuelve `'stowed'` (`arms: 0`). | Igual en los 20 skins. |
| 16 | **Saltar baranda o muro bajo (`VAULT`, `≤ 1,38 m`, `0,50 s`)** | Clip Meshy `anim_saltar_muro_reja` `[0.10, 1.00]` (`rate = 1,80×`) + descuento `VAULT_CLIP_CLEAR` (`1,3 m`) | **Brazos rotos con cualquier arma equipada** (`Fallo 1`: `tpCarry` devuelve `'jump'` con `arms: 1`, clavando las manos al fusil en vez de apoyarlas en la baranda; el arma no se guarda). | **Falla en los 20 skins** siempre que lleven arma equipada. |
| 17 | **Trepar reja alta (`≤ 2,25 m`) o contenedor (`≤ 2,75 m`) (`VAULT_CLIMB`, `1,15 s`)** | Reutiliza el mismo `anim_saltar_muro_reja` (`rate = 0,78×`) con `tpVault.js` apagado | **Levitación vertical irreal + manos pegadas al fusil** (`Fallos 1 y 4`: hace un salto de valla de cintura a cámara lenta flotando `2,75 m` hacia arriba sin estirar brazos al borde superior). | **Falla en los 20 skins.** |
| 18 | **Saltar sobre capó de carro (`VAULT_HOOD`, `≤ 1,30 m`, `0,62 s`)** | Clip Meshy `anim_saltar_sobre_carro` `[0.20, 1.00]` (`rate = 1,29×`) + `VAULT_CLIP_CLEAR` (`1,15 m`) | **Brazos clavados al fusil durante el *speed vault*** (`Fallo 1`: las manos no se apoyan en el capó porque `tpCarry` fuerza `'jump'` con `arms: 1`). | **Falla en los 20 skins** con arma equipada. |
| 19 | **Saltar por ventana cerrada (`VAULT_WINDOW`, `0,50 s`)** | Clip Meshy `anim_saltar_ventana_cerrada` `[0.20, 1.30]` (`rate = 2,20×`) | **Inactivo en todos los mapas + brazos pisados por `tpCarry`** (`Fallos 1 y 6`: ningún edificio genera colisionadores con `tag: 'sill'`, y si se activara, `tpCarry` impediría cubrirse el rostro con los brazos). | Inactivo en los 20 skins. |
| 20 | **Abrir puerta normal (tecla `E`, detenido o caminando)** | Sub-clip `anim_abrir_puerta_normal_upper` (`playOneShot`, `0,9 s`, `weight 1.6`) | **Brazo se queda a `61,5 %` del recorrido y golpea la puerta con el fusil en la mano** (`Fallo 6`: promedio de pesos `1.6 / 2.6` contra `loco`, `weaponMount` sigue visible en `RightHand` y `tpInteract` izquierdo quedó bloqueado por `return`). | Igual en los 20 skins. |
| 21 | **Abrir puerta de golpe en sprint (patada/hombro)** | **Ninguna en juego** (`anim_abrir_puerta_golpe_sprint` cargado pero sin usar) | **Funcionalidad y disparo de animación ausentes:** al esprintar contra una puerta cerrada el jugador choca contra el collider; si pulsa `E` a `> 4,2 m/s`, `DOOR_OPEN_UPPER_CLIP` mueve el brazo con el fusil sin patada ni embestida. | No conectado en ningún skin. |
| 22 | **Cubrirse bajo (`COVER_MODE.LOW`, tecla de cobertura)** | Sin asomarse: clip Meshy `anim_cubrirse_bajo` + `35 %` `coverPose.js`. Asomándose (`OVER`/`SIDE`): vuelve a `crouch` + `coverPose.js` | Sin asomarse, **`tpCarry` (`'crouch'`, `arms: 1`) pisa los brazos del clip Meshy**. Al asomarse (`peek !== 0`), corta de `coverLow` a `crouch` congelado con desplazamiento procedural de tronco. | Igual en los 20 skins. |
| 23 | **Cubrirse alto en pared y asomarse (`COVER_MODE.WALL` + `PEEK.SIDE`)** | **Solo procedural mínima** (`Idle` + `coverPose.js`: `0,08 rad` de inclinación); **`anim_cubrirse_alto_asomarse` desconectado** | **Casi invisible en tercera persona** (`Fallo 6`: `anim_cubrirse_alto_asomarse` nunca se añadió a `SOLDIER_CLIPS` ni `soldierAnimGraph.js`; el personaje parece parado normal junto al muro). | Desconectado en los 20 skins. |
| 24 | **Apuntar (`ADS` / guardia `ready`)** | Pose extraída `tpl.aimPose` (frame 0 de `Rifle_Aim_Turn_Right`) + IK de 2 huesos (`tpCarry.js` + `tpSupport.js`) | Bien resuelto en armas largas y cortas gracias a `calibrateHandMount` y `tpSupportOf` por cuerpo. | Funciona bien en los 20 skins (`La Garra` usa `rigidFist` + guantes de 5 dedos `attachFingerHands`). |
| 25 | **Disparar (armas de fuego, cuerpo a cuerpo y lanzables)** | Armas de fuego: fogonazo + subida a `'aim'` (`fireHold`), **sin retroceso óseo en 3P** (salvo M2/mortero emplazados). Machete/granada/mina: `playOneShot` (`machete_slash/chop`, `throw_overhand`, `place_mine`) | **Armas de fuego en 3P no tienen *recoil kick* en hombros/muñeca** (el arma queda estática al disparar ráfagas vistas por otros jugadores). En machete/granada, `weight 1.6` se promedia `61,5 %` con `loco` cuando se ataca corriendo. | Igual en los 20 skins. |
| 26 | **Recargar (fusiles, escopeta, revólver, RPG-7, Javelin)** | Coreografía procedural IK de mano izquierda (`fpArmsClips` / `sampleReloadMotion` / `sampleRocketReload` / `sampleTubeReload`) + inclinación de `weaponMount` | Buena lectura visual sincronizada con `reloadPlan`; el clip `kneel_reload` (`6,9 s` en `soldier_weapons.anim.glb`) no se usa, pero el IK actual funciona en movimiento y agachado. | Funciona en los 20 skins (`La Garra` no dobla huesos nativos de mano pero sí la malla de guantes `gloves`). |
| 27 | **Cambio de arma (`setWeapon`)** | Procedural `carryDrawLift` (`CARRY_DRAW_S`, bajada y subida de muñeca) + recolocación instantánea de `tpHolster` | Fluido en brazos; `tpHolster` conmuta visibilidad al instante y en los 4 skins con `Hips.z` alto las armas enfundadas quedan desplazadas del torso. | Desfase de funda en `novia`, `montana`, `guerrillero` y `maga`. |
| 28 | **Armas emplazadas (`DEPLOYED`: Mortero, Tatuco, M2 `.50`) y Reanimar (`REVIVING`)** | Clip `.glb` `kneel_down` (`LoopOnce`, retenido al final) + IK procedural (`applyDeployHands` / `applyReviveHands`) | Sólido y bien integrado con el terreno. | Igual en los 20 skins. |
| 29 | **Conducir / Pasajero de vehículos (Carros, Motos, Bici, Torreta Humvee)** | Entrada/salida: corte directo de estado (sin clip de abrir puerta del carro en avatar). Dentro: `Idle` + `applySeatedPose` + `applyDriveHands` / `applyGunnerHands` (IK a volante/manubrio/M2) | **Sin transición animada del personaje al abrir la puerta y sentarse** (pasa por fundido de `sitBlend` e IK). Una vez sentado, manos en volante/manubrio, pies en piso de cabina y torso inclinado en motos funcionan bien; en `animStride > 1` (`> 28 m`) se saltan las 3 pasadas de alcance del tronco (`#L1925`). | Funciona en los 20 skins (`La Garra` respaldada con `rigidFist`). |
| 30 | **Tripulación de helicóptero / avión (`createCrewSoldier`) y jugadores en avión** | Tripulación NPC: frame 0 de `Idle` sin mixer por frame + `applySeatedPose` / `applyGunnerPose`. Jugadores en bodega: `SEATED` → `WALK_CABIN` → `RAMP_JUMP` | Muy eficiente (`0` mixers activos en NPCs, 1 draw call por tripulante) y postura correcta en asiento y afuste lateral. | Tripulación NPC usa siempre `soldier.glb` (`_template`); jugadores usan sus 20 skins. |
| 31 | **Atracciones del Malecón (Luna del Río y Carrusel Veneciano)** | Noria: caminata guiada de entrada (`WALK`) → de pie o sentado (`ESPACIO` → `MOVE_MODE.SEATED` con `TROOP_SEAT`). Carrusel: `GROUND` heredando rotación de plataforma | Al pulsar `ESPACIO` dentro de la cabina de la Luna del Río, usa `TROOP_SEAT` genérico sin `seatGeom` específico de la banca de la cabina. | Igual en los 20 skins. |

---

## 3. Inventario Completo de Clips `.glb` y Compatibilidad de Rig (Bone Mapping)

### 3.1 Inventario de paquetes de animación `.glb` (Tercera Persona)

| Archivo `.glb` | Tamaño | Huesos / Pose | `AnimationClip` exactos (duración y canales) | Estado de uso actual |
|---|---:|---|---|---|
| `client/assets/models/characters/soldier.glb` | `695 KB` | `30` huesos (T-pose, `Hips.y = 99,55`) | `Idle` (`4,00 s`, 72 ch), `walking_2_inplace` (`1,17 s`, 72 ch), `run_fast_3_inplace` (`0,73 s`, 72 ch), `Cautious_Crouch_Walk_Forward_inplace` (`1,13 s`, 72 ch), `Jump_Run_inplace` (`2,03 s`, 72 ch), `Swim_Idle` (`3,00 s`, 72 ch), `Dead` (`2,97 s`, 72 ch) | `Idle`, `walking_2`, `run_fast_3`, `Crouch` y `Dead` activos; `Jump_Run` y `Swim_Idle` quedan solo de fallback si falla `soldier_parkour.anim.glb`. |
| `client/assets/models/characters/soldier_moves.anim.glb` | `177 KB` | `26` nodos (T-pose, sin dedos) | `slide_light` (`1,50 s`, 72 ch), `Boxing_Guard_Prep_Straight_Punch` (`3,97 s`, 72 ch), `Kung_Fu_Punch` (`7,30 s`, 72 ch), `Boxing_Guard_Right_Straight_Kick` (`1,37 s`, 72 ch) | **Solo se usa `slide_light`.** Los otros 3 clips (`12,6 s` de boxeo/kung-fu) están cargados en memoria y retargeteados ×20 cuerpos **sin usarse nunca**. |
| `client/assets/models/characters/soldier_combat.anim.glb` | `148 KB` | `26` nodos (T-pose, sin dedos) | `Left_Jab_from_Guard` (`1,73 s`, 72 ch), `Right_Jab_from_Guard` (`2,00 s`, 72 ch), `Simple_Kick` (`2,33 s`, 72 ch), `Rifle_Aim_Turn_Right` (`1,80 s`, 72 ch), `Rifle_Charge_inplace` (`0,50 s`, 72 ch) | `Rifle_Aim_Turn_Right` activo (mirada idle + `aimPose`); `Left/Right_Jab` solo fallback si falla `soldier_weapons`; **`Simple_Kick` y `Rifle_Charge_inplace` no se usan** (y se clonan ×20 cuerpos). |
| `client/assets/models/characters/soldier_weapons.anim.glb` | `269 KB` | `26` nodos (T-pose, 44 ch) | `machete_slash` (`1,53 s`), `machete_chop` (`1,50 s`), `throw_overhand` (`2,00 s`), `place_mine` (`3,30 s`), `kneel_down` (`1,60 s`), `kneel_reload` (`6,90 s`), `carry_heavy` (`0,97 s`), `prone_idle` (`0,50 s`), `prone_crawl` (`1,00 s`) | 7 activos; **`kneel_reload` (`6,90 s`) y `carry_heavy` (`0,97 s`) están registrados en `SOLDIER_CLIPS` pero nunca se reproducen**. |
| `client/assets/models/characters/soldier_ual.anim.glb` | `36 KB` | `23` nodos (pose UAL, `Hips.y = 0,92 m`, 23 ch) | `ual_hit_chest` (`0,33 s`), `ual_hit_head` (`0,43 s`), `ual_swim_fwd` (`1,33 s`) + derivados en memoria `ual_hit_chest_torso_add` y `ual_hit_head_torso_add` | Reacciones aditivas de impacto activas; `ual_swim_fwd` queda de fallback tras `anim_nado_superficie_corriente`. |
| `client/assets/models/characters/soldier_parkour.anim.glb` *(+ 10 fuentes sueltas en `client/assets/models/animations/*.glb`)* | `237 KB` | `25` nodos (**A-pose Meshy**, `Hips.y = 100,37`, 25 ch: `Hips.pos` + 24 `.quat`, sin dedos) | `anim_sprint_fluido` (`0,567 s`), `anim_salto_inicio_aire_caida` (`1,867 s` → recortado a `0,65 s`), `anim_nado_superficie_corriente` (`4,50 s`), `anim_nado_flotacion_sitio` (`3,00 s`), `anim_saltar_muro_reja` (`1,167 s` → `0,90 s`), `anim_saltar_sobre_carro` (`1,167 s` → `0,80 s`), `anim_abrir_puerta_normal` (`2,00 s` → `1,20 s` + derivado `anim_abrir_puerta_normal_upper`), `anim_abrir_puerta_golpe_sprint` (`1,30 s`), `anim_saltar_ventana_cerrada` (`1,70 s` → `1,10 s`), `anim_cubrirse_bajo` (`3,60 s`), `anim_cubrirse_alto_asomarse` (`3,467 s`) | 8 conectados (con los conflictos descritos en §1.2); **`anim_abrir_puerta_golpe_sprint` y `anim_cubrirse_alto_asomarse` sin conectar**; **`anim_saltar_ventana_cerrada` sin `tag: 'sill'` en mapas**. *(Los 10 `.glb` de `models/animations/` son las fuentes de `tools/build_parkour_anims.mjs` y no se descargan en cliente).* |
| `client/assets/models/characters/emotes.anim.glb` | `307 KB` | `25` nodos (A-pose Meshy) | `emote_salsa` (`7,90 s`, 25 ch), `emote_vallenato` (`7,90 s`, 25 ch), `emote_caballito` (`10,10 s`, 23 ch), `emote_fumar` (`9,97 s`, 25 ch), `emote_raya` (`5,90 s`, 25 ch) | Los 5 bailes activos con peso `EMOTE_WEIGHT = 30` y bloqueo limpio de capas vía `emoteLayers.js`. |

> **Otros `.glb` con animaciones detectados en `client/assets/models/`:**
> - **Viewmodels de Primera Persona (`client/assets/models/fp/*.glb`, rig independiente de brazos FP):** `assault_rifle.glb` (6 clips), `fists.glb` (7), `fists_combate.glb` (7), `pistol.glb` (6), `revolver.glb` (8), `rifle.glb` (2), `shotgun.glb` (9), `smg.glb` (6), `sniper.glb` (6).
> - **Clips embebidos residuales de 1 frame (`0,033 s`)** dentro de `soldier_selva.glb`, `soldier_oficial.glb` y `soldier_montana.glb` (`Armature|clip0|baselayer`): se ignoran al cargar variantes, no interfieren, pero ocupan espacio.
> - **Archivo huérfano pesado:** `client/assets/models/characters/bollo_yuca.glb` (**`40,2 MB`**, con clips Mixamo `Running` y `Walking` de 48 canales). No está referenciado en `characterModels.js` (el juego usa `character_bollo.glb` de `455 KB`).

---

### 3.2 Jerarquía de huesos y matriz de compatibilidad en los 20 personajes jugables

- **Jerarquía base (`24` huesos corporales presentes al 100 % en los 20 skins):**
  - `Armature` (`scale = [0.01, 0.01, 0.01]`) → `Hips`
    - **Columna y cabeza (`6`):** `Spine02` → `Spine01` → `Spine` → `neck` *(minúscula)* → `Head` *(+ nodos hoja no-skin `headfront`, `head_end` en varios modelos)*.
    - **Brazos (`4 × 2 = 8`):** `LeftShoulder` → `LeftArm` → `LeftForeArm` → `LeftHand` (ídem `Right*`).
    - **Piernas (`4 × 2 = 8`):** `LeftUpLeg` → `LeftLeg` → `LeftFoot` → `LeftToeBase` (ídem `Right*`).
  - **Dedos (`3 × 2 = 6` huesos adicionales en 19 de los 20 skins):** `LeftHandFingers1` → `LeftHandFingers2`, `LeftHandThumb1` (ídem `Right*`).

| ID Selector | Archivo `.glb` | Tamaño | Huesos Skin | Pose de Enlace (Bind) | `Hips` Rest `[X, Y, Z]` (cm) | Incompatibilidades / Observaciones de Retargeting |
|---|---|---:|---:|---|---|---|
| `base` | `soldier.glb` | `695 KB` | `30` | **T-pose** | `[-1.2, 99.6, -5.5]` | Rig de referencia de `baseRest`. Con clips A-pose (`parkour`/`emotes`) presenta `zTwist` (`43°–112°`) en brazos libres sin IK y tirón `Hips.z` de `-5.5 → 0 cm`. |
| `selva` | `soldier_selva.glb` | `370 KB` | `30` | **A-pose** (`~60°` brazos) | `[0.0, 97.2, +1.0]` | Compatible con A-pose Meshy; salto `Hips.z` de `6.5 cm` entre clips base (`-5.5`) y reposo (`+1.0`). Clip residual `clip0` embebido. |
| `oficial` | `soldier_oficial.glb` | `365 KB` | `30` | **A-pose** (`~60°` brazos) | `[-0.4, 95.3, -0.6]` | Compatible; salto `Hips.z` moderado (`4.9 cm`). Clip residual `clip0` embebido. |
| `montana` | `soldier_montana.glb` | `363 KB` | `30` | **A-pose** (`~67°` brazos) | `[-0.4, 98.3, +10.8]` | **`Hips.z = +10.8 cm` alto:** corre `16.3 cm` retrasado en clips base (`-5.5 cm`), desalineando fundas `holsterFit` y dando salto de `5.5 cm` al entrar en sprint/vault. |
| `paisa` | `character_paisa.glb` | `308 KB` | `30` | **T-pose** | `[+2.1, 99.6, -2.1]` | Familia T-pose Unity: `zTwist` (`43°–112°`) en antebrazos/manos durante clips A-pose sin arma y `Hips.x = +2.1 cm` desplazado lateralmente. |
| `guerrillero` | `character_guerrillero.glb` | `193 KB` | `30` | **T-pose** (`Spine/neck 17°`) | `[-0.1, 99.6, +8.1]` | **`Hips.z = +8.1 cm`** (`13.6 cm` de desfase con clips base) + `zTwist` en brazos A-pose + `17°` de inclinación base en `neck`/`Shoulder`. |
| `Abelardo` | `character_alan.glb` | `300 KB` | `30` | **A-pose** | `[-0.4, 96.2, -2.8]` | Muy limpio (`0°` `zTwist` en parkour, `Hips.z` cercano al base). |
| `Petro` | `character_daniel.glb` | `322 KB` | `30` | **A-pose** | `[-0.4, 96.5, -0.4]` | Limpio (`0°` `zTwist` en parkour). |
| `Uribe` | `character_luis.glb` | `268 KB` | `30` | **A-pose** (`~74°` brazos) | `[-0.4, 94.8, -1.2]` | Limpio (`0°` `zTwist` en parkour). |
| `garra` | `character_garra.glb` | `312 KB` | **`24`** | **A-pose baja** (`~89°` brazos) | `[-0.4, 100.3, -2.9]` | **Faltan los 6 huesos de dedos (`*HandFingers1/2`, `*HandThumb1`).** Mitigado en armas/vehículos con `rigidFist` (`#L489`) y guantes superpuestos (`attachFingerHands`), pero tiene `35°` de `zTwist` en antebrazos en clips libres. |
| `bollo` | `character_bollo.glb` | `455 KB` | `30` | **A-pose** | `[-0.4, 96.8, +1.5]` | Leve giro axial en `RightHand` (`35°`) cuando el brazo va suelto. |
| `neblina` | `character_neblina.glb` | `591 KB` | `30` | **A-pose** | `[-0.4, 97.7, -0.7]` | Limpio (`0°` `zTwist` en parkour). |
| `cunado` | `character_cunado.glb` | `348 KB` | `30` | **A-pose** | `[-0.4, 96.1, -2.7]` | Limpio (`0°` `zTwist` en parkour). |
| `maga` | `character_maga.glb` | `502 KB` | `30` | **A-pose** (`Hips.y = 91.4`) | `[-0.7, 91.4, +5.1]` | Sombrero de copa reduce `scale` global del cuerpo (para que altura total sea `1.80 m`) y `Hips.z = +5.1 cm` desplaza pelvis `10.6 cm` atrás en clips base + `30.6°` roll en `RightFoot`. |
| `drifter` | `character_drifter.glb` | `612 KB` | `30` | **A-pose** | `[0.0, 95.8, +2.8]` | Limpio (`0°` `zTwist` en parkour); salto `Hips.z` de `8.3 cm` con clips base. |
| `pibe` | `character_pibe.glb` | `630 KB` | `30` | **A-pose** | `[+0.4, 93.5, +3.2]` | Melena voluminosa ajusta `scale`; salto `Hips.z` de `8.7 cm` con clips base. |
| `scout` | `character_scout.glb` | `570 KB` | `30` | **T-pose** (`LeftFoot 19°`) | `[-0.7, 98.0, -2.6]` | Familia T-pose: `zTwist` (`50°–100°`) en brazos durante clips A-pose sin IK y `19°` de diferencia local en `LeftFoot`. |
| `ejecutiva` | `character_ejecutiva.glb` | `560 KB` | `30` | **A-pose cerrada** (`96°` brazo D) | `[-0.4, 98.5, -2.0]` | Asimetría leve en `RightArm` (`96.3°` vs `76.4°` izq.) que deja `37°` de `zTwist` en `RightForeArm` y `26.8°` en `RightFoot`. |
| `novia` | `character_novia.glb` | `580 KB` | `30` | **A-pose** | `[-0.7, 95.5, +11.9]` | **Mayor desfase de `Hips.z` (`+11.9 cm`):** el vestido/cola desplazó el centroide; en clips base (`-5.5 cm`) el esqueleto se corre **`17.4 cm` hacia atrás**, desajustando fundas y pies (`36°–40°` `zTwist` en `Foot`). |
| `operadora` | `character_operadora.glb` | `662 KB` | `30` | **Semi A-pose** (`39°–48°`) | `[0.0, 94.4, +0.5]` | Giro intermedio de muñeca (`25°–42°`) en brazos sin IK y `13°` en `LeftFoot`. |

---

## 4. Recomendación de Implementación (`≥ 30 FPS`) y Plan de Acción Priorizado

### 4.1 Separación limpia de responsabilidades: Clip Meshy vs. Procedural/IK vs. Qué desactivar

1. **Qué debe ser 100 % `AnimationClip` de Meshy / `.glb` (con retargeting corregido):**
   - **Cuerpo completo sin interferencia de IK de armas (`arms = 0`, arma temporalmente enfundada o en mano derecha sin IK):**
     - `anim_saltar_muro_reja` (`MOVE_MODE.VAULT`, obstáculos `≤ 1,38 m`).
     - `anim_saltar_sobre_carro` (`MOVE_MODE.VAULT_HOOD`).
     - `anim_saltar_ventana_cerrada` (`MOVE_MODE.VAULT_WINDOW`, una vez emitidos los colliders `tag: 'sill'` en los marcos de ventana).
     - `anim_nado_superficie_corriente` (`swimFwd`) y `anim_nado_flotacion_sitio` (`swim`).
     - `anim_abrir_puerta_golpe_sprint` (acción nueva al chocar esprintando o pulsar `E` en sprint `> 6,0 m/s` frente a puerta cerrada).
   - **Tren inferior / postura base combinable con guardia de arma superior:**
     - BlendTree `loco` re-escalado a las velocidades reales (`0`, `2.2` o `3.8`, `5.5`, `8.2 m/s`), `Cautious_Crouch_Walk_Forward_inplace`, `slide_light`, `prone_idle`, `prone_crawl`.
     - `anim_salto_inicio_aire_caida` dividido en **3 sub-tramos ligeros** sobre el mismo buffer (sin descargar otro `.glb`): despegue (`0.35–0.85 s`), bucle/pose aérea (`0.85–1.10 s` para `FALL`) y **aterrizaje amortiguado (`1.10–1.65 s`, `0,22 s` al tocar suelo tras caídas `vy < -5 m/s`)**.
     - `anim_cubrirse_bajo` (`COVER_MODE.LOW`) y **`anim_cubrirse_alto_asomarse`** (`COVER_MODE.WALL`, con variante espejada en memoria para `coverSide < 0` sin duplicar red).
   - **Máscara de tren superior (*upper-body layer*):**
     - `anim_abrir_puerta_normal_upper`, pero **ocultando temporalmente el arma o pasándola a la mano izquierda / funda** (o usando la mano izquierda libre cuando lleva fusil en la derecha, para no abanicar un RPG-7 a través de la puerta) y con peso dominante real (`weight = 8..12`) sobre los huesos superiores.

2. **Qué conviene mantener o implementar con Animación Procedural / IK ligero (0 memoria extra, ~15–50 µs/soldado):**
   - **Apuntado vertical/horizontal del torso (`lookWeight`):** mantenerlo en `STAND`, `WALK`, `CROUCH` y `COVER` (al asomarse), pero **multiplicado por `(1 - horizontalPoseBlend)`** para que valga **`0`** en `prone`, `dive`, `swimFwd` y `vault*` (en `prone`/`swimFwd`, inclinar únicamente `neck`/`Head` en el eje local lateral del hueso `Head`, nunca en `+Y` del mundo).
   - **IK de 2 huesos (`solveTwoBoneIK`) para armas (`tpCarry` + `tpSupport`), curación (`tpHeal`), reanimación (`applyReviveHands`), armas emplazadas (`applyDeployHands`) y conducción (`applyDriveHands` / `applyGunnerHands`):** ya está optimizado sin asignaciones por frame (`0 GC`) y adapta cualquier arma a las proporciones de los 20 personajes mejor que clips fijos por arma.
   - **Trepada alta (`MOVE_MODE.VAULT_CLIMB`, `1,4–2,75 m` en rejas altas y contenedores del Carguero):** reactivar `tpVault.js` (`KEYS[MOVE_MODE.VAULT_CLIMB]`) específicamente cuando `moveMode === MOVE_MODE.VAULT_CLIMB` (en vez de apagarlo globalmente con `hasVaultClips`), o combinar piernas del clip con el IK de `applyVaultHands` agarrando `obstacleTopY`, para que las manos realmente se apoyen en el borde de `2,25–2,75 m`.
   - **Retroceso visual en tercera persona (*3P weapon recoil kick*):** añadir un pulso amortiguado de `3 líneas` en `_carryEuler` / `_target.z` dentro de `triggerFireEffect` (`-0.035 m` atrás y `+0.05 rad` de cabeceo con decaimiento exponencial, solo cuando `animStride <= 2`) para que los demás jugadores vean vibrar el arma al disparar sin crear acciones nuevas en el `AnimationMixer`.
   - **Gateo de abatido (`downedPose.js`) y plancha aérea (`MOVE_MODE.DIVE`):** corregir en `downedPose.js` los nombres reales del rig (`'neck'`, `'Spine02'`, `'Spine01'`, `'*HandFingers1'`) y añadir una pose procedural de plancha estirada para `MOVE_MODE.DIVE` mientras `vy` está en vuelo antes de entrar a `prone_idle`.
   - **`footIK.js`:** mantenerlo exactamente como está (solo con `animStride === 1` y cuando hay desnivel `> FOOT_IK_EPS_M`; en plano cuesta `0` IK).

3. **Qué conviene desactivar, bloquear o eliminar (ahorro directo de CPU/RAM para blindar ≥ 30 FPS):**
   - **Bloquear `tpCarry` durante `vault*` y `coverLow` sin asomarse:** hacer que `selectCarryPose` (`tpCarry.js#L248`) devuelva `'stowed'` (en `vault`, `vault_climb`, `vault_hood`, `vault_window`, ocultando `weaponMount` y mostrando el arma en `tpHolster` a la espalda durante esos `0,5–1,15 s`) y `'clip'` o guardia baja relajada en `coverLow`, respetando además `st.choice.aim === 0`.
   - **No clonar ni retargetear ×20 personajes los 7 clips muertos:** `Boxing_Guard_Prep_Straight_Punch`, `Kung_Fu_Punch`, `Boxing_Guard_Right_Straight_Kick`, `Simple_Kick`, `Rifle_Charge_inplace`, `kneel_reload` (`6,9 s`) y `carry_heavy`. Filtrarlos antes de `retargetClipsToBody` ahorra **`140` `AnimationClip` retargeteados y `~6.800` `KeyframeTrack` en RAM** al cargar variantes, acelerando `loadVariant` sin tocar FPS.
   - **Eliminar del repositorio (cuando se autorice limpieza de activos) `client/assets/models/characters/bollo_yuca.glb` (`40,2 MB` sin referencias).**
   - **Conservar intactos `animLod.js` (`animationStrideForDistance`: 1 / 2 / 4 / 8 frames y apagado de sombras a `> 30 m`) y `avatarMatrices.js`:** son la clave por la que 20+ soldados/bots mantienen **≥ 30 FPS** en GPU integrada.

---

### 4.2 Plan de Acción Priorizado (de mayor a menor impacto visual)

1. **Prioridad 1 (Impacto inmediato — Corrige parkour, cobertura baja y torsión de espalda en agua/suelo):**
   - En `tpCarry.js#L248`, separar `vault`, `vault_climb`, `vault_hood` y `vault_window` de `'jump'` para que devuelvan `'stowed'` (`arms: 0, left: 0`), y en `soldierAvatar.js#L2865` ocultar `weaponMount` (pasando el arma a la espalda vía `updateHolsters`) mientras `isVaultMoveMode(moveMode)` sea verdadero.
   - En `soldierAvatar.js#L1509`, apagar `lookWeight` sobre `Spine02/Spine01/Spine` cuando el personaje esté horizontal (`isProneMoveMode(st.moveMode)`, `st.moveMode === MOVE_MODE.DIVE`, `st.choice.node === SOLDIER_NODES.swimFwd`) o en `isVaultMoveMode(st.moveMode)`.
2. **Prioridad 2 (Corrige trepada de contenedores `2,75 m` / rejas `2,25 m` y abatidos en Resurgimiento):**
   - En `soldierAvatar.js#L1374`, reactivar `tpVault.js` cuando `st.moveMode === MOVE_MODE.VAULT_CLIMB` (`!hasVaultClips || st.moveMode === MOVE_MODE.VAULT_CLIMB`) para que al trepar contenedores y rejas altas estire ambos brazos al borde superior en vez de usar el salto bajo de `1,3 m`.
   - En `downedPose.js#L60-L72`, corregir `'Neck'` → `'neck'`, `'Spine'` → cadena `'Spine02' → 'Spine01' → 'Spine'` (sin volcar `Hips`) y `'*HandMiddle1'` → `'*HandFingers1'` (con fallback limpio para `La Garra`).
3. **Prioridad 3 (Corrige locomoción `5,5` / `8,2` / `3,4 m/s`, salto/aterrizaje y `MOVE_MODE.DIVE`):**
   - Re-anclar el BlendTree `loco` (`soldierClips.js` + `soldierAnimGraph.js`) para que caminar (`≤ 5,5 m/s`) se vea como marcha táctica firme (no `97,5 %` sprint), sincronizar `stepCarry` (`soldierAvatar.js#L1297`) con la longitud real de zancada del sprint, y subir el tope de `crouch` (`CROUCH_CLIP_SPEED` / `clampRate`) para eliminar el patinaje de pies a `3,4 m/s`.
   - Añadir el sub-clip de aterrizaje (`[1.10, 1.65]` de `anim_salto_inicio_aire_caida`) al tocar tierra desde `FALL` y una pose aérea de plancha para `MOVE_MODE.DIVE`.
4. **Prioridad 4 (Corrige compatibilidad de los 20 skins: `Hips.z` y roll axial T-pose ↔ A-pose):**
   - En `clipRetarget.js#L97-L101` y `parkourClips.js#L121-L128`, anclar `Hips.position.x` y `Hips.position.z` al `variantRest.hipsPos.x/z` propio de cada skin (escalando solo el `ΔY` vertical de la cadera). Esto elimina de raíz el tirón horizontal de `5,5 cm` al entrar a sprint y corrige el desfase de `11–17 cm` en `Novia`, `Montaña`, `Guerrillero` y `La Maga`.
   - En `clipRetarget.js#L55-L60`, calcular la rotación de alineación en espacio de mundo acumulado por cadena padre→hijo (incluyendo corrección de roll palmar en `ForeArm`/`Hand`) para eliminar el `zTwist` de `43°–118°` entre paquetes A-pose y los 4 skins T-pose, y partir de una pose simétrica unificada en `inFreefallOrChute` (`#L2964`).
5. **Prioridad 5 (Conectar clips pendientes de puertas, ventanas y cobertura alta + poda de memoria):**
   - Conectar `anim_cubrirse_alto_asomarse` (con espejo en memoria según `coverSide`) al grafo cuando `st.cover.mode === 2` (`COVER_MODE.WALL`).
   - En `playInteract('door')`, subir el peso de `DOOR_OPEN_UPPER_CLIP` o pasar la acción a mano izquierda cuando lleva arma larga (ocultando el arma si usa la derecha), y disparar `anim_abrir_puerta_golpe_sprint` al abrir puertas con `SPRINT` activo (`speed > 6,0 m/s`).
   - Emitir el tag `'sill'` en los alféizares transitables de las casas para habilitar `MOVE_MODE.VAULT_WINDOW` (`anim_saltar_ventana_cerrada`), añadir micro-retroceso 3P al disparar y filtrar los 7 clips sin uso antes de `retargetClipsToBody`.
