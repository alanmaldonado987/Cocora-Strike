# Cierre de la fase 1: grabaciones en Rust, `cocora-proto` y sesión en la LAN. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Terminar todo el código que le falta a la fase 1 y dejar lista la sesión en la LAN con la que el equipo decide si la migración sigue.

**Architecture:**
- **Grabaciones (Tasks 2 y 3).** `npm run repetir:rust` repite una partida grabada y da cada paso del servidor de tres formas: con `stepPlayer`, con el WASM y con Rust nativo.
  - Un gancho de módulos cambia el `stepPlayer` que importa `server/room/playerActions.js`; `server/` no se toca.
  - Las llamadas a `SimCliente` (la *bitácora*) van por una tubería a un programa nativo que las repite y compara la salida.
- **Decodificador, fase 1f-2 (Tasks 4 y 5).** La crate `cocora-proto` lee las cuatro tablas binarias del `world_tick`. No guarda estado: bases, ids, textos y valores fuera de columna siguen en `WorldTickDecoder`. El cliente lo usa con `?protowasm`.
- **LAN (Tasks 6 a 8).** Cada navegador manda solo un informe de su partida al registro del servidor. Con las 5 grabaciones y esos informes se llena la tabla de decisión.

**Tech Stack:** Rust (`cocora-sim`, `cocora-proto`, `cocora-wasm`, `wasm-bindgen =0.2.130`), Node con ganchos de `node:module`, cliente sin empaquetador, `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): fila 1f-2, prueba de salida de la fase 0, «Seguir si, al cerrar la fase 1» y «Pruebas en LAN».

## Lo que ya se midió (22-12-2026)

| Medida | Resultado | Qué decide |
|---|---|---|
| Prototipo de la Task 2 con un jugador, en los cuatro mapas a pie y en paracaídas; en bicicleta y helicóptero, en todos menos el Malecón | Más de 50.000 pasos, 0 diferencias de estado y 0 `fallbacks`. No comparó los eventos ni probó con dos personas | El gancho sirve sin tocar `server/` |
| Decodificar un `world_tick` en JS (30 jugadores, Node) | 0,116 ms; la parte binaria, 0,029 ms | El decodificador **no** va a dar FPS. Vale por fijar el formato que la fase 2 debe emitir |
| WASM con `lto` y `opt-level = "z"` | 576 KB comprimido, frente a 686 KB hoy | No se hace: 900 KB del archivo son datos de mapas |

**Fuera de este plan:** codificador, servidor y transporte (fase 2); partir `wasmSim.js`; mandar los textos del paso como índices; activar el WASM por defecto. Los bots tampoco pasan por `stepPlayer`, así que las grabaciones prueban el movimiento de las personas.

## Global Constraints

- **Sin parámetros en la URL el juego es el de hoy.** No se baja ni se calcula nada más.
- **`server/` no se toca**, salvo la clase de aviso `medida` en `server/clientErrors.js` (Task 6).
- **`shared/` no se toca**, salvo la opción `unpack` de `WorldTickDecoder` (Task 5).
- **Igualdad bit a bit.** Los números viajan como `f64`, nunca en JSON. En Rust, solo `cocora_math::js`.
- **Un paso que cayó a JS no está probado.** En `repetir:rust`, `fallbacks > 0` es un fallo.
- **Un mensaje dañado da `Err`, nunca `panic!`.** El cliente decodifica ese mensaje en JS.
- **Privacidad.** Las grabaciones tienen nombres de personas: se quedan en `recordings/` (ya en `.gitignore`) y no van a git, al CI ni a ningún servicio.
- **Nombres.** JS en inglés, Rust en español con `///` que nombra lo que porta. Comentarios en español.
- **Pruebas que piden el WASM:** se saltan con `{ skip: !hayWasm && 'sin WASM: npm run wasm' }`.
- **Git.** No hacer commit ni push sin que el usuario lo pida. `rust/cocora-math/tests/data/rng.txt` sale modificado solo por fines de línea: no se agrega.
- **Entorno.** `export PATH="$HOME/.cargo/bin:$PATH"` y nunca dos `cargo` a la vez.

