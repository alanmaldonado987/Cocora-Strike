//! `placeDestructibleHouses` (`shared/map/destructibleHouses.js`): casas destructibles junto a sus POIs, partidas en
//! fragmentos con su colisión, con sus puertas, vidrios y contraventanas y el botín de adentro.

use super::{salento, Estructuras};
use crate::ayudantes::{
    colocar_proxy, cuartos, girar_cuartos, rango_alturas_huella, restar_caja, Lcg,
};
use crate::contexto::Contexto;
use crate::datos::{self, Casa3d, ModeloProxy};
use crate::espacial::{Forma, Meta};
use crate::huella::Valor;
use crate::valle_datos::WATER_LEVEL;
use cocora_math::js;
use std::f64::consts::PI;

/// Vida de un fragmento (`DH_CELL_HP`) y de una contraventana (`SHUTTER_HP`).
const DH_CELL_HP: f64 = 100.0;
const SHUTTER_HP: f64 = 40.0;
/// Distancia (m) de las contraventanas por fuera del vidrio.
const SHUTTER_OFFSET: f64 = 0.2;
/// POIs de las casas (`HOUSE_POIS`), repartidos en rueda con los tipos.
const HOUSE_POIS: [&str; 9] = [
    "salento",
    "salento",
    "fincaOcaso",
    "caserioEste",
    "fincaPalma",
    "bodegaRio",
    "puestoNorte",
    "puestoSur",
    "lumberCamp",
];
/// Tipo preferido de cada punto de botín de una casa (`HOUSE_LOOT`).
const HOUSE_LOOT: [Option<&str>; 3] = [None, None, Some("ammo")];

/// Alto del arbolito de una casa y radio de su tronco.
pub const MINI_TREE_HEIGHT: f64 = 1.68;
const MINI_TREE_TRUNK_RADIUS: f64 = 0.2;
/// `HOUSE_CHESTS`: cofres de más de los edificios grandes.
const HOUSE_CHESTS: [(&str, usize); 6] = [
    ("escuela_pueblo", 6),
    ("centro_medico_pueblo", 4),
    ("bar_pueblo", 3),
    ("casa_pueblo_terraza", 3),
    ("finca_modular_v1", 2),
    ("finca_modular_v2", 2),
];
/// Altura de los rayos de `isEnclosed` y margen de los vidrios y las hojas, más delgados que el paso del rayo.
const ENCLOSED_RAY_UP: f64 = 1.55;
const ENCLOSED_THIN_PAD: f64 = 0.1;

/// Cuadrícula de fragmentos de un tipo de casa (`gridFor`).
#[derive(Clone, Copy, Debug, PartialEq)]
struct Rejilla {
    x0: f64,
    y0: f64,
    z0: f64,
    sx: f64,
    sy: f64,
    sz: f64,
    nx: usize,
    ny: usize,
    nz: usize,
}

impl Rejilla {
    fn de(dims: &[f64]) -> Rejilla {
        let (w, h, d) = (dims[0], dims[1], dims[2]);
        let nx = js::max(2.0, js::round(w / 2.0));
        let ny = js::max(2.0, js::round(h / 2.0));
        let nz = js::max(2.0, js::round(d / 2.0));
        let r = |v: f64| js::to_fixed(v, 4);
        Rejilla {
            x0: r(-w / 2.0 - 0.05),
            y0: 0.0,
            z0: r(-d / 2.0 - 0.05),
            sx: r((w + 0.1) / nx),
            sy: r((h + 0.05) / ny),
            sz: r((d + 0.1) / nz),
            nx: nx as usize,
            ny: ny as usize,
            nz: nz as usize,
        }
    }

    /// `dhCellOf(x, y, z)`: la celda de un punto local, recortada a la cuadrícula.
    fn indice_de(&self, x: f64, y: f64, z: f64) -> usize {
        let i = |v: f64, o: f64, s: f64, n: usize| {
            js::max(0.0, js::min(n as f64 - 1.0, js::floor((v - o) / s))) as usize
        };
        self.indice(
            i(x, self.x0, self.sx, self.nx),
            i(y, self.y0, self.sy, self.ny),
            i(z, self.z0, self.sz, self.nz),
        )
    }

    /// `dhCellIndex`.
    fn indice(&self, ix: usize, iy: usize, iz: usize) -> usize {
        (iy * self.nz + iz) * self.nx + ix
    }

    /// `splitBoxByGrid`: los trozos `(celda, caja)` de una caja local partida por los planos de la cuadrícula.
    fn partir(&self, b: [f64; 6], out: &mut Vec<(usize, [f64; 6])>) {
        let rango = |lo: f64, hi: f64, o: f64, s: f64, n: usize| {
            let a = js::max(0.0, js::floor((lo - o) / s));
            let z = js::min(n as f64 - 1.0, js::floor((hi - o - 1e-6) / s));
            (a as usize, js::max(a, z) as usize)
        };
        let (ax, bx) = rango(b[0], b[1], self.x0, self.sx, self.nx);
        let (ay, by) = rango(b[2], b[3], self.y0, self.sy, self.ny);
        let (az, bz) = rango(b[4], b[5], self.z0, self.sz, self.nz);
        for iy in ay..=by {
            let y0 = if iy == ay {
                b[2]
            } else {
                self.y0 + iy as f64 * self.sy
            };
            let y1 = if iy == by {
                b[3]
            } else {
                self.y0 + (iy + 1) as f64 * self.sy
            };
            for iz in az..=bz {
                let z0 = if iz == az {
                    b[4]
                } else {
                    self.z0 + iz as f64 * self.sz
                };
                let z1 = if iz == bz {
                    b[5]
                } else {
                    self.z0 + (iz + 1) as f64 * self.sz
                };
                for ix in ax..=bx {
                    let x0 = if ix == ax {
                        b[0]
                    } else {
                        self.x0 + ix as f64 * self.sx
                    };
                    let x1 = if ix == bx {
                        b[1]
                    } else {
                        self.x0 + (ix + 1) as f64 * self.sx
                    };
                    if x1 - x0 > 1e-4 && y1 - y0 > 1e-4 && z1 - z0 > 1e-4 {
                        out.push((self.indice(ix, iy, iz), [x0, x1, y0, y1, z0, z1]));
                    }
                }
            }
        }
    }
}

