//! Lo que ve un bot y cómo dispara (`server/room/bots.js`: `canBotSeeTarget`, la selección de objetivo, el disparo y
//! `maybeThrowBotGrenade`).

use crate::bots::{Enemigo, Visto};
use crate::combate::Salida;
use crate::explosivos::{Blanco, LANZABLE};
use crate::jugador::Jugador;
use crate::sala::Sala;
use cocora_math::js;
use cocora_rules::arma::{arma, explosivo, Zona};
use cocora_rules::balistica::{caida_bala, tiempo_de_vuelo};
use cocora_rules::datos::bot_ai_config;
use cocora_rules::equipos::son_aliados;
use cocora_rules::impacto::punto_del_cuerpo;
use cocora_rules::rayos::V3;
use cocora_sim::config_datos::{deploy_config, player_state, PLAYER_EYE_HEIGHT};

/// `BOT_THROW_COOLDOWN_MS`
const BOT_THROW_COOLDOWN_MS: f64 = 7000.0;
/// `BOT_GRENADE_MIN_M`, `BOT_GRENADE_MAX_M` y `BOT_GRENADE_LOST_MS`
const BOT_GRENADE_MIN_M: f64 = 9.0;
const BOT_GRENADE_MAX_M: f64 = 26.0;
const BOT_GRENADE_LOST_MS: f64 = 3000.0;
/// `BOT_AIM_JITTER`: cuánto se le abre la puntería, por metro de distancia.
const BOT_AIM_JITTER: f64 = 0.028;
/// `DOWNED_TARGET_PENALTY_M`: un abatido cuenta como si estuviera esto más lejos.
const DOWNED_TARGET_PENALTY_M: f64 = 1000.0;
/// Los explosivos con blanco salen a donde toque: la dirección no cuenta.
const ARRIBA: V3 = [0.0, 1.0, 0.0];

impl Jugador {
    /// Se le puede ver: juega y ya saltó del avión.
    fn fuera_del_avion(&self) -> bool {
        self.en_juego() && self.cuerpo.state != player_state::PLANE
    }

    /// Los ojos de un bot, siempre de pie.
    pub(crate) fn ojos_de_bot(&self) -> V3 {
        let [x, y, z] = self.pies();
        [x, y + PLAYER_EYE_HEIGHT, z]
    }

    /// `botCanThrow(bot)`: la Claymore no se le tira a nadie.
    fn puede_lanzar(&self) -> bool {
        let tipo = self.lleva.weapon_skins.get(LANZABLE);
        tipo.and_then(explosivo).zip(tipo).is_some_and(|(e, tipo)| {
            self.lleva.throwables.get(tipo).unwrap_or(0.0) > 0.0 && e.place != Some("claymore")
        })
    }
}

impl Sala {
    /// Busca a quién tiene a la vista 8 veces por segundo; entre una y otra, sigue con el mismo.
    pub(crate) fn buscar_enemigo(&mut self, i: usize) -> Option<Enemigo> {
        let ahora = self.ahora;
        let alcance = self.nivel_bots.vision_range;
        let ia = self.jugadores[i].ia_mut();
        let toca = ahora >= ia.mira_en;
        let enemigo = if toca {
            ia.mira_en = ahora + bot_ai_config::VISION_INTERVAL_MS;
            self.mirar(i, alcance)
        } else {
            let seguido = self.jugadores[i].ia().blanco.as_deref();
            let k = seguido.and_then(|id| self.jugadores.get_index_of(id));
            let e = k.filter(|&k| self.jugadores[k].fuera_del_avion());
            e.map(|k| Enemigo {
                i: k,
                dist: self.a_metros(i, k),
            })
            .filter(|e| e.dist <= alcance)
        };
        let visto = enemigo.map(|e| {
            let o = &self.jugadores[e.i];
            (o.id.clone(), o.pies())
        });
        let ia = self.jugadores[i].ia_mut();
        ia.blanco = visto.as_ref().map(|(id, _)| id.clone());
        if let Some((_, pos)) = visto {
            ia.visto = Some(Visto { pos, en: ahora });
        }
        if ia.fichado != ia.blanco {
            ia.fichado.clone_from(&ia.blanco);
            if ia.fichado.is_some() {
                ia.fichado_en = ahora;
            }
        }
        enemigo
    }

    fn a_metros(&self, a: usize, b: usize) -> f64 {
        let (a, b) = (&self.jugadores[a].cuerpo, &self.jugadores[b].cuerpo);
        js::hypot(&[b.x - a.x, b.z - a.z])
    }

