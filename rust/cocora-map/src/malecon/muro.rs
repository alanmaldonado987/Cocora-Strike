//! El muro de concreto de la orilla del río en Central y Norte (`shared/map/maleconRiverWall.js`): una sola línea en
//! el marco del Central, que el Norte ve corrida.

use super::corredor::{franjas_sur, perfil_cz};
use super::datos::datos_malecon;
use super::IdSector;
use cocora_math::js;
use std::f64::consts::FRAC_1_SQRT_2 as S;
use std::sync::OnceLock;

/// `RIVER_WALL`.
pub const RIVER_WALL_LEDGE: f64 = 1.8;
pub const RIVER_WALL_THICK: f64 = 0.25;
pub const RIVER_WALL_TOP: f64 = 1.2;
pub const RIVER_WALL_BOTTOM: f64 = -4.2;
pub const RIVER_WALL_POST_SPACING: f64 = 0.3;

const STEP: f64 = 0.25;
/// `NORTH_IN_CENTRAL`.
const NORTE_DCX: f64 = 403.0;
const NORTE_DCZ: f64 = 2.89;
const JOINT_CX: f64 = 228.0;
const END_CX: f64 = 578.0;
const END_BLEND: f64 = 5.0;
/// `SOUTH_START`.
const SUR_CX: f64 = 580.0;
const SUR_DCZ: f64 = 6.06;

/// `wallLine()`: el borde del muro cada 0,25 m de `cx`, desde `cx0`.
struct Linea {
    cx0: f64,
    cz: Vec<f64>,
}

fn linea() -> &'static Linea {
    static LINEA: OnceLock<Linea> = OnceLock::new();
    LINEA.get_or_init(|| {
        let d = datos_malecon();
        let r = RIVER_WALL_LEDGE + RIVER_WALL_THICK / 2.0;
        let mut pts: Vec<(f64, f64)> = Vec::new();
        let mut add = |flat: &[f64], dcx: f64, dcz: f64, from: f64, to: f64| {
            let mut i = 0;
            while i + 1 < flat.len() {
                let cx = (flat[i] + flat[i + 1]) * S + dcx;
                if cx >= from && cx <= to {
                    pts.push((cx, (-flat[i] + flat[i + 1]) * S + dcz));
                }
                i += 2;
            }
        };
        add(&d.central.railings, 0.0, 0.0, f64::NEG_INFINITY, JOINT_CX);
        add(&d.norte.railings, NORTE_DCX, NORTE_DCZ, JOINT_CX, END_CX);
        let cx0 = js::floor(pts.iter().fold(f64::INFINITY, |m, p| js::min(m, p.0)));
        let n = (js::round((END_CX - cx0) / STEP) + 1.0) as usize;
        let mut cz = vec![f64::INFINITY; n];
        let ultimo = (n - 1) as f64;
        for &(px, pz) in &pts {
            let i0 = js::max(0.0, js::ceil((px - r - cx0) / STEP));
            let i1 = js::min(ultimo, js::floor((px + r - cx0) / STEP));
            let mut i = i0;
            while i <= i1 {
                let dx = cx0 + i * STEP - px;
                let k = i as usize;
                cz[k] = js::min(cz[k], pz - (r * r - dx * dx).sqrt());
                i += 1.0;
            }
        }
        for i in 1..n {
            if cz[i] == f64::INFINITY {
                cz[i] = cz[i - 1];
            }
        }
        let prof = &d.sur.road_profile;
        let end_cz = perfil_cz(prof, SUR_CX) + franjas_sur(SUR_CX).rail_center + SUR_DCZ;
        let desde = js::max(0.0, ultimo - js::round(END_BLEND / STEP)) as usize;
        for (i, v) in cz.iter_mut().enumerate().skip(desde) {
            let t = 1.0 - ((ultimo - i as f64) * STEP) / END_BLEND;
            *v += (end_cz - *v) * t * t * (3.0 - 2.0 * t);
        }
        Linea { cx0, cz }
    })
}

