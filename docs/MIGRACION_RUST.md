# Plan de migración del servidor de CocoraStrike a Rust

17 de diciembre de 2026 · Dairo Carrasquilla · Documento vivo: https://claude.ai/artifact/DUNrDjnRSUs4uELK3D4w8C

**Estado (17-12-2026):** fase 0 terminada (código en `dev-dairo`, commit `9ee1f16`); falta su prueba de salida con las 5 partidas grabadas en la LAN. Pendiente de decidir para la fase 1: que el servidor de Node también use el núcleo WASM, para que cliente y servidor ejecuten el mismo código hasta la fase 2.

## Fases atendidas

### Fase 0 · Preparación en Node — código terminado el 17-12-2026 (commit `9ee1f16`)

| Entregable | Estado | Dónde |
| --- | --- | --- |
| Cola de envío: a una conexión congestionada no se le acumulan `world_tick`; al recuperarse recibe un fotograma clave | Hecho | `server/room/sendGate.js`; `/health?perf` → `net` |
| Azar de sala con semilla (la lógica de la sala ya no llama a `Math.random`) | Hecho | `room.random()`, `room.setRandomSeed()` en `server/gameRoom.js` |
| Reloj de sala (la lógica ya no llama a `Date.now()`); la hora queda fija durante cada tick y cada mensaje | Hecho | `room.now()`, `room.setClock()`, `room.input()` |
| Tabla mensaje → acción de la sala, compartida por las conexiones y el reproductor | Hecho | `server/roomInputs.js` |
| Grabador de partidas (sesión completa del servidor) | Hecho | `COCORA_GRABAR=1` (o `COCORA_GRABAR_DIR`) → `recordings/*.cocorarec.gz`; `server/recording/` |
| Reproductor de partidas | Hecho | `npm run repetir -- <archivo>`; `tools/replay/replayMatch.mjs` |
| Workspace de Cargo, `cocora-math` (generador de Node bit a bit, compila a WASM) y CI | Hecho | `rust/`, `tools/rust/vectoresRng.mjs`, `.github/workflows/rust.yml` |
| Horneado de los datos de mapas a binario | Movido a la fase 1 | Su formato lo decide `cocora-map` |
| Prueba de salida: 5 partidas reales grabadas en la LAN que se repiten igual | Pendiente (equipo) | 2 Battle Royale con bots, 2 Resurgimiento pueblo, 1 carguero |

**Verificación:** una partida real (navegador, 8 bots, física Rapier y malla de navegación) grabada y repetida dio 1.682 ticks idénticos. Suite: 1.946 de 1.949 pruebas pasan; las 3 que fallan son las del mapa determinista en Linux, que ya fallaban antes.

**Decisiones tomadas en la fase:** se graba la sesión completa del servidor (el estado de la sala de espera también sale del azar); la sala se crea con semilla cuando se graba; las fichas de reanudación no se graban; la prueba «bots en el Malecón: 40 s de paseo» es inestable también sin estos cambios.

**Cómo grabar y repetir (Windows, PowerShell):** `$env:COCORA_GRABAR=1; npm start` y al terminar `npm run repetir -- recordings\<archivo>.cocorarec.gz`, que debe decir `OK`.

## Resumen

El servidor autoritativo pasa de Node/Socket.IO a Rust (tokio) en seis fases, sin detener el juego: cada fase deja una versión jugable y se puede volver atrás. El cliente three.js se queda en JavaScript. La simulación (física, movimiento, mapa, snapshots) se escribe una sola vez en Rust y el cliente la usa compilada a WASM, para que la predicción del cliente y el servidor calculen exactamente lo mismo.

**Qué se gana**

- Transporte tipo UDP nativo: WebTransport con datagramas para el estado del mundo, sin el bloqueo de cabeza de línea de TCP que hoy produce los picos de ping en Wi-Fi.
- Varias salas por proceso usando todos los núcleos, sin pausas del recolector de basura.
- Una sola implementación de las reglas: hoy `shared/` corre en dos motores JS; después habrá un único núcleo.

**Qué no cambia**

- El render, la interfaz, el audio, los assets y el lanzador Electron del cliente.
- El protocolo de mensajes (`shared/protocol.js`) se conserva en la fase 1 y solo se amplía después.

**Condición para arrancar:** primero se termina la etapa 1 ya propuesta (control de la cola de envío en el servidor actual y diagnóstico de red). Si con eso el ping se estabiliza, la migración se puede aplazar sin costo; el plan sigue valiendo para cuando haga falta escalar a internet.

## Inventario del servidor actual

