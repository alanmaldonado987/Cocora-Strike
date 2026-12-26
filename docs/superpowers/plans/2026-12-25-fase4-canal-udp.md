# Fase 4 de la migración a Rust: el estado del mundo por UDP

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un paquete perdido en el Wi-Fi no detenga el juego de quien lo perdió: el `world_tick` y los pasos del jugador viajan por UDP, y lo demás sigue por WebSocket.

**Architecture:** El navegador abre un canal de datos de WebRTC sin orden ni reenvíos contra `cocora-server`, que atiende a todos en un solo puerto UDP con `str0m`. El servidor manda en cada paquete todos los ticks que ese cliente aún no ha confirmado, así que una pérdida se repone con el paquete siguiente y el códec no cambia. Si el canal no abre o se cae, todo vuelve al WebSocket.

**Tech Stack:** Rust 1.100, axum 0.8, socketioxide 0.19 y `str0m` 0.26 (nuevo). JavaScript del navegador (`RTCPeerConnection`). Node, `node:test` y Playwright con Chrome.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md), «Fases de migración» (fase 4) y «Riesgos y mitigaciones». Plan anterior: [fase 3g](2026-12-25-fase3g-administracion-carga-y-lan.md).

## Antes de aprobar

- **Se cambia WebTransport por WebRTC.** El plan original no sirve para la LAN: el navegador solo ofrece `WebTransport` en páginas seguras, y los demás jugadores entran por `http://<IP>:<puerto>`. Lo comprobé en Chrome 159: en una página `http://` que no es local, `WebTransport` no existe, y un canal de WebRTC sin orden ni reenvíos sí funciona. Tener WebTransport pediría HTTPS con un certificado instalado en cada equipo y teléfono.
- **Vuelve a cambiar `client/` y `shared/`,** que no se tocaban desde la fase 1. Son la capa de red (`client/js/net/`), tres mensajes nuevos en `shared/protocol.js` y el informe `MEDIDA`. `server/` no se toca: con Node el cliente nunca recibe la oferta y juega como hoy.
- **Queda apagado.** El servidor de Rust ofrece el canal solo con `COCORA_CANAL=1`. Así la sesión pendiente en la LAN sigue midiendo las fases 1 a 3 sin mezclar otra cosa. Encenderlo por defecto se decide en la fase 5.
- **Baja más datos.** Repetir los ticks sin confirmar cuesta entre 1 y 3 veces la bajada de hoy, según la latencia: de unos 20 KB/s a 60 como mucho con 8 personas. Es el precio de no esperar reenvíos, y supera el presupuesto de 30 KB/s que anota `shared/snapshotCodec.js`.
- **El ping real solo se sabe con gente.** Aquí la pérdida es simulada. El documento de la migración dice que, si la cola de envío ya resolvió el ping, esta fase se puede aplazar. Si puedes reunir al grupo pronto, conviene jugar la sesión antes de aprobar esto: el ping por mapa dirá si hace falta.
- **Un crate nuevo:** `str0m` (MIT o Apache-2.0), con su criptografía en Rust para no pedir otras herramientas al compilar.

Aprobar este plan no incluye commits.

## Lo que ya se sabe

| Hallazgo | Consecuencia |
|---|---|
| El `world_tick` va por diferencias, y el decodificador pide un fotograma clave si falta un número | Mandar cada tick una sola vez por UDP pediría un fotograma clave con cada pérdida. Por eso se repite lo no confirmado |
| `handlePlayerInput` ya descarta los pasos con `seq` repetida | El cliente puede repetir pasos sin tocar la simulación |
| `lastSeq` ya vuelve en cada tick | El cliente sabe qué pasos llegaron sin otro mensaje |
| Con 30 personas un tick pesa unos 1,5 KB, más que un paquete UDP | SCTP lo parte. Si se pierde un trozo se pierde el mensaje, y el siguiente lo repone |
| `str0m` no abre sockets ni hilos, admite `ice-lite` y separa a muchos clientes en un puerto con `Rtc::accepts` | Un solo puerto UDP, sin STUN ni TURN ni servicios de afuera |
| Hoy los eventos y los ticks llegan en orden entre sí, porque van por el mismo cable | Por dos caminos eso se pierde: un tick puede llegar antes que el evento que lo explica (tarea 4) |
| `C2S.ALIVE` mide el ping por el WebSocket | Con el canal abierto el ping se mide por el canal, o el informe hablaría del cable equivocado |

## Lo que cambió al hacerlo

