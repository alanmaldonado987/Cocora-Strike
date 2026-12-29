//! Escenario «Castillo San Felipe»: `shared/map/scenarios/castillo.js`. La fortaleza de Cartagena: todo el castillo es
//! una rejilla de alturas de 50 cm (plataformas, talud, pretiles y rampas) con pocos objetos encima. La distribución es
//! fija y la semilla solo cambia el botín. Los disparos y los bots usan una malla fina (`MallaSuelo`) en vez de la
//! rejilla de 2 m, que se hunde en esa zona.

use super::base::{
    botin_de_sitios, indices, paredes_del_borde, punto, rejillas, Area, Pieza, Salida, Tormenta,
};
use super::datos::{
    CASTILLO_BLOCK, CASTILLO_BONETE, CASTILLO_ORANGE, CASTILLO_PURPLE, CASTILLO_SITE, CASTILLO_T1,
    CASTILLO_TEAL,
};
use super::{Escenario, IdEscenario, Suelo};
use crate::espacial::{IndiceColisiones, Meta, RejillaExclusion};
use crate::formas::tronco;
use crate::huella::{AHuella, Valor};
use crate::props::{Instancia, Props};
use crate::valle_datos::{superficie as surface, CELL_SIZE, GRID_SIZE, WATER_LEVEL, WORLD_HALF};
use cocora_math::{js, Mulberry32};
use std::f64::consts::PI;
use std::sync::OnceLock;

/// `CASTILLO_Y`: altura de la calle (m).
pub const CASTILLO_Y: f64 = 16.0;
/// `CASTILLO_HALF`: medio lado del área jugable (x, z).
const HALF_X: f64 = 116.0;
const HALF_Z: f64 = 170.0;
/// `CASTILLO_GROUND_HALF`
const GROUND_HALF: f64 = 210.0;
/// `CASTILLO_CHUNK`: lado de los trozos del modelo.
const CHUNK: f64 = 240.0;
// `CASTILLO_H`: alturas sobre la calle (pie de la muralla y cada plataforma).
const H_HILL: f64 = 6.0;
const H_T1: f64 = 14.0;
const H_ORANGE: f64 = 19.0;
const H_TEAL: f64 = 19.5;
const H_PURPLE: f64 = 24.5;
const H_BONETE: f64 = 33.5;
const H_BLOCK: f64 = 17.6;
/// `BATTER`: talud de las murallas.
const BATTER: f64 = 0.17;
const PARAPET_W: f64 = 1.05;
const PARAPET_H: f64 = 1.3;
/// `RAMP_LANDING`
const RAMP_LANDING: f64 = 3.5;
/// `MOVEMENT_CONFIG.maxStepHeight` y `maxWalkableSlope` (los mismos de `cocora-sim`).
const MAX_STEP_HEIGHT: f64 = 0.45;
const MAX_WALKABLE_SLOPE: f64 = 1.75;

type P2 = [f64; 2];

/// Un anillo de la planta, en [x, n] (x al este, n al norte; en el mundo z = −n).
struct Plataforma {
    ring: Vec<P2>,
    base: f64,
    top: f64,
    cannons: bool,
    gap_every: Option<f64>,
    gap: Option<f64>,
}

/// `CASTILLO_TIERS`, de abajo arriba: t1, orange, teal, purple, bonete y block.
fn plataformas() -> &'static [Plataforma] {
    static T: OnceLock<Vec<Plataforma>> = OnceLock::new();
    T.get_or_init(|| {
        let mut orange = CASTILLO_ORANGE[..3].to_vec();
        orange.push([-30.2, -52.0]);
        let teal: Vec<P2> = CASTILLO_TEAL
            .iter()
            .copied()
            .filter(|p| !(p[0] == -20.2 && p[1] == 59.6))
            .collect();
        let p = |ring, base, top, cannons, gap_every, gap| Plataforma {
            ring,
            base,
            top,
            cannons,
            gap_every,
            gap,
        };
        vec![
            p(CASTILLO_T1.to_vec(), H_HILL, H_T1, true, None, None),
            p(orange, H_T1, H_ORANGE, true, None, None),
            p(teal, H_T1, H_TEAL, true, None, None),
            p(CASTILLO_PURPLE.to_vec(), H_T1, H_PURPLE, true, None, None),
            p(
                CASTILLO_BONETE.to_vec(),
                H_PURPLE,
                H_BONETE,
                false,
                Some(3.6),
                Some(0.9),
            ),
            p(
                CASTILLO_BLOCK.to_vec(),
                H_T1,
                H_BLOCK,
                false,
                Some(4.0),
                None,
            ),
        ]
    })
}

/// Una rampa de `a` a `b` ([x, n, alto]); `gate` es el hueco que abre en el pretil [x, n, radio].
struct Rampa {
    a: [f64; 3],
    b: [f64; 3],
    w: f64,
    access: bool,
    gate: Option<[f64; 3]>,
}

const fn rampa(a: [f64; 3], b: [f64; 3], w: f64, access: bool, gate: Option<[f64; 3]>) -> Rampa {
    Rampa {
        a,
        b,
        w,
        access,
        gate,
    }
}

