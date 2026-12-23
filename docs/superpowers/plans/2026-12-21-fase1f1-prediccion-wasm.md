# Fase 1f-1: predicción del cliente con el WASM. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El cliente puede predecir y re-simular su movimiento con `paso_jugador` de Rust (WASM) en vez de `stepPlayer` de JS, detrás del interruptor `?simwasm`, con el mismo resultado bit a bit, sin correcciones extra y con los mismos FPS.

**Architecture:**
- **La 1f se parte en dos.**
  - **1f-1 (este plan):** la predicción con el WASM. Es el riesgo de la fase y la prueba que decide si se sigue.
  - **1f-2:** el decodificador de `cocora-proto`. Es independiente y va en su propio plan.
- **El puente tiene tres capas:**
  - `rust/cocora-sim/src/puente.rs`: convierte un objeto de JS aplanado en un registro (tipos, números y textos) a `EstadoJugador`, `Entrada`, `Eventos` y `EstadoVehiculo`, y de vuelta. Es nativo y se prueba con `cargo test`.
  - `rust/cocora-sim/src/cliente.rs`: `SimCliente` guarda un `MapaJugable`, recibe los cambios del mapa y da un paso a partir de un registro. `rust/cocora-wasm/src/cliente.rs` lo envuelve para JS con `wasm_bindgen`.
  - `client/js/net/wasmSim.js`: carga el WASM, codifica y decodifica en búferes que se reutilizan, copia al WASM los cambios del mapa y da `step(state, input, dt, map, options)` con la misma firma y el mismo retorno que `stepPlayer`. Si un valor no se puede representar, o el WASM falla, da ese paso con `stepPlayer` y lo cuenta.
- **El interruptor va en la URL.**
  - `?simwasm` predice con el WASM.
  - `?simwasm=sombra` predice con JS y corre el WASM sobre una copia en cada paso para compararlos: sirve para jugar y medir.
  - Sin el parámetro no cambia nada.
- **Cambio en `shared/`.** `resimulateFromServer` (`shared/physics/reconcile.js`) gana la opción `paso` (por defecto `stepPlayer`) para que el cliente le pase el paso elegido. El servidor no la usa.

**Tech Stack:** Rust (`cocora-sim`, `cocora-wasm`, `wasm-bindgen`), JavaScript del cliente sin empaquetador, `node:test` con `tools/perf/loader.mjs` para importar módulos del cliente.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md):
- fila 1f («`client/js/net/prediction.js` con el WASM detrás de un interruptor; decodificador de `cocora-proto` — Sin correcciones extra y mismos FPS en calidad baja»);
- «Crates»: el cliente usa `cocora-math`, `cocora-map` y `cocora-sim` compilados a WASM;
- la prueba de la fase 1 («Mapa y movimiento idénticos bit a bit: decisión de seguir o parar»).

## Global Constraints

- **Sin el interruptor, el juego es el de hoy.** El WASM se carga con `import()` solo con `?simwasm`. No se baja nada más ni se agrega trabajo al cuadro.
- **`shared/wasm/` no va a git.** Si falta o no carga, sale un aviso en la consola una sola vez y la predicción sigue en JS.
- **Igualdad bit a bit.**
  - Los números pasan en un `Float64Array`, que conserva −0 y NaN. Nunca en JSON.
  - El puente no redondea ni cambia ningún valor.
  - En Rust se sigue la regla de `cocora-rust-paridad`: solo `cocora_math::js`.
- **Qué se toca.**
  - `client/` y la opción `paso` de `shared/physics/reconcile.js`.
  - En Rust, `cocora-sim` y `cocora-wasm`.
  - `server/` no se toca.
- **Rendimiento.**
  - En el bucle no se crean objetos ni arreglos por paso: búferes que se reutilizan (`cocora-desarrollo`).
  - La copia de los cambios del mapa corre una vez por cuadro y no por paso.
- **Nombres.** En JS los identificadores van en inglés y en Rust en español, con `///` que nombra lo que portan. Comentarios en español.
- **Pruebas de Node.**
  - Importan el cliente con `register(new URL('../tools/perf/loader.mjs', import.meta.url))`, como `test/eventosPegados.test.js`.
  - Cargan el WASM como `test/cocoraWasm.test.js`. Sin `shared/wasm/` se saltan (`skip`).
