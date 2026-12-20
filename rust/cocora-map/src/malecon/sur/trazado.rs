//! Trazado común de la Zona Sur (`shared/map/maleconSouthLayout.js`): franjas del malecón ensanchado, orillas reales del
//! río, caño por `cx`, rotonda de la Aleta y marco de la Calle 72. Todo en el marco del corredor (cx, cz) u (cx, off),
//! con `off` medido desde el eje de la Avenida del Río.

use super::datos::constantes_sur;
use crate::malecon::corredor::perfil_cz;
use cocora_math::js;
use std::f64::consts::PI;
use std::sync::OnceLock;

/// `CYCLE_BULGE` y `CYCLE_BULGE_HALF` (no se exportan de maleconSouthLayout.js: copiados).
const CYCLE_BULGE: f64 = 2.2;
const CYCLE_BULGE_HALF: f64 = 46.0;

/// `southCycleBulge(cx)`: apertura de la ciclorruta alrededor de la glorieta de la Calle 72.
pub fn bulto_ciclo(cx: f64) -> f64 {
    let d = js::abs(cx - constantes_sur().calle72_cx);
    if d >= CYCLE_BULGE_HALF {
        return 0.0;
    }
    CYCLE_BULGE * 0.5 * (1.0 + js::cos((PI * d) / CYCLE_BULGE_HALF))
}

/// `southAletaBump(cx)`: cuánto se abre el malecón alrededor de la rotonda de la Aleta.
pub fn bulto_aleta(cx: f64) -> f64 {
    let a = &constantes_sur().aleta;
    let d = js::abs(cx - a.cx);
    if d >= a.bump_half {
        return 0.0;
    }
    a.bump * 0.5 * (1.0 + js::cos((PI * d) / a.bump_half))
}

/// `southJointBump(cx)`: ensanche de la franja verde hacia la unión con el Central.
pub fn bulto_empalme(cx: f64) -> f64 {
    let j = constantes_sur().empalme;
    if cx <= j.from {
        return 0.0;
    }
    let t = js::min(1.0, (cx - j.from) / (j.to - j.from));
    j.extra * t * t * (3.0 - 2.0 * t)
}

/// `southPromenadeBands(cx)`: bordes `[mayor, menor]` (off) de cada franja del malecón.
#[derive(Debug, Clone, Copy)]
pub struct Franjas {
    pub separator: [f64; 2],
    pub walk: [f64; 2],
    pub curb1: [f64; 2],
    pub cycle: [f64; 2],
    pub curb2: [f64; 2],
    pub paver: [f64; 2],
    pub green: [f64; 2],
    pub trail: [f64; 2],
    pub rail_center: f64,
    pub rail: [f64; 2],
}

/// `southPromenadeBands(cx)`
pub fn franjas(cx: f64) -> Franjas {
    let b = constantes_sur().bandas;
    let bulge = bulto_ciclo(cx);
    let aleta = bulto_aleta(cx);
    let sep_outer = b.separator_center - b.separator_width * 0.5;
    let walk = [sep_outer, sep_outer - (b.walk_width + bulge + aleta)];
    let curb1 = [walk[1], walk[1] - b.curb_width];
    let cycle = [curb1[1], curb1[1] - b.cycle_width];
    let curb2 = [cycle[1], cycle[1] - b.curb_width];
    let paver = [curb2[1], curb2[1] - b.paver_width];
    let green = [
        paver[1],
        paver[1] - (b.green_width - bulge + bulto_empalme(cx)),
    ];
    let trail = [green[1], green[1] - b.trail_width];
    let rail_center = trail[1] - 0.03;
    Franjas {
        separator: [b.separator_center + b.separator_width * 0.5, sep_outer],
        walk,
        curb1,
        cycle,
        curb2,
        paver,
        green,
        trail,
        rail_center,
        rail: [
            rail_center + b.rail_width * 0.5,
            rail_center - b.rail_width * 0.5,
        ],
    }
}