- **Los fotogramas clave van por el WebSocket,** no por el canal: uno grande no cabía antes de caducar.
- **El canal usa `maxPacketLifeTime: 100`** en vez de cero reenvíos. Con `maxRetransmits: 0`, SCTP frenaba tras una pérdida y el canal iba peor que el WebSocket.
- **El servidor deja un canal si el cliente no confirma ticks nuevos en 1 s,** no solo si calla, y no ofrece más a quien se le queda atrás tres veces en 30 s.
- **Los mensajes se llaman** `channel_ready`, `channel_offer` y `channel_answer`.
- **`medirCanal.mjs`** usa `--sin-canal` y `--retardo`.

## Global Constraints

- Textos en español. En Rust, identificadores en español con `///` que nombra lo que porta; en JavaScript, en inglés.
- No se toca `server/`. El códec (`shared/snapshotCodec.js`, `snapshotBinary.js`) no cambia.
- `unsafe_code = "forbid"` sigue en `cocora-server`, y el hilo de la sala no espera a la red.
- `str0m` con `default-features = false` y `features = ["rust-crypto"]`; `Cargo.lock` va a git.
- Lo que llega por UDP pasa por `limpiar` y `Limitador`, los mismos del WebSocket, y se graba como `player_input`: la grabación se repite igual.
- Sin servidores de STUN o TURN, ni ningún otro servicio de afuera.
- No se cambia el cortafuegos: si el UDP está cerrado, se juega por WebSocket.
- Sin commits ni push.

## Review Focus

- El UDP está bloqueado: la persona entra y juega por WebSocket sin demora ni aviso.
- El canal se muere a mitad de partida (el teléfono cambia de red): antes de 1,5 s vuelve a recibir ticks por WebSocket, desde un fotograma clave.
- Un paquete viejo de la partida anterior llega después de `game_started`: no toca la partida nueva.
- Alguien manda UDP basura al puerto, o a nombre de otro: no llega a la sala ni gasta memoria.
- Un disparo llega por WebSocket antes que el paso que lo acompaña: sale desde un paso anterior como mucho, y no corrige al jugador.

## Archivos

| Archivo | Qué hace |
|---|---|
| `rust/cocora-server/src/canal.rs` (nuevo) | El puerto UDP, un `Rtc` por conexión, la oferta y el cierre |
| `rust/cocora-server/src/paquete.rs` (nuevo) | Escribir el paquete de estado y leer el de entrada |
| `rust/cocora-server/src/entregas.rs` (nuevo) | Los ticks sin confirmar de cada conexión |
| `rust/cocora-server/src/{conexiones,red,limpieza,opciones,main}.rs` | Repartir por canal o por cable, los mensajes y `COCORA_CANAL` |
| `client/js/net/rtcChannel.js` (nuevo) | Abrir, vigilar y cerrar el canal |
| `client/js/net/channelPackets.js` (nuevo) | Leer el paquete de estado y escribir el de entrada (sin DOM) |
| `client/js/net/{network,pingMeter,wasmReport}.js`, `shared/protocol.js` | Unir los dos caminos, el ping y el informe |
| `tools/rust/redMalaUdp.mjs` y `tools/rust/medirCanal.mjs` (nuevos) | Pérdida de paquetes UDP y la comparación con WebSocket |
| `test/{channelPackets,redMalaUdp,rustCanal}.test.js` (nuevos) | Formato, intermediario y canal en Chrome |

---

### Task 1: Comprobar `str0m` con el navegador

Es la tarea que decide. Si falla, se para y se replantea antes de tocar el cliente.

**Files:** Create: `rust/cocora-server/src/canal.rs`, `test/rustCanal.test.js`. Modify: `rust/cocora-server/{Cargo.toml,src/opciones.rs,src/main.rs,src/red.rs,src/limpieza.rs}`, `shared/protocol.js`.

**Interfaces:**
- Produces: `S2C.CHANNEL_READY = 'channel_ready'` (sin datos), `C2S.CHANNEL_OFFER = 'channel_offer'` (`{ sdp }`, 8.000 caracteres como mucho, 1 por segundo), `S2C.CHANNEL_ANSWER = 'channel_answer'` (`{ sdp }`).
- Produces: `pub struct Canal`, clonable; `Canal::abrir(puerto: u16, ordenes: Sender<Orden>) -> io::Result<Canal>`; `Canal::ofrecer(&self, sid: Sid, ip: IpAddr, sdp: String)`; `Canal::mandar(&self, sid: Sid, paquete: Bytes)`; `Canal::cerrar(&self, sid: Sid)`. Avisa con `Orden::CanalAbierto(Sid)`, `Orden::CanalCerrado(Sid)` y `Orden::PorCanal(Sid, Bytes)`.

