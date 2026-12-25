//! Los bots en el aire (las ramas de `updateBot` para el avión, la caída libre y el paracaídas, y `pickBotLandingPoint`,
//! de `server/room/bots.js`): a qué hora saltan, dónde caen y cómo planean hasta allá.

use crate::bots::largo_o_uno;
use crate::bots_agua::encerrado;
use crate::sala::{Sala, TICK_DT};
use cocora_math::js;
use cocora_sim::colision::{paso_fisico_personaje, profundidad_agua, velocidad_descenso};
use cocora_sim::config_datos::{
    move_mode, parachute_config, player_state, PLAYER_HEIGHT, PLAYER_RADIUS,
};
use cocora_sim::mapa::{MapaFisico, MapaJugable};

/// `BOT_LANDING_TRIES` y `BOT_LANDING_MAX_RISE_M`: cuántos sitios prueba, y a cuánto del suelo puede quedar uno.
const BOT_LANDING_TRIES: u32 = 8;
const BOT_LANDING_MAX_RISE_M: f64 = 8.0;
/// Qué parte de la velocidad horizontal de una persona usa un bot en el aire.
const PLANEO_DE_BOT: f64 = 0.85;

impl Sala {
    /// En el avión: a su hora camina a la rampa. Mientras llega, sortea su destino en cada tick, como en Node.
    pub(crate) fn esperar_el_salto(&mut self, i: usize) {
        let hora = self.jugadores[i].ia().salta_en;
        if !self.avion.as_ref().is_some_and(|a| a.lleva >= hora) {
            return;
        }
        let id = self.jugadores[i].id.clone();
        self.saltar(&id);
        let destino = self.elegir_aterrizaje(i);
        self.jugadores[i].ia_mut().destino = Some(destino);
    }

    /// `pickBotLandingPoint(bot)`: en Equipos, en la base de su bando; en las demás partidas, cerca de un lugar de interés, en tierra seca, no sobre algo
    /// alto y, en el Malecón, no en un recinto cerrado. Si ninguno sirve, el último que probó.
    fn elegir_aterrizaje(&mut self, i: usize) -> [f64; 2] {
        if let Some(sitio) = self.aterrizar_en_la_base(i) {
            return sitio;
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let lugares = mapa.lugares();
        let mut sitio = [0.0; 2];
        for _ in 0..BOT_LANDING_TRIES {
            let lugar = lugares[js::floor(self.azar.pedir() * lugares.len() as f64) as usize];
            let [x, z] = lugar.map(|v| v + (self.azar.pedir() - 0.5) * 60.0);
            sitio = [x, z];
            let cima = mapa.cima_solida(x, z);
            let alto = cima - mapa.terreno(x, z);
            if alto > BOT_LANDING_MAX_RISE_M || profundidad_agua(mapa, x, z) >= 0.3 {
                continue;
            }
            let cerrado = match mapa {
                MapaJugable::Malecon(m) => encerrado(m, sitio),
                _ => false,
            };
            if !cerrado {
                break;
            }
        }
        sitio
    }

    /// Cerca de la base de su bando, dentro de la zona; si nada sirve, en la base misma.
    fn aterrizar_en_la_base(&mut self, i: usize) -> Option<[f64; 2]> {
        let (partida, bando) = (self.partida.as_ref()?, self.jugadores[i].bando?);
        let base = partida.bases[bando as usize];
        let abre = js::min(12.0, partida.rondas()?.radio * 0.25);
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        for _ in 0..BOT_LANDING_TRIES {
            let [x, z] = base.map(|v| v + (self.azar.pedir() - 0.5) * 2.0 * abre);
            let alto = mapa.cima_solida(x, z) - mapa.terreno(x, z);
            if alto <= BOT_LANDING_MAX_RISE_M && profundidad_agua(mapa, x, z) < 0.3 {
                return Some([x, z]);
            }
        }
        Some(base)
    }

    /// En caída libre o en paracaídas: planea hacia su destino, abre a la altura de siempre y toca tierra.
    pub(crate) fn planear_al_destino(&mut self, i: usize) {
        let destino = match self.jugadores[i].ia().destino {
            Some(d) => d,
            None => {
                let d = self.elegir_aterrizaje(i);
                *self.jugadores[i].ia_mut().destino.insert(d)
            }
        };
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let p = &mut self.jugadores[i];
        let c = &mut p.cuerpo;
        let (dx, dz) = (destino[0] - c.x, destino[1] - c.z);
        let lejos = largo_o_uno(js::hypot(&[dx, dz]));
        let cae_libre = c.state == player_state::SKYDIVING;
        let (planeo, freno) = if cae_libre {
            (
                parachute_config::FREEFALL_HORIZONTAL_SPEED,
                parachute_config::FREEFALL_GRAVITY_ACCEL,
            )
        } else {
            (
                parachute_config::CANOPY_HORIZONTAL_SPEED,
                parachute_config::CANOPY_OPEN_DECEL,
            )
        };
        let rapidez = planeo * PLANEO_DE_BOT;
        c.yaw = js::atan2(dx, dz);
        paso_fisico_personaje(
            mapa,
            c,
            (dx / lejos) * rapidez,
            (dz / lejos) * rapidez,
            TICK_DT,
            0.0,
            PLAYER_RADIUS,
            PLAYER_HEIGHT,
        );

        let desde = if p.altura_de_salto == 0.0 {
            parachute_config::PLANE_HEIGHT_ABOVE_VALLEY
        } else {
            p.altura_de_salto
        };
        let debe = velocidad_descenso(desde, c.state, 0.0);
        let baja = js::max(0.0, -c.vy);
        c.vy = -if baja < debe {
            js::min(debe, baja + freno * TICK_DT)
        } else {
            js::max(debe, baja - freno * TICK_DT)
        };
        c.y += c.vy * TICK_DT;
        c.move_mode = move_mode::FALL;

        let piso = mapa.piso_bajo(c.x, c.y + 1.2, c.z);
        if cae_libre && c.y - piso <= parachute_config::AUTO_DEPLOY_HEIGHT {
            c.state = player_state::PARACHUTING;
            p.pico_caida = c.y;
        }
        if c.y <= piso + 0.16 {
            c.y = piso;
            c.vy = 0.0;
            c.on_ground = true;
            c.state = player_state::GROUND;
            c.move_mode = move_mode::IDLE;
            p.pico_caida = piso;
            let aqui = [c.x, c.z];
            let ia = p.ia_mut();
            ia.atasco_ref = aqui;
            ia.atasco = 0.0;
        }
    }
}
