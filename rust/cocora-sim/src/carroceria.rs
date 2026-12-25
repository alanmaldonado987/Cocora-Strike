//! Ejes del vehículo, asientos y choque del cuerpo: `vehicleLocalToWorld`, `worldToVehicleLocal` y `seatWorldPos`
//! (`shared/vehicles.js`), y `pushBodyOut` (`shared/physics/bodyPush.js`).

use crate::colision::{deslizar, o_cero};
use crate::mapa::MapaFisico;
use crate::vehiculo::{Asiento, Circulo, EstadoVehiculo, TipoVehiculo};
use cocora_math::js;

/// Dónde está un vehículo y cómo está girado: lo que piden los ejes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pose {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub heading: f64,
    pub pitch: f64,
    pub roll: f64,
}

/// `vehicleLocalToWorld(veh, lx, ly, lz, out)`: un punto de los ejes del vehículo en el mundo. Alabeo (sobre Z), luego
/// cabeceo (morro arriba: giro de −pitch sobre X), luego rumbo (sobre Y).
pub fn local_a_mundo(v: &Pose, lx: f64, ly: f64, lz: f64) -> (f64, f64, f64) {
    let r = o_cero(v.roll);
    let (cr, sr) = (js::cos(r), js::sin(r));
    let x1 = lx * cr - ly * sr;
    let y1 = lx * sr + ly * cr;
    let p = -o_cero(v.pitch);
    let (cp, sp) = (js::cos(p), js::sin(p));
    let y2 = y1 * cp - lz * sp;
    let z2 = y1 * sp + lz * cp;
    let (ch, sh) = (js::cos(v.heading), js::sin(v.heading));
    (v.x + x1 * ch + z2 * sh, v.y + y2, v.z - x1 * sh + z2 * ch)
}

/// `worldToVehicleLocal(veh, wx, wy, wz, out, dir)`: un punto del mundo (o una dirección, con `dir`) en los ejes del
/// vehículo.
pub fn mundo_a_local(v: &Pose, wx: f64, wy: f64, wz: f64, dir: bool) -> (f64, f64, f64) {
    let (dx, dy, dz) = if dir {
        (wx, wy, wz)
    } else {
        (wx - v.x, wy - v.y, wz - v.z)
    };
    let (ch, sh) = (js::cos(v.heading), js::sin(v.heading));
    let x1 = dx * ch - dz * sh;
    let z2 = dx * sh + dz * ch;
    let p = -o_cero(v.pitch);
    let (cp, sp) = (js::cos(p), js::sin(p));
    let y1 = dy * cp + z2 * sp;
    let lz = -dy * sp + z2 * cp;
    let r = o_cero(v.roll);
    let (cr, sr) = (js::cos(r), js::sin(r));
    (x1 * cr + y1 * sr, -x1 * sr + y1 * cr, lz)
}

/// `type.seats[seat]`: un índice de JS solo existe si es un entero dentro del arreglo (−1, 0,5 o NaN dan `undefined`).
pub fn asiento_de(t: &TipoVehiculo, asiento: f64) -> Option<&'static Asiento> {
    if asiento >= 0.0 && asiento.fract() == 0.0 {
        t.seats.get(asiento as usize)
    } else {
        None
    }
}

/// `seatWorldPos(veh, type, seat, out)`: donde va la cadera del ocupante del asiento `seat` (`type.seats[seat] ||
/// type.seats[0]`).
pub fn posicion_asiento(v: &EstadoVehiculo, t: &TipoVehiculo, asiento: f64) -> (f64, f64, f64) {
    let s = asiento_de(t, asiento).unwrap_or(&t.seats[0]);
    local_a_mundo(&v.pose(), s.x, s.y, s.z)
}

/// `pushBodyOut(veh, circles, map, h, baseY, onContact)`: saca el cuerpo de lo que pisa (hasta 3 pasadas, primero el
/// círculo más metido) y le quita la velocidad que va contra el obstáculo. `base_y(m, cx, cz)` es la altura de la base
/// del tramo bajo el centro del círculo; `contacto(impact)` se llama en cada pasada con contacto.
pub fn empujar_cuerpo(
    v: &mut EstadoVehiculo,
    circulos: &[Circulo],
    m: &mut dyn MapaFisico,
    h: f64,
    base_y: &mut dyn FnMut(&mut dyn MapaFisico, f64, f64) -> f64,
    contacto: &mut dyn FnMut(f64),
) {
    for _ in 0..3 {
        let fx = js::sin(v.heading);
        let fz = js::cos(v.heading);
        let (mut px, mut pz, mut best) = (0.0, 0.0, 0.0);
        for c in circulos {
            let cx = v.x + fx * c.z;
            let cz = v.z + fz * c.z;
            let y = base_y(m, cx, cz);
            let (rx, rz) = deslizar(m, cx, y, cz, c.r, h);
            let dx = rx - cx;
            let dz = rz - cz;
            let d2 = dx * dx + dz * dz;
            if d2 > best {
                best = d2;
                px = dx;
                pz = dz;
            }
        }
        if best < 1e-8 {
            return;
        }
        v.x += px;
        v.z += pz;
        let len = best.sqrt();
        let nx = px / len;
        let nz = pz / len;
        let vn = v.vx * nx + v.vz * nz;
        if vn < 0.0 {
            v.vx -= nx * vn;
            v.vz -= nz * vn;
            v.speed = v.vx * js::sin(v.heading) + v.vz * js::cos(v.heading);
        }
        contacto(if vn < 0.0 { -vn } else { 0.0 });
    }
}