/// `dhBaseTopCollision`: altura (local) hasta donde llega la base de la casa en la colisión. El proxy sube el piso al nivel
/// siguiente de su rejilla vertical.
fn base_colision(floor_y: f64, y_step: f64) -> f64 {
    (js::floor(floor_y / y_step) + 1.0) * y_step
}

/// Un fragmento de una casa (`{ c, hp, destroyed, colliders, min, max }`).
#[derive(Clone, Debug, PartialEq)]
pub struct Fragmento {
    pub c: usize,
    pub hp: f64,
    pub destroyed: bool,
    /// Ids de sus colisionadores.
    pub colliders: Vec<usize>,
    pub min: [f64; 3],
    pub max: [f64; 3],
}

/// Un elemento de `destructibleHouses`.
#[derive(Clone, Debug, PartialEq)]
pub struct Casa {
    pub id: usize,
    pub key: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub rot_y: f64,
    /// Fragmentos en el orden en que se crearon (el `Map` de JS).
    pub cells: Vec<Fragmento>,
    pub door_ids: Vec<String>,
    pub window_ids: Vec<String>,
    /// `tree` y `treeGift`: el arbolito y su regalo.
    pub tree: Option<[f64; 3]>,
    pub tree_gift: Option<[f64; 3]>,
    /// `chests`: sitios de los cofres de más (solo los tipos que los tienen).
    pub chests: Option<Vec<[f64; 3]>>,
    rejilla: Rejilla,
}

impl Fragmento {
    /// `distanceToCell(cell, x, y, z)`: a su caja, no a su centro.
    pub fn distancia(&self, x: f64, y: f64, z: f64) -> f64 {
        let fuera = |e: usize, v: f64| js::max(js::max(self.min[e] - v, 0.0), v - self.max[e]);
        js::hypot(&[fuera(0, x), fuera(1, y), fuera(2, z)])
    }
}

impl Casa {
    /// `findUnsupportedCells(h)`: los fragmentos que ya no llegan, por las caras de otros enteros, a la fila del suelo.
    pub fn sin_apoyo(&self) -> Vec<usize> {
        let g = &self.rejilla;
        let mut entero = vec![false; g.nx * g.ny * g.nz];
        for f in self.cells.iter().filter(|f| !f.destroyed) {
            entero[f.c] = true;
        }
        let mut llega = vec![false; entero.len()];
        // La fila del suelo son las primeras `nx * nz` celdas
        let mut pila: Vec<usize> = (0..g.nx * g.nz).filter(|&c| entero[c]).collect();
        pila.iter().for_each(|&c| llega[c] = true);
        while let Some(c) = pila.pop() {
            let (ix, iz, iy) = (c % g.nx, c / g.nx % g.nz, c / (g.nx * g.nz));
            let vecinas = [
                (ix + 1 < g.nx).then(|| c + 1),
                (ix > 0).then(|| c - 1),
                (iy + 1 < g.ny).then(|| c + g.nx * g.nz),
                (iy > 0).then(|| c - g.nx * g.nz),
                (iz + 1 < g.nz).then(|| c + g.nx),
                (iz > 0).then(|| c - g.nx),
            ];
            for n in vecinas.into_iter().flatten() {
                if entero[n] && !llega[n] {
                    llega[n] = true;
                    pila.push(n);
                }
            }
        }
        let caen = self.cells.iter().filter(|f| !f.destroyed && !llega[f.c]);
        caen.map(|f| f.c).collect()
    }

    /// `markCellsDestroyed(h, cells)`: devuelve los colisionadores que hay que apagar.
    pub fn romper(&mut self, celdas: &[usize]) -> Vec<usize> {
        let mut apagar = Vec::new();
        for &c in celdas {
            let f = { self.cells.iter_mut() }.find(|f| f.c == c && !f.destroyed);
            if let Some(f) = f {
                f.destroyed = true;
                f.hp = 0.0;
                apagar.extend_from_slice(&f.colliders);
            }
        }
        apagar
    }

    /// `dhLocalToWorld`.
    fn a_mundo(&self, x: f64, y: f64, z: f64) -> (f64, f64, f64) {
        let (wx, wz) = girar_cuartos(cuartos(self.rot_y), x, z);
        (self.x + wx, self.y + y, self.z + wz)
    }

    /// `boxToWorld`.
    fn caja_a_mundo(&self, b: &[f64; 6]) -> [f64; 6] {
        let a = self.a_mundo(b[0], b[2], b[4]);
        let c = self.a_mundo(b[1], b[3], b[5]);
        [
            js::min(a.0, c.0),
            js::max(a.0, c.0),
            a.1,
            c.1,
            js::min(a.2, c.2),
            js::max(a.2, c.2),
        ]
    }
}

/// Contraventana: lo que una puerta de `ctx.doors` tiene de más.
#[derive(Clone, Debug, PartialEq)]
pub struct Contraventana {
    pub hinge_max: bool,
    pub window: String,
}

/// Un elemento de `ctx.doors` (puertas de las casas y contraventanas).
#[derive(Clone, Debug, PartialEq)]
pub struct Puerta {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub axis: &'static str,
    pub width: f64,
    pub height: f64,
    pub depth: f64,
    pub outward_sign: f64,
    pub swing_sign: f64,
    pub style: &'static str,
    pub house: usize,
    pub hp: f64,
    pub collider: usize,
    pub shutter: Option<Contraventana>,
}

/// Un elemento de `ctx.windows`.
#[derive(Clone, Debug, PartialEq)]
pub struct Ventana {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub axis: &'static str,
    pub width: f64,
    pub height: f64,
    pub house: usize,
    pub collider: usize,
}

/// `Math.sign(v) || 1`.
fn signo(v: f64) -> f64 {
    if v > 0.0 {
        1.0
    } else if v < 0.0 {
        -1.0
    } else {
        1.0
    }
}

