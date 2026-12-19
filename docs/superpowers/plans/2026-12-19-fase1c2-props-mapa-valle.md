# Fase 1c-2 de la migración a Rust: props del Valle y mapa armado — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Portar a `rust/cocora-map` los props del Valle (`buildProps` de `shared/map/props.js`, con `rockShape.js` y `natureColliders.js`) y el armado del mapa (`assembleMap` de `shared/mapGen.js`, con sus consultas), de modo que el mapa completo del Valle que da `generateMap(seed, 'cocora')` tenga el mismo hash en Rust que en Node. Es la prueba de salida de la fase 1c.

**Architecture:** Sobre el `Contexto` y las `Estructuras` de la 1c-1:
- `props::construir` sigue el mismo orden de secciones y de llamadas al generador que `buildProps`. Usa un `Mulberry32` nuevo de la semilla: el terreno y las estructuras no gastan el `rng` del `ctx` (comprobado en 202699).
- `Mapa` junta las tres partes y ofrece las consultas de `assembleMap`.
- La paridad se mide igual que en la 1c-1, con tres herramientas:
  - la huella por sección;
  - la traza de mutaciones, que sigue a la de las estructuras y suma `arbusto` y `fauna`;
  - un hash del mapa entero, más una sección `consultas` con 3.500 respuestas de las funciones del mapa.

**Tech Stack:** Rust 1.100 (nativo y `wasm32-unknown-unknown`), `cocora-math`, `cocora-map` de la 1c-1, `sha2`, `wasm-bindgen =0.2.130`; Node 24 con `node:test`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): «Fase 1b» (la división de la fase 1) y «Fase 1c-1». Sigue a [2026-12-19-fase1c1-estructuras-valle.md](2026-12-19-fase1c1-estructuras-valle.md).

## Alcance

**Entra:**
- `buildProps` completo:
  - rocas del cráter, del cauce y de la orilla;
  - cercas y obstáculos de cobertura;
  - cafetales, peñascos, palmas, árboles, arbustos de sigilo, helechos y hierba;
  - fauna y cóndores;
  - bancos, faroles, senderos, lajas y escalinatas;
  - las especies de Unity.
- De `rockShape.js`: `fitRockCollider`.
- De `natureColliders.js`: `natureTrunk`, `fallenLogBox` y `trunkBaseY`.
- `resolveSlidingHorizontal` (`shared/physics/collision.js`), porque la usa `findSafeLootPlacement`.
- Las consultas de `assembleMap`: `getFloorBelowY`, `getTopSolidY`, `isInWater`, `isConcealedInBush`, `findSafeLootPlacement` y `getBlock`.
- El mapa armado, con `mapId`.

**No entra:**
- El resto de `collision.js` y el movimiento: son de la 1e.
- Lo que solo pasa durante la partida (fase 2).

**Datos de 202699** (Node, ya calentado: 18 ms):
- Los props agregan 1.583 colisionadores, 27 listas con 1.783 objetos y 33 animales.
- Llaman al `rng` 28.598 veces.

## Global Constraints

Valen todas las de la 1c-1:
- Paridad significa los mismos bits.
- Los vectores los genera Node desde el `shared/` real, nunca a mano, y el CI los regenera.
- Nada de `f64::sin`, `cos`, `hypot`, `powf`, `round` ni `{:.N}`. Se usan `cocora_math::js`, `Mulberry32` y `cocora_math::noise::fbm_2d`.
- El orden de las operaciones es el de JS.
- Comprobaciones en cada tarea: `fmt`, `clippy -D warnings`, `test` y el `build` para `wasm32`.
- No se toca `client/`, `server/` ni `shared/`.
- Los archivos generados llevan su encabezado.
- Nombres y textos en español; archivos nuevos con LF.
- Commit solo cuando Dairo lo pida.

Además:
- **`%` de JS sobre doubles** (`(i * 2.39996) % (Math.PI * 2)`) es `fmod`, igual que `%` de `f64` en Rust: se usa tal cual.
- **`Math.sqrt`** es exacto (IEEE) en los dos lados: se usa `f64::sqrt`.

## Review Focus

