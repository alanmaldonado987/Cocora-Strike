# Miras y postura en primera persona del arsenal nuevo · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apuntar con mira de hierro y con ópticas funciona bien en las 8 armas de fuego del arsenal nuevo, la AWM usa la
telescópica de fábrica y la postura sin apuntar queda baja y horizontal.

**Architecture:** Datos por arma en `client/js/player/ironSights.js` (`IRON_LINES` y `KITS`, ya consumidos por
`weaponAnchors.js` y `viewmodel.js`), medidos con un script sobre la geometría normalizada de cada GLB. La AWM se
reimporta sin su mira y monta `hunter_scope` como el francotirador clásico. La postura se ajusta con las constantes de
`viewmodel.js`.

**Tech Stack:** three.js 0.187, Node 24 (`node --test`), glTF-Transform, Playwright con el arnés `tools/fp_shots.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-05-miras-primera-persona-design.md`

## Global Constraints

- Ids de variante del arsenal: `glb:makarov`, `glb:revolver_357`, `glb:shotgun_870`, `glb:mp5`, `glb:m4a1`, `glb:ak47`,
  `glb:awm`, `glb:m249` (`shared/weaponVariants.js`).
- Espacio de medida: el arma tal como sale de `createCocoraModel` (origen en la empuñadura, cañón hacia +Z, metros).
- Cada línea de `IRON_LINES` cumple el test existente: `fz - rz > 0.1`, `|ry - fy| < 0.008`, `|x| < 0.01`.
- Nada se sube a GitHub; commits solo en la rama local `feat/armas-cc0`.

## Review Focus

- Óptica montada sobre un arma cuya mira de hierro queda por encima del riel (M4A1 con alza, M249 con asa): la óptica
  debe verse entera y centrada, la mira de hierro plegada u oculta.
- Cambio de arma con ADS a medias: la pose nueva se calcula con la línea del arma nueva (no la anterior).
- Silenciador montado (MP5, M4A1, AK-47): la boca del cañón medida sigue en la punta del modelo.
- Apariencia de un jugador remoto con un id viejo guardado en `localStorage` (`v2:fusil-akm`): vuelve al valor por
  defecto sin errores (ya lo cubre `sanitizeWeaponSkins`; se comprueba en la tarea 1).
- Pantallas anchas (21:9) y estrechas: la mira sigue en el centro (el ADS no depende del aspecto; se mira en las capturas).

---

### Task 1: Medir y fijar la línea de mira de hierro de las 8 armas

**Files:**
- Create: `tools/measure_iron_lines.mjs`
- Modify: `client/js/player/ironSights.js` (`IRON_LINES`)
- Test: `test/ironSights.test.js`

**Interfaces:**
- Produces: `IRON_LINES[id] = { rz, ry, fz, fy, x?, trim?, notch?, peep? }` para los 8 ids de arriba.

- [ ] **Step 1: Test que falla** — en `test/ironSights.test.js`, nuevo test
  `'miras de hierro: las 8 armas de fuego del arsenal tienen su línea medida'`: para cada slot de `FIREARM_SLOTS`, el id
  `WEAPON_VARIANTS[slot][0].id` existe en `IRON_LINES` salvo `glb:awm` (usa telescópica); y
  `sanitizeWeaponSkins({ rifle: 'v2:fusil-akm' }).rifle === DEFAULT_WEAPON_SKINS.rifle`.
- [ ] **Step 2:** `node --test test/ironSights.test.js` → FALLA (faltan las líneas).
- [ ] **Step 3: Script** `tools/measure_iron_lines.mjs <glb> <size> <grip> [--rear nodo] [--front nodo]`: normaliza
  como `normalizeTemplate` (yaw π, escala a `size`, origen en `grip` y a 0.45 de la altura) e imprime el perfil superior
  en pasos de 2 mm y, si se dan, la cima de los nodos de alza y punto de mira. Con él, fijar las 7 líneas (Makarov,
  .357, 870, MP5, M4A1 con `sight`, AK-47, M249 con `rear_ring`/`front_post`).
- [ ] **Step 4:** `node --test test/ironSights.test.js` → PASA; reactivar `test.skip('recorte: …')` cambiando
  `glb:akm` por la línea del AK-47 si lleva `trim`, o por la que lo lleve; si ninguna lo necesita, el test usa un `trim`
  propio vía `applyIronSights` con una línea de prueba y se deja de saltar.
- [ ] **Step 5: Capturas** `PORT=3000 node tools/fp_shots.mjs <carpeta> '<jobs ads por arma>'`: el punto de mira
  queda en el centro de la imagen (480, 270 en 960×540) dentro del alza. Ajustar y repetir.
- [ ] **Step 6: Commit** `feat(miras): línea de mira de hierro medida para el arsenal nuevo`.

### Task 2: AWM con telescópica de fábrica

**Files:**
- Modify: `client/assets/models/weapons/awm.glb` (reimportar con `tools/import_cc0_weapon.mjs … --drop <nodos de mira>`)
- Modify: `client/js/player/weaponVariants.js` (`mountHunterScope(m, railY?, z?)`; llamada en la rama `glb` para `sniper`)
- Test: `test/ironSights.test.js` o nuevo `test/awmScope.test.js`

**Interfaces:**
- Consumes: `SIGHTS.hunter_scope` (`shared/sights.js`), `createMountedOptic`.
- Produces: `mountHunterScope(model, railY = null, z = 0.12)`; con `railY === null` mide como hoy.

