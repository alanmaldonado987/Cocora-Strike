//! Piezas del malecón de la Zona Sur (`shared/map/maleconSouthLayout.js`): tramos del paseo, bordillo del césped, cerca
//! y farolas del andén oeste, patas del pórtico del levadizo y del arco de la Aleta, la plaza de la Aleta, y el mobiliario
//! y la vegetación (`southPromenadeFurniture`). Todo en mundo del sector, como JS.

use super::canos::{cano_adentro, centro_cano, media_anchura_cano, Cauce};
use super::ciudad::{bloqueo_ciudad, ciudad, rect};
use super::datos::constantes_sur;
use super::trazado::{
    baranda_rio, cajas_orilla, cano_en, centro_aleta, distancia_aleta, en_poligono, franjas,
    orilla_off, parche_orilla, tramo_corte, MarcoCalle72,
};
use super::zonas::{
    bloqueo_industrial, bloqueo_plaza, bloqueo_plaza_cano, caseta_levadizo, distancia_via, Rect,
};
use crate::huella::{AHuella, Valor};
use crate::malecon::corredor::{a_mundo, perfil_cz};
use crate::malecon::datos::{campo, lista, num, numeros};
use cocora_math::js;
use std::f64::consts::PI;
use std::sync::OnceLock;

/// `SOUTH_CANAL_TREES_END` (no se exporta).
const SOUTH_CANAL_TREES_END: f64 = 410.0;

/// Un punto `{ x, z }`.
#[derive(Debug, Clone, Copy)]
pub struct Punto {
    pub x: f64,
    pub z: f64,
}

/// Un poste cuadrado `{ x, z, half, top }`.
#[derive(Debug, Clone, Copy)]
pub struct Poste {
    pub x: f64,
    pub z: f64,
    pub half: f64,
    pub top: f64,
}

/// Un tramo de la cerca del andén oeste `{ x0, z0, x1, z1, wx, wz, yaw }`.
#[derive(Debug, Clone, Copy)]
pub struct TramoCerca {
    pub x0: f64,
    pub z0: f64,
    pub x1: f64,
    pub z1: f64,
    pub wx: f64,
    pub wz: f64,
    pub yaw: f64,
}

/// Un árbol joven `{ x, z, scale }`.
#[derive(Debug, Clone, Copy)]
pub struct Arbol {
    pub x: f64,
    pub z: f64,
    pub scale: f64,
}

/// Una banca o un pendón `{ x, z, yaw }`.
#[derive(Debug, Clone, Copy)]
pub struct Banca {
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
}

/// Un árbol de lote, bosque o arbusto `{ x, z, scale, kind }` (`kind` como número de JS).
#[derive(Debug, Clone, Copy)]
pub struct ArbolLote {
    pub x: f64,
    pub z: f64,
    pub scale: f64,
    pub kind: f64,
}

impl AHuella for Punto {
    fn valor(&self) -> Valor {
        Valor::objeto([("x", Valor::Num(self.x)), ("z", Valor::Num(self.z))])
    }
}

impl AHuella for Poste {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("half", Valor::Num(self.half)),
            ("top", Valor::Num(self.top)),
        ])
    }
}

impl AHuella for TramoCerca {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x0", Valor::Num(self.x0)),
            ("z0", Valor::Num(self.z0)),
            ("x1", Valor::Num(self.x1)),
            ("z1", Valor::Num(self.z1)),
            ("wx", Valor::Num(self.wx)),
            ("wz", Valor::Num(self.wz)),
            ("yaw", Valor::Num(self.yaw)),
        ])
    }
}

impl AHuella for Arbol {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("scale", Valor::Num(self.scale)),
        ])
    }
}

impl AHuella for Banca {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("yaw", Valor::Num(self.yaw)),
        ])
    }
}

impl AHuella for ArbolLote {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("scale", Valor::Num(self.scale)),
            ("kind", Valor::Num(self.kind)),
        ])
    }
}

/// `lcg(seed)`: generador pequeño de los muebles (no se exporta).
#[derive(Debug, Clone, Copy)]
pub struct Lcg(f64);

