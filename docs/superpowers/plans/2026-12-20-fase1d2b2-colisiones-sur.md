# Fase 1d-2b-2 · Colisionadores y piezas móviles de la Zona Sur — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `Sector::generar(IdSector::Sur, seed)` en `rust/cocora-map` da el mismo hash que `generateMaleconMap(seed, 'malecon_sur')` de Node en cinco semillas, con sus 20.811 colisionadores, las piezas móviles del parque y del levadizo, y las consultas del sector; y el WASM lo expone.

**Architecture:** La 1d-2b-1 dejó el trazado y el suelo del Sur en `rust/cocora-map/src/malecon/sur/` (`SueloSur`). Esta parte porta, en módulos nuevos de `sur/`, las funciones de `maleconSouthLayout.js` que arman piezas: paseo, Aleta, pórtico, zona industrial, plaza y ciudad. Porta también las piezas móviles de `maleconMovingColliders.js`. Cada una se compara por su lista entera con un archivo nuevo de vectores (`malecon_sur_piezas.txt`). Después `Sector` aprende la Zona Sur: agrega los colisionadores en el mismo orden que `generateMaleconMap` y le pide el suelo a un `SueloSur` interno. `consultasSector` agrega para el Sur la secuencia del levadizo, que es la que mueve el tablero y las barandas.

**Tech Stack:** Rust (crate `cocora-map`, `cocora_math::js`, `Mulberry32`), Node 22 (`tools/rust/*.mjs`), huella canónica de `huellaValle.mjs`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md) («Fase 1d-2a», «Fase 1d-2b-1») y la skill `.claude/skills/cocora-rust-paridad/SKILL.md`.

## Global Constraints

- Igualdad bit a bit con Node: solo `cocora_math::js` (`sin`, `cos`, `atan2`, `floor`, `ceil`, `round`, `min`, `max`, `abs`, `hypot(&[..])`, `to_fixed`, `to_int32`, `to_uint32`). Nunca `f64::sin`, `f64::round`, `f64::hypot` ni `f64::powf`. Se mantienen el mismo orden de operaciones, el de las llamadas a generadores y el de **inserción de colisionadores**.
- `dcos`, `dsin`, `datan2` y `dpow` de `shared/detMath.js` son `js::cos`, `js::sin`, `js::atan2` y `js::pow`.
- Las constantes exportadas ya están horneadas (`constantes_sur().crudo(..)`). Solo se copian las que no se exportan:
  - de `maleconMovingColliders.js`: `TAU`, `ROT` y `LEAF`;
  - las semillas de `lcg` de `maleconSouthLayout.js`;
  - de `maleconMap.js`: `TREE_FREE_RE`.
  Cada copia lleva un comentario que nombra su origen.
- No se tocan `client/`, `server/` ni `shared/`. `test/cocoraWasm.test.js` sí se toca (Tarea 5).
- Identificadores de Rust en español, con `///` que nombra la función de JS que portan.
- No hacer commit ni push sin que el usuario lo pida: los pasos «Punto de control» se anotan en el ledger.
- En Bash de Windows: `export PATH="$HOME/.cargo/bin:$PATH"`. Los archivos largos se escriben con Write; las ediciones, con scripts de node.
- Cierre en `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`. Además: `npm run lint`, los tres `--comprobar`, `npm run wasm`, `cocoraWasm`, los vectores regenerados sin cambios y `git status --short shared client server` vacío.

## Review Focus

- **Orden de inserción de colisionadores.** La huella de `colliders` sigue el orden de `allColliders`, y los ids de `treeId` dependen de él. Ese orden es: cajas del GLB filtradas, `addSouthPromenadeColliders` en su orden interno, árboles, y por último las piezas móviles. Un `for` en otro orden da el mismo conjunto y otro hash.
- **`lcg(seed)` de los muebles.** `s = (s * 1664525 + 1013904223) >>> 0` sobre un double: el producto llega a unos 7·10¹⁵, todavía exacto. `>>> 0` es `js::to_uint32`, y el resultado se divide por 4294967296.
- **Tablero levantado y barandas del levadizo:**
  - `update(t, angle)` mueve las hojas solo si `!(|angle − leafAngle| <= 1e-5)`, con `leafAngle` NaN al empezar;
  - `enabled = angle >= 0.02`;
  - las `basculeColliders` quedan con `enabled = basculePassable()` en cada `updateSouthClock`, también con el reloj hacia atrás.
  La secuencia `puente` de las consultas del Sur (Tarea 4) lo recorre todo.
