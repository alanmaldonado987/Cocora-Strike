# Vehículos de tierra — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bicicleta, moto TTR y Hummer conducibles, con pasajeros que disparan, daño, explosión y puntos de aparición fijos.

**Architecture:** Un controlador de vehículo compartido y determinista (`shared/physics/vehicleController.js`) que el
conductor mueve con sus entradas de siempre (`PLAYER_INPUT`): `stepPlayer` le delega cuando el jugador está en el
estado `VEHICLE`. El cliente predice y el servidor corrige por el mismo camino que al caminar; los demás ven los
vehículos en una sección nueva de `world_tick`. Modelos por código.

**Tech Stack:** JavaScript ESM, three.js (cliente), Node + Socket.IO (servidor), `node --test`, Playwright (arnés
`tools/fp_shots.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-03-vehiculos-tierra-design.md`

## Global Constraints

- Lo compartido (`shared/`) sin three.js ni DOM; `// @ts-check` y pasa `npm run typecheck`.
- `npm run check` (lint + typecheck + tests) en verde al terminar cada tarea.
- Presupuesto de red < 30 KB/s por cliente con 2 humanos y bots.
- Sin asignar memoria por paso en la física del vehículo (como `test/playerZeroAlloc.test.js`).
- Mismo `SIM_DT` (`shared/config.js`) y mismas entradas (`moveX`, `moveZ`, `yaw`, `pitch`, `buttons`) que el jugador.
- Cifras del spec: bici 1 plaza ≈ 9 m/s sin vida propia; moto 2 plazas ≈ 24 m/s, vida 350; Hummer 4 plazas ≈ 21 m/s,
  vida 1500, balas ×0,4, explosivos ×2,5; vadeo Hummer 1 m, moto 0,6 m, bici 0,5 m; explosión radio 6 m; carcasa 20 s;
  bajar a más de 8 m/s hace daño; enderezar = mantener E 1,5 s; ≈ 14 puntos de aparición.
- Teclas: E subir/bajar, B cambiar de asiento (nueva, configurable), Espacio freno de mano, Shift turbo.
- Archivos del repo del dispositivo en CRLF; entregar con el flujo de siempre (copias CRLF + `device_commit_files`).
- Textos de la interfaz y comentarios en español.
- Commits: los pasos "Commit" marcan el corte de cada tarea; en el repo de Dairo solo se comitea cuando él lo pide (se entrega sin comitear).
- Los bots no conducen (fuera de alcance); les disparan a los ocupantes como a cualquier jugador (Tarea 10 cubre el impacto).

## Review Focus

1. **Río hondo:** meterse a más profundidad que el vadeo → el vehículo se para (no se hunde bajo el lecho ni flota) y los
   ocupantes pueden bajar nadando. Test en Tarea 2.
2. **Conductor que muere o se desconecta conduciendo** → el vehículo frena solo hasta parar y el asiento queda libre.
   Test en Tarea 5.
3. **Bajar con el lado bloqueado** (pared, árbol u otro vehículo) → sale por el otro lado o por arriba, nunca dentro
   de un obstáculo. Test en Tarea 4.
4. **Dos jugadores piden el mismo asiento a la vez** → uno entra, el otro va al siguiente libre o no entra. Test en
   Tarea 5.
5. **Borde del mapa y puentes:** el vehículo no sale del mapa (`WORLD_HALF`) y cruza los puentes por encima (usa
   `getGroundHeightAt`, no solo el terreno). Test en Tarea 3.

---

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `shared/vehicles.js` (nuevo) | `VEHICLE_TYPES`, `VEHICLE_SPAWNS`, geometría de asientos y salidas (puro) |
| `shared/physics/vehicleController.js` (nuevo) | Estado y paso de física del vehículo (puro, determinista) |
| `shared/physics/playerController.js` | `stepPlayer` delega en el vehículo en `PLAYER_STATE.VEHICLE` |
| `shared/physics/reconcile.js` | Campos del vehículo en la reconciliación |
| `shared/config.js` | `PLAYER_STATE.VEHICLE`, botón de entrada `SEAT` no hace falta (B va por mensaje) |
| `shared/protocol.js`, `server/validation.js`, `server/index.js` | Mensajes `VEHICLE_*` |
| `server/room/vehicles.js` (nuevo) | Vehículos del mundo: aparecer, subir/bajar/asiento/enderezar, paso sin conductor, choques entre entidades, daño y explosión |
| `shared/snapshotCodec.js`, `shared/snapshotBinary.js` | Sección `vehicles` de `world_tick` |
| `client/js/world/vehicleModels.js` (nuevo) | Modelos por código (plantillas, ruedas y manubrio animables) |
| `client/js/world/vehicles.js` (nuevo) | Vehículos en la escena: crear, interpolar, animar ruedas, carcasa |
| `client/js/player/vehicleDriving.js` (nuevo) | Métodos del jugador local: subir/bajar, predicción, cámara, HUD |
| `client/js/player/soldierAvatar.js`, `viewmodel.js` | Pose sentada (3ª persona) y manos al volante (1ª) |
| `server/room/combat.js`, `server/room/explosives.js`, `server/room/lagCompensation.js` | Impactos y explosiones contra vehículos |
| `client/js/audio/audio.js` | Motor, derrape, choque, pedaleo |

---

### Task 1: Datos de los vehículos y geometría de asientos

**Files:**
- Create: `shared/vehicles.js`
- Test: `test/vehicles.test.js`

**Interfaces:**
- Produces:
  - `VEHICLE_TYPES: Record<'bicycle'|'moto'|'hummer', VehicleType>` con `{ id, name, seats: {x,y,z, driver:boolean, canShoot:boolean, exitSide:-1|1}[], length, width, height, bodyCircles: {z:number, r:number}[], wheels: {x,z,r}[], wheelBase, maxSpeed, maxReverse, accel, brake, steerMax, steerAtSpeed, grip, handbrakeGrip, maxSlope, wadeDepth, maxHp (null en la bici), bulletMult, explosiveMult, boost: {mult, sec, cooldownSec} | null, mass }`. Ejes del vehículo: +Z adelante, +X izquierda del conductor (rumbo 0 = mira a +Z).
  - `VEHICLE_SPAWNS: {type, x, z, heading}[]` (14 puntos; ver spec §6).
  - `seatWorldPos(veh: {x,y,z,heading,pitch,roll}, type: VehicleType, seat: number, out: {x,y,z}): {x,y,z}`
  - `exitCandidates(veh, type, seat, out: {x,y,z}[]): number` — escribe en `out` las salidas en orden de preferencia (lado del asiento, lado contrario, delante, detrás, arriba) y devuelve cuántas.

- [ ] **Step 1: Write the failing test** — `test/vehicles.test.js`:
  - `tipos: plazas, velocidades y vidas del spec` → `seats.length` 1/2/4, `seats.filter(s=>s.driver).length === 1`, `maxSpeed` ≈ 9/24/21 (±1), `maxHp` null/350/1500, Hummer `bulletMult 0.4` y `explosiveMult 2.5`, `wadeDepth` 0.5/0.6/1.0, en la bici y la moto el conductor no dispara y en la moto el asiento 1 sí, en el Hummer 1–3 disparan.
  - `puntos de aparición: 14, dentro del mapa y fuera del agua` → `VEHICLE_SPAWNS.length === 14`, `|x|,|z| < WORLD_HALF - 20`, y con `generateCocoraMap(DEFAULT_MAP_SEED)` (como en `test/natureColliders.test.js`) `getWaterDepthAt(map,x,z) === 0` en cada uno; al menos 3 Hummer, 4 motos, 3 bicis.
  - `asientos en el mundo siguen el rumbo` → con `heading = Math.PI/2` el asiento delantero queda en +X respecto al centro; `exitCandidates` devuelve 5 y la primera está a ≥ `width/2 + 0.5` del centro, del lado `exitSide` del asiento.
- [ ] **Step 2:** `node --test test/vehicles.test.js` → FAIL (módulo inexistente).
- [ ] **Step 3: Implementar `shared/vehicles.js`** con las cifras del spec; los puntos de aparición junto a POIS (`shared/map/pois.data.js`), puentes (`BRIDGE_Z_COORDS`) y caminos.
- [ ] **Step 4:** `node --test test/vehicles.test.js` → PASS; `npm run typecheck` → sin errores.
- [ ] **Step 5:** Commit `feat(vehiculos): tipos, asientos y puntos de aparición`.

### Task 2: Física del vehículo (terreno, motor, agarre, agua, aire)

**Files:**
- Create: `shared/physics/vehicleController.js`
- Test: `test/vehicleController.test.js`

**Interfaces:**
- Consumes: `VEHICLE_TYPES` (Tarea 1).
- Produces:
  - `createVehicleState(type: string, x, y, z, heading): VehicleState` — `{ type, x, y, z, heading, vx, vy, vz, yawRate, pitch, roll, onGround, speed, steer, boostT, boostCd, flipped, flipT, engine, hp, wheelSpin }` (numéricos, sin objetos anidados).
  - `stepVehicle(veh: VehicleState, input: {moveX, moveZ, buttons} | null, dt: number, map, ev: VehicleEvents): VehicleEvents` — `input` null = sin conductor (suelta acelerador y frena suave).
  - `createVehicleEvents(): { crashSpeed: number, landedSpeed: number, drowned: boolean, flippedNow: boolean }` y `resetVehicleEvents(ev)`.
  - `VEHICLE_CARRY_FIELDS: readonly string[]` — campos internos que no viajan en el snapshot (`steer`, `boostT`, `boostCd`, `flipT`, `yawRate`).
- Modelo: ver spec §2 (alturas por rueda con `map.getGroundHeightAt(x, z, y)` → cabeceo/alabeo suavizados; aire con `MOVEMENT_CONFIG.gravity`; agarre lateral amortiguado con `grip` o `handbrakeGrip` si `buttons & JUMP`; turbo con `SPRINT`; pendiente > `maxSlope` sin tracción; profundidad > `wadeDepth` → `engine = false`, frena a 0, `ev.drowned = true`).

- [ ] **Step 1: Write the failing test** — mapas falsos (plano, rampa, escalón de agua) con `getGroundHeightAt`, `getTerrainHeightAt`, `isInWater`, `getFloorBelowY`, `colliders.queryNear() → []`:
  - `acelera hasta su máxima y no la pasa` (Hummer, `moveZ=1`, 20 s → `speed` entre 0.9 y 1.0 × `maxSpeed`).
  - `frena y da reversa` (`moveZ=-1` desde 15 m/s → para y luego `speed` < 0 sin pasar `maxReverse`).
  - `gira menos a alta velocidad` (rumbo girado en 1 s a 5 m/s > a 20 m/s).
  - `freno de mano: derrapa` (velocidad lateral con `JUMP` > 2× sin `JUMP` tras el mismo giro).
  - `sin conductor se detiene` (`input=null` desde 15 m/s → `speed < 0.1` antes de 6 s).
  - `sigue el terreno: en rampa se inclina y no se entierra` (`pitch` ≈ ángulo de la rampa ±0.05; `y ≥ suelo - 0.02`).
  - `cuesta muy empinada: resbala` (pendiente 40° moto/bici → no sube aunque acelere).
  - `en una loma sale volando y aterriza` (`onGround` false un rato y `ev.landedSpeed > 0`).
  - `río hondo: se para y queda sobre el lecho` (profundidad 1.5 m con el Hummer → `engine === false`, `speed` 0, `y ≥ lecho`) ← Review Focus 1.
  - `sin asignar memoria por paso` (patrón de `test/playerZeroAlloc.test.js`, 2000 pasos).
- [ ] **Step 2:** `node --test test/vehicleController.test.js` → FAIL.
- [ ] **Step 3: Implementar** `createVehicleState`, `stepVehicle`, eventos y `VEHICLE_CARRY_FIELDS`.
- [ ] **Step 4:** PASS; `npm run typecheck` sin errores.
- [ ] **Step 5:** Commit `feat(vehiculos): física compartida del vehículo`.

### Task 3: Choques con el mundo y vuelco

**Files:**
- Modify: `shared/physics/vehicleController.js`
- Test: `test/vehicleController.test.js`

**Interfaces:**
- Consumes: `resolveSlidingHorizontal(map, x, y, z, radius, height)` (`shared/physics/collision.js`).
- Produces: dentro de `stepVehicle`, cada círculo de `bodyCircles` se resuelve contra los colliders; el vehículo se
  desplaza lo que empujan y pierde la velocidad contra el obstáculo; `ev.crashSpeed` = velocidad perdida (m/s).
  `|roll| > 1.1` en el suelo → `flipped = true`, `ev.flippedNow`. Clamp a `WORLD_HALF - 3`.

- [ ] **Step 1: Write the failing test** — con el mapa real (`generateCocoraMap(DEFAULT_MAP_SEED)`, como `test/natureColliders.test.js`):
  - `contra una casa: no la atraviesa y se registra el choque` (Hummer a 20 m/s hacia una pared conocida de Salento → nunca un círculo dentro de un collider; `crashSpeed > 10`).
  - `roza en ángulo: se desliza a lo largo` (a 30° de la pared conserva > 50 % de la velocidad).
  - `árbol del bosque: la moto se detiene` (colliders de `NATURE_TRUNKS`).
  - `puente: lo cruza por encima` (de orilla a orilla por `BRIDGE_Z_COORDS[1]` → `y` sobre `WATER_LEVEL` todo el tramo) ← Review Focus 5.
  - `borde del mapa: no sale` (hacia `x = WORLD_HALF` 30 s → `|x| ≤ WORLD_HALF - 3`) ← Review Focus 5.
  - `vuelco: alabeo extremo lo voltea` (ladera de lado a alta velocidad o estado forzado → `flipped`).
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS + typecheck.
- [ ] **Step 5:** Commit `feat(vehiculos): choques con el mapa y vuelco`.

### Task 4: El jugador dentro (estado VEHICLE, asientos, bajar, reconciliación)

**Files:**
- Modify: `shared/config.js` (`PLAYER_STATE.VEHICLE: 'vehicle'`), `shared/physics/playerController.js`, `shared/physics/reconcile.js`, `server/validation.js` (`INPUT_STATES` acepta `vehicle`)
- Test: `test/vehicleSeat.test.js`

**Interfaces:**
- Consumes: Tareas 1–3.
- Produces:
  - En `stepPlayer(state, input, dt, map, options)`: si `state.state === PLAYER_STATE.VEHICLE`, `options.vehicle` (el
    `VehicleState` del vehículo) es obligatorio; si `state.seat === 0` (conductor) llama a `stepVehicle(options.vehicle, input, dt, map, ev.vehicle)`;
    en cualquier asiento coloca `state.x/y/z` en `seatWorldPos(...)`, copia `vx/vy/vz` del vehículo, `onGround = true`,
    `moveMode = 'vehicle'`, y no salta, no se agacha ni desliza.
  - `findExitPosition(map, veh, type, seat, out: {x,y,z}): boolean` en `shared/vehicles.js` — primera salida de
    `exitCandidates` libre (`resolveSlidingHorizontal` no la mueve > 0.05 m y suelo a ≤ 1.5 m), si ninguna, arriba
    del techo.
  - Reconciliación: `capturePredictionCarry` guarda además `vehicleCarry` (los `VEHICLE_CARRY_FIELDS`);
    `resimulateFromServer(probe, snap, carry, fallback, unackedSteps, map, options)` acepta `options.vehicleSnap`
    (el `VehicleState` del snapshot) y lo re-simula junto con el jugador.

- [ ] **Step 1: Write the failing test** `test/vehicleSeat.test.js`:
  - `conductor: sus entradas mueven el vehículo y él va en el asiento` (10 pasos `moveZ=1` → el vehículo avanzó y `dist(jugador, seatWorldPos) < 1e-6`).
  - `pasajero: las entradas no mueven el vehículo`.
  - `dentro no salta ni se agacha` (`JUMP|CROUCH` → `isCrouching` false, `y` = asiento).
  - `bajar con el lado bloqueado sale por otro lado o por arriba` (vehículo pegado a una pared del mapa real → posición de salida fuera de todo collider) ← Review Focus 3.
  - `reconciliación: re-simular desde el snapshot da el mismo resultado que la predicción` (simular 30 pasos, tomar snapshot en el 20, re-simular 10 → error < 1e-6).
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS; `node --test test/playerController.test.js test/playerZeroAlloc.test.js` siguen en verde.
- [ ] **Step 5:** Commit `feat(vehiculos): el jugador en el asiento y la reconciliación`.

### Task 5: Servidor — vehículos en la partida, subir, bajar, asientos

**Files:**
- Create: `server/room/vehicles.js` (`vehiclesMethods`, mezclado en `GameRoom` como `teamsMethods`)
- Modify: `server/gameRoom.js` (mezcla, `resetVehicles()` al empezar partida/ronda, `updateVehicles(TICK_DT, now)` en el tick, el conductor pasa `options.vehicle` a `stepPlayer`), `server/room/playerActions.js`, `shared/protocol.js`, `server/validation.js`, `server/index.js`, `server/room/lobby.js` (salir de la sala libera asiento)
- Test: `test/vehicleServer.test.js`

**Interfaces:**
- Produces:
  - `this.vehicles: Map<string, ServerVehicle>`; `ServerVehicle = VehicleState & { id: string, occupants: (string|null)[], destroyedAt: number, lastDamagerId: string|null }`.
  - `resetVehicles()`, `updateVehicles(dt, now)`, `handleVehicleEnter(socketId, vehicleId)`, `handleVehicleExit(socketId)`, `handleVehicleSeat(socketId)` (siguiente libre), `handleVehicleFlip(socketId, vehicleId)` (mantener: el cliente lo manda cada 0.25 s; 6 seguidos = 1,5 s).
  - `exitVehicle(p, { forced })` — usado al morir, desconectarse, caer al agua honda.
  - C2S: `VEHICLE_ENTER {vehicleId}`, `VEHICLE_EXIT`, `VEHICLE_SEAT`, `VEHICLE_FLIP {vehicleId}`; S2C: `VEHICLE_DESTROYED {vehicleId, x, y, z, killerId}`. Sanitizadores (ids con `id()` de `validation.js`) y `RATE_LIMITS` (4/s; FLIP 6/s).
  - Práctica: además de los 14 puntos, un Hummer, una moto y una bici a ≤ 15 m del punto de salida.
- [ ] **Step 1: Write the failing test** (sala como `test/arsenalCompleto.test.js`):
  - `al empezar hay 14 vehículos (17 en práctica), parados sobre el suelo`.
  - `subir: conductor primero; lejos (> 2.5 m) no sube; ocupado pasa al siguiente libre`.
  - `dos piden el mismo asiento en el mismo tick: entra uno, el otro va al siguiente o no entra` ← Review Focus 4.
  - `conductor que muere o se desconecta: asiento libre y el vehículo frena solo` ← Review Focus 2.
  - `bajar a más de 8 m/s hace daño`.
  - `B pasa al siguiente asiento libre`.
  - `test/validation.test.js` sigue verde (el test de sanitizadores cubre los mensajes nuevos).
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS + `npm test`.
- [ ] **Step 5:** Commit `feat(vehiculos): vehículos en el servidor, subir, bajar y asientos`.

### Task 6: Vehículos en el `world_tick`

**Files:**
- Modify: `shared/snapshotCodec.js`, `shared/snapshotBinary.js`, `server/gameRoom.js` (pasa `vehicles` al codificador), `shared/config.js` o `PLAYER_HOT_FIELDS` (`vehicleId`, `seat` en frío)
- Test: `test/snapshotCodec.test.js`

**Interfaces:**
- Produces: `VEHICLE_FIELDS = ['id','type','x','y','z','heading','pitch','roll','speed','steer','hp','occupants','flags']` (`flags`: bit0 motor, bit1 volcado, bit2 destruido); en el mensaje, clave `v`; decodificado como `out.vehicles: object[]`. Interés: cerca (≤ 180 m) de algún humano o con ocupante humano. Los que se mueven en cada tick; parados solo en fotograma clave. Campos fríos de jugador `vehicleId`, `seat`.
- [ ] **Step 1: Write the failing test** — `vehículos: ida y vuelta exactos (con cuantización) y solo los que se mueven fuera del fotograma clave`; `presupuesto: 14 vehículos y 20 jugadores < 1.5 KB por tick`.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat(vehiculos): vehículos en el estado del mundo`.

### Task 7: Modelos por código

**Files:**
- Create: `client/js/world/vehicleModels.js`
- Modify: `tools/fp_harness.html`, `tools/fp_shots.mjs` (trabajo `vehicle`: modelo suelto con vista lado/frente/arriba)
- Test: `test/vehicleModels.test.js`

**Interfaces:**
- Produces: `createVehicleModel(type: string): THREE.Group` con `userData.parts = { wheels: THREE.Object3D[], steerPivots: THREE.Object3D[], handlebar: THREE.Object3D|null, body: THREE.Object3D }`; plantilla por tipo con geometría y materiales compartidos (`markSharedCocoraResource`); origen en el suelo bajo el centro, +Z adelante.
- [ ] **Step 1: Write the failing test** — `modelos: miden lo de su tipo` (caja dentro de ±10 % de `length/width/height` de `VEHICLE_TYPES`), `ruedas en las posiciones de wheels` (±0.05 m), `dos copias comparten geometría`.
- [ ] **Step 2–4:** FAIL → modelar → PASS. **Step 4b:** capturas del arnés de los 3 de lado, frente y arriba, revisadas a ojo.
- [ ] **Step 5:** Commit `feat(vehiculos): modelos por código`.

### Task 8: Vehículos en la escena del cliente

**Files:**
- Create: `client/js/world/vehicles.js` (`createVehicleView(scene)` → `{ applySnapshot(list, serverTime), update(dt, renderTime), get(id), nearest(x, z, maxDist) }`)
- Modify: `client/js/net/network.js` (entrega `vehicles` del tick), `client/js/main.js` (crea la vista, la actualiza en el bucle, E cerca de un vehículo = subir: se añade al interactuable del HUD como `kind: 'vehicle'`)
- Test: `test/vehicleView.test.js` (lógica de interpolación sin WebGL: `interpolateVehicle(a, b, t, out)` exportada)

- [ ] **Step 1:** test `interpolación: rumbo por el camino corto (de 3.1 a -3.1 rad no da la vuelta)`, `carcasa desaparece a los 20 s`.
- [ ] **Step 2–4:** FAIL → implementar → PASS. **Step 4b:** en partida (Playwright, `?debug`), capturas de los vehículos en sus puntos.
- [ ] **Step 5:** Commit `feat(vehiculos): vehículos visibles e interpolados`.

### Task 9: Conducir en el cliente (predicción, cámara, HUD, pose)

**Files:**
- Create: `client/js/player/vehicleDriving.js` (métodos mezclados en el controlador local)
- Modify: `client/js/player/controller.js`, `client/js/net/prediction.js`, `client/js/core/input.js`, `client/js/core/settings.js` (`{ id: 'seat', code: 'KeyB', label: 'Cambiar de asiento' }`), `client/js/ui/hud.js`, `client/js/player/soldierAvatar.js` (pose sentada), `client/js/player/viewmodel.js` (manos al volante/manubrio del conductor, sin arma)
- Test: `test/vehicleDriving.test.js` (lo que no necesita WebGL: mapeo de teclas a entradas y elección de asiento del HUD)

**Interfaces:**
- Consumes: `stepPlayer` con `options.vehicle` (Tarea 4), `resimulateFromServer` con `options.vehicleSnap`, vista de Tarea 8.
- Produces: `localPlayer.vehicleId`, `localPlayer.seat`, `localPlayer.vehiclePred: VehicleState` (copia predicha del vehículo que conduce; la vista de Tarea 8 la usa en lugar del snapshot para ese vehículo); cámara de 3ª persona a 7 m y 2,6 m arriba siguiendo el rumbo con retraso; HUD `km/h`, vida del vehículo, asiento, teclas.
- [ ] **Step 1:** tests de mapeo (W/S/A/D → `moveZ/moveX`, Espacio → `JUMP`, Shift → `SPRINT`) y de que dentro E pide bajar y B el asiento.
- [ ] **Step 2–4:** FAIL → implementar → PASS. **Step 4b:** en partida: subir al Hummer, acelerar, girar, derrapar, bajar; captura del HUD; 3ª persona del conductor y del pasajero; 1ª persona con manos al volante.
- [ ] **Step 5:** Commit `feat(vehiculos): conducir con predicción, cámara y HUD`.

### Task 10: Disparar desde los asientos y daño a los vehículos

**Files:**
- Modify: `server/room/combat.js`, `server/room/explosives.js`, `server/room/lagCompensation.js`, `server/room/vehicles.js`, `client/js/player/weapons.js` (puede disparar si el asiento `canShoot`; límites de ángulo), `client/js/main.js` (`VEHICLE_DESTROYED` → explosión con `explosivesFx`)
- Test: `test/vehicleDamage.test.js`

**Interfaces:**
- Produces: `rayHitsVehicle(veh, origin, dir, maxDist): { dist, window: number | -1 } | null` (caja orientada; `window` = asiento cuya ventana se atravesó) en `server/room/vehicles.js`; `damageVehicle(veh, amount, attackerId, kind: 'bullet'|'explosive'|'crash')`; destrucción: explosión 6 m, ocupantes mueren con atribución a `lastDamagerId`.
- Límite de disparo del pasajero: ±100° de yaw desde su ventana, pitch −0.5…+0.6; el conductor (y piloto de moto/bici) no dispara.
- [ ] **Step 1:** tests `balas al Hummer ×0.4, explosivo ×2.5`, `tiro por la ventana daña al ocupante y no al vehículo`, `moto: el piloto recibe los tiros`, `bici: sin vida, el tiro va al ciclista`, `destrucción: explosión mata a los de dentro y la baja es del atacante`, `pasajero fuera de su arco no dispara; conductor nunca`.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat(vehiculos): disparar desde los asientos, daño y explosión`.

### Task 11: Choques, atropellos y enderezar

**Files:**
- Modify: `server/room/vehicles.js`, `server/gameRoom.js` (separación vehículo–jugador y vehículo–vehículo en el tick)
- Test: `test/vehicleDamage.test.js`

**Interfaces:**
- Produces: daño de choque al vehículo = `max(0, crashSpeed − 6) × 18` (moto ×1.5); atropello a un jugador = `max(0, vRel − 4) × 9`, empujón en la dirección del vehículo; aliados (modo Equipos, `this.teamMatch`) sin daño; vehículo–vehículo: separación por círculos y daño de choque a los dos; enderezar tras 6 `VEHICLE_FLIP` seguidos del mismo jugador a ≤ 3 m.
- [ ] **Step 1:** tests `atropello a 15 m/s hace daño y empuja`, `aliado no recibe daño`, `dos vehículos no se atraviesan`, `choque fuerte contra una casa daña el vehículo`, `enderezar con 6 avisos; si se aleja, se reinicia`.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat(vehiculos): choques, atropellos y enderezar`.

### Task 12: Sonido, modo Equipos, práctica y verificación final

**Files:**
- Modify: `client/js/audio/audio.js` (`updateVehicleEngine(id, type, speed, rpmLoad, pos)`, `playVehicleCrash`, `playSkid`, pedaleo), `server/room/teams.js` (cada ronda llama a `resetVehicles()`), `CONTEXTO.md` (sección de vehículos)
- Test: `test/teamMode.test.js` (vehículos reiniciados en la ronda nueva)

- [ ] **Step 1:** test de ronda nueva.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `npm run check` completo en verde; partida en Playwright: subir a cada vehículo, conducir 30 s, un pasajero dispara, destruir un Hummer con el Javelin; capturas; medir bytes por tick con 14 vehículos.
- [ ] **Step 6:** Commit `feat(vehiculos): sonido, modo Equipos y práctica`.
