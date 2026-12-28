//! Geometría plana de `shared/math.js`.

use crate::js;

/// `distToSegment(px, pz, ax, az, bx, bz)`: distancia en el plano XZ del punto P al segmento AB.
pub fn dist_to_segment(px: f64, pz: f64, ax: f64, az: f64, bx: f64, bz: f64) -> f64 {
    let vx = bx - ax;
    let vz = bz - az;
    let wx = px - ax;
    let wz = pz - az;
    let len_sq = vx * vx + vz * vz;
    if len_sq < 1e-6 {
        return js::hypot(&[px - ax, pz - az]);
    }
    let t = js::max(0.0, js::min(1.0, (wx * vx + wz * vz) / len_sq));
    js::hypot(&[px - (ax + t * vx), pz - (az + t * vz)])
}
