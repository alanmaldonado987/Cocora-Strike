//! Explosivos que se colocan (`shared/placedExplosives.js`): dónde queda la Claymore, su sensor y su daño dirigido,
//! cuántos puede tener cada jugador y la entrada de la lista del `world_tick`.

use crate::arma::Explosivo;
use crate::o;
use crate::rayos::V3;
use cocora_math::js;
use std::f64::consts::PI;

/// `SENSOR_BODY_RADIUS`
pub const SENSOR_BODY_RADIUS: f64 = 0.3;
/// `PLANT_TRIES`: a qué distancias se prueba plantar.
pub const PLANT_TRIES: [f64; 3] = [1.0, 0.8, 0.55];
/// `PLANT_FALLBACK`: a los pies, cuando delante no hay sitio.
pub const PLANT_FALLBACK: f64 = 0.3;
const PLANT_MAX_STEP: f64 = 0.6;
const PLANT_MAX_SLOPE: f64 = 0.3;
/// `PRACTICE_PLANTED_CAP`
pub const PRACTICE_PLANTED_CAP: f64 = 20.0;
/// `ORPHAN_C4_MS`
pub const ORPHAN_C4_MS: f64 = 180_000.0;
/// `DETONATOR_DELAY_MS`
pub const DETONATOR_DELAY_MS: f64 = 120.0;
/// `DETONATOR_STAGGER_MS`
pub const DETONATOR_STAGGER_MS: f64 = 110.0;
/// `DETONATOR_MIN_EQUIP_MS`
pub const DETONATOR_MIN_EQUIP_MS: f64 = 250.0;
/// `SENSOR_MAX_SLOPE`
pub const SENSOR_MAX_SLOPE: f64 = 0.45;

/// `probe`: lo que hay que saber del mapa para plantar.
pub trait Sonda {
    /// `floorAt(x, yFrom, z)`: el suelo bajo `desde_y`.
    fn piso(&mut self, x: f64, desde_y: f64, z: f64) -> f64;
    /// `water(x, z)`
    fn agua(&mut self, x: f64, z: f64) -> bool;
    /// `clear(a, b)`: ¿línea libre?
    fn libre(&mut self, a: V3, b: V3) -> bool;
}

/// Lo que devuelve `plantSpot`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SitioPlante {
    pub pos: V3,
    pub dist: f64,
    pub fallback: bool,
}

/// `plantSpot(feet, yaw, probe)`
pub fn punto_de_plante(pies: V3, yaw: f64, sonda: &mut dyn Sonda) -> SitioPlante {
    let fx = js::sin(yaw);
    let fz = js::cos(yaw);
    for d in PLANT_TRIES {
        let x = pies[0] + fx * d;
        let z = pies[2] + fz * d;
        let y = sonda.piso(x, pies[1] + 0.9, z);
        if !y.is_finite() || js::abs(y - pies[1]) > PLANT_MAX_STEP || sonda.agua(x, z) {
            continue;
        }
        // Cuesta: el suelo un poco delante y detrás del punto
        let ya = sonda.piso(x + fx * 0.3, y + 0.6, z + fz * 0.3);
        let yb = sonda.piso(x - fx * 0.3, y + 0.6, z - fz * 0.3);
        let firme = |h: f64| h.is_finite() && js::abs(h - y) <= PLANT_MAX_SLOPE;
        if !firme(ya) || !firme(yb) {
            continue;
        }
        // Sin pared (ni puerta) entre el pecho bajo del jugador y el punto
        if !sonda.libre([pies[0], pies[1] + 0.5, pies[2]], [x, y + 0.25, z]) {
            continue;
        }
        return SitioPlante {
            pos: [x, y, z],
            dist: d,
            fallback: false,
        };
    }
    SitioPlante {
        pos: [
            pies[0] + fx * PLANT_FALLBACK,
            pies[1],
            pies[2] + fz * PLANT_FALLBACK,
        ],
        dist: PLANT_FALLBACK,
        fallback: true,
    }
}

/// La línea del sensor: de `a` (el emisor) a `b`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sensor {
    pub a: V3,
    pub b: V3,
}

