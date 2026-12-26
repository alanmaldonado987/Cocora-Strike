//! El avión del Valle (`createMatchPlane` y `boardPlane` de `server/room/lobby.js`, el vuelo en `stepTick` de
//! `server/gameRoom.js` y la salida en `handlePlayerJump` y `completePlaneExit` de `playerActions.js`): cruza el mapa y
//! cada quien sale por la rampa cuando quiere, o al final de la ruta.

use crate::jugador::Jugador;
use crate::resurgimiento::cuantizar;
use crate::sala::{Azar, Sala, TICK_DT};
use cocora_math::{js, Mulberry32};
use cocora_sim::config_datos::{move_mode, parachute_config, player_state};
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use serde_json::{json, Value};
use std::f64::consts::PI;

/// `CABIN_DISEMBARK_MS`: de levantarse del asiento a saltar por la rampa.
pub(crate) const CABIN_DISEMBARK_MS: f64 = 1400.0;
/// `startDist`: a cuánto del centro entra y sale en el Valle (m).
const START_DIST: f64 = 295.0;
/// `sDist`: lo mismo en el Malecón, en cada eje, como parte de `worldHalf`.
const RUTA_MALECON: f64 = 0.72;
const PLANE_SPEED: f64 = 38.0;
/// Cuánto de la velocidad del avión conserva quien salta.
const MOMENTO_AL_SALTAR: f64 = 0.42;

/// `this.plane`
#[derive(Clone, Debug, PartialEq)]
pub struct Avion {
    pub activo: bool,
    /// `aircraftType`: `ac130` o `ch47`
    pub tipo: &'static str,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vz: f64,
    pub yaw: f64,
    /// `elapsed` y `maxDuration` (s)
    pub lleva: f64,
    pub dura: f64,
}

impl Avion {
    pub(crate) fn json(&self) -> Value {
        json!({
            "active": self.activo,
            "aircraftType": self.tipo,
            "label": if self.tipo == "ch47" { "CH-47F Chinook" } else { "AC-130J Ghostrider" },
            "x": self.x,
            "y": self.y,
            "z": self.z,
            "vx": self.vx,
            "vz": self.vz,
            "yaw": self.yaw,
            "speed": PLANE_SPEED,
            "elapsed": self.lleva,
            "maxDuration": self.dura,
        })
    }

    /// `PLANE_HOT_FIELDS`
    pub(crate) fn fila(&self) -> Value {
        json!([self.x, self.y, self.z, self.lleva, u8::from(self.activo)])
    }
}

/// `route`: por encima de qué punto pasa, y desde cuántos metros antes hasta cuántos después.
#[derive(Clone, Copy, Debug)]
pub struct Ruta {
    pub sobre: [f64; 2],
    pub medio: f64,
}

/// Lo que cada quien hace en la cabina: su asiento (`seatIndex`), desde cuándo camina a la rampa
/// (`cabinDisembarkStartAt`, 0 sentado) y cuánto lleva (`cabinProgress`).
#[derive(Clone, Copy, Debug, Default)]
pub struct Cabina {
    pub asiento: f64,
    pub sale_en: f64,
    pub avance: f64,
}

impl Jugador {
    fn va_en_avion(&self) -> bool {
        self.vivo && self.cuerpo.state == player_state::PLANE
    }

    fn sin_posturas(&mut self) {
        self.cuerpo.is_sliding = false;
        self.cuerpo.is_crouching = false;
        self.cuerpo.is_prone = false;
    }

    /// `boardPlane(p, seat)`
    pub(crate) fn abordar(&mut self, avion: &Avion, asiento: f64) {
        self.pasos.callado = None;
        self.pasos.resincronia = 0.0;
        self.cabina = Cabina {
            asiento,
            ..Cabina::default()
        };
        self.sin_posturas();
        let c = &mut self.cuerpo;
        c.state = player_state::PLANE;
        (c.x, c.y, c.z) = (avion.x, avion.y, avion.z);
        (c.vx, c.vy, c.vz) = (0.0, 0.0, 0.0);
        (c.yaw, c.pitch) = (avion.yaw, 0.0);
        c.on_ground = false;
        c.move_mode = move_mode::SEATED;
        self.altura_de_salto = parachute_config::PLANE_HEIGHT_ABOVE_VALLEY;
        self.pico_caida = avion.y;
    }

    /// `completePlaneExit(p)`: a caída libre, detrás de la rampa. Lo que dice `player_jumped`.
    fn salir_del_avion(&mut self, a: &Avion, mapa: &mut dyn MapaFisico, azar: &mut Azar) -> Value {
        let atras = if a.tipo == "ch47" { 7.95 } else { 7.75 };
        let (dx, dz) = (-js::sin(a.yaw) * atras, -js::cos(a.yaw) * atras);
        self.cabina.sale_en = 0.0;
        self.cabina.avance = 1.0;
        self.sin_posturas();
        let c = &mut self.cuerpo;
        c.state = player_state::SKYDIVING;
        c.move_mode = move_mode::FALL;
        c.on_ground = false;
        c.x = a.x + dx + (azar.pedir() - 0.5) * 0.5;
        c.y = a.y - 1.48;
        c.z = a.z + dz + (azar.pedir() - 0.5) * 0.5;
        let altura = js::max(15.0, c.y - mapa.piso_bajo(c.x, c.y, c.z));
        c.jump_start_altitude = altura;
        c.current_descent_speed = parachute_config::FREEFALL_INITIAL_SPEED;
        c.air_momentum_x = a.vx * MOMENTO_AL_SALTAR;
        c.air_momentum_z = a.vz * MOMENTO_AL_SALTAR;
        c.air_peak_y = c.y;
        c.vy = -parachute_config::FREEFALL_INITIAL_SPEED;
        self.altura_de_salto = altura;
        self.pico_caida = self.cuerpo.y;
        let c = &self.cuerpo;
        json!({
            "playerId": self.id,
            "state": c.state,
            "jumpAltitude": altura,
            "x": c.x,
            "y": c.y,
            "z": c.z,
        })
    }
}

