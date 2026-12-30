//! Lo que hace cada persona (`server/room/playerActions.js` y `pings.js`): los pasos de movimiento que manda su cliente,
//! el empujón entre cuerpos, bailar, cambiar de arma, recargar, curarse, marcar y abandonar.

use crate::combate::Dano;
use crate::jugador::{armas_json, GestoPendiente, Jugador};
use crate::practica::{RESERVA_DE_PRACTICA, RESERVA_PROPIA_DE_PRACTICA};
use crate::resurgimiento::a_centimetros;
use crate::sala::{Fase, Sala, TICK_DT};
use crate::tirones::Estampa;
use cocora_map::huella::Valor;
use cocora_math::js;
use cocora_rules::arma::{arma, dano_por_caida, duracion_curacion, tipo_botin};
use cocora_rules::datos::fall_damage_config::SAFE_FALL_HEIGHT;
use cocora_rules::equipos::son_aliados;
use cocora_rules::recarga::{planear_recarga, TipoRecarga};
use cocora_sim::colision::{deslizar, velocidad_descenso};
use cocora_sim::config_datos::{
    move_mode, parachute_config, player_input_buttons as botones, player_state, swim_config,
    PLAYER_HEIGHT, PLAYER_RADIUS, SIM_DT,
};
use cocora_sim::estado::{Entrada, Eventos, Opciones};
use cocora_sim::jugador::paso_jugador;
use cocora_sim::mapa::MapaFisico;
use serde_json::{json, Value};
use std::collections::VecDeque;

/// Pasos de 1/60 s en un tick.
const STEPS_PER_TICK: f64 = 3.0;
const STEP_CREDIT_MAX: f64 = STEPS_PER_TICK * 3.0;
/// Lo que `tirones` anota de un jugador.
fn estampa(p: &Jugador) -> Estampa<'_> {
    Estampa {
        id: &p.id,
        nombre: &p.nombre,
        x: p.cuerpo.x,
        z: p.cuerpo.z,
        vx: p.cuerpo.vx,
        vz: p.cuerpo.vz,
    }
}

const INPUT_QUEUE_CATCHUP: usize = 9;
const INPUT_QUEUE_MAX: usize = 60;
const STEP_BANK_MAX: f64 = INPUT_QUEUE_MAX as f64 - STEP_CREDIT_MAX;
const BURST_EXTRA_PER_TICK: f64 = 3.0;
/// Ticks sin entradas (2 s) para darle pasos neutros a quien quedó en el aire.
const SILENT_TICKS: f64 = 40.0;
const RESYNC_TICKS: f64 = 10.0;
const RESYNC_QUEUE: usize = 6;

/// `EMOTES`: id, si se repite y cuánto dura (s).
const GESTOS: [(&str, bool, f64); 5] = [
    ("salsa", true, 7.9),
    ("vallenato", true, 7.9),
    ("caballito", true, 10.1),
    ("porro", false, 11.2),
    ("raya", false, 5.9),
];
const EMOTE_CANCEL_SPEED: f64 = 1.2;
const EMOTE_PENDING_MAX_MS: f64 = 1500.0;
const EMOTE_START_GRACE_MS: f64 = 200.0;
const LOBBY_LOOP_EMOTE_CYCLES: f64 = 2.0;
/// `PING_MAX_DIST`
const PING_MAX_DIST: f64 = 600.0;

/// `AWAY_STEP`: un paso con las manos quietas.
fn paso_quieto() -> Entrada {
    Entrada {
        buttons: 0.0,
        move_x: Some(0.0),
        move_z: Some(0.0),
        yaw: None,
        pitch: None,
        equipped: None,
    }
}

impl Jugador {
    /// `tickCredit(p)`: los pasos a que tiene derecho este tick; lo que pasa del tope va al banco.
    fn credito_del_tick(&mut self) -> f64 {
        let c = self.pasos.credito + STEPS_PER_TICK;
        if c <= STEP_CREDIT_MAX {
            return c;
        }
        self.pasos.banco = js::min(STEP_BANK_MAX, self.pasos.banco + c - STEP_CREDIT_MAX);
        STEP_CREDIT_MAX
    }