- **Git.** No hacer commit ni push sin que el usuario lo pida.
- **Entorno (Bash de Windows).**
  - `export PATH="$HOME/.cargo/bin:$PATH"`.
  - Nunca dos `cargo` a la vez.
  - Ediciones con scripts de node que fallan si el texto no es único.
- **Cierre.**
  - En `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`.
  - `npm run lint`, `npm run typecheck` y `npm run wasm`.
  - `node --test test/cocoraWasm.test.js test/wasmSim.test.js` y las pruebas de la predicción (`reconcile`, `eventosPegados`).
  - `git status --short server` vacío.

## Review Focus

- **Valores del cliente que Rust no representa igual.** El jugador del cliente no sale de `createPlayerKinematicState`:
  - `downed` son segundos y `stepPlayer` solo mira si es verdadero;
  - `shield` es un número que se compara con `> 0`;
  - faltan claves que JS crea a medio camino;
  - `ridingAttraction` trae `clock` y `destructibleId`;
  - puede llegar un `state` o un `moveMode` que no está en las listas.

  Lo que Rust solo lee se convierte como lo lee JS. Lo que no se puede representar se pasa con `stepPlayer`. Las claves de más quedan como estaban.
  Prueba: «valores del cliente» en `test/wasmSim.test.js` (Task 3).
- **Mapa cambiado antes de crear el de Rust.** Quien entra a mitad de partida ya tiene puertas abiertas, casas, árboles y contenedores destruidos. La primera copia de cambios lo iguala antes del primer paso.
  Prueba: «mapa cambiado antes y después» (Task 3).
- **Sin WASM o con un mapa que no es jugable.** `loadWasmSim` devuelve `null` y `createWasmSim` también devuelve `null`. El juego predice con JS, sin excepciones.
  Prueba: «sin WASM» (Task 3).
- **Un `panic!` dentro del WASM.** Por ejemplo, un tipo de vehículo desconocido. La instancia queda inservible. Se desactiva para el resto de la partida y ese paso, como todos los siguientes, se da con `stepPlayer`, que se comporta como hoy: con un tipo desconocido lanza su propio `TypeError`.
  Prueba: «pánico» (Task 3).
- **Re-simulación con la rueda y con el vehículo.** `resimulateFromServer` copia el paseo con `{ ...ride }` y arma el vehículo desde la fila del servidor. Con `paso: sim.step`, el `probe` queda igual que con JS.
  Prueba: «reconciliación» (Task 3).

---

## Interfaces compartidas

