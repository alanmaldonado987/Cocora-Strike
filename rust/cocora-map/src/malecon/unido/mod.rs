//! Mapa unido del Gran Malecón (`shared/map/maleconUnified.js` y `shared/map/skatepark.js`): los tres sectores en un
//! solo corredor (docs/MIGRACION_RUST.md, «Fase 1d-2c-1» y «Fase 1d-2c-2»). `MapaUnido::generar(seed)` es
//! `generateMap(seed, 'malecon_rio')`: los sectores colocados en sus tramos (`mapa.rs`, `colocar.rs`), las piezas que
//! solo tiene el mapa unido (`piezas.rs`, `monte.rs`), sus listas (`listas.rs`), su suelo (`suelo.rs`) y su huella
//! (`secciones.rs`).

pub mod bodegas;
pub mod borde;
pub mod colocar;
pub mod datos;
pub mod listas;
pub mod mapa;
pub mod monte;
pub mod partida;
pub mod piezas;
pub mod secciones;
pub mod skatepark;
pub mod suelo;
pub mod tramos;
pub mod zona;
