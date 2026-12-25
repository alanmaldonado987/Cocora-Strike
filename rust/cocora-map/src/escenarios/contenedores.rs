//! Los contenedores del Carguero: dónde van las pilas (`cargoStacks` de `shared/map/scenarios/cargueroStacks.js`),
//! qué marca lleva cada uno (`layoutStacks` de `carguero.js`) y sus cajas de choque (`createContainers` de
//! `shared/map/containers.js`). Lo que pasa en la partida (destruirlos y bajar los de arriba) es de la fase 2.

use super::datos::{ModeloContenedor, CARGUERO_MODELOS};
use crate::ayudantes::cuarto_de_vuelta;
use crate::espacial::{Forma, IndiceColisiones, Meta, RejillaExclusion};
use crate::huella::Valor;
use cocora_math::js;
use std::f64::consts::PI;

/// `CONTAINER_HP`: vida de un contenedor.
pub const CONTAINER_HP: f64 = 240.0;
/// Separación (m) entre contenedores pegados.
const GAP: f64 = 0.05;
const W: f64 = 2.44;
const L: f64 = 6.07;
/// Orilla del bloque junto al pasillo del centro (m desde el eje del barco).
const INNER_X: f64 = 2.18;

fn col_x(c: f64) -> f64 {
    INNER_X + W / 2.0 + c * (W + GAP)
}

/// `CARGO_BAYS`: z de cada bloque y sus filas a babor y a estribor.
const CARGO_BAYS: [(f64, [&str; 3], [&str; 3]); 4] = [
    (-27.0, ["I33a", "O2c1", "L2123"], ["L2312", "L1233", "O2c1"]),
    (-5.0, ["L32a0", "L1323", "I21c"], ["O1b3", "L3232", "I213"]),
    (17.0, ["Oa23", "L3231", "L0c21"], ["L3232", "I2a3", "O321"]),
    (39.0, ["L3b31", "O1c2", "I312"], ["Ib23", "L1331", "L3212"]),
];

/// Una pila (`StackSpot`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SitioPila {
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
    pub height: u32,
    pub open: bool,
    pub edge: bool,
}

/// `cargoStacks()`: las pilas con su sitio.
pub fn pilas() -> Vec<SitioPila> {
    let mut out = Vec::new();
    for (bay_z, port, stbd) in CARGO_BAYS {
        for (rows, side) in [(port, -1.0), (stbd, 1.0)] {
            let n = rows.len() as f64;
            let depth = n * L + (n - 1.0) * GAP;
            for (r, row) in rows.iter().enumerate() {
                let row = row.as_bytes();
                let z = bay_z - depth / 2.0 + L / 2.0 + r as f64 * (L + GAP);
                let first = r == 0;
                let last = r == rows.len() - 1;
                let mut add = |i: usize, x: f64, pz: f64, yaw: f64, edge: bool| {
                    let ch = row[i + 1];
                    let open = ch >= b'a';
                    let height = if open {
                        u32::from(ch) - 96
                    } else {
                        u32::from(ch - b'0')
                    };
                    if height > 0 {
                        out.push(SitioPila {
                            x: side * x,
                            z: pz,
                            yaw,
                            height,
                            open,
                            edge,
                        });
                    }
                };
                let along = if first { PI } else { 0.0 };
                let ends = first || last;
                let z1 = if first {
                    z + L / 2.0 - W / 2.0
                } else {
                    z - L / 2.0 + W / 2.0
                };
                let z2 = if first { z1 - W - GAP } else { z1 + W + GAP };
                match row[0] {
                    b'L' => {
                        for c in 0..4 {
                            add(c, col_x(c as f64), z, along, ends || c == 0 || c == 3);
                        }
                    }
                    b'I' => {
                        add(0, col_x(0.0), z, along, true);
                        let x = INNER_X + W + GAP + L / 2.0;
                        add(1, x, z1, (side * PI) / 2.0, true);
                        add(2, x, z2, (side * PI) / 2.0, true);
                    }
                    _ => {
                        let x = col_x(3.0) - W / 2.0 - GAP - L / 2.0;
                        add(0, x, z1, (-side * PI) / 2.0, true);
                        add(1, x, z2, (-side * PI) / 2.0, true);
                        add(2, col_x(3.0), z, along, true);
                    }
                }
            }
        }
    }
    out
}

