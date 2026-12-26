//! Los bots y los vehículos (`server/room/botTactics.js`): cuándo buscan uno, cómo se suben, conducen hacia su destino,
//! atropellan los difíciles, frenan ante el agua del Gran Malecón y se bajan.

use crate::bots::{normalizar_angulo, rodear_sin_memoria, Visto, CHASE_SKIP_MS};
use crate::bots_agua::mojado;
use crate::sala::{Sala, TICK_DT};
use cocora_math::js;
use cocora_rules::equipos::son_aliados;
use cocora_sim::config_datos::{move_mode, player_input_buttons as botones, player_state, SIM_DT};
use cocora_sim::estado::Entrada;
use cocora_sim::vehiculo::{paso_vehiculo, EventosVehiculo};

/// `BOT_VEHICLE_TRIP_M` y `BOT_VEHICLE_SEEK_M`: el viaje más corto que vale la pena, y hasta dónde va por un vehículo.
const BOT_VEHICLE_TRIP_M: f64 = 75.0;
const BOT_VEHICLE_SEEK_M: f64 = 32.0;
const BOT_VEHICLE_CHECK_MS: f64 = 2500.0;
const BOT_VEHICLE_SEEK_MS: f64 = 12_000.0;
const BOT_VEHICLE_ARRIVE_M: f64 = 28.0;
/// `BOT_VEHICLE_ENEMY_M`: con alguien a pie a menos de esto (m), se baja a pelear o lo atropella.
const BOT_VEHICLE_ENEMY_M: f64 = 45.0;
const BOT_VEHICLE_ENTER_M: f64 = 2.4;
/// `BOT_VEHICLE_EXIT_SPEED`: por debajo de esta velocidad (m/s) se baja.
const BOT_VEHICLE_EXIT_SPEED: f64 = 3.0;
/// `BOT_VEHICLE_IDLE_SEC` y `BOT_VEHICLE_IDLE_M`: si en ese tiempo no sale de ese radio, se baja.
const BOT_VEHICLE_IDLE_SEC: f64 = 6.0;
const BOT_VEHICLE_IDLE_M: f64 = 8.0;
/// `BOT_VEHICLE_WATER_*`: hasta dónde mira el agua de adelante (m, y segundos a su velocidad) y cada cuánto.
const BOT_VEHICLE_WATER_LOOK_M: f64 = 8.0;
const BOT_VEHICLE_WATER_LOOK_SEC: f64 = 1.3;
const BOT_VEHICLE_WATER_STEP_M: f64 = 3.0;
/// `BOT_VEHICLE_SIDE_*`: a los lados, con qué desvío (rad), qué parte de esa distancia y desde qué velocidad.
const BOT_VEHICLE_SIDE_RAD: f64 = 0.3;
const BOT_VEHICLE_SIDE_LOOK: f64 = 0.6;
const BOT_VEHICLE_SIDE_SPEED: f64 = 8.0;
/// `cooldownMs` de `botLeaveVehicle`: cuánto espera para buscar otro.
const DESCANSO_MS: f64 = 20_000.0;

/// `ai.vehicleTrip`: adónde va en un vehículo.
#[derive(Clone, Debug, Default)]
pub struct Viaje {
    pub id: String,
    /// `goal` y `until`: el destino, y hasta cuándo camina hacia el vehículo.
    pub meta: [f64; 2],
    pub hasta: f64,
    /// `drivingSince`: `None` mientras va a pie por él.
    pub conduce_desde: Option<f64>,
    /// `stuckT` y `stucks`
    pub atasco: f64,
    pub atascos: f64,
    /// `reverseUntil` y `reverseSteer`
    pub reversa_hasta: f64,
    pub reversa_gira: f64,
    /// `ramId` y `ramUntil`
    pub atropella: Option<String>,
    pub atropella_hasta: f64,
    /// `stopping`
    pub frena: bool,
    /// `idleX`, `idleZ` e `idleSec`
    pub quieto: Option<([f64; 2], f64)>,
}

