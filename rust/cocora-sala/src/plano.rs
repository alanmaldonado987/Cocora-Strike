//! Lo que la sala sabe del mapa que se juega aparte de su física: puertas, vidrios, contenedores, puntos de salida y la
//! zona. El Valle y los escenarios lo guardan distinto; aquí queda igual para los dos.

use crate::tormenta::FaseTormenta;
use cocora_map::escenarios::barco::SHIP_DOOR_HP;
use cocora_map::escenarios::base::{self, Salida};
use cocora_map::escenarios::contenedores::Contenedor;
use cocora_map::escenarios::{Escenario, IdEscenario};
use cocora_map::malecon::unido::zona::{centro_tormenta, inicio_tormenta};
use cocora_map::mapa::Mapa;
use cocora_rules::datos::{STORM_PHASES, STORM_PHASES_LONG};
use cocora_sim::mapa::MapaJugable;

/// Un elemento de `map.doors`: lo que no cambia. Su estado va en `Sala::puertas`.
#[derive(Clone, Debug, PartialEq)]
pub struct Puerta {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub axis: &'static str,
    pub width: f64,
    pub height: f64,
    /// `hp` al empezar la partida.
    pub hp: f64,
    /// `shutter`: es una contraventana.
    pub contraventana: bool,
    pub collider: usize,
}

/// Un elemento de `map.windows`.
#[derive(Clone, Debug, PartialEq)]
pub struct Vidrio {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub height: f64,
    pub collider: usize,
}

/// De dónde arranca la zona y hasta dónde se puede correr su centro (`stormStart` y `clampStormCenter`).
#[derive(Clone, Copy, Debug, Default)]
pub enum Terreno {
    /// El Valle: arranca cerca del centro, al azar, y va a cualquier parte.
    #[default]
    Libre,
    /// Un escenario: arranca en el centro, por fuera del área, y no se sale de ella.
    Escenario(base::Tormenta),
    /// El Gran Malecón: arranca por fuera de sus dos extremos y sigue sobre el paseo.
    Malecon,
}

/// `stormPhases`, `stormStart` y `clampStormCenter`.
#[derive(Clone, Debug, Default)]
pub struct Zona {
    pub fases: Vec<FaseTormenta>,
    pub terreno: Terreno,
}

impl Zona {
    /// `STORM_PHASES`, por cualquier parte del mapa.
    pub fn del_valle() -> Zona {
        Zona {
            fases: STORM_PHASES.to_vec(),
            terreno: Terreno::Libre,
        }
    }

    /// `stormStart`: el centro y el radio al empezar, si el mapa los trae.
    pub fn inicio(&self) -> Option<([f64; 2], f64)> {
        match self.terreno {
            Terreno::Libre => None,
            Terreno::Escenario(e) => Some(([0.0; 2], e.radius)),
            Terreno::Malecon => {
                let i = inicio_tormenta();
                Some(([i.x, i.z], i.radius))
            }
        }
    }

    /// `clampStormCenter(x, z, radius)`
    pub fn encajar(&self, x: f64, z: f64, radio: f64) -> (f64, f64) {
        match self.terreno {
            Terreno::Libre => (x, z),
            Terreno::Escenario(e) => e.clamp_centro(x, z),
            Terreno::Malecon => centro_tormenta(x, z, radio),
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Plano {
    pub puertas: Vec<Puerta>,
    pub vidrios: Vec<Vidrio>,
    /// `map.containers` (solo el Carguero).
    pub contenedores: Vec<Contenedor>,
    /// `map.ship`: a sus puertas se les entra corriendo.
    pub es_barco: bool,
    /// `map.spawnPoints` (solo los escenarios).
    pub salidas: Vec<Salida>,
    /// `map.teamBases` y `map.teamSlots`.
    pub bases: [[f64; 2]; 2],
    pub puestos: Option<[Vec<Salida>; 2]>,
    pub zona: Zona,
}

impl Plano {
    pub fn de(mapa: &MapaJugable) -> Plano {
        match mapa {
            MapaJugable::Valle(m) => Plano::del_valle(m),
            MapaJugable::Escenario(e) => Plano::del_escenario(e),
            // Sin puertas, vidrios ni contenedores
            MapaJugable::Malecon(_) => Plano {
                zona: Zona {
                    fases: STORM_PHASES_LONG.to_vec(),
                    terreno: Terreno::Malecon,
                },
                ..Plano::default()
            },
        }
    }

    fn del_valle(m: &Mapa) -> Plano {
        let puertas = m.estructuras.doors.iter().map(|d| Puerta {
            id: d.id.clone(),
            x: d.x,
            y: d.y,
            z: d.z,
            axis: d.axis,
            width: d.width,
            height: d.height,
            hp: d.hp,
            contraventana: d.shutter.is_some(),
            collider: d.collider,
        });
        let vidrios = m.estructuras.windows.iter().map(|v| Vidrio {
            id: v.id.clone(),
            x: v.x,
            y: v.y,
            z: v.z,
            height: v.height,
            collider: v.collider,
        });
        Plano {
            puertas: puertas.collect(),
            vidrios: vidrios.collect(),
            zona: Zona::del_valle(),
            ..Plano::default()
        }
    }

    fn del_escenario(e: &Escenario) -> Plano {
        let puertas = e.puertas.iter().map(|d| Puerta {
            id: d.id.clone(),
            x: d.x,
            y: d.y,
            z: d.z,
            axis: d.axis,
            width: d.width,
            height: d.height,
            hp: SHIP_DOOR_HP,
            contraventana: false,
            collider: d.collider,
        });
        let vidrios = e.vidrios.iter().map(|v| Vidrio {
            id: v.id.clone(),
            x: v.x,
            y: v.y,
            z: v.z,
            height: v.height,
            collider: v.collider,
        });
        Plano {
            puertas: puertas.collect(),
            vidrios: vidrios.collect(),
            contenedores: e.contenedores.clone(),
            es_barco: e.id == IdEscenario::Carguero,
            salidas: e.salidas.clone(),
            bases: e.bases,
            puestos: e.puestos.clone(),
            zona: Zona {
                fases: e.tormenta.fases.to_vec(),
                terreno: Terreno::Escenario(e.tormenta),
            },
        }
    }
}
