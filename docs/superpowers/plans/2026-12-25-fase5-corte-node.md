# Fase 5 · Corte y retiro de Node — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el juego corra en el servidor de Rust por defecto y, cuando dos semanas de partidas lo respalden, borrar `server/`.

**Architecture:** Tres etapas con una puerta entre cada una. **5a** le pone a Rust lo que todavía solo hace Node, sin cambiar nada para quien juega. **5b** cambia `npm start` y deja Node a un comando de distancia. **5c** congela a Node como referencia en grabaciones y borra `server/`.

**Tech Stack:** Rust (`cocora-map`, `cocora-sala`, `cocora-server`), Electron 45 y electron-builder 26 (los de hoy), GitHub Actions, `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md), «Fases de migración», «Paridad y pruebas» y «Riesgos y mitigaciones».

## Las tres etapas y sus puertas

| Etapa | Tareas | Puede empezar | Termina cuando |
| --- | --- | --- | --- |
| 5a · Lo que falta | 1 a 5 | Ya: es código y se prueba sin más personas | Pasan sus pruebas y el servidor de escritorio juega con Rust |
| 5b · Corte | 6 y 7 | Con la sesión en la LAN jugada y sus tablas de las fases 1 a 4 en «Pasa» | Dos semanas de partidas sin regresiones (tarea 7) |
| 5c · Retiro | 8 a 11 | Al cerrar 5b | No queda `server/` y `npm run check` pasa |

**Aprobar este plan aprueba 5a.** 5b y 5c piden un sí aparte cuando se cumpla su puerta: 5b cambia lo que juega la gente y 5c borra 15.777 líneas.

## Lo que solo hace Node hoy

| Qué | Dónde | Tarea |
| --- | --- | --- |
| Campo de pruebas (`campo` en la consola) | `server/room/testField.js` (451 líneas) y `shared/map/flatMap.js` (576) | 1 |
| Leer `.env` | `server/index.js` | 2 |
| Mandarle su estado al programa de escritorio | `process.parentPort` en `server/index.js` | 3 |
| Ser el servidor del instalador | `desktop/server/main.js`, `electron-builder.servidor.json` | 3 |
| Arrancar sin compilar nada | `npm start` | 4 |
| Puerto 3000 y abierto a la red sin pedirlo | `PORT` y `HOST` (Rust: 3001 y solo este equipo) | 6 |
| Ser la referencia de 113 archivos de prueba y 7 herramientas | `test/`, `tools/` | 8 a 10 |

**No se llevan a Rust:** `PHYSICS=legacy`, `NAV=0` y los sectores sueltos del Malecón. Los dos primeros eran salidas de emergencia de Node, y los sectores no se pueden elegir en la sala.

## Decisiones

Recomiendo estas. Las tres primeras cambian lo que decía el plan general o lo que notan ustedes.

1. **Varias salas por proceso: no entra.** Hoy hay una sala de hasta 24 personas y nadie ha pedido más. Pide pantallas nuevas y cambia el protocolo: es una función, no parte de la migración.
2. **El cliente conserva `shared/` en JavaScript.** Quitarlo exige que el WASM entregue también lo que se dibuja del mapa, que hoy 42 archivos del cliente leen de `shared/mapData.js`. La paridad ya se comprueba en el CI. Si se quiere, es una fase 6.
3. **`npm start` compila el servidor si hace falta,** y por eso quien desarrolla necesita Rust. No se descarga un ejecutable: sin firma, el Control inteligente de aplicaciones de Windows puede bloquearlo, como ya pasa con los `Setup.exe`. Quien solo juega no nota nada: entra con el navegador.
4. **El programa del servidor sigue en Electron,** con el mismo panel. Solo cambia el proceso que arranca. Un servidor sin Electron ya existe: el ejecutable con `/admin`.
5. **El canal UDP se decide con la sesión.** Se enciende por defecto en 5b solo si en la partida 11 el ping p99 mejora frente a la 12. Sin pérdidas no aporta y baja 2,4 veces más datos.

## Global Constraints

- Textos en español. Identificadores de Rust en español con `///` que nombra lo que portan; los de JavaScript, en inglés.
- En 5a no cambian `server/` ni el comportamiento de `npm start`.
- Paridad bit a bit: mismas llamadas al azar en el mismo orden, solo `cocora_math::js`, nunca `f64::sin` y compañía.
- `unsafe_code = "forbid"` sigue en `cocora-server`. `Cargo.lock` va a git y se compila con `--locked`.
- Ninguna ruta de red nueva para hablar con el programa de escritorio.
- Las grabaciones de personas tienen nombres e IP: se quedan en `recordings/` y nunca van a git ni al CI. A git solo van partidas de jugadores automáticos.
- No se cambia el cortafuegos ni ningún ajuste de seguridad de Windows. No se publica ningún instalador.
- Sin commits ni push si no se piden.

