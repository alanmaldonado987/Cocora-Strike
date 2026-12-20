# Fase 1e-1: movimiento a pie del jugador. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `cocora_sim::paso_jugador` en Rust da, paso a paso, el mismo estado y los mismos eventos que `stepPlayer` de `shared/physics/playerController.js` en 10.000 pasos a pie por mapa, en los cuatro mapas jugables, y el WASM lo expone.

**Architecture:**
- **Crate nuevo `rust/cocora-sim`.** Depende de `cocora-math` y `cocora-map`; no tiene entrada ni salida.
- **Un trait de mapa.** `MapaFisico` dice lo que el movimiento le pregunta al mapa (`getGroundHeightAt`, `getFloorBelowY`, `isInWater`, `getWaterFlowAt`, `map.colliders`, `waterLevel`…). Lo implementan `Mapa` (Valle), `Escenario` (Pueblo y Carguero) y `MapaUnido` (Malecón), cuyas consultas ya son iguales a las de Node desde la 1c y la 1d.
- **Partición de la 1e.** La spec pide «`playerController` y colisiones» en una fase. Como en la 1c y la 1d, se parte en dos:
  - la **1e-1** (este plan) porta todo lo que hace un jugador a pie: suelo, aire, salto, agacharse, cuerpo a tierra, deslizarse, nadar, saltar obstáculos (`vault.js`), cobertura (`cover.js`), caída libre y paracaídas, abatido, arma emplazada, curación y escudo;
  - la **1e-2** porta los vehículos (`vehicleController.js`, asientos de `vehicles.js`, obstáculos de `vaultVehicles`) y la Luna del Río (`stepFerrisRider`).
  - En la 1e-1, `paso_jugador` se detiene con un mensaje si el estado es `VEHICLE` o si el jugador va en la rueda.
- **Sin Rapier.** El movimiento a pie no usa Rapier: solo el índice espacial (`queryNear`) y las alturas del mapa. Rapier, ya probado igual en la 1a, entra con los rayos del combate en la fase 2.
- **Cómo se prueba.** Un recorrido con semilla (`recorridoSim`) arma, para cada mapa, 40 corridas de 250 pasos desde inicios distintos. Mueve al jugador con entradas al azar y, tras cada paso, saca la huella del estado y de los eventos. La misma función existe en `tools/rust/` y en `cocora-sim`. Node escribe los SHA esperados y `cargo test` dice el primer paso distinto. Con `--traza`, también la primera hoja distinta.

**Tech Stack:** Rust (`cocora-sim` nuevo, `cocora-map`, `cocora-wasm`, `cocora_math::js`), Node (`tools/rust/*.mjs`), vectores en `rust/cocora-sim/tests/data/`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md): fila 1e («`cocora-sim`: `playerController` y colisiones — 10.000 pasos de movimiento idénticos»), «Paridad y pruebas» (movimiento idéntico bit a bit) y «Crates» (`cocora-sim`: física, `playerController` y colisiones, nativo y WASM).

## Global Constraints

- **Igualdad bit a bit con Node.**
  - Solo `cocora_math::js` (`sin`, `cos`, `atan2`, `tan`, `atan`, `exp`, `floor`, `ceil`, `round`, `min`, `max`, `abs`, `hypot(&[..])`, `to_uint32`).
  - Nunca `f64::sin`, `f64::round`, `f64::hypot`, `f64::exp` ni `f64::powf`. `f64::sqrt`, `+`, `-`, `*`, `/` y `%` sí sirven.
  - Mismo orden de operaciones, de consultas al índice (`queryNear`) y de llamadas al generador.