/// `NORTH_IN_CENTRAL` del sector (`frameOf`); `None` en la Zona Sur, que no tiene muro.
fn marco(sector: IdSector) -> Option<(f64, f64)> {
    match sector {
        IdSector::Norte => Some((NORTE_DCX, NORTE_DCZ)),
        IdSector::Central => Some((0.0, 0.0)),
        IdSector::Sur => None,
    }
}

/// `riverWallCz(sectorKey, cx)`: el `cz` del borde del muro (lado río) en el marco del sector; `None` (`null`) en la
/// Zona Sur.
pub fn muro_cz(sector: IdSector, cx: f64) -> Option<f64> {
    let (dcx, dcz) = marco(sector)?;
    let Linea { cx0, cz } = linea();
    let u = js::max(
        0.0,
        js::min(cz.len() as f64 - 1.001, (cx + dcx - cx0) / STEP),
    );
    if u.is_nan() {
        return Some(f64::NAN);
    }
    let i = js::floor(u);
    let k = i as usize;
    Some(cz[k] + (cz[k + 1] - cz[k]) * (u - i) - dcz)
}

/// `riverWallPolyline(sectorKey, from, to)`: la línea del muro simplificada (Douglas-Peucker a 3 cm).
fn polilinea(sector: IdSector, from: f64, to: f64) -> Vec<[f64; 2]> {
    let n = js::max(1.0, js::round((to - from) / STEP));
    let mut raw = Vec::new();
    let mut i = 0.0;
    while i <= n {
        let cx = from + ((to - from) * i) / n;
        raw.push([cx, muro_cz(sector, cx).unwrap_or(f64::NAN)]);
        i += 1.0;
    }
    let mut keep = vec![false; raw.len()];
    keep[0] = true;
    keep[raw.len() - 1] = true;
    let mut stack = vec![(0, raw.len() - 1)];
    while let Some((a, b)) = stack.pop() {
        let dx = raw[b][0] - raw[a][0];
        let dz = raw[b][1] - raw[a][1];
        let len = match js::hypot(&[dx, dz]) {
            l if l == 0.0 || l.is_nan() => 1.0,
            l => l,
        };
        let mut worst = 0.03;
        let mut at = 0;
        for (i, p) in raw.iter().enumerate().take(b).skip(a + 1) {
            let d = js::abs((p[0] - raw[a][0]) * dz - (p[1] - raw[a][1]) * dx) / len;
            if d > worst {
                worst = d;
                at = i;
            }
        }
        if at > 0 {
            keep[at] = true;
            stack.push((a, at));
            stack.push((at, b));
        }
    }
    raw.into_iter()
        .zip(keep)
        .filter_map(|(p, k)| k.then_some(p))
        .collect()
}

/// `riverWallPosts(sectorKey, from, to)`: postes `[x, z, r]` (mundo del sector) cada 0,3 m a lo largo del muro. La Zona
/// Sur no tiene muro: ninguno (JS no la llama).
pub fn postes_muro(sector: IdSector, from: f64, to: f64) -> Vec<[f64; 3]> {
    if marco(sector).is_none() {
        return Vec::new();
    }
    let line = polilinea(sector, from, to);
    let r = RIVER_WALL_THICK / 2.0;
    let mut out = Vec::new();
    for k in 0..line.len().saturating_sub(1) {
        let [ax, az] = line[k];
        let [bx, bz] = line[k + 1];
        let n = js::max(
            1.0,
            js::ceil(js::hypot(&[bx - ax, bz - az]) / RIVER_WALL_POST_SPACING),
        );
        let mut i = if k > 0 { 1.0 } else { 0.0 };
        while i <= n {
            let cx = ax + ((bx - ax) * i) / n;
            let cz = az + ((bz - az) * i) / n;
            out.push([(cx - cz) * S, (cx + cz) * S, r]);
            i += 1.0;
        }
    }
    out
}