/// `sensorEnd(mine, len, height)`; `pendiente` es `mine.sensorSlope`.
pub fn linea_del_sensor(mina: V3, yaw: f64, pendiente: f64, largo: f64, alto: f64) -> Sensor {
    let fx = js::sin(yaw);
    let fz = js::cos(yaw);
    let a = [mina[0] + fx * 0.1, mina[1] + alto, mina[2] + fz * 0.1];
    let b = [
        a[0] + fx * largo,
        a[1] + o(pendiente, 0.0) * largo,
        a[2] + fz * largo,
    ];
    Sensor { a, b }
}

fn de_0_a_1(x: f64) -> f64 {
    js::max(0.0, js::min(1.0, x))
}

/// `segSegDist2(…)`: distancia² entre los segmentos `p0-p1` y `q0-q1` del plano XZ.
pub fn distancia2_segmentos(p0: [f64; 2], p1: [f64; 2], q0: [f64; 2], q1: [f64; 2]) -> f64 {
    let ux = p1[0] - p0[0];
    let uz = p1[1] - p0[1];
    let vx = q1[0] - q0[0];
    let vz = q1[1] - q0[1];
    let wx = p0[0] - q0[0];
    let wz = p0[1] - q0[1];
    let a = ux * ux + uz * uz;
    let b = ux * vx + uz * vz;
    let c = vx * vx + vz * vz;
    let d = ux * wx + uz * wz;
    let e = vx * wx + vz * wz;
    let det = a * c - b * b;
    if a < 1e-12 && c < 1e-12 {
        return wx * wx + wz * wz;
    }
    if a < 1e-12 {
        let t = de_0_a_1(e / c);
        let dx = p0[0] - (q0[0] + vx * t);
        let dz = p0[1] - (q0[1] + vz * t);
        return dx * dx + dz * dz;
    }
    if c < 1e-12 {
        let s = de_0_a_1(-d / a);
        let dx = p0[0] + ux * s - q0[0];
        let dz = p0[1] + uz * s - q0[1];
        return dx * dx + dz * dz;
    }
    // Cada parámetro es una fracción: numerador y denominador
    let (mut s_n, mut s_d, mut t_n, mut t_d);
    if det < 1e-12 {
        (s_n, s_d, t_n, t_d) = (0.0, 1.0, e, c);
    } else {
        (s_n, s_d, t_n, t_d) = (b * e - c * d, det, a * e - b * d, det);
        if s_n < 0.0 {
            (s_n, t_n, t_d) = (0.0, e, c);
        } else if s_n > s_d {
            (s_n, t_n, t_d) = (s_d, e + b, c);
        }
    }
    let mut ajustar_s = |n: f64| {
        if n < 0.0 {
            s_n = 0.0;
        } else if n > a {
            s_n = s_d;
        } else {
            (s_n, s_d) = (n, a);
        }
    };
    if t_n < 0.0 {
        t_n = 0.0;
        ajustar_s(-d);
    } else if t_n > t_d {
        t_n = t_d;
        ajustar_s(-d + b);
    }
    let fraccion = |n: f64, d: f64| if js::abs(n) < 1e-12 { 0.0 } else { n / d };
    let sc = fraccion(s_n, s_d);
    let tc = fraccion(t_n, t_d);
    let dx = wx + sc * ux - tc * vx;
    let dz = wz + sc * uz - tc * vz;
    dx * dx + dz * dz
}

/// La altura de la línea del sensor en el punto más cercano a (x, z).
pub fn altura_del_sensor(s: &Sensor, en: [f64; 2]) -> f64 {
    let ux = s.b[0] - s.a[0];
    let uz = s.b[2] - s.a[2];
    let l2 = ux * ux + uz * uz;
    let t = if l2 > 1e-9 {
        de_0_a_1(((en[0] - s.a[0]) * ux + (en[1] - s.a[2]) * uz) / l2)
    } else {
        0.0
    };
    s.a[1] + (s.b[1] - s.a[1]) * t
}

/// `sensorCrossed(s, x0, z0, x1, z1, feetY, height)`: ¿el cuerpo cruzó o toca la línea al pasar de `de` a `a` (x, z)?
pub fn sensor_cruzado(s: &Sensor, de: [f64; 2], a: [f64; 2], pies_y: f64, alto: f64) -> bool {
    let y = altura_del_sensor(s, a);
    if y < pies_y - 0.15 || y > pies_y + alto {
        return false;
    }
    distancia2_segmentos(de, a, [s.a[0], s.a[2]], [s.b[0], s.b[2]])
        <= SENSOR_BODY_RADIUS * SENSOR_BODY_RADIUS
}

