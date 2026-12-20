# Servidor de CocoraStrike en Rust (migración en curso)

Workspace de Cargo de la migración del servidor. Plan y estado de cada fase: [docs/MIGRACION_RUST.md](../docs/MIGRACION_RUST.md).

| Crate | Qué es |
| --- | --- |
| `cocora-math` | Núcleo matemático compartido, comprobado bit a bit contra Node: el generador con semilla, `Math.*` de V8 (`js`), el ruido (`noise`), la rejilla (`grid`) y `distToSegment` (`geom`) de `shared/math.js` |
| `cocora-map` | Mapas: el terreno base del Valle del Cocora (`shared/map/terrain.js`), el cauce del río (`shared/math.js`, `shared/map/bridges.js`), los índices espaciales (`shared/spatial.js`), las estructuras del Valle (`shared/map/buildings.js`, `eraStructures.js`, `destructibleHouses.js`), con `getGroundHeightAt`, los props (`shared/map/props.js`, con `rockShape.js` y `natureColliders.js`) y el mapa armado (`assembleMap` de `shared/mapGen.js`, con sus consultas y `resolveSlidingHorizontal`): `Mapa::generar(seed)` es `generateMap(seed, 'cocora')`. También los escenarios pequeños (`shared/map/scenarios/` y `shared/map/containers.js`): `Escenario::generar(id, seed)` es `generateMap(seed, 'pueblo_atomico' | 'carguero')`. Y los sectores Central y Norte del Gran Malecón (`src/malecon/`): `Sector::generar(id, seed)` es `generateMaleconMap(seed, 'malecon_central' | 'malecon_norte')`, con sus datos en `datos/malecon.bin` (`tools/rust/hornearMalecon.mjs`); y el trazado y el suelo de la Zona Sur (`src/malecon/sur/`, de `maleconSouthLayout.js`): `SueloSur::generar(seed)` es `generateMaleconMap(seed, 'malecon_sur')` sin colisionadores. Sus datos salen de `shared/` con `tools/rust/hornearValle.mjs`: los pequeños a `src/valle_datos.rs` y los de las estructuras a `datos/estructuras.bin` |
| `cocora-rapier-paridad` | Compara Rapier nativo con el WASM de Rapier que usa el juego, rayo por rayo |
| `cocora-wasm` | Funciones de `cocora-math` y `cocora-map` para JavaScript (WASM), generadas en `shared/wasm/` con `npm run wasm` |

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

# Datos y vectores del Malecón (Central, Norte y el suelo del Sur): si cambia maleconMap.js, maleconSouthLayout.js o sus datos
node ../tools/rust/hornearMalecon.mjs                 # escribe datos/malecon.bin (--comprobar no escribe)
node ../tools/rust/vectoresMalecon.mjs --detalle      # también la geometría común; con --detalle, las líneas de
                                                       # cada sección (fuera de git) para malecon_paridad y malecon_sur_paridad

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
