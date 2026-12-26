# Fase 1d-2b-1 · Trazado y suelo de la Zona Sur — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `rust/cocora-map` reproduce bit a bit el trazado de la Zona Sur del Gran Malecón y todo lo de `generateMaleconMap(seed, 'malecon_sur')` que no depende de colisionadores: suelo, agua, superficie, orilla, corriente, rejillas, puente levadizo, lugares, botín y vehículos.

**Architecture:** La Zona Sur es unas 15 veces el código de Central y Norte (usa casi todo `shared/map/maleconSouthLayout.js`, 113 KB; 20.811 colisionadores; Node tarda ~280 ms en armarla), así que la 1d-2b se parte en dos. Esta parte (1d-2b-1) porta el trazado a un módulo nuevo `rust/cocora-map/src/malecon/sur/`, con las 30 constantes exportadas de `maleconSouthLayout.js` **horneadas** (no copiadas) y un `SueloSur` que responde lo que el mapa de JS responde sin mirar colisionadores. La 1d-2b-2 agrega los colisionadores del Sur, las piezas móviles del parque y del levadizo, el hash completo del sector y su WASM, reusando `SueloSur` dentro de `Sector`.

**Tech Stack:** Rust (crate `cocora-map`, `cocora_math::js`, `Mulberry32`), Node 22 (`tools/rust/*.mjs`), formato `CCVALLE1` de `huellaValle.mjs`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md) («División de la fase 1», «Fase 1d-2a») y la skill `.claude/skills/cocora-rust-paridad/SKILL.md`.

## Global Constraints

- Igualdad bit a bit con Node: solo `cocora_math::js` (`sin`, `cos`, `atan2`, `floor`, `round`, `min`, `max`, `abs`, `hypot(&[..])`, `to_fixed`, `to_int32`, `to_uint32`); nunca `f64::sin`, `f64::round`, `f64::hypot` ni `f64::powf`. Mismo orden de operaciones y de llamadas al generador.
- `dcos`, `dsin`, `datan2` y `dpow` de `shared/detMath.js` son `js::cos`, `js::sin`, `js::atan2` y `js::pow`.
- Los datos y constantes de `shared/` se hornean con `tools/rust/hornearMalecon.mjs` (`--comprobar` en el CI); no se copian a mano. Solo las constantes **no exportadas** de `maleconSouthLayout.js` (`CYCLE_BULGE` 2.2, `CYCLE_BULGE_HALF` 46, `FORK_FILLET_R` 12, `FORK_CALM` [276, 40]) se copian, con un comentario que nombre su origen.
- No se tocan `client/`, `server/` ni `shared/`.
- Identificadores de Rust en español, con `///` que nombra la función de JS que portan.
- No hacer commit ni push sin que el usuario lo pida (los pasos «Commit» de este plan quedan como puntos de control: se anota en el ledger y no se comitea).
- En Bash de Windows: `export PATH="$HOME/.cargo/bin:$PATH"`. Los archivos largos se escriben con la herramienta Write, no con heredocs.
- Cierre en `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`; además `npm run lint`, los tres `--comprobar` y vectores regenerados sin cambios.

## Review Focus

- **El mando del levadizo con el reloj hacia atrás u órdenes seguidas:** `basculeControlState` con `clockSec < since` (u negativo), `ctrl.from` NaN o fuera de [0, maxAngle] (`ctrl?.from || 0` y el `Math.max/min`), el tope de 6 vueltas y `endsAt = Infinity`; `commandBascule` con `'toggle'` en cada fase. La secuencia `puente` de la Tarea 2 recorre todo eso.
- **Bordes de polígonos y polilíneas:** `inPolygon` exactamente sobre un vértice o una arista, `sampleShore` y `sampleCourse` fuera de su rango, perfiles con `Math.max(1e-4, b - a)`. La geometría de la Tarea 2 incluye los vértices exactos de `SOUTH_SHORE` y de los cauces.
- **Cachés perezosas de JS:** `southForkFillet()` guarda `_fillet` la primera vez; en Rust (`OnceLock`) debe dar lo mismo sin importar qué consulta lo pide primero.
- **Valores por defecto de JS:** `yards.find(...) || yards[0]` en la arena, `ctrl?.phase || CLOSED`, `Number.isFinite(ctrl?.since)`, el primer caño que cumple en `southCanalAt` (orden del arreglo) y `null` frente a índice 0 en los caños de Rust (`Option<usize>`).
- **Puntos no finitos y −0 en el suelo del Sur:** `canalWaterAt`, `aletaZone` (`datan2` con NaN), `riverAt` con la orilla real (`southShoreEdgeOff` da `null` fuera de los tramos) y `Number(x.toFixed(2))` de lugares, botín y vehículos. Las líneas `limite` de la Tarea 4 los cubren.