## Review Focus

- **Dos personas lejos una de otra, con un solo mapa de Rust.** `syncMap` solo mira 48 m alrededor de quien da el paso. Una puerta que abre A debe estar abierta cuando B llega. Prueba: «dos personas lejos» (Task 2).
- **El gancho no entra y el informe sale limpio con 0 pasos.** Pasa si `server/` se importó antes. Debe fallar, no aprobar. Prueba: «sin pasos no aprueba» (Task 2).
- **Un corte de red con `?protowasm`.** `network.js` crea otro `WorldTickDecoder` al reconectar, y debe conservar el decodificador elegido. Prueba: «reconexión» (Task 5).
- **Mensaje cortado o con bytes de más.** Cortado: `Err` en Rust y el mismo error de hoy en JS. De más: se ignoran, como en JS. Prueba: `mensajes_danados` (Task 4).
- **Quien se sale antes de que acabe la partida.** Su informe también debe llegar, y una estadía de menos de un minuto no debe ensuciar las cuentas. Prueba: «informe al salir» (Task 6).

---

### Task 1: Deudas pequeñas de la 1f-1

**Files:**
- Modify: `client/js/player/controller.js` (constructor, junto a `this.isProne = false`), `eslint.config.js` (lista de `Math.*` sin versión determinista)
- Test: `test/simTiempoReal.test.js`

**Interfaces:**
- Produces: `LocalPlayerController.proneLockTimer === 0` desde el constructor. Las Tasks 2 y 6 cuentan con que `fallbacks` quede en 0.

- [ ] **Step 1: Prueba que falla**

```js
test('LocalPlayerController: puede echarse antes de la primera corrección del servidor', async () => {
  const { c, map } = await createLocalPlayer();
  assert.equal(c.proneLockTimer, 0);
  const input = { seq: 1, buttons: PLAYER_INPUT_BUTTONS.PRONE, moveX: 0, moveZ: 0, yaw: 0, pitch: 0 };
  stepPlayer(c, input, SIM_DT, map, {});
  assert.equal(c.isProne, true);
});
```

- [ ] **Step 2:** `node --test test/simTiempoReal.test.js`. Expected: falla con `undefined !== 0`.
- [ ] **Step 3:** `this.proneLockTimer = 0;` en el constructor, con un comentario: `undefined <= 0` es falso y bloqueaba echarse.
- [ ] **Step 4:** Agregar `asinh`, `acosh` y `atanh` a la segunda lista de `no-restricted-properties` (hoy `shared/` no las usa).
- [ ] **Step 5:** `node --test test/simTiempoReal.test.js test/proneBhop.test.js test/wasmSim.test.js && npm run lint`. Expected: todo pasa.

---

### Task 2: Las grabaciones pasan por el WASM (`npm run repetir:rust`)

**Files:**
- Create: `tools/replay/stepSpy.mjs`, `tools/replay/stepSpyLoader.mjs`, `tools/replay/replayWithRust.mjs`, `test/helpers/scriptedMatch.mjs`, `test/replayRust.test.js`
- Modify: `tools/replay/replayMatch.mjs` (`onTick` se espera), `package.json` (script `repetir:rust`)

**Interfaces:**
- Consumes: `loadWasmSim`, `createWasmSim` (`client/js/net/wasmSim.js`); `CAMPOS_ESTADO`, `CAMPOS_EVENTOS`, `CAMPOS_VEHICULO` (`tools/rust/huellaSim.mjs`); `huellaPorSeccion`, `hashMapa` y las secciones y consultas de `tools/rust/huella{Valle,Escenarios,Malecon}.mjs`.
- Produces:

```js
// stepSpy.mjs: reexporta shared/mapData.js con otro stepPlayer
export function setStepObserver(observer /* (real, state, input, dt, map, options) => eventos | null */) {}
// replayWithRust.mjs
/** Primera diferencia entre dos pasos, o null. @returns {{ path: string, js: any, rust: any } | null} */
export function diffStep(js /* { state, events, vehicle } */, rust) {}
/** @returns {Promise<{ replay, steps: number, fallbacks: number, failures: number, mismatches: number,
 *   first: null | { tick: number, playerId: string, path: string, js: any, rust: any },
 *   maps: Array<{ mapId: string, seed: number, equal: boolean }>, ok: boolean }>} */
export async function replayWithRust(file, { wrapCore = (SimCliente) => SimCliente, onTick } = {}) {}
/** sha del mapa recién generado, igual al campo `mapa` de las huellas de Rust */
export function mapHash(mapId, seed) {}
// scriptedMatch.mjs
/** @returns {Promise<string>} ruta de la grabación */
export async function recordScriptedMatch(dir, { mapId, ticks = 800, script }) {}
```

Decisiones:
- **Dónde engancha.** El cargador cambia `shared/mapData.js` por `stepSpy.mjs` solo cuando lo importa `/server/room/playerActions.js`; el servidor no importa `playerController.js` directamente. `replayMatch.mjs` se importa con `import()` después de `register`.
- **El jugador real no se altera.** Se copia antes del paso (también `ridingAttraction` y el vehículo) y el WASM trabaja sobre la copia. Los campos que el servidor aún no creó (30, como `slideTimer` o `coverMode`) se llenan en la copia con los de `createPlayerKinematicState()`. Al comparar, ausente equivale a ese valor.
- **Orden:** `syncMap(map, x, z)`, paso del WASM sobre la copia, paso real, `diffStep`. Un simulador por objeto `map`; el anterior se libera.
- **`ok`** pide: repetición idéntica, `steps > 0`, cero `fallbacks`, `failures` y `mismatches`, y todos los mapas iguales.
- **Consola:** una línea por mapa y una de resumen. Código 0 si `ok`, 1 si no, 2 sin archivo o sin WASM (con el aviso `npm run wasm`).

- [ ] **Step 1: Pruebas que fallan** (`test/replayRust.test.js`)

```js
for (const mapId of ['cocora', 'malecon_rio', 'pueblo_atomico', 'carguero'])
  test(`repetir en Rust ${mapId}: a pie, paracaídas, vehículo, puerta y corte de red`, SKIP, async () => {
    const r = await replayWithRust(await recordScriptedMatch(dir, { mapId }));
    assert.equal(r.replay.firstDivergence, null);
    assert.ok(r.steps > 1500);
    assert.deepEqual([r.fallbacks, r.failures, r.mismatches, r.first], [0, 0, 0, null]);
    assert.ok(r.maps.length === 1 && r.maps[0].equal);
    assert.equal(r.ok, true);
  });
test('dos personas lejos: la puerta que abre una está abierta para la otra', SKIP, …);        // mismatches 0 y B cruza el vano
test('sin pasos no aprueba', SKIP, …);   // grabación con ticks y sin entradas: steps 0, ok false
test('diffStep señala el primer campo distinto', () => {
  const a = { state: { ...createPlayerKinematicState(), y: 0 }, events: createStepEvents(), vehicle: null };
  const b = structuredClone(a);
  b.state.y = -0;
  assert.equal(diffStep(a, b).path, 'state.y');
  assert.equal(diffStep(a, structuredClone(a)), null);
});
```

El guion usa `practice: true`, `MAP_READY` en el tick 2, `DEV_SPAWN_VEHICLE` con `ride: true` y `VEHICLE_EXIT`. En los mapas con avión, además, `PLAYER_JUMP`. En el Malecón, `DEV_TELEPORT` a tierra firme antes de pedir el vehículo: en el prototipo no llegó a subirse. «Dos personas lejos» va sin Práctica, en `pueblo_atomico`, que empieza en tierra. Cada prueba comprueba que el guion hizo lo que dice (hubo pasos en vehículo, la puerta quedó abierta).