Se migran unas 51.000 líneas: 14.000 del servidor y 37.000 de `shared/` (de ellas 15.000 son datos de mapas que se convierten, no se reescriben). Medido sobre `main` en el commit `47e5ce4`.

| Área | Archivos principales | Líneas | Destino en Rust |
| --- | --- | --- | --- |
| Red, conexiones y administración | `index.js`, `connections.js`, `validation.js`, `staticFiles.js`, `adminWeb.js`, `admin/`, `clientErrors.js` | 2.191 | `cocora-server` (axum + socketioxide, luego wtransport) |
| Sala, bucle y modos | `gameRoom.js`, `tickScheduler.js`, `lobby.js`, `teams.js`, `resurgence.js`, `storm.js` | 3.147 | `cocora-server` (actor por sala) |
| Combate y armas | `combat.js`, `lagCompensation.js`, `explosives.js`, `placedExplosives.js`, `vehicleWeapons.js`, `playerActions.js` | 3.017 | `cocora-sim` |
| Mundo | `loot.js`, `vehicles.js`, `interactables.js`, `drones.js`, `wildlife.js`, `airdrops.js`, `containers.js` | 3.364 | `cocora-sim` |
| Bots y navegación | `bots.js`, `botTactics.js`, `botNav.js`, `nav/` (Recast en un worker) | 2.157 | `cocora-bots` |
| Física compartida | `shared/physics/` (Rapier determinista, `playerController.js`, colisiones, vehículos) | 4.150 | `cocora-sim` |
| Generación de mapas | `shared/map/` sin datos, `mapRegistry.generateMap` | 9.828 | `cocora-map` |
| Datos de mapas | `shared/map/*.data.js` | 15.079 | Archivos binarios horneados por un script, no código |
| Reglas y catálogos | `config.js`, `weapons.js`, `teamMode.js`, `vehicles.js`, `hitbox.js` y otros 30 | 7.078 | `cocora-rules` |
| Codificación de red | `protocol.js`, `snapshotCodec.js`, `snapshotBinary.js` | 987 | `cocora-proto` |

**Lo que hace delicada la migración**

- El cliente predice el movimiento con el mismo `shared/physics/playerController.js` que usa el servidor (`client/js/net/prediction.js`). Si las dos copias difieren en un decimal, el jugador ve correcciones y tirones.
- El mapa se genera a partir de una semilla en ambos lados. `shared/` usa funciones trigonométricas de JavaScript en 43 archivos (393 llamadas); en Rust hay que usar la crate `libm` para obtener resultados idénticos en todos los equipos.
- El cliente importa 54 módulos de `shared/`. Por eso el núcleo compartido debe llegarle como WASM y no como una segunda copia en JavaScript.
- Hay 299 archivos de prueba; la mayoría prueban `shared/` y el servidor, y son la referencia de comportamiento para la versión en Rust.

## Arquitectura objetivo

Un workspace de Cargo con ocho crates. El núcleo de simulación no sabe nada de red ni de reloj: avanza un paso fijo con unas entradas y devuelve un estado. Lo usan el binario del servidor y el módulo WASM del cliente.

Esquema: un solo núcleo en Rust corre en el servidor y, como WASM, en el cliente.

- **Cliente (navegador o Electron):** transporte (WebTransport, con WebSocket de respaldo); three.js, que sigue en JavaScript (render, interfaz, audio, entrada); `cocora-wasm` (predicción, mapa, decodificar snapshots).
- **Servidor (binario Rust con tokio):** red y HTTP (axum, socketioxide, wtransport); salas, una tarea tokio cada una (bucle de 20 Hz, cola de envío acotada); `cocora-bots` (IA y navegación con Recast); `cocora-sim` nativo (física Rapier, combate, mundo).
- **Entre ambos:** datagramas para el estado del mundo y un stream fiable para eventos.
- **Crates compartidos del núcleo** (compilan a WASM para el cliente y nativo para el servidor): `cocora-math`, `cocora-map`, `cocora-sim`, `cocora-rules`, `cocora-proto`.

El cliente conserva three.js y solo cambia su capa de red (`client/js/net/`) y la predicción, que pasa a llamar al WASM. El servidor ya no comparte archivos JavaScript con el cliente: comparte crates.

