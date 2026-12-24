//! Física de los explosivos que rebotan (`shared/grenade.js`): barrido de una esfera sobre el mundo de rayos, rozamiento
//! al apoyarse, arrastre en el agua y paso fijo. También la mecha cocinada.

use crate::arma::Explosivo;
use crate::rayos::{MapaConRayos, V3};
use cocora_map::valle_datos::{WATER_LEVEL, WORLD_HALF};
use cocora_math::js;

/// `GRENADE_CONFIG`
pub mod config {
    pub const RADIUS: f64 = 0.07;
    pub const GRAVITY: f64 = 9.81;
    pub const AIR_DRAG: f64 = 0.06;
    pub const WATER_DRAG: f64 = 3.2;
    pub const RESTITUTION: f64 = 0.25;
    pub const FRICTION: f64 = 0.55;
    pub const GROUND_FRICTION: f64 = 0.9;
    pub const GROUND_DRAG: f64 = 3.0;
    pub const REST_SPEED: f64 = 0.55;
    pub const STEP_DT: f64 = 1.0 / 60.0;
}
use config as c;

/// Coseno mínimo del ángulo de incidencia en el barrido (más rasante lo atrapa el apoyo en el suelo).
const MIN_SWEEP_COS: f64 = 0.2;

/// `clamp(v, lo, hi)`
fn acotar(v: f64, lo: f64, hi: f64) -> f64 {
    if v < lo {
        lo
    } else if v > hi {
        hi
    } else {
        v
    }
}

/// `canCookExplosive(cfg)`
pub fn se_cocina(e: &Explosivo) -> bool {
    e.bounce && !e.impact && e.fuse_ms.unwrap_or(0.0) > 0.0 && e.kind != "smoke"
}

/// `fuseLeftAfterCook(fuseMs, cookMs)`: 0 = explota en la mano.
pub fn mecha_tras_cocinar(mecha_ms: f64, cocina_ms: f64) -> f64 {
    let cocina = if cocina_ms.is_finite() {
        acotar(cocina_ms, 0.0, mecha_ms)
    } else {
        0.0
    };
    mecha_ms - cocina
}

/// Una granada en el aire o rodando.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Granada {
    pub pos: V3,
    pub vel: V3,
    pub resting: bool,
    /// `g.gravity`: `None`, la de siempre.
    pub gravity: Option<f64>,
}

fn punto(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

impl Granada {
    fn multiplicar(&mut self, k: f64) {
        self.vel = self.vel.map(|v| v * k);
    }
    /// Suma `d * k` a la posición.
    fn mover(&mut self, d: V3, k: f64) {
        for (p, d) in self.pos.iter_mut().zip(d) {
            *p += d * k;
        }
    }
    fn detener(&mut self) {
        self.vel = [0.0; 3];
        self.resting = true;
    }
}

/// `stepGrenade(map, g)`: un paso fijo de `config::STEP_DT`.
pub fn paso_granada(m: &mut dyn MapaConRayos, g: &mut Granada) {
    if g.resting {
        return;
    }
    let dt = c::STEP_DT;
    let r = c::RADIUS;
    let agua = m.mapa().nivel_agua().unwrap_or(WATER_LEVEL);
    let [x, y, z] = g.pos;
    let en_agua = y < agua && m.mapa().en_agua(x, y, z);
    g.vel[1] -= g.gravity.unwrap_or(c::GRAVITY) * if en_agua { 0.35 } else { 1.0 } * dt;
    let arrastre = if en_agua { c::WATER_DRAG } else { c::AIR_DRAG };
    g.multiplicar(js::exp(-arrastre * dt));

    // Apoyada en el suelo: sin velocidad hacia dentro de la superficie y con rozamiento
    let apoyo = m.rayo_con_normal(g.pos, [0.0, -1.0, 0.0], r + 0.03);
    if let Some(n) = apoyo.map(|h| h.normal).filter(|n| n[1] > 0.5) {
        let vn = punto(g.vel, n);
        if vn < 0.0 {
            for (v, n) in g.vel.iter_mut().zip(n) {
                *v -= vn * n;
            }
        }
        g.multiplicar(js::exp(-c::GROUND_DRAG * dt));
        let s = js::hypot(&g.vel);
        let dec = c::GROUND_FRICTION * c::GRAVITY * n[1] * dt;
        if s <= dec || s < c::REST_SPEED * 0.5 {
            g.detener();
            return;
        }
        g.multiplicar((s - dec) / s);
    }

    let mut queda = dt;
    for _ in 0..3 {
        if queda <= 1e-6 {
            break;
        }
        let speed = js::hypot(&g.vel);
        if speed < 1e-6 {
            break;
        }
        let d = g.vel.map(|v| v / speed);
        let len = speed * queda;
        // En ángulo rasante la esfera toca la superficie antes que el rayo del centro (recorrido = t − R / cos)
        let Some(h) = m.rayo_con_normal(g.pos, d, len + r / MIN_SWEEP_COS) else {
            g.mover(d, len);
            break;
        };
        let mut n = h.normal;
        if punto(n, d) > 0.0 {
            n = n.map(|x| -x);
        }
        let cos_a = -punto(n, d);
        let contacto = h.t - r / js::max(cos_a, MIN_SWEEP_COS);
        if contacto > len {
            g.mover(d, len);
            break;
        }
        let avance = js::max(0.0, contacto);
        g.mover(d, avance);
        queda -= avance / speed;
        let vn = punto(g.vel, n);
        let conserva = 1.0 - c::FRICTION;
        for (v, n) in g.vel.iter_mut().zip(n) {
            let tangente = *v - vn * n;
            *v = tangente * conserva - vn * n * c::RESTITUTION;
        }
        g.mover(n, 0.002);
        if n[1] > 0.65 && js::hypot(&g.vel) < c::REST_SPEED {
            g.detener();
            break;
        }
    }
    nunca_bajo_tierra(m, g);
}

/// El final de `stepGrenade`: nunca bajo el terreno ni fuera del mundo.
fn nunca_bajo_tierra(m: &mut dyn MapaConRayos, g: &mut Granada) {
    let suelo = m.mapa().terreno(g.pos[0], g.pos[2]);
    if g.pos[1] < suelo + c::RADIUS {
        g.pos[1] = suelo + c::RADIUS;
        if g.vel[1] < -1.0 {
            // Impacto real que no atrapó el barrido: mismo rozamiento de choque
            g.vel[0] *= 1.0 - c::FRICTION;
            g.vel[2] *= 1.0 - c::FRICTION;
        }
        if g.vel[1] < 0.0 {
            g.vel[1] = -g.vel[1] * c::RESTITUTION;
        }
        let vh = js::hypot(&[g.vel[0], g.vel[2]]);
        let dec = c::GROUND_FRICTION * c::GRAVITY * c::STEP_DT;
        let f = if vh > dec { (vh - dec) / vh } else { 0.0 };
        g.vel[0] *= f;
        g.vel[2] *= f;
        if js::hypot(&g.vel) < c::REST_SPEED {
            g.detener();
        }
    }
    let lim = m.mapa().medio_ancho().unwrap_or(WORLD_HALF) - 0.5;
    for eje in [0, 2] {
        if js::abs(g.pos[eje]) > lim {
            g.pos[eje] = acotar(g.pos[eje], -lim, lim);
            g.vel[eje] = -g.vel[eje] * c::RESTITUTION;
        }
    }
}
