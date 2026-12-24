//! La sala (`GameRoom` de `server/gameRoom.js`): su estado, las entradas de los clientes y el avance de cada tick.

use crate::aviso::Aviso;
use crate::balas::{balas_nuevas, Golpes, Tiro};
use crate::botin::Objeto;
use crate::bots::NAV_PATHS_PER_TICK;
use crate::codificador::Codificador;
use crate::explosivos::{Area, Proyectil};
use crate::jugador::Jugador;
use crate::puertas::EstadoPuerta;
use crate::resurgimiento::Partida;
use cocora_bots::{MultitudBots, Navegacion};
use cocora_map::consultas::ConsultasMapa;
use cocora_map::escenarios::Escenario;
use cocora_math::{js, Mulberry32};
use cocora_rayos::Campo;
use cocora_rules::bala::Balas;
use cocora_rules::bots::NivelBot;
use cocora_rules::carrera::{limpiar_config_carrera, ConfigCarrera};
use cocora_rules::datos::{
    CARRERA_DE_FABRICA, EQUIPOS_DE_FABRICA, NIVELES_BOT, RESURGIMIENTO_DE_FABRICA,
};
use cocora_rules::equipos::ConfigEquipos;
use cocora_rules::resurgimiento::ConfigResurgimiento;
use indexmap::{IndexMap, IndexSet};
use serde_json::{json, Value};
use std::fmt;

/// `TICK_MS`
pub const TICK_MS: f64 = 50.0;
/// `TICK_DT`
pub const TICK_DT: f64 = 0.05;
/// `DEFAULT_MAP_SEED`
pub const DEFAULT_MAP_SEED: f64 = 202_699.0;
/// `DEFAULT_MAP_ID`
pub const DEFAULT_MAP_ID: &str = "cocora";
/// `GAME_OVER_AUTO_LOBBY_MS`: del final de la partida a la sala, si nadie pide otra.
const GAME_OVER_AUTO_LOBBY_MS: f64 = 30_000.0;

/// Tolerancia de `hasLineOfSight` cuando no se pide otra.
pub(crate) const TOLERANCIA_VISION: f64 = 0.12;

/// Algo que esta sala no cubre: otros modos, vehículos o drones (docs/MIGRACION_RUST.md).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NoEntra(pub String);

impl fmt::Display for NoEntra {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl std::error::Error for NoEntra {}

/// `GAME_PHASE`
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fase {
    Sala,
    Jugando,
    Terminada,
}

impl Fase {
    pub fn id(self) -> &'static str {
        match self {
            Fase::Sala => "lobby",
            Fase::Jugando => "playing",
            Fase::Terminada => "ended",
        }
    }
}

/// El azar de la sala (`room.random`) y cuántas veces se ha pedido (`randomCalls`).
#[derive(Clone, Debug)]
pub struct Azar {
    rng: Mulberry32,
    pub pedidos: f64,
}

impl Azar {
    fn nuevo(semilla: u32) -> Azar {
        Azar {
            rng: Mulberry32::new(semilla),
            pedidos: 0.0,
        }
    }

    pub fn pedir(&mut self) -> f64 {
        self.pedidos += 1.0;
        self.rng.next_f64()
    }

    /// `Math.floor(random() * n)`
    pub fn indice(&mut self, n: usize) -> usize {
        js::floor(self.pedir() * n as f64) as usize
    }
}

/// `storm`: en Resurgimiento no hace daño ni se cierra; se guarda porque va en el resumen y en los mensajes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tormenta {
    pub x: f64,
    pub z: f64,
    pub radio: f64,
    pub timer: f64,
}

/// `mapLoadWait`: quién está armando el mapa y hasta cuándo se le espera.
#[derive(Clone, Debug)]
pub struct EsperaMapa {
    pub esperando: IndexSet<String>,
    pub hasta: f64,
}

pub struct Sala {
    /// `this.now()`: la hora de la entrada o del tick en curso.
    pub ahora: f64,
    pub azar: Azar,
    pub fase: Fase,
    pub seed: f64,
    pub semilla_siguiente: f64,
    pub map_id: &'static str,
    pub mapa_siguiente: &'static str,
    /// `lobbyMapId`
    pub mapa_de_sala: &'static str,
    pub de_noche: bool,
    /// `cloudiness` y `aircraftPreference`: la sala los guarda y los cuenta; el avión es de otros modos.
    pub nubosidad: &'static str,
    pub avion: &'static str,
    /// El mapa de la partida con su mundo de rayos (`None` mientras es el Valle de la primera espera).
    pub campo: Option<Campo<Escenario>>,
    pub espera_mapa: Option<EsperaMapa>,
    /// El estado de `campo.mapa.puertas` y de `campo.mapa.vidrios`, en el mismo orden.
    pub puertas: Vec<EstadoPuerta>,
    pub vidrios_rotos: Vec<bool>,