const BRANDS: [&str; 9] = [
    "atsu", "boru", "cbfu", "dptu", "fvmu", "glfu", "hymu", "ndsu", "tclu",
];
/// Marcas cuyo modelo trae las puertas abiertas.
const OPEN_BRANDS: [&str; 3] = ["atsu", "dptu", "fvmu"];

/// Un contenedor de una pila, antes de ponerlo: modelo, giro y si va abierto.
#[derive(Clone, Debug, PartialEq)]
pub struct EnPila {
    pub model: String,
    pub yaw: f64,
    pub open: bool,
}

/// Una pila con la marca de cada contenedor, de abajo hacia arriba.
#[derive(Clone, Debug, PartialEq)]
pub struct Pila {
    pub x: f64,
    pub z: f64,
    pub models: Vec<EnPila>,
}

/// `layoutStacks()`: a cada contenedor, la marca menos usada de las que no tiene ningún vecino.
pub fn pilas_con_marca() -> Vec<Pila> {
    struct Puesto {
        brand: &'static str,
        x: f64,
        z: f64,
        tier: f64,
    }
    let mut stacks = Vec::new();
    let mut placed: Vec<Puesto> = Vec::new();
    for s in pilas() {
        let mut models: Vec<EnPila> = Vec::new();
        for tier in 0..s.height {
            let tier = f64::from(tier);
            let open = s.open && tier == 0.0;
            let near: Vec<&str> = placed
                .iter()
                .filter(|p| {
                    js::abs(p.x - s.x) < 5.0
                        && js::abs(p.z - s.z) < 7.0
                        && js::abs(p.tier - tier) < 2.0
                })
                .map(|p| p.brand)
                .collect();
            let used = |b: &str| placed.iter().filter(|p| p.brand == b).count() as i64;
            let all: &[&'static str] = if open { &OPEN_BRANDS } else { &BRANDS };
            let free: Vec<&'static str> =
                all.iter().copied().filter(|b| !near.contains(b)).collect();
            let below = models
                .last()
                .map_or("", |m| m.model.split('_').nth(1).unwrap_or(""));
            let mut list: Vec<&'static str> = if free.is_empty() {
                all.iter().copied().filter(|&b| b != below).collect()
            } else {
                free
            };
            let n = placed.len() as i64;
            let turn = |b: &str| (BRANDS.iter().position(|&x| x == b).unwrap() as i64 * 4 + n) % 9;
            // `sort` estable con `used(a) - used(b) || turn(a) - turn(b)`, como Array.prototype.sort
            list.sort_by(|a, b| used(a).cmp(&used(b)).then(turn(a).cmp(&turn(b))));
            let brand = list[0];
            placed.push(Puesto {
                brand,
                x: s.x,
                z: s.z,
                tier,
            });
            models.push(EnPila {
                model: format!("cont_{brand}{}", if open { "_abierto" } else { "" }),
                yaw: s.yaw,
                open,
            });
        }
        stacks.push(Pila {
            x: s.x,
            z: s.z,
            models,
        });
    }
    stacks
}

/// Un contenedor puesto (`Container`).
#[derive(Clone, Debug, PartialEq)]
pub struct Contenedor {
    pub id: f64,
    pub model: String,
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
    pub open: bool,
    pub stack: f64,
    pub tier: f64,
    pub y: f64,
    pub hp: f64,
    pub destroyed: bool,
    /// Cada caja de choque: su índice en el índice de colisiones y su alto respecto a la base.
    pub parts: Vec<(usize, f64, f64)>,
    /// `foot`: huella del cuerpo `[minX, maxX, minZ, maxZ]`.
    pub foot: [f64; 4],
}