/// `CASTILLO_RAMPS`
const RAMPAS: [Rampa; 9] = [
    rampa([-104.0, -56.4, 0.0], [-82.0, -57.7, 1.2], 6.8, true, None),
    rampa([-82.0, -57.7, 1.2], [-69.5, -27.4, 5.2], 6.8, true, None),
    rampa([-69.5, -27.4, 5.2], [-59.7, -27.4, 6.4], 6.8, true, None),
    rampa(
        [-59.7, -27.4, 6.4],
        [-42.5, -70.0, 14.0],
        6.8,
        true,
        Some([-40.5, -68.5, 4.6]),
    ),
    rampa(
        [-27.05, -97.1, 14.0],
        [-31.65, -73.4, 19.0],
        6.0,
        false,
        Some([-28.6, -73.5, 3.6]),
    ),
    rampa(
        [-26.9, -72.0, 19.0],
        [-26.9, -56.0, 24.5],
        6.4,
        false,
        Some([-24.0, -55.5, 3.8]),
    ),
    rampa(
        [34.0, -53.5, 24.5],
        [-8.0, -53.5, 33.5],
        4.5,
        false,
        Some([-7.5, -55.6, 3.6]),
    ),
    rampa(
        [-37.1, 2.0, 14.0],
        [-37.1, 24.0, 19.5],
        4.0,
        false,
        Some([-35.4, 22.6, 3.4]),
    ),
    rampa(
        [18.6, -105.7, 14.0],
        [45.3, -62.2, 24.5],
        4.0,
        false,
        Some([44.2, -61.2, 3.4]),
    ),
];

// ---------- Geometría de planta ----------

/// `inRing`
fn dentro(x: f64, n: f64, r: &[P2]) -> bool {
    let mut c = false;
    let mut j = r.len() - 1;
    for i in 0..r.len() {
        if (r[i][1] > n) != (r[j][1] > n)
            && x < ((r[j][0] - r[i][0]) * (n - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]
        {
            c = !c;
        }
        j = i;
    }
    c
}

/// `x || 1` de JS.
fn o_uno(x: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        1.0
    } else {
        x
    }
}

/// `offsetRing`: corre un anillo hacia afuera (d > 0) o adentro (d < 0), con el inglete limitado.
fn correr(r: &[P2], d: f64) -> Vec<P2> {
    let n = r.len();
    (0..n)
        .map(|i| {
            let (p, a, b) = (r[i], r[(i + n - 1) % n], r[(i + 1) % n]);
            let e1 = [p[0] - a[0], p[1] - a[1]];
            let e2 = [b[0] - p[0], b[1] - p[1]];
            let l1 = o_uno(js::hypot(&[e1[0], e1[1]]));
            let l2 = o_uno(js::hypot(&[e2[0], e2[1]]));
            let n1 = [e1[1] / l1, -e1[0] / l1];
            let n2 = [e2[1] / l2, -e2[0] / l2];
            let k = js::max(0.35, 1.0 + n1[0] * n2[0] + n1[1] * n2[1]);
            [
                p[0] + ((n1[0] + n2[0]) / k) * d,
                p[1] + ((n1[1] + n2[1]) / k) * d,
            ]
        })
        .collect()
}

/// `distToRing`
fn distancia(x: f64, n: f64, r: &[P2]) -> f64 {
    let mut best = f64::INFINITY;
    let mut j = r.len() - 1;
    for i in 0..r.len() {
        let (ax, an) = (r[j][0], r[j][1]);
        let (dx, dn) = (r[i][0] - ax, r[i][1] - an);
        let t = js::max(
            0.0,
            js::min(
                1.0,
                ((x - ax) * dx + (n - an) * dn) / o_uno(dx * dx + dn * dn),
            ),
        );
        let d = js::hypot(&[x - ax - dx * t, n - an - dn * t]);
        if d < best {
            best = d;
        }
        j = i;
    }
    best
}

/// `onRamp`: posición a lo largo (0 en `a`, 1 en `b`), o `None` fuera (con `pad` de margen).
fn en_rampa(r: &Rampa, x: f64, n: f64, pad: f64) -> Option<f64> {
    let (dx, dn) = (r.b[0] - r.a[0], r.b[1] - r.a[1]);
    let len = js::hypot(&[dx, dn]);
    let t = ((x - r.a[0]) * dx + (n - r.a[1]) * dn) / (len * len);
    let side = js::abs((x - r.a[0]) * dn - (n - r.a[1]) * dx) / len;
    if t < -pad / len || t > 1.0 + pad / len || side > r.w / 2.0 + pad {
        return None;
    }
    Some(t)
}

/// `rampHeight`
fn alto_rampa(r: &Rampa, t: f64) -> f64 {
    let len = js::hypot(&[r.b[0] - r.a[0], r.b[1] - r.a[1]]);
    let k = if r.access {
        t
    } else {
        (t * len) / (len - RAMP_LANDING)
    };
    r.a[2] + (r.b[2] - r.a[2]) * js::max(0.0, js::min(1.0, k))
}

/// `inRampZone`
fn en_zona_de_rampa(x: f64, n: f64, pad: f64) -> bool {
    RAMPAS.iter().any(|r| {
        en_rampa(r, x, n, pad).is_some()
            || r.gate
                .is_some_and(|g| js::hypot(&[x - g[0], n - g[1]]) < g[2] + pad)
    })
}

/// `T1_BASE`: pie de la muralla del recinto bajo.
fn base_t1() -> &'static [P2] {
    static T: OnceLock<Vec<P2>> = OnceLock::new();
    T.get_or_init(|| correr(&CASTILLO_T1, (H_T1 - H_HILL) * BATTER))
}

/// `castilloHill`: la ladera de césped.
fn ladera(x: f64, n: f64) -> f64 {
    if dentro(x, n, base_t1()) {
        return H_HILL;
    }
    if !dentro(x, n, &CASTILLO_SITE) {
        return 0.0;
    }
    let d1 = js::max(0.0, distancia(x, n, &CASTILLO_SITE) - 3.0);
    let d2 = distancia(x, n, base_t1());
    let t = d1 / o_uno(d1 + d2);
    H_HILL * t * t * (3.0 - 2.0 * t)
}

// ---------- Rejilla de alturas ----------
const STEP: f64 = 0.5;
const GX0: f64 = -126.0;
const GN0: f64 = -180.0;
const GW: usize = 505;
const GH: usize = 721;

