//! Zonas de la Zona Sur (`shared/map/maleconSouthLayout.js`): lo que bloquea árboles, botín y vehículos (bodegas, patios,
//! vías, plaza del malecón y plazoleta del caño), la arena de las lomas y los patios, la reubicación fuera de caños y
//! bodegas, los puestos del parqueadero, el botín de las bodegas y la caseta del levadizo.

use super::canos::{cano_adentro, centro_cano, media_anchura_cano};
use super::datos::constantes_sur;
use super::industria::rect_de;
use super::trazado::{cano_en, distancia_aleta, en_poligono, MarcoCalle72};
use crate::huella::Valor;
use crate::malecon::corredor::{a_corredor, a_mundo, perfil_cz};
use crate::malecon::datos::{campo, lista, num, numeros, opcional, texto};
use cocora_math::js;
use std::sync::OnceLock;

/// Un rectángulo `{ cx0, cx1, off0, off1 }` de la zona industrial (off desde el eje de la avenida en su centro).
#[derive(Debug, Clone, Copy)]
pub struct Rect {
    pub cx0: f64,
    pub cx1: f64,
    pub off0: f64,
    pub off1: f64,
}

/// Un círculo `{ cx, off, r }` (tanques, lomas) y su alto `h` (0 si no tiene).
#[derive(Debug, Clone, Copy)]
pub struct Circulo {
    pub cx: f64,
    pub off: f64,
    pub r: f64,
    pub h: f64,
}

/// Una bodega u oficina de `SOUTH_INDUSTRIAL.warehouses`.
#[derive(Debug, Clone)]
pub struct Bodega {
    pub id: String,
    pub rect: Rect,
    pub h: f64,
    /// `'loot' in w && w.loot === false`
    pub sin_botin: bool,
}

/// `SOUTH_END_ROADS.parking`
#[derive(Debug, Clone, Copy)]
pub struct Parqueo {
    pub rect: Rect,
    pub stalls: f64,
    pub start_cx: f64,
    pub start_off: f64,
    pub end_cx: f64,
    pub end_off: f64,
    pub road_half: f64,
    pub bay_width: f64,
    pub angle_rad: f64,
}

/// Un punto de una vía `[cx, off, w]` (sin ancho, `w` es NaN como `undefined` en las cuentas de JS).
type PuntoVia = [f64; 3];

/// Las constantes compuestas de las zonas, tipadas.
#[derive(Debug)]
struct Zonas {
    roads: Vec<Rect>,
    /// Patios con su `kind`.
    yards: Vec<(String, Rect)>,
    warehouses: Vec<Bodega>,
    plant_building: Rect,
    tanks: Vec<Circulo>,
    piles: Vec<Circulo>,
    /// Contenedores: `cx`, `off` y `len` en `r`.
    containers: Vec<Circulo>,
    parking: Parqueo,
    /// `northIn`, `northOut`, `parkingRoad`, `riverRoad` y cada `cityExits`, en el orden de `southIndustrialBlocked`.
    vias: Vec<Vec<PuntoVia>>,
    parking_road: Vec<PuntoVia>,
    river_road: Vec<PuntoVia>,
    /// `SOUTH_CANO_PLAZA`
    outline: Vec<[f64; 2]>,
    caja_outline: [f64; 4],
    lookout_walk: Vec<PuntoVia>,
    lookout_deck: Circulo,
    /// `guardBooth`: `[cx, off, hx, hz]`.
    guard_booth: [f64; 4],
    /// `SOUTH_PLAZA.moved`: `[to.cx, to.off, half.cx, half.off]`.
    moved: Vec<[f64; 4]>,
    kiosk_cx0: f64,
    kiosk_cx1: f64,
    kiosk_off0: f64,
    /// `SOUTH_CITY.construction.sand`
    construction_sand: Rect,
    /// `SOUTH_CITY.construction.piles`: `[cx, off, r, h]`.
    construction_piles: Vec<[f64; 4]>,
}

fn rect(v: &Valor) -> Rect {
    Rect {
        cx0: num(v, "cx0"),
        cx1: num(v, "cx1"),
        off0: num(v, "off0"),
        off1: num(v, "off1"),
    }
}

