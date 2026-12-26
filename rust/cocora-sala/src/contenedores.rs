//! Los contenedores del Carguero (`server/room/containers.js`): las explosiones les quitan vida según la distancia; al
//! destruirse uno, los de arriba caen un piso, aplastan a quien quede debajo y se llevan lo que tenían encima.

use crate::combate::{Atacante, Dano};
use crate::jugador::Punto;
use crate::resurgimiento::a_centimetros;
use crate::sala::Sala;
use cocora_map::escenarios::carguero::CARGUERO_DECK_Y;
use cocora_map::escenarios::contenedores::{destruir, reponer, Caido};
use cocora_math::js;
use cocora_rules::rayos::V3;
use cocora_sim::mapa::MapaFisico;
use indexmap::IndexMap;
use serde_json::{json, Value};

/// `REACH` y `DAMAGE_MULT`: la onda los alcanza en esta parte de su radio y les hace este múltiplo del daño.
const REACH: f64 = 0.5;
const DAMAGE_MULT: f64 = 1.5;
/// `CRUSH_DAMAGE`: a quien queda debajo de uno que cae.
const CRUSH_DAMAGE: f64 = 200.0;

/// Algo que cayó con una onda: `[minX, minY, minZ, maxX, maxY, maxZ]` (`gone`).
pub(crate) type CajaCaida = [f64; 6];

impl Sala {
    /// `resetContainers()`
    pub(crate) fn reponer_contenedores(&mut self) {
        let campo = self.campo.as_mut().expect("sin mapa");
        let contenedores = &mut self.plano.contenedores;
        let colisiones = campo.mapa.colisiones();
        let movidos = reponer(contenedores, colisiones, CARGUERO_DECK_Y);
        for &(id, ..) in movidos.iter().flat_map(|&i| &contenedores[i].parts) {
            campo.mundo.mover_caja(colisiones, id);
        }
        if !movidos.is_empty() {
            campo.mundo.refrescar();
        }
    }

    /// `damageContainersByBlast(x, y, z, cfg, owner)`: la caja de cada pila que cambió.
    pub(crate) fn onda_en_contenedores(
        &mut self,
        [x, y, z]: V3,
        radio: f64,
        dano: f64,
        dueno: Option<&Atacante>,
    ) -> Vec<CajaCaida> {
        let campo = self.campo.as_mut().expect("sin mapa");
        let contenedores = &mut self.plano.contenedores;
        // Bajo cubierta la losa los protege
        if contenedores.is_empty() || y < CARGUERO_DECK_Y - 0.3 {
            return Vec::new();
        }
        let alcance = radio * REACH;
        let mut ids = Vec::new();
        for (i, c) in contenedores.iter_mut().enumerate() {
            if c.destroyed {
                continue;
            }
            let d = c.distancia(x, y, z);
            if d > alcance {
                continue;
            }
            c.hp -= dano * DAMAGE_MULT * (1.0 - 0.85 * (d / alcance));
            if c.hp <= 0.0 {
                ids.push(i);
            }
        }
        if ids.is_empty() {
            return Vec::new();
        }
        let colisiones = campo.mapa.colisiones();
        let (destruidos, caidos) = destruir(contenedores, colisiones, CARGUERO_DECK_Y, &ids);
        for i in destruidos.iter().chain(caidos.iter().map(|c| &c.cual)) {
            for &(id, ..) in &contenedores[*i].parts {
                campo.mundo.mover_caja(colisiones, id);
            }
        }
        campo.mundo.refrescar();

        // new Map(destroyed.map((c) => [c.stack, c])): el último de cada pila, en el puesto del primero
        let mut pilas: IndexMap<u64, usize> = IndexMap::new();
        for &i in &destruidos {
            pilas.insert(contenedores[i].stack as u64, i);
        }
        let pies: Vec<usize> = pilas.into_values().collect();
        let botin = self.acomodar_botin(&pies);
        let mut datos = json!({
            "ids": ids,
            "x": a_centimetros(x),
            "y": a_centimetros(y),
            "z": a_centimetros(z),
        });
        if !botin.is_empty() {
            datos["loot"] = Value::Array(botin);
        }
        self.emitir("containers_destroyed", datos);
        self.caer_con_la_pila(&pies, &caidos, Punto { x, y, z }, dueno);

        let caja = |&i: &usize| {
            let [min_x, max_x, min_z, max_z] = self.plano.contenedores[i].foot;
            [
                min_x - 1.2,
                CARGUERO_DECK_Y - 1.0,
                min_z - 1.2,
                max_x + 1.2,
                CARGUERO_DECK_Y + 10.0,
                max_z + 1.2,
            ]
        };
        pies.iter().map(caja).collect()
    }

