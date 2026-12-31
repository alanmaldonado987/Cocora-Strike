//! La sala (`GameRoom` de `server/gameRoom.js`): su estado, las entradas de los clientes y el avance de cada tick.

use crate::avion::Avion;
use crate::aviso::Aviso;
use crate::balas::{balas_nuevas, Golpes, GolpesAAnimales, GolpesAMaquinas, Tiro};
use crate::botin::Objeto;
use crate::bots::NAV_PATHS_PER_TICK;
use crate::codificador::Codificador;
use crate::combate::Atacante;
use crate::drones::Dron;
use crate::equipos::{Partida, Tipo};
use crate::explosivos::{Area, Proyectil};
use crate::fauna::Animal;
use crate::jugador::Jugador;
use crate::malecon::EstadoMalecon;
use crate::melee::Cuchilla;
use crate::paquetes::Paquetes;
use crate::plano::{Plano, Zona};
use crate::puertas::EstadoPuerta;
use crate::tormenta::Tormenta;
use crate::vehiculos::Vehiculo;
use cocora_bots::{MultitudBots, Navegacion};
use cocora_map::ayudantes::BRIDGE_SECTIONS;
use cocora_math::{js, Mulberry32};
use cocora_rayos::Campo;
use cocora_rules::bala::Balas;
use cocora_rules::bandera::ConfigBandera;
use cocora_rules::bots::NivelBot;
use cocora_rules::carrera::ConfigCarrera;
use cocora_rules::datos::{
    BANDERA_DE_FABRICA, CARRERA_DE_FABRICA, EQUIPOS_DE_FABRICA, NIVELES_BOT,
    RESURGIMIENTO_DE_FABRICA,
};
use cocora_rules::equipos::ConfigEquipos;
use cocora_rules::resurgimiento::ConfigResurgimiento;
use cocora_sim::config_datos::player_state;
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use indexmap::{IndexMap, IndexSet};
use serde_json::Value;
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

