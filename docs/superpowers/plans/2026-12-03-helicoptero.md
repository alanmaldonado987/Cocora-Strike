# Helicóptero (AH-6 Little Bird) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un helicóptero de transporte de asalto (4 plazas, sin armas propias) que se vuela con el teclado, sobre el sistema de vehículos de tierra.

**Architecture:** El helicóptero es un tipo más de `VEHICLE_TYPES` (`flight: {...}`). `stepVehicle` delega en un `stepHelicopter` compartido cuando el tipo vuela, así que asientos, predicción del piloto, reconciliación, red, daño y explosión se reutilizan. Lo nuevo: la física de vuelo, el modelo portado del AH-6, el campo `rotor` en la red, los choques en 3D, la salida en el aire con paracaídas, el fijado del Javelin sobre vehículos y el cliente de vuelo (controles, cámara, HUD, sonido).

**Tech Stack:** JavaScript ES modules, three.js, Node `node:test`, Socket.IO; Playwright para la prueba en partida (`/home/claude/dbg/veh_play.mjs` como base).

**Spec:** `docs/superpowers/specs/2026-12-03-helicoptero-design.md`

## Global Constraints

- Vida 1200; balas ×0,5; explosivos ×2; ocupantes expuestos (sin cabina acristalada que los proteja).
- Asientos: 0 piloto (no dispara), 1 copiloto, 2 banca izquierda, 3 banca derecha; disparan hacia su lado ±100°, cabeceo −1,1…+0,5 rad.
- Velocidad hacia delante 38 m/s (+20 % con Shift), subir 8 m/s, bajar 7 m/s, techo 110 m sobre el terreno, arranque de rotores ≈ 2,5 s.
- Sin piloto cae (hasta ~14 m/s). Aterriza con vy < 4 m/s y poca inclinación.
- Choques: horizontal `max(0, v − 6) × 25`; vertical `max(0, vy − 4) × 40`; rotor contra obstáculo ×2. Solo troncos (no copas), casas y suelo.
- Destruido en el aire: cae y explota al tocar suelo, onda de 8 m. Carcasa 20 s.
- 2 en el mapa (zonas despejadas junto a Puesto Vigía Norte y Fortín del Sur) + 1 en práctica; en Equipos se reponen cada ronda.
- Bajar a más de 6 m del suelo → caída con paracaídas (estado `skydiving`).
- Cámara 3ª persona a 12 m y 3,5 m arriba; HUD con km/h, altura sobre el suelo, vida, asientos, aviso «sin piloto».
- Red: campo nuevo `rotor` (0–1); un helicóptero en vuelo ≤ ~65 B/tick.
- Física determinista con `SIM_DT`, sin asignar memoria por paso. Textos en español. Entrega a `C:\devs\Game\CocoraStrikeWeb` sin comitear (CRLF).

## Review Focus

1. **El piloto se baja o muere en vuelo** → el helicóptero cae, se daña al tocar suelo y no queda flotando. Test en Tarea 2 y 3.
2. **Volar contra una casa o un tronco a toda velocidad** → no atraviesa, se para y se daña. Test en Tarea 2.
3. **Bajar en el aire** → el jugador pasa a caída libre y puede abrir paracaídas; a ras de suelo, aterriza normal. Test en Tarea 3.
4. **Techo y borde del mapa** → nunca más de 110 m sobre el terreno ni fuera de `WORLD_HALF − 3`. Test en Tarea 2.
5. **Destruido en el aire con pasajeros** → mueren todos con la baja para el atacante; la explosión sale donde cae. Test en Tarea 4.

---

### Task 1: Tipo `helicopter`, asientos y puntos de aparición

**Files:**
- Modify: `shared/vehicles.js` (tipo, spawns, `seatCanShoot` con arco de cabeceo por asiento, `facing` del asiento), `server/room/vehicles.js` (`PRACTICE_EXTRA` con un helicóptero)
- Test: `test/helicopter.test.js`

**Interfaces:**
- Produces: `VEHICLE_TYPES.helicopter` con todos los campos de `VehicleType` más `flight: { maxSpeed: 38, maxBack: 12, boostMult: 1.2, accel: 9, climb: 8, descend: 7, ceiling: 110, spoolSec: 2.5, yawRate: 1.6, maxTilt: 0.35, maxRoll: 0.4, fallSpeed: 14, rotorRadius: 4.2, rotorY: 2.6 }`, `maxHp: 1200`, `bulletMult: 0.5`, `explosiveMult: 2`, `hull` sin `glass` (cabina + botalón), `bodyCircles` (cabina) y `tailCircles` (botalón) para choques; asientos con `pitchMin/pitchMax` (−1.1/0.5 en 1–3) y `facing` (0 dentro; ±π/2 en las bancas: el cuerpo mira hacia fuera). `VEHICLE_SPAWNS` con 2 helicópteros; `PRACTICE_EXTRA` (server) con 1.
- `seatCanShoot(type, seat, heading, yaw, pitch)` usa `s.pitchMin ?? SEAT_FIRE_ARC.pitchMin` y `s.pitchMax ?? SEAT_FIRE_ARC.pitchMax`.