---

### Task 1: Hornear las constantes del Sur y leerlas en Rust

**Files:**
- Modify: `tools/rust/huellaMalecon.mjs` (`datosMalecon`, `huellaDatosMalecon`)
- Modify: `rust/cocora-map/src/malecon/mod.rs` (`pub mod sur;`)
- Create: `rust/cocora-map/src/malecon/sur/mod.rs`, `rust/cocora-map/src/malecon/sur/datos.rs`
- Modify: `rust/cocora-map/src/malecon/corredor.rs` (usar las constantes horneadas en `franjas_sur`)
- Regenerate: `rust/cocora-map/datos/malecon.bin`, `rust/cocora-map/tests/data/datos_malecon.txt`
- Test: `rust/cocora-map/tests/malecon_paridad.rs` (`datos_de_malecon_iguales_que_node`)

**Interfaces:**
- Produces (Node): `datosMalecon().sur` = objeto con **todas** las exportaciones de `maleconSouthLayout.js` que no son función (30 hoy), en el orden de `Object.keys` del módulo. `huellaDatosMalecon()` agrega una línea `sur.<NOMBRE> <sha>` por cada una (13 → 43 líneas).
- Produces (Rust): `malecon::sur::datos::constantes_sur() -> &'static ConstantesSur`, leído una vez (`OnceLock`) de `datos_malecon().pieza("sur.<NOMBRE>")`. Lleva structs tipados con los campos que usan las tareas 2 a 4 (`Bandas`, `Cano`, `Orilla`, `Aleta`, `BrazoCalle72`, `Puente`, `Plaza`, `Industrial`, `Ciudad`, `CallesFinales`, `PlazaCano`, `CursoCanos`, `CicloLevadizo`, `MandoLevadizoConst`…); el implementador agrega campos a medida que los usa. `ConstantesSur::crudo(nombre) -> &Valor` para lo demás.

- [ ] **Step 1: Extender la prueba de datos**

En `datos_de_malecon_iguales_que_node`, cambiar el total esperado y comprobar que las constantes tipadas salen de los mismos bits que su pieza:

```rust
assert_eq!(n, 43, "piezas comparadas");
let s = constantes_sur();
let bandas = d.pieza("sur.SOUTH_BANDS").unwrap();
assert_eq!(s.bandas.separator_center.to_bits(), bandas.campo("separatorCenter").unwrap().num().unwrap().to_bits());
assert_eq!(s.canos.len(), 2);
assert!(s.canos[1].bascule && !s.canos[0].bascule);
```

(`Valor::campo` y `Valor::num` de `crate::huella` devuelven `Option`).

- [ ] **Step 2: Hornear y ver fallar**

Run: `node tools/rust/hornearMalecon.mjs && cd rust && cargo test --locked -p cocora-map --test malecon_paridad datos`
Expected: FAIL — no compila `constantes_sur` (o `n` = 43 sin las structs).

- [ ] **Step 3: Implementar `malecon/sur/datos.rs`**

Leer cada constante de su pieza; listas de números como `Vec<f64>` / `[f64; N]`; los textos (`BASCULE_PHASE`) como `String`. Cambiar `franjas_sur` de `corredor.rs` para que tome `SOUTH_BANDS`, `SOUTH_JOINT` y `ALETA` de `constantes_sur()` y borrar las copias a mano (quedan `CYCLE_BULGE` y `CYCLE_BULGE_HALF`, que no se exportan).

- [ ] **Step 4: Ver pasar**

Run: `node tools/rust/hornearMalecon.mjs --comprobar && cd rust && cargo test --locked -p cocora-map --test malecon_paridad`
Expected: `Datos del Malecón al día.` y 4 passed (la geometría y los sectores siguen iguales).

- [ ] **Step 5: Punto de control** — ledger `Task 1`.

---

### Task 2: Trazado común del Sur y mando del levadizo

