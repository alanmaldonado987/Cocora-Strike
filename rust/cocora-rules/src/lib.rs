//! Reglas de combate de `shared/` sin sala ni red, iguales bit a bit a las de JavaScript (fase 2b,
//! `docs/MIGRACION_RUST.md`). La sala de la 2c las llama; aquí nada sabe de jugadores conectados ni de mensajes.
//!
//! Los rayos contra el mapa se piden por el trait `rayos::Rayos`: el mundo de Rapier vive en `cocora-rayos`, que solo es
//! nativo, y así este crate también compila a WASM.

pub mod arma;
pub mod bala;
pub mod balistica;
pub mod bots;
pub mod caja;
pub mod carrera;
pub mod colocados;
#[rustfmt::skip]
pub mod datos;
pub mod bandera;
pub mod disparo;
pub mod dron;
pub mod equipos;
pub mod fauna;
pub mod granada;
pub mod grupos;
pub mod impacto;
pub mod melee;
pub mod proteccion;
pub mod rayos;
pub mod recarga;
pub mod resurgimiento;
pub mod revivir;
pub mod vuelo;
pub mod zombis;
#[rustfmt::skip]
pub mod zombis_datos;

/// `x || otro` de JS: 0, −0 y NaN cuentan como falsos.
pub(crate) fn o(x: f64, otro: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        otro
    } else {
        x
    }
}

/// `tabla[id]`, en una tabla horneada.
pub(crate) fn buscar<'a, T>(tabla: &'a [(&str, T)], id: &str) -> Option<&'a T> {
    tabla.iter().find(|(k, _)| *k == id).map(|(_, v)| v)
}
