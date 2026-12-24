//! Nadar y respirar (`server/room/swimming.js`), sin que los bots floten ni el rescate del Malecón. En los escenarios pequeños no
//! hay agua que nadar: ninguna grabación pasa por aquí con la cabeza hundida.

use crate::combate::Dano;
use crate::sala::{Sala, TICK_DT};
use cocora_math::js;
use cocora_sim::colision::{nivel_agua, profundidad_agua};
use cocora_sim::config_datos::{
    move_mode, player_state, swim_config, PLAYER_CROUCH_EYE_HEIGHT, PLAYER_EYE_HEIGHT,
    PLAYER_PRONE_EYE_HEIGHT, PLAYER_SLIDE_EYE_HEIGHT,
};
use cocora_sim::estado::EstadoJugador;
use cocora_sim::mapa::MapaFisico;

/// `isHeadUnderwater(map, p)`
fn cabeza_bajo_el_agua(m: &mut dyn MapaFisico, c: &EstadoJugador) -> bool {
    let ojos = match c {
        c if c.is_swimming => PLAYER_EYE_HEIGHT,
        c if c.is_prone => PLAYER_PRONE_EYE_HEIGHT,
        c if c.is_sliding => PLAYER_SLIDE_EYE_HEIGHT,
        c if c.is_crouching => PLAYER_CROUCH_EYE_HEIGHT,
        _ => PLAYER_EYE_HEIGHT,
    };
    c.y + ojos < nivel_agua(m) && profundidad_agua(m, c.x, c.z) > 0.0
}

impl Sala {
    /// `updateSwimmingAndBreath(p, dt)`
    pub(crate) fn respirar(&mut self, i: usize) {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let p = &mut self.jugadores[i];
        let en_tierra = p.cuerpo.state == player_state::GROUND;
        if !en_tierra {
            p.cuerpo.is_swimming = false;
        }
        if !en_tierra || !cabeza_bajo_el_agua(mapa, &p.cuerpo) {
            let aliento = p.aliento + swim_config::REGEN_PER_SEC * TICK_DT;
            p.aliento = js::min(swim_config::MAX_BREATH, aliento);
            p.ahogo = 0.0;
            return;
        }
        let gasto = if p.cuerpo.move_mode == move_mode::SWIM_FAST {
            swim_config::SPRINT_DRAIN_PER_SEC
        } else {
            swim_config::DRAIN_PER_SEC
        };
        p.aliento = js::max(0.0, p.aliento - gasto * TICK_DT);
        if p.aliento > 0.0 {
            return;
        }
        p.ahogo += swim_config::DROWN_DPS * TICK_DT;
        let golpe = js::floor(p.ahogo);
        if golpe >= 1.0 {
            p.ahogo -= golpe;
            self.danar(i, golpe, Dano::de("drown"));
        }
    }
}
