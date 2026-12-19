# Fase 1c-1 de la migración a Rust: estructuras del Valle y `getGroundHeightAt` — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Portar a `rust/cocora-map` la sección de estructuras del Valle del Cocora (`buildStructuresSteps` de `shared/map/buildings.js`, con `eraStructures.js`, `destructibleHouses.js` y sus ayudantes), los índices espaciales de `shared/spatial.js` y `getGroundHeightAt`, de modo que el estado del mapa al salir de las estructuras sea idéntico bit a bit al de Node. Los datos grandes se hornean a binario.

**Architecture:** Un `Contexto` de Rust reproduce el `ctx` de JS después de `buildTerrain`: el `Terreno` de la 1b, la rejilla de exclusión con los senderos, el índice de colisionadores y la lista de botín. `estructuras::construir` lo recorre en las mismas secciones y el mismo orden que `buildStructuresSteps`. La paridad se mide de tres maneras:
- una **huella canónica** por sección, con texto normalizado y números en hexadecimal, que Node y Rust escriben igual;
- una **traza** ordenada de cada mutación (colisionador, nivelado, exclusión, botín), que dice dónde está la primera diferencia;
- **etapas**, una por cada `yield` del generador de JS.

**Tech Stack:** Rust 1.100 (nativo y `wasm32-unknown-unknown`), `cocora-math`, `cocora-map` de la 1b, `sha2` (pruebas), `wasm-bindgen =0.2.130`; Node 24 con `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md) («Fase 1b», sobre todo la «División de la fase 1», y «Paridad y pruebas»). Sigue a [2026-12-19-fase1b-terreno-valle.md](2026-12-19-fase1b-terreno-valle.md).

## Alcance

La 1c («Valle: estructuras, props, `getGroundHeightAt` y datos horneados a binario; salida: hash del mapa completo») se divide en dos planes, cada uno con su propia salida comprobable:

| Plan | Qué | Salida |
| --- | --- | --- |
| **1c-1 (este)** | `spatial.js`, `buildStructuresSteps` completo (cuevas, puentes, plaza y árbol de Navidad, campamento, ruinas, monumento, cráter, helicóptero, `eraStructures`, `destructibleHouses`, acantilados), `getGroundHeightAt` y `evaluateBridgeHeight`; datos de las estructuras horneados a binario | Huella del `ctx` al salir de las estructuras igual a la de Node en 5 semillas |
| 1c-2 (siguiente) | `props.js` (con `rockShape.js` y `natureColliders.js`) y las consultas de `assembleMap` (`getFloorBelowY`, `getTopSolidY`, `isInWater`, `isConcealedInBush`, `findSafeLootPlacement`) | Huella del mapa completo igual a la de Node: la salida de la 1c |

Datos que hoy describen la 1c-1, en el mapa 202699:
- 34.946 colisionadores en total; de ellos, unos 33.000 salen de las estructuras: 21.419 trozos de casa, 11.531 de las edificaciones de época, 105 puertas y 44 ventanas.
- 13 edificaciones de época, 9 casas destructibles y 2 puentes.
- `buildings` siempre queda vacío: los edificios hechos por código se quitaron. La herramienta de vectores falla si alguien vuelve a llenarlo.

## Global Constraints

- **Paridad significa los mismos bits.**
  - Números: `f64::to_bits()`. Mallas: bytes en little-endian. Textos y booleanos: iguales.
  - Comparación por SHA-256 de cada sección de la huella.
- **Vectores, huellas y trazas los genera Node** desde el `shared/` real y van a `rust/cocora-map/tests/data/`. Nunca se escriben a mano. El CI los vuelve a generar antes de `cargo test`, como en la 1b.
- **Funciones de JS:**
  - Prohibidos `f64::sin`, `f64::cos`, `f64::hypot`, `f64::powf`, `f64::round` y el formateo `{:.N}` de Rust para redondear.
  - Se usan `cocora_math::js` y `cocora_math::Mulberry32`.
  - `Number(x.toFixed(n))` se porta con `js::to_fixed` (Task 2).
  - `| 0`, `>>> 0` y `<<` se portan con `js::to_int32` y `js::to_uint32` sobre el `f64` de JS, en el mismo orden.
- **Malla:** las escrituras directas en `heightGrid` se convierten con `as f32` y las lecturas con `f64::from`, igual que en la 1b.
- **Orden de las operaciones:** el de JS. Rust no reasocia ni contrae a FMA.
- **Comprobaciones en cada tarea:** `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked` y `cargo build --locked --target wasm32-unknown-unknown -p cocora-map -p cocora-wasm`.
- **No cambia el juego:** no se toca ningún archivo de `client/`, `server/` ni `shared/`.
- **Archivos generados:** llevan el encabezado «no editar a mano» y el comando que los regenera. La herramienta tiene un modo `--comprobar` que ignora el fin de línea (CRLF o LF).
- **Estilo:** comentarios, nombres y textos en español; archivos nuevos con LF. Commit solo cuando Dairo lo pida.

## Review Focus

- **`Number(x.toFixed(3))`** (más de 10 sitios: puentes, árbol, monumento, cráter, helicóptero, casas). En un empate decimal JS elige el número mayor, mientras que el formateo de Rust redondea al par. Task 2 compara `js::to_fixed` con vectores que incluyen empates exactos (`1.0625`, `-1.0625`, `2.5e-3`, `0.0005` y similares), negativos y valores grandes.
- **Generadores propios de las estructuras.** `eraStructures` siembra con `(seed ?? 1) * 2654435761 >>> 0` y `destructibleHouses` con `(seed * 2246822519 + 97) >>> 0`. Con semillas grandes, el producto en `f64` pasa de 2^53 y se redondea antes de `ToUint32`. Rust debe multiplicar en `f64` y luego aplicar `js::to_uint32`. Task 5 y Task 6 usan las semillas 0 y 4294967295.
- **Orden de los resultados de `queryNear`.** `findLootSpots` de las casas recorre lo que devuelve, en ese orden. Ese orden depende de las celdas, las marcas (`_stamps`) y la rejilla fina. Task 2 compara listas completas de identificadores, en orden, en consultas que cruzan celdas negativas y cajas finas.
- **Objetos compartidos.**
  - Varios colisionadores comparten el mismo objeto `meta`. `addOrientedBox` cambia `c.meta` después de crear la caja.
  - Las puertas y las ventanas guardan el mismo colisionador que `allColliders`.
  - Rust usa índices; la huella los escribe en línea, como `JSON.stringify` de JS.
  - Hay que distinguir `meta: null` de `meta: {}`.
  - Task 1 define cómo se escribe cada caso y Task 6 lo compara.
- **`Math.round` sobre medios.** Aparece en `surfaceHeights`, en `quarterOf` y en `gridFor`. Los cuartos de vuelta salen de `rotY / (π/2)`, que puede caer en `x.5` con error de redondeo. Rust usa `js::round`. Task 6 compara `surfaceHeights` por hash en las 5 semillas.

---

### Task 1: Huella canónica, traza y datos horneados a binario

**Files:**
- Create:
  - `tools/rust/huellaValle.mjs`: biblioteca y CLI de la huella y la traza.
  - `rust/cocora-map/src/huella.rs`
  - `rust/cocora-map/src/datos.rs`: lector del binario.
  - `rust/cocora-map/datos/estructuras.bin`: generado.
  - `rust/cocora-map/tests/huella_paridad.rs`
  - `rust/cocora-map/tests/data/huella_muestras.txt`
- Modify:
  - `tools/rust/hornearValle.mjs`: escribe también el binario; `--comprobar` lo compara byte a byte.
  - `rust/cocora-map/src/lib.rs`
  - `.github/workflows/rust.yml`: la regeneración pasa a `vectoresValle.mjs rio terreno nivelar estructuras`.

**Interfaces:**
- **Huella (formato, igual en Node y en Rust):**
  - Una línea por valor hoja: `<ruta> <tipo> <valor>`.
  - Ruta: claves unidas por `.` e índices con `[i]`, por ejemplo `colliders[12].meta.key`.
  - Tipos:
    - `n` (número): 16 dígitos hexadecimales de los bits del `f64`.
    - `s` (texto): JSON del texto.
    - `b` (booleano): `0` o `1`.
    - `z`: `null`.
    - `o` / `a`: objeto o arreglo vacío. Se escribe solo si no tiene hijos, para que `{}` y `[]` dejen rastro.
  - Las claves de un objeto van en orden UTF-16, como `Object.keys(...).sort()`. Un `Map` se escribe como objeto con su clave en texto.
  - Los arreglos tipados se escriben como `<ruta> t <tipo> <sha256 de los bytes LE>`, con `f32`, `u8` o `i32`.
  - `-0` es el número `8000000000000000`. `undefined` no se escribe.
  - Cada sección (una clave del `ctx`) se resume en SHA-256 de sus líneas unidas con `\n`.
- **`huellaValle.mjs` exporta:**
  - `huella(valor): string[]`: las líneas.
  - `huellaPorSeccion(obj, claves): Record<string, string>`: el SHA-256 de cada sección.
  - `seccionesEstructuras(ctx)`: el objeto que se compara al salir de las estructuras. Las claves de JS son:
    - `heightGrid`, `surfaceGrid`, `surfaceHeights`;
    - `colliders`, como `allColliders` en orden;
    - `exclusion`, como `{ buckets: Map, large }`;
    - `lootSpawns`, `caves`, `bridges`, `logPiles`, `ruins`;
    - `eraStructures`, `destructibleHouses`, `doors`, `windows`;
    - `cocoraMonument`, `helicopterWreck`, `christmasTree`, `blastCrater`;
    - `craterX`, `craterZ`, `craterInnerR`;
    - `fixedEraStructures`.
- **`cocora_map::huella`:**
  - `pub struct Huella`, que junta las líneas y ordena las claves al cerrar cada objeto.
  - `pub trait AHuella { fn huella(&self, h: &mut Huella, ruta: &str); }`.
  - `Huella::{num, texto, booleano, nulo, objeto, arreglo, tipado_f32, tipado_u8}`.
  - `pub fn sha_seccion(lineas: &[String]) -> String`.
- **Traza (formato):** una línea por mutación, en el orden en que ocurre.
  - `caja <tag> <minX> <maxX> <minY> <maxY> <minZ> <maxZ> <walkableTop> <fine>`
  - `cilindro <tag> <x> <z> <r> <minY> <maxY>`
  - `nivelar <cx> <cz> <halfW> <halfD> <targetY> <blendMargin> <raiseOnly> <surf|-1>`
  - `exclusion <x> <z> <r>`
  - `botin <x> <y> <z> <preferredType|-> <onFlatStructure>`
  - Números en hexadecimal. `meta` no entra en la traza; lo cubre la huella.
- **Datos (`cocora_map::datos`):**
  - `pub fn estructuras() -> &'static DatosEstructuras`, que lee `include_bytes!("../datos/estructuras.bin")` una sola vez (`OnceLock`).
  - `DatosEstructuras` trae:
    - `proxy`: `ERA_COLLISION_PROXY`, con `cell`, `y_step`, `gap` y `modelos: Vec<(String, ModeloProxy)>` en el orden de JS. `ModeloProxy` tiene `boxes: Vec<i32>` y `Option<Vec<f64>>` para `treads`, `cylinders`, `roots`, `carves` y `walls`.
    - `casas`: `CASAS_3D`, con `dims`, `doors` y `windows`, cada uno en el orden de JS.
    - `puentes`: `PUENTES_3D`.
    - `eventos`: `EVENTOS_3D`.