fn circulo(v: &Valor, clave_r: &str) -> Circulo {
    Circulo {
        cx: num(v, "cx"),
        off: num(v, "off"),
        r: num(v, clave_r),
        h: opcional(v, "h").and_then(Valor::num).unwrap_or(0.0),
    }
}

fn via(v: &Valor) -> Vec<PuntoVia> {
    lista(v)
        .iter()
        .map(|p| {
            let n = numeros(p);
            [n[0], n[1], n.get(2).copied().unwrap_or(f64::NAN)]
        })
        .collect()
}

fn leer() -> Zonas {
    let s = constantes_sur();
    let i = s.crudo("SOUTH_INDUSTRIAL");
    let e = s.crudo("SOUTH_END_ROADS");
    let cp = s.crudo("SOUTH_CANO_PLAZA");
    let pl = s.crudo("SOUTH_PLAZA");
    let k = campo(s.crudo("SOUTH_CITY"), "construction");
    let plant = campo(i, "plant");
    let p = campo(e, "parking");
    let mut vias = vec![
        via(campo(e, "northIn")),
        via(campo(e, "northOut")),
        via(campo(e, "parkingRoad")),
        via(campo(e, "riverRoad")),
    ];
    vias.extend(lista(campo(e, "cityExits")).iter().map(via));
    let outline: Vec<[f64; 2]> = lista(campo(cp, "outline"))
        .iter()
        .map(|q| {
            let n = numeros(q);
            [n[0], n[1]]
        })
        .collect();
    let mut caja = [
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
    ];
    for &[x, y] in &outline {
        if x < caja[0] {
            caja[0] = x;
        }
        if x > caja[1] {
            caja[1] = x;
        }
        if y < caja[2] {
            caja[2] = y;
        }
        if y > caja[3] {
            caja[3] = y;
        }
    }
    let booth = campo(cp, "guardBooth");
    let kiosks = lista(campo(pl, "kiosks"));
    Zonas {
        roads: lista(campo(i, "roads")).iter().map(rect).collect(),
        yards: lista(campo(i, "yards"))
            .iter()
            .map(|y| (texto(y, "kind"), rect(y)))
            .collect(),
        warehouses: lista(campo(i, "warehouses"))
            .iter()
            .map(|w| Bodega {
                id: texto(w, "id"),
                rect: rect(w),
                h: num(w, "h"),
                sin_botin: matches!(w.campo("loot"), Some(Valor::Bool(false))),
            })
            .collect(),
        plant_building: rect(campo(plant, "building")),
        tanks: lista(campo(plant, "tanks"))
            .iter()
            .map(|t| circulo(t, "r"))
            .collect(),
        piles: lista(campo(i, "piles"))
            .iter()
            .map(|t| circulo(t, "r"))
            .collect(),
        containers: lista(campo(i, "containers"))
            .iter()
            .map(|t| circulo(t, "len"))
            .collect(),
        parking: Parqueo {
            rect: rect(p),
            stalls: num(p, "stalls"),
            start_cx: num(p, "startCx"),
            start_off: num(p, "startOff"),
            end_cx: num(p, "endCx"),
            end_off: num(p, "endOff"),
            road_half: num(p, "roadHalf"),
            bay_width: num(p, "bayWidth"),
            angle_rad: num(p, "angleRad"),
        },
        parking_road: via(campo(e, "parkingRoad")),
        river_road: via(campo(e, "riverRoad")),
        vias,
        outline,
        caja_outline: caja,
        lookout_walk: via(campo(cp, "lookoutWalk")),
        lookout_deck: circulo(campo(cp, "lookoutDeck"), "r"),
        guard_booth: [
            num(booth, "cx"),
            num(booth, "off"),
            num(booth, "hx"),
            num(booth, "hz"),
        ],
        moved: lista(campo(pl, "moved"))
            .iter()
            .map(|m| {
                let to = numeros(campo(m, "to"));
                let half = numeros(campo(m, "half"));
                [to[0], to[1], half[0], half[1]]
            })
            .collect(),
        kiosk_cx0: num(&kiosks[0], "cx0"),
        kiosk_cx1: num(&kiosks[kiosks.len() - 1], "cx1"),
        kiosk_off0: numeros(campo(pl, "kioskOff"))[0],
        construction_sand: rect(campo(k, "sand")),
        construction_piles: lista(campo(k, "piles"))
            .iter()
            .map(|q| {
                let n = numeros(q);
                [n[0], n[1], n[2], n[3]]
            })
            .collect(),
    }
}