impl Sala {
    /// `createMatchPlane(rng, route)`: cruza el Valle por cualquier rumbo; el Malecón, de punta a punta del paseo. En
    /// Equipos, por encima de la zona de combate.
    pub(crate) fn crear_avion(&mut self, azar: &mut Mulberry32, ruta: Option<Ruta>) -> Avion {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let suelo = mapa.terreno(0.0, 0.0);
        let y = cuantizar(suelo + parachute_config::PLANE_HEIGHT_ABOVE_VALLEY, 1);
        let angulo = azar.next_f64() * PI * 2.0;
        let (x, z, hasta_x, hasta_z) = if let Some(Ruta { sobre, medio }) = ruta {
            let (dx, dz) = (js::cos(angulo) * medio, js::sin(angulo) * medio);
            let [cx, cz] = sobre;
            (cx - dx, cz - dz, cx + dx, cz + dz)
        } else if let MapaJugable::Malecon(_) = mapa {
            let sentido = if azar.next_f64() < 0.5 { -1.0 } else { 1.0 };
            let medio = mapa.medio_ancho().expect("el Malecón dice su tamaño");
            let desde = sentido * js::round(medio * RUTA_MALECON);
            (desde, desde, -desde, -desde)
        } else {
            let (x, z) = (js::cos(angulo) * START_DIST, js::sin(angulo) * START_DIST);
            let hasta_x = -x + (azar.next_f64() - 0.5) * 48.0;
            let hasta_z = -z + (azar.next_f64() - 0.5) * 48.0;
            (x, z, hasta_x, hasta_z)
        };
        let (dx, dz) = (hasta_x - x, hasta_z - z);
        let largo = js::hypot(&[dx, dz]); // nunca es 0: cruza el mapa
        let tipo = match self.avion_elegido {
            "auto" => {
                self.aviones_automaticos += 1;
                if self.aviones_automaticos % 2 == 1 {
                    "ac130"
                } else {
                    "ch47"
                }
            }
            elegido => elegido,
        };
        Avion {
            activo: true,
            tipo,
            x,
            y,
            z,
            vx: (dx / largo) * PLANE_SPEED,
            vz: (dz / largo) * PLANE_SPEED,
            yaw: js::atan2(dx, dz),
            lleva: 0.0,
            dura: largo / PLANE_SPEED,
        }
    }

    /// El vuelo en `stepTick`: lleva a quien va adentro, saca a quien llegó a la rampa y, al final, a los demás.
    pub(crate) fn avanzar_avion(&mut self) {
        let Some(a) = self.avion.as_mut().filter(|a| a.activo) else {
            return;
        };
        a.lleva += TICK_DT;
        a.x += a.vx * TICK_DT;
        a.z += a.vz * TICK_DT;
        let a = a.clone();
        for i in 0..self.jugadores.len() {
            let p = &mut self.jugadores[i];
            if !p.va_en_avion() {
                continue;
            }
            (p.cuerpo.x, p.cuerpo.y, p.cuerpo.z) = (a.x, a.y, a.z);
            p.pico_caida = a.y;
            if p.cabina.sale_en > 0.0 {
                let avance = js::min(1.0, (self.ahora - p.cabina.sale_en) / CABIN_DISEMBARK_MS);
                p.cabina.avance = avance;
                p.cuerpo.move_mode = match avance {
                    v if v < 0.24 => move_mode::STAND,
                    v if v < 0.82 => move_mode::WALK_CABIN,
                    _ => move_mode::RAMP_JUMP,
                };
                if avance >= 1.0 {
                    self.completar_salida(i, &a);
                }
            }
        }
        if a.lleva >= a.dura {
            for i in 0..self.jugadores.len() {
                if self.jugadores[i].va_en_avion() {
                    self.completar_salida(i, &a);
                }
            }
            if let Some(a) = &mut self.avion {
                a.activo = false;
            }
        }
    }

    /// `completePlaneExit(p)`
    fn completar_salida(&mut self, i: usize, avion: &Avion) {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let aviso = self.jugadores[i].salir_del_avion(avion, mapa, &mut self.azar);
        self.emitir("player_jumped", aviso);
    }

    /// La parte de `handlePlayerJump` de quien va sentado: se levanta y camina a la rampa.
    pub(crate) fn levantarse(&mut self, i: usize) {
        let ahora = self.ahora;
        let p = &mut self.jugadores[i];
        if self.avion.is_none() || p.cabina.sale_en > 0.0 {
            return;
        }
        p.cabina.sale_en = ahora;
        p.cabina.avance = 0.01;
        p.cuerpo.move_mode = move_mode::STAND;
        let datos = json!({
            "playerId": p.id,
            "seatIndex": p.cabina.asiento,
            "durationMs": CABIN_DISEMBARK_MS,
        });
        self.emitir("player_cabin_disembark", datos);
    }
}
