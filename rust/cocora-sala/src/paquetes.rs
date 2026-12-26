//! Los paquetes aéreos (`server/room/airdrops.js`): cada tanto un avión deja caer una caja con armas dentro de la zona. La
//! ruta y los tiempos se deciden aquí y se avisan una vez; al tocar el suelo, la caja es botín como cualquiera.

use crate::jugador::Punto;
use crate::resurgimiento::cuantizar;
use crate::sala::{Sala, TICK_DT};
use cocora_math::js;
use cocora_rules::caja::{contenido_del_paquete, Entrada};
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use serde_json::json;
use std::f64::consts::PI;

/// `AIRDROP_CONFIG`
mod config {
    pub const FIRST_AFTER_SEC: f64 = 150.0;
    pub const EVERY_SEC: f64 = 180.0;
    pub const MAX_PER_MATCH: u32 = 4;
    pub const PRACTICE_FIRST_AFTER_SEC: f64 = 25.0;
    pub const PRACTICE_EVERY_SEC: f64 = 75.0;
    pub const PRACTICE_MAX: u32 = 20;
    pub const PLANE_SPEED: f64 = 70.0;
    pub const APPROACH_DIST: f64 = 420.0;
    pub const ALTITUDE: f64 = 120.0;
    pub const DESCENT_SPEED: f64 = 6.5;
    pub const SAFE_RADIUS_FRACTION: f64 = 0.55;
}

/// Una caja que viene bajando (`room.airdrops`).
#[derive(Clone, Debug)]
pub struct Paquete {
    pub id: String,
    /// `tx`, `ty` y `tz`
    pub en: Punto,
    /// `landAt`
    pub llega: f64,
    dentro: Vec<Entrada>,
}

/// Los de la partida.
#[derive(Clone, Debug)]
pub struct Paquetes {
    pub en_camino: Vec<Paquete>,
    /// `airdropCount`; el id del siguiente es uno más.
    lanzados: u32,
    /// `airdropTimer`
    faltan: f64,
}

impl Default for Paquetes {
    fn default() -> Self {
        Paquetes::de(false)
    }
}

impl Paquetes {
    /// `resetAirdrops()`: en la Práctica, pronto y seguido.
    pub(crate) fn de(practica: bool) -> Self {
        Paquetes {
            en_camino: Vec::new(),
            lanzados: 0,
            faltan: if practica {
                config::PRACTICE_FIRST_AFTER_SEC
            } else {
                config::FIRST_AFTER_SEC
            },
        }
    }

    /// Los del campo de pruebas: solo los que se piden (`airdropTimer = Infinity`).
    pub(crate) fn solo_pedidos() -> Self {
        Paquetes {
            faltan: f64::INFINITY,
            ..Paquetes::de(true)
        }
    }
}

impl Sala {
    /// `pickAirdropTarget()`: tierra firme dentro de la zona segura.
    fn donde_cae_el_paquete(&mut self) -> Punto {
        let t = &self.tormenta;
        let ([cx, cz], radio) = (t.centro, t.radio);
        let radio = js::max(20.0, radio * config::SAFE_RADIUS_FRACTION);
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let mut sitio = Punto::en([0.0; 3]);
        for _ in 0..16 {
            let a = self.azar.pedir() * PI * 2.0;
            let d = self.azar.pedir().sqrt() * radio;
            let (x, z) = (cx + js::cos(a) * d, cz + js::sin(a) * d);
            let y = mapa.piso_bajo(x, 400.0, z);
            sitio = Punto { x, y, z };
            if !mapa.en_agua(x, y + 0.5, z) {
                break;
            }
        }
        sitio
    }

    /// `launchAirdrop(now, rng, at)`
    pub(crate) fn lanzar_paquete(&mut self, en: Punto) {
        let rumbo = self.azar.pedir() * PI * 2.0;
        let (dx, dz) = (js::sin(rumbo), js::cos(rumbo));
        let suelta = (config::APPROACH_DIST / config::PLANE_SPEED) * 1000.0;
        let llega = suelta + (config::ALTITUDE / config::DESCENT_SPEED) * 1000.0;
        let q = |v: f64| cuantizar(v, 2);
        self.paquetes.lanzados += 1;
        let id = format!("airdrop_{}", self.paquetes.lanzados);
        let datos = json!({
            "id": id,
            "tx": q(en.x),
            "ty": q(en.y),
            "tz": q(en.z),
            "sx": q(en.x - dx * config::APPROACH_DIST),
            "sz": q(en.z - dz * config::APPROACH_DIST),
            "ex": q(en.x + dx * config::APPROACH_DIST),
            "ez": q(en.z + dz * config::APPROACH_DIST),
            "altY": q(en.y + config::ALTITUDE),
            "speed": config::PLANE_SPEED,
            "dropInMs": js::round(suelta),
            "landInMs": js::round(llega),
        });
        let paquete = Paquete {
            id,
            en: Punto {
                x: q(en.x),
                y: q(en.y),
                z: q(en.z),
            },
            llega: self.ahora + llega,
            dentro: contenido_del_paquete(|| self.azar.pedir()),
        };
        self.paquetes.en_camino.push(paquete);
        self.emitir("airdrop_inbound", datos);
    }

    /// `updateAirdrops(dt, now)`
    pub(crate) fn avanzar_paquetes(&mut self) {
        let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
        if matches!(mapa, MapaJugable::Escenario(_)) {
            return;
        }
        // Solo cuando ya hay alguien en tierra
        let alguien = { self.jugadores.values() }.any(|p| p.en_tierra() && !p.muneco);
        let (maximo, cada) = if self.practica {
            (config::PRACTICE_MAX, config::PRACTICE_EVERY_SEC)
        } else {
            (config::MAX_PER_MATCH, config::EVERY_SEC)
        };
        if alguien && self.paquetes.lanzados < maximo {
            self.paquetes.faltan -= TICK_DT;
            if self.paquetes.faltan <= 0.0 {
                let en = self.donde_cae_el_paquete();
                self.lanzar_paquete(en);
                self.paquetes.faltan = cada;
            }
        }
        let ahora = self.ahora;
        let en_camino = std::mem::take(&mut self.paquetes.en_camino);
        let (caen, siguen) = { en_camino.into_iter() }.partition(|p: &Paquete| ahora >= p.llega);
        self.paquetes.en_camino = siguen;
        for p in caen {
            let caja = self.soltar_caja(p.dentro, p.en, None);
            let caja = caja.and_then(|id| self.botin.get(&id));
            let (id, [x, y, z]) = caja.map_or((None, [p.en.x, p.en.y, p.en.z]), |c| {
                (Some(&c.id), [c.x, c.y, c.z])
            });
            let datos = json!({ "id": p.id, "lootId": id, "x": x, "y": y, "z": z });
            self.emitir("airdrop_landed", datos);
        }
    }
}
