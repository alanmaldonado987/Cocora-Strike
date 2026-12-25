//! Abatidos y reanimaciones del modo Equipos (`server/room/teams.js`): con «Revivir», quien se queda sin vida cae, se
//! arrastra y se desangra, y un compañero puede levantarlo.

use crate::combate::{Atacante, Dano};
use crate::jugador::{Jugador, Punto};
use crate::sala::{Sala, TICK_DT, TICK_MS};
use cocora_math::js;
use cocora_rules::datos::{DOWNED_BLEEDOUT_SEC, DOWNED_GRACE_MS, DOWNED_HP};
use cocora_rules::equipos::son_aliados;
use cocora_rules::revivir::{meta_revivir, paso_revivir, pecho_xz};
use cocora_sim::config_datos::{move_mode, player_state};
use serde_json::json;

/// `REVIVE_RANGE`: a cuánto (m) del cuerpo se reanima, y cuánto puede haber de alto entre los dos.
pub(crate) const REVIVE_RANGE: f64 = 2.6;
const REVIVE_ALTO: f64 = 2.5;

/// Alguien tendido (`downed`). `cuerpo.downed` va a la par: lo lee el movimiento.
#[derive(Clone, Debug)]
pub struct Abatido {
    /// `downedUntil`: cuándo se desangra.
    pub hasta: f64,
    /// `downedGraceUntil`
    gracia: f64,
    /// `downedBy`: de quién es la baja si nadie lo remata.
    por: Option<String>,
    causa: &'static str,
    /// `deathPos`
    pub en: Punto,
    /// `equippedBeforeDown`
    empunaba: &'static str,
}

/// `reviving`: a quién reanima y cuándo termina.
#[derive(Clone, Debug)]
pub struct Reanimacion {
    pub a: String,
    acaba: f64,
}

impl Jugador {
    /// Vivo y de pie: ni tendido ni mirando.
    pub fn en_pie(&self) -> bool {
        self.en_juego() && self.abatido.is_none()
    }

    /// Recién caído no recibe daño: la misma ráfaga no lo remata.
    pub(crate) fn en_gracia(&self, ahora: f64) -> bool {
        self.abatido.as_ref().is_some_and(|a| ahora < a.gracia)
    }

    /// Ya no está tendido: se levantó, murió o empieza otra ronda.
    pub(crate) fn dejar_de_estar_abatido(&mut self) -> Option<Abatido> {
        self.cuerpo.downed = None;
        self.abatido.take()
    }

    fn reanima_a(&self, id: &str) -> bool {
        self.reviviendo.as_ref().is_some_and(|r| r.a == id)
    }
}

impl Sala {
    /// Alguien ya lo levanta.
    pub(crate) fn lo_reaniman(&self, id: &str) -> bool {
        self.jugadores.values().any(|o| o.reanima_a(id))
    }

    /// `canRevive(reviver, target)`
    fn puede_reanimar(&self, i: usize, a: usize) -> bool {
        let permite = |p: &crate::equipos::Partida| p.peleando() && p.config.revive;
        let (p, caido) = (&self.jugadores[i], &self.jugadores[a]);
        let c = &p.cuerpo;
        let Some(tendido) = caido.abatido.as_ref().filter(|_| caido.vivo) else {
            return false;
        };
        self.partida.as_ref().is_some_and(permite)
            && p.en_pie()
            && p.en_tierra()
            && !caido.se_fue
            && son_aliados(p.ficha(), caido.ficha())
            && !c.is_swimming
            && js::hypot(&[c.x - tendido.en.x, c.z - tendido.en.z]) <= REVIVE_RANGE
            && js::abs(c.y - tendido.en.y) <= REVIVE_ALTO
    }

    /// `handleTeamRevive(socketId, { targetId, active })`
    pub(crate) fn pedir_reanimar(&mut self, id: &str, a: &str, activo: bool) {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        if self.partida.is_none() {
            return;
        }
        if !activo {
            self.dejar_de_reanimar(i);
        } else if let Some(a) = self.jugadores.get_index_of(a) {
            self.empezar_a_reanimar(i, a);
        }
    }

