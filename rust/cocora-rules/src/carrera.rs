//! Modo Carrera de armas (`shared/gunGameMode.js`): la configuración, el orden de las armas, la baja que gana y la
//! clasificación.

use crate::datos::{
    DIFICULTADES_BOT, GUN_GAME_DURATIONS, GUN_GAME_MAP_IDS, GUN_GAME_PLAYER_COUNTS,
    GUN_GAME_WEAPON_IDS,
};
use crate::equipos::Cruda;
use cocora_math::{js, Mulberry32};
use serde_json::{json, Value};

/// `GUN_GAME_FINAL_WEAPON`: el machete.
pub const ARMA_FINAL: &str = "fists";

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

/// Hasta dónde va alguien: lo que ordena la clasificación.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Avance {
    /// `level`: 0 es la primera arma.
    pub nivel: usize,
    pub bajas: f64,
    pub muertes: f64,
}

/// `buildGunGameOrder(rng)`: las armas barajadas y, al final, el machete.
pub fn orden_de_armas(azar: &mut Mulberry32) -> Vec<&'static str> {
    let mut lista = GUN_GAME_WEAPON_IDS.to_vec();
    for i in (1..lista.len()).rev() {
        let j = js::floor(azar.next_f64() * (i as f64 + 1.0)) as usize;
        lista.swap(i, j);
    }
    lista.push(ARMA_FINAL);
    lista
}

/// `gunGameWeaponAt(order, level)`: pasado el último nivel, la del último.
pub fn arma_del_nivel(orden: &[&'static str], nivel: usize) -> &'static str {
    orden[nivel.min(orden.len() - 1)]
}

/// `isGunGameWinningKill(order, level, sourceName)`: quien ya va en el último nivel mata con el machete.
pub fn gana_la_carrera(orden: &[&str], nivel: usize, causa: &str) -> bool {
    nivel + 1 >= orden.len() && causa == ARMA_FINAL
}

/// `gunGameStandings(players)`: más nivel, después más bajas y después menos muertes.
pub fn puestos_de_carrera<T>(gente: &mut [T], avance: impl Fn(&T) -> Avance) {
    gente.sort_by(|a, b| {
        let (a, b) = (avance(a), avance(b));
        { b.nivel.cmp(&a.nivel) }
            .then(b.bajas.total_cmp(&a.bajas))
            .then(a.muertes.total_cmp(&b.muertes))
    });
}
