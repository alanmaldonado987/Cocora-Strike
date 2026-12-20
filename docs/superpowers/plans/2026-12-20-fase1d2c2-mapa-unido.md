# Fase 1d-2c-2: ensamblado del mapa unido del Malecón. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `MapaUnido::generar(seed)` en Rust da el mismo hash que `generateMap(seed, 'malecon_rio')` de Node en las 5 semillas, contando sus consultas, y el WASM lo expone.

**Architecture:**
- **Los tres sectores.** `MapaUnido` (en `rust/cocora-map/src/malecon/unido/`) arma los tres `Sector` con `Sector::generar` y los coloca como `generateUnifiedMaleconMap`.
- **El problema de los objetos compartidos.** JS usa el mismo objeto de colisionador en el índice del sector y en el del mapa unido. Rust no puede compartirlo, así que:
  - el índice de cada sector es la fuente de verdad de sus colisionadores: se mueven en su sitio, sin cambiar de celda, igual que en JS;
  - el índice unido guarda una copia, adoptada en el mismo orden;
  - un mapa `id del sector → id unido` (y otro de metas) vuelve a copiar a la vez cada cambio posterior: el reloj, `enabled`, `treeId`, `urban` y `dead`.
- **Las piezas nuevas.** Las del mapa unido vienen de la 1d-2c-1 (`unido/{tramos,zona,borde,skatepark,bodegas}.rs`) y solo viven en el índice unido.

**Tech Stack:** Rust (`cocora-map`, `cocora-wasm`, `cocora_math::js`), Node (`tools/rust/*.mjs`), vectores en `rust/cocora-map/tests/data/`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): la fila 1d-2c-2 («Hash de `generateMap(seed, 'malecon_rio')` igual al de Node»), con el método de la «Fase 1d-2a» a la «Fase 1d-2c-1».

## Global Constraints

- **Igualdad bit a bit con Node.**
  - Solo `cocora_math::js` (`sin`, `cos`, `atan2`, `floor`, `ceil`, `round`, `min`, `max`, `abs`, `hypot(&[..])`, `to_fixed`, `to_uint32`).
  - Nunca `f64::sin`, `f64::round`, `f64::hypot` ni `f64::powf`. `f64::sqrt`, `+`, `-`, `*`, `/` y `%` sí sirven.
  - Mismo orden de operaciones y de llamadas al generador.
  - Mismo orden de inserción de colisionadores.
- **NaN en los vectores.** Un NaN de salida se escribe como en `consultasSector`: `nan` en las líneas `limite`, y el NaN de la constante en lo demás (`sal`, «Fase 1d-2c-1»).
- **Lo que no se toca.** No se tocan `client/`, `server/` ni `shared/`. Sí se pueden tocar `test/cocoraWasm.test.js` y `tools/rust/`.
- **Estilo.** Identificadores de Rust en español, con `///` que nombra la función de JS que portan. Constantes horneadas, no copiadas, salvo las que JS no exporta, con su origen en un comentario.
- **Git.** No hacer commit ni push sin que el usuario lo pida: los «Punto de control» se anotan en el ledger.
- **Entorno (Bash de Windows).** `export PATH="$HOME/.cargo/bin:$PATH"`. Los archivos largos se escriben con Write; las ediciones, con scripts de node que fallan si el texto no es único.
- **Cierre.**
  - En `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`.
  - Además: `npm run lint`, los tres `--comprobar`, los vectores regenerados idénticos, `npm run wasm`, `node --test test/cocoraWasm.test.js` y `git status --short shared client server` vacío.

## Review Focus

- **Celdas viejas del índice del sector.** JS mueve los colisionadores del sector al mundo sin cambiarlos de celda, y luego `getSafePromenadeRespawn` del sector los busca con `resolveSlidingHorizontal` en su marco.
  - Rust debe moverlos con `colisionador_mut`, sin volver a indexarlos.
  - Con eso, las piezas que quedaron fuera de la ventana (apagadas, o vueltas a encender por el reloj del levadizo) también cuentan igual.
  - Lo prueban las 200 líneas `respawn`.
- **Piezas móviles.** El orden de las operaciones:
  1. `resetMovingEnvelope` va antes de mirar la ventana, así que el cx del centro sale de la envolvente;
  2. fuera de la ventana: `enabled = false` y `meta.dead = true`, y `update` la salta;
  3. dentro: `meta.moving.urban` es `true` o `false` (la clave existe siempre);
  4. `setPlacement` pone `leafAngle = NaN`;
  5. cada tick: pose, después la urbanización (si `urban`) y después `placeCollider`.

  Lo prueban las líneas `reloj` y `puente`, que miran las piezas móviles del índice unido.