    /// Quien estaba sobre una pila que cambió vuelve a caer; quien quedó debajo de uno que bajó, muere aplastado.
    fn caer_con_la_pila(
        &mut self,
        pies: &[usize],
        caidos: &[Caido],
        desde: Punto,
        dueno: Option<&Atacante>,
    ) {
        for i in 0..self.jugadores.len() {
            let p = &mut self.jugadores[i];
            if !p.en_juego() {
                continue;
            }
            let lista = &self.plano.contenedores;
            let c = &mut p.cuerpo;
            let Some(&pie) = pies.iter().find(|&&k| lista[k].pisa(c.x, c.z, 0.3)) else {
                continue;
            };
            c.on_ground = false; // el piso pudo cambiar: se despierta su física
            let aplastado = caidos.iter().any(|f| {
                let k = &lista[f.cual];
                k.stack == lista[pie].stack
                    && k.pisa(c.x, c.z, 0.0)
                    && c.y < f.hasta_y + 2.3
                    && c.y + 1.0 > f.hasta_y
                    && c.y < f.desde_y - 0.5
            });
            if aplastado {
                let d = Dano {
                    atacante: dueno.filter(|a| a.id != p.id).cloned(),
                    desde: Some(desde),
                    ..Dano::de("explosion")
                };
                self.danar(i, CRUSH_DAMAGE, d);
            }
        }
    }

    /// `settleContainerLoot(changed)`: el botín de las pilas que cambiaron baja al piso nuevo o, si quedaría dentro de un
    /// contenedor cerrado, sale delante de las puertas. Devuelve lo que se movió.
    fn acomodar_botin(&mut self, pies: &[usize]) -> Vec<Value> {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let contenedores = &self.plano.contenedores;
        let mut movidos = Vec::new();
        for o in self.botin.values_mut() {
            let en_pila = |&&k: &&usize| contenedores[k].pisa(o.x, o.z, 0.1);
            let Some(&pie) = pies.iter().find(en_pila) else {
                continue;
            };
            let mut y = mapa.piso_bajo(o.x, o.y, o.z);
            let c = &contenedores[pie];
            let dentro = contenedores.iter().any(|k| {
                k.stack == c.stack
                    && !k.destroyed
                    && !k.open
                    && k.pisa(o.x, o.z, 0.0)
                    && y > k.y - 0.1
                    && y < k.y + 2.0
            });
            if dentro {
                let [min_x, max_x, min_z, max_z] = c.foot;
                let medio = js::max(max_x - min_x, max_z - min_z) / 2.0;
                o.x = a_centimetros(c.x + js::sin(c.yaw) * (medio + 1.0));
                o.z = a_centimetros(c.z + js::cos(c.yaw) * (medio + 1.0));
                y = mapa.piso_bajo(o.x, CARGUERO_DECK_Y + 0.2, o.z);
            }
            if !dentro && js::abs(y - o.y) < 0.05 {
                continue;
            }
            o.y = a_centimetros(y);
            movidos.push(o.json());
        }
        movidos
    }
}