    pub jugadores: IndexMap<String, Jugador>,
    pub anfitrion: Option<String>,
    /// `awayHostId`
    pub anfitrion_ausente: Option<String>,
    pub bots_deseados: f64,
    /// `nextColorIdx`
    pub(crate) siguiente_color: f64,
    /// `botDifficulty`
    pub nivel_bots: &'static NivelBot,
    /// La malla del mapa que se juega (`botNavMesh()`): `None` mientras se construye.
    pub navegacion: Option<Navegacion>,
    /// `_botCrowd`
    pub multitud: Option<MultitudBots>,
    /// `navBudget()`: rutas que aún se pueden pedir en este tick.
    pub(crate) rutas_del_tick: u32,
    /// `nextBotStaggerIdx`: reparte la vista de los bots entre los ticks.
    pub(crate) siguiente_desfase: usize,
    /// `lobbyChat`
    pub charla: Vec<Value>,
    pub mensajes: f64,
    /// `_pingSeq`
    pub marcas: f64,

    pub botin: IndexMap<String, Objeto>,
    /// `nextLootId`
    pub siguiente_botin: f64,

    /// `bulletPool` y `_bulletHits`
    pub balas: Balas<Tiro>,
    pub(crate) golpes: Golpes,

    /// `projectiles`, por id
    pub proyectiles: IndexMap<u64, Proyectil>,
    pub(crate) siguiente_proyectil: u64,
    /// `areaEffects`
    pub areas: Vec<Area>,
    pub(crate) siguiente_area: f64,
    /// `_sensorPrev`: dónde estaba cada quien en el tick anterior, mientras haya una Claymore plantada.
    pub(crate) antes_del_sensor: Option<IndexMap<String, [f64; 3]>>,

    pub tormenta: Tormenta,
    pub config_resurgimiento: ConfigResurgimiento,
    /// `teamConfig` y `gunGameConfig`: de los modos que aún no se juegan aquí, solo lo que se elige en la sala.
    pub config_equipos: ConfigEquipos,
    pub config_carrera: ConfigCarrera,
    /// `teamMatch`
    pub partida: Option<Partida>,
    /// `matchId` (0: aún ninguna)
    pub numero_partida: f64,
    pub terminada_en: f64,
    /// `lastGameOver`
    pub ultimo_final: Option<Value>,

    /// `tickEncoder` y `pendingKeyframes`
    pub(crate) codificador: Codificador,
    pub(crate) piden_clave: IndexSet<String>,
    /// `sendGate`: a quién no se le manda el próximo `world_tick` porque su red no da abasto. Lo dice la red antes de
    /// cada tick; no cambia la partida.
    pub sin_tick: IndexSet<String>,
    pub(crate) avisos: Vec<Aviso>,
}

impl Sala {
    /// `new GameRoom(io, { randomSeed, clock })`
    pub fn nueva(semilla: u32, ahora: f64) -> Sala {
        let mut azar = Azar::nuevo(semilla);
        let semilla_siguiente = sortear_semilla(&mut azar);
        // createInitialStorm(): la sala empieza en el Valle
        let tormenta = Tormenta {
            x: (azar.pedir() - 0.45) * 70.0,
            z: (azar.pedir() - 0.5) * 70.0,
            radio: 365.0,
            timer: 0.0,
        };
        Sala {
            ahora,
            azar,
            fase: Fase::Sala,
            seed: DEFAULT_MAP_SEED,
            semilla_siguiente,
            map_id: DEFAULT_MAP_ID,
            mapa_siguiente: DEFAULT_MAP_ID,
            mapa_de_sala: DEFAULT_MAP_ID,
            de_noche: false,
            nubosidad: "auto",
            avion: "auto",
            campo: None,
            espera_mapa: None,
            puertas: Vec::new(),
            vidrios_rotos: Vec::new(),
            jugadores: IndexMap::new(),
            anfitrion: None,
            anfitrion_ausente: None,
            bots_deseados: 6.0,
            siguiente_color: 0.0,
            nivel_bots: &NIVELES_BOT[0].1,
            navegacion: None,
            multitud: None,
            rutas_del_tick: 0,
            siguiente_desfase: 0,
            charla: Vec::new(),
            mensajes: 0.0,
            marcas: 0.0,
            botin: IndexMap::new(),
            siguiente_botin: 1.0,
            balas: balas_nuevas(),
            golpes: Golpes::new(),
            proyectiles: IndexMap::new(),
            siguiente_proyectil: 1,
            areas: Vec::new(),
            siguiente_area: 1.0,
            antes_del_sensor: None,
            tormenta,
            config_resurgimiento: RESURGIMIENTO_DE_FABRICA,
            config_equipos: EQUIPOS_DE_FABRICA,
            config_carrera: CARRERA_DE_FABRICA,
            partida: None,
            numero_partida: 0.0,
            terminada_en: 0.0,
            ultimo_final: None,
            codificador: Codificador::default(),
            piden_clave: IndexSet::new(),
            sin_tick: IndexSet::new(),
            avisos: Vec::new(),
        }
    }