    /// `isUnattended(p)`: perdió la red o lleva un rato callado.
    pub(crate) fn desatendido(&self) -> bool {
        self.ausente || self.pasos.callado.is_some_and(|n| n >= SILENT_TICKS)
    }

    /// `needsNeutralSteps(p)`: quedó en el aire o al volante.
    fn pide_pasos_neutros(&self) -> bool {
        let c = &self.cuerpo;
        match c.state {
            player_state::VEHICLE => c.seat == 0.0,
            player_state::SKYDIVING | player_state::PARACHUTING => true,
            player_state::GROUND => {
                let se_mueve = c.move_mode == move_mode::FALL || js::hypot(&[c.vx, c.vz]) > 0.1;
                !c.on_ground || (self.pasos.resincronia > 0.0 && se_mueve)
            }
            _ => false,
        }
    }

    /// `stopEmote(p)`
    pub(crate) fn cortar_gesto(&mut self) {
        self.gesto = Default::default();
    }

    /// `emoteBlockerOf(p)`: hay algo que impide bailar.
    fn no_puede_bailar(&self, ahora: f64) -> bool {
        let c = &self.cuerpo;
        !self.en_tierra()
            || c.is_swimming
            || c.is_sliding
            || c.is_crouching
            || c.is_prone
            || self.cura_hasta > ahora
            || self.recarga_hasta > ahora
            || self.reviviendo.is_some()
            || c.move_mode == move_mode::DEPLOYED
            || self.dron.is_some()
    }

    fn se_mueve_para_bailar(&self) -> bool {
        js::hypot(&[self.cuerpo.vx, self.cuerpo.vz]) > EMOTE_CANCEL_SPEED
    }

    /// `emotesAsLobby(p)`: baila en la vitrina de la sala, no en la partida.
    fn baila_en_la_sala(&self, fase: Fase) -> bool {
        fase == Fase::Sala || (fase == Fase::Jugando && self.se_fue && !self.vivo)
    }

    /// `beginEmote(p, emote, now)`
    fn empezar_gesto(&mut self, id: &str, fase: Fase, ahora: f64) {
        let Some(&(id, repite, segundos)) = GESTOS.iter().find(|g| g.0 == id) else {
            return;
        };
        let en_sala = self.baila_en_la_sala(fase);
        self.gesto.pendiente = None;
        self.gesto.activo = Some(id);
        self.bailes = (self.bailes + 1) % 1000;
        self.gesto.hasta = if repite && !en_sala {
            f64::INFINITY
        } else {
            let vueltas = if repite { LOBBY_LOOP_EMOTE_CYCLES } else { 1.0 };
            ahora + segundos * 1000.0 * vueltas
        };
    }

    /// Deja la recarga a medias (`reloadingUntil = 0; reloadWeapon = null`).
    pub(crate) fn dejar_recarga(&mut self) {
        self.recarga_hasta = 0.0;
        self.recarga_arma = None;
    }
}

impl Sala {
    /// `handlePlayerInput(socketId, data)`: los pasos nuevos van a la cola; el tick los corre.
    pub(crate) fn recibir_pasos(&mut self, id: &str, datos: &Value) {
        if self.fase != Fase::Jugando {
            return;
        }
        let Some(p) = self.jugadores.get_mut(id).filter(|p| p.vivo && !p.es_bot) else {
            return;
        };
        p.pasos.callado = Some(0.0);
        if let Some(yaw) = datos["yaw"].as_f64() {
            p.cuerpo.yaw = yaw;
        }
        if let Some(pitch) = datos["pitch"].as_f64() {
            p.cuerpo.pitch = js::max(-1.45, js::min(1.45, pitch));
        }
        if p.cuerpo.state == player_state::PLANE {
            return;
        }
        let cola = &mut p.pasos.cola;
        let mut ultimo = cola.back().map_or(p.pasos.ultimo, |c| c.0);
        for paso in datos["steps"].as_array().into_iter().flatten() {
            let seq = paso["seq"].as_f64().unwrap_or(0.0);
            if seq <= ultimo {
                continue; // repetido o fuera de orden
            }
            ultimo = seq;
            let entrada = Entrada {
                buttons: paso["buttons"].as_f64().unwrap_or(0.0),
                move_x: paso["moveX"].as_f64(),
                move_z: paso["moveZ"].as_f64(),
                yaw: paso["yaw"].as_f64(),
                pitch: paso["pitch"].as_f64(),
                equipped: None,
            };
            cola.push_back((seq, entrada));
        }
        let sobran = cola.len().saturating_sub(INPUT_QUEUE_MAX);
        cola.drain(..sobran);
        if sobran > 0 {
            self.tirones.tirados(&estampa(p), sobran);
        }
    }