## Review Focus

Lo que más fácil le daña el día a alguien y las pruebas de hoy no miran. Cada línea tiene su prueba en la tarea indicada.

- **El `.env` guardado con el Bloc de notas** (con BOM y CRLF): se lee igual que en Node. Tarea 2.
- **Cerrar el servidor de escritorio a mitad de partida:** no queda un proceso ocupando el puerto y la grabación queda completa. Tarea 3.
- **Si el programa de escritorio se cae,** el servidor se cierra solo. Tarea 3.
- **Una carpeta con espacios y tildes** (`C:\Juegos de Señal\Cocora Strike`): arranca y sirve `Modelos 3D/`. Tarea 3.
- **Sin Rust instalado:** `npm start` dice qué instalar y con qué comando se juega mientras tanto. Tarea 4.

---

## Etapa 5a · Lo que falta

### Task 1: Campo de pruebas en Rust

**Files:**
- Create: `rust/cocora-map/src/plano.rs`, `rust/cocora-sala/src/campo.rs`, `tools/rust/vectoresPlano.mjs`, `test/helpers/campoScripts.mjs`, `test/salaRustCampo.test.js`
- Modify: `rust/cocora-sala/src/{sala,vestibulo,combate,tormenta,resumen}.rs`, `rust/cocora-server/src/conexiones.rs`, `rust/cocora-server/src/main.rs`, `.github/workflows/rust.yml`

**Interfaces:**
- Consumes: `Sala::pedir_carro`, los muñecos y el arsenal de `practica.rs`; `limpieza.rs` ya limpia `test_field_cmd`.
- Produces: `plano::generar(semilla: u32) -> Mapa`; `Sala::abrir_campo(&mut self) -> bool`; `Sala::orden_de_campo(&mut self, id: &str, orden: &Value)`.

- [x] **Step 1:** `vectoresPlano.mjs` escribe la huella del mapa plano (suelo, choques, zonas y sus consultas) y `cargo test -p cocora-map` la compara. Verla fallar.
- [x] **Step 2:** Portar `flatMap.js` y ver pasar la huella.
- [x] **Step 3:** `salaRustCampo` con tres guiones que comparan cada tick y cada aviso con Node: (a) los 16 comandos de `TEST_FIELD_COMMANDS`, cada uno con un uso bueno y uno malo; (b) caer y reaparecer en cada piso, con `dios` encendido y apagado; (c) `tormenta on`, `reiniciar`, salir y empezar después una partida en el Valle. Verla fallar: hoy `se_juega` responde `false`.
- [x] **Step 4:** Portar `testField.js` y las condiciones `this.testField` de `gameRoom.js`, `combat.js`, `lobby.js`, `playerActions.js` y `storm.js`. Los textos de respuesta son iguales letra por letra.
- [x] **Step 5:** Quitar el aviso «no tiene el campo de pruebas» y el rechazo de `se_juega`. Prueba en `rustServidorPartidas`: el anfitrión lo abre desde la consola; con dos personas no abre.
- [x] **Step 6:** Mutación de control: cambiar el alcance de 200 m y ver que la prueba diga en qué tick difiere.

