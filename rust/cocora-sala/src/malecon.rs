//! Lo que cambia del Gran Malecón durante la partida (`server/room/interactables.js`, `shared/fruitTrees.js`): el reloj
//! de atracciones, los árboles y su fruta, y las estructuras que se rompen. Las atracciones están en `atracciones.rs`.

use crate::resurgimiento::{a_centimetros, redondear};
use crate::sala::{Fase, Sala, TICK_DT};
use cocora_map::espacial::Meta;
use cocora_map::huella::Valor;
use cocora_map::malecon::datos::{Carrusel, Ferris};
use cocora_map::malecon::sur::levadizo::MandoLevadizo;
use cocora_map::malecon::unido::mapa::MapaUnido;
use cocora_map::malecon::unido::partida::{ArbolMalecon, CasetaLevadizo, EstructuraMalecon};
use cocora_math::js;
use cocora_rules::arma::Arma;
use cocora_rules::rayos::V3;
use cocora_sim::mapa::MapaJugable;
use indexmap::IndexSet;
use serde_json::json;

/// `FRUIT_TREE`
mod fruta {
    /// Racimos por árbol.
    pub const MAX_FRUITS: f64 = 3.0;
    /// Segundos para que vuelva a crecer un racimo.
    pub const REGROW_SEC: f64 = 45.0;
    /// Vida que cura cada racimo.
    pub const HEAL: f64 = 15.0;
    /// Alcance (m) desde el borde del tronco.
    pub const REACH: f64 = 2.4;
}

/// Un árbol y cuándo le vuelve a crecer un racimo (`fruitRegrowAt`; 0: ninguno creciendo).
pub(crate) struct Arbol {
    pub(crate) es: ArbolMalecon,
    crece_en: f64,
}

impl Arbol {
    /// `isFruitTree(tree)`: los de uva de playa.
    fn da_fruta(&self) -> bool {
        self.es.kind == "mangrove" && self.es.variant == 2.0
    }

    /// `fruitReachable(tree, px, py, pz)`
    fn al_alcance(&self, [x, y, z]: V3) -> bool {
        let t = &self.es;
        let escala = if t.scale == 0.0 || t.scale.is_nan() {
            1.0
        } else {
            t.scale
        };
        let s = js::max(0.75, js::min(1.55, escala));
        let d = js::hypot(&[x - t.x, z - t.z]);
        d <= fruta::REACH + 0.75 * s + 0.3 && js::abs(y - t.y) < 2.6
    }
}

/// Una estructura destructible y si ya cayó.
pub(crate) struct Estructura {
    es: EstructuraMalecon,
    destruida: bool,
}

/// El Gran Malecón de la partida: lo que en JS guardan los objetos del mapa.
pub(crate) struct EstadoMalecon {
    pub(crate) arboles: Vec<Arbol>,
    pub(crate) estructuras: Vec<Estructura>,
    /// `_fruitRegrowing`: los árboles a los que les falta un racimo, en el orden en que los tocaron.
    creciendo: IndexSet<usize>,
    pub(crate) rueda: Option<Ferris>,
    /// `ferris.cabinDoorsOpen`
    pub(crate) puertas_rueda: Vec<bool>,
    pub(crate) carrusel: Option<Carrusel>,
    /// `parentDestructibleId` de la rueda y del carrusel: si cae esa estructura, se bajan todos.
    padre_rueda: Option<String>,
    padre_carrusel: Option<String>,
    /// `basculeCabinWorld`
    pub(crate) caseta: Option<CasetaLevadizo>,
    /// `basculeLastCmdAt`
    pub(crate) ultima_orden: f64,
}

/// `parentDestructibleId`
fn padre(crudo: &Valor) -> Option<String> {
    match crudo.campo("parentDestructibleId") {
        Some(Valor::Texto(id)) => Some(id.clone()),
        _ => None,
    }
}

