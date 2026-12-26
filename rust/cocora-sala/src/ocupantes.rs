//! La gente en los vehículos (`server/room/vehicles.js`): subirse, bajarse, cambiar de asiento y enderezar uno volcado.

use crate::combate::Dano;
use crate::jugador::Jugador;
use crate::sala::Sala;
use crate::vehiculos::Vehiculo;
use cocora_math::js;
use cocora_rules::rayos::V3;
use cocora_sim::asientos::{asiento_dispara, salida_libre};
use cocora_sim::carroceria::{asiento_de, posicion_asiento};
use cocora_sim::config_datos::{player_state, SEATED_FEET_BELOW_SEAT};
use cocora_sim::mapa::MapaFisico;
use indexmap::IndexMap;
use serde_json::json;

/// `VEHICLE_ENTER_RANGE` y `VEHICLE_FLIP_RANGE`: a cuántos metros de la carrocería se sube o se endereza.
const ALCANCE_SUBIR: f64 = 2.5;
const ALCANCE_ENDEREZAR: f64 = 3.0;
/// `VEHICLE_FLIP_HOLD_SEC` y `FLIP_MSG_SEC`: cuánto se empuja para enderezarlo, y cada cuánto avisa el cliente.
const VEHICLE_FLIP_HOLD_SEC: f64 = 1.5;
const FLIP_MSG_SEC: f64 = 0.25;
/// `SAFE_EXIT_SPEED` y `EXIT_DAMAGE_PER_MS`: desde qué velocidad (m/s) duele saltar en marcha, y cuánto por m/s.
const SAFE_EXIT_SPEED: f64 = 8.0;
const EXIT_DAMAGE_PER_MS: f64 = 6.0;
/// `CABIN_EXPOSED_MS`: cuánto queda expuesto quien dispara por la ventana de una cabina.
const CABIN_EXPOSED_MS: f64 = 1500.0;
/// `BAIL_OUT_HEIGHT`: desde qué altura (m) se sale del helicóptero en caída libre.
const BAIL_OUT_HEIGHT: f64 = 6.0;

impl Jugador {
    /// Lo de `Sala::va_protegido`, para quien ya tiene prestada otra parte de la sala.
    pub(crate) fn protegido_en(&self, carros: &IndexMap<String, Vehiculo>, ahora: f64) -> bool {
        let c = &self.cuerpo;
        let carro =
            { c.vehicle_id.as_ref().filter(|_| self.sentado()) }.and_then(|v| carros.get(v));
        carro
            .and_then(|v| asiento_de(v.tipo, c.seat))
            .is_some_and(|s| {
                s.cabin && !(s.can_shoot && ahora - self.reloj.last_shot_at < CABIN_EXPOSED_MS)
            })
    }

    /// Va en un vehículo.
    pub(crate) fn sentado(&self) -> bool {
        self.cuerpo.state == player_state::VEHICLE
    }
}

impl Vehiculo {
    /// `occupants[0]`: quién va al volante.
    pub(crate) fn conductor(&self) -> Option<&str> {
        self.ocupantes.first()?.as_deref()
    }
}

impl Sala {
    /// `vehicleOf(p)`: su lugar en la lista.
    pub(crate) fn vehiculo_de(&self, i: usize) -> Option<usize> {
        let id = self.jugadores[i].cuerpo.vehicle_id.as_ref()?;
        self.vehiculos.get_index_of(id)
    }

    /// `isShieldedOccupant(p)`: va en una cabina y no acaba de disparar por la ventana; solo le hacen daño al vehículo.
    pub(crate) fn va_protegido(&self, p: &Jugador) -> bool {
        p.protegido_en(&self.vehiculos, self.ahora)
    }