- [ ] **Step 2:** `node --test test/replayRust.test.js`. Expected: falla, no existe el módulo.
- [ ] **Step 3:** Implementar los tres archivos y el guion. En `replayMatch.mjs`, `await onTick?.(rec.t)`.
- [ ] **Step 4:** `node --test test/replayRust.test.js test/replayMatch.test.js test/matchRecorder.test.js`. Expected: todo pasa.
- [ ] **Step 5: Mutación de control.** Cambiar la gravedad en `rust/cocora-sim/src/config_datos.rs`, `npm run wasm` y repetir. Expected: falla con `state.vy` o `state.y` y su tick. Restaurar con `node tools/rust/hornearSim.mjs` y `npm run wasm`.

---

### Task 3: Las mismas grabaciones en Rust nativo (`--nativo`)

**Files:**
- Create: `rust/cocora-sim/src/bitacora.rs`, `rust/cocora-sim/src/bin/repetir_bitacora.rs`, `rust/cocora-sim/tests/bitacora.rs`, `tools/replay/simLog.mjs`
- Modify: `rust/cocora-sim/src/lib.rs`, `tools/replay/replayWithRust.mjs`, `test/replayRust.test.js`

**Interfaces:**
- Consumes: `replayWithRust(file, { wrapCore, onTick })` y `mapHash` (Task 2); `cocora_sim::cliente::SimCliente`; `huella()` de `Mapa`, `MapaUnido` y `Escenario`.
- Produces:

```rust
pub struct Resumen { pub mapas: u32, pub pasos: u64 }
pub enum Fallo {
    Formato(String),
    Mapa { map_id: String, esperado: String, obtenido: String },
    Paso { paso: u64, campo: String, esperado: String, obtenido: String },
}
/// Repite una bitácora y compara cada salida con la grabada.
pub fn repetir(entrada: &mut impl Read) -> Result<Resumen, Fallo>
```

```js
/** SimCliente que anota cada llamada en `write` y la pasa al original. */
export function loggedSimCliente(SimCliente, write /* (Uint8Array) => void */) {}
```

Formato (little-endian; `texto` = `u32` de largo + UTF-8; cada registro empieza con un `u8`):

| Tipo | Contenido |
|---|---|
| 1 mapa | texto `mapId`, `f64` semilla, texto con el sha de `mapHash` |
| 2 colisionadores | `u32` n, n × `u32`, 3n × `f64` |
| 3 reloj | `f64` |
| 4 levadizo | texto fase, 2 × `f64` |
| 5 puente | `u32`, `u32`, `u8` |
| 6 paso | `f64` dt, registro de entrada, `u8` ok y, si es 1, registro de salida |
| 7 fin | `u64` pasos |

Un registro es `u32` tipos + bytes, `u32` números + `f64` y un `texto` con los textos unidos por `\u{1}`. Sin el registro 7, la bitácora está cortada y es `Fallo::Formato`. Los números se comparan con `to_bits`.

Decisiones:
- **Tubería, no archivo.** Quince minutos con 7 personas son unos 800 MB de bitácora (unos 2 KB por paso). Node arranca `cargo run --release --locked --quiet -p cocora-sim --bin repetir_bitacora`, escribe en su entrada y en cada `onTick` espera `drain` si la tubería está llena.
- **`campo`** sale de `campos_estado()`, `campos_eventos()` y `campos_vehiculo()` según la posición.