    /// El enemigo más cercano que ve; a un abatido solo lo remata si no ve a otro.
    fn mirar(&self, i: usize, alcance: f64) -> Option<Enemigo> {
        let mut mejor = None;
        let mut menos = f64::INFINITY;
        for (k, o) in self.jugadores.values().enumerate() {
            if k == i || !o.fuera_del_avion() || son_aliados(self.jugadores[i].ficha(), o.ficha()) {
                continue;
            }
            let dist = self.a_metros(i, k);
            let cuenta = if o.abatido.is_some() {
                dist + DOWNED_TARGET_PENALTY_M
            } else {
                dist
            };
            if cuenta < menos && dist < alcance && self.lo_ve(i, k, alcance) {
                menos = cuenta;
                mejor = Some(Enemigo { i: k, dist });
            }
        }
        mejor
    }

    /// `canBotSeeTarget(bot, other, maxRange, now)`
    pub(crate) fn lo_ve(&self, i: usize, k: usize, alcance: f64) -> bool {
        let (bot, o) = (&self.jugadores[i], &self.jugadores[k]);
        let (b, c) = (&bot.cuerpo, &o.cuerpo);
        let (dx, dz) = (c.x - b.x, c.z - b.z);
        let dist = js::hypot(&[dx, dz]);
        let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
        let bajo = c.is_crouching || c.is_sliding || c.is_prone;
        let alcance = if bajo && mapa.oculto_en_arbusto(c.x, c.z) {
            js::min(alcance, 14.0)
        } else {
            alcance
        };
        if dist > alcance {
            return false;
        }
        let alerta = bot.alertado_por.as_deref() == Some(&o.id) && self.ahora < bot.alertado_hasta;
        if !alerta && dist > 6.5 {
            let (fx, fz) = (js::sin(b.yaw), js::cos(b.yaw));
            if (dx * fx + dz * fz) / dist < -0.3 {
                return false; // a su espalda
            }
        }
        let ojos = bot.ojos_de_bot();
        let en = |parte: f64| [c.x, c.y + o.alto() * parte, c.z];
        if self.hay_humo_entre(ojos, en(0.62)) {
            return false;
        }
        self.se_ven(ojos, en(0.62), 0.1) || self.se_ven(ojos, en(0.88), 0.1)
    }

    /// `isLineBlockedBySmoke(a, b)`
    fn hay_humo_entre(&self, a: V3, b: V3) -> bool {
        let d: V3 = std::array::from_fn(|e| b[e] - a[e]);
        let largo_2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        let largo_2 = if largo_2 == 0.0 { 1.0 } else { largo_2 };
        self.areas.iter().filter(|s| s.tipo == "smoke").any(|s| {
            let c = [s.pos[0], s.pos[1] + 1.2, s.pos[2]];
            let t = ((c[0] - a[0]) * d[0] + (c[1] - a[1]) * d[1] + (c[2] - a[2]) * d[2]) / largo_2;
            let t = js::max(0.0, js::min(1.0, t));
            let p: V3 = std::array::from_fn(|e| a[e] + d[e] * t - c[e]);
            p[0] * p[0] + p[1] * p[1] + p[2] * p[2] <= s.radio * s.radio
        })
    }