- **Semántica de JS.** Se copia tal cual: `x || 0`, `?? WATER_LEVEL` frente a `?? 0`, `Number.isFinite`, `>>> 0`, `Math.max` con NaN y las claves que JS crea en el estado a medio camino.
- **Medidas de cada mapa.** Nunca una medida fija del Cocora: `map.waterLevel ?? WATER_LEVEL`, `map.worldHalf ?? WORLD_HALF` e `isMaleconMapId(map.mapId)` (CLAUDE.md).
- **Lo que no se toca.** No se tocan `client/`, `server/` ni `shared/`. Sí se pueden tocar `test/cocoraWasm.test.js`, `tools/rust/`, `.github/workflows/rust.yml` y, en `cocora-map`, la visibilidad de lo que el trait necesita.
- **Datos.** Las constantes de `shared/config.js` y vecinos se hornean con `tools/rust/hornearSim.mjs` en un `.rs` generado (`#[rustfmt::skip]`), que el CI comprueba con `--comprobar`. No se copian a mano.
- **Estilo.** Identificadores de Rust en español, con `///` que nombra la función de JS que portan.
- **Git.** No hacer commit ni push sin que el usuario lo pida: los «Punto de control» se anotan en el ledger.
- **Entorno (Bash de Windows).** `export PATH="$HOME/.cargo/bin:$PATH"`. Las ediciones se hacen con scripts de node que fallan si el texto no es único.
- **Cierre.**
  - En `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`.
  - Además: `npm run lint`, los cuatro `--comprobar`, los vectores regenerados idénticos, `npm run wasm`, `node --test test/cocoraWasm.test.js` y `git status --short shared client server` vacío.

## Review Focus

- **El nivel del agua según quién pregunta.** Casi todo usa `map.waterLevel ?? WATER_LEVEL`. Pero la salida trepando del agua (línea ~982) usa `?? 0`. Y `isSwimmingAt` cambia el umbral en el Malecón (`waterY + 0.15` frente a `waterY − 0.35`).
  - El trait devuelve `Option<f64>`, y cada sitio aplica su propio valor por defecto.
  - Lo prueban las corridas que empiezan en el agua, en el Valle (sin `waterLevel`) y en el Malecón.
- **Entradas raras.** Hay que copiar exactamente:
  - `moveX` o `moveZ` ausentes (`|| 0`);
  - un `yaw` o un `pitch` no finitos, que se ignoran (`Number.isFinite`);
  - `buttons` pasados por `>>> 0`;
  - un `equipped` que no está en `WEAPONS` (`?.moveSpeedMult || 1.0`).
  - El recorrido mete un 1 % de pasos con `yaw = NaN` y un arma desconocida en una corrida de cada mapa.
- **Claves que JS crea a medio camino.** Lo que JS no declara en `createPlayerKinematicState` (`parachuteToggleCooldown`, `prevParachuteHeld`, `swimClimbT`) empieza como `undefined`:
  - `undefined > 0` es falso;
  - `Math.max(0, undefined − dt)` da NaN.
  - En Rust esos campos son `Option<f64>`. La huella los escribe con la lista fija `CAMPOS_ESTADO`, y un campo ausente se escribe `undefined`.
- **Orden de las consultas al índice.** `resolveSlidingHorizontal`, `hasCapsuleClearance`, `querySupportSurfaceY`, `swimClimbObstacleTop`, `findVaultableObstacle` y `detectCover` recorren `queryNear` en su orden y se quedan con el primero o el mejor. Con un empate, el orden decide. Rust usa `IndiceColisiones::cerca` y `deslizar_horizontal` de `cocora-map`, que ya son iguales.
- **Lo propio de cada mapa.** Lo cubren inicios dirigidos de `recorridoSim` (inicio 5):
  - en el Carguero, `getGroundHeightAt` con pisos bajo cubierta, romper ventanas (`vaultBreakWindowId`) y trepar contenedores;
  - en el Malecón, salir del río trepando y la corriente (`getWaterFlowAt`).

---

## Interfaces compartidas

