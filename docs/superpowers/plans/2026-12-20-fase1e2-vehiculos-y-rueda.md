# Fase 1e-2: vehículos y Luna del Río. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `stepPlayer` queda completo en Rust. `paso_jugador` da, paso a paso, el mismo estado y los mismos eventos que Node también para el conductor y los pasajeros de un vehículo, para quien salta por encima de un carro y para el pasajero de la Luna del Río. `paso_vehiculo` da lo mismo que `stepVehicle`, con el helicóptero incluido, en los cuatro mapas jugables.

**Architecture:**
- **Todo va en `rust/cocora-sim`.** Sobre la 1e-1 (`MapaFisico`, `EstadoJugador`, `paso_jugador`, `huella`), en módulos nuevos:
  - `vehiculo.rs`: `stepVehicle`;
  - `helicoptero.rs`: `stepHelicopter`;
  - `carroceria.rs`: `pushBodyOut`, `vehicleLocalToWorld`, `worldToVehicleLocal` y `seatWorldPos`;
  - `rueda.rs`: `stepFerrisRider`.
- **En `salto.rs`** va `findVaultableVehicle`.
- **En `jugador.rs`** se agregan las ramas `VEHICLE` y `ridingAttraction` de `stepPlayer`, que hoy son un `panic!` y un comentario.
- **Los datos de `VEHICLE_TYPES` se hornean**, solo los campos que lee la física, con `tools/rust/hornearSim.mjs`.
- **Cómo se prueba.** Con un recorrido nuevo, `recorridoVehiculos`, que existe igual en `tools/rust/recorridoVehiculos.mjs` y en `recorrido_vehiculos.rs`. Tiene dos partes:
  - **conducción:** `stepVehicle` directo, con y sin conductor;
  - **jugador:** conductor y pasajero, a pie junto a carros parados, y en la rueda (solo en el Malecón).
- **Qué se escribe.** Node escribe un SHA por paso en `sim_veh_<mapId>.txt` y, con `--traza`, las hojas en `tests/data/trazas/` (fuera de git). El recorrido de la 1e-1 no cambia de forma; sí cambian sus huellas, porque los eventos ganan `vehicle`.

**Tech Stack:** Rust (`cocora-sim`, `cocora-map`, `cocora-wasm`, `cocora_math::js`), Node (`tools/rust/*.mjs`), vectores en `rust/cocora-sim/tests/data/`.

**Spec:** [docs/MIGRACION_RUST.md](../../MIGRACION_RUST.md):
- fila 1e-2 («vehículos (`vehicleController.js`, asientos, saltar carros) y Luna del Río (`stepFerrisRider`) — 10.000 pasos de movimiento idénticos»);
- «Paridad y pruebas»;
- «Crates».

## Global Constraints

- **Igualdad bit a bit con Node.**
  - Solo `cocora_math::js`: `sin`, `cos`, `atan2`, `tan`, `atan`, `exp`, `floor`, `min`, `max`, `abs`, `hypot(&[..])` y `to_uint32`.
  - Nunca `f64::sin`, `f64::tan`, `f64::atan`, `f64::exp`, `f64::hypot` ni `f64::powf`. `f64::sqrt`, `+`, `-`, `*`, `/` y `%` sí sirven.
  - El `%` de `f64` en Rust da el mismo signo que el de JS.
  - Mismo orden de operaciones, de consultas al índice y de llamadas al generador.
  - `vehicleController.js` usa `Math.exp`, `Math.tan` y `Math.atan`; van con sus equivalentes de `js`.
- **Semántica de JS.** Se copia tal cual:
  - `(input.buttons ?? 0) >>> 0` y `Number.isFinite(input?.moveZ)`;
  - `veh.pitch || 0`, `t.wheels[0]?.r || 0.4` y `Math.abs(...) || 1`;
  - `map.attractions?.ferris?.corridorRotY || 0` e `input?.moveX || 0`;
  - `input === null`, que es un vehículo sin conductor.