impl Lcg {
    pub fn new(seed: f64) -> Lcg {
        Lcg(js::to_uint32(seed) as f64)
    }
    /// `s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296` (el producto cabe exacto en un double).
    pub fn siguiente(&mut self) -> f64 {
        self.0 = js::to_uint32(self.0 * 1664525.0 + 1013904223.0) as f64;
        self.0 / 4294967296.0
    }
}

/// Lo que usan las piezas del paseo, de `SOUTH_INDUSTRIAL`, `SOUTH_PLAZA`, `SOUTH_CANO_PLAZA` y `BASCULE_PORTAL`.
#[derive(Debug)]
struct DatosPaseo {
    gate: [f64; 2],
    decor_rows: Vec<[f64; 3]>,
    cabin: Rect,
    cabin_path: Vec<[f64; 3]>,
    park_benches: Vec<[f64; 3]>,
    park_trees: Vec<[f64; 2]>,
    cano_plaza_trees: Vec<[f64; 4]>,
    /// `BASCULE_PORTAL`: `dcx`, `off` y `top`.
    portal_dcx: [f64; 2],
    portal_off: [f64; 2],
    portal_top: f64,
}

fn filas<const N: usize>(v: &Valor) -> Vec<[f64; N]> {
    lista(v)
        .iter()
        .map(|p| {
            let n = numeros(p);
            std::array::from_fn(|i| n.get(i).copied().unwrap_or(f64::NAN))
        })
        .collect()
}

fn leer() -> DatosPaseo {
    let s = constantes_sur();
    let ind = s.crudo("SOUTH_INDUSTRIAL");
    let pl = s.crudo("SOUTH_PLAZA");
    let gate = campo(ind, "gate");
    let portal = s.crudo("BASCULE_PORTAL");
    let dcx = numeros(campo(portal, "dcx"));
    let off = numeros(campo(portal, "off"));
    DatosPaseo {
        gate: [num(gate, "cx0"), num(gate, "cx1")],
        decor_rows: filas(campo(ind, "decorRows")),
        cabin: rect(campo(pl, "cabin")),
        cabin_path: filas(campo(pl, "cabinPath")),
        park_benches: filas(campo(pl, "parkBenches")),
        park_trees: filas(campo(pl, "parkTrees")),
        cano_plaza_trees: filas(campo(s.crudo("SOUTH_CANO_PLAZA"), "trees")),
        portal_dcx: [dcx[0], dcx[1]],
        portal_off: [off[0], off[1]],
        portal_top: num(portal, "top"),
    }
}

fn datos() -> &'static DatosPaseo {
    static D: OnceLock<DatosPaseo> = OnceLock::new();
    D.get_or_init(leer)
}

fn mundo(perfil: &[[f64; 2]], cx: f64, off: f64) -> (f64, f64) {
    a_mundo(cx, perfil_cz(perfil, cx) + off)
}

/// `southPromenadeSpans(from, to)`: tramos `[cx0, cx1]` del malecón ribereño, sin las bocas de los caños ni la tierra
/// al sur del empalme.
pub fn tramos_paseo(from: f64, to: f64) -> Vec<[f64; 2]> {
    let s = constantes_sur();
    let mut cuts: Vec<[f64; 2]> = (0..s.canos.len()).map(tramo_corte).collect();
    cuts.push([-400.0, s.fin_paseo]);
    cuts.sort_by(|a, b| a[0].partial_cmp(&b[0]).unwrap_or(std::cmp::Ordering::Equal));
    let mut out = Vec::new();
    let mut cur = from;
    for [a, b] in cuts {
        if b <= cur || a >= to {
            continue;
        }
        if a > cur {
            out.push([cur, js::min(a, to)]);
        }
        cur = js::max(cur, b);
    }
    if cur < to {
        out.push([cur, to]);
    }
    out
}

/// `southLawnCurbPoints(profile)`: puntos del bordillo del césped del malecón, cada 0,3 m.
pub fn bordillo(perfil: &[[f64; 2]]) -> Vec<Punto> {
    let s = constantes_sur();
    let h = s.bordillo[0];
    let step = 0.3;
    let mut out = Vec::new();
    let mut en = |cx: f64, off: f64| {
        let (x, z) = mundo(perfil, cx, off);
        out.push(Punto { x, z });
    };
    for [a, b] in tramos_paseo(-280.0, 581.0) {
        let mut cx = a;
        while cx <= b + 1e-6 {
            let g = franjas(cx).green;
            en(cx, g[0]);
            en(cx, g[1]);
            cx += step;
        }
        for cx in [a + h, b - h] {
            let g = franjas(cx).green;
            let mut off = g[1];
            while off <= g[0] + 1e-6 {
                en(cx, off);
                off += step;
            }
        }
    }
    out
}

