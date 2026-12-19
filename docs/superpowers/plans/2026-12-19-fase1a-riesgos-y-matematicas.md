# Fase 1a de la migración a Rust: riesgos y matemáticas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Medir los dos riesgos que deciden la fase 1 (matemáticas de JavaScript frente a Rust, y Rapier nativo frente al WASM que ya usa el juego) y dejar `cocora-math` con las funciones de ruido del mapa, comprobado bit a bit contra Node y cargable como WASM desde Node.

**Architecture:** `cocora-math` gana un módulo `js` que reproduce la semántica exacta de `Math.*` de V8 y las funciones puras de `shared/math.js` que usa la generación de mapas. Un crate de prueba (`cocora-rapier-paridad`) reconstruye en Rapier nativo el mundo de colisión que arma `shared/physics/rapierWorld.js` y compara rayos contra los del WASM. Un crate `cocora-wasm` expone lo portado a JavaScript para comprobar la ruta Node ⇄ WASM. Al final se escribe la decisión pendiente de la fase 1 en `docs/MIGRACION_RUST.md`.

**Tech Stack:** Rust estable 1.100 (`x86_64-pc-windows-msvc` y `wasm32-unknown-unknown`), crates `libm`, `rapier3d` (`enhanced-determinism`), `wasm-bindgen`; Node ≥ 18.14 con `node:test`; `@dimforge/rapier3d-deterministic-compat` 0.21.0.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md), secciones «Arquitectura objetivo», «Fase 1 · Núcleo de simulación», «Paridad y pruebas» y «Riesgos y mitigaciones». Continúa [2026-12-17-fase0-migracion-rust.md](2026-12-17-fase0-migracion-rust.md).

## Alcance de la fase 1 y de este plan

La fase 1 del documento se divide en planes que se pueden entregar por separado. Este es el primero.

| Plan | Contenido | Prueba de salida |
|---|---|---|
| **1a (este)** | Semántica de `Math.*` de V8, ruido de `shared/math.js`, paridad de Rapier, ruta WASM en Node | Vectores de Node idénticos bit a bit; informe de Rapier; decisión escrita |
| 1b | `cocora-map`: terreno del Valle del Cocora (`shared/map/terrain.js`) y cauce del río (`getWaterChannelAt`, `bridges.js`) | Hash del heightfield del Valle igual al de Node |
| 1c | `cocora-map`: Malecón y escenarios (pueblo, carguero), datos `*.data.js` horneados a binario | Hash de los cuatro mapas |
| 1d | `cocora-sim`: `playerController` y colisiones | 10.000 pasos de movimiento idénticos |
| 1e | `client/js/net/prediction.js` con el WASM detrás de un interruptor; decodificador de `cocora-proto` | Sin correcciones extra y mismos FPS en calidad baja |

## Global Constraints

- Paridad significa los mismos 64 bits del `f64` (`to_bits()`), no «casi igual». Los vectores viajan como hexadecimal de 16 dígitos, como en `tools/rust/vectoresRng.mjs`.
- Los vectores los genera Node con el código real de `shared/` (nunca copias a mano) y se guardan en `rust/<crate>/tests/data/*.txt`, una entrada por línea.
- Nada de `f64::sin`, `f64::round`, `f64::hypot` ni `f64::powf` de la biblioteca estándar en código que deba coincidir con JS: dependen de la plataforma o tienen otra semántica. Se usa `cocora_math::js`.
- `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` y `cargo build --target wasm32-unknown-unknown -p cocora-math -p cocora-wasm` pasan en cada tarea; el CI (`.github/workflows/rust.yml`) ejecuta lo mismo.
- No cambia el juego: ningún archivo de `client/`, `server/` ni `shared/` se modifica en este plan, salvo la lectura desde las herramientas de `tools/rust/`.
- Comentarios, nombres de pruebas y textos en español, como el resto del proyecto. Archivos nuevos con LF.
- Commit solo cuando Dairo lo pida («comitea»).

## Review Focus

