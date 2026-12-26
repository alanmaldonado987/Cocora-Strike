//! Modo Resurgimiento (`shared/resurgenceMode.js`): validar la configuración, quién gana y dónde se reaparece.

use crate::datos::{
    DIFICULTADES_BOT, RESURGENCE_DURATIONS, RESURGENCE_MAP_IDS, RESURGENCE_TEAM_SIZES,
    RESURGENCE_WEAPON_MODES,
};
use crate::equipos::{el_mayor, Bando, Cruda};
use cocora_math::js;
use serde_json::{json, Value};

/// `ResurgenceConfig` (`shared/resurgenceMode.js`)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ConfigResurgimiento {
    pub team_size: f64,
    pub duration_sec: f64,
    pub weapons: &'static str,
    pub fill_bots: bool,
    pub bot_difficulty: &'static str,
    pub map_id: &'static str,
}

impl ConfigResurgimiento {
    /// Con los nombres de JavaScript, como viaja en `lobby_state`.
    pub fn json(&self) -> Value {
        json!({ "teamSize": self.team_size, "durationSec": self.duration_sec, "weapons": self.weapons, "fillBots": self.fill_bots, "botDifficulty": self.bot_difficulty, "mapId": self.map_id })
    }
}

/// `sanitizeResurgenceConfig(raw, base)`
pub fn limpiar_config_resurgimiento(
    cruda: &Value,
    base: &ConfigResurgimiento,
) -> ConfigResurgimiento {
    let r = Cruda(cruda);
    ConfigResurgimiento {
        team_size: r.numero("teamSize", &RESURGENCE_TEAM_SIZES, base.team_size),
        duration_sec: r.numero("durationSec", &RESURGENCE_DURATIONS, base.duration_sec),
        weapons: r.id("weapons", &RESURGENCE_WEAPON_MODES, base.weapons),
        fill_bots: r.si_no("fillBots", base.fill_bots),
        bot_difficulty: r.id("botDifficulty", &DIFICULTADES_BOT, base.bot_difficulty),
        map_id: r.id("mapId", &RESURGENCE_MAP_IDS, base.map_id),
    }
}

/// `resurgenceWinner(score, deaths)`, con `[A, B]`: más bajas; si empatan, menos muertes; si también, nadie.
pub fn ganador_resurgimiento(bajas: [f64; 2], muertes: [f64; 2]) -> Option<Bando> {
    el_mayor(bajas).or_else(|| el_mayor([muertes[1], muertes[0]]))
}

/// Distancia² al más cercano de `otros`.
fn al_mas_cercano(p: [f64; 2], otros: &[[f64; 2]]) -> f64 {
    otros.iter().fold(f64::INFINITY, |d, o| {
        let (dx, dz) = (p[0] - o[0], p[1] - o[1]);
        js::min(d, dx * dx + dz * dz)
    })
}

/// `pickRespawnPoint(points, enemies, allies, hasLos)`: el índice del punto. Entre los que ningún enemigo ve (si hay
/// alguno), el más lejano del enemigo más cercano; sin enemigos, el más cercano a un aliado. `ve(punto, enemigo)`.
pub fn punto_de_reaparicion(
    puntos: &[[f64; 2]],
    enemigos: &[[f64; 2]],
    aliados: &[[f64; 2]],
    ve: Option<&mut dyn FnMut(usize, usize) -> bool>,
) -> Option<usize> {
    if puntos.is_empty() {
        return None;
    }
    if enemigos.is_empty() {
        let mut mejor = (0, f64::INFINITY);
        for (i, &p) in puntos.iter().enumerate() {
            let d = al_mas_cercano(p, aliados);
            if d < mejor.1 {
                mejor = (i, d);
            }
        }
        return Some(mejor.0);
    }
    let todos: Vec<usize> = (0..puntos.len()).collect();
    let mut quedan = todos.clone();
    if let Some(ve) = ve {
        quedan.retain(|&p| !(0..enemigos.len()).any(|e| ve(p, e)));
    }
    if quedan.is_empty() {
        quedan = todos;
    }
    let mut mejor = (quedan[0], -1.0);
    for i in quedan {
        let d = al_mas_cercano(puntos[i], enemigos);
        if d > mejor.1 {
            mejor = (i, d);
        }
    }
    Some(mejor.0)
}
