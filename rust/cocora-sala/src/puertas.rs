//! Puertas y vidrios (`server/room/interactables.js`).

use crate::plano::Puerta;
use crate::sala::{Fase, Sala};
use cocora_map::espacial::{Forma, IndiceColisiones, Meta};
use cocora_math::js;
use cocora_rules::datos::bot_ai_config;
use cocora_sim::config_datos::player_state;
use cocora_sim::mapa::MapaFisico;
use serde_json::json;

/// `KICK_REACH_M`: hasta dónde llega la patada de quien corre contra una puerta.
const KICK_REACH_M: f64 = 0.8;

/// Lo que cambia de una puerta (`isOpen`, `destroyed`, `hp`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EstadoPuerta {
    pub abierta: bool,
    pub destruida: bool,
    pub hp: f64,
    /// `fireAccum`: lo que ha ardido y aún no le quita vida.
    pub fuego: f64,
}

/// `doorId` de la caja de una puerta.
pub(crate) fn puerta_de(
    colisiones: &IndiceColisiones,
    puertas: &[Puerta],
    colisionador: usize,
) -> Option<usize> {
    let meta = colisiones.colisionador(colisionador).meta?;
    let Meta::Puerta { door_id } = colisiones.meta(meta) else {
        return None;
    };
    puertas.iter().position(|d| d.id == *door_id)
}

impl Sala {
    /// Puertas cerradas y vidrios enteros: los de un mapa recién armado.
    pub(crate) fn reponer_puertas(&mut self) {
        let nueva = |d: &Puerta| EstadoPuerta {
            abierta: false,
            destruida: false,
            hp: d.hp,
            fuego: 0.0,
        };
        self.puertas = self.plano.puertas.iter().map(nueva).collect();
        self.vidrios_rotos = vec![false; self.plano.vidrios.len()];
    }