- **Orden en el tiempo.** El monte del Sur (`busy`) consulta el índice unido a medio armar, cuando los destructibles del Norte todavía están encendidos: el paso 3 los apaga después. Hay que copiar esos apagados al índice unido; si se apagan antes, el monte cambia. Lo prueba la sección `colliders`, con 1.056 árboles del monte.
- **El reflejo del Sur.** Al reflejar el Sur:
  - una caja pasa a `minX = ox − maxZ`, `maxX = ox − minZ`, `minZ = oz − maxX` y `maxZ = oz − minX` (lo de `placeCollider`);
  - el rumbo pasa a `Number((−π/2 − h).toFixed(4))`;
  - los carros de la avenida se dan la vuelta con `|along| > 0,9`.

  Lo prueban `vehicleSpawns`, `landmarks`, `lootSpawns` y `colliders`.
- **Orden de los grupos de piezas mudadas.** `Object.values(MALECON_EXTRA_COLLIDERS.central)` sigue el orden de inserción:
  - `benchWalls`, `benches`, `perimeterWalls`, `shakiraHedges` (pieza `shakira`), `soccerFence` (pieza `deportes`) y `shrubs`;
  - `malecon.bin` guarda ese orden;
  - `GrupoExtra` necesita el id de la pieza, no un booleano.

  Lo prueba `colliders`, entre los índices 44.722 y 46.026 de la semilla 202699.

---

Puntos de control en la lista `colliders` de la semilla 202699 (47.082 en total; los primeros índices de cada etapa):

| Desde | Etapa |
| --- | --- |
| 0 | Los sectores colocados: 6.489 del Central (de 11.871), 8.576 del Norte y 20.707 del Sur (de 20.811) |
| 35.772 | Bordes: el Central (1.211 árboles y 492 postes de malla), luego el Norte (1.845 y 618) |
| 39.938 | Bodegas del Norte: 1.174 postes y 55 cajas |
| 41.167 | Límite del lado ciudad (1.598) y paredes de los extremos (1.708) |
| 44.473 | Choques (249) |
| 44.722 | Piezas mudadas y skatepark |
| 46.026 | Monte del Sur (1.056) |

### Task 1: Huella del mapa unido en Node y prueba que falla

**Files:**
- Modify: `tools/rust/huellaMalecon.mjs`. Agrega:
  - `CLAVES_UNIDO`: las 44 claves de datos de `generateMap(seed, 'malecon_rio')`, de `mapId` a `BLOCK`.
  - `FUNCIONES_UNIDO`: las 16 funciones.
  - `seccionesUnido(map)`: las mismas comprobaciones de claves nuevas y faltantes que `seccionesSector`. Además:
    - `colliders = allColliders`;
    - `exclusion = { buckets, large }`;
    - `southContext = seccionContextoSur(...)`.
  - `movilesUnido(map)`: los colisionadores del índice unido con `meta.moving`, en su orden.
  - `consultasUnido(map)`: como `consultasSector`, con `createRNG(20261235)`. Las líneas son:
    - 50 `consulta` en el centro de colisionadores al azar;
    - 2.950 `consulta`: 40 % cerca de un colisionador, 40 % en el corredor (`cx` en [−699, 838] y `cz` en [−60, 40], `y` en [−3, 8]) y 20 % en todo [−700, 700]²;
    - las 9 `limite`;
    - 200 `respawn`;
    - 50 `centro` (`clampStormCenter`) y 50 `zona` (`limitPosition` con margen `[0, 1.2, 5, 30][i % 4]`);
    - 40 `reloj` (`sha` de `movilesUnido`);
    - la secuencia `puente` (`PASOS_PUENTE`): `moviles = sha(movilesUnido)` y `encendidos` sobre `allColliders`.

    Al final, `ctx.bascule = createBasculeControl()` y `updateSouthClock(0)`.
- Modify: `tools/rust/vectoresMalecon.mjs`. Por semilla escribe `malecon_rio_<semilla>.txt` con la misma forma que `malecon_<sector>_<semilla>.txt`: `seccion <clave> <sha>`, `consultas <sha>`, `hash <sha>`, y en 202699 cada línea de consulta. Con `--detalle`, las trazas. Usa `generateMap` de `shared/map/mapRegistry.js`.
- Create: `rust/cocora-map/tests/malecon_unido_paridad.rs`, con `unido_igual_que_node`, que compara las 5 semillas:
  - cada sección, con la primera hoja distinta de la traza;
  - las consultas línea a línea en 202699;
  - el hash.

  Copia la forma de `malecon_paridad.rs` (`sur_igual_que_node`).

