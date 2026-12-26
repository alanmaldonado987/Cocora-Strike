//! Datos del Valle del Cocora horneados desde `shared/`: `config.js`, `map/pois.data.js`, `map/bridges.js`,
//! `map/rockShape.js` y `map/natureColliders.js`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con `node tools/rust/hornearValle.mjs` (el CI lo comprueba con
//! `--comprobar`).

/// `CELL_SIZE`: metros por celda.
pub const CELL_SIZE: f64 = 2.0;
/// `GRID_SIZE`: celdas por lado.
pub const GRID_SIZE: f64 = 320.0;
/// `WORLD_HALF`: media anchura del Valle (m).
pub const WORLD_HALF: f64 = 320.0;
/// `WORLD_SIZE`: anchura del Valle (m).
pub const WORLD_SIZE: f64 = 640.0;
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

/// `BLOCK.AIR` y `BLOCK.WATER`: lo que devuelve `getBlock` en el Valle.
pub const BLOCK_AIR: u8 = 0;
pub const BLOCK_WATER: u8 = 5;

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
    pub name: &'static str,
    pub x: f64,
    pub z: f64,
    pub radius: f64,
}

const fn poi(name: &'static str, x: f64, z: f64, radius: f64) -> Poi {
    Poi { name, x, z, radius }
}

/// Montaña de `MOUNTAIN_PEAKS` (m).
#[derive(Clone, Copy, Debug)]
pub struct Pico {
    pub name: &'static str,
    pub x: f64,
    pub z: f64,
    pub radius: f64,
    pub add_height: f64,
}