- [ ] **Step 1: Test que falla** `'AWM: el GLB no trae mira propia'`: leer `client/assets/models/weapons/awm.glb` con
  glTF-Transform y comprobar que ningún nodo contiene `scope` ni `glass`.
- [ ] **Step 2:** ejecutarlo → FALLA.
- [ ] **Step 3:** reimportar la AWM con `--drop aw_part_marksman_v2_part_scope,aw_part_marksman_v2_part_glass`;
  parametrizar `mountHunterScope` (la caché `_hunterRailY` pasa a ser solo del v1) y montarla en la AWM con la altura del
  lomo del cajón medida con el script de la tarea 1.
- [ ] **Step 4:** test → PASA; captura `sniper_ads` muestra el círculo negro con la retícula centrada y nada del
  modelo tapando.
- [ ] **Step 5: Commit** `feat(miras): AWM con telescópica de cazador de fábrica`.

### Task 3: Riel y ópticas por arma

**Files:**
- Modify: `client/js/player/ironSights.js` (`KITS` o `rail` por id)
- Test: `test/ironSights.test.js`

**Interfaces:**
- Consumes: `compatibleSights(slot)` (`shared/sights.js`): pistola, revólver y escopeta → `red_dot`, `reflex`; MP5 →
  hasta 2x; M4A1, AK-47, M249 → todas.
- Produces: `root.userData.rail = { top, z0, z1 }` para las 8 armas menos la AWM.

- [ ] **Step 1: Test que falla** `'riel: cada arma que acepta ópticas tiene riel medido'`: para los slots con
  `compatibleSights(slot).length > 0` (menos `sniper`), `applyIronSights` sobre un grupo vacío deja `userData.rail` con
  `z1 > z0`.
- [ ] **Step 2:** ejecutarlo → FALLA.
- [ ] **Step 3:** añadir el riel de cada arma (con `trim` o `fold` de la mira de hierro donde tape la óptica, como el
  kit de `glb:m4_carbine` viejo).
- [ ] **Step 4:** test → PASA; capturas ADS con `red_dot` (pistola, M4A1), `holo` (MP5) y `x3` (AK-47, M249): óptica
  entera y centrada.
- [ ] **Step 5: Commit** `feat(miras): riel y ópticas montadas en cada arma del arsenal`.

### Task 4: Postura sin apuntar y mano de apoyo

**Files:**
- Modify: `client/js/player/viewmodel.js` (`FP_HIP_LONG`, `FP_HIP_PISTOL`, inclinación del arma en cadera)
- Modify: `client/js/player/weaponAnchors.js` (`SUPPORT_AT` y corrección por id si hace falta)
- Test: `test/viewmodelPose.test.js` si la lógica es pura; si no, capturas.

- [ ] **Step 1:** capturas `*_hip` de las 8 armas antes del cambio (ya están en `Downloads/armas-cc0-analisis/fp_antes`).
- [ ] **Step 2:** bajar y nivelar la postura (cañón casi horizontal, abajo a la derecha) y corregir la mano de apoyo
  donde caiga en el cargador o en el tubo de gases.
- [ ] **Step 3:** capturas `*_hip` y `*_ads` de nuevo; comparar en una hoja antes/después.
- [ ] **Step 4:** `npm run lint`, `npm run typecheck`, `npm test` → solo fallan los 3 tests de mapa ya conocidos.
- [ ] **Step 5: Commit** `feat(primera-persona): postura baja y mano de apoyo por arma`.

### Task 5: Fogonazo y trazadora desde la boca real del arma (primera persona)

Añadida a pedido del usuario: el disparo debe verse salir del cañón real y la bala ir exactamente a la cruz, en cadera
y al apuntar, como en los shooters modernos.

**Files:**
- Modify: `client/js/player/weapons.js` (punto `_fxMuzzle` en primera persona, hoy un desfase fijo de cámara)
- Modify: `client/js/player/viewmodel.js` (método que da la boca del arma de primera persona en el mundo)
- Modify: `client/js/main.js` / `client/js/world/effects.js` solo si la trazadora local necesita otro origen
- Test: `test/viewmodelMuzzle.test.js` (función pura de proyección)

**Interfaces:**
- Produces: `projectViewmodelPoint(pointInVmCamera, vmCamera, worldCamera, depth, out)` (pura, en un módulo sin
  imports de navegador) y `getMuzzleWorld(out)` en el rig de primera persona.

- [ ] **Step 1: Test que falla** `'boca: un punto en el centro de la vista del viewmodel cae en el eje de la cámara del mundo'`
  y `'boca: un punto abajo a la derecha sigue abajo a la derecha tras proyectar'` (cámaras con FOV distintos).
- [ ] **Step 2:** ejecutarlo → FALLA.
- [ ] **Step 3:** implementar la proyección (NDC con la cámara del viewmodel, reproyección con la del mundo a la
  profundidad de la boca) y usarla para el fogonazo y el inicio de la trazadora local. El rayo del impacto sigue
  saliendo del ojo hacia la cruz (no cambia).
- [ ] **Step 4:** test → PASA; capturas de disparo en cadera y apuntando (pistola, AK-47, AWM): el fogonazo en la boca
  del cañón visible y la trazadora saliendo de ahí hacia la cruz.
- [ ] **Step 5: Commit** `feat(primera-persona): fogonazo y trazadora desde la boca real del arma`.