    /// `startRevive(reviver, target)`: uno a la vez por cuerpo.
    pub(crate) fn empezar_a_reanimar(&mut self, i: usize, a: usize) -> bool {
        if !self.puede_reanimar(i, a) {
            return false;
        }
        let caido = self.jugadores[a].id.clone();
        if self.jugadores[i].reanima_a(&caido) {
            return true;
        }
        if self.lo_reaniman(&caido) {
            return false;
        }
        self.cancelar_cura(i);
        let tarda = self
            .partida
            .as_ref()
            .expect("sin partida")
            .config
            .revive_sec
            * 1000.0;
        let p = &mut self.jugadores[i];
        p.cortar_gesto(); // reanimar corta el baile (y el pedido)
        p.reviviendo = Some(Reanimacion {
            a: caido.clone(),
            acaba: self.ahora + tarda,
        });
        let datos = json!({ "reviverId": p.id, "targetId": caido, "active": true, "ms": tarda });
        self.emitir("team_revive_state", datos);
        true
    }

    /// `cancelRevive(reviver)`
    pub(crate) fn dejar_de_reanimar(&mut self, i: usize) {
        let p = &mut self.jugadores[i];
        if let Some(r) = p.reviviendo.take() {
            let datos = json!({ "reviverId": p.id, "targetId": r.a, "active": false });
            self.emitir("team_revive_state", datos);
        }
    }

    /// `updateRevives(now)`
    pub(crate) fn avanzar_reanimaciones(&mut self) {
        for i in 0..self.jugadores.len() {
            if let Some(r) = self.jugadores[i].reviviendo.clone() {
                let caido = self.jugadores.get_index_of(&r.a);
                match caido.filter(|&a| self.puede_reanimar(i, a)) {
                    None => self.dejar_de_reanimar(i),
                    Some(a) if self.ahora >= r.acaba => {
                        self.jugadores[i].reviviendo = None;
                        self.levantar(a, i);
                    }
                    Some(_) => {}
                }
            }
            self.acercar_al_caido(i);
        }
    }

    /// `updateReviveShift(p, dt)`: quien reanima desde lejos se acerca al pecho del caído, y con él su caja de impacto.
    fn acercar_al_caido(&mut self, i: usize) {
        let p = &self.jugadores[i];
        let caido = p.reviviendo.as_ref().and_then(|r| self.jugadores.get(&r.a));
        let en_suelo = p.en_tierra();
        let cuerpo = caido.and_then(|t| Some((t.abatido.as_ref()?.en, t.cuerpo.yaw)));
        let meta = match cuerpo.filter(|_| en_suelo) {
            Some((en, yaw)) => {
                let pecho = pecho_xz([en.x, en.z], yaw);
                meta_revivir([p.cuerpo.x, p.cuerpo.z], pecho)
            }
            None if p.acercado == [0.0; 2] => return,
            None => [0.0; 2],
        };
        paso_revivir(&mut self.jugadores[i].acercado, meta, TICK_DT, en_suelo);
    }

    /// `reviveParticipant(target, reviver)`: se levanta donde está, con la vida que da la opción de revivir.
    fn levantar(&mut self, a: usize, quien: usize) {
        let config = self.partida.as_ref().expect("sin partida").config;
        let quien = Atacante::es(&self.jugadores[quien]);
        let t = &mut self.jugadores[a];
        let tendido = t.dejar_de_estar_abatido().expect("no estaba tendido");
        t.hp = js::min(t.hp_max, config.revive_hp);
        t.lleva.equipped = tendido.empunaba;
        t.cuerpo.is_prone = false;
        t.cuerpo.move_mode = move_mode::IDLE;
        t.fuego.hasta = 0.0;
        t.fuego.acumulado = 0.0;
        let datos = json!({
            "playerId": t.id,
            "playerName": t.nombre,
            "reviverId": quien.id,
            "reviverName": quien.nombre,
            "x": t.cuerpo.x,
            "y": t.cuerpo.y,
            "z": t.cuerpo.z,
            "hp": t.hp,
            "maxHp": t.hp_max,
            "equipped": t.lleva.equipped,
        });
        self.emitir("team_revived", datos);
    }

