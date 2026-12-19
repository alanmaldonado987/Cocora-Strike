# Servidor de CocoraStrike en Rust (migración en curso)

Workspace de Cargo de la migración del servidor. Plan y estado de cada fase: [docs/MIGRACION_RUST.md](../docs/MIGRACION_RUST.md).

| Crate | Qué es |
| --- | --- |
| `cocora-math` | Núcleo matemático compartido, comprobado bit a bit contra Node: el generador con semilla, `Math.*` de V8 (`js`), el ruido (`noise`), la rejilla (`grid`) y `distToSegment` (`geom`) de `shared/math.js` |
| `cocora-rapier-paridad` | Compara Rapier nativo con el WASM de Rapier que usa el juego, rayo por rayo |
| `cocora-wasm` | Funciones de `cocora-math` para JavaScript (WASM), generadas en `shared/wasm/` con `npm run wasm` |

```bash
cd rust
cargo test --locked                                    # pruebas (incluida la paridad con Node)
cargo build --target wasm32-unknown-unknown -p cocora-math -p cocora-wasm   # compila a WASM

# Vectores de paridad: se regeneran si cambia shared/math.js (salen de Node y van a git)
node ../tools/rust/vectoresRng.mjs
node ../tools/rust/vectoresMath.mjs                    # anota la versión de Node y el sistema en la primera línea
node ../tools/rust/vectoresRuido.mjs

# Paridad de Rapier con un mapa real (las escenas pesan MB y no van a git)
node ../tools/rust/escenaRapier.mjs cocora             # también malecon_rio, pueblo_atomico, carguero
cargo run --release -p cocora-rapier-paridad -- cocora-rapier-paridad/escenas/cocora.bin.gz

# El núcleo como WASM cargado desde Node (desde la raíz del repo)
cd .. && npm run wasm && node --test test/cocoraWasm.test.js
```

`sin`, `cos`, `pow` y `atan2` de `cocora_math::js` todavía no dan lo mismo que V8 (pendiente de decidir, «Fase 1a» en
el plan); `js_paridad` admite solo las diferencias ya conocidas.

En Windows: instalar Rust con https://rustup.rs y luego `rustup target add wasm32-unknown-unknown`. Para `npm run wasm`,
`cargo install wasm-bindgen-cli --version 0.2.130 --locked` (la misma versión que la crate `wasm-bindgen` de `Cargo.lock`).
