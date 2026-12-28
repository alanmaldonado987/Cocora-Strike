//! La Luna del Río, el Carrusel Veneciano y el puente levadizo (`server/room/interactables.js`): subirse, ir montado,
//! bajarse, mandar el puente desde su caseta y el aviso con el reloj de atracciones.

use crate::jugador::Jugador;
use crate::resurgimiento::cuantizar;
use crate::sala::{Fase, Sala, TICK_DT};
use cocora_map::malecon::atracciones::{pose_cabina, FERRIS_PLATFORM_HALF_X};
use cocora_map::malecon::datos::Ferris;
use cocora_map::malecon::sur::levadizo::Orden;
use cocora_math::js;
use cocora_sim::config_datos::ferris_ride;
use cocora_sim::mapa::MapaFisico;
use cocora_sim::rueda::{
    cabina_abajo, de_cabina_a_mundo, de_mundo_a_cabina, puerta_al_alcance, Paseo,
};
use serde_json::{json, Map, Value};

/// `RIDE_SYNC_SEC` e `IDLE_SYNC_SEC`: cada cuánto se repite el reloj, con alguien en la rueda y sin nadie.
const RIDE_SYNC_SEC: f64 = 2.0;
const IDLE_SYNC_SEC: f64 = 5.0;

/// `cabinDown(ferris, idx, clock)`: con un margen de 0,6 s por el desfase del reloj del cliente.
fn abajo(f: &Ferris, cabina: usize, reloj: f64) -> bool {
    [0.0, 0.6, -0.6]
        .iter()
        .any(|d| cabina_abajo(f, cabina, reloj + d))
}

impl Jugador {
    /// `ridingAttraction = null`
    pub(crate) fn bajar_de_atraccion(&mut self) {
        self.cuerpo.riding_attraction = None;
        self.en_carrusel = false;
    }

    /// `Boolean(ridingAttraction)`
    fn va_montado(&self) -> bool {
        self.en_carrusel || self.cuerpo.riding_attraction.is_some()
    }

    /// `serializeRide(ride)`
    fn paseo_json(&self) -> Option<Value> {
        if self.en_carrusel {
            return Some(json!({ "type": "carousel", "cabinIndex": 1 }));
        }
        let r = self.cuerpo.riding_attraction.as_ref()?;
        let r3 = |v: f64| cuantizar(v, 3);
        Some(json!({
            "type": "ferris",
            "cabinIndex": r.cabin_index,
            "slot": r.slot,
            "phase": r.phase,
            "since": r3(r.since),
            "walk": r3(r.walk),
            "wx": r3(r.wx),
            "wy": r3(r.wy),
            "wz": r3(r.wz),
            "gy": r3(r.gy),
            "lx": r3(r.lx),
            "lz": r3(r.lz),
            "seated": r.seated,
        }))
    }

    /// Queda de pie en `(x, y, z)`, sin caída.
    fn poner_de_pie(&mut self, [x, y, z]: [f64; 3]) {
        let c = &mut self.cuerpo;
        (c.x, c.y, c.z) = (x, y, z);
        c.vy = 0.0;
        c.on_ground = true;
        self.pico_caida = y;
    }
}

impl Sala {
    /// `serializeAttractionState()`: `null` fuera del Malecón.
    pub(crate) fn atracciones_json(&self) -> Value {
        let Some(m) = &self.malecon else {
            return Value::Null;
        };
        let montados: Map<String, Value> = { self.jugadores.values() }
            .filter_map(|p| Some((p.id.clone(), p.paseo_json()?)))
            .collect();
        let mut v = json!({
            "elapsedSec": cuantizar(self.reloj, 3),
            "cabinDoorsOpen": m.puertas_rueda,
            "riders": montados,
        });
        if let Some(b) = self.mando_levadizo() {
            v["bascule"] = json!({
                "phase": b.fase.texto(),
                "since": cuantizar(b.since, 3),
                "from": cuantizar(b.from, 4),
            });
        }
        v
    }

    fn avisar_atracciones(&mut self) {
        let estado = self.atracciones_json();
        self.emitir("attraction_state", estado);
    }

    /// `syncAttractionClock()`
    pub(crate) fn sincronizar_reloj(&mut self) {
        let con_rueda = self.malecon.as_ref().is_some_and(|m| m.rueda.is_some());
        if con_rueda && js::abs(self.reloj - self.reloj_avisado) >= IDLE_SYNC_SEC {
            self.reloj_avisado = self.reloj;
            self.avisar_atracciones();
        }
    }

    /// `groundUnder(map, x, z, fromY)`
    fn piso_de_atraccion(&mut self, x: f64, z: f64, desde: f64) -> f64 {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let piso = mapa.suelo(x, z, Some(desde));
        if piso.is_finite() {
            piso
        } else {
            mapa.terreno(x, z)
        }
    }