- **Orden y cortocircuito de `rng()`.**
  - `density < 0.34 && rng() > 0.18` solo llama al generador si la primera parte es cierta; igual `d < opts.density[2] && rng() > …`.
  - En `(rng() < 0.5 ? -1 : 1) * (… + rng() * 11.5)` el signo se saca primero.
  - Los `rng()` de un literal (`{ scale: 0.75 + rng() * 0.65, rotY: rng() * … }`, `colorHex` al final del objeto, la `y` del cóndor) se sacan en el orden del texto.
  - Rust saca cada valor en una variable, en ese orden.
  - Task 2 y Task 3 lo comprueban con la traza y la huella en 5 semillas; un solo valor fuera de orden mueve todo lo que sigue.
- **Casos raros de `resolveSlidingHorizontal`.**
  - El punto justo en el eje de un cilindro: `Math.sqrt(0) || 0.0001`.
  - El punto dentro de una caja, que elige el lado más cercano con la cadena `m === dLeft`, `dRight`, `dBack`.
  - Task 4 genera 50 consultas exactamente en los centros de colisionadores (cilindros y cajas).
- **Mapa que crece sin avisar.** Si alguien agrega un campo al objeto de `assembleMap`, o una lista a `props`, la huella debe fallar, no ignorarlo.
  - `vectoresValle.mjs mapa` falla si `generateMap` devuelve una clave que no es función y no está en `CLAVES_MAPA`, o si `props` tiene una lista que no está en `LISTAS_PROPS`.
  - Las pruebas de Rust comparan el conjunto de nombres de sección, no solo los que coinciden.
- **La cadena manual debe ser la de `mapGen.js`.** La traza se toma armando el `ctx` a mano: `buildTerrain`, luego `buildStructuresSteps`, `createGroundQueries` y `buildProps`. Si `generateCocoraMapSteps` cambia de orden, eso dejaría de ser el mapa real. `vectoresValle.mjs mapa` falla si las secciones de la cadena manual no son iguales a las de `generateMap(seed, 'cocora')`.
- **Semillas extremas.**
  - `createRNG` usa `seed >>> 0`: en Rust, `Mulberry32::new(js::to_uint32(seed))`.
  - La densidad del bosque suma `seed + 1777` en `f64`, que con 4294967295 pasa de 2^32.
  - Las 5 semillas (0, 7, 12345, 202699, 4294967295) están en Task 3 y Task 4.

---

### Task 1: Datos horneados y formas de rocas y troncos

**Files:**
- Modify:
  - `tools/rust/hornearValle.mjs` y el generado `rust/cocora-map/src/valle_datos.rs`;
  - `tools/rust/vectoresValle.mjs`: modo `formas`;
  - `rust/cocora-map/src/lib.rs`.
- Create:
  - `rust/cocora-map/src/formas.rs`
  - `rust/cocora-map/tests/props_paridad.rs`
  - `rust/cocora-map/tests/data/formas.txt` (generado)

**Interfaces:**
- Produces, en `valle_datos.rs` (horneado desde `shared/`):
  - `COBBLE_HULL: [[f64; 3]; 59]`, `BOULDER_HULL: [[f64; 3]; 34]` y `ROCK_DRAW_Y_OFFSET`. Los largos los pone la herramienta.
  - `NATURE_TRUNKS: [(&str, Tronco { x, z, r }); 6]`, en el orden de JS.
  - `FALLEN_LOG: TroncoCaido { ax, az, bx, bz, half, top }`.
  - `WORLD_SIZE`, `BLOCK_AIR` y `BLOCK_WATER`.
  - `Poi` y `Pico` ganan `name: &'static str`, para `landmarks` y `mountainPeaks`.
