---
name: cocora-rust-paridad
description: Migración del servidor de CocoraStrike a Rust y su regla de igualdad bit a bit con shared/. Úsala al trabajar en rust/, en tools/rust/, al portar un módulo de shared/ a Rust, o al cambiar en shared/ algo que ya tiene puerto (matemáticas, terreno, estructuras, props, armado del mapa, escenarios).
---

# Migración a Rust: igualdad bit a bit

El plan y el estado de cada fase están en `docs/MIGRACION_RUST.md`. Cada fase porta una parte de `shared/` a `rust/` y demuestra que da **exactamente** los mismos bits que Node. No basta con parecido: el cliente predice con JavaScript y el servidor futuro simulará en Rust, así que una diferencia de un bit se vuelve una corrección visible.

## Crates

| Crate | Qué es |
|---|---|
| `cocora-math` | `cocora_math::js`: las funciones de `Math` y de `shared/detMath.js` con los resultados de V8; `Mulberry32` (`createRNG`); ruido |
| `cocora-map` | Valle (terreno, cauce, estructuras, props, mapa armado), escenarios (`src/escenarios/`), los tres sectores del Malecón (`src/malecon/`, el Sur en `src/malecon/sur/`) y el mapa unido (`src/malecon/unido/`, `MapaUnido`) |
| `cocora-sim` | Movimiento (`stepPlayer` con `collision.js`, `vault.js` y `cover.js`; `stepVehicle` y el helicóptero; `stepFerrisRider` de la Luna del Río) sobre el trait `MapaFisico`, que implementan los cuatro mapas (`MapaJugable`). `puente.rs` y `cliente.rs` (`SimCliente`) son la entrada de la predicción del cliente |
| `cocora-proto` | Lee las cuatro tablas binarias del `world_tick` como `shared/snapshotBinary.js` (`leer_tabla`), sin estado |
| `cocora-wasm` | Esas funciones como WASM para Node (`npm run wasm` → `shared/wasm/`, que no va a git) |
| `cocora-rapier-paridad` | Comprueba que Rapier nativo dé los mismos rayos que el WASM del juego |

## Predicción del cliente con el WASM (fase 1f-1)

- **Interruptor.** `?simwasm` predice y re-simula con el WASM; `?simwasm=sombra` predice con `stepPlayer` y compara. Sin el parámetro el WASM no se carga. Con `?debug`, `__cocoro.simWasm()` da `mode`, `stats` (`steps`, `fallbacks`, `failures`, `mismatches`, `ms`), `corrections` y `buildMs`.
- **Puente.** `client/js/net/wasmSim.js` aplana estado, entrada, eventos y vehículo en tipos, números y textos; `rust/cocora-sim/src/puente.rs` los convierte, y `rust/cocora-wasm/src/cliente.rs` expone `SimCliente`. Los números van en un `Float64Array` (conserva −0 y NaN), nunca en JSON. Un campo nuevo va en las listas de `puente.rs`; si algo no se puede representar, ese paso lo da `stepPlayer` (`fallbacks`).
- **Mapa.** `syncMap` manda los colisionadores que cambiaron a `SYNC_RADIUS` del jugador; los del reloj de atracciones los calcula Rust con el mismo reloj. Los tramos caídos de los puentes (`br.broken`, que no es un colisionador) van todos con `puente_roto`. Otro estado del mapa que lea la física necesitaría su propio aviso.
- **Pruebas.** `npm run wasm` y `node --test test/wasmSim.test.js`. En el navegador, una diferencia sale como `mismatches` en sombra.
- **Chrome no es Node.** Varias `Math.*` dan otros bits en cada uno: los vectores sacados con Node no prueban el navegador; la sombra sí.

## Decodificador y grabaciones (cierre de la fase 1)

- **`?protowasm`.** `client/js/net/wasmProto.js` lee las tablas con `proto_leer_tabla`; bases, textos y escapes siguen en `WorldTickDecoder`. Las columnas se hornean con `tools/rust/hornearProto.mjs` y los vectores salen de `tools/rust/vectoresProto.mjs`.
- **`npm run repetir:rust -- <archivo> [--nativo]`.** Da cada paso de una grabación con `stepPlayer` y con el WASM (y, con `--nativo`, con Rust nativo). Un paso que cayó a JS no está probado. Un método nuevo de `SimCliente` va en `tools/replay/simLog.mjs` y en `cocora-sim/src/bitacora.rs`.
- Las grabaciones tienen nombres de personas: no van a git, al CI ni a ningún servicio. La decisión de la fase 1 está en `docs/MIGRACION_RUST.md`, «Cierre de la fase 1».

## Reglas para portar