impl Contenedor {
    pub fn valor(&self, col: &IndiceColisiones) -> Valor {
        let parts = self
            .parts
            .iter()
            .map(|&(id, y0, y1)| {
                Valor::objeto([
                    ("col", col.valor_colisionador(id)),
                    ("y0", Valor::Num(y0)),
                    ("y1", Valor::Num(y1)),
                ])
            })
            .collect();
        let [min_x, max_x, min_z, max_z] = self.foot;
        Valor::objeto([
            ("id", Valor::Num(self.id)),
            ("model", Valor::Texto(self.model.clone())),
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("yaw", Valor::Num(self.yaw)),
            ("open", Valor::Bool(self.open)),
            ("stack", Valor::Num(self.stack)),
            ("tier", Valor::Num(self.tier)),
            ("y", Valor::Num(self.y)),
            ("hp", Valor::Num(self.hp)),
            ("destroyed", Valor::Bool(self.destroyed)),
            ("parts", Valor::Arreglo(parts)),
            (
                "foot",
                Valor::objeto([
                    ("minX", Valor::Num(min_x)),
                    ("maxX", Valor::Num(max_x)),
                    ("minZ", Valor::Num(min_z)),
                    ("maxZ", Valor::Num(max_z)),
                ]),
            ),
        ])
    }
}

fn modelo(nombre: &str) -> &'static ModeloContenedor {
    CARGUERO_MODELOS
        .iter()
        .find(|m| m.nombre == nombre)
        .unwrap_or_else(|| panic!("Carguero: falta el modelo {nombre} (npm run contenedores)"))
}

/// `createContainers(idx, stacks, models, baseY)`: los contenedores de las pilas y sus cajas de choque (`hoja`:
/// `scenario_prop` sin cima transitable; el resto, `scenario_house`), y cada pila en la exclusión.
pub fn crear(
    col: &mut IndiceColisiones,
    exclusion: &mut RejillaExclusion,
    stacks: &[Pila],
    base_y: f64,
) -> Vec<Contenedor> {
    let mut out: Vec<Contenedor> = Vec::new();
    for (stack, s) in stacks.iter().enumerate() {
        for (tier, p) in s.models.iter().enumerate() {
            let m = modelo(&p.model);
            let id = out.len() as f64;
            let y = base_y + tier as f64 * m.dims[1];
            let parts = m
                .cajas
                .iter()
                .map(|&([x0, y0, z0, x1, y1, z1], part)| {
                    let [min_x, max_x, min_z, max_z] = cuarto_de_vuelta(p.yaw, x0, x1, z0, z1);
                    let hoja = part == "hoja";
                    let meta = col.nuevo_meta(Meta::Objeto(Valor::objeto([
                        ("model", Valor::Texto(p.model.clone())),
                        ("container", Valor::Num(id)),
                        ("part", Valor::Texto(part.to_string())),
                    ])));
                    let c = col.agregar_caja(
                        s.x + min_x,
                        s.x + max_x,
                        y + y0,
                        y + y1,
                        s.z + min_z,
                        s.z + max_z,
                        !hoja,
                        if hoja {
                            "scenario_prop"
                        } else {
                            "scenario_house"
                        },
                        Some(meta),
                        false,
                    );
                    (c, y0, y1)
                })
                .collect();
            let [min_x, max_x, min_z, max_z] = cuarto_de_vuelta(
                p.yaw,
                -m.dims[0] / 2.0,
                m.dims[0] / 2.0,
                -m.dims[2] / 2.0,
                m.dims[2] / 2.0,
            );
            out.push(Contenedor {
                id,
                model: p.model.clone(),
                x: s.x,
                z: s.z,
                yaw: p.yaw,
                open: p.open,
                stack: stack as f64,
                tier: tier as f64,
                y,
                hp: CONTAINER_HP,
                destroyed: false,
                parts,
                foot: [s.x + min_x, s.x + max_x, s.z + min_z, s.z + max_z],
            });
        }
        let d = modelo(&s.models[0].model).dims;
        exclusion.registrar(s.x, s.z, js::max(d[0], d[2]) * 0.5);
    }
    out
}