```rust
// cocora-sim/src/mapa.rs
pub trait MapaFisico {
    fn map_id(&self) -> &str;                         // map.mapId
    fn nivel_agua(&self) -> Option<f64>;              // map.waterLevel
    fn medio_ancho(&self) -> Option<f64>;             // map.worldHalf
    fn colisiones(&mut self) -> &mut IndiceColisiones; // map.colliders
    fn suelo(&mut self, x: f64, z: f64, ref_y: Option<f64>) -> f64; // getGroundHeightAt
    fn terreno(&mut self, x: f64, z: f64) -> f64;     // getTerrainHeightAt
    fn piso_bajo(&mut self, x: f64, y: f64, z: f64) -> f64; // getFloorBelowY
    fn en_agua(&mut self, x: f64, y: f64, z: f64) -> bool;  // isInWater
    fn corriente(&mut self, x: f64, z: f64) -> Option<(f64, f64)>; // getWaterFlowAt (None si el mapa no la tiene)
    fn ventanas(&self) -> &[Ventana];                 // map.windows (id y lo que use vault.js)
    fn contenedores(&self) -> &[Contenedor];          // map.containers (vacío si no hay)
    fn limites_juego(&self) -> Option<[f64; 4]>;      // map.playBounds (minX, maxX, minZ, maxZ), solo para el recorrido
}

// cocora-sim/src/estado.rs
pub struct EstadoJugador { /* un campo por clave de createPlayerKinematicState, mismos nombres en snake_case;
                              los perezosos como Option<f64>/Option<bool>; downed: bool; shield: f64;
                              state y move_mode como &'static str */ }
impl EstadoJugador { pub fn nuevo() -> Self; pub fn valor(&self) -> Valor; }
pub struct Entrada { pub buttons: f64, pub move_x: Option<f64>, pub move_z: Option<f64>,
                     pub yaw: Option<f64>, pub pitch: Option<f64>, pub equipped: Option<String> }
pub struct Eventos { /* claves de createStepEvents salvo `vehicle` */ }
impl Eventos { pub fn nuevos() -> Self; pub fn reiniciar(&mut self); pub fn valor(&self) -> Valor; }
pub struct Opciones { pub reloading: bool }

// cocora-sim/src/jugador.rs
pub fn paso_jugador(e: &mut EstadoJugador, entrada: &Entrada, dt: f64, mapa: &mut impl MapaFisico,
                    op: &Opciones, ev: &mut Eventos);

// cocora-sim/src/recorrido.rs
pub fn recorrido(mapa: &mut impl MapaFisico, semilla: u32, traza: bool) -> Vec<String>;
```

`Valor` y `huella` son los de `cocora_map::huella`. El `sha16` de un paso son los primeros 16 hex de `sha_lineas(huella(estado,'e') ++ huella(eventos,'v'))`.

---

### Task 1: Crate `cocora-sim`, constantes horneadas y estado del jugador

**Files:**
- Create: `tools/rust/hornearSim.mjs`, `rust/cocora-sim/{Cargo.toml,src/lib.rs,src/config_datos.rs (generado),src/estado.rs}`, `tools/rust/huellaSim.mjs`
- Modify: `rust/Cargo.toml` (miembro nuevo), `rust/Cargo.lock`

**Interfaces:**
- Produces: `config_datos.rs` con `SIM_DT`, `PLAYER_RADIUS`, `PLAYER_HEIGHT`, `PLAYER_CROUCH_HEIGHT`, `PLAYER_PRONE_HEIGHT`, `PLAYER_SLIDE_HEIGHT`, `PLAYER_CROUCH_EYE_HEIGHT`, `WATER_LEVEL`, `WORLD_HALF`, `BOTONES` (los 8 de `PLAYER_INPUT_BUTTONS`), `MOVE_MODE` y `PLAYER_STATE` (textos), y los campos numéricos de `MOVEMENT_CONFIG`, `SWIM_CONFIG`, `SLIDE_CONFIG`, `SLIDE_FEEL_CONFIG`, `PARACHUTE_CONFIG`, `HEAL_CONFIG`, `DEPLOY_CONFIG` y `COVER_CONFIG`. También `ARMAS: &[(&str, bool /*deploy*/, Option<f64> /*moveSpeedMult*/)]`, `ONE_HAND_WEAPON_IDS`, `SHIELD_FRONT_SPEED`, `DOWNED_CRAWL_SPEED` y `CLIMBABLE_ERA_KEYS`. Cada objeto de JS va en un módulo con sus constantes: `movimiento::GROUND_ACCEL`…
- Produces: `EstadoJugador`, `Entrada`, `Eventos`, `Opciones` (bloque de interfaces).
- Produces en `huellaSim.mjs`: `CAMPOS_ESTADO` y `CAMPOS_EVENTOS` (listas fijas), `valorEstado(state)`, `valorEventos(ev)` y `sha16(state, ev)`.

