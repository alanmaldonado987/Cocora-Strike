//! Balística (`shared/ballistics.js`): el tiro parabólico de los lanzables y la salida, el daño y la caída de las balas.
//! `computeBulletPath` (la polilínea de la trazadora) es solo del cliente.

use crate::arma::Arma;
use crate::datos::GRAVITY_SCALE;
use crate::rayos::V3;
use cocora_math::js;
use std::f64::consts::PI;

/// `solveLobVelocity(from, to, angleDeg, gravity)`: la velocidad para llegar a un punto con ese ángulo; si está muy alto,
/// el ángulo sube hasta que haya solución.
pub fn velocidad_parabola(de: V3, a: V3, angulo_grados: f64, gravedad: f64) -> V3 {
    let dx = a[0] - de[0];
    let dz = a[2] - de[2];
    let d = js::hypot(&[dx, dz]);
    if d < 0.5 {
        return [0.0, js::sqrt(2.0 * gravedad * 3.0), 0.0];
    }
    let h = a[1] - de[1];
    let mut theta = (angulo_grados * PI) / 180.0;
    for _ in 0..6 {
        let cos_t = js::cos(theta);
        let denom = 2.0 * (cos_t * cos_t) * (d * js::tan(theta) - h);
        if denom > 0.01 {
            let v = js::sqrt((gravedad * d * d) / denom);
            let vh = v * js::cos(theta);
            return [(dx / d) * vh, v * js::sin(theta), (dz / d) * vh];
        }
        theta = js::min(1.45, theta + 0.08);
    }
    [(dx / d) * 8.0, 18.0, (dz / d) * 8.0]
}

/// `lobPointAt(from, v, t, gravity)`
pub fn punto_parabola(de: V3, v: V3, t: f64, gravedad: f64) -> V3 {
    [
        de[0] + v[0] * t,
        de[1] + v[1] * t - 0.5 * gravedad * t * t,
        de[2] + v[2] * t,
    ]
}

/// Lo que devuelve `clampLobTarget`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Alcance {
    pub x: f64,
    pub z: f64,
    pub dist: f64,
    pub clamped: bool,
}

/// `clampLobTarget(from, target, minRange, maxRange)`
pub fn ajustar_alcance(de: V3, blanco: V3, min: f64, max: f64) -> Alcance {
    let dx = blanco[0] - de[0];
    let dz = blanco[2] - de[2];
    let d = js::hypot(&[dx, dz]);
    if d < 1e-6 {
        return Alcance {
            x: de[0],
            z: de[2] + min,
            dist: min,
            clamped: true,
        };
    }
    let dist = js::min(max, js::max(min, d));
    Alcance {
        x: de[0] + (dx / d) * dist,
        z: de[2] + (dz / d) * dist,
        dist,
        clamped: dist != d,
    }
}

/// `bulletGravityOf(spec)`
pub fn gravedad_bala(w: &Arma) -> f64 {
    w.bullet_gravity.unwrap_or(9.81) * GRAVITY_SCALE
}

/// `bulletLaunchVelocity(spec, dx, dy, dz)`: la velocidad de salida, con la corrección de la puesta a cero.
pub fn velocidad_salida(w: &Arma, d: V3) -> V3 {
    let v = w.muzzle_velocity.unwrap_or(0.0);
    let subida = if v > 0.0 {
        0.5 * gravedad_bala(w) * (w.zero_range.unwrap_or(0.0) / v)
    } else {
        0.0
    };
    [d[0] * v, d[1] * v + subida, d[2] * v]
}

/// `bulletTimeOfFlight(spec, dist)`
pub fn tiempo_de_vuelo(w: &Arma, dist: f64) -> f64 {
    match w.muzzle_velocity {
        Some(v) if v != 0.0 => dist / v,
        _ => 0.0,
    }
}

/// `damageFalloffMult(spec, dist)`
pub fn dano_por_distancia(w: &Arma, dist: f64) -> f64 {
    let min = w.min_damage_mult.unwrap_or(1.0);
    let (Some(desde), Some(hasta)) = (w.falloff_start, w.falloff_end) else {
        return 1.0;
    };
    if min >= 1.0 || dist <= desde {
        return 1.0;
    }
    if dist >= hasta {
        return min;
    }
    1.0 + ((min - 1.0) * (dist - desde)) / (hasta - desde)
}

/// `bulletDropAt(spec, dist)`: cuánto cae respecto a la línea de mira (negativo = por debajo).
pub fn caida_bala(w: &Arma, dist: f64) -> f64 {
    let v = w.muzzle_velocity.unwrap_or(0.0);
    if v <= 0.0 {
        return 0.0;
    }
    let g = gravedad_bala(w);
    let t = dist / v;
    0.5 * g * w.zero_range.unwrap_or(0.0) * t / v - 0.5 * g * t * t
}