fn zonas() -> &'static Zonas {
    static Z: OnceLock<Zonas> = OnceLock::new();
    Z.get_or_init(leer)
}

/// `southRectRefCz(profile, rect)`: cz del eje de la avenida en el centro del rectángulo.
fn ref_cz(perfil: &[[f64; 2]], r: &Rect) -> f64 {
    perfil_cz(perfil, (r.cx0 + r.cx1) * 0.5)
}

/// `southRectPoint(profile, rect, u, v)`: punto (u a lo largo de cx desde cx0, v desde off0) → mundo.
pub fn punto_rect(perfil: &[[f64; 2]], r: &Rect, u: f64, v: f64) -> [f64; 2] {
    let (x, z) = a_mundo(r.cx0 + u, ref_cz(perfil, r) + r.off0 + v);
    [x, z]
}

/// `southRoadDistance(pts, cx, off)`: `(dist, half)` al eje de una vía.
pub fn distancia_via(pts: &[PuntoVia], cx: f64, off: f64) -> (f64, f64) {
    let mut best = f64::INFINITY;
    let mut half = 3.5;
    for k in 0..pts.len().saturating_sub(1) {
        let [ax, ay, aw] = pts[k];
        let [bx, by, bw] = pts[k + 1];
        let dx = bx - ax;
        let dy = by - ay;
        let den = dx * dx + dy * dy;
        // (`|| 1`: 0 y NaN)
        let den = if den == 0.0 || den.is_nan() { 1.0 } else { den };
        let t = js::max(0.0, js::min(1.0, ((cx - ax) * dx + (off - ay) * dy) / den));
        let d = js::hypot(&[cx - (ax + dx * t), off - (ay + dy * t)]);
        if d < best {
            best = d;
            half = (aw + (bw - aw) * t) / 2.0;
        }
    }
    (best, half)
}

/// `southPlazaBlocked(cx, off, margin)`: ¿una pieza de la plaza (skatepark, Shakira, deportes, kioscos o sus mesas)?
pub fn bloqueo_plaza(cx: f64, off: f64, margen: f64) -> bool {
    let z = zonas();
    for m in &z.moved {
        if js::abs(cx - m[0]) <= m[2] + margen && js::abs(off - m[1]) <= m[3] + margen {
            return true;
        }
    }
    cx >= z.kiosk_cx0 - margen
        && cx <= z.kiosk_cx1 + margen
        && off >= z.kiosk_off0 - margen
        && off <= -33.0 + margen
}

/// `southCanoPlazaBlocked(cx, off, margin)`: ¿la plazoleta del caño, sus pérgolas, mirador o caseta?
pub fn bloqueo_plaza_cano(cx: f64, off: f64, margen: f64) -> bool {
    let z = zonas();
    if en_poligono(&z.outline, &z.caja_outline, cx, off) {
        return true;
    }
    let d = z.lookout_deck;
    if js::hypot(&[cx - d.cx, off - d.off]) <= d.r + margen {
        return true;
    }
    let (dist, half) = distancia_via(&z.lookout_walk, cx, off);
    if dist <= half + margen {
        return true;
    }
    let g = z.guard_booth;
    if js::abs(cx - g[0]) <= g[2] + margen + 1.5 && js::abs(off - g[1]) <= g[3] + margen + 1.5 {
        return true;
    }
    if cx < -226.0 && cx > -338.0 {
        let (pr, _) = distancia_via(&z.parking_road, cx, off);
        let (rr, rr_half) = distancia_via(&z.river_road, cx, off);
        let trail_off = -12.5 - ((cx + 181.0) / (-342.0 + 181.0)) * 95.5;
        if off < -24.0 && off > trail_off - 4.0 && pr < 42.0 && rr > rr_half {
            return true;
        }
    }
    false
}