    /// Le apunta a quien ve y, pasado su tiempo de reacción, le dispara, le lanza algo o espera la próxima ráfaga.
    pub(crate) fn atacar(&mut self, i: usize, e: Enemigo) {
        let (ahora, nivel) = (self.ahora, self.nivel_bots);
        let o = &self.jugadores[e.i];
        let pies = o.pies();
        let (vx, vz) = (o.cuerpo.vx, o.cuerpo.vz);
        let pecho = punto_del_cuerpo(&o.cuerpo, o.reviviendo.is_some(), Zona::Pecho);
        let p = &mut self.jugadores[i];
        p.cuerpo.yaw = js::atan2(pies[0] - p.cuerpo.x, pies[2] - p.cuerpo.z);
        let ia = p.ia();
        let listo = ahora - ia.fichado_en >= nivel.reaction_ms && ahora >= ia.rafaga_en;
        if !listo || self.azar.pedir() >= nivel.fire_chance {
            return;
        }
        let p = &self.jugadores[i];
        let ojos = p.ojos_de_bot();
        let limpio = self.se_ven(ojos, pecho, 0.1);
        let lanza = p.puede_lanzar()
            && e.dist > 9.0
            && e.dist < 30.0
            && ahora >= p.ia().lanza_en
            && self.azar.pedir() < 0.2;
        if lanza {
            self.jugadores[i].ia_mut().lanza_en = ahora + BOT_THROW_COOLDOWN_MS;
            self.lanzar_explosivo(i, ojos, ARRIBA, Some(pies), 0.0);
            return;
        }
        let p = &self.jugadores[i];
        let Some(w) = arma(p.lleva.equipped) else {
            return;
        };
        if !limpio || (w.deploy.is_some() && p.ia().emplazado < deploy_config::SETUP_SEC) {
            return;
        }
        let tiro = |dir: V3| Salida {
            arma: w,
            desde: ojos,
            dir,
            fuerza: nivel.damage_mult,
            alterno: false,
            perdigones: 0.0,
            vista: None,
        };
        // Lanzacohetes y Javelin: a los pies
        if w.projectile.is_some() && e.dist <= w.range * 0.9 {
            let dir = [pies[0] - ojos[0], pecho[1] - ojos[1], pies[2] - ojos[2]];
            let blanco = Blanco {
                en: pies,
                sigue: None,
            };
            self.tirar(i, tiro(dir), Some(blanco), 0.0);
            self.jugadores[i].ia_mut().rafaga_en = ahora + nivel.burst_pause_ms * 2.0;
            return;
        }
        if e.dist > w.range * 0.85 {
            return;
        }
        // La bala vuela y cae: sube la mira y se adelanta, las dos cosas con un error según su nivel
        let error = BOT_AIM_JITTER * nivel.spread_mult;
        let tino = 1.0 + (self.azar.pedir() - 0.5) * 0.5 * nivel.spread_mult;
        let vuelo = tiempo_de_vuelo(w, e.dist) * tino;
        let mut desvio = || (self.azar.pedir() - 0.5) * error * e.dist;
        let dir = [
            pecho[0] + vx * vuelo - ojos[0] + desvio(),
            pecho[1] - caida_bala(w, e.dist) * tino - ojos[1] + desvio(),
            pecho[2] + vz * vuelo - ojos[2] + desvio(),
        ];
        self.tirar(i, tiro(dir), None, 0.0);
        if self.azar.pedir() < 0.35 {
            self.jugadores[i].ia_mut().rafaga_en = ahora + nivel.burst_pause_ms;
        }
    }

    /// `maybeThrowBotGrenade(bot, enemy, enemyDist, diffCfg, now, false)`: a quien solo deja ver la cabeza o acaba de
    /// esconderse.
    pub(crate) fn granada_a_quien_se_cubre(&mut self, i: usize, enemigo: Option<Enemigo>) {
        let ahora = self.ahora;
        let pausa = self.nivel_bots.grenade_cooldown_ms;
        let p = &self.jugadores[i];
        let ia = p.ia();
        if pausa <= 0.0
            || !p.puede_lanzar()
            || !p.cuerpo.on_ground
            || p.cura_hasta > ahora
            || ahora < ia.granada_en
            || ahora < ia.lanza_en
        {
            return;
        }
        let a_tiro = |d: f64| (BOT_GRENADE_MIN_M..=BOT_GRENADE_MAX_M).contains(&d);
        let ojos = p.ojos_de_bot();
        let blanco = match (enemigo, ia.visto) {
            (Some(e), _) if a_tiro(e.dist) => {
                let o = &self.jugadores[e.i];
                let [x, y, z] = o.pies();
                let se_ve = self.se_ven(ojos, [x, y + o.alto() * 0.55, z], 0.1);
                (!se_ve || self.azar.pedir() < 0.004).then_some([x, y, z])
            }
            (None, Some(v)) if ahora - v.en < BOT_GRENADE_LOST_MS => {
                let d = js::hypot(&[v.pos[0] - ojos[0], v.pos[2] - ojos[2]]);
                (a_tiro(d) && self.azar.pedir() < 0.05).then_some(v.pos)
            }
            _ => None,
        };
        let Some(blanco) = blanco else {
            return;
        };
        if self.lanzar_explosivo(i, ojos, ARRIBA, Some(blanco), 0.0) {
            let espera = pausa * (0.7 + self.azar.pedir() * 0.6);
            let ia = self.jugadores[i].ia_mut();
            ia.granada_en = ahora + espera;
            ia.lanza_en = ahora + BOT_THROW_COOLDOWN_MS;
            if let Some(v) = &mut ia.visto {
                v.en = 0.0;
            }
        }
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    // Ningún bot de las partidas grabadas llega a tener la Claymore elegida y con munición
    #[test]
    fn la_claymore_no_se_le_tira_a_nadie() {
        let mut p = Jugador::nuevo("bot_1", "Bot", true);
        for (tipo, puede) in [("v2:granada-fragmentacion", true), ("glb:landmine", false)] {
            p.lleva.weapon_skins.poner(LANZABLE, tipo);
            assert!(!p.puede_lanzar(), "{tipo} sin munición");
            p.lleva.throwables.poner(tipo, 2.0);
            assert_eq!(p.puede_lanzar(), puede, "{tipo}");
        }
    }
}
