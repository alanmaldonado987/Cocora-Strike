# Servidor de CocoraStrike en Rust

Workspace de Cargo del servidor. Reemplazó al de Node, que está en git hasta el commit `dcc2217`: los comentarios que nombran
`server/…js` dicen de qué archivo salió cada módulo. Cómo se hizo cada fase: [docs/MIGRACION_RUST.md](../docs/MIGRACION_RUST.md).

| Crate | Qué es |
| --- | --- |
| `cocora-math` | Núcleo matemático compartido, comprobado bit a bit contra Node: el generador con semilla, `Math.*` de V8 (`js`), el ruido (`noise`), la rejilla (`grid`) y `distToSegment` (`geom`) de `shared/math.js` |
| `cocora-map` | Mapas: el terreno base del Valle del Cocora (`shared/map/terrain.js`), el cauce del río (`shared/math.js`, `shared/map/bridges.js`), los índices espaciales (`shared/spatial.js`), las estructuras del Valle (`shared/map/buildings.js`, `eraStructures.js`, `destructibleHouses.js`), con `getGroundHeightAt`, los props (`shared/map/props.js`, con `rockShape.js` y `natureColliders.js`) y el mapa armado (`assembleMap` de `shared/mapGen.js`, con sus consultas y `resolveSlidingHorizontal`): `Mapa::generar(seed)` es `generateMap(seed, 'cocora')`. También los escenarios pequeños (`shared/map/scenarios/` y `shared/map/containers.js`): `Escenario::generar(id, seed)` es `generateMap(seed, 'pueblo_atomico' | 'carguero')`. Y los tres sectores del Gran Malecón (`src/malecon/`): `Sector::generar(id, seed)` es `generateMaleconMap(seed, 'malecon_central' | 'malecon_norte' | 'malecon_sur')`, con sus datos en `datos/malecon.bin` (`tools/rust/hornearMalecon.mjs`); la Zona Sur (`src/malecon/sur/`, de `maleconSouthLayout.js`) tiene su trazado, su suelo (`SueloSur`) y sus piezas de colisión. Y el mapa unido (`src/malecon/unido/`, de `maleconUnified.js` y `skatepark.js`): `MapaUnido::generar(seed)` es `generateMap(seed, 'malecon_rio')`, con los tres sectores colocados en sus tramos. Sus datos salen de `shared/` con `tools/rust/hornearValle.mjs`: los pequeños a `src/valle_datos.rs` y los de las estructuras a `datos/estructuras.bin` |
| `cocora-sim` | Movimiento del jugador (`stepPlayer` de `shared/physics/playerController.js`, con `collision.js`, `vault.js` y `cover.js`): `paso_jugador` sobre cualquier mapa que implemente `MapaFisico` (`MapaJugable::generar(id, seed)` da los cuatro). Vehículos: `paso_vehiculo` (`vehiculo.rs`, `helicoptero.rs`) y la carrocería y los asientos (`carroceria.rs`); la Luna del Río en `rueda.rs`. Sus constantes y `VEHICLE_TYPES` salen de `shared/` con `tools/rust/hornearSim.mjs` a `src/config_datos.rs` |
| `cocora-proto` | Las tablas binarias del `world_tick` (`shared/snapshotBinary.js`) |
| `cocora-rules` y `cocora-rayos` | Reglas de armas, explosivos, botín y modos, y los rayos contra el mapa con Rapier |
| `cocora-bots` | Navegación de los bots: malla, rutas y multitud, con Recast en C++ |
| `cocora-sala` | La partida: entradas, tick, avisos e instantáneas. `repetir` repite una grabación |
| `cocora-server` | El programa: red, archivos del juego, panel de administración y registro de errores |
| `cocora-recast-paridad` | Compara Recast nativo con una escena guardada del WASM que usaba Node |
| `cocora-rapier-paridad` | Compara Rapier nativo con el WASM de Rapier que usa el juego, rayo por rayo |
| `cocora-wasm` | Funciones de `cocora-math`, `cocora-map` y `cocora-sim` para JavaScript (WASM), generadas en `shared/wasm/` con `npm run wasm` |

