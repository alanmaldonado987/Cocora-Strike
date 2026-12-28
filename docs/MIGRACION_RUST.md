# Plan de migración del servidor de CocoraStrike a Rust

17 de diciembre de 2026 · Dairo Carrasquilla · Documento vivo: https://claude.ai/artifact/DUNrDjnRSUs4uELK3D4w8C

**Estado (26-12-2026):** fase 0 terminada (código en `dev-dairo`, commit `9ee1f16`); falta su prueba de salida con las 5 partidas grabadas en la LAN. Fase 1a (riesgos y matemáticas) hecha: Rapier nativo da los mismos rayos que el WASM del juego, así que el servidor de Node sigue en JavaScript hasta la fase 2. Como `sin`, `cos`, `pow` y `atan2` de V8 no se pueden reproducir con `libm`, `shared/` usa desde el 19-12 sus propias versiones (`shared/detMath.js`, opción B en «Fase 1a»), iguales bit a bit a las de Rust. Fase 1b (terreno base del Valle) hecha el 19-12: `rust/cocora-map` genera la misma malla que Node en cinco semillas, 3 veces más rápido. Fase 1c-1 (estructuras del Valle) hecha el 19-12: cuevas, puentes, plaza, edificaciones de época, casas destructibles, colisiones, botín y `getGroundHeightAt` iguales bit a bit en cinco semillas. Fase 1c-2 (props y mapa armado) hecha el 19-12: el mapa completo del Valle tiene el mismo hash que `generateMap(seed, 'cocora')` en cinco semillas, contando 3.500 respuestas de sus consultas; con eso la fase 1c queda cerrada. Fase 1d-1 (escenarios pequeños) hecha el 19-12: Pueblo atómico y Carguero tienen el mismo hash que `generateMap` en cinco semillas. La 1d-2 (Malecón) se partió en tres; la 1d-2a (datos del Malecón y sectores Central y Norte) quedó hecha el 20-12: `generateMaleconMap` de los dos sectores tiene el mismo hash en cinco semillas, contando el reloj de la Luna del Río y del carrusel. La 1d-2b (Zona Sur) se partió en dos, y las dos quedaron hechas el 20-12: la 1d-2b-1 (trazado y suelo) y la 1d-2b-2 (colisionadores y piezas móviles). Con ellas, `generateMaleconMap(seed, 'malecon_sur')` tiene el mismo hash en cinco semillas, contando el reloj del parque y la secuencia del puente levadizo. La 1d-2c (mapa unido) también se partió en dos, y las dos quedaron hechas el 20-12: la 1d-2c-1 (datos y piezas del mapa unido que se calculan sin armarlo) y la 1d-2c-2 (el ensamblado). Con ellas, `generateMap(seed, 'malecon_rio')` tiene el mismo hash en cinco semillas, contando sus 3.391 consultas, y la fase 1d queda cerrada: todos los mapas de `generateMap` tienen puerto. La 1e (`cocora-sim`) se partió en dos. La 1e-1 (movimiento a pie) quedó hecha el 20-12: `paso_jugador` da, paso a paso, el mismo estado y los mismos eventos que `stepPlayer` en 10.000 pasos por mapa, en los cuatro mapas jugables, entre 2 y 5 veces más rápido. La 1e-2 (vehículos y Luna del Río) quedó hecha el 20-12: `stepVehicle` (con el helicóptero) y `stepPlayer` al volante, de pasajero, saltando carros y en la rueda dan lo mismo paso a paso en los cuatro mapas, unas 2 veces más rápido; con ella `stepPlayer` queda completo en Rust. La 1f (predicción del cliente con el WASM y decodificador de `cocora-proto`) se partió en dos. La 1f-1 quedó hecha el 22-12: con `?simwasm` el cliente predice y re-simula con `paso_jugador` compilado a WASM, sin pérdida de FPS en calidad baja y sin más correcciones que en JS en el Valle y el Malecón (contadas antes de acotar `syncMap`; después no se contaron); falta la sesión en la LAN con `?simwasm=sombra`. La 1f-2 (decodificador) tiene el código hecho el 22-12: `cocora-proto` lee las cuatro tablas binarias del `world_tick` igual que JS y el cliente la usa con `?protowasm`, apagado por defecto porque no da FPS. También quedaron listas las herramientas del cierre (`npm run repetir:rust` y el informe de cada jugador). **La fase 1 sigue abierta**: falta la sesión en la LAN ([PRUEBA_LAN_RUST.md](PRUEBA_LAN_RUST.md)) y llenar la tabla de «Cierre de la fase 1». La fase 2 se partió en 2a–2f y empezó sin esperar la sesión, por decisión del usuario. La 2a quedó hecha el 24-12: la rama está unida con `main`, las grabaciones guardan más estado, y Socket.IO y Recast funcionan en Rust (Recast, igual bit a bit). La 2b también quedó hecha el 24-12: las reglas de combate, el inventario y los modos están en `cocora-rules`, y los rayos contra el mapa en `cocora-rayos`, iguales bit a bit. La 2c (la sala), la 2d (los bots a pie) y la 2e (el servidor con red) quedaron hechas el mismo día: `cocora-server` abre el juego en el navegador y se juega Resurgimiento con bots en los dos escenarios. La 2f tiene el código hecho el mismo día (registro en `logs/`, sala llena, red mala y una hora seguida). **La fase 2 sigue abierta**: falta la sesión en la LAN, que cierra también la fase 1. La fase 3 se partió en 3a–3g; están hechas las siete: todos los modos en sus mapas, con vehículos y bots, menos el campo de pruebas; el panel de administración, y la carga con 30 personas. **La fase 3 también sigue abierta** por la misma sesión en la LAN. La fase 4 tiene el código hecho el 25-12: con `COCORA_CANAL=1`, el estado del mundo y los pasos van por UDP (WebRTC, no WebTransport: el motivo está en «Fase 4»). **También queda abierta** hasta la sesión, que cierra las cuatro. La fase 5 (el corte) va en tres etapas: la 5a quedó hecha el 26-12, con el campo de pruebas, el `.env` y el programa de escritorio en Rust. La 5b, el mismo día: `npm start` ya es Rust, sin esperar la sesión, por decisión de quien dirige el proyecto. La 5c también, el mismo día: `server/` se borró sin esperar la sesión con personas ni las dos semanas de uso, por decisión de quien dirige el proyecto. El último commit con Node es `dcc2217`.

## Fases atendidas

### Fase 0 · Preparación en Node — código terminado el 17-12-2026 (commit `9ee1f16`)

| Entregable | Estado | Dónde |
| --- | --- | --- |
| Cola de envío: a una conexión congestionada no se le acumulan `world_tick`; al recuperarse recibe un fotograma clave | Hecho | `server/room/sendGate.js`; `/health?perf` → `net` |
| Azar de sala con semilla (la lógica de la sala ya no llama a `Math.random`) | Hecho | `room.random()`, `room.setRandomSeed()` en `server/gameRoom.js` |
| Reloj de sala (la lógica ya no llama a `Date.now()`); la hora queda fija durante cada tick y cada mensaje | Hecho | `room.now()`, `room.setClock()`, `room.input()` |
| Tabla mensaje → acción de la sala, compartida por las conexiones y el reproductor | Hecho | `server/roomInputs.js` |
| Grabador de partidas (sesión completa del servidor) | Hecho | `COCORA_GRABAR=1` (o `COCORA_GRABAR_DIR`) → `recordings/*.cocorarec.gz`; `server/recording/` |
| Reproductor de partidas | Hecho | `npm run repetir:node -- <archivo>`; `tools/replay/replayMatch.mjs`. Desde la 5c, `npm run repetir` es el de Rust |
| Workspace de Cargo, `cocora-math` (generador de Node bit a bit, compila a WASM) y CI | Hecho | `rust/`, `tools/rust/vectoresRng.mjs`, `.github/workflows/rust.yml` |
| Horneado de los datos de mapas a binario | Movido a la fase 1 | Su formato lo decide `cocora-map` |
| Prueba de salida: 5 partidas reales grabadas en la LAN que se repiten igual | Pendiente (equipo) | 2 Battle Royale con bots, 2 Resurgimiento pueblo, 1 carguero |

**Verificación:** una partida real (navegador, 8 bots, física Rapier y malla de navegación) grabada y repetida dio 1.682 ticks idénticos. Suite: 1.946 de 1.949 pruebas pasan; las 3 que fallan son las del mapa determinista en Linux, que ya fallaban antes.

**Decisiones tomadas en la fase:** se graba la sesión completa del servidor (el estado de la sala de espera también sale del azar); la sala se crea con semilla cuando se graba; las fichas de reanudación no se graban; la prueba «bots en el Malecón: 40 s de paseo» es inestable también sin estos cambios.

**Cómo grabar y repetir (Windows, PowerShell):** `$env:COCORA_GRABAR=1; npm start` y al terminar `npm run repetir -- recordings\<archivo>.cocorarec.gz`, que debe decir cuántos ticks salieron iguales.

### Fase 1a · Riesgos y matemáticas — 19-12-2026

Plan: [docs/superpowers/plans/2026-12-19-fase1a-riesgos-y-matematicas.md](superpowers/plans/2026-12-19-fase1a-riesgos-y-matematicas.md). La fase 1 se divide en 1a–1f (división en «Fase 1b»); esta parte mide los dos riesgos que deciden el resto.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| `Math.*` de V8 en Rust (`cocora_math::js`) | 17 de 21 funciones idénticas bit a bit a V8; `sin`, `cos`, `pow` y `atan2` no, así que `shared/` usa las de `shared/detMath.js`, iguales a las de Rust (31.561 casos, 0 diferencias) | `rust/cocora-math/src/js.rs`, `tools/rust/vectoresMath.mjs` |
| Ruido de `shared/math.js` (`hash2D`, `valueNoise2D`, `fbm2D`, rejilla, `distToSegment`) | Idéntico bit a bit (95.000 casos en la corrida grande, 19.000 en git) | `rust/cocora-math/src/{noise,grid,geom}.rs`, `tools/rust/vectoresRuido.mjs` |
| Rapier nativo frente al WASM del juego | **200.000 rayos idénticos bit a bit** en los cuatro mapas | `rust/cocora-rapier-paridad`, `tools/rust/escenaRapier.mjs` |
| Núcleo como WASM desde Node | Idéntico a JS; más lento (abajo) | `rust/cocora-wasm`, `npm run wasm`, `test/cocoraWasm.test.js` |

**Rapier.** El WASM de `@dimforge/rapier3d-deterministic-compat` 0.21.0 está compilado con `parry3d 0.31.1` y `glam 0.33.10`; en Rust corresponde a `rapier3d =0.36.1` con `enhanced-determinism`. Se exportó el mundo de colisión real de cada mapa (los mismos colliders, en el mismo orden) y 50.000 rayos con `castRay` y `castRayAndGetNormal`:

| Mapa | Colliders | Rayos con impacto | Diferencias |
| --- | --- | --- | --- |
| `cocora` | 23.435 | 28.921 | 0 |
| `malecon_rio` | 46.148 | 36.685 | 0 |
| `pueblo_atomico` | 190 | 27.513 | 0 |
| `carguero` | 2.769 | 28.107 | 0 |

Medido en Windows x64. Repetir desde la raíz: `node tools/rust/escenaRapier.mjs <mapa>` y, dentro de `rust/`, `cargo run --release -p cocora-rapier-paridad -- cocora-rapier-paridad/escenas/<mapa>.bin.gz`.

**`Math.*` de V8.** Medido **solo en Windows x64 con Node 24.16 (V8 13.6)**. Primero con 122.007 casos y después con los 26.559 que van a git (1.037 por función de un argumento, 1.370 por las de dos; incluyen `-0`, `NaN`, `±∞`, subnormales, medios exactos y enteros hasta 2^84). La primera línea de `math.txt` dice con qué Node se generó: regenerarlo en otro sistema o versión cambia lo esperado de `sin`, `cos` y `pow`.

- Idénticas con `libm` o con la semántica de JS escrita a mano: `tan`, `atan`, `asin`, `acos`, `sqrt`, `round`, `floor`, `ceil`, `sign`, `abs`, `max`, `min`, `hypot` (algoritmo de V8 con suma de Kahan), `imul`, `ToInt32`, `ToUint32`, y `exp` (fdlibm salvo `exp(1)`, que V8 devuelve como `Math.E`).
- `sin` y `cos`: un ULP distinto en cerca del 1 % de los ángulos grandes (12 de 1.037 en git). V8 no usa fdlibm para estas dos: trae compilada una copia de las de glibc (`v8_use_libm_trig_functions`), con licencia LGPL-2.1. Esa opción entró en V8 hacia 2023: Node 18 (y quizá 20), que `package.json` todavía admite, y Firefox usarían fdlibm, igual que `libm`. Sin verificar.
- `pow`: distinto en el 6 % (81 de 1.370 en git). V8 usa el `pow` de la biblioteca C del sistema: en Windows coincide con el de UCRT. Por eso **`Math.pow` debería dar resultados distintos en un servidor Linux y en un cliente Windows** (esperado, no medido en Linux); `shared/` lo usa 3 veces al generar mapas (`props.js` ×2, `maleconSouthLayout.js`). Puede ser la causa de las 3 pruebas del mapa determinista que fallan en Linux.
- `atan2`: distinto solo con |y/x| > 2^60, fuera de los rangos del juego.

**WASM desde Node** (Node 24, mediana de 30 corridas ya calentadas): una rejilla de 321 × 321 de `valueNoise2D` en una sola llamada tarda 3,8 ms en WASM y 1,8 ms en JS; `fbm2D` llamado de a uno cuesta 173 ns en WASM y 110 ns en JS. Al principio el WASM era 7 veces más lento porque `floor` y `ToInt32` de `libm` son software en WASM; ahora usan las instrucciones nativas. Para el ruido entero, V8 compila JS tan bien que el WASM no gana; la ganancia esperable está en la física (fase 1e), no aquí.

**Decisión tomada:** como Rapier nativo y el WASM dan lo mismo, el servidor de Node sigue con JavaScript hasta la fase 2 y no carga `cocora-wasm`.

**Decisión del 19-12 sobre `sin`, `cos` y `pow`:** se descartó portar a Rust el `sin`/`cos` de glibc (LGPL-2.1, y ata Rust a una configuración de V8) y se tomó la opción B:

- `shared/detMath.js` es un puerto a JS, operación por operación, de `sin`, `cos`, `pow` (con las reglas de JS antes que las de C), `atan2` y `atan` del crate `libm` 0.2.16 (fdlibm). Da lo mismo en Node, en cualquier navegador y sistema, y en Rust (`cocora_math::js`): 31.561 casos de `tools/rust/vectoresMath.mjs` sin diferencias, más 6 millones contra `libm` compilado a wasm32 (en 32 bits la tabla de `rem_pio2_large` es más corta, pero un double nunca pasa de la entrada 45).
- Todo `shared/` lo usa: 288 llamadas en 36 archivos, incluidos los 12 `**` (en V8 es `Math.pow`). Los cuadrados (`x ** 2`) quedaron como `x * x`, que es exactamente lo que devuelve `pow(x, 2)` en `libm`. Una regla de ESLint impide volver a `Math.sin`, `Math.cos`, `Math.pow`, `Math.atan2` y `**` en `shared/`.
- Efecto en los mapas (comparados número a número con los de `Math`): cambia del 0,001 % al 0,02 % de los números, como mucho 1,1·10⁻¹¹ m, y ningún objeto aparece ni desaparece. Generarlos tarda lo mismo.
- Velocidad (Node 24, ns por llamada): `dsin` 36 frente a 25 de `Math.sin` con ángulos normales; con argumentos de más de 1,6 millones, 160–190 frente a 90–100; `dpow` 105 frente a 28 (quedan 7 usos: 5 al generar el mapa, una máscara por envío de instantánea y una constante al cargar).
- Siguieron con `Math` `tan`, `asin`, `acos` y `exp` (hasta el 22-12; ver abajo), y sigue `hypot`, que en V8 coinciden con Rust. Firefox y Safari podrían diferir en ellas; si hace falta que los navegadores den lo mismo que el servidor, se portan igual.

**Corrección del 22-12 (fase 1f-1): Chrome no es Node.** Lo anterior se midió solo con Node. Chrome 156 y Node 24 (V8 13.6) dan otros bits en `Math.exp`, `log`, `tan`, `atan`, `asin`, `acos`, `tanh`, `expm1`, `log1p`, `cbrt`, `sinh`, `cosh`, `sin`, `cos` y `atan2` (coinciden `hypot`, `sqrt` y `pow`); por ejemplo, `Math.exp(-10/60)` da `3feb1660d7a223b0` en Node y `…b1` en Chrome. Así que la predicción en el navegador ya difería del servidor donde corría `exp` o `tan`. `shared/detMath.js` ganó `dexp`, `dtan`, `dasin` y `dacos` (puertos de `libm`; `dexp(1)` da `Math.E`), `shared/` los usa y ESLint prohíbe en `shared/` esas funciones de `Math`. `dtan` es igual a `libm` (`cocora_math::js::tan`): `Math.tan` de V8 difiere 1 ULP cuando el argumento reducido es menor que 2^-28 (15 casos en los vectores, que `test/detMath.test.js` cuenta). Los vectores del servidor no cambiaron, salvo `math.txt` (casos nuevos; `asin` y `acos` fuera de dominio pasan de un NaN a otro NaN).

### Fase 1b · Terreno del Valle — 19-12-2026

Plan: [docs/superpowers/plans/2026-12-19-fase1b-terreno-valle.md](superpowers/plans/2026-12-19-fase1b-terreno-valle.md). Crate nuevo `rust/cocora-map`.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Cauce del río: `getRiverCenterWorldX`, `getWaterChannelAt`, `getWaterProfileAt` y `pinchRiverHalfWidth` | Idéntico bit a bit en 7.179 casos, con los límites de cada tramo (boca, centro y fin de la laguna, angostamiento del puente) a ±1 ULP | `cocora-map/src/rio.rs` |
| Terreno base: la malla de `buildTerrain` (321 × 321 alturas `f32` y superficies), con el suavizado de la ribera | El mismo SHA-256 de alturas y de superficies en las semillas 0, 7, 12345, 202699 y 4294967295 | `cocora-map/src/terreno.rs` |
| Consultas: `getTerrainHeightAt`, `getTerrainNormalAt`, `getSlopeAt` y `getSurfaceAt` | 14.660 casos sin diferencias: puntos al azar, vértices del borde, la diagonal de las celdas y fuera del mapa | `Terreno::{altura, normal, pendiente, superficie}` |
| `levelRectPlatform` | Seis secuencias iguales: plataformas solapadas, solo subir, junto al agua, en el borde, y las 25 llamadas reales del mapa 202699 | `Terreno::nivelar_plataforma` |
| Datos del Valle (POIs, montañas, terrazas, cruces, angostamientos y constantes) | Horneados desde `shared/` a un archivo de Rust generado; el CI comprueba que esté al día | `tools/rust/hornearValle.mjs` → `cocora-map/src/valle_datos.rs` |
| El terreno como WASM desde Node | El `Float32Array` de WASM es igual elemento a elemento al de `buildTerrain` (202699 y 4294967295). El CI lo corre en Ubuntu contra el `shared/` vivo | `cocora-wasm` (`valle_alturas`, `valle_superficies`), `test/cocoraWasm.test.js` |

Vectores: `node tools/rust/vectoresValle.mjs rio terreno nivelar` (con `--mallas`, además vuelca las alturas para que la prueba diga cuál es el primer vértice distinto). Generados en Windows x64 con Node 24.16; la paridad en Linux queda a cargo del CI.

**Tiempo** de generar la malla del Valle (Windows x64): Rust nativo 63 ms (mediana de 10, `--release`), Node 197 ms ya calentado. Desde Node, el WASM tarda unos 65 ms por malla y `buildTerrain` 250–460 ms en frío. A diferencia del ruido solo (fase 1a), aquí Rust gana: el bucle mezcla ruido, `dsin`/`dcos` en JS, `hypot` y el perfil del agua por vértice.

No entra: `getGroundHeightAt` (necesita puentes y edificios) ni nada de lo que `buildings.js` escribe después en la malla.

**División de la fase 1 (aprobada el 19-12):** la tabla original no le daba a ninguna subfase las estructuras y los props del Valle, y sin ellos no hay hash del mapa completo del Valle. Queda así:

| Subfase | Qué | Prueba de salida |
| --- | --- | --- |
| 1a | Riesgos y matemáticas | Hecha |
| 1b | Terreno base del Valle y cauce del río | Hecha: hash de la malla igual al de Node |
| 1c-1 | Valle: estructuras (`buildings.js`, `eraStructures.js`, `destructibleHouses.js`), índices espaciales, `getGroundHeightAt` y datos `*.data.js` horneados a binario | Hecha: huella de cada sección y traza de mutaciones iguales a las de Node |
| 1c-2 | Valle: props (`props.js`), las consultas de `assembleMap` y el mapa armado | Hecha: hash del mapa completo del Valle igual al de Node |
| 1d-1 | Escenarios pequeños: Pueblo atómico y Carguero (`shared/map/scenarios/`, `containers.js`) | Hecha: hash de los dos mapas igual al de Node |
| 1d-2a | Malecón: datos horneados y sectores Central y Norte (`maleconMap.js` sin el Sur, muro de la orilla, Luna del Río y carrusel) | Hecha: hash de `generateMaleconMap` de los dos sectores igual al de Node |
| 1d-2b-1 | Malecón: trazado y suelo de la Zona Sur (`maleconSouthLayout.js` y las ramas del Sur de `maleconMap.js` que no miran colisionadores) | Hecha: secciones y consultas del suelo del Sur iguales a las de Node |
| 1d-2b-2 | Malecón: colisionadores y piezas móviles de la Zona Sur, y su WASM | Hecha: hash de `generateMaleconMap(seed, 'malecon_sur')` igual al de Node |
| 1d-2c-1 | Malecón: datos del mapa unido y sus piezas sueltas (tramos, zona, bordes urbanos, choques, skatepark y bodegas del Norte) | Hecha: cada pieza igual a la de Node |
| 1d-2c-2 | Malecón: ensamblado del mapa unido (`generateUnifiedMaleconMap`), sus consultas y su WASM | Hecha: hash de `generateMap(seed, 'malecon_rio')` igual al de Node |
| 1e-1 | `cocora-sim`: movimiento a pie (`playerController` sin vehículos ni rueda, `collision.js`, `vault.js`, `cover.js`) y su WASM | Hecha: 10.000 pasos idénticos en cada uno de los cuatro mapas |
| 1e-2 | `cocora-sim`: vehículos (`vehicleController.js`, asientos, saltar carros) y Luna del Río (`stepFerrisRider`) | Hecha: 13.600 pasos idénticos en cada uno de los cuatro mapas |
| 1f-1 | `client/js/net/prediction.js` con el WASM detrás de un interruptor (`?simwasm`) | Hecha: mismos FPS en calidad baja y no más correcciones que en JS, contadas antes de acotar `syncMap` (medición en «Fase 1f-1») |
| 1f-2 | Decodificador de `cocora-proto` en el cliente | Código hecho: las tablas salen iguales que en JS; sin ganancia de velocidad, apagado (`?protowasm`). Ver «Fase 1f-2» |

### Fase 1c-1 · Estructuras del Valle — 19-12-2026

Plan: [docs/superpowers/plans/2026-12-19-fase1c1-estructuras-valle.md](superpowers/plans/2026-12-19-fase1c1-estructuras-valle.md). Todo en `rust/cocora-map`; `shared/` no cambia.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Huella canónica: una línea por hoja (`<ruta> <tipo> <valor>`, números en bits, claves en orden UTF-16, `Map` como objeto) y un SHA-256 por sección | La misma en Node y Rust para tres muestras que juntan todos los tipos (números especiales, textos, `Map`, arreglos tipados, colisionadores) | `tools/rust/huellaValle.mjs`, `cocora-map/src/huella.rs` |
| Datos de las estructuras (`eraCollisionProxy`, `casas3d`, `puentes3d` y `eventos3d`) en un binario propio (`CCVALLE1`) | 314.239 bytes incluidos en el crate; cada sección leída da el mismo SHA que en Node, y el CI comprueba que el binario esté al día | `tools/rust/hornearValle.mjs` → `cocora-map/datos/estructuras.bin`, `src/datos.rs` |
| `Number.prototype.toFixed` | 2.380 casos iguales: empates, casi empates, al azar y especiales | `cocora_math::js::to_fixed` |
| Índices espaciales: `SpatialCollisionIndex` (con su rejilla fina y las marcas de consulta) y `SpatialExclusionGrid` | 3.000 operaciones al azar con sus consultas en el mismo orden de JS, y la huella final igual | `cocora-map/src/espacial.rs` |
| Ayudantes: `addOrientedBox`, `footprintHeightRange`, `quarterTurnRect`, `placeCollisionProxy` y los tramos de los puentes | 500 casos de cada uno sin diferencias | `cocora-map/src/ayudantes.rs` |
| `buildStructuresSteps`: cuevas, puentes con su tierra, plaza con el árbol y sus raíces, troncos, ruinas, monumento, cráter, helicóptero, edificaciones de época y casas destructibles con puertas, vidrios, contraventanas y botín; al final, acantilados y `surfaceHeights` | En las semillas 0, 7, 12345, 202699 y 4294967295, las 22 secciones son iguales en cada `yield` y al final, y la traza de mutaciones es la misma de punta a punta (33.481 líneas en 202699: 33.209 cajas, 154 cilindros, 57 botines, 36 exclusiones y 25 nivelaciones) | `cocora-map/src/contexto.rs`, `src/estructuras/` |
| `evaluateBridgeHeight` y `getGroundHeightAt` | 2.999 consultas en 202699, con y sin `refY` y con tramos de puente caídos, sin diferencias | `Estructuras::altura_puente`, `estructuras::altura_suelo` |
| Las estructuras como WASM desde Node | `valle_huella_estructuras(seed)` da el SHA de las 22 secciones, igual al de `buildStructuresSteps` en 202699 y 4294967295 | `cocora-wasm`, `test/cocoraWasm.test.js` |

Vectores: `node tools/rust/vectoresValle.mjs espacial estructuras` (con `--traza`, además escribe la traza de cada semilla en `tests/data/trazas/`, fuera de git, para que la prueba diga cuál es la primera mutación distinta) y `node tools/rust/huellaValle.mjs muestras datos`.

**Tiempo** de `buildStructuresSteps` sin el terreno (semilla 202699, Windows x64): Rust nativo 29 ms (mediana de 10, `--release`), Node 66 ms ya calentado. Por WASM, terreno, estructuras y huella juntos tardan 0,4–0,6 s: la huella escribe y resume cada colisionador, así que ese número no es el de la generación.

No entra: lo que solo pasa en la partida (`findUnsupportedCells`, `markCellsDestroyed`, el corte de mallas de las casas), los props (`props.js`) ni el armado del mapa en `assembleMap`, que son la 1c-2.

### Fase 1c-2 · Props del Valle y mapa armado — 19-12-2026

Plan: [docs/superpowers/plans/2026-12-19-fase1c2-props-mapa-valle.md](superpowers/plans/2026-12-19-fase1c2-props-mapa-valle.md). Todo en `rust/cocora-map`; `shared/` no cambia.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Formas de los props: `fitRockCollider` (con los contornos `COBBLE_HULL` y `BOULDER_HULL` horneados), `natureTrunk`, `fallenLogBox` y `trunkBaseY` | 2.500 casos sin diferencias | `tools/rust/hornearValle.mjs` → `valle_datos.rs`, `cocora-map/src/formas.rs` |
| `buildProps`: rocas del cráter, del cauce y de las orillas; cercas y obstáculos de cobertura; cafetales, peñascos, palmas, árboles, arbustos de sigilo, helechos y hierba; fauna y cóndores; bancos, faroles, senderos, lajas y escalinatas; especies de Unity | En las semillas 0, 7, 12345, 202699 y 4294967295 son iguales las 27 listas, los colisionadores, las dos rejillas de exclusión (la general y la de arbustos), la fauna y la traza entera. Usa un generador nuevo de la semilla: el terreno y las estructuras no gastan el del `ctx`. En 202699 la traza suma 4.291 líneas: 2.385 exclusiones, 1.054 cilindros, 529 cajas, 290 arbustos y 33 animales | `cocora-map/src/props/` |
| `resolveSlidingHorizontal` (la usa `findSafeLootPlacement`) | Cubierta por las consultas del mapa, también en el centro exacto de cilindros y cajas | `cocora-map/src/deslizar.rs` |
| El mapa armado (`assembleMap` y `mapId`) con `getFloorBelowY`, `getTopSolidY`, `isInWater`, `isConcealedInBush`, `findSafeLootPlacement` y `getBlock` | Las 55 secciones de datos son iguales en las cinco semillas. Las 3.500 consultas coinciden línea por línea en 202699 y por SHA en las demás. El hash del mapa entero, que las incluye, es el mismo | `cocora-map/src/mapa.rs` |
| El mapa como WASM desde Node | `valle_huella_mapa(seed)` da el mismo SHA por sección, de las consultas y del mapa que `generateMap(seed, 'cocora')` en 202699 y 4294967295 | `cocora-wasm`, `test/cocoraWasm.test.js` |

Vectores: `node tools/rust/vectoresValle.mjs formas props mapa`. Con `--traza`, la de los props queda en `tests/data/trazas/props_<semilla>.txt`, fuera de git. El modo `mapa` comprueba dos cosas, y si alguna falla, se detiene:

- que la cadena armada a mano (terreno, estructuras, consultas de suelo, props) sea la de `generateMap`;
- que el mapa no traiga datos ni listas de props que la huella no conoce.

**Tiempo** (semilla 202699, Windows x64, mediana de 10 en `--release`, Node ya calentado):

| Qué | Rust nativo | Node |
| --- | --- | --- |
| `buildProps` | 2,4 ms | 7,3 ms |
| Mapa completo (`generateMap`) | 97 ms | 264 ms |

No entra: el resto de `collision.js` y el movimiento (1e), ni lo que solo pasa durante la partida (fase 2).

### Fase 1d-1 · Escenarios pequeños — 19-12-2026

Plan: [docs/superpowers/plans/2026-12-19-fase1d1-escenarios.md](superpowers/plans/2026-12-19-fase1d1-escenarios.md). La 1d se partió en dos: los escenarios (unos 40 KB de código) y el Malecón (unos 260 KB), que queda para la 1d-2. Todo en `rust/cocora-map`; `shared/` no cambia.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Datos de los escenarios: los 40 modelos del Pueblo y los 12 contenedores (medidas y cajas), `CONTAINER_FLOOR_Y` y las 9 constantes del barco | Horneados a un `.rs` de 144 KB; cada constante da el mismo SHA que en Node, y el CI comprueba que esté al día | `tools/rust/hornearEscenarios.mjs` → `cocora-map/src/escenarios/datos.rs` |
| Consultas comunes del mapa (`getFloorBelowY`, `getTopSolidY`, `isInWater`, `isConcealedInBush`, `findSafeLootPlacement`, `getBlock`, normal y pendiente) | Un rasgo `ConsultasMapa` que usan el Valle y los escenarios; el Valle sigue igual | `cocora-map/src/consultas.rs` |
| `scenarioBase.js`: rejillas, paredes y techo del borde, zona, botín de sitios y `assembleScenario` | Cubierto por los dos escenarios | `cocora-map/src/escenarios/base.rs` |
| Pueblo atómico: casas, cercas, árboles, objetos (`puebloProps`), sus choques y su botín | Las 66 secciones y las 3.600 consultas iguales en las semillas 0, 7, 12345, 202699 y 4294967295 (189 colisionadores y 50 botines en 202699) | `escenarios/pueblo.rs` |
| Carguero: el barco (cubierta, cajas, cilindros, 37 puertas y 43 vidrios del modelo), las pilas con la marca de cada contenedor, `shipGround` con y sin `refY`, las salidas de cada bando y el botín de cubierta y de adentro | Las 74 secciones y las 3.600 consultas iguales en las cinco semillas (2.768 colisionadores y 67 botines en 202699) | `escenarios/barco.rs`, `contenedores.rs`, `carguero.rs` |
| Los escenarios como WASM desde Node | `escenario_huella_mapa(seed, mapId)` da el mismo SHA por sección, de las consultas y del mapa que `generateMap(seed, mapId)` en 202699 y 4294967295; con otro `mapId`, `"{}"` | `cocora-wasm`, `test/cocoraWasm.test.js` |

Vectores: `node tools/rust/vectoresEscenarios.mjs`. Las consultas de los escenarios caen en el centro exacto de colisionadores, cerca de ellos, en el área y en todo el marco, y escriben también la altura del suelo sin `refY`, el terreno, la superficie, la pendiente y la normal; además hay 100 de `clampStormCenter` y 500 de `getBlock`. Con `--detalle` escribe en `tests/data/trazas/`, fuera de git, todas las líneas de cada sección, para que la prueba diga la primera hoja distinta. Si un escenario trae una clave o una lista de props que la huella no conoce, `vectoresEscenarios.mjs` se detiene.

**Tiempo** (semilla 202699, Windows x64, mediana de 10 en `--release`, Node ya calentado):

| Qué | Rust nativo | Node |
| --- | --- | --- |
| Pueblo atómico (`generateMap`) | 0,6 ms | 24 ms |
| Carguero (`generateMap`) | 2,9 ms | 16 ms |

No entra: lo que pasa en la partida con los contenedores (`destroyContainers`, `resetContainers`), que es de la fase 2, ni el Malecón (1d-2).

### Fase 1d-2a · Malecón Central y Norte — 20-12-2026

Plan: [docs/superpowers/plans/2026-12-20-fase1d2a-malecon-central-norte.md](superpowers/plans/2026-12-20-fase1d2a-malecon-central-norte.md). El Malecón trae unos 250 KB de código propio y 515 KB de datos, seis veces los escenarios, así que la 1d-2 se partió como lo arma Node: cada sector por separado (`generateMaleconMap`) y después la unión. Esta parte hace los datos y los sectores Central y Norte. Todo en `rust/cocora-map/src/malecon/`; `shared/` no cambia.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Datos del Malecón (`maleconData`, `maleconExtraColliders`, `maleconRailings` y las constantes de `config.js` que usa el generador) | Horneados a un binario de 545 KB con el formato de la 1c-1; cada pieza da el mismo SHA que en Node, y el CI comprueba que esté al día | `tools/rust/hornearMalecon.mjs` → `cocora-map/datos/malecon.bin`, `malecon/datos.rs` |
| Geometría común: marco girado 45°, perfiles, árboles en zigzag, radio de los troncos, corriente, franjas del Sur (para el empalme), muro de la orilla, losa de la rueda, disco del carrusel y poses de las 24 cabinas | Los 2.013 casos iguales | `malecon/corredor.rs`, `muro.rs`, `atracciones.rs` |
| Sectores Central y Norte: barandas, miradores, muro, palmeras y mangles (ocultos sobre calles y edificios), destructibles, losa y carrusel, piezas móviles, botín, rejillas y las consultas propias del Malecón (`getRiverEdgeCz`, `getWaterFlowAt`, `getSafePromenadeRespawn`) | Las 43 secciones y las 3.249 consultas iguales en las semillas 0, 7, 12345, 202699 y 4294967295 (11.871 colisionadores en el Central y 8.576 en el Norte) | `malecon/sector.rs`, `moviles.rs` |
| Reloj de atracciones (`updateSouthClock`): las 24 cabinas y los 16 caballos y barras del carrusel cambian de forma sin cambiar de celda, como en JS | 40 tiempos del reloj iguales | `malecon/moviles.rs`, `colisionador_mut` en `espacial.rs` |
| Los sectores como WASM desde Node | `malecon_sector_huella(seed, mapId)` da el mismo SHA por sección, de las consultas y del mapa que `generateMaleconMap` en 202699 y 4294967295; con `malecon_sur` y `malecon_rio`, `"{}"` | `cocora-wasm`, `test/cocoraWasm.test.js` |

Vectores: `node tools/rust/vectoresMalecon.mjs`, que también escribe la geometría común en `malecon_geometria.txt`. Las consultas de un sector caen en el centro exacto de colisionadores, cerca de ellos, en la franja del paseo y en todo el marco, y 9 en puntos con NaN o ±Infinity, donde JS sí ve río; además hay 200 de `getSafePromenadeRespawn` y 40 del reloj de atracciones. Como el reloj mueve colisionadores, las secciones se toman antes que las consultas. Si un sector trae una clave **o una función** que la huella no conoce, `vectoresMalecon.mjs` se detiene.

Detalles de JS que el puerto copia: `seed || DEFAULT_MAP_SEED` (la semilla 0 usa 202699); `SURFACE.WATER_BED` y `SURFACE.GRASS` no existen, así que el agua y el pasto dan `undefined` como superficie y `surfaceHeights` tiene la clave `"undefined"`; la clave de los miradores es un texto, en el que −0 y 0 son la misma; y `resolveSlidingHorizontal` usa el `worldHalf` del sector (290 o 260), no el del Valle (`deslizar_horizontal` ahora lo recibe).

**Tiempo** (semilla 202699, Windows x64, mediana de 10 en `--release`, Node ya calentado):

| Qué | Rust nativo | Node |
| --- | --- | --- |
| Sector Central (`generateMaleconMap`) | 2,3 ms | 9,2 ms |
| Sector Norte (`generateMaleconMap`) | 2,3 ms | 8,1 ms |

No entra: la Zona Sur (1d-2b), el mapa unido (1d-2c) ni lo que pasa en la partida (subirse a la rueda o al carrusel, salir del río trepando el muro, las frutas), que es de la fase 2. `railingBoxPosts` no tiene puerto: Central y Norte usan los barrotes del modelo, y Rust se detiene con un mensaje si un sector no los trae.

### Fase 1d-2b-1 · Trazado y suelo de la Zona Sur — 20-12-2026

Plan: [docs/superpowers/plans/2026-12-20-fase1d2b1-trazado-sur.md](superpowers/plans/2026-12-20-fase1d2b1-trazado-sur.md). La Zona Sur usa casi todo `maleconSouthLayout.js` (113 KB) y tiene 20.811 colisionadores, unas 15 veces el código de Central y Norte, así que la 1d-2b se partió en dos. Esta parte porta el trazado y todo lo que el mapa del Sur responde sin mirar colisionadores. Todo en `rust/cocora-map/src/malecon/sur/`; `shared/` no cambia.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Las 30 constantes exportadas de `maleconSouthLayout.js` | Horneadas en `malecon.bin` (ahora 577 KB y 43 piezas), no copiadas. Solo se copian las 4 que no se exportan (`CYCLE_BULGE`, `CYCLE_BULGE_HALF`, `FORK_FILLET_R` y `FORK_CALM`), con su origen en un comentario | `tools/rust/huellaMalecon.mjs`, `sur/datos.rs` |
| Trazado: franjas del malecón ensanchado, orilla real y sus parches, baranda del río, caños con su cauce de Hermite y sus orillas gastadas, la bifurcación de la Campiña y el redondeo de su punta, rotonda de la Aleta, marco de la Calle 72 y mando del puente levadizo | Los 4.413 casos iguales, con los vértices exactos de las orillas y de los cauces, cada orden (`raise`, `lower`, `toggle`) en cada fase del puente y 750 mandos hechos a mano con `since` y `from` no finitos o fuera de rango | `sur/trazado.rs`, `canos.rs`, `levadizo.rs` |
| Zonas: bloqueos de bodegas, patios, vías, plaza y plazoleta del caño, reubicación fuera de caños y bodegas, arena, puestos del parqueadero, botín de las bodegas y caseta del levadizo | Los 2.837 casos iguales | `sur/zonas.rs` |
| Suelo del Sur: `getTerrainHeightAt`, `getSurfaceAt`, `isInWater`, `getRiverEdgeCz`, `getWaterFlowAt`, rejillas, lugares, botín, vehículos, `southContext` y la caseta | Las 16 secciones sin colisionadores y las 4.101 consultas iguales en las semillas 0, 7, 12345, 202699 y 4294967295 | `sur/contexto.rs`, `suelo.rs` |

Vectores: `node tools/rust/vectoresMalecon.mjs` escribe el trazado y las zonas en `malecon_sur_geometria.txt` (con `tools/rust/geometriaSur.mjs`) y el suelo en `malecon_sur_suelo_<semilla>.txt`. Las consultas del suelo caen en el corredor, en los caños y en todo el marco, 9 en puntos no finitos, y siguen la secuencia del levadizo con 25 puntos sobre su tablero tras cada paso. Si `southContext` o su marco traen una clave o una función nueva, `vectoresMalecon.mjs` se detiene.

