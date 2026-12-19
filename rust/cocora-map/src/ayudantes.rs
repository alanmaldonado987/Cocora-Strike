//! Ayudantes de geometría que usan las estructuras: caja orientada en tramos (`shared/map/orientedBox.js`), desnivel
//! bajo una huella (`footprint.js`), giros por cuartos de vuelta y colocación del proxy de colisión
//! (`physics/collisionProxy.js`) y tramos destructibles de los puentes (`bridges.js`).

use crate::terreno::Terreno;
use cocora_math::js;
use std::f64::consts::PI;

/// Sobrante máximo (m) de cada AABB de una caja orientada y número máximo de tramos.
const MAX_OVERHANG: f64 = 0.1;
const MAX_SEGMENTS: f64 = 10.0;

/// Tramos en que se divide un puente para destruirlo por partes (`BRIDGE_SECTIONS`).
pub const BRIDGE_SECTIONS: usize = 4;

/// Cuartos de vuelta (0..3) de un giro: `((Math.round(rotY / (π/2)) % 4) + 4) % 4`.
pub fn cuartos(rot_y: f64) -> u8 {
    let q = ((js::round(rot_y / (PI / 2.0)) % 4.0) + 4.0) % 4.0;
    q as u8
}

/// AABB `[minX, maxX, minZ, maxZ]` que cubren un rectángulo orientado en XZ (`addOrientedBox`), en orden.
pub fn cajas_orientadas(cx: f64, cz: f64, half_x: f64, half_z: f64, yaw: f64) -> Vec<[f64; 4]> {
    let c = js::cos(yaw);
    let s = js::sin(yaw);
    let long_is_x = half_x >= half_z;
    let long_half = if long_is_x { half_x } else { half_z };
    let short_half = if long_is_x { half_z } else { half_x };
    let ldx = if long_is_x { c } else { s };
    let ldz = if long_is_x { -s } else { c };
    let tilt = js::min(js::abs(ldx), js::abs(ldz));
    let n = js::max(
        1.0,
        js::min(MAX_SEGMENTS, js::ceil((long_half * tilt) / MAX_OVERHANG)),
    );
    let seg = long_half / n;
    let ex = js::abs(ldx) * seg + js::abs(ldz) * short_half;
    let ez = js::abs(ldz) * seg + js::abs(ldx) * short_half;
    let mut out = Vec::new();
    let mut i = 0.0;
    while i < n {
        let off = -long_half + seg * (2.0 * i + 1.0);
        let px = cx + ldx * off;
        let pz = cz + ldz * off;
        out.push([px - ex, px + ex, pz - ez, pz + ez]);
        i += 1.0;
    }
    out
}

/// Altura mínima y máxima del terreno en las cuatro esquinas y el centro de una caja (`footprintHeightRange`).
pub fn rango_alturas_huella(t: &Terreno, x: f64, z: f64, half_x: f64, half_z: f64) -> (f64, f64) {
    let mut lo = f64::INFINITY;
    let mut hi = f64::NEG_INFINITY;
    for (sx, sz) in [
        (-1.0, -1.0),
        (1.0, -1.0),
        (-1.0, 1.0),
        (1.0, 1.0),
        (0.0, 0.0),
    ] {
        let gy = t.altura(x + sx * half_x, z + sz * half_z);
        lo = js::min(lo, gy);
        hi = js::max(hi, gy);
    }
    (lo, hi)
}

/// `quarterTurnRect`: el rectángulo `[x0, x1, z0, z1]` girado por cuartos de vuelta → `[minX, maxX, minZ, maxZ]`.
pub fn cuarto_de_vuelta(rot_y: f64, x0: f64, x1: f64, z0: f64, z1: f64) -> [f64; 4] {
    match cuartos(rot_y) {
        0 => [x0, x1, z0, z1],
        1 => [z0, z1, -x1, -x0],
        2 => [-x1, -x0, -z1, -z0],
        _ => [-z1, -z0, x0, x1],
    }
}

