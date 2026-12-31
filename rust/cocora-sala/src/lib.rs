//! La sala de una partida, portada bit a bit de la de Node (fases 2c a 3f, `docs/MIGRACION_RUST.md`). Los `server/…js` que
//! nombra cada módulo son los archivos de los que salió: ya no existen, y están en git hasta el commit `dcc2217`.
//!
//! No sabe de conexiones: `cocora-server` le entrega las entradas y reparte sus avisos.
//! Cubre todos los modos en los mapas donde se juegan, con sus vehículos y sus bots. Lo que queda por fuera (los
//! sectores sueltos del Malecón) responde `NoEntra`, nunca en silencio.
//!
//! Cada tema de la partida es un módulo con métodos de `Sala`. `tests/partidas.rs` repite 80 partidas que respondió Node y
//! `src/pruebas/` prueba las reglas.

pub mod abatidos;
pub mod acciones;
pub mod agua;
mod atracciones;
pub mod avion;
pub mod aviso;
pub mod balas;
mod bandera;
pub mod bases;
pub mod bebidas;
pub mod botin;
pub mod bots;
mod bots_agua;
mod bots_aire;
mod bots_conducir;
mod bots_equipo;
mod bots_tacticas;
mod bots_ver;
pub mod campo;
mod carrera;
pub mod casas;
pub mod codificador;
pub mod colocados;
pub mod combate;
pub mod contenedores;
pub mod drones;
pub mod equipos;
pub mod explosivos;
pub mod fauna;
pub mod grabacion;
pub mod instantanea;
pub mod jugador;
mod malecon;
mod melee;
pub mod ocupantes;
pub mod paquetes;
pub mod plano;
mod practica;
#[cfg(test)]
mod pruebas;
pub mod puentes;
pub mod puertas;
pub mod rebobinado;
pub mod repeticion;
pub mod resumen;
pub mod resurgimiento;
pub mod rondas;
pub mod royale;
pub mod sala;
pub mod tirones;
pub mod tormenta;
pub mod vehiculos;
pub mod vestibulo;
pub mod zombis;
mod zombis_lanzar;

pub use aviso::{Aviso, Para};
pub use sala::{NoEntra, Sala};