Detalles de JS que el puerto copia: `southCanalInland` puede devolver un caño o un brazo (en Rust, `Cauce`); `southForkFillet()` guarda su resultado la primera vez (en Rust, `OnceLock`); `bankWear` usa 6,28, no 2π; `yards.find(...) || yards[0]` en la arena; y con NaN, `riverAt` sí ve río porque pregunta `cz >= borde - pad` para decir que no.

**Tiempo** (semilla 202699, Windows x64, mediana de 10 en `--release`, Node ya calentado):

| Qué | Rust nativo | Node |
| --- | --- | --- |
| Zona Sur (`SueloSur::generar` frente a `generateMaleconMap(seed, 'malecon_sur')`) | 16 ms | 310 ms (con colisionadores) |

Node arma también los 20.811 colisionadores y las piezas móviles: la comparación del sector completo está en la 1d-2b-2.

No entra: los colisionadores del Sur, las piezas móviles del parque y del levadizo, el hash completo del sector y su WASM (1d-2b-2), ni lo que pasa en la partida (subir y bajar el puente desde la caseta), que es de la fase 2.

### Fase 1d-2b-2 · Colisionadores y piezas móviles de la Zona Sur — 20-12-2026

Plan: [docs/superpowers/plans/2026-12-20-fase1d2b2-colisiones-sur.md](superpowers/plans/2026-12-20-fase1d2b2-colisiones-sur.md). Cierra la Zona Sur: `Sector::generar(IdSector::Sur, seed)` arma el sector entero sobre el suelo de la 1d-2b-1. Todo en `rust/cocora-map/src/malecon/`; `shared/` no cambia.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Piezas fijas del paseo: barandas, tableros y pretiles de los puentes, cerca y farolas del andén oeste, caseta y pilas del levadizo, patas del pórtico y de la Aleta, bancas, árboles y farolas del malecón (con los 2.370 árboles de los lotes) y el bordillo del césped | Las 14 listas iguales, cada una con su largo y su SHA (59 en total con las de la industria, la plaza y la ciudad) | `sur/paseo.rs` |
| Zona industrial (paredes con sus puertas, estanterías y cargas de cada bodega, patios, planta, tanques y contenedores), plaza entre la Campiña y la Calle 72, y lado ciudad (construcción, muro, contenedores, montañas de arena y parque de diversiones) | Iguales, y también 1.500 casos de árboles ocultos y 600 de bloqueos del lado ciudad | `sur/industria.rs`, `ciudad.rs`, `zonas.rs` |
| Piezas móviles: 6 carros chocones, 14 sillas voladoras, 14 trozos del barco y el tablero levantado del levadizo, que solo se mueve cuando cambia su ángulo | 240 poses de carros, 560 de sillas, 40 ángulos del barco y 23 pasos del tablero iguales, con ángulos de borde (0,02 y 0,45), NaN e infinitos | `sur/parque.rs`, `moviles.rs` |
| Sector Sur: el filtro de las cajas fijas del GLB, `addSouthPromenadeColliders` en su orden, palmeras y mangles ocultos por el trazado, destructibles sin el puente viejo ni las bodegas y `updateSouthClock`, que apaga la baranda del tablero con el puente arriba | Las 43 secciones y las 3.291 consultas iguales en las semillas 0, 7, 12345, 202699 y 4294967295, con 20.811 colisionadores. Las consultas suman la secuencia del levadizo: tras cada uno de sus 42 pasos, el SHA de las piezas móviles y el de qué colisionadores están encendidos | `sur/colisiones.rs`, `sector.rs` |
| El Sur como WASM desde Node | `malecon_sector_huella(seed, 'malecon_sur')` da el mismo SHA por sección, de las consultas y del mapa que `generateMaleconMap` en 202699 y 4294967295 | `cocora-wasm`, `test/cocoraWasm.test.js` |

Vectores: `node tools/rust/vectoresMalecon.mjs` escribe las piezas en `malecon_sur_piezas.txt` (con `tools/rust/piezasSur.mjs`) y el sector en `malecon_sur_<semilla>.txt`, igual que Central y Norte. La secuencia `puente` solo corre en un mapa con `southContext`, así que los vectores de Central y Norte no cambiaron.

Detalles de JS que el puerto copia: `leafAngle` empieza en NaN y el tablero se mueve con `!(|a − leafAngle| <= 1e-5)`, que con NaN da verdadero; `riverWallCz('south')` es `null` (en Rust, `muro_cz` devuelve `Option`); los árboles se ocultan con `TREE_FREE_RE` salvo en las bodegas del Sur; y el orden de las sumas, como `(pcz + g0) - 0.9`, se respeta para no perder un ulp.

**Tiempo** (semilla 202699, Windows x64, mediana de 10 en `--release`, Node ya calentado):

| Qué | Rust nativo | Node |
| --- | --- | --- |
| Zona Sur (`generateMaleconMap(seed, 'malecon_sur')`) | 29 ms | 337 ms |

No entra: el mapa unido (1d-2c) ni lo que pasa en la partida (subir y bajar el puente desde la caseta, montar en el parque), que es de la fase 2.

### Fase 1d-2c-1 · Datos y piezas del mapa unido — 20-12-2026

Plan: [docs/superpowers/plans/2026-12-20-fase1d2c1-piezas-unido.md](superpowers/plans/2026-12-20-fase1d2c1-piezas-unido.md). El mapa unido (`shared/map/maleconUnified.js`, unos 1.000 renglones) se partió en dos: aquí van sus datos y lo que se calcula sin armar el mapa; el ensamblado queda para la 1d-2c-2. Todo en `rust/cocora-map/src/malecon/unido/`; `shared/` no cambia.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Datos horneados: las 10 constantes de `maleconUnified.js`, `SKATEPARK_DECK_Y`, la rejilla `SKATEPARK_HEIGHTS` y `STORM_PHASES_LONG` | `malecon.bin` pasa de 43 a 55 piezas, todas con la misma huella; la rejilla del skatepark se decodifica a los mismos 6.305 valores | `unido/datos.rs` |
| Tramos (`segment*`), límites (`unifiedBounds`), edificios del modelo del Norte y zona de tormenta (`stormStart`, `clampStormCenter`, `limitPosition`) | 2.943 casos iguales, con bordes de ventana, NaN e infinitos | `unido/tramos.rs`, `zona.rs` |
| Bosquecitos y malla de las urbanizaciones del Norte y del Central (`urbanEdgeLayout`) y choques de los extremos (`roadblockLayout`) | 1.845 y 1.211 árboles, 103 y 82 tramos de malla y 24 piezas iguales | `unido/borde.rs` |
| Piso del skatepark (`skateparkHeightAt`, `skateparkRaisedCells`) y bodegas del Norte con su botín (la zona industrial del Sur, ahora con otra lista de bodegas) | 3.000 alturas iguales (con las 148 celdas sin piso), 331 bloques, 1.174 postes, 55 cajas y 14 puntos de botín | `unido/skatepark.rs`, `bodegas.rs`, `sur/industria.rs`, `sur/zonas.rs` |

Vectores: `node tools/rust/vectoresMalecon.mjs` escribe `malecon_unido_geometria.txt` con `tools/rust/geometriaUnido.mjs`; con `--detalle`, las hojas de cada lista van a `tests/data/trazas/`.

Detalles de JS que el puerto copia: un resultado NaN se compara sin su signo, porque V8 lo cambia según el nivel del compilador (`Math.min(1, NaN)` da `fff8…` en el intérprete) y JS no lo puede ver; en el skatepark, una celda con índice NaN es `undefined`, no `null`, y vuelve NaN la altura en vez de buscar el piso más cercano; y el regex de los edificios del Norte no lleva `u`, así que solo iguala mayúsculas ASCII.

No entra: el ensamblado del mapa unido (1d-2c-2): sectores colocados con sus colisionadores compartidos, monte del Sur, árboles, destructibles, suelo, consultas, reloj, hash y WASM.

### Fase 1d-2c-2 · Ensamblado del mapa unido — 20-12-2026

Plan: [docs/superpowers/plans/2026-12-20-fase1d2c2-mapa-unido.md](superpowers/plans/2026-12-20-fase1d2c2-mapa-unido.md). `MapaUnido::generar(seed)` arma el Gran Malecón como `generateUnifiedMaleconMap`: los tres sectores en sus tramos y lo que solo tiene el mapa unido. Cierra la fase 1d. Todo en `rust/cocora-map/src/malecon/unido/`; `shared/` no cambia.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Sectores colocados: envolvente de las piezas móviles, colisionadores fuera de la ventana apagados (y las piezas, `dead`), urbanización corrida tierra adentro, reflejo del Sur y piezas móviles puestas en el mundo en cada tick | Los 35.772 colisionadores de los sectores iguales, en su orden | `unido/mapa.rs`, `colocar.rs`, `moviles.rs` |
| Piezas del mapa unido: franjas y mallas del lado ciudad, bodegas del Norte, límite del lado ciudad, paredes de los extremos, choques, piezas mudadas a la plaza del Sur, skatepark y monte del Sur | Los 47.082 colisionadores iguales (en 202699), con los 1.056 árboles del monte | `unido/piezas.rs`, `monte.rs` |
| Árboles con ids nuevos, destructibles, atracciones del Norte, hitos, botín, vehículos (los del Sur, dados la vuelta en la avenida), suelo, agua, superficie, corriente, respawn, rejillas y `maleconData` con sus tramos | Las 44 secciones y las 3.391 consultas iguales en las semillas 0, 7, 12345, 202699 y 4294967295. Entre ellas solo cambian `seed` y `lootSpawns`: la geometría del Malecón no depende de la semilla, así que su igualdad es en la práctica una sola muestra, que el CI vuelve a sacar del `shared/` vivo. Las consultas suman a las de un sector 50 de `clampStormCenter` y 50 de `limitPosition`, y el reloj y el levadizo miran las piezas móviles del índice unido | `unido/listas.rs`, `suelo.rs`, `secciones.rs` |
| El mapa unido como WASM desde Node | `malecon_sector_huella(seed, 'malecon_rio')` da el mismo SHA por sección, de las consultas y del mapa que `generateMap` en 202699 y 4294967295 | `cocora-wasm`, `test/cocoraWasm.test.js` |

Vectores: `node tools/rust/vectoresMalecon.mjs` escribe `malecon_rio_<semilla>.txt` con `seccionesUnido` y `consultasUnido` de `tools/rust/huellaMalecon.mjs`; con `--detalle`, las hojas van a `tests/data/trazas/`. Mientras se porta, `COCORA_SECCION=<clave>` compara una sola sección en 202699 y `COCORA_VOLCAR=<archivo>` escribe sus hojas de Rust para compararlas con las de Node.

Los objetos compartidos: en JS el índice de cada sector y el del mapa unido guardan el mismo objeto. El sector lo mueve al mundo sin cambiarlo de celda, y su `getSafePromenadeRespawn` lo sigue buscando en las celdas viejas. En Rust el índice del sector es el original y el unido guarda una copia; cada cambio posterior (el reloj, el levadizo, los apagados de los pasos 2 y 3, `treeId`) se hace en los dos. Una mutación que vuelve a indexar el colisionador en el sector cambia las consultas `respawn`.

Detalles de JS que el puerto copia: el monte del Sur consulta el índice cuando los destructibles del Norte todavía están encendidos (se apagan en el paso 3); los grupos de `MALECON_EXTRA_COLLIDERS.central` van en su orden de inserción; y el rumbo reflejado es `Number((−π/2 − h).toFixed(4))`, con los carros de la avenida (`|along| > 0,9`) dados la vuelta con otro `toFixed(4)`.

**Tiempo** (semilla 202699, Windows x64, mediana de 10 en `--release`, Node ya calentado):

| Qué | Rust nativo | Node |
| --- | --- | --- |
| Mapa unido (`generateMap(seed, 'malecon_rio')`) | 92 ms | 721 ms |

No entra lo que pasa en la partida (montar en las atracciones, subir el puente, el monte del cliente), que es de la fase 2.

### Fase 1e-1 · Movimiento a pie — 20-12-2026

Plan: [docs/superpowers/plans/2026-12-20-fase1e1-movimiento-a-pie.md](superpowers/plans/2026-12-20-fase1e1-movimiento-a-pie.md). Crate nuevo `rust/cocora-sim`, sobre `cocora-math` y `cocora-map`. `paso_jugador` porta `stepPlayer` para un jugador a pie: suelo, aire, salto, agacharse, cuerpo a tierra, plancha, deslizarse, nadar y salir trepando, saltar obstáculos, cobertura, caída libre y paracaídas, abatido, arma emplazada, curación y escudo. Con un vehículo se detiene con un mensaje; la rama de la Luna del Río (`state.ridingAttraction`) no está portada y el estado de Rust aún no tiene ese campo (las dos son de la 1e-2). No usa Rapier: solo el índice espacial y las alturas del mapa. `shared/` no cambia.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Estado, entrada y eventos de `createPlayerKinematicState` y `createStepEvents`, con las claves que JS crea a medio camino (`parachuteToggleCooldown`, `swimClimbT`, `diveStarted`…) como `Option`; constantes de movimiento horneadas de `shared/config.js` y vecinos | Huella del estado inicial igual | `estado.rs`, `config_datos.rs` (de `tools/rust/hornearSim.mjs`) |
| Trait `MapaFisico`: lo que el movimiento le pregunta al mapa, para el Valle, los escenarios y el Malecón (`MapaJugable`) | 1.291 respuestas iguales en los cuatro mapas | `mapa.rs` |
| `collision.js`, `vault.js` y `cover.js` | 24.600 consultas iguales (agua, cápsula, deslizar, saltar obstáculos, cobertura y 160 secuencias de 20 pasos de cobertura, fricción, descenso) | `colision.rs`, `salto.rs`, `cobertura.rs` |
| `stepPlayer` a pie | 40 corridas de 250 pasos por mapa, con entradas al azar (un 1 % con `yaw = NaN`, un arma que no existe, abatidos, escudo), desde el suelo, junto a un obstáculo, en el agua, en caída libre, sobre un colisionador y frente a algo propio del mapa (contenedores del Carguero, orilla del río del Malecón): los 40.000 pasos iguales | `jugador.rs`, `recorrido.rs` (copia de `tools/rust/recorridoSim.mjs`) |
| El recorrido como WASM desde Node | `sim_huella(mapId, seed)` da el mismo SHA que `recorridoSim` sobre el `shared/` vivo en `cocora` y `carguero` | `cocora-wasm`, `test/cocoraWasm.test.js` |

Vectores: `node tools/rust/vectoresSim.mjs` escribe `rust/cocora-sim/tests/data/sim_*.txt` (modos `estado`, `mapas`, `funciones` y `recorrido`, y mapas sueltos como argumento); con `--traza`, las hojas de cada paso van a `tests/data/trazas/` y la prueba dice la primera hoja distinta del primer paso distinto. Una clave nueva del estado o de los eventos hace fallar `vectoresSim.mjs` hasta que se agregue en `CAMPOS_ESTADO` o `CAMPOS_EVENTOS` (`tools/rust/huellaSim.mjs`) y en Rust.

Detalles de JS que el puerto copia: el nivel del agua es `map.waterLevel ?? WATER_LEVEL` casi siempre, pero `?? 0` al salir trepando del río; `diveStarted`, `diveLanded` y `climbedOutOfWater` se crean a medio camino y `resetStepEvents` no los borra; `Math.max(0, undefined − dt)` da NaN en las claves perezosas; y `findVaultableObstacle` apaga el colisionador de la ventana mientras busca dónde caer. Ningún mapa tiene hoy colisionadores `sill`, así que la rama de romper ventanas está portada pero sin vector.

**Tiempo** (10.000 pasos del recorrido, solo el paso, sin la huella; Windows x64, mediana de 10 en `--release`, Node ya calentado):

| Mapa | Rust nativo | Node |
| --- | --- | --- |
| Valle del Cocora (202699) | 20,3 ms | 44,9 ms |
| Gran Malecón (202699) | 26,4 ms | 133,9 ms |

### Fase 1e-2 · Vehículos y Luna del Río — 20-12-2026

Plan: [docs/superpowers/plans/2026-12-20-fase1e2-vehiculos-y-rueda.md](superpowers/plans/2026-12-20-fase1e2-vehiculos-y-rueda.md). Completa `stepPlayer` en `rust/cocora-sim`: la rama `VEHICLE` (el conductor mueve el vehículo y cada ocupante queda en su asiento), saltar por encima del capó de un carro parado y el pasajero de la Luna del Río. `shared/` no cambia.

| Qué | Prueba | Dónde |
| --- | --- | --- |
| `VEHICLE_TYPES` (los campos que lee la física), `SEATED_FEET_BELOW_SEAT` y `FERRIS_RIDE`, horneados | Huella del estado y los eventos nuevos de los 18 tipos igual | `vehiculo.rs`, `config_datos.rs` (de `hornearSim.mjs`) |
| `vehicleLocalToWorld`, `worldToVehicleLocal`, `seatWorldPos` y `pushBodyOut` (`bodyPush.js`) | 1.800 conversiones y asientos y 600 empujes iguales | `carroceria.rs` |
| `stepVehicle` y `stepHelicopter`, con `map.limitPosition` del Malecón | 18 corridas de 200 pasos por mapa, una por tipo, con y sin conductor, en reversa con rumbo ±π, desde el agua y, los que vuelan, desde una esquina cerca del techo: los 3.600 pasos iguales | `vehiculo.rs`, `helicoptero.rs` |
| `stepPlayer` en un vehículo, saltando carros (`findVaultableVehicle`) y en la rueda (`stepFerrisRider`) | 40 corridas de 250 pasos por mapa: al volante, al volante con un pasajero, a pie junto a 1–3 carros parados (quemados, destruidos o rodando cerca de 1,5 m/s) y en la rueda (en el Malecón, en las fases `in`, `enter` y `exit`): los 10.000 pasos (y 2.500 del pasajero) iguales | `jugador.rs`, `salto.rs`, `rueda.rs`, `recorrido_vehiculos.rs` (copia de `tools/rust/recorridoVehiculos.mjs`) |
| El recorrido como WASM desde Node | `sim_vehiculos_huella(mapId, seed)` da el mismo SHA que `recorridoVehiculos` sobre el `shared/` vivo en `cocora` y `malecon_rio` | `cocora-wasm`, `test/cocoraWasm.test.js` |

Vectores: `node tools/rust/vectoresSim.mjs vehiculos --traza` escribe `rust/cocora-sim/tests/data/sim_veh_<mapId>.txt` con una línea por corrida (el SHA de las de sus pasos, para que pesen 2 KB y no 450 KB) y, en `tests/data/trazas/`, las hojas de cada paso; la prueba dice la primera hoja distinta del primer paso distinto. Los eventos del jugador ganaron `vehicle`, así que cambiaron las huellas del recorrido a pie de la 1e-1, no su forma.

Detalles de JS que el puerto copia: `input === null` es un vehículo sin conductor (frena con `DRIVERLESS_BRAKE`) y una entrada sin `moveZ` es un conductor quieto (`COAST_DECEL`); un tipo de vehículo desconocido hace que `seatWorldPos` lance un `TypeError`, y Rust se detiene con un mensaje que lo nombra; sin `options.vehicle` el paso en un vehículo no hace nada; la rueda usa `corridorRotY || 0` (0 fuera del Malecón) y, fuera de la fase `in`, la velocidad que ya trae el estado; dentro de la cabina no se lee ni se resuelve la cobertura.

Quedan para el servidor (fase 2): poner en el mundo al pasajero de la rueda (`ferrisRiderWorld`), subir y bajar de los vehículos (`findExitPosition`) y colocar a los pasajeros fuera del paso.

**Tiempo** (10.000 pasos de conducción, solo `stepVehicle`; Windows x64, mediana de 10 en `--release`, Node ya calentado):

| Mapa | Rust nativo | Node |
| --- | --- | --- |
| Valle del Cocora (202699) | 22,3 ms | 40,8 ms |
| Gran Malecón (202699) | 98,9 ms | 198,3 ms |

### Fase 1f-1 · Predicción del cliente con el WASM — 22-12-2026