- [x] **Step 1:** Prueba en `test/rustCanal.test.js`, con Chrome y una página `http://juego.prueba:<puerto>` (`--host-resolver-rules`): «el canal abre en una página http que no es local». Abre el Socket.IO, ofrece `createDataChannel('estado', { ordered: false, maxRetransmits: 0 })`, y espera `isSecureContext === false`, canal abierto en menos de 2 s, y un mensaje de 100 bytes y otro de 12.000 de vuelta con los mismos bytes.
- [x] **Step 2:** Correr `node --test test/rustCanal.test.js`. Debe fallar: no llega `channel_ready`.
- [x] **Step 3:** `canal.rs`: una tarea de tokio dueña del `UdpSocket` y de los `Rtc`; UDP en el mismo número de puerto que HTTP; `set_ice_lite(true)`; un certificado DTLS por arranque. El único candidato es la dirección local por donde entró el WebSocket de esa persona, que es a la que ya sabe llegar. Un `Rtc` por conexión: otra oferta reemplaza al anterior.
- [x] **Step 4:** `opciones.rs`: `COCORA_CANAL=1` lo enciende. Con `TRUST_PROXY=1` no se ofrece, porque la dirección local no es la que ve el jugador. Si el puerto UDP está ocupado, una línea en la consola y se sigue sin canal.
- [x] **Step 5:** Correr la prueba y verla pasar. Anotar si Chrome acepta como candidato `127.0.0.1`; si no, la prueba usa la dirección de la red del equipo y se salta cuando no haya.
- [x] **Step 6:** Prueba de basura: 10.000 paquetes UDP al azar y una oferta con texto inválido. El servidor sigue respondiendo `/health`, no aparece ninguna conexión y la memoria crece menos de 5 MB.
- [x] **Step 7:** Compilar en Linux y Windows con `--locked`: agregar la prueba a `.github/workflows/rust.yml` (se salta sin Chrome). Anotar cuánto crece el binario.

### Task 2: El paquete de estado y lo que falta por confirmar

**Files:** Create: `rust/cocora-server/src/paquete.rs`, `rust/cocora-server/src/entregas.rs`, `client/js/net/channelPackets.js`, `test/channelPackets.test.js`, `tools/rust/vectoresCanal.mjs`.

**Interfaces:**
- Produces (Rust): `paquete::cuerpo(sobre: &Sobre) -> Bytes`; `paquete::estado(partida: u32, eco: Eco, ticks: &[(u32, Bytes)]) -> Bytes`; `paquete::leer_entrada(&[u8]) -> Option<Entrada>` con `Eco { numero: u32, espera_ms: u16 }` y `Entrada { numero: u32, partida: u32, confirmado: i64, datos: Option<Value> }`.
- Produces (Rust): `Entregas::agregar(&mut self, n: u32, clave: bool, cuerpo: Bytes) -> Agregado`, con `Agregado::Listo` o `Agregado::PideClave`; `Entregas::confirmar(&mut self, n: i64)`; `Entregas::pendientes(&self) -> &[(u32, Bytes)]`.
- Produces (JS): `readStatePacket(buffer) → { matchId, echo, heldMs, ticks: [{ n, msg }] } | null`; `writeInputPacket({ number, matchId, ack, input }) → ArrayBuffer`.

Formato, en little endian. **Estado:** `u8` versión (1), `u32 matchId`, `u32` eco (el número del último paquete recibido de ese cliente), `u16` cuántos milisegundos lo tuvo el servidor antes de contestar, `u8` cuántos ticks y, por tick, `u32 n`, `u32` largo y el cuerpo. **Cuerpo:** `u32` largo y el JSON del `world_tick` sin sus tablas; luego, por tabla, `u8` cuál (0 `pb`, 1 `wb`, 2 `vb`, 3 `db`), `u32` largo y sus bytes. **Entrada:** `u8` versión, `u32 matchId`, `u32` número, `i32` último tick aplicado (−1: ninguno), `u8` si trae entrada y, si la trae, `f64` giro, `f64` inclinación, `u8` cuántos pasos (12 como mucho) y, por paso, `u32 seq`, `f64` `moveX`, `moveZ`, `yaw` y `pitch`, y `u8` botones. Van en `f64` porque la predicción y el servidor deben usar los mismos bits.

