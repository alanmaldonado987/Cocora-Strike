//! El marco girado del corredor del Malecón y los ayudantes de `shared/map/maleconSouthLayout.js` que usan los
//! sectores Central y Norte.

use crate::malecon::sur::trazado::franjas;
use cocora_math::js;
use std::f64::consts::FRAC_1_SQRT_2 as S;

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

/// `southPromenadeBands(cx)`, solo hasta `railCenter` (las franjas completas: `malecon::sur::trazado::franjas`).
pub fn franjas_sur(cx: f64) -> FranjasSur {
    FranjasSur {
        rail_center: franjas(cx).rail_center,
    }
}