    /// Si desde su asiento puede disparar hacia `d`: solo los pasajeros, hacia fuera por su ventana.
    pub(crate) fn puede_disparar_sentado(&self, i: usize, d: V3) -> bool {
        let largo = js::hypot(&d);
        let largo = if largo == 0.0 { 1.0 } else { largo };
        let carro = self.vehiculo_de(i).map(|v| &self.vehiculos[v]);
        carro.filter(|v| v.sirve()).is_some_and(|v| {
            let yaw = js::atan2(d[0], d[2]);
            let pitch = js::asin(js::max(-1.0, js::min(1.0, d[1] / largo)));
            let asiento = self.jugadores[i].cuerpo.seat;
            asiento_dispara(v.tipo, asiento, v.cuerpo.heading, yaw, pitch)
        })
    }

    /// `handleVehicleEnter(socketId, vehicleId)`: al volante si está libre; si no, al primer asiento sin nadie.
    /// Devuelve si se subió.
    pub(crate) fn subir(&mut self, id: &str, cual: &str) -> bool {
        let quien = self.jugadores.get_index_of(id);
        let (Some(i), Some(v)) = (quien, self.vehiculos.get_index_of(cual)) else {
            return false;
        };
        let (p, carro) = (&self.jugadores[i], &self.vehiculos[v]);
        let c = &p.cuerpo;
        if !p.vivo || !p.en_tierra() || c.is_swimming || !carro.sirve() || carro.cuerpo.flipped {
            return false;
        }
        let lejos = carro.lejos_de(c.x, c.z) > ALCANCE_SUBIR;
        if lejos || js::abs(c.y - carro.cuerpo.y) > 2.5 {
            return false;
        }
        let libre = carro.ocupantes.iter().position(Option::is_none);
        if let Some(asiento) = libre {
            self.sentar(i, v, asiento);
        }
        libre.is_some()
    }

    /// `seatPlayer(p, veh, seat)`: con las manos libres, así que deja lo que estuviera haciendo.
    pub(crate) fn sentar(&mut self, i: usize, v: usize, asiento: usize) {
        let id = self.jugadores[i].id.clone();
        self.vehiculos[v].ocupantes[asiento] = Some(id);
        let p = &mut self.jugadores[i];
        let c = &mut p.cuerpo;
        c.state = player_state::VEHICLE;
        c.vehicle_id = self.vehiculos.get_index(v).map(|(id, _)| id.clone());
        c.seat = asiento as f64;
        c.is_sliding = false;
        c.is_crouching = false;
        c.is_prone = false;
        c.is_swimming = false;
        p.dejar_recarga();
        self.cancelar_cura(i);
        self.jugadores[i].cortar_gesto();
        self.poner_en_asiento(i, v, asiento);
    }

    /// `placeInSeat(p, veh, seat)`: los pies bajo la cadera, y la velocidad del vehículo.
    pub(crate) fn poner_en_asiento(&mut self, i: usize, v: usize, asiento: usize) {
        let carro = &self.vehiculos[v];
        let (x, y, z) = posicion_asiento(&carro.cuerpo, carro.tipo, asiento as f64);
        let c = &mut self.jugadores[i].cuerpo;
        (c.x, c.y, c.z) = (x, y - SEATED_FEET_BELOW_SEAT, z);
        (c.vx, c.vy, c.vz) = (carro.cuerpo.vx, carro.cuerpo.vy, carro.cuerpo.vz);
    }

    /// `handleVehicleExit(socketId)`
    pub(crate) fn bajarse(&mut self, id: &str) {
        let quien = self.jugadores.get_index_of(id);
        if let Some(i) = quien.filter(|&i| self.jugadores[i].sentado()) {
            self.bajar(i, false);
        }
    }