/// `Math.ceil`/`floor` de un índice de nudo, recortado a `[0, tope)`.
fn desde(v: f64) -> usize {
    js::max(0.0, js::ceil(v)) as usize
}
fn hasta(v: f64, tope: usize) -> i64 {
    js::min(tope as f64 - 1.0, js::floor(v)) as i64
}

/// `fillRing`: los nudos de la rejilla que caen dentro del anillo.
fn rellenar(ring: &[P2], mut f: impl FnMut(usize, f64, f64)) {
    let (mut n0, mut n1) = (f64::INFINITY, f64::NEG_INFINITY);
    for p in ring {
        n0 = js::min(n0, p[1]);
        n1 = js::max(n1, p[1]);
    }
    let (j0, j1) = (desde((n0 - GN0) / STEP), hasta((n1 - GN0) / STEP, GH));
    let mut xs: Vec<f64> = Vec::new();
    for j in (j0 as i64)..=j1 {
        let n = GN0 + j as f64 * STEP + 1e-4;
        xs.clear();
        let mut k = ring.len() - 1;
        for i in 0..ring.len() {
            let (a, b) = (ring[k], ring[i]);
            if (a[1] > n) != (b[1] > n) {
                xs.push(a[0] + ((n - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
            }
            k = i;
        }
        xs.sort_by(f64::total_cmp);
        let mut s = 0;
        while s + 1 < xs.len() {
            let i0 = desde((xs[s] - GX0) / STEP);
            let i1 = hasta((xs[s + 1] - GX0) / STEP, GW);
            for i in (i0 as i64)..=i1 {
                f(j as usize * GW + i as usize, GX0 + i as f64 * STEP, n);
            }
            s += 2;
        }
    }
}

/// `castilloGrid`: piso (sin pretil) y pretil de cada nudo, en metros sobre la calle.
struct Rejilla {
    floor: Vec<f32>,
    wall: Vec<bool>,
}

impl Rejilla {
    /// Alto de un nudo, con su pretil.
    fn nudo(&self, k: usize) -> f64 {
        f64::from(self.floor[k]) + if self.wall[k] { PARAPET_H } else { 0.0 }
    }
}

fn rejilla() -> &'static Rejilla {
    static R: OnceLock<Rejilla> = OnceLock::new();
    R.get_or_init(armar_rejilla)
}

fn armar_rejilla() -> Rejilla {
    let mut floor = vec![0.0f32; GW * GH];
    let mut wall = vec![false; GW * GH];
    // Ladera: la función exacta cada 2 m y, entre medias, interpolada
    const C: f64 = 2.0;
    let cw = js::ceil((GW - 1) as f64 * STEP / C) as usize + 2;
    let ch = js::ceil((GH - 1) as f64 * STEP / C) as usize + 2;
    let mut coarse = vec![0.0f32; cw * ch];
    for j in 0..ch {
        for i in 0..cw {
            coarse[j * cw + i] = ladera(GX0 + i as f64 * C, GN0 + j as f64 * C) as f32;
        }
    }
    rellenar(&CASTILLO_SITE, |k, x, n| {
        let (fx, fnn) = ((x - GX0) / C, (n - GN0) / C);
        let (i, j) = (js::floor(fx), js::floor(fnn));
        let (u, v) = (fx - i, fnn - j);
        let q = j as usize * cw + i as usize;
        let c = |q: usize| f64::from(coarse[q]);
        floor[k] = ((c(q) * (1.0 - u) + c(q + 1) * u) * (1.0 - v)
            + (c(q + cw) * (1.0 - u) + c(q + cw + 1) * u) * v) as f32;
    });
    for tier in plataformas() {
        let rise = tier.top - tier.base;
        // talud en dos escalones
        for s in [2.0, 1.0] {
            let h = tier.base + rise * (1.0 - s / 3.0);
            rellenar(&correr(&tier.ring, rise * BATTER * (s / 3.0)), |k, _, _| {
                if f64::from(floor[k]) < h {
                    floor[k] = h as f32;
                }
            });
        }
        rellenar(&tier.ring, |k, _, _| {
            floor[k] = tier.top as f32;
            wall[k] = true;
        });
        rellenar(&correr(&tier.ring, -PARAPET_W), |k, _, _| wall[k] = false);
    }
    for r in &RAMPAS {
        let pad = r.w / 2.0 + 6.0;
        let i0 = js::max(0.0, js::floor((js::min(r.a[0], r.b[0]) - pad - GX0) / STEP)) as usize;
        let i1 = js::min(
            GW as f64 - 1.0,
            js::ceil((js::max(r.a[0], r.b[0]) + pad - GX0) / STEP),
        ) as usize;
        let j0 = js::max(0.0, js::floor((js::min(r.a[1], r.b[1]) - pad - GN0) / STEP)) as usize;
        let j1 = js::min(
            GH as f64 - 1.0,
            js::ceil((js::max(r.a[1], r.b[1]) + pad - GN0) / STEP),
        ) as usize;
        for j in j0..=j1 {
            for i in i0..=i1 {
                let (x, n) = (GX0 + i as f64 * STEP, GN0 + j as f64 * STEP);
                let k = j * GW + i;
                // en los giros, un descanso redondo a la altura de cada punta
                for [px, pn, ph] in [r.a, r.b] {
                    if r.access
                        && js::hypot(&[x - px, n - pn]) <= r.w / 2.0
                        && f64::from(floor[k]) < ph
                    {
                        floor[k] = ph as f32;
                        wall[k] = false;
                    }
                }
                if let Some(t) = en_rampa(r, x, n, 0.0) {
                    let h = alto_rampa(r, t);
                    if f64::from(floor[k]) < h {
                        floor[k] = h as f32;
                    }
                    wall[k] = false;
                }
                if r.gate
                    .is_some_and(|g| js::hypot(&[x - g[0], n - g[1]]) < g[2])
                {
                    wall[k] = false;
                }
            }
        }
    }
    Rejilla { floor, wall }
}

/// `castilloHeight`: altura sobre la calle en un punto de la planta, con o sin pretil.
fn altura(x: f64, n: f64, con_pretil: bool) -> f64 {
    let (fx, fnn) = ((x - GX0) / STEP, (n - GN0) / STEP);
    if !(fx >= 0.0 && fnn >= 0.0 && fx < (GW - 1) as f64 && fnn < (GH - 1) as f64) {
        return 0.0;
    }
    let r = rejilla();
    let (i, j) = (js::floor(fx), js::floor(fnn));
    let (u, v) = (fx - i, fnn - j);
    let k = j as usize * GW + i as usize;
    let at = |q: usize| {
        f64::from(r.floor[q])
            + if con_pretil && r.wall[q] {
                PARAPET_H
            } else {
                0.0
            }
    };
    (at(k) * (1.0 - u) + at(k + 1) * u) * (1.0 - v)
        + (at(k + GW) * (1.0 - u) + at(k + GW + 1) * u) * v
}

/// `castilloTerrainAt`
pub(super) fn terreno(x: f64, z: f64) -> f64 {
    CASTILLO_Y + altura(x, -z, true)
}

/// `castilloReachable`: ¿se llega caminando desde la calle?
fn alcanzable(x: f64, n: f64) -> bool {
    static VISTOS: OnceLock<Vec<bool>> = OnceLock::new();
    let seen = VISTOS.get_or_init(|| {
        let r = rejilla();
        let mut seen = vec![false; GW * GH];
        let mut queue = vec![0usize];
        seen[0] = true;
        while let Some(k) = queue.pop() {
            let (i, j) = ((k % GW) as i64, (k / GW) as i64);
            for (di, dj) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                let (a, b) = (i + di, j + dj);
                if a < 0 || b < 0 || a >= GW as i64 || b >= GH as i64 {
                    continue;
                }
                let q = b as usize * GW + a as usize;
                let rise = r.nudo(q) - r.nudo(k);
                if !seen[q] && (rise <= MAX_STEP_HEIGHT || rise / STEP <= MAX_WALKABLE_SLOPE) {
                    seen[q] = true;
                    queue.push(q);
                }
            }
        }
        seen
    });
    let (i, j) = (js::round((x - GX0) / STEP), js::round((n - GN0) / STEP));
    i >= 0.0 && j >= 0.0 && i < GW as f64 && j < GH as f64 && seen[j as usize * GW + i as usize]
}

/// `flatAt`: la altura si hay piso llano y libre de pretil alrededor.
fn llano(x: f64, n: f64, r: f64) -> Option<f64> {
    let h = altura(x, n, true);
    for a in 0..8 {
        let ang = f64::from(a) * 0.785;
        let q = altura(x + js::cos(ang) * r, n + js::sin(ang) * r, true);
        if js::abs(q - h) > 0.12 {
            return None;
        }
    }
    Some(h)
}

// ---------- Pretiles: sitios de cañón (los merlones son del dibujo) ----------

/// `parapetMargins`
fn margenes(ring: &[P2], i: usize) -> [f64; 2] {
    let n = ring.len();
    let at = |k: usize| {
        let (a, p, b) = (ring[(k + n - 1) % n], ring[k], ring[(k + 1) % n]);
        let e1 = [p[0] - a[0], p[1] - a[1]];
        let e2 = [b[0] - p[0], b[1] - p[1]];
        let inner = PI - js::atan2(e1[0] * e2[1] - e1[1] * e2[0], e1[0] * e2[0] + e1[1] * e2[1]);
        if inner < PI / 2.0 {
            js::min(3.0, 1.0 / js::tan(inner) + 0.05)
        } else {
            0.15
        }
    };
    [at(i), at((i + 1) % n)]
}

/// Un sitio de cañón tras una cañonera.
#[derive(Clone, Copy)]
struct Sitio {
    x: f64,
    n: f64,
    h: f64,
    ang: f64,
    len: f64,
}

/// Los `spots` de `parapetPieces(tier)`.
fn sitios_de_canon(tier: &Plataforma) -> Vec<Sitio> {
    let ring = &tier.ring;
    let gap_every = tier.gap_every.unwrap_or(5.2);
    let gap = tier.gap.unwrap_or(1.25);
    let mut spots = Vec::new();
    for i in 0..ring.len() {
        let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
        let len = js::hypot(&[b[0] - a[0], b[1] - a[1]]);
        if len < 2.2 {
            continue;
        }
        let (dx, dn) = ((b[0] - a[0]) / len, (b[1] - a[1]) / len);
        let (ix, inn) = (-dn, dx);
        let count = js::max(1.0, js::round(len / gap_every));
        let seg = len / count;
        let [m0, m1] = margenes(ring, i);
        for k in 0..count as usize {
            let kf = k as f64;
            let s0 = kf * seg + if k == 0 { m0 } else { gap / 2.0 };
            let s1 = (kf + 1.0) * seg - if kf == count - 1.0 { m1 } else { gap / 2.0 };
            if s1 - s0 < 0.6 {
                continue;
            }
            if tier.cannons && k > 0 && len > 9.0 {
                spots.push(Sitio {
                    x: a[0] + dx * kf * seg + ix * 2.6,
                    n: a[1] + dn * kf * seg + inn * 2.6,
                    h: tier.top,
                    ang: js::atan2(-inn, -ix),
                    len,
                });
            }
        }
    }
    spots
}

// ---------- Objetos ----------

/// Un objeto de `castilloProps` (lo que choca; las medidas del dibujo no entran).
struct Objeto {
    kind: &'static str,
    x: f64,
    n: f64,
    h: f64,
    /// Plantas: escala y giro.
    scale: f64,
    rot_y: f64,
    /// Muros: a lo largo de n.
    along_n: bool,
    /// La casa del castellano: ancho, fondo y alto.
    casa: [f64; 3],
}

impl Objeto {
    fn nuevo(kind: &'static str, x: f64, n: f64, h: f64) -> Objeto {
        Objeto {
            kind,
            x,
            n,
            h,
            scale: 1.0,
            rot_y: 0.0,
            along_n: false,
            casa: [0.0; 3],
        }
    }
    fn es_planta(&self) -> bool {
        matches!(self.kind, "palma" | "platano" | "mata")
    }
}

fn objetos() -> &'static [Objeto] {
    static O: OnceLock<Vec<Objeto>> = OnceLock::new();
    O.get_or_init(armar_objetos)
}