- Entradas especiales en las funciones `js::*`: `-0.0`, `NaN`, `±∞`, subnormales y medios exactos (`2.5`, `-2.5`, `0.49999999999999994`) deben dar lo mismo que V8; los vectores de la Task 1 los incluyen siempre.
- `Math.hypot` con 3 o más argumentos (hay 24 llamadas con 3, una con 4 y una con 6): la versión de Rust recibe una lista, no solo dos valores.
- `hash2D` con índices negativos y fuera de `i32` (coordenadas negativas del mapa, semillas hasta `4294967295`): `Math.imul` trunca a `i32` con `ToInt32`; la Task 2 prueba `ix`, `iz` negativos y semillas grandes.
- Un rayo que pasa justo por el borde entre dos triángulos del heightfield o empata entre dos colliders: la Task 3 informa el empate aparte, sin contarlo como diferencia de distancia.
- El WASM cargado dos veces en el mismo proceso de Node (cliente de pruebas y servidor): la Task 4 carga el módulo una sola vez y las llamadas repetidas dan lo mismo.

---

### Task 1: Semántica de `Math.*` de V8 en `cocora_math::js`

**Files:**
- Create: `rust/cocora-math/src/js.rs`, `tools/rust/vectoresMath.mjs`, `rust/cocora-math/tests/js_paridad.rs`, `rust/cocora-math/tests/data/math.txt`
- Modify: `rust/cocora-math/src/lib.rs` (`pub mod js;`), `rust/cocora-math/Cargo.toml` (`libm = "0.2"`), `rust/README.md` (cómo regenerar vectores)

**Interfaces:**
- Produces, en `cocora_math::js`, todas `#[inline] pub fn` sobre `f64`:
  - `sin, cos, tan, atan, asin, acos, exp, sqrt(x) -> f64`; `atan2(y, x)`, `pow(x, y) -> f64`
  - `round(x) -> f64` (semántica de `Math.round`), `floor`, `ceil(x) -> f64`, `sign(x) -> f64`, `abs(x) -> f64`
  - `max(a, b)`, `min(a, b) -> f64` (con `NaN` y `-0.0` como `Math.max`/`Math.min`)
  - `hypot(values: &[f64]) -> f64` (algoritmo de V8)
  - `imul(a: f64, b: f64) -> i32`, `to_int32(x: f64) -> i32`, `to_uint32(x: f64) -> u32` (`ToInt32`/`ToUint32` de ECMAScript)

- [ ] **Step 1: Generador de vectores** `tools/rust/vectoresMath.mjs`. Escribe `math.txt` con líneas `función arg1 [arg2 …] resultado`, todo en hexadecimal de 64 bits (los `i32`/`u32` como su valor en `f64`). Entradas: 5.000 por función con `createRNG(20261219)` en los rangos que usa el juego (ángulos en ±10.000, exponentes en ±50, coordenadas en ±2.000), más una lista fija de especiales: `0, -0, NaN, ±Infinity, 5e-324, ±0.5, ±1.5, ±2.5, 0.49999999999999994, 2**52 + 0.5, ±1e308, 2**31, -2**31 - 1, 2**32 + 5`. `hypot` con 2, 3, 4 y 6 argumentos.
- [ ] **Step 2: Prueba que falla** `js_paridad.rs`: `cada_funcion_igual_que_v8` recorre `math.txt`, llama a la función por nombre y compara `to_bits()`. Al fallar, el mensaje dice función, argumentos y los dos valores, y la prueba cuenta todas las diferencias por función antes de fallar (no se detiene en la primera).
- [ ] **Step 3: Run** `cargo test -p cocora-math --test js_paridad` — Expected: FAIL (no compila: falta `js`).
- [ ] **Step 4: Implement** `js.rs`. Las trigonométricas, `exp`, `pow`, `atan2` van a `libm` (puerto de fdlibm de FreeBSD, la misma familia que `base/ieee754.cc` de V8). `round`: `let c = ceil(x); if c - 0.5 > x { c - 1.0 } else { c }` conservando `-0.0` para `x` en `[-0.5, -0.0]`. `hypot`, igual que el builtin de V8:

```rust
// Cualquier ∞ gana a NaN; luego NaN; luego escala por el máximo y suma con compensación de Kahan.
// max == 0 → 0. Resultado: sqrt(sum) * max.
let mut sum = 0.0; let mut comp = 0.0;
for &v in values { let n = abs(v) / max; let s = n * n - comp; let p = sum + s; comp = (p - sum) - s; sum = p; }
```

Si alguna función de `libm` no coincide en todos los vectores, se porta la de `v8/src/base/ieee754.cc` a `js.rs` para esa función y se anota cuál en el comentario del módulo.
- [ ] **Step 5: Run** `cargo test -p cocora-math` y `cargo clippy --all-targets -- -D warnings` — Expected: PASS, 0 diferencias.
- [ ] **Step 6: Commit** `cocora-math: semántica de Math de V8, comprobada bit a bit`.

### Task 2: Ruido y geometría de `shared/math.js`

**Files:**
- Create: `rust/cocora-math/src/noise.rs`, `rust/cocora-math/src/grid.rs`, `rust/cocora-math/src/geom.rs`, `tools/rust/vectoresRuido.mjs`, `rust/cocora-math/tests/ruido_paridad.rs`, `rust/cocora-math/tests/data/ruido.txt`
- Modify: `rust/cocora-math/src/lib.rs`

**Interfaces:**
- Consumes: `cocora_math::js::*` (Task 1).
- Produces:
  - `noise::hash2d(ix: f64, iz: f64, seed: f64) -> f64`, `noise::smoothstep(t: f64) -> f64`, `noise::value_noise_2d(x, z, seed: f64) -> f64`, `noise::fbm_2d(x, z, seed: f64, octaves: u32) -> f64` (en JS `octaves` vale 4 por defecto)
  - `grid::GRID_SIZE: f64 = 320.0`, `grid::CELL_SIZE: f64 = 2.0`, `grid::WORLD_HALF: f64 = 320.0`; `grid::grid_to_world(g: f64) -> f64`, `grid::world_to_grid(w: f64) -> f64` (las versiones X y Z de JS son iguales)
  - `geom::dist_to_segment(px, pz, ax, az, bx, bz: f64) -> f64` (en `geom.rs`)
  - Los argumentos son `f64` porque en JS lo son; `hash2d` pasa por `js::imul`, así que un `ix` fraccionario o fuera de rango se trunca como en Node.

- [ ] **Step 1: Generador** `tools/rust/vectoresRuido.mjs`, importando de `shared/math.js`: 20.000 puntos de `valueNoise2D` y `fbm2D` (octavas 1, 4 y 6) en `x, z ∈ [-700, 700]` con semillas `[0, 1, 42, 1337, 4294967295]`; `hash2D` con `ix, iz ∈ [-400, 400]` enteros; `smoothstep` en `[-0.5, 1.5]`; `gridToWorldX`, `worldToGridX` en `[-400, 400]`; `distToSegment` con segmentos normales y degenerados (`lenSq < 1e-6`).
- [ ] **Step 2: Prueba que falla** `ruido_paridad.rs`: `ruido_igual_que_node`, mismo formato y conteo de diferencias por función que la Task 1.
- [ ] **Step 3: Run** `cargo test -p cocora-math --test ruido_paridad` — Expected: FAIL (no compila).
- [ ] **Step 4: Implement** `noise.rs`, `grid.rs` y `geom.rs`, en el mismo orden de operaciones que el JS (la suma de `fbm2D` acumula `value` y `norm` en el mismo orden; `freq *= 2.03`, `amp *= 0.49`). Los comentarios de cada función nombran su original en `shared/math.js`.
- [ ] **Step 5: Run** `cargo test -p cocora-math` y `cargo build --target wasm32-unknown-unknown -p cocora-math` — Expected: PASS.
- [ ] **Step 6: Commit** `cocora-math: ruido y rejilla de shared/math.js`.

### Task 3: Paridad de Rapier nativo frente al WASM del juego

**Files:**
- Create: `rust/cocora-rapier-paridad/{Cargo.toml,src/main.rs,src/escena.rs}`, `tools/rust/escenaRapier.mjs`
- Modify: `rust/Cargo.toml` (`members`), `.gitignore` (`rust/cocora-rapier-paridad/escenas/`)