impl EstadoMalecon {
    fn de(m: &MapaUnido) -> EstadoMalecon {
        let rueda = m.rueda();
        let carrusel = m.carrusel();
        EstadoMalecon {
            arboles: { m.arboles().into_iter() }
                .map(|es| Arbol { es, crece_en: 0.0 })
                .collect(),
            estructuras: { m.estructuras().into_iter() }
                .map(|es| Estructura {
                    es,
                    destruida: false,
                })
                .collect(),
            creciendo: IndexSet::new(),
            puertas_rueda: vec![false; rueda.as_ref().map_or(0, |f| f.cabins.len())],
            padre_rueda: rueda.as_ref().and_then(|f| padre(&f.crudo)),
            padre_carrusel: carrusel.as_ref().and_then(|c| padre(&c.crudo)),
            rueda,
            carrusel,
            caseta: m.caseta_levadizo(),
            ultima_orden: -1.0,
        }
    }
}

/// Cuánto hay del punto a una caja `[minX, maxX, minY, maxY, minZ, maxZ]`.
fn lejos_de_caja(c: &[f64; 6], p: V3) -> f64 {
    let eje = |k: usize| {
        let (min, max) = (c[2 * k], c[2 * k + 1]);
        js::max(js::max(min - p[k], 0.0), p[k] - max)
    };
    js::hypot(&[eje(0), eje(1), eje(2)])
}

impl Sala {
    /// El mapa unido, si se juega en el Gran Malecón.
    pub(crate) fn mapa_malecon(&mut self) -> Option<&mut MapaUnido> {
        match &mut self.campo.as_mut()?.mapa {
            MapaJugable::Malecon(m) => Some(m),
            _ => None,
        }
    }

    /// La parte de `beginMatchMap` y `resetMatchInteractState` de este mapa: el reloj en 0, el puente abajo, la fruta y
    /// las estructuras como al empezar, y nadie montado.
    pub(crate) fn preparar_malecon(&mut self) {
        self.reloj = 0.0;
        self.malecon = self.mapa_malecon().map(|m| EstadoMalecon::de(m));
        for p in self.jugadores.values_mut() {
            p.bajar_de_atraccion();
        }
    }

    /// `resetMatchInteractState()`: al empezar una ronda. La fruta que falta ya no vuelve a crecer (así es en Node).
    pub(crate) fn soltar_atracciones(&mut self) {
        if let Some(m) = &mut self.malecon {
            m.creciendo.clear();
        }
        for p in self.jugadores.values_mut() {
            p.bajar_de_atraccion();
        }
    }

    /// El reloj de atracciones, que corre también mientras alguien arma el mapa: mueve el puente, avisa y hace crecer la
    /// fruta.
    pub(crate) fn avanzar_reloj(&mut self) {
        if self.malecon.is_none() {
            return;
        }
        self.reloj += TICK_DT;
        let reloj = self.reloj;
        if let Some(m) = self.mapa_malecon() {
            m.mover_reloj(reloj);
        }
        self.sincronizar_reloj();
        self.crecer_fruta();
    }

    /// `serializeMaleconDestroyed()`
    pub(crate) fn estructuras_caidas(&self) -> Vec<&str> {
        let estructuras = self.malecon.iter().flat_map(|m| &m.estructuras);
        let caidas = estructuras.filter(|e| e.destruida);
        caidas.map(|e| e.es.id.as_str()).collect()
    }

    /// `serializeMaleconFruits()`: `(árbol, racimos)` de los que no están llenos.
    pub(crate) fn fruta_que_falta(&self) -> Vec<(usize, f64)> {
        let arboles = self
            .malecon
            .iter()
            .flat_map(|m| m.arboles.iter().enumerate());
        arboles
            .filter(|(_, a)| a.da_fruta() && !a.es.destroyed && a.es.fruits < fruta::MAX_FRUITS)
            .map(|(id, a)| (id, a.es.fruits))
            .collect()
    }