/// `mergeDoorLeaves`: junta las hojas vecinas de un mismo vano (puertas dobles).
fn juntar_hojas(lista: &[Vec<f64>]) -> Vec<[f64; 6]> {
    let mut out: Vec<[f64; 6]> = Vec::new();
    for d in lista {
        let pos = out.iter().position(|o| {
            js::abs(o[1] - d[1]) < 0.05
                && js::abs(o[4] - d[4]) < 0.05
                && ((js::abs(o[2] - d[2]) < 0.06
                    && js::abs(o[5] - d[5]) < 0.06
                    && js::min(js::abs(o[3] - d[0]), js::abs(d[3] - o[0])) < 0.05)
                    || (js::abs(o[0] - d[0]) < 0.06
                        && js::abs(o[3] - d[3]) < 0.06
                        && js::min(js::abs(o[5] - d[2]), js::abs(d[5] - o[2])) < 0.05))
        });
        match pos {
            Some(i) => {
                let m = &mut out[i];
                for k in 0..3 {
                    m[k] = js::min(m[k], d[k]);
                }
                for k in 3..6 {
                    m[k] = js::max(m[k], d[k]);
                }
            }
            None => out.push([d[0], d[1], d[2], d[3], d[4], d[5]]),
        }
    }
    out
}

/// `doorwayCarve`: hueco en la colisión del vano de una puerta.
fn hueco_puerta(d: &[f64; 6]) -> [f64; 6] {
    let [x0, y0, z0, x1, y1, z1] = *d;
    let (cx, cz) = ((x0 + x1) / 2.0, (z0 + z1) / 2.0);
    if x1 - x0 >= z1 - z0 {
        [
            x0 - 0.05,
            x1 + 0.05,
            y0 + 0.02,
            y1 + 0.15,
            cz - 0.5,
            cz + 0.5,
        ]
    } else {
        [
            cx - 0.5,
            cx + 0.5,
            y0 + 0.02,
            y1 + 0.15,
            z0 - 0.05,
            z1 + 0.05,
        ]
    }
}

/// `windowCarve`: hueco en la colisión del vano de una ventana.
fn hueco_ventana(w: &[f64]) -> [f64; 6] {
    let (x0, y0, z0, x1, y1, z1) = (w[0], w[1], w[2], w[3], w[4], w[5]);
    let (cx, cz) = ((x0 + x1) / 2.0, (z0 + z1) / 2.0);
    if x1 - x0 >= z1 - z0 {
        [x0 - 0.04, x1 + 0.04, y0, y1, cz - 0.45, cz + 0.45]
    } else {
        [cx - 0.45, cx + 0.45, y0, y1, z0 - 0.04, z1 + 0.04]
    }
}

/// Eje de mundo del plano de un vano y hacia dónde queda afuera.
fn eje_y_afuera(h: &Casa, q: u8, spans_x: bool, cx: f64, cz: f64) -> (&'static str, f64) {
    let axis = if spans_x == q.is_multiple_of(2) {
        "z"
    } else {
        "x"
    };
    let n = if spans_x {
        h.a_mundo(0.0, 0.0, signo(cz))
    } else {
        h.a_mundo(signo(cx), 0.0, 0.0)
    };
    let out = if axis == "z" {
        signo(n.2 - h.z)
    } else {
        signo(n.0 - h.x)
    };
    (axis, out)
}

pub(super) fn colocar(ctx: &mut Contexto, e: &mut Estructuras) {
    let d = datos::estructuras();
    let mut rng = Lcg::nuevo(js::to_uint32(ctx.seed * 2246822519.0 + 97.0));
    // Por el valle solo van las fincas: los edificios de pueblo solo salen en la calle de Salento
    let mut tipos: Vec<&(String, Casa3d)> = d
        .casas
        .iter()
        .filter(|(k, _)| !salento::TOWN_BUILDINGS.contains(&k.as_str()))
        .collect();
    tipos.sort_unstable_by(|a, b| a.0.cmp(&b.0));
    let total = if tipos.is_empty() {
        0
    } else {
        HOUSE_POIS.len().max(tipos.len())
    };
    for i in 0..total {
        let (type_key, tipo) = (&tipos[i % tipos.len()].0, &tipos[i % tipos.len()].1);
        let (Some(poi), Some(proxy)) = (
            ctx.poi(HOUSE_POIS[i % HOUSE_POIS.len()]),
            d.modelo(type_key),
        ) else {
            continue;
        };
        // Las casas de Salento forman el pueblo (más abajo): se gastan sus dos sorteos para que las demás queden
        // donde estaban
        if HOUSE_POIS[i % HOUSE_POIS.len()] == "salento" && ctx.salento_town.is_some() {
            rng.siguiente();
            rng.siguiente();
            continue;
        }
        let half_w = tipo.dims[0] * 0.5;
        let half_d = tipo.dims[2] * 0.5;
        let quarter = js::floor(rng.siguiente() * 4.0);
        let rot_y = quarter * (PI / 2.0);
        let par = quarter % 2.0 == 0.0;
        let half_x = if par { half_w } else { half_d };
        let half_z = if par { half_d } else { half_w };
        let reach = js::hypot(&[half_x, half_z]) + 1.5;
        let start_ang = rng.siguiente() * PI * 2.0;
        let mut spot = None;
        let mut ring = 0.0;
        while ring < 6.0 && spot.is_none() {
            let r = poi.radius * 0.35 + reach + ring * 6.0;
            let mut k = 0.0;
            while k < 16.0 && spot.is_none() {
                let a = start_ang + (k / 16.0) * PI * 2.0;
                k += 1.0;
                let x = poi.x + js::cos(a) * r;
                let z = poi.z + js::sin(a) * r;
                if !ctx.exclusion.puede_colocar(x, z, reach) {
                    continue;
                }
                let (lo, hi) = rango_alturas_huella(&ctx.terreno, x, z, half_x, half_z);
                if hi - lo > 3.0 || lo < WATER_LEVEL + 1.2 {
                    continue;
                }
                spot = Some((x, z, (lo + hi) * 0.5));
            }
            ring += 1.0;
        }
        let Some((sx, sz, sy)) = spot else { continue };
        levantar(ctx, e, type_key, tipo, proxy, (sx, sy, sz), rot_y, false);
    }
    // Pueblo de Salento: dos filas de casas a los lados de la calle, sobre el terreno ya nivelado, empedrado y
    // reservado
    let Some(pueblo) = ctx.salento_town.clone() else {
        return;
    };
    let Some(plaza) = ctx.poi("salento") else {
        return;
    };
    for lot in salento::lotes(plaza.x, plaza.z) {
        let (Some((_, tipo)), Some(proxy)) =
            (d.casas.iter().find(|(k, _)| k == lot.key), d.modelo(lot.key))
        else {
            continue;
        };
        levantar(
            ctx,
            e,
            lot.key,
            tipo,
            proxy,
            (lot.x, pueblo.y, lot.z),
            lot.rot_y,
            true,
        );
    }
    // Andén de las fincas de la calle, después de levantar las casas porque llega hasta donde empieza cada una
    let street_y = pueblo.y;
    let andenes = salento::andenes(plaza.x, plaza.z, |x, z| {
        let mut top = 0.0;
        for id in ctx.colisiones.cerca(x, z, 0.3, 0.3) {
            let c = ctx.colisiones.colisionador(id);
            if !c.enabled || c.tag == "town_sidewalk" {
                continue;
            }
            // (en JS un cilindro no tiene minX: las comparaciones con undefined son falsas y no se descarta)
            let fuera = matches!(c.forma, Forma::Caja { .. }) && {
                let [x0, x1, z0, z1] = c.xz();
                x < x0 || x > x1 || z < z0 || z > z1
            };
            if fuera || c.min_y() > street_y + 1.0 || c.max_y() <= street_y {
                continue;
            }
            top = js::max(top, c.max_y() - street_y);
        }
        top
    });
    for s in &andenes {
        for p in &s.parts {
            let far = s.curb_z + s.dir * p.depth;
            ctx.caja(
                p.x0,
                p.x1,
                street_y - 0.6,
                street_y + salento::SIDEWALK_HEIGHT,
                js::min(s.curb_z, far),
                js::max(s.curb_z, far),
                true,
                "town_sidewalk",
                None,
                false,
            );
        }
    }
    if let Some(p) = ctx.salento_town.as_mut() {
        p.sidewalks = Some(andenes);
    }
}