| Crate | Contenido | Compila a | Dependencias clave |
| --- | --- | --- | --- |
| `cocora-math` | Vectores, generador con semilla, trigonometría determinista (puerto de `shared/math.js`) | Nativo y WASM | `glam`, `libm` |
| `cocora-map` | Generación por semilla y carga de los datos de mapas horneados | Nativo y WASM | `cocora-math` |
| `cocora-sim` | Física, `playerController`, colisiones, combate y mundo; paso fijo sin entrada/salida | Nativo y WASM | `rapier3d` con `enhanced-determinism` |
| `cocora-rules` | Configuración, armas, vehículos y modos (de `config.js`, `weapons.js`, `teamMode.js`) | Nativo y WASM | `serde` |
| `cocora-proto` | Mensajes y codec binario de snapshots, compatible byte a byte con `snapshotCodec.js` en la fase 2 | Nativo y WASM | `bytes` |
| `cocora-bots` | IA de bots, navmesh y multitud | Nativo | `recastnavigation-sys` |
| `cocora-server` | Binario: HTTP, Socket.IO, WebTransport, salas, lobby, administración | Nativo | `tokio`, `axum`, `socketioxide`, `wtransport`, `tracing` |
| `cocora-wasm` | Funciones que el cliente llama desde JavaScript | WASM | `wasm-bindgen` |

**Modelo de ejecución del servidor**

