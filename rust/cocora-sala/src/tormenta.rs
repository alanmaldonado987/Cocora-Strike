//! La zona (`server/room/storm.js`, y la de las rondas de Equipos): dónde está, hacia dónde se cierra y a quién daña.

use crate::plano::Zona;
use cocora_math::{js, Mulberry32};
use cocora_rules::datos::STORM_CLOSED_DPS;
pub use cocora_rules::equipos::EstadoTormenta;
use cocora_rules::equipos::{self, TormentaEquipos};
use serde_json::{json, Value};
use std::f64::consts::PI;

/// `[waitSec, shrinkSec, targetRadius, dps]` de una fase.
pub type FaseTormenta = [f64; 4];

/// `storm`. Los puntos van como `[x, z]`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tormenta {
    pub centro: [f64; 2],
    /// `startCenterX/Z` y `targetCenterX/Z`: de dónde a dónde se corre el centro mientras se cierra.
    pub inicio: [f64; 2],
    pub meta: [f64; 2],
    pub radio: f64,
    pub radio_inicio: f64,
    pub radio_meta: f64,
    /// `phaseIndex`
    pub fase: usize,
    pub estado: EstadoTormenta,
    pub timer: f64,
    pub dps: f64,
    /// `dropDone`: todos aterrizaron y corre el reloj. `None`, aún no se ha mirado.
    pub ya_cayeron: Option<bool>,
    /// El centro no se corre: en JS no tiene `startCenterX/Z` ni `targetCenterX/Z`.
    pub centro_fijo: bool,
}

/// `NO_STORM_RADIUS`: una zona más grande que cualquier escenario.
pub const SIN_TORMENTA: f64 = 5000.0;

impl Tormenta {
    /// `createInitialStorm(rng)`, con el centro ya elegido.
    pub fn nueva(centro: [f64; 2], radio: f64, fases: &[FaseTormenta]) -> Tormenta {
        let [espera, _, radio_meta, dps] = fases[0];
        Tormenta {
            centro,
            inicio: centro,
            meta: centro,
            radio,
            radio_inicio: radio,
            radio_meta,
            fase: 0,
            estado: EstadoTormenta::Esperando,
            timer: espera,
            dps,
            ya_cayeron: None,
            centro_fijo: false,
        }
    }

    /// `createInitialStorm(rng)`: solo pide azar si el mapa no dice dónde arranca.
    pub fn inicial(zona: &Zona, mut azar: impl FnMut() -> f64) -> Tormenta {
        let (centro, radio) = zona.inicio().unwrap_or_else(|| {
            let x = (azar() - 0.45) * 70.0;
            let z = (azar() - 0.5) * 70.0;
            ([x, z], 365.0)
        });
        Tormenta::nueva(centro, radio, &zona.fases)
    }

    /// La zona fija de los modos que no la cierran: rodea el mapa, no daña y su reloj es el de la partida.
    pub fn fija(radio: f64, timer: f64) -> Tormenta {
        Tormenta::quieta([0.0; 2], radio, [timer, 0.0, radio, 0.0])
    }

    /// Una zona que, si se cierra, lo hace sobre su mismo centro.
    pub fn quieta(centro: [f64; 2], radio: f64, primera: FaseTormenta) -> Tormenta {
        Tormenta {
            centro_fijo: true,
            ..Tormenta::nueva(centro, radio, &[primera])
        }
    }

    /// `advanceTeamStorm(storm, phases, dt)`
    pub fn avanzar_en_equipos(&mut self, fases: &[equipos::FaseTormenta], dt: f64) {
        let mut t = TormentaEquipos {
            radius: self.radio,
            start_radius: self.radio_inicio,
            target_radius: self.radio_meta,
            phase_index: self.fase,
            state: self.estado,
            timer: self.timer,
            dps: self.dps,
        };
        equipos::avanzar_tormenta(&mut t, fases, dt);
        self.radio = t.radius;
        self.radio_inicio = t.start_radius;
        self.radio_meta = t.target_radius;
        self.fase = t.phase_index;
        self.estado = t.state;
        self.timer = t.timer;
        self.dps = t.dps;
    }

    /// `updateStorm(dt)` sin el daño: el reloj de la fase, el radio y el centro.
    pub fn avanzar(&mut self, dt: f64, azar: &mut Mulberry32, zona: &Zona) {
        let Some(&[_, cierre, radio_meta, dps]) = zona.fases.get(self.fase) else {
            self.estado = EstadoTormenta::Cerrada;
            self.radio = 0.0;
            self.dps = STORM_CLOSED_DPS;
            return;
        };
        self.dps = dps;
        self.timer -= dt;
        if self.estado == EstadoTormenta::Esperando {
            if self.timer <= 0.0 {
                self.estado = EstadoTormenta::Cerrandose;
                self.radio_inicio = self.radio;
                self.radio_meta = radio_meta;
                self.elegir_centro(azar, zona);
                self.timer = cierre;
            }
            return;
        }
        let avance = js::min(1.0, js::max(0.0, 1.0 - self.timer / cierre));
        let entre = |de: f64, a: f64| de + (a - de) * avance;
        self.radio = entre(self.radio_inicio, self.radio_meta);
        self.centro = [
            entre(self.inicio[0], self.meta[0]),
            entre(self.inicio[1], self.meta[1]),
        ];
        if self.timer > 0.0 {
            return;
        }
        self.radio = self.radio_meta;
        self.centro = self.meta;
        self.fase += 1;
        if let Some(&[espera, _, radio_meta, dps]) = zona.fases.get(self.fase) {
            self.estado = EstadoTormenta::Esperando;
            self.timer = espera;
            self.dps = dps;
            self.radio_meta = radio_meta;
        } else {
            self.estado = EstadoTormenta::Cerrada;
            self.timer = 0.0;
            self.dps = STORM_CLOSED_DPS;
        }
    }

    /// `pickNextStormCenter()`: el círculo que sigue, al azar pero dentro del de ahora.
    fn elegir_centro(&mut self, azar: &mut Mulberry32, zona: &Zona) {
        let holgura = js::max(0.0, self.radio_inicio - self.radio_meta);
        let ang = azar.next_f64() * PI * 2.0;
        let dist = js::sqrt(azar.next_f64()) * holgura * 0.8;
        self.inicio = self.centro;
        let x = self.centro[0] + js::cos(ang) * dist;
        let z = self.centro[1] + js::sin(ang) * dist;
        self.meta = zona.encajar(x, z, self.radio_meta).into();
    }

    /// `this.storm` como sale en `game_started`.
    pub fn json(&self) -> Value {
        let mut v = json!({
            "centerX": self.centro[0],
            "centerZ": self.centro[1],
            "radius": self.radio,
            "startRadius": self.radio_inicio,
            "targetRadius": self.radio_meta,
            "phaseIndex": self.fase,
            "state": self.estado.id(),
            "timer": self.timer,
            "dps": self.dps,
        });
        if !self.centro_fijo {
            v["startCenterX"] = json!(self.inicio[0]);
            v["startCenterZ"] = json!(self.inicio[1]);
            v["targetCenterX"] = json!(self.meta[0]);
            v["targetCenterZ"] = json!(self.meta[1]);
        }
        if let Some(ya) = self.ya_cayeron {
            v["dropDone"] = json!(ya);
        }
        v
    }
}
