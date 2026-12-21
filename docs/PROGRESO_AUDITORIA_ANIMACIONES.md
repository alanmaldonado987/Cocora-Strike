# Progreso: Auditoría de animaciones de personajes

Reglas: solo análisis (`MODO AUDITORÍA`). Solo se crean/editan `docs/PROGRESO_AUDITORIA_ANIMACIONES.md` y `docs/AUDITORIA_ANIMACIONES_PERSONAJES.md`.
Si se retoma en otra sesión: leer este archivo y continuar desde el primer `[ ]` pendiente sin repetir lo ya revisado.

- [x] 1. Auditoría de regresión (git log/diff, mixer, blending, conflictos procedural vs clips)
- [x] 2. Mapeo movimiento/estado vs animación asignada (tabla completa de estados y skins)
- [x] 3. Inventario de clips `.glb` y compatibilidad de rig (bone mapping en los 20 personajes)
- [x] 4. Recomendación (`≥ 30 FPS`) + informe final `docs/AUDITORIA_ANIMACIONES_PERSONAJES.md` — COMPLETADO

---

## Resumen de archivos revisados y hallazgos clave por paso

### Paso 1 — Auditoría de regresión (Completado)
- **Git & estado limpio de `player/`:** `git diff --ignore-cr-at-eol HEAD -- client/js/player shared/physics` = 0 cambios locales. La regresión visual proviene de la combinación de capas introducidas en los commits `a51b4ac` (15-dic, integración Gran Malecón + paquete Meshy `soldier_parkour.anim.glb` + nado + cobertura + vehículos), `715899a` (15-dic, merge de `downedPose.js` y abatidos) y `1983abd` (16-dic, trepada de contenedores hasta `2,75 m`).
- **Archivos auditados con líneas exactas:**
  - `client/js/player/soldierAvatar.js` (`L230-3416` completo)
  - `client/js/player/soldierClips.js` (`L1-294`)
  - `client/js/player/soldierAnimGraph.js` (`L1-201`)
  - `client/js/player/parkourClips.js` (`L1-145`)
  - `client/js/player/tpCarry.js` (`L1-338`)
  - `client/js/player/tpVault.js` (`L1-194`)
  - `client/js/player/tpSwim.js` (`L1-163`)
  - `client/js/player/coverPose.js` (`L1-154`)
  - `client/js/player/downedPose.js` (`L1-73`)
  - `client/js/player/tpInteract.js` (`L1-153`)
  - `client/js/player/clipRetarget.js` (`L1-106`)
  - `client/js/player/animLod.js` (`L1-90`)
  - `client/js/player/characterModels.js` (`L1-78`)
  - `shared/physics/vault.js` (`L1-301`) y `shared/config.js` (`L1-220`, `L720-920`)
  - `docs/ANIMACIONES_NADO.md` y `docs/ANIMACIONES_MOVIMIENTO_PARKOUR.md`