/// `westEdgeBlocked(profile, cx, margin)`: ¿no va cerca ni farola en el andén oeste en `cx`?
fn borde_oeste_bloqueado(perfil: &[[f64; 2]], cx: f64, margen: f64) -> bool {
    let s = constantes_sur();
    if cx < s.fin_paseo + margen {
        return true;
    }
    let a = &s.brazo72;
    let lo = s.calle72_cx - (a.road_half + a.walk_width + a.corner_radius) + 2.0;
    let hi = s.calle72_cx + (a.road_half + a.walk_width + a.corner_radius) - 2.0;
    if cx > lo - margen && cx < hi + margen {
        return true;
    }
    if cano_en(cx, margen).is_some() {
        return true;
    }
    let g = datos().gate;
    if cx > g[0] - margen && cx < g[1] + margen {
        return true;
    }
    let c = ciudad();
    if js::abs(cx - c.calle69.cx) < c.calle69.half + 3.0 + margen {
        return true;
    }
    let pe = c.park_entrance;
    if cx > pe[0] - margen && cx < pe[1] + margen {
        return true;
    }
    let off = s.bandas.west_walk_outer;
    distancia_aleta(perfil, cx, perfil_cz(perfil, cx) + off) <= s.aleta.walk_outer_r + 1.0 + margen
}

/// `southWestFenceSegments(profile)`: tramos de la cerca del lado ciudad, detrás del andén oeste.
pub fn cerca_oeste(perfil: &[[f64; 2]]) -> Vec<TramoCerca> {
    let span = 3.2;
    let off = constantes_sur().bandas.west_walk_outer;
    let mut out = Vec::new();
    let mut cx = -250.0;
    while cx < 577.0 {
        if !borde_oeste_bloqueado(perfil, cx, 0.0) && !borde_oeste_bloqueado(perfil, cx + span, 0.0)
        {
            let (x0, z0) = mundo(perfil, cx, off);
            let (x1, z1) = mundo(perfil, cx + span, off);
            out.push(TramoCerca {
                x0,
                z0,
                x1,
                z1,
                wx: (x0 + x1) * 0.5,
                wz: (z0 + z1) * 0.5,
                yaw: js::atan2(x1 - x0, z1 - z0) + PI * 0.5,
            });
        }
        cx += span;
    }
    out
}

/// `southWestLamps(profile)`: postes de alumbrado del andén oeste.
pub fn farolas_oeste(perfil: &[[f64; 2]]) -> Vec<Punto> {
    let mut out = Vec::new();
    let mut cx = -255.0;
    while cx <= 578.0 {
        if !borde_oeste_bloqueado(perfil, cx, 3.0) {
            let (x, z) = mundo(perfil, cx, 9.8);
            out.push(Punto { x, z });
        }
        cx += 30.0;
    }
    out
}

/// `basculePortalLegPosts(profile)`: postes de las 4 patas del pórtico del levadizo.
pub fn patas_portico(perfil: &[[f64; 2]]) -> Vec<Poste> {
    let s = constantes_sur();
    let Some(c) = s.canos.iter().find(|k| k.bascule) else {
        return Vec::new();
    };
    let d = datos();
    let half = 0.4;
    let pasos = |a: f64, b: f64| {
        let n = js::max(1.0, js::ceil((b - a - 2.0 * half) / 0.5));
        (0..=(n as usize))
            .map(|i| a + half + ((b - a - 2.0 * half) * i as f64) / n)
            .collect::<Vec<f64>>()
    };
    let mut posts = Vec::new();
    for end in [-1.0, 1.0] {
        for side in [-1.0, 1.0] {
            for dd in pasos(d.portal_dcx[0], d.portal_dcx[1]) {
                let cx = c.cx + end * dd;
                for o in pasos(d.portal_off[0], d.portal_off[1]) {
                    let (x, z) = mundo(perfil, cx, side * o);
                    posts.push(Poste {
                        x,
                        z,
                        half,
                        top: d.portal_top,
                    });
                }
            }
        }
    }
    posts
}