- [ ] **Step 1: El horneado y su prueba.**
  - `node tools/rust/hornearSim.mjs` escribe `config_datos.rs`; con `--comprobar`, sale con 1 si el archivo no está al día.
  - Hay dos pruebas de Rust en `estado.rs`:
    - `estado_nuevo_como_node`: la huella de `EstadoJugador::nuevo().valor()` es igual a la de `createPlayerKinematicState()`, guardada en `tests/data/sim_funciones.txt` con la clave `estado-nuevo`;
    - `eventos_nuevos_como_node`: lo mismo con `createStepEvents()` sin `vehicle`.
- [ ] **Step 2: Correr `cargo test -p cocora-sim`.** Expected: FAIL (no existe `EstadoJugador`).
- [ ] **Step 3: Escribir `estado.rs`.** Los campos perezosos (`parachuteToggleCooldown`, `prevParachuteHeld`, `swimClimbT`) van como `Option`, y `valor()` los escribe como `undefined` (`Valor::Indefinido` o el equivalente de `huella.rs`) si son `None`.
  - Si `vectoresSim.mjs` encuentra en un estado de Node una clave que no está en `CAMPOS_ESTADO`, falla con «clave nueva: <k>».
- [ ] **Step 4: Correr `cargo test -p cocora-sim` y `node tools/rust/hornearSim.mjs --comprobar`.** Expected: PASS y exit 0.
- [ ] **Step 5: Mutación.** Cambiar un número de `MOVEMENT_CONFIG` en el `.rs` generado. Expected: `--comprobar` sale con 1. Restaurar.
- [ ] **Step 6: Punto de control.**

### Task 2: El trait de mapa y sus tres implementaciones

**Files:**
- Create: `rust/cocora-sim/src/mapa.rs`, `rust/cocora-sim/tests/mapas_paridad.rs`, `tools/rust/vectoresSim.mjs` (modo `mapas`)
- Modify: lo mínimo de visibilidad en `cocora-map` (`Mapa`, `Escenario`, `MapaUnido`: `pub` donde hoy es `pub(crate)`), sin cambiar comportamiento

**Interfaces:**
- Consumes: `ConsultasMapa` (Valle y escenarios) y los métodos de `MapaUnido` en `unido/suelo.rs`.
- Produces: `MapaFisico` (bloque de interfaces) para `Mapa`, `Escenario` y `MapaUnido`. Además, `fn mapa_de(map_id: &str, seed: f64) -> Box<dyn …>` (o un enum `MapaJugable`), usado por el recorrido, la prueba y el WASM.

- [ ] **Step 1: Prueba `mapas_responden_como_en_node`.**
  - Para `cocora` 202699, `malecon_rio` 202699, `pueblo_atomico` 7 y `carguero` 7, se generan 300 puntos con `createRNG(20261301)` dentro de `playBounds`, o de ±`worldHalf ?? WORLD_HALF`.
  - Para cada punto, la línea es `mapa <id> <x> <y> <z> = <suelo> <suelo con refY = y> <terreno> <piso_bajo> <en_agua> <corriente o '-'>`.
  - Se escriben además `mapId`, `waterLevel` (o `undefined`), `worldHalf` (o `undefined`), y el número de ventanas y de contenedores.
  - Archivo: `tests/data/sim_mapas.txt`.
- [ ] **Step 2: Correr la prueba.** Expected: FAIL (falta `MapaFisico`).
- [ ] **Step 3: Escribir `mapa.rs`.**
  - `Ventana` lleva lo que lee `vault.js` de `map.windows`: id y lo que use `breakWindowId`. Revisar `vault.js` ~159.
  - `Contenedor` lleva lo que lee de `map.containers`. Revisar `vault.js` ~55.