- [x] **Step 1:** Vectores: `vectoresCanal.mjs` escribe 200 paquetes de entrada de JavaScript y 200 cuerpos de `world_tick` de una partida grabada. Pruebas de ida y vuelta en los dos lenguajes: lo leído es idéntico, bit a bit, a lo que entrega el camino de Socket.IO.
- [x] **Step 2:** Pruebas de paquetes malos: cortado en cada byte, versión 2, largo mayor que el paquete, 13 pasos, `NaN`. Siempre `None` o `null`, sin pánico ni excepción.
- [x] **Step 3:** Pruebas de `Entregas`: con 5, 6 y 7 agregados y `confirmar(6)` queda el 7; confirmar el 4 después no revive nada; un fotograma clave borra lo anterior; con más de 8 ticks o 24 KB pendientes devuelve `PideClave` y queda vacía.
- [x] **Step 4:** Verlas fallar, implementar y verlas pasar: `cargo test -p cocora-server` y `node --test test/channelPackets.test.js`.

### Task 3: El servidor reparte por canal o por cable

**Files:** Modify: `rust/cocora-server/src/{conexiones,red,canal}.rs`. Test: `test/rustCanal.test.js`.

**Interfaces:**
- Consumes: `Canal`, `Entregas` y `paquete` de las tareas 1 y 2.
- Produces: `Via::{Cable, Canal(Entregas)}` en cada `Conexion`. Mientras es `Canal`, el `world_tick` sale solo por ahí.

- [x] **Step 1:** Prueba: una partida de 10 s de Resurgimiento en el pueblo con el canal abierto. Los ticks leídos por el canal, pasados por `WorldTickDecoder`, dan números seguidos y el mismo estado que los de otra persona por WebSocket.
- [x] **Step 2:** Prueba de pérdida: el cliente descarta uno de cada cinco paquetes. No falta ningún tick, y no se manda ningún `world_resync`.
- [x] **Step 3:** Prueba de corte: el cliente deja de confirmar sin cerrar. Antes de 1,5 s el siguiente `world_tick` llega por WebSocket y es un fotograma clave.
- [x] **Step 4:** Implementar. Al abrirse el canal: `Via::Canal` y fotograma clave. Pasa a `Via::Cable`, también con clave, si se cierra o si lleva 1 s sin ningún paquete del cliente. `Compuerta` sigue mandando sobre el cable, y `PideClave` sobre el canal.
- [x] **Step 5:** `Orden::PorCanal`: se ignora si el número no es mayor que el último o si la partida no es la actual; se confirma; y la entrada, si viene, pasa por `Limitador` y `limpiar("player_input", …)` y sigue el camino de `Orden::Mensaje`.
- [x] **Step 6:** Repetir la grabación de la prueba con `npm run repetir` y con `repetir` de Rust: sin diferencias.

### Task 4: El cliente

**Files:** Create: `client/js/net/rtcChannel.js`. Modify: `client/js/net/network.js`. Test: `test/rustCanal.test.js`, `test/channelPackets.test.js`.

**Interfaces:**
- Produces: `createRtcChannel({ socket, onPacket, onOpen, onClose, RTC = globalThis.RTCPeerConnection }) → { open: boolean, send(buffer), close() }`.
- Produces: `NetworkManager.applyWorldTick(raw)`, que usan los dos caminos, y `NetworkManager.transport` (`'udp'` o `'ws'`).

- [x] **Step 1:** `applyWorldTick`: sale de `S2C.WORLD_TICK` sin cambios, y descarta lo que no sea de `this.matchId` o tenga `n` menor o igual al último aplicado (el fotograma clave de una partida nueva sí entra). Prueba con el mismo tick por los dos caminos: se aplica una vez.
- [x] **Step 2:** `rtcChannel.js`: ofrece al recibir `channel_ready`, salvo con `?sincanal` o sin `RTCPeerConnection`. Si en 4 s no abrió, se cierra y no insiste hasta la próxima conexión. No detiene la entrada a la sala. Al reconectar el socket, empieza de nuevo.
- [x] **Step 3:** `sendPlayerState`: con el canal abierto manda los pasos nuevos y los no confirmados por `lastSeq`, los 12 más recientes, al mismo ritmo de 33 ms. Sin entrada que mandar (muerto, mirando a otro), un paquete vacío cada 50 ms que solo confirma.
- [x] **Step 4:** Prueba de orden: con los eventos del WebSocket 250 ms tarde y los ticks a tiempo, un jugador automático juega 60 s en el pueblo y 60 s en el Valle con un vehículo. Sin errores en la consola; muertes, reapariciones, armas en la mano y ocupantes de vehículos acaban iguales al estado del servidor. Lo que falle se arregla en su manejador, y se anota en `CAMBIOS.md`.
- [x] **Step 5:** Prueba del disparo: se pierde el paquete con el paso que lo acompaña. El impacto se registra y las correcciones no suben frente a la misma jugada sin pérdida.
- [x] **Step 6:** Partida completa en Chrome por el menú, con el canal y con `?sincanal`. Con `npm start` (Node), confirmar que `transport` es `'ws'` y no hay errores.

