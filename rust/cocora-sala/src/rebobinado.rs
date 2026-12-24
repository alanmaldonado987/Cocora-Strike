//! Compensación de la latencia (`server/room/lagCompensation.js`): por dónde pasó cada quien en el último segundo, para
//! que un tiro acierte donde el tirador vio a su blanco. Los vehículos y los animales llegan con sus modos.

use crate::jugador::Jugador;
use crate::sala::Sala;
use cocora_math::js;
use cocora_rules::impacto::postura;
use std::collections::VecDeque;

/// Nunca se rebobina más que esto (ms): limita el abuso.
pub const MAX_REWIND_MS: f64 = 300.0;
const HISTORY_MS: f64 = 1000.0;

/// Cómo estaba un cuerpo en un tick (una entrada de `posHistory`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pasado {
    t: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub pitch: f64,
    /// `pose`: lo que daba `hitboxPoseOf`.
    pub postura: &'static str,
}

/// `wrap(a)`: el ángulo entre −π y π.
fn vuelta(a: f64) -> f64 {
    js::atan2(js::sin(a), js::cos(a))
}

/// `resolveRewindTime(viewTime, now)`: a qué hora rebobinar un tiro; `None`, a ninguna.
pub fn hora_que_vio(vista: Option<f64>, ahora: f64) -> Option<f64> {
    vista.map(|t| js::max(ahora - MAX_REWIND_MS, js::min(ahora, t)))
}

impl Jugador {
    /// `positionAt(p, t)` con lo que lee de ahí `intersectRayPlayer`.
    pub(crate) fn estaba(&self, t: f64) -> Pasado {
        let c = &self.cuerpo;
        let ya = Pasado {
            t,
            x: c.x,
            y: c.y,
            z: c.z,
            yaw: c.yaw,
            pitch: c.pitch,
            postura: postura(c, false),
        };
        let h = &self.recorrido;
        let (Some(primero), Some(ultimo)) = (h.front(), h.back()) else {
            return ya;
        };
        if t >= ultimo.t {
            return ya;
        }
        if t <= primero.t {
            return *primero;
        }
        let Some(i) = (1..h.len()).rev().find(|&i| h[i - 1].t <= t) else {
            return ya;
        };
        let (a, b) = (h[i - 1], h[i]);
        let dt = b.t - a.t;
        let k = (t - a.t) / if dt == 0.0 { 1.0 } else { dt };
        let cerca = if k < 0.5 { a } else { b };
        Pasado {
            t,
            x: a.x + (b.x - a.x) * k,
            y: a.y + (b.y - a.y) * k,
            z: a.z + (b.z - a.z) * k,
            yaw: a.yaw + vuelta(b.yaw - a.yaw) * k,
            pitch: cerca.pitch,
            postura: cerca.postura,
        }
    }
}

/// `pushHistory(entity, t)`
fn anotar(h: &mut VecDeque<Pasado>, p: Pasado) {
    h.push_back(p);
    while h.len() > 2 && p.t - h[0].t > HISTORY_MS {
        h.pop_front();
    }
}

impl Sala {
    /// `recordPositionHistory(now)`
    pub(crate) fn anotar_recorrido(&mut self, t: f64) {
        for p in self.jugadores.values_mut().filter(|p| p.en_juego()) {
            let c = &p.cuerpo;
            let ahora = Pasado {
                t,
                x: c.x,
                y: c.y,
                z: c.z,
                yaw: c.yaw,
                pitch: c.pitch,
                postura: postura(c, false),
            };
            anotar(&mut p.recorrido, ahora);
        }
    }
}