    /// `runQueuedInputSteps(p)`
    pub(crate) fn correr_pasos(&mut self, i: usize) {
        let p = &mut self.jugadores[i];
        if p.ausente {
            self.pasos_neutros(i);
            return;
        }
        if p.pasos.cola.is_empty() {
            if let Some(n) = &mut p.pasos.callado {
                *n += 1.0;
                if p.vivo && p.cuerpo.state != player_state::PLANE && self.fase == Fase::Jugando {
                    self.tirones.vacio(&estampa(p));
                }
            }
            if p.desatendido() && p.pide_pasos_neutros() {
                self.pasos_en_silencio(i);
            } else {
                p.pasos.credito = p.credito_del_tick();
            }
            return;
        }
        let en_avion = |p: &Jugador| p.cuerpo.state == player_state::PLANE;
        if !p.vivo || en_avion(p) {
            p.pasos.cola.clear();
            return;
        }
        if p.pasos.resincronia > 0.0 {
            p.pasos.resincronia -= 1.0;
            p.pasos.banco = 0.0;
            let sobran = p.pasos.cola.len().saturating_sub(RESYNC_QUEUE);
            p.pasos.cola.drain(..sobran);
        }
        let mut credito = p.credito_del_tick();
        let hay = p.pasos.cola.len();
        if hay > INPUT_QUEUE_CATCHUP {
            credito += 1.0;
            let extra = js::min(
                js::min(BURST_EXTRA_PER_TICK, js::floor(p.pasos.banco)),
                hay as f64 - js::floor(credito),
            );
            if extra > 0.0 {
                credito += extra;
                p.pasos.banco -= extra;
            }
        }
        let n = js::min(hay as f64, js::floor(credito));
        p.pasos.credito = credito - n;
        let mut corrieron = 0;
        for _ in 0..n as usize {
            let p = &mut self.jugadores[i];
            if !p.vivo || en_avion(p) {
                break;
            }
            let Some((seq, entrada)) = p.pasos.cola.pop_front() else {
                break;
            };
            p.pasos.ultimo = seq;
            self.correr_paso(i, &entrada);
            corrieron += 1;
        }
        if self.fase == Fase::Jugando {
            let p = &self.jugadores[i];
            let quedan = hay - corrieron;
            self.tirones
                .corrio(&estampa(p), corrieron, hay, quedan, INPUT_QUEUE_CATCHUP);
        }
    }

    /// `runAwaySteps(p)`: un tick con las manos quietas. A quien va sentado lo lleva el vehículo.
    fn pasos_neutros(&mut self, i: usize) {
        let quieto = paso_quieto();
        for _ in 0..STEPS_PER_TICK as usize {
            let p = &self.jugadores[i];
            if !p.vivo || p.cuerpo.state == player_state::PLANE || p.sentado() {
                return;
            }
            self.correr_paso(i, &quieto);
        }
    }

    /// `runSilentSteps(p)`: como `pasos_neutros`, sin olvidar las teclas que quedaron hundidas.
    fn pasos_en_silencio(&mut self, i: usize) {
        let p = &mut self.jugadores[i];
        p.pasos.resincronia = RESYNC_TICKS;
        p.pasos.credito = 0.0;
        p.pasos.banco = 0.0;
        let c = &p.cuerpo;
        let hundidas = (
            c.prev_jump_held,
            c.prev_crouch_held,
            c.prev_slide_held,
            c.prev_prone_held,
            c.prev_parachute_held,
        );
        self.pasos_neutros(i);
        let c = &mut self.jugadores[i].cuerpo;
        (
            c.prev_jump_held,
            c.prev_crouch_held,
            c.prev_slide_held,
            c.prev_prone_held,
            c.prev_parachute_held,
        ) = hundidas;
    }

