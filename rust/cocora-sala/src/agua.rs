//! Nadar y respirar (`server/room/swimming.js`), con el rescate del Gran Malecón. En los escenarios pequeños no
//! hay agua que nadar: ninguna grabación pasa por aquí con la cabeza hundida.

use crate::combate::Dano;
use crate::jugador::Jugador;
use crate::sala::{Sala, TICK_DT};
use cocora_math::js;
use cocora_sim::colision::{altura_flote, nadando_en, nivel_agua, profundidad_agua};
use cocora_sim::config_datos::{
    move_mode, player_state, swim_config, PLAYER_CROUCH_EYE_HEIGHT, PLAYER_EYE_HEIGHT,
    PLAYER_PRONE_EYE_HEIGHT, PLAYER_SLIDE_EYE_HEIGHT,
};
use cocora_sim::estado::EstadoJugador;
use cocora_sim::mapa::{MapaFisico, MapaJugable};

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

impl Jugador {
    /// La parte de `updateSwimmingAndBreath` de los bots: flotan al entrar en agua profunda. A las personas las hace nadar
    /// el movimiento.
    fn flotar(&mut self, mapa: &mut dyn MapaFisico) {
        let c = &mut self.cuerpo;
        c.is_swimming = nadando_en(mapa, c.x, c.y, c.z);
        if !c.is_swimming {
            return;
        }
        c.y = altura_flote(mapa, c.x, c.z);
        c.vy = 0.0;
        c.on_ground = true;
        c.is_crouching = false;
        c.is_prone = false;
        c.is_sliding = false;
        c.move_mode = match c.move_mode {
            move_mode::SPRINT => move_mode::SWIM_FAST,
            move_mode::WALK | move_mode::SWIM | move_mode::SWIM_FAST => move_mode::SWIM,
            _ => move_mode::SWIM_IDLE,
        };
        self.pico_caida = self.cuerpo.y;
    }

    /// El rescate de `updateSwimmingAndBreath`: de pie en el paseo peatonal, con la vida y el aliento llenos.
    fn rescatar(&mut self, (x, y, z): (f64, f64, f64)) {
        let c = &mut self.cuerpo;
        (c.x, c.y, c.z) = (x, y, z);
        (c.vx, c.vy, c.vz) = (0.0, 0.0, 0.0);
        c.is_swimming = false;
        c.on_ground = true;
        self.hp = 100.0;
        self.aliento = swim_config::MAX_BREATH;
        self.ahogo = 0.0;
        self.pico_caida = y;
    }
}

impl Sala {
    /// `updateSwimmingAndBreath(p, dt)`
    pub(crate) fn respirar(&mut self, i: usize) {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let p = &mut self.jugadores[i];
        let en_tierra = p.cuerpo.state == player_state::GROUND;
        if !en_tierra {
            p.cuerpo.is_swimming = false;
        } else if p.es_bot {
            p.flotar(mapa);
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
            // Quien muere nadando en el Magdalena reaparece en el paseo. (Node además quiere avisarle con
            // `server_notice`, pero lo manda por `p.socket`, que nunca se pone: el aviso no sale.)
            if p.cuerpo.is_swimming && p.hp - golpe <= 0.0 {
                if let MapaJugable::Malecon(m) = mapa {
                    let sitio = m.respawn_seguro(p.cuerpo.x, p.cuerpo.z);
                    p.rescatar(sitio);
                    return;
                }
            }
            self.danar(i, golpe, Dano::de("drown"));
        }
    }
}