/// `raise(typeKey, spot, rotY, reserved)`: levanta una casa con su colisión, puertas, ventanas, botín, arbolito y
/// cofres. `reservado`: un lote del pueblo, con el terreno ya nivelado y reservado.
#[allow(clippy::too_many_arguments)]
fn levantar(
    ctx: &mut Contexto,
    e: &mut Estructuras,
    type_key: &str,
    tipo: &Casa3d,
    proxy: &ModeloProxy,
    spot: (f64, f64, f64),
    rot_y: f64,
    reservado: bool,
) {
        let d = datos::estructuras();
        let (sx, sy, sz) = spot;
        let rejilla = Rejilla::de(&tipo.dims);
        let par = cuartos(rot_y).is_multiple_of(2);
        let half_x = (if par { tipo.dims[0] } else { tipo.dims[2] }) * 0.5;
        let half_z = (if par { tipo.dims[2] } else { tipo.dims[0] }) * 0.5;
        let reach = js::hypot(&[half_x, half_z]) + 1.5;
        if !reservado {
            ctx.nivelar(sx, sz, half_x + 1.5, half_z + 1.5, sy, 4.0, false, None);
            ctx.excluir(sx, sz, reach);
        }

        let mut h = Casa {
            id: e.destructible_houses.len(),
            key: type_key.to_string(),
            x: js::to_fixed(sx, 3),
            y: js::to_fixed(sy, 3),
            z: js::to_fixed(sz, 3),
            rot_y,
            cells: Vec::new(),
            door_ids: Vec::new(),
            window_ids: Vec::new(),
            tree: None,
            tree_gift: None,
            chests: None,
            rejilla,
        };

        // Cajas del proxy en metros locales, sin los vanos y partidas por fragmento
        let hojas = juntar_hojas(&tipo.doors);
        let huecos: Vec<[f64; 6]> = hojas
            .iter()
            .map(hueco_puerta)
            .chain(tipo.windows.iter().map(|w| hueco_ventana(w)))
            .collect();
        let mut locales = Vec::new();
        colocar_proxy(d.cell, d.y_step, &proxy.boxes, 0.0, 0.0, 0.0, 0.0, |b| {
            let mut trozos = vec![b];
            for c in &huecos {
                let mut sig = Vec::new();
                for t in trozos {
                    restar_caja(t, c, &mut sig);
                }
                trozos = sig;
            }
            for t in trozos {
                rejilla.partir(t, &mut locales);
            }
        });
        let mut metas: Vec<(usize, usize)> = Vec::new();
        // Lo que queda por debajo del piso es la base: su colisión no pertenece al fragmento y nunca se apaga
        let top = h.y + base_colision(tipo.piso(), d.y_step);
        let meta_base = ctx
            .colisiones
            .nuevo_meta(Meta::CasaBase { house: h.id as f64 });
        for (c, sub) in locales {
            let w = h.caja_a_mundo(&sub);
            let pos = match h.cells.iter().position(|f| f.c == c) {
                Some(p) => p,
                None => {
                    h.cells.push(Fragmento {
                        c,
                        hp: DH_CELL_HP,
                        destroyed: false,
                        colliders: Vec::new(),
                        min: [f64::INFINITY; 3],
                        max: [f64::NEG_INFINITY; 3],
                    });
                    let m = ctx.colisiones.nuevo_meta(Meta::Casa {
                        house: h.id as f64,
                        cell: c as f64,
                    });
                    metas.push((c, m));
                    h.cells.len() - 1
                }
            };
            let meta = metas.iter().find(|(k, _)| *k == c).map(|&(_, m)| m);
            let mut trozo = |y0: f64, y1: f64, meta: Option<usize>| {
                let walk = y1 - y0 <= 0.6;
                ctx.caja(
                    w[0],
                    w[1],
                    y0,
                    y1,
                    w[4],
                    w[5],
                    walk,
                    "house_chunk",
                    meta,
                    true,
                )
            };
            if w[2] < top - 1e-4 {
                trozo(w[2], js::min(w[3], top), Some(meta_base));
            }
            let id = (w[3] > top + 1e-4).then(|| trozo(js::max(w[2], top), w[3], meta));
            let f = &mut h.cells[pos];
            f.colliders.extend(id);
            f.min[0] = js::min(f.min[0], w[0]);
            f.max[0] = js::max(f.max[0], w[1]);
            f.min[1] = js::min(f.min[1], w[2]);
            f.max[1] = js::max(f.max[1], w[3]);
            f.min[2] = js::min(f.min[2], w[4]);
            f.max[2] = js::max(f.max[2], w[5]);
        }

        let q = cuartos(rot_y);
        // Puertas del juego en los vanos de las hojas quitadas del modelo
        for dd in &hojas {
            let [x0, y0, z0, x1, y1, z1] = *dd;
            let spans_x = x1 - x0 >= z1 - z0;
            let (cx, cz) = ((x0 + x1) * 0.5, (z0 + z1) * 0.5);
            let p = h.a_mundo(cx, y0, cz);
            let (axis, out) = eje_y_afuera(&h, q, spans_x, cx, cz);
            let width = js::max(x1 - x0, z1 - z0);
            let height = y1 - y0;
            let span = width * 0.5 - 0.02;
            let thin = 0.08;
            let b = if axis == "z" {
                [
                    p.0 - span,
                    p.0 + span,
                    p.1,
                    p.1 + height,
                    p.2 - thin,
                    p.2 + thin,
                ]
            } else {
                [
                    p.0 - thin,
                    p.0 + thin,
                    p.1,
                    p.1 + height,
                    p.2 - span,
                    p.2 + span,
                ]
            };
            let door_id = format!("door_{}", e.doors.len() + 1);
            let m = ctx.colisiones.nuevo_meta(Meta::Puerta {
                door_id: door_id.clone(),
            });
            let col = ctx.caja(
                b[0],
                b[1],
                b[2],
                b[3],
                b[4],
                b[5],
                false,
                "door",
                Some(m),
                false,
            );
            e.doors.push(Puerta {
                id: door_id.clone(),
                x: js::to_fixed(p.0, 3),
                y: js::to_fixed(p.1, 3),
                z: js::to_fixed(p.2, 3),
                axis,
                width: js::to_fixed(width, 3),
                height: js::to_fixed(height, 3),
                depth: 0.13,
                outward_sign: out,
                swing_sign: -out,
                style: "door_wood_panel",
                house: h.id,
                hp: 90.0,
                collider: col,
                shutter: None,
            });
            h.door_ids.push(door_id);
        }
        // Ventanas: vidrio y, si tenía contraventanas, una o dos hojas por fuera
        for w in &tipo.windows {
            let (x0, y0, z0, x1, y1, z1) = (w[0], w[1], w[2], w[3], w[4], w[5]);
            let contraventanas = w.get(6).is_some_and(|&s| s != 0.0 && !s.is_nan());
            let spans_x = x1 - x0 >= z1 - z0;
            let (cx, cz) = ((x0 + x1) * 0.5, (z0 + z1) * 0.5);
            let width = js::max(x1 - x0, z1 - z0);
            let height = y1 - y0;
            let (axis, out) = eje_y_afuera(&h, q, spans_x, cx, cz);
            let p = h.a_mundo(cx, y0, cz);
            let caja = |px: f64, pz: f64, span: f64, thin: f64| {
                if axis == "z" {
                    [
                        px - span,
                        px + span,
                        p.1,
                        p.1 + height,
                        pz - thin,
                        pz + thin,
                    ]
                } else {
                    [
                        px - thin,
                        px + thin,
                        p.1,
                        p.1 + height,
                        pz - span,
                        pz + span,
                    ]
                }
            };
            // Vano abierto (sin vidrio ni hojas: -1 contraventanas): solo el alféizar saltable
            let vano = w.get(6).is_some_and(|&s| s < 0.0);
            let celda_alfeizar = rejilla.indice_de(cx, y0 - 0.06, cz);
            if vano {
                if let Some(pos) = h.cells.iter().position(|f| f.c == celda_alfeizar) {
                    let sb = caja(p.0, p.2, width * 0.5 - 0.05, 0.18);
                    let m = ctx.colisiones.nuevo_meta(Meta::Alfeizar {
                        window_id: None,
                        house: h.id as f64,
                    });
                    let col = ctx.caja(
                        sb[0],
                        sb[1],
                        p.1 - 0.12,
                        p.1,
                        sb[4],
                        sb[5],
                        false,
                        "sill",
                        Some(m),
                        true,
                    );
                    h.cells[pos].colliders.push(col);
                }
                continue;
            }
            let win_id = format!("win_{}", e.windows.len() + 1);
            let gb = caja(p.0, p.2, width * 0.5, 0.04);
            let m = ctx.colisiones.nuevo_meta(Meta::Ventana {
                window_id: win_id.clone(),
            });
            let col = ctx.caja(
                gb[0],
                gb[1],
                gb[2],
                gb[3],
                gb[4],
                gb[5],
                false,
                "window",
                Some(m),
                false,
            );
            e.windows.push(Ventana {
                id: win_id.clone(),
                x: js::to_fixed(p.0, 3),
                y: js::to_fixed(p.1, 3),
                z: js::to_fixed(p.2, 3),
                axis,
                width: js::to_fixed(width, 3),
                height: js::to_fixed(height, 3),
                house: h.id,
                collider: col,
            });
            h.window_ids.push(win_id.clone());
            // Alféizar saltable: pertenece al fragmento de la casa donde está
            if let Some(pos) = h.cells.iter().position(|f| f.c == celda_alfeizar) {
                let sb = caja(p.0, p.2, width * 0.5 - 0.05, 0.18);
                let m = ctx.colisiones.nuevo_meta(Meta::Alfeizar {
                    window_id: Some(win_id.clone()),
                    house: h.id as f64,
                });
                let col = ctx.caja(
                    sb[0],
                    sb[1],
                    p.1 - 0.12,
                    p.1,
                    sb[4],
                    sb[5],
                    false,
                    "sill",
                    Some(m),
                    true,
                );
                h.cells[pos].colliders.push(col);
            }
            if !contraventanas {
                continue;
            }
            let off = SHUTTER_OFFSET * out;
            let sx = if axis == "x" { p.0 + off } else { p.0 };
            let sz = if axis == "z" { p.2 + off } else { p.2 };
            let leaves: usize = if width >= 0.8 { 2 } else { 1 };
            let leaf_w = width / leaves as f64;
            for k in 0..leaves {
                let along = -width * 0.5 + leaf_w * (k as f64 + 0.5);
                let lx = if axis == "z" { sx + along } else { sx };
                let lz = if axis == "x" { sz + along } else { sz };
                let hinge_max = leaves == 2 && k == 1;
                let lb = caja(lx, lz, leaf_w * 0.5 - 0.01, 0.04);
                let door_id = format!("door_{}", e.doors.len() + 1);
                let m = ctx.colisiones.nuevo_meta(Meta::Puerta {
                    door_id: door_id.clone(),
                });
                let col = ctx.caja(
                    lb[0],
                    lb[1],
                    lb[2],
                    lb[3],
                    lb[4],
                    lb[5],
                    false,
                    "door",
                    Some(m),
                    false,
                );
                let swing = if axis == "z" {
                    if hinge_max {
                        out
                    } else {
                        -out
                    }
                } else if hinge_max {
                    -out
                } else {
                    out
                };
                e.doors.push(Puerta {
                    id: door_id.clone(),
                    x: js::to_fixed(lx, 3),
                    y: js::to_fixed(p.1, 3),
                    z: js::to_fixed(lz, 3),
                    axis,
                    width: js::to_fixed(leaf_w - 0.02, 3),
                    height: js::to_fixed(height, 3),
                    depth: 0.06,
                    outward_sign: out,
                    swing_sign: swing,
                    style: "house_shutter",
                    house: h.id,
                    hp: SHUTTER_HP,
                    collider: col,
                    shutter: Some(Contraventana {
                        hinge_max,
                        window: win_id.clone(),
                    }),
                });
                h.door_ids.push(door_id);
            }
        }

        // Botín dentro de la casa
        let (spots, cands) = puntos_de_botin(ctx, &h, tipo);
        for (i, p) in spots.iter().enumerate() {
            ctx.agregar_botin(
                p.0,
                p.1 + 0.02,
                p.2,
                HOUSE_LOOT.get(i).copied().flatten(),
                true,
            );
        }
        // Arbolito con su regalo: adentro y lejos de las puertas
        let puertas: Vec<(f64, f64)> = e
            .doors
            .iter()
            .filter(|p| p.house == h.id && p.shutter.is_none())
            .map(|p| (p.x, p.z))
            .collect();
        let r3 = |v: f64| js::to_fixed(v, 3);
        if let Some((at, regalo)) = sitio_del_arbolito(ctx, &h, &cands, &spots, &puertas) {
            let t = [r3(at.0), r3(at.1), r3(at.2)];
            h.tree = Some(t);
            h.tree_gift = Some([r3(regalo.0), r3(regalo.1), r3(regalo.2)]);
            let m = ctx.colisiones.nuevo_meta(Meta::Arbolito { house: h.id as f64 });
            ctx.cilindro(
                t[0],
                t[2],
                MINI_TREE_TRUNK_RADIUS,
                t[1],
                t[1] + MINI_TREE_HEIGHT,
                "house_tree",
                Some(m),
            );
        }
        if let Some(&(_, cuantos)) = HOUSE_CHESTS.iter().find(|(k, _)| *k == type_key) {
            let ocupados: Vec<(f64, f64)> = h.tree.iter().map(|t| (t[0], t[2])).collect();
            let piso = h.y + tipo.piso();
            let cofres = sitios_de_cofres(ctx, &h, &cands, cuantos, &ocupados, &spots, piso);
            h.chests = Some(
                cofres
                    .iter()
                    .map(|c| [r3(c.0), r3(c.1), r3(c.2)])
                    .collect(),
            );
        }
        e.destructible_houses.push(h);
}