### Task 2: `.env` en Rust

**Files:**
- Create: `rust/cocora-server/src/entorno.rs`, `rust/cocora-server/tests/data/entorno.jsonl`, `tools/rust/vectoresEntorno.mjs`
- Modify: `rust/cocora-server/src/{main,opciones}.rs`, `.github/workflows/rust.yml`

**Interfaces:**
- Produces: `entorno::leer(texto: &str) -> Vec<(String, String)>` y `entorno::buscador(raiz: &Path) -> impl Fn(&str) -> Option<String>`, que es lo que ya recibe `opciones::leer`.

- [x] **Step 1:** `vectoresEntorno.mjs` pasa 40 textos por `parseEnv` de `node:util` y guarda el resultado: comillas simples y dobles, `#` dentro y fuera de comillas, espacios, líneas vacías, `export X=1`, valor vacío, clave repetida, BOM, CRLF y el `.env.example` tal cual.
- [x] **Step 2:** Prueba en `cargo test`: los 40 dan lo mismo. Verla fallar.
- [x] **Step 3:** Implementar. Probar primero la crate `dotenvy`; si algún texto da distinto, escribir el lector a mano y anotar cuál fue.
- [x] **Step 4:** Prueba en `rustServidor`: con un `.env` en `--raiz`, su `PORT` vale; con la variable también en el sistema, manda la del sistema; sin archivo, arranca igual.
- [x] **Step 5:** La consola no escribe nunca el contenido del archivo ni la contraseña. Prueba: con `ADMIN_PASSWORD` en el `.env`, la salida no la contiene.

### Task 3: El programa del servidor arranca el ejecutable de Rust

**Files:**
- Create: `rust/cocora-server/src/estado.rs`, `desktop/server/serverProcess.js`, `test/serverProcess.test.js`
- Modify: `desktop/server/main.js`, `desktop/common/serverSettings.js`, `electron-builder.servidor.json`, `rust/cocora-server/src/{main,opciones,conexiones}.rs`, `desktop/README.md`

**Interfaces:**
- Produces, en Rust: la opción `--panel`. Con ella el servidor escribe por la salida estándar una línea `@estado {json}` por segundo, con las claves de `buildStatus` (`type`, `phase`, `humans`, `bots`, `eventLoopP95Ms`, `rssMb`), y se cierra en orden, como con Ctrl+C, cuando se cierra su entrada estándar.
- Produces, en JS: `startServerProcess({ exe, root, env, onLine, onStatus, onExit }) -> { stop(): Promise<void> }`.

- [x] **Step 1:** Prueba en `rustServidor`: con `--panel` llegan dos `@estado` en 3 s con esas claves; sin `--panel`, ninguno; al cerrar la entrada, el proceso termina con 0 en menos de 3 s y la grabación se lee completa con `npm run repetir`.
- [x] **Step 2:** Implementar `--panel`. Quien lee la entrada es un hilo aparte: ni la sala ni la red esperan por él.
- [x] **Step 3:** `test/serverProcess.test.js`, con el ejecutable de verdad: las líneas `@estado` van a `onStatus` y las demás a `onLine`; `stop()` cierra la entrada y, si a los 5 s sigue vivo, lo termina; dos `stop()` seguidos no fallan; una línea partida en dos trozos llega entera.
- [x] **Step 4:** Prueba con la carpeta `Juegos de Señal\Cocora Strike` como `--raiz`: `/health`, `/` y un archivo de `Modelos 3D/` responden 200.
- [x] **Step 5:** Prueba de la caída: se mata al proceso padre y el puerto queda libre en menos de 5 s.
- [x] **Step 6:** `desktop/server/main.js` usa `serverProcess.js` en vez de `utilityProcess`. Los registros y las grabaciones van a la carpeta de datos del programa, no a la de instalación. El panel no cambia.
- [x] **Step 7:** `electron-builder.servidor.json`: entran `cocora-server.exe` y las carpetas de `node_modules/` que sirve `archivos.rs`; sale `server/**/*` menos `server/admin/` y `server/lanAddresses.js`. Una prueba compara la lista del empaquetado con la tabla de `archivos.rs`, para que una librería nueva no falte en el instalador.
- [x] **Step 8:** Generar `win-unpacked`, abrirlo y jugar una partida con el navegador. Anotar el peso antes y después.