- **Medidas de cada mapa.** `map.waterLevel ?? WATER_LEVEL` y `map.worldHalf ?? WORLD_HALF`. Además, `map.limitPosition` solo existe en el Malecón.
- **Lo que no se toca.** No se tocan `client/`, `server/` ni `shared/`. Sí se pueden tocar:
  - `test/cocoraWasm.test.js`, `tools/rust/` y `.github/workflows/rust.yml`;
  - en `cocora-map`, accesos mínimos.
- **Datos.**
  - Lo exportado de `shared/` se hornea con `hornearSim.mjs`: `VEHICLE_TYPES`, `SEATED_FEET_BELOW_SEAT` y `FERRIS_RIDE`. El CI lo comprueba con `--comprobar`.
  - Las constantes privadas de un módulo se copian a mano junto a la función que las usa, con un `///` que nombra su origen. Es la misma regla de `salto.rs` en la 1e-1. Son `SLOPE_G`…`STEP_UP` de `vehicleController.js` y las de `helicopterController.js`, `bodyPush.js` y `HOOD_MAX*` de `vault.js`.
- **Peso de los vectores.** Lo nuevo que va a git suma menos de 1,5 MB. Por eso se guarda un SHA por paso y no las entradas.
- **Estilo.** Identificadores en español, con `///` que nombra la función de JS que portan.
- **Git.** No hacer commit ni push sin que el usuario lo pida.
- **Entorno (Bash de Windows).** `export PATH="$HOME/.cargo/bin:$PATH"`. Ediciones con scripts de node que fallan si el texto no es único (los archivos con CRLF, con el editor).
- **Cierre.**
  - En `rust/`: `cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`.
  - Además:
    - `npm run lint` y los cuatro `--comprobar`;
    - los vectores regenerados, idénticos;
    - `npm run wasm` y `node --test test/cocoraWasm.test.js`;
    - `git status --short shared client server` vacío.

## Review Focus

- **Tipo de vehículo desconocido.**
  - En JS, `stepVehicle` devuelve sin hacer nada, pero luego `seatWorldPos(veh, undefined, …)` lanza un `TypeError` dentro de `stepPlayer`. Rust no debe seguir en silencio: hace `panic!` con el tipo.
  - Sin `options.vehicle`, el estado `VEHICLE` devuelve los eventos y no hace nada más; no es un error.
  - Prueba: `vehiculo_desconocido_detiene` y `vehiculo_ausente_no_mueve` en `tests/vehiculos_paridad.rs` (Task 4).
- **Vehículo sin conductor frente a entrada incompleta.**
  - `input === null` usa `DRIVERLESS_BRAKE` y la cuesta tira siempre.
  - Una entrada sin `moveZ`, `moveX` o `buttons` es un conductor quieto, que usa `COAST_DECEL`.
  - El recorrido de conducción alterna los dos y mete un 2 % de pasos con campos ausentes (Task 3).
- **Rumbo y giro de ruedas cerca de ±π.**
  - El rumbo se envuelve a `(−π, π]` (`> π` y `<= −π`).
  - `wheelSpin % (2π)` conserva el signo en reversa.
  - El recorrido de conducción empieza un 10 % de corridas con `heading = ±π` y en reversa (Task 3).
- **Saltar carros.**
  - Los que tienen `destroyedAt` o `burnt` se ignoran, igual que los que vuelan o no tienen `hull`.
  - Gana el de menor `enter` y, entre carro y obstáculo fijo, el de menor `dist`.
  - La lista se recorre en orden.
  - El recorrido del jugador pone de 1 a 3 carros parados con uno de cada cinco quemado o destruido (Task 4).
- **La rueda fuera del Malecón y en sus fases.**
  - `corridorRotY` es 0 si el mapa no tiene rueda.
  - Con `phase` distinta de `'in'`, la velocidad es la que ya trae el estado.
  - La cobertura no se lee ni se resuelve dentro de la cabina.
  - Las corridas de la rueda van en el Malecón con las fases `in`, `enter` y `exit`, y una en el Valle (Task 4).

---

## Interfaces compartidas