**Files:**
- Create: `rust/cocora-map/src/malecon/sur/trazado.rs` (franjas, orilla, Aleta, Calle 72, caño por `cx`)
- Create: `rust/cocora-map/src/malecon/sur/canos.rs` (cauces tierra adentro, orillas gastadas, filete de la bifurcación)
- Create: `rust/cocora-map/src/malecon/sur/levadizo.rs`
- Modify: `tools/rust/vectoresMalecon.mjs` (escribe `malecon_sur_geometria.txt`)
- Test: `rust/cocora-map/tests/malecon_sur_paridad.rs` (`trazado_sur_igual_que_node`)

**Interfaces:**
- Consumes: `constantes_sur()` (Tarea 1), `corredor::{a_corredor, a_mundo, perfil_cz}`.
- Produces (en `trazado.rs`): `franjas(cx) -> Franjas` (todas las franjas de `southPromenadeBands`: `separator, walk, curb1, cycle, curb2, paver, green, trail: [f64; 2]`, `rail_center`, `rail`), `bulto_ciclo(cx)`, `bulto_aleta(cx)`, `bulto_empalme(cx)`, `corrimiento_orilla(cx)` (`southRiverEdgeShift`), `cano_en(cx, margen) -> Option<usize>` (`southCanalAt`), `orilla_off(cx) -> Option<f64>` (`southShoreEdgeOff`), `parche_orilla(cx, off) -> bool` (`southShorePatchAt`), `MarcoCalle72::new(perfil)` con `a_local`, `a_corredor`, `en_brazo(cx, cz, margen)`, `centro_aleta(perfil)`, `distancia_aleta(perfil, cx, cz)`, `boca_vial_aleta(ang, extra)`.
- Produces (en `canos.rs`): `cano_adentro(cx, off, margen) -> Option<usize>` (índice en `SOUTH_CANAL_COURSE`/ramas, como lo devuelva JS), `orillas_cano(c, off) -> [f64; 2]`, `centro_cano(c, off)`, `media_anchura_cano(c, off)`.
- Produces (en `levadizo.rs`): `enum Fase { Cerrado, Aviso, Subiendo, Arriba, Bajando }` con `texto()` igual a `BASCULE_PHASE`; `struct MandoLevadizo { fase, since, from }` (`createBasculeControl` = `Default`); `estado_mando(&MandoLevadizo, reloj) -> EstadoLevadizo { fase, angle, since, ends_at, barriers_down, passable }`; `ordenar(&mut MandoLevadizo, reloj, Orden) -> bool` con `enum Orden { Subir, Bajar, Alternar }` (`commandBascule`).

- [ ] **Step 1: Escribir los vectores en Node**

En `vectoresMalecon.mjs`, `casosGeometriaSur()` con `createRNG(20261228)`, una línea por caso `<tipo> <entradas en bits> = <salidas en bits>` (`null` → `null`, índices de caño como enteros), y escribirlos en `rust/cocora-map/tests/data/malecon_sur_geometria.txt`. Tipos y cuántos:
  - `franjas` 400 (`cx ∈ (−300, 600)`, más los 12 `cx` exactos de los bordes de `SOUTH_JOINT`, `SOUTH_ROAD_JOINT`, `CALLE72_CENTER_CX ± 46` y `ALETA.cx ± bumpHalf`);
  - `orilla` 600 (`southShoreEdgeOff`, `southShorePatchAt`; incluye cada vértice exacto de los polígonos y polilíneas de `SOUTH_SHORE`);
  - `cano` 300 (`southCanalAt` con margen 0, 2 y 3) y `adentro` 1.000 (`southCanalInland` con margen 0, 1, 2 y 3, y para los que dan caño `southCanalBanks`, `southCanalCenterCx`, `southCanalHalfWidth`; incluye los vértices de `SOUTH_CANAL_COURSE`);
  - `aleta` 300 (`aletaDistance`, `isAletaRoadMouth`) y `calle72` 300 (`toLocal`, `toCorridor`, `isOnCalle72Arm` con margen 0 y 1,5), con el perfil de `MALECON_DATA.sectors.south.roadProfile`;
  - `puente`: una secuencia fija sobre un mando nuevo, una línea por paso con la orden, lo que devolvió `commandBascule` y el estado completo de `basculeControlState`. Pasos `[reloj, orden]`: `[0,null] [5,'raise'] [8,null] [11,null] [14,null] [19,null] [30,null] [49,null] [55,null] [57,null] [60,'raise'] [61,'lower'] [62,'lower'] [70,'raise'] [72,'lower'] [80,'toggle'] [83,'toggle'] [90,'toggle'] [95,'toggle'] [40,null] [200,null] [200,'raise'] [199,null] [1e9,null]`.