- [ ] **Step 1: Pruebas de Rust que fallan** (`tests/bitacora.rs`, con un escritor propio de la prueba): `repite_igual` (pueblo, 200 pasos: `mapas == 1`, `pasos == 200`), `salida_cambiada` (un bit de `y` en el paso 57: `Fallo::Paso { paso: 57, campo: "y", .. }`), `mapa_distinto` (otro sha: `Fallo::Mapa`), `bitacora_cortada` (cortada en cada uno de sus últimos 64 bytes: siempre `Fallo::Formato`, sin `panic!`).
- [ ] **Step 2:** `cargo test --locked -p cocora-sim --test bitacora`. Expected: no compila, falta `bitacora`.
- [ ] **Step 3:** Implementar `bitacora.rs` y el binario: lee la entrada estándar, imprime `{"mapas":N,"pasos":N}` y sale con 1 si hay `Fallo`. Repetir el Step 2. Expected: 4 pasan.
- [ ] **Step 4:** Prueba de Node «nativo»: con `--nativo` y la grabación guionizada del Malecón, los pasos nativos son iguales a `steps`. Se salta si no hay `cargo` en el `PATH`.
- [ ] **Step 5:** `simLog.mjs` y la opción `--nativo`; con ella, `ok` también pide que el proceso termine en 0 con los mismos pasos.
- [ ] **Step 6:** `node --test test/replayRust.test.js`. Expected: todo pasa. En `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings`. Expected: limpio.

---

### Task 4: `cocora-proto`, el decodificador en Rust

**Files:**
- Create: `rust/cocora-proto/{Cargo.toml,src/lib.rs,src/columnas_datos.rs,tests/tablas_paridad.rs,tests/data/tablas.txt}`, `tools/rust/hornearProto.mjs`, `tools/rust/vectoresProto.mjs`, `tools/rust/huellaProto.mjs`
- Modify: `rust/Cargo.toml` (miembro), `rust/Cargo.lock`, `rust/cocora-wasm/{Cargo.toml,src/lib.rs}`, `test/cocoraWasm.test.js`

**Interfaces:**
- Consumes: `PLAYER_HOT_FIELDS`, `WILDLIFE_FIELDS`, `VEHICLE_FIELDS`, `DRONE_HOT_FIELDS` y `WorldTickEncoder` (`shared/snapshotCodec.js`); las columnas, `columnsFor`, `unpackRows` y `unpackDeltaRows` (`shared/snapshotBinary.js`).
- Produces:

```rust
pub enum Columna { I32 { escala: f64 }, U8, U16, Texto, Prefijo }
pub enum Tabla { Jugadores = 0, Fauna = 1, Vehiculos = 2, Drones = 3 }
pub enum ErrorProto { TablaDesconocida(u8), Corto { en: usize, faltan: usize } }
/// `unpackDeltaRows` (Jugadores) y `unpackRows` (las demás) de `snapshotBinary.js`, sin bases, textos ni escapes.
pub fn leer_tabla(tabla: Tabla, datos: &[u8]) -> Result<Vec<f64>, ErrorProto>
```

```js
proto_leer_tabla(tabla, datos) // WASM: Float64Array; lanza con el ErrorProto
export function flatFromJs(tableId, data) {} // huellaProto.mjs: la misma lista plana, sacada de shared/
```

Lista plana: primero `n` filas. En las tablas simples, siguen las celdas de cada fila. En Jugadores, cada fila es `id`, `máscara` y solo las celdas presentes. Un texto es su índice, un prefijo es su número y **NaN es «está en los escapes»** (un entero dividido por su escala nunca da NaN).

Decisiones:
- `flatFromJs` llama a las funciones vivas de `shared/` con textos `[0, 1, … 254]` y un `escapes.get` que devuelve NaN: lo esperado sale del código real, no de una copia.
- Las columnas las escribe `hornearProto.mjs`, con `--comprobar` como `hornearSim.mjs`.
- Sin la crate `bytes`: para leer basta `from_le_bytes`. Entra con el codificador, en la fase 2.

