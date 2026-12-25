//! Los puentes del Valle (`server/room/bridges.js`): cada uno va en `BRIDGE_SECTIONS` tramos con su vida; el que se
//! queda sin ella cae, con quien esté encima.

use crate::contenedores::CajaCaida;
use crate::resurgimiento::a_centimetros;
use crate::sala::Sala;
use cocora_map::ayudantes::BRIDGE_SECTIONS;
use cocora_map::espacial::Meta;
use cocora_map::estructuras::Puente;
use cocora_math::js;
use cocora_rules::rayos::V3;
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use serde_json::json;

/// Vida de un tramo (`shared/map/bridges.js`).
const BRIDGE_SECTION_HP: f64 = 320.0;
/// Alto (m) por encima y por debajo del tablero en que la onda alcanza el puente.
const BRIDGE_REACH_Y: f64 = 4.0;

impl Sala {
    /// `map.bridges`: solo el Valle tiene.
    fn puentes(&self) -> &[Puente] {
        match self.campo.as_ref().map(|c| &c.mapa) {
            Some(MapaJugable::Valle(m)) => &m.estructuras.bridges,
            _ => &[],
        }
    }

    /// `resetBridges()`: los puentes enteros, al empezar la partida o la ronda.
    pub(crate) fn reponer_puentes(&mut self) {
        for (bi, caidos) in self.puentes_rotos() {
            for k in caidos {
                self.poner_tramo(bi, k, true);
            }
        }
        self.tramos = vec![[BRIDGE_SECTION_HP; BRIDGE_SECTIONS]; self.puentes().len()];
    }

    /// `serializeBridgeDamage()`
    pub(crate) fn puentes_rotos(&self) -> Vec<(usize, Vec<usize>)> {
        let caidos = |p: &Puente| (0..BRIDGE_SECTIONS).filter(|&k| p.broken[k]).collect();
        let todos = self.puentes().iter().map(caidos).enumerate();
        todos
            .filter(|(_, k): &(_, Vec<usize>)| !k.is_empty())
            .collect()
    }

    /// `damageBridgesByBlast(x, y, z, cfg)`
    pub(crate) fn onda_en_puentes(&mut self, en: V3, radio: f64, dano: f64) -> Vec<CajaCaida> {
        let [x, y, z] = en;
        let mut caido = Vec::new();
        for bi in 0..self.puentes().len() {
            let p = &self.puentes()[bi];
            let (px, pz, tablero) = (p.x, p.z, p.deck_y);
            let (largo, medio_ancho) = (p.section_len, p.width_half);
            if js::abs(z - pz) > medio_ancho + radio
                || js::abs(x - px) > largo / 2.0 + radio
                || y < tablero - BRIDGE_REACH_Y - radio
                || y > tablero + BRIDGE_REACH_Y + radio
            {
                continue;
            }
            // `bridgeSectionCuts(cx, len)`
            let corte = |k: usize| px - largo / 2.0 + (largo * k as f64) / BRIDGE_SECTIONS as f64;
            let en_pie: Vec<usize> = (0..BRIDGE_SECTIONS).filter(|&k| !p.broken[k]).collect();
            let mut rotos = Vec::new();
            for k in en_pie {
                let d = js::hypot(&[
                    js::max(js::max(corte(k) - x, 0.0), x - corte(k + 1)),
                    js::max(js::abs(y - tablero) - 1.0, 0.0),
                    js::max(js::abs(z - pz) - medio_ancho, 0.0),
                ]);
                if d > radio {
                    continue;
                }
                let hp = &mut self.tramos[bi][k];
                *hp -= dano * (1.0 - 0.7 * (d / radio));
                if *hp <= 0.0 {
                    rotos.push(k);
                }
            }
            if rotos.is_empty() {
                continue;
            }
            for &k in &rotos {
                self.poner_tramo(bi, k, false);
            }
            // Quien estaba sobre el tramo cae: se despierta su física
            for t in self.jugadores.values_mut() {
                if t.vivo && js::abs(t.cuerpo.z - pz) <= medio_ancho + 1.0 {
                    t.cuerpo.on_ground = false;
                }
            }
            let [qx, qy, qz] = en.map(a_centimetros);
            let datos = json!({ "bridge": bi, "sections": rotos, "x": qx, "y": qy, "z": qz });
            self.emitir("bridge_damaged", datos);
            // Todo el puente, con holgura: las vigas de un tramo pasan del corte y el tablero se arquea
            let (hx, hz) = (largo / 2.0 + 1.0, medio_ancho + 1.0);
            caido.push([
                px - hx,
                tablero - BRIDGE_REACH_Y - 4.0,
                pz - hz,
                px + hx,
                tablero + BRIDGE_REACH_Y + 6.0,
                pz + hz,
            ]);
        }
        caido
    }

    /// `setBridgeSectionBroken(map, bi, k, !entero)`: su piso, sus cajas y su malla de las balas.
    fn poner_tramo(&mut self, bi: usize, k: usize, entero: bool) {
        let campo = self.campo.as_mut().expect("sin mapa");
        campo
            .mapa
            .puente_roto(bi, k, !entero)
            .expect("un tramo que existe");
        campo.mundo.apagar_tramo(bi, k, !entero);
        let colisiones = campo.mapa.colisiones();
        let suyo = (bi as f64, k as f64);
        let suyas: Vec<usize> = (0..colisiones.todos().len())
            .filter(|&c| {
                let meta = colisiones.colisionador(c).meta;
                let meta = meta.map(|m| colisiones.meta(m));
                matches!(meta, Some(Meta::Era { tramo: Some(t), .. }) if *t == suyo)
            })
            .collect();
        for c in suyas {
            colisiones.colisionador_mut(c).enabled = entero;
        }
    }
}
