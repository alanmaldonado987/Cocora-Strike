# Fase 2 de la migración a Rust: reparto, y plan de la 2a (unir `main`, grabar más estado y probar los riesgos)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar la rama al día con `main` y con el puerto de Rust igual bit a bit, hacer que las grabaciones sirvan para comprobar la fase 2, y saber si Socket.IO y Recast funcionan en Rust antes de portar la sala.

**Architecture:** La 2a no porta reglas del juego. Une `main`, amplía el resumen que se graba en cada tick y hace dos pruebas de riesgo en crates aparte, como la fase 1a con Rapier. El resto de la fase 2 va en las fases 2b a 2f, cada una con su plan.

**Tech Stack:** Node, `node:test`, Rust 1.100, `axum`, `socketioxide 0.19`, Recast/Detour en C++, `wasmtime` si hace falta.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): «Fase 2 · Resurgimiento en Rust», «Paridad y pruebas» y «Riesgos y mitigaciones».

## Antes de aprobar

1. **La fase 2 empieza sin la decisión que pide el plan.** `MIGRACION_RUST.md` dice que la sesión en la LAN decide si la migración sigue. La 2a tiene poco riesgo de perderse: unir `main` y grabar más estado sirven aunque la migración pare. Las 2b a 2f sí se perderían. Conviene jugar la sesión entre la 2a y la 2b.
2. **La sesión en la LAN debe jugarse después de las Tasks 1 a 3.** `main` cambió las armas, el daño y las balas, así que una grabación hecha hoy no se repetiría igual tras la unión. Además, con la Task 3 esas mismas 5 grabaciones sirven para comprobar la fase 2.
3. **Los bots pasan de la fase 3 a la 2.** Resurgimiento rellena con bots los huecos y siempre pone uno si un bando está vacío. Sin ellos no se puede repetir ninguna de las grabaciones pedidas.

## Reparto de la fase 2

| Fase | Qué se hace | JS que se porta (líneas aproximadas tras unir `main`) | Termina cuando |
|---|---|---|---|
| **2a** | Unir `main`, grabar más estado, probar Socket.IO y Recast | Ninguno | Los dos riesgos tienen respuesta medida |
| **2b** | `cocora-rules` y reglas de combate sin sala: armas, dispersión, ráfagas, balas, zonas de impacto, granadas, escudo, cajas | 2.500 de `shared/` | Vectores iguales bit a bit |
| **2c** | La sala sin red: jugadores, entradas, combate, botín, explosivos, puertas, contenedores, equipos y Resurgimiento | 6.500 de `server/` | Una grabación sin bots de pueblo y otra de carguero se repiten en Rust sin diferencias |
| **2d** | Bots a pie y su navegación | 2.300 de `server/` | Las grabaciones con bots cumplen el criterio que salga de la Task 5 |
| **2e** | `cocora-server`: axum, Socket.IO, sala de espera, validación, codificador del `world_tick` | 2.300 | El cliente de hoy entra y juega Resurgimiento contra Rust sin cambios |
| **2f** | Cierre: las 5 grabaciones, carga y sesión en la LAN | Ninguno | La prueba de salida de la fase 2 |

Quedan para la fase 3 el Battle Royale, los vehículos, los drones, la fauna, los paquetes aéreos y la administración. Equipos y Carrera de armas comparten código con Resurgimiento, pero la sala de Rust no los ofrece en la fase 2. El campo de pruebas se queda solo en Node.

## Lo que ya se sabe (24-12-2026)

| Hallazgo | Consecuencia |
|---|---|
| `main` va 27 commits adelante de `dev-dairo`: 53 archivos de `server/` y `shared/`. Una unión simulada da 14 archivos en conflicto; en los de código, 1 a 3 bloques cada uno | La unión se puede hacer a mano, archivo por archivo |
| `main` quitó los vehículos militares propios (`vehicleWeapons.js`, Humvee, tanque, Black Hawk) y las columnas de torreta del `world_tick` | Hay que quitarlos también en `cocora-sim`, `cocora-map` y `cocora-proto` |
| El código nuevo de `main` usa `Math.random` y `Date.now()` en `combat`, `bullets`, `bots`, `gunGame`, `testField`, `wildlife` y `playerActions` | Sin cambiarlos, una partida grabada no se repite. Es lo que hizo la fase 0 con el código viejo |
| `fireModes.js`, `spread.js` y `flatMap.js` usan `Math.sin`, `cos`, `tan` y `exp` | Van con `detMath.js` |
| El resumen de cada tick guarda posición, vida, armadura, arma y cantidad de botín. No guarda munición, puertas, balas, granadas ni marcador | Rust podría equivocarse en eso y aprobar. Task 3 |
| `socketioxide 0.19.2` salió el 18-12-2026, pide Rust 1.94 y manda binarios con `Bytes`. Su documentación no dice qué pasa con la conexión cuando se llena la cola | Task 4 |
| `recastnavigation-sys 1.0.3` no se publica desde el 11-01-2024. No se sabe qué Recast lleva por dentro el paquete de npm que usa el juego (0.44.0) | Hay que probar antes de escribir los bots. Task 5 |

