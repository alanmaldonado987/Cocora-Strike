//! Vuelo de los proyectiles de las armas pesadas (`shared/heavyFlight.js`): el cohete del RPG-7 por la curva exacta de su
//! motor, y la parábola de lo que no lleva motor.
//!
//! No están `lobElevationDeg` (su tabla está vacía desde que se quitaron los morteros; `hornearReglas.mjs` se detiene si
//! vuelve a tener algo) ni lo que solo dibuja o avisa el cliente (`rocketPointAt`, `rocketLit`, `lobArmClear`).

use crate::rayos::V3;
use cocora_math::js;

/// `RocketProfile`: una entrada de `ROCKET_FLIGHT` (m/s, s, m/s²).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PerfilCohete {
    pub eject_speed: f64,
    pub ignite_s: f64,
    pub accel: f64,
    pub max_speed: f64,
}

impl PerfilCohete {
    /// `rocketDistanceAt(P, t)`: metros recorridos a lo largo de la mira.
    pub fn distancia(&self, t: f64) -> f64 {
        if t <= 0.0 {
            return 0.0;
        }
        if t <= self.ignite_s {
            return self.eject_speed * t;
        }
        let s0 = self.eject_speed * self.ignite_s;
        let burn = (self.max_speed - self.eject_speed) / self.accel;
        let tb = t - self.ignite_s;
        if tb <= burn {
            return s0 + self.eject_speed * tb + 0.5 * self.accel * tb * tb;
        }
        s0 + self.eject_speed * burn + 0.5 * self.accel * burn * burn + self.max_speed * (tb - burn)
    }

    /// `rocketSpeedAt(P, t)`
    pub fn rapidez(&self, t: f64) -> f64 {
        if t < self.ignite_s {
            return self.eject_speed;
        }
        js::min(
            self.max_speed,
            self.eject_speed + self.accel * (t - self.ignite_s),
        )
    }
}

/// `FlightBody`: lo que `stepFlight` lee y cambia de un proyectil.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CuerpoVuelo {
    pub vel: V3,
    pub gravity: f64,
    /// Con motor, la curva del cohete hacia `dir`; sin él, parábola.
    pub motor: Option<PerfilCohete>,
    pub flight_t: f64,
    /// Dirección de salida, unitaria.
    pub dir: V3,
}

/// `stepFlight(pr, dt)`: el desplazamiento de este paso (quien llama mira antes si choca), con la velocidad y el reloj de
/// vuelo ya puestos al día.
pub fn paso_vuelo(p: &mut CuerpoVuelo, dt: f64) -> V3 {
    let t0 = p.flight_t;
    let t1 = t0 + dt;
    p.flight_t = t1;
    let g = p.gravity;
    if let Some(motor) = p.motor {
        let [dx, dy, dz] = p.dir;
        let ds = motor.distancia(t1) - motor.distancia(t0);
        let s = motor.rapidez(t1);
        p.vel = [dx * s, dy * s - g * t1, dz * s];
        return [dx * ds, dy * ds - 0.5 * g * (t1 * t1 - t0 * t0), dz * ds];
    }
    let [vx, vy, vz] = p.vel;
    p.vel[1] -= g * dt;
    [vx * dt, vy * dt - 0.5 * g * dt * dt, vz * dt]
}