/// `southRiverEdgeShift(cx)`: cuánto se corre hacia el río el borde del agua.
pub fn corrimiento_orilla(cx: f64) -> f64 {
    constantes_sur().ensanche_extra + bulto_aleta(cx) + bulto_empalme(cx)
}

/// `southCanalAt(cx, margin)`: índice en `SOUTH_CANALS` del caño que pasa por `cx` (agua o tablero), o `None`.
pub fn cano_en(cx: f64, margen: f64) -> Option<usize> {
    constantes_sur()
        .canos
        .iter()
        .position(|c| js::abs(cx - c.cx) <= c.deck_half + margen)
}

/// `southCanalCutSpan(c)`: tramo en cx donde el malecón se corta por el caño.
pub fn tramo_corte(cano: usize) -> [f64; 2] {
    let c = &constantes_sur().canos[cano];
    [c.cx - c.half_water, c.cx + c.half_water]
}

/// `southRiverRailAt(cx, margin)`: ¿hay río junto a la baranda en `cx`?
pub fn baranda_rio(cx: f64, margen: f64) -> bool {
    let s = constantes_sur();
    let o = &s.orilla;
    if cx < o.south[0][0] + margen {
        return false;
    }
    if cx < o.mid[0][0] + margen && cx > o.mid[o.mid.len() - 1][0] - margen {
        return false;
    }
    let pz = &o.plaza;
    if cx > pz[0][0] - margen && cx < pz[pz.len() - 1][0] + margen {
        return false;
    }
    for i in 0..s.canos.len() {
        let [a, b] = tramo_corte(i);
        if cx > a - margen && cx < b + margen {
            return false;
        }
    }
    true
}

/// Caja `[cx0, cx1, off0, off1]` de un polígono, como `_polyBox` de JS.
pub(crate) fn caja(p: &[[f64; 2]]) -> [f64; 4] {
    let mut b = [
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
    ];
    for &[x, y] in p {
        if x < b[0] {
            b[0] = x;
        }
        if x > b[1] {
            b[1] = x;
        }
        if y < b[2] {
            b[2] = y;
        }
        if y > b[3] {
            b[3] = y;
        }
    }
    b
}

/// `inPolygon(P, cx, off)` con la caja ya calculada.
pub(crate) fn en_poligono(p: &[[f64; 2]], b: &[f64; 4], cx: f64, off: f64) -> bool {
    if cx < b[0] || cx > b[1] || off < b[2] || off > b[3] {
        return false;
    }
    let mut dentro = false;
    let mut j = p.len() - 1;
    for i in 0..p.len() {
        let [xi, yi] = p[i];
        let [xj, yj] = p[j];
        if (yi > off) != (yj > off) && cx < ((xj - xi) * (off - yi)) / (yj - yi) + xi {
            dentro = !dentro;
        }
        j = i;
    }
    dentro
}

/// Cajas de `mid`, `patch` y `plaza` de la orilla.
pub(crate) fn cajas_orilla() -> &'static [[f64; 4]; 3] {
    static C: OnceLock<[[f64; 4]; 3]> = OnceLock::new();
    C.get_or_init(|| {
        let o = &constantes_sur().orilla;
        [caja(&o.mid), caja(&o.patch), caja(&o.plaza)]
    })
}

/// `sampleShore(pts, cx)`: interpola una orilla de cx decreciente; `None` fuera de su tramo.
fn muestra_orilla(pts: &[[f64; 2]], cx: f64) -> Option<f64> {
    if cx > pts[0][0] || cx < pts[pts.len() - 1][0] {
        return None;
    }
    for i in 0..pts.len() - 1 {
        let [a0, b0] = pts[i];
        let [a1, b1] = pts[i + 1];
        if cx <= a0 && cx >= a1 {
            return Some(b0 + ((b1 - b0) * (a0 - cx)) / js::max(1e-6, a0 - a1));
        }
    }
    None
}

/// `southShoreEdgeOff(cx)`: borde del agua (off) donde la orilla real reemplaza la del GLB, o `None`.
pub fn orilla_off(cx: f64) -> Option<f64> {
    let s = &constantes_sur().orilla.south;
    if cx <= s[0][0] {
        return muestra_orilla(s, js::max(cx, s[s.len() - 1][0]));
    }
    None
}

