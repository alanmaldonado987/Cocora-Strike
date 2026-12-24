//! Balas con tiempo de vuelo (`shared/bulletSim.js`): un pool de capacidad fija, el avance por tramos de la parábola
//! exacta y la perforación de un salto.
//!
//! En JavaScript el pool son arreglos planos (`Float32Array`); aquí, un vector de balas con los mismos números en `f32`:
//! las cuentas van en `f64` y se redondean al guardar, como allá. Quién disparó y con qué arma va en `dato`.

use crate::arma::Arma;
use crate::balistica::{gravedad_bala, velocidad_salida};
use crate::rayos::V3;
use cocora_map::espacial::Forma;
use cocora_math::js;

/// `MAX_ACTIVE_BULLETS`
pub const MAX_ACTIVE_BULLETS: usize = 256;
/// `BULLET_STEP_S`: un tick del servidor (20 Hz).
pub const BULLET_STEP_S: f64 = 0.05;
/// `MAX_BULLET_PIERCES`
pub const MAX_BULLET_PIERCES: i32 = 1;

/// `PierceRule`: qué le hace un material a la bala que lo atraviesa.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ReglaPerforacion {
    pub min_pen: f64,
    pub dmg_lo: f64,
    pub dmg_hi: f64,
    pub speed_mult: f64,
}

/// `PIERCE_GLASS`: toda bala lo rompe y sigue.
pub const PIERCE_GLASS: ReglaPerforacion = ReglaPerforacion {
    min_pen: 0.0,
    dmg_lo: 0.85,
    dmg_hi: 1.0,
    speed_mult: 1.0,
};
/// `PIERCE_SHUTTER`: contraventana.
pub const PIERCE_SHUTTER: ReglaPerforacion = ReglaPerforacion {
    min_pen: 1.0,
    dmg_lo: 0.65,
    dmg_hi: 0.85,
    speed_mult: 1.0,
};
/// `PIERCE_WOOD`: puerta, baranda de balcón y cerca de madera.
pub const PIERCE_WOOD: ReglaPerforacion = ReglaPerforacion {
    min_pen: 2.0,
    dmg_lo: 0.55,
    dmg_hi: 0.85,
    speed_mult: 0.75,
};

/// `pierceRuleFor(tag, isShutter)`: `None` si el material para cualquier bala.
pub fn regla_material(tag: Option<&str>, contraventana: bool) -> Option<ReglaPerforacion> {
    match tag? {
        "window" => Some(PIERCE_GLASS),
        "door" if contraventana => Some(PIERCE_SHUTTER),
        "door" | "fence" | "balcony_rail" => Some(PIERCE_WOOD),
        _ => None,
    }
}

impl ReglaPerforacion {
    /// `pierceDamageMult(rule, penPower)`
    pub fn dano(&self, poder: f64) -> f64 {
        let k = js::min(1.0, js::max(0.0, poder / 5.0));
        self.dmg_lo + (self.dmg_hi - self.dmg_lo) * k
    }
}

/// Los números de una bala, desde su último origen (el disparo o la salida del último material atravesado).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VueloBala {
    pub ox: f32,
    pub oy: f32,
    pub oz: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub g: f32,
    /// Segundos desde ese origen.
    pub t: f32,
    pub age: f32,
    pub max_age: f32,
    pub travelled: f32,
    pub dmg_scale: f32,
    pub speed_next: f32,
    pub pierces: i32,
}

/// `pool.campo[i] += x` en un `Float32Array`.
fn sumar(campo: &mut f32, x: f64) {
    *campo = (f64::from(*campo) + x) as f32;
}

/// `pool.campo[i] *= x` en un `Float32Array`.
fn multiplicar(campo: &mut f32, x: f64) {
    *campo = (f64::from(*campo) * x) as f32;
}

impl VueloBala {
    /// `spawnBullet(pool, …)`
    fn nuevo(p: V3, v: V3, g: f64, max_age: f64) -> VueloBala {
        VueloBala {
            ox: p[0] as f32,
            oy: p[1] as f32,
            oz: p[2] as f32,
            vx: v[0] as f32,
            vy: v[1] as f32,
            vz: v[2] as f32,
            g: g as f32,
            t: 0.0,
            age: 0.0,
            max_age: max_age as f32,
            travelled: 0.0,
            dmg_scale: 1.0,
            speed_next: 1.0,
            pierces: 0,
        }
    }

