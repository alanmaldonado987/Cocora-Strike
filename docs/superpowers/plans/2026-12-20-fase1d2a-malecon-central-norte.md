# Fase 1d-2a de la migración a Rust: Malecón Central y Norte — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Portar a `rust/cocora-map` los datos del Gran Malecón y los sectores Central y Norte, de modo que `generateMaleconMap(seed, 'malecon_central')` y `generateMaleconMap(seed, 'malecon_norte')` tengan el mismo hash en Rust que en Node.

**Architecture:**
- Los datos (`maleconData.data.js`, `maleconExtraColliders.data.js` y `maleconRailings.data.js`), junto con `SURFACE`, `BLOCK`, `GRID_SIZE` y `DEFAULT_MAP_SEED` de `shared/config.js`, se hornean a `rust/cocora-map/datos/malecon.bin`. Usan el formato binario de la 1c-1: `codificarDatos` de `tools/rust/huellaValle.mjs` para escribir y `datos::leer` para leer.
- El código va en un módulo nuevo, `src/malecon/`:
  - `datos.rs`: los datos con tipo;
  - `corredor.rs`: marco girado 45°, perfiles y ayudantes;
  - `muro.rs`: el muro de la orilla;
  - `atracciones.rs`: rueda, carrusel y piezas móviles;
  - `sector.rs`: `generateMaleconMap` sin las ramas del Sur.
- El sector **no** implementa `ConsultasMapa`, porque sus consultas son otras: `getFloorBelowY` es `getGroundHeightAt` con `refY`, y `findSafeLootPlacement` siempre da `onFlatStructure: true`. Tiene métodos propios y reusa `hash_mapa`, `hx` y `bandera` de `consultas.rs`.
- Las piezas que mueve el reloj de atracciones cambian `x`, `z`, `r`, `minY` y `maxY` de colisionadores ya registrados, **sin volver a ubicarlos en la rejilla**, igual que JS. `IndiceColisiones` gana `colisionador_mut`.
- La paridad se mide como en la 1d-1: huella por sección, consultas y el hash del mapa entero. `--detalle` escribe todas las líneas para señalar la primera hoja distinta. Las consultas cierran con líneas `reloj` que mueven las atracciones a varios tiempos.