- **Valores por defecto de JS en las piezas:** `p.minY ?? 0.08`, `Boolean(p.walkable)`, `p.tag || 'malecon_static'`, `scale || 1`, `Math.max(0.75, Math.min(1.55, scale))`, y que `Math.ceil`/`Math.floor` den −0 en los conteos de postes.
- **El Sur dentro de `Sector` no cambia Central ni Norte:**
  - `terreno`, `borde_rio`, `en_agua`, `superficie`, `corriente` y `respawn_seguro` pasan a `SueloSur` solo en el Sur;
  - `getSafePromenadeRespawn` del Sur usa `rCz + railCenter + 4` y `spanCx` 210.
  `malecon_paridad` debe seguir igual sin regenerar los vectores de Central y Norte.

---

### Task 1: Paseo, cerca, farolas, Aleta y pórtico

**Files:**
- Create: `rust/cocora-map/src/malecon/sur/paseo.rs`
- Create: `tools/rust/piezasSur.mjs` (`casosPiezasSur()`; lo llama `vectoresMalecon.mjs`)
- Modify: `tools/rust/vectoresMalecon.mjs` (escribe `tests/data/malecon_sur_piezas.txt` y, con `--detalle`, `trazas/malecon_sur_piezas.txt`)
- Test: `rust/cocora-map/tests/malecon_sur_paridad.rs` (`paseo_sur_igual_que_node`)

**Interfaces:**
- Produces (Node): `casosPiezasSur()` da una línea `lista <nombre> <n> <sha>` por cada lista de piezas, donde `sha = shaLineas(huella(lista, nombre))`. Con `--detalle` se escriben todas sus hojas. Los nombres de esta tarea son:
  - `spans`: `southPromenadeSpans()` y `southPromenadeSpans(-100, 300)`;
  - `curb`: `southLawnCurbPoints`;
  - `fence`: `southWestFenceSegments`;
  - `lamps`: `southWestLamps`;
  - `portal`: `basculePortalLegPosts`;
  - `aletaLegs`: `aletaLegPosts`;
  - `plaza.trees` y `plaza.benches`: de `aletaPlazaProps`;
  - `furniture.benches`, `furniture.trees`, `furniture.lotTrees`, `furniture.lamps` y `furniture.banners`: de `southPromenadeFurniture`.
- Produces (Rust), en `sur/paseo.rs`: una función por cada función de JS (`tramos_paseo`, `bordillo`, `cerca_oeste`, `farolas_oeste`, `patas_portico`, `patas_aleta`, `plaza_aleta`, `muebles_paseo`). Cada una devuelve structs con los campos de JS y un `fn valor(&self) -> Valor` con las mismas claves de JS, para la huella. También `lcg(seed) -> Lcg` con `next() -> f64`.

- [ ] **Step 1: Vectores.** Escribir `piezasSur.mjs` con las listas de arriba y conectarlo en `vectoresMalecon.mjs`.
  - Run: `node tools/rust/vectoresMalecon.mjs --detalle && git status --short rust/cocora-map/tests/data`
  - Expected: solo `malecon_sur_piezas.txt` nuevo; los demás vectores no cambian.
- [ ] **Step 2: Prueba y verla fallar.** `paseo_sur_igual_que_node` compara cada línea `lista` de esta tarea con `sha_seccion(&Valor::Arreglo(..), nombre)` y el conteo. Si falla y existe la traza, dice la primera hoja distinta (como `primera_diferencia`). Exige que estén todas las listas de la tarea.
  - Run: `cd rust && cargo test --locked -p cocora-map --test malecon_sur_paridad paseo`
  - Expected: FAIL, porque no compila `malecon::sur::paseo`.