### Task 5: Ping e informes por el camino que se usa

**Files:** Modify: `client/js/net/{network,pingMeter,wasmReport}.js`, `client/js/main.js` (`reportInfo`), `rust/cocora-server/src/registro.rs`, `tools/replay/readReports.mjs`. Test: `wasmReport`, `readReports`, `rustServidorRegistro`.

- [x] **Step 1:** Con el canal abierto, el ping es el tiempo entre mandar el paquete `number` y recibir un estado con `echo >= number`, menos `heldMs`. Prueba con un reloj falso: 40 ms de red y 30 de espera dan 40.
- [x] **Step 2:** Campo `transporte=udp|ws` en `MEDIDA`, y cuántas veces cambió de camino. Un informe viejo sin el campo se lee como `ws`.
- [x] **Step 3:** `readReports.mjs` separa ping y correcciones por mapa y transporte.

### Task 6: Medir con pérdida

**Files:** Create: `tools/rust/redMalaUdp.mjs`, `tools/rust/medirCanal.mjs`, `test/redMalaUdp.test.js`.

**Interfaces:** Produces: `startBadUdp(port, { delayMs, jitterMs, lossPct, random }) → { port, close() }`, que pierde paquetes de verdad en los dos sentidos.

- [x] **Step 1:** Prueba de `redMalaUdp`: con `random` fijo, de 1.000 paquetes con 3 % faltan los que tocan, y los demás llegan con su retardo.
- [x] **Step 2:** `medirCanal.mjs`: 8 páginas de Chrome que cargan solo la capa de red, sin dibujar, contra Rust en el Valle con 8 bots, un minuto por caso. El canal pasa por `redMalaUdp`, cambiando el puerto del candidato en la respuesta, y el WebSocket por `redMala`. Casos: 0, 1, 3 y 5 % con 30 ± 10 ms, con canal y con `?sincanal`.
- [x] **Step 3:** Anotar por caso ping p50 y p99, espera entre ticks aplicados (p50, p99 y máximo), bajada por persona, fotogramas clave pedidos y tick de la sala. Con 3 % se debe cumplir:

| Medida | Con canal |
|---|---|
| Ping p99 | ≤ p50 + 60 ms |
| Espera p99 entre ticks aplicados | ≤ 160 ms, y menor que por WebSocket |
| Bajada | ≤ 3 veces la de WebSocket |
| Desconexiones | 0 |
| Tick de la sala, 95 % | ≤ 1 ms más que sin canal |

- [x] **Step 4:** 30 personas y 8 bots en el Malecón con canal y sin pérdida: el tick sigue por debajo de 10 ms en el 95 %, y ninguno pasa de 50.
- [x] **Step 5:** Si una cifra no se cumple, se escribe así y se busca la causa. No se cambia el umbral.

### Task 7: Guía de la LAN y cierre

**Files:** Modify: `docs/PRUEBA_LAN_RUST.md`, `docs/MIGRACION_RUST.md`, `CAMBIOS.md`, `CLAUDE.md`, `README.md`, `.claude/skills/{cocora-arquitectura,cocora-dependencias}/SKILL.md`.

- [x] **Step 1:** Guía: dos partidas más, la misma con canal y con `?sincanal`, y qué decir si Windows pregunta por el cortafuegos (es decisión de quien aloja). Ensayarlas en este equipo.
- [x] **Step 2:** `MIGRACION_RUST.md`: «Fase 4» con las medidas, y corregir WebTransport por WebRTC en la arquitectura, las fases y los riesgos, con el motivo.
- [x] **Step 3:** `CLAUDE.md`: `COCORA_CANAL`, `?sincanal`, `medirCanal.mjs` y una fila «Canal UDP» en la tabla de dependencias.
- [x] **Step 4:** `npm run check`, `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked`, `npm run wasm` con sus pruebas, y los `--comprobar`.
- [x] **Step 5:** Cerrar servidores y navegadores. Decir qué queda abierto: la sesión en la LAN, que cierra las fases 1 a 4.

## Lo que no entra

- Encenderlo por defecto, empaquetar el servidor de Rust y retirar Node: fase 5.
- Jugar por internet a través de un router (necesita STUN y abrir puertos) y HTTPS.
- Pasar los eventos al canal: son pocos y deben llegar todos.