- [ ] **Step 4: Correr la prueba.** Expected: PASS.
- [ ] **Step 5: Mutación.** Dar `Some(WATER_LEVEL)` como `nivel_agua` del Valle. Expected: la línea `waterLevel` de `cocora` falla. Restaurar.
- [ ] **Step 6: Punto de control.**

### Task 3: Colisiones del personaje (`collision.js` y ayudantes de `playerController.js`)

**Files:**
- Create: `rust/cocora-sim/src/colision.rs`, `rust/cocora-sim/tests/funciones_paridad.rs`
- Modify: `tools/rust/vectoresSim.mjs` (modo `funciones`)

**Interfaces:**
- Produces:
  - `profundidad_agua(m, x, z) -> f64` (`getWaterDepthAt`);
  - `nadando_en(m, x, y, z) -> bool` (`isSwimmingAt`);
  - `altura_flote(m, x, z) -> f64` (`getSwimFloatY`);
  - `paso_fisico_personaje(m, e, vx, vz, dt, …)` (`stepCharacterPhysics`, con su firma de JS);
  - `cabe_capsula(m, x, pies_y, z, radio, alto) -> bool` (`hasCapsuleClearance`);
  - `superficie_apoyo(m, x, y, z, radio, alcance) -> f64` (`querySupportSurfaceY`);
  - `cima_para_trepar_nadando(m, x0, z0, x1, z1, min_y, max_y) -> f64` (`swimClimbObstacleTop`);
  - `friccion_suelo`, `friccion_aire`, `acelerar_horizontal` (`applyGroundFriction`, `applyAirFriction`, `accelerateHorizontal`);
  - `velocidad_descenso(alt, estado, pitch) -> f64` (`computeTargetDescentSpeed`).
  - `resolveSlidingHorizontal` es `cocora_map::deslizar::deslizar_horizontal`, con `world_half = medio_ancho().unwrap_or(WORLD_HALF)`.

- [ ] **Step 1: Prueba `funciones_como_node`.**
  - `vectoresSim.mjs funciones` escribe, por mapa, 1.500 casos de cada función de mapa. Los puntos se toman como en la Task 2: la mitad en el centro de un colisionador al azar, desplazado ±2 m, y la otra mitad sueltos.
  - Escribe también 2.000 casos de cada función pura, con estados al azar. Incluyen velocidades 0, `dt` 0 y `NaN` en `wishDir`.
  - Formato: `<funcion> <args en hex> = <resultado en hex>`. Las funciones que mutan el estado escriben los campos que tocan.
  - Si las trazas están, la prueba dice el primer caso distinto.
- [ ] **Step 2: Correr la prueba.** Expected: FAIL.
- [ ] **Step 3: Escribir `colision.rs`.** Se porta del JS de `collision.js` (líneas 44–320) y de `playerController.js` (53–72, 249–395).
- [ ] **Step 4: Correr la prueba.** Expected: PASS.
- [ ] **Step 5: Mutación.** En `nadando_en`, usar `waterY − 0.35` también en el Malecón. Expected: falla un caso de `nadando_en` en `malecon_rio`. Restaurar.
- [ ] **Step 6: Punto de control.**

### Task 4: Saltar obstáculos (`vault.js`) y cobertura (`cover.js`)

**Files:**
- Create: `rust/cocora-sim/src/salto.rs`, `rust/cocora-sim/src/cobertura.rs`
- Modify: `tools/rust/vectoresSim.mjs` (modo `funciones`: casos nuevos), `rust/cocora-sim/tests/funciones_paridad.rs`

**Interfaces:**
- Produces:
  - `obstaculo_saltable(m, x, y, z, yaw) -> Option<Salto>` (`findVaultableObstacle` con `vaultVehicles = null`). `Salto` tiene los campos que devuelve JS: clase, destino, cima, duración y `breakWindowId`.
  - `leer_cobertura(e, botones, wish_x, wish_z) -> u32` (`readCoverInput`);
  - `detectar_cobertura(m, x, y, z, yaw, alcance) -> Cobertura` (`detectCover`);
  - `paso_cobertura(e, bits, m)` (`stepCover`).
