//! Lo común a los escenarios: `shared/map/scenarios/scenarioBase.js`.

use super::datos::Modelo;
use crate::ayudantes::cuarto_de_vuelta;
use crate::contexto::Botin;
use crate::espacial::{IndiceColisiones, Meta, RejillaExclusion};
use crate::huella::{AHuella, Valor};
use crate::terreno::V;
use crate::valle_datos::{CELL_SIZE, WORLD_HALF};
use cocora_math::{js, Mulberry32};

/// `WALL_H`: altura de las paredes invisibles del borde (m sobre el suelo).
pub const WALL_H: f64 = 40.0;

/// `placeBoxes`: cajas del modelo `[x0, y0, z0, x1, y1, z1]` giradas `yaw` (múltiplo de 90°) y llevadas a (x, z).
pub fn cajas_giradas(cajas: &[[f64; 6]], x: f64, z: f64, yaw: f64) -> Vec<[f64; 6]> {
    cajas
        .iter()
        .map(|&[x0, y0, z0, x1, y1, z1]| {
            let [min_x, max_x, min_z, max_z] = cuarto_de_vuelta(yaw, x0, x1, z0, z1);
            [x + min_x, y0, z + min_z, x + max_x, y1, z + max_z]
        })
        .collect()
}

/// `scenarioGrids`: alturas (`Float32Array`) y superficies de todo el marco, una muestra por vértice.
pub fn rejillas(
    altura: impl Fn(f64, f64) -> f64,
    superficie: impl Fn(f64, f64) -> u8,
) -> (Vec<f32>, Vec<u8>) {
    let mut alturas = vec![0.0f32; V * V];
    let mut superficies = vec![0u8; V * V];
    for gz in 0..V {
        for gx in 0..V {
            let x = gx as f64 * CELL_SIZE - WORLD_HALF;
            let z = gz as f64 * CELL_SIZE - WORLD_HALF;
            alturas[gz * V + gx] = altura(x, z) as f32;
            superficies[gz * V + gx] = superficie(x, z);
        }
    }
    (alturas, superficies)
}

/// `scenarioIndexes`: colisiones, exclusión y arbustos, vacíos.
pub fn indices() -> (IndiceColisiones, RejillaExclusion, RejillaExclusion) {
    (
        IndiceColisiones::nuevo(10.0, 2.0),
        RejillaExclusion::nueva(8.0),
        RejillaExclusion::nueva(6.0),
    )
}

/// Una pieza del escenario (`scenarioPieces`): modelo, sitio, giro y, si no va sobre el suelo, su altura.
#[derive(Clone, Debug, PartialEq)]
pub struct Pieza {
    pub model: String,
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
    pub y: Option<f64>,
}

impl AHuella for Pieza {
    fn valor(&self) -> Valor {
        let mut v = vec![
            ("model".to_string(), Valor::Texto(self.model.clone())),
            ("x".to_string(), Valor::Num(self.x)),
            ("z".to_string(), Valor::Num(self.z)),
            ("yaw".to_string(), Valor::Num(self.yaw)),
        ];
        if let Some(y) = self.y {
            v.push(("y".to_string(), Valor::Num(y)));
        }
        Valor::Objeto(v)
    }
}

/// El modelo del Pueblo atómico de nombre `nombre`.
pub fn modelo<'a>(modelos: &'a [Modelo], nombre: &str) -> &'a Modelo {
    modelos
        .iter()
        .find(|m| m.nombre == nombre)
        .unwrap_or_else(|| panic!("falta el modelo {nombre} (npm run escenarios)"))
}

/// `addPieceColliders`: las cajas de cada pieza (`scenario_house` si es sólida, si no `scenario_prop` en la rejilla
/// fina), sobre `piece.y` o el suelo, con `meta { model }`; y su círculo en la exclusión.
pub fn colisiones_de_piezas(
    col: &mut IndiceColisiones,
    exclusion: &mut RejillaExclusion,
    piezas: &[Pieza],
    modelos: &[Modelo],
    suelo: impl Fn(f64, f64) -> f64,
    es_solida: impl Fn(&str) -> bool,
) {
    for p in piezas {
        let m = modelo(modelos, &p.model);
        let base = p.y.unwrap_or_else(|| suelo(p.x, p.z));
        let solida = es_solida(&p.model);
        let tag = if solida {
            "scenario_house"
        } else {
            "scenario_prop"
        };
        for [x0, y0, z0, x1, y1, z1] in cajas_giradas(m.cajas, p.x, p.z, p.yaw) {
            let meta = col.nuevo_meta(Meta::Objeto(Valor::objeto([(
                "model",
                Valor::Texto(p.model.clone()),
            )])));
            col.agregar_caja(
                x0,
                x1,
                base + y0,
                base + y1,
                z0,
                z1,
                true,
                tag,
                Some(meta),
                !solida,
            );
        }
        exclusion.registrar(p.x, p.z, js::max(m.dims[0], m.dims[2]) * 0.5);
    }
}