impl Contenedor {
    /// `heightOf(c)`: alto de un piso.
    pub fn alto(&self) -> f64 {
        self.parts.iter().fold(0.0, |a, &(_, _, y1)| js::max(a, y1))
    }

    /// `distanceToContainer(c, x, y, z)`
    pub fn distancia(&self, x: f64, y: f64, z: f64) -> f64 {
        let [min_x, max_x, min_z, max_z] = self.foot;
        let dx = js::max(js::max(min_x - x, 0.0), x - max_x);
        let dy = js::max(js::max(self.y - y, 0.0), y - (self.y + self.alto()));
        let dz = js::max(js::max(min_z - z, 0.0), z - max_z);
        js::hypot(&[dx, dy, dz])
    }

    /// `inFoot(f, p, margin)`
    pub fn pisa(&self, x: f64, z: f64, margen: f64) -> bool {
        let [min_x, max_x, min_z, max_z] = self.foot;
        x > min_x - margen && x < max_x + margen && z > min_z - margen && z < max_z + margen
    }

    /// `place(map, c, y, destroyed)`, sin el mundo de rayos: quien llama mueve ahí las mismas cajas (`parts`).
    fn poner(&mut self, col: &mut IndiceColisiones, y: f64, destruido: bool) {
        self.y = y;
        self.destroyed = destruido;
        for &(id, y0, y1) in &self.parts {
            let caja = col.colisionador_mut(id);
            caja.enabled = !destruido;
            if let Forma::Caja { min_y, max_y, .. } = &mut caja.forma {
                *min_y = y + y0;
                *max_y = y + y1;
            }
        }
    }
}

/// `resetContainers(map)`, sin el mundo de rayos: todos enteros y en su sitio. Devuelve los que hubo que mover.
pub fn reponer(lista: &mut [Contenedor], col: &mut IndiceColisiones, base_y: f64) -> Vec<usize> {
    let mut movidos = Vec::new();
    for (i, c) in lista.iter_mut().enumerate() {
        c.hp = CONTAINER_HP;
        let sitio = base_y + c.tier * c.alto();
        if !c.destroyed && js::abs(c.y - sitio) < 0.01 {
            continue;
        }
        c.poner(col, sitio, false);
        movidos.push(i);
    }
    movidos
}

/// Un contenedor que bajó (`fallen`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Caido {
    /// Su índice en la lista.
    pub cual: usize,
    pub desde_y: f64,
    pub hasta_y: f64,
}

/// `destroyContainers(map, ids)`: quita esos contenedores y baja los que tenían encima. Devuelve los índices de los
/// destruidos y los que cayeron.
pub fn destruir(
    lista: &mut [Contenedor],
    col: &mut IndiceColisiones,
    base_y: f64,
    ids: &[usize],
) -> (Vec<usize>, Vec<Caido>) {
    let mut destruidos = Vec::new();
    let mut pilas: Vec<f64> = Vec::new();
    for &i in ids {
        let Some(c) = lista.get_mut(i).filter(|c| !c.destroyed) else {
            continue;
        };
        c.poner(col, c.y, true);
        destruidos.push(i);
        if !pilas.contains(&c.stack) {
            pilas.push(c.stack);
        }
    }
    let mut caidos = Vec::new();
    for pila in pilas {
        let mut y = base_y;
        for (cual, c) in lista.iter_mut().enumerate() {
            if c.stack != pila || c.destroyed {
                continue; // (la lista va de abajo hacia arriba dentro de cada pila)
            }
            if js::abs(c.y - y) > 0.01 {
                caidos.push(Caido {
                    cual,
                    desde_y: c.y,
                    hasta_y: y,
                });
                c.poner(col, y, false);
            }
            y += c.alto();
        }
    }
    (destruidos, caidos)
}