- Produces, en `cocora_map::formas`:
  - `pub struct CilindroRoca { pub x: f64, pub z: f64, pub r: f64, pub top: f64 }`
  - `pub fn roca(x, y, z, sx, sy, sz, rot_x, rot_y, rot_z: f64, y_offset: f64, hull: &[[f64; 3]]) -> CilindroRoca`: `fitRockCollider`. Lleva `RADIUS_FIT = 0.94` y `TOP_MARGIN = 0.04`, que son privadas en JS, como constantes con su comentario.
  - `pub fn tronco(especie: &str, wx, wz, scale, rot_y: f64) -> CilindroRoca`: `natureTrunk`. `top` no se usa y queda en 0. Si la especie no existe, entra en pánico.
  - `pub struct CajaTronco { pub cx, pub cz, pub half_long, pub half_wide, pub yaw, pub top: f64 }`
  - `pub fn tronco_caido(wx, wz, scale, rot_y: f64) -> CajaTronco`: `fallenLogBox`.
  - `pub fn base_tronco(t: &Terreno, x, z, r, gy: f64) -> f64`: `trunkBaseY`, con 8 muestras, `js::min`, `dsin` y `dcos`.

- [ ] **Step 1: Hornear.** `hornearValle.mjs` escribe las constantes nuevas. Correr `node tools/rust/hornearValle.mjs` y luego `--comprobar`. Expected: «al día».
- [ ] **Step 2: Vectores.** `vectoresValle.mjs formas` escribe `formas.txt` con `createRNG(20261223)`:
  - 500 casos de `roca` con cada contorno: escalas de 0,3 a 5, giros en ±π y `yOffset` por defecto;
  - 500 de `tronco`, repartidos entre las 6 especies;
  - 500 de `tronco_caido`;
  - 500 de `base_tronco` sobre `buildTerrain(202699)`, con puntos en ±330.
- [ ] **Step 3: Prueba que falla.** `formas_iguales_que_node` en `props_paridad.rs`. Expected: no compila.
- [ ] **Step 4: Implementar y correr** `cargo test --locked -p cocora-map --test props_paridad`. Expected: PASS, 0 diferencias en 2.500 casos.

### Task 2: Props, primera mitad (rocas, cercas y cobertura) e infraestructura

**Files:**
- Create:
  - `rust/cocora-map/src/props/mod.rs`
  - `rust/cocora-map/src/props/rocas.rs`
  - `rust/cocora-map/src/props/cobertura.rs`
  - `rust/cocora-map/tests/data/props_<semilla>.txt` (generados)
- Modify:
  - `rust/cocora-map/src/contexto.rs`
  - `tools/rust/vectoresValle.mjs`: modo `props`.
  - `tools/rust/huellaValle.mjs`: `LISTAS_PROPS` y `seccionesProps`.
  - `rust/cocora-map/tests/props_paridad.rs`

**Interfaces:**
- Consumes: Task 1, `Contexto::{caja, cilindro, caja_orientada, excluir, altura}`, `Terreno::{pendiente, superficie}`, `rio::{water_profile_at, river_center_x}` y `Estructuras::{bridges, crater, …}`.
- Produces:
  - En `Contexto`:
    - `pub arbustos: RejillaExclusion`: `stealthBushGrid`, con celdas de 6.
    - `pub fauna: Vec<Fauna>`: `wildlifeSpawns`.
    - `pub fn arbusto(&mut self, x, z, r)` registra y traza `arbusto <x> <z> <r>`.
    - `pub fn animal(&mut self, species: &'static str, x, y, z)` agrega y traza `fauna <species> <x> <y> <z>`.
    - Los números van en hexadecimal, como en la 1c-1.
  - En `cocora_map::props`:
    - `pub struct Instancia { x, y, z, scale, rot_y }`
    - `pub struct Roca { x, y, z, scale, sx, sy, sz, rot_x, rot_y, rot_z, color_hex: &'static str }`
    - `pub struct Farol { x, y, z, scale, rot_y, emit_light: bool }`
    - `pub struct Fauna { species: &'static str, x, y, z }`
    - Cada una implementa `AHuella` con las claves de JS (`rotY`, `colorHex`, `emitLight`…).
    - `pub struct Props`: un `Vec` por cada una de las 27 listas de JS, con el nombre en `snake_case`.
    - `pub fn construir(ctx: &mut Contexto, e: &Estructuras) -> Props`.
    - `pub fn secciones(ctx: &Contexto, p: &Props) -> Vec<(String, Valor)>`, con las mismas claves que `seccionesProps`.
  - En `huellaValle.mjs`:
    - `LISTAS_PROPS`: las 27 claves de `props`, en el orden de JS.
    - `seccionesProps(ctx, props)`. Devuelve:
      - `colliders`, `exclusion` y `heightGrid`, este último para comprobar que los props no lo tocan;
      - `stealthBushGrid` (`{ buckets, large }`) y `wildlifeSpawns`;
      - una sección `props.<lista>` por lista.
  - Modo `props`:
    - Arma el `ctx` con `contextoConTraza`, que ahora también envuelve `stealthBushGrid.register` y `wildlifeSpawns.push`. Luego corre `buildStructuresSteps`, `createGroundQueries` y `buildProps`.
    - Escribe `props_<semilla>.txt` con estas líneas:
      - `etapa estructuras <largo> <sha>`
      - `etapa props <largo> <sha>`
      - `seccion <clave> <sha>`
    - Con `--traza`, deja la traza entera en `tests/data/trazas/props_<semilla>.txt`.