```rust
// cocora-sim/src/config_datos.rs (horneado)
pub struct TipoVehiculo { pub id: &'static str, /* los campos que leen vehicleController.js, helicopterController.js,
    bodyPush.js, hullTopAt de vault.js y seatWorldPos; con Option donde JS usa `?.` */ }
pub const TIPOS_VEHICULO: &[TipoVehiculo];
pub fn tipo_vehiculo(id: &str) -> Option<&'static TipoVehiculo>;

// cocora-sim/src/vehiculo.rs
pub struct EstadoVehiculo { /* las claves de createVehicleState (tipo: String) y, con Option, las que pone el servidor y
    lee vault.js: id, destroyed_at, burnt */ }
impl EstadoVehiculo { pub fn nuevo(tipo: &str, x: f64, y: f64, z: f64, heading: f64) -> Self; pub fn valor(&self) -> Valor; }
pub struct EventosVehiculo { pub crash_speed: f64, pub landed_speed: f64, pub drowned: bool, pub flipped_now: bool,
                             pub rotor_strike: f64 }
pub fn paso_vehiculo(v: &mut EstadoVehiculo, entrada: Option<&Entrada>, dt: f64, m: &mut dyn MapaFisico,
                     ev: &mut EventosVehiculo);

// cocora-sim/src/carroceria.rs
pub fn local_a_mundo(v: &EstadoVehiculo, lx: f64, ly: f64, lz: f64) -> (f64, f64, f64);   // vehicleLocalToWorld
pub fn mundo_a_local(v: &EstadoVehiculo, wx: f64, wy: f64, wz: f64, dir: bool) -> (f64, f64, f64); // worldToVehicleLocal
pub fn posicion_asiento(v: &EstadoVehiculo, t: &TipoVehiculo, asiento: i32) -> (f64, f64, f64); // seatWorldPos
pub(crate) fn empujar_cuerpo(/* pushBodyOut */);

// cocora-sim/src/rueda.rs
pub struct Paseo { /* las claves de startFerrisEnter: cabin_index, slot, phase: &'static str, since, walk, wx, wy, wz,
                     gy, lx, lz, seated */ }
pub fn paso_pasajero_rueda(p: &mut Paseo, wish_x: f64, wish_z: f64, sentarse: bool, dt: f64, rot_y: f64)
    -> (f64, f64, f64); // stepFerrisRider: (vx, vz, speed)

// cocora-sim/src/estado.rs (cambios)
EstadoJugador { …, pub seat: f64, pub riding_attraction: Option<Paseo> }
Eventos { …, pub vehicle: EventosVehiculo }  // resetStepEvents reinicia también ev.vehicle
pub struct Opciones<'a> { pub reloading: bool, pub vehiculo: Option<&'a mut EstadoVehiculo>,
                          pub vehiculos_saltables: Option<&'a [EstadoVehiculo]> }

// cocora-sim/src/mapa.rs (trait, nuevos)
fn limitar_posicion(&mut self, x: f64, z: f64, margen: f64) -> Option<(f64, f64)>; // map.limitPosition (solo Malecón)
fn giro_corredor_rueda(&self) -> Option<f64>;                                       // map.attractions.ferris.corridorRotY

// cocora-sim/src/recorrido_vehiculos.rs
pub fn recorrido_vehiculos(m: &mut dyn MapaFisico, semilla: u32, traza: bool) -> Vec<String>;
```

El `sha16` de un paso de conducción sale de `huella(veh,'c') ++ huella(evVeh,'w')`. El de un paso del jugador sale de `huella(estado,'e') ++ huella(eventos,'v') ++ huella(veh,'c')`; si no hay vehículo, sin la última parte.

---

### Task 1: Datos de los vehículos, estados y huella

**Files:**
- Modify: `tools/rust/hornearSim.mjs`, `tools/rust/huellaSim.mjs`, `tools/rust/vectoresSim.mjs` (modo `estado`)
- Modify: `rust/cocora-sim/src/{config_datos.rs (generado), estado.rs, lib.rs}`
- Create: `rust/cocora-sim/src/{vehiculo.rs, rueda.rs}` (solo los estados en esta tarea)
- Test: `rust/cocora-sim/tests/estado_paridad.rs`