**Tech Stack:** Rust 1.100 (nativo y `wasm32-unknown-unknown`), `cocora-math`, `cocora-map` de la 1d-1, `sha2`, `wasm-bindgen =0.2.130`; Node 24 con `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): «Fase 1b» (la división de la fase 1), «Fase 1c-1» (formato binario), «Fase 1c-2» y «Fase 1d-1». Sigue a [2026-12-19-fase1d1-escenarios.md](2026-12-19-fase1d1-escenarios.md).

## División de la 1d-2

El Malecón tiene unos 250 KB de JS propio, seis veces lo de los escenarios, más 515 KB de datos. Node arma cada sector por separado con `generateMaleconMap(seed, sector)`, y `maleconUnified.js` los une. El corte sigue esa forma, y cada fase cierra con un hash igual al de Node:

| Fase | Qué | JS propio | Node, semilla 7 |
| --- | --- | --- | --- |
| **1d-2a** (este plan) | Datos horneados; sectores Central y Norte, con la Luna del Río, el carrusel y el reloj de atracciones | `maleconMap.js` sin el Sur, `maleconRiverWall.js`, `ferrisRide.js` (poses y losa), `maleconMovingColliders.js` (rueda y carrusel) y los ayudantes que usan de `maleconSouthLayout.js` (~1.100 líneas) | Central 35 ms (11.871 colisionadores); Norte 21 ms (8.576) |
| 1d-2b | Zona Sur: `maleconSouthLayout.js` y las ramas `isSouth` | ~2.700 líneas | 483 ms (20.811) |
| 1d-2c | Unión: `maleconUnified.js` y `skatepark.js`, es decir `generateMap(seed, 'malecon_rio')` | ~1.100 líneas | 866 ms (47.082) |

## Alcance

**Entra:**
- `generateMaleconMap(seed, 'malecon_central' | 'malecon_norte')` entero, con:
  - barandas y miradores (`MALECON_RAILINGS`), `railingBoxPosts`, colisiones extra (`MALECON_EXTRA_COLLIDERS`, sin las de `piece`) y el muro de la orilla (`riverWallPosts`);
  - `staticBoxes`, el tablero del puente del GLB, palmas y mangles (`staggeredTreeFlat`, `groveTreeRadius`, `maleconTreeHidden` sin la regla del Sur, `onSectorLinkRoad`) y las cajas y cilindros fijos extra;
  - la losa de la rueda (`ferrisPlatformStrips`), el disco del carrusel (`carouselDeckStrips`) y los destructibles con `EXTRA_DESTRUCTIBLE_WALLS`;
  - `attractions`, las piezas móviles de la rueda y el carrusel (`createMovingColliders`, `addFerrisCabinMovers`, `addCarouselMovers`, `getFerrisCabinPose`), los landmarks, el botín, las rejillas y todas las consultas;
  - `getRiverEdgeCz`, `getWaterFlowAt`, `getSafePromenadeRespawn` y `updateSouthClock`.
- De `maleconSouthLayout.js`, solo lo que usan Central y Norte: `worldToCorridorXZ`, `corridorToWorldXZ`, `sampleRoadProfileCz`, `staggeredTreeFlat`, `groveTreeRadius`, `waterCurrentSpeed` y `southPromenadeBands` con sus tres ayudantes y constantes. Esta última la pide el muro para empalmar con el Sur.
- `resolveSlidingHorizontal` con el `worldHalf` del mapa (hoy Rust usa el del Valle).

**No entra:**
- La Zona Sur (1d-2b) y la unión (1d-2c). `malecon_sur` y `malecon_rio` siguen sin puerto, y la función de WASM devuelve `"{}"` con ellos.
- Lo de la partida: subirse a la rueda (`startFerrisEnter`, `stepFerrisRider`…), `stepCarouselRider`, `riverLedgeExit` y frutas (fase 2).

## Global Constraints

Valen todas las de la 1d-1:
- Paridad significa los mismos bits.
- Los vectores los genera Node desde el `shared/` real, nunca a mano, y el CI los regenera.
- Nada de `f64::sin`, `cos`, `hypot`, `powf`, `round` ni `{:.N}`. Se usan `cocora_math::js` (`hypot(&[..])`, `round`, `floor`, `ceil`, `min`, `max`, `abs`, `to_fixed`, `to_int32`) y `Mulberry32`.
- El orden de las operaciones es el de JS, paréntesis incluidos.
- Comprobaciones en cada tarea: `fmt`, `clippy -D warnings`, `test` y el `build` para `wasm32`.
- No se toca `client/`, `server/` ni `shared/`.
- Los archivos generados llevan su encabezado.
- Nombres y textos en español; archivos nuevos con LF.
- Commit solo cuando Dairo lo pida.
- Las pruebas del Valle y de los escenarios siguen en verde, y `hornearValle.mjs --comprobar` sigue al día.

## Review Focus

- **Semilla del sector.** `createRNG(((seed || DEFAULT_MAP_SEED) ^ salt) >>> 0)`:
  - 0 y NaN pasan a 202699;
  - `^` convierte con `ToInt32`, así que 4294967295 vale −1;
  - las sales son `0x43454e54` (Central) y `0x4e4f5254` (Norte).

  Las cinco semillas están en la Tarea 3 y la sección `lootSpawns` las compara.
- **Claves de los miradores.** `deckCells` usa como clave el texto `${Math.round(pcx / 0.6)},${Math.round(cz / 0.6)}`, y para JS −0 y 0 son la misma clave. En Rust la clave es `(i64, i64)` tomada de `js::round`, nunca los bits del `f64`.
- **`Number(x.toFixed(2))`** en el botín y en `getSafePromenadeRespawn`. Hay casos negativos, −0.00 y mitades exactas: se usa `js::to_fixed` seguido de `parse::<f64>()`. Las consultas de `respawn` lo cubren (Tarea 3).
- **Cilindros en `getGroundHeightAt`.** JS compara `c.minX` de un cilindro, que es `undefined`, así que la comparación da `false` y el cilindro nunca cuenta. En Rust solo cuentan las cajas. Lo cubren las 50 consultas en el centro exacto de colisionadores.
- **Piezas móviles sin reubicar.** `update(t)` cambia la forma de un colisionador ya registrado. `cerca` lo sigue encontrando por su envolvente, no por su sitio nuevo. Las líneas `reloj` y las consultas que siguen cubren eso. Solo el Norte tiene piezas móviles (24 cabinas y 16 del carrusel); en el Central las listas quedan vacías.
- **Mapa que crece sin avisar.** Una clave nueva o una **función** nueva en el mapa de un sector hace fallar `vectoresMalecon.mjs`. Para eso hay listas de claves y de funciones conocidas, que es el menor pendiente de la 1d-1.

---

### Task 1: Datos horneados, huella y vectores del Malecón

**Files:**
- Create: `tools/rust/hornearMalecon.mjs`, `tools/rust/huellaMalecon.mjs`, `tools/rust/vectoresMalecon.mjs`, `rust/cocora-map/src/malecon/mod.rs`, `rust/cocora-map/src/malecon/datos.rs`, `rust/cocora-map/tests/malecon_paridad.rs`
- Modify: `rust/cocora-map/src/datos.rs` (`leer` pasa a `pub(crate)`), `rust/cocora-map/src/lib.rs` (`pub mod malecon;`)
- Generated: `rust/cocora-map/datos/malecon.bin`, `rust/cocora-map/tests/data/datos_malecon.txt`, `tests/data/malecon_<central|norte>_<semilla>.txt` y `tests/data/malecon_geometria.txt`

**Interfaces:**
- Produces (JS):
  - `SECTORES = ['malecon_central', 'malecon_norte']`;
  - `datosMalecon()`, que devuelve `{ sectors, corridorRotY, walkableY, waterY, riverFlowDir, riverCurrentSpeed, extra, railings, config: { SURFACE, BLOCK, GRID_SIZE, DEFAULT_MAP_SEED } }`;
  - `CLAVES_SECTOR`: las 43 claves de datos que hoy trae el mapa de un sector;
  - `FUNCIONES_SECTOR`: las 14 funciones (`getWaterFlowAt`, `getSafePromenadeRespawn`, `getRiverEdgeCz`, `getTerrainHeightAt`, `getGroundHeightAt`, `getTerrainNormalAt`, `getSlopeAt`, `getSurfaceAt`, `getFloorBelowY`, `getTopSolidY`, `isInWater`, `isConcealedInBush`, `findSafeLootPlacement`, `updateSouthClock`);
  - `seccionesSector(map)`, que falla con una clave o una función que no conoce. La sección `movingColliders` es `{ every: every.map((m) => m.col), leaf: leaf.map((m) => m.col) }`;
  - `consultasSector(map)`;
  - `geometriaMalecon()`.
- Produces (Rust):
  - `malecon::datos::{datos_malecon() -> &'static DatosMalecon, DatosMalecon, SectorDatos, Destructible, Ferris, Cabina, Carrusel, GrupoExtra}`;
  - `SectorDatos` lleva `crudo: Valor`, porque su huella es la sección `maleconData`;
  - `DatosMalecon` lleva `surface(nombre) -> u8`, `block() -> Valor`, `grid_size: f64` y `default_seed: f64`.

- [ ] **Step 1: Escribir las herramientas de Node**

  - **`hornearMalecon.mjs`** escribe `malecon.bin` con `codificarDatos(datosMalecon())`, la misma cabecera `CCVALLE1`. También escribe `datos_malecon.txt`: una cabecera más una línea `<clave> <sha>` por clave de primer nivel y por sector. Con `--comprobar` compara sin escribir.
  - **`consultasSector(map)`** usa `createRNG(20261226)` y saca, en este orden:

    | Cuántas | Qué |
    | --- | --- |
    | 50 | `consulta` en el centro exacto de un colisionador al azar, con `y = maxY - 0.5` |
    | 2.950 | `consulta` mezcladas: si `t < 0.4`, cerca de un colisionador (como en la 1d-1); si `t < 0.8`, en la franja del paseo (`cx = u(-235, 235)`, `cz = u(-45, 30)`, `y = u(-3, 8)`, pasados al mundo con `corridorToWorldXZ`); si no, en todo el marco (`u(-worldHalf, worldHalf)` en x y z, `y = u(-5, 40)`) |
    | 200 | `respawn x z = rx ry rz`, con x y z en `u(-worldHalf, worldHalf)` |
    | 40 | `reloj` (ver abajo) |

    - **Formato de `consulta`:** `consulta x y z = g gr f top agua sup ter pend nx ny nz borde fx fz lx ly lz`, donde:
      - `g` = `getGroundHeightAt(x, z)` y `gr` = `getGroundHeightAt(x, z, y)`;
      - `f`, `top`, `agua`, `sup`, `ter`, `pend` y `nx ny nz` son, en ese orden, `getFloorBelowY`, `getTopSolidY`, `isInWater`, `getSurfaceAt`, `getTerrainHeightAt`, `getSlopeAt` y `getTerrainNormalAt`;
      - `borde` = `getRiverEdgeCz(cx del punto)`;
      - `fx fz` = `getWaterFlowAt` con un objeto nuevo;
      - `lx ly lz` = `findSafeLootPlacement(x, y, z)`.
    - **Formato de `reloj`:** `reloj t = sha`, con `sha` = `shaLineas(huella(seccionMoviles, 'movingColliders'))` después de `map.updateSouthClock(t)`. Los tiempos son once fijos (`0, 0.05, 1, 2.5, 10, 33.3, 60, 125.75, 600, 3599.9, 86400`) y 29 con `u(0, 7200)`. Al final, `updateSouthClock(0)`.
  - **`vectoresMalecon.mjs`:**
    - calcula **primero** las secciones y **después** las consultas, porque el reloj mueve colisionadores;
    - escribe `malecon_<sector>_<semilla>.txt` para las cinco semillas, con el mismo formato de la 1d-1 (para 202699, también las líneas de consulta);
    - con `--detalle`, escribe las trazas en `tests/data/trazas/`;
    - en el modo `geometria`, escribe `malecon_geometria.txt`, con 300 casos de cada una de:
      - `sampleRoadProfileCz` sobre los perfiles de cada sector;
      - `staggeredTreeFlat` (los arreglos enteros, por SHA);
      - `groveTreeRadius`, `waterCurrentSpeed` (con NaN y negativos) y `southPromenadeBands(cx).railCenter`;
      - `riverWallCz` (central y norte) y `riverWallPosts` (por SHA y conteo);
      - `ferrisPlatformStrips`, `carouselDeckStrips` y `getFerrisCabinPose` (24 cabinas × 20 tiempos);
      - `railingBoxPosts` (por SHA).

- [ ] **Step 2: Escribir la prueba que falla** `datos_de_malecon_iguales_que_node` en `malecon_paridad.rs`. Arma el `Valor` de cada clave desde `datos_malecon()` y compara su SHA con `datos_malecon.txt`. Comprueba también que `crudo` de cada sector dé el SHA del sector.

- [ ] **Step 3: Correrla.** Run: `cargo test --locked -p cocora-map --test malecon_paridad datos`. Expected: FAIL («unresolved import cocora_map::malecon»).

- [ ] **Step 4: Implementar `malecon/datos.rs`** con `OnceLock` sobre `include_bytes!("../../datos/malecon.bin")`, igual que `datos.rs`. Con un dato que falta, panic con el nombre de la clave y «corre node tools/rust/hornearMalecon.mjs».

- [ ] **Step 5: Correrla.** Expected: PASS. Además, `node tools/rust/hornearValle.mjs --comprobar` sigue al día.

### Task 2: Geometría común del corredor, el muro y las atracciones

**Files:**
- Create: `rust/cocora-map/src/malecon/corredor.rs`, `muro.rs`, `atracciones.rs`
- Test: `rust/cocora-map/tests/malecon_paridad.rs` (`geometria_igual_que_node`)

**Interfaces:**
- Consumes: `datos_malecon()` (Task 1).
- Produces:
  - **`corredor`:**
    - `a_corredor(wx, wz) -> (f64, f64)` es `worldToCorridorXZ`;
    - `a_mundo(cx, cz) -> (f64, f64)` es `corridorToWorldXZ`;
    - `perfil_cz(perfil: &[[f64; 2]], cx) -> f64` es `sampleRoadProfileCz`, con la rama de perfil vacío;
    - `escalonar(flat: &[f64]) -> Vec<f64>` es `staggeredTreeFlat`;
    - `radio_arbol(variante: usize, escala, alto_modelo) -> f64` es `groveTreeRadius`;
    - `velocidad_corriente(dist) -> f64` es `waterCurrentSpeed`;
    - `franjas_sur(cx) -> FranjasSur` es `southPromenadeBands` (por ahora solo `rail_center`, más lo que ya cae al calcularlo).
  - **`muro`:** `muro_cz(sector: Clave, cx) -> Option<f64>`, `postes_muro(sector, desde, hasta) -> Vec<(f64, f64, f64)>` y `RIVER_WALL`. La línea del muro se calcula una vez (`OnceLock`).
  - **`atracciones`:** `pose_cabina(&Ferris, i: usize, t) -> PoseCabina { x, y, z, floor_y, rider_y, angle }`, `losa_rueda(&Ferris) -> Vec<[f64; 4]>`, `disco_carrusel(&Carrusel) -> Vec<[f64; 4]>` y `CAROUSEL_HORSES`.

- [ ] **Step 1: Escribir la prueba que falla** `geometria_igual_que_node`. Lee `malecon_geometria.txt` y compara cada línea con la salida de Rust, diciendo el caso que difiere.
- [ ] **Step 2: Correrla.** Expected: FAIL (no compila).
- [ ] **Step 3: Implementar los tres módulos.** Detalles:
  - `staggeredTreeFlat` usa `js::sin` con argumentos grandes y `h - floor(h)`;
  - en `wallLine`, el arreglo se llena con `Infinity` y se arrastra el anterior;
  - el empalme con el Sur usa `perfil_cz(roadProfile del sur, 580) + franjas_sur(580).rail_center + 6.06`;
  - `riverWallCz` acota con `cz.len() - 1.001`;
  - `riverWallPolyline` es la simplificación con pila, en el mismo orden de `pop` y `push`.
- [ ] **Step 4: Correrla.** Expected: PASS.

### Task 3: Sectores Central y Norte

**Files:**
- Create: `rust/cocora-map/src/malecon/sector.rs`, `rust/cocora-map/src/malecon/moviles.rs`
- Modify: `rust/cocora-map/src/malecon/mod.rs`, `rust/cocora-map/src/espacial.rs` (`colisionador_mut`), `rust/cocora-map/src/deslizar.rs` (parámetro `world_half`; el Valle pasa `WORLD_HALF`) y quien llama a `deslizar_horizontal`
- Test: `malecon_paridad.rs` (`central_igual_que_node`, `norte_igual_que_node`)

**Interfaces:**
- Consumes: Tasks 1 y 2; `IndiceColisiones`, `RejillaExclusion::nueva(8.0)` (el tamaño por omisión de `SpatialExclusionGrid`), `Meta::Objeto`, `deslizar_horizontal` y `hash_mapa`, `hx` y `bandera`.
- Produces:
  - `malecon::{IdSector { Central, Norte }}`, con `map_id()` y `desde(&str) -> Option<IdSector>` (que devuelve `None` con `malecon_sur` y `malecon_rio`);
  - `Sector::generar(id, seed: f64) -> Sector`;
  - `Sector::{secciones(&self) -> Vec<(String, Valor)>, consultas(&mut self) -> Vec<String>, huella(&mut self) -> (BTreeMap<String, String>, String)}`. `huella` calcula las secciones **antes** que las consultas;
  - los métodos de consulta: `suelo(wx, wz, ref_y: Option<f64>)`, `piso_bajo`, `cima_solida`, `en_agua`, `superficie`, `terreno`, `borde_rio(cx)`, `corriente(wx, wz) -> (f64, f64)`, `respawn_seguro(wx, wz) -> (f64, f64, f64)`, `botin_seguro(wx, wy, wz) -> (f64, f64, f64)` y `mover_reloj(t)`;
  - `moviles::Moviles { every: Vec<(usize, Pieza)>, leaf: Vec<(usize, Pieza)> }`, con `update(&mut IndiceColisiones, t, angle)`. `Pieza` es un enum (`Cabina { i, r, alto }`, `Caballo { k }` y `Barra { k }`), no una clausura.

- [ ] **Step 1: Escribir las pruebas que fallan** `central_igual_que_node` y `norte_igual_que_node`. Usan el mismo `comparar` de `escenarios_paridad.rs`, pasado a un módulo común `tests/comun/mod.rs` que comparten las dos pruebas.
- [ ] **Step 2: Correrlas.** Expected: FAIL (no compila).
- [ ] **Step 3: Implementar.** Tres reglas que no salen de las firmas:
  - el orden de alta de los colisionadores es el de JS: extras, barandas, miradores, muro, `staticBoxes`, puente, palmas, mangles, cajas y cilindros extra, losa de la rueda, disco del carrusel, destructibles y sus paredes, y piezas móviles (cabinas 1 a 24, luego caballo y barra por cada `k`);
  - `movers.update(0, 0)` corre antes de los landmarks;
  - los `meta` son `{ riverWall: true }`, `{ treeId }`, `{ destructibleId }` y `{ moving: { env }, ride, index }`.
- [ ] **Step 4: Correrlas.** Expected: PASS en las cinco semillas. Si no, `--detalle` dice la primera hoja distinta.
- [ ] **Step 5: Mutación de control.** Cambia el radio del muro y el orden de cabina y caballo; mira que falle en la hoja esperada y restaura. Anótalo en el registro.
- [ ] **Step 6: Medir.** `Sector::generar` de cada sector contra `generateMaleconMap` de Node ya calentado (mediana de 10, `--release`, semilla 202699). Anótalo en el registro.

### Task 4: WASM desde Node, CI y documentación

**Files:**
- Modify: `rust/cocora-wasm/src/lib.rs`, `test/cocoraWasm.test.js`, `.github/workflows/rust.yml`, `docs/MIGRACION_RUST.md`, `CLAUDE.md`, `CAMBIOS.md`, `rust/README.md` y `.claude/skills/cocora-rust-paridad/SKILL.md` (agrega el Malecón a la tabla de crates)

**Interfaces:**
- Produces: `#[wasm_bindgen] pub fn malecon_sector_huella(seed: f64, map_id: &str) -> String`, con la forma de `escenario_huella_mapa`. Devuelve `"{}"` con cualquier id que no sea Central o Norte.

- [ ] **Step 1: Escribir la prueba que falla** «cocora-wasm: los sectores Central y Norte del Malecón son iguales a los de generateMaleconMap», con 202699 y 4294967295. Comprueba también `malecon_sector_huella(7, 'malecon_sur') === '{}'`.
- [ ] **Step 2: Correrla.** Run: `npm run wasm && node --test test/cocoraWasm.test.js`. Expected: FAIL («is not a function»).
- [ ] **Step 3: Implementar la función.**
- [ ] **Step 4: Correrla.** Expected: 8/8 PASS.
- [ ] **Step 5: CI y documentación.**
  - **CI:** agregar a `paths` `shared/map/malecon*.js`, `shared/map/ferrisRide.js`, `shared/fruitTrees.js` y `shared/map/maleconSouthLayout.js`; y los pasos `hornearMalecon.mjs --comprobar` y `vectoresMalecon.mjs --detalle`.
  - **`MIGRACION_RUST.md`:** partir la fila 1d-2 en 1d-2a (hecha), 1d-2b y 1d-2c; agregar la sección «Fase 1d-2a»; actualizar el estado.
  - **`CLAUDE.md`:** una fila «Malecón en Rust», con las herramientas y `cargo test`.
  - **`CAMBIOS.md`:** sección 25.
  - **`rust/README.md`:** los dos comandos.
- [ ] **Step 6: Verificación final.**
  - En `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`.
  - `npm run wasm && node --test test/cocoraWasm.test.js`, `npm run lint` y los tres `--comprobar` (Valle, escenarios y Malecón).
  - Expected: todo en verde; los vectores vueltos a generar quedan iguales; `git status` no muestra cambios en `client/`, `server/` ni `shared/`.