- [ ] **Step 1:** `hornearProto.mjs`, `huellaProto.mjs` y `vectoresProto.mjs`. Los vectores son 200 ticks de `WorldTickEncoder` con `createRNG(7)` y 0, 1, 12 y 40 jugadores. Incluyen `null`, decimales de más, 255 en `u8`, 65535 en `u16`, más de 255 textos, tablas vacías y máscaras completas y parciales. Cada línea: tabla, bytes en hexadecimal y los bits de cada `f64`.
- [ ] **Step 2: Pruebas que fallan** (`tests/tablas_paridad.rs`)
  - `tablas_iguales`: cada línea, bit a bit; al fallar dice línea, fila y columna.
  - `mensajes_danados`: cada mensaje cortado en **cada** byte da `Err(Corto { .. })`; con 8 bytes de más da lo mismo que sin ellos; `n = 65535` con 2 bytes da `Err` sin reservar memoria para las filas.
- [ ] **Step 3:** `cargo test --locked -p cocora-proto`. Expected: falla, falta `leer_tabla`. Implementar y repetir. Expected: 2 pasan.
- [ ] **Step 4:** Exportar `proto_leer_tabla`. En `test/cocoraWasm.test.js`, «cocora-wasm: las tablas del world_tick dan lo mismo que snapshotBinary.js»: 50 ticks nuevos contra `flatFromJs` con `Object.is`.
- [ ] **Step 5:** `npm run wasm && node --test test/cocoraWasm.test.js test/snapshotCodec.test.js && node tools/rust/hornearProto.mjs --comprobar`. Expected: todo pasa.

---

### Task 5: El decodificador en el cliente (`?protowasm`)

**Files:**
- Create: `client/js/net/wasmProto.js`, `test/wasmProto.test.js`
- Modify: `shared/snapshotCodec.js` (`WorldTickDecoder`), `client/js/net/network.js` (líneas 87 y 117), `client/js/net/wasmSim.js` (`loadWasmSim`), `client/js/main.js`

**Interfaces:**
- Consumes: `proto_leer_tabla` (Task 4).
- Produces:

```js
// snapshotCodec.js
constructor({ unpack = JS_UNPACK } = {})  // this.unpack = { rows, deltaRows }: firmas de unpackRows y unpackDeltaRows
// wasmSim.js: loadWasmSim devuelve { SimCliente, memory, leerTabla }
// wasmProto.js
export function protoWasmModeFromUrl(params) {}                  // null | 'wasm' | 'sombra'
export function createWasmUnpack(wasm, { shadow = false } = {}) {} // { rows, deltaRows, stats } | null
//   stats: { tables, fallbacks, mismatches, ms }
// network.js
setUnpack(unpack) {}   // vale para el decodificador actual y para los que cree al reconectar
```

Decisiones:
- Como no guarda estado, se puede cambiar a mitad de partida: la conexión arranca en JS y pasa al WASM cuando carga.
- `?simwasm` y `?protowasm` son independientes y comparten una sola carga del módulo (`wasmSimLoad` en `main.js`).
- Si `leerTabla` lanza, esa tabla se lee en JS y suma en `fallbacks`. En sombra se leen las dos, se comparan con `Object.is` y se devuelve la de JS.
- Con `?debug`, `__cocoro.protoWasm()` devuelve `{ mode, stats }`.

- [ ] **Step 1: Pruebas que fallan** (`test/wasmProto.test.js`)
  - «una partida entera»: 300 ticks reales de `GameRoom` por dos `WorldTickDecoder`, uno en JS y otro en WASM: `deepStrictEqual` en cada tick, `fallbacks` 0 y las mismas claves de la fila presentes.
  - «salto de numeración»: sin el tick 40, los dos piden fotograma clave a la vez y se recuperan igual.
  - «reconexión»: tras `setUnpack(u)` y un corte simulado, `net.tickDecoder.unpack === u`.
  - «mensaje cortado»: `fallbacks` 1 y el mismo error que en JS.
  - «sombra»: con un `leerTabla` falso que cambia una celda, `mismatches` 1 y el resultado es el de JS.
  - «sin WASM»: `createWasmUnpack(null)` es `null`.
