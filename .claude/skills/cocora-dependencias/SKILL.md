---
name: cocora-dependencias
description: Librerías consolidadas de CocoraStrike y cómo elegir, agregar o actualizar una dependencia (npm o crate de Rust). Úsala antes de instalar un paquete, de escribir a mano algo que una librería del proyecto ya resuelve, o de cambiar versiones en package.json o rust/Cargo.toml.
---

# Dependencias de CocoraStrike

La regla es usar primero lo que ya está. Una librería nueva hay que servirla al navegador, mantenerla y, si toca `shared/`, revisar que sea determinista. Antes de agregar una, revisa la tabla.

## Lo que ya usa el proyecto

| Necesidad | Librería | Dónde |
|---|---|---|
| Servidor HTTP y archivos estáticos | `axum` y `tokio` (crates) | `rust/cocora-server/src/{web,archivos}.rs`. `express` queda solo para `tools/capture_splash.mjs` |
| Red en tiempo real | `socketioxide` (crate) en el servidor; el paquete `socket.io` trae el cliente del navegador y el de las pruebas | `rust/cocora-server/src/red.rs`, `client/js/net/socketTransport.js` |
| Física y rayos deterministas | `@dimforge/rapier3d-deterministic-compat`, versión **fija** | `shared/physics/` |
| Navegación de bots | Recast y Detour en C++, copiados en el repositorio | `rust/cocora-bots/recast/` |
| Dibujo 3D | `three` (incluye `three/webgpu`, `three/tsl` y `three/examples/jsm`) | `client/js/` |
| Rayos rápidos sobre mallas | `three-mesh-bvh` | cliente |
| Partículas y explosiones | `three.quarks` | `client/js/world/quarksExplosions.js` |
| Posproceso | `postprocessing` | `client/js/core/postFx.js` |
| Grafo de animación | `animouse` | `client/js/player/` |
| Pruebas | `node:test` y `node:assert/strict` (unitarias), `@playwright/test` (e2e) | `test/` |
| Lint y tipos | `eslint` 9, `typescript` (solo `tsc` sobre JSDoc) | `eslint.config.js`, `tsconfig.shared.json` |
| Modelos glTF en herramientas | `@gltf-transform/*`, `meshoptimizer`, `sharp` | `tools/` |
| Escritorio | `electron`, `electron-builder` | `desktop/` |
| Rust | `rapier3d` `=0.36.1` (la misma del WASM del juego), `wasm-bindgen` `=0.2.130`, `sha2` (huellas), `libm`, `flate2`; en `cocora-server`, `axum` y `tokio` (web), `socketioxide` (Socket.IO), `str0m` (canal UDP con WebRTC, con `rust-crypto` y sin lo demás), `getrandom` (fichas), `rusqlite` con `bundled` (SQLite compilado adentro, para las cuentas de los jugadores: `cuentas.rs`), `chrono` (hora local), `if-addrs` (adaptadores de red), `tokio-util` (mandar archivos por partes), `brotli` (comprimir), `regex` (rutas y textos), `ureq` (consultar la IP pública) y `memory-stats` (memoria del proceso) | `rust/*/Cargo.toml` |

Lo que Node ya trae no se reemplaza con paquetes: `node:test`, `node:fs/promises`, `node:crypto`, `node:perf_hooks`, `fetch`, `structuredClone`.

## Antes de agregar una librería

Pasa estas preguntas, en orden:

1. **¿Ya está resuelto?** Busca en la tabla, en `shared/` y en `client/js/core/`. Si existe, úsalo.
2. **¿Vale la pena?** Si son menos de unas 50 líneas claras y probables, escríbelas tú. Si es un problema difícil y conocido (parsers, formatos, criptografía, compresión, navegación, física), usa una librería consolidada: no lo reinventes.
3. **¿Es consolidada?** Que esté mantenida (con versiones del último año), que sea muy usada, con licencia MIT, BSD, Apache o ISC, sin dependencias pesadas, y que tenga ESM.
4. **¿Dónde corre?**
   - En `tools/` o `test/`: basta instalarla con `-D`.
   - En el servidor: es una crate, en el `Cargo.toml` de la que la usa.
   - En `client/`: no hay empaquetador. Hay que servirla desde `rust/cocora-server/src/archivos.rs` y agregarla al import map de `client/index.html`. Debe traer una versión ESM lista para el navegador.
   - En `shared/`: corre en los dos lados y debe ser **determinista**, sin `Math.random`, sin trigonometría nativa y sin depender del motor. Casi siempre la respuesta es no; si es sí, pide revisión.
5. **¿Afecta a Electron?** Revisa `electron-builder.cliente.json` si el paquete tiene binarios nativos.

## Al agregarla o actualizarla

- Instálala con `npm install <paquete>` (o `-D` si es solo de desarrollo) y sube `package.json` y `package-lock.json` juntos.
- **No subas versiones sin motivo.** La versión fija de Rapier sostiene la igualdad bit a bit entre cliente, servidor y Rust: no la cambies sin correr las pruebas de paridad (skill `cocora-rust-paridad`). Three.js cambia su API entre versiones menores: lee su guía de migración y prueba en el navegador.
- En Rust, cada crate declara sus dependencias en su `Cargo.toml`; se compila con `--locked` y `Cargo.lock` va a git. `wasm-bindgen` debe coincidir con la versión de `wasm-bindgen-cli` (el CI la saca de `Cargo.lock`). Una crate nueva pasa las mismas preguntas y no puede romper la compilación a `wasm32-unknown-unknown`.
- Anota en `CAMBIOS.md` qué entró y para qué. Si cambia cómo se conectan los archivos, actualiza `CLAUDE.md` o `CONTEXTO.md`.
- Corre `npm run check`, y en el navegador revisa la consola por errores de importación.
