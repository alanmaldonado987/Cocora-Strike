//! Movimiento de los bots con Detour Crowd (`server/nav/botCrowd.js`). La física manda sobre la posición: el bot camina
//! hacia un «cebo» un poco adelante de su agente y, si se separa de él, el agente se teletransporta al bot.

use crate::recast::{Agente, IdAgente, Malla, Multitud};
use cocora_math::js;
use indexmap::IndexMap;
use std::sync::Arc;

/// `CROWD_LEAD_S`
const ADELANTO_S: f64 = 0.3;
/// `CROWD_DRIFT_M` y `CROWD_DRIFT_Y`
const SEPARACION_M: f64 = 1.0;
const SEPARACION_Y: f64 = 1.5;
/// `CROWD_RETARGET_M` y `CROWD_RETARGET_MS`
const OTRO_OBJETIVO_M: f64 = 4.0;
const OTRO_OBJETIVO_MS: f64 = 3000.0;
/// `CROWD_STUCK_TICKS`
const TICKS_ATASCADO: u32 = 8;
/// `CROWD_BLOCKED_MS`
const BLOQUEADO_MS: f64 = 900.0;
/// `CROWD_GIVEUP_STREAK`, `CROWD_STREAK_MS` y `CROWD_GIVEUP_MS`
const BLOQUEOS_SEGUIDOS: u32 = 3;
const RACHA_MS: f64 = 3000.0;
const DEJAR_MS: f64 = 3000.0;
/// `CROWD_IDLE_FAR_M` y `CROWD_IDLE_TICKS`
const QUIETO_LEJOS_M: f64 = 2.0;
const TICKS_QUIETO: u32 = 10;
/// `CROWD_MAX_AGENTS` y el `maxAgentRadius` de la multitud
const MAX_AGENTES: u16 = 48;
const RADIO_MAXIMO: f32 = 0.6;

/// `DT_CROWDAGENT_STATE_INVALID`
const AGENTE_SIN_MALLA: u8 = 0;
/// `DT_CROWDAGENT_TARGET_NONE`, `_FAILED` y `_VALID`: ni está pidiendo la ruta ni la espera.
const OBJETIVO_RESUELTO: [u8; 3] = [0, 1, 2];

/// Lo que se recuerda de cada bot (una entrada de `entries`).
#[derive(Debug, Clone)]
pub struct PuestoBot {
    pub agente: IdAgente,
    pub objetivo: Option<[f64; 2]>,
    pub objetivo_en: f64,
    pub vel_maxima: f64,
    pub usado: bool,
    pub yaw: f64,
    pub ultimo: [f64; 2],
    pub ultimo_en: f64,
    pub ultima_vel: f64,
    pub ticks_atascado: u32,
    pub bloqueado_hasta: f64,
    pub racha: u32,
    pub ultimo_bloqueo: f64,
    pub ticks_quieto: u32,
}

/// Hacia dónde y a qué velocidad debe caminar el bot este tick (lo que devuelve `steer`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Guia {
    pub yaw: f64,
    pub velocidad: f64,
    /// Lleva un rato sin avanzar: que esquive con su sonda local hacia `yaw`.
    pub bloqueado: bool,
}

/// `BotCrowd`
pub struct MultitudBots {
    multitud: Multitud,
    puestos: IndexMap<String, PuestoBot>,
    /// `giveUpUntil`: bots que dejaron la multitud un rato.
    dejaron_hasta: IndexMap<String, f64>,
}

fn separado(a: &Agente, bot: [f64; 3]) -> bool {
    let p = a.pos.map(f64::from);
    js::hypot(&[p[0] - bot[0], p[2] - bot[2]]) > SEPARACION_M
        || js::abs(p[1] - bot[1]) > SEPARACION_Y
}

/// `offMesh`: el bot no está sobre la malla (un tejado, una roca).
fn fuera(a: &Agente, bot: [f64; 3]) -> bool {
    a.estado == AGENTE_SIN_MALLA || separado(a, bot)
}

impl MultitudBots {
    pub fn nueva(malla: Arc<Malla>) -> MultitudBots {
        MultitudBots {
            multitud: Multitud::nueva(malla, MAX_AGENTES, RADIO_MAXIMO)
                .expect("Detour no pudo crear la multitud"),
            puestos: IndexMap::new(),
            dejaron_hasta: IndexMap::new(),
        }
    }

    /// Lo que recuerda del bot y su agente, para la traza.
    pub fn puesto(&self, id: &str) -> Option<(&PuestoBot, Agente)> {
        let p = self.puestos.get(id)?;
        Some((p, self.multitud.agente(p.agente)))
    }