Plan: [docs/superpowers/plans/2026-12-21-fase1f1-prediccion-wasm.md](superpowers/plans/2026-12-21-fase1f1-prediccion-wasm.md). Con `?simwasm` el jugador local predice y re-simula con `paso_jugador` en vez de `stepPlayer`; con `?simwasm=sombra` predice con JS y corre el WASM sobre una copia de cada paso para compararlos. Sin el parámetro no cambia nada y el WASM no se descarga. `server/` no cambia.

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| Puente entre el objeto de JS y Rust: estado, entrada, eventos y vehículo aplanados en tipos, números (bits exactos) y textos | Ida y vuelta sin cambiar un bit; lo que no se puede representar hace que ese paso lo dé `stepPlayer` | `rust/cocora-sim/src/puente.rs` |
| `SimCliente`: guarda un mapa jugable, recibe los colisionadores que cambian, el reloj, el mando del levadizo y los tramos caídos de los puentes, y da un paso | Los colisionadores van en el mismo orden que `allColliders` en los cuatro mapas; la salida se lee sin copiar, sobre la memoria del WASM | `cocora-sim/src/cliente.rs`, `cocora-wasm/src/cliente.rs` |
| `wasmSim.js`: la misma firma y retorno que `stepPlayer`, sombra, cuentas y vuelta a JS si el WASM falla | `test/wasmSim.test.js`, que el CI corre tras compilar el WASM | `client/js/net/wasmSim.js` |
| Interruptor y reconciliación | `resimulateFromServer` gana la opción `paso`; `?debug` expone `__cocoro.simWasm()` (modo, cuentas, correcciones y `buildMs`) | `net/prediction.js`, `player/controller.js`, `main.js`, `shared/physics/reconcile.js` |

El estado del cliente no sale de `createPlayerKinematicState`: los campos que faltan y que JS lee igual ausentes que con su valor por defecto se aplanan con ese valor (`ABSENT_AS_DEFAULT` en `wasmSim.js`, con una prueba por campo).

**Costo de `syncMap`.** La primera medición no pasó la prueba de salida en el Malecón (−4,2 % de FPS): `syncMap` recorría los 47.082 colisionadores en cada cuadro (~1,1 ms por llamada, 1,27 por cuadro). Ahora compara solo los de las celdas a `SYNC_RADIUS` (48 m) del jugador, y los que mueve el reloj de atracciones no se reenvían, porque Rust los calcula igual: 0,061 ms por llamada en Chrome.

**Puentes rotos del Valle (arreglo de la revisión final).** `setBridgeSectionBroken` también pone `br.broken[k]`, que mira `evaluateBridgeHeight`, y eso no es un colisionador: el WASM seguía pisando el tablero entero (soltado sobre un tramo caído, y = 15,20 frente a 11,23 de `stepPlayer`). Ahora `syncMap` compara los tramos de `map.bridges` con su copia (son 8: se revisan todos, sin `SYNC_RADIUS`) y manda los cambios con `SimCliente::puente_roto`; el constructor los iguala antes del primer paso.

**Medición** (calidad baja, panel visible, recorrido de 60 s):

| Mapa | Modo | FPS | Correcciones | ms por paso | `buildMs` |
| --- | --- | --- | --- | --- | --- |
| Valle | sin interruptor (3 corridas) | 77 / 76,7 / 76,5 (mediana 76,7) | 9 / 35 / 11 | — | — |
| Valle | `?simwasm` (3 corridas) | 76,6 / 77 / 76,8 (mediana 76,8) | 5 / 8 / 10 | ~0,12 (con codificar) | 146 / 216 / 178 |
| Malecón, antes de acotar `syncMap` | A/B en la misma partida, 4 pares de 15 s | 54,2 encendido y 56,6 apagado (−4,2 %) | antes de acotar, en corridas sueltas de 60 s: 12 sin interruptor y 6 con `?simwasm` (63 y 54,3 FPS) | ~0,09 | 242–295 |
| Malecón, después | A/B, 4 pares de 15 s | encendido 73,2 / 75 / 75 / 75 (la primera ventana, de calentamiento); apagado 75 / 74,9 / 75 / 75 | — | — | 173 |

Las FPS del Valle y las del Malecón ya corregido van topadas por la frecuencia de la pantalla (~75–77 Hz): en un equipo lento sin ese tope podría verse una diferencia.

**Sombra:** 0 `mismatches` y 0 `failures` en el Valle (2 min corriendo, caminando, saltando, deslizando, cuerpo a tierra y nadando; 13.400 pasos) y en el Malecón (a pie, salto de capó, Tesla manejando, también a 36 m/s por 314 m, salto con `ir` y caminando dentro de una cabina de la Luna del Río). Solo hubo `fallbacks` al empezar, por `proneLockTimer` (el controlador del cliente no lo inicia).

Las filas del Valle de la tabla, la sombra de 2 min en el Valle y, en el Malecón, el salto de capó y la cabina se midieron antes de acotar `syncMap` a `SYNC_RADIUS` y no se repitieron; después solo se repitieron, en el Malecón, la sombra a pie (5.122 pasos), el salto con `ir` y el Tesla a 36 m/s por 314 m (1.000 pasos), todo con 0 `mismatches`, y la A/B de FPS; las correcciones no se volvieron a contar. La sombra que falta se revisa en la sesión de la LAN.

**Falta (equipo):** la sesión en la LAN ([PRUEBA_LAN_RUST.md](PRUEBA_LAN_RUST.md); criterios en «Cierre de la fase 1»). El `fallbacks` de `proneLockTimer` se arregló en el cierre.

### Fase 1f-2 · Decodificador de `cocora-proto` — 22-12-2026

Plan: [docs/superpowers/plans/2026-12-22-fase1-cierre.md](superpowers/plans/2026-12-22-fase1-cierre.md). `shared/` solo gana la opción `unpack` de `WorldTickDecoder`; de `server/` solo cambia `clientErrors.js` (la clase `medida`).

| Entregable | Resultado | Dónde |
| --- | --- | --- |
| `leer_tabla`: las cuatro tablas binarias del `world_tick` (jugadores, fauna, vehículos y drones). No guarda estado: bases, ids, textos y valores fuera de columna siguen en `WorldTickDecoder` | 531 vectores iguales; un mensaje cortado da `Err`, nunca `panic!` | `rust/cocora-proto`, `tools/rust/{hornearProto,huellaProto,vectoresProto}.mjs` |
| Uso en el cliente: `?protowasm` lee con Rust y `?protowasm=sombra` lee con los dos y compara. Si el WASM falla, esa tabla se lee en JS | En el navegador, 4.750 tablas en sombra con 0 diferencias y 0 `fallbacks` | `client/js/net/wasmProto.js` |

**No da FPS.** En Chrome, con 1.500 tablas reales: 1,46 µs por tabla en JS y 2,03 µs en WASM. Su valor es fijar el formato que la fase 2 tiene que emitir. Queda apagado.

### Cierre de la fase 1 · Grabaciones en Rust e informe de la LAN

**Grabaciones.** `npm run repetir:rust -- <archivo> [--nativo]` repite una partida grabada y da cada paso de las personas con `stepPlayer` y con el WASM; con `--nativo`, las mismas llamadas pasan además por Rust nativo (`rust/cocora-sim/src/{bitacora.rs,bin/repetir_bitacora.rs}`, que pide `cargo`). `server/` no se toca: un gancho de módulos cambia el `stepPlayer` que importa `playerActions.js`. Un paso que cayó a JS, un tick con error, una repetición sin pasos, un mapa distinto o una grabación cortada (`INCOMPLETA`) no aprueban. Sale con 0 si pasa; con 1 si no pasa, si el nativo no se pudo usar o si la grabación está cortada o dañada, y con 2 si el comando está mal, falta el archivo o el WASM falta o no carga. Los bots no pasan por `stepPlayer`: las grabaciones prueban el movimiento de las personas. Con `--nativo` pasan unos 5.750 bytes por paso por una tubería en los mapas grandes (15 minutos con 7 personas serían unos 2,2 GB, extrapolado); no ocupan disco.

**Informe de cada jugador.** Con `?simwasm` o `?protowasm`, el navegador manda una línea `MEDIDA` al registro del servidor (`client/js/net/wasmReport.js`). Cada línea es un tramo de una persona, no una partida: recargar a mitad da dos. Sale al acabar, al salir y al cerrar la pestaña, si se jugó 60 s o más, o antes si hubo fallas o diferencias. `distintos` y `protoDistintos` solo salen en modo `sombra`; `protoTablas` dice cuántas tablas se leyeron. Una pestaña que se cae no manda su línea: queda un `CIERRE DE GOLPE` cuando la persona vuelve a entrar (`client/js/core/errorLog.js`).

**Tabla de decisión.** Se llena después de la sesión ([PRUEBA_LAN_RUST.md](PRUEBA_LAN_RUST.md)). Predicción, Correcciones y FPS los calcula `npm run informes` (`tools/replay/readReports.mjs`), que no aprueba nada si el registro pasó de 5 MB o tiene una línea `MEDIDA` o `CIERRE DE GOLPE` que no se entiende. Los umbrales de correcciones y FPS son propuesta del plan; este documento solo pedía «sin correcciones extra» y «mantiene sus FPS».

| Criterio | Pasa si | Resultado |
| --- | --- | --- |
| Servidor repetible (fase 0) | Las 5 grabaciones: `firstDivergence` nulo | |
| Mapa y movimiento bit a bit | Las 5 con `--nativo`: `OK`, con WASM y nativo. Una `INCOMPLETA` (cortada o dañada) no pasa: se juega otra vez | |
| Predicción | Hay líneas y cada persona tiene al menos una en `wasm` y una en `sombra`. En cada línea de esos modos: `pasos` > 0, `fallbacks` ≤ 0,1 % de `pasos`, `fallas` 0 y, en sombra, `distintos` 0; si `proto` no es `js`, `protoTablas` > 0 y `protoFallbacks` 0, y con `proto` `sombra`, `protoDistintos` 0. Un campo que falta no pasa (una línea sin `pasos` es que el WASM no cargó). Ningún `CIERRE DE GOLPE` en la sesión, salvo los que no causó el juego, declarados con `--explicado`. Las líneas `modo: js` no cuentan | |
| Correcciones | Por persona, modo y mapa se suman `correcciones` y `minutos` (no se promedia `correccionesMin`); en cada mapa se resta la mediana entre personas de `sombra` a la de `wasm` (una diferencia negativa cuenta como 0), y el promedio de esas diferencias es ≤ 1. Si un mapa pasa de 1 aunque el promedio no, sale un `AVISO` y se anota. Se compara dentro de cada mapa porque cada tipo de partida tiene sus propias correcciones. Las líneas de quien tuvo un corte se apartan (solo de este criterio) y se dice cuáles fueron. Cuentan los cuatro mapas de la sesión y los demás que aparezcan: si a uno le falta un modo es «sin datos», y con menos de 2 personas o de 5 minutos sumados en un modo, «pocos datos»; ninguno pasa | |
| FPS en calidad baja | En un portátil, `fpsP5` de su última línea `modo: wasm` ≥ 95 % del de su última `modo: js`, las dos en calidad baja y en el mismo mapa (las dos con `?protowasm`, para que haya informe). La línea `wasm` debe haber corrido en Rust (cumplir las reglas de «Predicción»). Si falta una, no pasa | |
| Plazo | La fase 1 en 10 semanas o menos desde el 19-12-2026 | |

**Probado antes de la sesión (22-12-2026):** dos grabaciones de un servidor real con 7 clientes automáticos (no personas), 46.304 y 32.805 pasos en 5 mapas, con 10 reconexiones, pasajero, carrusel y malla de bots: 0 diferencias en WASM y en nativo. Repetirlas tardó 53 s y 22 s y usó unos 960 MB de memoria. **Sin probar:** personas de verdad, una sola partida de 15 minutos y el navegador con 7 personas.

### Fase 2a · Unión con `main`, grabaciones con más estado y riesgos — 24-12-2026

Plan: [docs/superpowers/plans/2026-12-24-fase2a-union-y-riesgos.md](superpowers/plans/2026-12-24-fase2a-union-y-riesgos.md). La fase 2 empezó sin la sesión en la LAN, por decisión del usuario; la tabla de «Cierre de la fase 1» sigue pendiente. Se dividió así:

| Fase | Qué se hace | Termina cuando |
| --- | --- | --- |
| 2a | Unir `main`, grabar más estado, probar Socket.IO y Recast | Hecha: los dos riesgos tienen respuesta medida |
| 2b | `cocora-rules` y reglas de combate sin sala, con los rayos contra el mapa | Hecha: vectores iguales bit a bit |
| 2c | La sala sin red, con Resurgimiento | Hecha: las partidas sin bots de pueblo y de carguero se repiten en Rust sin diferencias |
| 2d | Bots a pie y su navegación ([plan](superpowers/plans/2026-12-24-fase2d-bots-a-pie.md)) | Hecha: las grabaciones con bots dan el mismo resumen y los mismos avisos en cada tick |
| 2e | `cocora-server`: Socket.IO, sala de espera, validación, codificador del `world_tick` ([plan](superpowers/plans/2026-12-24-fase2e-servidor-con-red.md)) | Hecha: el cliente de hoy juega Resurgimiento contra Rust sin cambios |
| 2f | Las 5 grabaciones, carga y sesión en la LAN ([plan](superpowers/plans/2026-12-24-fase2f-carga-y-sesion.md)) | Código hecho; falta la sesión y la tabla de salida de la fase 2 |

Los bots a pie pasan de la fase 3 a la 2: Resurgimiento rellena con ellos los huecos, así que sin ellos no se repiten sus grabaciones.

**Grabaciones (versión 2).** El resumen de cada tick cubre además munición, puertas, vidrios, contenedores, balas, proyectiles, zonas y marcador, con los bits exactos de cada número (`server/recording/stateDigest.js`). Con 30 jugadores tarda 0,31–0,35 ms de mediana y 0,81 ms en el p99. Las grabaciones de la versión 1 ya no se aceptan (código 2). `npm run repetir -- <archivo> --traza <tick>` escribe el estado completo de un tick, para buscar qué cambió.

**Riesgo 1, Socket.IO en Rust: pasa.** El cliente que descarga el navegador (`socket.io/client-dist`) habla con `rust/cocora-server` sin tocar `client/`, por WebSocket y por sondeo: conectar, eventos en los dos sentidos, respuestas, binarios, orden, reconexión y un cliente que deja de leer 10 s (`test/rustSocket.test.js`). El crate es solo la prueba: escucha en `127.0.0.1` y no tiene juego. Lo que hay que respetar en la 2e, con `socketioxide` 0.19.2:

- **La conexión se cierra si la cola de envío está llena cuando toca el latido.** En Node, no. Por eso la cola es grande (4.096) y los `world_tick` se frenan antes: `red.rs` mira si la conexión TCP acepta datos (`Compuerta`), salta ticks y al volver manda un fotograma clave. Una conexión por sondeo no tiene ese freno; la corta el latido a los 30 s.
- **Un manejador `async` desordena los mensajes,** porque la librería abre una tarea por mensaje. El trabajo se hace en el cierre, sin `async`, y se devuelve `std::future::ready(())`.
- **`serde_json` necesita `float_roundtrip`.** Sin ella lee algunos decimales con el último bit cambiado, y las entradas dejarían de ser iguales a las de Node.
- El CORS que Node abre a cualquier origen queda cerrado a propósito («Fase 2f»); solo lo necesita el sondeo desde otra página.

**Riesgo 2, Recast en Rust: pasa, con Recast nativo.** `rust/cocora-recast-paridad` compila el mismo C++ que trae `@recast-navigation/wasm` 0.44.0 y da lo mismo bit a bit: la malla exportada entera, 500 rutas y 2.000 pasos de 14 bots, en los cuatro mapas jugables (siete escenas). Desde la 2d ese C++ vive en `rust/cocora-bots`, que lo usa en la partida, y el crate de paridad solo lo compara. En el barco y en el Valle hay bots que cambian de piso. No hizo falta probar el WASM con `wasmtime`.

| Mapa | Malla en Node | Malla en Rust | Multitud por tick en Node | En Rust |
| --- | --- | --- | --- | --- |
| Carguero | 0,23 s | 0,20 s | 0,033 ms | 0,030 ms |
| Pueblo atómico | 1,2 s | 1,0 s | 0,025 ms | 0,021 ms |
| Valle | 3,5 s | 2,6 s | 0,043 ms | 0,034 ms |
| Malecón | 4,2 s | 3,2 s | 0,040 ms | 0,034 ms |

- **El orden de los empates importa.** El `qsort` de cada sistema los ordena distinto y cambia la malla: el crate usa el de musl, que es el que lleva el WASM. También usa el seno, el coseno y el `atan2` de musl (crate `libm`); en Windows dan igual con los del sistema, pero no hay garantía en otros.
- **Por eso no sirve `recastnavigation-sys`:** trae otro commit de Recast y usa las funciones del sistema.
- **Sin comprobar:** Linux. Lo dirá el CI, que corre la escena pequeña.

**Decisión para la 2d:** Recast nativo, y las grabaciones con bots deben dar el mismo resumen en cada tick (no el margen del 5 %).

```bash
node tools/rust/escenaRecast.mjs carguero      # también pueblo_atomico, cocora y malecon_rio
cargo run --release --manifest-path rust/Cargo.toml -p cocora-recast-paridad -- rust/cocora-recast-paridad/escenas/carguero.bin.gz
```

### Fase 2b · Reglas de combate sin sala — 24-12-2026

Plan: [docs/superpowers/plans/2026-12-24-fase2b-reglas-de-combate.md](superpowers/plans/2026-12-24-fase2b-reglas-de-combate.md). Las reglas de `shared/` que va a usar la sala de la 2c ya están en Rust y dan lo mismo bit a bit que Node. El juego no cambia: nadie las llama todavía.

| Crate | Qué lleva |
| --- | --- |
| `cocora-rayos` | `MundoRayos`: el mundo de Rapier de un mapa armado en Rust (terreno, cajas y cilindros), con puertas, vidrios y contenedores que cambian. `Campo` junta el mapa y su mundo. Solo nativo |
| `cocora-rules` | Datos de armas, explosivos y botín (horneados), disparo, balas en vuelo, impactos, chaleco y escudo, granadas, cohetes, explosivos colocados, inventario, cajas, recarga, Equipos, Resurgimiento y revivir. Sin Rapier: pide los rayos por los traits `Rayos` y `MapaConRayos`, y compila a WASM |

| Qué se comparó con Node | Casos |
| --- | --- |
| Rayos y visión en Pueblo atómico y Carguero, también con puertas abiertas, vidrios rotos y contenedores caídos | 18.031 líneas |
| Disparo; impactos, chaleco y escudo | 5.197; 8.360 |
| Balas: el pool completo, con perforaciones y el pool lleno | 4.606 |
| Granadas seguidas paso a paso hasta 6 s en los dos mapas | 440 lanzamientos |
| Cohetes, mecha y explosivos colocados | 2.927 |
| Inventario y cajas: 2.000 secuencias de 12 acciones; recargas, miras y variantes | 2.882 |
| Configuraciones válidas y rotas, tormentas completas a 20 Hz, bandos, reapariciones y revivir | 5.040 |

En cada módulo se cambió una cifra a propósito, y la prueba la detectó.

**Lo que hay que saber para la 2c:**

- **Una sola semilla para los rayos.** Los colisionadores de los dos escenarios son los mismos en las cinco semillas de siempre.
- **`['2v2']` en la configuración.** `Object.hasOwn` vuelve texto lo que recibe, así que JS acepta `['2v2']` como tamaño y deja el arreglo en la configuración. Rust deja `'2v2'`. El juego hace lo mismo con los dos.
- **La variante de un arma en la caja** puede ser `null` o faltar en JS; en Rust las dos son `None`. Al escribir el mensaje hay que decidir cuál va.
- **`serde_json` sin `float_roundtrip`** basta en `cocora-rules`: ahí solo llegan configuraciones, con números cortos. La sala la necesita desde la 2c, para las entradas de las grabaciones.
- **El seno y el coseno de `server/`.** `Math.sin` y `Math.cos` de Node 24 difieren de `dsin` y `dcos` en el último bit en cerca de 1 de cada 100 valores (17.551 y 18.964 de 2.000.000). `shared/` ya usa los de `detMath.js`; `server/` todavía no, y sin eso una grabación no se puede repetir en Rust. Es la primera tarea de la 2c.