```rust
// cocora-sim/src/puente.rs
pub const T_AUSENTE: u8 = 0; pub const T_NULO: u8 = 1; pub const T_NUM: u8 = 2;
pub const T_BOOL: u8 = 3;    pub const T_TEXTO: u8 = 4; pub const T_OBJETO: u8 = 5;
/// Un objeto de JS aplanado: por campo, su tipo (`typeof`), su número (bits exactos; 0/1 los booleanos) y, si es
/// texto, el índice en `textos`.
pub struct Registro { pub tipos: Vec<u8>, pub nums: Vec<f64>, pub textos: Vec<String> }
pub fn campos_estado() -> Vec<&'static str>;   // CAMPOS_ESTADO de huellaSim.mjs; 'ridingAttraction' (T_OBJETO o no)
                                               // seguido de 'ridingAttraction.cabinIndex', … (las claves de Paseo)
pub fn campos_entrada() -> Vec<&'static str>;  // moveX, moveZ, yaw, pitch, buttons, equipped
pub fn campos_eventos() -> Vec<&'static str>;  // CAMPOS_EVENTOS sin 'vehicle', luego 'vehicle.crashSpeed', …
pub fn campos_vehiculo() -> Vec<&'static str>; // CAMPOS_VEHICULO de huellaSim.mjs
pub fn campos_saltable() -> Vec<&'static str>; // lo que lee findVaultableVehicle: type, x, y, z, heading, vx, vz, id,
                                               // destroyedAt, burnt
pub fn leer_estado(r: &Registro, desde: usize) -> Result<EstadoJugador, String>; // Err nombra el campo
pub fn escribir_estado(e: &EstadoJugador, r: &mut Registro);
pub fn leer_entrada(r: &Registro, desde: usize) -> Result<Entrada, String>;
pub fn leer_eventos(r: &Registro, desde: usize) -> Result<Eventos, String>;   // los tres pegajosos cuentan
pub fn escribir_eventos(ev: &Eventos, r: &mut Registro);
pub fn leer_vehiculo(r: &Registro, desde: usize) -> Result<EstadoVehiculo, String>;
pub fn escribir_vehiculo(v: &EstadoVehiculo, r: &mut Registro);
pub fn leer_saltable(r: &Registro, desde: usize) -> Result<EstadoVehiculo, String>; // el resto, como createVehicleState

// cocora-sim/src/cliente.rs
pub struct SimCliente { /* MapaJugable, búferes */ }
impl SimCliente {
    pub fn nuevo(map_id: &str, seed: f64) -> Option<SimCliente>;
    pub fn colisionadores(&self) -> Vec<f64>;                      // [enabled, minY, maxY] por colisionador, en orden
    pub fn ajustar_colisionadores(&mut self, ids: &[u32], datos: &[f64]); // 3 valores por id
    pub fn reloj(&mut self, t: f64);                               // updateSouthClock; nada fuera del Malecón
    /// Entrada: [estado | entrada | eventos | reloading, hayVehiculo | vehículo? | nSaltables | saltables…].
    /// Salida (en `salida()`): [estado | eventos | vehículo?].
    pub fn paso(&mut self, r: &Registro, dt: f64) -> Result<(), String>;
    pub fn salida(&self) -> &Registro;
}
```

```js
// client/js/net/wasmSim.js
export async function loadWasmSim(url = '/shared/wasm/cocora_wasm.js', bytes = undefined) // → módulo o null
export function createWasmSim(wasm, map, { shadow = false } = {})  // → WasmSim o null
// WasmSim:
//   step(state, input, dt, map, options = {}) → eventos      (la firma y el retorno de stepPlayer)
//   syncMap(map)                       copia enabled/minY/maxY que cambiaron; el reloj va solo (ver Task 3)
//   stats: { steps, fallbacks, failures, mismatches, ms }
//   disabled: boolean                  true tras un fallo del WASM
//   free()                             libera el mapa de Rust
```

---

### Task 1: Puente de datos en Rust

**Files:**
- Create: `rust/cocora-sim/src/puente.rs`
- Modify: `rust/cocora-sim/src/lib.rs`
- Test: `rust/cocora-sim/tests/puente.rs`

**Interfaces:** Produces `puente.rs` (ver «Interfaces compartidas»).

- [ ] **Step 1: Pruebas.**
  - `puente_ida_y_vuelta`: la huella se conserva al ir y volver por el registro (`leer(escribir(x)).valor() == x.valor()`) en:
    - el estado nuevo;
    - el estado en la rueda (`Paseo::entrar(3.0, 1.0, …)`);
    - los eventos nuevos y los eventos con `dive_started`;
    - los 18 tipos de `EstadoVehiculo::nuevo`.
  - `puente_lee_como_js`:
    - `downed` 12,5 → `Some(true)`, 0 → `Some(false)` y ausente → `None`;
    - `shield` `true` → `Some(1.0)`;
    - `ridingAttraction` con `type: 'carousel'` → `None`;
    - un campo ausente del estado que JS crea a medio camino (`swimClimbT`) → `None`.
  - `puente_rechaza`:
    - `state: 'otro'` → `Err` que contiene `"state"`;
    - `moveX` texto → `Err` que contiene `"moveX"`;
    - `phase: 'girando'` → `Err`.
- [ ] **Step 2: Correr.** `cargo test -p cocora-sim --test puente`. Expected: no compila (falta `puente`).
- [ ] **Step 3: Implementar `puente.rs`.**
  - Los nombres de los campos son los de JS en camelCase.
  - Reglas de lectura:
    - `downed` toma la veracidad de JS (`0`, `''`, `null`, `NaN` y `false` → `Some(false)`);
    - `shield` toma un número, y un booleano como 1 o 0;
    - los textos `state`, `moveMode`, `vaultMode` y `phase` deben estar en las listas de `config_datos` (`player_state`, `move_mode`) o en `in`/`enter`/`exit`;
    - `equipped` y `vehicleId` aceptan cualquier texto;
    - la rueda solo se lee si `type` es `'ferris'`.
  - `escribir_*` nunca escribe `downed` ni `shield`, porque Rust no los cambia.
