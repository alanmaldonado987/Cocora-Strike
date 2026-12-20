# Fase 1d-2c-1: datos y piezas del mapa unido del Malecón. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rust da los mismos bits que Node en los datos y en las piezas propias del mapa unido (`shared/map/maleconUnified.js` y `shared/map/skatepark.js`) que se pueden calcular sin armar el mapa:
- tramos y su colocación;
- zona de tormenta y límites;
- bosques y mallas de las urbanizaciones;
- choques de los extremos;
- skatepark;
- bodegas del Norte con su botín.

**Architecture:** La 1d-2c se parte en dos, como la 1d-2b:
- **1d-2c-1 (este plan):** horneado y funciones puras, cada una con sus vectores.
- **1d-2c-2:** el ensamblado de `generateUnifiedMaleconMap`. Comprende:
  - los sectores colocados, con sus colisionadores compartidos entre el índice del sector y el del mapa unido;
  - el monte del Sur;
  - árboles, destructibles, suelo y consultas;
  - el reloj;
  - el hash de `generateMap(seed, 'malecon_rio')` y su WASM.

Todo va en un módulo nuevo `rust/cocora-map/src/malecon/unido/`. La zona industrial del Sur (`sur/industria.rs`, `sur/zonas.rs`) se generaliza para que sirva también a las bodegas del Norte. `shared/` no cambia.

**Tech Stack:** Rust (`cocora-map`, `cocora_math::js`), Node (`tools/rust/*.mjs`), vectores en `rust/cocora-map/tests/data/`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): la fila 1d-2c de «División de la fase 1» y las secciones «Fase 1d-2a» a «Fase 1d-2b-2», que fijan el método (horneado, huella, vectores y mutación de control).

## Global Constraints

- **Igualdad bit a bit con Node.**
  - Solo `cocora_math::js` (`sin`, `cos`, `atan2`, `floor`, `ceil`, `round`, `min`, `max`, `abs`, `hypot(&[..])`, `to_int32`, `to_uint32`). Nunca `f64::sin`, `f64::round`, `f64::hypot` ni `f64::powf`. `f64::sqrt`, `+`, `-`, `*`, `/` y `%` sí son iguales.
  - Mismo orden de operaciones (con los paréntesis del JS) y mismo orden de llamadas al generador.
- `dcos`, `dsin` y `datan2` de `shared/detMath.js` son `js::cos`, `js::sin` y `js::atan2`.
- **Constantes.** Las exportadas de `maleconUnified.js` y de `skatepark.js` se hornean, y también `SKATEPARK_HEIGHTS` y `STORM_PHASES_LONG`; no se copian. Solo se copian las que no se exportan, con un comentario que nombre su origen:
  - `WRECK_CARS`;
  - las semillas de los `rnd` (`0x63686f71`) y la de cada urbanización, que sí se hornea dentro de `NORTH_URBAN` y `CENTRAL_URBAN`;
  - `minGap` (4.2) y el `span` de la malla (3.2).
- No se tocan `client/`, `server/` ni `shared/`.
- Identificadores de Rust en español, con `///` que nombra la función de JS que portan.
- No hacer commit ni push sin que el usuario lo pida: los pasos «Punto de control» se anotan en el ledger.
- En Bash de Windows: `export PATH="$HOME/.cargo/bin:$PATH"`. Los archivos largos se escriben con Write; las ediciones, con scripts de node.
- **Cierre.**
  - En `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`.
  - Además: `npm run lint`, los tres `--comprobar`, `npm run wasm`, `cocoraWasm`, los vectores regenerados sin cambios y `git status --short shared client server` vacío.

## Review Focus

- **`skateparkHeightAt` con entradas raras.**
  - Con NaN, `cell` lee `heights()[NaN]` (`undefined`, que no es `null`): la interpolación da NaN, no `null`. En Rust es `Some(NaN)`.
  - Con ±Infinity da `null`.
  - El respaldo recorre anillos `r = 0..3`, `dz` por fuera y `dx` por dentro, y se queda con el primero de menor `dd` (comparación estricta `<`).
  - Los vectores llevan NaN, ±Infinity, −0 y puntos en huecos y bordes de la rejilla.
- **Base64 de `SKATEPARK_HEIGHTS`.**
  - `decodeBase64` quita los `=` solo al final y salta los caracteres fuera del alfabeto.
  - Los `int16` van en little-endian; −32768 es «sin piso».
  - Prueba: las 6.305 celdas (97 × 65) decodificadas dan el mismo SHA que en Node.