- **Formato del binario:**
  - Little-endian; cabecera `b"CCVALLE1"`.
  - Textos: `u32` de largo más UTF-8.
  - Listas: `u32` de largo más los elementos.
  - Números: `f64`. Las cajas del proxy: `i32`.
  - Cada opcional lleva antes un `u8` de presencia.
  - Las secciones van en el orden `proxy`, `casas`, `puentes`, `eventos`.

- [ ] **Step 1: Prueba que falla.** `huella_paridad.rs::huella_igual_que_node`.
  - Lee `huella_muestras.txt`, que escribe `node tools/rust/huellaValle.mjs muestras`.
  - El archivo trae tres valores: un objeto con claves desordenadas, `-0`, `null`, `{}`, `[]`, textos con comillas y tildes, un `Map` con claves numéricas y un `Float32Array`; un colisionador de caja con `meta` compartido; y uno de cilindro.
  - Rust arma los mismos valores con `Huella` y compara línea a línea.
  - Correr `cargo test --locked -p cocora-map --test huella_paridad`. Expected: no compila.
- [ ] **Step 2: Implementar** `huella.rs` y el modo `muestras` de la herramienta. Correr. Expected: PASS.
- [ ] **Step 3: Prueba que falla.** `huella_paridad.rs::datos_iguales_que_node`.
  - `huellaValle.mjs datos` escribe `tests/data/datos_estructuras.txt` con la huella de los cuatro objetos de datos.
  - Rust la escribe desde `datos::estructuras()` y compara.
  - Expected: no compila.
