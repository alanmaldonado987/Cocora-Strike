# Fase 2c de la migración a Rust: la sala sin red, con Resurgimiento

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Una sala en Rust que juegue Resurgimiento sin bots ni red y repita grabaciones de Node, en pueblo y en carguero, con el mismo estado en cada tick.

**Architecture:** Un crate nuevo, `cocora-sala`, junta mapa, física, rayos y reglas. Recibe las mismas entradas que `applyRoomInput` y da un tick como `GameRoom.tick`. Un binario, `repetir`, lee una grabación, compara el resumen de cada tick y, si algo difiere, escribe el estado de ese tick. Las partidas de prueba se graban en Node con guiones.

**Tech Stack:** Rust 1.100, los crates de las fases 1 y 2b, `serde_json`, `flate2`, `sha1` e `indexmap` (los cuatro ya están en `Cargo.lock`), Node, `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): «Fase 2a» (reparto), «Fase 2b» (lo que hay que saber para la 2c) y «Paridad y pruebas».

## Antes de aprobar

1. **Hay que cambiar una cosa del servidor de Node: el seno y el coseno.** `server/` usa `Math.sin` y `Math.cos`, y en Node 24 no dan los mismos bits que `dsin` y `dcos` en cerca de 1 de cada 100 valores (17.551 y 18.964 distintos de 2.000.000). `atan2` y `asin` sí coincidieron en todos los valores probados, pero también se cambian, por la misma razón que en `shared/`. La diferencia está en el último bit: en el juego no se nota, pero una grabación no se podría repetir en Rust.
2. **La versión de las grabaciones sube a 3.** El resumen de cada tick llevará cuántas veces se pidió azar, para encontrar una llamada de más en el tick donde pasa y no cientos después. No se pierde nada: `recordings/` está vacía.
3. **Los avisos a los clientes también se comparan,** no solo el estado. Cada método de la sala avisa algo (`shot_fired`, `player_damaged`…). Portarlos ahora cuesta menos que volver a recorrer los mismos métodos en la 2e.
4. **La prueba es con guiones, no con gente.** Una partida real de Resurgimiento sin bots, si se graba en la LAN, sirve además como prueba de la 2f. La sesión en la LAN sigue pendiente.

## Qué entra y qué no

Se midió qué funciones corren en una partida de Resurgimiento de cuatro personas sin bots, 5 minutos en cada mapa: unas 4.800 líneas de `server/`.

| Entra | Archivos de `server/` | Líneas que corren |
|---|---|---|
| Sala, reloj, azar y tick | `gameRoom.js`, `roomInputs.js`, `room/mapLoad.js`, `room/constants.js` | 640 |
| Entrar, salir, anfitrión y empezar | `room/lobby.js`, `room/teams.js` (reparto, puestos, arma inicial), `room/resurgence.js`, `room/storm.js` (`createInitialStorm`) | 970 |
| Pasos, agua, curas, recarga y gestos | `room/playerActions.js`, `room/swimming.js` | 395 |
| Botín, regalos y cajas | `room/loot.js` | 550 |
| Puertas y vidrios | `room/interactables.js` | 270 |
| Disparo, balas, daño y muerte | `room/combat.js`, `room/bullets.js`, `room/lagCompensation.js` | 840 |
| Explosivos, colocados y contenedores | `room/explosives.js`, `room/placedExplosives.js`, `room/containers.js` | 965 |

No entra:

- **Bots a pie** (2d), con `bot*.js`, `nav/` y el relleno de bandos.
- **La red** (2e): sockets, validación de mensajes, `world_tick`, `self_state`, `lobby_state` y `game_started`. Las entradas de una grabación ya vienen saneadas.
- **Los otros modos y mapas** (fase 3): Battle Royale, Equipos por rondas, Práctica, Carrera de armas, tormenta que se cierra, avión, vehículos, drones, fauna y paquetes aéreos. En Resurgimiento sin bots esos métodos se llaman, pero no hacen nada: el puerto no los tiene.
- **`raycastLegacy`:** las grabaciones van con Rapier, como en vivo.

Si una grabación usa algo que no entra, `repetir` se detiene y dice qué es. Nunca aprueba por no haberlo mirado.

## Global Constraints

- **Se trabaja en `dev-dairo`, en esta carpeta.** Sin worktrees, sin `push` y **sin commit** hasta que el usuario lo pida.
- **De `server/` solo cambia lo de la Task 1.** No se toca `client/` ni `shared/`. Si aparece un error en JS, se anota y se porta igual.
- **Igualdad bit a bit.** Solo `cocora_math::js`; mismo orden de operaciones, mismas llamadas al azar y en el mismo orden. Las grabaciones no se cambian para que una prueba pase.
- **El orden es parte del estado.** Un `Map` de JS conserva el orden de entrada al borrar: `IndexMap` con `shift_remove`, nunca `swap_remove` ni `HashMap`.
- **Una función de la sala, un método de Rust,** en el módulo del mismo tema y con un comentario `///` que nombra la de JS.
- **`serde_json` con `float_roundtrip`** en `cocora-sala`: sin ella, algunos números de una entrada se leen con el último bit cambiado.
- **Nombres de personas.** Las grabaciones reales se quedan en `recordings/`. Las de prueba usan `h1`…`h4` y se generan en una carpeta temporal.
- **Entorno.** `export PATH="$HOME/.cargo/bin:$PATH"`, nunca dos `cargo` a la vez, y `rust/cocora-math/tests/data/rng.txt` no se agrega.