**Interfaces:**
- Produces:
  - `TipoVehiculo`, `TIPOS_VEHICULO` y `tipo_vehiculo`;
  - `EstadoVehiculo::{nuevo, valor}` y `EventosVehiculo`;
  - `Paseo` y su `valor()`;
  - `EstadoJugador.seat` y `riding_attraction`;
  - `Eventos.vehicle`.

- [ ] **Step 1: Huella de Node.**
  - En `huellaSim.mjs`, `CAMPOS_EVENTOS` incluye `vehicle`.
  - `SIN_COMPARAR` queda vacío: `ridingAttraction` se compara.
  - Agregar `valorVehiculo(veh)`, con las claves de `createVehicleState` más `id`, `destroyedAt` y `burnt` si existen.
  - El modo `estado` agrega `createVehicleState(t, 1, 2, 3, 0.5)` para cada tipo de `VEHICLE_TYPES`, un `createVehicleEvents()` y un `startFerrisEnter(3, 1, {x:1,y:2,z:3}, 4, 5, 2)`.
  - Correr `node tools/rust/vectoresSim.mjs estado`. Expected: `sim_estado.txt` crece; las líneas viejas no cambian.
- [ ] **Step 2: Hornear.** `hornearSim.mjs` emite `TIPOS_VEHICULO`, `SEATED_FEET_BELOW_SEAT` y `FERRIS_RIDE` (`ferris_ride::…`).
  - Run: `node tools/rust/hornearSim.mjs` y luego `--comprobar`. Expected: OK.
- [ ] **Step 3: Prueba en rojo.** `estado_paridad.rs` compara cada estado de vehículo, los eventos y el paseo con `sim_estado.txt`.
  - Run: `cargo test --locked -p cocora-sim --test estado_paridad`. Expected: FAIL, porque no existen `EstadoVehiculo` ni `Paseo`.
- [ ] **Step 4: Implementar los estados.**
  - `Eventos::reiniciar` también reinicia `vehicle`, como `resetVehicleEvents` dentro de `resetStepEvents`.
  - `EstadoJugador::valor` escribe `ridingAttraction` solo si es `Some`.
  - El recorrido de la 1e-1 cambia de huella porque los eventos ganan `vehicle`:
    1. `node tools/rust/vectoresSim.mjs recorrido --traza`;
    2. `cargo test -p cocora-sim`: `movimiento_paridad` debe seguir pasando.
  - Expected: PASS en las 5 pruebas de `cocora-sim`.
- [ ] **Step 5: Mutación.** Cambiar a mano un `max_hp` horneado; `estado_paridad` debe fallar en ese tipo. Restaurar.

### Task 2: Carrocería, asientos y el trait del mapa

**Files:**
- Create: `rust/cocora-sim/src/carroceria.rs`
- Modify: `rust/cocora-sim/src/mapa.rs`, `rust/cocora-map` (solo accesos: `corridorRotY` de la rueda del mapa unido y `limitar_posicion`), `tools/rust/vectoresSim.mjs` (modos `mapas` y `funciones`)
- Test: `rust/cocora-sim/tests/{mapas_paridad.rs, funciones_paridad.rs}`

**Interfaces:**
- Consumes: `EstadoVehiculo` y `TipoVehiculo` (Task 1).
- Produces: `local_a_mundo`, `mundo_a_local`, `posicion_asiento`, `empujar_cuerpo`, `MapaFisico::limitar_posicion` y `MapaFisico::giro_corredor_rueda`.

- [ ] **Step 1: Vectores.**
  - Modo `mapas`:
    - la línea `info` agrega `corridorRotY` (`undefined` fuera del Malecón);
    - 50 líneas `limite <id> x z margen = x' z'` por mapa, o `= -` si el mapa no tiene `limitPosition`.
  - Modo `funciones`, por mapa: 150 `vmundo`, 150 `vlocal` (la mitad con `dir`), 150 `asiento` y 150 `empuje`.
    - `empuje` usa un tipo al azar en un punto junto a un colisionador; la salida es `x z vx vz` y el mayor impacto.
    - El rumbo, el cabeceo y el alabeo van al azar; un 10 % con `pitch`/`roll` ausentes.
  - Expected: `sim_funciones.txt` crece menos de 0,6 MB.