- La rama de vehículos de `findVaultableObstacle` queda para la 1e-2: un `// 1e-2` en su sitio.

- [ ] **Step 1: Casos nuevos en `funciones`.**
  - `obstaculo_saltable`: 3.000 casos por mapa. Cada caso parte a 0,3–1,5 m de un colisionador al azar, mirando hacia él con ±0,6 rad. En el Carguero, la mitad junto a ventanas y contenedores.
  - `detectar_cobertura`: 2.000 casos por mapa, igual que el anterior.
  - `paso_cobertura`: 500 secuencias de 20 pasos con bits al azar. Cada paso escribe el estado de cobertura.
- [ ] **Step 2: Correr la prueba.** Expected: FAIL.
- [ ] **Step 3: Escribir `salto.rs` y `cobertura.rs`.** `Math.round(n * 1000) / 1000` es `js::round`.
- [ ] **Step 4: Correr la prueba.** Expected: PASS.
- [ ] **Step 5: Mutación.** Recorrer al revés los resultados de `cerca` en `detectar_cobertura`. Expected: falla un caso de `detectar_cobertura`. Restaurar.
- [ ] **Step 6: Punto de control.**

### Task 5: `stepPlayer` a pie y el recorrido en el Valle

**Files:**
- Create: `rust/cocora-sim/src/jugador.rs`, `rust/cocora-sim/src/recorrido.rs`, `tools/rust/recorridoSim.mjs`, `rust/cocora-sim/tests/movimiento_paridad.rs`
- Modify: `tools/rust/vectoresSim.mjs` (modo `recorrido`, que escribe `tests/data/sim_<mapId>.txt` y, con `--traza`, `tests/data/trazas/sim_<mapId>.txt`)

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: `paso_jugador` y `recorrido` (bloque de interfaces).

**El recorrido** (`recorridoSim(map, semilla)` en JS, `recorrido` en Rust). Lo escribe primero JS; Rust lo copia con las mismas llamadas a `rng()` en el mismo orden.
- Datos fijos:
  - `rng = createRNG(semilla)`;
  - área: `playBounds`, o ±`0.9 × (worldHalf ?? WORLD_HALF)`;
  - `ARMAS_RECORRIDO = ['fists','pistol','smg','rifle','lmg_m60','hmg_m2','mortar_60mm','tatuco','throwable','sin_arma']` (`sin_arma` no existe en `WEAPONS`);
  - `PROB = {JUMP:0.12, SPRINT:0.45, CROUCH:0.12, SLIDE:0.08, ADS:0.2, PARACHUTE:0.05, PRONE:0.06, COVER:0.05}`;
  - `PASOS_X = [-1, -0.5, 0, 0.5, 1]`.