## Review Focus

- **Botín que aparece mientras se recorre el botín.** Al recoger un arma se suelta la anterior, y un `Map` de JS visita también lo que se agregó durante el recorrido. Prueba: Task 4, recogida automática con cambio de arma.
- **Alguien se va en mitad de algo:** con una bala suya en el aire, un C4 pegado, muerto y esperando reaparecer, o siendo el anfitrión. Prueba: Task 7.
- **Dos muertes en el mismo tick,** o una muerte en el mismo tick en que se acaba el tiempo. Prueba: Task 7.
- **Alguien parado sobre un contenedor que cae,** con botín y un C4 encima. Prueba: Task 6.
- **Mensajes a destiempo:** disparar muerto, curarse recargando, abrir una caja lejana, o un `lootId` que ya no existe. Prueba: Task 8, partidas al azar.

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `rust/cocora-sala/src/sala.rs` | `Sala`: estado, `entrada`, `tick`, reloj y azar contado |
| `rust/cocora-sala/src/{jugador,aviso}.rs` | `Jugador` (`createFreshParticipant`); `Aviso { para, nombre, datos }` |
| `rust/cocora-sala/src/{vestibulo,equipos,resurgimiento}.rs` | Entrar, salir, anfitrión, empezar, puestos, muertes, reaparición y fin |
| `rust/cocora-sala/src/{acciones,agua,botin,puertas}.rs` | Pasos, gestos, curas, recarga; aliento; botín; puertas y vidrios |
| `rust/cocora-sala/src/{combate,balas,rebobinado}.rs` | Disparo, daño y muerte; balas en vuelo; historial de posiciones |
| `rust/cocora-sala/src/{explosivos,colocados,contenedores}.rs` | Proyectiles, ondas, áreas; Claymore y C4; pilas que caen |
| `rust/cocora-sala/src/{grabacion,resumen}.rs` | Leer el `.cocorarec.gz`; `stateRows` y `rowsDigest` |
| `rust/cocora-sala/src/bin/repetir.rs` | La orden que compara |
| `test/helpers/resurgenceScripts.mjs` | Guiones de Resurgimiento |
| `test/salaRust.test.js` | Graba, corre el binario y exige que todo coincida; se salta sin el binario |

---

### Task 1: El servidor de Node, listo para repetirse en Rust

**Files:** Modify `server/gameRoom.js`, `server/room/*.js`, `server/nav/navGeometry.js`, `server/recording/{stateDigest,matchRecorder}.js`, `eslint.config.js`, `test/stateDigest.test.js`, `test/helpers/scriptedMatch.mjs`, `tools/replay/replayMatch.mjs`.

**Interfaces:**
- Produces: `RECORDING_VERSION = 3`; `stateRows(room).random` = bits de `room.randomCalls`; `recordScriptedMatch(dir, { mapId, ticks, script, physics })` con `physics: 'legacy' | 'rapier'`; `replayRecording(file, { onEmit })`, que recibe `(tick, para, nombre, datos)`.

- [x] Pruebas que fallan: el resumen cambia si se pide azar una vez de más; `npm run lint` marca `Math.sin` en `server/room/`.
- [x] Contar en `random()`; `sin`, `cos`, `atan2` y `asin` de `server/` pasan a los de `detMath.js`; la regla de ESLint cubre `server/gameRoom.js`, `server/room/` y `server/nav/`.
- [x] Correr `stateDigest`, `replayMatch`, `replayRust`, `gameRoom`, `botsMalecon`, `civilVehicles` y el resto de la suite de JS.

### Task 2: Leer, resumir y empezar la partida

**Files:** Create `rust/cocora-sala/` con `sala`, `jugador`, `aviso`, `vestibulo`, `equipos`, `resurgimiento` (empezar), `botin` (`spawnInitialLoot`), `grabacion`, `resumen` y `bin/repetir`; `test/helpers/resurgenceScripts.mjs`; `test/salaRust.test.js`.

**Interfaces:**
- Produces: `Sala::nueva(semilla: u32, ahora: f64) -> Sala`; `Sala::entrada(&mut self, ev: &str, id: Option<&str>, datos: &Value, ahora: f64) -> Result<(), NoEntra>`; `Sala::tick(&mut self, ahora: f64, hora_tick: Option<f64>)`; `Sala::sacar_avisos(&mut self) -> Vec<Aviso>`; `resumen(&Sala) -> String` (16 cifras) y `filas(&Sala) -> Value`.
- `repetir <archivo> [--traza <tick>] [--avisos <archivo>]`: sale con 0 si todo coincide, 1 si difiere y 2 si algo no entra.