    /// `runPlayerStep(p, cmd, now)`: un paso y lo que trae: patear una puerta, romper un vidrio al saltarlo, caer o
    /// estrellar el vehículo que conduce.
    fn correr_paso(&mut self, i: usize, entrada: &Entrada) {
        let p = &self.jugadores[i];
        let va_en = { p.sentado() }.then(|| self.vehiculo_de(i)).flatten();
        let saltables = match va_en {
            Some(_) => Vec::new(),
            None => self.vehiculos_junto_a(p.cuerpo.x, p.cuerpo.z),
        };
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let p = &mut self.jugadores[i];
        let c = &mut p.cuerpo;
        c.is_healing = p.cura_hasta > self.ahora;
        if c.equipped != p.lleva.equipped {
            c.equipped = p.lleva.equipped.to_string();
        }
        c.shield = Some(p.lleva.shield);
        let mut op = Opciones {
            reloading: p.recarga_hasta > self.ahora,
            vehiculo: va_en.map(|v| &mut self.vehiculos[v].cuerpo),
            vehiculos_saltables: (!saltables.is_empty()).then_some(&saltables[..]),
        };
        let mut ev = Eventos::nuevos();
        paso_jugador(c, entrada, SIM_DT, mapa, &mut op, &mut ev);
        let hundidos = js::to_uint32(entrada.buttons);
        p.andar = c.walk_phase;
        p.apunta = hundidos & botones::ADS != 0;

        let corre = hundidos & botones::SPRINT != 0;
        if corre && self.plano.es_barco {
            let (mx, mz) = (entrada.move_x.unwrap_or(0.0), entrada.move_z.unwrap_or(0.0));
            self.patear_puerta(i, mx, mz);
        }
        let al_volante = self.jugadores[i].cuerpo.seat == 0.0;
        if let Some(v) = va_en.filter(|_| al_volante) {
            self.tras_el_paso(v, &ev.vehicle);
        }
        if ev.cancel_heal {
            self.cancelar_cura(i);
        }
        let p = &self.jugadores[i];
        let c = &p.cuerpo;
        if ev.slide_started {
            let datos = json!({ "playerId": p.id, "x": c.x, "y": c.y, "z": c.z, "yaw": c.yaw });
            self.emitir("player_slid", datos);
        }
        if ev.parachute_opened {
            self.avisar_paracaidas(i);
        }
        if let Valor::Texto(vidrio) = &ev.vault_break_window_id {
            let id = self.jugadores[i].id.clone();
            self.romper_vidrio(&id, vidrio);
        }
        let cayo = ev.landed
            && !ev.from_parachute
            && ev.fall_distance > 0.0
            && !ev.landed_in_deep_water
            && ev.water_depth <= swim_config::SWIM_DEPTH;
        if cayo {
            let amortigua = if ev.water_depth > 0.45 { 0.5 } else { 1.0 };
            let golpe = dano_por_caida(ev.fall_distance * amortigua);
            if golpe > 0.0 {
                self.danar(i, golpe, Dano::de("fall"));
            }
        }
    }

    fn avisar_paracaidas(&mut self, i: usize) {
        let datos = json!({
            "playerId": self.jugadores[i].id,
            "state": player_state::PARACHUTING,
        });
        self.emitir("player_jumped", datos);
    }