- [ ] **Step 4: Correr.** El mismo comando. Expected: PASS.

### Task 2: `SimCliente` y su envoltura WASM

**Files:**
- Create: `rust/cocora-sim/src/cliente.rs` y `rust/cocora-wasm/src/cliente.rs`
- Modify: `rust/cocora-sim/src/lib.rs`, `rust/cocora-sim/src/mapa.rs` (`MapaJugable::mover_reloj`), `rust/cocora-wasm/src/lib.rs`
- Test: `rust/cocora-sim/tests/cliente.rs`

**Interfaces:**
- Consumes: `puente.rs` de la Task 1.
- Produces:
  - `SimCliente` (ver «Interfaces compartidas»).
  - En WASM, la clase `SimCliente` con `new(mapId, seed)` (lanza si el mapa no es jugable), `campos(que)` (los nombres separados por comas; `que` ∈ `estado`, `entrada`, `eventos`, `vehiculo`, `saltable`), `colisionadores()`, `ajustar_colisionadores(ids, datos)`, `reloj(t)`, `paso(tipos, nums, textos, dt)` (los textos van unidos con `\u0001`; lanza con el `Err`), `salida_tipos()`, `salida_nums()`, `salida_textos()` y `free()`.

- [ ] **Step 1: Pruebas.**
  - `cliente_paso_igual_que_paso_jugador`: en `cocora` y `malecon_rio` (202699), 300 pasos con las entradas de `recorrido.rs` (`Azar` con `SEMILLA_RECORRIDO`, un inicio y sus intenciones). Cada paso va por registro → `SimCliente::paso` → salida, y la huella sale igual que llamando a `paso_jugador` directo. Lo mismo con un conductor (`EstadoVehiculo::nuevo("moto", …)`, `seat` 0) y con un pasajero de la rueda.
  - `cliente_ajusta_colisionadores`: apagar un colisionador con `ajustar_colisionadores` cambia lo que ve `paso` (un jugador sobre una caja cae) y volver a prenderlo lo deshace. `colisionadores()` tiene 3 × `todos().len()` valores.
  - `cliente_reloj`: en `malecon_rio`, `reloj(t)` deja los colisionadores del puente y de la rueda como `MapaUnido::mover_reloj(t)`.
- [ ] **Step 2: Correr.** `cargo test -p cocora-sim --test cliente`. Expected: no compila.
- [ ] **Step 3: Implementar.**
  - `ajustar_colisionadores` cambia `enabled` y el `min_y`/`max_y` de la forma sin reindexar, porque las celdas solo dependen de x y z.
  - La envoltura WASM solo traduce tipos y errores.
- [ ] **Step 4: Correr** las pruebas, y `npm run wasm` y `node --test test/cocoraWasm.test.js`. Expected: PASS, 10/10.

### Task 3: `wasmSim.js` y sus pruebas en Node

**Files:**
- Create: `client/js/net/wasmSim.js` y `test/wasmSim.test.js`
- Modify:
  - `shared/physics/reconcile.js`: opción `paso`;
  - `tools/rust/recorridoSim.mjs` y `tools/rust/recorridoVehiculos.mjs`: opción `paso` (por defecto `stepPlayer`), que no cambia sus vectores.

**Interfaces:**
- Consumes: la clase WASM de la Task 2.
- Produces: `wasmSim.js` (ver «Interfaces compartidas») y `resimulateFromServer(…, { paso })`.

