//! Movimiento del parque de diversiones de la Zona Sur y del tablero del levadizo (`shared/map/maleconMovingColliders.js`):
//! poses de los carros chocones, las sillas voladoras y el barco, y las medidas de las piezas que los siguen.

use super::datos::constantes_sur;
use crate::malecon::corredor::{a_mundo, perfil_cz};
use crate::malecon::datos::{campo, num};
use cocora_math::js;
use std::f64::consts::PI;
use std::sync::OnceLock;

/// `TAU` (no se exporta).
pub(crate) const TAU: f64 = PI * 2.0;
/// `ROT` (no se exporta).
const ROT: f64 = -PI / 4.0;

/// `SOUTH_PARK_MOTION`.
pub(crate) mod movimiento {
    pub const BUMPER_CARS: usize = 6;
    pub const BUMPER_CAR_RADIUS: f64 = 0.95;
    pub const BUMPER_CAR_TOP: f64 = 1.2;
    pub const SWING_SEATS: usize = 14;
    pub const SWING_SPEED: f64 = 1.1;
    pub const SWING_ARM: f64 = 3.6;
    pub const SWING_CHAIN: f64 = 5.6;
    pub const SWING_TILT: f64 = 0.55;
    pub const SHIP_FREQ: f64 = 0.85;
    pub const SHIP_AMP: f64 = 0.95;
}

/// `LEAF` (no se exporta): tablero levantado.
pub(crate) mod hoja {
    pub const STEP: f64 = 1.25;
    pub const STEP_OFF: f64 = 1.0;
    pub const HALF: f64 = 1.0;
    pub const SLAB: f64 = 0.5;
    pub const HINGE_Y: f64 = 0.3;
    pub const WALKABLE_MAX: f64 = 0.45;
}

/// Las atracciones de `SOUTH_CITY.park` que se mueven.
#[derive(Debug)]
pub(crate) struct Parque {
    /// `bumper`: `[cx0, cx1, off0, off1]`.
    pub bumper: [f64; 4],
    /// `swings`: `[cx, off, top]`.
    pub swings: [f64; 3],
    /// `ship`: `[cx, off, len, w, top]`.
    pub ship: [f64; 5],
}

pub(crate) fn parque() -> &'static Parque {
    static P: OnceLock<Parque> = OnceLock::new();
    P.get_or_init(|| {
        let pk = campo(constantes_sur().crudo("SOUTH_CITY"), "park");
        let b = campo(pk, "bumper");
        let sw = campo(pk, "swings");
        let sh = campo(pk, "ship");
        Parque {
            bumper: [num(b, "cx0"), num(b, "cx1"), num(b, "off0"), num(b, "off1")],
            swings: [num(sw, "cx"), num(sw, "off"), num(sw, "top")],
            ship: [
                num(sh, "cx"),
                num(sh, "off"),
                num(sh, "len"),
                num(sh, "w"),
                num(sh, "top"),
            ],
        }
    })
}

/// `southBumperCarPose(profile, k, t)`: `{ x, y, z, rotY }`.
#[derive(Debug, Clone, Copy)]
pub struct PoseCarro {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub rot_y: f64,
}

/// `southBumperCarPose(profile, k, t)`: carro chocón `k` en el reloj `t`.
pub fn pose_carro_choque(perfil: &[[f64; 2]], k: usize, t: f64) -> PoseCarro {
    let [cx0, cx1, off0, off1] = parque().bumper;
    let ccx = (cx0 + cx1) / 2.0;
    let coff = (off0 + off1) / 2.0;
    let r = 3.0 + (k % 3) as f64 * 1.8;
    let w = 0.5 + (k % 2) as f64 * 0.25;
    let a = (k as f64 / movimiento::BUMPER_CARS as f64) * TAU + t * w;
    let lx = js::cos(a) * r * 1.6;
    let lz = js::sin(a * 1.3) * r;
    let (x, z) = a_mundo(ccx + lx, perfil_cz(perfil, ccx) + coff + lz);
    PoseCarro {
        x,
        y: 0.25,
        z,
        rot_y: ROT - a,
    }
}

/// `southSwingSeatPose(profile, i, t)`: centro del asiento `{ x, y, z }`.
#[derive(Debug, Clone, Copy)]
pub struct PoseSilla {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

/// `southSwingSeatPose(profile, i, t)`: silla voladora `i` en el reloj `t`.
pub fn pose_silla(perfil: &[[f64; 2]], i: usize, t: f64) -> PoseSilla {
    use movimiento::*;
    let [scx, soff, top] = parque().swings;
    let (hx, hz) = a_mundo(scx, perfil_cz(perfil, scx) + soff);
    let th = (i as f64 / SWING_SEATS as f64) * TAU + t * SWING_SPEED;
    let r = SWING_ARM + SWING_CHAIN * js::sin(SWING_TILT);
    PoseSilla {
        x: hx + r * js::cos(th),
        y: top - SWING_CHAIN * js::cos(SWING_TILT),
        z: hz - r * js::sin(th),
    }
}

/// `southShipAngle(t)`: giro (rad) del barco que se mece.
pub fn angulo_barco(t: f64) -> f64 {
    js::sin(t * movimiento::SHIP_FREQ) * movimiento::SHIP_AMP
}
