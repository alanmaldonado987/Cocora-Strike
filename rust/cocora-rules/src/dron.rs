//! Los drones (`shared/drones.js`): el vuelo del Atlas, contra qué choca y la órbita del Halcón.

use crate::datos::{atlas, halcon, NOMBRES_DRON};
use crate::rayos::V3;
use cocora_map::espacial::Forma;
use cocora_math::js;
use cocora_sim::mapa::MapaFisico;

/// `DRONE_TYPES`, en su orden.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TipoDron {
    Atlas,
    Halcon,
}

impl TipoDron {
    pub const TODOS: [TipoDron; 2] = [TipoDron::Atlas, TipoDron::Halcon];

    pub fn desde(id: &str) -> Option<TipoDron> {
        TipoDron::TODOS.into_iter().find(|t| t.id() == id)
    }

    pub fn id(self) -> &'static str {
        match self {
            TipoDron::Atlas => "atlas",
            TipoDron::Halcon => "halcon",
        }
    }

    pub fn nombre(self) -> &'static str {
        NOMBRES_DRON[self as usize]
    }

    pub fn hp(self) -> f64 {
        match self {
            TipoDron::Atlas => atlas::HP,
            TipoDron::Halcon => halcon::HP,
        }
    }

    pub fn radio(self) -> f64 {
        match self {
            TipoDron::Atlas => atlas::RADIUS,
            TipoDron::Halcon => halcon::RADIUS,
        }
    }
}

/// Una entrada de `HALCON_WEAPONS`: `parts`, la pieza del modelo que se esconde con cada disparo (tantas como armas).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ArmaHalcon {
    pub id: &'static str,
    pub projectile: &'static str,
    pub cooldown_ms: f64,
    pub parts: &'static [&'static str],
}

/// Lo que `stepAtlasFlight` mueve.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VueloDron {
    pub pos: V3,
    pub vel: V3,
    pub yaw: f64,
    pub pitch: f64,
}

/// El mando del Atlas (`input`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mando {
    pub mx: f64,
    pub mz: f64,
    pub up: f64,
    pub yaw: f64,
    pub pitch: f64,
}

/// `stepAtlasFlight(d, input, dt)`
pub fn paso_atlas(d: &mut VueloDron, mando: Option<&Mando>, dt: f64) {
    let eje = |v: f64| js::max(-1.0, js::min(1.0, v));
    let (mx, mz, up) = mando.map_or((0.0, 0.0, 0.0), |m| (eje(m.mx), eje(m.mz), eje(m.up)));
    if let Some(m) = mando {
        d.yaw = m.yaw;
        d.pitch = js::max(-1.4, js::min(0.6, m.pitch));
    }
    let (fx, fz) = (js::sin(d.yaw), js::cos(d.yaw));
    let mut wx = fx * mz - js::cos(d.yaw) * mx;
    let mut wz = fz * mz + js::sin(d.yaw) * mx;
    let wl = js::hypot(&[wx, wz]);
    if wl > 1.0 {
        wx /= wl;
        wz /= wl;
    }
    let quiere = [
        wx * atlas::MAX_SPEED,
        up * atlas::CLIMB,
        wz * atlas::MAX_SPEED,
    ];
    let k = js::min(1.0, (atlas::ACCEL / atlas::MAX_SPEED) * dt * 2.2);
    d.vel[0] += (quiere[0] - d.vel[0]) * k;
    d.vel[2] += (quiere[2] - d.vel[2]) * k;
    d.vel[1] += (quiere[1] - d.vel[1]) * js::min(1.0, 4.0 * dt);
    for (p, v) in d.pos.iter_mut().zip(d.vel) {
        *p += v * dt;
    }
}

/// Lo que devuelve `droneSphereHit`: `None` en `colisionador`, el terreno.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ChoqueDron {
    pub colisionador: Option<usize>,
    /// `ground`
    pub piso: f64,
}

/// `droneSphereHit(map, x, y, z, r)`
pub fn choque_dron(mapa: &mut dyn MapaFisico, [x, y, z]: V3, r: f64) -> Option<ChoqueDron> {
    let piso = mapa.terreno(x, z);
    if y - r < piso {
        return Some(ChoqueDron {
            colisionador: None,
            piso,
        });
    }
    let cerca = mapa.colisiones().cerca(x, z, r + 1.0, r + 1.0);
    let toca = |&id: &usize| {
        let c = mapa.colisiones().colisionador(id);
        c.enabled
            && match c.forma {
                Forma::Caja {
                    min_x,
                    max_x,
                    min_y,
                    max_y,
                    min_z,
                    max_z,
                } => {
                    let cx = js::max(min_x, js::min(x, max_x));
                    let cy = js::max(min_y, js::min(y, max_y));
                    let cz = js::max(min_z, js::min(z, max_z));
                    (cx - x) * (cx - x) + (cy - y) * (cy - y) + (cz - z) * (cz - z) < r * r
                }
                Forma::Cilindro {
                    x: cx,
                    z: cz,
                    r: cr,
                    min_y,
                    max_y,
                } => y + r >= min_y && y - r <= max_y && js::hypot(&[x - cx, z - cz]) < cr + r,
            }
    };
    cerca.into_iter().find(toca).map(|id| ChoqueDron {
        colisionador: Some(id),
        piso,
    })
}

/// `halconOrbitPose(cx, cz, altY, ang)`: dónde va el Halcón en su órbita y su rumbo.
pub fn orbita_halcon(cx: f64, cz: f64, alt_y: f64, ang: f64) -> (V3, f64) {
    let r = halcon::ORBIT_RADIUS;
    let (sen, cos) = (js::sin(ang), js::cos(ang));
    ([cx + cos * r, alt_y, cz + sen * r], js::atan2(-sen, cos))
}