/// Un sitio libre de la planta baja.
type Sitio = (f64, f64, f64);

/// `Math.hypot` en planta.
fn plano(a: (f64, f64), b: (f64, f64)) -> f64 {
    js::hypot(&[a.0 - b.0, a.1 - b.1])
}

/// Distancia al más cercano de la lista (0 sin lista).
fn mas_cerca(p: (f64, f64), lista: &[(f64, f64)]) -> f64 {
    if lista.is_empty() {
        0.0
    } else {
        lista
            .iter()
            .fold(f64::INFINITY, |a, &o| js::min(a, plano(p, o)))
    }
}

/// `pickTreeSpot`: el sitio libre más lejano de las puertas, con sitio alrededor y sin pegarse al botín; el regalo, al
/// lado que mira hacia la puerta.
fn sitio_del_arbolito(
    ctx: &mut Contexto,
    h: &Casa,
    cands: &[Sitio],
    spots: &[Sitio],
    puertas: &[(f64, f64)],
) -> Option<(Sitio, Sitio)> {
    let xz = |s: &Sitio| (s.0, s.2);
    let botin: Vec<(f64, f64)> = spots.iter().map(xz).collect();
    let mut ranked: Vec<(usize, Vec<usize>, f64)> = Vec::new();
    for (i, c) in cands.iter().enumerate() {
        let around: Vec<usize> = (0..cands.len())
            .filter(|&j| {
                j != i
                    && plano(xz(&cands[j]), xz(c)) < 0.75
                    && js::abs(cands[j].1 - c.1) < 0.1
            })
            .collect();
        let side: Vec<usize> = around
            .iter()
            .copied()
            .filter(|&j| plano(xz(&cands[j]), xz(c)) < 0.55)
            .collect();
        if side.len() < 2 || around.len() < 4 {
            continue;
        }
        let loot = mas_cerca(xz(c), &botin);
        if loot < 1.2 {
            continue;
        }
        let score = mas_cerca(xz(c), puertas)
            + around.len() as f64 * 0.15
            + if loot >= 2.5 { 1.0 } else { 0.0 };
        ranked.push((i, side, score));
    }
    // Orden estable: a igual puntaje, el primero de la rejilla
    ranked.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
    let mejor = ranked
        .iter()
        .position(|r| encerrado(ctx, h, cands[r.0]))
        .unwrap_or(0);
    let (i, side, _) = ranked.get(mejor)?;
    let mut regalo = side[0];
    for &j in &side[1..] {
        if mas_cerca(xz(&cands[j]), puertas) < mas_cerca(xz(&cands[regalo]), puertas) - 1e-9 {
            regalo = j;
        }
    }
    Some((cands[*i], cands[regalo]))
}