**Interfaces:**
- Consumes: `generateMap(seed, mapId)` de `shared/map/mapRegistry.js`, `initPhysicsEngine({ loadAsset })` y `attachPhysicsWorld(map)` de `shared/physics/rapierWorld.js` (igual que `test/rapierWorld.test.js`).
- Produces: `node tools/rust/escenaRapier.mjs <mapId> [semilla]` (o `--minima <salida>` para la escena de prueba de la Step 4) escribe `rust/cocora-rapier-paridad/escenas/<mapId>.bin.gz`; `cargo run --release -p cocora-rapier-paridad -- escenas/<mapId>.bin.gz` imprime el informe y termina con código 0 solo si no hay diferencias.

- [ ] **Step 1: Exportador** `escenaRapier.mjs`. Arma el mundo real del mapa y recorre sus colliders en orden de creación (`world.forEachCollider`) guardando tipo y datos de forma (`heightfield`: filas, columnas, alturas y escala; `trimesh`: vértices e índices; `cuboid`: semiejes; `cylinder`: media altura y radio), traslación y rotación, todo en `f32`/`f64` binario sin pasar por texto decimal. Luego lanza 50.000 rayos con `createRNG(20261219)` (origen dentro de `map.worldHalf ?? WORLD_HALF` a 0–200 m de altura, dirección normalizada, 60 % hacia abajo) con `world.castRay(ray, 500, true)` y `castRayAndGetNormal`, y guarda por rayo: índice del collider o −1, `timeOfImpact` y normal (bits de `f32`). Mapas: `cocora`, `malecon_rio`, `pueblo_atomico`, `carguero`.
- [ ] **Step 2: Fijar versiones.** El WASM de `rapier3d-deterministic-compat` 0.21.0 está compilado con `parry3d 0.31.1`, `nalgebra 0.35.0` y `glam 0.33.10` (cadenas leídas del binario). `Cargo.toml` usa la versión de `rapier3d` que depende de `parry3d 0.31` con `features = ["enhanced-determinism"]` y sin `simd-*`; `Cargo.lock` fija `parry3d = 0.31.1` y `nalgebra = 0.35.0` con `cargo update -p … --precise`.
- [ ] **Step 3: Reconstruir y comparar** `main.rs`/`escena.rs`: crea los colliders en el mismo orden, ejecuta `step()` una vez como `buildPhysicsSteps`, lanza los mismos rayos y cuenta por mapa: rayos idénticos (bits), distinto collider, distinta distancia (con la diferencia máxima en ULP) y distinta normal. Los empates (misma distancia a dos colliders) van en su propia línea del informe.
- [ ] **Step 4: Prueba automática** `rust/cocora-rapier-paridad/tests/escena_minima.rs`: una escena pequeña generada por el exportador con `--minima` (heightfield 8×8, un cuboid, un cilindro y 500 rayos) se guarda en `tests/data/` y debe dar 0 diferencias. Run: `cargo test -p cocora-rapier-paridad` — Expected: PASS.
- [ ] **Step 5: Run** el exportador y el comparador con los cuatro mapas y pegar el informe en el mensaje del commit y en la Task 5. Expected: idealmente 0 diferencias; si las hay, el informe dice cuántas y de qué tipo, y la tarea se da por terminada igual (es una medición).
- [ ] **Step 6: Commit** `Paridad de Rapier nativo frente al WASM del juego (informe)`.

### Task 4: Ruta WASM desde Node con `cocora-wasm`

**Files:**
- Create: `rust/cocora-wasm/{Cargo.toml,src/lib.rs}`, `tools/rust/compilarWasm.mjs`, `test/cocoraWasm.test.js`
- Modify: `rust/Cargo.toml` (`members`), `package.json` (script `"wasm": "node tools/rust/compilarWasm.mjs"`), `.gitignore` (`shared/wasm/`), `.github/workflows/rust.yml` (compila el WASM y corre `node --test test/cocoraWasm.test.js`)