- [ ] **Step 1: Vectores.** Correr `node tools/rust/vectoresValle.mjs props --traza`. Expected:
  - 5 archivos;
  - la línea `etapa estructuras` de cada uno es igual a la línea `etapa final` de `estructuras_<semilla>.txt`.
- [ ] **Step 2: Pruebas que fallan.** En `props_paridad.rs`, con `const PROPS_PORTADOS: &[&str]`:
  - `props_iguales_que_node`:
    - Para las 5 semillas compara `heightGrid`, `stealthBushGrid`, `wildlifeSpawns` y las secciones `props.<lista>` que estén en `PROPS_PORTADOS`.
    - Si `PROPS_PORTADOS` tiene las 27 listas, compara además `colliders`, `exclusion` y que el conjunto de claves sea el mismo.
    - Informa cada sección distinta.
  - `traza_props_igual_que_node`:
    - Si existe la traza local, compara línea por línea hasta el largo de Rust y dice la primera distinta.
    - Con las 27 listas, exige además el mismo largo y el mismo SHA que `etapa props`.
  - Para esta tarea, `PROPS_PORTADOS` lleva 8 listas: `riverCobbles`, `riverFoam`, `stoneWalls`, `coffeeSacks`, `barrels`, `woodenCarts`, `fences` y `fallenLogs`.
  - Expected: no compila.
- [ ] **Step 3: Implementar** las secciones en el orden de JS, cada una en su archivo:
  - `rocas.rs`:
    - las 10 rocas del cráter, que van a `boulders` y usan `BOULDER_HULL`;
    - las rocas del cauce, cada 13,5 m, con su espuma;
    - los cantos de la orilla, con `dpow(rng, 1.3)`.
  - `cobertura.rs`:
    - las cercas de los senderos, en los 8 primeros con `datan2`;
    - los muros, sacos, barriles, carretas, cercas rurales y troncos caídos alrededor de `tacticalHubs`.
  - `construir` hace solo esto por ahora; las listas restantes quedan vacías.
- [ ] **Step 4: Correr** `cargo test --locked -p cocora-map --test props_paridad`. Expected:
  - PASS en las 8 listas;
  - la traza de Rust es un prefijo exacto de la de Node: termina justo antes de la primera `exclusion` de los cafetales.

### Task 3: Props, segunda mitad, y salida de los props

**Files:**
- Create:
  - `rust/cocora-map/src/props/vegetacion.rs`: cafetales, peñascos, palmas de cera, árboles de niebla, arbustos de sigilo, helechos y hierba. Lleva `densidad_bosque(seed, wx, wz) = fbm_2d((wx + 810) / 92, (wz - 430) / 92, seed + 1777, 3)`.
  - `rust/cocora-map/src/props/fauna.rs`: osos, jaguares, capibaras y los 6 cóndores.
  - `rust/cocora-map/src/props/urbano.rs`: bancos, faroles, senderos ecuestres, lajas y escalinatas.
  - `rust/cocora-map/src/props/especies.rs`: `placeSpecies` con sus cuatro llamadas. Las opciones van en un `struct OpcionesEspecie`, con `Option` para `density` y `maxWaterDist`.
- Modify:
  - `rust/cocora-map/src/props/mod.rs`
  - `tests/props_paridad.rs`: `PROPS_PORTADOS` pasa a tener las 27 listas.