    /// `bulletPointAt(pool, i, t)`
    pub fn punto(&self, t: f64) -> V3 {
        [
            f64::from(self.ox) + f64::from(self.vx) * t,
            f64::from(self.oy) + f64::from(self.vy) * t - 0.5 * f64::from(self.g) * t * t,
            f64::from(self.oz) + f64::from(self.vz) * t,
        ]
    }

    /// `canPierce(pool, i, rule, penPower)`
    pub fn puede_atravesar(&self, regla: Option<&ReglaPerforacion>, poder: f64) -> bool {
        regla.is_some_and(|r| self.pierces < MAX_BULLET_PIERCES && poder >= r.min_pen)
    }

    /// `pierceBullet(pool, i, rule, penPower)`: gasta el salto en ese material.
    pub fn atravesar(&mut self, regla: &ReglaPerforacion, poder: f64) {
        self.pierces += 1;
        multiplicar(&mut self.dmg_scale, regla.dano(poder));
        self.speed_next = regla.speed_mult as f32;
    }
}

/// Una bala viva.
#[derive(Clone, Debug)]
pub struct Bala<T> {
    pub vuelo: VueloBala,
    /// `pool.refs[i]`: lo que no son números (quién, el arma…).
    pub dato: T,
}

/// Cómo quedó una bala tras avanzar.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EstadoBala {
    /// `BULLET_FLYING`
    Volando,
    /// `BULLET_STOPPED`: dio en algo.
    Detenida,
    /// `BULLET_EXPIRED`: llegó al final de su alcance.
    Agotada,
}

/// `BulletTracer`: lo que la bala prueba en cada tramo.
pub trait Trazador<T> {
    /// Distancia al primer impacto del tramo, o un negativo si no hay.
    fn lanzar(&mut self, bala: &Bala<T>, o: V3, d: V3, len: f64) -> f64;
    /// Qué pasa ahí: 0 o más es lo que mide el material atravesado (tras `VueloBala::atravesar`); un negativo, la bala se
    /// queda.
    fn golpe(&mut self, bala: &mut Bala<T>, p: V3, d: V3) -> f64;
}

/// `sweepBullet(pool, i, dt, tracer)`: avanza `dt` segundos probando la cuerda de cada tramo.
pub fn avanzar<T>(b: &mut Bala<T>, dt: f64, trazador: &mut dyn Trazador<T>) -> EstadoBala {
    let mut left = dt;
    for _ in 0..=MAX_BULLET_PIERCES + 1 {
        let v = b.vuelo;
        let step = js::min(left, f64::from(v.max_age) - f64::from(v.age));
        if step <= 1e-6 || step.is_nan() {
            return EstadoBala::Agotada;
        }
        let t0 = f64::from(v.t);
        let t1 = t0 + step;
        let g = f64::from(v.g);
        let a = v.punto(t0);
        let fin = v.punto(t1);
        let d = [fin[0] - a[0], fin[1] - a[1], fin[2] - a[2]];
        let len = js::hypot(&d);
        let (u, choque) = if len > 1e-9 {
            let u = [d[0] / len, d[1] / len, d[2] / len];
            (u, trazador.lanzar(b, a, u, len))
        } else {
            ([0.0, 0.0, 1.0], -1.0)
        };
        if !(0.0..=len).contains(&choque) {
            let v = &mut b.vuelo;
            v.t = t1 as f32;
            sumar(&mut v.age, step);
            sumar(&mut v.travelled, len);
            return if f64::from(v.age) >= f64::from(v.max_age) - 1e-6 {
                EstadoBala::Agotada
            } else {
                EstadoBala::Volando
            };
        }
        let used = (step * choque) / len;
        let th = t0 + used;
        let h = [
            a[0] + u[0] * choque,
            a[1] + u[1] * choque,
            a[2] + u[2] * choque,
        ];
        sumar(&mut b.vuelo.travelled, choque);
        sumar(&mut b.vuelo.age, used);
        let grosor = trazador.golpe(b, h, u);
        if grosor < 0.0 || grosor.is_nan() {
            return EstadoBala::Detenida;
        }
        // Sigue al otro lado del material, con la velocidad que tenía al tocarlo (menos lo que le quitó)
        let v = &mut b.vuelo;
        let k = f64::from(v.speed_next);
        let salto = grosor + 0.02;
        v.vy = ((f64::from(v.vy) - g * th) * k) as f32;
        multiplicar(&mut v.vx, k);
        multiplicar(&mut v.vz, k);
        v.ox = (h[0] + u[0] * salto) as f32;
        v.oy = (h[1] + u[1] * salto) as f32;
        v.oz = (h[2] + u[2] * salto) as f32;
        v.t = 0.0;
        v.speed_next = 1.0;
        sumar(&mut v.travelled, salto);
        left -= used;
    }
    EstadoBala::Detenida
}

