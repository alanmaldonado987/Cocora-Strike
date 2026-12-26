//! Los niveles de dificultad de los bots (`BOT_DIFFICULTIES` de `shared/config.js`).

use crate::buscar;
use crate::datos::NIVELES_BOT;

/// Una entrada de `BOT_DIFFICULTIES`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NivelBot {
    pub id: &'static str,
    /// Lo que tarda en disparar desde que ve a alguien.
    pub reaction_ms: f64,
    pub spread_mult: f64,
    pub damage_mult: f64,
    /// Con qué probabilidad dispara en cada tick.
    pub fire_chance: f64,
    pub burst_pause_ms: f64,
    pub vision_range: f64,
    /// 0: no lanza granadas a quien se cubre.
    pub grenade_cooldown_ms: f64,
}

/// `BOT_DIFFICULTIES[id] || BOT_DIFFICULTIES.easy`
pub fn nivel_bot(id: &str) -> &'static NivelBot {
    buscar(&NIVELES_BOT, id).unwrap_or(&NIVELES_BOT[0].1)
}

#[cfg(test)]
mod pruebas {
    use super::nivel_bot;

    #[test]
    fn un_nivel_desconocido_es_el_facil() {
        assert_eq!(nivel_bot("hard").id, "hard");
        assert_eq!(nivel_bot("imposible").id, "easy");
    }
}