/// `aletaLegPosts(profile)`: postes que rellenan la huella de las dos patas del arco de la Aleta.
pub fn patas_aleta(perfil: &[[f64; 2]]) -> Vec<Poste> {
    let [acx, acz] = centro_aleta(perfil);
    let d0 = perfil_cz(perfil, acx - 2.0);
    let d1 = perfil_cz(perfil, acx + 2.0);
    let ang = js::atan2(d1 - d0, 4.0);
    let ca = js::cos(ang);
    let sa = js::sin(ang);
    let mut out = Vec::new();
    for (x0, x1, top) in [(-14.5, -8.4, 40.0), (8.2, 12.3, 31.0)] {
        let half = 0.42;
        let nx = js::max(2.0, js::ceil((x1 - x0 - 2.0 * half) / 0.6) + 1.0);
        let na = js::max(2.0, js::ceil((3.2 - 2.0 * half) / 0.6) + 1.0);
        for ix in 0..(nx as usize) {
            let lx_arch = x0 + half + ((x1 - x0 - 2.0 * half) * ix as f64) / (nx - 1.0);
            for ia in 0..(na as usize) {
                let along = -1.6 + half + ((3.2 - 2.0 * half) * ia as f64) / (na - 1.0);
                let lz = -lx_arch;
                let cx = acx + along * ca - lz * sa;
                let cz = acz + along * sa + lz * ca;
                let (x, z) = a_mundo(cx, cz);
                out.push(Poste { x, z, half, top });
            }
        }
    }
    out
}

/// `aletaPlazaProps(profile)`.
#[derive(Debug, Clone)]
pub struct PlazaAleta {
    pub trees: Vec<Arbol>,
    pub benches: Vec<Banca>,
}

/// `aletaPlazaProps(profile)`: anillo de árboles y bancas alrededor del arco de la Aleta.
pub fn plaza_aleta(perfil: &[[f64; 2]]) -> PlazaAleta {
    let [acx, acz] = centro_aleta(perfil);
    let mut trees = Vec::new();
    let mut benches = Vec::new();
    for i in 0..12 {
        let a = (i as f64 / 12.0) * PI * 2.0 + PI / 12.0;
        if js::abs(js::sin(a)) > 0.92 {
            continue;
        }
        let (x, z) = a_mundo(acx + js::cos(a) * 16.4, acz + js::sin(a) * 16.4);
        trees.push(Arbol {
            x,
            z,
            scale: 0.85 + (i % 3) as f64 * 0.08,
        });
    }
    for i in 0..8 {
        let a = (i as f64 / 8.0) * PI * 2.0 + PI / 8.0;
        let (x, z) = a_mundo(acx + js::cos(a) * 13.2, acz + js::sin(a) * 13.2);
        let (cx0, cz0) = a_mundo(acx, acz);
        benches.push(Banca {
            x,
            z,
            yaw: js::atan2(cx0 - x, cz0 - z) + PI * 0.5,
        });
    }
    PlazaAleta { trees, benches }
}

/// `southPromenadeFurniture(profile)`.
#[derive(Debug, Clone)]
pub struct MueblesPaseo {
    pub benches: Vec<Banca>,
    pub trees: Vec<Arbol>,
    pub lot_trees: Vec<ArbolLote>,
    pub lamps: Vec<Punto>,
    pub banners: Vec<Banca>,
}