### Task 4: Un solo comando para arrancar con Rust

**Files:**
- Create: `tools/rust/arrancar.mjs`, `test/arrancarRust.test.js`
- Modify: `package.json` (`start:rust`, `start:node`), `README.md`

**Interfaces:**
- Produces: `npm run start:rust`, que corre `cargo build --release --locked -p cocora-server` y luego el ejecutable con el mismo entorno; `npm run start:node`, igual al `npm start` de hoy.

- [x] **Step 1:** Prueba: sin `cargo` en el `PATH` termina con 1 y el mensaje nombra `rustup.rs` y `npm run start:node`. Con `cargo` y sin `cocora-server` compilado, compila. Pasa `PORT` y termina con el código del servidor.
- [x] **Step 2:** Implementar. Ctrl+C llega al servidor, que cierra la grabación, y no deja procesos sueltos.
- [x] **Step 3:** Medir y anotar en el `README` cuánto tarda la primera compilación en una carpeta limpia y cuánto cuando no hay nada que compilar.

### Task 5: CI en Windows y ensayo general

**Files:**
- Modify: `.github/workflows/rust.yml`, `docs/MIGRACION_RUST.md`, `docs/PRUEBA_LAN_RUST.md`, `CAMBIOS.md`, `CLAUDE.md`, skills

- [x] **Step 1:** Un trabajo `windows-latest` que compila `cocora-server` y corre `cargo test -p cocora-server -p cocora-sala` y las pruebas `rustServidor*` y `serverProcess`. Hoy el CI solo prueba Linux, y el ejecutable que se juega es de Windows.
- [x] **Step 2:** `cargaServidor.mjs` completo con el ejecutable del programa de escritorio: sin reinicios, sin crecer la memoria y con 0 errores en el registro.
- [x] **Step 3:** `npm run test:e2e` con `E2E_SERVIDOR=rust` en Battle Royale y en Resurgimiento.
- [x] **Step 4:** Todas las revisiones: `npm run check`, `cargo fmt --check`, `clippy`, `cargo test --locked`, WASM y los `--comprobar`.
- [x] **Step 5:** Documentar 5a, y agregar a la guía de la LAN que la sesión se juegue con el programa de escritorio si ya está.

---

## Etapa 5b · Corte

**Puerta:** la sesión de [docs/PRUEBA_LAN_RUST.md](../../PRUEBA_LAN_RUST.md) jugada con 7 personas o más, y las tablas de salida de las fases 1 a 4 en «Pasa». Si alguna no pasa, primero se arregla.

### Task 6: `npm start` es Rust

*Hecha el 26-12-2026 sin la puerta de la etapa: se pidió seguir sin haber jugado la sesión.*

**Files:**
- Modify: `package.json`, `rust/cocora-server/src/opciones.rs`, `rust/cocora-server/src/main.rs`, `.env.example`, `README.md`, `desktop/README.md`, `CLAUDE.md`, `CONTEXTO.md`, skills, `test/helpers/servidorRust.mjs`

- [x] **Step 1:** Prueba en `opciones.rs`: sin variables, puerto 3000 y `0.0.0.0`, como Node. Las pruebas y las herramientas piden `HOST=127.0.0.1` a propósito, para no abrir la red ni hacer preguntar al cortafuegos.
- [x] **Step 2:** `start` y `dev` corren `arrancar.mjs`. `start:node` queda para volver. *(`dev` vigila `rust/` con `--vigilar`; `dev:node` es el `dev` de antes.)*
- [ ] **Step 3:** `COCORA_CANAL` según la decisión 5; con `COCORA_CANAL=0` se apaga siempre. Anotar las cifras de las partidas 11 y 12 que la respaldan. *(Sin esas partidas no hay cifras: queda apagado.)*
- [x] **Step 4:** Quitar «servidor de prueba» de la consola, y corregir en los documentos dónde se dice que Node es el servidor.
- [x] **Step 5:** Ensayar la vuelta atrás: parar Rust, `npm run start:node`, y que los navegadores abiertos vuelvan a entrar solos.