/// Lo que hace con el timón en este tick (`steer`, `throttle` y `buttons`).
#[derive(Default)]
struct Mando {
    gira: f64,
    acelera: f64,
    botones: u32,
}

impl Sala {
    /// `findFreeVehicle(x, y, z, maxDist)`: el de tierra más cercano, entero, de pie y sin conductor.
    fn vehiculo_libre(&self, [x, y, z]: [f64; 3], alcance: f64) -> Option<&str> {
        let mut mejor = None;
        let mut menos = alcance;
        for (id, v) in &self.vehiculos {
            let c = &v.cuerpo;
            let sirve = v.tipo.flight.is_none() && v.sirve() && !c.flipped && c.engine;
            if !sirve || v.conductor().is_some() || js::abs(c.y - y) > 3.0 {
                continue;
            }
            let d = js::hypot(&[c.x - x, c.z - z]);
            if d < menos {
                menos = d;
                mejor = Some(id.as_str());
            }
        }
        mejor
    }

    /// `botPlanVehicleTrip(bot, now, outsideSafe)`: a la zona, si queda lejos, o a veces a un pueblo lejano.
    pub(crate) fn planear_viaje(&mut self, i: usize, fuera: bool) {
        let (ahora, t) = (self.ahora, self.tormenta);
        let p = &mut self.jugadores[i];
        let ia = p.ia.as_deref_mut().expect("un bot sin memoria");
        if ahora < ia.vehiculo_en {
            return;
        }
        ia.vehiculo_en = ahora + BOT_VEHICLE_CHECK_MS * (0.7 + self.azar.pedir() * 0.6);
        let c = &p.cuerpo;
        if p.hp < 40.0 || p.cura_hasta > ahora || !c.on_ground || c.is_swimming {
            return;
        }
        if ia.visto.is_some_and(|v| ahora - v.en < 6000.0) {
            return;
        }
        let a_metros = |[x, z]: [f64; 2]| js::hypot(&[x - c.x, z - c.z]);
        let meta = if fuera || a_metros(t.centro) > t.radio * 0.55 + 45.0 {
            t.centro
        } else {
            let sorteo = self.azar.pedir();
            let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
            if sorteo >= 0.25 {
                return;
            }
            let lejanos: Vec<[f64; 2]> = { mapa.lugares().into_iter() }
                .filter(|&l| {
                    js::hypot(&[l[0] - t.centro[0], l[1] - t.centro[1]]) < t.radio * 0.8
                        && a_metros(l) > BOT_VEHICLE_TRIP_M
                })
                .collect();
            if lejanos.is_empty() {
                return;
            }
            lejanos[js::floor(self.azar.pedir() * lejanos.len() as f64) as usize]
        };
        if a_metros(meta) < BOT_VEHICLE_TRIP_M {
            return;
        }
        let pies = self.jugadores[i].pies();
        let Some(id) = self.vehiculo_libre(pies, BOT_VEHICLE_SEEK_M) else {
            return;
        };
        let viaje = Viaje {
            id: id.to_string(),
            meta,
            hasta: ahora + BOT_VEHICLE_SEEK_MS,
            ..Viaje::default()
        };
        self.jugadores[i].ia_mut().viaje = Some(viaje);
    }

    /// `botSeekVehicle(bot, now, null)`: el punto al que camina para subirse; `None` si ya no va o si se acaba de subir.
    pub(crate) fn ir_por_el_vehiculo(&mut self, i: usize) -> Option<[f64; 2]> {
        let ahora = self.ahora;
        let viaje = self.jugadores[i].ia().viaje.as_ref()?;
        if viaje.conduce_desde.is_some() {
            return None;
        }
        let libre = self.vehiculos.get(&viaje.id).filter(|v| {
            v.sirve() && !v.cuerpo.flipped && v.conductor().is_none() && ahora <= viaje.hasta
        });
        let Some(carro) = libre else {
            self.jugadores[i].ia_mut().viaje = None;
            return None;
        };
        let (carro, en) = (viaje.id.clone(), [carro.cuerpo.x, carro.cuerpo.z]);
        let c = &self.jugadores[i].cuerpo;
        let cerca = js::hypot(&[en[0] - c.x, en[1] - c.z]) < BOT_VEHICLE_ENTER_M + 0.6;
        let id = self.jugadores[i].id.clone();
        if cerca && self.subir(&id, &carro) {
            // El volante estaba libre: siempre le toca conducir
            if let Some(v) = &mut self.jugadores[i].ia_mut().viaje {
                v.conduce_desde = Some(ahora);
            }
            return None;
        }
        if self.desiste_de(i, &carro, en) {
            let ia = self.jugadores[i].ia_mut();
            ia.viaje = None;
            ia.vehiculo_en = ahora + CHASE_SKIP_MS;
            return None;
        }
        Some(en)
    }