- **Orden de las llamadas a `rnd`.**
  - En `roadblockLayout`, el carro común evalúa, en este orden:
    1. `cz` (antes del literal);
    2. `cx`;
    3. `yaw`;
    4. `roll`, solo si no va volcado.
  - El avión no gasta `rnd`, y sus dos carros solo el de `yaw`.
  - En `urbanEdgeLayout`, el `hole` de un bosquecito gasta 1 o 4 llamadas según `rnd() < 0.35`. En los árboles, `scale` gasta una más.
- **`segmentIndexAtCx` fuera de las ventanas y con NaN.** Con NaN, ninguna ventana contiene el punto y el último tramo devuelve `cx < a ? i − 1 : i` = 2. Entre ventanas y más allá de los extremos, el tramo más cercano. Los vectores llevan los bordes exactos de cada ventana, ±0,5, NaN y ±Infinity.
- **Claves opcionales de las piezas.** Solo el avión lleva `pitch` y `span`. `loot` de las bodegas del Norte se mira con `'loot' in w && w.loot === false`. Un poste de bodega lleva su `tag`. La huella se compara entera, así que una clave de más o de menos falla.

---

### Task 1: Hornear los datos del mapa unido

**Files:**
- Modify: `tools/rust/huellaMalecon.mjs` (`datosMalecon`, `huellaDatosMalecon`). Se agregan:
  - `unido`: las 10 constantes exportadas de `maleconUnified.js` que no son función;
  - `skatepark`: `SKATEPARK_DECK_Y` y `SKATEPARK_HEIGHTS`;
  - `config`: `STORM_PHASES_LONG`.
  
  Cada constante de `unido` y `skatepark` es una pieza `unido.<NOMBRE>` o `skatepark.<NOMBRE>`.
- Create: `rust/cocora-map/src/malecon/unido/mod.rs` y `unido/datos.rs`.
- Modify: `rust/cocora-map/src/malecon/mod.rs` (`pub mod unido;`).
- Modify: `rust/cocora-map/tests/malecon_paridad.rs` (`datos_de_malecon_iguales_que_node`: 43 → 55 piezas, más las comprobaciones de los tipos de abajo).
- Generated: `rust/cocora-map/datos/malecon.bin`, `rust/cocora-map/tests/data/datos_malecon.txt`.

**Interfaces:**
- Produces, en `unido/datos.rs`:
  - `constantes_unido() -> &'static ConstantesUnido` (OnceLock), con:
    - `tramos: [Tramo; 3]`;
    - `world_half: f64`, `city_limit_cz: f64`;
    - `norte: Urbanizacion`, `central: Urbanizacion`;
    - `vias: Vec<Via>`, `bloqueos: Vec<Bloqueo>`;
    - `skate_deck_y: f64`;
    - `skate: RejillaSkate`.
  - Métodos: `ConstantesUnido::crudo(nombre) -> &'static Valor` para `unido.*`, `skatepark.*` y `config.STORM_PHASES_LONG`.
  - `Tramo { key: String, map_id: String, shift: [f64; 2], window: [f64; 2], mirror: bool }`.
  - `Urbanizacion { from_cz, shift, fence_cz, gates: Vec<f64>, gate_half, road_gate: bool, span: [f64; 2], seed, clearing }`. `road_gate` es `false` si falta.
  - `Via { points: Vec<[f64; 2]>, width, y }`.
  - `Bloqueo { end: usize, cz, w, kind: String }`.
  - `RejillaSkate { x0, z0, step, nx: usize, nz: usize, alturas: Vec<i16> }`. `alturas` sale de decodificar `b64` igual que `decodeBase64` y leer `Int16Array` en little-endian.

- [ ] **Step 1: Prueba y verla fallar.**
  - Agregar a `datos_de_malecon_iguales_que_node`:
    - `assert_eq!(n, 55, …)`;
    - `assert_eq!(constantes_unido().tramos[2].key, "south")` y `assert!(constantes_unido().tramos[2].mirror)`;
    - `assert_eq!(constantes_unido().skate.alturas.len(), 97 * 65)`.
  - Run: `cargo test --locked -p cocora-map --test malecon_paridad datos`
  - Expected: no compila (`constantes_unido` no existe).
- [ ] **Step 2: Hornear.**
  - Run: `node tools/rust/hornearMalecon.mjs`
  - Expected: `datos_malecon.txt` con 55 piezas.
