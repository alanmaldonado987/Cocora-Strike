//! Modo Captura la bandera (`shared/ctfMode.js`): validar la configuración y si se alcanza una bandera o una base.

use crate::datos::{
    CTF_CAPTURES_TO_WIN, CTF_DURATIONS, CTF_MAP_IDS, CTF_REACH_HEIGHT, CTF_RETURN_OPTIONS,
    DIFICULTADES_BOT, RESURGENCE_TEAM_SIZES, RESURGENCE_WEAPON_MODES,
};
use crate::equipos::Cruda;
use cocora_math::js;
use serde_json::{json, Value};

/// `DEFAULT_CTF_CONFIG` y lo que el anfitrión cambie.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ConfigBandera {
    pub team_size: f64,
    pub duration_sec: f64,
    pub captures_to_win: f64,
    pub return_sec: f64,
    pub weapons: &'static str,
    pub fill_bots: bool,
    pub bot_difficulty: &'static str,
    pub map_id: &'static str,
}

impl ConfigBandera {
    /// Con los nombres de JavaScript, como viaja en `lobby_state`.
    pub fn json(&self) -> Value {
        json!({
            "teamSize": self.team_size,
            "durationSec": self.duration_sec,
            "capturesToWin": self.captures_to_win,
            "returnSec": self.return_sec,
            "weapons": self.weapons,
            "fillBots": self.fill_bots,
            "botDifficulty": self.bot_difficulty,
            "mapId": self.map_id,
        })
    }
}

/// `sanitizeCtfConfig(raw, base)`
pub fn limpiar_config_bandera(cruda: &Value, base: &ConfigBandera) -> ConfigBandera {
    let r = Cruda(cruda);
    ConfigBandera {
        team_size: r.numero("teamSize", &RESURGENCE_TEAM_SIZES, base.team_size),
        duration_sec: r.numero("durationSec", &CTF_DURATIONS, base.duration_sec),
        captures_to_win: r.numero("capturesToWin", &CTF_CAPTURES_TO_WIN, base.captures_to_win),
        return_sec: r.numero("returnSec", &CTF_RETURN_OPTIONS, base.return_sec),
        weapons: r.id("weapons", &RESURGENCE_WEAPON_MODES, base.weapons),
        fill_bots: r.si_no("fillBots", base.fill_bots),
        bot_difficulty: r.id("botDifficulty", &DIFICULTADES_BOT, base.bot_difficulty),
        map_id: r.id("mapId", &CTF_MAP_IDS, base.map_id),
    }
}

/// `ctfReaches(who, point, radius)`: cerca en planta y en el mismo piso.
pub fn alcanza(quien: [f64; 3], punto: [f64; 3], radio: f64) -> bool {
    let (dx, dz) = (quien[0] - punto[0], quien[2] - punto[2]);
    dx * dx + dz * dz <= radio * radio && js::abs(quien[1] - punto[1]) <= CTF_REACH_HEIGHT
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::datos::{BANDERA_DE_FABRICA, CTF_PICKUP_RADIUS};

    #[test]
    fn lo_desconocido_toma_el_valor_anterior() {
        let cruda = json!({ "capturesToWin": 5, "returnSec": 7, "mapId": "cocora", "teamSize": 2 });
        let c = limpiar_config_bandera(&cruda, &BANDERA_DE_FABRICA);
        assert_eq!(c.captures_to_win, 5.0);
        assert_eq!(c.team_size, 2.0);
        assert_eq!(c.return_sec, BANDERA_DE_FABRICA.return_sec);
        assert_eq!(c.map_id, BANDERA_DE_FABRICA.map_id);
    }

    #[test]
    fn no_se_alcanza_desde_otro_piso() {
        let bandera = [10.0, 3.0, -4.0];
        assert!(alcanza([11.0, 3.2, -4.5], bandera, CTF_PICKUP_RADIUS));
        assert!(!alcanza(
            [11.0, 3.0 + CTF_REACH_HEIGHT + 0.1, -4.5],
            bandera,
            CTF_PICKUP_RADIUS
        ));
        assert!(!alcanza(
            [10.0 + CTF_PICKUP_RADIUS + 0.1, 3.0, -4.0],
            bandera,
            CTF_PICKUP_RADIUS
        ));
    }
}