- Cada corrida `r` de 0 a 39:
  1. `inicio = r % 6`.
     - 0: suelo en un punto al azar. `x`, `z` uniformes en el área, `y = suelo(x, z)`.
     - 1: junto a un colisionador al azar `c`. Desde su centro, `±u(0.6, 2)` en x y en z. `y = suelo(x, z, c.maxY + 0.5)`.
     - 2: en el agua. Hasta 60 puntos al azar hasta que `profundidad_agua > 1.2`; con eso, `y = altura_flote(x, z)`. Si no hay, igual que el 0.
     - 3: caída libre. `state = SKYDIVING`, `y = terreno(x, z) + 300 + rng() × 300`, `jumpStartAltitude = y`.
     - 4: sobre un colisionador al azar. Centro de la cima, con `y = c.maxY`.
     - 5: dirigido. En el Carguero, un contenedor o una ventana al azar a 1 m. En el Malecón, un punto del río a 3 m del muro. En los otros dos mapas, igual que el 1.
  2. Se crea el estado con `createPlayerKinematicState({ x, y, z, yaw: u(-π, π), equipped: ARMAS_RECORRIDO[r % 10], downed: r % 9 === 8, shield: r % 3 === 0 ? 50 : 0, … })`, más lo del inicio.
  3. Para cada paso `i` de 0 a 249:
     - Si `restante === 0`, cambia la intención:
       - `restante = 5 + floor(rng() × 36)`;
       - `moveX = PASOS_X[floor(rng() × 5)]` y `moveZ` igual;
       - `held` toma, en el orden de `PROB`, cada botón con `rng() < p`;
       - `giro = (rng() − 0.5) × 0.12`;
       - `pitch = (rng() − 0.5) × 2.4`;
       - si `rng() < 0.08`, se invierte `isHealing`;
       - si `rng() < 0.05`, se invierte `reloading`.
     - Luego, en cada paso:
       - `buttons = held`;
       - si `rng() < 0.15`, `buttons ^= JUMP`;
       - si `rng() < 0.05`, `buttons ^= CROUCH`;
       - `yaw += giro`;
       - `yawIn` es NaN si `rng() < 0.01`; si no, es `yaw`;
       - `stepPlayer(state, {seq: i, buttons, moveX, moveZ, yaw: yawIn, pitch, equipped: state.equipped}, SIM_DT, map, {eventsOut: ev, reloading})`;
       - `restante -= 1`;
       - se escribe la línea `paso <r> <i> <sha16>`. Con traza, además las hojas.
  4. Un estado que llega a `VEHICLE`, `PLANE`, `LOBBY` o `DEAD`, o a montar la rueda, no puede salir de este recorrido. Si sale, es un error de la herramienta.

- [ ] **Step 1: `recorridoSim.mjs` y vectores del Valle.**
  - `node tools/rust/vectoresSim.mjs recorrido cocora --traza` escribe `sim_cocora.txt` con 10.000 líneas `paso`, una línea `mapa cocora 202699 <sha de todo>` y, en la cabecera, cuántos pasos pasaron por cada `moveMode` y por cada `state`.
  - Expected: `ground`, `skydiving` y `parachuting` aparecen al menos 50 veces cada uno, hay al menos 50 pasos con `isSwimming` y al menos 20 saltos de obstáculo y 20 coberturas. (`stepPlayer` no pone `state = swimming`: nadar es `isSwimming`.) Si no, se ajusta `PROB` en el plan antes de seguir (Ruling).
- [ ] **Step 2: Prueba `movimiento_igual_que_node` con `cocora`.** Para cada mapa con vectores, `recorrido(mapa, 20261302, traza)` da las mismas líneas. Si hay trazas, dice la primera hoja distinta del primer paso distinto. Expected: FAIL (falta `paso_jugador`).
- [ ] **Step 3: Escribir `jugador.rs`.** Se porta `stepPlayer`, `stepPlayerCore` e `integrateGroundAirMotor` en su orden:
  - `readCoverInput` antes y `stepCover` después;
  - la rama de vehículo (~642) y la de la rueda (~665) se detienen con `panic!("1e-2: …")`;
  - `dampScalar` usa `js::exp`.
- [ ] **Step 4: Correr la prueba con `cocora`.** Expected: PASS, 10.000 pasos.
- [ ] **Step 5: Mutaciones.**
  - Quitar el `Number.isFinite` del `yaw`. Expected: falla en el primer paso con `yaw = NaN`.
  - Usar `?? WATER_LEVEL` en la línea ~982. Expected: no falla en el Valle (es solo del Malecón); anotar que lo prueba la Task 6.
  - Restaurar.
- [ ] **Step 6: Punto de control.**

### Task 6: El recorrido en el Malecón, el Pueblo y el Carguero

**Files:**
- Modify: lo que haga falta en `jugador.rs`, `colision.rs`, `salto.rs` y `mapa.rs`; vectores `sim_malecon_rio.txt`, `sim_pueblo_atomico.txt` y `sim_carguero.txt`