- [ ] **Step 2: Rojo.** Run: `cargo test --locked -p cocora-sim --test mapas_paridad --test funciones_paridad`. Expected: FAIL; faltan el trait nuevo y las funciones.
- [ ] **Step 3: Implementar.**
  - `limitar_posicion` y `giro_corredor_rueda` devuelven `Some` solo en `MapaUnido`, con `zona::limitar_posicion` y `corridor_rot_y` de `cocora-map`.
  - `empujar_cuerpo` usa `deslizar` de la 1e-1, con los mismos argumentos que `pushBodyOut`.
- [ ] **Step 4: Verde.** Mismo comando. Expected: PASS.
- [ ] **Step 5: Mutación.** Cambiar el orden de los giros en `local_a_mundo` (cabeceo antes que alabeo). Expected: falla `vmundo`. Restaurar.

### Task 3: `stepVehicle` y `stepHelicopter`, con el recorrido de conducción

**Files:**
- Create: `rust/cocora-sim/src/{vehiculo.rs (paso), helicoptero.rs, recorrido_vehiculos.rs}`, `tools/rust/recorridoVehiculos.mjs`
- Modify: `tools/rust/vectoresSim.mjs` (modo `vehiculos`, mapas sueltos como argumento, `--traza`)
- Test: `rust/cocora-sim/tests/vehiculos_paridad.rs` (nuevo)

**Interfaces:**
- Consumes: Tasks 1 y 2.
- Produces:
  - `paso_vehiculo(v, entrada, dt, m, ev)`;
  - `recorrido_vehiculos(m, semilla, traza)`, con su primera parte (`conducción`) en esta tarea.

- [ ] **Step 1: El recorrido de conducción en Node.**
  - En `recorridoVehiculos.mjs`, `recorridoVehiculos(map, semilla, traza)` hace, con `createRNG(semilla)`, una corrida de 200 pasos por cada tipo de `VEHICLE_TYPES`, en orden de `Object.keys`.
  - **Inicio:**
    - un punto al azar del área (`areaSim`) con `y = getGroundHeightAt`;
    - un 10 % empieza en el agua honda si la hay;
    - un 10 % empieza con `heading = ±π` y `speed` negativa.
  - **Intenciones cada 5 a 40 pasos:**
    - `moveZ` y `moveX` en `[-1, 1]`;
    - JUMP con 0,15 y SPRINT con 0,3;
    - una de cada cinco intenciones sin conductor (`input = null`);
    - un 2 % de pasos con `moveX`, `moveZ` o `buttons` ausentes.
  - Para el helicóptero, además CROUCH con 0,3, que en `helicopterController.js` es bajar.
  - **Salida.** Tras cada `stepVehicle(veh, input, SIM_DT, map, ev)`, la línea es `conduce <tipo> <i> <sha16>`. La huella es `huella(valorVehiculo(veh),'c') ++ huella(ev,'w')`.
  - **Cabecera:** `# tipos N volcados N ahogados N aire N choques N`.
  - Modo `vehiculos` de `vectoresSim.mjs`: escribe `sim_veh_<mapId>.txt` y, con `--traza`, `trazas/sim_veh_<mapId>.txt`.
  - Expected en cada mapa: al menos un vuelco, un choque y un paso en el aire. En el Valle y el Malecón, además, un ahogado.
- [ ] **Step 2: Rojo.** `vehiculos_paridad.rs` hace como `movimiento_paridad`, con la primera hoja distinta si hay trazas, y exige los cuatro mapas. Run: `cargo test --locked -p cocora-sim --test vehiculos_paridad`. Expected: FAIL; no existe `recorrido_vehiculos`.
- [ ] **Step 3: Implementar.**
  - `paso_vehiculo` y `paso_helicoptero` siguen las líneas de JS en su orden. Las constantes privadas se copian a mano (Global Constraints).
  - `_g` de `sampleGround` es un `struct` local: nada global.
  - `recorrido_vehiculos` copia la parte de conducción de `recorridoVehiculos.mjs`.
