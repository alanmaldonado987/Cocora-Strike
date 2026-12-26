# Fase 1b de la migración a Rust: terreno del Valle y cauce del río — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Crear el crate `cocora-map` con el terreno base del Valle del Cocora (`buildTerrain` de `shared/map/terrain.js`), sus consultas de suelo y el cauce del río (`getWaterChannelAt` y vecinas de `shared/math.js`, angostamientos de `shared/map/bridges.js`), idéntico bit a bit a Node, nativo y como WASM.

**Architecture:** `cocora-map` depende de `cocora-math` (ruido, `js::*`, `dsin`/`dcos` vía `js::sin`/`js::cos`). Los datos que el terreno lee de `shared/` (POIs, montañas, terrazas, cruces, angostamientos y constantes de `config.js`) los hornea una herramienta de Node a un archivo de Rust generado; el código se porta a mano, operación por operación. La paridad se prueba con vectores y hashes generados por Node, y además desde Node contra el WASM, que corre en el CI de Linux.

**Tech Stack:** Rust 1.100 (`x86_64-pc-windows-msvc`, `wasm32-unknown-unknown`), `cocora-math`, `sha2` (solo pruebas), `wasm-bindgen =0.2.130`; Node 24 con `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md) («Arquitectura objetivo», «Fase 1 · Núcleo de simulación», «Paridad y pruebas», «Fase 1a»). Continúa [2026-12-19-fase1a-riesgos-y-matematicas.md](2026-12-19-fase1a-riesgos-y-matematicas.md).

## Alcance

«Heightfield del Valle» se toma como la malla que deja `buildTerrain(seed)`: alturas (`Float32Array` de 321 × 321) y superficies (`Uint8Array`), ya con el suavizado de la ribera. La malla final del mapa la modifican después `buildings.js` (plaza de Salento, cráter, helipuerto), `eraStructures.js` y `destructibleHouses.js`, que también consumen el generador con semilla y los datos de modelos: eso no está en este plan.

**Hueco en la división de la fase 1:** la tabla del plan 1a no le asigna a ninguna subfase las estructuras y los props del Valle (`buildings.js`, `eraStructures.js`, `destructibleHouses.js`, `props.js`, unas 3.000 líneas con sus datos), y sin ellos no hay hash del mapa completo del Valle. Propuesta: la 1c pasa a ser «Valle: estructuras, props y horneado de `*.data.js` a binario», con salida en el hash del mapa completo del Valle, y el Malecón y los escenarios se corren a una 1d. La 1d y la 1e actuales pasan a ser 1e y 1f. Task 5 escribe esta división en `docs/MIGRACION_RUST.md` una vez aprobada.

Dentro del plan sí va `levelRectPlatform`, que está en `terrain.js` y que la 1c necesitará. Sus núcleos ya nivelados son estado del terreno.

## Global Constraints

- Paridad significa los mismos bits: `f64::to_bits()` para valores, y para la malla los bytes en little-endian de los `f32` y los `u8`, comparados con SHA-256.
- Los vectores y hashes los genera Node con el código real de `shared/` y se guardan en `rust/cocora-map/tests/data/*.txt`; nunca se copian a mano.
- Las alturas se guardan como `f32` igual que el `Float32Array` de JS: se calculan en `f64` y se convierten con `as f32` (redondeo al par más cercano, como `ToFloat32`). Al leerlas se vuelven `f64` con `f64::from`.
- Sin `f64::sin`, `f64::cos`, `f64::hypot`, `f64::powf` ni `f64::round`: se usa `cocora_math::js` (`js::sin` y `js::cos` son los de `shared/detMath.js`). Con `%` sobre `f64` no hay problema: es `fmod`, exacto como en JS.
- `Math.max` y `Math.min` se portan con `js::max` y `js::min` (semántica de `NaN` y `-0`), y `Math.hypot` con `js::hypot(&[..])`.
- Se respeta el orden de las operaciones de JS tal cual (Rust no reasocia ni contrae a FMA). Nada de reescribir `a * b + c` de otra forma «equivalente».
- `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked` y `cargo build --target wasm32-unknown-unknown -p cocora-map -p cocora-wasm` pasan en cada tarea.
- No cambia el juego: no se modifica ningún archivo de `client/`, `server/` ni `shared/`.
- Archivos generados con encabezado «no editar a mano» y el comando que los regenera, como los `*.data.js`.
- Comentarios, nombres y textos en español; archivos nuevos con LF. Commit solo cuando Dairo lo pida.

## Review Focus

- La malla guardada como `f32` entre pasadas: el suavizado lee vecinos ya redondeados a `f32`, y un error de conversión solo aparece en la ribera. Task 2, si el hash difiere, informa el primer vértice distinto con su perfil de agua (la malla antes del suavizado no se puede leer desde fuera de `shared/`: `heightGrid` es local del generador).
- Semillas en los extremos (`0`, `4294967295`, y `DEFAULT_MAP_SEED` 202699): `fbm2D` suma `seed + 503`, que pasa de 2^32. Task 2 genera hashes para esas tres semillas, para `7` y para `12345`.
- Consultas en el borde y fuera del mapa: `±320`, `±400`, vértices exactos de la malla y puntos sobre la diagonal `tx + tz == 1` de `getTerrainHeightAt`, que se fija en `GRID_SIZE - 0.001`. Task 2 los incluye en los vectores.
- Los límites de tramo del cauce: `wz` justo en `mouthStartZ` (194), `centerZ` (252), `endZ` (296), `endZ + 6`, y en el angostamiento de `z = 56` a ±5 y ±24 m. Task 1 los incluye.
- `levelRectPlatform` con plataformas que se solapan (manda la primera), `raiseOnly` con terreno más alto, plataformas junto al agua (`distFromEdge < 5.2` no se toca) y pegadas al borde del mapa. Task 3 lo prueba con secuencias que cubren cada caso.

---

### Task 1: Crate `cocora-map`, datos horneados y cauce del río

**Files:**
- Create: `rust/cocora-map/Cargo.toml`, `rust/cocora-map/src/lib.rs`, `rust/cocora-map/src/valle_datos.rs` (generado), `rust/cocora-map/src/rio.rs`, `tools/rust/hornearValle.mjs`, `tools/rust/vectoresValle.mjs`, `rust/cocora-map/tests/rio_paridad.rs`, `rust/cocora-map/tests/data/rio.txt`
- Modify: `rust/Cargo.toml` (miembro `cocora-map`), `rust/README.md` (crate y comandos)

**Interfaces:**
- Consumes: `cocora_math::{js, noise::smoothstep}`.
- Produces, en `cocora_map::valle_datos` (generado): `pub const` de `config.js` (`CELL_SIZE`, `GRID_SIZE: usize`, `WORLD_HALF`, `WATER_LEVEL`, `RIVER_CENTER_DEPTH`, `RIVER_FORD_DEPTH`), `pub struct Laguna { mouth_start_z, center_z, end_z, radius_x, radius_z, max_depth: f64 }` y `pub const LAGUNA: Laguna`, `pub mod superficie { pub const GRASS_VALLEY: u8 = 0; … SHIP_DECK: u8 = 12 }` con los 13 códigos de `SURFACE`, `pub struct Poi { x, z, radius: f64 }` y una `pub const` por POI (`SALENTO`, `FINCA_OCASO`, `FINCA_PALMA`, `LUMBER_CAMP`, `BODEGA_RIO`, `PUESTO_NORTE`, `PUESTO_SUR`, `CASERIO_ESTE`, `MOUNTAIN_RUINS`, `MIRADOR`), `pub struct Pico { x, z, radius, add_height: f64 }` y `MOUNTAIN_PEAKS: [Pico; N]`, `pub struct Terraza { x, z, r: f64 }` y `COFFEE_TERRACE_ZONES`, `BRIDGE_Z_COORDS: [f64; 2]`, `FORD_Z_COORDS: [f64; 2]`, `pub struct Angostamiento { z, half_width, reach: f64 }` y `RIVER_PINCHES: [Angostamiento; N]`.
- Produces, en `cocora_map::rio`:
  - `pub fn river_center_x(wz: f64) -> f64` (`getRiverCenterWorldX`)
  - `pub fn pinch_river_half_width(wz: f64, half_width: f64) -> f64`
  - `pub struct Canal { pub center_x, pub half_width, pub lagoon_factor: f64, pub active: bool }` y `pub fn water_channel_at(wz: f64) -> Canal`
  - `pub struct PerfilAgua { pub center_x, pub half_width, pub lagoon_factor: f64, pub active: bool, pub dist_center, pub dist_from_edge: f64 }` y `pub fn water_profile_at(wx: f64, wz: f64) -> PerfilAgua`

- [ ] **Step 1: Horneado.** `tools/rust/hornearValle.mjs` importa `shared/config.js`, `shared/map/pois.data.js` y `RIVER_PINCHES` de `shared/map/bridges.js`, y escribe `rust/cocora-map/src/valle_datos.rs`. Los números van como su representación más corta de JS, que Rust lee al mismo `f64`: los enteros con `.0`, `-0` como `-0.0` y los no finitos rechazados con error. Con `--comprobar` no escribe: termina con código 1 si el archivo del repositorio difiere de lo que generaría. Va en el CI.
- [ ] **Step 2: Vectores del río.** `tools/rust/vectoresValle.mjs rio` escribe `rio.txt` con líneas `canal <wz> <centerX> <halfWidth> <lagoonFactor> <active>` y `perfil <wx> <wz> <centerX> <halfWidth> <lagoonFactor> <active> <distCenter> <distFromEdge>`. Todo va en hexadecimal de 16 dígitos, y `active` como `0` o `1`. Entradas:
  - `wz` cada 0,25 m en `[-330, 330]`.
  - Los límites exactos 194, 252, 296, 302, más sus vecinos a ±1 ULP.
  - 56 ± 5, 56 ± 24 y 56 ± 24 ± 1 ULP.
  - 4.000 pares `(wx, wz)` con `createRNG(20261219)` en `[-330, 330]²`.
  - 500 pares a menos de 40 m del centro del cauce.
- [ ] **Step 3: Prueba que falla.** `rio_paridad.rs` tiene `cauce_igual_que_node`, que compara cada campo bit a bit e informa las primeras 5 diferencias por función. Correr `cargo test --locked -p cocora-map --test rio_paridad`. Expected: no compila (falta `rio`).
- [ ] **Step 4: Implementar `rio.rs`** siguiendo `shared/math.js` y `pinchRiverHalfWidth` de `bridges.js` operación por operación, con `js::sin`, `js::cos`, `js::sqrt`, `js::max`, `js::min` y `js::abs`.
- [ ] **Step 5:** Correr la prueba. Expected: PASS, 0 diferencias. Correr también `node tools/rust/hornearValle.mjs --comprobar`. Expected: código 0.

### Task 2: Terreno base `Terreno::generar` y consultas de suelo

**Files:**
- Create: `rust/cocora-map/src/terreno.rs`, `rust/cocora-map/tests/terreno_paridad.rs`, `rust/cocora-map/tests/data/terreno.txt`
- Modify: `rust/cocora-map/src/lib.rs`, `rust/cocora-map/Cargo.toml` (`[dev-dependencies] sha2 = "0.10"`), `tools/rust/vectoresValle.mjs` (modo `terreno`), `.gitignore` (`rust/cocora-map/tests/data/mallas/`)

**Interfaces:**
- Consumes: `rio::water_profile_at`, `valle_datos::*`, `cocora_math::{noise::{fbm_2d, value_noise_2d, smoothstep}, geom::dist_to_segment, grid::{world_to_grid_x, world_to_grid_z}, js}`.
- Produces, en `cocora_map::terreno`:
  - `pub const V: usize = GRID_SIZE + 1` (321)
  - `pub struct Terreno { pub heights: Vec<f32>, pub surfaces: Vec<u8>, nucleos: Vec<Nucleo> }`, con largo `V * V` en los dos vectores
  - `impl Terreno { pub fn generar(seed: f64) -> Terreno }`: `buildTerrain`, incluidos los 21 `trailSegments` armados desde los POIs y los cruces, y el suavizado laplaciano de la ribera
  - `pub fn altura(&self, wx: f64, wz: f64) -> f64` (`getTerrainHeightAt`)
  - `pub fn normal(&self, wx: f64, wz: f64) -> [f64; 3]` (`getTerrainNormalAt`)
  - `pub fn pendiente(&self, wx: f64, wz: f64) -> f64` (`getSlopeAt`)
  - `pub fn superficie(&self, wx: f64, wz: f64) -> u8` (`getSurfaceAt`)

- [ ] **Step 1: Vectores.** `vectoresValle.mjs terreno` escribe en `terreno.txt`:
  - Para las semillas `0, 7, 12345, 202699, 4294967295`, líneas `malla <seed> <sha256 alturas> <sha256 superficies>` de `buildTerrain(seed)`.
  - Para la semilla 202699, líneas `altura`, `normal`, `pendiente` y `superficie` con argumentos y resultados en hexadecimal. Entradas: 3.000 puntos aleatorios en `[-330, 330]²`, los vértices de la malla con `gx, gz ∈ {0, 1, 160, 319, 320}`, puntos sobre la diagonal `tx + tz = 1`, y `±320`, `±400` en cada eje.
  - Con `--mallas`, además vuelca las alturas crudas a `tests/data/mallas/<seed>.f32` (fuera de git) para depurar.
- [ ] **Step 2: Prueba que falla.** `terreno_paridad.rs`:
  - `malla_igual_que_node`: hash de `heights` como bytes LE y de `surfaces`, por semilla. Si falla y existe `tests/data/mallas/<seed>.f32`, informa el primer índice distinto con su `(vx, vz)`, los dos valores y el valor de `water_profile_at` en ese punto.
  - `consultas_iguales_que_node`.
  Correr `cargo test --locked -p cocora-map --test terreno_paridad`. Expected: no compila.
- [ ] **Step 3: Implementar `terreno.rs`** siguiendo `buildTerrainSteps` en el mismo orden: `fordFactor` por fila, y luego macro, ridge, micro, picos, colina, borde, terrazas, superficie de POI, senderos, perfil de agua y superficie. Las terrazas usan `js::floor(h / 1.65) * 1.65 + smoothstep((h % 1.65) / 1.65) * 0.45`. El suavizado lee de la malla anterior y escribe en una copia, como `smoothedHeights`.
- [ ] **Step 4:** Correr la prueba. Expected: PASS, las cinco semillas idénticas en alturas y superficies, y 0 diferencias en las consultas.
- [ ] **Step 5: Medir.** Tiempo de `Terreno::generar(202699.0)` en `--release`, mediana de 10 corridas, frente a `buildTerrain(202699)` en Node ya calentado. Va al registro y luego a la Task 5.

### Task 3: `nivelar_plataforma` (`levelRectPlatform`)

**Files:**
- Modify: `rust/cocora-map/src/terreno.rs`, `rust/cocora-map/tests/terreno_paridad.rs`, `tools/rust/vectoresValle.mjs` (modo `nivelar`)
- Create: `rust/cocora-map/tests/data/nivelar.txt`

**Interfaces:**
- Produces: `impl Terreno { pub fn nivelar_plataforma(&mut self, cx: f64, cz: f64, half_w: f64, half_d: f64, target_y: f64, blend_margin: f64, raise_only: bool, surf_override: Option<u8>) }`, con el registro del núcleo al terminar, como en JS.

- [ ] **Step 1: Vectores.** `vectoresValle.mjs nivelar` parte de `buildTerrain(202699)`, aplica secuencias fijas sobre la misma malla y escribe una línea por secuencia: `secuencia <nombre> <sha256 alturas> <sha256 superficies>`.
  - `sola`: una plataforma en la plaza de Salento con `surfOverride`.
  - `solapadas`: tres plataformas que se solapan, para que mande la primera.
  - `solo_subir`: `raiseOnly` sobre una ladera más alta y otra más baja que `targetY`.
  - `junto_al_agua`: una plataforma a 3 m de la orilla, que deja intactos los vértices con `distFromEdge < 5.2`.
  - `borde`: plataformas en `(±318, ±318)` y con margen que sale del mapa.
  - `acumulada`: todas las llamadas reales del mapa 202699, que hacen `buildings.js`, `eraStructures.js` y `destructibleHouses.js`. La herramienta las registra corriendo `buildStructuresSteps` sobre un contexto de `buildTerrain(202699)` cuyo `levelRectPlatform` está envuelto: anota los argumentos y llama al original. Luego las aplica en orden sobre una malla base nueva, sin el resto de lo que escribe `buildings.js`. Los argumentos van en `nivelar.txt` en hexadecimal (línea `llamada ...`), así que la prueba de Rust los lee de ahí, no de una lista propia.

  Cada secuencia sale de un `buildTerrain(202699)` nuevo. La herramienta llama al `levelRectPlatform` que devuelve el contexto, sin tocar `shared/`.
- [ ] **Step 2: Prueba que falla.** `nivelado_igual_que_node` lee `nivelar.txt`, donde cada secuencia trae sus llamadas como líneas `llamada <secuencia> <cx> <cz> <halfW> <halfD> <targetY> <blendMargin> <raiseOnly> <surfOverride|-1>` antes de su línea `secuencia`. Así Rust aplica exactamente lo mismo que Node, sin una lista duplicada. Expected: no compila.
- [ ] **Step 3: Implementar `nivelar_plataforma`** siguiendo `levelRectPlatform`: `vx0`/`vx1` con `js::floor`, `js::ceil`, `js::max` y `js::min`; salto por agua; `outDist` con `js::hypot`; `insideLevelledCore`; y las tres ramas de mezcla. Escribe sobre `heights` con `as f32` y lee con `f64::from`.
- [ ] **Step 4:** Correr la prueba. Expected: PASS, las seis secuencias idénticas.

### Task 4: El terreno como WASM desde Node, y el CI

**Files:**
- Modify: `rust/cocora-wasm/Cargo.toml` (dependencia `cocora-map`), `rust/cocora-wasm/src/lib.rs`, `test/cocoraWasm.test.js`, `.github/workflows/rust.yml`

**Interfaces:**
- Produces, en `cocora-wasm`: `#[wasm_bindgen] pub fn valle_alturas(seed: f64) -> Vec<f32>` y `#[wasm_bindgen] pub fn valle_superficies(seed: f64) -> Vec<u8>`.

- [ ] **Step 1: Prueba que falla.** En `test/cocoraWasm.test.js`, `cocora-wasm: el terreno del Valle es igual al de buildTerrain` compara para `202699` y `4294967295` los `Float32Array` de JS y de WASM elemento a elemento con `Object.is`, y lo mismo las superficies. Además registra con `t.diagnostic` el tiempo de los dos. Correr `npm run wasm && node --test test/cocoraWasm.test.js`. Expected: FAIL, `valle_alturas` no existe.
- [ ] **Step 2: Implementar** las dos funciones en `cocora-wasm`.
- [ ] **Step 3:** Correr. Expected: PASS.
- [ ] **Step 4: CI.**
  - En `.github/workflows/rust.yml`, `paths` suma `shared/config.js`, `shared/math.js` (ya está), `shared/map/terrain.js`, `shared/map/bridges.js`, `shared/map/pois.data.js` y `shared/map/puentes3d.data.js`.
  - Se agrega el paso `node ../tools/rust/hornearValle.mjs --comprobar`.
  - La prueba de Node ya corre allí. Como el CI es Ubuntu, la paridad WASM ⇄ JS queda medida también en Linux.

### Task 5: Documentación y división de la fase 1

**Files:**
- Modify: `docs/MIGRACION_RUST.md`, `CLAUDE.md`, `CAMBIOS.md`, `rust/README.md`

- [ ] **Step 1:** En `MIGRACION_RUST.md`, sección «Fase 1b · Terreno del Valle» con:
  - qué se portó;
  - la tabla de semillas con sus hashes iguales;
  - el tiempo en Rust nativo, WASM y Node;
  - la división de la fase 1 que apruebe Dairo (ver «Hueco en la división»).
  Se actualiza la línea de estado.
- [ ] **Step 2:** En `CLAUDE.md`, en la tabla «Si tocas esto», una fila para `shared/map/terrain.js`, el cauce de `shared/math.js`, `bridges.js` (angostamientos) y `pois.data.js`. Su texto: el port de Rust en `rust/cocora-map` debe dar lo mismo; volver a correr `node tools/rust/hornearValle.mjs`, `node tools/rust/vectoresValle.mjs rio terreno nivelar` y `cargo test`. Pruebas: `cocoraWasm` y las de `rust/`. En `CAMBIOS.md`, una sección corta.
- [ ] **Step 3:** Verificación final:
  - `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings` y `cargo test --locked` en `rust/`.
  - `npm run wasm && node --test test/cocoraWasm.test.js`.
  - `npm run lint`.
  - `node tools/rust/hornearValle.mjs --comprobar`.

  Expected: todo pasa. `git status` no muestra cambios en `client/`, `server/` ni `shared/`.
