//! Navegación de los bots (`server/nav/`): la geometría del mapa como triángulos, la malla de Recast, las rutas y la
//! multitud de Detour. Compila el mismo C++ que trae el WASM del juego (`recast/ORIGEN.md`), así que da lo mismo bit a
//! bit. Va aparte de `cocora-sala` porque el puente con C++ necesita `unsafe`.
//!
//! Solo los escenarios pequeños: el Valle y el Malecón llegan con la fase 3.

mod geometria;
mod multitud;
pub mod recast;
mod ruta;

pub use geometria::{configuracion, geometria};
pub use multitud::{Guia, MultitudBots, PuestoBot};
pub use recast::Agente;
pub use ruta::Navegacion;
