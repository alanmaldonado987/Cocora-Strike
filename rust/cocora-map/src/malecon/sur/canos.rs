//! Caños de la Zona Sur tierra adentro (`shared/map/maleconSouthLayout.js`): su cauce serpenteante
//! (`SOUTH_CANAL_COURSE`), las orillas gastadas por el agua, el brazo norte de la Campiña y el redondeo de la punta donde
//! se separa.

use super::datos::constantes_sur;
use cocora_math::js;
use std::sync::OnceLock;

/// `FORK_FILLET_R` (no se exporta de maleconSouthLayout.js: copiado).
const FORK_FILLET_R: f64 = 12.0;
/// El 6,28 de `bankWear` (JS usa ese número, no 2π).
#[allow(clippy::approx_constant)]
const VUELTA: f64 = 6.28;
/// `FORK_CALM` (no se exporta: copiado): donde la Campiña se abre en dos, `[off, ancho]`.
const FORK_CALM: [f64; 2] = [276.0, 40.0];

/// Un caño de `SOUTH_CANALS` o un brazo de `SOUTH_CANAL_BRANCHES` (lo que devuelve `southCanalInland`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cauce {
    Cano(usize),
    Rama(usize),
}

impl Cauce {
    /// `c.id`
    pub fn id(self) -> &'static str {
        let s = constantes_sur();
        match self {
            Cauce::Cano(i) => &s.canos[i].id,
            Cauce::Rama(i) => &s.ramas[i].id,
        }
    }

    /// `c.cx`
    pub fn cx(self) -> f64 {
        let s = constantes_sur();
        match self {
            Cauce::Cano(i) => s.canos[i].cx,
            Cauce::Rama(i) => s.ramas[i].cx,
        }
    }

    /// `c.halfWater`
    pub fn half_water(self) -> f64 {
        let s = constantes_sur();
        match self {
            Cauce::Cano(i) => s.canos[i].half_water,
            Cauce::Rama(i) => s.ramas[i].half_water,
        }
    }

    /// `SOUTH_CANAL_COURSE[c.id]`, si lo hay.
    fn curso(self) -> Option<&'static [[f64; 2]]> {
        let id = self.id();
        constantes_sur()
            .cursos
            .iter()
            .find(|(k, _)| k == id)
            .map(|(_, p)| p.as_slice())
    }
}

/// `sampleCourse(pts, off)`: curva de Hermite por los puntos `[off, dcx]`.
fn muestra_curso(pts: &[[f64; 2]], off: f64) -> f64 {
    if off <= pts[0][0] {
        return pts[0][1];
    }
    let n = pts.len();
    if off >= pts[n - 1][0] {
        return pts[n - 1][1];
    }
    let mut i = 0;
    while i < n - 2 && off > pts[i + 1][0] {
        i += 1;
    }
    let [t0, p0] = pts[i];
    let [t1, p1] = pts[i + 1];
    let pendiente = |k: usize| -> f64 {
        if k <= 1 || k >= n - 1 {
            return 0.0;
        }
        (pts[k + 1][1] - pts[k - 1][1]) / (pts[k + 1][0] - pts[k - 1][0])
    };
    let h = t1 - t0;
    let t = (off - t0) / h;
    let t2 = t * t;
    let t3 = t2 * t;
    (2.0 * t3 - 3.0 * t2 + 1.0) * p0
        + (t3 - 2.0 * t2 + t) * h * pendiente(i)
        + (-2.0 * t3 + 3.0 * t2) * p1
        + (t3 - t2) * h * pendiente(i + 1)
}

/// `courseCx(c, off)`
fn cx_curso(c: Cauce, off: f64) -> f64 {
    c.cx() + c.curso().map_or(0.0, |p| muestra_curso(p, off))
}

/// `smoothStep(a, b, v)` de maleconSouthLayout.js.
fn paso_suave(a: f64, b: f64, v: f64) -> f64 {
    let t = js::max(0.0, js::min(1.0, (v - a) / (b - a)));
    t * t * (3.0 - 2.0 * t)
}

/// `bankWear(c, side, off)`: cuánto se aparta cada orilla de su línea (+ = más agua).
fn desgaste(c: Cauce, lado: f64, off: f64) -> f64 {
    let calm = paso_suave(26.0, 55.0, off);
    // (`!calm`: 0 y NaN)
    if calm == 0.0 || calm.is_nan() {
        return 0.0;
    }
    let id = c.id();
    let fork = if id == "batiente" {
        1.0
    } else {
        paso_suave(
            FORK_CALM[1] * 0.5,
            FORK_CALM[1] * 1.4,
            js::abs(off - FORK_CALM[0]),
        )
    };
    let p = (id.len() as f64 * 1.7 + if lado > 0.0 { 2.4 } else { 0.0 }) % VUELTA;
    let k = c.half_water() / 25.0;
    calm * fork
        * k
        * (2.5 * js::sin(off / 10.3 + p)
            + 1.5 * js::sin(off / 4.7 + p * 2.3)
            + 0.5 * js::sin(off / 2.6 + p * 3.1))
}

/// `southCanalBanks(c, off)`: orillas `[menor cx, mayor cx]` del agua a `off` m del eje de la avenida.
pub fn orillas_cano(c: Cauce, off: f64) -> [f64; 2] {
    let x = cx_curso(c, off);
    let d = cx_curso(c, off + 0.5) - cx_curso(c, off - 0.5);
    let h = c.half_water() * (1.0 + d * d).sqrt();
    [
        x - h - desgaste(c, -1.0, off),
        x + h + desgaste(c, 1.0, off),
    ]
}

