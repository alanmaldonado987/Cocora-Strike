//! La sala de una partida (`server/gameRoom.js` y `server/room/*.js`) igual bit a bit a la de Node (fases 2c a 3f,
//! `docs/MIGRACION_RUST.md`). No sabe de conexiones: `cocora-server` le entrega las entradas y reparte sus avisos.
//! Cubre todos los modos en los mapas donde se juegan, con sus vehículos y sus bots. Lo que queda por fuera (el campo de
//! pruebas y los sectores sueltos del Malecón) responde `NoEntra`, nunca en silencio.
//!
//! Cada función de la sala de JavaScript es un método de `Sala` en el módulo de su mismo tema. La prueba es
//! `test/salaRust*.test.js`: graba partidas en Node y `src/bin/repetir.rs` las repite aquí.

pub mod abatidos;
pub mod acciones;
pub mod agua;
mod atracciones;
pub mod avion;
pub mod aviso;
pub mod balas;
pub mod bases;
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
pub mod ocupantes;
pub mod paquetes;
pub mod plano;
mod practica;
pub mod puentes;
pub mod puertas;
pub mod rebobinado;
pub mod resumen;
pub mod resurgimiento;
pub mod rondas;
pub mod royale;
pub mod sala;
pub mod tormenta;
pub mod vehiculos;
pub mod vestibulo;

pub use aviso::{Aviso, Para};
pub use sala::{NoEntra, Sala};