- [ ] **Step 4: Implementar** el binario en `hornearValle.mjs` y el lector `datos.rs`. Correr la prueba y `node tools/rust/hornearValle.mjs --comprobar`. Expected: PASS y código 0. Anotar el tamaño del binario frente a los 380 KB de los `.data.js`.

### Task 2: Índices espaciales, ayudantes geométricos y `js::to_fixed`

**Files:**
- Create:
  - `rust/cocora-map/src/espacial.rs`
  - `rust/cocora-map/src/ayudantes.rs`: `orientedBox`, `footprint`, `collisionProxy`, `quarterTurnRect` y `bridgeSectionOfX`/`bridgeSectionCuts`.
  - `rust/cocora-map/tests/espacial_paridad.rs`
  - `rust/cocora-map/tests/data/espacial.txt`
- Modify:
  - `rust/cocora-math/src/js.rs` (`to_fixed`)
  - `tools/rust/vectoresMath.mjs`: casos `to_fixed`.
  - `rust/cocora-math/tests/js_paridad.rs`
  - `tools/rust/vectoresValle.mjs`: modo `espacial`.

**Interfaces:**
- `cocora_math::js::to_fixed(x: f64, digitos: u32) -> f64`: el resultado de `Number(x.toFixed(d))`, para |x| < 1e21 y 0 ≤ d ≤ 20.
  - En JS, `toFixed` elige el entero `n` más cercano a `x·10^d` a partir del valor binario exacto; en un empate exacto, el mayor. El signo se trata aparte: `-x.toFixed` es `-(|x|.toFixed)`.
  - Se implementa con aritmética exacta sobre la mantisa (`u128` o un entero grande propio), no con `{:.N}`.
  - Para |x| ≥ 1e21 devuelve `x`.
