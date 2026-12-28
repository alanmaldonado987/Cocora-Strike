# Fase 3c de la migración a Rust: vehículos con ocupantes

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la sala de Rust deje subirse, conducir, chocar, atropellar, disparar desde el asiento y volar el helicóptero en el Valle, con el mismo estado y los mismos avisos que Node en cada tick.

**Architecture:** `cocora-sim` ya mueve los vehículos y `vehiculos.rs` ya los tiene en la partida. Faltan los ocupantes: el campo en `Vehiculo`, el asiento en `Jugador` y las ramas de `server/room/` que preguntan por ellos. Cada comportamiento entra con un guion que se graba en Node y se repite en Rust.

**Tech Stack:** Rust 1.100 y los crates de hoy, sin librerías nuevas; Node, `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md), «Fase 3b» y el reparto de «Fase 3a». Plan anterior: [fase 3b](2026-12-24-fase3b-valle-a-pie.md).

## Antes de aprobar

- **El servidor de Rust sigue sin ofrecer el Valle** al terminar esta parte: faltan los bots (3d). Se prueba con grabaciones, como la 3b.
- **Entran los cuatro vehículos del Valle:** Hummer, moto, bicicleta y helicóptero. Los ocho civiles solo aparecen en el Malecón y van en la 3e; las reglas de la sala son las mismas.
- **Los bots no conducen todavía.** `botPlanVehicleTrip` y lo demás de `botTactics.js` van en la 3d.
- **Dos cosas pasan de la 3b a esta:** el choque entre dos vehículos y el daño por golpe. Sin conductor no ocurren.

Aprobar este plan aprueba solo la 3c. No incluye commits.

## Lo que ya se sabe

| Hallazgo | Consecuencia |
|---|---|
| `stepVehicle`, el helicóptero y `seatWorldPos` ya están en `cocora-sim`, probados bit a bit | Falta portar `seatCanShoot`, `exitCandidates` y `findExitPosition` de `shared/vehicles.js` |
| `chocar_vehiculos`, el atropello (`ramBody`), `crashDamage` y `landingDamage` ya están en `vehiculos.rs`, sin conductor | Se les agrega de quién es la baja. Hoy ninguna grabación pasa por el atropello ni por el choque entre dos vehículos |
| El vehículo del conductor se mueve dentro de `stepPlayer`, al procesar su cola, y no en `updateVehicles` | `paso_de_jugador` recibe el vehículo prestado y lo devuelve antes de los avisos. El orden entre jugadores es parte de la prueba |
| `exitVehicle` se llama desde la baja, la explosión, la desconexión y la E | Una sola función en Rust, con el mismo `forced` |
| Un conductor callado o sin red cuenta como si no estuviera, salvo en el helicóptero en vuelo, que baja solo | Necesita su propio guion, con alguien que deja de mandar mensajes |
| Las tablas binarias ya llevan `occupants`, y `vehicleIsLive` ya mira si va ocupado | Falta que los ocupantes no salgan siempre vacíos |

## Global Constraints

- **Se trabaja en `dev-dairo`, en esta carpeta.** Sin worktrees, sin `push` y **sin commit** hasta que el usuario lo pida.
- **No se tocan `client/`, `server/` ni `shared/`.** Si aparece un error en JS, se anota y se porta igual.
- **Igualdad bit a bit.** Solo `cocora_math::js`; mismo orden de operaciones y mismas peticiones de azar. Ni los vectores ni las grabaciones se cambian para que una prueba pase.
- **Una función de la sala, un método de Rust,** en el módulo del mismo tema, con un `///` que nombra la de JS.
- **Prueba primero.** Cada guion falla antes de portar («subirse a un vehículo o enderezarlo»), comprueba que lo que quería sí pasó, y al final una mutación de control debe fallar en el sitio esperado.
- **Lo ya hecho no cambia.** Las ocho pruebas `salaRust*` siguen en verde al cerrar cada tarea.
- **`rust/cocora-math/tests/data/rng.txt` no se toca.**

## Review Focus

