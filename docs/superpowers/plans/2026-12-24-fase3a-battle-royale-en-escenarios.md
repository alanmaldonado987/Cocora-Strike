# Fase 3 de la migración a Rust: reparto, y plan de la 3a (Battle Royale en Pueblo atómico y Carguero)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Repartir la fase 3 en partes que se puedan probar por separado y, en la primera, jugar Battle Royale completo contra el servidor de Rust en los dos escenarios pequeños, igual que en Node en cada tick.

**Architecture:** La sala de Rust (`cocora-sala`) gana un segundo modo: `partida` queda en `None`, como `teamMatch` en Node, y la tormenta pasa a cerrarse. Los drones van en un módulo propio, con su vuelo en `cocora-rules`. Todo se comprueba como en la fase 2: guiones que se graban en Node y se repiten en Rust, con el mismo resumen y los mismos avisos en cada tick.

**Tech Stack:** Rust 1.100 y los crates de la fase 2, sin librerías nuevas; Node, `node:test`, Playwright.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): «Fase 3 · Battle Royale completo», «Paridad y pruebas» (puntos 5 y 6) y «Fase 2e» (lo que le falta al servidor).

## Antes de aprobar

1. **La fase 3 empieza sin la sesión en la LAN.** Las fases 1 y 2 siguen abiertas hasta jugarla. Si la sesión muestra una falla en la red o en la predicción, se arregla antes de seguir; lo que se porta aquí (reglas del juego) no depende de eso.
2. **Se empieza por los escenarios pequeños, no por el Valle.** Ahí el Battle Royale va en tierra, sin avión, vehículos, fauna ni paquetes aéreos. Con poco código queda probado lo que usan todos los mapas: la zona que se cierra, el último en pie y quien mira.
3. **Los drones entran ya en la 3a.** Cada baja de una persona en Battle Royale regala un Halcón, también en los escenarios, porque `DRONE_KILL_BONUS_TEST` está en `true` (`shared/drones.js`). El comentario dice «modo TEST». Se porta como está; si ese bono no debe quedar en el juego, dímelo y se apaga en Node y en Rust.
4. **Las grabaciones suben a la versión 5, una sola vez para toda la fase 3.** Hoy el resumen no mira vehículos, fauna, drones, avión, paquetes, casas ni puentes: Rust podría equivocarse ahí y aprobar. No se pierde nada de personas, porque la sesión no se ha jugado. Conviene jugarla después de la Task 1: así esas grabaciones sirven también para la fase 3.
5. **Equipos, Carrera de armas y Práctica entran en la fase 3 (3f).** El documento no los pone en ninguna fase, y la fase 5 retira el servidor de Node: sin puerto, esos modos desaparecerían. El campo de pruebas se queda en Node; qué hacer con él se decide en la fase 5.
6. **«Las armas de los vehículos» ya no aplica.** `main` quitó los vehículos militares. Quedan los civiles y el helicóptero, sin armas propias.

Aprobar este plan aprueba el reparto y la 3a. Cada parte siguiente llega con su propio plan. No incluye commits.

## Reparto de la fase 3

| Parte | Qué se hace | De `server/` (líneas aproximadas) | Termina cuando |
|---|---|---|---|
| **3a** | Battle Royale en Pueblo y Carguero: zona que se cierra, último en pie, quien mira, drones y bots. Grabaciones v5 | 900 | Los guiones con y sin bots se repiten en Rust sin diferencias, y se juega en el navegador |
| **3b** | El Valle a pie y sin bots: mapa armado fuera del hilo de la sala, rayos contra las mallas de las edificaciones, avión y paracaídas, botín y regalos del árbol, casas y puentes que se rompen, río, paquetes aéreos, fauna y vehículos estacionados | 1.300 | Una partida del Valle sin bots se repite sin diferencias |
| **3c** | Vehículos: subir, conducir, chocar, atropellar, volcar y explotar; helicóptero; disparar desde el asiento | 700 | Una partida del Valle que usa cada tipo de vehículo que aparece en él se repite sin diferencias |
| **3d** | Bots en el Valle: saltar del avión, cruzar el río, conducir, reaccionar a la fauna | 600 | Una partida completa del Valle con ocho bots se repite sin diferencias |
| **3e** | El Gran Malecón: puente levadizo, Luna del Río, carrusel, frutas, árboles y estructuras que caen, y los bots en el río | 600 | Una partida completa del Malecón con ocho bots se repite sin diferencias |
| **3f** | Equipos (rondas, abatidos y revivir), Carrera de armas y Práctica (muñecos y consola), en los cuatro mapas | 1.200 | Un guion por modo se repite sin diferencias |
| **3g** | Servidor: panel `/admin`, el informe `perf_report` del cliente, direcciones con versión y compresión; carga con 30 personas y 8 bots en el Valle; pérdida de 1, 3 y 5 %; sesión en la LAN | 550 | La prueba de salida de la fase 3 |