**Interfaces:**
- Consumes: Task 2 y `formas::{tronco, base_tronco}`.
- Produces: `props::construir` completo.

- [ ] **Step 1: Prueba que falla.** Poner las 27 listas en `PROPS_PORTADOS`. Expected: FAIL. Son distintas las 19 listas que faltan, `colliders`, `exclusion`, `stealthBushGrid` y `wildlifeSpawns`.
- [ ] **Step 2: Implementar** en el orden de `buildProps`: cafetales, peñascos, palmas, árboles, arbustos, helechos, hierba, fauna, cóndores, bancos, faroles, senderos, lajas, escalinatas y especies.
- [ ] **Step 3: Correr** `cargo test --locked -p cocora-map --test props_paridad`. Expected: PASS. En las 5 semillas son iguales todas las secciones y la traza completa, por largo y SHA. Con la traza local, también línea por línea.
- [ ] **Step 4: Medir** `props::construir` en `--release`, con la mediana de 10 corridas, frente a los 18 ms de Node. Va al registro.

### Task 4: Mapa armado, consultas y hash del mapa completo

**Files:**
- Create:
  - `rust/cocora-map/src/deslizar.rs`: `resolveSlidingHorizontal`.
  - `rust/cocora-map/src/mapa.rs`
  - `rust/cocora-map/tests/mapa_paridad.rs`
  - `rust/cocora-map/tests/data/mapa_<semilla>.txt` (generados)
- Modify:
  - `tools/rust/huellaValle.mjs`: `CLAVES_MAPA`, `seccionesMapa`, `consultasMapa` y `hashMapa`.
  - `tools/rust/vectoresValle.mjs`: modo `mapa`.
  - `rust/cocora-map/src/lib.rs`

**Interfaces:**
- Consumes: Tasks 1–3, `estructuras::{construir, altura_suelo, secciones}` e `IndiceColisiones::cerca`.
- Produces:
  - `deslizar::deslizar_horizontal(idx: &mut IndiceColisiones, x, y, z, radius, height: f64) -> (f64, f64)`:
    - El límite es `WORLD_HALF - 2.2`.
    - Constantes privadas de JS, con su comentario: `WALKABLE_SKIP_HEIGHT = 0.85`, `ERA_PROXY_SKIP_HEIGHT = 0.45` (es `maxStepHeight`) y `FINE_SLIDE_MARGIN = 1.2`.
    - Hace 3 pasadas sobre una sola consulta `cerca(x, z, radius + 2.2, radius + 1.2)`.
  - `mapa::Mapa { pub ctx: Contexto, pub estructuras: Estructuras, pub props: Props }`, con estos métodos:
    - `generar(seed: f64) -> Mapa`
    - `suelo(&self, wx, wz, ref_y: Option<f64>) -> f64`
    - `piso_bajo(&mut self, wx, wy, wz) -> f64` (`getFloorBelowY`)
    - `cima_solida(&mut self, wx, wz) -> f64` (`getTopSolidY`)
    - `en_agua(&self, wx, wy, wz) -> bool`
    - `oculto_en_arbusto(&self, wx, wz) -> bool`
    - `botin_seguro(&mut self, wx, wy_hint, wz) -> (f64, f64, f64, bool)`
    - `bloque(&self, gx, gy, gz: f64) -> u8`
    - `secciones(&self) -> Vec<(String, Valor)>`
    - `consultas(&mut self) -> Vec<String>`
    - `huella(&mut self) -> (BTreeMap<String, String>, String)`: los SHA por sección y el hash total.
  - En `huellaValle.mjs`:
    - `CLAVES_MAPA`: las claves de datos del objeto de `assembleMap`, más `mapId`.
      - Datos de base: `seed`, `mapId`, `heightGrid`, `surfaceGrid`, `surfaceHeights`, `landmarks`, `mountainPeaks`, `trailSegments`, `riverCrossings`.
      - Estructuras: `buildings`, `eraStructures`, `destructibleHouses`, `ruinedHouses`, `caves`, `bridges`, `ruins`, `logPiles`, `doors`, `windows`, `interiorItems`, `cocoraMonument`, `helicopterWreck`, `christmasTree`, `blastCrater`.
      - Props y colisión: `props`, `lootSpawns`, `wildlifeSpawns`, `colliders`, `exclusion`.
    - `seccionesMapa(map)`:
      - `colliders` y `exclusion` se escriben como en `seccionesEstructuras`;
      - `props` se parte en `props.<lista>`.
    - `consultasMapa(map)`: las líneas de abajo.
    - `hashMapa(shas)`: el SHA-256 de las líneas `<clave> <sha>`, ordenadas por clave en orden UTF-16 y unidas con `\n`. Incluye la sección `consultas`.
  - `interiorItems` se escribe en Rust como el objeto de 18 listas vacías, con las claves de `terrain.js`, y `buildings` y `ruinedHouses` como listas vacías. Los `landmarks` son los 10 POIs: `{ name, x, z, radius }`.