- `cocora_map::espacial`:
  - `pub enum Forma { Caja { min_x, max_x, min_y, max_y, min_z, max_z: f64 }, Cilindro { x, z, r, min_y, max_y: f64 } }`.
  - `pub struct Colisionador { pub forma: Forma, pub walkable_top: bool, pub tag: &'static str, pub enabled: bool, pub meta: MetaId }`. `MetaId` es un índice a una tabla de `Meta` del índice, o `None` para `null`.
  - `pub enum Meta { Vacio, Era { era: f64, key: String, bridge: Option<f64>, section: Option<f64> }, Casa { house: f64, cell: f64 }, Puerta { door_id: String }, Ventana { window_id: String } }`.
  - `pub struct IndiceColisiones`:
    - `nuevo(cell_size, fine_cell_size)`.
    - `agregar_caja(..., walkable_top, tag, meta: Option<MetaId>, fine: bool) -> usize`.
    - `agregar_cilindro(x, z, r, min_y, max_y, tag, meta) -> usize`.
    - `nuevo_meta(Meta) -> MetaId`.
    - `poner_meta(id, MetaId)`.
    - `cerca(x, z, radio, radio_fino) -> Vec<usize>`, en el orden exacto de `queryNear`.
    - `segmento_xz(x0, z0, x1, z1) -> Vec<usize>`.
    - `todos() -> &[Colisionador]`.
  - `pub struct RejillaExclusion`: `nueva(cell_size)`, `puede_colocar(x, z, r) -> bool`, `registrar(x, z, r)`; los cubos se guardan con su clave de `_key`.
  - Las dos estructuras implementan `AHuella` con la misma forma que `seccionesEstructuras`.