## Global Constraints

- **Se trabaja en `dev-dairo`, en esta carpeta.** Sin worktrees. Sin `push`.
- **Commits:** aprobar este plan autoriza un solo commit, el de la unión con `main` (Task 1). Lo demás se deja sin commit hasta que el usuario lo pida.
- **La unión conserva lo de los dos lados.** Las reglas de juego (daño, armas, modos) son las de `main`; el reloj, el azar de sala y las matemáticas deterministas son los de `dev-dairo`.
- **Igualdad bit a bit.** En Rust, solo `cocora_math::js`. No se cambian vectores para que una prueba pase: se porta el cambio y se regeneran con su herramienta.
- **El juego sigue en Node.** Las pruebas de riesgo no tocan `server/` ni `client/`.
- **Privacidad.** Grabaciones y registros se quedan en `recordings/` y `logs/`.
- **`rust/cocora-math/tests/data/rng.txt`** sale modificado solo por fines de línea: no se agrega.
- **Entorno.** `export PATH="$HOME/.cargo/bin:$PATH"` y nunca dos `cargo` a la vez.

## Review Focus

- **Una función de `main` que la unión pierde sin conflicto.** Un mensaje nuevo que quedó en `connections.js` y no en `roomInputs.js` no hace nada y no da error. Prueba: Task 1, paso 3.
- **Azar o reloj sin semilla que vuelve a entrar en la sala.** Prueba que revisa todo `server/room/`: Task 1, paso 2.
- **Una grabación vieja repetida con el código nuevo.** Debe decir que es de otra versión del resumen, no «diferencia en el tick 1». Prueba: Task 3.
- **Un cliente que deja de leer.** El servidor de Rust no puede acumular memoria ni frenar a los demás. Prueba: Task 4.
- **Un bot que cambia de piso en el barco.** La malla del carguero tiene varios niveles y celdas más finas: Recast debe dar igual ahí, no solo en el pueblo. Prueba: Task 5.

---

### Task 1: Unir `main`

**Files:**
- Conflictos: `.gitignore`, `CAMBIOS.md`, `CLAUDE.md`, `server/connections.js`, `server/room/{airdrops,bots,combat,playerActions,vehicles,wildlife}.js`, `shared/vehicles.js`, `test/fixtures/mapFingerprint.golden.json`
- Se borran, como en `main`: `server/room/vehicleWeapons.js`, `shared/vehicleWeapons.js`
- Modify: `server/roomInputs.js`, `server/gameRoom.js`, `server/room/{bullets,gunGame,testField}.js`, `shared/{fireModes,spread}.js`, `shared/map/flatMap.js`
- Test: `test/salaRepetible.test.js` (nueva)

**Interfaces:**
- Produces: `applyRoomInput` acepta también `C2S.SET_GUN_GAME_CONFIG` (anfitrión) y `C2S.TEST_FIELD_CMD` (jugador). Toda la sala usa `room.now()` y `room.random()`.

- [x] **Step 1: Unir y resolver.** `git fetch origin && git merge --no-commit --no-ff origin/main`. Antes de resolver cada archivo se leen los commits de `main` que lo cambiaron.
  - `connections.js`: queda el bucle de `dev-dairo`; los mensajes nuevos de `main` van a `roomInputs.js`.
  - `shared/vehicles.js` y los dos `vehicleWeapons.js`: como en `main`.
  - Demás archivos de `server/room/`: el código de `main` con `this.now()` y `this.random()`.
  - `mapFingerprint.golden.json`: se regenera con `UPDATE_MAP_GOLDEN=1 node --test test/mapFingerprint.test.js`, solo después de comprobar que lo único que cambia es lo que `main` cambió en las casas y las estructuras.
- [x] **Step 2: Prueba de azar y reloj.** En `test/salaRepetible.test.js`:

```js
test('la sala no usa Math.random ni Date.now', () => {
  // Recorre server/room/*.js sin comentarios. `rng = Math.random` como valor por defecto tampoco vale.
  assert.deepEqual(usosDirectos('server/room'), []);
});
```

  Debe fallar primero, señalando los archivos que trajo `main`. Se corrigen todos. `gameRoom.js` solo puede usarlos en `now()`, `random()` y el temporizador del tick.
- [x] **Step 3: Prueba de mensajes.** En el mismo archivo:

```js
test('todo mensaje de C2S llega a la sala o está en la lista de los que no', () => {
  const sueltos = Object.values(C2S).filter((ev) => !PLAY_EVENTS.includes(ev) && !HOST_EVENTS.includes(ev));
  assert.deepEqual(sueltos.sort(), [...SOLO_CONEXION].sort()); // los que atiende connections.js, uno por uno
});
```

- [x] **Step 4: Matemáticas deterministas.** `fireModes.js`, `spread.js` y `flatMap.js` pasan a `detMath.js`. `npm run lint` lo exige.
- [x] **Step 5: Comprobar.** `npm run lint`, `npm run typecheck` y todas las pruebas de JS en dos grupos a la vez. Las únicas que pueden fallar son las de paridad con el WASM, que arregla la Task 2; se anotan por nombre.
- [x] **Step 6: Mirarlo en el juego.** Una partida de Resurgimiento en el pueblo y otra de Carrera de armas: disparar, recargar, morir y reaparecer, sin errores en la consola.

El commit de la unión se hace al terminar la Task 2, con todo en verde.

### Task 2: El puerto de Rust igual que el `shared/` unido

**Files:**
- Modify: `rust/cocora-sim/src/config_datos.rs` (generado), `rust/cocora-map/src/estructuras/epoca.rs`, `rust/cocora-proto/src/columnas_datos.rs` (generado), y los datos y vectores que cambien
- Test: las de `rust/`, `test/cocoraWasm.test.js`, `wasmSim`, `wasmProto`, `replayRust`

- [x] **Step 1:** Correr los cinco `hornear*.mjs`, los `vectores*.mjs --traza`/`--detalle` y `cargo test --locked`. Debe fallar en estructuras del Valle (Black Hawk, casas más anchas), vehículos y códec.
- [x] **Step 2:** Portar cada cambio hasta que pasen. El campo de pruebas (`FLAT_TEST_MAP_SEED`) no se porta: en Rust, esa semilla da `Err("campo de pruebas: solo en Node")`, con su prueba.
- [x] **Step 3:** `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked`, `npm run wasm`, las pruebas de WASM y los `--comprobar`.
- [x] **Step 4:** Todas las pruebas de JS en verde y commit de la unión, sin `rng.txt`.

### Task 3: Grabaciones que sirven para la fase 2

**Files:**
- Modify: `server/recording/stateDigest.js`, `server/recording/matchRecorder.js` (`v: 2`), `tools/replay/replayMatch.mjs`
- Test: `test/stateDigest.test.js` (nueva, o la que ya cubra el resumen)

**Interfaces:**
- Produces: `stateDigest(room): string` y `stateRows(room): Record<string, unknown>`, una fila por tema. Con `--traza <tick>`, `repetir` escribe esas filas en JSON para compararlas con las de Rust.

- [x] **Step 1: Pruebas.** Cada una cambia un solo dato de la sala y espera otro resumen: munición del cargador, reserva, id de un botín, puerta abierta, ventana rota, contenedor movido, bala en vuelo, granada, marcador, hora de reaparición. Otra prueba espera el mismo resumen si no cambia nada.
- [x] **Step 2:** Verlas fallar y ampliar el resumen. Los números salen con sus bits en hexadecimal, como en `huellaValle.mjs`, no como texto decimal: así Rust no tiene que imitar cómo escribe números JavaScript.
- [x] **Step 3: Versión.** Una grabación `v: 1` se rechaza con `grabación de una versión anterior (v1): no se puede comparar`, salida 2.
- [x] **Step 4: Costo.** Con 30 jugadores, el resumen no debe pasar de 1 ms por tick (5 % del tick). Se mide y se anota; si pasa, las puertas y ventanas entran solo cuando cambian.
- [x] **Step 5:** Grabar en local una partida corta de pueblo y otra de carguero con bots, y repetirlas con `npm run repetir` y `npm run repetir:rust -- <archivo> --nativo`: `OK` en las dos.
- [x] **Step 6:** En `docs/PRUEBA_LAN_RUST.md`, avisar que la sesión se juega con esta versión y que las grabaciones anteriores no valen.