/// `pickChestSpots`: en el piso de adentro, con sitio alrededor, entre cuatro paredes y lo más lejos posible del
/// arbolito y de los cofres ya puestos.
fn sitios_de_cofres(
    ctx: &mut Contexto,
    h: &Casa,
    cands: &[Sitio],
    cuantos: usize,
    ocupados: &[(f64, f64)],
    spots: &[Sitio],
    piso: f64,
) -> Vec<Sitio> {
    let xz = |s: &Sitio| (s.0, s.2);
    let dentro: Vec<Sitio> = cands
        .iter()
        .copied()
        .filter(|c| js::abs(c.1 - piso) < 0.06)
        .collect();
    let libres: Vec<Sitio> = dentro
        .iter()
        .enumerate()
        .filter(|(i, c)| {
            if spots.iter().any(|s| plano(xz(s), xz(c)) < 1.2) {
                return false;
            }
            let around = dentro
                .iter()
                .enumerate()
                .filter(|(j, o)| j != i && plano(xz(o), xz(c)) < 0.75)
                .count();
            around >= 4
        })
        .map(|(_, c)| *c)
        .collect();
    let mut puestos: Vec<(f64, f64)> = ocupados.to_vec();
    let mut out = Vec::new();
    let mut visto: Vec<Option<bool>> = vec![None; libres.len()];
    while out.len() < cuantos {
        let mut ranked: Vec<(usize, f64)> = libres
            .iter()
            .enumerate()
            .map(|(i, c)| {
                let d = if puestos.is_empty() {
                    0.0
                } else {
                    mas_cerca(xz(c), &puestos)
                };
                (i, d)
            })
            .filter(|&(_, d)| puestos.is_empty() || d >= 2.5)
            .collect();
        ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        let mut mejor = None;
        for (i, _) in ranked {
            let ok = match visto[i] {
                Some(v) => v,
                None => {
                    let techado = bajo_techo(ctx, h, libres[i]);
                    let v = techado && encerrado(ctx, h, libres[i]);
                    visto[i] = Some(v);
                    v
                }
            };
            if ok {
                mejor = Some(i);
                break;
            }
        }
        let Some(i) = mejor else { break };
        out.push(libres[i]);
        puestos.push(xz(&libres[i]));
    }
    out
}