**Interfaces:**
- Produces (lo que la prueba consume de las tareas 2 a 6):
  - `cocora_map::malecon::unido::mapa::MapaUnido`;
  - `MapaUnido::generar(seed: f64) -> MapaUnido`;
  - `secciones(&self) -> Vec<(String, Valor)>`;
  - `consultas(&mut self) -> Vec<String>`;
  - `huella(&mut self) -> (BTreeMap<String, String>, String)`, con las mismas firmas que `Sector`.

- [ ] **Step 1: Escribir las funciones de huella y los vectores.**
  - Run: `node tools/rust/vectoresMalecon.mjs --detalle && git status --short rust/cocora-map/tests/data`
  - Expected: aparecen 5 `malecon_rio_*.txt` y ningún otro vector cambia.
  - La sección `colliders` de 202699 tiene 47.082 elementos.
- [ ] **Step 2: Escribir la prueba y verla fallar.**
  - Run: `cargo test --locked -p cocora-map --test malecon_unido_paridad`
  - Expected: no compila (`unido::mapa` no existe).
- [ ] **Step 3: Punto de control:** ledger `Task 1`.

---

### Task 2: Lo que necesitan el índice, las piezas móviles y el sector

**Files:**
- Modify: `rust/cocora-map/src/espacial.rs`:
  - `adoptar(&mut self, c: Colisionador) -> usize`: `adopt` de JS, que lo registra solo en las celdas gruesas aunque venga de la rejilla fina;
  - `meta_mut(&mut self, i: usize) -> &mut Meta`.
- Modify: `rust/cocora-map/src/malecon/moviles.rs`:
  - `struct Colocacion { mirror: bool, ox: f64, oz: f64, urbano: (f64, f64) }`;
  - `poner_colocacion(&mut self, c: Colocacion)`, que deja `angulo_hoja = NaN`;
  - `marcar(&mut self, id: usize, urbano: Option<bool>)`: `None` = `dead`, que `update` salta;
  - `reiniciar_envolvente(idx: &mut IndiceColisiones, id: usize)` (`resetMovingEnvelope`), que lee `moving.env` de la meta;
  - `ids(&self) -> Vec<usize>`: los colisionadores de `every` y `leaf`, en orden;
  - `update` coloca cada pieza después de su pose: urbanización si `urbano`, luego `colocar`.
- Create: `rust/cocora-map/src/malecon/unido/colocar.rs`:
  - `colocar(f: &mut Forma, mirror: bool, ox: f64, oz: f64)` (`placeCollider`);
  - `correr(f: &mut Forma, dx: f64, dz: f64)` (`shiftUrban`);
  - `a_mundo_tramo(t: &Tramo, ox, oz, lx, lz) -> (f64, f64)` y `a_local_tramo` (`toWorld` y `toLocal`);
  - `rumbo_mundo(t: &Tramo, h: f64) -> f64` (`toWorldHeading`).
- Modify: `rust/cocora-map/src/malecon/datos.rs`: `GrupoExtra.piece: Option<String>`, el id de la pieza, en lugar del booleano. Arreglar sus usos en `sector.rs` con `.is_some()`.
- Modify: `rust/cocora-map/src/malecon/sector.rs`. Accesos `pub(crate)` para el mapa unido:
  - `colisiones_mut()` y `moviles_mut()`;
  - `ids_levadizo()`;
  - `arboles()` → `[(id_colisionador, Valor del árbol)]`;
  - `destructibles()` → `[(Valor, Vec<id_colisionador>)]`;
  - `seccion(&self, clave: &str) -> Option<Valor>`: lo mismo que `secciones()` para `landmarks`, `lootSpawns`, `vehicleSpawns`, `playerSpawn`, `maleconData`, `attractions`, `southContext` y `basculeCabinWorld`, sin calcular `colliders`.
- Test: pruebas unitarias en `colocar.rs` y `espacial.rs`, más `malecon_paridad` y `malecon_sur_paridad`, que deben seguir verdes.

**Interfaces:**
- Consumes: `Tramo` y `desplazamiento` (1d-2c-1).
- Produces: todo lo de arriba, con esas firmas.