    /// `handleInteractDoor(socketId, doorId)`
    pub(crate) fn usar_puerta(&mut self, id: &str, puerta: &str) {
        let Some(p) = self.jugadores.get(id) else {
            return;
        };
        if self.fase != Fase::Jugando || !p.vivo || p.cuerpo.state != player_state::GROUND {
            return;
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let Some(i) = self.plano.puertas.iter().position(|d| d.id == puerta) else {
            return;
        };
        let (d, estado) = (&self.plano.puertas[i], &mut self.puertas[i]);
        let lejos = js::hypot(&[d.x - p.cuerpo.x, d.z - p.cuerpo.z]) > 3.8;
        if estado.destruida || lejos || js::abs(d.y - p.cuerpo.y) > 2.4 {
            return;
        }
        estado.abierta = !estado.abierta;
        mapa.colisiones().colisionador_mut(d.collider).enabled = !estado.abierta;
        let datos = json!({
            "doorId": d.id,
            "playerId": p.id,
            "isOpen": estado.abierta,
            "hp": estado.hp,
            "destroyed": false,
            "x": d.x,
            "y": d.y,
            "z": d.z,
        });
        // Un C4 o una Claymore pegados a la hoja se quedan sin apoyo al abrirla
        if let Some(caja) = estado
            .abierta
            .then_some(d.collider)
            .and_then(|c| self.caja(c))
        {
            self.soltar_sin_apoyo(&[caja]);
        }
        self.emitir("door_state_changed", datos);
    }

    /// `openNearbyClosedDoorsForEntity(entity)`: un bot abre las puertas cerradas que tiene al lado.
    pub(crate) fn abrir_puertas_cerca(&mut self, i: usize) {
        const R: f64 = bot_ai_config::DOOR_SENSE_RADIUS;
        let c = &self.jugadores[i].cuerpo;
        let (x, y, z) = (c.x, c.y, c.z);
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        for col in mapa.colisiones().cerca(x, z, R, R) {
            let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
            let colisiones = mapa.colisiones();
            let caja = colisiones.colisionador(col);
            if caja.tag != "door" || !caja.enabled {
                continue;
            }
            let Some(k) = puerta_de(colisiones, &self.plano.puertas, col) else {
                continue;
            };
            let (d, estado) = (&self.plano.puertas[k], &mut self.puertas[k]);
            let lejos = js::hypot(&[d.x - x, d.z - z]) >= R
                || js::abs(d.y - y) >= bot_ai_config::DOOR_SENSE_VERTICAL;
            // Las contraventanas no son paso
            if estado.abierta || estado.destruida || d.contraventana || lejos {
                continue;
            }
            estado.abierta = true;
            let hoja = d.collider;
            let datos = json!({
                "doorId": d.id,
                "isOpen": true,
                "hp": estado.hp,
                "destroyed": false,
                "x": d.x,
                "y": d.y,
                "z": d.z,
            });
            colisiones.colisionador_mut(hoja).enabled = false;
            if let Some(caja) = self.caja(hoja) {
                self.soltar_sin_apoyo(&[caja]);
            }
            self.emitir("door_state_changed", datos);
        }
    }

    /// `kickDoorAhead(p, mx, mz)`: quien corre contra una puerta cerrada la abre de una patada.
    pub(crate) fn patear_puerta(&mut self, i: usize, mx: f64, mz: f64) {
        let p = &self.jugadores[i];
        let c = &p.cuerpo;
        let largo = js::hypot(&[mx, mz]);
        if largo < 0.3 || c.state != player_state::GROUND || c.is_crouching || c.is_prone {
            return;
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let colisiones = mapa.colisiones();
        let cerca = colisiones.cerca(c.x, c.z, KICK_REACH_M, KICK_REACH_M);
        let al_frente = |&col: &usize| {
            let caja = colisiones.colisionador(col);
            if caja.tag != "door" || !caja.enabled {
                return None;
            }
            let d = puerta_de(colisiones, &self.plano.puertas, col)?;
            let (puerta, estado) = (&self.plano.puertas[d], self.puertas[d]);
            if estado.abierta || estado.destruida || js::abs(puerta.y - c.y) > 0.6 {
                return None;
            }
            let Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                ..
            } = caja.forma
            else {
                return None;
            };
            let dx = js::max(min_x, js::min(max_x, c.x)) - c.x;
            let dz = js::max(min_z, js::min(max_z, c.z)) - c.z;
            let dist = js::hypot(&[dx, dz]);
            let entre = if dist == 0.0 { 1.0 } else { dist };
            let sirve = dist <= KICK_REACH_M && (dx * mx + dz * mz) / (entre * largo) >= 0.7;
            sirve.then(|| puerta.id.clone())
        };
        if let Some(puerta) = cerca.iter().find_map(al_frente) {
            let id = p.id.clone();
            self.usar_puerta(&id, &puerta);
        }
    }

    /// `handleBreakWindow(socketId, windowId)`
    pub(crate) fn romper_vidrio(&mut self, id: &str, vidrio: &str) {
        let Some(p) = self.jugadores.get(id).filter(|p| p.vivo) else {
            return;
        };
        if self.fase != Fase::Jugando {
            return;
        }
        let Some(i) = self.plano.vidrios.iter().position(|v| v.id == vidrio) else {
            return;
        };
        let v = &self.plano.vidrios[i];
        if js::hypot(&[v.x - p.cuerpo.x, v.z - p.cuerpo.z]) <= 4.2 {
            self.estallar_vidrio(i);
        }
    }

    /// `shatterWindow(win)`
    pub(crate) fn estallar_vidrio(&mut self, i: usize) {
        if std::mem::replace(&mut self.vidrios_rotos[i], true) {
            return;
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let v = &self.plano.vidrios[i];
        mapa.colisiones().colisionador_mut(v.collider).enabled = false;
        let datos = json!({ "windowId": v.id, "x": v.x, "y": v.y + v.height * 0.5, "z": v.z });
        self.emitir("window_broken", datos);
    }

    /// `damageDoor(door, amount)`
    pub(crate) fn danar_puerta(&mut self, i: usize, golpe: f64) {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let (d, estado) = (&self.plano.puertas[i], &mut self.puertas[i]);
        if estado.destruida {
            return;
        }
        estado.hp = js::max(0.0, estado.hp - golpe);
        if estado.hp <= 0.0 {
            estado.destruida = true;
            estado.abierta = true;
            mapa.colisiones().colisionador_mut(d.collider).enabled = false;
        }
        let datos = json!({
            "doorId": d.id,
            "isOpen": estado.abierta,
            "hp": estado.hp,
            "destroyed": estado.destruida,
            "x": d.x,
            "y": d.y + d.height * 0.5,
            "z": d.z,
        });
        self.emitir("door_state_changed", datos);
    }
}