No entra: lo que solo usa el cliente, Carrera de armas, los drones, el paquete aéreo y las edificaciones de malla del Valle y el Malecón (fase 3), ni la limpieza de lo demás que llega por red (2e).

```bash
node tools/rust/hornearReglas.mjs              # datos de cocora-rules (--comprobar)
node tools/rust/vectoresReglas.mjs --traza     # o un modo: rayos, disparo, impacto, balas, lanzables, inventario, modos
cargo test --manifest-path rust/Cargo.toml -p cocora-rules -p cocora-rayos
```

### Fase 2c · La sala sin red, con Resurgimiento — 24-12-2026

Plan: [docs/superpowers/plans/2026-12-24-fase2c-sala-sin-red.md](superpowers/plans/2026-12-24-fase2c-sala-sin-red.md). `rust/cocora-sala` juega partidas de Resurgimiento sin bots ni red. Recibe las entradas de una grabación de Node y llega al mismo estado en cada tick, con los mismos avisos a los clientes. El juego sigue corriendo en Node.

| Guion, en Pueblo atómico y Carguero | Qué cubre | Ticks por mapa |
| --- | --- | --- |
| `quietos` | Entrar, elegir bando, empezar con tres configuraciones de armas | 120 |
| `paseo` | Posturas, saltos, trepar, caídas, empujones, gestos y red mala | 1.200 |
| `saqueo` | Regalos, botín, soltar, puertas, vidrios, curas | 3.200 |
| `duelo` y `escopetazo` | Las 17 armas de bala y el machete, zonas del cuerpo, chaleco, escudo, muertes, cajas y reapariciones | 3.600 |
| `estallidos` | Todos los lanzables, cohetes, Javelin, Claymore, C4 y pilas de contenedores que caen | 2.400 |
| `completa` | 5 minutos hasta el final, vuelta a la sala, otra partida en el otro mapa, gente que entra, sale, se cae y vuelve | 7.600 |
| `azar` | Cuatro personas con mensajes de todo tipo, válidos y a destiempo, en 10 semillas | 12.000 |

Además, `despedida` (solo en el Carguero): la bala de quien ya se fue sigue y pega.

**Lo que tarda un tick** con cuatro o cinco personas y sin bots, en la partida `completa` (7.600 ticks, promedio). Los dos números cuentan las entradas y el tick, y no cuentan armar el `world_tick` ni el `self_state`, que Rust todavía no hace.

| Mapa | Node | Rust |
| --- | --- | --- |
| Pueblo atómico | 0,09 ms | 0,03 ms |
| Carguero | 0,13 ms | 0,045 ms |

**Cambios en Node.** Solo dos: `server/` usa el seno, el coseno, `atan2` y `asin` de `shared/detMath.js` (ESLint lo exige en `server/gameRoom.js`, `server/room/` y `server/nav/`), y las grabaciones pasan a la versión 3, que también cuenta las peticiones de azar.

**Lo que hay que saber para la 2d y la 2e:**

- **Qué no se comparaba:** `world_tick`, `self_state`, `lobby_state` y `game_started`. Desde la 2e se comparan todos.
- **El resumen de cada tick no trae las coordenadas del botín.** Las comprueban los avisos.
- **Lo que esta sala no juega la detiene:** otro modo u otro mapa hacen que `repetir` salga con código 2 y diga qué fue. Los mensajes de vehículos, drones, atracciones, práctica y revivir se aceptan sin efecto, igual que en Node.
- **Ticks atrasados.** Cuando el servidor corre varios ticks seguidos para ponerse al día, `syncPrimaries` (qué arma va en la tecla 3 y cuál en la 4) solo corre en el último. Resuelto en la 2e: la versión 4 de las grabaciones dice qué ticks mandaron instantánea.
- **Portado sin una partida que lo pruebe:** nadar y ahogarse (ninguno de los dos mapas tiene agua donde se pueda nadar) y cambiar de arma por ranura al recoger (Resurgimiento no tiene el modo de armas del mapa). El sensor de la Claymore entre dos ticks solo lo prueban los vectores de la 2b.

**Hallazgos en Node, portados igual y sin corregir:**

- `containers_destroyed` manda a todos el contenido de los regalos sin abrir que estaban sobre la pila. Un cliente modificado podría leerlo.
- Pedir una recarga, o disparar con el cargador vacío, justo en el tick en que termina la anterior la empieza de nuevo.

```bash
cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml
node --test test/salaRust.test.js test/salaRustPartidas.test.js     # se saltan sin el binario
rust/target/release/repetir <archivo.cocorarec.gz> --traza <tick>   # una grabación; --avisos <archivo> escribe los avisos
```

### Fase 2d · Bots a pie — 24-12-2026

Plan: [docs/superpowers/plans/2026-12-24-fase2d-bots-a-pie.md](superpowers/plans/2026-12-24-fase2d-bots-a-pie.md). La sala de Rust rellena los bandos con bots y repite esas partidas con el mismo estado y los mismos avisos en cada tick, sin margen. El juego sigue corriendo en Node.

| Guion, en Pueblo atómico y Carguero | Qué cubre | Ticks por mapa |
| --- | --- | --- |
| `botsSinMalla` | Los bots andan con su esquiva local, rodean, saltan y recogen, con un arma y con todas | 3.200 |
| `botsConMalla` | La malla llega a mitad de la partida; rutas, multitud, pisos y personas que estorban, en 3 semillas | 7.200 |
| `botsEnPelea` | Ven, disparan, se cubren, se curan y usan el escudo, en las 3 dificultades | 7.200 |
| `botsConExplosivos` | Granadas, cohetes, explosivos colocados, aturdimiento y contenedores que caen junto a un bot | 6.600 |
| `botsSinRival` | Un bot sin nadie a quien buscar mientras el otro bando reaparece | 1.600 |
| Bots que desisten | Dejan 25 s lo que no alcanzan y no encuentran dónde cubrirse; solo en el Carguero | 2.900 |
| Una sola arma | Los 17 modos de arma, repartidos entre los dos mapas | 700 por arma |
| `completa` con relleno | 5 minutos hasta el final y otra partida en el otro mapa, con otra malla | 7.600 |
| `azar` con relleno | Mensajes de todo tipo con bots en la partida, en 10 semillas | 12.000 |

**Cómo está hecho:**

- **`rust/cocora-bots`:** la geometría, la malla, las rutas (`Navegacion`) y la multitud (`MultitudBots`), con el C++ de Recast.
- **La IA** va en `cocora-sala` (`bots.rs`, `bots_ver.rs`, `bots_tacticas.rs`).
- **La malla no se graba.** La grabación dice en qué tick estuvo lista y `repetir` la construye y la entrega en ese mismo tick.

Milisegundos por tick, la partida completa con el bando relleno de bots en difícil, sin contar en Node lo que arma la red:

| Mapa | Node | Rust |
| --- | --- | --- |
| Pueblo atómico | 0,24 ms | 0,06 ms |
| Carguero | 0,31 ms | 0,10 ms |

Construir la malla tarda casi lo mismo, porque es el mismo Recast: 1,2 s contra 0,96 s en el Pueblo y 0,19 s en los dos para el Carguero.

**Lo que hay que saber:**

- **`--traza` muestra la memoria de cada bot y su agente,** en los dos lados. No entra en el resumen de cada tick: un bot que decide mal puede tardar segundos en notarse en su posición.
- **Un error dentro de la IA de un bot detiene `repetir`.** En Node el servidor lo registra y sigue. Ninguna partida de prueba trajo uno.
- **Los bots no suben a las pilas de contenedores,** así que el contenedor que cae se probó con un bot al lado, no encima.
- **La M2 y el Javelin** solo llegan a un bot si una persona los suelta junto a uno que lleva la pistola.
- **Probado solo con pruebas directas en Rust** (`bots.rs` y `bots_ver.rs`), porque ninguna partida llega ahí: soltar el lanzacohetes sin cohetes, no tirarle una Claymore a nadie, ir por lanzables o armas pesadas del suelo sin enemigos a la vista y no tirarse al vacío guiado por la multitud.
- **Portado sin prueba que lo cubra,** porque en estos mapas y en este modo no puede pasar: esconderse en arbustos (no hay) y volver a la zona (en Resurgimiento no se cierra).
- **No entran** los bots en vehículos, en el avión, en el agua ni en el Malecón: fase 3.

```bash
cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml
node --test test/salaRustBots.test.js test/salaRustBotsPartidas.test.js
node tools/rust/vectoresNav.mjs --traza && cargo test -p cocora-bots --manifest-path rust/Cargo.toml
```

### Fase 2e · El servidor con red — 24-12-2026

Plan: [docs/superpowers/plans/2026-12-24-fase2e-servidor-con-red.md](superpowers/plans/2026-12-24-fase2e-servidor-con-red.md). `cocora-server` abre el juego en el navegador y el cliente de hoy juega Resurgimiento contra él, sin cambios, en Pueblo atómico y Carguero, con bots. `npm start` sigue siendo Node, y es el que se usa para jugar con gente.

```powershell
cargo build --release -p cocora-server --manifest-path rust/Cargo.toml
rust\target\release\cocora-server.exe
```

Abre en http://localhost:3001. Por defecto solo entra este equipo; `HOST=0.0.0.0` lo abre a la red. También lee `PORT`, `MAX_PLAYERS`, `PUBLIC_URL`, `LOG_CONNECTIONS`, `ERROR_LOG_DIR`, `COCORA_GRABAR` y `COCORA_GRABAR_DIR`, como Node.

**Cómo está hecho:**

| Archivo de `rust/cocora-server/src/` | Qué porta |
| --- | --- |
| `red.rs` | Socket.IO: registra los manejadores y convierte cada mensaje en una `Orden` |
| `conexiones.rs`, `fichas.rs` | `server/connections.js`: entrar, volver tras un corte, sala llena, expulsar |
| `limpieza.rs` | `server/validation.js`: qué se acepta de cada mensaje y cada cuánto |
| `ritmo.rs` | `server/room/tickScheduler.js` y el hilo dueño de la sala: atiende las órdenes en su orden y corre los ticks a su hora |
| `mallas.rs` | Construye la malla de los bots en otro hilo |
| `envio.rs` | Reparte los avisos de la sala |
| `archivos.rs`, `web.rs` | Los archivos del juego, `/health`, `/api/next-seed` y `/api/client-error` |

El `world_tick` se arma en `cocora-sala` (`codificador.rs`) y sus tablas en `cocora-proto` (`escribir.rs`).

**Cómo se probó:**

- **La sala:** las partidas de guion de la 2c y la 2d comparan ahora todos los avisos, también los cuatro que faltaban.
- **La red:** cuatro clientes automáticos juegan un minuto con bots en cada mapa, uno pierde la conexión y vuelve, y el servidor graba. Node repite esa grabación sin una sola diferencia (`rustServidorPartidas`).
- **Los mensajes:** 6.447 cargas válidas, raras y tramposas pasan o se descartan igual que en Node, y 5.000 llamadas al límite de frecuencia responden lo mismo.
- **El navegador:** partidas en los dos mapas, con muertes, reapariciones, recarga de la página y final con clasificación, sin errores en la consola. En el Carguero hubo 17 correcciones por cada mil pasos con Rust y 18 con Node.
- **Dos navegadores a la vez** (`test/e2e/lanMultiplayer.spec.js`, 30 s): pasa contra los dos servidores.

**Lo que cuesta,** con cuatro clientes automáticos y cuatro bots durante 40 s (`tools/rust/medirServidor.mjs`), contando armar y mandar las instantáneas:

| | Node, Pueblo | Rust, Pueblo | Node, Carguero | Rust, Carguero |
| --- | --- | --- | --- | --- |
| Tick, mediana | 1,16 ms | 0,31 ms | 1,38 ms | 0,43 ms |
| Tick, p95 | 1,66 ms | 0,41 ms | 2,13 ms | 0,59 ms |
| Tick más largo | 9,5 ms | 0,7 ms | 12,3 ms | 1,0 ms |
| Retraso del tick, p95 | 12,9 ms | 0,5 ms | 13,1 ms | 0,5 ms |
| Memoria jugando | 249 MB | 14 MB | 404 MB | 18 MB |
| Bajada por cliente | 13,1 KB/s | 13,7 KB/s | 13,6 KB/s | 14,5 KB/s |

La bajada cambia con lo que pasa en cada partida: los mensajes ocupan exactamente lo mismo que los de JavaScript. Node carga además los mapas grandes al arrancar, y por eso parte de su memoria no es comparable.

**Lo que hay que saber:**

- **Solo Resurgimiento.** El menú muestra los demás modos, pero al pedirlos la partida no empieza y el chat de la sala dice por qué.
- **Los manejadores de `socketioxide` se registran en el middleware.** Si se registran al aceptar la conexión, un mensaje que llega enseguida se pierde sin aviso.
- **Cerrar una conexión bota lo que está en cola.** Por eso primero se manda el cierre (`disconnect`) y la conexión se corta 2 s después.
- **El mapa se arma en el hilo de la sala.** En estos dos mapas ningún tick se atrasa más de 50 ms al empezar, con el equipo libre. Con el Valle o el Malecón, en la fase 3, habrá que sacarlo de ahí.
- **Las grabaciones pasan a la versión 4.** Las anteriores no se aceptan.
- **Aún no están** el panel `/admin`, las direcciones con versión ni la compresión: la primera carga por la red pesa más que con Node.
- **Hallazgo en Node, portado igual y sin corregir:** `player_interact_attraction` y `set_time_of_day` no tienen límite de frecuencia.
- **Sin comprobar:** Linux, hasta que corra el CI, y personas de verdad.

### Fase 2f · Carga y sesión en la LAN — 24-12-2026

Plan: [docs/superpowers/plans/2026-12-24-fase2f-carga-y-sesion.md](superpowers/plans/2026-12-24-fase2f-carga-y-sesion.md). El código está hecho; falta la sesión con personas ([PRUEBA_LAN_RUST.md](PRUEBA_LAN_RUST.md)), que cierra a la vez las fases 1 y 2: dos partidas de Battle Royale en Node y tres de Resurgimiento en Rust.

**Lo que se agregó a `cocora-server`:**

- **El registro en `logs/`** (`registro.rs`, puerto de `server/clientErrors.js`), en el mismo archivo y con el mismo formato que Node: `npm run informes` lee los dos. Un error de la sala también queda ahí, como `SERVIDOR`, y la partida sigue. La carpeta se cambia con `ERROR_LOG_DIR`.
- **Las direcciones para entrar desde otro equipo** (`red_local.rs`), con los adaptadores de verdad antes que los virtuales.
- **Al cerrar, una línea `[ticks]`** con el tick más largo, el más atrasado y las pausas.

**Sala llena y red mala** (`tools/rust/medirServidor.mjs`, 30 s por caso, 40 s con red mala). Caben 24 personas y juegan todas, 12 contra 12:

| | Node, Pueblo | Rust, Pueblo | Node, Carguero | Rust, Carguero |
| --- | --- | --- | --- | --- |
| 24 personas: tick, mediana y p95 | 2,71 y 3,60 ms | 1,41 y 1,90 ms | 3,42 y 4,84 ms | 1,80 y 2,28 ms |
| 24 personas: tick más largo | 7,8 ms | 4,2 ms | 10,7 ms | 3,7 ms |
| 24 personas: tick más atrasado | 47 ms | 1,1 ms | 67 ms | 1,0 ms |
| 8 personas: tick, mediana y p95 | 1,33 y 1,83 ms | 0,65 y 0,90 ms | 1,72 y 2,47 ms | 0,86 y 1,13 ms |
| 4 personas y 4 bots en difícil: tick, mediana y p95 | 1,36 y 1,98 ms | 0,67 y 0,94 ms | 1,74 y 2,49 ms | 0,90 y 1,12 ms |
| Memoria con 24 personas | 418 MB | 22 MB | 418 MB | 25 MB |
| 24 personas, la mitad con red mala: tick más atrasado | 117 ms | 1,1 ms | 109 ms | 1,0 ms |

La red mala (`tools/rust/redMala.mjs`) es un intermediario que atrasa 80 ± 40 ms, se detiene 300 ms cada 5 s y una vez 10 s. En los dos servidores, quienes tienen buena red reciben todos sus ticks y nadie se desconecta; quien estuvo detenido vuelve con un fotograma clave. No imita la pérdida de paquetes: sobre TCP se nota como pausas. Node repite las grabaciones de Rust sin diferencias.

**Una hora seguida** (`tools/rust/cargaServidor.mjs`): 12 partidas de 5 minutos alternando mapa, con ocho personas automáticas; 84 veces se le cayó la red a alguien y volvió, y 96 veces alguien se fue y entró de nuevo.

- La memoria pasó de 26,5 MB tras la segunda partida a 28,7 MB tras la última.
- El tick más largo fue de 8,0 ms, y de 1,8 ms en las seis últimas partidas, ya con el equipo quieto. En las primeras corrían a la vez las demás pruebas, y un tick llegó a salir 77 ms tarde; en las seis últimas, 6 ms.
- Nadie se desconectó sin motivo, `/health` respondió en 11 ms o menos y no quedó gente de partidas viejas.
- La grabación (73.863 ticks, 25 MB) se repite sin diferencias en Node, en 40 s, y en la sala de Rust.
- Cerrar con `Ctrl+C` a mitad de una partida tarda 0,01 s y deja la grabación completa.

**Ensayo de la guía:** una partida completa de 5 minutos en el Carguero con dos navegadores (uno por enlace, `?simwasm&protowasm` y `sombra`) y cinco jugadores automáticos. Ningún paso falló ni difirió, no hubo errores en la consola y los dos informes llegaron al registro (34 y 39 correcciones). Su grabación, de 113.875 pasos, da lo mismo en Node, en el WASM y en Rust nativo.

**Tabla de salida de la fase 2.** Se llena después de la sesión, sin nombres. El documento solo pedía «Pueblo y Carguero reproducidos sin diferencias»; los demás umbrales son propuesta del plan.

| Criterio | Pasa si | De dónde sale | Resultado |
| --- | --- | --- | --- |
| Grabaciones de Rust | Las 3 dan `OK` con `npm run repetir:rust -- <archivo> --nativo`, que las repite en Node | `recordings/` | |
| Ping | En cada mapa de Rust, la mediana del p50 ≤ la de Node + 5 ms y la del p99 ≤ la de Node + 20 ms | `Por mapa`, en `npm run informes` | |
| Correcciones | En el Pueblo, Rust ≤ Node + 1 por minuto. Pide la partida 6; sin ella se anota el valor y no decide | `Por mapa` | |
| Cortes y cierres | Ninguno que haya causado el servidor; ninguna línea `SERVIDOR` en el registro | Consola y `logs/` | |
| Ticks | En las 3 partidas, el más largo < 50 ms y `pausas: 0` | Línea `[ticks]` al cerrar | |

**Lo que hay que saber:**

- **El sondeo desde otra página (CORS) queda cerrado a propósito.** El cliente siempre se conecta al servidor que le dio la página.
- **Con pocas personas la red mala no llega a frenar nada:** el sistema guarda los 10 s de datos. El freno por cliente (`Compuerta`) solo se ve con la sala llena o en `test/rustSocket.test.js`.
- **La prueba que abre el servidor a la red** no corre sola en Windows, para que no pregunte por el firewall: `COCORA_PROBAR_RED=1`.

### Fase 3a · Battle Royale en Pueblo atómico y Carguero — 24-12-2026

Plan y reparto de la fase 3: [docs/superpowers/plans/2026-12-24-fase3a-battle-royale-en-escenarios.md](superpowers/plans/2026-12-24-fase3a-battle-royale-en-escenarios.md). El servidor de Rust juega Battle Royale completo en los dos escenarios: zona que se cierra, último en pie, espectadores, drones y bots. Las partidas de prueba se repiten con el mismo estado y los mismos avisos que Node en cada tick. `npm start` sigue en Node, y la sesión con personas de las fases 1 y 2 sigue pendiente.

La fase 3 va en siete partes: **3a**, esta; **3b**, el Valle a pie y sin bots; **3c**, vehículos; **3d**, bots en el Valle; **3e**, el Gran Malecón; **3f**, Equipos, Carrera de armas y Práctica; **3g**, administración, carga con 30 personas y sesión en la LAN.

