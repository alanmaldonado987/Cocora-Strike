//! El pueblo de Salento (`shared/map/salentoTown.js`): los lotes de sus casas, su rectángulo y los andenes de las
//! fincas. La calle corre a lo largo de x; `salento` es el centro de la plaza.

use crate::datos;
use crate::huella::Valor;
use cocora_math::js;
use std::f64::consts::PI;

pub const STREET_Z: f64 = 12.0;
const STREET_HALF: f64 = 5.0;
const SETBACK: f64 = 2.0;
const X0: f64 = 47.0;
const GAP: f64 = 4.0;
const JOINT: f64 = 0.1;
const MARGIN: f64 = 3.0;
const ALLEY: &str = "callejon";
const NORTH: [&str; 5] = [
    "casa_pueblo_terraza",
    "bar_pueblo",
    ALLEY,
    "escuela_pueblo",
    "finca_destructible_v2",
];
const SOUTH: [&str; 5] = [
    "centro_medico_pueblo",
    "casa_pueblo_terraza",
    ALLEY,
    "finca_modular_v1",
    "choza_destructible",
];
/// `TOWN_BUILDINGS`: edificios con su propio andén; solo salen en la calle.
pub const TOWN_BUILDINGS: [&str; 4] = [
    "casa_pueblo_terraza",
    "bar_pueblo",
    "centro_medico_pueblo",
    "escuela_pueblo",
];
/// `SALENTO_SIDEWALK`
pub const SIDEWALK_HEIGHT: f64 = 0.18;
const SIDEWALK_COLUMN: f64 = 0.5;
const SIDEWALK_MAX_REACH: f64 = 1.25;
const SIDEWALK_TUCK: f64 = 0.3;

/// Una casa en su fila: dónde empieza (m desde el centro de la plaza), ancho, fondo y retiro.
struct EnFila {
    key: &'static str,
    start: f64,
    w: f64,
    d: f64,
    setback: f64,
}

fn fila(norte: bool) -> Vec<EnFila> {
    let casas = &datos::estructuras().casas;
    let mut out = Vec::new();
    let mut cursor = X0;
    let mut prev = "";
    let mut alley = false;
    for key in if norte { NORTH } else { SOUTH } {
        if key == ALLEY {
            alley = true;
            continue;
        }
        let Some((_, c)) = casas.iter().find(|(k, _)| k == key) else {
            continue;
        };
        let (w, d) = (c.dims[0], c.dims[2]);
        if w == 0.0 {
            continue;
        }
        let town = TOWN_BUILDINGS.contains(&key);
        if !prev.is_empty() {
            cursor += if !alley && town && TOWN_BUILDINGS.contains(&prev) {
                JOINT
            } else {
                GAP
            };
        }
        out.push(EnFila {
            key,
            start: cursor,
            w,
            d,
            setback: if town { 0.0 } else { SETBACK },
        });
        cursor += w;
        prev = key;
        alley = false;
    }
    out
}

/// Un lote: la casa, dónde va y hacia dónde mira.
pub struct Lote {
    pub key: &'static str,
    pub x: f64,
    pub z: f64,
    pub rot_y: f64,
}

/// `salentoTownLots(salento)`
pub fn lotes(sx: f64, sz: f64) -> Vec<Lote> {
    let mut out = Vec::new();
    for norte in [true, false] {
        for lot in fila(norte) {
            let front = STREET_HALF + lot.setback;
            out.push(Lote {
                key: lot.key,
                x: sx + lot.start + lot.w / 2.0,
                z: sz
                    + STREET_Z
                    + if norte {
                        -(front + lot.d / 2.0)
                    } else {
                        front + lot.d / 2.0
                    },
                rot_y: if norte { 0.0 } else { PI },
            });
        }
    }
    out
}

/// `salentoTownRect(salento)`
pub struct Rectangulo {
    pub x1: f64,
    pub x0: f64,
    pub z0: f64,
    pub z1: f64,
    pub cx: f64,
    pub cz: f64,
    pub half_x: f64,
    pub half_z: f64,
}

pub fn rectangulo(sx: f64, sz: f64) -> Rectangulo {
    let mut x1 = X0;
    let (mut north, mut south) = (0.0, 0.0);
    for norte in [true, false] {
        for lot in fila(norte) {
            x1 = js::max(x1, lot.start + lot.w);
            if norte {
                north = js::max(north, lot.setback + lot.d);
            } else {
                south = js::max(south, lot.setback + lot.d);
            }
        }
    }
    let rx0 = sx + 40.0;
    let rx1 = sx + x1 + MARGIN;
    let rz0 = sz + STREET_Z - STREET_HALF - north - MARGIN;
    let rz1 = sz + STREET_Z + STREET_HALF + south + MARGIN;
    Rectangulo {
        x0: rx0,
        x1: rx1,
        z0: rz0,
        z1: rz1,
        cx: (rx0 + rx1) / 2.0,
        cz: (rz0 + rz1) / 2.0,
        half_x: (rx1 - rx0) / 2.0,
        half_z: (rz1 - rz0) / 2.0,
    }
}

