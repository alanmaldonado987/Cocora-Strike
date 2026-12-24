//! Cómo se cuida un bot (`server/room/botTactics.js`): esquivar granadas, cubrirse para curarse y sacar el escudo. De
//! los vehículos solo queda la decisión de buscar uno, que gasta azar aunque el mapa no tenga ninguno.

use crate::bots::Enemigo;
use crate::sala::Sala;
use cocora_map::consultas::ConsultasMapa;
use cocora_math::js;
use cocora_rules::proteccion::escudo_levantado_con;
use cocora_rules::rayos::V3;
use cocora_sim::colision::nadando_en;
use cocora_sim::config_datos::{ONE_HAND_WEAPON_IDS, PLAYER_EYE_HEIGHT};
use std::f64::consts::PI;

const DODGE_CHECK_MS: f64 = 200.0;
const DODGE_MS: f64 = 1500.0;
const COVER_THREAT_MS: f64 = 2500.0;
const COVER_MAX_MS: f64 = 3500.0;
const COVER_RADII: [f64; 3] = [5.0, 8.5, 12.0];
const COVER_ANGLES: [f64; 9] = [0.0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4];
const BOT_VEHICLE_CHECK_MS: f64 = 2500.0;
/// `BOT_SHIELD_PISTOL_M`, `BOT_SHIELD_MIN_HP` y `BOT_SHIELD_DECIDE_MS`
const BOT_SHIELD_PISTOL_M: f64 = 24.0;
const BOT_SHIELD_MIN_HP: f64 = 40.0;
const BOT_SHIELD_DECIDE_MS: f64 = 1200.0;

/// Los ojos de quien estaba parado ahí.
fn ojos_en([x, y, z]: V3) -> V3 {
    [x, y + PLAYER_EYE_HEIGHT, z]
}

impl Sala {
    fn bots_faciles(&self) -> bool {
        self.nivel_bots.id == "easy"
    }

    /// `botDodgeExplosives(bot, now)`: con una granada cerca, corre al lado contrario.
    pub(crate) fn esquivar_explosivos(&mut self, i: usize) {
        let ahora = self.ahora;
        if self.bots_faciles() || self.proyectiles.is_empty() {
            return;
        }
        let p = &mut self.jugadores[i];
        let [x, y, z] = p.pies();
        let ia = p.ia_mut();
        if ahora < ia.esquiva_en || ahora < ia.esquiva_hasta {
            return;
        }
        ia.esquiva_en = ahora + DODGE_CHECK_MS;
        for (&id, pr) in &self.proyectiles {
            // Solo lo que rueda y tarda en estallar: un cohete no da tiempo
            if !pr.cfg.bounce || pr.puesto.is_some() || pr.cfg.damage <= 0.0 {
                continue;
            }
            let d = js::hypot(&[pr.pos[0] - x, pr.pos[2] - z]);
            if d > pr.cfg.radius + 1.5 || js::abs(pr.pos[1] - y) > 4.0 {
                continue;
            }
            if !ia.esquivados.insert(id) {
                continue;
            }
            if ia.esquivados.len() > 24 {
                ia.esquivados.clear();
            }
            if self.nivel_bots.id != "hard" && self.azar.pedir() > 0.7 {
                continue; // no siempre se da cuenta
            }
            ia.esquiva_yaw = if d > 0.3 {
                js::atan2(x - pr.pos[0], z - pr.pos[2])
            } else {
                self.azar.pedir() * PI * 2.0
            };
            ia.esquiva_hasta = ahora + DODGE_MS;
            ia.ruta_en = 0.0;
            return;
        }
    }

    /// `findBotCover(bot, threat)`: un sitio cercano que no se vea desde `amenaza`, en abanico al lado contrario.
    fn buscar_cobertura(&mut self, i: usize, amenaza: V3) -> Option<[f64; 2]> {
        let [bx, by, bz] = self.jugadores[i].pies();
        let lejos = js::atan2(bx - amenaza[0], bz - amenaza[2]);
        for da in COVER_ANGLES {
            let a = lejos + da;
            for r in COVER_RADII {
                let (x, z) = (bx + js::sin(a) * r, bz + js::cos(a) * r);
                let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
                let y = ConsultasMapa::piso_bajo(mapa, x, by + 3.0, z);
                if !y.is_finite() || js::abs(y - by) > 2.5 || nadando_en(mapa, x, y, z) {
                    continue;
                }
                if !self.se_ven(ojos_en(amenaza), [x, y + 1.0, z], 0.1) {
                    return Some([x, z]);
                }
            }
        }
        None
    }

