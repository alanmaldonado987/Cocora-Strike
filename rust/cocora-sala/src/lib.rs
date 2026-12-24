//! La sala de una partida (`server/gameRoom.js` y `server/room/*.js`) igual bit a bit a la de Node (fases 2c, 2d
//! y 2e, `docs/MIGRACION_RUST.md`). No sabe de conexiones: `cocora-server` le entrega las entradas y reparte sus avisos.
//! Cubre el Resurgimiento en los dos escenarios pequeños: lo que queda por fuera responde `NoEntra`, nunca en silencio.
//!
//! Cada función de la sala de JavaScript es un método de `Sala` en el módulo de su mismo tema. La prueba es
//! `test/salaRust*.test.js`: graba partidas en Node y `src/bin/repetir.rs` las repite aquí.

pub mod acciones;
pub mod agua;
pub mod aviso;
pub mod balas;
pub mod botin;
pub mod bots;
mod bots_tacticas;
mod bots_ver;
pub mod codificador;
pub mod colocados;
pub mod combate;
pub mod contenedores;
pub mod equipos;
pub mod explosivos;
pub mod grabacion;
pub mod instantanea;
pub mod jugador;
pub mod puertas;
pub mod rebobinado;
pub mod resumen;
pub mod resurgimiento;
pub mod sala;
pub mod vestibulo;

pub use aviso::{Aviso, Para};
pub use sala::{NoEntra, Sala};