Después de cada parte, el servidor de Rust ofrece lo que ya juega y rechaza lo demás con un aviso en el chat, como hoy. `npm start` sigue en Node hasta la fase 5.

De lo que el documento pide para la fase 3, ya están hechos desde la fase 2 los contenedores, el registro de errores del cliente y `/health?perf`.

## Lo que ya se sabe (24-12-2026)

| Hallazgo | Consecuencia |
|---|---|
| En Rust, armar el Valle tarda 107–111 ms y su mundo de rayos 36–40 ms, sin las mallas de las edificaciones; el Malecón, 85–90 y 33–35 ms. Un tick dura 50 ms | En la 3b el mapa se arma en otro hilo, como ya se hace con las mallas de los bots |
| Los rayos del Valle chocan con la malla real de las edificaciones. Las nueve que aparecen en el mapa suman 110.000 vértices: 3,4 MB, 1,6 MB comprimidos | En la 3b se hornean a un archivo; no hace falta leer `.glb` en Rust |
| Rapier nativo ya dio los mismos rayos que el WASM con esas mallas (fase 1a: 200.000 rayos, los cuatro mapas) | No hay que repetir esa prueba de riesgo |
| `MapaJugable` (`cocora-sim`) ya reúne los cuatro mapas y todo el movimiento, vehículos incluidos | En la 3b la sala cambia `Campo<Escenario>` por `Campo<MapaJugable>` |
| En Node, un mismo generador (`createRNG(seed + 77)`) baraja los puntos de salida, crea la zona y elige después cada centro | En Rust ese generador vive en la sala toda la partida. Una petición de más mueve todas las zonas |
| `DEFAULT_MAX_HUMANS` es 24 | La carga de la 3g usa `MAX_PLAYERS=30` |

## Global Constraints

- **Se trabaja en `dev-dairo`, en esta carpeta.** Sin worktrees, sin `push` y **sin commit** hasta que el usuario lo pida.
- **De `server/` solo cambia la grabación** (Task 1). No se tocan `client/` ni `shared/`. Si aparece un error en JS, se anota y se porta igual.
- **Igualdad bit a bit.** Solo `cocora_math::js`; mismo orden de operaciones y mismas peticiones de azar, en el mismo orden. Ni los vectores ni las grabaciones se cambian para que una prueba pase.
- **Una función de la sala, un método de Rust,** en el módulo del mismo tema, con un `///` que nombra la de JS. Colecciones con orden de llegada: `IndexMap` y `shift_remove`.
- **Prueba primero.** Cada guion falla antes de portar, y al final una mutación de control debe fallar en el sitio esperado.
- **Resurgimiento no cambia.** Las cuatro pruebas `salaRust*` y las cinco `rust*` siguen en verde al cerrar cada tarea.
- **Lo que no está portado no se aprueba:** `NoEntra` detiene la repetición, y el servidor niega el modo antes de tocar la sala.
- **Privacidad.** Las grabaciones reales y los registros se quedan en `recordings/` y `logs/`.
- **Entorno.** `export PATH="$HOME/.cargo/bin:$PATH"`, nunca dos `cargo` a la vez, y `rust/cocora-math/tests/data/rng.txt` no se toca.

## Review Focus