### Task 7: Dos semanas de partidas

**Files:**
- Create: `docs/CORTE_RUST.md`

- [x] **Step 1:** La tabla, una fila por sesión y sin nombres: fecha, modo y mapa, cuántas personas, minutos, cierres del servidor, errores del servidor en `logs/`, desconexiones, ping p99 y qué notaron.
- [ ] **Step 2:** Se cierra cuando, en 14 días seguidos, se cumple todo:

| Criterio | Pasa si |
| --- | --- |
| Uso | 4 sesiones o más, 10 partidas o más, y al menos una con 7 personas |
| Cobertura | Los cinco modos y los cuatro mapas, al menos una vez cada uno |
| Cierres del servidor | 0 |
| Errores del servidor en `logs/` | 0 sin explicar |
| Ping | p99 no peor que en la sesión de la fase 3 |
| Fallos que Node no tenía | 0 abiertos |

- [ ] **Step 3:** Un fallo que Node no tenía se arregla con su prueba y **reinicia los 14 días** si obligó a volver a Node. Si no, el conteo sigue.

---

## Etapa 5c · Retiro

**Puerta:** la tabla de la tarea 7 completa y un sí para borrar `server/`.

### Task 8: Congelar la referencia

Mientras existe Node, cada prueba de paridad lo corre y compara. Al borrarlo hay que guardar antes lo que respondía.

**Files:**
- Create: `tools/rust/congelarPartidas.mjs`, `rust/cocora-sala/tests/data/partidas/*.cocorarec.gz`, `rust/cocora-sala/tests/partidas.rs`

**Interfaces:**
- Consumes: los guiones de `test/helpers/*Scripts.mjs` y el resumen de `stateDigest.js`.
- Produces: `cargo test -p cocora-sala --test partidas`, que repite cada partida guardada y dice el primer tick distinto; `repetir <archivo> --rehacer <salida>`, que la vuelve a grabar desde Rust cuando una regla cambia a propósito.

- [x] **Step 1:** Grabar en Node cada guion con sus semillas y medir cuánto pesan. Tope en git: 20 MB; si pasan, se guarda una semilla por guion.
- [x] **Step 2:** `partidas.rs` las repite todas con 0 diferencias, también los avisos.
- [x] **Step 3:** Mutación de control: tres cambios a mano (daño, botín y un bot) y que cada uno haga fallar al menos una partida.
- [x] **Step 4:** `--rehacer` sobre una partida sin cambios da el mismo contenido.

### Task 9: Qué pasa con las 113 pruebas

**Files:**
- Create: `docs/EQUIVALENCIA_PRUEBAS.md`
- Modify: las pruebas de `test/` que importan `server/`

- [x] **Step 1:** Listar cada `test()` de esos archivos con uno de tres destinos: **cubierta** (qué partida congelada o qué prueba de Rust la cubre, comprobado rompiendo la regla en Rust y viéndola fallar), **se lleva a Rust** o **es del cliente** y solo usaba `GameRoom` de apoyo.
- [x] **Step 2:** Llevar a Rust las del segundo grupo, con los mismos casos y valores.
- [x] **Step 3:** Reescribir las del tercero sin `server/`.
- [x] **Step 4:** Ninguna prueba se borra sin su fila. Al final, `grep` de `server/` en `test/` sale vacío: así quedó en el ensayo; en el repositorio se hace con el borrado.

### Task 10: Mover lo que se queda