- [ ] **Step 1: Vectores de los tres mapas.** `node tools/rust/vectoresSim.mjs recorrido --traza`, con las mismas comprobaciones de cobertura de la Task 5. Además: en el Malecón, al menos una salida trepando (`swimClimbT`) y pasos con corriente; en el Carguero, al menos una ventana rota (`vaultBreakWindowId`) y un contenedor trepado.
- [ ] **Step 2: Correr `movimiento_igual_que_node` con los cuatro mapas.** Expected: FAIL o PASS. Cada falla se corrige en el código de Rust, nunca en los vectores.
- [ ] **Step 3: Correr hasta que pase.** Expected: PASS, 40.000 pasos.
- [ ] **Step 4: Mutaciones.**
  - La de `?? 0` de la Task 5. Expected: falla en el Malecón.
  - Saltarse `vaultBreakWindowId`. Expected: falla en el Carguero.
  - Restaurar.
- [ ] **Step 5: Tiempo.** 10.000 pasos en `cocora` y en `malecon_rio`, mediana de 10, Rust `--release` frente a Node calentado. Se mide solo el paso, sin la huella. Anotar en el ledger.
- [ ] **Step 6: Punto de control.**

### Task 7: WASM, CI, documentación y cierre

**Files:**
- Modify:
  - `rust/cocora-wasm/{Cargo.toml,src/lib.rs}`, `test/cocoraWasm.test.js`;
  - `.github/workflows/rust.yml`: rutas `shared/physics/**`, `shared/shield.js`, `shared/downed.js` y `shared/weaponGroups.js`; `hornearSim.mjs --comprobar`; `vectoresSim.mjs` en Linux;
  - `docs/MIGRACION_RUST.md`, `CAMBIOS.md`, `CLAUDE.md`, `rust/README.md`, `.claude/skills/cocora-rust-paridad/SKILL.md`.

- [ ] **Step 1: Prueba WASM.**
  - `sim_huella(map_id, seed)` devuelve `{"mapa": "<sha de todas las líneas del recorrido>", "pasos": N}`.
  - En `test/cocoraWasm.test.js`, para `cocora` 202699 y `carguero` 7, se compara con `recorridoSim` de Node sobre el `shared/` vivo.
  - Expected: FAIL antes de exportar y PASS después; 9/9.
- [ ] **Step 2: CI.** Agregar al workflow lo de arriba. El workflow corre `vectoresSim.mjs` y luego `git diff --exit-code rust/cocora-sim/tests/data`.
- [ ] **Step 3: Documentación.**
  - En `MIGRACION_RUST.md`:
    - el Estado;
    - la tabla de fases: 1e partida en 1e-1 (hecha) y 1e-2 (vehículos y Luna del Río);
    - la sección «Fase 1e-1» con la tabla de tiempos.
  - `CAMBIOS.md` §30.
  - `rust/README.md`: el crate nuevo.
  - `CLAUDE.md`: fila «Movimiento en Rust».
    - Si cambias `shared/physics/playerController.js`, `collision.js`, `vault.js`, `cover.js` o las constantes de movimiento de `config.js`, corre `node tools/rust/hornearSim.mjs`, `node tools/rust/vectoresSim.mjs --traza` y `cargo test`.
    - Una clave nueva del estado hace fallar `vectoresSim.mjs` hasta que se agregue en `CAMPOS_ESTADO` y en Rust.
    - Agregar la misma nota en la fila de `playerController.js`.
  - Skill `cocora-rust-paridad`: el crate nuevo y la regla de las claves perezosas.
- [ ] **Step 4: Cierre.** Las comprobaciones de «Global Constraints», todas. Expected: todo pasa; vectores idénticos; `shared/`, `client/` y `server/` sin cambios.

## Lo que queda después

- **1e-2:** `vehicleController.js` (`stepVehicle` y eventos), asientos (`seatWorldPos`), `vaultVehicles` en `findVaultableObstacle` y `stepFerrisRider`. Con eso, `stepPlayer` queda completo.
- **1f:** `client/js/net/prediction.js` con el WASM detrás de un interruptor, más `reconcile.js` y el decodificador de `cocora-proto`.
