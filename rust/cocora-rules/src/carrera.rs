//! Modo Carrera de armas (`shared/gunGameMode.js`): por ahora, solo validar la configuración que se elige en la sala.

use crate::datos::{
    DIFICULTADES_BOT, GUN_GAME_DURATIONS, GUN_GAME_MAP_IDS, GUN_GAME_PLAYER_COUNTS,
};
use crate::equipos::Cruda;
use serde_json::{json, Value};

/// `DEFAULT_GUN_GAME_CONFIG` y lo que el anfitrión cambie.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ConfigCarrera {
    pub players: f64,
    pub duration_sec: f64,
    pub fill_bots: bool,
    pub bot_difficulty: &'static str,
    pub map_id: &'static str,
}

impl ConfigCarrera {
    /// Con los nombres de JavaScript, como viaja en `lobby_state`.
    pub fn json(&self) -> Value {
        json!({ "players": self.players, "durationSec": self.duration_sec, "fillBots": self.fill_bots, "botDifficulty": self.bot_difficulty, "mapId": self.map_id })
    }
}

/// `sanitizeGunGameConfig(raw, base)`
pub fn limpiar_config_carrera(cruda: &Value, base: &ConfigCarrera) -> ConfigCarrera {
    let r = Cruda(cruda);
    ConfigCarrera {
        players: r.numero("players", &GUN_GAME_PLAYER_COUNTS, base.players),
        duration_sec: r.numero("durationSec", &GUN_GAME_DURATIONS, base.duration_sec),
        fill_bots: r.si_no("fillBots", base.fill_bots),
        bot_difficulty: r.id("botDifficulty", &DIFICULTADES_BOT, base.bot_difficulty),
        map_id: r.id("mapId", &GUN_GAME_MAP_IDS, base.map_id),
    }
}
