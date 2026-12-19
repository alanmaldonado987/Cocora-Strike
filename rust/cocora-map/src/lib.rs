//! Mapas de CocoraStrike (puerto de `shared/map/`): por ahora el terreno base del Valle del Cocora y el cauce del río.
//!
//! Igual que `cocora-math`, todo debe dar lo mismo que `shared/` bit a bit; las pruebas de `tests/` comparan con
//! vectores y hashes que genera Node (`tools/rust/vectoresValle.mjs`).

// Generado por tools/rust/hornearValle.mjs: rustfmt no lo toca, para que `--comprobar` compare el texto tal cual.
#[rustfmt::skip]
pub mod valle_datos;

pub mod rio;
pub mod terreno;