```bash
cd rust
cargo test --locked                                    # pruebas (incluida la paridad con Node)
cargo build --target wasm32-unknown-unknown -p cocora-math -p cocora-map -p cocora-wasm   # compila a WASM

# Vectores de paridad: se regeneran si cambia shared/math.js (salen de Node y van a git)
node ../tools/rust/vectoresRng.mjs
node ../tools/rust/vectoresMath.mjs                    # anota la versión de Node y el sistema en la primera línea
node ../tools/rust/vectoresRuido.mjs

# Datos y vectores del Valle: se regeneran si cambia el terreno, el cauce, pois.data.js, bridges.js, spatial.js, las
# estructuras (buildings.js, eraStructures.js, destructibleHouses.js) o sus *.data.js, los props (props.js,
# rockShape.js, natureColliders.js) o el armado del mapa (mapGen.js, physics/collision.js)
node ../tools/rust/hornearValle.mjs                   # escribe valle_datos.rs y datos/estructuras.bin (--comprobar no escribe)
node ../tools/rust/vectoresValle.mjs rio terreno nivelar espacial estructuras formas props mapa   # o un subconjunto
node ../tools/rust/vectoresValle.mjs estructuras props --traza   # además las trazas de mutaciones (fuera de git), para
                                                       # ver la primera mutación distinta cuando falla estructuras_paridad
                                                       # o props_paridad
node ../tools/rust/vectoresValle.mjs terreno --mallas  # además las mallas, para ver el primer vértice distinto
node ../tools/rust/huellaValle.mjs muestras datos      # huella canónica y SHA de los datos horneados

# Datos y vectores de los escenarios (Pueblo atómico y Carguero): si cambia shared/map/scenarios/ o containers.js
node ../tools/rust/hornearEscenarios.mjs              # escribe src/escenarios/datos.rs (--comprobar no escribe)
node ../tools/rust/vectoresEscenarios.mjs --detalle   # con --detalle, las líneas de cada sección (fuera de git), para
                                                       # ver la primera hoja distinta cuando falla escenarios_paridad

# Datos y vectores del Malecón (sectores y piezas del mapa unido): si cambia maleconMap.js, maleconSouthLayout.js,
# maleconUnified.js, skatepark.js o sus datos
node ../tools/rust/hornearMalecon.mjs                 # escribe datos/malecon.bin (--comprobar no escribe)
node ../tools/rust/vectoresMalecon.mjs --detalle      # también la geometría común; con --detalle, las líneas de
                                                       # cada sección (fuera de git) para malecon_paridad, malecon_sur_paridad
                                                       # y malecon_unido_piezas

# Constantes y vectores del movimiento: si cambia shared/physics/ (playerController.js, collision.js, vault.js, cover.js,
# vehicleController.js, helicopterController.js, bodyPush.js), vehicles.js, map/ferrisRide.js, shield.js, downed.js o
# las constantes de movimiento de config.js
node ../tools/rust/hornearSim.mjs                     # escribe cocora-sim/src/config_datos.rs (--comprobar no escribe)
node ../tools/rust/vectoresSim.mjs --traza            # estado, mapas, funciones, el recorrido a pie de 10.000 pasos por
                                                       # mapa y el de vehículos y rueda (modo vehiculos); con --traza,
                                                       # las hojas de cada paso (fuera de git) para que la prueba diga
                                                       # la primera hoja distinta

# Paridad de Rapier con un mapa real (las escenas pesan MB y no van a git)
node ../tools/rust/escenaRapier.mjs cocora             # también malecon_rio, pueblo_atomico, carguero
cargo run --release -p cocora-rapier-paridad -- cocora-rapier-paridad/escenas/cocora.bin.gz

# El núcleo como WASM cargado desde Node (desde la raíz del repo)
cd .. && npm run wasm && node --test test/cocoraWasm.test.js
```

`sin`, `cos`, `pow` y `atan2` de `cocora_math::js` dan lo mismo que `shared/detMath.js`, el puerto de `libm` que usa
`shared/` en lugar de `Math.*` («Fase 1a» en el plan); `js_paridad` no admite ninguna diferencia.

En Windows: instalar Rust con https://rustup.rs y luego `rustup target add wasm32-unknown-unknown`. Para `npm run wasm`,
`cargo install wasm-bindgen-cli --version 0.2.130 --locked` (la misma versión que la crate `wasm-bindgen` de `Cargo.lock`).