- [ ] **Step 1: Pruebas** (`test/wasmSim.test.js`, con `skip` sin WASM).
  - **«recorridos por el puente»:** `recorridoSim(map, SEMILLA_RECORRIDO, false, { paso: sim.step })` da las mismas líneas que sin `paso`, en `cocora` y `carguero`. Lo mismo `recorridoVehiculos` en `malecon_rio`. `stats.fallbacks` y `stats.failures` quedan en 0.
  - **«valores del cliente»:**
    - con `downed = 12.5`, `shield = true`, sin `swimClimbT`, y con `ridingAttraction` con `clock` y `destructibleId`, el estado tras 50 pasos es igual al de `stepPlayer`;
    - `clock` y `destructibleId` siguen en el objeto;
    - con `state = 'otro'`, el paso cuenta un `fallback` y deja lo mismo que `stepPlayer`.
  - **«mapa cambiado antes y después»:**
    - en `carguero`, `destroyContainers(map, [0, 3])` y 200 colisionadores apagados al azar (`createRNG(5)`) antes de `createWasmSim`, y otros 200 después, seguidos de `syncMap`;
    - el recorrido por el puente da lo mismo que `stepPlayer` sobre ese mapa;
    - en `malecon_rio`, `map.updateSouthClock(37.5)` después de crearlo da lo mismo.
  - **«sin WASM»:** `loadWasmSim('/no/existe.js')` → `null`, y `createWasmSim(wasm, { mapId: 'no_existe' })` → `null`.
  - **«pánico»:** un conductor (`seat` 0) en un vehículo con `type: 'ovni'`. Entonces:
    - `sim.step` deja `disabled === true` y `failures === 1`;
    - lanza el mismo `TypeError` que `stepPlayer`;
    - el paso siguiente, ya con un tipo válido, lo da `stepPlayer`.
  - **«reconciliación»:** `resimulateFromServer` con `paso: sim.step` deja el mismo `probe` que sin `paso`. Se prueba con un pasajero de la rueda en la fase `in` (con `clock`) y con un conductor con `vehicleSnap`.
  - **«sombra»:** con `{ shadow: true }`, `step` usa `stepPlayer` para el estado real. Si se agrega a propósito un error de 1 bit en la salida del WASM, `mismatches` sube a 1.
- [ ] **Step 2: Correr.** `node --test test/wasmSim.test.js`. Expected: FAIL (falta `wasmSim.js`).
- [ ] **Step 3: Implementar.**
  - **Codificación.**
    - Los nombres de los campos salen de `campos()` una sola vez.
    - `tipos`, `nums` y `textos` se reutilizan.
    - Se escriben de vuelta solo los campos del puente:
      - la rueda, solo `lx`, `lz` y `seated`, sobre el mismo objeto;
      - el vehículo, sobre `options.vehicle`;
      - los eventos, sobre `options.eventsOut` o sobre uno nuevo de `createStepEvents()`.
  - **El reloj.** `createWasmSim` envuelve `map.updateSouthClock` para que avise a `reloj(t)` con el mismo `t`.
  - **`syncMap`.** Compara `enabled`, `minY` y `maxY` de `map.colliders.allColliders` con la última copia y manda solo lo distinto. La primera copia sale de `colisionadores()` de Rust. Si el número de colisionadores no coincide, `createWasmSim` devuelve `null`.
  - **Fallos.**
    - Un `Err` del puente da ese paso con `stepPlayer` y suma `fallbacks`.
    - Una excepción de la instancia la desactiva, suma `failures` y da el paso con `stepPlayer`.
  - **Sombra.** Codifica el resultado de JS y lo compara bit a bit con la salida del WASM. La primera diferencia sale en la consola, con el nombre del campo.
- [ ] **Step 4: Correr.** `node --test test/wasmSim.test.js test/eventosPegados.test.js` y las pruebas de la reconciliación (`grep -l resimulateFromServer test/*.test.js`). Expected: PASS. También `node tools/rust/vectoresSim.mjs --traza` y `git diff --exit-code -- rust/cocora-sim/tests/data`: los vectores no cambian.

### Task 4: Interruptor en el cliente y medición

**Files:**
- Modify:
  - `client/js/main.js`: crear y liberar `wasmSim` con el mapa;
  - `client/js/player/controller.js`: el paso elegido y `syncMap` una vez por cuadro;
  - `client/js/net/prediction.js`: `paso` y el contador de correcciones;
  - el lugar donde `?debug` arma `window.__cocoro`.

**Interfaces:** Consumes: `loadWasmSim`, `createWasmSim` y `WasmSim` de la Task 3.