/// `southCanalCenterCx(c, off)`
pub fn centro_cano(c: Cauce, off: f64) -> f64 {
    let [a, b] = orillas_cano(c, off);
    if off <= 26.0 {
        c.cx()
    } else {
        (a + b) / 2.0
    }
}

/// `southCanalHalfWidth(c, off)`
pub fn media_anchura_cano(c: Cauce, off: f64) -> f64 {
    let [a, b] = orillas_cano(c, off);
    (b - a) / 2.0
}

/// `canalReach(c)`: hasta dónde (en cx, desde `c.cx`) puede llegar el agua.
fn alcance(c: Cauce) -> f64 {
    let mut dev: f64 = 0.0;
    for &[_, d] in c.curso().unwrap_or(&[]) {
        dev = js::max(dev, js::abs(d));
    }
    dev + c.half_water() * 3.0 + 4.0
}

/// `southCanalInland(cx, off, margin)`: caño o brazo cuya agua (más `margen` de orilla) pasa por (cx, off).
pub fn cano_adentro(cx: f64, off: f64, margen: f64) -> Option<Cauce> {
    let s = constantes_sur();
    for i in 0..s.canos.len() {
        let c = Cauce::Cano(i);
        if js::abs(cx - c.cx()) > alcance(c) + margen {
            continue;
        }
        let [a, b] = orillas_cano(c, off);
        if cx >= a - margen && cx <= b + margen {
            return Some(c);
        }
    }
    if off > 200.0 && off < 330.0 && agua_filete(cx, off) {
        return Some(Cauce::Rama(0));
    }
    for (i, r) in s.ramas.iter().enumerate() {
        let c = Cauce::Rama(i);
        if off < r.from - margen || off > s.fin_canos {
            continue;
        }
        if js::abs(cx - r.cx) > alcance(c) + margen {
            continue;
        }
        let [lo, hi] = orillas_cano(c, off);
        if cx >= lo - margen && cx <= hi + margen {
            return Some(c);
        }
    }
    None
}

/// Índice de la Campiña en `SOUTH_CANALS` (`find((c) => c.id === 'campina')`).
fn campina() -> Cauce {
    Cauce::Cano(
        constantes_sur()
            .canos
            .iter()
            .position(|c| c.id == "campina")
            .expect("SOUTH_CANALS sin la Campiña"),
    )
}

/// `southBranchFork(branch)`: `(off1, off2)` donde el brazo se separa del caño principal.
pub fn bifurcacion(rama: usize) -> (f64, f64) {
    let s = constantes_sur();
    let b = Cauce::Rama(rama);
    let main = campina();
    let main_hi = |o: f64| centro_cano(main, o) + media_anchura_cano(main, o);
    let from = s.ramas[rama].from;
    let (mut off1, mut off2) = (from, from);
    let mut o = from;
    while o <= s.fin_canos {
        if centro_cano(b, o) + media_anchura_cano(b, o) <= main_hi(o) {
            off1 = o;
        }
        if centro_cano(b, o) - media_anchura_cano(b, o) <= main_hi(o) {
            off2 = o;
        }
        o += 0.5;
    }
    (off1, off2)
}

/// `southForkFillet()`: redondeo de la punta de tierra entre la Campiña y su brazo, en (cx, off).
#[derive(Debug, Clone, Copy)]
pub struct Filete {
    pub tip: [f64; 2],
    pub center: [f64; 2],
    pub r: f64,
    pub p1: [f64; 2],
    pub p2: [f64; 2],
    pub dir: [f64; 2],
}

/// `southForkFillet()`, calculado una vez (como la caché `_fillet` de JS).
pub fn filete() -> &'static Filete {
    static F: OnceLock<Filete> = OnceLock::new();
    F.get_or_init(|| {
        let branch = Cauce::Rama(0);
        let main = campina();
        let (_, off2) = bifurcacion(0);
        let main_hi = |o: f64| centro_cano(main, o) + media_anchura_cano(main, o);
        let br_lo = |o: f64| centro_cano(branch, o) - media_anchura_cano(branch, o);
        let tip = [main_hi(off2), off2];
        let unidad = |x: f64, y: f64| -> [f64; 2] {
            let l = js::hypot(&[x, y]);
            // (`|| 1`: 0 y NaN)
            let l = if l == 0.0 || l.is_nan() { 1.0 } else { l };
            [x / l, y / l]
        };
        let d1 = unidad(main_hi(off2 + 10.0) - tip[0], 10.0);
        let d2 = unidad(br_lo(off2 + 10.0) - tip[0], 10.0);
        let dir = unidad(d1[0] + d2[0], d1[1] + d2[1]);
        let half = js::acos(js::max(-1.0, js::min(1.0, d1[0] * d2[0] + d1[1] * d2[1]))) / 2.0;
        let r = FORK_FILLET_R;
        let dc = r / js::sin(half);
        let dt = r / js::tan(half);
        Filete {
            tip,
            center: [tip[0] + dir[0] * dc, tip[1] + dir[1] * dc],
            r,
            p1: [tip[0] + d1[0] * dt, tip[1] + d1[1] * dt],
            p2: [tip[0] + d2[0] * dt, tip[1] + d2[1] * dt],
            dir,
        }
    })
}

/// `inForkFilletWater(cx, off)`: ¿agua del redondeo de la punta?
fn agua_filete(cx: f64, off: f64) -> bool {
    let f = filete();
    let tope = if cx > f.center[0] { f.p2[1] } else { f.p1[1] };
    if off < f.tip[1] - 0.5 || off > tope {
        return false;
    }
    if cx < orillas_cano(Cauce::Cano(0), off)[1] - 0.1
        || cx > orillas_cano(Cauce::Rama(0), off)[0] + 0.1
    {
        return false;
    }
    js::hypot(&[cx - f.center[0], off - f.center[1]]) > f.r
}
