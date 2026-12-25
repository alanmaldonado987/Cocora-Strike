//! Simulación de CocoraStrike (puerto de `shared/physics/`): el movimiento del jugador a pie (`stepPlayer` de
//! `playerController.js`), con sus colisiones (`collision.js`), saltos de obstáculos (`vault.js`) y cobertura
//! (`cover.js`) (fase 1e-1 de docs/MIGRACION_RUST.md); y los vehículos (`vehicleController.js`) y el pasajero de la
//! Luna del Río (`stepFerrisRider`) (fase 1e-2).
//!
//! Igual que `cocora-map`, todo debe dar lo mismo que `shared/` bit a bit; las pruebas de `tests/` comparan con
//! vectores que genera Node (`tools/rust/vectoresSim.mjs`).

// Generado por tools/rust/hornearSim.mjs: rustfmt no lo toca, para que `--comprobar` compare el texto tal cual.
#[rustfmt::skip]
pub mod config_datos;
pub mod asientos;
pub mod bitacora;
pub mod carroceria;
pub mod cliente;
pub mod cobertura;
pub mod colision;
pub mod estado;
pub mod helicoptero;
pub mod jugador;
pub mod mapa;
pub mod puente;
pub mod recorrido;
pub mod recorrido_vehiculos;
pub mod rueda;
pub mod salto;
pub mod vehiculo;