- [ ] **Step 1: Integrar.**
  - Con `?simwasm` o `?simwasm=sombra`, `buildMatchMap` carga el WASM y crea `localPlayer.wasmSim` dentro de la pantalla de carga, con el texto «Preparando la simulación…».
  - Al cambiar de mapa se llama `free()`.
  - El controlador usa `this.wasmSim.step` en vez de `stepPlayer` cuando hay `wasmSim` sin sombra y no está `disabled`. En sombra lo usa siempre, porque `step` ya da el resultado de JS.
  - `reconcileWithServer` pasa `paso` igual.
  - `prediction.js` cuenta `this.predStats.corrections` cada vez que `errDist ≥ 0.015`.
  - Con `?debug`, `window.__cocoro.simWasm()` devuelve `{ mode, stats, corrections, buildMs }`.
- [ ] **Step 2: Verificar en el navegador** (skill `cocora-pruebas`, con el panel visible). En Práctica, con `?simwasm=sombra&debug`:
  - en el Valle, 2 minutos andando, saltando, deslizando, nadando y saltando cercas;
  - en el Malecón, la rueda (con `ir <cx> <cz>` hasta la Luna del Río, cuyo sitio está en `map.attractions.ferris`) y un carro (`carro tesla`), saltando un capó.

  Expected: `mismatches` 0, `failures` 0 y `fallbacks` 0.
- [ ] **Step 3: Medir** en calidad baja, con el mismo recorrido de 60 s y tres veces cada modo (sin parámetro y con `?simwasm`):
  - mediana de FPS;
  - `corrections` por minuto;
  - ms por paso (`stats.ms`);
  - `buildMs` del mapa de Rust en el Valle y el Malecón.

  Expected: FPS dentro del 3 % y `corrections` sin aumento. Si no se cumple, se para y se reporta: es la prueba de salida.
- [ ] **Step 4: Correr.** `npm run lint`, `npm run typecheck` y las pruebas de la Task 3. Expected: PASS.

### Task 5: CI, documentación y cierre

**Files:**
- Modify:
  - `.github/workflows/rust.yml`: corre `node --test test/wasmSim.test.js` después de `cocoraWasm`, y sus rutas suman `client/js/net/wasmSim.js` y `shared/physics/reconcile.js`;
  - `docs/MIGRACION_RUST.md`, `CAMBIOS.md` y `CLAUDE.md`;
  - las skills `.claude/skills/cocora-rust-paridad/SKILL.md` y `.claude/skills/cocora-arquitectura/SKILL.md`.

- [ ] **Step 1: Documentación.**
  - `MIGRACION_RUST.md`:
    - el Estado;
    - la fila 1f partida en 1f-1 (hecha, con la medición) y 1f-2 (decodificador);
    - la sección «Fase 1f-1», con la tabla de FPS, correcciones y ms;
    - la prueba con gente: una sesión en la LAN con `?simwasm=sombra`, con `mismatches` en 0. Le toca al equipo.
  - `CAMBIOS.md`: sección nueva.
  - `CLAUDE.md`:
    - la fila de `playerController.js` suma que un campo nuevo del estado va también en `puente.rs`;
    - una fila nueva: «Predicción con WASM (`client/js/net/wasmSim.js`, `cocora-sim/src/puente.rs` y `cliente.rs`)», con su prueba `wasmSim`;
    - en «Comandos» o en la línea de la URL: `?simwasm` y `?simwasm=sombra`.
  - Skills: el puente y el interruptor.
- [ ] **Step 2: Cierre.** Todas las comprobaciones de «Global Constraints». Expected: todo pasa, `server/` sin cambios y los vectores de `rust/` sin cambios.

## Lo que queda después

- **1f-2:** `cocora-proto`, el decodificador de instantáneas igual a `snapshotCodec.js` y `snapshotBinary.js`, con su WASM detrás del mismo interruptor.
- **Prueba de salida de la fase 1:**
  - la sesión con gente con `?simwasm=sombra`;
  - las 5 partidas grabadas de la fase 0;
  - con eso, la decisión de seguir a la fase 2.
- **Menores de la 1e-2:**
  - la corrida con una cresta para los carros de tierra en el Valle;
  - el caso `seat` 0 del tipo de vehículo desconocido, que la Task 3 cubre desde JS.