    /// `applyRoomInput(room, ev, id, data)`: una entrada ya saneada, a la hora `ahora`.
    pub fn entrada(
        &mut self,
        ev: &str,
        id: Option<&str>,
        datos: &Value,
        ahora: f64,
    ) -> Result<(), NoEntra> {
        self.ahora = ahora;
        let id = id.unwrap_or("");
        let texto = |k: &str| datos[k].as_str();
        match ev {
            "op:join" => self.entrar(id, texto("name").unwrap_or("")),
            "op:resume" => self.volver(id),
            "op:away" => self.ausentar(id, true),
            "op:remove" => self.quitar(id)?,

            "map_loading" => self.armando_mapa(id),
            "map_ready" => self.mapa_listo(id),
            "set_weapon_skins" => self.elegir_skins(id, &datos["skins"]),
            "set_team" => self.elegir_bando(id, texto("team")),
            "move_team" => {
                self.mover_de_bando(id, texto("targetId").unwrap_or(""), texto("team"));
            }
            "transfer_host" => self.pasar_anfitrion(id, texto("targetId").unwrap_or("")),
            "lobby_chat" => self.hablar(id, texto("text").unwrap_or("")),

            "player_input" => self.recibir_pasos(id, datos),
            "player_jump" => self.saltar(id),
            "player_emote" => self.bailar(id, texto("id"), datos["seq"].as_f64()),
            "player_switch_weapon" => self.cambiar_arma(id, texto("weapon").unwrap_or("")),
            "player_shoot" => self.disparar(id, datos),
            "player_select_throwable" => self.elegir_lanzable(id, texto("type").unwrap_or("")),
            "player_detonate" => self.apretar_detonador(id),
            "player_reload" => self.recargar(id),
            "player_heal" => self.curar(id, texto("itemType").unwrap_or("medkit")),
            "player_cancel_heal" => self.cancelar_cura_de(id),
            "player_interact_door" => self.usar_puerta(id, texto("doorId").unwrap_or("")),
            "player_break_window" => self.romper_vidrio(id, texto("windowId").unwrap_or("")),
            "player_pickup" => self.recoger_a_mano(id, texto("lootId").unwrap_or("")),
            "crate_take" => {
                self.tomar_de_la_caja(id, texto("lootId").unwrap_or(""), &datos["index"]);
            }
            "player_drop_weapon" => self.soltar_la_empunada(id),
            "player_ping" => self.marcar(id, datos),
            "player_forfeit" => self.abandonar(id),

            // `handlePlayerSlide` no hace nada: el deslizamiento sale de los pasos
            "player_slide" => {}
            "world_resync" => self.pedir_clave(id),
            "set_loadout" => self.elegir_equipo(id, &datos["loadout"], datos["level"].as_f64()),

            "configure_bots"
            | "add_bot"
            | "clear_bots"
            | "start_game"
            | "reset_lobby"
            | "set_team_config"
            | "set_resurgence_config"
            | "set_gun_game_config" => {
                if self.es_anfitrion(id) {
                    self.entrada_de_anfitrion(ev, datos)?;
                }
            }
            "set_time_of_day" => self.poner_la_hora(id, texto("timeOfDay")),
            // Sin el campo de pruebas, solo la respuesta
            "test_field_cmd" => self.emitir_a(
                id,
                "test_field_reply",
                json!({ "text": "No estás en el campo de pruebas.", "ok": false }),
            ),
            // De otros modos o de otros mapas. En el Resurgimiento nadie queda abatido, no hay vehículos ni drones, y
            // en Node tampoco hacen nada
            "team_revive"
            | "vehicle_enter"
            | "vehicle_exit"
            | "vehicle_seat"
            | "vehicle_flip"
            | "drone_use"
            | "drone_input"
            | "drone_fire"
            | "player_interact_attraction"
            | "pick_fruit"
            | "practice_dummies_here"
            | "dev_spawn_vehicle"
            | "dev_teleport" => {}
            _ => return Err(NoEntra(format!("el mensaje «{ev}»"))),
        }
        Ok(())
    }