/// Algo que esta sala no cubre: otros modos y los sectores sueltos del Malecón (docs/MIGRACION_RUST.md).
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
    /// `stormRng`: el generador de la semilla de la partida, que reparte los sitios y mueve la zona. No cuenta en
    /// `randomCalls`.
    pub(crate) azar_partida: Mulberry32,
    pub fase: Fase,
    pub seed: f64,
    pub semilla_siguiente: f64,
    pub map_id: &'static str,
    pub mapa_siguiente: &'static str,
    /// `lobbyMapId`
    pub mapa_de_sala: &'static str,
    pub de_noche: bool,
    /// `cloudiness`
    pub nubosidad: &'static str,
    /// `aircraftPreference` y `matchCounter`: con el automático se alternan los dos aviones.
    pub avion_elegido: &'static str,
    pub(crate) aviones_automaticos: u32,
    /// `plane`: solo en el Valle.
    pub avion: Option<Avion>,
    /// El mapa de la partida con su mundo de rayos (`None` mientras es el Valle de la primera espera).
    pub campo: Option<Campo<MapaJugable>>,
    pub plano: Plano,
    pub espera_mapa: Option<EsperaMapa>,
    /// El estado de `plano.puertas` y de `plano.vidrios`, en el mismo orden.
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
    /// El mapa de una partida que viene, ya armado en otro hilo: con qué id y semilla. `armar_mapa` lo usa si es el suyo.
    pub campo_listo: Option<((&'static str, f64), Campo<MapaJugable>)>,
    /// `attractionClockSec`: segundos del reloj de atracciones del Gran Malecón (0 en los demás mapas).
    pub reloj: f64,
    /// `_rideSyncAt`: el reloj del último aviso con el estado de las atracciones.
    pub(crate) reloj_avisado: f64,
    /// Lo que cambia del Gran Malecón mientras se juega (`None` en los demás mapas).
    pub(crate) malecon: Option<EstadoMalecon>,
    /// La malla del mapa que se juega (`botNavMesh()`): `None` mientras se construye.
    pub navegacion: Option<Navegacion>,
    /// `_botCrowd`
    pub multitud: Option<MultitudBots>,
    /// De qué mapa y semilla es la multitud.
    pub(crate) multitud_de: (&'static str, f64),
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
    /// `_bulletHits.drones`: por dron, quién le dio y cuánto.
    pub(crate) golpes_a_drones: IndexMap<String, (String, f64)>,
    /// `_bulletHits.animals`
    pub(crate) golpes_a_animales: GolpesAAnimales,
    pub(crate) golpes_a_vehiculos: GolpesAMaquinas,
    /// `_meleeKnock`: quién da el remate en curso y con qué velocidad (m/s) empuja.
    pub(crate) remate: Option<(Atacante, f64)>,
    /// `thrownBlades` y `_nextBladeId`: las armas blancas en el aire.
    pub filos: IndexMap<String, Cuchilla>,
    pub(crate) siguiente_filo: u64,
    /// `knocked`: los bots y muñecos que empujó un remate, y a qué velocidad van (x, z).
    pub(crate) empujados: IndexMap<String, [f64; 2]>,
    pub vehiculos: IndexMap<String, Vehiculo>,
    /// `nextVehicleId`
    pub(crate) siguiente_vehiculo: u32,
    pub paquetes: Paquetes,
    /// `sectionHp` de cada puente
    pub(crate) tramos: Vec<[f64; BRIDGE_SECTIONS]>,
    /// `wildlife`: también los muertos.
    pub fauna: IndexMap<String, Animal>,
    pub(crate) siguiente_animal: u32,
    pub drones: IndexMap<String, Dron>,
    /// `nextDroneId`
    pub(crate) siguiente_dron: u64,

    /// `projectiles`, por id
    pub proyectiles: IndexMap<u64, Proyectil>,
    pub(crate) siguiente_proyectil: u64,
    /// `areaEffects`
    pub areas: Vec<Area>,
    pub(crate) siguiente_area: f64,
    /// `_sensorPrev`: dónde estaba cada quien en el tick anterior, mientras haya una Claymore plantada.
    pub(crate) antes_del_sensor: Option<IndexMap<String, [f64; 3]>>,
    /// `_sensorPrevVeh`: lo mismo de los vehículos (x, z).
    pub(crate) vehiculos_antes_del_sensor: IndexMap<String, [f64; 2]>,

    pub tormenta: Tormenta,
    /// `stormDamageAccum`: segundos desde el último daño de la zona.
    pub(crate) dano_tormenta: f64,
    pub config_resurgimiento: ConfigResurgimiento,
    /// `teamConfig` y `gunGameConfig`: de los modos que aún no se juegan aquí, solo lo que se elige en la sala.
    pub config_equipos: ConfigEquipos,
    pub config_carrera: ConfigCarrera,
    /// La configuración de Captura la bandera (`ctfConfig`).
    pub config_bandera: ConfigBandera,
    /// `practice`: partida libre (`practica.rs`).
    pub practica: bool,
    /// `testField` y `testFieldStorm`: el campo de pruebas (`campo.rs`) y si su zona se cierra.
    pub campo_de_pruebas: bool,
    pub(crate) tormenta_de_campo: bool,
    /// `practiceDummiesPlaced`
    pub(crate) munecos_puestos: bool,
    /// `allParticipants.length`: los que había al empezar el tick. Un muñeco recién puesto no empuja hasta el siguiente.
    pub(crate) en_el_tick: usize,
    /// `devVehicles`: los que salieron de la consola, del más viejo al más nuevo.
    pub(crate) carros_pedidos: Vec<String>,
    /// `teamMatch`
    pub partida: Option<Partida>,
    /// `matchId` (0: aún ninguna)
    pub numero_partida: f64,
    /// Atascos de los pasos de cada jugador (`tirones`): solo medida.
    pub tirones: crate::tirones::Tirones,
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
        let tormenta = Tormenta::inicial(&Zona::del_valle(), || azar.pedir());
        Sala {
            ahora,
            azar,
            azar_partida: Mulberry32::new(0),
            fase: Fase::Sala,
            seed: DEFAULT_MAP_SEED,
            semilla_siguiente,
            map_id: DEFAULT_MAP_ID,
            mapa_siguiente: DEFAULT_MAP_ID,
            mapa_de_sala: DEFAULT_MAP_ID,
            de_noche: false,
            nubosidad: "auto",
            avion_elegido: "auto",
            aviones_automaticos: 0,
            avion: None,
            campo: None,
            plano: Plano::default(),
            espera_mapa: None,
            puertas: Vec::new(),
            vidrios_rotos: Vec::new(),
            jugadores: IndexMap::new(),
            anfitrion: None,
            anfitrion_ausente: None,
            bots_deseados: 6.0,
            siguiente_color: 0.0,
            nivel_bots: &NIVELES_BOT[0].1,
            campo_listo: None,
            reloj: 0.0,
            reloj_avisado: -9.0,
            malecon: None,
            navegacion: None,
            multitud: None,
            multitud_de: (DEFAULT_MAP_ID, DEFAULT_MAP_SEED),
            rutas_del_tick: 0,
            siguiente_desfase: 0,
            charla: Vec::new(),
            mensajes: 0.0,
            marcas: 0.0,
            botin: IndexMap::new(),
            siguiente_botin: 1.0,
            balas: balas_nuevas(),
            golpes: Golpes::new(),
            golpes_a_drones: IndexMap::new(),
            golpes_a_animales: IndexMap::new(),
            golpes_a_vehiculos: IndexMap::new(),
            remate: None,
            filos: IndexMap::new(),
            siguiente_filo: 0,
            empujados: IndexMap::new(),
            vehiculos: IndexMap::new(),
            siguiente_vehiculo: 1,
            paquetes: Paquetes::default(),
            tramos: Vec::new(),
            fauna: IndexMap::new(),
            siguiente_animal: 1,
            drones: IndexMap::new(),
            siguiente_dron: 1,
            proyectiles: IndexMap::new(),
            siguiente_proyectil: 1,
            areas: Vec::new(),
            siguiente_area: 1.0,
            antes_del_sensor: None,
            vehiculos_antes_del_sensor: IndexMap::new(),
            tormenta,
            dano_tormenta: 0.0,
            config_resurgimiento: RESURGIMIENTO_DE_FABRICA,
            config_equipos: EQUIPOS_DE_FABRICA,
            config_carrera: CARRERA_DE_FABRICA,
            config_bandera: BANDERA_DE_FABRICA,
            practica: false,
            campo_de_pruebas: false,
            tormenta_de_campo: false,
            munecos_puestos: false,
            en_el_tick: 0,
            carros_pedidos: Vec::new(),
            partida: None,
            numero_partida: 0.0,
            tirones: Default::default(),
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
            "player_melee_hands" => self.ir_a_punos(id, datos["hands"] == true),
            "player_throw_melee" => self.lanzar_el_filo(id, datos),
            "player_select_throwable" => self.elegir_lanzable(id, texto("type").unwrap_or("")),
            "player_detonate" => self.apretar_detonador(id),
            "player_reload" => self.recargar(id),
            "player_heal" => self.curar(id, texto("itemType").unwrap_or("medkit")),
            "player_drink" => self.tomar_bebida(id, texto("drink").unwrap_or("")),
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
            "zombie_buy" => {
                let (clase, cual) = (texto("kind").unwrap_or(""), texto("id").unwrap_or(""));
                self.comprar_en_zombis(id, clase, cual);
            }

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
            | "set_gun_game_config"
            | "set_ctf_config" => {
                if self.es_anfitrion(id) {
                    self.entrada_de_anfitrion(ev, datos)?;
                }
            }
            "set_time_of_day" => self.poner_la_hora(id, texto("timeOfDay")),
            "test_field_cmd" => self.orden_de_campo(id, datos)?,
            "drone_use" => self.usar_dron(id, texto("type").unwrap_or("")),
            "drone_input" => self.mover_dron(id, datos),
            "drone_fire" => self.disparar_dron(id, datos),
            "vehicle_enter" => {
                self.subir(id, texto("vehicleId").unwrap_or(""));
            }
            "vehicle_exit" => self.bajarse(id),
            "vehicle_seat" => self.cambiar_asiento(id),
            "vehicle_flip" => self.enderezar(id, texto("vehicleId").unwrap_or("")),
            "player_interact_attraction" => self.usar_atraccion(id, datos),
            "pick_fruit" => self.agarrar_fruta(id, datos["treeId"].as_f64()),
            "team_revive" => {
                let a = texto("targetId").unwrap_or("");
                self.pedir_reanimar(id, a, datos["active"] == true);
            }
            "practice_dummies_here" => self.traer_munecos(id),
            "dev_spawn_vehicle" => {
                self.pedir_carro(id, texto("type").unwrap_or(""), datos["ride"] == true);
            }
            "dev_grant_drone" => self.pedir_dron(id, texto("type").unwrap_or("")),
            "dev_teleport" => self.teletransportar(id, datos["x"].as_f64(), datos["z"].as_f64()),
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
            "set_ctf_config" => self.configurar_bandera(&datos["config"]),
            _ => {}
        }
        Ok(())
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
                // El de las rondas de Equipos sí corre, como en Node
                if !matches!(p.tipo, Tipo::Equipos(_)) {
                    p.acaba_en += TICK_MS;
                }
                if let Tipo::Zombis(z) = &mut p.tipo {
                    z.esperar(TICK_MS);
                }
            }
            self.avanzar_campo();
            self.avanzar_reloj();
        } else {
            self.mover_a_todos();
            if self.fase != Fase::Jugando {
                return; // la partida terminó en este tick
            }
        }
        self.avanzar_paquetes();
        self.avanzar_vehiculos();
        self.avanzar_explosivos();
        self.avanzar_filos();
        self.avanzar_empujados();
        self.avanzar_drones();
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

    /// Lo que se detiene mientras alguien arma el mapa: la gente, los bots, y el marcador o la zona.
    fn mover_a_todos(&mut self) {
        self.rutas_del_tick = NAV_PATHS_PER_TICK;
        self.avanzar_avion();
        self.avanzar_campo();
        self.avanzar_reloj();
        let participantes: Vec<String> = self.jugadores.keys().cloned().collect();
        self.en_el_tick = participantes.len();
        for id in &participantes {
            if let Some(i) = self.jugadores.get_index_of(id) {
                self.avanzar_participante(i);
            }
        }
        self.avanzar_multitud();
        self.avanzar_fauna();
        if self.partida.is_some() {
            self.avanzar_partida();
        } else {
            self.avanzar_tormenta(TICK_DT);
        }
    }

    /// Lo que hace el tick con quien está vivo: cura, recarga, botín, movimiento, empujones y respiración.
    fn avanzar_participante(&mut self, i: usize) {
        if !self.jugadores[i].en_juego() || self.jugadores[i].muneco {
            return;
        }
        self.estrenar_munecos(i);
        self.terminar_cura(i);
        self.avanzar_recarga(i);
        self.avanzar_bebida(i);
        self.recoger_al_pasar(i);
        if self.jugadores[i].zombi.is_some() {
            self.mover_zombi(i);
        } else if self.jugadores[i].es_bot {
            if self.jugadores[i].quieto {
                return;
            }
            self.mover_bot(i);
        } else {
            self.correr_pasos(i);
            self.avanzar_gesto(i);
            if self.jugadores[i].en_tierra() {
                self.llevar_en_atraccion(i);
                // En la cabina de la Luna del Río no lo empuja nadie
                if self.jugadores[i].cuerpo.riding_attraction.is_none() {
                    self.separar(i);
                }
            }
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let p = &mut self.jugadores[i];
        let c = &mut p.cuerpo;
        if c.state != player_state::PLANE {
            let suelo = mapa.terreno(c.x, c.z);
            if c.y < suelo {
                c.y = suelo;
                if c.vy < 0.0 {
                    c.vy = 0.0;
                }
                c.on_ground = true;
            }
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