    /// `knockDown(victim, attacker, sourceName)`: `false` si debe morir ya.
    pub(crate) fn tumbar(&mut self, i: usize, d: &Dano) -> bool {
        let v = &self.jugadores[i];
        let puede = self.partida.as_ref().is_some_and(|p| p.config.revive)
            && v.abatido.is_none()
            && !v.se_fue
            && !matches!(d.causa, "quit" | "drown")
            && matches!(v.cuerpo.state, player_state::GROUND | player_state::VEHICLE);
        let ayuda = |o: &Jugador| o.id != v.id && o.en_pie() && son_aliados(v.ficha(), o.ficha());
        if !puede || !self.jugadores.values().any(ayuda) {
            return false;
        }
        if v.sentado() {
            self.bajar(i, true);
        }
        if self.jugadores[i].cuerpo.is_swimming {
            return false; // en agua honda no se puede arrastrar
        }
        self.dejar_de_reanimar(i);
        self.cancelar_cura(i);
        let ahora = self.ahora;
        let v = &mut self.jugadores[i];
        v.cortar_gesto();
        v.abatido = Some(Abatido {
            hasta: ahora + DOWNED_BLEEDOUT_SEC * 1000.0,
            gracia: ahora + DOWNED_GRACE_MS,
            por: d.atacante.as_ref().map(|a| a.id.clone()),
            causa: d.causa,
            en: v.punto(),
            empunaba: v.lleva.equipped,
        });
        v.hp = DOWNED_HP;
        v.blindaje = 0.0;
        v.lleva.shield = 0.0;
        v.lleva.equipped = "fists";
        v.recarga_hasta = 0.0;
        v.recarga_arma = None;
        let c = &mut v.cuerpo;
        c.downed = Some(true);
        c.is_sliding = false;
        c.is_crouching = false;
        c.is_prone = true;
        c.move_mode = move_mode::PRONE_IDLE;
        let datos = json!({
            "victimId": v.id,
            "victimName": v.nombre,
            "attackerId": d.atacante.as_ref().map(|a| &a.id),
            "attackerName": d.atacante.as_ref().map_or("", |a| &a.nombre),
            "reason": d.causa,
            "ms": DOWNED_BLEEDOUT_SEC * 1000.0,
        });
        self.emitir("team_downed", datos);
        self.revisar_ronda();
        true
    }

    /// Lo de `eliminatePlayer` sobre un abatido: si nadie más lo remata, la baja es de quien lo tumbó.
    pub(crate) fn culpa_del_abatido(&mut self, i: usize, d: &Dano) -> Option<Dano> {
        let v = &mut self.jugadores[i];
        let tendido = v.dejar_de_estar_abatido()?;
        let otro = d.atacante.as_ref().is_some_and(|a| a.id != v.id);
        if otro || d.causa == "quit" {
            return None;
        }
        let quien = tendido.por.and_then(|id| self.jugadores.get(&id));
        Some(Dano {
            atacante: quien.map(Atacante::es),
            causa: tendido.causa,
            ..d.clone()
        })
    }

    /// `updateDowned(now)`: el cuerpo se arrastra, corre el reloj y muere si acaba o se hunde.
    pub(crate) fn avanzar_abatidos(&mut self) {
        let mut murio = false;
        for i in 0..self.jugadores.len() {
            let p = &self.jugadores[i];
            let (en, nada) = (p.punto(), p.cuerpo.is_swimming);
            if !p.vivo || p.abatido.is_none() {
                continue;
            }
            let lo_reaniman = self.lo_reaniman(&p.id);
            let tendido = self.jugadores[i].abatido.as_mut().expect("está tendido");
            tendido.en = en;
            if lo_reaniman {
                tendido.hasta += TICK_MS; // mientras lo reviven no corre el reloj
            }
            if self.ahora >= tendido.hasta || nada {
                self.eliminar(i, &Dano::de(if nada { "drown" } else { "bleed" }));
                murio = true;
            }
        }
        if murio {
            self.revisar_ganador();
        }
    }

    /// `onTeamDeath(victim)`: quien lo revivía lo deja.
    pub(crate) fn soltar_al_muerto(&mut self, i: usize) {
        self.jugadores[i].reviviendo = None;
        let id = self.jugadores[i].id.clone();
        for o in 0..self.jugadores.len() {
            if self.jugadores[o].reanima_a(&id) {
                self.dejar_de_reanimar(o);
            }
        }
    }
}