- [ ] **Step 1:** tests:
  - `helicóptero: 4 plazas; solo el piloto no dispara; arcos de las bancas` (`seatCanShoot(t,2,0,atan2(1,0),-1.0) === true`, `seatCanShoot(t,1,0,yawVentana,0.6) === false`, `seatCanShoot(t,0,...) === false`).
  - `helipuertos despejados` — en las semillas 7, 12345 y 99, tras `resetVehicles()` de una sala (práctica y no): cada helicóptero con pendiente < 0,15 y ningún collider con `maxY > suelo + 1` a menos de 6 m en horizontal.
- [ ] **Step 2–4:** FAIL → implementar → PASS (`node --test test/helicopter.test.js test/vehicles.test.js test/vehicleDamage.test.js`).
- [ ] **Step 5:** Commit `feat(helicoptero): tipo, asientos y helipuertos`.

### Task 2: Física de vuelo compartida

**Files:**
- Create: `shared/physics/helicopterController.js`
- Modify: `shared/physics/vehicleController.js` (`createVehicleState` añade `rotor: 0`; `stepVehicle` delega si `t.flight`; `createVehicleEvents` añade `rotorStrike: 0`)
- Test: `test/helicopterController.test.js`

**Interfaces:**
- Produces: `stepHelicopter(veh, input | null, dt, map, ev)`. Entrada: `moveZ` avance, `moveX` giro (+ derecha), `JUMP` subir, `CROUCH` bajar, `SPRINT` rápido. `veh.rotor` 0→1 en `spoolSec` con piloto (`input` no nulo y `veh.engine`), 1→0 en 3 s sin él; sustentación proporcional a `rotor`. `veh.pitch`/`veh.roll` = inclinación visual (morro abajo al avanzar, alabeo al girar). `ev.crashSpeed` (choque horizontal), `ev.landedSpeed` (golpe vertical al tocar suelo), `ev.rotorStrike` (velocidad del choque del rotor). `onGround` cuando apoya los patines.
- Choques: círculos `bodyCircles`/`tailCircles` contra `map.colliders.queryNear` con solapamiento vertical `minY/maxY` (cuerpo de `veh.y + 0.3` a `veh.y + 2.4`); el rotor (`rotorRadius` a `veh.y + rotorY`) contra colliders a esa altura → `rotorStrike`. Suelo y azoteas: `map.getGroundHeightAt(x, z, veh.y + 0.45)`.

- [ ] **Step 1:** tests (patrón de `test/vehicleController.test.js`: `fakeMap`, `realMap()` semilla 7, `run`):
  - `no despega hasta que el rotor llega a régimen` (Espacio desde el suelo: a 1 s `y` sin cambiar; a 4 s más de 5 m arriba).
  - `sube, se mantiene y baja` (8 m/s ±10 % subiendo; sin teclas `|vy| < 0.3` tras 2 s; C baja a ≤ 7 m/s).
  - `techo 110 m sobre el terreno` y `no sale del mapa` (Review Focus 4).
  - `avanza a 38 m/s (45,6 con Shift) y gira con A/D sin derivar` .
  - `sin piloto cae y el golpe se registra` (`landedSpeed > 10` desde 60 m) (Review Focus 1).
  - `contra una casa y un tronco no los atraviesa` (`realMap`, penetración < 0,08 m, `crashSpeed > 10`) (Review Focus 2).
  - `aterriza suave en el suelo` (bajando a 2 m/s: `onGround`, `landedSpeed < 4`).
  - `sin asignar memoria por paso` (30000 pasos, < 256 KB, sin campos nuevos).
- [ ] **Step 2–4:** FAIL → implementar → PASS (`node --test test/helicopterController.test.js test/vehicleController.test.js`).
- [ ] **Step 5:** Commit `feat(helicoptero): física de vuelo`.

### Task 3: El helicóptero en el servidor y en la red

**Files:**
- Modify: `server/room/vehicles.js` (sin piloto se simula si está en el aire o con rotor > 0; daño de choque/golpe/rotor según el tipo; destruido en el aire sigue cayendo y explota al tocar suelo; `exitVehicle` en el aire → `skydiving` con `currentGroundClearance`; `serializeVehicle` añade `rotor`; vivo en la red si `rotor > 0`), `shared/snapshotCodec.js` + `shared/snapshotBinary.js` (`rotor` mm), `server/room/playerActions.js` (daños por eventos del piloto: `landedSpeed`, `rotorStrike`)
- Test: `test/helicopterServer.test.js`, `test/snapshotCodec.test.js`

