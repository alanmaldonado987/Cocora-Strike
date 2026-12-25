//! Las casas destructibles del Valle (`server/room/interactables.js`): qué fragmentos arranca una onda o la M2, y lo que
//! se cae con ellos.

use crate::contenedores::CajaCaida;
use crate::resurgimiento::a_centimetros;
use crate::sala::Sala;
use cocora_map::estructuras::casas::{Casa, Fragmento};
use cocora_math::js;
use cocora_rules::rayos::V3;
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use serde_json::json;

fn caja_de(f: &Fragmento) -> CajaCaida {
    let ([a, b, c], [d, e, g]) = (f.min, f.max);
    [a, b, c, d, e, g]
}

impl Sala {
    /// `map.destructibleHouses`: solo el Valle tiene.
    fn casas(&self) -> &[Casa] {
        match self.campo.as_ref().map(|c| &c.mapa) {
            Some(MapaJugable::Valle(m)) => &m.estructuras.destructible_houses,
            _ => &[],
        }
    }

    fn casa_mut(&mut self, i: usize) -> &mut Casa {
        match self.campo.as_mut().map(|c| &mut c.mapa) {
            Some(MapaJugable::Valle(m)) => &mut m.estructuras.destructible_houses[i],
            _ => unreachable!("solo el Valle tiene casas"),
        }
    }

    /// `serializeHouseDamage()`
    pub(crate) fn casas_rotas(&self) -> Vec<(usize, Vec<usize>)> {
        let rotas = self.casas().iter().map(|h| {
            let celdas = h.cells.iter().filter(|f| f.destroyed);
            (h.id, celdas.map(|f| f.c).collect::<Vec<_>>())
        });
        rotas.filter(|(_, c)| !c.is_empty()).collect()
    }

    /// `damageHousesByBlast(x, y, z, cfg)`
    pub(crate) fn onda_en_casas(&mut self, en: V3, radio: f64, dano: f64) -> Vec<CajaCaida> {
        let [x, y, z] = en;
        let alcance = radio * 0.5;
        let mut caido = Vec::new();
        for i in 0..self.casas().len() {
            let h = self.casa_mut(i);
            if js::hypot(&[h.x - x, h.z - z]) > alcance + 12.0 {
                continue;
            }
            let mut rotos = Vec::new();
            for f in h.cells.iter_mut().filter(|f| !f.destroyed) {
                let d = f.distancia(x, y, z);
                if d > alcance {
                    continue;
                }
                f.hp -= js::round(dano * 1.5 * (1.0 - 0.85 * (d / alcance)));
                if f.hp <= 0.0 {
                    rotos.push(f.c);
                }
            }
            caido.extend(self.romper_fragmentos(i, &rotos, en));
        }
        caido
    }

    /// `erodeHouseChunk(meta, damage, point)`
    pub(crate) fn erosionar_fragmento(&mut self, casa: usize, celda: usize, dano: f64, en: V3) {
        let Some(i) = self.casas().iter().position(|h| h.id == casa) else {
            return;
        };
        let celdas = self.casa_mut(i).cells.iter_mut();
        let Some(f) = { celdas }.find(|f| f.c == celda && !f.destroyed) else {
            return;
        };
        f.hp -= dano;
        if f.hp <= 0.0 {
            self.romper_fragmentos(i, &[celda], en);
        }
    }

    /// `breakHouseCells(h, broken, x, y, z)`
    fn romper_fragmentos(&mut self, i: usize, rotos: &[usize], en: V3) -> Vec<CajaCaida> {
        if rotos.is_empty() {
            return Vec::new();
        }
        let h = self.casa_mut(i);
        let mut apagar = h.romper(rotos);
        let caen = h.sin_apoyo();
        apagar.extend(h.romper(&caen));
        let ids = rotos.iter().chain(&caen);
        let caidos: Vec<Fragmento> = ids
            .filter_map(|&c| h.cells.iter().find(|f| f.c == c).cloned())
            .collect();
        let (casa, puertas, vidrios) = (h.id, h.door_ids.clone(), h.window_ids.clone());
        let colisiones = self.campo.as_mut().expect("sin mapa").mapa.colisiones();
        for c in apagar {
            colisiones.colisionador_mut(c).enabled = false;
        }
        // Los vidrios, puertas y contraventanas de esos fragmentos se caen con ellos
        let se_fue =
            |[x, y, z]: V3, alcance: f64| caidos.iter().any(|f| f.distancia(x, y, z) < alcance);
        let mut cajas: Vec<CajaCaida> = caidos.iter().map(caja_de).collect();
        for id in &vidrios {
            let Some(k) = self.plano.vidrios.iter().position(|v| v.id == *id) else {
                continue;
            };
            let v = &self.plano.vidrios[k];
            let col = v.collider;
            if !self.vidrios_rotos[k] && se_fue([v.x, v.y + v.height * 0.5, v.z], 0.3) {
                self.estallar_vidrio(k);
                cajas.extend(self.caja(col));
            }
        }
        for id in &puertas {
            let Some(k) = self.plano.puertas.iter().position(|d| d.id == *id) else {
                continue;
            };
            let d = &self.plano.puertas[k];
            let col = d.collider;
            // Una puerta doble queda lejos de sus jambas: cae con la de su lado
            let alcance = if d.width > 1.9 {
                d.width * 0.5 + 0.1
            } else {
                0.3
            };
            let centro = [d.x, d.y + d.height * 0.5, d.z];
            if !self.puertas[k].destruida && se_fue(centro, alcance) {
                self.danar_puerta(k, self.puertas[k].hp);
                cajas.extend(self.caja(col));
            }
        }
        let [x, y, z] = en.map(a_centimetros);
        let datos =
            json!({ "house": casa, "cells": rotos, "fallen": caen, "x": x, "y": y, "z": z });
        self.emitir("house_chunks_destroyed", datos);
        cajas
    }
}