/// El `meta.house` de un colisionador, si lo tiene.
fn casa_de(ctx: &Contexto, id: usize) -> Option<f64> {
    match ctx.colisiones.meta(ctx.colisiones.colisionador(id).meta?) {
        Meta::Casa { house, .. }
        | Meta::CasaBase { house }
        | Meta::Alfeizar { house, .. }
        | Meta::Arbolito { house } => Some(*house),
        _ => None,
    }
}

/// Bajo techo de verdad: el alero sobre un patio no cuenta.
fn bajo_techo(ctx: &mut Contexto, h: &Casa, c: Sitio) -> bool {
    let near = ctx.colisiones.cerca(c.0, c.2, 0.5, 0.5);
    near.iter().any(|&id| {
        let k = ctx.colisiones.colisionador(id);
        if !matches!(k.forma, Forma::Caja { .. }) || casa_de(ctx, id) != Some(h.id as f64) {
            return false;
        }
        let [x0, x1, z0, z1] = k.xz();
        x0 <= c.0 && x1 >= c.0 && z0 <= c.2 && z1 >= c.2 && k.min_y() > c.1 + 1.7
    })
}

/// `isEnclosed`: desde el punto, a 1,55 m del piso, las cuatro direcciones con cinco rayos cada una; en un cuarto
/// todas dan con un muro, una puerta o un vidrio a menos de 14 m.
fn encerrado(ctx: &mut Contexto, h: &Casa, c: Sitio) -> bool {
    let y = c.1 + ENCLOSED_RAY_UP;
    let casa = h.id as f64;
    let mut tapa = |x: f64, z: f64| {
        let near = ctx.colisiones.cerca(x, z, 0.5, 0.5);
        near.iter().any(|&id| {
            let k = ctx.colisiones.colisionador(id);
            if !k.enabled {
                return false;
            }
            // El alféizar de un vano abierto (sin windowId) cuenta como pared a cualquier altura
            let vano = k.tag == "sill"
                && k.meta.is_some_and(|m| {
                    matches!(ctx.colisiones.meta(m), Meta::Alfeizar { window_id: None, house } if *house == casa)
                });
            if !vano && (k.min_y() > y || k.max_y() < y) {
                return false;
            }
            let thin = k.tag == "door" || k.tag == "window";
            let own = vano || thin || (k.tag == "house_chunk" && casa_de(ctx, id) == Some(casa));
            let pad = if thin { ENCLOSED_THIN_PAD } else { 0.0 };
            let [x0, x1, z0, z1] = k.xz();
            own && x >= x0 - pad && x <= x1 + pad && z >= z0 - pad && z <= z1 + pad
        })
    };
    for (dx, dz) in [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)] {
        let mut hits = 0;
        for off in [-0.9, -0.45, 0.0, 0.45, 0.9] {
            let mut t = 0.5;
            while t <= 14.0 {
                if tapa(c.0 + dx * t - dz * off, c.2 + dz * t + dx * off) {
                    hits += 1;
                    break;
                }
                t += 0.2;
            }
        }
        if hits < 4 {
            return false;
        }
    }
    true
}