    /// `applyEntitySeparation(p, all, PLAYER_RADIUS, TICK_DT, map)`: nadie queda dentro de otro.
    pub(crate) fn separar(&mut self, i: usize) {
        const JUNTOS: f64 = PLAYER_RADIUS + PLAYER_RADIUS;
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let (mut x, y, mut z) = {
            let c = &self.jugadores[i].cuerpo;
            (c.x, c.y, c.z)
        };
        let presentes = self.jugadores.values().take(self.en_el_tick);
        for (k, otro) in presentes.enumerate() {
            let o = &otro.cuerpo;
            if k == i || !otro.en_juego() || o.state == player_state::LOBBY {
                continue;
            }
            if js::abs(y - o.y) > 1.8 {
                continue;
            }
            let (dx, dz) = (x - o.x, z - o.z);
            let d2 = dx * dx + dz * dz;
            if d2 > 0.0001 && d2 < JUNTOS * JUNTOS {
                let d = js::sqrt(d2);
                let empuje = js::min(0.32, (JUNTOS - d) * js::min(1.0, TICK_DT * 14.0));
                let nx = x + (dx / d) * empuje;
                let nz = z + (dz / d) * empuje;
                // Nadie sale empujado por un borde
                if y - mapa.piso_bajo(nx, y + 0.5, nz) > SAFE_FALL_HEIGHT {
                    continue;
                }
                (x, z) = (nx, nz);
            }
        }
        let (x, z) = deslizar(mapa, x, y, z, PLAYER_RADIUS, PLAYER_HEIGHT);
        let suelo = mapa.suelo(x, z, Some(y));
        let c = &mut self.jugadores[i].cuerpo;
        (c.x, c.z) = (x, z);
        if y < suelo {
            c.y = suelo;
        }
    }

