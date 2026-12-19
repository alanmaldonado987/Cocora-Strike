//! Datos del Valle del Cocora horneados desde `shared/`: `config.js`, `map/pois.data.js` y `map/bridges.js`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con `node tools/rust/hornearValle.mjs` (el CI lo comprueba con
//! `--comprobar`).

/// `CELL_SIZE`: metros por celda.
pub const CELL_SIZE: f64 = 2.0;
/// `GRID_SIZE`: celdas por lado.
pub const GRID_SIZE: f64 = 320.0;
/// `WORLD_HALF`: media anchura del Valle (m).
pub const WORLD_HALF: f64 = 320.0;
/// `WATER_LEVEL`: cota del agua del río y la laguna (m).
pub const WATER_LEVEL: f64 = 12.4;
/// `RIVER_CENTER_DEPTH`: profundidad en el centro del cauce (m).
pub const RIVER_CENTER_DEPTH: f64 = 2.55;
/// `RIVER_FORD_DEPTH`: profundidad en los vados (m).
pub const RIVER_FORD_DEPTH: f64 = 0.72;

/// `LAGOON_CONFIG`: la desembocadura y laguna del sur.
#[derive(Clone, Copy, Debug)]
pub struct Laguna {
    pub mouth_start_z: f64,
    pub center_z: f64,
    pub end_z: f64,
    pub radius_x: f64,
    pub radius_z: f64,
    pub max_depth: f64,
}

pub const LAGUNA: Laguna = Laguna {
    mouth_start_z: 194.0,
    center_z: 252.0,
    end_z: 296.0,
    radius_x: 43.0,
    radius_z: 39.0,
    max_depth: 3.45,
};

/// Códigos de `SURFACE` (`surfaceGrid`).
pub mod superficie {
    pub const GRASS_VALLEY: u8 = 0;
    pub const GRASS_MOUNTAIN: u8 = 1;
    pub const COFFEE_TERRACE: u8 = 2;
    pub const DIRT_TRAIL: u8 = 3;
    pub const ROCK_CLIFF: u8 = 4;
    pub const RIVER_SAND: u8 = 5;
    pub const RIVER_BED: u8 = 6;
    pub const TOWN_COBBLESTONE: u8 = 7;
    pub const LUMBER_EARTH: u8 = 8;
    pub const RUINS_STONE: u8 = 9;
    pub const CAVE_ROCK: u8 = 10;
    pub const SCORCHED_EARTH: u8 = 11;
    pub const SHIP_DECK: u8 = 12;
}

/// Punto de interés de `POIS` (m).
#[derive(Clone, Copy, Debug)]
pub struct Poi {
    pub x: f64,
    pub z: f64,
    pub radius: f64,
}

const fn poi(x: f64, z: f64, radius: f64) -> Poi {
    Poi { x, z, radius }
}

/// Montaña de `MOUNTAIN_PEAKS` (m).
#[derive(Clone, Copy, Debug)]
pub struct Pico {
    pub x: f64,
    pub z: f64,
    pub radius: f64,
    pub add_height: f64,
}

const fn pico(x: f64, z: f64, radius: f64, add_height: f64) -> Pico {
    Pico {
        x,
        z,
        radius,
        add_height,
    }
}

/// Zona de terrazas cafeteras de `COFFEE_TERRACE_ZONES` (m).
#[derive(Clone, Copy, Debug)]
pub struct Terraza {
    pub x: f64,
    pub z: f64,
    pub r: f64,
}

const fn terraza(x: f64, z: f64, r: f64) -> Terraza {
    Terraza { x, z, r }
}

/// Tramo donde el río se angosta bajo un puente (`RIVER_PINCHES`).
#[derive(Clone, Copy, Debug)]
pub struct Angostamiento {
    pub z: f64,
    pub half_width: f64,
    pub reach: f64,
}

const fn angostamiento(z: f64, half_width: f64, reach: f64) -> Angostamiento {
    Angostamiento {
        z,
        half_width,
        reach,
    }
}

/// Salento
pub const SALENTO: Poi = poi(56.0, 4.0, 72.0);
/// Finca El Ocaso
pub const FINCA_OCASO: Poi = poi(-162.0, 148.0, 42.0);
/// Finca La Palma
pub const FINCA_PALMA: Poi = poi(178.0, -148.0, 42.0);
/// Campamento Maderero
pub const LUMBER_CAMP: Poi = poi(-175.0, -148.0, 40.0);
/// Bodega del Río
pub const BODEGA_RIO: Poi = poi(-102.0, 48.0, 34.0);
/// Puesto Vigía Norte
pub const PUESTO_NORTE: Poi = poi(35.0, -205.0, 30.0);
/// Fortín del Sur
pub const PUESTO_SUR: Poi = poi(58.0, 205.0, 30.0);
/// Caserío La Quebrada
pub const CASERIO_ESTE: Poi = poi(215.0, 28.0, 36.0);
/// Ruinas Andinas
pub const MOUNTAIN_RUINS: Poi = poi(162.0, 132.0, 30.0);
/// Mirador del Cocora
pub const MIRADOR: Poi = poi(-148.0, -18.0, 26.0);

pub const MOUNTAIN_PEAKS: [Pico; 3] = [
    pico(-98.0, -252.0, 82.0, 33.0),
    pico(238.0, 218.0, 88.0, 35.0),
    pico(-252.0, 58.0, 78.0, 31.0),
];
pub const COFFEE_TERRACE_ZONES: [Terraza; 3] = [
    terraza(-135.0, 112.0, 48.0),
    terraza(145.0, -115.0, 48.0),
    terraza(128.0, 68.0, 40.0),
];
pub const BRIDGE_Z_COORDS: [f64; 2] = [-64.0, 56.0];
pub const FORD_Z_COORDS: [f64; 2] = [-128.0, 122.0];
pub const RIVER_PINCHES: [Angostamiento; 1] = [
    angostamiento(56.0, 5.128, 24.0),
];
