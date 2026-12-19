# Servidor de CocoraStrike en Rust (migración en curso)

Workspace de Cargo de la migración del servidor. Plan y estado de cada fase: [docs/MIGRACION_RUST.md](../docs/MIGRACION_RUST.md).

| Crate | Qué es |
| --- | --- |
| `cocora-math` | Núcleo matemático compartido, comprobado bit a bit contra Node: el generador con semilla, `Math.*` de V8 (`js`), el ruido (`noise`), la rejilla (`grid`) y `distToSegment` (`geom`) de `shared/math.js` |
| `cocora-map` | Mapas: el terreno base del Valle del Cocora (`shared/map/terrain.js`) y el cauce del río (`shared/math.js`, `shared/map/bridges.js`). Sus datos salen de `shared/` con `tools/rust/hornearValle.mjs` |
| `cocora-rapier-paridad` | Compara Rapier nativo con el WASM de Rapier que usa el juego, rayo por rayo |
| `cocora-wasm` | Funciones de `cocora-math` para JavaScript (WASM), generadas en `shared/wasm/` con `npm run wasm` |

```bash
cd rust
cargo test --locked                                    # pruebas (incluida la paridad con Node)
cargo build --target wasm32-unknown-unknown -p cocora-math -p cocora-map -p cocora-wasm   # compila a WASM

# Vectores de paridad: se regeneran si cambia shared/math.js (salen de Node y van a git)
node ../tools/rust/vectoresRng.mjs
node ../tools/rust/vectoresMath.mjs                    # anota la versión de Node y el sistema en la primera línea
node ../tools/rust/vectoresRuido.mjs

# Datos y vectores del Valle: se regeneran si cambia shared/map/terrain.js, pois.data.js, bridges.js o el cauce
node ../tools/rust/hornearValle.mjs                   # escribe cocora-map/src/valle_datos.rs (--comprobar no escribe)
node ../tools/rust/vectoresValle.mjs rio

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