    /// `botLeaveVehicle(bot, now)`
    fn dejar_el_vehiculo(&mut self, i: usize) {
        let ahora = self.ahora;
        self.bajar(i, false);
        let p = &mut self.jugadores[i];
        p.cuerpo.move_mode = move_mode::IDLE;
        let ia = p.ia_mut();
        ia.viaje = None;
        ia.vehiculo_en = ahora + DESCANSO_MS;
        ia.ruta_en = 0.0;
    }

    /// `updateBotDriving(bot, dt, now, allParticipants)`
    pub(crate) fn conducir(&mut self, i: usize) {
        let ahora = self.ahora;
        let Some(v) = self.vehiculo_de(i) else {
            let p = &mut self.jugadores[i];
            p.cuerpo.state = player_state::GROUND;
            p.ia_mut().viaje = None;
            return;
        };
        let carro = &self.vehiculos[v];
        let c = &carro.cuerpo;
        let (aqui, rapidez) = ([c.x, c.z], js::hypot(&[c.vx, c.vz]));
        let averiado = c.flipped || !c.engine || !carro.sirve();
        let centro = self.tormenta.centro;
        let radio = self.tormenta.radio;
        let p = &mut self.jugadores[i];
        let (cual, puesto) = (
            p.cuerpo.vehicle_id.clone().unwrap_or_default(),
            p.cuerpo.seat,
        );
        let ia = p.ia_mut();
        let viaje = ia.viaje.get_or_insert_with(|| Viaje {
            id: cual,
            meta: centro,
            conduce_desde: Some(ahora),
            ..Viaje::default()
        });
        if puesto != 0.0 {
            // De pasajero no conduce: se baja cuando el vehículo va despacio
            if rapidez < BOT_VEHICLE_EXIT_SPEED {
                self.dejar_el_vehiculo(i);
            }
            return;
        }
        viaje.frena |= averiado;
        match &mut viaje.quieto {
            Some((en, lleva))
                if js::hypot(&[aqui[0] - en[0], aqui[1] - en[1]]) <= BOT_VEHICLE_IDLE_M =>
            {
                *lleva += TICK_DT;
                viaje.frena |= *lleva > BOT_VEHICLE_IDLE_SEC;
            }
            quieto => *quieto = Some((aqui, 0.0)),
        }
        // La tormenta manda: si el destino quedó fuera, al centro
        let meta = viaje.meta;
        if js::hypot(&[meta[0] - centro[0], meta[1] - centro[1]]) > radio * 0.85 {
            viaje.meta = centro;
        }
        if !viaje.frena && ahora >= ia.mira_vehiculo_en {
            ia.mira_vehiculo_en = ahora + 250.0;
            self.mirar_desde_el_volante(i, rapidez);
        }

        let presa = self.presa(i);
        let viaje = self.viaje_mut(i);
        let meta = presa.unwrap_or(viaje.meta);
        let lejos = js::hypot(&[meta[0] - aqui[0], meta[1] - aqui[1]]);
        if presa.is_none() && lejos < BOT_VEHICLE_ARRIVE_M {
            viaje.frena = true;
        }
        let mando = if viaje.frena {
            if rapidez < BOT_VEHICLE_EXIT_SPEED {
                self.dejar_el_vehiculo(i);
                return;
            }
            Mando {
                botones: botones::JUMP, // freno de mano
                ..Mando::default()
            }
        } else if ahora < viaje.reversa_hasta {
            Mando {
                gira: viaje.reversa_gira,
                acelera: -1.0,
                botones: 0,
            }
        } else {
            self.manejar_hacia(i, v, meta, presa.is_some())
        };
        self.dar_pasos_al_vehiculo(v, &mando);
        let rumbo = self.vehiculos[v].cuerpo.heading;
        let c = &mut self.jugadores[i].cuerpo;
        c.yaw = rumbo;
        c.move_mode = move_mode::IDLE;
        c.is_sliding = false;
        c.is_crouching = false;
    }