| Guion, en Pueblo atómico y Carguero | Qué cubre | Ticks por mapa |
| --- | --- | --- |
| `royaleQuieto` | Empezar en tierra, con cuatro personas y con una sola | 200 |
| `zona` | Las cuatro fases, el daño por fuera, el cierre total y los dos últimos a la vez | 4.700 |
| `ultimoEnPie` | Bajas con su caja, un abandono, una desconexión y alguien que entra a mirar | 1.200 |
| `drones` | El Halcón de cada baja, sus tres armas y las formas de perderlo | 3.000 |
| `royaleConBots` | Dos personas y ocho bots, en las 3 dificultades | 7.200 |
| `royaleSinPersonas` | Caen las personas, gana un bot y la sala vuelve sola | 700 |
| `intercalada` | Resurgimiento, Battle Royale y Resurgimiento seguidos, en mapas distintos | 2.400 |
| `azar` | Mensajes de todo tipo, válidos y a destiempo, en 10 semillas | 12.000 |

**Cómo está hecho:**

- **En `cocora-sala`:** `royale.rs` (empezar, bajas y final), `tormenta.rs` y `drones.rs`. Con `partida` en `None` la sala juega Battle Royale, como `teamMatch` en Node. El vuelo de los drones está en `cocora-rules` (`dron.rs`).
- **Grabaciones versión 5.** El resumen de cada tick mira también vehículos, fauna, drones, avión, paquetes, casas y puentes, para toda la fase 3. Las de la versión 4 ya no se pueden repetir. Con 30 personas en el Valle, el p99 del resumen es de 0,69 ms.
- **`cocora-server` ofrece Resurgimiento y Battle Royale en un escenario.** Lo demás lo rechaza con un aviso en el chat, y la sala sigue abierta.

**Carga** (`tools/rust/medirServidor.mjs --modo royale`, 24 personas y 8 bots en fácil, 25 s por caso):

| | Node, Pueblo | Rust, Pueblo | Node, Carguero | Rust, Carguero |
| --- | --- | --- | --- | --- |
| Tick, mediana y p95 | 1,90 y 2,91 ms | 0,99 y 1,22 ms | 2,25 y 3,78 ms | 1,22 y 1,60 ms |
| Tick más largo | 13,6 ms | 2,9 ms | 17,5 ms | 2,9 ms |
| Memoria | 407 MB | 21 MB | 413 MB | 25 MB |

**En el navegador** (`?simwasm&protowasm`): partidas en los dos mapas, con bajas, el Halcón, la muerte por la zona, la repetición, la vista de espectador y la pantalla final, y un Resurgimiento en la misma sala. Ningún paso falló ni cayó a JavaScript. Node repitió la grabación de toda la sesión (10.211 ticks) sin diferencias.

**Lo que hay que saber:**

- **Cada baja de una persona regala un Halcón,** porque `DRONE_KILL_BONUS_TEST` está en `true` (`shared/drones.js`), con el aviso «modo TEST». Se portó como está.
- **Se comparó una sola vez, con un enganche temporal que ya no está:** el Atlas, las balas contra un dron y el Javelin contra un dron. En los escenarios no aparece el Atlas y el techo invisible queda por debajo del Halcón, así que ninguna partida llega ahí. **Sin probar:** recoger un dron del suelo. Los dos puntos quedaron cubiertos en la 3b.
- **Error de Node, portado igual:** después de un Resurgimiento con «Arsenal completo», `fullArsenal` sigue encendido en la partida siguiente.
- **Con una sola persona, la partida acaba al morir ella,** aunque queden bots. Para ver la vista de espectador hacen falta dos.

```bash
cargo build --release -p cocora-sala -p cocora-server --manifest-path rust/Cargo.toml
node --test test/salaRustRoyale.test.js test/salaRustRoyalePartidas.test.js
```

### Fase 3b · Battle Royale en el Valle del Cocora, a pie — 24-12-2026

Plan: [docs/superpowers/plans/2026-12-24-fase3b-valle-a-pie.md](superpowers/plans/2026-12-24-fase3b-valle-a-pie.md). La sala de Rust juega un Battle Royale completo en el Valle, entre personas y a pie: avión, paracaídas, botín, casas y puentes que se rompen, animales, paquetes aéreos y vehículos parados. Cada tick da el mismo estado y los mismos avisos que Node. `npm start` sigue en Node, y la sesión con personas de las fases 1 y 2 sigue pendiente.

**Cambios al reparto de la 3a:** el servidor de Rust ofrece el Valle al terminar la 3d, con vehículos y bots, y armar el mapa en otro hilo también pasa a la 3d. Hasta entonces, el Valle se prueba repitiendo grabaciones; quien lo pida en el servidor recibe el aviso de siempre en el chat. Los vehículos sin conductor entraron aquí; subirse a ellos es la 3c.

| Guion | Qué cubre | Ticks |
| --- | --- | --- |
| `salto` | El avión, la rampa, abrir el paracaídas, no saltar y desconectarse dentro | 1.650 |
| Reparto | El botín, los regalos y los animales con que empiezan 5 mapas distintos | 300 |
| `botinValle` | Los regalos del árbol, un segundo Atlas que no cabe, y los dos drones derribados por balas, un Javelin y un choque | 1.300 |
| `rio` | Nadar, ahogarse, apagar el fuego, una Claymore que no se planta en el agua y caer al río en paracaídas | 1.500 |
| `demolicion` | Tres casas y los dos puentes que se rompen, y quien entra a mitad recibe el daño | 3.000 |
| `faunaQuieta` y `fauna` | Los animales solos, los que persiguen, los que huyen y sus bajas con botín | 4.100 |
| `paquetes` | La zona hasta cerrarse y los cuatro paquetes aéreos | 19.600 |
| `vehiculosParados` | Cada tipo con vida explota, cargas pegadas, el Javelin y saltar por encima de una moto | 2.700 |
| `valleCompleta` | Cuatro personas desde el avión hasta que gana una, y otra partida enseguida en el Carguero | 5.000 |
| `azarValle` | Mensajes de todo tipo, válidos y a destiempo, en 10 semillas | 12.000 |

**Cómo está hecho:**

- **Mallas de las edificaciones.** Dos puentes, el árbol de Navidad, el parque, los barriles, el refugio, las ruinas y los dos helicópteros caídos chocan con su propia malla. `tools/rust/hornearMallas.mjs` las saca de los `.glb`, ya simplificadas como en el juego, y las guarda en `rust/cocora-rayos/datos/edificaciones.bin` (3,4 MB).
- **La sala usa `MapaJugable`** y ya no solo un escenario. Lo nuevo está en `avion.rs`, `casas.rs`, `puentes.rs`, `fauna.rs`, `paquetes.rs` y `vehiculos.rs`.
- **Los fragmentos que quedan sin apoyo** se calculan en `cocora-map` (`Casa::sin_apoyo`) y se comparan aparte con `vectoresValle.mjs derrumbe`.
- **Quedaron cubiertas las dos deudas de la 3a:** recoger un dron del suelo, y el Atlas, las balas y el Javelin contra un dron.

**Tiempo por tick,** con dos a nueve personas y sin red, en partidas del Valle:

| Guion | Node, promedio | Rust, promedio |
| --- | --- | --- |
| `valleCompleta` (los primeros 1.000 ticks) | 0,32 ms | 0,34 ms |
| `vehiculosParados` | 0,37 ms | 0,28 ms |
| `fauna` | 0,49 ms | 0,33 ms |

Son partidas con poca gente y las dos cifras no miden lo mismo: la de Rust incluye leer la grabación y comparar cada tick. Sirven para ver que nada se dispara; la carga real se mide en la 3g, con el servidor y 30 personas.

**Lo que hay que saber:**

- **Error de Node, portado igual:** si el juego de alguien se congela en el aire y deja de mandar mensajes, la zona no empieza nunca, para nadie. Espera a que todos aterricen.
- **Las bicicletas no se destruyen:** no tienen vida.
- **Sin conductor no hay atropellos ni choques entre vehículos.** Esas reglas ya están portadas, pero en esta fase ninguna partida las ejecuta. Quedaron cubiertas en la 3c.
- **La memoria de cada animal no sale en `--traza`.** El resumen de cada tick sí trae su posición, su vida y su estado.

```bash
cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml
node --test test/salaRustValle.test.js test/salaRustVallePartidas.test.js
```

### Fase 3c · Vehículos del Valle con gente adentro — 24-12-2026

Plan: [docs/superpowers/plans/2026-12-24-fase3c-vehiculos.md](superpowers/plans/2026-12-24-fase3c-vehiculos.md). En la sala de Rust las personas ya se suben al Hummer, la moto, la bicicleta y el helicóptero del Valle: conducen, chocan, atropellan, disparan desde el asiento y vuelan. Cada tick da el mismo estado y los mismos avisos que Node. `npm start` sigue en Node, el servidor de Rust todavía no ofrece el Valle (faltan los bots, 3d) y la sesión con personas de las fases 1 y 2 sigue pendiente.

| Guion (`test/helpers/vehiculoScripts.mjs`) | Qué cubre | Ticks |
| --- | --- | --- |
| `asientos` | Llenar un carro, pedir el mismo asiento a la vez, cambiar de puesto, bajarse contra una pared y lo que interrumpe subirse | 1.500 |
| `conducir` | Volcar, saltar en marcha, hundirse, estrellarse y morir al volante | 1.500 |
| `conductorAusente` | Quien conduce deja de mandar mensajes o se desconecta, y vuelve | 1.200 |
| `atropellos` | A personas y a animales, por los dos costados, sin conductor y por encima del capó | 1.300 |
| `choques` | Entre vehículos, con la baja del otro conductor, y enderezar uno volcado | 1.300 |
| `tirosDesdeElAsiento` | Disparar por la ventana, los ángulos de cada puesto y quedar expuesto 1,5 s | 1.900 |
| `explotaConGente` | Un carro lleno que estalla por balas, por un misil, por un C4 pegado y por una Claymore | 2.400 |
| `helicoptero` | Saltar en el aire, posarse solo, golpear con el rotor, caer sin piloto y ser derribado | 1.400 |
| `valleEnVehiculos` | Una partida entera, dos en el Hummer y dos en el helicóptero, hasta que gana una persona | 2.060 |
| `azarValle` (de la 3b) | Ahora también sube, conduce, cambia de puesto y endereza, en 10 semillas | 12.000 |

Además se compararon, una sola vez y por fuera de las pruebas, otras 20 semillas de `azarValle` de 3.000 ticks: 60.000 ticks sin diferencias.

**Cómo está hecho:**

- **`cocora-sim/src/asientos.rs`:** hacia dónde se puede disparar desde cada puesto y por dónde se baja la gente, comparado con los vectores de `vectoresSim.mjs`.
- **`cocora-sala/src/ocupantes.rs`:** subir, bajar, cambiar de puesto, enderezar y quién va protegido por la carrocería. El choque, el atropello y el conductor ausente están en `vehiculos.rs`.
- **Una regla no la alcanza ningún guion:** los 500 ms entre dos golpes del mismo vehículo a la misma persona. La cubre una prueba de Rust en `vehiculos.rs`.

**Tiempo por tick,** sin red y con dos a diez personas. Las dos cifras no miden lo mismo: la de Rust incluye leer la grabación y comparar cada tick.

| Guion | Node, promedio | Rust, promedio |
| --- | --- | --- |
| `conducir` | 0,34 ms | 0,32 ms |
| `helicoptero` | 0,43 ms | 0,37 ms |
| `valleEnVehiculos` | 0,30 ms | 0,25 ms |

**Lo que hay que saber:**

- **Si el helicóptero se destruye, mueren todos los que van adentro,** a cualquier altura. Cae ardiendo y estalla al tocar el suelo.
- **Quien no abre el paracaídas no se mata:** se abre solo cerca del suelo. Así es en Node.
- **Para la 3d:** los bots apuntan a la altura de quien va sentado (`SEATED_HEIGHT`, 1,45 m). Esa rama de `getParticipantHeight` no está portada, porque entre personas no se usa.

```bash
cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml
node --test test/salaRustVehiculos.test.js test/salaRustVallePartidas.test.js
```

### Fase 3d · Bots en el Valle y el Valle en el servidor — 25-12-2026

Plan: [docs/superpowers/plans/2026-12-24-fase3d-bots-en-el-valle.md](superpowers/plans/2026-12-24-fase3d-bots-en-el-valle.md). Los bots ya juegan el Valle en la sala de Rust igual que en Node en cada tick: saltan del avión, pelean, cruzan el río y conducen. Con eso, el servidor de Rust ofrece el Battle Royale del Valle. `npm start` sigue en Node, y la sesión con personas de las fases 1 y 2 sigue pendiente.

| Guion (`test/helpers/botValleScripts.mjs`) | Qué cubre | Ticks |
| --- | --- | --- |
| `botsSaltan` | Los ocho saltan en momentos distintos, planean y caen en tierra firme | 1.000 |
| `botsSaltan`, con más tiempo | Toman un carro o una moto, llegan, se atascan, no lo alcanzan, se bajan a pelear o embisten, en cinco semillas | 12.000 |
| `botsEnElValle` | Se arman, se curan, persiguen y huyen de la zona: en fácil sin malla, en normal con ella y en difícil con ella a mitad de partida | 6.000 |
| `botsEnElRio` | Con los dos puentes caídos, cruzan a nado | 5.000 |
| `botsContraVehiculos` | Le disparan a quien baja en paracaídas, a la moto y al Hummer | 1.500 |
| `valleConBots` y `valleSinPersonas` | Partidas enteras, en las tres dificultades, y la que gana un bot cuando ya no queda nadie | Hasta que acaban |
| `azarConBots` | Personas que hacen cualquier cosa, vehículos incluidos, contra bots, en 10 semillas | 12.000 |

Además se compararon, una sola vez y por fuera de las pruebas, otras 24 semillas de `azarConBots` de 3.000 ticks: 72.000 ticks sin diferencias.

**Cómo está hecho:**

- **`cocora-bots`:** la malla del Valle, igual a la de Node en las semillas 7 y 202699. Se arma en 2,5 s (en Node, 3,3 s); hasta que llega, los bots esquivan sin ella, como en Node.
- **`cocora-sala/src/bots_aire.rs`:** esperar el salto, elegir dónde caer y planear. **`bots_conducir.rs`:** planear el viaje, ir por el vehículo, conducir, embestir y bajarse.
- **`cocora-server/src/mallas.rs`:** arma el mapa en otro hilo apenas se elige en la sala, y después la malla. Si la partida empieza antes de que esté listo, la sala lo arma en ese momento.

**Lo que cuesta,** con el equipo quieto y un servidor a la vez:

| Medida | Node | Rust |
| --- | --- | --- |
| Tick con 24 clientes automáticos y bots, un minuto (mitad / 95 % / máximo) | 3,32 / 4,55 / 7,85 ms | 1,52 / 1,88 / 3,82 ms |
| Retraso máximo de un tick en ese minuto | 14,4 ms | 0,9 ms |
| Memoria jugando | 475 MB | 82 MB |
| Retraso máximo al empezar una partida, con el mapa listo | 133 ms | 0,8 ms |

**En el navegador** (`?simwasm&protowasm`): dos partidas del Valle contra bots, con salto, Hummer, bicicleta y la zona. Las dos acabaron en la clasificación, con un bot de campeón, y Node repitió la grabación: 9.113 ticks idénticos. En la primera hubo errores de audio en la consola después de que el script de prueba puso un giro inválido; en la segunda, sin eso, ninguno. `?protowasm` no tuvo pasos por JavaScript; `?simwasm`, uno por cada subida a un vehículo (abajo).

**Lo que hay que saber:**

- **Un paso de cada subida a un vehículo va por JavaScript:** a la copia que usa la re-simulación del cliente le falta `wheelSpin`. Así es también con el servidor de Node. No cambia lo que se ve ni lo que se calcula; está en Pendientes de `CAMBIOS.md`.
- **Ramas que ningún guion alcanza:** el bot que sale del agua por tener menos de 55 de aire, el que va de pasajero, el expulsado al final de la ruta del avión y el que desiste tras atascarse cuatro veces. Están portadas, pero no comprobadas.
- **Tampoco se vio nunca** que alguien le gane el vehículo a un bot que va por él (unas 150 partidas): el bot ve a esa persona y cambia de idea antes.
- **Las contraventanas de las casas** (`contraventana`) no son puertas para los bots: Rust las abría y Node no. Lo encontraron las pruebas.

```bash
cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml
node --test test/salaRustBotsValle.test.js test/salaRustBotsVallePartidas.test.js test/salaRustBotsValleAzar.test.js
```

### Fase 3e · El Gran Malecón — 25-12-2026

Plan: [docs/superpowers/plans/2026-12-25-fase3e-gran-malecon.md](superpowers/plans/2026-12-25-fase3e-gran-malecon.md). La sala de Rust ya juega el Battle Royale del Gran Malecón igual que Node en cada tick, con personas, bots, vehículos, río y atracciones, y el servidor de Rust lo ofrece. Con esto juega Battle Royale en los cuatro mapas. `npm start` sigue en Node, y la sesión con personas de las fases 1 y 2 sigue pendiente. Los sectores sueltos del Malecón no se juegan en Rust.

| Guion (`test/helpers/maleconScripts.mjs`) | Qué cubre | Ticks |
| --- | --- | --- |
| Reparto | Botín, vehículos y zona de cinco semillas | 200 |
| `maleconAPie` | Tres personas a pie, con la zona alargada del mapa | 3.500 |
| `maleconRio` | Nadar, ahogarse, el rescate y reaparecer en el paseo | 1.500 |
| `maleconCarros` | Carros por las vías, el río y los límites | 1.100 |
| `maleconSeRompe` | Árboles, fruta, quioscos y pabellón | 2.800 |
| `maleconRueda` | Subir, sentarse, bajar y destruir la Luna del Río | 1.900 |
| `maleconPuente` | El puente levadizo con gente y carros encima | 1.600 |

| Guion (`test/helpers/botMaleconScripts.mjs`) | Qué cubre | Ticks |
| --- | --- | --- |
| `botsEnElMalecon`, `botsAlAgua` y `botsConRio` | Bots que caen, pelean, conducen, esquivan el agua y salen de ella, con y sin malla | 12.400 |
| `maleconEntero` | Partidas enteras en las tres dificultades, y otra seguida en el mismo mapa | Hasta que acaban |
| `azarConBots` | Personas que hacen cualquier cosa contra bots, en 10 semillas | 12.000 |

Además se compararon, una sola vez y por fuera de las pruebas, otras 20 semillas de `azarConBots` de 3.000 ticks: 60.000 ticks sin diferencias.

**Cómo está hecho:**

- **`cocora-sala/src/malecon.rs`:** lo que se rompe y la fruta. **`atracciones.rs`:** rueda, carrusel y puente levadizo, con el reloj de atracciones. **`bots_agua.rs`:** los bots y el río.
- **`cocora-map/src/malecon/unido/partida.rs`:** lo que cambia del mapa durante la partida.
- **`cocora-bots`:** la malla del Malecón, igual a la de Node.

**Un error corregido, de las fases 3b y 3c:** `quantize` y `Math.round(v * k) / k` redondean distinto en un empate (1,0525 da 1,052 o 1,053). Rust usaba el primero para los vehículos, los tramos de puente y los trozos de casa, y mandaba 1 mm o 1 cm de diferencia. Lo encontró `maleconEntero`. Ahora son dos funciones, `cuantizar` y `redondear`.

**Lo que cuesta,** con el equipo quieto y un servidor a la vez:

| Medida | Node | Rust |
| --- | --- | --- |
| Tick con 24 clientes automáticos y bots, un minuto (mitad / 95 % / máximo) | 3,25 / 12,22 / 55,43 ms | 1,53 / 3,62 / 17,65 ms |
| Retraso máximo de un tick en ese minuto | 23,1 ms | 1,2 ms |
| Memoria jugando | 523 MB | 92 MB |
| Retraso máximo al empezar una partida, con el mapa listo (tres veces) | 28 a 54 ms | 0,8 a 0,9 ms |

Si la partida empieza apenas se elige el mapa, Rust todavía lo está armando y un tick se retrasa unos 100 ms, una sola vez.

**En el navegador** (`?simwasm&protowasm`): tres partidas contra bots, con salto, la Luna del Río (subir y sentarse), el puente levadizo arriba, un árbol tumbado a machete, nado en el río y en el caño, y la zona. La tercera se dejó correr hasta que terminó sola. Sin errores en la consola ni pasos por JavaScript, y Node repitió la grabación: 12.713 ticks idénticos.