- [ ] **Step 3: Implementar `unido/datos.rs`** (lectura tipada como en `sur/datos.rs`, y `decodificar_base64(s: &str) -> Vec<u8>`).
- [ ] **Step 4: Ver pasar.**
  - Agregar una prueba `alturas_skatepark_iguales_que_node` en `tests/malecon_unido_piezas.rs`, que se crea aquí. Compara el SHA de las alturas decodificadas con la línea `skate.alturas <sha>` que escribe la Tarea 2.
  - Hasta la Tarea 2 basta con el `len`.
  - Run: `cargo test --locked -p cocora-map --test malecon_paridad`
  - Expected: 5 passed.
  - Mutación: cambiar el orden de los bytes del `i16` a big-endian. Debe fallar `alturas.len()` o la Tarea 2. Restaurar.
- [ ] **Step 5: Punto de control:** ledger `Task 1`.

---

### Task 2: Tramos, límites y zona de tormenta

**Files:**
- Create: `tools/rust/geometriaUnido.mjs`. Exporta `casosGeometriaUnido()` → `{ lineas, hojas }`, como `piezasSur.mjs`.
- Modify: `tools/rust/vectoresMalecon.mjs`. Escribe `tests/data/malecon_unido_geometria.txt` y, con `--detalle`, `trazas/malecon_unido_geometria.txt`.
- Create: `rust/cocora-map/src/malecon/unido/tramos.rs` y `unido/zona.rs`.
- Test: `rust/cocora-map/tests/malecon_unido_piezas.rs`, con `tramos_y_zona_iguales_que_node`.

**Interfaces:**
- Consumes: `constantes_unido()` (Tarea 1) y `corredor::{a_mundo, a_corredor}`. `c2w` de JS es `a_mundo`.
- Produces, en `unido/tramos.rs`:
  - `desplazamiento(t: &Tramo) -> (f64, f64)` (`segmentWorldOffset`);
  - `cx_global(t, cx) -> f64`;
  - `cx_local(t, cx) -> f64`;
  - `ventana_global(t) -> [f64; 2]`;
  - `matriz(t) -> [f64; 16]`;
  - `indice_tramo(cx) -> usize`;
  - `limites() -> Limites { cx0, cx1, cz_city }`;
  - `urbanizacion(clave: &str) -> Option<&'static Urbanizacion>`;
  - `edificio_del_norte(clave: &str, nombre: &str) -> bool` (`isNorthModelBuilding`; el regex distingue `i`).
- Produces, en `unido/zona.rs`:
  - `inicio_tormenta() -> InicioTormenta { x, z, radius }`;
  - `centro_tormenta(x, z, radius) -> (f64, f64)` (`clampStormCenter`);
  - `limitar_posicion(x, z, margen) -> (f64, f64)` (`limitPosition`; devuelve `(x, z)` sin tocar si ya estaba adentro).

- [ ] **Step 1: Vectores** en `geometriaUnido.mjs`, con `createRNG(20261232)`:
  - por tramo:
    - `desplazamiento`, `ventana` y `matriz`;
    - 200 `global` y 200 `local`, con 11 valores fijos (`0`, `−0`, los bordes de cada ventana ±0,5, NaN, ±Infinity) más 189 al azar en `[−900, 900]`;
  - 600 `indice <cx>` con los mismos fijos y cx al azar en `[−900, 900]`;
  - `limites`;
  - `modelo <clave> <nombre> = 0|1`, para cada destructible de los tres sectores con las tres claves, y nombres hechos a mano con mayúsculas;
  - `tormenta inicio = x z r`;
  - 500 `centro x z radius = x z`, con NaN e Infinity en el 5 %;
  - 500 `limite x z margen = x z`, con margen en `[0, 1.2, 5, 30]`.

  Las de tormenta llaman a los métodos de `generateUnifiedMaleconMap(7)`.
  - Run: `node tools/rust/vectoresMalecon.mjs --detalle && git status --short rust/cocora-map/tests/data`
  - Expected: aparece `malecon_unido_geometria.txt` y los demás vectores no cambian.
- [ ] **Step 2: Prueba y verla fallar.**
  - `tramos_y_zona_iguales_que_node` lee cada línea por su primera palabra, calcula en Rust y compara bits. NaN se escribe `nan`, como en `huellaMalecon.mjs`.
  - Exige el número de casos de cada tipo.
  - Run: `cargo test --locked -p cocora-map --test malecon_unido_piezas`
  - Expected: no compila.