/// `claymoreDamageFactor(cfg, yaw, dx, dz, d)`: la fracción del daño máximo para algo a (dx, dz) y a distancia `d`.
pub fn factor_claymore(e: &Explosivo, yaw: f64, dx: f64, dz: f64, d: f64) -> f64 {
    let h = js::hypot(&[dx, dz]);
    let cos = if h > 0.05 {
        (dx * js::sin(yaw) + dz * js::cos(yaw)) / h
    } else {
        1.0
    };
    let medio = (o(e.cone_deg.unwrap_or(0.0), 60.0) / 2.0) * (PI / 180.0);
    let mut k = 0.0;
    if cos >= js::cos(medio) && d <= e.radius {
        k = 1.0 - 0.8 * (d / e.radius);
    }
    let atras = e.back_radius.unwrap_or(0.0);
    if atras > 0.0 && d <= atras {
        let rebufo = (e.back_damage.unwrap_or(0.0) / e.damage) * (1.0 - 0.5 * (d / atras));
        k = js::max(k, rebufo);
    }
    k
}

/// `plantedLimit(cfg, practice)`
pub fn limite_plantados(e: &Explosivo, practica: bool) -> f64 {
    let n = o(e.max_planted.unwrap_or(0.0), 1.0);
    if practica {
        js::max(n, PRACTICE_PLANTED_CAP)
    } else {
        n
    }
}

/// Lo que `packPlaced` lee de un explosivo colocado. Lo que en JS puede faltar es una `Option`.
#[derive(Clone, Debug, PartialEq)]
pub struct Colocado<'a> {
    pub id: &'a str,
    pub tipo: &'a str,
    pub pos: V3,
    /// `nx`, `ny`, `nz`; `None`, hacia arriba.
    pub normal: Option<V3>,
    pub yaw: f64,
    /// Una Claymore: cuándo queda armada.
    pub armada_en: Option<f64>,
    pub sensor_len: f64,
    pub sensor_slope: f64,
    pub dueno: Option<&'a str>,
    /// Pegado a un vehículo: su id, y la posición y la normal en sus ejes.
    pub vehiculo: Option<(&'a str, V3, V3)>,
}

/// Un valor de la entrada: texto o número.
#[derive(Clone, Debug, PartialEq)]
pub enum Dato {
    Texto(String),
    Num(f64),
}

/// `Math.round(v * k) / k + 0`
fn redondear(v: f64, k: f64) -> f64 {
    js::round(v * k) / k + 0.0
}

/// `packPlaced(pr, now)`: la entrada de la lista `placed` del `world_tick`.
pub fn empacar_colocado(p: &Colocado, now: f64) -> [Dato; 20] {
    let q2 = |v: f64| Dato::Num(redondear(v, 100.0));
    let q3 = |v: f64| Dato::Num(redondear(v, 1000.0));
    let t = |s: &str| Dato::Texto(s.to_string());
    let [nx, ny, nz] = p.normal.unwrap_or([0.0, 1.0, 0.0]);
    let (veh, l, ln) = p.vehiculo.unwrap_or(("", [0.0; 3], [0.0; 3]));
    let pos = if p.vehiculo.is_some() {
        [0.0; 3]
    } else {
        p.pos
    };
    let armada = p.armada_en.is_none_or(|t| now >= t);
    [
        t(p.id),
        t(p.tipo),
        q2(pos[0]),
        q2(pos[1]),
        q2(pos[2]),
        q3(nx),
        q3(ny),
        q3(nz),
        q3(p.yaw),
        Dato::Num(f64::from(u8::from(armada))),
        q2(p.sensor_len),
        t(p.dueno.unwrap_or("")),
        t(veh),
        q3(l[0]),
        q3(l[1]),
        q3(l[2]),
        q3(ln[0]),
        q3(ln[1]),
        q3(ln[2]),
        q3(p.sensor_slope),
    ]
}