- `cocora_map::ayudantes`:
  - `caja_orientada(idx, cx, cz, half_x, half_z, yaw, min_y, max_y, walkable, tag) -> Vec<usize>`
  - `rango_alturas_huella(&Terreno, x, z, half_x, half_z) -> (f64, f64)`
  - `cuarto_de_vuelta(rot_y, x0, x1, z0, z1) -> [f64; 4]`
  - `colocar_proxy(cell, y_step, boxes: &[i32], x, y, z, rot_y, emit: impl FnMut(f64, f64, f64, f64, f64, f64))`
  - `tramo_de_x(cx, len, x) -> usize`
  - `cortes_de_tramos(cx, len) -> Vec<f64>`

- [ ] **Step 1: Vectores.** `vectoresValle.mjs espacial` escribe `espacial.txt`.
  - Una secuencia fija de 3.000 operaciones con `createRNG(20261221)`:
    - cajas normales y finas, cilindros y `register`;
    - coordenadas en ±400, para que haya celdas negativas;
    - radios grandes (> 6) para `large`.
  - Las operaciones se intercalan con consultas `queryNear` (con y sin `fineRadius`), `querySegmentXZ` y `canPlace`, que anotan la lista de identificadores en orden o el booleano.
  - Al final, la huella de los dos índices.
  - También 500 casos de cada ayudante.
  - En `math.txt`, 2.000 casos de `to_fixed`: con d de 0 a 6; empates exactos construidos como `k/2^m`; negativos; `-0`; y valores cerca de 1e21.
- [ ] **Step 2: Pruebas que fallan.**
  - `espacial_paridad.rs`:
    - `indices_iguales_que_node` aplica las mismas operaciones y compara cada respuesta y la huella final.
    - `ayudantes_iguales_que_node`.
  - `js_paridad.rs`: `to_fixed` entra en el `match`.
  - Expected: no compila.
- [ ] **Step 3: Implementar.** Correr `cargo test --locked -p cocora-math -p cocora-map`. Expected: PASS, 0 diferencias.

### Task 3: `Contexto`, cuevas, puentes, `evaluateBridgeHeight` y `getGroundHeightAt`

**Files:**
- Create:
  - `rust/cocora-map/src/contexto.rs`
  - `rust/cocora-map/src/estructuras/mod.rs`
  - `rust/cocora-map/src/estructuras/cuevas.rs`
  - `rust/cocora-map/src/estructuras/puentes.rs`
  - `rust/cocora-map/tests/estructuras_paridad.rs`
  - `rust/cocora-map/tests/data/estructuras_<seed>.txt`
- Modify: `tools/rust/vectoresValle.mjs` (modo `estructuras` y opción `--traza`), `.gitignore` (`rust/cocora-map/tests/data/trazas/`)

**Interfaces:**
- `pub struct Contexto`, con el estado del `ctx` de JS después de `buildTerrain(seed)`:
  - `seed: f64`, `terreno: Terreno`, `surface_heights: Vec<u8>` (320 × 320);
  - `colisiones: IndiceColisiones` con `(10, 2)`;
  - `exclusion: RejillaExclusion` con `(8)`, con los senderos ya registrados igual que en `terrain.js`;
  - `botin: Vec<Botin>`, `traza: Option<Vec<String>>`.
- `Contexto::nuevo(seed: f64, con_traza: bool) -> Contexto`.
- `Contexto::nivelar(...)`: llama a `Terreno::nivelar_plataforma` y anota `nivelar` en la traza.
- Los métodos de `IndiceColisiones` y `RejillaExclusion` se llaman a través de `Contexto`, que anota la traza.
- `pub struct Puente`: los campos de `bridges[i]` de JS, con `profile: Vec<f64>` y `broken: Vec<bool>`.
- `pub struct Cueva`.
- `pub struct EraFija { key, x, y, z, rot_y, bridge: Option<usize> }`: es `fixedEraStructures`.
- `pub struct Estructuras { caves, bridges, fixed_era: Vec<EraFija>, log_piles, ruins, era_structures, destructible_houses, doors, windows, cocora_monument, helicopter_wreck, christmas_tree, blast_crater, crater_x, crater_z, crater_inner_r }`. Los campos de las tareas siguientes empiezan vacíos.
- `pub fn construir(ctx: &mut Contexto, etapa: &mut dyn FnMut(u32, &Contexto, &Estructuras)) -> Estructuras`. Llama a `etapa` en los mismos puntos que los `yield` de `buildStructuresSteps`:
  - `0` al empezar;
  - `1` después de las cuevas;
  - `2` después de los puentes;
  - `3` después de la plaza;
  - `4` después del campamento.