/// Tramo de losa de un andén.
#[derive(Clone, Debug, PartialEq)]
pub struct Tramo {
    pub x0: f64,
    pub x1: f64,
    pub depth: f64,
    pub tuck: f64,
}

/// Andén de una finca de la calle.
#[derive(Clone, Debug, PartialEq)]
pub struct Anden {
    pub key: &'static str,
    pub row: &'static str,
    pub x0: f64,
    pub x1: f64,
    pub curb_z: f64,
    pub dir: f64,
    pub parts: Vec<Tramo>,
}

/// `salentoTownSidewalks(salento, solidTopAt)`
pub fn andenes(sx: f64, sz: f64, mut alto: impl FnMut(f64, f64) -> f64) -> Vec<Anden> {
    let r3 = |v: f64| js::to_fixed(v, 3);
    let mut out = Vec::new();
    for norte in [true, false] {
        for lot in fila(norte) {
            if lot.setback <= 0.0 {
                continue;
            }
            let dir = if norte { -1.0 } else { 1.0 };
            let curb_z = sz + STREET_Z + dir * STREET_HALF;
            let x0 = sx + lot.start;
            let n = js::max(1.0, js::round(lot.w / SIDEWALK_COLUMN)) as usize;
            let step = lot.w / n as f64;
            let mut reach = vec![-1.0f64; n];
            let mut tall = vec![false; n];
            for i in 0..n {
                let mut d = 0.0;
                while d <= SIDEWALK_MAX_REACH + 1e-6 && reach[i] < 0.0 {
                    let z = curb_z + dir * (lot.setback + d + 0.025);
                    let mut top = 0.0;
                    for f in [0.15, 0.5, 0.85] {
                        top = js::max(top, alto(x0 + (i as f64 + f) * step, z));
                    }
                    if top > 0.05 {
                        reach[i] = d;
                        tall[i] = top >= SIDEWALK_HEIGHT + 0.07;
                    }
                    d += 0.05;
                }
            }
            let hits: Vec<usize> = (0..n).filter(|&i| reach[i] >= 0.0).collect();
            let mut parts: Vec<Tramo> = Vec::new();
            for i in 0..n {
                let mut d = 0.0;
                let mut tuck = 0.0;
                if reach[i] >= 0.0 {
                    d = reach[i];
                    tuck = if tall[i] { SIDEWALK_TUCK } else { 0.0 };
                } else if !hits.is_empty() {
                    let lejos = |k: usize| (k as isize - i as isize).abs();
                    let cerca = hits
                        .iter()
                        .fold(hits[0], |a, &b| if lejos(b) < lejos(a) { b } else { a });
                    d = reach[cerca];
                }
                let depth = r3(lot.setback + d);
                let fin = r3(x0 + (i as f64 + 1.0) * step);
                match parts.last_mut() {
                    Some(p) if p.depth == depth && p.tuck == tuck => p.x1 = fin,
                    _ => parts.push(Tramo {
                        x0: r3(x0 + i as f64 * step),
                        x1: fin,
                        depth,
                        tuck,
                    }),
                }
            }
            out.push(Anden {
                key: lot.key,
                row: if norte { "north" } else { "south" },
                x0: r3(x0),
                x1: r3(x0 + lot.w),
                curb_z,
                dir,
                parts,
            });
        }
    }
    out
}

/// `ctx.salentoTown`: la altura de la calle y los andenes.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Pueblo {
    pub y: f64,
    pub sidewalks: Option<Vec<Anden>>,
}

impl Pueblo {
    pub fn valor(&self) -> Valor {
        let n = Valor::Num;
        let t = |s: &str| Valor::Texto(s.to_string());
        let mut o = Valor::objeto([("y", n(self.y))]);
        if let Some(a) = &self.sidewalks {
            let lista = a
                .iter()
                .map(|s| {
                    let parts = s
                        .parts
                        .iter()
                        .map(|p| {
                            Valor::objeto([
                                ("x0", n(p.x0)),
                                ("x1", n(p.x1)),
                                ("depth", n(p.depth)),
                                ("tuck", n(p.tuck)),
                            ])
                        })
                        .collect();
                    Valor::objeto([
                        ("key", t(s.key)),
                        ("row", t(s.row)),
                        ("x0", n(s.x0)),
                        ("x1", n(s.x1)),
                        ("curbZ", n(s.curb_z)),
                        ("dir", n(s.dir)),
                        ("parts", Valor::Arreglo(parts)),
                    ])
                })
                .collect();
            o.poner("sidewalks", Valor::Arreglo(lista));
        }
        o
    }
}