    /// `handleInteractAttraction(socketId, { attraction, action, cabinIndex })`
    pub(crate) fn usar_atraccion(&mut self, id: &str, datos: &Value) {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        if self.fase != Fase::Jugando || self.malecon.is_none() || !self.jugadores[i].en_tierra() {
            return;
        }
        let accion = datos["action"].as_str().unwrap_or("");
        let cambio = match datos["attraction"].as_str() {
            Some("bascule") => self.mandar_levadizo(i, accion),
            Some("ferris") => {
                let cabina = datos["cabinIndex"].as_f64().unwrap_or(1.0);
                self.usar_rueda(i, accion, cabina)
            }
            Some("carousel") => self.usar_carrusel(i, accion),
            _ => false,
        };
        if cambio {
            self.avisar_atracciones();
        }
    }

    /// El puente levadizo, desde su caseta (dentro o junto a ella).
    fn mandar_levadizo(&mut self, i: usize, accion: &str) -> bool {
        let reloj = self.reloj;
        let Some(m) = &self.malecon else {
            return false;
        };
        let p = &self.jugadores[i];
        let (x, y, z) = (p.cuerpo.x, p.cuerpo.y, p.cuerpo.z);
        if p.va_montado() || !m.caseta.is_some_and(|c| c.alcanza(x, z)) {
            return false;
        }
        // Medio segundo entre órdenes: un rebote de la tecla no lo sube y lo baja en el mismo instante
        if reloj - m.ultima_orden < 0.5 {
            return false;
        }
        let orden = Orden::desde_texto(accion);
        let Some(mapa) = self.mapa_malecon() else {
            return false;
        };
        if y - mapa.terreno(x, z) > 4.5 {
            return false;
        }
        if !orden.is_some_and(|o| mapa.ordenar_levadizo(reloj, o)) {
            return false;
        }
        mapa.mover_reloj(reloj);
        self.malecon.as_mut().expect("malecón").ultima_orden = reloj;
        true
    }

    /// `freeFerrisSlot(players, cabinIndex)`
    fn puesto_libre(&self, cabina: usize) -> Option<f64> {
        let paseos = self.jugadores.values();
        let paseos = paseos.filter_map(|p| p.cuerpo.riding_attraction.as_ref());
        let de_esta: Vec<f64> = paseos
            .filter(|r| r.cabin_index == cabina as f64)
            .map(|r| r.slot)
            .collect();
        (0..ferris_ride::SEATS as usize)
            .map(|k| k as f64)
            .find(|k| !de_esta.contains(k))
    }

    /// La Luna del Río: la puerta de una cabina, subir y bajar.
    fn usar_rueda(&mut self, i: usize, accion: &str, cabina: f64) -> bool {
        let reloj = self.reloj;
        let Some(f) = self.malecon.as_ref().and_then(|m| m.rueda.clone()) else {
            return false;
        };
        let cabina = js::max(1.0, js::min(f.cabins.len() as f64, cabina)) as usize;
        let pose = pose_cabina(&f, cabina, reloj);
        let centro = (pose.x, pose.z);
        let p = &self.jugadores[i];
        let (x, y, z) = (p.cuerpo.x, p.cuerpo.y, p.cuerpo.z);
        let paseo = p.cuerpo.riding_attraction.clone();
        match accion {
            "toggle_door" => {
                let lejos =
                    js::hypot(&[pose.x - x, pose.z - z]) > 5.0 || js::abs(pose.floor_y - y) > 2.5;
                if lejos && paseo.map(|r| r.cabin_index) != Some(cabina as f64) {
                    return false;
                }
                let puertas = &mut self.malecon.as_mut().expect("malecón").puertas_rueda;
                puertas[cabina - 1] = !puertas[cabina - 1];
            }
            "enter" => {
                // Solo la cabina que está abajo, por el lado de la puerta y con puesto libre
                if p.va_montado()
                    || js::abs(pose.floor_y - y) > 1.6
                    || !abajo(&f, cabina, reloj)
                    || !puerta_al_alcance(&f, centro, x, z)
                {
                    return false;
                }
                let Some(puesto) = self.puesto_libre(cabina) else {
                    return false;
                };
                let (fx, fz) = de_cabina_a_mundo(&f, centro, 0.0, ferris_ride::HAND_Z);
                let piso = self.piso_de_atraccion(fx, fz, y + 0.5);
                let lejos = js::hypot(&[fx - x, fz - z]);
                let paseo = Paseo::entrar(cabina as f64, puesto, (x, y, z), piso, reloj, lejos);
                self.jugadores[i].cuerpo.riding_attraction = Some(paseo);
            }
            "exit" => {
                let Some(paseo) = paseo.filter(|r| r.phase == "in") else {
                    return false;
                };
                // Se baja al llegar abajo; en lo alto sigue en la cabina
                let cabina = paseo.cabin_index as usize;
                if !abajo(&f, cabina, reloj) {
                    return false;
                }
                let pose = pose_cabina(&f, cabina, reloj);
                let eje = (f.pivot_world[0], f.pivot_world[2]);
                let lado = if paseo.slot != 0.0 { 0.3 } else { -0.3 };
                let a_lo_largo = de_mundo_a_cabina(&f, eje, pose.x, pose.z).0 + lado;
                let borde = FERRIS_PLATFORM_HALF_X - 0.35;
                let lx = js::max(-borde, js::min(borde, a_lo_largo));
                let (tx, tz) = de_cabina_a_mundo(&f, eje, lx, ferris_ride::OUT_Z);
                let piso = self.piso_de_atraccion(tx, tz, pose.floor_y + 0.5);
                if let Some(r) = &mut self.jugadores[i].cuerpo.riding_attraction {
                    r.salir(reloj, (tx, piso, tz));
                }
            }
            _ => return false,
        }
        true
    }

