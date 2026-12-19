//! Ruido con semilla de `shared/math.js` (`hash2D`, `smoothstep`, `valueNoise2D`, `fbm2D`), bit a bit.
//!
//! Los argumentos son `f64` porque en JavaScript lo son: un índice fraccionario o fuera de `i32` pasa por `ToInt32`
//! como en `Math.imul`. Pruebas: `tests/ruido_paridad.rs`.

use crate::js;

/// `hash2D(ix, iz, seed)`: hash entero 2D normalizado a [0, 1).
pub fn hash2d(ix: f64, iz: f64, seed: f64) -> f64 {
    // En JS la suma de los tres productos es de doubles (no da la vuelta en 32 bits)
    let n = f64::from(js::imul(ix, 374_761_393.0))
        + f64::from(js::imul(iz, 668_265_263.0))
        + f64::from(js::imul(seed, 1_442_695_041.0));
    // (n ^ (n >>> 13)) | 0
    let n = js::to_int32(n) ^ (js::to_uint32(n) >> 13) as i32;
    let n = n.wrapping_mul(1_274_126_177) as u32;
    f64::from(n ^ (n >> 16)) / 4_294_967_296.0
}

/// `smoothstep(t)`: interpolación cúbica de `t` acotado a [0, 1].
pub fn smoothstep(t: f64) -> f64 {
    let c = js::max(0.0, js::min(1.0, t));
    c * c * (3.0 - 2.0 * c)
}

/// `valueNoise2D(x, z, seed)`
pub fn value_noise_2d(x: f64, z: f64, seed: f64) -> f64 {
    let ix = js::floor(x);
    let iz = js::floor(z);
    let fx = smoothstep(x - ix);
    let fz = smoothstep(z - iz);

    let v00 = hash2d(ix, iz, seed);
    let v10 = hash2d(ix + 1.0, iz, seed);
    let v01 = hash2d(ix, iz + 1.0, seed);
    let v11 = hash2d(ix + 1.0, iz + 1.0, seed);

    let vx0 = v00 + (v10 - v00) * fx;
    let vx1 = v01 + (v11 - v01) * fx;
    vx0 + (vx1 - vx0) * fz
}

/// `fbm2D(x, z, seed, octaves)`: suma de octavas de `value_noise_2d` normalizada (en JS, `octaves` vale 4 por defecto).
pub fn fbm_2d(x: f64, z: f64, seed: f64, octaves: u32) -> f64 {
    let mut value = 0.0;
    let mut amp = 0.52;
    let mut freq = 1.0;
    let mut norm = 0.0;
    for i in 0..octaves {
        value += value_noise_2d(x * freq, z * freq, seed + f64::from(i) * 131.0) * amp;
        norm += amp;
        freq *= 2.03;
        amp *= 0.49;
    }
    value / norm
}