- El conductor muere por una bala mientras el vehículo avanza: el vehículo sigue solo y nadie queda sentado. (Task 2)
- El vehículo explota con cuatro ocupantes: todos salen y mueren, con la baja de quien lo destruyó. (Task 4)
- Dos personas piden el mismo asiento en el mismo tick: sube la primera en llegar. (Task 1)
- Alguien se baja contra una pared o en el borde del río: sale por otro lado o por arriba, nunca dentro del muro. (Task 1)
- Quien se baja del helicóptero en el aire cae en caída libre y puede abrir el paracaídas. (Task 5)

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `rust/cocora-sim/src/asientos.rs` (nuevo) | `seatCanShoot`, `exitCandidates` y `findExitPosition` |
| `rust/cocora-sala/src/ocupantes.rs` (nuevo) | Subir, bajar, cambiar de asiento, enderezar, sentar y quién va protegido |
| `rust/cocora-sala/src/vehiculos.rs` | Ocupantes, conductor ausente y de quién es cada baja |
| `rust/cocora-sala/src/{acciones,jugador,combate,balas,explosivos,colocados,vestibulo,sala,instantanea,resumen}.rs` | Las ramas que preguntan por `vehicleId`, el asiento o el estado `vehicle` |
| `test/helpers/vehiculoScripts.mjs`, `test/salaRustVehiculos.test.js` (nuevos) | Guiones y pruebas |
| `tools/rust/{hornearSim,vectoresSim}.mjs`, `rust/cocora-sim/tests/funciones_paridad.rs` | Datos de los asientos y vectores de las tres funciones |

---

### Task 1: Subir, sentarse y bajar

**Interfaces:**
- Consumes: `Sala::vehiculos: IndexMap<String, Vehiculo>`, `posicion_asiento(v, tipo, asiento)`.
- Produces: `Vehiculo::ocupantes: Vec<Option<String>>`; `Jugador::{vehiculo: Option<String>, asiento: f64}` (−1 sin vehículo); `salida_libre(mapa, v, tipo, asiento) -> (f64, f64, f64)` y `asiento_dispara(tipo, asiento, rumbo, yaw, pitch) -> bool` en `cocora-sim`; `Sala::{subir, sentar, bajar(id, forzado: bool), cambiar_asiento, poner_en_asiento}`.

- [x] **Step 1: Vectores que fallan.** `findExitPosition` y `seatCanShoot` en los 12 tipos y todos sus asientos: 4.000 poses por el Valle, la mitad a menos de 3 m de un muro o del río.
- [x] **Step 2:** Portar las tres funciones. Los vectores coinciden.
- [x] **Step 3: Guion `asientos`,** que falla: cuatro personas llenan una Hummer; una quinta no cabe; dos piden el mismo asiento en el mismo tick; B da la vuelta por los asientos libres; se bajan por cada lado, una contra una pared; alguien sube a mitad de una recarga, de una curación y de un baile; y nadie sube nadando, a más de 2,5 m ni a un vehículo destruido.
- [x] **Step 4:** Portar `handleVehicleEnter`, `seatPlayer`, `placeInSeat`, `handleVehicleExit`, `exitVehicle` y `handleVehicleSeat`, con `vehicleId` y `seat` en el resumen, la instantánea y `self_state`.
- [x] **Step 5:** Coincide. Mutación: el `2.5` de `VEHICLE_ENTER_RANGE`.

### Task 2: Conducir

**Interfaces:**
- Consumes: `Sala::{sentar, bajar}`; `paso_vehiculo` dentro del paso del jugador (`cocora-sim`, opción `vehiculo`).
- Produces: `Sala::eventos_del_vehiculo(i, &EventosVehiculo)` (`onVehicleStepEvents`), con el vehículo que mueve un conductor.

- [x] **Step 1: Guion `conducir`,** que falla: Hummer, moto y bicicleta por carretera, cuesta y agua; un choque a fondo contra un muro y otro contra un árbol; volcar uno; saltar en marcha a más de 8 m/s; y el conductor que muere de un tiro con el vehículo andando.
- [x] **Step 2: Guion `conductorAusente`:** uno deja de mandar mensajes y otro pierde la red en plena marcha; el vehículo frena solo, no atropella y el dueño vuelve a tomar el control.
- [x] **Step 3:** Portar la opción `vehicle` de `runPlayerStep`, `needsNeutralSteps`, la rama del ausente en `updateVehicles` y la salida al morir o desconectarse.
- [x] **Step 4:** Coincide. Mutación: el `6` de `EXIT_DAMAGE_PER_MS`.

### Task 3: Atropellos, choques y enderezar

**Interfaces:**
- Consumes: `Vehiculo::ocupantes[0]` como conductor.
- Produces: `Sala::enderezar(id, cual)`; la baja del conductor en `chocar_vehiculos`.