/// `southShorePatchAt(cx, off)`: ¿tierra rodeada de río (entre los puentes, el parche del fondo o la tierra ganada)?
pub fn parche_orilla(cx: f64, off: f64) -> bool {
    let o = &constantes_sur().orilla;
    let c = cajas_orilla();
    en_poligono(&o.mid, &c[0], cx, off)
        || en_poligono(&o.patch, &c[1], cx, off)
        || en_poligono(&o.plaza, &c[2], cx, off)
}

/// `aletaCenter(profile)`: centro de la rotonda de la Aleta en el corredor.
pub fn centro_aleta(perfil: &[[f64; 2]]) -> [f64; 2] {
    let a = &constantes_sur().aleta;
    [a.cx, perfil_cz(perfil, a.cx) + a.cz_off]
}

/// `aletaDistance(profile, cx, cz)`
pub fn distancia_aleta(perfil: &[[f64; 2]], cx: f64, cz: f64) -> f64 {
    let [ax, az] = centro_aleta(perfil);
    js::hypot(&[cx - ax, cz - az])
}

/// `isAletaRoadMouth(ang, extraRad)`: ¿el ángulo polar cae en una boca vial de la rotonda?
pub fn boca_vial_aleta(ang: f64, extra: f64) -> bool {
    let dos_pi = PI * 2.0;
    let a = ((ang % dos_pi) + dos_pi) % dos_pi;
    for &[m0, m1] in &constantes_sur().aleta.mouths {
        let s0 = (((m0 - extra) % dos_pi) + dos_pi) % dos_pi;
        let s1 = (((m1 + extra) % dos_pi) + dos_pi) % dos_pi;
        let dentro = if s0 <= s1 {
            a >= s0 && a <= s1
        } else {
            a >= s0 || a <= s1
        };
        if dentro {
            return true;
        }
    }
    false
}

/// `calle72Frame(profile)`: marco local de la intersección de la Calle 72.
#[derive(Debug, Clone, Copy)]
pub struct MarcoCalle72 {
    pub cx0: f64,
    pub cz0: f64,
    pub slope: f64,
    cos: f64,
    sin: f64,
}

impl MarcoCalle72 {
    /// `calle72Frame(profile)`
    pub fn new(perfil: &[[f64; 2]]) -> Self {
        let cx0 = constantes_sur().calle72_cx;
        let cz0 = perfil_cz(perfil, cx0);
        let slope = js::atan2(
            perfil_cz(perfil, cx0 + 20.0) - perfil_cz(perfil, cx0 - 20.0),
            40.0,
        );
        MarcoCalle72 {
            cx0,
            cz0,
            slope,
            cos: js::cos(slope),
            sin: js::sin(slope),
        }
    }

    /// `toLocal(cx, cz)`: corredor → local (lx a lo largo de la avenida, lz hacia el oeste por la Calle 72).
    pub fn a_local(&self, cx: f64, cz: f64) -> [f64; 2] {
        let dx = cx - self.cx0;
        let dz = cz - self.cz0;
        [
            dx * self.cos + dz * self.sin,
            -dx * self.sin + dz * self.cos,
        ]
    }

    /// `toCorridor(lx, lz)`: local → corredor.
    pub fn a_corredor(&self, lx: f64, lz: f64) -> [f64; 2] {
        [
            self.cx0 + lx * self.cos - lz * self.sin,
            self.cz0 + lx * self.sin + lz * self.cos,
        ]
    }

    /// `isOnCalle72Arm(frame, cx, cz, margin)`: ¿sobre el ramal oeste de la Calle 72 (calzada, andenes y esquinas)?
    pub fn en_brazo(&self, cx: f64, cz: f64, margen: f64) -> bool {
        let [lx, lz] = self.a_local(cx, cz);
        let a = constantes_sur().brazo72;
        let half = a.road_half + a.walk_width + margen;
        js::abs(lx) <= half && lz >= a.road_start_lz - 0.5 - margen && lz <= a.road_end_lz + margen
    }
}
