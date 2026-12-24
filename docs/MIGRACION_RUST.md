# Plan de migración del servidor de CocoraStrike a Rust

17 de diciembre de 2026 · Dairo Carrasquilla · Documento vivo: https://claude.ai/artifact/DUNrDjnRSUs4uELK3D4w8C

**Estado (22-12-2026):** fase 0 terminada (código en `dev-dairo`, commit `9ee1f16`); falta su prueba de salida con las 5 partidas grabadas en la LAN. Fase 1a (riesgos y matemáticas) hecha: Rapier nativo da los mismos rayos que el WASM del juego, así que el servidor de Node sigue en JavaScript hasta la fase 2. Como `sin`, `cos`, `pow` y `atan2` de V8 no se pueden reproducir con `libm`, `shared/` usa desde el 19-12 sus propias versiones (`shared/detMath.js`, opción B en «Fase 1a»), iguales bit a bit a las de Rust. Fase 1b (terreno base del Valle) hecha el 19-12: `rust/cocora-map` genera la misma malla que Node en cinco semillas, 3 veces más rápido. Fase 1c-1 (estructuras del Valle) hecha el 19-12: cuevas, puentes, plaza, edificaciones de época, casas destructibles, colisiones, botín y `getGroundHeightAt` iguales bit a bit en cinco semillas. Fase 1c-2 (props y mapa armado) hecha el 19-12: el mapa completo del Valle tiene el mismo hash que `generateMap(seed, 'cocora')` en cinco semillas, contando 3.500 respuestas de sus consultas; con eso la fase 1c queda cerrada. Fase 1d-1 (escenarios pequeños) hecha el 19-12: Pueblo atómico y Carguero tienen el mismo hash que `generateMap` en cinco semillas. La 1d-2 (Malecón) se partió en tres; la 1d-2a (datos del Malecón y sectores Central y Norte) quedó hecha el 20-12: `generateMaleconMap` de los dos sectores tiene el mismo hash en cinco semillas, contando el reloj de la Luna del Río y del carrusel. La 1d-2b (Zona Sur) se partió en dos, y las dos quedaron hechas el 20-12: la 1d-2b-1 (trazado y suelo) y la 1d-2b-2 (colisionadores y piezas móviles). Con ellas, `generateMaleconMap(seed, 'malecon_sur')` tiene el mismo hash en cinco semillas, contando el reloj del parque y la secuencia del puente levadizo. La 1d-2c (mapa unido) también se partió en dos, y las dos quedaron hechas el 20-12: la 1d-2c-1 (datos y piezas del mapa unido que se calculan sin armarlo) y la 1d-2c-2 (el ensamblado). Con ellas, `generateMap(seed, 'malecon_rio')` tiene el mismo hash en cinco semillas, contando sus 3.391 consultas, y la fase 1d queda cerrada: todos los mapas de `generateMap` tienen puerto. La 1e (`cocora-sim`) se partió en dos. La 1e-1 (movimiento a pie) quedó hecha el 20-12: `paso_jugador` da, paso a paso, el mismo estado y los mismos eventos que `stepPlayer` en 10.000 pasos por mapa, en los cuatro mapas jugables, entre 2 y 5 veces más rápido. La 1e-2 (vehículos y Luna del Río) quedó hecha el 20-12: `stepVehicle` (con el helicóptero) y `stepPlayer` al volante, de pasajero, saltando carros y en la rueda dan lo mismo paso a paso en los cuatro mapas, unas 2 veces más rápido; con ella `stepPlayer` queda completo en Rust. La 1f (predicción del cliente con el WASM y decodificador de `cocora-proto`) se partió en dos. La 1f-1 quedó hecha el 22-12: con `?simwasm` el cliente predice y re-simula con `paso_jugador` compilado a WASM, sin pérdida de FPS en calidad baja y sin más correcciones que en JS en el Valle y el Malecón (contadas antes de acotar `syncMap`; después no se contaron); falta la sesión en la LAN con `?simwasm=sombra`. La 1f-2 (decodificador) tiene el código hecho el 22-12: `cocora-proto` lee las cuatro tablas binarias del `world_tick` igual que JS y el cliente la usa con `?protowasm`, apagado por defecto porque no da FPS. También quedaron listas las herramientas del cierre (`npm run repetir:rust` y el informe de cada jugador). **La fase 1 sigue abierta**: falta la sesión en la LAN ([PRUEBA_LAN_RUST.md](PRUEBA_LAN_RUST.md)) y llenar la tabla de «Cierre de la fase 1».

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