- **La zona mata a los dos últimos en el mismo tick.** El primero que cae termina la partida y el otro gana vivo; nadie más recibe daño en ese recorrido. Prueba: Task 3.
- **Caen todas las personas y quedan bots.** La partida termina ya y gana el bot vivo con más bajas, sin dejar a nadie mirando. Prueba: Task 5.
- **El dueño de un dron muere, se va o pierde la red con el dron en el aire.** El dron desaparece o queda quieto, y sus misiles ya lanzados siguen. Prueba: Task 4.
- **Quien entra a mitad de partida.** Mira, no cuenta entre los vivos, la zona no lo daña y no impide que la partida termine. Prueba: Task 3.
- **Un Battle Royale después de un Resurgimiento, y al revés.** No quedan drones, zona ni marcador del modo anterior. Prueba: Tasks 5 y 6.

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `server/recording/stateDigest.js`, `matchRecorder.js` | Resumen v5 |
| `rust/cocora-sala/src/resumen.rs`, `grabacion.rs` | El mismo resumen y la versión 5 en Rust |
| `rust/cocora-sala/src/tormenta.rs` (nuevo) | `server/room/storm.js` |
| `rust/cocora-sala/src/royale.rs` (nuevo) | Empezar, repartir, último en pie y clasificación (`lobby.js` y `combat.js`) |
| `rust/cocora-rules/src/dron.rs` (nuevo) | `shared/drones.js`: tipos horneados y vuelo |
| `rust/cocora-sala/src/drones.rs` (nuevo) | `server/room/drones.js` |
| `rust/cocora-sala/src/{sala,vestibulo,combate,balas,explosivos,instantanea,codificador,bots}.rs` | Las ramas que en Node no son de `teamMatch` |
| `rust/cocora-server/src/{conexiones,mallas}.rs` | Ofrecer el modo y pedir la malla del mapa que toca |
| `test/helpers/royaleScripts.mjs`, `test/salaRustRoyale.test.js` (nuevos) | Guiones y pruebas |

---

### Task 1: Grabaciones v5

**Files:** Modify `server/recording/{stateDigest,matchRecorder}.js`, `rust/cocora-sala/src/{resumen,grabacion}.rs`; test `test/stateDigest.test.js`, `test/replayMatch.test.js`.

**Interfaces:**
- Produces: `RECORDING_VERSION = 5` en JS y en Rust. Filas nuevas de `stateRows`, con los números en `bits` y el orden de cada `Map`. Una colección que no existe da `[]`:
  - `match.storm`: `[centerX, centerZ, radius, targetCenterX, targetCenterZ, phaseIndex, state, timer]`; `match.plane`: `null` o `[x, z, elapsed, active]`
  - `players`, al final de cada fila: `vehicleId`, `seat`, `droneControl`, `droneItems` (atlas, halcon), `placement`
  - `vehicles`: `[id, type, x, y, z, heading, pitch, roll, vx, vy, vz, hp, rotor, flipped, destroyedAt, occupants]`
  - `wildlife`: `[id, species, alive, x, y, z, yaw, hp, aiState, targetId]`
  - `drones`: `[id, type, owner, x, y, z, yaw, hp, ammo, leavingAt]`, con `ammo` como `[missile, gbu, bt500]` o `null`
  - `airdrops`: `[id, tx, ty, tz, landAt]`
  - `world`: `{ houses, bridges, destroyed, fruits, clock }`, de `serializeHouseDamage`, `serializeBridgeDamage`, `serializeMaleconDestroyed`, `serializeMaleconFruits` y `attractionClockSec`

- [x] **Step 1: Pruebas que fallan.** En `stateDigest.test.js`, una por fila nueva: cambiar solo la vida de un vehículo, la posición de un animal, la munición de un dron, un tramo de puente, una celda de casa o el tiempo de la zona cambia el resumen. En `replayMatch.test.js`: una grabación v4 se rechaza con el código 2 y el texto dice la versión.
- [x] **Step 2:** Implementar en Node y medir el resumen con 30 personas en el Valle: el p99 debe quedar bajo 1,5 ms (en la v2 era 0,81 ms).
- [x] **Step 3:** Las mismas filas en `resumen.rs`. Lo que la sala de Rust aún no tiene sale vacío, como en Node en un escenario.
- [x] **Step 4:** `replayMatch`, `replayRust`, `stateDigest`, las cuatro `salaRust*` y `rustServidorPartidas` en verde.

### Task 2: Empezar un Battle Royale en un escenario

**Files:** Create `rust/cocora-sala/src/royale.rs`, `test/helpers/royaleScripts.mjs`, `test/salaRustRoyale.test.js`; modify `sala.rs`, `vestibulo.rs`, `instantanea.rs`, `botin.rs`.

**Interfaces:**
- Produces:
  - `Sala::empezar(&mut self, opciones: &Value) -> Result<(), NoEntra>` elige modo. `NoEntra` sigue para `teams`, `gunGame`, `practice`, `testField` y para el Valle y el Malecón.
  - `Sala::empezar_royale(&mut self, opciones: &Value) -> Result<(), NoEntra>`: la parte de `startGame` de Battle Royale.
  - `Sala::mapa_elegido(&self) -> &'static str` (`lobbyChosenMapId`) y `Sala::proximo_mapa(&self) -> (&'static str, f64)`, que reemplaza a `escenario_siguiente`.
  - `Sala.azar_partida: Mulberry32`, el generador de `seed + 77`.
  - En el guion, `startRoyale({ mapId, send }, config)`.