    fn viaje_mut(&mut self, i: usize) -> &mut Viaje {
        let viaje = self.jugadores[i].ia_mut().viaje.as_mut();
        viaje.expect("conduce sin viaje")
    }

    /// Cuatro veces por segundo: con alguien a pie cerca, frena para pelear o, si va rápido, a veces lo atropella.
    fn mirar_desde_el_volante(&mut self, i: usize, rapidez: f64) {
        let ahora = self.ahora;
        let bot = &self.jugadores[i];
        let mut cerca: Option<(usize, f64)> = None;
        for (k, o) in self.jugadores.values().enumerate() {
            if k == i || !o.en_tierra() || o.mirando || son_aliados(bot.ficha(), o.ficha()) {
                continue;
            }
            let d = js::hypot(&[o.cuerpo.x - bot.cuerpo.x, o.cuerpo.z - bot.cuerpo.z]);
            if d < cerca.map_or(BOT_VEHICLE_ENEMY_M, |(_, d)| d)
                && self.lo_ve(i, k, BOT_VEHICLE_ENEMY_M)
            {
                cerca = Some((k, d));
            }
        }
        let Some((k, d)) = cerca else {
            return;
        };
        let (id, pos) = (self.jugadores[k].id.clone(), self.jugadores[k].pies());
        self.jugadores[i].ia_mut().visto = Some(Visto { pos, en: ahora });
        if self.viaje_mut(i).atropella.as_ref() == Some(&id) {
            return;
        }
        let se_anima = match self.nivel_bots.id {
            "hard" => 0.6,
            "normal" => 0.3,
            _ => 0.0,
        };
        let atropella = rapidez > 6.0 && d > 10.0 && self.azar.pedir() < se_anima;
        let viaje = self.viaje_mut(i);
        if atropella {
            viaje.atropella = Some(id);
            viaje.atropella_hasta = ahora + 4500.0;
        } else if viaje.atropella.is_none() {
            viaje.frena = true;
        }
    }

    /// Dónde está el que quiere atropellar. Si se le pasó el tiempo o ya murió, frena para terminar el trabajo a pie.
    fn presa(&mut self, i: usize) -> Option<[f64; 2]> {
        let ahora = self.ahora;
        let viaje = self.jugadores[i].ia().viaje.as_ref()?;
        let quien = viaje.atropella.as_ref()?;
        let presa = { self.jugadores.get(quien) }
            .filter(|p| ahora < viaje.atropella_hasta && p.vivo)
            .map(|p| [p.cuerpo.x, p.cuerpo.z]);
        if presa.is_none() {
            let viaje = self.viaje_mut(i);
            viaje.atropella = None;
            viaje.frena = true;
        }
        presa
    }

