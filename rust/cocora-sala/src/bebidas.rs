//! Bebidas (`shared/drinks.js`): se lleva una de cada una, se toma al instante y da una ventaja por unos segundos. La
//! zona no quita vida (agua de panela), todo quita menos (chicha) o cura poco a poco (lulada). Los bots no las usan.

use crate::jugador::Jugador;
use crate::sala::{Azar, Sala};
use cocora_math::js;
use cocora_sim::config_datos::player_state;
use serde_json::json;

/// Qué hace una bebida.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Efecto {
    /// La zona no quita vida.
    Zona,
    /// El daño recibido se multiplica por esto.
    Aguante(f64),
    /// Vida por segundo, también peleando.
    Cura(f64),
}

/// `DRINKS`: id, cuánto dura (ms) y qué hace.
pub const BEBIDAS: [(&str, f64, Efecto); 3] = [
    ("aguapanela", 20000.0, Efecto::Zona),
    ("chicha", 15000.0, Efecto::Aguante(0.65)),
    ("lulada", 12000.0, Efecto::Cura(5.0)),
];

/// El tipo de botín de todas; cuál es va en la variante.
pub const BEBIDA: &str = "drink";

/// La que le hace efecto a alguien y hasta cuándo.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EnEfecto {
    pub id: &'static str,
    pub hasta: f64,
    pub cura_en: f64,
}

/// `drinkOf(id)`
fn de(id: &str) -> Option<(&'static str, f64, Efecto)> {
    BEBIDAS.iter().copied().find(|b| b.0 == id)
}

/// `pickDrink(rng)`
pub(crate) fn al_azar(azar: &mut Azar) -> &'static str {
    BEBIDAS[azar.indice(BEBIDAS.len())].0
}

/// `drinkDamage(amount, sourceName, activeDrink(victim))`
pub(crate) fn dano_con_bebida(p: &Jugador, ahora: f64, cantidad: f64, causa: &str) -> f64 {
    let Some(e) = p.efecto.filter(|e| e.hasta > ahora) else {
        return cantidad;
    };
    if causa == "quit" || causa == "drown" {
        return cantidad;
    }
    match de(e.id).map(|b| b.2) {
        Some(Efecto::Zona) if causa == "storm" => 0.0,
        Some(Efecto::Aguante(k)) if causa != "storm" => js::max(1.0, js::round(cantidad * k)),
        _ => cantidad,
    }
}

impl Jugador {
    /// `takeDrinkItem(p, item)`: la que ya lleva se queda en el suelo.
    pub(crate) fn guardar_bebida(&mut self, variante: Option<&str>) -> bool {
        let Some((id, ..)) = variante.and_then(de) else {
            return false;
        };
        if self.es_bot || self.bebidas.contains(&id) {
            return false;
        }
        self.bebidas.push(id);
        true
    }
}

impl Sala {
    /// `handleDrink(socketId, wanted)`: toma esa o, si no la lleva, la primera; reemplaza a la que hiciera efecto.
    pub(crate) fn tomar_bebida(&mut self, id: &str, pedida: &str) {
        let ahora = self.ahora;
        let practica = self.practica;
        let Some(p) = self.jugadores.get_mut(id) else {
            return;
        };
        if !p.vivo || p.cuerpo.downed == Some(true) || p.cuerpo.state != player_state::GROUND {
            return;
        }
        let Some(&primera) = p.bebidas.first() else {
            return;
        };
        let cual = p.bebidas.iter().copied().find(|&b| b == pedida);
        let Some((bebida, dura, _)) = de(cual.unwrap_or(primera)) else {
            return;
        };
        // En la Práctica no se gasta, como las curas
        if !(practica && !p.es_bot) {
            p.bebidas.retain(|&b| b != bebida);
        }
        p.efecto = Some(EnEfecto {
            id: bebida,
            hasta: ahora + dura,
            cura_en: ahora + 1000.0,
        });
        let datos = json!({ "playerId": p.id, "drink": bebida, "durationMs": dura });
        self.emitir("drink_used", datos);
    }

    /// `updateDrink(p, now)`: la lulada cura cada segundo y el efecto se apaga al acabar.
    pub(crate) fn avanzar_bebida(&mut self, i: usize) {
        let ahora = self.ahora;
        let p = &mut self.jugadores[i];
        let Some(e) = p.efecto else {
            return;
        };
        if e.hasta <= ahora {
            p.efecto = None;
            return;
        }
        let Some(Efecto::Cura(por_segundo)) = de(e.id).map(|b| b.2) else {
            return;
        };
        if p.cuerpo.downed == Some(true) || ahora < e.cura_en {
            return;
        }
        p.efecto = Some(EnEfecto {
            cura_en: e.cura_en + 1000.0,
            ..e
        });
        if p.hp < p.hp_max {
            p.hp = js::min(p.hp_max, p.hp + por_segundo);
        }
    }

    /// `clearDrinkEffect(p)`: murió; la sala se entera de que ya no le hace efecto.
    pub(crate) fn quitar_efecto(&mut self, i: usize) {
        let ahora = self.ahora;
        let p = &mut self.jugadores[i];
        let tenia = p.efecto.take().is_some_and(|e| e.hasta > ahora);
        if tenia {
            let datos = json!({ "playerId": p.id, "drink": "", "durationMs": 0 });
            self.emitir("drink_used", datos);
        }
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn con(id: &'static str) -> Jugador {
        let mut p = Jugador::nuevo("a", "A", false);
        p.efecto = Some(EnEfecto {
            id,
            hasta: 1000.0,
            cura_en: 0.0,
        });
        p
    }

    #[test]
    fn cada_bebida_cambia_el_dano_como_en_drinks_js() {
        let zona = con("aguapanela");
        assert_eq!(dano_con_bebida(&zona, 0.0, 8.0, "storm"), 0.0);
        assert_eq!(dano_con_bebida(&zona, 0.0, 8.0, "rifle"), 8.0);
        let aguante = con("chicha");
        assert_eq!(dano_con_bebida(&aguante, 0.0, 20.0, "rifle"), 13.0);
        assert_eq!(dano_con_bebida(&aguante, 0.0, 1.0, "rifle"), 1.0);
        assert_eq!(dano_con_bebida(&aguante, 0.0, 20.0, "storm"), 20.0);
        assert_eq!(dano_con_bebida(&aguante, 0.0, 20.0, "drown"), 20.0);
        // Pasado su tiempo no hace nada
        assert_eq!(dano_con_bebida(&aguante, 2000.0, 20.0, "rifle"), 20.0);
    }

    #[test]
    fn se_lleva_una_de_cada_una_y_los_bots_ninguna() {
        let mut p = Jugador::nuevo("a", "A", false);
        assert!(p.guardar_bebida(Some("chicha")));
        assert!(!p.guardar_bebida(Some("chicha")));
        assert!(!p.guardar_bebida(Some("cerveza")));
        assert!(!p.guardar_bebida(None));
        let mut bot = Jugador::nuevo("b", "B", true);
        assert!(!bot.guardar_bebida(Some("lulada")));
    }
}
