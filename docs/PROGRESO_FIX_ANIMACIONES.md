# Progreso: corrección de animaciones y rigs de los 20 personajes

Guía técnica: [AUDITORIA_ANIMACIONES_PERSONAJES.md](AUDITORIA_ANIMACIONES_PERSONAJES.md).

**Hallazgo al empezar:** la auditoría es del 17-dic y el commit `4f40dcb` (18-dic, «animaciones de los personajes corregidas») ya aplicó casi todo lo que pide. Se verificó cada punto en el código; solo faltaba la cobertura baja.

- [x] 1. Brazos en parkour, cobertura baja y torsión de columna
  - Ya estaba: `vault*` → `'stowed'` (`tpCarry.js`), arma oculta con `handsBusy`, `spineLook` apaga la torsión en horizontal.
  - Hecho ahora: `coverLow` sin asomarse devuelve `'clip'` (`tpCarry.js`, entrada `ci.coverLow` en `soldierAvatar.js`).
- [x] 2. Trepada alta, abatidos y plancha
  - Ya estaba: `VAULT_CLIMB` con `tpVault.js` activo, `downedPose.js` con `neck`/`Spine02→01→Spine`/`HandFingers1` y alias, `DIVE` sin gateo (`prone_idle` fijo).
- [x] 3. Locomoción y salto/caída
  - Ya estaba: ancla de sprint 6,4 con `gaitStride` real, agachado hasta 2,6×, aterrizaje `anim_salto_aterrizaje` (`LANDING_SECONDS`).
  - No se cambió el ancla de caminar a 5,5/8,2: anclar el clip a esa velocidad lo haría patinar (el clip de correr cubre 5,6 m/s y el sprint 6,4 m/s con ritmo hasta 1,6×).
- [x] 4. Normalización de rigs y retargeting
  - Ya estaba: `Hips` X/Z anclados al reposo de cada cuerpo, alineación acumulada padre→hijo, `neutralPoseFor` para caída libre/paracaídas.
  - No hizo falta Blender ni script `bpy`.
- [x] 5. Clips pendientes, micro-retroceso y poda
  - Ya estaba: `coverWall` y su espejo, puerta con peso 10 y `doorKick` por encima de 6 m/s, `st.recoil`, `UNUSED_CLIPS` (7 clips).
- [x] 6. Pruebas y `npm run check`
  - Nueva `test/animPipeline.test.js` (vault* sin brazos, cobertura baja, abatido mueve `neck`, retarget conserva `Hips.z` en T y A).
  - `npm run check`: 1988/1989; la única falla fue `botsMalecon` (inestable bajo carga) y pasa 5/5 sola.