- [ ] **Step 3: Implementar `paseo.rs`** con el orden de bucles de JS:
  - `lcg` con `js::to_uint32(s * 1664525.0 + 1013904223.0)`;
  - `yawAt` con `js::atan2`;
  - `blocked` con `cano_en`, `fin_paseo` y `cabinPath[0][0]`.
- [ ] **Step 4: Ver pasar y mutar.**
  - Run: `cd rust && cargo test --locked -p cocora-map --test malecon_sur_paridad`
  - Expected: 4 passed.
  - Mutación: en los árboles de `muebles_paseo`, cambiar `0.08` por `0.081` en la escala. Debe fallar en `furniture.trees`. Después restaurar.
- [ ] **Step 5: Punto de control:** ledger `Task 1`.

---

### Task 2: Zona industrial, plaza, ciudad y árboles ocultos

**Files:**
- Create: `rust/cocora-map/src/malecon/sur/industria.rs` (bodegas, estanterías, cargas y `southIndustrialColliders`)
- Create: `rust/cocora-map/src/malecon/sur/ciudad.rs` (`southPlazaColliders`, `southCoasterPath`, `southCityBlocked`, `southCityColliders` y `southContainerSlots`)
- Modify: `rust/cocora-map/src/malecon/sur/zonas.rs` (`arbol_oculto_sur`: `isSouthTreeHidden`)
- Modify: `tools/rust/piezasSur.mjs`
- Test: `malecon_sur_paridad.rs` (`industria_y_ciudad_sur_igual_que_node`)

**Interfaces:**
- Produces (Node), con el mismo generador al final de `casosPiezasSur()`:
  - nuevas listas `lista`:
    - de bodegas: `walls.<id>`, `racks.<id>` y `crates.<id>`, por cada bodega;
    - `industrial.posts`, `industrial.boxes` e `industrial.cylinders`;
    - `plazaCols.posts` y `plazaCols.boxes`;
    - `coaster.48` y `coaster.96` (`southCoasterPath` de `coasterMed` y `coasterSmall` del parque de `SOUTH_CITY`, con 48 y 96 puntos: `coaster.<med|small>.<n>`), `city.posts`, `city.cylinders` y `containerSlots`;
  - 1.500 líneas `arbol <palm|mangrove> <x> <z> = 0|1`, que llaman a `isSouthTreeHidden(kind, x, z, perfil)` con puntos al azar en el sector y sesgados a vías, bodegas, caños y la Aleta;
  - 600 líneas `ciudad <cx> <off> <margen> = 0|1`, de `southCityBlocked`.
- Produces (Rust): `industria::{paredes_bodega, estantes_bodega, cargas_bodega, colisiones_industria}`, `ciudad::{colisiones_plaza, ruta_montana, bloqueo_ciudad, colisiones_ciudad, puestos_contenedores}` y `zonas::arbol_oculto_sur(perfil, mangle: bool, x, z) -> bool`, con structs que llevan `valor()` como en la Tarea 1.

- [ ] **Step 1: Vectores.** Extender `piezasSur.mjs`.
  - Run: `node tools/rust/vectoresMalecon.mjs --detalle`
  - Expected: cambia solo `malecon_sur_piezas.txt`, y sus líneas de la Tarea 1 no cambian.
- [ ] **Step 2: Prueba y verla fallar.**
  - Run: `cargo test --locked -p cocora-map --test malecon_sur_paridad industria`
  - Expected: FAIL, porque no compilan `industria` ni `ciudad`.
- [ ] **Step 3: Implementar.** Los defaults de JS van tal cual: `?? 0.08`, `Boolean(..)` y `|| 'malecon_static'` se resuelven en el mismo sitio que en JS.
- [ ] **Step 4: Ver pasar y mutar.**
  - Run: `cargo test --locked -p cocora-map --test malecon_sur_paridad`
  - Expected: 5 passed.
  - Mutación: en `colisiones_ciudad`, el paso de los postes de un muro de 0.5 a 0.55. Debe fallar en `city.posts`. Después restaurar.