/// `findLootSpots`: hasta tres puntos de la planta baja con piso y techo de la casa, sin nada encima y separados.
fn puntos_de_botin(ctx: &mut Contexto, h: &Casa, tipo: &Casa3d) -> (Vec<Sitio>, Vec<Sitio>) {
    let base = h.y + tipo.piso();
    let (w, d) = (tipo.dims[0], tipo.dims[2]);
    let es_de_la_casa = |ctx: &Contexto, id: usize| casa_de(ctx, id) == Some(h.id as f64);
    let mut cands: Vec<(f64, f64, f64, f64)> = Vec::new();
    let mut lz = -d / 2.0 + 0.8;
    while lz <= d / 2.0 - 0.8 {
        let mut lx = -w / 2.0 + 0.8;
        while lx <= w / 2.0 - 0.8 {
            let p = h.a_mundo(lx, 0.0, lz);
            let near = ctx.colisiones.cerca(p.0, p.2, 1.2, 1.2);
            let mut floor = f64::NEG_INFINITY;
            for &id in &near {
                let c = ctx.colisiones.colisionador(id);
                let (min_y, max_y) = (c.min_y(), c.max_y());
                if !es_de_la_casa(ctx, id)
                    || max_y - min_y > 0.95
                    || max_y > base + 0.5
                    || max_y < base - 0.8
                {
                    continue;
                }
                let [x0, x1, z0, z1] = c.xz();
                if x0 <= p.0 && x1 >= p.0 && z0 <= p.2 && z1 >= p.2 {
                    floor = js::max(floor, max_y);
                }
            }
            if floor.is_finite() {
                let mut blocked = false;
                let mut roofed = false;
                for &id in &near {
                    let c = ctx.colisiones.colisionador(id);
                    if !c.enabled {
                        continue;
                    }
                    let [x0, x1, z0, z1] = c.xz();
                    if x1 < p.0 - 0.4 || x0 > p.0 + 0.4 || z1 < p.2 - 0.4 || z0 > p.2 + 0.4 {
                        continue;
                    }
                    let (min_y, max_y) = (c.min_y(), c.max_y());
                    if max_y > floor + 0.05 && min_y < floor + 1.8 {
                        blocked = true;
                    } else if es_de_la_casa(ctx, id) && min_y >= floor + 1.8 && min_y < floor + 6.0
                    {
                        roofed = true;
                    }
                }
                if !blocked && roofed {
                    cands.push((p.0, floor, p.2, js::hypot(&[lx, lz])));
                }
            }
            lx += 0.5;
        }
        lz += 0.5;
    }
    cands.sort_by(|a, b| a.3.total_cmp(&b.3));
    let mut out: Vec<(f64, f64, f64)> =
        cands.first().map(|c| (c.0, c.1, c.2)).into_iter().collect();
    let mut min_sep = js::min(2.0, js::max(w, d) / 4.0);
    while out.len() < HOUSE_LOOT.len() {
        let mut best = None;
        let mut best_d = min_sep;
        for c in &cands {
            let dmin = out.iter().fold(f64::INFINITY, |a, o| {
                js::min(a, js::hypot(&[o.0 - c.0, o.2 - c.2]))
            });
            if dmin > best_d {
                best_d = dmin;
                best = Some((c.0, c.1, c.2));
            }
        }
        match best {
            Some(b) => out.push(b),
            None if min_sep <= 1.0 => break,
            None => min_sep = 1.0,
        }
    }
    (out, cands.iter().map(|c| (c.0, c.1, c.2)).collect())
}

/// La casa como la escribe la huella (`cells` es un `Map`: objeto con la celda en texto).
pub(super) fn valor_casa(ctx: &Contexto, h: &Casa) -> Valor {
    let n = Valor::Num;
    let celdas = h
        .cells
        .iter()
        .map(|f| {
            let v = Valor::objeto([
                ("c", n(f.c as f64)),
                ("hp", n(f.hp)),
                ("destroyed", Valor::Bool(f.destroyed)),
                (
                    "colliders",
                    Valor::Arreglo(
                        f.colliders
                            .iter()
                            .map(|&i| ctx.colisiones.valor_colisionador(i))
                            .collect(),
                    ),
                ),
                ("min", Valor::numeros(&f.min)),
                ("max", Valor::numeros(&f.max)),
            ]);
            (f.c.to_string(), v)
        })
        .collect();
    let textos = |v: &[String]| Valor::Arreglo(v.iter().map(|s| Valor::Texto(s.clone())).collect());
    let mut o = Valor::objeto([
        ("id", n(h.id as f64)),
        ("key", Valor::Texto(h.key.clone())),
        ("x", n(h.x)),
        ("y", n(h.y)),
        ("z", n(h.z)),
        ("rotY", n(h.rot_y)),
        ("cells", Valor::Objeto(celdas)),
        ("doorIds", textos(&h.door_ids)),
        ("windowIds", textos(&h.window_ids)),
    ]);
    if let Some(t) = &h.tree {
        o.poner("tree", punto(t));
    }
    if let Some(t) = &h.tree_gift {
        o.poner("treeGift", punto(t));
    }
    if let Some(c) = &h.chests {
        o.poner("chests", Valor::Arreglo(c.iter().map(punto).collect()));
    }
    o
}

/// `{ x, y, z }`
fn punto(p: &[f64; 3]) -> Valor {
    Valor::objeto([
        ("x", Valor::Num(p[0])),
        ("y", Valor::Num(p[1])),
        ("z", Valor::Num(p[2])),
    ])
}

/// Una puerta de `ctx.doors` como la escribe la huella.
pub(super) fn valor_puerta(ctx: &Contexto, p: &Puerta) -> Valor {
    let n = Valor::Num;
    let mut pares: Vec<(&str, Valor)> = vec![
        ("id", Valor::Texto(p.id.clone())),
        ("x", n(p.x)),
        ("y", n(p.y)),
        ("z", n(p.z)),
        ("axis", Valor::Texto(p.axis.to_string())),
        ("width", n(p.width)),
        ("height", n(p.height)),
        ("depth", n(p.depth)),
        ("outwardSign", n(p.outward_sign)),
        ("swingSign", n(p.swing_sign)),
        ("style", Valor::Texto(p.style.to_string())),
        ("house", n(p.house as f64)),
        ("isBalcony", Valor::Bool(false)),
        ("isOpen", Valor::Bool(false)),
        ("hp", n(p.hp)),
        ("maxHp", n(p.hp)),
        ("destroyed", Valor::Bool(false)),
        ("collider", ctx.colisiones.valor_colisionador(p.collider)),
    ];
    if let Some(s) = &p.shutter {
        pares.push(("hingeMax", Valor::Bool(s.hinge_max)));
        pares.push(("shutter", Valor::Bool(true)));
        pares.push(("window", Valor::Texto(s.window.clone())));
    }
    Valor::Objeto(pares.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

/// Una ventana de `ctx.windows` como la escribe la huella.
pub(super) fn valor_ventana(ctx: &Contexto, v: &Ventana) -> Valor {
    let n = Valor::Num;
    Valor::objeto([
        ("id", Valor::Texto(v.id.clone())),
        ("x", n(v.x)),
        ("y", n(v.y)),
        ("z", n(v.z)),
        ("axis", Valor::Texto(v.axis.to_string())),
        ("width", n(v.width)),
        ("height", n(v.height)),
        ("depth", n(0.04)),
        ("style", Valor::Texto("house_glass".to_string())),
        ("house", n(v.house as f64)),
        ("broken", Valor::Bool(false)),
        ("collider", ctx.colisiones.valor_colisionador(v.collider)),
    ])
}