**Interfaces:**
- Produces: `crashDamage(type, speed)` → helicóptero `max(0, v − 6) × 25`; `landingDamage(type, vy)` → `max(0, vy − 4) × 40` (0 para tierra); rotor ×2. `VEHICLE_BLAST_RADIUS = { helicopter: 8, default: 6 }` usado por `destroyVehicle`.

- [ ] **Step 1:** tests:
  - `el piloto se baja en vuelo: cae, se daña y no queda flotando` (Review Focus 1).
  - `bajar a 40 m: el jugador cae en skydiving y puede abrir paracaídas; a 2 m sale en tierra` (Review Focus 3).
  - `destruido en el aire cae y explota al tocar el suelo` (la explosión se emite con la `y` del suelo).
  - `rotor viaja en el snapshot y un helicóptero en vuelo ≤ 65 B por tick`.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat(helicoptero): servidor, daños y red`.

### Task 4: Combate y Javelin sobre vehículos

**Files:**
- Modify: `server/room/combat.js` (`sanitizeLockTarget` acepta `lockId` de un vehículo vivo cerca del punto), `server/room/explosives.js` (`steerGuided` persigue vehículos), `client/js/main.js` (`getLockCandidates` incluye vehículos de `vehicleView`, no el propio)
- Test: `test/helicopterCombat.test.js`

- [ ] **Step 1:** tests: `balas ×0.5 y explosivo ×2 al helicóptero`, `ocupantes de las bancas reciben tiros directos`, `Javelin fijado sobre un helicóptero lo persigue y lo alcanza`, `derribado con 3 pasajeros: mueren todos y las bajas son del atacante` (Review Focus 5).
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat(helicoptero): combate y Javelin sobre vehículos`.

### Task 5: Modelo AH-6 Little Bird

**Files:**
- Create: `Modelos 3D/ah6LittleBird.js` (port de `Aviones v1/.../AH6LittleBird.ts` con `avionesShared.js`, como `ch47Transport.js`)
- Modify: `client/js/world/vehicleModels.js` (`helicopter` en `VEHICLE_MODEL_IDS` y `BUILDERS`), `client/js/world/vehicles.js` (rotores giran con `rotor`, disco difuminado si `rotor > 0.7`)
- Test: `test/vehicleModels.test.js`

**Interfaces:**
- Produces: `buildLittleBird()` → `THREE.Group` con el morro hacia +Z, patines en y = 0, bancas exteriores, `userData.parts = { mainRotor, tailRotor, rotorBlur, grips: { left, right } }` (left = colectivo, right = cíclico); `createVehicleModel('helicopter')` copia esas piezas en `parts` como los demás tipos.

- [ ] **Step 1:** tests: el modelo existe y mide lo del tipo (±10 %), tiene `mainRotor`, `tailRotor`, agarres a cada lado; `view.update` con `rotor: 1` hace girar el rotor.
- [ ] **Step 2–4:** FAIL → implementar → PASS; captura con `tools/fp_shots.mjs` (`kind: 'vehicle'`, `type: 'helicopter'`).
- [ ] **Step 5:** Commit `feat(helicoptero): modelo AH-6`.

### Task 6: Volar en el cliente

**Files:**
- Modify: `client/js/player/vehicleDriving.js` (`vehicleInputFromKeys` añade `CROUCH` con C; cámara de vuelo; `facing` en la pose de banca), `client/js/player/camera.js`, `client/js/ui/hud.js` (altura y «sin piloto»), `client/js/player/viewmodel.js` (manos en los mandos), `client/js/audio/audio.js` (`updateHelicopterRotor(id, rotor, speed, pos)`, alarma de daño), `client/js/main.js` (polvo/ondas bajo el rotor), `CONTEXTO.md`
- Test: `test/vehicleDriving.test.js`

- [ ] **Step 1:** tests: `C manda CROUCH dentro de un vehículo`; `HUD del helicóptero: km/h, altura sobre el suelo y aviso sin piloto` (`vehicleHudInfo` con `altitude` y `pilotless`).
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 4b:** en partida (práctica): subir al helicóptero, despegar, volar 30 s, aterrizar; copiloto disparando; bajar en el aire y abrir paracaídas; Javelin fijado sobre el helicóptero; capturas; bytes por tick con el helicóptero en vuelo.
- [ ] **Step 5:** `npm run check` verde. Commit `feat(helicoptero): volar en el cliente`.