- [ ] **Step 5: Punto de control:** ledger `Task 2`.

---

### Task 3: Piezas móviles del Sur

**Files:**
- Modify: `rust/cocora-map/src/malecon/moviles.rs`:
  - lista `hojas` (tablero levantado) y `angulo_hoja`, NaN al crearse;
  - `agregar_cilindro_movil(..)` y `agregar_hoja(..)`;
  - `update(&mut self, idx, t, angulo)`, en lugar de `update(&self, idx, t)`. Central y Norte pasan `0.0`.
- Create: `rust/cocora-map/src/malecon/sur/parque.rs`: `southBumperCarPose`, `southSwingSeatPose`, `southShipAngle`, `addSouthParkMovers` y `addBasculeLeafMovers`. Copia `TAU`, `ROT` y `LEAF`.
- Modify: `tools/rust/piezasSur.mjs`
- Test: `malecon_sur_paridad.rs` (`moviles_sur_igual_que_node`)

**Interfaces:**
- Consumes: `Moviles` e `IndiceColisiones` de la 1d-2a, y `seccionMoviles` de `huellaMalecon.mjs`.
- Produces (Node):
  - líneas `choque <k> <t>`, `silla <i> <t>` y `barco <t>`, con 40 relojes cada una (fijos y al azar);
  - un índice suelto: `createMovingColliders(new SpatialCollisionIndex())`, con el parque y las hojas. Escribe `moviles <t> <ángulo> = <sha de seccionMoviles>` en una secuencia de `(t, ángulo)`. Esa secuencia repite el ángulo, lo cambia en menos de 1e-5, cruza 0.02 y usa NaN.
- Produces (Rust): `parque::{pose_carro_choque, pose_silla, angulo_barco, agregar_parque, agregar_hojas_levadizo}`.

- [ ] **Step 1: Vectores.** Extender `piezasSur.mjs`.
  - Expected: `malecon_geometria.txt` y los vectores de Central y Norte no cambian.
- [ ] **Step 2: Prueba y verla fallar.**
  - Expected: no compila `sur::parque`.
- [ ] **Step 3: Implementar.** La comparación de las hojas es `!(js::abs(angulo - self.angulo_hoja) <= 1e-5)`.
- [ ] **Step 4: Ver pasar y mutar.**
  - Run: `cargo test --locked -p cocora-map --test malecon_sur_paridad --test malecon_paridad`
  - Expected: 6 + 4 passed.
  - Mutación: `angle >= 0.02` cambia a `> 0.02`. Debe fallar en una línea `moviles`. Después restaurar.
- [ ] **Step 5: Punto de control:** ledger `Task 3`.

---

### Task 4: La Zona Sur dentro de `Sector`

**Files:**
- Modify: `rust/cocora-map/src/malecon/mod.rs`: `IdSector::Sur` (`map_id` `malecon_sur`, `clave` `south`; `desde("malecon_sur")`).
- Modify: `rust/cocora-map/src/malecon/sector.rs`:
  - en el Sur, `generar` sigue `generateMaleconMap`. Primero, las cajas del GLB filtradas: cerca, farola, Aleta, caño, `southCanalInland`, `southIndustrialBlocked` y el patio viejo. Siguen `addSouthPromenadeColliders`, en el orden de `maleconMap.js:830-956`, guardando aparte las `basculeColliders`. Después los árboles con `arbol_oculto_sur` y la regla `TREE_FREE_RE` (salvo `warehouse`), sin destructibles, y al final las piezas móviles: primero el parque, luego las hojas y `update(0, 0)`;
  - `sur: Option<SueloSur>`; el suelo y el botín salen de ahí;
  - `mover_reloj` hace lo de `updateSouthClock`.
- Modify: `rust/cocora-map/src/malecon/sur/suelo.rs`: lo que `Sector` necesita, como `pub(crate)` (contexto mutable, `mover_reloj`, secciones sueltas).
- Modify: `tools/rust/huellaMalecon.mjs`:
  - `SECTORES` agrega `malecon_sur`;
  - en `consultasSector`, si `map.southContext`, después de las líneas `reloj` recorre `PASOS_PUENTE` con `commandBascule` y `updateSouthClock(t)`. Escribe `puente <t> <orden> = <hizo> <estado> <sha seccionMoviles> <sha de enabled>`, donde el último sha es `shaLineas([allColliders.map((c) => (c.enabled === false ? '0' : '1')).join('')])`. Al final vuelve el mando a `createBasculeControl()` y el reloj a 0.