/// `southPromenadeFurniture(profile)`: bancas, árboles jóvenes, farolas y pendones del malecón, y los árboles de lotes,
/// bosques y orillas.
pub fn muebles_paseo(perfil: &[[f64; 2]]) -> MueblesPaseo {
    let s = constantes_sur();
    let d = datos();
    let mut benches = Vec::new();
    let mut trees = Vec::new();
    let mut lot_trees: Vec<ArbolLote> = Vec::new();
    let mut lamps = Vec::new();
    let mut banners = Vec::new();
    let marco = MarcoCalle72::new(perfil);
    let yaw_en = |cx: f64| {
        let (x0, z0) = a_mundo(cx - 1.0, perfil_cz(perfil, cx - 1.0));
        let (x1, z1) = a_mundo(cx + 1.0, perfil_cz(perfil, cx + 1.0));
        js::atan2(x1 - x0, z1 - z0)
    };
    let bloqueado = |cx: f64, m: f64| {
        cano_en(cx, m).is_some()
            || cx < s.fin_paseo + m
            || js::abs(cx - d.cabin_path[0][0]) < 3.0 + m
    };

    // Franja verde: un árbol joven cada 9 m y una banca cada 18 m
    let mut n = 0.0;
    let mut cx = -274.0;
    while cx <= 578.0 {
        n += 1.0;
        'cuerpo: {
            if bloqueado(cx, 4.0) {
                break 'cuerpo;
            }
            let bands = franjas(cx);
            let green_w = bands.green[0] - bands.green[1];
            if green_w < 2.6 {
                break 'cuerpo;
            }
            let mid = (bands.green[0] + bands.green[1]) * 0.5;
            let lado = if n % 2.0 != 0.0 { 1.0 } else { -1.0 };
            let across = lado * js::min(0.9, green_w * 0.5 - 1.1);
            let along = (((n * 37.0) % 11.0) - 5.0) * 0.28;
            let (tx, tz) = a_mundo(
                cx + along,
                perfil_cz(perfil, cx + along) + mid - 0.4 + across,
            );
            trees.push(Arbol {
                x: tx,
                z: tz,
                scale: 0.8 + ((n * 7.0) % 5.0) * 0.08,
            });
            if n % 2.0 == 0.0 && !bloqueado(cx + 4.5, 4.0) {
                let (x, z) = a_mundo(cx + 4.5, perfil_cz(perfil, cx + 4.5) + bands.green[0] - 0.9);
                benches.push(Banca {
                    x,
                    z,
                    yaw: yaw_en(cx + 4.5),
                });
            }
        }
        cx += 9.0;
    }
    let mut cx = -276.0;
    while cx <= 578.0 {
        'cuerpo: {
            if bloqueado(cx, 2.0) {
                break 'cuerpo;
            }
            let bands = franjas(cx);
            let r_cz = perfil_cz(perfil, cx);
            if distancia_aleta(perfil, cx, r_cz + bands.walk[0] - 0.75)
                <= s.aleta.walk_outer_r + 1.0
            {
                break 'cuerpo;
            }
            let (x, z) = a_mundo(cx, r_cz + bands.walk[0] - 0.75);
            lamps.push(Punto { x, z });
        }
        cx += 24.0;
    }
    let mut cx = -276.0;
    while cx <= 578.0 {
        if baranda_rio(cx, 1.0) {
            let (x, z) = mundo(perfil, cx, franjas(cx).rail_center);
            banners.push(Banca {
                x,
                z,
                yaw: yaw_en(cx),
            });
        }
        cx += 10.0;
    }

    // Dónde no va ningún árbol de los lotes
    let cab = caseta_levadizo(perfil);
    let wwo = s.bandas.west_walk_outer;
    let tree_blocked = |cx: f64, off: f64, margin: f64| -> bool {
        let cz = perfil_cz(perfil, cx) + off;
        if off >= 0.0 && off < wwo + 2.0 {
            return true;
        }
        if off < 0.0 {
            let near = [[margin, 0.0], [-margin, 0.0], [0.0, margin], [0.0, -margin]];
            let on_land = if parche_orilla(cx, off) {
                near.iter()
                    .all(|&[dx, dy]| parche_orilla(cx + dx, off + dy))
            } else {
                orilla_off(cx).is_some_and(|edge| off >= edge + margin + 2.0)
            };
            if !on_land {
                return true;
            }
            if cx > s.fin_paseo - 4.0 && off > franjas(cx).rail_center - s.orilla.soil[2] - 3.0 {
                return true;
            }
            if cx <= s.fin_paseo - 4.0 && off > -14.0 {
                return true;
            }
            if bloqueo_plaza_cano(cx, off, margin + 2.5) {
                return true;
            }
        }
        if marco.en_brazo(cx, cz, 4.0) {
            return true;
        }
        if distancia_aleta(perfil, cx, cz) <= s.aleta.walk_outer_r + 5.0 {
            return true;
        }
        if cano_adentro(cx, off, margin).is_some() {
            return true;
        }
        if bloqueo_industrial(perfil, cx, off, margin, true) {
            return true;
        }
        if off > 0.0 && bloqueo_ciudad(cx, off, margin) {
            return true;
        }
        if let Some(c) = cab {
            if js::abs(cx - c.cx) < 7.0 && js::abs(off - (wwo + 3.4)) < 6.0 {
                return true;
            }
        }
        false
    };
    {
        let mut lote = |cx: f64, off: f64, scale: f64, kind: f64| {
            let (x, z) = mundo(perfil, cx, off);
            lot_trees.push(ArbolLote { x, z, scale, kind });
        };

        // Lotes al azar (`lot_trees` empieza vacía: `puestos` es su largo)
        let mut rnd = Lcg::new(0x4c6f6d61 as f64);
        let mut i = 0;
        let mut puestos = 0;
        while i < 1300 && puestos < 240 {
            let cx = -275.0 + rnd.siguiente() * 850.0;
            let off = 14.0 + js::pow(rnd.siguiente(), 1.4) * 160.0;
            if !tree_blocked(cx, off, 4.0) {
                let scale = 1.8 + rnd.siguiente() * 1.0;
                let kind = js::floor(rnd.siguiente() * 3.0);
                lote(cx, off, scale, kind);
                puestos += 1;
            }
            i += 1;
        }

        // Orillas de los caños: dos hileras a cada lado
        let cauces = (0..s.canos.len())
            .map(|i| (Cauce::Cano(i), 0.0))
            .chain((0..s.ramas.len()).map(|i| (Cauce::Rama(i), s.ramas[i].from)));
        for (c, desde) in cauces {
            let from = js::max(wwo + 5.0, desde);
            for side in [1.0, -1.0] {
                for (row, gap) in [(0.0, 3.6), (1.0, 9.6)] {
                    let mut off = from + row * 3.3;
                    while off <= SOUTH_CANAL_TREES_END {
                        let jit = ((off * 13.0 + row * 7.0) % 5.0) * 0.3;
                        let off_j = off
                            + (((((off * 29.0 + row * 11.0 + side * 5.0) % 9.0) + 9.0) % 9.0)
                                - 4.0)
                                * 0.45;
                        let cx = centro_cano(c, off_j)
                            + side * (media_anchura_cano(c, off_j) + gap + jit);
                        if !tree_blocked(cx, off_j, 1.6) {
                            lote(
                                cx,
                                off_j,
                                3.2 + ((off * 7.0) % 6.0) * 0.1,
                                (js::round(off) + row) % 3.0,
                            );
                        }
                        off += 6.6;
                    }
                }
            }
        }

        // Bosques en tresbolillo
        let mut g = 0.0;
        for grove in &s.arboledas {
            let step = if grove.shrubs { 4.6 } else { 6.8 };
            let mut gc = 0.0;
            let mut a = -grove.rx;
            while a <= grove.rx {
                let mut b = -grove.ro + (gc % 2.0) * step * 0.5;
                while b <= grove.ro {
                    g += 1.0;
                    'cuerpo: {
                        if (a / grove.rx) * (a / grove.rx) + (b / grove.ro) * (b / grove.ro) > 1.0 {
                            break 'cuerpo;
                        }
                        let cx = grove.cx + a + (((g * 37.0) % 11.0) - 5.0) * step * 0.06;
                        let off = grove.off + b + (((g * 53.0) % 11.0) - 5.0) * step * 0.06;
                        if tree_blocked(cx, off, 1.4) {
                            break 'cuerpo;
                        }
                        let shrub = grove.shrubs && g % 2.0 == 0.0;
                        let scale = if shrub {
                            0.9 + ((g * 7.0) % 5.0) * 0.12
                        } else {
                            3.3 + ((g * 7.0) % 6.0) * 0.1
                        };
                        lote(cx, off, scale, g % 3.0);
                    }
                    b += step;
                }
                a += step;
                gc += 1.0;
            }
        }

        // Bosque entre la Campiña y las construcciones, con la cabaña y su caminito
        {
            let o = &s.orilla;
            let caja_plaza = &cajas_orilla()[2];
            let pz = |x: f64, y: f64| en_poligono(&o.plaza, caja_plaza, x, y);
            let c = d.cabin;
            let mut q = 0.0;
            let mut qc = 0.0;
            let mut cx = 106.0;
            while cx <= o.forest_to {
                let mut off = -36.0 - (qc % 2.0) * 3.4;
                while off >= -135.0 {
                    q += 1.0;
                    'cuerpo: {
                        let jx = cx + (((q * 37.0) % 11.0) - 5.0) * 0.4;
                        let jo = off + (((q * 53.0) % 11.0) - 5.0) * 0.4;
                        if !pz(jx, jo)
                            || !pz(jx, jo - 2.5)
                            || !pz(jx + 2.5, jo)
                            || !pz(jx - 2.5, jo)
                        {
                            break 'cuerpo;
                        }
                        if jo > franjas(jx).rail_center - 4.0 {
                            break 'cuerpo;
                        }
                        if jx > c.cx0 - 5.0
                            && jx < c.cx1 + 5.0
                            && jo > c.off0 - 5.0
                            && jo < c.off1 + 4.0
                        {
                            break 'cuerpo;
                        }
                        if distancia_via(&d.cabin_path, jx, jo).0 < 3.0 {
                            break 'cuerpo;
                        }
                        if cano_adentro(jx, jo, 2.0).is_some() {
                            break 'cuerpo;
                        }
                        lote(jx, jo, 3.3 + ((q * 7.0) % 6.0) * 0.1, q % 3.0);
                    }
                    off -= 6.8;
                }
                cx += 6.8;
                qc += 1.0;
            }
        }

        // Plaza: bancas y árboles del parquecito
        for &[cx, off, yaw] in &d.park_benches {
            let (x, z) = mundo(perfil, cx, off);
            benches.push(Banca {
                x,
                z,
                yaw: yaw_en(cx) + yaw,
            });
        }
        for &[cx, off] in &d.park_trees {
            if bloqueo_plaza(cx, off, 2.0) {
                continue;
            }
            lote(
                cx,
                off,
                2.8 + ((cx * 7.0) % 5.0) * 0.15,
                js::round(cx) % 3.0,
            );
        }

        // Parche del fondo: unos pocos árboles sueltos
        {
            let o = &s.orilla;
            let caja_patch = &cajas_orilla()[1];
            let mut rl = Lcg::new(0x6c61776e as f64);
            let mut placed = 0;
            let mut i = 0;
            while i < 400 && placed < 9 {
                let cx = -330.0 + rl.siguiente() * 190.0;
                let off = -300.0 + rl.siguiente() * 95.0;
                if en_poligono(&o.patch, caja_patch, cx, off) && !tree_blocked(cx, off, 4.0) {
                    let scale = 2.6 + rl.siguiente() * 0.9;
                    let kind = js::floor(rl.siguiente() * 3.0);
                    lote(cx, off, scale, kind);
                    placed += 1;
                }
                i += 1;
            }
        }

        // Césped entre los puentes: árboles junto a la tierra fértil y a lo largo de las orillas
        {
            let mid = &s.orilla.mid;
            let caja_mid = &cajas_orilla()[0];
            let shore_dist = |cx: f64, off: f64| {
                let mut best = f64::INFINITY;
                for k in 0..mid.len() {
                    let [ax, ay] = mid[k];
                    let [bx, by] = mid[(k + 1) % mid.len()];
                    if ay > -12.0 && by > -12.0 {
                        continue;
                    }
                    let dx = bx - ax;
                    let dy = by - ay;
                    let den = dx * dx + dy * dy;
                    let den = if den == 0.0 || den.is_nan() { 1.0 } else { den };
                    let t = js::max(0.0, js::min(1.0, ((cx - ax) * dx + (off - ay) * dy) / den));
                    best = js::min(best, js::hypot(&[cx - (ax + dx * t), off - (ay + dy * t)]));
                }
                best
            };
            let mut m = 0.0;
            let mut mc = 0.0;
            let mut cx = 84.0;
            while cx >= -110.0 {
                let mut off = -40.0 - (mc % 2.0) * 3.4;
                while off >= -250.0 {
                    m += 1.0;
                    'cuerpo: {
                        let jx = cx + (((m * 37.0) % 11.0) - 5.0) * 0.4;
                        let jo = off + (((m * 53.0) % 11.0) - 5.0) * 0.4;
                        if !en_poligono(mid, caja_mid, jx, jo) {
                            break 'cuerpo;
                        }
                        let beside_soil = (-63.0..=-46.0).contains(&jo) && jx > -95.0 && jx < 48.0;
                        let dd = shore_dist(jx, jo);
                        let north_east = dd < 14.0 && jx > -12.0 && jo < -92.0;
                        let south = dd < 14.0 && jx < -44.0;
                        if !beside_soil && !north_east && !south {
                            break 'cuerpo;
                        }
                        if tree_blocked(jx, jo, 2.5) {
                            break 'cuerpo;
                        }
                        lote(jx, jo, 3.3 + ((m * 7.0) % 6.0) * 0.1, m % 3.0);
                    }
                    off -= 6.8;
                }
                cx -= 6.8;
                mc += 1.0;
            }
        }

        // Extremo Sur lado río: árboles de la plazoleta del caño
        for &[cx, off, sc, kd] in &d.cano_plaza_trees {
            if cano_adentro(cx, off, 1.5).is_some() {
                continue;
            }
            lote(cx, off, sc, kd);
        }
        // Bosque de ribera detrás del sendero diagonal
        {
            let mut rs = 0.0;
            let mut rc = 0.0;
            let mut cx = -182.0;
            while cx >= -340.0 {
                if let Some(edge) = orilla_off(cx) {
                    let trail_off = -12.5 - ((cx + 181.0) / (-342.0 + 181.0)) * 95.5;
                    let forest_start = trail_off - 8.5 + js::sin(cx * 0.11) * 3.2;
                    let mut off = forest_start - (rc % 2.0) * 3.2;
                    while off >= edge + 5.5 {
                        rs += 1.0;
                        let jx = cx + (((rs * 37.0) % 11.0) - 5.0) * 0.36;
                        let jo = off + (((rs * 53.0) % 11.0) - 5.0) * 0.36;
                        if !tree_blocked(jx, jo, 1.8) {
                            let shrub = rs % 5.0 == 0.0;
                            let scale = if shrub {
                                1.25 + (rs % 3.0) * 0.15
                            } else {
                                3.0 + ((rs * 7.0) % 6.0) * 0.12
                            };
                            lote(jx, jo, scale, rs % 3.0);
                        }
                        off -= 6.4;
                    }
                }
                cx -= 6.4;
                rc += 1.0;
            }
        }

        // Lado ciudad entre la Calle 69 y la 72
        {
            let mut h = 0.0;
            for r in &ciudad().groves {
                let mut cx = r.cx0 + 2.0;
                while cx <= r.cx1 - 1.0 {
                    let mut off = r.off0 + 2.0;
                    while off <= r.off1 - 1.0 {
                        h += 1.0;
                        let jx = cx + (((h * 37.0) % 11.0) - 5.0) * 0.2;
                        let jo = off + (((h * 53.0) % 11.0) - 5.0) * 0.2;
                        if !tree_blocked(jx, jo, 1.2)
                            && !marco.en_brazo(jx, perfil_cz(perfil, jx) + jo, 3.0)
                        {
                            let shrub = h % 3.0 == 0.0;
                            let scale = if shrub {
                                1.0 + (h % 4.0) * 0.12
                            } else {
                                2.6 + (h % 5.0) * 0.15
                            };
                            lote(jx, jo, scale, h % 3.0);
                        }
                        off += 5.4;
                    }
                    cx += 5.4;
                }
            }
            for [cx, off] in [
                [500.0, 30.0],
                [500.0, 140.0],
                [500.0, 190.0],
                [440.0, 290.0],
                [460.0, 345.0],
                [415.0, 375.0],
                [505.0, 240.0],
                [430.0, 230.0],
            ] {
                lote(cx, off, 2.2, 0.0);
            }
        }

        // Arbolitos junto a las vías de la zona de bodegas
        for &[cx, o0, o1] in &d.decor_rows {
            let mut off = o0;
            while off <= o1 {
                if cano_adentro(cx, off, 1.5).is_none() {
                    lote(cx, off, 1.3, 2.0);
                }
                off += 8.0;
            }
        }
    }

    MueblesPaseo {
        benches,
        trees,
        lot_trees,
        lamps,
        banners,
    }
}