### Task 4: Riesgo 1, el cliente de hoy contra Socket.IO en Rust

**Files:**
- Create: `rust/cocora-server/` (`Cargo.toml`, `src/main.rs`, `src/red.rs`): el comienzo del servidor real
- Create: `tools/rust/pruebaSocket.mjs` (usa el `socket.io-client` del proyecto)
- Test: `test/rustSocket.test.js` (se salta si no está el binario)

**Interfaces:**
- Produces: `cocora-server --puerto <n>`, que solo escucha en `127.0.0.1`, contesta `GET /health` y tiene una sala de prueba que repite mensajes y emite 20 `world_tick` binarios por segundo.

- [x] **Step 1: Pruebas** con el cliente real, por WebSocket y por *polling*:
  - conecta, manda un objeto y lo recibe igual;
  - recibe un `world_tick` con un `Uint8Array` y los bytes coinciden;
  - 1.000 mensajes seguidos llegan en orden;
  - un mensaje de más de `MAX_CLIENT_MESSAGE_BYTES` cierra esa conexión y no las otras;
  - un cliente que deja de leer 10 s no sube la memoria del servidor más de 20 MB ni retrasa a otro cliente, y al volver recibe un fotograma clave.
- [x] **Step 2:** Implementar lo mínimo. Las opciones se igualan a las de `server/index.js` (transportes, `pingInterval`, tamaño máximo, sin compresión).
- [x] **Step 3: Respuesta.** Pasa si todas las pruebas pasan sin tocar `client/`. Si falla solo la del cliente que no lee, se prueba una cola propia por conexión, como `sendGate.js`. Si falla otra, se anota cuál y se compara con hablar Engine.IO directamente sobre `axum`.

### Task 5: Riesgo 2, Recast en Rust

**Files:**
- Create: `rust/cocora-recast-paridad/` (como `cocora-rapier-paridad`: no la usa el juego)
- Create: `tools/rust/escenaRecast.mjs`: escribe la geometría de `navGeometry.js`, la malla que sale en Node y 2.000 pasos de la multitud con 14 bots y objetivos fijos
- Test: `cargo test -p cocora-recast-paridad`

- [x] **Step 1:** Escribir las escenas de pueblo y carguero (en el barco, con objetivos en pisos distintos).
- [x] **Step 2: Vía A, Recast nativo.** Averiguar qué versión de Recast usa el paquete 0.44.0 (repositorio `recast-navigation-js`) y compilar esa misma en C++ con `cc`. Comparar los polígonos y, en cada paso, la posición y la velocidad de cada agente, bit a bit.
- [ ] **Step 3: Vía B, el mismo WASM** (no hizo falta: la A dio igual). Si la A no da igual, correr `recast-navigation.wasm.wasm`, el archivo que ya usa el juego, dentro de Rust con `wasmtime`. Medir el tiempo por tick con 14 bots y el de construir cada malla.
- [x] **Step 4: Respuesta,** en este orden de preferencia:

| Resultado | Se usa en la 2d | Criterio de las grabaciones con bots |
|---|---|---|
| A da igual bit a bit | Recast nativo | Mismo resumen en cada tick |
| Solo B da igual, y la multitud tarda menos de 2 ms por tick | WASM con `wasmtime` | Mismo resumen en cada tick |
| Ninguna, o B es más lenta | Recast nativo | Lo que ya prevé el plan: muertes, tiempo vivo y distancia con menos de 5 % de diferencia |

### Task 6: Cerrar la 2a

- [x] En `docs/MIGRACION_RUST.md`: el reparto 2a a 2f, los bots en la fase 2, las respuestas de las Tasks 4 y 5, y el estado.
- [x] En `CAMBIOS.md`, una sección nueva. En `CLAUDE.md`, las filas que cambien: vehículos militares fuera, resumen de las grabaciones, `cocora-server`. En `cocora-rust-paridad`, los crates nuevos.
- [x] `.github/workflows/rust.yml`: que compile los crates nuevos. `cocora-server` y `cocora-recast-paridad` no se compilan para `wasm32`.
- [x] Todas las comprobaciones de nuevo sobre el árbol final: lint, tipos, pruebas de JS, `cargo fmt`, `clippy`, `cargo test`, WASM y `--comprobar`. Cerrar servidores y navegador.
- [x] Escribir el plan de la 2b y pedir su aprobación.