    /// Acelera hacia la meta rodeando lo que tenga delante; si acelera y no avanza, prepara la marcha atrás.
    fn manejar_hacia(&mut self, i: usize, v: usize, meta: [f64; 2], persigue: bool) -> Mando {
        let ahora = self.ahora;
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let c = &self.vehiculos[v].cuerpo;
        let rapidez = js::hypot(&[c.vx, c.vz]);
        let (dx, dz) = (meta[0] - c.x, meta[1] - c.z);
        let lejos = js::hypot(&[dx, dz]);
        let mira = js::min(9.0, 3.0 + rapidez * 0.5);
        let (yaw, _) = rodear_sin_memoria(mapa, [c.x, c.y, c.z], js::atan2(dx, dz), mira, 1.1);
        let desvio = normalizar_angulo(yaw - c.heading);
        // El timón positivo gira a la derecha, que baja el rumbo
        let gira = js::max(-1.0, js::min(1.0, -desvio * 2.2));
        let mut acelera = if js::abs(desvio) > 1.4 { 0.35 } else { 1.0 };
        if !persigue && lejos < 60.0 {
            acelera = js::min(acelera, 0.55);
        }
        let viaje = self.viaje_mut(i);
        if acelera > 0.3 && rapidez < 1.2 {
            viaje.atasco += TICK_DT;
        } else {
            viaje.atasco = js::max(0.0, viaje.atasco - TICK_DT);
        }
        if viaje.atasco > 1.6 {
            viaje.atasco = 0.0;
            viaje.atascos += 1.0;
            viaje.reversa_hasta = ahora + 1200.0;
            viaje.reversa_gira = if gira > 0.0 { -1.0 } else { 1.0 };
            viaje.frena |= viaje.atascos >= 4.0;
        }
        let recta = js::abs(desvio) < 0.2 && lejos > 80.0;
        let mut botones = if recta { botones::SPRINT } else { 0 }; // turbo, si lo tiene
        if self.agua_enfrente(v, rapidez, 0.0, 1.0) {
            // Frena y, ya despacio, retrocede para girar
            (acelera, botones) = (-1.0, 0);
            if rapidez < BOT_VEHICLE_EXIT_SPEED {
                let viaje = self.viaje_mut(i);
                viaje.reversa_hasta = ahora + 1200.0;
                viaje.reversa_gira = if gira > 0.0 { -1.0 } else { 1.0 };
            }
        } else if rapidez > BOT_VEHICLE_SIDE_SPEED
            && [BOT_VEHICLE_SIDE_RAD, -BOT_VEHICLE_SIDE_RAD]
                .into_iter()
                .any(|lado| self.agua_enfrente(v, rapidez, lado, BOT_VEHICLE_SIDE_LOOK))
        {
            (acelera, botones) = (0.0, 0); // un roce lo desviaría hacia ella
        }
        Mando {
            gira,
            acelera,
            botones,
        }
    }

    /// `botVehicleWaterAhead(veh, speed, turn, lookScale)`: ¿el río o un caño del Malecón, a la distancia de frenado?
    fn agua_enfrente(&mut self, v: usize, rapidez: f64, desvio: f64, parte: f64) -> bool {
        let c = &self.vehiculos[v].cuerpo;
        let ([x, z], rumbo) = ([c.x, c.z], c.heading + desvio);
        let Some(m) = self.mapa_malecon() else {
            return false;
        };
        let mira = (BOT_VEHICLE_WATER_LOOK_M + rapidez * BOT_VEHICLE_WATER_LOOK_SEC) * parte;
        let (dx, dz) = (js::sin(rumbo), js::cos(rumbo));
        let mut d = BOT_VEHICLE_WATER_STEP_M;
        while d <= mira {
            if mojado(m, x + dx * d, z + dz * d) {
                return true;
            }
            d += BOT_VEHICLE_WATER_STEP_M;
        }
        false
    }

    /// Los pasos de este tick con la entrada del bot, como los de una persona al volante.
    fn dar_pasos_al_vehiculo(&mut self, v: usize, mando: &Mando) {
        let entrada = Entrada {
            buttons: f64::from(mando.botones),
            move_x: Some(mando.gira),
            move_z: Some(mando.acelera),
            yaw: None,
            pitch: None,
            equipped: None,
        };
        let pasos = js::max(1.0, js::round(TICK_DT / SIM_DT));
        for _ in 0..pasos as usize {
            let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
            let mut ev = EventosVehiculo::default();
            let c = &mut self.vehiculos[v].cuerpo;
            paso_vehiculo(c, Some(&entrada), TICK_DT / pasos, mapa, &mut ev);
            self.tras_el_paso(v, &ev);
        }
        let carro = &self.vehiculos[v];
        if carro.por_explotar && carro.cuerpo.on_ground {
            self.explotar_vehiculo(v);
        }
    }
}