    /// `handlePlayerJump(socketId)`: en el avión, camina a la rampa; en caída libre o a pie, abre el paracaídas con 6 m
    /// libres debajo.
    pub(crate) fn saltar(&mut self, id: &str) {
        if self.fase != Fase::Jugando || self.esperando_mapa() {
            return;
        }
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        let p = &mut self.jugadores[i];
        if !p.vivo {
            return;
        }
        if p.cuerpo.state == player_state::PLANE {
            self.levantarse(i);
            return;
        }
        let a_pie = p.cuerpo.state == player_state::GROUND;
        if !a_pie && p.cuerpo.state != player_state::SKYDIVING {
            return;
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let c = &mut p.cuerpo;
        let libre = js::max(0.0, c.y - mapa.piso_bajo(c.x, c.y, c.z));
        if libre < parachute_config::MIN_CLEARANCE_TO_OPEN {
            return;
        }
        c.state = player_state::PARACHUTING;
        c.parachute_toggle_cooldown = Some(parachute_config::TOGGLE_COOLDOWN_SEC);
        if a_pie {
            c.is_sliding = false;
            c.is_crouching = false;
            c.is_prone = false;
            c.on_ground = false;
            p.altura_de_salto = js::max(parachute_config::MIN_JUMP_HEIGHT_REF, libre);
        }
        c.vy = -velocidad_descenso(p.altura_de_salto, player_state::PARACHUTING, c.pitch);
        self.avisar_paracaidas(i);
    }

    /// `handleEmote(socketId, id, seq)`
    pub(crate) fn bailar(&mut self, id: &str, gesto: Option<&str>, seq: Option<f64>) {
        let (fase, ahora) = (self.fase, self.ahora);
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        let Some(gesto) = gesto else {
            self.dejar_de_bailar(i);
            return;
        };
        let p = &mut self.jugadores[i];
        let Some(&(gesto, ..)) = GESTOS.iter().find(|g| g.0 == gesto) else {
            return;
        };
        if p.es_bot {
            return;
        }
        let en_sala = p.baila_en_la_sala(fase);
        if !en_sala {
            if fase != Fase::Jugando {
                return;
            }
            let espera_paso = Some(GestoPendiente {
                id: gesto,
                seq,
                hasta: ahora + EMOTE_PENDING_MAX_MS,
            });
            if seq.is_some_and(|s| s > p.pasos.ultimo) {
                p.gesto.pendiente = espera_paso;
                return;
            }
            if p.no_puede_bailar(ahora) {
                p.gesto.pendiente = seq.is_none().then_some(GestoPendiente {
                    id: gesto,
                    seq: None,
                    hasta: ahora + EMOTE_START_GRACE_MS,
                });
                return;
            }
            if seq.is_some() && p.se_mueve_para_bailar() {
                p.gesto.pendiente = espera_paso;
                return;
            }
        }
        p.empezar_gesto(gesto, fase, ahora);
        if en_sala {
            self.avisar_sala();
        }
    }

    /// `stopEmote(p)` de quien puede estar bailando en la sala: allí lo ven todos.
    fn dejar_de_bailar(&mut self, i: usize) {
        let p = &mut self.jugadores[i];
        let bailaba = p.gesto.activo.is_some();
        p.cortar_gesto();
        if bailaba && p.baila_en_la_sala(self.fase) {
            self.avisar_sala();
        }
    }

    /// `updateEmote(p, now)`
    pub(crate) fn avanzar_gesto(&mut self, i: usize) {
        let (fase, ahora) = (self.fase, self.ahora);
        let p = &mut self.jugadores[i];
        let (se_mueve, impedido) = (p.se_mueve_para_bailar(), p.no_puede_bailar(ahora));
        if let Some(g) = p.gesto.pendiente.clone() {
            let le_toca = g.seq.is_none_or(|s| p.pasos.ultimo >= s);
            if ahora > g.hasta {
                p.gesto.pendiente = None;
            } else if le_toca && !se_mueve && !impedido {
                p.empezar_gesto(g.id, fase, ahora);
            } else if (g.seq.is_none() && se_mueve) || (g.seq.is_some() && le_toca && !se_mueve) {
                p.gesto.pendiente = None;
            }
        }
        if p.gesto.activo.is_some() && (ahora >= p.gesto.hasta || se_mueve || impedido) {
            p.cortar_gesto();
        }
    }

    /// `expireLobbyEmotes(now)`
    pub(crate) fn vencer_gestos_de_sala(&mut self) {
        let (fase, ahora) = (self.fase, self.ahora);
        for i in 0..self.jugadores.len() {
            let p = &self.jugadores[i];
            if p.gesto.activo.is_some() && ahora >= p.gesto.hasta && p.baila_en_la_sala(fase) {
                self.dejar_de_bailar(i);
            }
        }
    }

    /// `handleSwitchWeapon(socketId, weaponId)`
    pub(crate) fn cambiar_arma(&mut self, id: &str, cual: &str) {
        let ahora = self.ahora;
        let Some(p) = self.jugadores.get_mut(id).filter(|p| p.vivo) else {
            return;
        };
        let Some(&(cual, _)) = p.lleva.armas.iter().find(|(k, r)| *k == cual && r.unlocked) else {
            return;
        };
        if p.lleva.equipped != cual {
            p.empunada_en = ahora;
            p.arma_lista = ahora + arma(cual).and_then(|a| a.draw_ms).unwrap_or(0.0);
        }
        p.lleva.equipped = cual;
        p.dejar_recarga();
    }

    /// `handleReload(socketId)`
    pub(crate) fn recargar(&mut self, id: &str) {
        let sirve = |p: &&mut Jugador| p.en_tierra();
        if let Some(p) = self.jugadores.get_mut(id).filter(sirve) {
            p.empezar_recarga(self.ahora);
        }
    }

    /// `advanceReload(p, now)`: mete las tandas que ya tocan y termina la recarga a su hora.
    pub(crate) fn avanzar_recarga(&mut self, i: usize) {
        let (ahora, no_gasta) = (self.ahora, self.no_gasta(i));
        let p = &mut self.jugadores[i];
        if p.recarga_hasta <= 0.0 {
            return;
        }
        let spec = p.recarga_arma.and_then(arma);
        let lista = ahora >= p.recarga_hasta;
        let mut entro = false;
        let mut tandas = p.recarga_tandas.take().unwrap_or_else(|| {
            VecDeque::from([(p.recarga_hasta, spec.map_or(0.0, |a| a.mag_size))])
        });
        while let Some(&(t, balas)) = tandas.front() {
            if !lista && t > ahora {
                break;
            }
            tandas.pop_front();
            let Some(a) = spec else {
                continue;
            };
            let Some(r) = p.lleva.armas.get_mut(a.id) else {
                continue;
            };
            let reserva = if a.own_reserve {
                &mut r.reserve
            } else {
                &mut p.lleva.reserve_ammo
            };
            let toma = js::min(js::min(a.mag_size - r.mag, balas), *reserva);
            *reserva -= toma;
            r.mag += toma;
            entro |= toma > 0.0;
        }
        p.recarga_tandas = Some(tandas);
        if entro && no_gasta {
            p.lleva.reserve_ammo = RESERVA_DE_PRACTICA;
            let propia = spec.filter(|a| a.own_reserve);
            if let Some(r) = propia.and_then(|a| p.lleva.armas.get_mut(a.id)) {
                r.reserve = RESERVA_PROPIA_DE_PRACTICA;
            }
        }
        if lista {
            p.dejar_recarga();
            p.recarga_tipo = None;
            p.recarga_tandas = None;
        }
        if lista || entro {
            let datos = json!({
                "weapon": p.lleva.equipped,
                "weapons": armas_json(&p.lleva.armas),
                "reserveAmmo": p.lleva.reserve_ammo,
            });
            let nombre = if lista {
                "reload_complete"
            } else {
                "ammo_update"
            };
            let id = p.id.clone();
            self.emitir_a(&id, nombre, datos);
        }
    }

    /// `interruptShellReload(p, weaponId, now)`: disparar corta la recarga de cartuchos, si ya hay alguno.
    pub(crate) fn cortar_cartuchos(&mut self, i: usize, cual: &str) -> bool {
        self.avanzar_recarga(i);
        let p = &mut self.jugadores[i];
        let recarga = p.recarga_hasta > self.ahora
            && p.recarga_tipo == Some(TipoRecarga::Cartuchos)
            && p.recarga_arma == Some(cual);
        let hay = p.lleva.armas.get(cual).is_some_and(|r| r.mag > 0.0);
        if !recarga || !hay {
            return false;
        }
        p.dejar_recarga();
        p.recarga_tipo = None;
        p.recarga_tandas = None;
        true
    }

    /// `handleHeal(socketId, preferredItem)`
    pub(crate) fn curar(&mut self, id: &str, prefiere: &str) {
        let ahora = self.ahora;
        let Some(p) = self.jugadores.get_mut(id).filter(|p| p.en_tierra()) else {
            return;
        };
        if p.hp >= p.hp_max || p.cuerpo.is_swimming || p.cura_hasta > ahora {
            return;
        }
        let orden = if prefiere == "bandage" {
            [("bandage", p.lleva.bandages), ("medkit", p.lleva.medkits)]
        } else {
            [("medkit", p.lleva.medkits), ("bandage", p.lleva.bandages)]
        };
        let Some(&(item, _)) = orden.iter().find(|(_, n)| *n > 0.0) else {
            return;
        };
        p.cortar_gesto();
        p.cuerpo.is_sliding = false;
        p.dejar_recarga();
        let dura = duracion_curacion(item);
        p.cura = Some(item);
        p.cura_hasta = ahora + dura;
        let datos = json!({ "playerId": p.id, "itemType": item, "durationMs": dura });
        self.emitir_a(id, "heal_started", datos);
    }

    /// La cura que vence en este tick (en `stepTick`).
    pub(crate) fn terminar_cura(&mut self, i: usize) {
        let no_gasta = self.no_gasta(i);
        let p = &mut self.jugadores[i];
        if p.cura_hasta <= 0.0 || self.ahora < p.cura_hasta {
            return;
        }
        let Some(item) = p.cura else {
            return;
        };
        if p.hp >= p.hp_max || p.quedan(item) <= 0.0 {
            self.cancelar_cura(i);
            return;
        }
        p.cura_hasta = 0.0;
        p.cura = None;
        let quedan = if item == "bandage" {
            &mut p.lleva.bandages
        } else {
            &mut p.lleva.medkits
        };
        if !no_gasta {
            *quedan -= 1.0;
        }
        let vida = tipo_botin(item).and_then(|b| b.heal).unwrap_or(0.0);
        p.hp = js::min(p.hp_max, p.hp + vida);
        p.acabo_la_cura("done");
        let datos = json!({
            "hp": p.hp,
            "medkits": p.lleva.medkits,
            "bandages": p.lleva.bandages,
            "itemType": item,
        });
        let id = p.id.clone();
        self.emitir_a(&id, "player_healed", datos);
    }

    /// `cancelHealForPlayer(p)`
    pub(crate) fn cancelar_cura(&mut self, i: usize) {
        let p = &mut self.jugadores[i];
        if p.cura_hasta <= 0.0 {
            return;
        }
        p.cura_hasta = 0.0;
        p.cura = None;
        p.acabo_la_cura("cancel");
        let id = p.id.clone();
        let datos = json!({ "playerId": id });
        self.emitir_a(&id, "heal_cancelled", datos);
    }

    /// `handleCancelHeal(socketId)`
    pub(crate) fn cancelar_cura_de(&mut self, id: &str) {
        if let Some(i) = self.jugadores.get_index_of(id) {
            self.cancelar_cura(i);
        }
    }

    /// `handlePing(socketId, ping)`: la marca les llega a quien la hizo y a sus compañeros.
    pub(crate) fn marcar(&mut self, id: &str, marca: &Value) {
        let Some(p) = self.jugadores.get(id) else {
            return;
        };
        let no_juega = p.es_bot || p.mirando || p.cuerpo.state == player_state::LOBBY;
        if self.fase != Fase::Jugando || no_juega {
            return;
        }
        let num = |k: &str| marca[k].as_f64().unwrap_or(0.0);
        let (x, y, z) = (num("x"), num("y"), num("z"));
        let tipo = marca["kind"].as_str().unwrap_or("");
        let datos = if tipo == "clear" {
            json!({ "id": self.marcas + 1.0, "from": p.id, "kind": tipo })
        } else {
            if js::hypot(&[x - p.cuerpo.x, z - p.cuerpo.z]) > PING_MAX_DIST {
                return;
            }
            json!({
                "id": self.marcas + 1.0,
                "from": p.id,
                "name": p.nombre,
                "kind": tipo,
                "x": a_centimetros(x),
                "y": a_centimetros(y),
                "z": a_centimetros(z),
            })
        };
        self.marcas += 1.0;
        let suyos = |o: &&Jugador| !o.es_bot && (o.id == id || son_aliados(p.ficha(), o.ficha()));
        let quienes: Vec<String> = self
            .jugadores
            .values()
            .filter(suyos)
            .map(|o| o.id.clone())
            .collect();
        for quien in quienes {
            self.emitir_a(&quien, "ping", datos.clone());
        }
    }

    /// `handleForfeit(socketId)`: sale a la sala con la partida en curso o recién terminada.
    pub(crate) fn abandonar(&mut self, id: &str) {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        let p = &mut self.jugadores[i];
        if self.fase == Fase::Sala || p.es_bot || p.mirando {
            return;
        }
        if self.campo_de_pruebas && self.fase == Fase::Jugando {
            return self.a_la_sala(true); // salir es cerrarlo
        }
        p.se_fue = true;
        if self.fase == Fase::Jugando {
            if p.vivo {
                let resto = js::max(1.0, p.hp);
                self.danar(i, resto, Dano::de("quit"));
            }
            self.terminar_sin_personas();
        }
        self.volver_si_nadie_mira();
    }
}

impl Jugador {
    /// Cuántas curas de ese tipo le quedan.
    fn quedan(&self, item: &str) -> f64 {
        if item == "bandage" {
            self.lleva.bandages
        } else {
            self.lleva.medkits
        }
    }

    /// `startReloadForPlayer(p)`
    pub(crate) fn empezar_recarga(&mut self, ahora: f64) -> bool {
        let l = &self.lleva;
        let Some(a) = arma(l.equipped).filter(|a| a.mag_size != 0.0) else {
            return false;
        };
        let Some(r) = l.armas.get(a.id).copied() else {
            return false;
        };
        let reserva = if a.own_reserve {
            r.reserve
        } else {
            l.reserve_ammo
        };
        if self.recarga_hasta > ahora || r.mag >= a.mag_size || reserva <= 0.0 {
            return false;
        }
        let plan = planear_recarga(a.id, r.mag, js::min(a.mag_size - r.mag, reserva));
        self.cortar_gesto();
        self.recarga_hasta = ahora + plan.duration_ms;
        self.recarga_arma = Some(a.id);
        self.recarga_tipo = Some(plan.kind);
        let tandas = plan.inserts.iter();
        self.recarga_tandas = Some(
            tandas
                .map(|t| (ahora + t.at * plan.duration_ms, t.rounds))
                .collect(),
        );
        true
    }
}