/// `southIndustrialBlocked(profile, cx, off, margin, roads)`: ¿bodega, planta, patio o (con `vias`) vía industrial?
pub fn bloqueo_industrial(perfil: &[[f64; 2]], cx: f64, off: f64, margen: f64, vias: bool) -> bool {
    let z = zonas();
    let cz = perfil_cz(perfil, cx) + off;
    let en_rect = |r: &Rect| {
        let o = cz - ref_cz(perfil, r);
        cx >= r.cx0 - margen && cx <= r.cx1 + margen && o >= r.off0 - margen && o <= r.off1 + margen
    };
    if z.warehouses.iter().any(|w| en_rect(&w.rect))
        || z.yards.iter().any(|(_, y)| en_rect(y))
        || en_rect(&z.plant_building)
    {
        return true;
    }
    let cerca = |c: &Circulo, r: f64| {
        let refc = Rect {
            cx0: c.cx,
            cx1: c.cx,
            off0: 0.0,
            off1: 0.0,
        };
        js::hypot(&[cx - c.cx, cz - ref_cz(perfil, &refc) - c.off]) <= r + margen
    };
    if z.tanks.iter().any(|t| cerca(t, t.r)) || z.piles.iter().any(|p| cerca(p, p.r)) {
        return true;
    }
    if z.containers.iter().any(|c| cerca(c, c.r * 0.5)) {
        return true;
    }
    if !vias {
        return false;
    }
    if z.roads.iter().any(en_rect) {
        return true;
    }
    if en_rect(&z.parking.rect) {
        return true;
    }
    if bloqueo_plaza_cano(cx, off, margen) {
        return true;
    }
    z.vias.iter().any(|pts| {
        let (dist, half) = distancia_via(pts, cx, off);
        dist <= half + margen
    })
}

/// `relocateOffSouthFeatures(profile, wx, wz)`: corre un punto fuera del agua de los caños, del tablero del levadizo,
/// de las bodegas y de la plaza de la Aleta (a lo largo de cx), y lo devuelve en mundo.
pub fn reubicar(perfil: &[[f64; 2]], wx: f64, wz: f64) -> [f64; 2] {
    let s = constantes_sur();
    let (cx0, cz) = a_corredor(wx, wz);
    let mut cx = cx0;
    let off = cz - perfil_cz(perfil, cx);
    let lado = |cx: f64, c: f64| if cx >= c { 1.0 } else { -1.0 };
    for _ in 0..6 {
        if let Some(i) = cano_en(cx, 3.0) {
            let c = &s.canos[i];
            if c.bascule || js::abs(cx - c.cx) <= c.half_water + 1.0 {
                cx = c.cx + lado(cx, c.cx) * (c.deck_half + 6.0);
                continue;
            }
        }
        if let Some(ci) = cano_adentro(cx, off, 1.0) {
            let center = centro_cano(ci, off);
            cx = center + lado(cx, center) * (media_anchura_cano(ci, off) + 6.0);
            continue;
        }
        if bloqueo_industrial(perfil, cx, off, 1.0, false) {
            cx += 30.0;
            continue;
        }
        let cz2 = perfil_cz(perfil, cx) + off;
        if distancia_aleta(perfil, cx, cz2) <= s.aleta.walk_outer_r + 2.0 {
            cx = s.aleta.cx + s.aleta.walk_outer_r + 8.0;
            continue;
        }
        break;
    }
    let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + off);
    [x, z]
}

/// `southParkingStallPose(profile, stallIdx)`
#[derive(Debug, Clone, Copy)]
pub struct Pose {
    pub cx: f64,
    pub off: f64,
    pub x: f64,
    pub z: f64,
    pub heading: f64,
}