**Files:**
- Move: `server/admin/` → `panel/`; `server/lanAddresses.js` → `desktop/common/lanAddresses.js`
- Modify: `rust/cocora-server/src/admin.rs`, los `electron-builder.*.json`, `tools/replay/readReports.mjs`, `tools/rust/vectores{Limpieza,Nav,Equipos}.mjs`, `tools/rust/escenaRecast.mjs`, `tools/lib/aimTestServer.mjs`, `package.json`, `.github/workflows/rust.yml`

- [x] **Step 1:** Los datos de las herramientas que comparaban con `server/` quedan en git como datos fijos y la herramienta se borra (con `server/`, en la tarea 11). Las que comparan con `shared/` siguen: el cliente todavía lo usa para predecir.
- [x] **Step 2:** `npm run repetir` pasa a llamar al `repetir` de Rust. `replayMatch.mjs` queda en `npm run repetir:node` hasta la tarea 11.
- [x] **Step 3:** (con la tarea 11) De `package.json` salen `bufferutil` y `@recast-navigation/*`, y `express` pasa a `devDependencies`: lo usa `tools/capture_splash.mjs`. `socket.io` se queda: de ahí sale el archivo que carga el navegador, y lo usa `test/socketTransport.test.js`.

### Task 11: Borrar `server/`

**Hecho el 26-12-2026, sin esperar la sesión con personas ni las dos semanas de la tarea 8:** lo decidió quien dirige el proyecto.

- [x] **Step 1:** Anotar en `docs/MIGRACION_RUST.md` el último commit que tuvo a Node, para poder consultarlo.
- [x] **Step 2:** Borrar `server/`, `start:node` y las ramas del CI que lo usaban.
  - **Herramientas que se van:** en `tools/`, `aim_check.mjs`, `lib/aimTestServer.mjs`, `perf/tick_bench.mjs`, `perf/seed_random.mjs` y todo `replay/` menos `readReports.mjs`; en `tools/rust/`, `congelarPartidas`, `congelarRed`, `huellaAvisos`, `vectoresLimpieza`, `vectoresNav`, `vectoresEquipos`, `escenaRecast`, `startNodeServer` (`pruebaSocket.mjs`) y el modo `node` de `medirServidor.mjs`. También `repetir:node` y `repetir:rust` de `package.json`.
  - **Pruebas:** 68 archivos se van enteros, 64 pierden las que corren `server/` y 236 quedan igual. `rustServidorPartidas`, `rustCanal` y `serverProcess` repiten la grabación con `tools/rust/repetirGrabacion.mjs`.
  - **Ayudantes:** los `*Scripts.mjs`, `salaRust.mjs`, `scriptedMatch.mjs`, `lootContents.js` y `fixtures/roomSource.js`.
- [x] **Step 3:** Todas las revisiones, el instalador en `win-unpacked` y una partida completa.
- [x] **Step 4:** Rehacer `CLAUDE.md` y las skills: la tabla «Si tocas esto, revisa esto otro» apunta a los módulos de Rust, y la regla de paridad queda solo para lo que el cliente predice.

## Riesgos

| Riesgo | Cómo se nota | Qué se hace |
| --- | --- | --- |
| La sesión en la LAN no se da | 5a termina y 5b no empieza | Se sigue jugando en Node; 5a no molesta a nadie |
| El Control inteligente de aplicaciones bloquea `cocora-server.exe` dentro del programa | No arranca en otro equipo | Probar `win-unpacked` en otro equipo antes del corte. Firmar el ejecutable cuesta dinero y lo decide el dueño. No se apaga la protección |
| Quien desarrolla no tiene Rust | `npm start` falla | El mensaje de la tarea 4 y `start:node` hasta 5c |
| Al borrar Node se pierde una regla que nadie probaba | Un fallo semanas después | La tarea 9 pide romper cada regla y ver fallar algo, y queda anotado el último commit con Node |
| Dos semanas cambiando reglas a la vez | Las partidas congeladas dejan de servir | Durante 5b y 5c, un cambio de reglas se porta y se rehacen sus partidas en el mismo cambio |