/// `BulletPool`: las balas vivas, hasta `capacidad`.
#[derive(Clone, Debug)]
pub struct Balas<T> {
    vivas: Vec<Bala<T>>,
    capacidad: usize,
}

impl<T> Balas<T> {
    /// `createBulletPool(capacity)`
    pub fn nuevo(capacidad: usize) -> Balas<T> {
        Balas {
            vivas: Vec::with_capacity(capacidad),
            capacidad,
        }
    }

    pub fn vivas(&self) -> &[Bala<T>] {
        &self.vivas
    }

    /// `spawnWeaponBullet(pool, o, d, spec, range)`: su índice, o `None` si el pool está lleno. Un arma sin velocidad
    /// (machete) cubre todo su alcance en el primer tramo, en línea recta.
    pub fn lanzar(&mut self, o: V3, d: V3, w: &Arma, alcance: f64, dato: T) -> Option<usize> {
        let vuelo = if w.muzzle_velocity.is_some_and(|v| v > 0.0) {
            let v = velocidad_salida(w, d);
            VueloBala::nuevo(o, v, gravedad_bala(w), alcance / js::hypot(&v))
        } else {
            let v = alcance / BULLET_STEP_S;
            VueloBala::nuevo(o, [d[0] * v, d[1] * v, d[2] * v], 0.0, BULLET_STEP_S)
        };
        if self.vivas.len() >= self.capacidad {
            return None;
        }
        self.vivas.push(Bala { vuelo, dato });
        Some(self.vivas.len() - 1)
    }

    pub fn vivas_mut(&mut self) -> &mut [Bala<T>] {
        &mut self.vivas
    }

    /// Una bala que ya venía volando, si cabe.
    pub fn agregar(&mut self, bala: Bala<T>) {
        if self.vivas.len() < self.capacidad {
            self.vivas.push(bala);
        }
    }

    /// Deja en `i` la bala ya movida.
    pub fn cambiar(&mut self, i: usize, bala: Bala<T>) {
        self.vivas[i] = bala;
    }

    /// `sweepBullet(pool, i, dt, tracer)`
    pub fn avanzar(&mut self, i: usize, dt: f64, trazador: &mut dyn Trazador<T>) -> EstadoBala {
        avanzar(&mut self.vivas[i], dt, trazador)
    }

    /// `removeBullet(pool, i)`: la última ocupa su hueco, así que quien recorre hacia atrás no se salta ninguna.
    pub fn soltar(&mut self, i: usize) -> Bala<T> {
        self.vivas.swap_remove(i)
    }
}

/// `boxExitDistance(col, x, y, z, dx, dy, dz)`: lo que recorre el rayo dentro de la caja; sin caja conocida, 0,3 m.
pub fn salida_de_caja(forma: Option<&Forma>, p: V3, d: V3) -> f64 {
    let Some(&Forma::Caja {
        min_x,
        max_x,
        min_y,
        max_y,
        min_z,
        max_z,
    }) = forma
    else {
        return 0.3;
    };
    let mut t = f64::INFINITY;
    for (eje, (min, max)) in [(min_x, max_x), (min_y, max_y), (min_z, max_z)]
        .into_iter()
        .enumerate()
    {
        if d[eje] > 1e-9 {
            t = js::min(t, (max - p[eje]) / d[eje]);
        } else if d[eje] < -1e-9 {
            t = js::min(t, (min - p[eje]) / d[eje]);
        }
    }
    if t.is_finite() {
        js::max(0.0, js::min(2.0, t))
    } else {
        0.3
    }
}
