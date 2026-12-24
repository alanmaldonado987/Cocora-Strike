//! La Luna del Río y el Carrusel Veneciano del Sector Norte: poses de las cabinas y pisos en franjas
//! (`shared/map/ferrisRide.js` y `shared/map/maleconMovingColliders.js`).

use super::datos::{Carrusel, Ferris};
use crate::huella::Valor;
use cocora_math::js;

/// `FERRIS_LIFT`: la rueda va más alta que en el GLB.
pub const FERRIS_LIFT: f64 = 0.8;
/// `FERRIS_RIDER_FEET`.
pub const FERRIS_RIDER_FEET: f64 = 0.075;
/// `FERRIS_PLATFORM`.
pub const FERRIS_PLATFORM_HALF_X: f64 = 2.7;
pub const FERRIS_PLATFORM_HALF_Z: f64 = 2.2;
pub const FERRIS_PLATFORM_TOP: f64 = 0.62;

/// `{ ...ferris, pivotWorld: [x, y + FERRIS_LIFT, z] }` (y lo mismo en `crudo`).
pub fn levantar(f: &Ferris) -> Ferris {
    let mut out = f.clone();
    out.pivot_world[1] = f.pivot_world[1] + FERRIS_LIFT;
    if let Valor::Objeto(pares) = &mut out.crudo {
        for (k, v) in pares.iter_mut() {
            if k == "pivotWorld" {
                *v = Valor::numeros(&out.pivot_world);
            }
        }
    }
    out
}

/// `getFerrisCabinPose(...)`.
#[derive(Debug, Clone, Copy)]
pub struct PoseCabina {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub floor_y: f64,
    pub rider_y: f64,
    pub angle: f64,
}

/// `getFerrisCabinPose(ferris, cabinIndex, elapsedSec)`: la cabina `i` (1..24) en el reloj `t`.
pub fn pose_cabina(f: &Ferris, i: usize, t: f64) -> PoseCabina {
    let cabin = i
        .checked_sub(1)
        .and_then(|k| f.cabins.get(k))
        .unwrap_or(&f.cabins[0]);
    let theta = cabin.angle0 + t * f.angular_speed;
    let lx = js::cos(theta) * f.radius;
    let ly = js::sin(theta) * f.radius;
    let lz = cabin.local_z;
    let c = js::cos(f.corridor_rot_y);
    let s = js::sin(f.corridor_rot_y);
    let wy = f.pivot_world[1] + ly;
    let floor_y = wy + f.cabin_floor_offset_y;
    PoseCabina {
        x: f.pivot_world[0] + lx * c + lz * s,
        y: wy,
        z: f.pivot_world[2] - lx * s + lz * c,
        floor_y,
        rider_y: floor_y + FERRIS_RIDER_FEET,
        angle: theta,
    }
}

/// `mix(a, b, u)`.
fn mix(a: f64, b: f64, u: f64) -> f64 {
    a + (b - a) * u
}

/// `ferrisPlatformStrips(ferris)`: la losa de embarque (a 45°) en franjas.
pub fn losa_rueda(f: &Ferris) -> Vec<[f64; 4]> {
    let [px, _, pz] = f.pivot_world;
    losa_girada(
        px,
        pz,
        FERRIS_PLATFORM_HALF_X,
        FERRIS_PLATFORM_HALF_Z,
        f.corridor_rot_y,
    )
}

/// `rotatedSlabStrips(px, pz, halfX, halfZ, rotY)`: una losa girada en franjas `[minX, maxX, minZ, maxZ]`.
pub fn losa_girada(px: f64, pz: f64, hx: f64, hz: f64, rot_y: f64) -> Vec<[f64; 4]> {
    let c = js::cos(rot_y);
    let s = js::sin(rot_y);
    let corners =
        [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(|[a, b]| [a * c + b * s, -a * s + b * c]);
    let z0 = corners.iter().fold(f64::INFINITY, |m, k| js::min(m, k[1]));
    let z1 = corners
        .iter()
        .fold(f64::NEG_INFINITY, |m, k| js::max(m, k[1]));
    let n = js::ceil((z1 - z0) / 0.3);
    let step = (z1 - z0) / n;
    let mut out = Vec::new();
    let mut i = 0.0;
    while i < n {
        let z = z0 + (i + 0.5) * step;
        let mut a = f64::INFINITY;
        let mut b = f64::NEG_INFINITY;
        for k in 0..4 {
            let p = corners[k];
            let q = corners[(k + 1) % 4];
            if (p[1] > z) == (q[1] > z) {
                continue;
            }
            let x = mix(p[0], q[0], (z - p[1]) / (q[1] - p[1]));
            a = js::min(a, x);
            b = js::max(b, x);
        }
        if b > a {
            out.push([px + a, px + b, pz + z - step / 2.0, pz + z + step / 2.0]);
        }
        i += 1.0;
    }
    out
}

/// `carouselDeckStrips(carousel, step)`: el disco del carrusel en franjas `[minX, maxX, minZ, maxZ]`.
pub fn disco_carrusel(car: &Carrusel, step: f64) -> Vec<[f64; 4]> {
    let [cx, _, cz] = car.center_world;
    let r = car.radius;
    let mut out = Vec::new();
    let mut z0 = -r;
    while z0 < r - 1e-6 {
        let z1 = js::min(r, z0 + step);
        let zm = (z0 + z1) / 2.0;
        let half = js::max(0.0, r * r - zm * zm).sqrt();
        // (como JS: con NaN no se salta)
        if half < 0.2 {
            z0 += step;
            continue;
        }
        out.push([cx - half, cx + half, cz + z0, cz + z1]);
        z0 += step;
    }
    out
}