- [x] Prueba que falla: guion `quietos` (cuatro personas entran, eligen bando y nadie se mueve en 40 ticks), en los dos mapas.
- [x] Portar. El constructor de `GameRoom` ya gasta azar (`pickNextSeed`, `createInitialStorm`): va igual, aunque el mapa del Valle no se arma.
- [x] El primer tick coincide: botín, regalos, puestos, armas y marcador. Mutación de control: un peso de `FIREARM_LOOT_WEIGHTS`.

### Task 3: Moverse

**Files:** `acciones.rs`, `agua.rs`, `sala.rs`.

- [x] Guion `paseo`: correr, saltar, trepar, cubrirse, arrastrarse, caer desde una pila, nadar junto al barco, empujarse entre dos, bailar, y un corte de red en el aire con vuelta.
- [x] Portar `handlePlayerInput`, `runQueuedInputSteps` (crédito, banco y silencio), `runPlayerStep`, daño de caída, `applyEntitySeparation`, gestos y `updateSwimmingAndBreath`.
- [x] Coincide en los dos mapas. Mutación: el tope del crédito.

### Task 4: Botín, puertas, curas y recarga

**Files:** `botin.rs`, `puertas.rs`, `acciones.rs`.

- [x] Guion `saqueo`: recoger a mano y solo, cambiar de arma, abrir un regalo, vaciar una caja por entradas y entera, soltar, montar mira y silenciador, abrir y patear puertas, romper vidrios, curarse, cancelar la cura y recargar cada forma de recarga.
- [x] Portar. El recorrido del botín usa el índice, para visitar lo que se agrega en el camino.
- [x] Coincide en los dos mapas. Mutación: recorrer una copia del botín.

### Task 5: Disparar, morir y reaparecer

**Files:** `combate.rs`, `balas.rs`, `rebobinado.rs`, `resurgimiento.rs`.

- [x] Guion `duelo`: un tiro o ráfaga con cada arma de fuego y cada variante, machete, blindaje, escudo, impactos en cada zona, perforar puerta y vidrio, disparar con `viewTime` atrasado, bajas, cajas de caídos por encima del tope y reaparición con enemigos a la vista.
- [x] Portar `handleShoot`, `executeAuthoritativeShot`, `bullets.js`, `lagCompensation.js`, `damagePlayer`, `eliminatePlayer`, `onResurgenceDeath` y `respawnParticipant`.
- [x] Coincide en los dos mapas. Mutación: el orden de los daños anotados en un tick.

### Task 6: Explosivos y contenedores

**Files:** `explosivos.rs`, `colocados.rs`, `contenedores.rs`.

- [x] Guion `estallidos`: cada lanzable y cada arma pesada, granada cocinada, humo, fuego y aturdidora, Claymore cruzada, C4 en el piso, en una puerta y en un contenedor, detonador, y una pila de tres que cae con una persona, botín y un C4 encima.
- [x] Portar. Mover una caja usa `MundoRayos::mover_caja` y `refrescar`, en el mismo momento que JS.
- [x] Coincide en los dos mapas. Mutación: no llamar a `refrescar`.

### Task 7: Fin, revancha y gente que entra y sale

**Files:** `resurgimiento.rs`, `vestibulo.rs`, `sala.rs`.

- [x] Guion `completa`: partida de 5 minutos hasta el final, vuelta a la sala, otra partida en el otro mapa, alguien que entra a mitad, el anfitrión que se cae y vuelve, alguien que abandona con cosas en el aire, dos muertes en un tick y una muerte en el último tick.
- [x] Portar `finishResurgence`, `announceGameOver`, `resetToLobby`, `coverAwayHost`, `removePlayer` y `resumeHumanPlayer`.
- [x] **Los avisos:** `salaRust.test.js` compara, tick a tick, destinatario, nombre y datos de cada aviso, salvo los cuatro de la 2e. Un aviso que falte o sobre hace fallar la prueba.

### Task 8: Partidas al azar y cierre

- [x] Guion `azar`: cuatro personas con mensajes al azar, válidos y a destiempo; 10 semillas de 1.200 ticks por mapa. El primer tick distinto se reproduce con `--traza`.
- [x] Medir lo que tarda un tick frente a Node (0,4 ms en pueblo y 1,1 ms en carguero con cuatro personas, incluido el guion).
- [x] CI: grabar, compilar `repetir` y correr `salaRust`. En Linux además prueba que el sistema no cambia nada.
- [x] `docs/MIGRACION_RUST.md`, `CAMBIOS.md`, filas de `CLAUDE.md` para cada archivo de `server/` con puerto, el comando `repetir` y la skill `cocora-rust-paridad`.
- [x] Todas las comprobaciones: lint, tipos, pruebas de JS, `cargo fmt`, `clippy`, `cargo test`, WASM y todos los `--comprobar`.
- [x] Escribir el plan de la 2d (bots a pie) y pedir su aprobación.