- `impl Estructuras { pub fn altura_puente(&self, wx, wz) -> Option<f64> }`: es `evaluateBridgeHeight`.
- `pub fn altura_suelo(ctx: &Contexto, e: &Estructuras, wx, wz, ref_y: Option<f64>) -> f64`: es `getGroundHeightAt` con `buildings` vacío.

- [ ] **Step 1: Vectores.** `vectoresValle.mjs estructuras` escribe, para las semillas 0, 7, 12345, 202699 y 4294967295, el archivo `estructuras_<seed>.txt`.
  - La herramienta arma `ctx = { seed, ...buildTerrain(seed) }`.
  - Envuelve `colliders.addBox`, `addCylinder` y `adopt` (solo la llamada de fuera), `exclusion.register`, `ctx.levelRectPlatform` y `ctx.addLootSpawn` para escribir la traza.
  - Recorre `buildStructuresSteps(ctx)` y, en cada `yield`, escribe `etapa <n>`, el número de líneas de traza hasta ahí, el SHA-256 de la traza hasta ahí y la huella por sección.
  - Con la etapa final escribe la huella completa de `seccionesEstructuras(ctx)` y el SHA de la traza entera.
  - La traza completa (unas 33.000 líneas, varios MB) no va a git. Con `--traza`, la herramienta la escribe en `tests/data/trazas/<seed>.txt`, que está en `.gitignore`. El CI la genera.
  - Para 202699 agrega 3.000 líneas `suelo <wx> <wz> <refY|-> <resultado>`. Los puntos caen sobre los puentes, los tramos rotos, sus rampas y el resto del mapa, con `refY` ausente, por debajo y por encima del tablero.
  - Falla si `ctx.buildings.length !== 0`.
- [ ] **Step 2: Pruebas que fallan** en `estructuras_paridad.rs`.
  - `etapas_iguales_que_node(semilla)` compara la huella de cada etapa hasta la última que ya exista en Rust. La lista vive en la constante `ETAPAS_PORTADAS`, que esta tarea deja en `[0, 1, 2]` y las siguientes amplían.
  - `traza_igual_que_node` compara, en las 5 semillas, el SHA de la traza de Rust con el de cada etapa ya portada. Si el archivo de `trazas/` existe, compara línea a línea hasta donde llegue Rust y muestra la primera diferencia con 5 líneas de contexto. Si no existe, el mensaje de fallo dice que se corra `vectoresValle.mjs estructuras --traza`.
  - `suelo_igual_que_node`.
  - Expected: no compila.
- [ ] **Step 3: Implementar** `Contexto::nuevo` (incluidos los senderos en la exclusión, como las líneas 388–394 de `terrain.js`), las cuevas (sección 2) y los puentes (sección 3: `shapeBridgeLand`, `fixedEraStructures` con `js::to_fixed(modelY, 3)`, `evaluateBridgeHeight` y la parte de puentes de `getGroundHeightAt`).
- [ ] **Step 4:** Correr `cargo test --locked -p cocora-map --test estructuras_paridad`. Expected: PASS en las etapas 0–2 de las 5 semillas, traza igual hasta el fin de la sección de puentes y 0 diferencias en `suelo`.

### Task 4: Plaza y árbol de Navidad, campamento, ruinas, monumento, cráter y helicóptero

**Files:**
- Create: `rust/cocora-map/src/estructuras/poblado.rs` y `rust/cocora-map/src/estructuras/accidente.rs` (cráter y helicóptero)
- Modify: `rust/cocora-map/src/estructuras/mod.rs` y `tests/estructuras_paridad.rs` (`ETAPAS_PORTADAS = [0, 1, 2, 3, 4]`)