    /// El Carrusel Veneciano, con la tecla: subir a su plataforma y bajarse al borde.
    fn usar_carrusel(&mut self, i: usize, accion: &str) -> bool {
        let Some(car) = self.malecon.as_ref().and_then(|m| m.carrusel.as_ref()) else {
            return false;
        };
        let [cx, _, cz] = car.center_world;
        let (radio, plataforma) = (car.radius, car.deck_y.unwrap_or(f64::NAN));
        let p = &mut self.jugadores[i];
        let (x, y, z) = (p.cuerpo.x, p.cuerpo.y, p.cuerpo.z);
        let lejos = js::hypot(&[cx - x, cz - z]);
        let angulo = js::atan2(z - cz, x - cx);
        match accion {
            "enter" if !p.va_montado() && lejos <= radio + 3.2 && js::abs(y - plataforma) < 2.2 => {
                p.en_carrusel = true;
                let r = js::min(radio - 0.85, js::max(1.6, lejos));
                p.poner_de_pie([
                    cx + js::cos(angulo) * r,
                    plataforma + 0.04,
                    cz + js::sin(angulo) * r,
                ]);
            }
            "exit" if p.en_carrusel => {
                p.en_carrusel = false;
                let x = cx + js::cos(angulo) * (radio + 1.2);
                let z = cz + js::sin(angulo) * (radio + 1.2);
                let piso = self.piso_de_atraccion(x, z, plataforma + 1.0);
                self.jugadores[i].poner_de_pie([x, piso, z]);
            }
            _ => return false,
        }
        true
    }

    /// `updatePlayerAttractionRide(p, dt)`: quien va en una cabina va donde ella; quien está sobre el carrusel gira con él.
    pub(crate) fn llevar_en_atraccion(&mut self, i: usize) {
        let reloj = self.reloj;
        let Some(m) = &self.malecon else {
            return;
        };
        let p = &mut self.jugadores[i];
        if let (Some(f), Some(mut paseo)) = (&m.rueda, p.cuerpo.riding_attraction.take()) {
            let antes = paseo.phase;
            let ([x, y, z], termino) = paseo.en_el_mundo(f, reloj);
            let c = &mut p.cuerpo;
            // Subiendo o bajando camina de verdad; dentro, la velocidad la pone el paso
            if antes != "in" {
                let dentro = paseo.phase == "in";
                c.vx = if dentro { 0.0 } else { (x - c.x) / TICK_DT };
                c.vz = if dentro { 0.0 } else { (z - c.z) / TICK_DT };
            }
            let cambio = paseo.phase != antes || termino;
            c.air_peak_y = y;
            if termino {
                c.vx = 0.0;
                c.vz = 0.0;
                c.is_crouching = false;
            } else {
                c.riding_attraction = Some(paseo);
            }
            p.poner_de_pie([x, y, z]);
            if cambio || js::abs(reloj - self.reloj_avisado) >= RIDE_SYNC_SEC {
                self.reloj_avisado = reloj;
                self.avisar_atracciones();
            }
            return;
        }
        let Some(car) = &m.carrusel else {
            return;
        };
        let [cx, _, cz] = car.center_world;
        let plataforma = car.deck_y.unwrap_or(f64::NAN);
        let c = &mut p.cuerpo;
        let (dx, dz) = (c.x - cx, c.z - cz);
        let encima = js::hypot(&[dx, dz]) <= car.radius && js::abs(c.y - plataforma) < 0.85;
        if encima || p.en_carrusel {
            // `stepCarouselRider(carousel, px, pz, dt)`
            let giro = car.angular_speed * TICK_DT;
            let (cos, sin) = (js::cos(giro), js::sin(giro));
            c.x = cx + dx * cos + dz * sin;
            c.z = cz - dx * sin + dz * cos;
            if p.en_carrusel {
                c.y = plataforma + 0.04;
                c.vy = 0.0;
                c.on_ground = true;
            }
        }
    }
}