- Modify: `tools/rust/vectoresMalecon.mjs`: escribe `malecon_sur_<semilla>.txt` (el bucle de `SECTORES` ya lo hace).
- Test: `malecon_paridad.rs` (`sur_igual_que_node` = `comparar(IdSector::Sur)`).

**Interfaces:**
- Consumes: las Tareas 1 a 3, y `SueloSur` de la 1d-2b-1.
- Produces: `Sector::generar(IdSector::Sur, seed)`, con `secciones()`, `consultas()` y `huella()` como los otros sectores. Su hash es el de `generateMaleconMap(seed, 'malecon_sur')`.

- [ ] **Step 1: Vectores.**
  - Run: `node tools/rust/vectoresMalecon.mjs --detalle && git status --short rust/cocora-map/tests/data`
  - Expected: aparecen los 5 `malecon_sur_<semilla>.txt` y no cambian los de Central y Norte, porque la secuencia `puente` solo corre con `southContext`.
- [ ] **Step 2: Prueba y verla fallar.**
  - Run: `cargo test --locked -p cocora-map --test malecon_paridad sur`
  - Expected: FAIL, porque no existe `IdSector::Sur`.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Ver pasar y mutar.**
  - Run: `cargo test --locked -p cocora-map --test malecon_paridad --test malecon_sur_paridad`
  - Expected: 5 + 6 passed.
  - Mutación: en `Sector::mover_reloj`, no apagar las `basculeColliders`. Debe fallar en una línea `puente`. Después restaurar.
- [ ] **Step 5: Punto de control:** ledger `Task 4`.

---

### Task 5: WASM, documentación y cierre

**Files:**
- Modify: `rust/cocora-wasm/src/lib.rs` (`malecon_sector_huella` con `malecon_sur`) y `test/cocoraWasm.test.js` (el Sur ya no da `"{}"`; en 202699 y 4294967295 da los mismos SHA que `generateMaleconMap`).
- Docs: `docs/MIGRACION_RUST.md`, `CAMBIOS.md`, `CLAUDE.md`, `rust/README.md` y la skill `cocora-rust-paridad`.

- [ ] **Step 1: Prueba de WASM y verla fallar.**
  - Run: `npm run wasm && node --test test/cocoraWasm.test.js`
  - Expected: FAIL en el caso del Sur.
- [ ] **Step 2: Implementar y ver pasar.**
  - Expected: `cocoraWasm` pasa todos sus casos.
- [ ] **Step 3: Medir.** Con una prueba temporal `--release` que después se borra: la mediana de 10 corridas de `Sector::generar(Sur, 202699)` frente a `generateMaleconMap(202699, 'malecon_sur')`.
- [ ] **Step 4: Documentación.**
  - `MIGRACION_RUST.md`: la fila 1d-2b-2 queda hecha, la sección «Fase 1d-2b-1» se actualiza con lo que hizo esta fase, y se corrige el estado del encabezado.
  - `CAMBIOS.md`: sección 27.
  - `CLAUDE.md`: solo si cambia una dependencia.
  - `rust/README.md` y la skill.
  - El comentario de `.github/workflows/rust.yml:59` deja de decir «Central y Norte».
- [ ] **Step 5: Cierre.** Todo lo de Global Constraints, con exit 0.
  - Expected: `cocoraWasm` pasa todo.
- [ ] **Step 6: Punto de control:** ledger `Task 5`.

## Lo que queda para la 1d-2c

El mapa unido (`maleconUnified.js`, `skatepark.js`): mover cada sector a su lugar (`setPlacement`, `resetMovingEnvelope`), las piezas mudadas a la plaza del Sur y `generateMap(seed, 'malecon_rio')`.