**Lo que hay que saber:**

- **Errores de Node, copiados igual** (están en Pendientes de `CAMBIOS.md`): no llega el aviso de rescate del río; quien se ahoga en la zona Central reaparece lejos; quedan los choques de las cabinas de la rueda destruida, y quien no salta del avión que va al norte cae por fuera del límite.
- **Correr rozando un carro estacionado** hace que el servidor corrija al jugador varias veces seguidas (de 0 a 7 en metro y medio). Fuera de eso casi no hubo correcciones.
- **Ramas que los guiones no fijan:** salir del andén del muro y del borde de un puente, y no perseguir a quien nada con 60 de vida o menos. Tienen prueba propia en Rust con valores de Node, y además se compararon 4.000 puntos junto al agua.

```bash
cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml
node --test test/salaRustMalecon.test.js test/salaRustBotsMalecon.test.js test/salaRustMaleconPartidas.test.js
```

### Fase 3f · Equipos, Carrera de armas y Práctica — 25-12-2026

Plan: [docs/superpowers/plans/2026-12-25-fase3f-equipos-carrera-practica.md](superpowers/plans/2026-12-25-fase3f-equipos-carrera-practica.md). La sala de Rust ya juega los tres modos que faltaban igual que Node en cada tick, y el servidor de Rust los ofrece. Con esto juega todos los modos en sus mapas, menos el campo de pruebas, que se queda en Node: quien lo pide recibe el aviso en el chat. `npm start` sigue en Node, y la sesión con personas de las fases 1 y 2 sigue pendiente.

| Guiones (`test/helpers/`) | Qué cubren | Ticks por mapa |
| --- | --- | --- |
| `teamScripts.mjs`: `equiposRonda`, `equiposZona`, `equiposAbatidos`, `equiposPelea`, `equiposRescate` | Rondas ganadas por bajas, por tiempo y empatadas; la zona; caer, arrastrarse, revivir, rematar y desangrarse | De 1.500 a 6.000 |
| `equiposEnElMapa`, `equiposTrasRoyale` | El Valle y el Malecón: avión, vehículos, puente roto y la segunda ronda con todo repuesto | De 5.000 a 5.500 |
| `teamBotScripts.mjs` | Bandos con bots en las tres dificultades, y bots que levantan a los suyos o desisten | De 1.200 a 2.400 |
| `gunGameScripts.mjs` | Todos los niveles, la baja con el machete, ganar por tiempo y la bala de quien ya salió | De 500 a 6.300 |
| `practiceScripts.mjs` | Muñecos, munición y curas sin fin, la consola y dos prácticas seguidas | De 1.250 a 3.150 |
| `modosScripts.mjs` | Partidas al azar de cada modo, y los cinco modos seguidos en la misma sala | De 1.200 a 2.500 |

Hay además partidas enteras de Equipos en los cuatro mapas y de Carrera de armas en los dos escenarios. Por fuera de las pruebas se compararon tres tandas de 80 partidas al azar de 3.000 ticks. Las dos primeras encontraron tres partidas distintas, ya corregidas; la última, con semillas nuevas, dio 240.000 ticks sin diferencias.

**Cómo está hecho** (`rust/cocora-sala/src/`):

- **`rondas.rs` y `bases.rs`:** la partida por rondas, la zona de Equipos y dónde empieza cada bando.
- **`abatidos.rs`:** caer, desangrarse y revivir. **`bots_equipo.rs`:** los bots que van por un compañero.
- **`carrera.rs`:** niveles y final; las reglas puras están en `cocora-rules/src/carrera.rs`.
- **`practica.rs`:** los muñecos y la consola. Lo demás es la partida de `royale.rs`, que pregunta por `Sala::practica`.

**Errores corregidos en Rust que encontró el azar,** todos de Práctica:

- Un muñeco recién puesto empujaba a la gente un tick antes que en Node.
- Al empezar otra práctica en un escenario, quien iba en un carro de la consola seguía sentado.
- Un carro pedido mirando a −0 guardaba ese −0 como rumbo.
- En el Malecón, el hueco para un carro se buscaba con la pendiente del terreno. Allí `getSlopeAt` siempre responde 0, y el carro salía en otro sitio.

**Lo que cuesta,** con el equipo quieto y un servidor a la vez, un minuto con clientes automáticos y bots:

| Medida (mitad / 95 % / máximo) | Node | Rust |
| --- | --- | --- |
| Tick, Equipos en el Malecón con 8 personas | 1,64 / 2,17 / 23,43 ms | 0,94 / 1,11 / 7,81 ms |
| Tick, Carrera de armas en el Carguero con 4 personas y 4 bots | 1,43 / 1,89 / 3,59 ms | 0,66 / 0,81 / 1,13 ms |
| Retraso máximo de un tick (Equipos / Carrera) | 14,2 / 14,1 ms | 1,0 / 1,0 ms |
| Memoria jugando (Equipos / Carrera) | 487 / 416 MB | 89 / 33 MB |

**En el navegador** (`?simwasm&protowasm`): dos rondas y el comienzo de la tercera de Equipos en Pueblo atómico, con el jugador abatido y un bot revivido; parte de una Carrera de armas en el Carguero, y la Práctica con los muñecos y un carro pedido. Sin errores en la consola ni pasos por JavaScript, y Node repitió la grabación: 5.306 ticks idénticos. El menú no se usó: las partidas se pidieron desde la consola del navegador.

**Lo que hay que saber:**

- **Errores de Node, copiados igual** (están en Pendientes de `CAMBIOS.md`): en Equipos en el Malecón no salen los regalos extra de la zona, y la lista de carros de la consola no se vacía entre prácticas.
- **Las pruebas de estos modos tardan:** las de azar van en su propio archivo (`salaRustModosAzar`) para que corran a la vez que las demás.
- **Un abatido solo puede arrastrarse y mirar.** Eso lo decide `cocora-server` antes de la sala, así que una grabación no lo comprueba; lo prueba `rustServidor`.

```bash
cargo build --release -p cocora-sala --manifest-path rust/Cargo.toml
node --test test/salaRustEquipos.test.js test/salaRustEquiposMapas.test.js test/salaRustEquiposBots.test.js
node --test test/salaRustCarrera.test.js test/salaRustPractica.test.js test/salaRustModosPartidas.test.js test/salaRustModosAzar.test.js
```

### Fase 3g · Administración, red para teléfonos y carga — 25-12-2026

Plan: [docs/superpowers/plans/2026-12-25-fase3g-administracion-carga-y-lan.md](superpowers/plans/2026-12-25-fase3g-administracion-carga-y-lan.md). `cocora-server` ya tiene lo que Node daba por fuera de la partida, y aguantó 30 personas con bots y una red con pérdidas. `npm start` sigue en Node. **La fase 3 queda con el código terminado y abierta:** falta la sesión con personas.

| Pieza (`rust/cocora-server/src/`) | Qué hace | Prueba |
| --- | --- | --- |
| `pagina.rs`, `archivos.rs` | La página sale con la versión de cada módulo en su dirección, y esos archivos se guardan un año. La versión es la misma que calcula Node | `rustServidorHttp` |
| `comprimidos.rs` | Brotli o gzip para quien no es este equipo; lo comprimido queda en la carpeta temporal del sistema | `rustServidorHttp` |
| `admin.rs`, `consola.rs` | El panel `/admin` con las mismas variables, cabeceras, cookie y límites; `consola.rs` guarda las últimas 500 líneas | `rustServidorAdmin` |
| `informe.rs` | Un renglón `[perf]` por cada cliente con `?perf`, solo desde la red local | `rustServidorRegistro` y 2.064 informes de Node (`informe.jsonl`) |
| `red.rs` (`Proxy`) | `TRUST_PROXY=1`: la dirección y el HTTPS que dice el proxy | `rustServidorAdmin` |

Las pruebas piden lo mismo a los dos servidores y comparan estado, cabeceras y cuerpo.

**Abrir el juego desde otro equipo,** con Chrome, 20 Mbit/s y 30 ms:

| Medida | Node | Rust |
| --- | --- | --- |
| Primera visita | 73,7 MB en 995 archivos, 44,8 s | 73,8 MB en 996 archivos, 44,0 s |
| Segunda visita | 0,40 MB en 19 archivos, 8,4 s | 0,25 MB en 19 archivos, 8,6 s |

**30 personas y 8 bots,** Battle Royale, un minuto por caso, con el equipo quieto y un servidor a la vez (mitad / 95 % / máximo):

| Medida | Node | Rust |
| --- | --- | --- |
| Tick, Valle | 4,29 / 6,01 / 11,56 ms | 1,67 / 2,42 / 4,74 ms |
| Tick, Malecón | 3,74 / 14,00 / 74,06 ms | 1,55 / 4,70 / 18,37 ms |
| Retraso máximo de un tick (Valle / Malecón) | 14,8 / 48,0 ms | 1,1 / 1,0 ms |
| Memoria jugando (Valle / Malecón) | 480 / 513 MB | 86 / 97 MB |
| Bajada por persona (Valle / Malecón) | 33 / 30 KB/s | 31 / 26 KB/s |

A nadie le faltó un tick, y Node repitió las cuatro grabaciones sin diferencias.

**Con paquetes perdidos** (`--perdida`): 8 personas y 8 bots en el Valle, la mitad con 30 ± 10 ms y un 1, 3 o 5 % de trozos perdidos. Es un intermediario TCP: lo perdido llega 200 ms tarde y frena lo que viene detrás. En los seis casos nadie se desconectó, todos recibieron más del 99 % de sus ticks y el tick de la sala no cambió (95 % en 1,5 ms o menos en Rust y 3,4 o menos en Node). Un paquete perdido todavía detiene a esa persona unos 200 ms: eso es lo que ataca la fase 4.

**Casi una hora de partidas seguidas** (`cargaServidor.mjs`, 52 minutos): 24 partidas por los cinco modos y los cuatro mapas, con 8 personas, 63 cortes de red y 84 salidas. Todas volvieron, ninguna conexión se cerró sola y el tick más largo duró 35 ms. La grabación (64.644 ticks) se repite igual en Node y en Rust. La memoria media por vuelta fue de 150, 161, 167 y 171 MB: crece 10 MB desde la segunda (el límite eran 20). No parece una fuga: en 25 partidas cortas e iguales subió y bajó entre 33 y 114 MB, sin tendencia. Si se cambia de mapa y se empieza en el acto, el primer tick espera a que el mapa se arme (entre 0,1 y 0,2 s, con la pantalla de carga puesta).

**En el navegador** (Chrome): el panel deja entrar, muestra a quien está conectado, apaga y prende el registro, lo limpia y cierra la sesión, sin errores en la consola. También se ensayaron las partidas 7 a 10 de la guía, de minuto y medio cada una, con un navegador de anfitrión y seis jugadores automáticos. El modo y el mapa se eligieron en el menú. Sin errores en la consola ni pasos por JavaScript, y las cuatro grabaciones se repiten igual en Node y en Rust nativo.

Las correcciones por minuto de ese navegador fueron las mismas con los dos servidores: 13 en el Valle con Node y 12 con Rust. En el Malecón fueron de 24 a 50 con Node y de 24 a 48 con Rust, según dónde cayó.

**Tabla de salida de la fase 3.** La última fila ya se cumplió; las demás se llenan después de la sesión, sin nombres. El documento solo pedía «30 jugadores con bots y sesión LAN de 7 o más sin regresiones»; los umbrales son los de la fase 2.

| Criterio | Pasa si | De dónde sale | Resultado |
| --- | --- | --- | --- |
| Personas | 7 o más en las partidas 7 a 10 de [la guía](PRUEBA_LAN_RUST.md) | La sesión | |
| Grabaciones | Las 4 dan `OK` con `npm run repetir:rust -- <archivo> --nativo` | `recordings/` | |
| Ping | En el Valle y el Malecón, la mediana del p50 en Rust ≤ la de Node + 5 ms y la del p99 ≤ la de Node + 20 ms | `Por mapa`, en `npm run informes` | |
| Correcciones | En el Valle y el Malecón, Rust ≤ Node + 1 por minuto. Si no, jueguen otra vez las dos antes de decidir: en el ensayo, la misma partida varió más que eso con un mismo servidor | `Por mapa` | |
| Cortes y cierres | Ninguno que haya causado el servidor; ninguna línea `SERVIDOR` en el registro | Consola y `logs/` | |
| Ticks | En las 4 partidas, el más largo < 50 ms y `pausas: 0` | Línea `[ticks]` al cerrar | |
| Teléfonos, si hay | Entran, juegan hasta el final y vuelven después de bloquear la pantalla | La sesión y `[perf]` | |
| 30 jugadores con bots | El 95 % de los ticks < 10 ms y ninguno > 50 ms | `medirServidor.mjs --personas 30` | Pasa: 95 % en 2,4 ms (Valle) y 4,7 ms (Malecón); el más largo, 18,4 ms |

**Lo que hay que saber:**

- **El servidor de Rust no lee el archivo `.env`:** las variables van en el sistema o en la consola. El panel sigue diciendo que se puede, porque es la misma página de Node. Se decide en la fase 5.
- **`TRUST_PROXY=1` cree en la primera dirección de `X-Forwarded-For`,** como Node. Si el proxy solo agrega la suya al final, quien se conecta puede escribir la que quiera y saltarse `ADMIN_ALLOWED_IPS` y el bloqueo por intentos: el proxy debe reemplazar la cabecera.
- **En vez del retraso del bucle de eventos,** el panel muestra el del tick, que es lo que nota quien juega.
- **Una red `10.0.0.0/` sin número** en `ADMIN_ALLOWED_IPS` deja entrar a cualquiera en Node; en Rust, a nadie.
- **La primera visita después de cambiar el código comprime mientras sirve;** lo ya comprimido se reutiliza al reiniciar.

```bash
cargo build --release -p cocora-server --manifest-path rust/Cargo.toml
node --test test/rustServidorHttp.test.js test/rustServidorRegistro.test.js test/rustServidorAdmin.test.js test/redMala.test.js
node tools/rust/medirServidor.mjs rust --modo royale --mapa cocora --personas 30 --repetir
```

### Fase 4 · Canal UDP — 25-12-2026

Plan: [docs/superpowers/plans/2026-12-25-fase4-canal-udp.md](superpowers/plans/2026-12-25-fase4-canal-udp.md). El `world_tick` y los pasos del jugador pueden ir por UDP: un paquete perdido en el Wi-Fi ya no detiene lo que viene detrás. Viene apagado: el servidor de Rust lo ofrece con `COCORA_CANAL=1`, y con Node nada cambia. **La fase 4 queda con el código terminado y abierta:** falta la sesión con personas.

**No es WebTransport, como decía el plan general, sino un canal de datos de WebRTC.** El navegador solo da WebTransport en páginas seguras, y en la LAN se entra por `http://<IP>`: ahí `WebTransport` no existe (comprobado en Chrome 159). WebRTC sí, sin certificados ni servicios de afuera.

| Pieza | Qué hace | Prueba |
| --- | --- | --- |
| `rust/cocora-server/src/canal.rs` | Un puerto UDP para todos, el mismo número que el de la web. La oferta y la respuesta van por Socket.IO (`channel_ready`, `channel_offer`, `channel_answer`) | `rustCanal`, con Chrome |
| `paquete.rs` y `client/js/net/channelPackets.js` | El formato de los paquetes, en los dos lados | `channelPackets` y 400 paquetes en `canal.jsonl` |
| `entregas.rs` | Cada paquete lleva todos los ticks sin confirmar (hasta 8): lo perdido se repone con el siguiente | `rustCanal` |
| `client/js/net/worldChannel.js`, `rtcChannel.js` | Qué se aplica, qué se confirma y qué se repite; el ping va por el canal | `worldChannel` |
| `tools/rust/redMalaUdp.mjs`, `medirCanal.mjs` | Una red que pierde datagramas, y la comparación con el WebSocket | `redMalaUdp` |

**Cómo se reparten los caminos:**

- **Por el canal:** los `world_tick` normales, los pasos y el ping.
- **Por el WebSocket:** los eventos, que deben llegar todos, y los fotogramas clave. Uno grande puede no caber por el canal antes de caducar, y sin él nada de lo que sigue sirve.
- **Si el canal no abre en 4 s,** se juega por WebSocket. **Si se calla,** el servidor vuelve al WebSocket al segundo; el cliente abre otro 5 s después.
- Un tick al que le falta el anterior espera: el anterior puede venir aún por el otro camino.

**Lo que costó encontrar: SCTP frena.** Debajo de un canal de WebRTC va SCTP, que ante una pérdida baja el ritmo como TCP. Con `maxRetransmits: 0`, un paquete perdido cuenta como «en camino» hasta un segundo; mientras tanto no sale nada y los ticks hacen fila. Con 30 ± 10 ms y sin pérdidas ya había esperas de 322 ms, y con un 3 % de pérdida, de más de un segundo: peor que el WebSocket. Las pruebas que tiran paquetes ya recibidos no lo ven. Se arregló con cuatro cambios:

1. **Lo mandado caduca a los 100 ms** (`maxPacketLifeTime`), en vez de contar reenvíos.
2. **Los fotogramas clave van por el WebSocket.** Con 160 ms de ida y vuelta, el primero no cabía a tiempo y el canal se abría y se cerraba sin parar.
3. **Un canal vive si el cliente confirma ticks nuevos,** no solo si manda pasos: sus pasos pueden llegar aunque a él no le llegue nada.
4. **Un canal que no da abasto se deja.** Si se queda atrás tres veces en 30 s, esa persona sigue por el WebSocket hasta que vuelva a conectarse.

**Con pérdida simulada** (`medirCanal.mjs`): 8 personas y 8 bots en el Valle, un minuto por caso, con 30 ± 10 ms en cada sentido. Las personas son jugadores automáticos en páginas de Chrome que cargan solo la red del juego.

| Pérdida | Ping p50 / p99, canal | Ping p50 / p99, WebSocket | Espera entre ticks p99 / máx., canal | Igual, WebSocket | Bajada por persona, canal / WebSocket |
| --- | --- | --- | --- | --- | --- |
| 0 % | 78 / 100 ms | 81 / 99 ms | 66 / 88 ms | 69 / 80 ms | 47 / 19 KB/s |
| 1 % | 77 / 100 ms | 81 / 289 ms | 98 / 161 ms | 233 / 273 ms | 41 / 18 KB/s |
| 3 % | 78 / 131 ms | 81 / 360 ms | 113 / 263 ms | 254 / 275 ms | 51 / 23 KB/s |
| 5 % | 79 / 128 ms | 88 / 378 ms | 145 / 296 ms | 258 / 281 ms | 51 / 20 KB/s |

En los ocho casos nadie se desconectó ni perdió un tick, y ningún canal se cayó. **Sin pérdidas el canal no mejora nada y baja 2,4 veces más datos:** solo sirve si la red pierde paquetes, y eso lo dirá la sesión. La pérdida del WebSocket es la de `redMala.mjs`: lo perdido llega 200 ms tarde y frena lo de atrás.

**Con 30 personas y 8 bots en el Malecón,** sin retardo ni pérdida (95 % / máximo del tick): 3,46 / 16,25 ms con canal y 2,66 / 19,33 ms sin él.

**Con el juego completo** (Chrome, unos 35 s por caso), comparando el último tick del navegador con lo que vio otro cliente por WebSocket. En los cinco casos quedaron iguales, sin errores en la consola:

| Caso | Correcciones |
| --- | --- |
| Pueblo con bots, por el canal | 58 |
| Igual, con los eventos del WebSocket 250 ms tarde | 51 |
| Igual, sin uno de cada cinco paquetes | 35 |
| Práctica en el Valle, con los eventos tarde y 22 s en un carro | 84: 82 en la caída y 1 en el carro |
| Práctica en el Valle, por el WebSocket, a pie | 173: 92 en la caída |

Son partidas distintas, con otras peleas y otros choques: dicen que el canal no agrega correcciones a simple vista, no cuál camino da menos. Las partidas 11 y 12 de la guía se jugaron desde el menú sin errores, y con Node el juego sigue por WebSocket.

**Un disparo no depende del paquete de los pasos.** Corriendo de lado y perdiendo los dos paquetes que acompañan cada disparo, dan en el blanco 8 de 8, igual que sin pérdida (`rustCanal`).

**Tabla de salida de la fase 4.** Las dos primeras filas se llenan después de la sesión, sin nombres.