- [ ] **Step 4: Verde.** Run: el mismo comando. Expected: PASS en los cuatro mapas.
- [ ] **Step 5: Mutaciones.**
  - `STEP_UP` 0,45 → 0,46: falla en un mapa con bordillos o porches.
  - `DRIVERLESS_BRAKE` 0,35 → 0,36: falla en un paso sin conductor.
  - Quitar `limitPosition` del helicóptero: falla en `malecon_rio` solo si el recorrido lo lleva al límite; si no, anotarlo como Ruling y usar `ceiling`.
  - Restaurar.

### Task 4: `stepPlayer` completo: conductor, pasajero, saltar carros y la rueda

**Files:**
- Modify: `rust/cocora-sim/src/{jugador.rs, salto.rs, estado.rs (Opciones), recorrido_vehiculos.rs, recorrido.rs (Opciones nuevas)}`, `tools/rust/recorridoVehiculos.mjs`
- Test: `rust/cocora-sim/tests/vehiculos_paridad.rs`, `movimiento_paridad.rs` (sin cambios de resultado)

**Interfaces:**
- Consumes: Tasks 1 a 3, `paso_jugador` de la 1e-1.
- Produces:
  - `paso_jugador(e, entrada, dt, m, op: &mut Opciones, ev)`, con `Opciones<'a>`;
  - `obstaculo_saltable(m, x, y, z, yaw, vehiculos: Option<&[EstadoVehiculo]>)`;
  - `Salto.vehicle_id: Option<String>`.

- [ ] **Step 1: La parte del jugador en Node.** `recorridoVehiculos` sigue con el mismo generador: 40 corridas de 250 pasos, según `r % 4`.
  - **0, conductor:** `state = VEHICLE`, `seat = 0` y un vehículo de tierra al azar. Se pasa `{ vehicle: veh }`. Las entradas son como en la conducción, en forma de comando de `stepPlayer`.
  - **1, conductor y pasajero:** como 0, con un segundo jugador en `seat = 1` al que se le da un paso después del conductor con el mismo `veh`. La huella del paso lleva los dos estados (`e` y `p`).
  - **2, a pie con carros parados:** el jugador va junto a uno de 1 a 3 vehículos parados (`vx = vz = 0`), mirando al primero, con JUMP en el paso 0. Uno de cada cinco tiene `burnt: true` o `destroyedAt: 1`. Se pasa `{ vaultVehicles: lista }`. Luego, entradas como las de `recorridoSim`.
  - **3, la rueda:**
    - en `malecon_rio`, `ridingAttraction = startFerrisEnter(…)` con `phase` `in` (70 %), `enter` o `exit`, `seated` al azar, `vx/vz` al azar y botones con JUMP (sentarse) y CROUCH;
    - en los otros mapas, lo mismo con `phase = 'in'`, para probar `corridorRotY || 0`.
  - Cada línea es `jugador <r> <i> <sha16>`. La cabecera agrega `# conducidos N pasajeros N capós N rueda N`.
  - Expected: al menos 3 saltos de capó (`kind = hood`) en el Valle y en el Malecón.
- [ ] **Step 2: Rojo.**
  - `cargo test --locked -p cocora-sim --test vehiculos_paridad`. Expected: FAIL; hoy `VEHICLE` hace `panic!`.
  - Agregar las pruebas del Review Focus:
    - `vehiculo_desconocido_detiene`: `#[should_panic(expected = "tipo de vehículo")]`;
    - `vehiculo_ausente_no_mueve`: el estado no cambia salvo los `prev*` y los eventos quedan en su reinicio.