    /// `handlePickFruit(socketId, treeId)`
    pub(crate) fn agarrar_fruta(&mut self, id: &str, arbol: Option<f64>) {
        if self.fase != Fase::Jugando {
            return;
        }
        let (reloj, Some(m)) = (self.reloj, &mut self.malecon) else {
            return;
        };
        let Some(p) = self.jugadores.get_mut(id) else {
            return;
        };
        // (con la vida llena no se gasta el racimo)
        if !p.en_tierra() || p.hp >= p.hp_max {
            return;
        }
        let cual = arbol.map_or(usize::MAX, |a| a as usize);
        let Some(a) = m.arboles.get_mut(cual) else {
            return;
        };
        let hay = a.da_fruta() && !a.es.destroyed && a.es.fruits > 0.0;
        if !hay || !a.al_alcance([p.cuerpo.x, p.cuerpo.y, p.cuerpo.z]) {
            return;
        }
        a.es.fruits -= 1.0;
        if a.crece_en == 0.0 {
            a.crece_en = reloj + fruta::REGROW_SEC;
        }
        let quedan = a.es.fruits;
        m.creciendo.insert(cual);
        p.hp = js::min(p.hp_max, p.hp + fruta::HEAL);
        self.emitir(
            "fruit_state",
            json!({ "treeId": cual, "fruits": quedan, "by": id }),
        );
    }

    /// `updateFruitTrees()`
    fn crecer_fruta(&mut self) {
        let reloj = self.reloj;
        let Some(m) = &mut self.malecon else {
            return;
        };
        let mut crecidos = Vec::new();
        for cual in m.creciendo.iter().copied().collect::<Vec<_>>() {
            let a = &mut m.arboles[cual];
            if a.es.destroyed || a.es.fruits >= fruta::MAX_FRUITS {
                a.crece_en = 0.0;
                m.creciendo.shift_remove(&cual);
                continue;
            }
            if reloj < a.crece_en {
                continue;
            }
            a.es.fruits += 1.0;
            if a.es.fruits < fruta::MAX_FRUITS {
                a.crece_en = reloj + fruta::REGROW_SEC;
            } else {
                a.crece_en = 0.0;
                m.creciendo.shift_remove(&cual);
            }
            crecidos.push((cual, a.es.fruits));
        }
        for (cual, racimos) in crecidos {
            self.emitir("fruit_state", json!({ "treeId": cual, "fruits": racimos }));
        }
    }

    /// La parte de `bulletHitsWorld` de los árboles del Malecón: `en`, donde pegó la bala; `d`, hacia dónde iba.
    pub(crate) fn bala_en_arbol(&mut self, w: &Arma, fuerza: f64, meta: &Meta, en: V3, d: V3) {
        let Meta::Objeto(v) = meta else {
            return;
        };
        let Some(arbol) = v.campo("treeId").and_then(Valor::num) else {
            return;
        };
        let de_mano = matches!(w.id, "fists" | "machete" | "knife");
        let (dano, con) = if de_mano {
            (js::max(48.0, js::round(w.damage * 1.45)), "melee")
        } else {
            let dano = js::round(w.damage * fuerza * 0.85);
            (js::max(10.0, dano), "bullet")
        };
        self.danar_arbol(arbol as usize, dano, en, (d[0], d[2]), con);
    }

    /// `damageMaleconTree(treeId, damage, hitX, hitY, hitZ, dirX, dirZ, weaponKind)`
    fn danar_arbol(&mut self, id: usize, dano: f64, en: V3, dir: (f64, f64), con: &str) {
        let arboles = self.malecon.as_mut().map(|m| &mut m.arboles);
        let Some(a) = arboles.and_then(|a| a.get_mut(id)) else {
            return;
        };
        if a.es.destroyed {
            return;
        }
        a.es.hp = js::max(0.0, a.es.hp - js::max(1.0, js::round(dano)));
        if a.es.hp > 0.0 {
            let datos = json!({
                "treeId": id,
                "x": a_centimetros(en[0]),
                "y": a_centimetros(en[1]),
                "z": a_centimetros(en[2]),
                "hp": a.es.hp,
                "maxHp": a.es.max_hp,
                "weaponKind": con,
            });
            self.emitir("malecon_tree_hit", datos);
            return;
        }
        // Derribado ya no da fruta
        a.es.destroyed = true;
        a.es.fruits = 0.0;
        a.crece_en = 0.0;
        let largo = js::hypot(&[dir.0, dir.1]);
        let largo = if largo == 0.0 || largo.is_nan() {
            1.0
        } else {
            largo
        };
        let (t, pieza) = (&a.es, a.es.pieza);
        let datos = json!({
            "treeId": id,
            "kind": t.kind,
            "variant": t.variant,
            "instIndex": t.inst_index,
            "x": t.x,
            "y": t.y,
            "z": t.z,
            "scale": t.scale,
            "dirX": redondear(dir.0 / largo, 1000.0),
            "dirZ": redondear(dir.1 / largo, 1000.0),
            "weaponKind": con,
        });
        if let Some(m) = self.mapa_malecon() {
            m.apagar_pieza(pieza);
        }
        self.emitir("malecon_tree_felled", datos);
    }