    /// `steer(bot, goal, maxSpeed, now)`. `None`: el bot no está sobre la malla o dejó la multitud un rato; que use su
    /// ruta de siempre este tick.
    pub fn guiar(
        &mut self,
        id: &str,
        bot: [f64; 3],
        objetivo: [f64; 3],
        vel_maxima: f64,
        ahora: f64,
    ) -> Option<Guia> {
        if let Some(&hasta) = self.dejaron_hasta.get(id) {
            if ahora < hasta {
                return None;
            }
            self.dejaron_hasta.shift_remove(id);
        }
        let pos = bot.map(|v| v as f32);
        if let Some(p) = self.puestos.get_mut(id) {
            if separado(&self.multitud.agente(p.agente), bot) {
                self.multitud.teletransportar(p.agente, pos);
                // El teletransporte reinicia el corredor: se vuelve a pedir el objetivo
                p.objetivo = None;
                if fuera(&self.multitud.agente(p.agente), bot) {
                    self.quitar(id);
                    return None;
                }
            }
        } else {
            // Sin sitio (`MAX_AGENTES`; el Modo Zombie llega a 72 vivos): sigue con su ruta de siempre, como fuera de
            // la malla. Vuelve a intentarlo el siguiente tick, cuando alguno haya salido
            let agente = self.multitud.agregar(pos, vel_maxima as f32)?;
            if fuera(&self.multitud.agente(agente), bot) {
                self.multitud.quitar(agente);
                return None;
            }
            let nuevo = PuestoBot {
                agente,
                objetivo: None,
                objetivo_en: 0.0,
                vel_maxima,
                usado: true,
                yaw: 0.0,
                ultimo: [bot[0], bot[2]],
                ultimo_en: ahora,
                ultima_vel: 0.0,
                ticks_atascado: 0,
                bloqueado_hasta: 0.0,
                racha: 0,
                ultimo_bloqueo: f64::NEG_INFINITY,
                ticks_quieto: 0,
            };
            self.puestos.insert(id.to_string(), nuevo);
        }
        let p = &mut self.puestos[id];
        p.usado = true;
        // ¿Avanzó lo que se le pidió en el tick anterior?
        let esperado = p.ultima_vel * js::max(0.0, ahora - p.ultimo_en) / 1000.0;
        if esperado > 0.05 {
            let avance = js::hypot(&[bot[0] - p.ultimo[0], bot[2] - p.ultimo[1]]);
            p.ticks_atascado = if avance < esperado * 0.25 {
                p.ticks_atascado + 1
            } else {
                0
            };
        }
        if p.ticks_atascado >= TICKS_ATASCADO {
            p.ticks_atascado = 0;
            p.racha = if ahora - p.ultimo_bloqueo < RACHA_MS {
                p.racha + 1
            } else {
                1
            };
            p.ultimo_bloqueo = ahora;
            if p.racha >= BLOQUEOS_SEGUIDOS {
                self.dejar(id, ahora);
                return None;
            }
            p.bloqueado_hasta = ahora + BLOQUEADO_MS;
            self.multitud.teletransportar(p.agente, pos);
            p.objetivo = None;
        }
        if p.vel_maxima != vel_maxima {
            self.multitud
                .velocidad(p.agente, js::max(0.1, vel_maxima) as f32);
            p.vel_maxima = vel_maxima;
        }
        let otro = p.objetivo.is_none_or(|o| {
            js::hypot(&[objetivo[0] - o[0], objetivo[2] - o[1]]) > OTRO_OBJETIVO_M
                || ahora - p.objetivo_en > OTRO_OBJETIVO_MS
        });
        if otro {
            self.multitud.objetivo(p.agente, objetivo.map(|v| v as f32));
            p.objetivo = Some([objetivo[0], objetivo[2]]);
            p.objetivo_en = ahora;
        }
        // Cebo: donde estará el agente dentro de ADELANTO_S
        let a = self.multitud.agente(p.agente);
        let (ap, av) = (a.pos.map(f64::from), a.vel.map(f64::from));
        let tx = ap[0] + av[0] * ADELANTO_S - bot[0];
        let tz = ap[2] + av[2] * ADELANTO_S - bot[2];
        let lejos = js::hypot(&[tx, tz]);
        let vel_agente = js::hypot(&[av[0], av[2]]);
        // Parado lejos del objetivo: no se alcanza por la malla
        let quieto = OBJETIVO_RESUELTO.contains(&a.objetivo)
            && vel_agente < 0.2
            && js::hypot(&[objetivo[0] - ap[0], objetivo[2] - ap[2]]) > QUIETO_LEJOS_M;
        p.ticks_quieto = if quieto { p.ticks_quieto + 1 } else { 0 };
        if p.ticks_quieto >= TICKS_QUIETO {
            self.dejar(id, ahora);
            return None;
        }
        let mut velocidad = 0.0;
        if lejos >= 0.05 || vel_agente >= 0.05 {
            p.yaw = js::atan2(tx, tz);
            // A la velocidad del agente, o algo más si se quedó atrás
            velocidad = js::min(vel_maxima, js::max(vel_agente, lejos / ADELANTO_S));
        }
        p.ultimo = [bot[0], bot[2]];
        p.ultimo_en = ahora;
        p.ultima_vel = velocidad;
        Some(Guia {
            yaw: p.yaw,
            velocidad,
            bloqueado: ahora < p.bloqueado_hasta,
        })
    }

    /// `update(dt)`: avanza la multitud un tick y quita los agentes que no se usaron en él.
    pub fn avanzar(&mut self, dt: f64) {
        let multitud = &mut self.multitud;
        self.puestos.retain(|_, p| {
            if !p.usado {
                multitud.quitar(p.agente);
            }
            std::mem::take(&mut p.usado)
        });
        if !self.puestos.is_empty() {
            self.multitud.avanzar(dt as f32);
        }
    }

    /// `giveUp(id, now)`
    fn dejar(&mut self, id: &str, ahora: f64) {
        self.quitar(id);
        self.dejaron_hasta.insert(id.to_string(), ahora + DEJAR_MS);
    }

    /// `remove(id)`
    pub fn quitar(&mut self, id: &str) {
        if let Some(p) = self.puestos.shift_remove(id) {
            self.multitud.quitar(p.agente);
        }
    }
}
