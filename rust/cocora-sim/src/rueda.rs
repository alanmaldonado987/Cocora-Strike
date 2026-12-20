//! El pasajero de la Luna del Río (`shared/map/ferrisRide.js`): su paseo (`startFerrisEnter`), que el servidor guarda
//! en `state.ridingAttraction`, y su paso dentro de la cabina (`stepFerrisRider`).

use crate::config_datos::ferris_ride;
use cocora_map::huella::Valor;
use cocora_math::js;

/// `clamp` de `ferrisRide.js`
fn acotar(v: f64, a: f64, b: f64) -> f64 {
    if v < a {
        a
    } else if v > b {
        b
    } else {
        v
    }
}

/// `slotSide(slot)`: de qué lado de la cabina va el puesto (`slot ? 1 : -1`).
pub(crate) fn lado_puesto(slot: f64) -> f64 {
    // `slot` es verdadero salvo 0, −0 y NaN
    if slot != 0.0 && !slot.is_nan() {
        1.0
    } else {
        -1.0
    }
}

/// El paseo de un pasajero de la rueda (`type: 'ferris'`), con las claves de `startFerrisEnter`.
#[derive(Clone, Debug, PartialEq)]
pub struct Paseo {
    pub cabin_index: f64,
    pub slot: f64,
    /// `'enter'`, `'in'` o `'exit'`
    pub phase: &'static str,
    pub since: f64,
    pub walk: f64,
    pub wx: f64,
    pub wy: f64,
    pub wz: f64,
    pub gy: f64,
    pub lx: f64,
    pub lz: f64,
    pub seated: bool,
}

impl Paseo {
    /// `startFerrisEnter(cabinIndex, slot, from, frontY, clock, frontDist)`; `from` es `(x, y, z)`.
    pub fn entrar(
        cabin_index: f64,
        slot: f64,
        from: (f64, f64, f64),
        front_y: f64,
        clock: f64,
        front_dist: f64,
    ) -> Self {
        Self {
            cabin_index,
            slot,
            phase: "enter",
            since: clock,
            walk: acotar(front_dist / 3.0, 0.3, 1.1),
            wx: from.0,
            wy: from.1,
            wz: from.2,
            gy: front_y,
            lx: lado_puesto(slot) * 0.28,
            lz: 0.1,
            seated: false,
        }
    }

    /// El paseo como objeto de JS.
    pub fn valor(&self) -> Valor {
        let n = Valor::Num;
        Valor::objeto([
            ("type", Valor::Texto("ferris".to_string())),
            ("cabinIndex", n(self.cabin_index)),
            ("slot", n(self.slot)),
            ("phase", Valor::Texto(self.phase.to_string())),
            ("since", n(self.since)),
            ("walk", n(self.walk)),
            ("wx", n(self.wx)),
            ("wy", n(self.wy)),
            ("wz", n(self.wz)),
            ("gy", n(self.gy)),
            ("lx", n(self.lx)),
            ("lz", n(self.lz)),
            ("seated", Valor::Bool(self.seated)),
        ])
    }
}

/// `stepFerrisRider(ride, wishX, wishZ, toggleSeat, dt, rotY)`: un paso dentro de la cabina (andar entre sus paredes,
/// sentarse o levantarse). Mueve solo `lx` y `lz`; devuelve la velocidad respecto a la cabina en el mundo
/// `(vx, vz, speed)`.
pub fn paso_pasajero_rueda(
    p: &mut Paseo,
    wish_x: f64,
    wish_z: f64,
    sentarse: bool,
    dt: f64,
    rot_y: f64,
) -> (f64, f64, f64) {
    if sentarse {
        p.seated = !p.seated;
    }
    let c = js::cos(rot_y);
    let s = js::sin(rot_y);
    let x0 = p.lx;
    let z0 = p.lz;
    if p.seated {
        let dx = lado_puesto(p.slot) * ferris_ride::SEAT_X - x0;
        let dz = ferris_ride::SEAT_Z - z0;
        let d = js::hypot(&[dx, dz]);
        let k = if d > 1e-6 {
            js::min(1.0, (ferris_ride::SIT_SPEED * dt) / d)
        } else {
            0.0
        };
        p.lx += dx * k;
        p.lz += dz * k;
        return (0.0, 0.0, 0.0);
    }
    let m = ferris_ride::WALK_SPEED * dt;
    p.lx = acotar(
        x0 + (wish_x * c - wish_z * s) * m,
        -ferris_ride::LIM_X,
        ferris_ride::LIM_X,
    );
    let z = z0 + (wish_x * s + wish_z * c) * m;
    // Recién levantado de la banca: sale de ella hacia el centro
    p.lz = if z0 < ferris_ride::MIN_Z {
        js::min(ferris_ride::MIN_Z, js::max(z, z0 + m))
    } else {
        acotar(z, ferris_ride::MIN_Z, ferris_ride::MAX_Z)
    };
    let dx = (p.lx - x0) / dt;
    let dz = (p.lz - z0) / dt;
    (dx * c + dz * s, -dx * s + dz * c, js::hypot(&[dx, dz]))
}
