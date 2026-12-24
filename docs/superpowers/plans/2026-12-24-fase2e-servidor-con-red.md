# Fase 2e de la migración a Rust: el servidor con red

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `cocora-server` abre el juego en el navegador y el cliente de hoy juega Resurgimiento contra él sin cambios, en Pueblo atómico y Carguero, con bots.

**Architecture:** La sala (`cocora-sala`) aprende a armar los cuatro mensajes que faltan: `world_tick`, `self_state`, `lobby_state` y `game_started`. Un hilo propio es dueño de la sala y de su reloj; las conexiones le mandan mensajes ya limpios por un canal, en orden, y él reparte los avisos. `cocora-server` pone la entrada: HTTP, fichas de reanudación, límites y archivos del juego.

**Tech Stack:** Rust 1.100, `socketioxide` 0.19, `axum` 0.8, `tokio`, `tower-http` (archivos), `getrandom` (fichas), `flate2` (grabaciones, ya en el repositorio), Node y `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): «Fase 2a» (lo que hay que respetar de Socket.IO), «Fase 2c» (ticks atrasados) y «Fase 2d».

## Antes de aprobar

1. **`server/` cambia en una cosa: la grabación, que pasa a la versión 4.** Cada tick dirá si mandó instantánea. Sin eso no se puede repetir lo que pasa cuando el servidor se atrasa y corre varios ticks seguidos (`syncPrimaries` solo corre en el último). Las grabaciones de la versión 3 dejan de servir.
2. **El servidor de Rust también graba.** Node repite esa partida y debe llegar al mismo estado en cada tick. Es la prueba de que lo que se jugó por la red es el mismo juego.
3. **Solo Resurgimiento.** El cliente no cambia, así que sus menús siguen mostrando los demás modos. Si el anfitrión pide otro, no empieza y sale un mensaje en el chat de la sala.
4. **Escucha solo en este equipo (`127.0.0.1`), en el puerto 3001.** Abrirlo a la red se pide con `HOST`, como en Node; la sesión en la LAN es la 2f.
5. **Queda para después:** panel `/admin`, registro de errores en `logs/` y `/health?perf` (fase 3), y las direcciones con versión con caché de un año (el juego pregunta por cada archivo al cargar).

## Global Constraints

- **Se trabaja en `dev-dairo`, en esta carpeta.** Sin worktrees, sin `push` y **sin commit** hasta que el usuario lo pida.
- **De `server/` solo cambia la grabación (Task 1).** No se toca `client/` ni `shared/`. Si aparece un error en JS, se anota y se porta igual.
- **Los mensajes se comparan como los lee el cliente:** el mismo JSON (sin `undefined`, con −0 como 0) y los mismos bytes en las tablas binarias.
- **Manejadores sin `async`** en `socketioxide`; el trabajo va en el cierre y se devuelve `std::future::ready(())`.
- **Un mensaje malformado nunca tumba el servidor.** Primero el límite de frecuencia, luego la limpieza y luego la sala, como en `guardedHandler`.
- **Ni fichas ni direcciones IP en las grabaciones.** Los nombres de personas se quedan en `recordings/`, fuera de git.
- **Primero la prueba en rojo;** al final de cada tarea, una mutación de control.
- **Entorno.** `export PATH="$HOME/.cargo/bin:$PATH"`, nunca dos `cargo` a la vez sobre el mismo `target`, y `rust/cocora-math/tests/data/rng.txt` no se agrega.

## Review Focus

- **Alguien vuelve de un corte mientras el servidor aún cree que sigue conectado:** manda el socket nuevo, el viejo se cierra y nunca hay dos en un cuerpo. Prueba: Task 4.
- **Un teléfono que deja de recibir:** se le saltan ticks y al volver recibe un fotograma clave, sin retrasar a los demás. Prueba: Task 5.
- **Empezar la partida con la malla sin terminar:** el tick no se detiene y los bots andan sin ella hasta que llega. Prueba: Task 5.
- **El anfitrión pide un modo o un mapa que Rust no juega:** la sala sigue abierta y se le dice. Prueba: Task 4.
- **Mensajes con tipos raros, enormes o a miles por segundo:** se descartan sin afectar a otros. Prueba: Task 3.

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `rust/cocora-proto/src/escribir.rs` | `packRows`, `packDeltaRows`, `StringTable` y escapes |
| `rust/cocora-sala/src/instantanea.rs` | `serializePlayers`, `selfStateOf`, `sendSelfStates` y lo que lleva `game_started` |
| `rust/cocora-sala/src/codificador.rs` | `WorldTickEncoder` |
| `rust/cocora-sala/src/vestibulo.rs` | `lobbyState` y `broadcastLobbyState` (se suman a lo que hay) |
| `rust/cocora-sala/src/grabacion.rs` | Leer la versión 4 y escribirla |
| `rust/cocora-server/src/limpieza.rs` | `sanitizers`, `RATE_LIMITS` y `RateLimiter` |
| `rust/cocora-server/src/conexiones.rs` | `ResumeTokens` y `attachConnections` |
| `rust/cocora-server/src/ritmo.rs` | `dueTicks` y el hilo dueño de la sala |
| `rust/cocora-server/src/archivos.rs` | El juego por HTTP, `/health` y `/api/next-seed` |
| `rust/cocora-server/src/red.rs` | Ya existe: opciones de Socket.IO y `Compuerta` |
| `test/rustServidor.test.js` | El cliente de Socket.IO contra el binario |

`sala_prueba.rs` se conserva detrás de `--eco`: la usa `rustSocket.test.js`.

---

### Task 1: Grabación, versión 4

**Files:** `server/gameRoom.js`, `server/recording/matchRecorder.js`, `tools/replay/replayMatch.mjs`, `rust/cocora-sala/src/grabacion.rs`; pruebas `replayMatch`, `replayRust`.

- [x] Prueba en rojo: una partida guionizada que corre tres ticks seguidos con `runScheduledTicks` y en la que alguien recoge dos armas largas dentro de esa tanda se repite sin diferencias.
- [x] La línea del tick lleva `em` (mandó instantánea). `RECORDING_VERSION = 4`; una versión 3 sale con código 2 en los dos repetidores.
- [x] Rust: `Sala::tick(ahora, hora_tick, manda)` corre `syncPrimaries` solo si `manda`.
- [x] Mutación: ignorar `em` en Rust.

### Task 2: Los cuatro mensajes, sin red

**Files:** `rust/cocora-proto/src/escribir.rs`, `rust/cocora-sala/src/{instantanea,codificador,vestibulo}.rs`; `tools/rust/vectoresProto.mjs`, `test/helpers/salaRust.mjs`.

**Interfaces:** produce `Codificador::codificar(&mut self, lleno: &Lleno) -> Mensaje` y `Codificador::clave(&self, lleno: &Lleno) -> Mensaje`; `Mensaje` separa el JSON de las tablas binarias.

- [x] Vectores: las mismas filas dan los mismos bytes que `packRows` y `packDeltaRows`, con escapes, tabla de textos llena y filas sin base.
- [x] En rojo: vaciar `DE_LA_RED` en `salaRust.mjs`. Las cuatro pruebas de la sala (`salaRust`, `salaRustPartidas`, `salaRustBots`, `salaRustBotsPartidas`) comparan también estos mensajes, uno a uno.
- [x] Portar en este orden: `lobby_state`, `self_state`, `game_started`, `world_tick`. En los escenarios no hay fauna, vehículos, avión ni drones: esas ramas del codificador van a la fase 3 y se detienen con `NoEntra` si llegan.
- [x] El fotograma clave a pedido (`requestKeyframe`, `WORLD_RESYNC`) va solo a quien lo pide y no toca el diferencial de los demás.
- [x] Mutaciones: fotograma clave cada 199 ticks; no borrar a quien se fue de `coldSig`; tormenta cada 4 ticks.

### Task 3: Limpieza y límites

**Files:** `rust/cocora-server/src/limpieza.rs`; `tools/rust/vectoresLimpieza.mjs`.

- [x] Vectores: para cada mensaje de `C2S`, unas 200 cargas (válidas, con tipos cambiados, `NaN`, textos largos, emojis y caracteres de control) y lo que devuelve su saneador en Node, o que se descarta.
- [x] Portar `sanitizers`, `sanitizeName`, `sanitizeChatText` y los de `shared/` que usan. Los textos se recortan por unidades UTF-16, como en JS.
- [x] `RateLimiter` con el reloj por parámetro: misma respuesta que Node en una serie grabada de 5.000 llamadas.
- [x] Un mensaje de `C2S` sin saneador ni manejador hace fallar una prueba, como en `validation.test.js`.
- [x] Mutación: quitar un límite; cambiar un recorte de texto.

### Task 4: Conexiones

**Files:** `rust/cocora-server/src/conexiones.rs`; `test/rustServidor.test.js`.

**Interfaces:** consume `limpieza`; produce `Orden { Entrada { ev, id, datos }, Entrar, Volver, Irse, … }`, lo que recibe el hilo de la sala.

- [x] En rojo, con el cliente real de Socket.IO contra el binario, los casos de `test/connections.test.js`: entrar, volver con la ficha, ficha gastada o inventada, respuesta perdida, plazo vencido, socket viejo sin notar el corte, no volver a tiempo, cerrar a propósito, quien no entró no recibe la partida, sala llena, expulsar y pasar el mando.
- [x] Fichas de 192 bits con `getrandom`. Los plazos se pueden acortar por opción para las pruebas.
- [x] Pedir un modo o un mapa que Rust no juega se revisa **antes** de tocar la sala y se contesta en el chat.
- [x] Mutaciones: no cerrar el socket viejo; no revocar la ficha usada.

### Task 5: El hilo de la sala

**Files:** `rust/cocora-server/src/ritmo.rs`, `rust/cocora-sala/src/{sala,grabacion}.rs`, `rust/cocora-server/src/red.rs`.

- [x] `dueTicks` con los casos de `tickScheduler.test.js`.
- [x] Un hilo del sistema es dueño de la sala: atiende las órdenes en su orden de llegada y corre los ticks a su hora. Nadie más la toca.
- [x] La malla se construye en otro hilo y se entrega entre dos ticks. Una malla de un mapa que ya no es el de la partida se descarta.
- [x] El mapa de la partida se arma fuera del hilo de la sala apenas se conoce, como `prepareNextMap`. Prueba: ningún tick de más de 50 ms al empezar.
- [x] El reparto respeta `Compuerta`: ticks saltados y fotograma clave al volver.
- [x] `COCORA_GRABAR=1` graba la versión 4. Prueba principal: cuatro clientes automáticos juegan 60 s con bots contra el binario, y `replayRecording` de Node repite la grabación sin diferencias, en los dos mapas.
- [x] Mutación: entregar las órdenes después del tick en vez de antes.

### Task 6: El juego en el navegador

**Files:** `rust/cocora-server/src/{archivos,main}.rs`; `test/rustServidor.test.js`.

- [x] Las mismas direcciones y carpetas que monta `server/index.js`, con ETag y `no-cache`. Una dirección que se sale de las carpetas da 404 (casos de `staticFiles.test.js`).
- [x] `/health`, `/api/next-seed`, `/favicon.ico` y `/api/client-error` (la acepta y la escribe en la consola, limpia y con tope). El identificador del código es el de `computeBuildId`.
- [x] En el navegador integrado, con un servidor de cada uno: entrar, empezar Resurgimiento con bots en los dos mapas, moverse, disparar, morir, reaparecer, recargar la página y terminar. Sin errores en la consola ni correcciones de más.
- [x] `test/e2e/lanMultiplayer.spec.js` contra el binario, en lo que sea de Resurgimiento.

### Task 7: Cierre

- [x] Medir frente a Node con 4 personas y 4 bots: tick completo (con instantánea), retraso del tick, memoria y ancho de banda por cliente.
- [x] CI: compilar el binario y correr `rustServidor`; rutas de `server/connections.js` y `server/staticFiles.js`.
- [x] `docs/MIGRACION_RUST.md`, `CAMBIOS.md`, filas y comandos de `CLAUDE.md` y las skills.
- [x] Todas las comprobaciones: lint, tipos, pruebas de JS, `cargo fmt`, `clippy`, `cargo test`, WASM y todos los `--comprobar`.
- [x] Escribir el plan de la 2f (las 5 grabaciones, carga y sesión en la LAN) y pedir su aprobación.
