//! Simulación de CocoraStrike (puerto de `shared/physics/`): el movimiento del jugador a pie (`stepPlayer` de
//! `playerController.js`), con sus colisiones (`collision.js`), saltos de obstáculos (`vault.js`) y cobertura
//! (`cover.js`). Fase 1e-1 de docs/MIGRACION_RUST.md: los vehículos y la Luna del Río vienen en la 1e-2.
//!
//! Igual que `cocora-map`, todo debe dar lo mismo que `shared/` bit a bit; las pruebas de `tests/` comparan con
//! vectores que genera Node (`tools/rust/vectoresSim.mjs`).

// Generado por tools/rust/hornearSim.mjs: rustfmt no lo toca, para que `--comprobar` compare el texto tal cual.
#[rustfmt::skip]
pub mod config_datos;
pub mod cobertura;
pub mod colision;
pub mod estado;
pub mod jugador;
pub mod mapa;
pub mod recorrido;
pub mod salto;