`consultasMapa` y `Mapa::consultas` generan los mismos puntos. Este algoritmo es lo que las pruebas no fijan:

```js
const rng = createRNG(20261224);
const u = (a, b) => a + (b - a) * rng();
const cols = map.colliders.allColliders;
const centro = (c) => (c.type === 'cylinder' ? [c.x, c.z] : [(c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2]);
const lineas = [];
const consulta = (wx, wy, wz) => {
  const f = map.getFloorBelowY(wx, wy, wz);
  const t = map.getTopSolidY(wx, wz);
  const a = map.isInWater(wx, wy, wz);
  const b = map.isConcealedInBush(wx, wz);
  const s = map.findSafeLootPlacement(wx, wy, wz);
  lineas.push(`consulta ${[wx, wy, wz].map(bits).join(' ')} = ${[f, t].map(bits).join(' ')} ${flag(a)} ${flag(b)} ${[s.x, s.y, s.z].map(bits).join(' ')} ${flag(s.onFlatStructure)}`);
};
for (let i = 0; i < 50; i++) {            // centros exactos (eje del cilindro, dentro de la caja)
  const c = cols[Math.floor(rng() * cols.length)];
  const [cx, cz] = centro(c);
  consulta(cx, c.maxY - 0.5, cz);
}
for (let i = 0; i < 2950; i++) {
  const t = rng();
  if (t < 0.45) {
    const c = cols[Math.floor(rng() * cols.length)];
    const [cx, cz] = centro(c);
    consulta(cx + u(-2, 2), c.maxY + u(-1.5, 0.5), cz + u(-2, 2));
  } else if (t < 0.6) {
    const b = map.props.stealthBushes[Math.floor(rng() * map.props.stealthBushes.length)];
    consulta(b.x + u(-1.6, 1.6), b.y + u(-0.5, 1), b.z + u(-1.6, 1.6));
  } else if (t < 0.75) {
    const wz = u(-330, 330);
    consulta(getRiverCenterWorldX(wz) + u(-25, 25), u(9, 15), wz);
  } else {
    consulta(u(-330, 330), u(-5, 80), u(-330, 330));
  }
}
for (let i = 0; i < 500; i++) {
  const gx = Math.floor(rng() * 322) - 1, gy = Math.floor(rng() * 4), gz = Math.floor(rng() * 322) - 1;
  lineas.push(`bloque ${gx} ${gy} ${gz} = ${map.getBlock(gx, gy, gz)}`);
}
```

Como en JS los argumentos de `consulta(…)` se evalúan de izquierda a derecha, Rust saca los `u()` en ese orden: x, luego y, luego z.

- [ ] **Step 1: Vectores.** Correr `node tools/rust/vectoresValle.mjs mapa`.
  - Para cada semilla:
    - arma `generateMap(seed, 'cocora')`;
    - revisa las claves (ver Review Focus) y que las secciones de la cadena manual sean iguales;
    - escribe en `mapa_<semilla>.txt` las líneas `seccion <clave> <sha>`, `consultas <n> <sha>` y `mapa <sha>`.
  - En 202699, el archivo lleva además las 3.500 líneas de consultas.
  - Expected: 5 archivos, sin errores de claves.