- Runtime de tokio con varios hilos. Cada sala es una tarea propia: recibe las entradas por un canal acotado y avanza con `tokio::time::interval` a 20 Hz, con un máximo de 4 ticks de recuperación como el `MAX_CATCHUP_TICKS` actual.
- La sala nunca espera a la red. Cada conexión tiene su tarea y una cola de salida acotada: si se llena, se descartan los `world_tick` viejos y se marca un keyframe pendiente.
- El trabajo pesado y puntual (generar un mapa, construir el navmesh) va a `spawn_blocking`, como hoy va a `worker_threads`.
- Compatibilidad: `socketioxide` habla el protocolo de Socket.IO que usa el cliente actual, así que en la fase 2 el cliente se conecta sin cambios ([socketioxide](https://github.com/Totodore/socketioxide)).
- WebTransport con `wtransport` sobre QUIC: datagramas sin orden ni garantía para el estado del mundo y un stream confiable para eventos ([wtransport](https://docs.rs/wtransport/)).
- Observabilidad con `tracing`; `/health?perf` conserva sus campos (`tickMs`, `lateMs`, recuperaciones) para comparar con Node.
- Los `*.data.js` de mapas se convierten con un script a binarios incluidos en el ejecutable.

## Fases de migración

La migración reemplaza el servidor por partes: Node sigue siendo el servidor por defecto hasta la fase 5, y cada fase termina en una prueba objetiva antes de empezar la siguiente.

Cada fase deja el juego jugable y termina en una prueba de salida (duraciones estimadas con dos personas a tiempo completo):

| Fase | Duración | Juegan en | Prueba de salida |
| --- | --- | --- | --- |
| 0 · Preparación en Node | 2–3 semanas | Node | 5 partidas grabadas que se reproducen igual en Node |
| 1 · Núcleo de simulación | 6–8 semanas | Node (cliente con WASM opcional) | Mapa y movimiento idénticos bit a bit: decisión de seguir o parar |
| 2 · Resurgimiento en Rust | 6–8 semanas | Node (BR) y Rust (Resurgimiento) | Pueblo y carguero reproducidos sin diferencias |
| 3 · Battle Royale completo | 8–12 semanas | Rust en pruebas, Node por defecto | 30 jugadores con bots y sesión LAN de 7 o más sin regresiones |
| 4 · WebTransport | 3–4 semanas | Rust | Ping p99 estable con 3 % de pérdida simulada |
| 5 · Corte y retiro de Node | 2–3 semanas | Rust | Dos semanas sin regresiones en partidas reales |

La prueba de la fase 1 es la decisión principal del plan: si el núcleo no da resultados idénticos en servidor y cliente, se replantea antes de invertir en el resto.

**Entregables por fase**

1. **Fase 0 · Preparación en Node**
   - Etapa 1: cola de envío por cliente que descarta `world_tick` viejos y envía un keyframe al recuperarse.
   - Generador con semilla y reloj de sala en lugar de `Math.random` y `Date.now()`.
   - Grabador de partidas y 5 grabaciones reales en la LAN.
   - Workspace de Cargo, CI para nativo y `wasm32`, script que hornea los datos de mapas a binario.
2. **Fase 1 · Núcleo de simulación**
   - `cocora-math`, `cocora-map`, `cocora-sim` (física y `playerController`) y el decodificador de `cocora-proto`.
   - Paridad: hash del mapa para cada mapa (valle, malecón, pueblo, carguero) y 10.000 pasos de movimiento idénticos.
   - `client/js/net/prediction.js` llama al WASM detrás de un interruptor de configuración.
3. **Fase 2 · Resurgimiento en Rust**
   - `cocora-server` con axum y socketioxide: los mismos eventos de `shared/protocol.js` y el mismo snapshot binario.
   - Salas, lobby, selector de mapa, equipos, combate, botín, explosivos y el modo Resurgimiento.
   - El binario corre en otro puerto; el lobby de Rust solo ofrece los modos ya migrados.
4. **Fase 3 · Battle Royale completo**
   - Tormenta, avión y paracaídas, vehículos y sus armas, drones, fauna, paquetes aéreos y contenedores.
   - `cocora-bots` con Recast; el navmesh se construye en `spawn_blocking`.
   - Administración web, registro de errores del cliente y `/health?perf`.
5. **Fase 4 · WebTransport**
   - El cliente intenta WebTransport y cae a WebSocket, detrás de `client/js/net/socketTransport.js`.
   - `world_tick` por datagramas. Un datagrama admite unos 1.200 bytes y hoy el `world_tick` promedia unos 720 bytes por tick (14,4 KB/s a 20 Hz), así que cabe; los keyframes van por el stream confiable.
   - Certificado autofirmado de corta vida que el servidor renueva solo; su hash se entrega al cliente por HTTP.
6. **Fase 5 · Corte y retiro de Node**
   - `electron-builder.servidor.json` empaqueta el binario de Rust en lugar de Node.
   - Varias salas por proceso; se retira `server/` y el cliente deja de cargar `shared/` en JavaScript salvo lo que no es simulación.

## Paridad y pruebas

La regla de la migración: una partida grabada en Node, reproducida en Rust con las mismas entradas, debe dar el mismo estado en cada tick. Sin esa comparación automática no hay forma segura de saber que la versión nueva se comporta igual.

**1. Volver determinista el servidor de Node (fase 0).** Hoy el servidor usa `Math.random` 68 veces en 17 archivos (19 solo en `bots.js`) y `Date.now()`/`performance.now()` en 20. Se reemplazan por un generador con semilla por sala y por un reloj de sala basado en el número de tick. Es un cambio pequeño en Node y sirve también para depurar bugs sin Rust.

**2. Grabador de partidas.** El servidor de Node guarda por partida la semilla, el mapa y, por tick, las entradas recibidas de cada jugador y un resumen del estado (posiciones, vida, munición, botín, fase). Se graban partidas reales en la LAN: Battle Royale con bots, Resurgimiento en pueblo y carguero.

**3. Reproductor en Rust.** Lee esas grabaciones, alimenta las mismas entradas y compara tick a tick. Tolerancia:

- Mapa y movimiento del jugador: idénticos, bit a bit (hash del heightfield, de los colliders y de cada posición).
- Combate, botín y reglas: mismos eventos en el mismo tick (impactos, muertes, recogidas).
- Bots: mismo comportamiento con la misma semilla; si una diferencia de navegación lo impide, se comparan métricas (muertes por partida, tiempo vivo, distancia recorrida) dentro de un 5 %.

**4. Pruebas que ya existen.** Las pruebas de `shared/` (por ejemplo `rapierWorld.test.js`, `cover.test.js`, `botNav.test.js`) se traducen a pruebas de Rust con los mismos casos y valores esperados, y se marcan en una tabla de equivalencia para saber cuáles faltan.

**5. Carga y red.** Los scripts de simulación ya usados (`carga.mjs`, `ancho.mjs`) se repiten contra el binario de Rust con los mismos escenarios: 30 jugadores con bots difíciles en el valle y 8 en carguero. La red se prueba con pérdida simulada (`tc netem` en Linux o `clumsy` en Windows) de 1 %, 3 % y 5 %.

**6. Pruebas en LAN.** Antes de cerrar cada fase, una sesión con 7 o más jugadores reales, midiendo ping p50/p99 y correcciones de predicción por minuto.

## Riesgos y mitigaciones

El riesgo mayor es que la física nativa del servidor y la WASM del cliente no den exactamente lo mismo; por eso se prueba en la fase 1, antes de escribir el resto del servidor.

| Riesgo | Señal temprana | Mitigación |
| --- | --- | --- |
| Rapier nativo y Rapier WASM difieren | El hash del mundo tras 10.000 pasos no coincide | Misma versión de `rapier3d` con `enhanced-determinism` y sin `simd8` en ambos lados ([Rapier: determinismo](https://www.rapier.rs/docs/user_guides/rust/determinism)); valores iniciales calculados con `libm`. Si aun así difiere, el servidor también corre el núcleo como WASM con `wasmtime` |
| Matemáticas de JS frente a Rust en la generación del mapa | Alturas del terreno distintas en el reproductor | El mapa lo genera solo el núcleo de Rust (servidor y cliente), nunca dos implementaciones |
| El equipo aprende Rust a la vez que migra | La fase 1 tarda más del doble de lo estimado | La fase 1 es la escuela: un solo crate puro, sin red ni async. Revisión de código cruzada y `clippy` obligatorio en CI |
| Funciones nuevas del juego mientras se migra | Cambios en `server/` o `shared/` que el puerto de Rust no tiene | Congelar reglas por fase; cada cambio a `shared/` durante la migración lleva su versión en Rust en el mismo PR, verificado por el reproductor |
| WebTransport en LAN necesita certificado | El cliente no conecta por QUIC | Certificado autofirmado ECDSA de 14 días o menos que el servidor renueva solo, con su hash enviado al cliente por HTTP (`serverCertificateHashes`); si falla, el cliente usa WebSocket |
| `wtransport` aún no se considera listo para producción | Errores o cambios de API en actualizaciones | Encapsular el transporte detrás de un trait propio; WebSocket queda siempre como respaldo |
| Navegación de bots con otra librería | Bots atascados o rutas distintas | Usar los bindings de la misma Recast en C++ (`recastnavigation-sys`) en lugar de un puerto nuevo; validar con las métricas de bots del reproductor |
| Tamaño del WASM en el cliente | Descarga inicial más lenta | `wasm-opt -Oz`, cargar el WASM en paralelo con los assets; medir contra el `rapier3d-deterministic-compat` que ya se descarga hoy |

## Estimación, equipo y criterios para seguir o detenerse

Estimación aproximada: de 27 a 38 semanas (6 a 9 meses) con dos personas a tiempo completo que ya programan bien en JavaScript y aprenden Rust durante la fase 1. Con dedicación parcial, el plazo crece en proporción. Es una estimación de orden de magnitud, no un compromiso: se recalcula al cerrar la fase 1, que es la que mide la velocidad real del equipo.

**Reparto sugerido**

- Persona A: núcleo de simulación (física, mapa, combate) y su versión WASM en el cliente.
- Persona B: servidor (red, salas, lobby, administración), transporte y empaquetado.
- Ambas: reproductor de partidas y sesiones de prueba en LAN.

**Herramientas y costos**

- Rust estable con `cargo`, `clippy`, `rustfmt`, `cargo-nextest`, `wasm-pack` y `wasm-opt`.
- CI que compile y pruebe nativo y `wasm32-unknown-unknown` en cada PR, y que corra el reproductor con las grabaciones.
- El portable del servidor deja de llevar Electron: el binario de Rust es mucho más pequeño que los 266 MB actuales y arranca sin Node instalado.

**Seguir si, al cerrar la fase 1:**

- El mapa y el movimiento coinciden bit a bit entre Rust nativo y el WASM del cliente en las 5 grabaciones.
- La fase 1 terminó en 10 semanas o menos.
- El cliente con el WASM mantiene sus FPS en calidad baja.

**Detenerse o replantear si:**

- La etapa 1 (cola de envío y diagnóstico) resuelve el ping y no hay planes de jugar por internet ni de más salas simultáneas.
- Rapier nativo y WASM no coinciden y la alternativa (núcleo WASM también en el servidor) cuesta más del doble de CPU por tick.
- La fase 1 supera el doble de lo estimado: en ese caso conviene la alternativa menor, que es solo el canal UDP con geckos.io o una pasarela pequeña en Rust, manteniendo el servidor en Node.

## Fuentes

- [socketioxide: servidor de Socket.IO para tokio y axum](https://github.com/Totodore/socketioxide)
- [wtransport: documentación de la crate](https://docs.rs/wtransport/) y [estado de la versión 0.7](https://docs.rs/crate/wtransport/latest)
- [Rapier: determinismo entre plataformas](https://www.rapier.rs/docs/user_guides/rust/determinism)
- [recastnavigation-sys: bindings de Recast para Rust](https://github.com/andriyDev/recastnavigation-rs-sys)
- [MDN: WebTransport, Baseline 2026](https://developer.mozilla.org/docs/Web/API/WebTransport_API) y [opción serverCertificateHashes](https://developer.mozilla.org/docs/Web/API/WebTransport/WebTransport)
- Código medido: repositorio Cocora-Strike, rama `main`, commit `47e5ce4`
