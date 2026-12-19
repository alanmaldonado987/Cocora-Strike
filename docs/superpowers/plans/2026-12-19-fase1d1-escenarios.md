# Fase 1d-1 de la migración a Rust: escenarios Pueblo atómico y Carguero — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Portar a `rust/cocora-map` los dos escenarios del modo Resurgimiento (`shared/map/scenarios/`), de modo que `generateMap(seed, 'pueblo_atomico')` y `generateMap(seed, 'carguero')` tengan el mismo hash en Rust que en Node.

**Architecture:**
- Los escenarios reusan lo de la 1c: `IndiceColisiones`, `RejillaExclusion`, `cuarto_de_vuelta` (`quarterTurnRect`), `deslizar_horizontal` y las consultas de `assembleMap`.
- Las consultas pasan a un rasgo `ConsultasMapa` (`src/consultas.rs`) que implementan el `Mapa` del Valle y el `Escenario` nuevo. Cada uno pone su suelo (`getGroundHeightAt`) y su terreno (`getTerrainHeightAt`); el resto (`getFloorBelowY`, `findSafeLootPlacement`, `isInWater`, `getBlock`…) es común.
- Los datos de los modelos y del barco se hornean a `src/escenarios/datos.rs` con una herramienta nueva, `tools/rust/hornearEscenarios.mjs`.
- La paridad se mide con la huella por sección de la 1c-2, un hash del mapa entero y una sección `consultas` propia de los escenarios. No hay traza de mutaciones: los escenarios no gastan el generador más que en el botín. En su lugar, `--detalle` escribe todas las líneas de la huella, para que la prueba diga la primera hoja distinta.