- [x] **Step 1: Guion `royaleQuieto`,** que falla con «un modo que no es Resurgimiento»: cuatro personas, sin bots, `start_game` con el mapa, 100 ticks sin moverse. Otro con una sola persona, que recibe un bot de rival.
- [x] **Step 2:** Portar `startGame` (rama de Battle Royale), `setNextMapId`, `placeOnGround`, `resetForMatch` y el reparto con `shuffled(spawnPoints, rng)`. El orden de las peticiones de azar es el de Node: puntos, zona y, por bot, ninguna (sin avión, `jumpDelay` es 0).
- [x] **Step 3:** `game_started`, `joined_midgame` y `resumed` sin `teams` y con `practice: false`; el botín sale entero, sin `filtrar_botin`.
- [x] **Step 4:** Coincide en los dos mapas. Mutación: pedir un número de más a `azar_partida` antes de barajar.

### Task 3: La zona, las muertes y el final

**Files:** Create `rust/cocora-sala/src/tormenta.rs`; modify `royale.rs`, `combate.rs`, `vestibulo.rs`, `instantanea.rs`, `resurgimiento.rs`.

**Interfaces:**
- Produces:
  - `Tormenta { centro, inicio, meta: [f64; 2], radio, radio_inicio, radio_meta, fase: usize, estado: EstadoTormenta, timer, dps, ya_cayeron: bool }`, con `EstadoTormenta::{Esperando, Cerrando, Cerrada}`; se muda de `sala.rs`.
  - `Sala::avanzar_tormenta(&mut self, dt: f64)` (`updateStorm`), `Sala::revisar_ganador(&mut self)` (`checkWinCondition`), `Sala::terminar_royale(&mut self, gana: Option<usize>)` (`finishMatch`).
  - `terminar_sin_personas` cubre los dos modos.

- [x] **Step 1: Guion `zona`,** que falla: cuatro personas; dos se quedan fuera del área segura y dos la siguen, hasta la cuarta fase y el cierre total. Comprueba con los avisos que hubo daño con causa `storm`, que `world_tick` llevó `targetCenterX` mientras cerraba y un `game_over`.
- [x] **Step 2: Guion `ultimoEnPie`:** bajas a tiros con su caja de lo que llevaba, un abandono, alguien que se desconecta, alguien que entra a mitad y mira, y los dos últimos en la zona cerrada. Comprueba `placement` y `total` en `player_eliminated`, y que quien mira no recibe daño.
- [x] **Step 3:** Portar `storm.js`, la rama sin `teamMatch` de `eliminatePlayer`, `spawnCrate(buildDeathCrateContents(...))` y `finishMatch`. La clasificación usa un orden estable: `placement` y luego bajas.
- [x] **Step 4:** Coincide en los dos mapas y Resurgimiento sigue igual. Mutaciones: el 0,8 de `pickNextStormCenter` y seguir el recorrido del daño tras el final.

### Task 4: Drones

**Files:** Create `rust/cocora-rules/src/dron.rs`, `rust/cocora-sala/src/drones.rs`; modify `tools/rust/{hornearReglas,vectoresReglas}.mjs`, `sala.rs`, `balas.rs`, `explosivos.rs`, `combate.rs`, `botin.rs`, `instantanea.rs`, `codificador.rs`.

**Interfaces:**
- Produces:
  - En `dron.rs`: `TipoDron::{Atlas, Halcon}`, `paso_atlas(d: &mut VueloDron, mando: Option<&Mando>, dt: f64)`, `choque_dron(mapa: &mut dyn MapaFisico, p: V3, r: f64) -> Option<ChoqueDron>`, `orbita_halcon(cx, cz, alt_y, ang) -> ([f64; 3], f64)`.
  - En `drones.rs`: `Sala.drones: IndexMap<String, Dron>` y un método por cada función de `dronesMethods`.
  - `Codificador` manda `db` y la parte que cambia poco (`DRONE_COLD_FIELDS`), y una vez más al quedarse sin drones.