const fn pico(name: &'static str, x: f64, z: f64, radius: f64, add_height: f64) -> Pico {
    Pico {
        name,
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

/// Tronco de una especie con escala 1 (`NATURE_TRUNKS`): centro en el modelo antes de girarlo y radio (m).
#[derive(Clone, Copy, Debug)]
pub struct Tronco {
    pub x: f64,
    pub z: f64,
    pub r: f64,
}

/// Tronco caído con escala 1 (`FALLEN_LOG`): eje de a a b, medio grosor y alto (m).
#[derive(Clone, Copy, Debug)]
pub struct TroncoCaido {
    pub ax: f64,
    pub az: f64,
    pub bx: f64,
    pub bz: f64,
    pub half: f64,
    pub top: f64,
}

/// Salento
pub const SALENTO: Poi = poi("Salento", 56.0, 4.0, 72.0);
/// Finca El Ocaso
pub const FINCA_OCASO: Poi = poi("Finca El Ocaso", -162.0, 148.0, 42.0);
/// Finca La Palma
pub const FINCA_PALMA: Poi = poi("Finca La Palma", 178.0, -148.0, 42.0);
/// Campamento Maderero
pub const LUMBER_CAMP: Poi = poi("Campamento Maderero", -175.0, -148.0, 40.0);
/// Bodega del Río
pub const BODEGA_RIO: Poi = poi("Bodega del Río", -102.0, 48.0, 34.0);
/// Puesto Vigía Norte
pub const PUESTO_NORTE: Poi = poi("Puesto Vigía Norte", 35.0, -205.0, 30.0);
/// Fortín del Sur
pub const PUESTO_SUR: Poi = poi("Fortín del Sur", 58.0, 205.0, 30.0);
/// Caserío La Quebrada
pub const CASERIO_ESTE: Poi = poi("Caserío La Quebrada", 215.0, 28.0, 36.0);
/// Ruinas Andinas
pub const MOUNTAIN_RUINS: Poi = poi("Ruinas Andinas", 162.0, 132.0, 30.0);
/// Mirador del Cocora
pub const MIRADOR: Poi = poi("Mirador del Cocora", -148.0, -18.0, 26.0);

pub const MOUNTAIN_PEAKS: [Pico; 3] = [
    pico("Cerro Morrogacho", -98.0, -252.0, 82.0, 33.0),
    pico("Peñón del Cóndor", 238.0, 218.0, 88.0, 35.0),
    pico("Farallón Cafetero", -252.0, 58.0, 78.0, 31.0),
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

/// `COBBLE_HULL`: contorno del canto rodado con escala 1 (m).
pub const COBBLE_HULL: [[f64; 3]; 59] = [
    [-0.119, 0.679, -0.18],
    [-0.114, 0.652, 0.076],
    [0.287, 0.563, 0.3],
    [-0.33, 0.627, -0.041],
    [0.248, 0.606, -0.123],
    [-0.115, 0.57, 0.276],
    [-0.308, 0.585, -0.277],
    [0.481, 0.527, 0.155],
    [-0.422, 0.512, 0.109],
    [0.117, 0.516, -0.407],
    [0.548, 0.434, -0.025],
    [-0.331, 0.386, 0.455],
    [-0.087, 0.586, -0.38],
    [-0.555, 0.402, 0.038],
    [0.533, 0.248, -0.336],
    [-0.128, 0.338, 0.544],
    [-0.389, 0.446, -0.321],
    [0.555, 0.379, 0.202],
    [0.11, 0.391, -0.473],
    [0.387, 0.432, 0.341],
    [-0.535, 0.368, -0.186],
    [0.572, 0.276, -0.235],
    [-0.298, 0.264, 0.522],
    [-0.243, 0.382, -0.437],
    [0.462, 0.208, -0.431],
    [0.603, 0.253, -0.13],
    [-0.069, 0.326, -0.51],
    [0.417, 0.292, 0.355],
    [-0.581, 0.286, -0.032],
    [0.555, 0.173, -0.352],
    [-0.253, 0.251, -0.47],
    [0.578, 0.226, 0.201],
    [-0.471, 0.215, 0.339],
    [0.463, 0.132, -0.427],
    [0.247, 0.217, 0.444],
    [-0.519, 0.226, -0.189],
    [0.58, 0.074, -0.233],
    [-0.066, 0.185, -0.519],
    [-0.122, 0.199, 0.524],
    [-0.392, 0.166, -0.345],
    [0.613, 0.101, -0.128],
    [-0.454, 0.127, 0.328],
    [0.374, 0.167, -0.463],
    [0.425, 0.141, 0.351],
    [-0.455, 0.085, -0.147],
    [-0.233, 0.127, -0.446],
    [0.571, 0.061, -0.007],
    [0.233, 0.101, 0.408],
    [-0.294, 0.031, -0.308],
    [0.56, 0.023, -0.145],
    [-0.347, 0.094, 0.39],
    [-0.073, 0.053, -0.41],
    [0.301, 0.021, 0.271],
    [-0.311, -0.036, -0.077],
    [0.497, 0.03, -0.278],
    [-0.242, 0.039, 0.345],
    [-0.277, -0.003, 0.19],
    [-0.095, -0.046, -0.21],
    [-0.092, -0.05, 0.036],
];
/// `BOULDER_HULL`: contorno del peñasco con escala 1 (m).
pub const BOULDER_HULL: [[f64; 3]; 34] = [
    [0.416, 1.311, -0.066],
    [-0.286, 1.316, 0.188],
    [-0.046, 1.285, -0.437],
    [0.198, 1.322, 0.247],
    [-0.252, 1.327, -0.049],
    [-0.286, 1.216, -0.291],
    [-0.441, 1.075, 0.437],
    [-0.533, 1.036, 0.048],
    [0.518, 0.948, -0.441],
    [-0.038, 1.067, 0.615],
    [-0.346, 0.977, -0.54],
    [0.542, 0.639, 0.513],
    [0.625, 0.942, -0.082],
    [-0.082, 0.657, -0.69],
    [-0.66, 0.623, -0.05],
    [-0.463, 0.607, -0.558],
    [0.643, 0.423, 0.37],
    [-0.487, 0.593, 0.527],
    [0.424, 0.67, -0.602],
    [0.49, 0.312, -0.514],
    [0.075, 0.678, 0.69],
    [0.638, 0.248, 0.063],
    [-0.495, 0.347, 0.361],
    [-0.083, 0.328, -0.592],
    [-0.574, 0.297, 0.029],
    [-0.039, 0.059, 0.353],
    [-0.374, 0.346, -0.479],
    [-0.256, 0.034, 0.285],
    [0.445, 0.121, 0.239],
    [-0.353, 0.103, -0.128],
    [0.34, 0.058, -0.268],
    [0.013, 0.063, -0.341],
    [-0.236, 0.026, -0.197],
    [0.38, 0.033, -0.018],
];
/// `ROCK_DRAW_Y_OFFSET`: desplazamiento vertical con el que se dibujan las rocas (m).
pub const ROCK_DRAW_Y_OFFSET: f64 = -0.2;

/// `NATURE_TRUNKS`, en el orden de JS.
pub const NATURE_TRUNKS: [(&str, Tronco); 6] = [
    ("waxPalms", Tronco { x: -0.15, z: -0.19, r: 0.42 }),
    ("cloudTrees", Tronco { x: 0.0, z: 0.0, r: 0.85 }),
    ("jungleTrees", Tronco { x: 0.0, z: 0.0, r: 1.8 }),
    ("junglePalms", Tronco { x: -0.24, z: -0.23, r: 0.45 }),
    ("guadua", Tronco { x: 0.0, z: 0.0, r: 1.6 }),
    ("plantains", Tronco { x: -0.39, z: 0.58, r: 0.32 }),
];

/// `FALLEN_LOG`: tronco caído con escala 1.
pub const FALLEN_LOG: TroncoCaido = TroncoCaido { ax: -1.65, az: 0.24, bx: 1.67, bz: -0.31, half: 0.34, top: 0.72 };