/// `addBoundaryWalls`: paredes `[minX, maxX, minZ, maxZ]` de `floor_y - 5` a `floor_y + WALL_H` y un techo sobre
/// todo su rectángulo.
pub fn paredes_del_borde(col: &mut IndiceColisiones, paredes: &[[f64; 4]], floor_y: f64) {
    let (mut min_x, mut max_x, mut min_z, mut max_z) = (
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
    );
    for &[x0, x1, z0, z1] in paredes {
        col.agregar_caja(
            x0,
            x1,
            floor_y - 5.0,
            floor_y + WALL_H,
            z0,
            z1,
            false,
            "bounds",
            None,
            false,
        );
        min_x = js::min(min_x, x0);
        max_x = js::max(max_x, x1);
        min_z = js::min(min_z, z0);
        max_z = js::max(max_z, z1);
    }
    col.agregar_caja(
        min_x,
        max_x,
        floor_y + WALL_H,
        floor_y + WALL_H + 2.0,
        min_z,
        max_z,
        false,
        "bounds",
        None,
        false,
    );
}

/// `squareWalls`: las 4 paredes de un área cuadrada de medio lado `half` (2 m de grueso, por fuera).
pub fn paredes_cuadradas(half: f64) -> Vec<[f64; 4]> {
    let h = half;
    vec![
        [-h - 2.0, -h, -h - 2.0, h + 2.0],
        [h, h + 2.0, -h - 2.0, h + 2.0],
        [-h - 2.0, h + 2.0, -h - 2.0, -h],
        [-h - 2.0, h + 2.0, h, h + 2.0],
    ]
}

/// El área jugable (`playBounds`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area {
    pub min_x: f64,
    pub max_x: f64,
    pub min_z: f64,
    pub max_z: f64,
}

impl AHuella for Area {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("minX", Valor::Num(self.min_x)),
            ("maxX", Valor::Num(self.max_x)),
            ("minZ", Valor::Num(self.min_z)),
            ("maxZ", Valor::Num(self.max_z)),
        ])
    }
}

/// `scenarioStorm`: la zona arranca por fuera del área y se cierra en cuatro fases cortas.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tormenta {
    pub radius: f64,
    /// `[waitSec, shrinkSec, targetRadius, dps]` de cada fase.
    pub fases: [[f64; 4]; 4],
    area: Area,
}

impl Tormenta {
    pub fn nueva(b: Area) -> Tormenta {
        let radius = js::ceil(js::hypot(&[b.max_x, b.max_z])) + 6.0;
        let fase =
            |wait: f64, shrink: f64, k: f64, dps: f64| [wait, shrink, js::round(radius * k), dps];
        Tormenta {
            radius,
            fases: [
                fase(60.0, 30.0, 0.62, 1.0),
                fase(30.0, 25.0, 0.36, 3.0),
                fase(20.0, 20.0, 0.16, 6.0),
                fase(15.0, 15.0, 0.0, 10.0),
            ],
            area: b,
        }
    }

    /// `clampStormCenter(x, z)`: el centro siempre dentro del 60 % del área.
    pub fn clamp_centro(&self, x: f64, z: f64) -> (f64, f64) {
        let b = self.area;
        (
            js::max(b.min_x * 0.6, js::min(b.max_x * 0.6, x)),
            js::max(b.min_z * 0.6, js::min(b.max_z * 0.6, z)),
        )
    }

    /// `stormStart`
    pub fn valor_inicio(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(0.0)),
            ("z", Valor::Num(0.0)),
            ("radius", Valor::Num(self.radius)),
        ])
    }

    /// `stormPhases`
    pub fn valor_fases(&self) -> Valor {
        Valor::Arreglo(
            self.fases
                .iter()
                .map(|&[w, s, t, d]| {
                    Valor::objeto([
                        ("waitSec", Valor::Num(w)),
                        ("shrinkSec", Valor::Num(s)),
                        ("targetRadius", Valor::Num(t)),
                        ("dps", Valor::Num(d)),
                    ])
                })
                .collect(),
        )
    }
}

/// `lootFromSpots`: de cada sitio, la semilla elige si va (72 %) y lo corre un poco.
pub fn botin_de_sitios(
    sitios: &[[f64; 2]],
    rng: &mut Mulberry32,
    suelo: impl Fn(f64, f64) -> f64,
) -> Vec<Botin> {
    let mut out = Vec::new();
    for &[sx, sz] in sitios {
        if rng.next_f64() > 0.72 {
            continue;
        }
        let x = sx + (rng.next_f64() - 0.5) * 1.6;
        let z = sz + (rng.next_f64() - 0.5) * 1.6;
        out.push(Botin {
            x,
            y: suelo(x, z),
            z,
            preferred_type: None,
            on_flat_structure: false,
        });
    }
    out
}

/// Un punto de reaparición (`spawnPoints`) o una salida de equipo (`teamSlots`): sitio y hacia dónde mira.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Salida {
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
}

impl AHuella for Salida {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("yaw", Valor::Num(self.yaw)),
        ])
    }
}

/// `{ x, z }`
pub fn punto(x: f64, z: f64) -> Valor {
    Valor::objeto([("x", Valor::Num(x)), ("z", Valor::Num(z))])
}