- [ ] **Step 2: Pruebas que fallan** en `mapa_paridad.rs`:
  - `secciones_del_mapa_iguales_que_node`: el mismo conjunto de claves y el mismo SHA en las 5 semillas.
  - `consultas_iguales_que_node`: en 202699, línea por línea, dice la primera distinta; en las otras semillas, por SHA.
  - `hash_del_mapa_igual_que_node`: compara la línea `mapa`.
  - Expected: no compila.
- [ ] **Step 3: Implementar** `deslizar.rs` y `mapa.rs`:
  - `bloque`: `gridToWorldX` es `(gx - GRID_SIZE / 2) * CELL_SIZE`. Si `gy === 2` y el agua está activa con `distFromEdge < 0`, devuelve `BLOCK_WATER`; si no, `BLOCK_AIR`.
  - `en_agua`: usa `WATER_LEVEL + 0.3` y `distFromEdge < -0.12`.
- [ ] **Step 4: Correr** `cargo test --locked -p cocora-map`. Expected: PASS en todas las pruebas, también las de la 1b y la 1c-1. El hash del mapa es igual en las 5 semillas.
- [ ] **Step 5: Medir** `Mapa::generar` en `--release`, con la mediana de 10 corridas, frente a `generateMap(seed, 'cocora')` de Node ya calentado. Va al registro.

### Task 5: WASM desde Node, CI y documentación

**Files:**
- Modify:
  - `rust/cocora-wasm/src/lib.rs`
  - `test/cocoraWasm.test.js`
  - `.github/workflows/rust.yml`
  - `docs/MIGRACION_RUST.md`, `CLAUDE.md`, `CAMBIOS.md` y `rust/README.md`

**Interfaces:**
- Produces: `#[wasm_bindgen] pub fn valle_huella_mapa(seed: f64) -> String`. Devuelve un JSON `{ <seccion>: sha, consultas: sha, mapa: sha }`.

- [ ] **Step 1: Prueba que falla.** En `cocoraWasm.test.js`, la prueba `cocora-wasm: el mapa completo del Valle es igual al de generateMap`:
  - Para 202699 y 4294967295 compara cada SHA y el `mapa` con `huellaPorSeccion(seccionesMapa(map))`, `consultasMapa(map)` y `hashMapa(…)` sobre `generateMap(seed, 'cocora')` del `shared/` vivo.
  - Anota los tiempos con `t.diagnostic`.
  - Expected: FAIL, la función no existe.
- [ ] **Step 2: Implementar** y correr `npm run wasm && node --test test/cocoraWasm.test.js`. Expected: PASS, 6/6.
- [ ] **Step 3: CI.**
  - `paths` suma `shared/map/props.js`, `rockShape.js`, `natureColliders.js`, `shared/mapGen.js`, `shared/map/mapRegistry.js` y `shared/physics/collision.js`.
  - Se suman también `shared/sights.js` y `shared/suppressor.js`, que importa `shared/config.js`: es un pendiente menor de la 1c-1.
  - La regeneración pasa a `rio terreno nivelar espacial estructuras formas props mapa --traza`.
- [ ] **Step 4: Documentación.**
  - `MIGRACION_RUST.md`:
    - sección «Fase 1c-2» con la tabla de entregables, las semillas y los tiempos;
    - la fila 1c-2 de la división, marcada «Hecha»;
    - la línea de estado: la 1c queda cerrada y sigue la 1d.
  - `CLAUDE.md`: una fila para `props.js`, `rockShape.js`, `natureColliders.js`, `assembleMap` de `mapGen.js` y `resolveSlidingHorizontal`, con los comandos para regenerar. La fila de estructuras suma `formas props mapa`.
  - `CAMBIOS.md`: la sección 22.
  - `rust/README.md`: los módulos y modos nuevos.
- [ ] **Step 5: Verificación final.**
  - En `rust/`: `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings` y `cargo test --locked`.
  - `npm run wasm && node --test test/cocoraWasm.test.js`.
  - `npm run lint`.
  - `node tools/rust/hornearValle.mjs --comprobar`.
  - Los vectores regenerados son idénticos a los de git, salvo el encabezado.
  - `git status` sin cambios en `client/`, `server/` ni `shared/`.