- [ ] **Step 2:** `node --test test/wasmProto.test.js`. Expected: falla, no existe el módulo.
- [ ] **Step 3:** Implementar. `JS_UNPACK = Object.freeze({ rows: unpackRows, deltaRows: unpackDeltaRows })`; `unpackBinary` llama a `this.unpack`.
- [ ] **Step 4:** `node --test test/wasmProto.test.js test/snapshotCodec.test.js test/wasmSim.test.js && npm run lint && npm run typecheck`. Expected: todo pasa.
- [ ] **Step 5: Navegador.** Dos minutos en el Valle con bots y `?protowasm=sombra&debug`. Expected: `mismatches` 0 y `fallbacks` 0. Luego, con `?protowasm`, comparar `stats.ms / stats.tables` con JS en la misma partida y anotarlo. No tiene que ser más rápido: si cuesta más, se escribe así y queda apagado.

---

### Task 6: Informe automático de cada jugador

**Files:**
- Create: `client/js/net/wasmReport.js`, `test/wasmReport.test.js`
- Modify: `client/js/net/pingMeter.js` (opción `onSample`), `client/js/main.js`, `client/js/core/errorLog.js` (tipo de `report`), `server/clientErrors.js` (`KINDS.medida = 'MEDIDA'`), `test/clientErrors.test.js`

**Interfaces:**
- Consumes: `WasmSim.stats`, `localPlayer.predStats.corrections` y las `stats` de `createWasmUnpack` (Task 5); `window.__errorLog.report`.
- Produces:

```js
export function percentile(values, q) {}  // rango más cercano; null sin valores
export function createWasmReport({ send, now = () => performance.now() }) {}
// → { begin(totals), fps(value), ping(ms), finish(totals, { modo, proto, mapa, calidad, jugador }) }
// totals: { steps, fallbacks, failures, mismatches, corrections, protoMismatches, protoFallbacks }
```

Decisiones:
- Solo existe con `?simwasm` o `?protowasm`. En sombra el jugador predice con JS, así que **los de `=sombra` son el grupo de control** de los de `?simwasm` en la misma partida.
- `begin` va en `matchDrawable()`. `finish`, en `onGameOver` y al salir de la partida; la segunda llamada no hace nada. Con menos de 60 s no se manda.
- Se manda la resta entre `finish` y `begin`; si el simulador es otro, desde cero.
- Campos: `jugador`, `modo`, `proto`, `mapa`, `calidad`, `minutos`, `pasos`, `fallbacks`, `fallas`, `distintos`, `protoDistintos`, `protoFallbacks`, `correcciones`, `correccionesMin`, `pingP50`, `pingP99`, `fpsP50`, `fpsP5`. Son 18 y el servidor admite 24.
- El ping se mide aunque el jugador tenga oculto el contador.

- [ ] **Step 1: Pruebas que fallan:** `percentile([1..100], 0.99) === 99`; dos minutos con 6 correcciones dan `correccionesMin: 3`; «informe al salir» (a los 90 s manda uno, y el fin de partida no manda otro); a los 59 s no manda; cambio de simulador; `onSample` recibe la medida cruda; el servidor escribe `MEDIDA` y sigue rechazando clases desconocidas.
- [ ] **Step 2:** `node --test test/wasmReport.test.js test/clientErrors.test.js`. Expected: fallan las nuevas.
- [ ] **Step 3:** Implementar y repetir, más `test/pingMeter.test.js`. Expected: todo pasa.
- [ ] **Step 4: Navegador.** Práctica con `?simwasm&debug` por más de un minuto y salir. Expected: una línea `MEDIDA` en `logs/errores-<fecha>.log` con `distintos: 0`. Sin parámetros: ninguna.

---

### Task 7: CI, documentos y guía de la sesión

**Files:**
- Create: `docs/PRUEBA_LAN_RUST.md`
- Modify: `.github/workflows/rust.yml`, `docs/MIGRACION_RUST.md`, `CLAUDE.md`, `CAMBIOS.md`, `.claude/skills/cocora-rust-paridad/SKILL.md`, `.claude/skills/cocora-pruebas/SKILL.md`