- [ ] **Step 3: Implementar** `tramos.rs` y `zona.rs`.
- [ ] **Step 4: Ver pasar y mutar.**
  - Run: `cargo test --locked -p cocora-map --test malecon_unido_piezas`
  - Expected: PASS.
  - Mutación: en `indice_tramo`, `cx < a && i > 0` → `cx <= a && i > 0`. Debe fallar en una línea `indice` de borde. Restaurar.
- [ ] **Step 5: Punto de control:** ledger `Task 2`.

---

### Task 3: Bosques y mallas de las urbanizaciones, y choques de los extremos

**Files:**
- Create: `rust/cocora-map/src/malecon/unido/borde.rs`.
- Modify: `tools/rust/geometriaUnido.mjs`. Agrega `lista <nombre> <largo> <sha>` de:
  - `borde.north.trees`, `borde.north.fence`;
  - `borde.central.trees`, `borde.central.fence`;
  - `choques`.
- Test: `malecon_unido_piezas.rs` (`borde_y_choques_iguales_que_node`, con `primera_diferencia` sobre las trazas, como en `malecon_sur_piezas.rs`).

**Interfaces:**
- Consumes: `Urbanizacion` y `Bloqueo` (Tarea 1); `limites()` (Tarea 2).
- Produces:
  - `borde_urbano(u: &Urbanizacion) -> BordeUrbano { trees: Vec<ArbolBorde>, fence: Vec<TramoMalla> }`, con `ArbolBorde { x, z, scale, kind: f64 }` y `TramoMalla { x0, z0, x1, z1 }`;
  - `choques() -> Vec<PiezaChoque>`, con `PiezaChoque { model: &'static str, cx, cz, yaw, roll, pitch: Option<f64>, len, wid, top, span: Option<f64> }`.
  
  Los dos implementan `AHuella`. `pitch` y `span` solo van en la huella cuando son `Some`.
- Hoy los tamaños son:
  - Norte: 1.845 árboles y 103 tramos de malla;
  - Central: 1.211 árboles y 82 tramos;
  - 24 piezas de choque.

- [ ] **Step 1: Vectores y prueba que falla.**
  - Run: `node tools/rust/vectoresMalecon.mjs --detalle && cargo test --locked -p cocora-map --test malecon_unido_piezas`
  - Expected: no compila (`borde_urbano` no existe).
- [ ] **Step 2: Implementar** `borde.rs`, con el `rnd` LCG de JS (`s = to_uint32(s * 1664525 + 1013904223)`, `/ 4294967296`).
  - La rejilla de los árboles ya plantados es un `HashMap<(i64, i64), Vec<[f64; 2]>>`: en la clave de texto de JS, −0 y 0 son la misma.
  - `want = js::round((PI * r * r) / 34)`.
  - Los intentos siguen el `for (k = 0, tries = 0; k < want && tries < want * 12; tries++)` de JS.
- [ ] **Step 3: Ver pasar y mutar.**
  - Expected: PASS.
  - Mutación: en el carro común de `choques`, calcular `yaw` antes que `cx`. Debe fallar `choques` en la hoja de un `cx`. Restaurar.
- [ ] **Step 4: Punto de control:** ledger `Task 3`.

---

### Task 4: Skatepark y bodegas del Norte

**Files:**
- Create: `rust/cocora-map/src/malecon/unido/skatepark.rs`.
- Modify: `rust/cocora-map/src/malecon/sur/industria.rs`:
  - `colisiones_industria_con(perfil, i: &Valor) -> PiezasIndustria`, con la lógica de hoy sobre `i`. Sin `i.plant`, devuelve solo lo de las bodegas, como JS.
  - `colisiones_industria(perfil)` pasa a llamarla con `SOUTH_INDUSTRIAL`.