**Interfaces:**
- Consumes: Task 3 (`Contexto`, `Estructuras`, `construir`), Task 2 (`caja_orientada`, `js::to_fixed`) y `datos::estructuras().eventos`.
- Produces: `christmas_tree`, `log_piles`, `ruins`, `cocora_monument`, `blast_crater`, `crater_*` y `helicopter_wreck` llenos en `Estructuras`, y el `EraFija` del árbol.

- [ ] **Step 1:** Ampliar `ETAPAS_PORTADAS` y correr la prueba. Expected: FAIL en las etapas 3 y 4.
- [ ] **Step 2: Implementar** las secciones 4, 5 y 5B de `buildings.js` hasta la línea anterior a `placeEraStructures`: `growRootMounds`, la plaza nivelada, el botín de la plaza, el campamento, las ruinas, el monumento, el cráter y el helicóptero, con sus colisionadores y su botín.
- [ ] **Step 3:** Correr. Expected:
  - PASS en las etapas 0–4 de las 5 semillas.
  - En `traza_igual_que_node`, la traza de Rust coincide con la de Node hasta la primera línea que viene de `placeEraStructures`, que se reconoce porque `tag` es `era_structure`.

### Task 5: Edificaciones de época (`placeEraStructures`)

**Files:**
- Create: `rust/cocora-map/src/estructuras/epoca.rs`
- Modify: `rust/cocora-map/src/estructuras/mod.rs`

**Interfaces:**
- Consumes:
  - `datos::estructuras()`: `proxy`, `casas` y `puentes`.
  - `colocar_proxy`, `caja_orientada`, `rango_alturas_huella` y `cortes_de_tramos`.
  - `Contexto::nivelar`.
- Produces:
  - `Estructuras::era_structures: Vec<EraEstructura { key, x, y, z, rot_y, w, h, d, bridge: Option<usize> }>`.
  - `pub fn tamano_era(key: &str) -> (f64, f64, f64)`, que es `eraStructureSize`.
  - Las constantes de `eraStructures.js` que usa el código: `ERA_STRUCTURE_MODELS`, `ERA_PROXY_PARTS`, `ERA_COLLISION_CARVES`, `ERA_LOOT`, `PROXY_WALKABLE_THICKNESS` y `PARTS_WALKABLE_THICKNESS`. Se copian en Rust con un comentario que remite a la línea de JS; las cubre la huella.

- [ ] **Step 1:** La traza de Node (`--traza`) ya contiene esta sección. Correr `traza_igual_que_node`. Expected: falla en la primera línea `era_structure`.
- [ ] **Step 2: Implementar** `placeEraStructures`:
  - las colocaciones fijas (puentes con tramos cortados y su `meta`, y las piezas del árbol: cilindros y peldaños con `meta` puesto después de crear la caja);
  - el generador propio, sembrado con `js::to_uint32((seed ?? 1) · 2654435761)` en `f64`;
  - los recortes (`subtractBox`) y el botín.
- [ ] **Step 3:** Correr. Expected: la traza coincide hasta la primera línea de `placeDestructibleHouses`, que es el primer `nivelar` después de la última `era_structure`, en las 5 semillas. La comparación por SHA de la sección de `eraStructures` también pasa.

### Task 6: Casas destructibles, acantilados y salida de la 1c-1

**Files:**
- Create: `rust/cocora-map/src/estructuras/casas.rs`
- Modify:
  - `rust/cocora-map/src/estructuras/mod.rs`
  - `tests/estructuras_paridad.rs`: la prueba `estado_final_igual_que_node`.

**Interfaces:**
- Consumes: Task 5 y `IndiceColisiones::cerca` (`findLootSpots`).
- Produces:
  - `Estructuras::destructible_houses: Vec<Casa { id, key, x, y, z, rot_y, cells, door_ids, window_ids }>`, con `cells` como lista ordenada de `(índice, Celda { colliders: Vec<usize>, ... })` que se escribe en la huella con los mismos campos y en el mismo orden que el objeto de JS.
  - `doors: Vec<Puerta>` y `windows: Vec<Ventana>`, con el índice de su colisionador.
  - `Contexto::surface_heights` y las superficies `ROCK_CLIFF` finales.

