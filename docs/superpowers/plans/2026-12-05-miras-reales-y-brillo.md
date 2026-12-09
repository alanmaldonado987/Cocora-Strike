# Miras reales y brillo del arma en mano · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Las ópticas y accesorios montados se ven como piezas reales y completas, y el arma en mano tiene brillo de metal
aceitado, madera con veta y colores más vivos, sin cambiar los modelos.

**Architecture:** Las miras de `client/js/player/opticModels.js` (hechas por código) se cambian por los GLB CC0 de
zees-games/fc-weapons (`assets/attachments/`) donde existen, conservando el contrato del módulo (origen en el eje
óptico, +Z al frente, `userData.below/rear/front`, vidrio con la retícula del juego). El arma de primera persona usa
material PBR (color, normal y metal/rugosidad a 1024) con un mapa de entorno; el resto del mundo sigue cel-shaded.

**Tech Stack:** three.js 0.187, glTF-Transform (`tools/import_cc0_weapon.mjs`), Node `--test`, arnés `tools/fp_shots.mjs`.

**Spec:** pedido del usuario (2026-12-05): "los rieles/miras no salen completas, salen mochas o con partes invisibles";
"más realismo, como aceite brillante, colores más fuertes, moderna, sin dañarla". Base: `docs/superpowers/specs/2026-12-05-miras-primera-persona-design.md`.

## Global Constraints

- Mapeo de miras: `red_dot` → `red_dot.glb`; `holo` → `holo.glb`; `x3` (y `x2_5`) → `prism_3x.glb`; `x4` → `scope_6x.glb`
  acortado o escalado si hace falta; `reflex`, `x1_5`, `x2`, `night`, `hunter_scope` siguen con su modelo por código.
  Silenciador → `suppressor.glb` (mismo contrato que `client/js/player/suppressorModel.js`).
- Las miras GLB se reimportan con `tools/import_cc0_weapon.mjs` a `client/assets/models/attachments/` y se tiñen de
  aluminio negro anodizado (la textura gris del pack se cambia).
- ADS centrado igual que hoy en las 8 armas con cada mira compatible (`shared/sights.js` `COMPATIBLE`).
- PBR solo en primera persona; armas en el suelo, de otros jugadores y en tercera persona siguen como hoy.
- Créditos en `client/assets/models/CREDITOS.md` (fc-weapons, CC0).
- Rama local `feat/armas-cc0`; no se sube nada.

## Review Focus

- Retícula del juego (punto, círculo, cruz) visible y centrada dentro del vidrio de la mira GLB al apuntar.
- Mira GLB en el botín del suelo y en la armería: misma pieza, sin flotar ni hundirse.
- Rendimiento: las miras GLB y los materiales PBR no añaden asignaciones por fotograma ni decenas de draw calls.

---

### Task 1: Miras y silenciador reales (GLB)

**Files:** `client/js/player/opticModels.js`, `client/js/player/suppressorModel.js`, `client/assets/models/attachments/*.glb`,
`client/assets/models/CREDITOS.md`, `test/opticModels.test.js` (o el test existente de miras).

- [ ] **Step 1: Test que falla** — para cada mira mapeada, `createOpticModel(SIGHTS[id])` devuelve un grupo con
  `userData.below > 0`, `rear > 0`, `front > 0` medidos del GLB, y un vidrio con retícula (`isReticle`) centrado en el eje
  (x≈0, y≈0) entre `-rear` y `front`. Si el módulo no se puede importar en Node por rutas del navegador, extraer la
  medida a una función pura y testear esa.
- [ ] **Step 2:** ejecutarlo → FALLA.
- [ ] **Step 3:** importar y teñir las miras; cargarlas una vez (como `cocoraAssets.js`) y usarlas en `createOpticModel`
  con respaldo al modelo por código si no cargaron. Silenciador GLB enroscado en la boca real.
- [ ] **Step 4:** test → PASA; capturas en cadera, de lado y apuntando: pistola+red_dot, M4A1+red_dot, M4A1+holo,
  AK-47+x3, M249+x4, MP5+holo, M4A1 con silenciador.
- [ ] **Step 5: Commit** `feat(miras): miras y silenciador modelados (CC0) en vez de las piezas por código`.

### Task 2: Brillo y color del arma en mano

**Files:** `tools/import_cc0_weapon.mjs` (opción para conservar normal y metal/rugosidad a 1024),
`client/assets/models/weapons/*.glb` (reimportar las 9 armas de fuego), `client/js/world/cocoraAssets.js` o
`client/js/player/viewmodel.js` (material PBR solo en primera persona + mapa de entorno compartido), test de lo que sea puro.

- [ ] **Step 1:** decidir y documentar en el informe el peso añadido por arma (meta ≤ 400 KB por GLB).
- [ ] **Step 2:** reimportar conservando normal y metal/rugosidad; en primera persona `MeshStandardMaterial` con
  `envMap` (PMREM de una escena de cielo sencilla, creado una vez), un poco más de saturación y contraste en el color.
- [ ] **Step 3:** capturas antes/después de las 8 armas en cadera; tercera persona y suelo sin cambios.
- [ ] **Step 4:** lint, typecheck y tests (solo fallan los 3 de mapa conocidos).
- [ ] **Step 5: Commit** `feat(primera-persona): metal aceitado y color vivo en el arma en mano`.