Run: `node tools/rust/vectoresMalecon.mjs`
Expected: `malecon_sur_geometria.txt` con ~3.000 líneas; los demás archivos sin cambios (`git status` solo muestra el nuevo).

- [ ] **Step 2: Escribir la prueba de Rust y verla fallar**

`trazado_sur_igual_que_node` en `tests/malecon_sur_paridad.rs` recorre las líneas de los tipos `franjas orilla cano adentro aleta calle72 puente`, rehace cada caso en Rust y compara la línea entera (mensaje con el número de línea y el tipo). Cuenta los casos por tipo y exige que ninguno sea 0.

Run: `cd rust && cargo test --locked -p cocora-map --test malecon_sur_paridad trazado`
Expected: FAIL — no compila `malecon::sur::trazado`.

- [ ] **Step 3: Implementar `trazado.rs`, `canos.rs` y `levadizo.rs`**

Portar en el orden de `maleconSouthLayout.js`. `southForkFillet` va en un `OnceLock` privado de `canos.rs`. `smooth01` y `sampleRoadProfileCz` se reusan si ya existen en `corredor.rs`. `southCanalInland` devuelve el objeto caño en JS: en Rust, el índice que lo identifica (el vector escribe el mismo índice).

- [ ] **Step 4: Ver pasar y mutar**

Run: `cd rust && cargo test --locked -p cocora-map --test malecon_sur_paridad trazado`
Expected: PASS. Mutación de control: cambiar `FORK_FILLET_R` a 12.5 → FAIL en una línea `adentro`; restaurar.

- [ ] **Step 5: Punto de control** — ledger `Task 2`.

---

### Task 3: Zonas del Sur: bloqueos, arena, reubicación, parqueadero, bodegas y caseta

**Files:**
- Create: `rust/cocora-map/src/malecon/sur/zonas.rs`
- Modify: `tools/rust/vectoresMalecon.mjs` (más tipos en `malecon_sur_geometria.txt`)
- Test: `rust/cocora-map/tests/malecon_sur_paridad.rs` (`zonas_sur_igual_que_node`)

**Interfaces:**
- Consumes: Tarea 2 (`cano_en`, `cano_adentro`, `centro_cano`, `media_anchura_cano`, `distancia_aleta`, `MarcoCalle72`), `constantes_sur()`.
- Produces: `bloqueo_industrial(perfil, cx, off, margen, con_vias: bool) -> bool` (`southIndustrialBlocked`), `bloqueo_plaza(cx, off, margen)`, `bloqueo_plaza_cano(cx, off, margen)`, `distancia_via(pts, cx, off)`, `punto_rect(perfil, rect, u, v) -> [f64; 2]` (`southRectPoint`), `reubicar(perfil, wx, wz) -> [f64; 2]` (`relocateOffSouthFeatures`), `pose_parqueo(perfil, puesto) -> Pose { x, z, heading }`, `botin_bodegas(perfil) -> Vec<[f64; 2]>` (`southIndustrialLoot`), `caseta_levadizo(perfil) -> Option<Caseta>` (`basculeCabin`, todos sus campos), `Arena::new(perfil)` con `cima(wx, wz) -> Option<f64>` (`pileTop`) y `es_arena(wx, wz) -> bool` (`isSand`).

- [ ] **Step 1: Vectores de Node**

Agregar a `casosGeometriaSur()`, tras los de la Tarea 2 (mismo generador, a continuación): `bloqueo` 1.500 (los tres bloqueos con margen 0, 1 y 3,5, el industrial con y sin vías; puntos sesgados a los rectángulos de `SOUTH_INDUSTRIAL`, `SOUTH_PLAZA` y `SOUTH_CANO_PLAZA`), `reubicar` 500, `arena` 800 (sesgados a las pilas de `SOUTH_INDUSTRIAL.piles` y `SOUTH_CITY.construction.piles`), `parqueo` (cada puesto de 0 al último), `bodegas` (una línea por punto) y `caseta` (una línea).

Run: `node tools/rust/vectoresMalecon.mjs`
Expected: `malecon_sur_geometria.txt` crece; las líneas de la Tarea 2 no cambian (`git diff` solo agrega líneas al final).

- [ ] **Step 2: Prueba de Rust y verla fallar**

`zonas_sur_igual_que_node`: igual que la de la Tarea 2 con los tipos `bloqueo reubicar arena parqueo bodegas caseta`.

