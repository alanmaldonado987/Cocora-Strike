# Fase 3g de la migración a Rust: administración, red para teléfonos, carga y sesión

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el servidor de Rust tenga lo que le falta frente a Node por fuera de la partida, y comprobar que aguanta 30 personas con bots y una red con pérdidas.

**Architecture:** Todo va en `cocora-server`; la sala no cambia. Los archivos por HTTP se parten en tres módulos (`archivos.rs`, `pagina.rs`, `comprimidos.rs`), y se agregan `admin.rs`, `consola.rs` e `informe.rs`. La carga usa las herramientas que ya existen en `tools/rust/`.

**Tech Stack:** Rust 1.100, axum 0.8 y los crates de hoy, más `brotli`, `regex`, `ureq` y `memory-stats`, y `flate2`, que ya entra por otro crate. Node y `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md), «Fase 3a» (reparto), «Fase 2e» y «Fase 2f» (servidor y carga) y «Fases de migración». Plan anterior: [fase 3f](2026-12-25-fase3f-equipos-carrera-practica.md).

## Antes de aprobar

- **Con esto el código de la fase 3 queda terminado, pero la fase no se cierra.** Su prueba de salida pide también una sesión en la LAN con 7 personas o más, que solo puedes hacer con el grupo. La misma sesión cierra las fases 1 y 2.
- **Se agregan cuatro crates:** `brotli` (comprimir), `regex` (leer los `import` y limpiar textos), `ureq` (el botón «IP pública» del panel, que consulta `api.ipify.org` por HTTPS, como en Node) y `memory-stats` (la memoria que muestra el panel). La versión de cada uno se fija al agregarlo, con la skill `cocora-dependencias`.
- **La pérdida de paquetes es simulada.** Se hace con el intermediario que ya usamos: un paquete perdido en TCP se nota como un retardo, y eso es lo que imita. No instala nada ni pide permisos de administrador. Una pérdida real queda para la fase 4, con WebTransport.
- **Los paneles son los mismos.** Se sirve `server/admin/` tal como está; no se toca `client/`, `server/` ni `shared/`.
- **`npm start` sigue en Node.** El cambio de servidor es de la fase 5.

Aprobar este plan aprueba solo la 3g. No incluye commits.

## Lo que ya se sabe

| Hallazgo | Consecuencia |
|---|---|
| `archivos.rs` sirve todo sin comprimir y preguntando cada vez | Un teléfono por Wi-Fi baja más del doble y hace cerca de 500 preguntas en cada visita |
| `server/staticFiles.js` arma la página con direcciones `/v/<versión>/…` y la lista de módulos | La página de Rust se puede comparar con la de Node, cambiando solo la versión |
| `fs.watch` avisa en Node cuando cambia un archivo; sin avisos, Node vuelve a mirar cada 1,5 s | En Rust se usa ese segundo camino, sin otro crate |
| `/admin` se protege con variables de entorno, y sin `ADMIN_PASSWORD` no existe | Igual en Rust: ninguna clave va en el código ni en el repositorio |
| Rust no lee `TRUST_PROXY` | Entra aquí: la IP del panel, del registro y de los avisos sale de `X-Forwarded-For` solo con `TRUST_PROXY=1` |
| La consola de Rust son unos 12 `println!` sueltos | Pasan por `consola.rs`, que además guarda las últimas 500 líneas para el panel |
| `DEFAULT_MAX_HUMANS` es 24 | La carga usa `MAX_PLAYERS=30` |
| `cargaServidor.mjs` solo juega Resurgimiento | Se le agrega la rotación por los cinco modos y los cuatro mapas |

## Global Constraints

- Respuestas y textos en español. Identificadores de Rust en español, con `///` que nombra la función de JS.
- No se toca `client/`, `server/` ni `shared/`. Un error de Node se copia y se anota en Pendientes.
- La contraseña de las pruebas se genera en cada corrida y no se escribe en ningún archivo ni en la salida.
- `unsafe_code = "forbid"` sigue en `cocora-server`.
- Nada lento en el hilo de la sala: leer, comprimir y consultar la IP van en `spawn_blocking`.
- Sin commits ni push.

## Review Focus