/// `southParkingStallPose(profile, stallIdx)`: puesto diagonal de la bahía del parqueadero sur.
pub fn pose_parqueo(perfil: &[[f64; 2]], puesto: usize) -> Pose {
    let p = zonas().parking;
    let dx = p.end_cx - p.start_cx;
    let dy = p.end_off - p.start_off;
    let len = js::hypot(&[dx, dy]);
    let len = if len == 0.0 || len.is_nan() { 1.0 } else { len };
    let ux = dx / len;
    let uy = dy / len;
    let nx = -uy;
    let ny = ux;
    let s = 9.5 + puesto as f64 * 3.9;
    let d = p.road_half + p.bay_width * 0.54;
    let cx = p.start_cx + ux * s + nx * d;
    let off = p.start_off + uy * s + ny * d;
    let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + off);
    let (ca, sa) = (js::cos(p.angle_rad), js::sin(p.angle_rad));
    let (x2, z2) = a_mundo(
        cx + (ux * ca + nx * sa),
        perfil_cz(perfil, cx) + off + (uy * ca + ny * sa),
    );
    Pose {
        cx,
        off,
        x,
        z,
        heading: js::atan2(x2 - x, z2 - z),
    }
}

/// `southIndustrialLoot(profile)`: puntos de botín dentro de las bodegas (mundo).
pub fn botin_bodegas(perfil: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let mut out = Vec::new();
    for w in zonas().warehouses.iter().filter(|w| !w.sin_botin) {
        let l = w.rect.cx1 - w.rect.cx0;
        let d = w.rect.off1 - w.rect.off0;
        for (u, v) in [(l * 0.5, d * 0.3), (l * 0.75, d * 0.8)] {
            out.push(punto_rect(perfil, &w.rect, u, v));
        }
    }
    out
}

/// `southIndustrialLoot(profile, warehouses)` con otras bodegas (las del Norte en el mapa unido): se salta la que lleva
/// `loot: false`.
pub fn botin_bodegas_de(perfil: &[[f64; 2]], bodegas: &Valor) -> Vec<[f64; 2]> {
    let mut out = Vec::new();
    for w in lista(bodegas) {
        if matches!(w.campo("loot"), Some(Valor::Bool(false))) {
            continue;
        }
        let r = rect_de(w);
        let l = r.cx1 - r.cx0;
        let d = r.off1 - r.off0;
        for (u, v) in [(l * 0.5, d * 0.3), (l * 0.75, d * 0.8)] {
            out.push(punto_rect(perfil, &r, u, v));
        }
    }
    out
}

/// `basculeCabin(profile)`: caseta de control del puente levadizo.
#[derive(Debug, Clone, Copy)]
pub struct Caseta {
    pub cx: f64,
    pub off: f64,
    pub x: f64,
    pub z: f64,
    pub hl: f64,
    pub hw: f64,
    pub h: f64,
    pub hx: f64,
    pub hz: f64,
}

/// `basculeCabin(profile)`; `None` si ningún caño tiene levadizo.
pub fn caseta_levadizo(perfil: &[[f64; 2]]) -> Option<Caseta> {
    let s = constantes_sur();
    let c = s.canos.iter().find(|k| k.bascule)?;
    let cx = c.cx + c.deck_half - c.frame + 8.36;
    let off = s.bandas.west_walk_outer + 3.4;
    let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + off);
    Some(Caseta {
        cx,
        off,
        x,
        z,
        hl: 4.36,
        hw: 1.77,
        h: 4.15,
        hx: 3.0,
        hz: 1.7,
    })
}

/// `southSandField(profile)`: lomas de arena (de la zona industrial y de la construcción) y pisos de arena.
#[derive(Debug, Clone)]
pub struct Arena {
    perfil: Vec<[f64; 2]>,
    /// Lomas en mundo: `x`, `z`, `r`, `h` (en `cx`, `off`, `r` y `h` de [`Circulo`]).
    pub piles: Vec<Circulo>,
    cajas: Vec<[f64; 4]>,
    tramos: Vec<[f64; 2]>,
    patios_arena: Vec<Rect>,
    construccion: Rect,
}