- [ ] **Step 1: Pruebas unitarias que fallan.**
  - `colocar` reflejado: el cilindro `(x 1, z 2)` con `ox 10, oz 20` queda en `(8, 19)`, y la caja `[0, 1] × [2, 4]` queda en `minX 6, maxX 8, minZ 19, maxZ 20`.
  - `adoptar` de una caja: `cerca` la encuentra.
  - `Moviles::update` con una pieza marcada `dead` no la mueve.
  - Run: `cargo test --locked -p cocora-map --lib`
  - Expected: no compila.
- [ ] **Step 2: Implementar.**
- [ ] **Step 3: Ver pasar.**
  - Run: `cargo test --locked -p cocora-map --lib && cargo test --locked -p cocora-map --test malecon_paridad --test malecon_sur_paridad --test malecon_sur_piezas`
  - Expected: PASS. Sin colocación, los sectores dan lo mismo que antes.
- [ ] **Step 4: Punto de control:** ledger `Task 2`.

---

### Task 3: Sectores colocados y reloj sincronizado

**Files:**
- Create: `rust/cocora-map/src/malecon/unido/mapa.rs`, con `MapaUnido` y estos campos:
  - `tramos: Vec<TramoColocado>`, donde `TramoColocado { tramo: Tramo, sector: Sector, ox, oz, unido: Vec<Option<usize>>, metas: HashMap<usize, usize> }`;
  - `colisiones: IndiceColisiones` (`nuevo(10.0, 2.0)`).

  Por ahora, `generar` hace el paso 1 de JS. Para cada tramo, y para cada colisionador del sector en orden:
  1. si es móvil, reiniciar su envolvente;
  2. mirar la ventana con un margen de 0,5;
  3. fuera de la ventana: apagarlo y, si es móvil, marcarlo `dead`;
  4. dentro: decidir `urban` (no a los árboles con `treeId`), correrlo, colocarlo y adoptar la copia, con la meta copiada una sola vez por meta del sector;
  5. después del último colisionador: `poner_colocacion`, `mover_reloj(0)` del sector y `sincronizar`.

  Métodos:
  - `sincronizar(&mut self, i_tramo)`: copia `forma`, `enabled` y `walkable_top` de los ids de `moviles.ids()` y de `ids_levadizo()` al índice unido, si tienen copia;
  - `apagar(&mut self, i_tramo, id)`: en el sector y en su copia;
  - `poner_meta_objeto(&mut self, i_tramo, meta_id, clave, Valor)`: en los dos.
- Modify: `secciones()` (por ahora, solo `colliders`), `mover_reloj(t)` (cada sector y luego `sincronizar`) y `consultas()`. `huella()` sale de `secciones()` y `consultas()`, como en `Sector`.

**Interfaces:**
- Consumes: Tarea 2; `constantes_unido()`, `ventana_global`, `cx_local` y `desplazamiento` (1d-2c-1).
- Produces: `MapaUnido`, con `apagar`, `sincronizar` y `poner_meta_objeto` (para la Tarea 6).

- [ ] **Step 1: Correr la prueba.**
  - Run: `cargo test --locked -p cocora-map --test malecon_unido_paridad 2>&1 | grep -A3 "colliders"`
  - Expected: la primera hoja distinta de `colliders` es `colliders[35772]` o una posterior: falta lo que no son sectores.
- [ ] **Step 2: Mutación.** Volver a indexar el colisionador colocado en el índice del sector (por ejemplo, adoptarlo también allí). Debe cambiar algo del sector y, más adelante, fallar `respawn`. Restaurar, y anotar en el ledger el índice o la línea que falló.
- [ ] **Step 3: Punto de control:** ledger `Task 3`.

---

### Task 4: Piezas nuevas del mapa unido

**Files:**
- Create: `rust/cocora-map/src/malecon/unido/piezas.rs`, con `agregar_piezas(m: &mut MapaUnido)` y los pasos de JS en este orden:
  1. bordes: cilindros de árbol con `radio_arbol(kind, scale, 2.6)`, `minY 0.08`, `maxY 1.9·scale` y `malecon_static`; luego los postes `tall_fence` cada `ceil(hypot/0.7)`, colocados con su tramo;
  2. bodegas del Norte, colocadas sin correr (`bodegas::colisiones_bodegas_norte`), primero los postes y luego las cajas;
  3. límite del lado ciudad: cx de `ventana0[0] − 30` a `ventana2[1] + 30`, paso 1, y `map_limit`;
  4. paredes de los extremos: `cz` de −460 a `czCity + 1`, paso 1;
  5. postes de los choques;
  6. piezas mudadas, en el orden de los grupos de `extra.central` con `piece`, buscadas en `SOUTH_PLAZA.moved`;
  7. skatepark: las 4 torres, la barra (`lx` de 9,75 a ≤ 13,25 sumando 0,35) y las celdas elevadas.

  También guarda `sk_cx` y `sk_cz` en `MapaUnido`. Si no hay pieza `skatepark`, quedan en NaN.