- El servidor detrás de un proxy sin `TRUST_PROXY`: una cabecera `X-Forwarded-For` inventada no debe saltarse la lista de IP ni el límite de intentos.
- Alguien edita un archivo con el servidor abierto: la página siguiente trae la versión nueva, y lo que cambió no queda guardado un año.
- Se borra la carpeta de comprimidos con el servidor andando: el archivo se sirve sin comprimir y se vuelve a hacer.
- Dos teléfonos piden a la vez el mismo archivo sin comprimir: se comprime una sola vez.
- La sala está ocupada o se cerró: el panel responde con error y no se queda esperando.

## Archivos

| Archivo | Qué hace |
|---|---|
| `rust/cocora-server/src/archivos.rs` | Qué archivo es cada dirección, sus cabeceras y su tipo |
| `rust/cocora-server/src/pagina.rs` (nuevo) | La versión, la lista de módulos y la página armada |
| `rust/cocora-server/src/comprimidos.rs` (nuevo) | Brotli y gzip, una vez por archivo, en el disco |
| `rust/cocora-server/src/admin.rs` (nuevo) | `/admin`: entrar, salir, estado, registro e IP pública |
| `rust/cocora-server/src/consola.rs` (nuevo) | Lo que se escribe en la consola, con las últimas 500 líneas |
| `rust/cocora-server/src/informe.rs` (nuevo) | `perf_report`: limpieza, límite y la línea |
| `rust/cocora-server/src/{opciones,red_local,web,conexiones,main}.rs` | Variables nuevas, IP detrás del proxy y rutas |
| `test/rustServidorHttp.test.js` | Lo de archivos, contra la misma respuesta de Node |
| `test/rustServidorAdmin.test.js` (nuevo) | El panel, en un proceso de verdad |
| `tools/rust/{redMala,medirServidor,cargaServidor}.mjs` | Pérdida, 30 personas y rotación de modos |

### Task 1: Direcciones con versión

- [x] **Step 1: Pruebas que fallan** en `rustServidorHttp`: la página de Rust es igual a la de Node al cambiar la versión por la misma palabra; `/v/<versión de ahora>/shared/config.js` lleva `public, max-age=31536000, immutable`; con otra versión, `no-cache`; al cambiar un archivo de una carpeta de prueba, la página trae otra versión; ninguna dirección con `/v/` se sale de las carpetas.
- [x] **Step 2:** `pagina.rs`: `computeVersion`, `moduleList`, `buildPage` y `currentVersion`, con la revisión cada 1,5 s. La página queda lista al arrancar.
- [x] **Step 3: Mutación:** servir como guardable un archivo cambiado después de calcular la versión.

### Task 2: Compresión

- [x] **Step 1: Pruebas que fallan:** desde otra dirección de este equipo que no sea `127.0.0.1`, texto y GLB llegan en brotli o gzip y al abrirlos son iguales al archivo; desde `127.0.0.1`, sin comprimir; menos de 1.400 bytes o más de 24 MB, sin comprimir; con la carpeta borrada, llega entero; dos pedidos a la vez comprimen una vez; `Range` recibe el archivo entero. Sin red en el equipo, la prueba se salta y lo dice.
- [x] **Step 2:** `comprimidos.rs`: `compressedFile` y `encodingFor`, con la carpeta `cocora-comprimidos-rust` en la temporal del sistema.
- [x] **Step 3:** Medir la primera visita y la segunda (bytes, peticiones y segundos) en los dos servidores, con la red limitada a 20 Mbit/s y 30 ms.

### Task 3: Panel de administración

- [x] **Step 1: Pruebas que fallan** en `rustServidorAdmin`, las mismas de `adminWeb.test.js`: sin contraseña no existe (404); sin sesión va al login o recibe 401; ocho intentos fallidos bloquean la IP por 10 minutos; con sesión ve el estado, cambia el registro, limpia y sale; una IP por fuera de la lista recibe 403; un cambio que no llega como JSON recibe 415. Además: `X-Forwarded-For` se ignora sin `TRUST_PROXY=1`, y las cabeceras de seguridad y de la cookie son las de Node.
- [x] **Step 2:** `opciones.rs` lee `ADMIN_*` y `TRUST_PROXY`; `red_local.rs`, `ipAllowed` con sus casos de Node.
- [x] **Step 3:** `consola.rs` y `admin.rs`. La sala responde por `Orden::Pregunta` con quién está, desde cuándo y en qué estado; en vez del bucle de eventos se muestra el retraso del tick. La contraseña se compara por su resumen y sin cortar antes.
- [x] **Step 4: En el navegador:** entrar, ver a un jugador conectado, apagar y prender el registro, y salir. La contraseña la escribes tú, o se usa la de prueba de `.claude/launch.json` sin mostrarla.