impl Arena {
    /// `southSandField(profile)`
    pub fn new(perfil: &[[f64; 2]]) -> Arena {
        let z = zonas();
        let yards: Vec<&Rect> = z.yards.iter().map(|(_, y)| y).collect();
        let yard_of = |cx: f64, off: f64| -> &Rect {
            yards
                .iter()
                .find(|y| cx >= y.cx0 && cx <= y.cx1 && off >= y.off0 && off <= y.off1)
                .copied()
                .unwrap_or(yards[0])
        };
        let mut piles: Vec<Circulo> = z
            .piles
            .iter()
            .map(|p| {
                let y = yard_of(p.cx, p.off);
                let [x, zz] = punto_rect(perfil, y, p.cx - y.cx0, p.off - y.off0);
                Circulo {
                    cx: x,
                    off: zz,
                    r: p.r,
                    h: p.h,
                }
            })
            .collect();
        for &[cx, off, r, h] in &z.construction_piles {
            let (x, zz) = a_mundo(cx, perfil_cz(perfil, cx) + off);
            piles.push(Circulo {
                cx: x,
                off: zz,
                r,
                h,
            });
        }
        let patios_arena: Vec<Rect> = z
            .yards
            .iter()
            .filter(|(k, _)| k == "sand")
            .map(|(_, y)| *y)
            .collect();
        let k = z.construction_sand;
        let mut tramos = vec![[k.cx0, k.cx1]];
        tramos.extend(patios_arena.iter().map(|y| [y.cx0, y.cx1]));
        for p in &piles {
            let (pc, _) = a_corredor(p.cx, p.off);
            tramos.push([pc - p.r - 1.0, pc + p.r + 1.0]);
        }
        let cajas = piles
            .iter()
            .map(|p| [p.cx - p.r, p.cx + p.r, p.off - p.r, p.off + p.r])
            .collect();
        Arena {
            perfil: perfil.to_vec(),
            piles,
            cajas,
            tramos,
            patios_arena,
            construccion: k,
        }
    }

    /// `pileTop(wx, wz)`: alto de la loma de arena, o `None`.
    pub fn cima(&self, wx: f64, wz: f64) -> Option<f64> {
        let mut best: Option<f64> = None;
        for (i, p) in self.piles.iter().enumerate() {
            let b = self.cajas[i];
            if wx < b[0] || wx > b[1] || wz < b[2] || wz > b[3] {
                continue;
            }
            let d = js::hypot(&[wx - p.cx, wz - p.off]);
            // (`d >= p.r` sigue de largo; con NaN, no)
            if d >= p.r {
                continue;
            }
            let y = 0.09 + p.h * (1.0 - d / p.r);
            // (`best === null || y > best`)
            if best.is_none_or(|b| y > b) {
                best = Some(y);
            }
        }
        best
    }

    /// `isSand(wx, wz)`: ¿piso de arena?
    pub fn es_arena(&self, wx: f64, wz: f64) -> bool {
        let (cx, cz) = a_corredor(wx, wz);
        if !self
            .tramos
            .iter()
            .any(|&[a, b]| cx >= a - 2.0 && cx <= b + 2.0)
        {
            return false;
        }
        if self.cima(wx, wz).is_some() {
            return true;
        }
        for y in &self.patios_arena {
            let o = cz - ref_cz(&self.perfil, y);
            if cx >= y.cx0 && cx <= y.cx1 && o >= y.off0 && o <= y.off1 {
                return true;
            }
        }
        let off = cz - perfil_cz(&self.perfil, cx);
        let k = self.construccion;
        cx >= k.cx0 && cx <= k.cx1 && off >= k.off0 && off <= k.off1
    }
}

/// `isSouthTreeHidden(kind, wx, wz, profile, frame)`: ¿se quita esta palmera (`mangle` falso) o mangle de la Zona Sur?
/// (cauce, malecón, calzada, Calle 72, Aleta, caños y zona industrial).
pub fn arbol_oculto_sur(
    perfil: &[[f64; 2]],
    marco: &MarcoCalle72,
    mangle: bool,
    wx: f64,
    wz: f64,
) -> bool {
    let s = constantes_sur();
    let (cx, cz) = a_corredor(wx, wz);
    let r_cz = perfil_cz(perfil, cx);
    if marco.en_brazo(cx, cz, 1.5) {
        return true;
    }
    if cz < r_cz - 7.0 {
        return true;
    }
    if cz < r_cz + s.bandas.west_walk_outer + 1.0 {
        return true;
    }
    if distancia_aleta(perfil, cx, cz) <= s.aleta.walk_outer_r + 2.0 {
        return true;
    }
    if cano_adentro(cx, cz - r_cz, 3.0).is_some() {
        return true;
    }
    bloqueo_industrial(perfil, cx, cz - r_cz, if mangle { 3.5 } else { 2.0 }, true)
}
