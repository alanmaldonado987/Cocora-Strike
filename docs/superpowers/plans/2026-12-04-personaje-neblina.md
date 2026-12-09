# Personaje «Neblina» Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Añadir «Neblina», personaje original estilo anime hecho con Meshy, al selector de equipamiento con todas las animaciones del soldado.

**Architecture:** Imagen de referencia (Meshy) → imagen a 3D con textura → rigging de Meshy (24 huesos, como el soldado) → `tools/build_meshy_character.mjs` → GLB en `client/assets/models/characters/`. El juego le adapta los clips del soldado (clipRetarget); solo hay que registrarla.

**Tech Stack:** Meshy CLI 0.4.0, three.js, gltf-transform, node:test.

**Spec:** `docs/superpowers/specs/2026-12-04-personaje-neblina-design.md`

## Global Constraints
- id `neblina`, etiqueta «Neblina», pista «Operadora anime, trenza menta», `bots: false`, icono 🌫️.
- Archivo: `client/assets/models/characters/character_neblina.glb`.
- Referencia en pose A, de frente, cuerpo entero, fondo liso; adulta, ropa de combate, pantalón (no falda).
- Original: no copiar personajes existentes.
- Mostrar a Dairo la imagen de referencia y el costo en créditos antes de generar el 3D.
- Entregar a C:\devs\Game\CocoraStrikeWeb sin comitear.

## Review Focus
1. Brazos o dedos pegados al torso/muslos tras el rigging → al correr o apuntar la malla se estira (revisar capturas en movimiento).
2. Trenza larga atada a la cadera o la espalda por el rigging → se deforma al agacharse.
3. Altura/escala: el juego normaliza la altura (SOLDIER_HEIGHT_M); revisar que el arma quede en la mano.
4. Peso del GLB: que quede del orden de los otros personajes (< ~3 MB).
5. Índice de variante: el orden de SOLDIER_VARIANT_FILES y CHARACTER_VARIANT_INDEX debe coincidir (si no, sale otro cuerpo).

---

### Task 0: Primera persona con el cuerpo del personaje
> Retirada en el merge del 2026-12-09: la sustituye `fpArmsOutfit.js` de origin/main. En la Task 3, registrar a Neblina también en `characterModels.js` y en `OUTFITS` (tools/build_fp_outfits.mjs).

**Files:** Modify `shared/loadout.js`, `client/js/player/soldierAvatar.js` (createFirstPersonArms), `client/js/player/viewmodel.js`, `client/js/player/controller.js` (spawnAvatar); Test `test/loadout.test.js`
**Interfaces:** Produces `isArmyUniform(character: string): boolean` (shared/loadout.js), `createFirstPersonArms({ template?, scale?, neckY?, neckZ? })` (+ `dispose()` en lo que devuelve), `FirstPersonWeaponRig.setCharacter(character: string, colorIdx: number)`.
- [ ] Test primero: `isArmyUniform('auto'|'base'|'selva'|'oficial'|'montana') === true`; `isArmyUniform('garra'|'bollo'|'paisa'|'Petro') === false`; id desconocido → false.
- [ ] Run `node --test test/loadout.test.js` → FAIL (no existe).
- [ ] Implementar `isArmyUniform`; `createFirstPersonArms` usa `opts.template ?? _template` (pose de apuntado y calibración de ESA plantilla); `dispose()` libera materiales y la malla de las manos.
- [ ] `setCharacter`: guarda personaje/color y reconstruye si `soldierTemplateFor(colorIdx, character)` es otra plantilla que la de los brazos actuales; también se comprueba en cada `update` (variante que carga tarde). Tinte solo si `isArmyUniform`.
- [ ] `spawnAvatar` llama `fpRig.setCharacter(character, colorIdx)` antes de `setShirtColor`.
- [ ] Run `node --test test/loadout.test.js` → PASS; lint.
- [ ] En el juego (práctica): capturas en primera persona con La garra, el Bollo y un soldado (arma en la mano, mangas propias).

### Task 1: Imagen de referencia
**Files:** salida en `meshy_output/personaje-neblina/` (no versionada).
- [ ] Generar con Meshy (texto a imagen) la referencia: anime, adulta ~25, pelo largo negro azulado en una trenza gruesa con puntas verde menta, ojos ámbar, bomber corta verde oliva con parche de palma, chaleco táctico ligero, cargo gris claro ajustado con rodilleras, botas negras, guantes sin dedos, auricular en una oreja; pose A, frontal, cuerpo entero, fondo gris liso.
- [ ] Mostrarla a Dairo con el costo estimado del 3D + rigging. **Parada:** esperar su visto bueno (o ajustes).

### Task 2: Modelo 3D con textura y rigging
**Files:** Create `client/assets/models/characters/character_neblina.glb`
- [ ] Imagen a 3D con textura (una sola tarea), luego rigging de Meshy; descargar `rigged.glb`.
- [ ] `node tools/build_meshy_character.mjs meshy_output/personaje-neblina/rigged.glb client/assets/models/characters/character_neblina.glb`
  Expected: termina sin error; GLB < ~3 MB.
- [ ] Añadir `character_neblina.glb` a `tools/add_finger_bones.mjs` y a FILES de `test/handRig.test.js`.
  Run: `node --test test/handRig.test.js` → Expected: PASS (dedos presentes, 24 huesos de base).

### Task 3: Registro en el selector
**Files:** Modify `shared/loadout.js`, `client/js/player/soldierAvatar.js`, `client/js/ui/loadoutPicker.js`; Test `test/loadout.test.js`
- [ ] Test primero en `test/loadout.test.js`:
  `assert.equal(sanitizeLoadout({ character: 'neblina' }).character, 'neblina');`
  `for (let i = 0; i < 200; i++) assert.notEqual(randomCharacter(() => i / 200), 'neblina');`
- [ ] Run `node --test test/loadout.test.js` → Expected: FAIL (neblina no existe).
- [ ] Añadir la opción en CHARACTER_OPTIONS; `'characters/character_neblina.glb'` al final de SOLDIER_VARIANT_FILES y `neblina: 10` en CHARACTER_VARIANT_INDEX; icono en CHARACTER_ICON.
- [ ] Run `node --test test/loadout.test.js` → Expected: PASS.

### Task 4: Verificación en el juego y entrega
- [ ] Capturas con `tools/fp_shots.mjs` / partida de práctica: selector, de pie, corriendo, agachada, apuntando, en paracaídas. Revisar la lista de Review Focus.
- [ ] `npm run lint`, `npm run typecheck`, suite completa en tandas → Expected: 0 errores, todo PASS.
- [ ] Informe a Dairo con capturas, créditos gastados y decisiones.