### Task 4: Informe de rendimiento de los clientes

- [x] **Step 1: Prueba que falla:** los casos de `perfReport.test.js` en `vectoresLimpieza.mjs`, y uno por la red: `?perf` escribe una línea igual a la de Node, como mucho una cada 1,5 s, y nada para quien no es de la red local.
- [x] **Step 2:** `informe.rs`: `isLanAddress`, `sanitizePerfReport` y `perfReportLine`. El recorte cuenta como JS, en unidades de UTF-16.

### Task 5: Red con pérdidas

- [x] **Step 1:** `redMala.mjs` acepta `lossPct`: con esa probabilidad, un trozo espera 200 ms más, o el doble del retardo si es mayor, y los de atrás esperan con él. Su prueba comprueba el orden y la proporción.
- [x] **Step 2:** `medirServidor.mjs --perdida 1|3|5`: 8 personas en el Valle con bots, un minuto por caso y por servidor. Se anotan los ticks recibidos, los saltados, los fotogramas clave y las desconexiones.
- [x] **Va bien si** nadie se desconecta, quien tiene buena red recibe el 98 % de sus ticks o más, y el tick de la sala no cambia.

### Task 6: 30 personas

- [x] **Step 1:** `medirServidor.mjs --personas 30` con `MAX_PLAYERS=30`: Valle y Malecón con 8 bots, un minuto cada uno, los dos servidores por turnos y el equipo quieto.
- [x] **Va bien si** en Rust el 95 % de los ticks dura menos de 10 ms y ninguno pasa de 50 ms, y Node repite la grabación sin diferencias.
- [x] **Step 2:** `cargaServidor.mjs` rota por los cinco modos y los cuatro mapas, con gente que entra, sale, se cae y vuelve. Una hora, en segundo plano. La memoria no crece más de 20 MB entre vueltas iguales.

### Task 7: Preparar la sesión

- [x] **Step 1:** `docs/PRUEBA_LAN_RUST.md`: qué se juega en Rust para cerrar también la fase 3 (Battle Royale en el Valle y el Malecón, Equipos y Carrera de armas), con teléfonos si los hay, y su tabla de salida en `MIGRACION_RUST.md`.
- [x] **Step 2:** `readReports.mjs` separa los informes por modo, si la tabla lo necesita.
- [x] **Step 3:** Ensayar la guía en este equipo con jugadores automáticos y un navegador. (Las partidas 7 a 10, de minuto y medio y solo por `127.0.0.1`; las demás se ensayaron en la 2f.)

### Task 8: Cierre

- [x] CI: `rustServidorAdmin` en la línea de los servidores.
- [x] `docs/MIGRACION_RUST.md` («Fase 3g»), `README.md` (qué variables lee cada servidor), `CAMBIOS.md`, `CLAUDE.md` y las skills que cambien.
- [x] Comprobaciones: lint, tipos, pruebas de JS en grupos paralelos, `cargo fmt --check`, `clippy -D warnings`, `cargo test --locked`, WASM y todos los `--comprobar`.
- [x] Decir qué queda abierto y proponer la fase 4.

## Riesgos

| Riesgo | Qué se hace |
|---|---|
| 30 jugadores automáticos y el servidor en el mismo equipo se quitan tiempo | Los clientes van en otro proceso, se mira el retraso de los dos, y la cifra que decide es la del tick |
| El orden o los espacios de la página cambian el resultado sin ser un error | Se compara primero el texto y, si difiere, la lista de módulos y el importmap por separado |
| Una clave de prueba queda en un registro o una grabación | La prueba busca la contraseña en la salida del servidor y falla si aparece |
| La sesión con personas se sigue aplazando | Las fases 1, 2 y 3 quedan listas y abiertas; la fase 4 puede empezar sin ella si lo decides |