**Interfaces:**
- Consumes: `cocora_math::{Mulberry32, noise::*, js::hypot}`.
- Produces: módulo `shared/wasm/cocora_wasm.js` (+ `.wasm`), generado con `wasm-bindgen --target web`, que funciona en Node y en el navegador. Exporta: `rng_values(seed: u32, n: u32) -> Float64Array`, `fbm_2d(x, z, seed: f64, octaves: u32) -> f64`, `value_noise_grid(x0, z0, step: f64, nx: u32, nz: u32, seed: f64) -> Float64Array` (una rejilla entera por llamada, para medir el costo de cruzar la frontera JS ⇄ WASM).
- `compilarWasm.mjs`: `cargo build --release --target wasm32-unknown-unknown -p cocora-wasm` y `wasm-bindgen` (versión fijada igual a la crate `wasm-bindgen` del `Cargo.lock`; si falta, imprime el `cargo install wasm-bindgen-cli --version …` exacto y sale con error).

- [ ] **Step 1: Prueba que falla** `test/cocoraWasm.test.js` (se salta con `t.skip('sin WASM: npm run wasm')` si `shared/wasm/cocora_wasm.js` no existe):
  - `rng_values(42, 1000)` es igual, valor a valor con `Object.is`, a `createRNG(42)`.
  - `value_noise_grid(-320, -320, 2, 321, 321, 7)` es igual a `valueNoise2D` en cada punto de la misma rejilla.
  - Cargar el módulo dos veces (dos `import()` con el mismo URL) y llamar 100 veces `fbm_2d` da siempre el mismo valor.
  - Imprime con `t.diagnostic` el tiempo de la rejilla en WASM frente a JS.
- [ ] **Step 2: Run** `node --test test/cocoraWasm.test.js` — Expected: SKIP (no hay WASM).
- [ ] **Step 3: Implement** `cocora-wasm` (`crate-type = ["cdylib", "rlib"]`, `wasm-bindgen` fijado con `=`) y `compilarWasm.mjs`; `npm run wasm`.
- [ ] **Step 4: Run** `npm run wasm && node --test test/cocoraWasm.test.js` — Expected: PASS, con el diagnóstico de tiempos.
- [ ] **Step 5: Run** `npm test` — Expected: igual que antes de este plan (la prueba nueva pasa o se salta).
- [ ] **Step 6: Commit** `cocora-wasm: el núcleo de Rust cargado desde Node`.

### Task 5: Decisión de la fase 1

**Files:**
- Modify: `docs/MIGRACION_RUST.md` (Estado y una sección «Fase 1a · resultados»), `CLAUDE.md` (tabla de comandos y dependencias: `rust/`, `npm run wasm`, regla de `cocora_math::js`), `CAMBIOS.md`

- [ ] **Step 1:** Escribir en `MIGRACION_RUST.md` las diferencias por función de las Tasks 1 y 2 (y qué se portó de V8), el informe de Rapier por mapa (Task 3) y los tiempos de la Task 4.
- [ ] **Step 2:** Escribir la decisión pendiente con esta regla: si Rapier nativo da 0 diferencias en los cuatro mapas, el servidor de Node sigue con JavaScript hasta la fase 2 y el cliente puede usar el WASM; si hay diferencias, el servidor de Node también carga `cocora-wasm` desde la fase 1d para que los dos ejecuten el mismo código, y se mide su costo de CPU por tick en la 1d.
- [ ] **Step 3:** Actualizar `CLAUDE.md` (comando `npm run wasm`, `cargo test --manifest-path rust/Cargo.toml`, y en «Si tocas esto»: cambiar `shared/math.js` obliga a regenerar los vectores de `tools/rust/`) y `CAMBIOS.md`.
- [ ] **Step 4: Run** `cargo test --manifest-path rust/Cargo.toml` y `npm run lint` — Expected: PASS.
- [ ] **Step 5: Commit** `Fase 1a de la migración a Rust: resultados y decisión`.

## Fuera de este plan

- Cualquier cambio en el juego o en el servidor de Node.
- `getWaterChannelAt`, `getWaterProfileAt` y `getRiverCenterWorldX`: dependen de `shared/map/bridges.js` y van con el terreno en el plan 1b.
- Las funciones de animación y retroceso de `shared/math.js` (`damp`, resortes, `stepPoseWeights`): son del cliente, no de la simulación.