- [x] **Step 1: Guion `atropellos`,** que falla: una persona de frente, otra de lado y otra dos veces en menos de medio segundo; una baja que suma al conductor; un oso y un chigüiro atropellados, con su botín; alguien que salta por encima del capó de un carro que apenas rueda; y un atropello sin conductor, cuesta abajo.
- [x] **Step 2: Guion `choques`:** Hummer contra moto y moto contra moto, con daño a los dos y la baja del otro conductor; un vehículo parado al que empujan; y uno volcado que se endereza a los 1,5 s, con alguien que se aleja a la mitad y otro que releva.
- [x] **Step 3:** Portar lo que falta de `vehicleCollisions` y `handleVehicleFlip`, con el aviso `vehicle_flip_push`.
- [x] **Step 4:** Coincide. Mutación: el `1.1` del impulso entre vehículos y el `0.6` del lanzamiento lateral.

### Task 4: Disparar desde el asiento y quién va protegido

**Interfaces:**
- Consumes: `asiento_dispara`, `Sala::bajar`.
- Produces: `Sala::va_protegido(id) -> bool` (`isShieldedOccupant`).

- [x] **Step 1: Guion `tirosDesdeElAsiento`,** que falla: el pasajero de la moto y los tres de la Hummer disparan hacia fuera; no pueden hacerlo el conductor, ni hacia dentro, ni con la M2; a quien acaba de disparar por la ventana le entran las balas durante 1,5 s y después no; la bala no choca con el vehículo de quien dispara; un cohete lanzado desde el asiento no estalla en su propio carro.
- [x] **Step 2: Guion `explotaConGente`:** una Hummer llena que explota por balas, por un Javelin y por un C4 que alguien pegó y siguió andando; y una granada junto a la cabina, que daña al vehículo y no a los de dentro.
- [x] **Step 3:** Portar las ramas de `combat.js`, `bullets.js`, `explosives.js`, `placedExplosives.js` y `destroyVehicle`.
- [x] **Step 4:** Coincide. Mutación: el `1500` de `CABIN_EXPOSED_MS`.

### Task 5: Helicóptero

**Interfaces:**
- Consumes: todo lo anterior; `paso_helicoptero` (`cocora-sim`).
- Produces: la salida en caída libre dentro de `Sala::bajar`.

- [x] **Step 1: Guion `helicoptero`,** que falla: despegar, volar y posarse suave y duro; el rotor contra un árbol; saltar a más de 6 m, con y sin paracaídas, y a menos de 6; derribarlo en vuelo con un Javelin y con balas, de modo que caiga y explote al tocar tierra; disparar desde los asientos de atrás; y el piloto que pierde la red, con el aparato que baja solo.
- [x] **Step 2:** Portar `pendingBlast` con ocupantes, `AWAY_PILOT_INPUT` y la rama `flight` de `exitVehicle`.
- [x] **Step 3:** Coincide. Mutación: el `6` de `BAIL_OUT_HEIGHT`.

### Task 6: Partida completa y azar

- [x] **Step 1:** `valleCompleta` gana una segunda versión donde las cuatro personas se mueven en vehículo, incluido el helicóptero, hasta que gana una.
- [x] **Step 2:** `azarValle` vuelve a mandar `vehicle_enter`, `vehicle_exit`, `vehicle_seat` y `vehicle_flip`: 10 semillas de 1.200 ticks. Hoy el guion los omite.
- [x] **Step 3:** Medir el tick con `repetir`, contra Node, y anotarlo.

### Task 7: Cierre

- [x] CI: `salaRustVehiculos` junto a las otras `salaRust*`.
- [x] `docs/MIGRACION_RUST.md` («Fase 3c»), `CAMBIOS.md`, `CLAUDE.md` y la skill `cocora-rust-paridad`.
- [x] Comprobaciones: lint, tipos, las pruebas de JS en grupos paralelos, `cargo fmt --check`, `clippy -D warnings`, `cargo test --locked`, WASM y todos los `--comprobar`.
- [x] Escribir el plan de la 3d (bots en el Valle y abrirlo en el servidor) y pedir su aprobación.

## Riesgos

| Riesgo | Qué se hace |
|---|---|
| Rust no deja prestar a la vez el jugador, su vehículo y el mapa como hace JS | El vehículo se saca de la lista durante el paso y vuelve a su misma posición |
| Quien conduce en un guion se atasca y las dos salas coinciden sin probar nada | Cada guion comprueba velocidad, choque o baja antes de darse por bueno |
| `damageVehicle` y `exitVehicle` se llaman entre sí (explota → salen → mueren) | Se porta en el mismo orden y se prueba con la Hummer llena antes que con el helicóptero |
| Un error de asiento aparece muchos ticks después | `vehicleId` y `seat` ya están en el resumen de cada tick |