Run: `cd rust && cargo test --locked -p cocora-map --test malecon_sur_paridad zonas`
Expected: FAIL — no compila `malecon::sur::zonas`.

- [ ] **Step 3: Implementar `zonas.rs`**

La arena precalcula sus pilas en `Arena::new` como `southSandField`.

- [ ] **Step 4: Ver pasar y mutar**

Run: `cd rust && cargo test --locked -p cocora-map --test malecon_sur_paridad`
Expected: 2 passed. Mutación: en `reubicar`, `+ 6` → `+ 6.5` en el salto del caño → FAIL en una línea `reubicar`; restaurar.

- [ ] **Step 5: Punto de control** — ledger `Task 3`.

---

### Task 4: Contexto del Sur, suelo, rejillas y secciones sin colisionadores

**Files:**
- Create: `rust/cocora-map/src/malecon/sur/contexto.rs`, `rust/cocora-map/src/malecon/sur/suelo.rs`
- Modify: `tools/rust/huellaMalecon.mjs` (`seccionContextoSur`, `SECCIONES_SUELO_SUR`, `consultasSueloSur`; `seccionesSector` usa `seccionContextoSur`)
- Modify: `tools/rust/vectoresMalecon.mjs` (escribe `malecon_sur_suelo_<seed>.txt`)
- Test: `rust/cocora-map/tests/malecon_sur_paridad.rs` (`suelo_sur_igual_que_node`)
- Docs: `docs/MIGRACION_RUST.md`, `CAMBIOS.md`, `CLAUDE.md`, `rust/README.md`, `.claude/skills/cocora-rust-paridad/SKILL.md`

**Interfaces:**
- Consumes: tareas 1 a 3; `datos_malecon().sur` (`SectorDatos`), `IdSector`.
- Produces (Node, `huellaMalecon.mjs`):
  - `seccionContextoSur(ctx)`: `null` si no hay contexto; si no, `{ profile, frame: { cx0, cz0, slope }, aleta, clock, bascule }`. Falla si el contexto o su `frame` traen una clave nueva (datos o funciones) que no esté en `CLAVES_CONTEXTO_SUR` / `FUNCIONES_CONTEXTO_SUR` (`basculeState basculePassable aletaZone canalWaterAt canalUnderDeck`) / `FUNCIONES_MARCO_C72` (`toLocal toCorridor`). Central y Norte siguen dando `null` (sus vectores no cambian).
  - `SECCIONES_SUELO_SUR`: `mapId sectorKey worldHalf seed heightGrid surfaceGrid surfaceHeights landmarks lootSpawns vehicleSpawns playerSpawn waterLevel riverFlowDir riverCurrentSpeed southContext basculeCabinWorld`.
  - `consultasSueloSur(map)`: `createRNG(20261229)`; 3.000 puntos (40 % en el corredor con `cx ∈ (−285, 585)`, `off ∈ (−70, 90)` sobre el perfil; 30 % en los caños, `cx = canal.cx ± (deckHalf + 10)`, `off ∈ (−40, 520)`; 30 % en todo `±worldHalf`; `y ∈ (−5, 5)`), cada uno `suelo x y z = ter sup agua borde fx fz`; luego las 9 `limite` de la 1d-2a; luego la secuencia `puente` de la Tarea 2 sobre `map.southContext.bascule` con `commandBascule` y `updateSouthClock(t)`, y tras cada paso 25 puntos `suelo` sobre el tablero del caño con levadizo (`cx = c.cx ± deckHalf`, `off ∈ (parapetOuter − 1, westWalkOuter + 1)`). Al final vuelve el mando a `createBasculeControl()` y el reloj a 0.
- Produces (Rust):
  - `contexto.rs`: `ContextoSur { perfil, marco: MarcoCalle72, aleta: [f64; 2], clock: f64, mando: MandoLevadizo }` con `estado_levadizo()`, `levadizo_pasable()`, `zona_aleta(cx, cz) -> Option<ZonaAleta>` (`Plaza | Anillo | Anden`), `agua_cano(cx, cz) -> Option<usize>`, `cano_bajo_tablero(cx, cz) -> Option<usize>`.
  - `suelo.rs`: `SueloSur::generar(seed: f64) -> SueloSur` con `terreno(wx, wz)`, `superficie(wx, wz) -> Option<u8>`, `en_agua(wx, wy, wz)`, `borde_rio(cx)`, `corriente(wx, wz) -> (f64, f64)`, `ordenar_levadizo(reloj, Orden) -> bool`, `mover_reloj(t)` (solo el reloj del contexto; las piezas son de la 1d-2b-2), `secciones() -> Vec<(String, Valor)>` (las de `SECCIONES_SUELO_SUR`), `consultas(&mut self) -> Vec<String>` y `huella(&mut self) -> (BTreeMap<String, String>, String)` (secciones antes que consultas, como `Sector::huella`). El botín usa el generador del sector con la sal `0x534f5554` (`(js::to_int32(seed || DEFAULT) ^ salt) as u32`) y `spanCx = 210`.