- Modify: `rust/cocora-map/src/malecon/sur/zonas.rs`: `botin_bodegas_de(perfil, bodegas: &Valor) -> Vec<[f64; 2]>` (`southIndustrialLoot(profile, warehouses)`, con `'loot' in w && w.loot === false`). `botin_bodegas(perfil)` sigue igual, o la llama.
- Modify: `tools/rust/geometriaUnido.mjs`. Agrega:
  - `skate.alturas <sha>` de las celdas decodificadas;
  - 3.000 `skate <lx> <lz> = <h|null>`, con 60 % en `[−26, 26] × [−18, 18]`, 20 % en los centros y bordes de celda y 20 % fuera, más los fijos NaN, ±Infinity y −0;
  - `lista skate.celdas`;
  - `lista bodegasNorte.posts|boxes|cylinders`, de `southIndustrialColliders(NORTH_FLAT_PROFILE, { warehouses: NORTH_WAREHOUSES, roads: [], yards: [], piles: [], containers: [] })`;
  - `lista bodegasNorte.botin`, de `southIndustrialLoot(NORTH_FLAT_PROFILE, NORTH_WAREHOUSES)`.
- Test: `malecon_unido_piezas.rs` (`skatepark_y_bodegas_iguales_que_node`, y completar `alturas_skatepark_iguales_que_node`). `malecon_sur_piezas` debe seguir pasando sin regenerar.

**Interfaces:**
- Consumes: `RejillaSkate` (Tarea 1); `PiezasIndustria`, `punto_rect` y `rect_de` del Sur.
- Produces:
  - `altura_skatepark(lx, lz) -> Option<f64>` (`skateparkHeightAt`: `None` es `null`; NaN da `Some(NaN)`);
  - `celdas_elevadas() -> Vec<CeldaSkate { lx, lz, top }>` (331 hoy);
  - `colisiones_industria_con`, `botin_bodegas_de`.

- [ ] **Step 1: Vectores y prueba que falla.**
  - Run: `node tools/rust/vectoresMalecon.mjs --detalle && cargo test --locked -p cocora-map --test malecon_unido_piezas`
  - Expected: no compila.
- [ ] **Step 2: Implementar.**
- [ ] **Step 3: Ver pasar y mutar.**
  - Run: `cargo test --locked -p cocora-map --test malecon_unido_piezas --test malecon_sur_piezas`
  - Expected: PASS en los dos.
  - Mutación: en el respaldo de `altura_skatepark`, `dd < best_d` → `dd <= best_d`. Debe fallar una línea `skate`. Restaurar.
- [ ] **Step 4: Punto de control:** ledger `Task 4`.

---

### Task 5: Documentación y cierre

**Files:**
- `docs/MIGRACION_RUST.md`:
  - la fila 1d-2c se parte en 1d-2c-1 (hecha) y 1d-2c-2 (el ensamblado, el hash y el WASM);
  - sección «Fase 1d-2c-1»;
  - estado del encabezado.
- `CAMBIOS.md`: sección 28.
- `rust/README.md` y la skill `cocora-rust-paridad`.
- `CLAUDE.md`: en la fila «Malecón en Rust», agregar `maleconUnified.js`, `skatepark.js` y `skateparkHeights.data.js`, y la fase.
- `.github/workflows/rust.yml`: que los `paths` vigilen también `shared/map/skatepark*.js`.

- [ ] **Step 1: Documentación.**
- [ ] **Step 2: Cierre.**
  - Todo lo de Global Constraints, con exit 0.
  - Expected: `cocoraWasm` sin cambios (8/8), porque esta parte no toca el WASM.
- [ ] **Step 3: Punto de control:** ledger `Task 5`.

## Lo que queda para la 1d-2c-2

El ensamblado de `generateUnifiedMaleconMap`:

- **Colocar los sectores:**
  - `resetMovingEnvelope`;
  - lo que queda fuera de la ventana se apaga y las piezas se marcan `dead`;
  - corrimiento de la urbanización (`moving.urban` en el `meta`);
  - `placeCollider`, `adopt` y `setPlacement`.

  JS usa los mismos objetos en el índice del sector y en el del mapa unido. Por eso el `getSafePromenadeRespawn` de un sector choca con colisionadores ya colocados en el mundo, desde las celdas de su propio índice.
- **Piezas nuevas en el mapa unido:** bordes, bodegas del Norte, límites, choques, piezas mudadas y skatepark, y el monte del Sur (que consulta el índice a medio armar).
- **Resto del mapa:**
  - `treeId` nuevos, destructibles, atracciones, lugares, botín y vehículos;
  - suelo, agua, superficie, orilla y corriente por tramo, y el hundido del skatepark;
  - rejillas y `maleconData.segments`;
  - el reloj de cada tramo.
- **Pruebas y WASM:** la huella y las consultas del mapa unido en `huellaMalecon.mjs`, el hash en 5 semillas y el WASM.