- [ ] **Step 1: Prueba que falla.** `estado_final_igual_que_node(semilla)` compara la huella de cada sección de `seccionesEstructuras` en las 5 semillas e informa qué secciones difieren. Expected: FAIL en `destructibleHouses`, `doors`, `windows`, `colliders` y `heightGrid`.
- [ ] **Step 2: Implementar** `placeDestructibleHouses`:
  - `gridFor` con `js::round` y `js::to_fixed(v, 4)`;
  - el generador propio, sembrado con `js::to_uint32(seed · 2246822519 + 97)`;
  - los recortes de puertas y ventanas, `mergeDoorLeaves`, las contraventanas, las celdas y `findLootSpots` sobre `cerca`.
  - Después, la pasada de acantilados y `surfaceHeights` con `js::round`.
  - No se portan `findUnsupportedCells`, `markCellsDestroyed`, `clipPolygon` ni `fractureTriangles`: son de la partida, no de la generación. Quedan para la fase 2.
- [ ] **Step 3:** Correr `cargo test --locked -p cocora-map`. Expected: PASS. Las 5 semillas son idénticas en todas las secciones, la traza es idéntica de punta a punta en las 5 semillas (por SHA, y línea a línea con `--traza`) y `suelo` sigue en 0 diferencias.
- [ ] **Step 4: Medir** `construir` en `--release`, con la mediana de 10 corridas, frente a `buildStructuresSteps` de Node ya calentado. Va al registro.

### Task 7: WASM desde Node, CI y documentación

**Files:**
- Modify:
  - `rust/cocora-wasm/src/lib.rs`
  - `test/cocoraWasm.test.js`
  - `.github/workflows/rust.yml`
  - `docs/MIGRACION_RUST.md`, `CLAUDE.md`, `CAMBIOS.md` y `rust/README.md`

**Interfaces:**
- Produces: `#[wasm_bindgen] pub fn valle_huella_estructuras(seed: f64) -> String`, un JSON `{ seccion: sha256 }` de `seccionesEstructuras`.

- [ ] **Step 1: Prueba que falla.** En `test/cocoraWasm.test.js`, la prueba `cocora-wasm: las estructuras del Valle son iguales a las de buildStructuresSteps`.
  - Para 202699 y 4294967295 compara `valle_huella_estructuras` con `huellaPorSeccion(seccionesEstructuras(ctx), …)` de `tools/rust/huellaValle.mjs`, calculada sobre el `shared/` vivo.
  - Anota con `t.diagnostic` los tiempos de los dos lados.
  - Expected: FAIL, la función no existe.
- [ ] **Step 2: Implementar y correr.** Expected: PASS.
- [ ] **Step 3: CI.**
  - `paths` suma `shared/spatial.js`, `shared/map/buildings.js`, `eraStructures.js`, `destructibleHouses.js`, `orientedBox.js`, `footprint.js`, `shared/physics/collisionProxy.js` y los cuatro `.data.js`.
  - La regeneración pasa a `rio terreno nivelar espacial estructuras --traza`, y `hornearValle.mjs --comprobar` ahora también revisa el binario.
- [ ] **Step 4: Documentación.**
  - `MIGRACION_RUST.md`:
    - sección «Fase 1c-1» con qué se portó, la tabla de semillas, los tiempos y el tamaño del binario;
    - la fila 1c de la división, partida en 1c-1 y 1c-2;
    - la línea de estado actualizada.
  - `CLAUDE.md`: una fila para `buildings.js`, `eraStructures.js`, `destructibleHouses.js`, `spatial.js`, los `.data.js` de estructuras y `collisionProxy.js`, con lo que hay que regenerar. La fila de la 1b se amplía.
  - `CAMBIOS.md`: la sección 21.
  - `rust/README.md`: crates y comandos, incluidos los modos completos de `vectoresValle.mjs`.
- [ ] **Step 5: Verificación final.**
  - `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings` y `cargo test --locked` en `rust/`.
  - `npm run wasm && node --test test/cocoraWasm.test.js`.
  - `npm run lint`.
  - `node tools/rust/hornearValle.mjs --comprobar`.
  - Los vectores regenerados son idénticos byte a byte a los de git, salvo la línea de encabezado.
  - `git status` sin cambios en `client/`, `server/` ni `shared/`.
