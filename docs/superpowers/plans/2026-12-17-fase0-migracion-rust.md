# Fase 0 de la migración a Rust: preparación en Node — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar el servidor de Node listo para la migración: sin acumulación de `world_tick` en clientes con la red congestionada, con azar y reloj de sala reproducibles, con un grabador y un reproductor de partidas, y con el workspace de Cargo creado.

**Architecture:** La sala (`GameRoom`) gana tres costuras: `random()`, `now()` y un grabador opcional. En vivo y sin grabar se comportan igual que hoy (`Math.random`, `Date.now`), así que las pruebas que reemplazan esas funciones siguen valiendo. Al grabar, la sala usa un generador con semilla y cada entrada y cada tick quedan en un archivo NDJSON comprimido que el reproductor vuelve a ejecutar comparando un resumen del estado tick a tick.

**Tech Stack:** Node ≥ 18.14 (ESM), Socket.IO 4, `node:test`, `node:zlib`; Rust estable con Cargo.

**Spec:** Plan de migración del servidor de CocoraStrike a Rust (Claude Doc, https://claude.ai/artifact/DUNrDjnRSUs4uELK3D4w8C), secciones «Paridad y pruebas» y «Fases de migración · Fase 0».

## Global Constraints

- Sin grabar, el comportamiento del juego no cambia: `random()` cae en `Math.random()` y `now()` en `Date.now()` en cada llamada (las pruebas que reemplazan `Math.random`/`Date.now` siguen funcionando).
- El grabador se activa solo con la variable de entorno `COCORA_GRABAR=1`; sin ella no se escribe nada en disco.
- Un error del grabador (disco lleno, carpeta sin permisos) nunca detiene ni ralentiza la partida: se avisa una vez por consola y se deja de grabar.
- Archivos LF en el repo salvo los que ya son CRLF (`server/room/bots.js`, `combat.js`, `lobby.js`, `shared/protocol.js`, `shared/config.js`, `server/index.js`): se editan conservando CRLF.
- Comentarios y textos en español, como el resto del código.
- Tick del servidor: `TICK_RATE = 20` (`server/room/constants.js`), sin cambios.

## Review Focus

- Un jugador que se desconecta mientras su conexión está congestionada: la puerta de envío debe olvidarlo (sin fugas) y no mandarle un keyframe al aire.
- Un cliente congestionado durante muchos ticks: al recuperarse recibe exactamente un keyframe, no uno por cada tick perdido.
- Grabación con una reconexión (reanudar con ficha) en mitad de la partida: el reproductor la aplica igual que el vivo.
- Navmesh de bots que llega en un tick distinto en vivo y al reproducir: el reproductor fuerza el tick grabado.
- Carpeta de grabaciones sin permiso de escritura: la partida sigue sin errores.

---

### Task 1: Cola de envío con control de congestión

**Files:**
- Create: `server/room/sendGate.js`
- Modify: `server/gameRoom.js` (`emitWorldTick`, `removePlayer`, constructor), `server/connections.js` (dar a la sala la búsqueda de sockets), `server/index.js` (`/health?perf` expone `net`)
- Test: `test/sendGate.test.js`

**Interfaces:**
- Produces:
  - `isCongested(socket, { maxPackets = 8, maxBytes = 65536 } = {}) -> boolean`: `true` si `socket.conn.writeBuffer.length > maxPackets` o `socket.conn.transport.socket.bufferedAmount > maxBytes` (WebSocket). Sin socket o sin esos campos: `false`.
  - `class SendGate { constructor({ isCongested = isCongested } = {}); split(ids: string[], socketOf: (id) => Socket|null): { skip: string[], recovered: string[] }; forget(id: string): void; stats(): { congested: number, skippedTicks: number } }`. Un id pasa a `skip` mientras esté congestionado; el primer tick que deja de estarlo aparece una sola vez en `recovered`.
  - `GameRoom.setSocketLookup(fn: (playerId) => Socket|null): void`; `room.sendGate: SendGate`.

- [ ] **Step 1: Write the failing tests** (`test/sendGate.test.js`)
  - `isCongested`: `{conn:{writeBuffer:new Array(9)}}` → `true`; 8 → `false`; `{conn:{writeBuffer:[], transport:{socket:{bufferedAmount:70000}}}}` → `true`; `null` → `false`.
  - `SendGate`: con un `isCongested` falso controlado, tres ticks congestionado → `skip` contiene el id los tres; al cuarto (libre) `recovered` = `[id]`; al quinto `recovered` = `[]`. `stats().skippedTicks === 3`.
  - `forget(id)` estando congestionado → al liberarse no aparece en `recovered`.
  - Integración con `GameRoom` y un io falso que registra `except`/`to`: un humano congestionado no recibe el diferencial (`except` lo incluye) ni nada por `to`; al liberarse recibe un mensaje con `k` (keyframe) por `to`.
- [ ] **Step 2: Run** `node --test test/sendGate.test.js` — Expected: FAIL (módulo no existe).
- [ ] **Step 3: Implement** `sendGate.js`; en `emitWorldTick` calcular `split` sobre los humanos solo si hay búsqueda de sockets (`this._socketOf`) e `io.except` existe; `except` = pendientes ∪ `skip`; `recovered` se suma a los pendientes de keyframe. `removePlayer` llama `sendGate.forget(id)`. En `connections.js`, `room.setSocketLookup((id) => socketOf.get(id) ?? null)`. `/health?perf` añade `net: room.sendGate.stats()`.
- [ ] **Step 4: Run** `node --test test/sendGate.test.js test/connections.test.js test/snapshotCodec.test.js` — Expected: PASS.
- [ ] **Step 5: Commit** (solo cuando el usuario diga «comitea») `Servidor: no acumula world_tick en conexiones congestionadas`.

### Task 2: Azar de sala con semilla

**Files:**
- Modify: `server/gameRoom.js`, `server/room/{airdrops,botNav,botTactics,bots,combat,drones,dummies,explosives,lobby,loot,playerActions,storm,teams,wildlife}.js`
- Test: `test/roomRandom.test.js`

**Interfaces:**
- Produces: `GameRoom.prototype.random() -> number` en [0, 1): `this.rng ? this.rng() : Math.random()`. `GameRoom.prototype.setRandomSeed(seed: number): void` → `this.rng = createRNG(seed)` (`shared/math.js`), `this.randomSeed = seed`. `setRandomSeed(null)` vuelve a `Math.random`.
- Consumes: `createRNG(seed)` de `shared/math.js`.

- [ ] **Step 1: Write the failing tests**
  - `setRandomSeed(7)`: los 5 primeros `room.random()` son iguales a los de `createRNG(7)`.
  - Sin semilla, con `Math.random` reemplazado por `() => 0.25`, `room.random() === 0.25`.
  - Guarda de código: ningún archivo de `server/room/*.js` ni `server/gameRoom.js` contiene `Math.random` fuera de comentarios (leer el texto y quitar `//…` y `/*…*/`).
- [ ] **Step 2: Run** `node --test test/roomRandom.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.** En métodos: `Math.random()` → `this.random()`. Funciones de `shared/` que aceptan `rng` (`randomCharacter`, `randomParachute`, `buildAirdropContents`, `createInitialStorm`) reciben `() => this.random()`. Funciones sueltas del módulo (p. ej. `randomWeaponSkins` en `gameRoom.js`) reciben `rng` como parámetro.
- [ ] **Step 4: Run** `npm test` — Expected: las mismas pruebas que pasaban antes siguen pasando (comparar con la lista base del inicio).
- [ ] **Step 5: Commit** `Sala: azar con semilla opcional (preparación de repeticiones)`.

### Task 3: Reloj de sala

**Files:**
- Modify: `server/gameRoom.js`, `server/room/{airdrops,bots,combat,drones,lobby,mapLoad,placedExplosives,playerActions,resurgence,teams,vehicleWeapons,vehicles,wildlife}.js`
- Test: `test/roomClock.test.js`

**Interfaces:**
- Produces: `GameRoom.prototype.now() -> number` (ms): `this.clock ? this.clock() : Date.now()`. `GameRoom.prototype.setClock(fn: (() => number) | null): void`.

- [ ] **Step 1: Write the failing tests**
  - `setClock(() => 1234)` → `room.now() === 1234`; sin reloj y con `Date.now` reemplazado → devuelve el reemplazo.
  - Guarda de código: sin `Date.now()` en `server/room/*.js` ni en `server/gameRoom.js`, salvo la lista permitida: el programador del tick (`_tickClockMs` al crear y al resincronizar) y `logTickError`.
  - Determinismo: dos salas con la misma semilla, el mismo reloj manual (+50 ms por tick) y la misma receta (2 humanos falsos, 6 bots, `startGame`, 400 ticks llamando `tick()`) terminan con `JSON.stringify(room.serializePlayers())` idéntico.
- [ ] **Step 2: Run** `node --test test/roomClock.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.** `Date.now()` → `this.now()` en métodos, incluidos los valores por defecto `now = Date.now()` → `now = this.now()`. Funciones sueltas (`isAimingForOthers`, `serializeVehicle`) reciben `now` de quien las llama.
- [ ] **Step 4: Run** `npm test` — Expected: igual que la lista base.
- [ ] **Step 5: Commit** `Sala: reloj propio (preparación de repeticiones)`.

### Task 4: Grabador de partidas

**Files:**
- Create: `server/recording/matchRecorder.js`, `server/recording/stateDigest.js`
- Modify: `server/connections.js` (registrar entradas), `server/gameRoom.js` (tick y nav), `server/room/lobby.js` (empezar y cerrar), `server/index.js` (`COCORA_GRABAR`), `.gitignore` (`recordings/`)
- Test: `test/matchRecorder.test.js`

**Interfaces:**
- Produces:
  - `stateDigest(room) -> string`: sha1 (hex) del JSON de los jugadores ordenados por id con `id, x, y, z, yaw, hp, armor, alive, downed, equipped`, más `phase`, `loot.size`, `aliveCount`.
  - `class MatchRecorder { constructor({ dir: string, onError?: (err) => void }); begin(header: object): void; input(ev: string, playerId: string|null, data: any): void; tick(index: number, ms: number, tickTime: number, navReady: boolean, digest: string): void; close(): Promise<string|null> }`. Formato: NDJSON comprimido con gzip, una línea por registro: `{k:'h', v:1, seed, mapId, ...header}`, `{k:'i', t, ms, ev, id, d}`, `{k:'t', t, ms, tt, nav, dg}`. Nombre: `recordings/AAAA-MM-DD_HH-MM-SS_<mapId>.cocorarec.gz`.
  - `GameRoom.prototype.recordInput(ev, playerId, data): void` (no hace nada sin grabador). `room.recordingDir: string|null`.
- [ ] **Step 1: Write the failing tests**
  - Con `recordingDir` temporal: `startGame` crea el grabador y llama `setRandomSeed` con una semilla que queda en la cabecera; 10 ticks y 3 entradas → al cerrar, el archivo descomprimido tiene 1 `h`, 3 `i` y 10 `t` en orden.
  - Sin `recordingDir`: no se crea archivo ni grabador.
  - Carpeta sin permiso: la partida sigue, `onError` se llama una vez y `recorder` queda en `null`.
  - `stateDigest` cambia si cambia la `hp` de un jugador y no cambia al reordenar `players`.
- [ ] **Step 2: Run** `node --test test/matchRecorder.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.** El grabador empieza en `startGame` (antes de cualquier azar de la partida) y cierra al volver al lobby. La cabecera lleva lo que el reproductor necesita para rehacer la sala: semilla de azar, `seed`/`mapId` del mapa, modo y configuración (equipos, resurgimiento, bots), y los participantes con `id`, nombre, `isBot`, equipo, aspecto y equipamiento. Las entradas se registran en los envoltorios `play`/`host` de `connections.js` con los datos ya saneados, más `JOIN_LOBBY`, reanudar y desconexión. En `runScheduledTicks`, tras cada `tick()`: `recorder.tick(...)` con `navReady = !!this.botNav?.()` (el getter de `bots.js` línea ~241).
- [ ] **Step 4: Run** `node --test test/matchRecorder.test.js` y `npm test` — Expected: PASS / igual que la base.
- [ ] **Step 5: Commit** `Grabador de partidas (COCORA_GRABAR=1)`.

### Task 5: Reproductor de partidas

**Files:**
- Create: `tools/replay/replayMatch.mjs` (biblioteca + CLI), `package.json` script `"repetir": "node tools/replay/replayMatch.mjs"`
- Test: `test/replayMatch.test.js`

**Interfaces:**
- Consumes: el formato de Task 4, `room.setRandomSeed`, `room.setClock`, `stateDigest`.
- Produces: `replayRecording(path: string, { onTick? }) -> Promise<{ ticks: number, firstDivergence: null | { tick: number, expected: string, got: string } }>`. CLI: `npm run repetir -- <archivo>` imprime `OK: N ticks idénticos` o el primer tick distinto y sale con código 1.
- [ ] **Step 1: Write the failing test:** grabar una partida sintética en un directorio temporal (2 humanos falsos, 6 bots, entradas de movimiento y disparo guionizadas, una desconexión con reanudación a mitad, 400 ticks con reloj manual) y reproducirla: `firstDivergence === null`, `ticks === 400`. Una segunda prueba altera una entrada del archivo y espera `firstDivergence.tick` igual al tick alterado o posterior.
- [ ] **Step 2: Run** `node --test test/replayMatch.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.** Sala con io y sockets falsos; rehacer participantes desde la cabecera; `setRandomSeed`, reloj fijado al `ms` de cada registro; aplicar las entradas en orden llamando a los mismos métodos de la sala que `connections.js`; navegación: un `NavService` real que construye la malla antes de empezar, envuelto para que `getNav` devuelva `null` hasta el primer tick grabado con `nav: true`.
- [ ] **Step 4: Run** `node --test test/replayMatch.test.js` — Expected: PASS.
- [ ] **Step 5: Commit** `Reproductor de partidas grabadas (npm run repetir)`.

### Task 6: Workspace de Cargo y primer crate con paridad

**Files:**
- Create: `rust/Cargo.toml` (workspace), `rust/cocora-math/{Cargo.toml,src/lib.rs,tests/rng_paridad.rs,tests/data/rng.json}`, `tools/rust/vectoresRng.mjs`, `.github/workflows/rust.yml`, `rust/.gitignore` (`target/`)
- Test: `rust/cocora-math/tests/rng_paridad.rs`

**Interfaces:**
- Produces: `cocora_math::Mulberry32 { fn new(seed: u32) -> Self; fn next_f64(&mut self) -> f64 }`, idéntico a `createRNG` de `shared/math.js`. Es el primer ladrillo de `cocora-math` en la fase 1.
- [ ] **Step 1:** `tools/rust/vectoresRng.mjs` escribe `rng.json` con las semillas `[0, 1, 7, 42, 1337, 4294967295]` y los 1.000 primeros valores de cada una.
- [ ] **Step 2: Write the failing test** `rng_paridad.rs`: para cada semilla, los 1.000 valores son iguales bit a bit (`to_bits()`) a los del JSON.
- [ ] **Step 3: Run** `cargo test --manifest-path rust/Cargo.toml` — Expected: FAIL (no compila).
- [ ] **Step 4: Implement** `Mulberry32` con aritmética `u32` envolvente (`wrapping_add`, `wrapping_mul`) que reproduce `Math.imul` y los desplazamientos sin signo de JS.
- [ ] **Step 5: Run** `cargo test`, `cargo clippy -- -D warnings`, `cargo build --target wasm32-unknown-unknown -p cocora-math` — Expected: PASS y compilación limpia.
- [ ] **Step 6:** `.github/workflows/rust.yml`: en PR y push que toquen `rust/**`, ejecuta fmt, clippy, test y la compilación `wasm32`.
- [ ] **Step 7: Commit** `Workspace de Rust: cocora-math con el generador de Node bit a bit`.

## Cierre de la fase (requiere a las personas del equipo)

- Grabar 5 partidas reales en la LAN con `COCORA_GRABAR=1` (Battle Royale con bots ×2, Resurgimiento pueblo ×2, carguero ×1) y correr `npm run repetir -- recordings/<archivo>` en cada una. Expected: `OK` en las 5 (prueba de salida de la fase 0).
- Comparar `/health?perf` (`net.skippedTicks`) y el ping p99 de una sesión de 7 jugadores antes y después de la Task 1.

## Fuera de esta fase

- El horneado de los datos de mapas a binario pasa a la fase 1: su formato lo decide `cocora-map`.