- [ ] **Step 3: Implementar.**
  - **Rama `VEHICLE`.** Si `op.vehiculo` es `None`, devuelve los eventos. Si el tipo no existe, `panic!("tipo de vehículo desconocido: …")`. Si `seat == 0`, `paso_vehiculo`; luego `posicion_asiento`, `- SEATED_FEET_BELOW_SEAT` y el resto, como JS.
  - **Rama de la rueda.** Usa `giro_corredor_rueda().unwrap_or(0.0)`, con `|| 0`: el 0 y el NaN también dan 0.
  - `paso_jugador` no lee ni resuelve la cobertura si va en la rueda.
  - `obstaculo_saltable` recibe los vehículos y compara `dist` como `findVaultableObstacle`.
  - `recorrido.rs` de la 1e-1 pasa `Opciones` sin vehículos.
- [ ] **Step 4: Verde.** Run: `cargo test --locked -p cocora-sim`. Expected: PASS en todas, incluida `movimiento_paridad`.
- [ ] **Step 5: Mutaciones.**
  - `HOOD_MAX_SPEED` un 1 % más: falla en un paso con capó.
  - Quitar el filtro de `burnt`: falla en una corrida 2.
  - `slotSide` invertido: falla en una corrida 3 del Malecón.
  - Restaurar.
- [ ] **Step 6: Tiempo.** 10.000 pasos de conducción en `cocora` y `malecon_rio`, mediana de 10, con Rust `--release` frente a Node calentado. Se mide solo el paso. Anotar en el ledger.

### Task 5: WASM, CI, documentación y cierre

**Files:**
- Modify:
  - `rust/cocora-wasm/src/lib.rs`, `test/cocoraWasm.test.js` y `.github/workflows/rust.yml`;
  - `docs/MIGRACION_RUST.md`, `CAMBIOS.md`, `CLAUDE.md`, `rust/README.md` y `.claude/skills/cocora-rust-paridad/SKILL.md`.

- [ ] **Step 1: WASM.**
  - `sim_vehiculos_huella(map_id, seed)` devuelve `{"mapa": "<sha de las líneas>", "pasos": N}`.
  - En `cocoraWasm.test.js`, para `cocora` 202699 y `malecon_rio` 202699, se compara con `recorridoVehiculos` del `shared/` vivo.
  - Expected: FAIL antes de exportar, PASS después; 10/10.
- [ ] **Step 2: CI.**
  - El paso de `vectoresSim.mjs --traza` ya regenera todo, porque el modo `vehiculos` entra en los modos por defecto.
  - Comprobar que las rutas vigilan `shared/physics/**`, `shared/vehicles.js` y `shared/map/ferrisRide.js`.
- [ ] **Step 3: Documentación.**
  - En `MIGRACION_RUST.md`:
    - el Estado y la fila 1e-2 (hecha);
    - la sección «Fase 1e-2», con la tabla de tiempos;
    - una nota de que `ferrisRiderWorld` y la colocación de los pasajeros son del servidor (fase 2).
  - `CAMBIOS.md`: sección nueva.
  - `CLAUDE.md`: la fila «Movimiento en Rust» suma `vehicleController.js`, `helicopterController.js`, `bodyPush.js`, `shared/vehicles.js` (`VEHICLE_TYPES`, asientos) y `ferrisRide.js` (`stepFerrisRider`), con `vectoresSim.mjs vehiculos --traza`. Las filas de `shared/vehicles.js` y de la Luna del Río remiten a ella.
  - En `rust/README.md` y en la skill: los módulos nuevos.
- [ ] **Step 4: Cierre.** Todas las comprobaciones de «Global Constraints». Expected:
  - todo pasa;
  - vectores idénticos;
  - lo nuevo de `tests/data` pesa menos de 1,5 MB;
  - `shared/`, `client/` y `server/` sin cambios.

## Lo que queda después

- **1f:** `client/js/net/prediction.js` con el WASM detrás de un interruptor, más `reconcile.js` y el decodificador de `cocora-proto`.
- **Fase 2 (servidor):** subir y bajar de vehículos (`findExitPosition`, `exitCandidates`), poner en el mundo al pasajero de la rueda (`ferrisRiderWorld`), atropellos, vehículos sin conductor en el `tick` y el combate.
