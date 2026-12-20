//! El marco girado del corredor del Malecón y los ayudantes de `shared/map/maleconSouthLayout.js` que usan los
//! sectores Central y Norte.

use cocora_math::js;
use std::f64::consts::{FRAC_1_SQRT_2 as S, PI};

/// `worldToCorridorXZ(wx, wz)` (y `worldToMaleconCorridor`): del mundo a `(cx, cz)`.
pub fn a_corredor(wx: f64, wz: f64) -> (f64, f64) {
    ((wx + wz) * S, (-wx + wz) * S)
}

/// `corridorToWorldXZ(cx, cz)`: de `(cx, cz)` al mundo.
pub fn a_mundo(cx: f64, cz: f64) -> (f64, f64) {
    ((cx - cz) * S, (cx + cz) * S)
}

/// `sampleRoadProfileCz(profile, cx)`: el perfil `[cx, cz][]` interpolado en `cx`.
pub fn perfil_cz(perfil: &[[f64; 2]], cx: f64) -> f64 {
    if perfil.is_empty() {
        return (cx / 280.0) * 11.8;
    }
    if cx <= perfil[0][0] {
        return perfil[0][1];
    }
    let last = perfil[perfil.len() - 1];
    if cx >= last[0] {
        return last[1];
    }
    for i in 0..perfil.len() - 1 {
        let a = perfil[i];
        let b = perfil[i + 1];
        if cx >= a[0] && cx <= b[0] {
            let t = (cx - a[0]) / js::max(1e-4, b[0] - a[0]);
            return a[1] + (b[1] - a[1]) * t;
        }
    }
    0.0
}

/// `staggeredTreeFlat(flat)`: los árboles `[x, y, z, escala]` en zigzag.
pub fn escalonar(flat: &[f64]) -> Vec<f64> {
    let mut out = flat.to_vec();
    let mut i = 0;
    while i * 4 + 3 < out.len() {
        let h =
            js::sin(i as f64 * 12.9898 + out[i * 4] * 0.071 + out[i * 4 + 2] * 0.113) * 43758.5453;
        let r = h - js::floor(h);
        let across = (if i % 2 == 1 { 1.0 } else { -1.0 }) * (0.7 + r * 0.6);
        let along = (r - 0.5) * 1.6;
        out[i * 4] += (-across + along) * S;
        out[i * 4 + 2] += (across + along) * S;
        i += 1;
    }
    out
}

/// `GROVE_TREE_TRUNK`: radio del tronco por variante, a escala 1 y 2,6 m de alto.
const GROVE_TREE_TRUNK: [f64; 3] = [0.137, 0.285, 0.243];

/// `groveTreeRadius(kind, scale, modelH)`.
pub fn radio_arbol(variante: usize, escala: f64, alto_modelo: f64) -> f64 {
    let Some(&k) = GROVE_TREE_TRUNK.get(variante) else {
        return 0.4;
    };
    js::max(0.3, js::min(1.5, (k * escala * alto_modelo) / 2.6))
}

/// `waterCurrentSpeed(distFromBank)`: m/s de la corriente a esa distancia de la orilla.
pub fn velocidad_corriente(dist: f64) -> f64 {
    // (`!(d >= 0)`: también NaN)
    if dist.is_nan() || dist < 0.0 {
        return 0.45;
    }
    let t = js::min(1.0, dist / 55.0);
    let s = t * t * (3.0 - 2.0 * t);
    0.7 + (3.9 - 0.7) * s
}

/// Lo que se usa de `southPromenadeBands(cx)`.
#[derive(Debug, Clone, Copy)]
pub struct FranjasSur {
    /// `railCenter`: el eje de la baranda del río.
    pub rail_center: f64,
}

/// `SOUTH_BANDS`.
const SEPARATOR_CENTER: f64 = -7.2;
const SEPARATOR_WIDTH: f64 = 0.56;
const WALK_WIDTH: f64 = 4.0;
const CURB_WIDTH: f64 = 0.34;
const CYCLE_WIDTH: f64 = 3.4;
const PAVER_WIDTH: f64 = 3.8;
const GREEN_WIDTH: f64 = 5.0;
const TRAIL_WIDTH: f64 = 3.0;

/// `CALLE72_CENTER_CX`, `CYCLE_BULGE` y `CYCLE_BULGE_HALF`.
const CALLE72_CENTER_CX: f64 = 535.0;
const CYCLE_BULGE: f64 = 2.2;
const CYCLE_BULGE_HALF: f64 = 46.0;
/// `ALETA.cx`, `ALETA.bump` y `ALETA.bumpHalf`.
const ALETA_CX: f64 = -232.0;
const ALETA_BUMP: f64 = 18.5;
const ALETA_BUMP_HALF: f64 = 60.0;
/// `SOUTH_JOINT`.
const JOINT_FROM: f64 = 548.0;
const JOINT_TO: f64 = 578.0;
const JOINT_EXTRA: f64 = 21.95;

/// `southCycleBulge(cx)`.
fn ensanche_ciclorruta(cx: f64) -> f64 {
    let d = js::abs(cx - CALLE72_CENTER_CX);
    if d >= CYCLE_BULGE_HALF {
        return 0.0;
    }
    CYCLE_BULGE * 0.5 * (1.0 + js::cos((PI * d) / CYCLE_BULGE_HALF))
}

/// `southAletaBump(cx)`.
fn joroba_aleta(cx: f64) -> f64 {
    let d = js::abs(cx - ALETA_CX);
    if d >= ALETA_BUMP_HALF {
        return 0.0;
    }
    ALETA_BUMP * 0.5 * (1.0 + js::cos((PI * d) / ALETA_BUMP_HALF))
}

/// `southJointBump(cx)`.
fn joroba_union(cx: f64) -> f64 {
    if cx <= JOINT_FROM {
        return 0.0;
    }
    let t = js::min(1.0, (cx - JOINT_FROM) / (JOINT_TO - JOINT_FROM));
    JOINT_EXTRA * t * t * (3.0 - 2.0 * t)
}

/// `southPromenadeBands(cx)`, solo hasta `railCenter`.
pub fn franjas_sur(cx: f64) -> FranjasSur {
    let bulge = ensanche_ciclorruta(cx);
    let aleta = joroba_aleta(cx);
    let sep_outer = SEPARATOR_CENTER - SEPARATOR_WIDTH * 0.5;
    let walk = sep_outer - (WALK_WIDTH + bulge + aleta);
    let curb1 = walk - CURB_WIDTH;
    let cycle = curb1 - CYCLE_WIDTH;
    let curb2 = cycle - CURB_WIDTH;
    let paver = curb2 - PAVER_WIDTH;
    let green = paver - (GREEN_WIDTH - bulge + joroba_union(cx));
    let trail = green - TRAIL_WIDTH;
    FranjasSur {
        rail_center: trail - 0.03,
    }
}
