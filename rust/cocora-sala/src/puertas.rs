//! Puertas y vidrios (`server/room/interactables.js`).

use crate::plano::Puerta;
use crate::sala::{Fase, Sala};
use cocora_map::espacial::{Forma, IndiceColisiones, Meta};
use cocora_map::estructuras::Estructuras;
use cocora_math::js;
use cocora_rules::datos::bot_ai_config;
use cocora_sim::config_datos::player_state;
use cocora_sim::mapa::MapaFisico;
use cocora_sim::mapa::MapaJugable;
use serde_json::json;
use std::collections::HashSet;

/// Casas con la luz prendida de noche (`HOUSE_NIGHT_LIGHTS`): qué parte de ellas y cuántas ventanas de cada una.
const LIT_SHARE: f64 = 0.34;
const LIT_WINDOWS: usize = 2;

/// Sorteo fijo en [0, 1) a partir de un texto (FNV-1a y una mezcla).
fn sorteo(texto: &str, mezcla: u32) -> f64 {
    let mut h: u32 = 2166136261;
    for b in texto.bytes() {
        h ^= u32::from(b);
        h = h.wrapping_mul(16777619);
    }
    h ^= h >> 15;
    h = h.wrapping_mul(mezcla);
    h ^= h >> 13;
    f64::from(h) / 4294967296.0
}

/// `litWindowIds(map, seed)`: en cada casa alumbrada, las ventanas más cercanas al bombillo.
fn ventanas_alumbradas(e: &Estructuras, semilla: i32) -> HashSet<String> {
    let mut casas: Vec<(usize, [f64; 3], f64)> = e
        .destructible_houses
        .iter()
        .filter_map(|h| {
            let luz = sorteo(&format!("{semilla}|luz|{}", h.id), 2246822507);
            h.tree.map(|t| (h.id, t, luz))
        })
        .collect();
    let cuantas = js::ceil(casas.len() as f64 * LIT_SHARE) as usize;
    casas.sort_by(|a, b| a.2.total_cmp(&b.2).then(a.0.cmp(&b.0)));
    let mut out = HashSet::new();
    for (id, tree, _) in casas.into_iter().take(cuantas) {
        let mut cerca: Vec<(&str, f64)> = e
            .windows
            .iter()
            .filter(|w| w.house == id)
            .map(|w| (w.id.as_str(), js::hypot(&[w.x - tree[0], w.z - tree[2]])))
            .collect();
        cerca.sort_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(b.0)));
        out.extend(cerca.iter().take(LIT_WINDOWS).map(|(w, _)| w.to_string()));
    }
    out
}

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

    /// `applyHouseOpenings()`: cómo empiezan las puertas y contraventanas de las casas. De día, parte de ellas abiertas
    /// (las mismas para todos: salen de la semilla del mapa); de noche, todo cerrado menos las contraventanas de las
    /// ventanas alumbradas.
    pub(crate) fn abrir_las_casas(&mut self) {
        let Some(campo) = self.campo.as_mut() else {
            return;
        };
        let MapaJugable::Valle(valle) = &mut campo.mapa else {
            return;
        };
        let semilla = js::to_int32(valle.ctx.seed);
        let de_dia = !self.de_noche;
        let alumbradas = if de_dia {
            HashSet::new()
        } else {
            ventanas_alumbradas(&valle.estructuras, semilla)
        };
        let mut chocan = Vec::new();
        for (estado, d) in self.puertas.iter_mut().zip(&valle.estructuras.doors) {
            if estado.destruida {
                continue;
            }
            let llave = d
                .shutter
                .as_ref()
                .map_or(d.id.as_str(), |s| s.window.as_str());
            let azar = sorteo(&format!("{semilla}|{llave}"), 2246822519);
            estado.abierta = if de_dia {
                azar < if d.shutter.is_some() { 0.5 } else { 0.4 }
            } else {
                d.shutter
                    .as_ref()
                    .is_some_and(|s| alumbradas.contains(&s.window))
            };
            chocan.push((d.collider, !estado.abierta));
        }
        for (collider, activo) in chocan {
            campo.mapa.colisiones().colisionador_mut(collider).enabled = activo;
        }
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

#[cfg(test)]
mod pruebas_de_las_casas {
    use super::*;

    /// Las ventanas alumbradas de noche son las que da `litWindowIds` en JavaScript (las dibuja el cliente).
    #[test]
    fn las_ventanas_alumbradas_son_las_del_cliente() {
        let mapa = cocora_map::mapa::Mapa::generar(12345.0);
        let mut ids: Vec<String> = ventanas_alumbradas(&mapa.estructuras, 12345)
            .into_iter()
            .collect();
        ids.sort();
        assert_eq!(
            ids,
            [
                "win_19", "win_22", "win_25", "win_26", "win_28", "win_30", "win_47", "win_49",
                "win_75", "win_76"
            ]
        );
    }
}