/// `placeCollisionProxy`: cajas del proxy (`[ix0, ix1, iy0, iy1, iz0, iz1, ...]`) en coordenadas del mundo, como
/// `[minX, maxX, minY, maxY, minZ, maxZ]`.
#[allow(clippy::too_many_arguments)]
pub fn colocar_proxy(
    cell: f64,
    y_step: f64,
    boxes: &[i32],
    x: f64,
    y: f64,
    z: f64,
    rot_y: f64,
    mut emit: impl FnMut([f64; 6]),
) {
    for b in boxes.as_chunks::<6>().0 {
        let v = |i: usize| f64::from(b[i]);
        let [min_x, max_x, min_z, max_z] = cuarto_de_vuelta(
            rot_y,
            v(0) * cell,
            (v(1) + 1.0) * cell,
            v(4) * cell,
            (v(5) + 1.0) * cell,
        );
        emit([
            x + min_x,
            x + max_x,
            y + v(2) * y_step,
            y + (v(3) + 1.0) * y_step,
            z + min_z,
            z + max_z,
        ]);
    }
}

/// `bridgeSectionOfX`: tramo (0..3) de un puente centrado en `cx` y de largo `len` que contiene `x`; `None` con NaN.
pub fn tramo_de_x(cx: f64, len: f64, x: f64) -> Option<usize> {
    let k = js::floor(((x - (cx - len / 2.0)) / len) * BRIDGE_SECTIONS as f64);
    let k = js::max(0.0, js::min(BRIDGE_SECTIONS as f64 - 1.0, k));
    (!k.is_nan()).then_some(k as usize)
}

/// `bridgeSectionCuts`: bordes en X de los tramos.
pub fn cortes_de_tramos(cx: f64, len: f64) -> [f64; BRIDGE_SECTIONS + 1] {
    std::array::from_fn(|k| cx - len / 2.0 + (len * k as f64) / BRIDGE_SECTIONS as f64)
}

/// `subtractBox`: resta la caja `c` de `b` (las dos `[x0, x1, y0, y1, z0, z1]`) y deja en `out` los trozos que
/// quedan (hasta 6), en el orden de JS: lados en X, lados en Z, abajo y arriba.
pub fn restar_caja(b: [f64; 6], c: &[f64; 6], out: &mut Vec<[f64; 6]>) {
    let [mut x0, mut x1, y0, y1, mut z0, mut z1] = b;
    if c[1] <= x0 || c[0] >= x1 || c[3] <= y0 || c[2] >= y1 || c[5] <= z0 || c[4] >= z1 {
        out.push(b);
        return;
    }
    if c[0] > x0 {
        out.push([x0, c[0], y0, y1, z0, z1]);
        x0 = c[0];
    }
    if c[1] < x1 {
        out.push([c[1], x1, y0, y1, z0, z1]);
        x1 = c[1];
    }
    if c[4] > z0 {
        out.push([x0, x1, y0, y1, z0, c[4]]);
        z0 = c[4];
    }
    if c[5] < z1 {
        out.push([x0, x1, y0, y1, c[5], z1]);
        z1 = c[5];
    }
    if c[2] > y0 {
        out.push([x0, x1, y0, c[2], z0, z1]);
    }
    if c[3] < y1 {
        out.push([x0, x1, c[3], y1, z0, z1]);
    }
}

/// Punto local `(lx, lz)` girado por cuartos de vuelta (`q`), como `rotation.y` de three.
pub fn girar_cuartos(q: u8, lx: f64, lz: f64) -> (f64, f64) {
    match q {
        0 => (lx, lz),
        1 => (lz, -lx),
        2 => (-lx, -lz),
        _ => (-lz, lx),
    }
}

/// Generador de las estructuras (`eraStructures.js`, `destructibleHouses.js`): congruencial de 32 bits, con la
/// semilla y cada paso en doubles y `>>> 0`, como JS.
#[derive(Clone, Debug)]
pub struct Lcg(f64);

impl Lcg {
    /// Semilla ya reducida (`... >>> 0`).
    pub fn nuevo(semilla: u32) -> Lcg {
        Lcg(f64::from(semilla))
    }
    /// `seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296`.
    pub fn siguiente(&mut self) -> f64 {
        self.0 = f64::from(js::to_uint32(1664525.0 * self.0 + 1013904223.0));
        self.0 / 4294967296.0
    }
}
