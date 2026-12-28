//! Mapas de CocoraStrike (puerto de `shared/map/`): el terreno base del Valle del Cocora, el cauce del río, los
//! índices espaciales y las estructuras del Valle (`buildStructuresSteps`), con `getGroundHeightAt`.
//!
//! Igual que `cocora-math`, todo debe dar lo mismo que `shared/` bit a bit; las pruebas de `tests/` comparan con
//! vectores y hashes que genera Node (`tools/rust/vectoresValle.mjs`).

// Generado por tools/rust/hornearValle.mjs: rustfmt no lo toca, para que `--comprobar` compare el texto tal cual.
#[rustfmt::skip]
pub mod valle_datos;

pub mod ayudantes;
pub mod consultas;
pub mod contexto;
pub mod datos;
pub mod deslizar;
pub mod escenarios;
pub mod espacial;
pub mod estructuras;
pub mod formas;
pub mod huella;
pub mod malecon;
pub mod mapa;
pub mod parcelas;
pub mod plano;
pub mod props;
pub mod rio;
pub mod terreno;