    /// `damageMaleconTreesByBlast(x, y, z, cfg)`
    pub(crate) fn onda_en_arboles(&mut self, en: V3, radio: f64, dano: f64) {
        let alcance = radio * 1.45;
        let cuantos = self.malecon.as_ref().map_or(0, |m| m.arboles.len());
        for id in 0..cuantos {
            let t = &self.malecon.as_ref().expect("malecón").arboles[id].es;
            if t.destroyed {
                continue;
            }
            let (dx, dz) = (t.x - en[0], t.z - en[2]);
            let lejos = js::hypot(&[dx, dz]);
            if lejos > alcance {
                continue;
            }
            let golpe = js::round(dano * 1.8 * (1.0 - 0.5 * (lejos / alcance)));
            let copa = [t.x, t.y + 1.4, t.z];
            // (`dx || 1`)
            let dir = (if dx == 0.0 { 1.0 } else { dx }, dz);
            self.danar_arbol(id, js::max(60.0, golpe), copa, dir, "explosive");
        }
    }

    /// `damageMaleconDestructiblesByBlast(x, y, z, cfg)`
    pub(crate) fn onda_en_estructuras(&mut self, en: V3, radio: f64, dano: f64) {
        let alcance = radio * 1.15;
        let cuantas = self.malecon.as_ref().map_or(0, |m| m.estructuras.len());
        for k in 0..cuantas {
            let m = self.malecon.as_mut().expect("malecón");
            let e = &mut m.estructuras[k];
            if e.destruida {
                continue;
            }
            let [px, py, pz] = e.es.pivot;
            let al_centro = [px - en[0], py + e.es.size[1] * 0.4 - en[1], pz - en[2]];
            let mut lejos = js::hypot(&al_centro);
            for caja in &e.es.cajas {
                let d = lejos_de_caja(caja, en);
                if d < lejos {
                    lejos = d;
                }
            }
            if lejos > alcance {
                continue;
            }
            let golpe = js::round(dano * 1.8 * (1.0 - 0.65 * (lejos / alcance)));
            e.es.hp = js::max(0.0, e.es.hp - js::max(25.0, golpe));
            if e.es.hp > 0.0 {
                continue;
            }
            e.destruida = true;
            let datos = json!({
                "id": e.es.id,
                "name": e.es.name,
                "sector": e.es.sector,
                "pivot": e.es.pivot,
                "size": e.es.size,
                "x": a_centimetros(en[0]),
                "y": a_centimetros(en[1]),
                "z": a_centimetros(en[2]),
            });
            let piezas = e.es.piezas.clone();
            // Quien iba montado en esta atracción se baja
            let id = Some(&e.es.id);
            let (rueda, carrusel) = (
                m.padre_rueda.as_ref() == id,
                m.padre_carrusel.as_ref() == id,
            );
            for p in self.jugadores.values_mut() {
                if (rueda && p.cuerpo.riding_attraction.is_some()) || (carrusel && p.en_carrusel) {
                    p.bajar_de_atraccion();
                }
            }
            if let Some(m) = self.mapa_malecon() {
                piezas.into_iter().for_each(|p| m.apagar_pieza(p));
            }
            self.emitir("malecon_prop_destroyed", datos);
        }
    }

    /// `southContext.bascule`: el mando del puente levadizo.
    pub(crate) fn mando_levadizo(&self) -> Option<MandoLevadizo> {
        match &self.campo.as_ref()?.mapa {
            MapaJugable::Malecon(m) => m.mando_levadizo(),
            _ => None,
        }
    }
}