| Criterio | Pasa si | De dónde sale | Resultado |
| --- | --- | --- | --- |
| Ping con personas | En la partida 11, la mediana del p99 ≤ la de la 12 | `Por mapa`, en `npm run informes` | |
| Canal en la LAN | En la partida 11, el canal les abrió a todos, o se sabe por qué no | Columna `transporte` | |
| Ping con 3 % de pérdida | p99 ≤ p50 + 60 ms | `medirCanal.mjs --perdida 3` | Pasa: 131 ms, con p50 de 78 |
| Espera entre ticks con 3 % | p99 ≤ 160 ms, y menor que por WebSocket | Igual | Pasa: 113 ms, contra 254 |
| Bajada | ≤ 3 veces la del WebSocket | Igual | Pasa: 2,2 veces |
| Desconexiones | 0 | Igual | Pasa |
| Tick de la sala, 95 % | ≤ 1 ms más que sin canal | Igual | Pasa: 1,22 ms, contra 1,16 |
| 30 personas en el Malecón | El 95 % de los ticks < 10 ms y ninguno > 50 ms | `medirCanal.mjs --personas 30 --mapa malecon_rio --retardo 0` | Pasa: 3,46 y 16,25 ms |

**Lo que hay que saber:**

- **Es para la LAN.** Para jugar por internet a través de un router haría falta STUN y abrir puertos. Con 160 ms de ida y vuelta y un 3 % de pérdida, SCTP no da abasto: llegaba solo el 59 % de los ticks. Por eso existe la regla 4, con la que esa red queda igual que por WebSocket.
- **Cada partida empieza por el WebSocket.** Mientras el navegador arma el mapa no confirma nada: el servidor deja el canal y se abre otro a los 5 s. Dos cambios de camino por partida son normales.
- **Con `TRUST_PROXY=1` no se ofrece:** un proxy web no deja pasar UDP.
- **El ejecutable pasó de 20,6 a 24,7 MB** por `str0m` y su criptografía.
- **Los eventos y los ticks ya no llegan en orden entre sí.** Con los eventos 250 ms tarde a propósito no hubo que arreglar ningún manejador del cliente.

```bash
cargo build --release -p cocora-server --manifest-path rust/Cargo.toml
node --test test/rustCanal.test.js test/worldChannel.test.js test/channelPackets.test.js test/redMalaUdp.test.js
node tools/rust/medirCanal.mjs --perdida 3
node tools/rust/medirCanal.mjs --perdida 3 --sin-canal
```

### Fase 5a · Lo que solo hacía Node — 26-12-2026

Plan: [docs/superpowers/plans/2026-12-25-fase5-corte-node.md](superpowers/plans/2026-12-25-fase5-corte-node.md), etapa 5a. El servidor de Rust ya hace todo lo que hace el de Node, y el programa de escritorio lo usa. `npm start` sigue en Node: cambiarlo es la etapa 5b, que espera la sesión con personas.

| Pieza | Qué hace | Prueba |
| --- | --- | --- |
| `rust/cocora-map/src/plano.rs` | El mapa plano del campo de pruebas (`shared/map/flatMap.js`) | `plano_paridad`, con los vectores de `vectoresPlano.mjs` |
| `rust/cocora-sala/src/campo.rs` | El modo: configuración, consola (`vehiculo`, `bot`, `dar`, `tormenta`…), muñecos y reinicio | `salaRustCampo` |
| `rust/cocora-server/src/entorno.rs` | El archivo `.env`, leído como `parseEnv` de Node | 59 textos en `entorno.jsonl`, y `rustServidorEntorno` |
| `estado.rs` y la opción `--panel` | El estado para el programa de escritorio: una línea por segundo en la salida estándar. Si se cierra la entrada, guarda la grabación y se apaga | `serverProcess` |
| `desktop/server/serverProcess.js` | Arranca y apaga el ejecutable desde Electron | `serverProcess`, `desktopServer` |
| `tools/rust/arrancar.mjs` (`npm run start:rust`; desde la 5b, `npm start`) | Compila si hace falta y arranca. Sin Rust, dice qué instalar y con qué comando jugar mientras tanto | `arrancarRust` |

**El campo de pruebas da lo mismo que Node en cada tick,** en los guiones de `campoScripts.mjs` y en decenas de partidas al azar. Estas encontraron dos diferencias que los guiones no veían, ya corregidas y con guion: Rust cerraba el campo si se iba quien lo abrió y quedaba alguien mirando, y al rehacerlo empezaba de cero la multitud de los bots, que Node conserva si el mapa es el mismo.

**El `.env` no usa la crate `dotenvy`.** Reemplaza `$X`, no corta un comentario pegado al valor y rechaza el archivo entero por una línea sin `=` o por el BOM del Bloc de notas. Una contraseña con `$` quedaría distinta en cada servidor.

**El programa de escritorio** pesa 602 MB sin instalar; el del 12-12 pesaba 556. El ejecutable suma 26 MB y las librerías de Node restan 12; el resto es lo que creció el cliente. Cerrándolo a mitad de partida, el puerto queda libre en 0,1 s y la grabación, completa e igual al repetirla en Node. Si el programa se cae, el servidor se cierra solo.

**Compilar** por primera vez tarda 2 min 45 s en este equipo y ocupa 0,9 GB; si no cambió nada, 0,6 s. (Después de la 5c se quitó `npm run dist:servidor`: Electron empaqueta solo el cliente.)

**El CI prueba también en Windows** (trabajo `windows` de `rust.yml`), que es donde se juega: antes solo compilaba en Linux.

**Ensayo general,** con el ejecutable del programa de escritorio:

- **Casi una hora de partidas seguidas** (`cargaServidor.mjs`): 24 partidas por los cinco modos y los cuatro mapas, con 8 personas automáticas, 65 cortes de red y 86 salidas. Todas volvieron, ninguna conexión se cerró sola y no hubo errores en el registro. El tick más largo duró 36 ms, y la memoria media por vuelta fue de 152, 162, 166 y 168 MB. Los 66.569 ticks se repiten iguales en Node y en Rust.
- **Dos navegadores contra Rust** (`npm run test:e2e`), en Battle Royale y en Resurgimiento: sin errores en la consola, sin congelones y con menos de 20 KB/s por persona.
- **`npm test`:** pasa todo menos la prueba del pibe (27.225 triángulos), que ya fallaba y está en Pendientes.

**Falta ver correr el trabajo de Windows del CI:** solo corre en GitHub, al subir la rama.

La herramienta de carga mata el servidor de golpe y la grabación queda con el gzip sin cerrar. Desde la 5c, el `repetir` de Rust también la lee hasta donde llega.

```bash
node --test test/salaRustCampo.test.js test/rustServidorEntorno.test.js test/serverProcess.test.js test/desktopServer.test.js test/arrancarRust.test.js
```

### Fase 5b · `npm start` es Rust — 26-12-2026

`npm start` compila y arranca `cocora-server` en el puerto 3000, abierto a la red. (`npm run start:node`, que volvía al de Node, duró hasta la etapa 5c.) La tabla de las sesiones está en [CORTE_RUST.md](CORTE_RUST.md).

**Se hizo sin la puerta.** El plan pedía antes la sesión de [PRUEBA_LAN_RUST.md](PRUEBA_LAN_RUST.md) con 7 personas o más, y no se ha jugado.

**El canal UDP queda apagado** (`COCORA_CANAL=1` lo prende): lo deciden las partidas 11 y 12 de esa guía.

**Ninguna prueba abre la red.** Al cambiar el valor por defecto de `HOST`, los lanzadores de pruebas y medidas piden `127.0.0.1`.

**`npm run dev`** (`tools/rust/vigilar.mjs`) cierra el servidor, compila y arranca otra vez cuando cambia `rust/`: Windows no deja reemplazar un ejecutable que está corriendo. Si no compila, espera el siguiente cambio. En este equipo tarda 13 s.

**Ensayos en este equipo,** con el puerto cerrado a la red:

- **Ida y vuelta** con dos navegadores en partida: Rust → Node → Rust. Volvieron solos a la sala 2 o 3 s después de arrancar el otro servidor, sin recargar la página. La partida se pierde.
- **`Ctrl+C` en `npm start`,** grabando: cierra en 2 s y la grabación queda completa.
- **`npm run dev` con un error de compilación:** el servidor queda cerrado, y arranca solo al corregirlo.

```bash
node --test test/vigilarFuentes.test.js test/arrancarRust.test.js test/puertoCanal.test.js test/rustServidorEntorno.test.js
```

### Fase 5c · Sin el servidor de Node — 26-12-2026

**`server/` ya no está en el repositorio.** El último commit que lo tiene es `dcc2217`: ahí se puede consultar cualquier `server/…js` que nombren este documento o los comentarios de `rust/`.

**Se borró antes de la sesión con personas,** por decisión de quien dirige el proyecto. El plan pedía primero esa sesión y dos semanas de uso ([CORTE_RUST.md](CORTE_RUST.md)). Las filas de las tablas de salida de las fases 2 y 3 que comparan con Node ya no se pueden decidir así: se llenan con la medida.

**La referencia ya no necesita a Node corriendo:**

| Qué se guardó | Dónde | Quién lo compara |
| --- | --- | --- |
| 80 partidas de guion, con el resumen de cada tick y la huella de sus avisos (19,7 MB) | `rust/cocora-sala/tests/data/partidas/` | `cargo test -p cocora-sala --test partidas` |
| Lo que responde el panel de administración (43 respuestas) y lo que escribe el registro de errores (21 avisos) | `test/fixtures/respuestasNode.json` | `rustServidorAdmin`, `rustServidorRegistro`, `readReports` |
| 300 `world_tick` de una partida del Valle | `test/fixtures/ticksValle.jsonl.gz` | `wasmProto`, `channelPackets` y los vectores del canal |

**Las 80 partidas** salen de las 366 que corren las pruebas `salaRust*`: se eligieron porque entre todas pasan por las mismas líneas de `cocora-sala`.

**¿Detectan un error?** Se invirtieron una por una 1.028 condiciones de la sala, y las partidas vieron 997 (el 97 %). De las otras 31, las pruebas de reglas ven 10; el resto son atajos o casos en los que el resultado sale igual.

**Pruebas.** [EQUIVALENCIA_PRUEBAS.md](EQUIVALENCIA_PRUEBAS.md) dice qué reemplazó a cada una de las que usaban `server/`. Las reglas que ninguna partida ejercitaba tienen ahora prueba en `rust/cocora-sala/src/pruebas/`.

**Un error de paridad corregido:** con «fuego amigo», un vehículo atropellaba en Rust a los compañeros del conductor. En Node solo los aparta, y ahora en Rust también (`vehiculos.rs`).

**Lo que se movió o cambió de servidor:**

- Las páginas del panel están en `panel/`, y `lanAddresses.js`, en `desktop/common/`. (Después se borró la ventana de escritorio del servidor: `serverProcess` está en `tools/lib/`; `CAMBIOS.md`, sección 71.)
- Las herramientas de capturas y de rendimiento arrancan el servidor de Rust (`tools/lib/gameServer.mjs`). `cocora-server --semilla <n>` repite el azar de la sala.
- `npm run repetir` es el de Rust, y lee una grabación cortada hasta donde llega.

**Qué se borró, además de `server/`:**

- **Pruebas:** 68 archivos enteros; otros 64 perdieron la parte que corría Node, y 236 quedaron igual.
- **Herramientas:** `aim_check.mjs`, `tick_bench.mjs`, las que repetían grabaciones en Node y en el WASM (`npm run repetir:node` y `repetir:rust`, con la bitácora de `cocora-sim`) y las que sacaban vectores de `server/` (`vectoresLimpieza`, `vectoresNav`, `vectoresEquipos`, `escenaRecast`, `congelarPartidas` y `congelarRed`). Sus datos se quedan en git, como referencia fija.
- **Paquetes de npm:** `bufferutil` y `@recast-navigation/*`. `express` pasa a dependencia de desarrollo. `socket.io` se queda: trae el archivo que carga el navegador.
- **CI:** los pasos que corrían Node como servidor. Siguen los que comparan `shared/` con Rust.

**Lo que se perdió:** volver a Node con un comando y comparar una regla con Node en vivo. Una regla de la sala se prueba ahora en `rust/cocora-sala/src/pruebas/`, y las partidas congeladas dicen si cambió algo más; si el cambio era a propósito, `npm run repetir -- <archivo> --rehacer <salida>` las rehace.

**Los vectores que daba Node se pueden rehacer desde Rust.** `cocora-bots/tests/data/nav.txt` y `cocora-sala/tests/data/{bases,orillas}.txt` cambian si cambia un mapa, y su herramienta corría `server/`. Ahora los reescriben las pruebas `rehacer_*`, que solo corren con `-- --ignored`.

**Revisado después de borrar,** en este equipo:

- **Pruebas:** 196 de Rust, con las 80 partidas congeladas, y las de Node que quedan. De esas solo falla la de triángulos del pibe, que ya fallaba.
- **Con dos navegadores:** Battle Royale y Resurgimiento.
- **Programa de escritorio armado sin instalador:** no lleva `server/`, abre, enciende el servidor y al cerrarlo no deja nada corriendo.
- **Partidas hasta el final** con jugadores automáticos contra ese programa: Battle Royale, Carrera de armas y Resurgimiento. Vuelven a la sala, y sus grabaciones se repiten iguales.

**Sin revisar:** el CI en GitHub, el instalador `Setup.exe` (este equipo lo bloquea) y una sesión con personas.

```bash
cargo test --release --locked -p cocora-sala --manifest-path rust/Cargo.toml
node --test test/rustServidorAdmin.test.js test/rustServidorRegistro.test.js test/channelPackets.test.js test/wasmProto.test.js
```

## Resumen

El servidor autoritativo pasa de Node/Socket.IO a Rust (tokio) en seis fases, sin detener el juego: cada fase deja una versión jugable y se puede volver atrás. El cliente three.js se queda en JavaScript. La simulación (física, movimiento, mapa, snapshots) se escribe una sola vez en Rust y el cliente la usa compilada a WASM, para que la predicción del cliente y el servidor calculen exactamente lo mismo.

**Qué se gana**

- Transporte tipo UDP: un canal de datos de WebRTC sin orden ni reenvíos para el estado del mundo, sin el bloqueo de cabeza de línea de TCP que hoy produce los picos de ping en Wi-Fi.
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
| Red, conexiones y administración | `index.js`, `connections.js`, `validation.js`, `staticFiles.js`, `adminWeb.js`, `admin/`, `clientErrors.js` | 2.191 | `cocora-server` (axum + socketioxide, y str0m para el canal UDP) |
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

- **Cliente (navegador o Electron):** transporte (canal UDP de WebRTC, con WebSocket de respaldo); three.js, que sigue en JavaScript (render, interfaz, audio, entrada); `cocora-wasm` (predicción, mapa, decodificar snapshots).
- **Servidor (binario Rust con tokio):** red y HTTP (axum, socketioxide, str0m); salas, una tarea tokio cada una (bucle de 20 Hz, cola de envío acotada); `cocora-bots` (IA y navegación con Recast); `cocora-sim` nativo (física Rapier, combate, mundo).
- **Entre ambos:** el canal UDP para el estado del mundo y los pasos, y el WebSocket para los eventos y los fotogramas clave.
- **Crates compartidos del núcleo** (compilan a WASM para el cliente y nativo para el servidor): `cocora-math`, `cocora-map`, `cocora-sim`, `cocora-rules`, `cocora-proto`.

El cliente conserva three.js y solo cambia su capa de red (`client/js/net/`) y la predicción, que pasa a llamar al WASM. El servidor ya no comparte archivos JavaScript con el cliente: comparte crates.

| Crate | Contenido | Compila a | Dependencias clave |
| --- | --- | --- | --- |
| `cocora-math` | Vectores, generador con semilla, trigonometría determinista (puerto de `shared/math.js`) | Nativo y WASM | `glam`, `libm` |
| `cocora-map` | Generación por semilla y carga de los datos de mapas horneados | Nativo y WASM | `cocora-math` |
| `cocora-sim` | Física, `playerController`, colisiones, combate y mundo; paso fijo sin entrada/salida | Nativo y WASM | `rapier3d` con `enhanced-determinism` |
| `cocora-rules` | Configuración, armas, vehículos y modos (de `config.js`, `weapons.js`, `teamMode.js`) | Nativo y WASM | `serde` |
| `cocora-proto` | Mensajes y codec binario de snapshots, compatible byte a byte con `snapshotCodec.js` en la fase 2 | Nativo y WASM | `bytes` |
| `cocora-bots` | IA de bots, navmesh y multitud | Nativo | Recast en C++ con `cc` |
| `cocora-server` | Binario: HTTP, Socket.IO, canal UDP, salas, lobby, administración | Nativo | `tokio`, `axum`, `socketioxide`, `str0m` |
| `cocora-wasm` | Funciones que el cliente llama desde JavaScript | WASM | `wasm-bindgen` |

**Modelo de ejecución del servidor**

- Runtime de tokio con varios hilos. Cada sala es una tarea propia: recibe las entradas por un canal acotado y avanza con `tokio::time::interval` a 20 Hz, con un máximo de 4 ticks de recuperación como el `MAX_CATCHUP_TICKS` actual.
- La sala nunca espera a la red. Cada conexión tiene su tarea y una cola de salida acotada: si se llena, se descartan los `world_tick` viejos y se marca un keyframe pendiente.
- El trabajo pesado y puntual (generar un mapa, construir el navmesh) va a `spawn_blocking`, como hoy va a `worker_threads`.
- Compatibilidad: `socketioxide` habla el protocolo de Socket.IO que usa el cliente actual, así que en la fase 2 el cliente se conecta sin cambios ([socketioxide](https://github.com/Totodore/socketioxide)).
- Canal UDP con `str0m`, que no abre sockets ni hilos: una sola tarea atiende a todos en un puerto ([str0m](https://github.com/algesten/str0m)). El plan decía WebTransport; no sirve para la LAN («Fase 4»).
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
| 4 · Canal UDP | 3–4 semanas | Rust | Ping p99 estable con 3 % de pérdida simulada |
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
   - Bots a pie con `cocora-bots` y Recast nativo; el navmesh se construye en `spawn_blocking`.
   - El binario corre en otro puerto; el lobby de Rust solo ofrece los modos ya migrados.
4. **Fase 3 · Battle Royale completo**
   - Tormenta, avión y paracaídas, vehículos y sus armas, drones, fauna, paquetes aéreos y contenedores.
   - Lo que falte de los bots: vehículos, avión y drones.
   - Administración web, registro de errores del cliente y `/health?perf`.
5. **Fase 4 · Canal UDP** (cambió de WebTransport a WebRTC: ver «Fase 4»)
   - El cliente abre un canal de WebRTC (`client/js/net/rtcChannel.js`) y sin él sigue por WebSocket.
   - `world_tick` y pasos del jugador por el canal; los fotogramas clave y los eventos, por el WebSocket.
6. **Fase 5 · Corte y retiro de Node**
   - El programa de escritorio corre el binario de Rust en lugar de Node (ya no se empaqueta).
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
| WebTransport no existe en páginas `http://`, que es como se entra en la LAN | El navegador no tiene `WebTransport` | Resuelto en la fase 4: WebRTC sí funciona ahí, sin certificados; si no abre, el cliente usa WebSocket |
| SCTP, que va debajo de WebRTC, frena a quien manda cuando se pierden paquetes | Los ticks llegan en ráfagas | Resuelto en la fase 4: lo mandado caduca a los 100 ms, y lo grande va por el WebSocket |
| Navegación de bots con otra librería | Bots atascados o rutas distintas | Resuelto en la fase 2a: el mismo Recast en C++, con el `qsort` de musl, da igual bit a bit |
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
- [str0m: WebRTC en Rust sin entrada ni salida propia](https://github.com/algesten/str0m)
- [Rapier: determinismo entre plataformas](https://www.rapier.rs/docs/user_guides/rust/determinism)
- [recastnavigation-sys: bindings de Recast para Rust](https://github.com/andriyDev/recastnavigation-rs-sys)
- [MDN: WebTransport, Baseline 2026](https://developer.mozilla.org/docs/Web/API/WebTransport_API) y [opción serverCertificateHashes](https://developer.mozilla.org/docs/Web/API/WebTransport/WebTransport)
- Código medido: repositorio Cocora-Strike, rama `main`, commit `47e5ce4`