    /// `botReadyToHeal(bot, now)`: con un enemigo visto hace poco, primero a cubierto. Los fáciles, donde estén.
    pub(crate) fn puede_curarse(&mut self, i: usize) -> bool {
        let ahora = self.ahora;
        let [x, y, z] = self.jugadores[i].pies();
        let ia = self.jugadores[i].ia();
        let amenaza = ia.visto.filter(|v| ahora - v.en < COVER_THREAT_MS);
        let (sitio, hasta) = (ia.cobertura, ia.cobertura_hasta);
        let Some(amenaza) = amenaza.filter(|_| !self.bots_faciles()).map(|v| v.pos) else {
            self.jugadores[i].ia_mut().soltar_cobertura();
            return true;
        };
        let (sitio, hasta) = match sitio.filter(|_| hasta != 0.0) {
            Some(s) => (s, hasta),
            None => {
                let nuevo = self.buscar_cobertura(i, amenaza);
                let (sitio, hasta) = match nuevo {
                    Some(s) => (s, ahora + COVER_MAX_MS),
                    None => {
                        // Sin cobertura a mano: se aleja un poco y se cura
                        let a = js::atan2(x - amenaza[0], z - amenaza[2]);
                        let sitio = [x + js::sin(a) * 10.0, z + js::cos(a) * 10.0];
                        (sitio, ahora + 1500.0)
                    }
                };
                let ia = self.jugadores[i].ia_mut();
                ia.cobertura = Some(sitio);
                ia.cobertura_hasta = hasta;
                ia.ruta_en = 0.0;
                (sitio, hasta)
            }
        };
        let llego = js::hypot(&[sitio[0] - x, sitio[1] - z]) < 1.4;
        if llego || ahora >= hasta || !self.se_ven(ojos_en(amenaza), [x, y + 1.0, z], 0.1) {
            self.jugadores[i].ia_mut().soltar_cobertura();
            return true;
        }
        false
    }

    /// `botShieldWeapon(bot, enemy, enemyDist, now)`: con escudo y un enemigo cerca saca un arma de una mano, para
    /// llevarlo levantado; después vuelve a la que tenía.
    pub(crate) fn sacar_o_guardar_escudo(&mut self, i: usize, enemigo: Option<Enemigo>) {
        let ahora = self.ahora;
        let facil = self.bots_faciles();
        let p = &mut self.jugadores[i];
        let recarga = p.recarga_hasta > ahora;
        let l = &mut p.lleva;
        let ia = p.ia.as_deref_mut().expect("un bot sin memoria");
        if facil || ahora < ia.escudo_en || recarga {
            return;
        }
        ia.escudo_en = ahora + BOT_SHIELD_DECIDE_MS;
        let cerca = enemigo.is_some_and(|e| e.dist < BOT_SHIELD_PISTOL_M);
        if l.shield >= BOT_SHIELD_MIN_HP && cerca {
            if escudo_levantado_con(l.equipped) && l.equipped != "fists" {
                return;
            }
            let pistola = ONE_HAND_WEAPON_IDS.into_iter().find(|id| {
                let r = l.armas.get(id).filter(|r| r.unlocked);
                r.is_some_and(|r| r.mag > 0.0 || l.reserve_ammo > 0.0)
            });
            let Some(pistola) = pistola else {
                return;
            };
            if l.equipped != "fists" {
                ia.antes_del_escudo = Some(l.equipped);
            }
            l.equipped = pistola;
            return;
        }
        let lejos = enemigo.is_none_or(|e| e.dist > BOT_SHIELD_PISTOL_M + 8.0);
        if !lejos && l.shield > 0.0 {
            return;
        }
        if let Some(antes) = ia.antes_del_escudo.take() {
            if l.armas.tiene(antes) && ONE_HAND_WEAPON_IDS.contains(&l.equipped) {
                l.equipped = antes;
            }
        }
    }

    /// `botPlanVehicleTrip(bot, now, outsideSafe)` en un mapa sin vehículos ni pueblos: solo el azar que gasta.
    pub(crate) fn planear_viaje(&mut self, i: usize, fuera: bool) {
        let (ahora, t) = (self.ahora, self.tormenta);
        let p = &mut self.jugadores[i];
        let ia = p.ia.as_deref_mut().expect("un bot sin memoria");
        if ahora < ia.vehiculo_en {
            return;
        }
        ia.vehiculo_en = ahora + BOT_VEHICLE_CHECK_MS * (0.7 + self.azar.pedir() * 0.6);
        let c = &p.cuerpo;
        if p.hp < 40.0 || p.cura_hasta > ahora || !c.on_ground || c.is_swimming {
            return;
        }
        if ia.visto.is_some_and(|v| ahora - v.en < 6000.0) {
            return;
        }
        let al_centro = js::hypot(&[t.x - c.x, t.z - c.z]);
        if !fuera && al_centro <= t.radio * 0.55 + 45.0 {
            self.azar.pedir();
        }
    }
}