- **Matemáticas.** Usa solo `cocora_math::js`: `sin`, `cos`, `tan`, `exp`, `atan`, `asin`, `acos`, `atan2` (= `datan2`), `pow` (todas iguales a las `d*` de `shared/detMath.js`), `floor`, `ceil`, `round`, `min`, `max`, `abs`, `sign`, `hypot(&[..])`, `to_uint32` y `to_int32`. **Nunca** `f64::sin`, `f64::round`, `f64::hypot` ni `f64::powf`: dan otros bits. `f64::sqrt`, `+`, `-`, `*`, `/` y `%` sí son iguales.
- **Mismo orden de operaciones**, con los paréntesis del JS. `(a * b) / c` no es `a * (b / c)` en coma flotante. Los acumuladores (`z += 1.8`) se suman igual, en el mismo orden.
- **Mismas llamadas al generador, en el mismo orden.** Un `rng()` de más o de menos cambia todo lo que sigue.
- **Azar:** `createRNG(seed)` es `Mulberry32::new(js::to_uint32(seed))`, con `seed * 7 + 501` y similares envueltos igual que `>>> 0`.
- **Detalles de JS:**
  - `Float32Array` se guarda con `as f32`;
  - `x || 1` trata 0, −0 y NaN como falsos;
  - `Math.sign(x) || 1`;
  - `Array.prototype.sort` es estable: usa `sort_by` con la misma comparación;
  - `queryNear(x, z, r)` sin radio fino es `cerca(x, z, r, r)`;
  - las claves que JS crea en un objeto a medio camino (`state.swimClimbT`, `ev.diveStarted`) son `Option` en Rust: ausente no es 0 (`undefined > 0` es falso y `Math.max(0, undefined − dt)` da NaN), la huella las omite mientras falten y, si un reinicio de JS no las borra (`resetStepEvents`), el de Rust tampoco;
  - el valor por defecto de una medida del mapa es el de cada sitio: `map.waterLevel ?? WATER_LEVEL` en casi todo, `?? 0` en otros; por eso el trait del mapa devuelve `Option` y no un valor ya resuelto;
  - el signo de un NaN no se ve desde JS y V8 lo cambia según el nivel del compilador (`Math.min(1, NaN)` da `fff8…` en el intérprete): en los vectores, escribe un resultado NaN como el de la constante (`sal` de `tools/rust/geometriaUnido.mjs`);
  - si JS guarda el mismo objeto en dos sitios (un colisionador en el índice de su sector y en el del mapa unido), Rust guarda el original y una copia, y cada cambio posterior va a los dos (`sincronizar`, `apagar` y `poner_meta` de `unido/mapa.rs`). No vuelvas a indexar el original: JS lo deja en sus celdas viejas.
- Los identificadores de Rust van en español, con un comentario `///` que nombra la función de JS que porta (`/// \`shipGround(...)\``).
- Los datos de `shared/` no se copian a mano: se hornean con `tools/rust/hornear*.mjs`, y el CI comprueba con `--comprobar` que estén al día. El `.rs` generado va con `#[rustfmt::skip]`.

## Cómo se demuestra la igualdad

1. **Huella canónica** (`tools/rust/huellaValle.mjs` y `cocora-map/src/huella.rs`): una línea por hoja (`<ruta> <tipo> <valor>`), con los números en hexadecimal de sus bits y las claves ordenadas; un SHA-256 por sección. El hash del mapa incluye las respuestas de miles de consultas.
2. **Vectores**: Node escribe lo esperado en `rust/cocora-map/tests/data/` (con `tools/rust/vectores*.mjs`) y `cargo test` lo compara. Con `--traza` o `--detalle`, las líneas completas quedan en `tests/data/trazas/` (fuera de git), y la prueba dice **la primera hoja o mutación distinta**.
3. **Cinco semillas:** 0, 7, 12345, 202699 y 4294967295 (la última envuelve las cuentas de 32 bits).
4. **Mutación de control:** cambia a propósito una cifra del puerto y mira que la prueba falle señalando el sitio. Después restáuralo.
5. **Desde Node:** `test/cocoraWasm.test.js` compara el WASM con el `shared/` vivo.

## Al cambiar `shared/` cuando ya tiene puerto

La tabla de `CLAUDE.md` dice qué herramienta corre cada área. En resumen:

```bash
node tools/rust/hornearValle.mjs           # o hornearEscenarios.mjs / hornearMalecon.mjs, si cambiaron datos
node tools/rust/vectoresValle.mjs <modos> --traza
node tools/rust/vectoresEscenarios.mjs --detalle
node tools/rust/vectoresMalecon.mjs --detalle
node tools/rust/hornearSim.mjs             # movimiento: constantes
node tools/rust/vectoresSim.mjs --traza    # movimiento: consultas, recorrido a pie y de vehículos y rueda por mapa
node tools/rust/hornearProto.mjs           # códec: columnas de las tablas del world_tick
node tools/rust/vectoresProto.mjs
cargo test --manifest-path rust/Cargo.toml
```

Si falla, porta el mismo cambio a Rust. No cambies los vectores para que pasen. Si no, falla el CI (`.github/workflows/rust.yml`).

## Cerrar una fase o un cambio en `rust/`

En `rust/` corre:

```bash
cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked
```

Luego `npm run wasm` y `node --test test/cocoraWasm.test.js test/wasmSim.test.js test/wasmProto.test.js test/replayRust.test.js`, `npm run lint` y los `--comprobar`. Los vectores vueltos a generar deben quedar iguales a los de git. Una fase no toca `client/`, `server/` ni `shared/` salvo que su plan lo diga.

En Bash de Windows, cargo necesita `export PATH="$HOME/.cargo/bin:$PATH"`.