- **Hallazgos críticos confirmados:**
  1. **Conflicto directo procedural vs. clips Meshy en brazos (`tpCarry.js#L248` + `soldierAvatar.js#L1329-L1330, L1553-L1718`):** `pickSoldierClip` (`soldierClips.js#L238`) marca `aim = 0` en saltos de obstáculos (`vault`, `vault_climb`, `vault_hood`, `vault_window`), pero `soldierAvatar.js` ignora `st.choice.aim` y alimenta `st.aimBlend` con `carryTarget.arms`. Como `selectCarryPose` devuelve `'jump'` (`arms: 1, left: 1`) para todos los `vault*`, el IK de fusil pisa los 8 huesos de hombros/brazos/manos durante todo el parkour (las manos nunca tocan el muro, capó ni se cubren la cara en ventanas, y el arma no se guarda). Igual ocurre en `coverLow` (`anim_cubrirse_bajo`).
  2. **Torsión de columna en ejes del mundo sobre poses horizontales (`soldierAvatar.js#L1509-L1545`):** `lookWeight` queda en `1.0` durante `prone_idle`, `prone_crawl`, `dive`, `anim_nado_superficie_corriente` y `vault*`, rotando `Spine02/Spine01/Spine/neck/Head` alrededor de `_upVec` (eje Y vertical del mundo) cuando el cuerpo está horizontal boca abajo, retorciendo el torso lateralmente al mirar arriba/abajo o girar.
  3. **Nombres de huesos inexistentes en `downedPose.js` (`L60-L72`):** Busca `'Neck'` (en el rig es `'neck'` en minúscula) y `'LeftHandMiddle1'`/`'RightHandMiddle1'` (en el rig son `*HandFingers1/2` y `La Garra` no tiene dedos), dejando cuello/cabeza/manos sin orientar al gatear abatido, además de rotar `Hips` directamente hacia `Spine` saltándose `Spine02` y `Spine01`.
  4. **Puertas (`soldierAvatar.js#L2591-L2597` + `#L1303-L1315`):** `playInteract('door')` dispara `DOOR_OPEN_UPPER_CLIP` con peso `1.6` en el mixer (que se promedia `1.6 / (1.0 + 1.6) = 61,5 %` contra `loco`, dejando el brazo a medio camino) sin ocultar el arma pegada a `RightHand` (el fusil/M60 golpea la puerta como garrote). `anim_abrir_puerta_golpe_sprint` no está conectado a ninguna acción del juego.
  5. **Clips de parkour/cobertura incompletos o truncados:** `anim_cubrirse_alto_asomarse` nunca se registró en `SOLDIER_CLIPS` ni `soldierAnimGraph.js`; `anim_salto_inicio_aire_caida` se recortó a `[0.45, 1.10]` eliminando el aterrizaje (`1.10-1.867 s`) y quedando congelado en caídas largas (`FALL`); `MOVE_MODE.VAULT_CLIMB` (rejas `2,25 m` y contenedores `2,75 m` en `vault.js#L43-L58`) desactivó `tpVault.js` (`hasVaultClips = true`) y usa el clip corto de muro bajo (`1,3 m`), flotando verticalmente sin trepar; `MOVE_MODE.VAULT_WINDOW` nunca se activa porque ningún mapa emite colisionadores con `tag: 'sill'`; `MOVE_MODE.DIVE` (plancha aérea) reproduce `prone_crawl` / `prone_idle` en pleno vuelo.
  6. **Desajuste de velocidades y fase de locomoción (`soldierClips.js#L51-L56, L158` vs `shared/config.js#L762-L764`):** `walkSpeed = 5.5 m/s` cae casi al 100 % sobre el ancla de carrera (`RUN_CLIP_SPEED = 5.6`), borrando la caminata visual; en sprint (`8.2 m/s`), `anim_sprint_fluido` (`0.567 s` × `1.28x`) va a ~4,5 pasos/s mientras el bobbing de brazos `stepCarry` (`soldierAvatar.js#L1297`) sigue fijo en `GAIT_CYCLE_RUN = 4.1 m` (`5.6 m/s`), desincronizando brazos y piernas.

### Paso 2 — Mapeo movimiento/estado vs animación asignada (Completado)
- Mapeados los **31 estados y movimientos** del juego (reposo 3 posturas + abatido, locomoción 5 modos + plancha `dive`, aire/agua 6 estados, parkour/interacción 6 acciones, combate/táctico/vehículos/helicóptero/atracciones 11 estados) verificando fuente (`.glb`/Meshy vs. procedural vs. ninguna), fallo visual exacto y comportamiento en los 20 skins.

### Paso 3 — Inventario de clips `.glb` y compatibilidad de rig (Completado)
- Inventariados con script de Node + `GLTFLoader` + `MeshoptDecoder` todos los `.glb` con animaciones del proyecto:
  - **7 paquetes de tercera persona** en `client/assets/models/characters/` (`soldier.glb` [7 clips], `soldier_moves.anim.glb` [4], `soldier_combat.anim.glb` [5], `soldier_weapons.anim.glb` [9], `soldier_ual.anim.glb` [3], `soldier_parkour.anim.glb` [11 + 1 derivado `_upper`], `emotes.anim.glb` [5]) = **44 clips fuente + 3 derivados en memoria**, más 10 individuales en `client/assets/models/animations/*.glb`, 9 viewmodels FP en `client/assets/models/fp/*.glb` y 1 legado sin uso (`bollo_yuca.glb`, 40,2 MB).
  - **20 personajes jugables** comparados hueso por hueso:
    - 19 tienen **30 huesos** (`24` corporales + `6` de dedos `*HandFingers1/2`, `*HandThumb1`); **`character_garra.glb` (`La Garra`) solo tiene 24 huesos** (sin los 6 huesos de dedos).
    - **4 rigs están en T-pose** (`soldier.glb`, `character_paisa.glb`, `character_guerrillero.glb`, `character_scout.glb`) y **16 rigs Meshy están en A-pose** (`60°-96°` de diferencia en `LeftArm`/`RightArm` y `43°-118°` de giro axial `zTwist` en antebrazos/manos respecto a T-pose).
    - **Desfase de `Hips.position.z` entre rigs y paquetes:** `character_novia.glb` (`+11.9 cm`), `soldier_montana.glb` (`+10.8 cm`), `character_guerrillero.glb` (`+8.1 cm`) y `character_maga.glb` (`+5.1 cm`) frente a `soldier.glb` (`-5.5 cm`) y `parkourClips.js` (`0.0 cm`), provocando un salto horizontal de `5,5 cm` en la pelvis al cruzar entre `run_fast_3_inplace` y `anim_sprint_fluido` y desplazando hasta `17,4 cm` las fundas (`holsterFit`) medidas en reposo.
    - En caída libre/paracaídas (`soldierAvatar.js#L2964-L2972`), el reset a `bindPose` parte de T-pose en 4 personajes y de A-pose en 16 personajes.