- [ ] **Step 1: CI.** Agregar `hornearProto.mjs --comprobar`, `vectoresProto.mjs` y su `git diff --exit-code -- cocora-proto/tests/data`, y las pruebas `wasmProto` y `replayRust` (con `--nativo`). En los dos `paths`: `shared/snapshot*.js`, `client/js/net/wasmProto.js`, `tools/replay/**`, `server/room/playerActions.js` y las pruebas nuevas.
- [ ] **Step 2: Guía `docs/PRUEBA_LAN_RUST.md`**, para seguirla sin conocer el código:
  - Preparar: `npm run wasm`; `$env:COCORA_GRABAR='1'; npm start`; reiniciar el servidor entre partidas para tener un archivo por partida.
  - Partidas: 2 Battle Royale con bots (Valle y Malecón), 2 Resurgimiento en el pueblo y 1 en el carguero, con 7 personas o más.
  - Enlaces: la mitad entra con `?simwasm&protowasm` y la otra mitad con `?simwasm=sombra&protowasm=sombra`; se cambian en la tercera partida. Se juega desde el navegador.
  - FPS: un portátil, calidad baja, la misma ruta de 2 minutos con y sin `?simwasm`.
  - Después: `npm run repetir:rust -- <archivo> --nativo` por cada grabación y buscar `MEDIDA` en `logs/`.
- [ ] **Step 3: Tabla de decisión** en `MIGRACION_RUST.md`, con la columna de resultado vacía:

| Criterio | Pasa si |
|---|---|
| Servidor repetible (fase 0) | Las 5 grabaciones: `firstDivergence` nulo |
| Mapa y movimiento bit a bit | Las 5 con `--nativo`: `ok`, con WASM y nativo |
| Predicción | `distintos`, `fallas` y `protoDistintos` en 0 en todos los informes |
| Correcciones | Mediana de `correccionesMin` con `?simwasm` ≤ la de sombra + 1 |
| FPS en calidad baja | `fpsP5` con `?simwasm` ≥ 95 % del que da sin él |
| Plazo | 10 semanas o menos desde el 19-12-2026 |

Los umbrales de correcciones y FPS son propuesta de este plan; el documento solo pide «sin correcciones extra» y «mantiene sus FPS».

- [ ] **Step 4:** Estado y fila 1f-2 en `MIGRACION_RUST.md`, crates en la skill de paridad, `repetir:rust` en Comandos y las filas «Códec en Rust» y «Repetir en Rust» en `CLAUDE.md`, sección nueva en `CAMBIOS.md` y fuera el pendiente de `proneLockTimer`.
- [ ] **Step 5: Cierre del código.** En `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`. Luego `npm run wasm` y `npm run check`. Expected: todo pasa, salvo `botsMalecon` si falla de forma intermitente; se corre solo y se informa. `git status --short server shared` muestra solo `server/clientErrors.js` y `shared/snapshotCodec.js`.

---

### Task 8: Sesión en la LAN y decisión (con el equipo)

No la puede hacer un agente: pide 7 personas y sus equipos. Todo lo anterior se puede aprobar sin ella, pero **la fase 1 no se cierra hasta tenerla**.

- [ ] **Step 1 (equipo):** La sesión de `docs/PRUEBA_LAN_RUST.md`. Expected: 5 archivos en `recordings/` y al menos 7 líneas `MEDIDA` por partida.
- [ ] **Step 2 (agente):** `npm run repetir:rust -- <archivo> --nativo` con cada grabación. Expected: código 0 en las 5. Si una falla, el tick y el campo dicen dónde: se reproduce en una prueba, se corrige y se repite.
- [ ] **Step 3 (agente):** Llenar la tabla de decisión con los datos, sin nombres de personas, y recalcular la estimación de las fases 2 y 3 con lo que tardó la 1.
- [ ] **Step 4 (usuario):** Seguir, ajustar o parar.