fn armar_objetos() -> Vec<Objeto> {
    let mut out: Vec<Objeto> = Vec::new();
    let mut azar = Mulberry32::new(1657);
    let mut rnd = move || azar.next_f64();
    let tiers = plataformas();
    let (t1, teal, purple, bonete) = (&tiers[0], &tiers[2], &tiers[3], &tiers[4]);
    // Garitas en las esquinas salientes
    for (tier, max) in [(t1, 9), (purple, 3), (bonete, 2), (teal, 2)] {
        let ring = &tier.ring;
        let n = ring.len();
        let inner = correr(ring, -0.45);
        let mut picks: Vec<(usize, f64)> = Vec::new();
        for i in 0..n {
            let (a, p, b) = (ring[(i + n - 1) % n], ring[i], ring[(i + 1) % n]);
            let e1 = [p[0] - a[0], p[1] - a[1]];
            let e2 = [b[0] - p[0], b[1] - p[1]];
            let ang = js::atan2(e1[0] * e2[1] - e1[1] * e2[0], e1[0] * e2[0] + e1[1] * e2[1]);
            if ang > 0.75
                && js::hypot(&[e1[0], e1[1]]) > 7.0
                && js::hypot(&[e2[0], e2[1]]) > 7.0
                && !en_zona_de_rampa(p[0], p[1], 3.0)
            {
                picks.push((i, ang));
            }
        }
        picks.sort_by(|u, v| v.1.total_cmp(&u.1));
        let mut used: Vec<P2> = Vec::new();
        for (i, _) in picks {
            let p = ring[i];
            if used.len() >= max
                || used
                    .iter()
                    .any(|q| js::hypot(&[q[0] - p[0], q[1] - p[1]]) < 24.0)
            {
                continue;
            }
            used.push(p);
            out.push(Objeto::nuevo("garita", inner[i][0], inner[i][1], tier.top));
        }
    }
    // Cañones tras las cañoneras, repartidos
    let mut spots: Vec<Sitio> = tiers.iter().flat_map(sitios_de_canon).collect();
    spots.sort_by(|a, b| b.len.total_cmp(&a.len).then_with(|| a.x.total_cmp(&b.x)));
    let mut cannons: Vec<Sitio> = Vec::new();
    for s in spots {
        if cannons.len() >= 26 {
            break;
        }
        // lejos de las rampas: junto a una, el cañón tapaba el pasillo
        if llano(s.x, s.n, 1.3) != Some(s.h)
            || en_zona_de_rampa(s.x, s.n, 5.5)
            || cannons
                .iter()
                .any(|q| js::hypot(&[q.x - s.x, q.n - s.n]) < 13.0)
        {
            continue;
        }
        cannons.push(s);
        let mut o = Objeto::nuevo("canon", s.x, s.n, s.h);
        o.rot_y = s.ang;
        out.push(o);
    }
    // Cima: casa del castellano y asta de la bandera
    let mut casa = Objeto::nuevo("casa", 13.0, -68.0, H_BONETE);
    casa.casa = [11.0, 6.0, 3.4];
    out.push(casa);
    out.push(Objeto::nuevo("asta", 25.0, -63.0, H_BONETE));
    // Monumento a Blas de Lezo, al pie de la rampa
    out.push(Objeto::nuevo("monumento", -96.0, -70.0, 0.0));
    // Cobertura en las plataformas
    let mut taken: Vec<P2> = out
        .iter()
        .filter(|p| p.kind != "garita")
        .map(|p| [p.x, p.n])
        .collect();
    let kinds = ["muro", "cajas", "muro", "barriles"];
    let mut placed = 0;
    let mut tries = 0;
    while tries < 6000 && placed < 46 {
        tries += 1;
        let x = -52.0 + rnd() * 152.0;
        let n = -152.0 + rnd() * 296.0;
        let Some(h) = llano(x, n, 3.2) else {
            continue;
        };
        if h < H_T1 - 0.01
            || en_zona_de_rampa(x, n, 4.5)
            || taken
                .iter()
                .any(|q| js::hypot(&[q[0] - x, q[1] - n]) < 10.0)
        {
            continue;
        }
        taken.push([x, n]);
        let mut o = Objeto::nuevo(
            kinds[placed % kinds.len()],
            js::to_fixed(x, 2),
            js::to_fixed(n, 2),
            h,
        );
        o.along_n = rnd() < 0.5;
        out.push(o);
        placed += 1;
    }
    // Vegetación: palmas y plátanos en la ladera y al pie del cerro, y arbustos de sigilo en la ladera
    let borde = correr(base_t1(), 3.5);
    /// Clase, cuántas, separación, escala mínima, margen de escala y a qué altura de ladera vale.
    type Siembra = (&'static str, usize, f64, f64, f64, fn(f64) -> bool);
    let donde: [Siembra; 3] = [
        ("palma", 46, 7.0, 0.8, 0.45, |_| true),
        ("platano", 26, 4.5, 0.8, 0.4, |h| h < 4.5),
        ("mata", 34, 4.0, 0.82, 0.5, |h| h > 0.4),
    ];
    for (kind, count, gap, scale_min, scale_range, vale) in donde {
        let (mut tries, mut k) = (0, 0);
        while tries < 6000 && k < count {
            tries += 1;
            let x = -104.0 + rnd() * 208.0;
            let n = -158.0 + rnd() * 316.0;
            if !dentro(x, n, &CASTILLO_SITE) || dentro(x, n, &borde) || en_zona_de_rampa(x, n, 5.0)
            {
                continue;
            }
            if !vale(ladera(x, n)) || taken.iter().any(|q| js::hypot(&[q[0] - x, q[1] - n]) < gap) {
                continue;
            }
            taken.push([x, n]);
            let mut o = Objeto::nuevo(
                kind,
                js::to_fixed(x, 2),
                js::to_fixed(n, 2),
                altura(x, n, true),
            );
            o.scale = js::to_fixed(scale_min + rnd() * scale_range, 2);
            // 6.28 y no TAU: es el número de `castilloProps`
            #[allow(clippy::approx_constant)]
            let giro = rnd() * 6.28;
            o.rot_y = js::to_fixed(giro, 2);
            out.push(o);
            k += 1;
        }
    }
    out
}

/// `addPropColliders`: lo que choca de cada objeto (el terreno ya trae murallas, pretiles y rampas).
fn colisiones_de_objetos(
    col: &mut IndiceColisiones,
    exclusion: &mut RejillaExclusion,
    arbustos: &mut RejillaExclusion,
) {
    for p in objetos() {
        let (y, z) = (CASTILLO_Y + p.h, -p.n);
        let meta = |col: &mut IndiceColisiones| {
            Some(col.nuevo_meta(Meta::Objeto(Valor::objeto([(
                "model",
                Valor::Texto(p.kind.to_string()),
            )]))))
        };
        let caja = |col: &mut IndiceColisiones,
                    [x0, x1, y0, y1, z0, z1]: [f64; 6],
                    pisable: bool,
                    tag: &'static str,
                    fina: bool| {
            let m = meta(col);
            col.agregar_caja(x0, x1, y0, y1, z0, z1, pisable, tag, m, fina);
        };
        match p.kind {
            "garita" | "canon" | "barriles" | "asta" => {
                let (r, alto) = match p.kind {
                    "garita" => (1.15, 4.2),
                    "canon" => (0.85, 1.15),
                    "barriles" => (0.95, 1.05),
                    _ => (0.16, 15.0),
                };
                let m = meta(col);
                col.agregar_cilindro(p.x, z, r, y, y + alto, "scenario_prop", m);
            }
            "palma" | "platano" => {
                // el tronco, donde está en el modelo, con las etiquetas del valle
                let palm = p.kind == "palma";
                let especie = if palm { "junglePalms" } else { "plantains" };
                let t = tronco(especie, p.x, z, p.scale, p.rot_y);
                let alto = if palm { 11.0 } else { 3.2 };
                let tag = if palm { "palm_trunk" } else { "tree_trunk" };
                col.agregar_cilindro(t.x, t.z, t.r, y - 0.25, y + alto * p.scale, tag, None);
            }
            "mata" => arbustos.registrar(p.x, z, 1.38),
            "muro" => {
                let (hx, hz) = if p.along_n { (0.45, 1.7) } else { (1.7, 0.45) };
                let b = [p.x - hx, p.x + hx, y, y + 1.15, z - hz, z + hz];
                caja(col, b, true, "scenario_prop", true);
            }
            "cajas" => {
                let b = [p.x - 1.15, p.x + 0.05, y, y + 1.2, z - 0.6, z + 0.6];
                caja(col, b, true, "scenario_prop", true);
                let b = [p.x + 0.1, p.x + 1.1, y, y + 1.9, z - 0.5, z + 0.5];
                caja(col, b, true, "scenario_prop", true);
            }
            "casa" => {
                let [w, d, alto] = p.casa;
                let b = [
                    p.x - w / 2.0,
                    p.x + w / 2.0,
                    y,
                    y + alto + 1.9,
                    z - d / 2.0,
                    z + d / 2.0,
                ];
                caja(col, b, false, "scenario_house", false);
            }
            "monumento" => {
                let b = [p.x - 2.6, p.x + 2.6, y, y + 0.65, z - 2.6, z + 2.6];
                caja(col, b, true, "scenario_prop", true);
                let b = [p.x - 1.6, p.x + 1.6, y, y + 7.6, z - 1.6, z + 1.6];
                caja(col, b, false, "scenario_house", false);
            }
            otro => unreachable!("objeto del castillo sin choque: {otro}"),
        }
        exclusion.registrar(p.x, z, if p.es_planta() { 1.25 } else { 1.6 });
    }
}

/// Un punto de la planta con su altura.
#[derive(Clone, Copy)]
struct Punto {
    x: f64,
    n: f64,
}

/// `spreadSpots`: sitios llanos y libres, los más separados entre sí.
fn repartir(
    step: f64,
    count: usize,
    vale: impl Fn(f64, f64, f64) -> bool,
    semilla: u32,
) -> Vec<Punto> {
    let mut azar = Mulberry32::new(semilla);
    let mut rnd = move || azar.next_f64();
    let props = objetos();
    let mut cand: Vec<Punto> = Vec::new();
    let mut n = -HALF_Z + 8.0;
    while n <= HALF_Z - 8.0 {
        let mut x = -HALF_X + 8.0;
        while x <= HALF_X - 8.0 {
            let px = x + (rnd() - 0.5) * step * 0.6;
            let pn = n + (rnd() - 0.5) * step * 0.6;
            x += step;
            let Some(h) = llano(px, pn, 1.4) else {
                continue;
            };
            // la plataforma pequeña del sur no tiene subida: nada va ahí arriba
            if js::abs(h - H_BLOCK) < 0.01
                || !alcanzable(px, pn)
                || !vale(px, pn, h)
                || props.iter().any(|p| js::hypot(&[p.x - px, p.n - pn]) < 2.6)
            {
                continue;
            }
            cand.push(Punto { x: px, n: pn });
        }
        n += step;
    }
    let mut out = vec![cand[0]];
    let mut best: Vec<f64> = cand
        .iter()
        .map(|c| js::hypot(&[c.x - cand[0].x, c.n - cand[0].n]))
        .collect();
    while out.len() < count && out.len() < cand.len() {
        let mut pick = 0;
        for i in 1..cand.len() {
            if best[i] > best[pick] {
                pick = i;
            }
        }
        out.push(cand[pick]);
        for i in 0..cand.len() {
            best[i] = js::min(
                best[i],
                js::hypot(&[cand[i].x - cand[pick].x, cand[i].n - cand[pick].n]),
            );
        }
    }
    out
}

/// `castilloSpawnPoints`: reaparición en la calle, el recinto bajo y las plataformas, mirando a la cima.
fn salidas() -> Vec<Salida> {
    let top = [13.0, -75.0];
    repartir(9.0, 26, |_, _, h| h < 0.3 || h >= H_T1 - 0.01, 31)
        .into_iter()
        .map(|p| Salida {
            x: p.x,
            z: -p.n,
            yaw: js::atan2(-(top[0] - p.x), top[1] - p.n),
        })
        .collect()
}

/// `teamSlotsNear`: los llanos más cercanos a la base, al nivel del recinto bajo.
fn puestos_cerca(base: [f64; 2], yaw: f64) -> Vec<Salida> {
    let [bx, bz] = base;
    let mut out: Vec<Salida> = Vec::new();
    let mut dn = -14.0;
    while dn <= 14.0 {
        let mut dx = -14.0;
        while dx <= 14.0 {
            let (x, n) = (bx + dx, -bz + dn);
            dx += 1.8;
            if llano(x, n, 0.9) == Some(H_T1)
                && alcanzable(x, n)
                && !en_zona_de_rampa(x, n, 1.0)
                && !objetos()
                    .iter()
                    .any(|p| js::hypot(&[p.x - x, p.n - n]) < 2.2)
            {
                out.push(Salida { x, z: -n, yaw });
            }
        }
        dn += 1.8;
    }
    out.sort_by(|a, b| {
        js::hypot(&[a.x - bx, a.z - bz]).total_cmp(&js::hypot(&[b.x - bx, b.z - bz]))
    });
    out.truncate(20);
    out
}

/// `surfaceAt`
fn superficie(x: f64, z: f64) -> u8 {
    let n = -z;
    if dentro(x, n, &CASTILLO_T1) {
        return surface::TOWN_COBBLESTONE;
    }
    if dentro(x, n, &CASTILLO_SITE) && !en_zona_de_rampa(x, n, 0.0) {
        return surface::GRASS_VALLEY;
    }
    surface::TOWN_COBBLESTONE
}

/// El suelo fino del castillo: `map.collisionMesh` y `map.physicsHeightGrid`. Lo usan los rayos y la malla de los bots.
#[derive(Clone, Debug, PartialEq)]
pub struct MallaSuelo {
    /// `collisionMesh.positions` (`x y z`, en el mundo).
    pub posiciones: Vec<f32>,
    pub indices: Vec<u32>,
    /// `collisionMesh.area`: `[min_x, max_x, min_z, max_z]`; ahí el terreno de 2 m sobra.
    pub area: [f64; 4],
    /// `physicsHeightGrid`: la rejilla de 2 m hundida bajo la calle en esa zona.
    pub alturas: Vec<f32>,
}

impl MallaSuelo {
    fn valor(&self) -> Valor {
        let [min_x, max_x, min_z, max_z] = self.area;
        Valor::objeto([
            ("positions", Valor::tipado_f32(&self.posiciones)),
            ("indices", Valor::tipado_u32(&self.indices)),
            (
                "area",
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

/// `castilloCollisionMesh` y la rejilla hundida.
fn malla(alturas: &[f32]) -> MallaSuelo {
    let area = [
        GX0,
        GX0 + (GW - 1) as f64 * STEP,
        -(GN0 + (GH - 1) as f64 * STEP),
        -GN0,
    ];
    let r = rejilla();
    let at = |i: usize, j: usize| r.nudo(j * GW + i);
    let mut pos: Vec<f32> = Vec::new();
    let mut idx: Vec<u32> = Vec::new();
    let mut ids = vec![u32::MAX; GW * GH];
    let mut vert = |i: usize, j: usize, pos: &mut Vec<f32>| {
        let k = j * GW + i;
        if ids[k] == u32::MAX {
            ids[k] = (pos.len() / 3) as u32;
            pos.extend([
                (GX0 + i as f64 * STEP) as f32,
                (CASTILLO_Y + at(i, j)) as f32,
                (-(GN0 + j as f64 * STEP)) as f32,
            ]);
        }
        ids[k]
    };
    let mut quad = |i0: usize, j0: usize, i1: usize, j1: usize| {
        let a = vert(i0, j0, &mut pos);
        let b = vert(i1, j0, &mut pos);
        let c = vert(i1, j1, &mut pos);
        let d = vert(i0, j1, &mut pos);
        idx.extend([a, b, c, a, c, d]);
    };
    const B: usize = 4;
    let mut j = 0;
    while j + B < GH {
        let mut i = 0;
        while i + B < GW {
            let (h00, h10, h01, h11) = (at(i, j), at(i + B, j), at(i, j + B), at(i + B, j + B));
            let mut flat = true;
            let mut v = 0;
            while v <= B && flat {
                let mut u = 0;
                while u <= B && flat {
                    let (fu, fv) = (u as f64 / B as f64, v as f64 / B as f64);
                    // los dos triángulos del bloque comparten la diagonal 00–11
                    let plane = if fu >= fv {
                        h00 + (h10 - h00) * fu + (h11 - h10) * fv
                    } else {
                        h00 + (h01 - h00) * fv + (h11 - h01) * fu
                    };
                    if js::abs(at(i + u, j + v) - plane) > 0.06 {
                        flat = false;
                    }
                    u += 1;
                }
                v += 1;
            }
            if flat {
                quad(i, j, i + B, j + B);
            } else {
                for v in 0..B {
                    for u in 0..B {
                        quad(i + u, j + v, i + u + 1, j + v + 1);
                    }
                }
            }
            i += B;
        }
        j += B;
    }
    let mut hundida = alturas.to_vec();
    let celdas = GRID_SIZE as usize;
    for gz in 0..=celdas {
        for gx in 0..=celdas {
            let x = gx as f64 * CELL_SIZE - WORLD_HALF;
            let z = gz as f64 * CELL_SIZE - WORLD_HALF;
            if x > area[0] && x < area[1] && z > area[2] && z < area[3] {
                hundida[gz * (celdas + 1) + gx] = (CASTILLO_Y - 0.5) as f32;
            }
        }
    }
    MallaSuelo {
        posiciones: pos,
        indices: idx,
        area,
        alturas: hundida,
    }
}

/// `generateCastilloSteps(seed)`
pub(super) fn generar(seed: f64) -> Escenario {
    let (alturas, superficies) = rejillas(terreno, superficie);
    let (mut col, mut exclusion, mut arbustos) = indices();
    colisiones_de_objetos(&mut col, &mut exclusion, &mut arbustos);
    paredes_del_borde(
        &mut col,
        &[
            [-HALF_X - 2.0, -HALF_X, -HALF_Z - 2.0, HALF_Z + 2.0],
            [HALF_X, HALF_X + 2.0, -HALF_Z - 2.0, HALF_Z + 2.0],
            [-HALF_X - 2.0, HALF_X + 2.0, -HALF_Z - 2.0, -HALF_Z],
            [-HALF_X - 2.0, HALF_X + 2.0, HALF_Z, HALF_Z + 2.0],
        ],
        CASTILLO_Y,
    );

    // Botín: sitios fijos repartidos; la semilla elige cuáles
    let mut rng = Mulberry32::new(js::to_uint32(seed * 7.0 + 1741.0));
    let sitios: Vec<P2> = repartir(6.0, 110, |_, _, _| true, 53)
        .iter()
        .map(|p| [p.x, -p.n])
        .collect();
    let botin = botin_de_sitios(&sitios, &mut rng, terreno);

    let mut props = Props::default();
    for p in objetos().iter().filter(|p| p.es_planta()) {
        let lista = match p.kind {
            "palma" => &mut props.jungle_palms,
            "platano" => &mut props.plantains,
            _ => &mut props.stealth_bushes,
        };
        lista.push(Instancia {
            x: p.x,
            y: CASTILLO_Y + p.h,
            z: -p.n,
            scale: p.scale,
            rot_y: p.rot_y,
        });
    }

    let area = Area {
        min_x: -HALF_X,
        max_x: HALF_X,
        min_z: -HALF_Z,
        max_z: HALF_Z,
    };
    let bases = [[12.0, -98.0], [-4.0, 128.0]];
    let puestos = [puestos_cerca(bases[0], PI), puestos_cerca(bases[1], 0.0)];
    let salidas = salidas();
    let piezas: Vec<Pieza> = [-1.0, 0.0]
        .into_iter()
        .flat_map(|i| {
            [-1.0, 0.0].into_iter().map(move |j| Pieza {
                model: format!("castillo_{i}_{j}"),
                x: (i + 0.5) * CHUNK,
                z: (j + 0.5) * CHUNK,
                yaw: 0.0,
                y: Some(CASTILLO_Y),
            })
        })
        .collect();
    let malla = malla(&alturas);
    let t = |s: &str| Valor::Texto(s.to_string());
    let datos = vec![
        ("groundHalf", Valor::Num(GROUND_HALF)),
        ("drawGround", Valor::Bool(false)),
        ("physicsHeightGrid", Valor::tipado_f32(&malla.alturas)),
        ("collisionMesh", malla.valor()),
        ("groundStyle", t("castillo")),
        ("groundCover", Valor::Bool(false)),
        ("plantProps", Valor::Bool(true)),
        ("biome", t("ocean")),
        ("seaLevel", Valor::Num(WATER_LEVEL)),
        ("fenceStyle", t("none")),
        ("spawnPoints", salidas.valor()),
        (
            "teamBases",
            Valor::objeto([
                ("A", punto(bases[0][0], bases[0][1])),
                ("B", punto(bases[1][0], bases[1][1])),
            ]),
        ),
        (
            "teamSlots",
            Valor::objeto([("A", puestos[0].valor()), ("B", puestos[1].valor())]),
        ),
        ("scenarioPieces", piezas.valor()),
    ];
    Escenario {
        id: IdEscenario::Castillo,
        seed,
        alturas,
        superficies,
        colisiones: col,
        exclusion,
        arbustos,
        botin,
        area,
        tormenta: Tormenta::nueva(area),
        suelo: Suelo::Castillo,
        doors: Valor::Arreglo(Vec::new()),
        windows: Valor::Arreglo(Vec::new()),
        ventanas: Vec::new(),
        puertas: Vec::new(),
        vidrios: Vec::new(),
        contenedores: Vec::new(),
        salidas,
        bases,
        puestos: Some(puestos),
        props,
        malla: Some(malla),
        datos,
    }
}