- [ ] **Step 1: Vectores de Node**

Con lo anterior, `vectoresMalecon.mjs` escribe `malecon_sur_suelo_<seed>.txt` para las semillas 0, 7, 12345, 202699 y 4294967295, con el formato de `malecon_<sector>_<seed>.txt` (sha por sección, líneas de consultas y hash) y `--detalle` para las trazas. Comprobar que los vectores de Central y Norte no cambian.

Run: `node tools/rust/vectoresMalecon.mjs --detalle && git status --short rust/cocora-map/tests/data`
Expected: solo aparecen los 5 `malecon_sur_suelo_*.txt` nuevos.

- [ ] **Step 2: Prueba de Rust y verla fallar**

`suelo_sur_igual_que_node`: para cada semilla compara cada sección (con la primera hoja distinta desde la traza, como `central_igual_que_node`), cada línea de consulta y el hash.

Run: `cd rust && cargo test --locked -p cocora-map --test malecon_sur_paridad suelo`
Expected: FAIL — no compila `malecon::sur::suelo`.

- [ ] **Step 3: Implementar `contexto.rs` y `suelo.rs`**

`riverAt` del Sur con las comparaciones de JS (`!(cz >= borde - pad)`, NaN da río) y su excepción `southShorePatchAt`; `getRiverEdgeCz` primero con `southShoreEdgeOff` y luego el perfil con `southRiverEdgeShift` (sin muro); `isInWater` con `!(wy > waterY + 0.5)`; la superficie de arena es `SURFACE.RIVER_SAND`; `waterBoxes` del Sur es vacío. Lugares, botín y vehículos con `js::to_fixed` en el orden de `generateMaleconMap`.

- [ ] **Step 4: Ver pasar, mutar y cerrar**

Run: `cd rust && cargo test --locked -p cocora-map --test malecon_sur_paridad`
Expected: 3 passed. Mutación: `ALETA.plazaTop` leído como `ringTop` en `terreno` → FAIL en la sección `heightGrid` o en una línea `suelo`; restaurar.

Luego actualizar la documentación: en `docs/MIGRACION_RUST.md`, partir la fila 1d-2b en 1d-2b-1 (hecha) y 1d-2b-2, agregar la sección «Fase 1d-2b-1» con resultados y tiempos (Rust `SueloSur::generar` frente a Node `generateMaleconMap(seed, 'malecon_sur')`, aclarando que Node incluye colisionadores) y el estado; `CAMBIOS.md` sección 26; en `CLAUDE.md`, ampliar la fila «Malecón en Rust» con `maleconSouthLayout.js`; `rust/README.md` y la skill `cocora-rust-paridad` (crates: «Malecón Central, Norte y trazado del Sur»).

Run (cierre): en `rust/` `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`; en la raíz `node tools/rust/hornearValle.mjs --comprobar && node tools/rust/hornearEscenarios.mjs --comprobar && node tools/rust/hornearMalecon.mjs --comprobar && npm run wasm && node --test test/cocoraWasm.test.js && npm run lint`; vectores regenerados sin cambios y `git status --short shared client server` vacío.
Expected: todo con exit 0; `cocoraWasm` 8/8.

- [ ] **Step 5: Punto de control** — ledger `Task 4`.

---

## Lo que queda para la 1d-2b-2

Colisionadores del Sur (`addSouthPromenadeColliders`, `southPromenadeFurniture` con su `lcg`, `southIndustrialColliders`, `southPlazaColliders`, `southCityColliders`, piletas y patas), el filtro de `staticBoxes` y de árboles (`isSouthTreeHidden`), las piezas móviles del parque y del tablero (`addSouthParkMovers`, `addBasculeLeafMovers`, `Moviles::update` con el ángulo), las barandas que solo chocan con el puente abajo, `getGroundHeightAt` y demás consultas con colisionadores, el hash completo de `malecon_sur` y `malecon_sector_huella(seed, 'malecon_sur')` en WASM.
