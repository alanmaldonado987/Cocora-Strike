# Servidor de CocoraStrike en Rust (migración en curso)

Workspace de Cargo de la migración del servidor (plan: Claude Doc «Plan de migración del servidor de CocoraStrike a
Rust»). Hoy solo tiene `cocora-math`, el primer ladrillo del núcleo compartido: el generador con semilla de
`shared/math.js`, comprobado bit a bit contra Node.

```bash
cd rust
cargo test                                             # pruebas (incluida la paridad con Node)
cargo build --target wasm32-unknown-unknown -p cocora-math   # compila a WASM, como lo usará el cliente
node ../tools/rust/vectoresRng.mjs                     # regenera los vectores si cambia shared/math.js
```

En Windows: instalar Rust con https://rustup.rs y luego `rustup target add wasm32-unknown-unknown`.