- Modify: `mapa.rs`: `generar` llama a `agregar_piezas` después del paso 1, y guarda `bordes: [Option<BordeUrbano>; 3]` para `maleconData.segments[].edge`.

**Interfaces:**
- Consumes: `borde_urbano`, `choques`, `celdas_elevadas`, `colisiones_bodegas_norte`, `limites` y `ventana_global` (1d-2c-1); `colocar` y `a_mundo_tramo` (Tarea 2).
- Produces: `MapaUnido.sk_cx`, `sk_cz` y `bordes`.

- [ ] **Step 1: Correr la prueba.**
  - Expected: la primera hoja distinta de `colliders` es `colliders[46026]` o una posterior: solo falta el monte.
- [ ] **Step 2: Mutación.** Recorrer los grupos de `extra.central` en orden alfabético. Debe fallar en `colliders[44722..46026]`. Restaurar.
- [ ] **Step 3: Punto de control:** ledger `Task 4`.

---

### Task 5: Suelo del mapa unido y monte del Sur

**Files:**
- Create: `rust/cocora-map/src/malecon/unido/suelo.rs`, con métodos de `MapaUnido`:
  - `profundidad_skate(wx, wz) -> Option<f64>` (`skateDepthAt`);
  - `terreno`, `en_agua`, `superficie(...) -> Option<u8>` y `borde_rio(cx)` (`getRiverEdgeCz`), con el sector de `indice_tramo` y sus coordenadas locales;
  - `corriente(wx, wz)` (`getWaterFlowAt` del mapa unido, con `velocidad_corriente`);
  - `suelo(wx, wz, ref_y)`, `piso_bajo` y `cima_solida`, sobre el índice unido con `cerca(x, z, 0.9, 0.9)`;
  - `respawn_seguro`: el del sector, llevado al mundo, y luego `deslizar_horizontal` sobre el índice unido;
  - `botin_seguro`.
- Create: `rust/cocora-map/src/malecon/unido/monte.rs`: `monte_sur(m: &mut MapaUnido) -> Vec<ArbolMonte { x, z, scale, kind: f64 }>`.
  - Usa `Lcg::new(0x696e6e72)` de `borde.rs`, que pasa a `pub(crate)`.
  - `busy` usa `cerca(x, z, r, r)` sobre el índice unido a medio armar.
  - Se salta los puntos tapados por `bloqueo_industrial(perfil, lcx, loff, 3.5, true)` y `cano_adentro(lcx, loff, 2.5)`.
  - Cada árbol se adopta como cilindro: `r = 0.7` si `kind == 3`, si no `radio_arbol(kind, scale, 2.6)`; `maxY = 1.4` o `1.9·scale`.
- Modify: `mapa.rs`: llamar a `monte_sur` después de `agregar_piezas` y guardar `monte` para `boundary.innerTrees`.

**Interfaces:**
- Consumes: Tareas 3 y 4; `Sector::{terreno, en_agua, superficie, borde_rio, respawn_seguro}`; `deslizar_horizontal`.
- Produces: los métodos de suelo (para las consultas y las rejillas de la Tarea 6) y `MapaUnido.monte`.

- [ ] **Step 1: Correr la prueba.**
  - Expected: la sección `colliders` es igual en 202699; las demás todavía fallan.
- [ ] **Step 2: Mutación.** En `busy`, saltarse también los destructibles de `isNorthModelBuilding`, como si ya estuvieran apagados. Si el monte no cambia, la mutación es equivalente porque el Norte queda lejos: anotarlo y usar en su lugar `busy(x, z, 5)` en vez de 6, que debe fallar en `colliders[46026+]`. Restaurar.
- [ ] **Step 3: Punto de control:** ledger `Task 5`.

---

### Task 6: El resto de las secciones y las consultas