- [x] **Step 1: Vectores que fallan.** `vectoresReglas.mjs` gana el modo `drones`: 2.000 pasos del Atlas con mandos al azar, 500 choques en cada escenario y 500 poses del Halcón.
- [x] **Step 2:** Hornear `DRONE_TYPES` y `HALCON_WEAPONS`, y portar `shared/drones.js`.
- [x] **Step 3: Guion `drones`,** que falla: una baja da el Halcón; se activa, dispara sus tres armas y se retira; otra persona lo derriba a balazos y con el Javelin; el dueño muere con el dron en el aire; el dueño pierde la red mientras lo maneja. El Atlas solo sale de los regalos del Valle: su sala se prueba en Rust con `dar_dron` y en la 3b con un guion.
- [x] **Step 4:** Portar `drones.js` y las ramas de dron de `bullets.js`, `explosives.js` (`blastDrones`, Javelin fijado a un dron), `combat.js` (`lockId`) y `loot.js`. En Resurgimiento siguen sin hacer nada.
- [x] **Step 5:** Coincide en los dos mapas, también las tablas binarias del `world_tick`. Mutación: el orden de las piezas en `fired`.

### Task 5: Con bots, partida completa y azar

**Files:** Modify `rust/cocora-sala/src/{bots,bots_ver,bots_tacticas,vestibulo}.rs`; `royaleScripts.mjs`, `salaRustRoyale.test.js`.

- [x] **Step 1: Guion `royaleConBots`,** que falla: dos personas y ocho bots con malla, en las tres dificultades. Los bots van hacia la zona cuando quedan fuera, recogen armas del suelo y se atacan entre ellos.
- [x] **Step 2:** Portar lo que cambia sin bandos: `isAlly` sin equipo, el rumbo hacia el centro si `outsideSafe`, y el paseo cuando no hay `botTeamGoal`.
- [x] **Step 3: Guion `royaleSinPersonas`:** caen las dos personas y termina con el bot de más bajas; las dos salen a la sala y la sala vuelve sola.
- [x] **Step 4: Guion `intercalada`:** Resurgimiento, Battle Royale y Resurgimiento seguidos, en mapas distintos y con un dron en el aire al terminar.
- [x] **Step 5: Azar:** 10 semillas de 1.200 ticks por mapa, con los mensajes de `STRAY` y los de dron válidos y a destiempo.
- [x] **Step 6:** Todo coincide. Mutación: el 0,84 de `outsideSafe`.

### Task 6: El servidor lo ofrece

**Files:** Modify `rust/cocora-server/src/{conexiones,mallas}.rs`, `tools/rust/medirServidor.mjs`, `test/rustServidor.test.js`, `test/rustServidorPartidas.test.js`.

**Interfaces:**
- Consumes: `Sala::proximo_mapa`, `Sala::mapa_elegido`.
- Produces: `no_se_juega` deja pasar Battle Royale si el mapa pedido, o el elegido si no viene, es un escenario. Texto nuevo: «Este servidor de prueba (Rust) juega Resurgimiento, y Battle Royale en Pueblo atómico y Carguero. Elige uno de esos para empezar.»

- [x] **Step 1: Pruebas que fallan.** Battle Royale en `carguero` empieza; en `cocora`, sin mapa elegido y con `teams`, `gunGame` o `practice`, responde el aviso y la sala sigue en `lobby`. Una partida con bots y un dron, grabada por Rust, se repite en Node sin diferencias.
- [x] **Step 2:** La malla se pide al cambiar el mapa elegido, también con Battle Royale; con el Valle o el Malecón elegidos no se pide nada.
- [x] **Step 3: En el navegador.** Una partida por mapa contra Rust, con `?simwasm&protowasm`: zona en el minimapa, eliminar a un bot, volar y disparar el Halcón, caer y mirar, pantalla final, volver a la sala y empezar un Resurgimiento. Sin errores en la consola y con la predicción sin diferencias en el informe.
- [x] **Step 4:** `medirServidor.mjs --modo royale` (opción nueva; sin ella, Resurgimiento como hoy), 24 personas y 8 bots, en los dos servidores: la mediana y el p95 de Rust no superan los de Node.

### Task 7: Cierre

- [x] CI: agregar `salaRustRoyale` a `.github/workflows/rust.yml` y, a sus rutas, `server/room/{storm,drones}.js` y `shared/drones.js`.
- [x] `docs/MIGRACION_RUST.md`: «Fase 3a» con las tablas, el reparto de la fase 3 y la nota de que la sesión sigue pendiente. `docs/PRUEBA_LAN_RUST.md`: que las grabaciones ahora son v5. `CAMBIOS.md`, las filas de `CLAUDE.md` y la skill `cocora-rust-paridad`.
- [x] Comprobaciones: lint, tipos, las pruebas de JS en grupos paralelos, `cargo fmt --check`, `clippy -D warnings`, `cargo test --locked`, WASM y todos los `--comprobar`. Cerrar navegador y servidores.
- [x] Escribir el plan de la 3b (el Valle a pie) y pedir su aprobación.