**Tech Stack:** Rust 1.100 (nativo y `wasm32-unknown-unknown`), `cocora-math`, `cocora-map` de la 1c, `sha2`, `wasm-bindgen =0.2.130`; Node 24 con `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): «Fase 1b» (la división de la fase 1: la 1d da el hash de los cuatro mapas), «Fase 1c-1» y «Fase 1c-2». Sigue a [2026-12-19-fase1c2-props-mapa-valle.md](2026-12-19-fase1c2-props-mapa-valle.md).

## División de la 1d

La 1d pide el hash de los cuatro mapas. El Malecón es unas seis veces más grande que los dos escenarios juntos:

| | Código propio | Datos |
| --- | --- | --- |
| Pueblo atómico y Carguero (`scenarios/`, `containers.js`) | ~40 KB | ~120 KB |
| Gran Malecón (`malecon*.js`, `ferrisRide.js`, `skatepark.js`, `fruitTrees.js`) | ~260 KB | ~500 KB |

Queda así: **1d-1**, los escenarios (este plan); **1d-2**, el Malecón, con su propio plan (y quizá partido otra vez).

## Alcance

**Entra:**
- `scenarioBase.js` entero: rejillas, cajas giradas, colisiones de piezas, paredes y techo, `squareWalls`, `scenarioStorm` (con `clampStormCenter`), `lootFromSpots` y `assembleScenario`.
- Pueblo atómico: `puebloAtomico.js` y `puebloProps.js`.
- Carguero: `carguero.js`, `ship.js` (`addShip`, `shipGround`, `shipHalfWidthAt`, `inHatch`, `shipNavRamps`), `cargueroStacks.js` (`cargoStacks`) y de `containers.js` solo `createContainers`.
- Las consultas del mapa armado de cada escenario, más `getGroundHeightAt` sin `refY`, `getTerrainHeightAt`, `getSurfaceAt`, `getSlopeAt`, `getTerrainNormalAt` y `clampStormCenter`.

**No entra:**
- Lo que pasa en la partida: `destroyContainers`, `resetContainers`, `distanceToContainer`, `stacksTouch` (fase 2).
- El Malecón (1d-2).

**Datos de 202699** (Node, ya calentado: ~30 ms cada uno):

| | Colisionadores | Botín | Puertas | Vidrios |
| --- | --- | --- | --- | --- |
| Pueblo atómico | 189 (32 casas, 152 objetos, 5 bordes) | 50 | 0 | 0 |
| Carguero | 2.768 (222 + 24 de contenedores, 253 pisos, 302 muros, 910 barandas, 906 muebles, 37 puertas, 43 vidrios, 71 bordes) | 67 | 37 | 43 |

Los `meta` que aparecen: `null`, `{ model }`, `{ model, minimap }`, `{ model, container, part }`, `{ noNav }`, `{ minimap }`, `{ doorId }` y `{ windowId }`.

## Global Constraints

Valen todas las de la 1c-2:
- Paridad significa los mismos bits.
- Los vectores los genera Node desde el `shared/` real, nunca a mano, y el CI los regenera.
- Nada de `f64::sin`, `cos`, `hypot`, `powf`, `round` ni `{:.N}`. Se usan `cocora_math::js` (`atan2` es `datan2`; `hypot(&[..])`, `ceil`, `round`, `min`, `max`, `abs`, `sign`) y `Mulberry32`.
- El orden de las operaciones es el de JS, paréntesis incluidos: `(side * Math.PI) / 2` no es `side * (Math.PI / 2)`.
- Comprobaciones en cada tarea: `fmt`, `clippy -D warnings`, `test` y el `build` para `wasm32`.
- No se toca `client/`, `server/` ni `shared/`.
- Los archivos generados llevan su encabezado.
- Nombres y textos en español; archivos nuevos con LF.
- Commit solo cuando Dairo lo pida.

Además:
- **`createRNG(seed * 7 + 501)`** (Pueblo) y **`createRNG(seed * 7 + 709)`** (Carguero): el producto se hace en `f64` y luego `js::to_uint32`, igual que `seed >>> 0`.
- **`heightGrid` es `Float32Array`**: cada altura `f64` se guarda con `as f32`, que redondea igual que `Math.fround`.
- **`queryNear(x, z, r)` sin `fineRadius`** es `cerca(x, z, r, r)`.
- **`Array.prototype.sort`** es estable y Rust `sort_by` también: se usa con la misma comparación.

## Review Focus

- **Botín con semillas extremas.** `seed * 7 + 501` con 4294967295 pasa de 2^32 y `>>> 0` lo envuelve. Las 5 semillas (0, 7, 12345, 202699 y 4294967295) están en Task 2 y Task 3, y la sección `lootSpawns` las compara.
- **Suelo con y sin `refY` en el barco.** `shipGround` da la cubierta sin `refY` y el terreno con él; el botín de cubierta usa la primera y `getFloorBelowY` la segunda. Las consultas del Carguero escriben las dos (`g` y `f`) en 3.000 puntos, muchos sobre la cubierta y bajo ella (Task 3).
- **Flotantes acumulados.** `teamSlots` suma `z += 1.8` y `x += 1.8` en bucles con tope `z1 + 1e-6` y `12.7`; los contenedores suman `INNER_X + W / 2 + c * (W + GAP)`. Un paso hecho en otro orden cambia los bits de `teamSlots` y `containers` (Task 3).
- **Desempates de orden.** La marca de cada contenedor sale de un `sort` con `used(a) - used(b) || turn(a) - turn(b)`; las salidas de equipo, de un `sort` por distancia con `slice(0, 20)`. Con empates, un orden inestable cambiaría la lista (Task 3, sección `containers` y `teamSlots`).
- **Mapa que crece sin avisar.** Una clave nueva en el objeto de un escenario (que no sea función) debe hacer fallar `vectoresEscenarios.mjs`, y Rust compara el conjunto de nombres de sección (Task 1, Task 2 y Task 3).

---

### Task 1: Datos horneados, huella de los escenarios y vectores

**Files:**
- Create: `tools/rust/hornearEscenarios.mjs`, `tools/rust/huellaEscenarios.mjs`, `tools/rust/vectoresEscenarios.mjs`
- Create (generado): `rust/cocora-map/src/escenarios/datos.rs`, `rust/cocora-map/tests/data/datos_escenarios.txt`, `rust/cocora-map/tests/data/escenario_{pueblo_atomico,carguero}_{0,7,12345,202699,4294967295}.txt`
- Create: `rust/cocora-map/src/escenarios/mod.rs` (solo `pub mod datos;` por ahora)
- Modify: `rust/cocora-map/src/lib.rs` (`pub mod escenarios;`)
- Test: `rust/cocora-map/tests/escenarios_paridad.rs`

**Interfaces:**
- Produces (Node, `huellaEscenarios.mjs`):
  - `CLAVES_ESCENARIO: Record<'pueblo_atomico'|'carguero', string[]>`: `CLAVES_MAPA` de `huellaValle.mjs` más `playBounds, stormStart, stormPhases, groundHalf, drawGround, biome, spawnPoints, teamBases, scenarioPieces`; el Pueblo suma `groundStyle, scenarioProps`; el Carguero, `multiLevel, navRamps, navAgent, seaLevel, fenceStyle, boundsWarning, ship, teamSlots, containers, containerBaseY`.
  - `seccionesEscenario(map) -> Record<string, any>`: como `seccionesMapa`, pero con la lista del escenario. Lanza si falta una clave de la lista o si hay una que no es función y no está en ella. `colliders` es `allColliders`, `exclusion` es `{ buckets, large }` y `props` se parte en `props.<lista>`.
  - `consultasEscenario(map) -> string[]`: el algoritmo de abajo.
  - `hashMapa` y `huellaPorSeccion` se reusan de `huellaValle.mjs`.
- Produces (Rust, `escenarios/datos.rs`, generado):
  - `pub struct Modelo { pub nombre: &'static str, pub dims: [f64; 3], pub cajas: &'static [[f64; 6]] }` y `pub const PUEBLO_MODELOS: [Modelo; 40]`.
  - `pub struct ModeloContenedor { pub nombre: &'static str, pub dims: [f64; 3], pub cajas: &'static [([f64; 6], &'static str)] }` y `pub const CARGUERO_MODELOS: [ModeloContenedor; 12]`; `CONTAINER_FLOOR_Y`.
  - Del barco: `SHIP_DECK`, `SHIP_PROFILE: [[f64; 2]; 18]`, `SHIP_HATCHES: [[f64; 4]; 2]`, `SHIP_STAIRS: [[f64; 7]; 13]`, `SHIP_FUNNEL: [f64; 3]`, `SHIP_DOORS: [PuertaDato; 37]` (`x, y, z, eje: &str, dir, width, height, tipo: &str`), `SHIP_WINDOWS: [[f64; 6]; 43]`, `SHIP_CYLINDERS: [[f64; 5]; 69]`, `SHIP_BOXES: [([f64; 6], u8); 2260]`.

Algoritmo de `consultasEscenario(map)` (lo copia Rust en la Task 2):

```js
const rng = createRNG(20261225);
const u = (a, b) => a + (b - a) * rng();
const cols = map.colliders.allColliders, b = map.playBounds, out = [];
const centro = (c) => (c.type === 'cylinder' ? [c.x, c.z] : [(c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2]);
for (let i = 0; i < 50; i++) { const c = cols[Math.floor(rng() * cols.length)]; const [cx, cz] = centro(c); out.push(linea(cx, c.maxY - 0.5, cz)); }
for (let i = 0; i < 2950; i++) {
  const t = rng();
  if (t < 0.5) { const c = cols[Math.floor(rng() * cols.length)]; const [cx, cz] = centro(c); const x = cx + u(-2, 2); const y = c.maxY + u(-1.5, 0.5); const z = cz + u(-2, 2); out.push(linea(x, y, z)); }
  else if (t < 0.85) { const x = u(b.minX - 3, b.maxX + 3); const y = u(0, 40); const z = u(b.minZ - 3, b.maxZ + 3); out.push(linea(x, y, z)); }
  else { const x = u(-330, 330); const y = u(-5, 80); const z = u(-330, 330); out.push(linea(x, y, z)); }
}
for (let i = 0; i < 100; i++) { const x = u(-120, 120); const z = u(-120, 120); const s = map.clampStormCenter(x, z); out.push(`tormenta ${hx(x)} ${hx(z)} = ${hx(s.x)} ${hx(s.z)}`); }
for (let i = 0; i < 500; i++) { /* las 500 líneas `bloque` de consultasMapa, igual */ }
```

`linea(x, y, z)` es la línea `consulta` de `consultasMapa` con siete campos más al final: `g` = `getGroundHeightAt(x, z)` (sin `refY`), `h` = `getTerrainHeightAt(x, z)`, la superficie (`getSurfaceAt`, entero), la pendiente (`getSlopeAt`) y la normal (`getTerrainNormalAt`: `x y z`). Números en bits hex, como siempre.

- [ ] **Step 1: Escribir la prueba que falla** en `tests/escenarios_paridad.rs`:

```rust
#[test]
fn datos_de_escenarios_iguales_que_node() {
    // datos_escenarios.txt: una línea `<constante> <sha>` por cada constante de datos.rs, con el SHA de su huella
    // (huellaEscenarios.mjs: la de PUEBLO_ATOMICO_MODELS como objeto por nombre, CARGUERO_MODELS igual y las del barco
    // como arreglos). Rust arma el mismo `Valor` desde datos.rs y compara.
    for (nombre, sha) in leer("datos_escenarios.txt") {
        assert_eq!(sha_seccion(&valor_de_datos(&nombre), &nombre), sha, "{nombre}");
    }
}
```

`valor_de_datos` vive en la prueba y arma el `Valor` de cada constante (objetos por nombre con `dims` y `boxes`, que en JS tienen también `file` y `node`: la huella de Node sale solo de `dims` y `boxes`, y lo dice su encabezado).

- [ ] **Step 2: Escribir las tres herramientas y correrlas**

Run: `node tools/rust/hornearEscenarios.mjs && node tools/rust/vectoresEscenarios.mjs --detalle`
Expected: escribe `datos.rs`, `datos_escenarios.txt` y los 10 `escenario_*.txt`. Cada uno con `seccion <nombre> <sha>` (66 en el Pueblo, 74 en el Carguero), `consultas 3600 <sha>` y `mapa <sha>`; con 202699, además las 3.600 líneas. `--detalle` escribe las líneas de la huella en `tests/data/trazas/escenario_<id>_<semilla>.txt` (fuera de git). `hornearEscenarios.mjs --comprobar` dice «al día».

- [ ] **Step 3: Correr la prueba**

Run: `cargo test --locked -p cocora-map --test escenarios_paridad`
Expected: PASS en `datos_de_escenarios_iguales_que_node` una vez que `datos.rs` compila (si falla antes de existir el módulo, es el RED).

---

### Task 2: Base de los escenarios, rasgo de consultas y Pueblo atómico

**Files:**
- Create: `rust/cocora-map/src/consultas.rs`, `rust/cocora-map/src/escenarios/base.rs`, `rust/cocora-map/src/escenarios/pueblo.rs`
- Modify: `rust/cocora-map/src/mapa.rs` (implementa `ConsultasMapa`; `consultas()` no cambia), `src/espacial.rs` (`Meta::Objeto`), `src/terreno.rs` (saca `superficie_en`), `src/escenarios/mod.rs`, `src/lib.rs`
- Test: `rust/cocora-map/tests/escenarios_paridad.rs`

**Interfaces:**
- Consumes: Task 1 (`datos.rs`, vectores).
- Produces:
  - `pub trait ConsultasMapa` en `consultas.rs`. Requeridos: `fn colisiones(&mut self) -> &mut IndiceColisiones`, `fn arbustos(&self) -> &RejillaExclusion`, `fn suelo(&self, wx: f64, wz: f64, ref_y: Option<f64>) -> f64`, `fn terreno(&self, wx: f64, wz: f64) -> f64`. Con cuerpo (movidos de `Mapa`, sin cambiarlos): `piso_bajo`, `cima_solida`, `en_agua`, `oculto_en_arbusto`, `botin_seguro`, `bloque`; y nuevos `normal_terreno(wx, wz) -> [f64; 3]` y `pendiente_terreno(wx, wz) -> f64`, que son `getTerrainNormalAt` y `getSlopeAt` sobre `terreno()`.
  - `pub fn superficie_en(rejilla: &[u8], wx: f64, wz: f64) -> u8` en `terreno.rs`; `Terreno::superficie` la llama.
  - `Meta::Objeto(Valor)` en `espacial.rs`, para los `meta` de los escenarios (su huella es el `Valor` tal cual).
  - `pub enum IdEscenario { Pueblo, Carguero }` con `map_id() -> &'static str` (`"pueblo_atomico"`, `"carguero"`) y `desde(&str) -> Option<IdEscenario>`.
  - `pub struct Escenario { pub id, pub seed, pub alturas: Vec<f32>, pub superficies: Vec<u8>, pub colisiones: IndiceColisiones, pub exclusion: RejillaExclusion, pub arbustos: RejillaExclusion, pub botin: Vec<Botin>, … }` con `pub fn generar(id: IdEscenario, seed: f64) -> Escenario`, `pub fn secciones(&self) -> Vec<(String, Valor)>`, `pub fn consultas(&mut self) -> Vec<String>` y `pub fn huella(&mut self) -> (BTreeMap<String, String>, String)`; implementa `ConsultasMapa`.
  - En `base.rs`: `cajas_giradas` (`placeBoxes`), `rejillas` (`scenarioGrids`, con `V = 321`), `indices` (`SpatialCollisionIndex(10)` con la rejilla fina de siempre, `SpatialExclusionGrid(8)` y `(6)`), `colisiones_de_piezas`, `paredes_del_borde` (`addBoundaryWalls`, con `WALL_H = 40`), `paredes_cuadradas`, `Tormenta` (`scenarioStorm`, con `clamp_centro`) y `botin_de_sitios` (`lootFromSpots`).
- Lo que el Carguero agrega en la Task 3 (puertas, vidrios, contenedores, suelo del barco) entra como variantes o campos opcionales de `Escenario`.

- [ ] **Step 1: Escribir la prueba que falla**

```rust
#[test]
fn pueblo_igual_que_node() { comparar(IdEscenario::Pueblo); }

fn comparar(id: IdEscenario) {
    for seed in [0.0, 7.0, 12345.0, 202699.0, 4294967295.0] {
        let esperado = leer_vector(id.map_id(), seed); // secciones, consultas y mapa
        let mut e = Escenario::generar(id, seed);
        let secciones: BTreeMap<_, _> = e.secciones().into_iter().map(|(k, v)| { let s = sha_seccion(&v, &k); (k, s) }).collect();
        // Mismo conjunto de nombres; con trazas/escenario_<id>_<semilla>.txt, la primera línea distinta de la sección
        assert_eq!(nombres(&secciones), nombres(&esperado.secciones), "{} {seed}: secciones", id.map_id());
        for (k, sha) in &esperado.secciones { comparar_seccion(&e, k, &secciones[k], sha, id, seed); }
        let consultas = e.consultas();
        if seed == 202699.0 { assert_lineas(&consultas, &esperado.lineas); }
        assert_eq!(sha_lineas(&consultas), esperado.consultas, "{} {seed}: consultas", id.map_id());
        assert_eq!(e.huella().1, esperado.mapa, "{} {seed}: hash del mapa", id.map_id());
    }
}
```

Las pruebas de la 1c (`mapa_paridad`, `props_paridad`) siguen en verde: el rasgo es un movimiento, no un cambio.

- [ ] **Step 2: Correrla**

Run: `cargo test --locked -p cocora-map --test escenarios_paridad pueblo`
Expected: FAIL al compilar (no existe `Escenario`).

- [ ] **Step 3: Implementar `consultas.rs`, `base.rs` y `pueblo.rs`**

- `secciones()` arma las 29 claves de `CLAVES_MAPA` como `assembleScenario`: listas vacías, `null` en los cuatro de un solo objeto, `interiorItems` es `[]` (arreglo, no objeto como en el Valle), `props` con sus 27 listas vacías, `seed` y `mapId`. Luego las del escenario.
- `ConsultasMapa::suelo` y `terreno` del Pueblo valen `PUEBLO_GROUND_Y = 16` en todo el marco.
- `consultas()` sigue el algoritmo de la Task 1.

- [ ] **Step 4: Correr todas las pruebas**

Run: `cargo test --locked -p cocora-map`
Expected: PASS; el hash del Pueblo es igual en las 5 semillas y siguen en verde las pruebas del Valle.

---

### Task 3: Carguero (barco, contenedores y salidas de equipo)

**Files:**
- Create: `rust/cocora-map/src/escenarios/barco.rs`, `src/escenarios/contenedores.rs`, `src/escenarios/carguero.rs`
- Modify: `src/escenarios/mod.rs`
- Test: `rust/cocora-map/tests/escenarios_paridad.rs`

**Interfaces:**
- Consumes: Task 2 (`base.rs`, `ConsultasMapa`, `Escenario`, `Meta::Objeto`).
- Produces:
  - `barco.rs`: `medio_ancho(z) -> f64` (`shipHalfWidthAt`), `en_escotilla(x, z) -> bool`, `suelo_barco(x, z, ref_y: Option<f64>) -> f64` (`shipGround(terrainAt, CARGUERO_SEA_Y)`), `poner_barco(&mut IndiceColisiones, sea_y) -> (Vec<PuertaBarco>, Vec<VentanaBarco>)` (`addShip`: la cubierta en franjas, luego cajas, cilindros, puertas y vidrios, en ese orden) y `rampas(sea_y) -> Vec<[[f64; 3]; 4]>` (`shipNavRamps`).
  - `contenedores.rs`: `pilas() -> Vec<SitioPila>` (`cargoStacks`, con `CARGO_BAYS`), `pilas_con_marca() -> Vec<Pila>` (`layoutStacks`) y `crear(&mut IndiceColisiones, &mut RejillaExclusion, &[Pila], base_y) -> Vec<Contenedor>` (`createContainers`).
  - `Contenedor { id, model, x, z, yaw, open, stack, tier, y, hp, destroyed, parts: Vec<(usize, f64, f64)>, foot }` con `fn valor(&self, col: &IndiceColisiones) -> Valor`; cada `part.col` se escribe con `valor_colisionador`.
  - `PuertaBarco` y `VentanaBarco` con los campos de `ship.js`; `collider` con `valor_colisionador`.

- [ ] **Step 1: Escribir la prueba que falla**

```rust
#[test]
fn carguero_igual_que_node() { comparar(IdEscenario::Carguero); }
```

- [ ] **Step 2: Correrla**

Run: `cargo test --locked -p cocora-map --test escenarios_paridad carguero`
Expected: FAIL (`Escenario::generar` aún no sabe armar el Carguero, o la primera sección distinta).

- [ ] **Step 3: Implementar el barco, los contenedores y el Carguero**

- El suelo del escenario es `suelo_barco` y el terreno `terrainAt` (`SEABED_Y = 4` fuera de la cubierta; `CARGUERO_SEA_Y + 1.8 - 0.1` desde `z = -42`; `CARGUERO_DECK_Y - 0.4` más a proa).
- `teamSlots` usa `cerca(x, z, 0.7, 0.7)` y `js::hypot`, y respeta el orden de los bucles y del `sort`.
- El botín sigue el orden de `generateCargueroSteps`: sitios de cubierta, contenedores abiertos (siempre) y luego `INDOOR_LOOT` con `rng() < 0.8`.

- [ ] **Step 4: Correr todas las pruebas**

Run: `cargo test --locked -p cocora-map`
Expected: PASS; el hash del Carguero es igual en las 5 semillas.

- [ ] **Step 5: Medir**

`Escenario::generar` de cada uno contra `generateMap` de Node ya calentado (mediana de 10, `--release`, semilla 202699) y anotarlo en el registro.

---

### Task 4: WASM desde Node, CI y documentación

**Files:**
- Modify: `rust/cocora-wasm/src/lib.rs`, `test/cocoraWasm.test.js`, `.github/workflows/rust.yml`, `docs/MIGRACION_RUST.md`, `CLAUDE.md`, `CAMBIOS.md`, `rust/README.md`

**Interfaces:**
- Produces: `#[wasm_bindgen] pub fn escenario_huella_mapa(seed: f64, map_id: &str) -> String`, con el JSON de `valle_huella_mapa` (SHA por sección, `consultas` y `mapa`). Con un `map_id` desconocido, devuelve `"{}"`.

- [ ] **Step 1: Escribir la prueba que falla** en `test/cocoraWasm.test.js`: «cocora-wasm: los escenarios son iguales a los de generateMap», con 202699 y 4294967295 en los dos escenarios. Compara las claves, cada SHA, `consultas` (con `shaLineas(consultasEscenario(map))`) y `mapa` (con `hashMapa`), y anota los tiempos con `t.diagnostic`.

- [ ] **Step 2: Correrla**

Run: `npm run wasm && node --test test/cocoraWasm.test.js`
Expected: FAIL («escenario_huella_mapa is not a function»).

- [ ] **Step 3: Implementar la función de WASM**

- [ ] **Step 4: Correrla**

Run: `npm run wasm && node --test test/cocoraWasm.test.js`
Expected: 7/7 PASS.

- [ ] **Step 5: CI y documentación**

- `.github/workflows/rust.yml`:
  - agregar a `paths` `shared/map/scenarios/**` y `shared/map/containers.js`;
  - agregar `node ../tools/rust/hornearEscenarios.mjs --comprobar` y `node ../tools/rust/vectoresEscenarios.mjs --detalle` después de los del Valle.
- `docs/MIGRACION_RUST.md`:
  - partir la fila 1d de la tabla en 1d-1 (hecha) y 1d-2 (Malecón);
  - agregar la sección «Fase 1d-1» con entregables, semillas y tiempos;
  - actualizar el estado.
- `CLAUDE.md`: fila «Escenarios pequeños, sus `*.data.js` o `shared/map/containers.js`»: el puerto de `rust/cocora-map/src/escenarios/` debe dar lo mismo bit a bit; correr `node tools/rust/hornearEscenarios.mjs`, `node tools/rust/vectoresEscenarios.mjs --detalle` y `cargo test`. Agregar a la tabla de comandos solo si hace falta.
- `CAMBIOS.md`: sección 23.
- `rust/README.md`: los escenarios en la fila de `cocora-map` y los dos comandos.

- [ ] **Step 6: Verificación final**

Run, en `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`; luego `npm run wasm && node --test test/cocoraWasm.test.js`, `npm run lint`, `node tools/rust/hornearEscenarios.mjs --comprobar` y `node tools/rust/hornearValle.mjs --comprobar`.
Expected: todo en verde; los vectores vueltos a generar son iguales a los de git; `git status` no muestra cambios en `client/`, `server/` ni `shared/`.