    /// `HOST` de `server/roomInputs.js`
    fn entrada_de_anfitrion(&mut self, ev: &str, datos: &Value) -> Result<(), NoEntra> {
        match ev {
            "configure_bots" => self.configurar_bots(datos),
            "add_bot" => self.agregar_bot(),
            "clear_bots" => self.quitar_bots(),
            "start_game" => return self.empezar(datos),
            "reset_lobby" => self.a_la_sala(false),
            "set_resurgence_config" => self.configurar_resurgimiento(&datos["config"]),
            "set_team_config" => self.configurar_equipos(&datos["config"]),
            "set_gun_game_config" => self.configurar_carrera(&datos["config"]),
            _ => {}
        }
        Ok(())
    }

    /// `setGunGameConfig(raw)`
    fn configurar_carrera(&mut self, cruda: &Value) {
        if self.fase != Fase::Jugando {
            self.config_carrera = limpiar_config_carrera(cruda, &self.config_carrera);
            if self.fase == Fase::Sala {
                self.avisar_sala();
            }
        }
    }

    /// `tick()` → `stepTick()`. `hora_tick` es el reloj del programador de ticks (`_tickClockMs`) y
    /// `manda` dice si a este tick le toca la instantánea (`_emitWorldTick`).
    pub fn tick(&mut self, ahora: f64, hora_tick: Option<f64>, manda: bool) {
        self.ahora = ahora;
        match self.fase {
            Fase::Sala => {
                self.vencer_gestos_de_sala();
                return;
            }
            Fase::Terminada => {
                if self.terminada_en != 0.0 && ahora - self.terminada_en > GAME_OVER_AUTO_LOBBY_MS {
                    self.terminada_en = 0.0;
                    self.a_la_sala(false);
                }
                return;
            }
            Fase::Jugando => {}
        }
        self.vencer_gestos_de_sala();
        if self.esperando_mapa() {
            // Quietos y con el reloj parado; la instantánea sigue saliendo
            if let Some(p) = &mut self.partida {
                p.acaba_en += TICK_MS;
            }
        } else {
            self.mover_a_todos();
            if self.fase != Fase::Jugando {
                return; // la partida terminó en este tick
            }
        }
        self.avanzar_explosivos();
        self.avanzar_balas();
        // `tickTimeMs(now)`: la hora del programador de ticks, si no va muy corrida
        let t = hora_tick.filter(|c| js::abs(ahora - c) <= 100.0);
        let t = t.unwrap_or(ahora);
        self.anotar_recorrido(t);
        if manda {
            self.mandar_lo_privado(false);
            self.mandar_instantanea(t);
        }
    }

    /// Lo que se detiene mientras alguien arma el mapa: la gente, los bots y el marcador.
    fn mover_a_todos(&mut self) {
        self.rutas_del_tick = NAV_PATHS_PER_TICK;
        let participantes: Vec<String> = self.jugadores.keys().cloned().collect();
        for id in &participantes {
            if let Some(i) = self.jugadores.get_index_of(id) {
                self.avanzar_participante(i);
            }
        }
        self.avanzar_multitud();
        self.avanzar_resurgimiento();
    }

    /// Lo que hace el tick con quien está vivo: cura, recarga, botín, movimiento, empujones y respiración.
    fn avanzar_participante(&mut self, i: usize) {
        if !self.jugadores[i].en_juego() {
            return;
        }
        self.terminar_cura(i);
        self.avanzar_recarga(i);
        self.recoger_al_pasar(i);
        if self.jugadores[i].es_bot {
            self.mover_bot(i);
        } else {
            self.correr_pasos(i);
            self.avanzar_gesto(i);
            if self.jugadores[i].en_tierra() {
                self.separar(i);
            }
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let p = &mut self.jugadores[i];
        let c = &mut p.cuerpo;
        let suelo = mapa.terreno(c.x, c.z);
        if c.y < suelo {
            c.y = suelo;
            if c.vy < 0.0 {
                c.vy = 0.0;
            }
            c.on_ground = true;
        }
        if p.vivo {
            self.respirar(i);
        }
    }
}

/// `pickNextSeed()`
pub(crate) fn sortear_semilla(azar: &mut Azar) -> f64 {
    DEFAULT_MAP_SEED + js::floor(azar.pedir() * 900.0)
}