    /// `exitVehicle(p, { forced })`: por el lado libre o por arriba. `forzado`, al morir o desconectarse: sin daño.
    pub(crate) fn bajar(&mut self, i: usize, forzado: bool) {
        let v = self.vehiculo_de(i);
        let p = &mut self.jugadores[i];
        let c = &mut p.cuerpo;
        let asiento = std::mem::replace(&mut c.seat, -1.0);
        c.state = player_state::GROUND;
        c.vehicle_id = None;
        let Some(v) = v else {
            return;
        };
        let carro = &mut self.vehiculos[v];
        let suyo = carro.ocupantes.get_mut(asiento as usize);
        if let Some(puesto) = suyo.filter(|o| o.as_ref() == Some(&p.id)) {
            *puesto = None;
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let (en, _) = salida_libre(mapa, &carro.cuerpo, carro.tipo, asiento);
        [c.x, c.y, c.z] = en;
        let veloz = js::hypot(&[carro.cuerpo.vx, carro.cuerpo.vz]);
        c.vx = carro.cuerpo.vx * 0.5;
        c.vz = carro.cuerpo.vz * 0.5;
        c.vy = 0.0;
        c.on_ground = false;
        // De un helicóptero en el aire se sale en caída libre, y se puede abrir el paracaídas
        let alto = c.y - mapa.suelo(c.x, c.z, Some(c.y + 0.5));
        if carro.tipo.flight.is_some() && alto > BAIL_OUT_HEIGHT && p.vivo {
            c.state = player_state::SKYDIVING;
            c.current_ground_clearance = alto;
            c.jump_start_altitude = alto;
            c.vy = carro.cuerpo.vy;
            return;
        }
        if !forzado && veloz > SAFE_EXIT_SPEED && p.vivo {
            let golpe = js::round((veloz - SAFE_EXIT_SPEED) * EXIT_DAMAGE_PER_MS);
            self.danar(i, golpe, Dano::de("fall"));
        }
    }

    /// `handleVehicleSeat(socketId)`: al siguiente asiento libre, dando la vuelta.
    pub(crate) fn cambiar_asiento(&mut self, id: &str) {
        let quien = self.jugadores.get_index_of(id);
        let Some(i) = quien.filter(|&i| self.jugadores[i].vivo) else {
            return;
        };
        let Some(v) = self.vehiculo_de(i) else {
            return;
        };
        let puestos = &mut self.vehiculos[v].ocupantes;
        let (n, de) = (puestos.len(), self.jugadores[i].cuerpo.seat as usize);
        let libre = (1..n).map(|k| (de + k) % n);
        if let Some(a) = { libre }.find(|&s| puestos[s].is_none()) {
            puestos.swap(de, a);
            self.jugadores[i].cuerpo.seat = a as f64;
            self.poner_en_asiento(i, v, a);
        }
    }

    /// `handleVehicleFlip(socketId, vehicleId, now)`: empuja uno volcado; con 1,5 s seguidos de la misma persona, queda
    /// derecho.
    pub(crate) fn enderezar(&mut self, id: &str, cual: &str) {
        let ahora = self.ahora;
        let (Some(p), Some(v)) = (self.jugadores.get(id), self.vehiculos.get_mut(cual)) else {
            return;
        };
        if !p.vivo || !v.cuerpo.flipped || !v.sirve() || !p.en_tierra() {
            return;
        }
        let era = v.empuja.as_ref().filter(|(quien, _)| quien == id);
        if v.lejos_de(p.cuerpo.x, p.cuerpo.z) > ALCANCE_ENDEREZAR {
            // Si era quien lo estaba enderezando, vuelve a empezar
            if era.is_some() {
                v.cuerpo.flip_t = 0.0;
            }
            return;
        }
        if !era.is_some_and(|(_, antes)| ahora - antes <= FLIP_MSG_SEC * 2.5 * 1000.0) {
            v.cuerpo.flip_t = 0.0;
        }
        v.empuja = Some((id.to_string(), ahora));
        v.cuerpo.flip_t += FLIP_MSG_SEC;
        let listo = v.cuerpo.flip_t + 1e-6 >= VEHICLE_FLIP_HOLD_SEC;
        if listo {
            let c = &mut v.cuerpo;
            let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
            c.flipped = false;
            c.flip_t = 0.0;
            (c.roll, c.pitch) = (0.0, 0.0);
            (c.vx, c.vz, c.vy, c.speed) = (0.0, 0.0, 0.0, 0.0);
            c.y = mapa.suelo(c.x, c.z, Some(c.y + 2.0));
        }
        let datos = json!({ "vehicleId": cual, "playerId": id, "done": listo });
        self.emitir("vehicle_flip_push", datos);
    }
}