**Files:**
- Modify: `mapa.rs`. Agrega los pasos 2 a 6 de JS y `secciones()` con las 44 claves:
  - **`maleconTrees`.**
    - Id nuevo en orden de tramo, con `sector` igual a la clave del tramo y `x, z` en el mundo.
    - Fuera de la ventana: `destroyed: true` y colisionador apagado.
    - `meta.treeId = id`, en el sector y en la copia.
    - El `collider` se escribe desde el índice del sector.
  - **`maleconDestructibles`.** Si el destructible queda fuera de la ventana (margen 2) o es un edificio del modelo del Norte, se apagan sus colisionadores (`apagar`). Los demás llevan `pivot` en el mundo (corrido si es urbano) y `size` cambiado en el espejo.
  - **`attractions`.** Del Norte, con `pivotWorld` y `centerWorld` en el mundo.
  - **Listas del sector.**
    - `landmarks`, `lootSpawns` y `vehicleSpawns`, con `to_fixed(2)` y el rumbo como en el Review Focus.
    - El botín de las bodegas del Norte va antes del botín del sector Norte, con `y: 0.32`, `hint` de `['rifle', 'smg', 'shotgun', 'medkit', 'ammo', 'armor'][i % 6]` e `isHighTier = i % 3 == 0`.
  - **Del Central.** `playerSpawn`.
  - **Rejillas.** `heightGrid` y `surfaceGrid`, de 321², con `terreno` y `superficie`.
  - **`maleconData`.** Con `boundary` (`riverCz`, `innerTrees`) y `segments` (`edge`, `offset`, `matrix`, `data` del sector).
  - **Zona Sur.** `southContext` y `basculeCabinWorld`.
  - **Tormenta.** `stormPhases` (crudo) y `stormStart`.
  - **El resto.** Vacíos y fijos como en `Sector`. `exclusion` vacía (`RejillaExclusion::nueva(8.0)`).
- Modify: `consultas()` con todas las líneas de `consultasUnido`.

**Interfaces:**
- Consumes: Tareas 3 a 5; `Sector::seccion`, `arboles` y `destructibles` (Tarea 2); `inicio_tormenta`, `centro_tormenta`, `limitar_posicion`, `edificio_del_norte` y `botin_bodegas_norte` (1d-2c-1).
- Produces: `MapaUnido::huella()` completa.

- [ ] **Step 1: Correr la prueba.**
  - Run: `cargo test --locked -p cocora-map --test malecon_unido_paridad`
  - Expected: PASS en las 5 semillas, con las secciones, las consultas y el hash.
- [ ] **Step 2: Mutaciones.**
  - Quitar el giro de los carros reflejados. Debe fallar `vehicleSpawns`.
  - En `sincronizar`, no copiar `walkable_top`. Debe fallar una línea `puente` o `reloj`.

  Restaurar las dos.
- [ ] **Step 3: Tiempo.** Medir Rust en `--release` contra Node en la semilla 202699, la mediana de 10. Anotarlo en el ledger para la documentación.
- [ ] **Step 4: Punto de control:** ledger `Task 6`.

---

### Task 7: WASM, documentación y cierre

**Files:**
- Modify: `rust/cocora-wasm/src/lib.rs`: `malecon_sector_huella(seed, 'malecon_rio')` usa `MapaUnido`.
- Modify: `test/cocoraWasm.test.js`:
  - cambiar la aserción `'{}'` por la comparación con `generateMap(seed, 'malecon_rio')` en 202699 y 4294967295 (secciones, consultas y hash), como con los sectores;
  - el título nombra el mapa unido.
- Docs:
  - `docs/MIGRACION_RUST.md`: estado, la fila 1d-2c-2 hecha y la sección «Fase 1d-2c-2» con la tabla de tiempo;
  - `CAMBIOS.md` §29;
  - `rust/README.md`;
  - `CLAUDE.md`: la fila «Malecón en Rust» con «Fase 1d-2c-2»;
  - la skill `cocora-rust-paridad`.

- [ ] **Step 1: WASM.**
  - Run: `npm run wasm && node --test test/cocoraWasm.test.js`
  - Expected: 8/8 (la misma cantidad: cambia una aserción).
- [ ] **Step 2: Documentación.**
- [ ] **Step 3: Cierre** con todo lo de Global Constraints, en exit 0.
- [ ] **Step 4: Punto de control:** ledger `Task 7`.

## Lo que queda después

Con la 1d-2c-2 se cierra la fase 1d: todos los mapas de `generateMap` tienen puerto. Sigue la 1e (`cocora-sim`: `playerController` y colisiones).
