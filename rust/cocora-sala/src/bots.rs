//! Los bots a pie (`server/room/bots.js`, `botLoot.js` y `botNav.js`): lo que recuerdan, adónde van y cómo caminan. Lo
//! que ven y cómo disparan está en `bots_ver.rs`; cubrirse, esquivar y el escudo, en `bots_tacticas.rs`; el salto del
//! avión, en `bots_aire.rs`; los vehículos, en `bots_conducir.rs`, y el agua del Gran Malecón, en `bots_agua.rs`.

use crate::botin::{es_arma_de_fuego, Contenido, Objeto, PESADAS};
use crate::bots_agua::{mojado, MetaSeca};
use crate::bots_conducir::Viaje;
use crate::bots_equipo::{Llegada, MetaDeEquipo, Rescate};
use crate::combate::Dano;
use crate::explosivos::LANZABLE;
use crate::fauna::cruce_del_rio;
use crate::jugador::Jugador;
use crate::sala::{Azar, Sala, TICK_DT};
use cocora_bots::{Guia, MultitudBots};
use cocora_map::escenarios::IdEscenario;
use cocora_map::rio::river_center_x;
use cocora_math::js;
use cocora_rules::arma::{arma, dano_por_caida, duracion_curacion};
use cocora_rules::caja::Entrada;
use cocora_rules::datos::{bot_ai_config, fall_damage_config, RANURAS_ARMAS};
use cocora_rules::grupos::{arma_del_grupo, Portador};
use cocora_rules::proteccion::escudo_levantado_con;
use cocora_rules::rayos::V3;
use cocora_sim::colision::{
    altura_flote, nadando_en, paso_fisico_personaje, profundidad_agua, sondear, Estorbo, Sonda,
};
use cocora_sim::config_datos::{
    heal_config, move_mode, player_state, swim_config, PLAYER_RADIUS, SHIELD_FRONT_SPEED,
};
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use indexmap::{IndexMap, IndexSet};
use std::f64::consts::PI;

/// `BOT_MAX_VOLUNTARY_DROP_M`: la caída que un bot nunca da a propósito.
const CAIDA_A_PROPOSITO_M: f64 = fall_damage_config::SEVERE_FALL_HEIGHT * 0.9;
/// `BOT_LEDGE_PROBE_M` y `BOT_LEDGE_PROBE_STEPS`: hasta dónde mira el borde y en cuántos puntos.
const BORDE_M: f64 = 0.8;
const BORDE_PUNTOS: u32 = 4;
/// `WHISKER_KEEP_MS`: cuánto mantiene el lado por el que esquiva.
const WHISKER_KEEP_MS: f64 = 600.0;
/// `WALK_AWAY_MS`: cuánto se aleja de algo a lo que no llega.
const WALK_AWAY_MS: f64 = 4500.0;
/// `NAV_REPATH_GOAL_M` y `NAV_REPATH_MS`: cuándo se pide otra ruta.
const NAV_REPATH_GOAL_M: f64 = 4.0;
const NAV_REPATH_MS: f64 = 1600.0;
const NAV_CORNER_REACHED_M: f64 = 0.5;
const NAV_CORNER_SLOW_M: f64 = 2.2;
const NAV_CORNER_SPEED: f64 = 3.6;
/// `NAV_PATHS_PER_TICK`
pub(crate) const NAV_PATHS_PER_TICK: u32 = 3;
/// `CHASE_PATIENCE_SEC` y `CHASE_PATIENCE_NAV_SEC`: sin acercarse a algo, cuándo desiste (sin malla y con ella).
const CHASE_PATIENCE_SEC: f64 = 3.0;
const CHASE_PATIENCE_NAV_SEC: f64 = 8.0;
const CHASE_PROGRESS_M: f64 = 1.0;
const CHASE_GAP_MS: f64 = 2000.0;
pub(crate) const CHASE_SKIP_MS: f64 = 25_000.0;

/// `normalizeAngle(angle)`
pub(crate) fn normalizar_angulo(mut a: f64) -> f64 {
    while a > PI {
        a -= PI * 2.0;
    }
    while a < -PI {
        a += PI * 2.0;
    }
    a
}

/// Lo último que vio de un enemigo (`lastSeen`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Visto {
    pub pos: V3,
    pub en: f64,
}

/// Cómo va persiguiendo algo (`chases`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Persecucion {
    pub mejor: f64,
    pub desde: f64,
    pub ultimo: f64,
    /// `skipUntil` (0: aún no desiste).
    pub dejar_hasta: f64,
}

/// El `ai` de un bot. En JavaScript muchos campos nacen al usarse: aquí empiezan en 0 o en `None`, que se leen igual.
#[derive(Clone, Debug, Default)]
pub struct Memoria {
    /// `wanderAngle`, `nextDecisionAt` y `strafeDir`
    pub paseo: f64,
    pub decide_en: f64,
    pub lado: f64,
    /// `spottedTargetId` y `spottedSince`
    pub fichado: Option<String>,
    pub fichado_en: f64,
    /// `nextVisionCheckAt` y `cachedTargetId`
    pub mira_en: f64,
    pub blanco: Option<String>,
    pub visto: Option<Visto>,
    /// `nextBurstAllowedAt`
    pub rafaga_en: f64,
    /// `stuckRefX`, `stuckRefZ` y `stuckTimer`
    pub atasco_ref: [f64; 2],
    pub atasco: f64,
    /// `evadeUntil` y `evadeYaw`
    pub esquiva_hasta: f64,
    pub esquiva_yaw: f64,
    /// `slideUntil` y `nextSlideAllowedAt`
    pub desliza_hasta: f64,
    pub desliza_en: f64,
    /// `whiskerSide` (0: ninguno) y `whiskerUntil`
    pub rodeo: f64,
    pub rodeo_hasta: f64,
    /// `awayUntil`
    pub aleja_hasta: f64,
    /// `chases`
    pub persigue: IndexMap<String, Persecucion>,
    /// `flankOffset`
    pub flanco: Option<f64>,
    /// `nextVehicleCheckAt`, `nextVehicleLookAt` y `vehicleTrip`
    pub vehiculo_en: f64,
    pub mira_vehiculo_en: f64,
    pub viaje: Option<Viaje>,
    /// `jumpDelay` y `targetPoint`: a los cuántos segundos de vuelo salta, y dónde quiere caer.
    pub salta_en: f64,
    pub destino: Option<[f64; 2]>,
    /// `deployT`: segundos con el arma emplazada.
    pub emplazado: f64,
    /// `coverGoal` y `coverUntil`
    pub cobertura: Option<[f64; 2]>,
    pub cobertura_hasta: f64,
    /// `dodged` y `nextDodgeCheckAt`
    pub esquivados: IndexSet<u64>,
    pub esquiva_en: f64,
    /// `nextShieldDecideAt` y `weaponBeforeShield`
    pub escudo_en: f64,
    pub antes_del_escudo: Option<&'static str>,
    /// `nextGrenadeAt` y `nextThrowAt`
    pub granada_en: f64,
    pub lanza_en: f64,
    /// `navPath`, `navIdx`, `navGoal` y `navRepathAt`
    pub ruta: Option<Vec<V3>>,
    pub esquina: usize,
    pub ruta_a: Option<[f64; 2]>,
    pub ruta_en: f64,
    /// `dryGoal`, `waterExit` y `waterExitUntil` (Gran Malecón)
    pub meta_seca: Option<MetaSeca>,
    pub orilla: Option<[f64; 2]>,
    pub orilla_hasta: f64,
    pub rescate: Rescate,
}

impl Memoria {
    /// El `ai` de `createFreshParticipant`: `orden`, cuántos bots nacieron antes (`nextBotStaggerIdx`).
    pub fn nueva(azar: &mut Azar, orden: usize) -> Memoria {
        let paseo = azar.pedir() * PI * 2.0;
        let lado = if azar.pedir() < 0.5 { -1.0 } else { 1.0 };
        Memoria {
            paseo,
            lado,
            mira_en: (orden % 8) as f64 * bot_ai_config::STAGGER_STEP_MS,
            ..Memoria::default()
        }
    }

    /// Lo que `resetForTeamRound` le borra a un bot.
    pub fn empezar_ronda(&mut self) {
        self.fichado = None;
        self.blanco = None;
        self.atasco = 0.0;
        self.esquiva_hasta = 0.0;
        self.desliza_hasta = 0.0;
        self.decide_en = 0.0;
        self.destino = None;
        self.rescate.empezar_ronda();
    }

    /// Lo que `startGame` le borra a un bot. El viaje en vehículo no: en Node, a quien murió al volante le queda el suyo.
    pub fn empezar_royale(&mut self) {
        self.salta_en = 0.0;
        self.destino = None;
        self.fichado = None;
        self.fichado_en = 0.0;
        self.atasco = 0.0;
        self.esquiva_hasta = 0.0;
        self.desliza_hasta = 0.0;
    }

    /// Lo que `respawnParticipant` le borra a un bot.
    pub fn olvidar_ruta(&mut self) {
        self.ruta = None;
        self.ruta_a = None;
        self.esquina = 0;
        self.ruta_en = 0.0;
    }

    pub fn soltar_cobertura(&mut self) {
        self.cobertura = None;
        self.cobertura_hasta = 0.0;
    }

    /// `hasGivenUp(ai, targetId, now)`
    fn desistio(&self, id: &str, ahora: f64) -> bool {
        self.persigue.get(id).is_some_and(|t| ahora < t.dejar_hasta)
    }

    /// `noteChase(ai, targetId, dist, now, patienceSec)`: `true` en el tick en que desiste.
    fn perseguir(&mut self, id: &str, dist: f64, ahora: f64, paciencia: f64) -> bool {
        let t = match self.persigue.get_mut(id) {
            Some(t) if t.dejar_hasta <= 0.0 => t,
            _ => {
                let t = Persecucion {
                    mejor: dist,
                    desde: ahora,
                    ultimo: ahora,
                    dejar_hasta: 0.0,
                };
                self.persigue.insert(id.to_string(), t);
                return false;
            }
        };
        if ahora - t.ultimo > CHASE_GAP_MS {
            t.desde += ahora - t.ultimo;
        }
        t.ultimo = ahora;
        if dist < t.mejor - CHASE_PROGRESS_M {
            t.mejor = dist;
            t.desde = ahora;
            return false;
        }
        if ahora - t.desde < paciencia * 1000.0 {
            return false;
        }
        t.dejar_hasta = ahora + CHASE_SKIP_MS;
        true
    }

    /// `chooseWhiskerYaw(desiredYaw, front, left, right, memo, now)`: por qué lado rodea lo que tiene enfrente.
    fn elegir_lado(&mut self, yaw: f64, izq: Sonda, der: Sonda, ahora: f64) -> f64 {
        let antes = if ahora < self.rodeo_hasta {
            self.rodeo
        } else {
            0.0
        };
        let (lado, abre) = lado_del_rodeo(antes, izq, der);
        if lado != antes {
            self.rodeo = lado;
            self.rodeo_hasta = ahora + WHISKER_KEEP_MS;
        }
        yaw + lado * abre
    }
}

/// Lo que decide `chooseWhiskerYaw`: el lado (1, izquierda) y cuánto se abre. `antes`: el que ya llevaba, o 0.
fn lado_del_rodeo(antes: f64, izq: Sonda, der: Sonda) -> (f64, f64) {
    let (tapa_izq, tapa_der) = (izq.bloqueada(), der.bloqueada());
    let sigue = antes != 0.0 && !(if antes > 0.0 { tapa_izq } else { tapa_der });
    let lado = if sigue {
        antes
    } else if !tapa_izq && tapa_der {
        1.0
    } else if !tapa_der && tapa_izq {
        -1.0
    } else if izq.dist >= der.dist {
        1.0
    } else {
        -1.0
    };
    (lado, if tapa_izq && tapa_der { 1.45 } else { 0.7 })
}

/// El enemigo que tiene a la vista: su puesto en la sala y a qué distancia estaba al mirarlo.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Enemigo {
    pub i: usize,
    pub dist: f64,
}

/// Adónde va y a qué velocidad (`desiredGoal` y `moveSpeed`).
#[derive(Clone, Copy, Debug)]
struct Marcha {
    meta: [f64; 2],
    rapidez: f64,
    /// `reviveArrive`: va hacia un compañero caído.
    llega: Option<Llegada>,
    /// `botDeploy`: quieto, con el arma emplazada.
    emplazado: bool,
    /// `malecon && !chaseSwimmer`: su meta queda en tierra firme y, si nada, busca la orilla.
    evita_agua: bool,
}

/// `steerWithWhiskers(entity, desiredYaw, lookDist, radius)` sin recordar el lado: hacia dónde seguir y si toca saltar.
pub(crate) fn rodear_sin_memoria(
    mapa: &mut dyn MapaFisico,
    en: V3,
    yaw: f64,
    mira: f64,
    radio: f64,
) -> (f64, bool) {
    let segura = fall_damage_config::SAFE_FALL_HEIGHT;
    let mut sonda = |yaw: f64| sondear(mapa, en, yaw, mira, segura, radio);
    let enfrente = sonda(yaw);
    if !enfrente.bloqueada() {
        return (yaw, false);
    }
    let (izquierda, derecha) = (sonda(yaw + 0.7), sonda(yaw - 0.7));
    let (lado, abre) = lado_del_rodeo(0.0, izquierda, derecha);
    let salta = enfrente.estorbo == Some(Estorbo::Escalon) && enfrente.dist < 1.8;
    (yaw + lado * abre, salta)
}

/// Hacia dónde da el paso (`moveYaw`, `moveSpeed` y `shouldJump`), y si es nadando (`botInSwimWater`).
#[derive(Clone, Copy, Debug)]
pub(crate) struct Paso {
    pub(crate) yaw: f64,
    pub(crate) rapidez: f64,
    pub(crate) salta: bool,
    pub(crate) nada: bool,
    /// El de la `Marcha`: en el borde del agua, no se tira.
    pub(crate) evita_agua: bool,
}

/// `botCanCarryGun(bot, type)` de un arma de fuego.
fn puede_cargar(l: &mut Portador, tipo: &str) -> bool {
    es_arma_de_fuego(tipo) && arma_del_grupo(l, tipo).is_none()
}

/// ¿Hay en el objeto (o dentro, si es una caja o un regalo) algo que sirva?
fn hay_dentro(o: &Objeto, mut sirve: impl FnMut(&str) -> bool) -> bool {
    match &o.contenido {
        Contenido::Caja(dentro) => dentro.iter().any(|e| {
            sirve(match e {
                Entrada::Arma { id, .. } => id,
                Entrada::Municion(_) => "ammo",
                Entrada::Botiquin(_) => "medkit",
                Entrada::Venda(_) => "bandage",
                _ => "",
            })
        }),
        Contenido::Regalo(dentro) => dentro.iter().any(|e| sirve(e.tipo)),
        Contenido::Nada => sirve(o.tipo),
    }
}

/// A qué distancia pelea con cada arma (`desiredRange`).
fn distancia_de_pelea(equipada: &str) -> f64 {
    match equipada {
        "fists" => 1.8,
        "shotgun" => 11.0,
        "revolver" => 18.0,
        "assault_rifle" => 28.0,
        "sniper" => 48.0,
        "hmg_m2" => 36.0,
        "javelin" => 50.0,
        "rocket_launcher" | "lmg_m60" => 30.0,
        _ => 24.0,
    }
}

impl Jugador {
    /// `bot.ai`
    pub(crate) fn ia(&self) -> &Memoria {
        self.ia.as_deref().expect("un bot sin memoria")
    }

    pub(crate) fn ia_mut(&mut self) -> &mut Memoria {
        self.ia.as_deref_mut().expect("un bot sin memoria")
    }

    pub(crate) fn pies(&self) -> V3 {
        [self.cuerpo.x, self.cuerpo.y, self.cuerpo.z]
    }

    /// Despega con esa velocidad.
    pub(crate) fn brincar(&mut self, vy: f64) {
        self.cuerpo.vy = vy;
        self.cuerpo.on_ground = false;
        self.pico_caida = self.cuerpo.y;
    }
}

impl Sala {
    /// `updateBot(bot, dt, now, allParticipants)`
    pub(crate) fn mover_bot(&mut self, i: usize) {
        match self.jugadores[i].cuerpo.state {
            player_state::PLANE => return self.esperar_el_salto(i),
            player_state::SKYDIVING | player_state::PARACHUTING => {
                return self.planear_al_destino(i);
            }
            _ if self.jugadores[i].abatido.is_some() => return self.arrastrar_bot(i),
            player_state::VEHICLE => return self.conducir(i),
            _ => {}
        }
        let ahora = self.ahora;
        self.abrir_y_curarse(i);
        let enemigo = self.buscar_enemigo(i);
        let p = &mut self.jugadores[i];
        p.apunta = enemigo.is_some() && p.lleva.equipped != "fists"; // se le ve apuntando, no en guardia baja
        self.esquivar_explosivos(i);
        let p = &mut self.jugadores[i];
        if p.cura_hasta > ahora && p.ia().cobertura.is_some() {
            p.ia_mut().soltar_cobertura();
        }

        let Some(marcha) = self.adonde_va(i, enemigo) else {
            return; // se acaba de subir a un vehículo
        };
        let paso = self.dirigir(i, marcha);
        let paso = self.acelerar(i, paso, enemigo.is_some());
        let antes = [self.jugadores[i].cuerpo.x, self.jugadores[i].cuerpo.z];
        self.caminar(i, paso);

        self.dejar_lanzador_vacio(i);
        self.sacar_o_guardar_escudo(i, enemigo);
        if !paso.nada {
            self.granada_a_quien_se_cubre(i, enemigo);
        }
        let p = &mut self.jugadores[i];
        match enemigo {
            Some(e) if p.vivo && !paso.nada && !p.cuerpo.is_swimming && p.cura_hasta <= ahora => {
                self.atacar(i, e);
            }
            _ => {
                let c = &mut p.cuerpo;
                let gira = normalizar_angulo(paso.yaw - c.yaw) * js::min(1.0, TICK_DT * 10.0);
                c.yaw = normalizar_angulo(c.yaw + gira);
            }
        }
        self.desatascar(i, marcha.emplazado, paso.yaw);

        let p = &mut self.jugadores[i];
        let c = &mut p.cuerpo;
        let camino = js::hypot(&[c.x - antes[0], c.z - antes[1]]) > 0.01;
        if camino {
            p.andar += TICK_DT * if paso.rapidez > 6.5 { 12.0 } else { 8.5 };
        }
        c.move_mode = if marcha.emplazado && c.on_ground {
            move_mode::DEPLOYED
        } else if c.is_sliding {
            move_mode::SLIDE
        } else if !c.on_ground {
            if c.vy > 0.6 {
                move_mode::JUMP
            } else {
                move_mode::FALL
            }
        } else if !camino {
            move_mode::IDLE
        } else if paso.rapidez > 6.5 {
            move_mode::SPRINT
        } else {
            move_mode::WALK
        };
    }

    /// Abre lo que tiene al lado y, si está herido y puede, empieza a curarse.
    fn abrir_y_curarse(&mut self, i: usize) {
        let p = &self.jugadores[i];
        if p.cura_hasta > 0.0 || !p.cuerpo.on_ground {
            return;
        }
        self.abrir_puertas_cerca(i);
        let p = &self.jugadores[i];
        let botiquin = p.hp < 60.0 && p.lleva.medkits > 0.0;
        let venda = p.hp < 75.0 && p.lleva.bandages > 0.0;
        if !botiquin && !venda {
            self.jugadores[i].ia_mut().soltar_cobertura();
            return;
        }
        if self.puede_curarse(i) {
            let item = if botiquin { "medkit" } else { "bandage" };
            let p = &mut self.jugadores[i];
            p.cura = Some(item);
            p.cura_hasta = self.ahora + duracion_curacion(item);
        }
    }

    /// La meta de este tick, por orden de urgencia: esquivar, cubrirse, la zona, el botín, el enemigo, buscar al otro
    /// bando, un vehículo o pasear. `None`: se acaba de subir a uno.
    fn adonde_va(&mut self, i: usize, enemigo: Option<Enemigo>) -> Option<Marcha> {
        let ia = self.jugadores[i].ia_mut();
        if enemigo.is_some() {
            ia.viaje = ia.viaje.take().filter(|v| v.conduce_desde.is_some());
        }
        let ahora = self.ahora;
        let t = self.tormenta;
        let p = &self.jugadores[i];
        let (c, ia) = (&p.cuerpo, p.ia());
        let aqui = [c.x, c.z];
        let fuera =
            js::hypot(&[c.x - t.centro[0], c.z - t.centro[1]]) > js::max(14.0, t.radio * 0.84);
        let esquiva = ahora < ia.esquiva_hasta;
        let necesita = p.lleva.equipped == "fists" || p.hp < 55.0 || p.lleva.reserve_ammo < 12.0;
        let mut meta = if esquiva {
            let (s, k) = (js::sin(ia.esquiva_yaw), js::cos(ia.esquiva_yaw));
            Some(([c.x + s * 12.0, c.z + k * 12.0], 7.8))
        } else if let Some(sitio) = ia.cobertura {
            Some((sitio, 7.6))
        } else if fuera {
            Some((self.por_el_rio(i, t.centro), 8.0))
        } else if ahora < ia.aleja_hasta && enemigo.is_none() {
            None // desistió de algo: sigue alejándose
        } else if necesita {
            self.botin_que_sirve(i, enemigo.is_some())
                .map(|m| (self.por_el_rio(i, m), 7.4))
        } else if enemigo.is_none() {
            self.botin_de_guerra(i)
                .map(|m| (self.por_el_rio(i, m), 7.0))
        } else {
            None
        };
        if let (None, Some(e)) = (meta, enemigo) {
            meta = Some(self.pelear_desde(i, e));
        }
        let mut llegada = None;
        if enemigo.is_some() {
            self.dejar_el_rescate(i);
        } else if !fuera {
            // Siempre se pregunta: levantar a un compañero va antes que lo demás, y buscar al rival gasta azar una vez
            match self.meta_de_equipo(i) {
                Some(MetaDeEquipo::Levantar {
                    meta: cuerpo,
                    rapidez,
                    llega,
                }) => {
                    meta = Some((cuerpo, rapidez));
                    llegada = llega;
                }
                Some(MetaDeEquipo::Buscar {
                    meta: rival,
                    rapidez,
                }) => meta = meta.or(Some((rival, rapidez))),
                None => {}
            }
        }
        let p = &self.jugadores[i];
        let (ia, rescata) = (p.ia(), llegada.is_some() || p.reviviendo.is_some());
        if enemigo.is_none() && !esquiva && ia.cobertura.is_none() && !rescata {
            let busca = ahora >= ia.aleja_hasta && (fuera || meta.is_none());
            if busca && ia.viaje.is_none() {
                self.planear_viaje(i, fuera);
            }
            let vehiculo = self.ir_por_el_vehiculo(i);
            if self.jugadores[i].sentado() {
                return None;
            }
            meta = vehiculo.map(|m| (m, 7.4)).or(meta);
        }
        let (meta, rapidez) = meta.unwrap_or_else(|| (self.pasear(i), 5.4));

        // La M2 con alguien a tiro: quieto y emplazado, y no dispara hasta montarla
        let p = &mut self.jugadores[i];
        let w = arma(p.lleva.equipped).filter(|w| w.deploy.is_some());
        let emplazado = w.zip(enemigo).is_some_and(|(w, e)| {
            p.cuerpo.on_ground
                && !p.cuerpo.is_swimming
                && !fuera
                && !esquiva
                && e.dist >= w.min_range.unwrap_or(0.0)
                && e.dist <= w.range * 0.9
        });
        let ia = p.ia_mut();
        ia.emplazado = if emplazado {
            ia.emplazado + TICK_DT
        } else {
            0.0
        };
        let evita_agua = self.evita_el_agua(i, enemigo.map(|e| e.i));
        let (meta, rapidez) = if emplazado {
            (aqui, 0.0)
        } else if evita_agua && rapidez > 0.0 {
            (self.meta_seca(i, meta), rapidez)
        } else {
            (meta, rapidez)
        };
        Some(Marcha {
            meta,
            rapidez,
            llega: llegada,
            emplazado,
            evita_agua,
        })
    }

    /// `resolveRiverCrossingWaypoint` desde el bot: en el Valle, el puente o el vado que toca antes de `meta`.
    pub(crate) fn por_el_rio(&self, i: usize, meta: [f64; 2]) -> [f64; 2] {
        let c = &self.jugadores[i].cuerpo;
        let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
        cruce_del_rio(mapa, [c.x, c.z], meta)
    }

    /// Sin arma, herido o sin balas: el botín más cercano que lo arregle. `None`, si no hay o acaba de desistir de él.
    fn botin_que_sirve(&mut self, i: usize, con_enemigo: bool) -> Option<[f64; 2]> {
        let ahora = self.ahora;
        let Jugador {
            cuerpo: c,
            lleva: l,
            hp,
            ia,
            ..
        } = &mut self.jugadores[i];
        let ia = ia.as_deref()?;
        let sin_arma = l.equipped == "fists";
        let sin_balas = l.reserve_ammo < 15.0;
        let botiquin = *hp < 65.0 && l.medkits < 3.0;
        let venda = *hp < 65.0 && l.bandages < 5.0;
        let mut mejor: Option<(&Objeto, f64)> = None;
        for o in self.botin.values() {
            if js::abs(o.y - c.y) > 4.0 || (o.tipo == "gift" && o.abierto) {
                continue;
            }
            let d = js::hypot(&[o.x - c.x, o.z - c.z]);
            if d >= mejor.map_or(85.0, |(_, d)| d) || ia.desistio(&o.id, ahora) {
                continue;
            }
            // (las bebidas no las recogen: ir por una es quedarse parado encima)
            if o.tipo == crate::bebidas::BEBIDA
                || (es_arma_de_fuego(o.tipo) && !puede_cargar(l, o.tipo))
            {
                continue;
            }
            let sirve = (sin_arma && hay_dentro(o, |t| puede_cargar(l, t)))
                || (botiquin && hay_dentro(o, |t| t == "medkit"))
                || (venda && hay_dentro(o, |t| t == "bandage"))
                || (sin_balas && hay_dentro(o, |t| t == "ammo"));
            if !sirve && (con_enemigo || matches!(o.tipo, "crate" | "gift")) {
                continue;
            }
            mejor = Some((o, d));
        }
        let (id, en) = mejor.map(|(o, _)| (o.id.clone(), [o.x, o.z]))?;
        (!self.desiste_de(i, &id, en)).then_some(en)
    }

    /// Sin nadie a la vista: lanzables, si no lleva, o un arma pesada que le quepa.
    fn botin_de_guerra(&mut self, i: usize) -> Option<[f64; 2]> {
        let ahora = self.ahora;
        let Jugador {
            cuerpo: c,
            lleva: l,
            ia,
            ..
        } = &mut self.jugadores[i];
        let ia = ia.as_deref()?;
        let con_lanzables = l.throwables.iter().any(|&(_, n)| n > 0.0);
        let mut mejor: Option<(&Objeto, f64)> = None;
        for o in self.botin.values() {
            if js::abs(o.y - c.y) > 4.0 || (o.tipo == "gift" && o.abierto) {
                continue;
            }
            let d = js::hypot(&[o.x - c.x, o.z - c.z]);
            if d >= mejor.map_or(45.0, |(_, d)| d) || ia.desistio(&o.id, ahora) {
                continue;
            }
            let mut quiere = |t: &str| {
                (t == LANZABLE && !con_lanzables)
                    || (PESADAS.contains(&t) && !l.armas.tiene(t) && puede_cargar(l, t))
            };
            // Lo de una caja no cuenta: solo lo suelto y lo de los regalos
            let sirve = match &o.contenido {
                Contenido::Regalo(dentro) => dentro.iter().any(|e| quiere(e.tipo)),
                _ => quiere(o.tipo),
            };
            if sirve {
                mejor = Some((o, d));
            }
        }
        let (id, en) = mejor.map(|(o, _)| (o.id.clone(), [o.x, o.z]))?;
        (!self.desiste_de(i, &id, en)).then_some(en)
    }

    /// `botGivesUpOn(bot, targetId, target, now)`: persigue algo; si lleva rato sin acercarse, se aleja y lo deja.
    pub(crate) fn desiste_de(&mut self, i: usize, id: &str, [x, z]: [f64; 2]) -> bool {
        let ahora = self.ahora;
        let paciencia = if self.navegacion.is_some() {
            CHASE_PATIENCE_NAV_SEC
        } else {
            CHASE_PATIENCE_SEC
        };
        let p = &mut self.jugadores[i];
        let (bx, bz) = (p.cuerpo.x, p.cuerpo.z);
        let dist = js::hypot(&[x - bx, z - bz]);
        let ia = p.ia_mut();
        if !ia.perseguir(id, dist, ahora, paciencia) {
            return false;
        }
        ia.paseo = js::atan2(bx - x, bz - z);
        ia.aleja_hasta = ahora + WALK_AWAY_MS;
        ia.decide_en = ia.aleja_hasta;
        true
    }

    /// Con un enemigo a la vista: se acerca hasta la distancia de su arma y, ahí, se mueve de lado.
    fn pelear_desde(&mut self, i: usize, e: Enemigo) -> ([f64; 2], f64) {
        let ahora = self.ahora;
        let o = &self.jugadores[e.i].cuerpo;
        let (ex, ez) = (o.x, o.z);
        let p = &mut self.jugadores[i];
        if e.dist > distancia_de_pelea(p.lleva.equipped) + 5.0 {
            return (self.por_el_rio(i, [ex, ez]), 7.2);
        }
        let (x, z) = (p.cuerpo.x, p.cuerpo.z);
        let ia = p.ia.as_deref_mut().expect("un bot sin memoria");
        if ahora > ia.decide_en {
            ia.lado = if self.azar.pedir() < 0.5 { -1.0 } else { 1.0 };
            ia.decide_en = ahora + 950.0 + self.azar.pedir() * 900.0;
        }
        let (dx, dz) = (ex - x, ez - z);
        let len = largo_o_uno(js::hypot(&[dx, dz]));
        let meta = [
            x + (-dz / len) * ia.lado * 8.0,
            z + (dx / len) * ia.lado * 8.0,
        ];
        (meta, 5.2)
    }

    /// Pasea: cada pocos segundos, un rumbo nuevo más o menos hacia el centro.
    fn pasear(&mut self, i: usize) -> [f64; 2] {
        let (ahora, t) = (self.ahora, self.tormenta);
        let p = &mut self.jugadores[i];
        let (x, z) = (p.cuerpo.x, p.cuerpo.z);
        let ia = p.ia_mut();
        if ahora > ia.decide_en {
            let al_centro = js::atan2(t.centro[0] - x, t.centro[1] - z);
            ia.paseo = al_centro + (self.azar.pedir() - 0.5) * 1.9;
            ia.decide_en = ahora + 2200.0 + self.azar.pedir() * 2000.0;
        }
        let meta = [x + js::sin(ia.paseo) * 24.0, z + js::cos(ia.paseo) * 24.0];
        self.por_el_rio(i, meta)
    }

    /// Hacia dónde da el paso para llegar a la meta: la multitud de Detour, la ruta de la malla o su sonda.
    fn dirigir(&mut self, i: usize, marcha: Marcha) -> Paso {
        let [mx, mz] = marcha.meta;
        let mut rapidez = marcha.rapidez;
        let evita_agua = marcha.evita_agua;
        let orilla = self.salir_a_tierra(i, marcha);
        let [x, y, z] = self.jugadores[i].pies();
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let en_malecon = matches!(mapa, MapaJugable::Malecon(_));
        let nada = nadando_en(mapa, x, y, z);
        let mut esquina = None;
        if self.navegacion.is_some() {
            let meta = [mx, self.piso_de_la_meta(i, marcha.meta), mz];
            // Con la multitud frena por la distancia al cuerpo; con la ruta, solo en su último tramo
            let con_freno = marcha.llega.map_or(rapidez, |l| l.frenar(rapidez));
            let guia = { !nada }.then(|| self.guiar_con_la_multitud(i, meta, con_freno));
            if let Some(guia) = guia.flatten() {
                return self.seguir_guia(i, guia, evita_agua);
            }
            esquina = self.siguiente_esquina(i, meta);
        }
        let hacia = esquina.map_or(marcha.meta, |(en, _)| en);
        let lejos = js::hypot(&[hacia[0] - x, hacia[1] - z]);
        if let Some(llega) = marcha.llega.filter(|_| self.ultimo_tramo(i, esquina)) {
            rapidez = llega.frenar(rapidez);
        }
        // Frena al llegar a una esquina para no pasarse ni cortar por el borde de una escalera
        if esquina.is_some_and(|(_, ultima)| !ultima) && lejos < NAV_CORNER_SLOW_M {
            rapidez = js::min(rapidez, NAV_CORNER_SPEED);
        }
        // Con ruta, la sonda solo mira hasta la próxima esquina
        let mira = if esquina.is_some() {
            js::max(0.8, js::min(1.6, lejos))
        } else {
            3.4
        };
        if let Some([ox, oz]) = orilla {
            // Recto contra el muro: rodeándolo no llegaba a trepar
            return Paso {
                yaw: js::atan2(ox - x, oz - z),
                rapidez,
                salta: false,
                nada,
                evita_agua,
            };
        }
        let yaw = if nada && !en_malecon && self.jugadores[i].aliento < 55.0 {
            // Sin aliento, a la orilla más cercana
            js::atan2(if x >= river_center_x(z) { 48.0 } else { -48.0 }, 0.0)
        } else {
            js::atan2(hacia[0] - x, hacia[1] - z)
        };
        let (yaw, salta) = self.rodear(i, yaw, mira);
        Paso {
            yaw,
            rapidez,
            salta,
            nada,
            evita_agua,
        }
    }

    /// En el Malecón, antes de dar el paso: nadando, trepa o dice a qué orilla va; en tierra, sale del andén del muro.
    fn salir_a_tierra(&mut self, i: usize, marcha: Marcha) -> Option<[f64; 2]> {
        let [x, y, z] = self.jugadores[i].pies();
        let m = self.mapa_malecon()?;
        if !nadando_en(m, x, y, z) {
            if self.jugadores[i].cuerpo.on_ground {
                self.dejar_el_anden(i);
            }
            return None;
        }
        if !marcha.evita_agua {
            return None;
        }
        self.salir_del_agua(i, marcha.meta)
    }

    /// El paso que pide la multitud: se corrige si algo que no está en la malla lo frena o si enfrente hay un vacío.
    pub(crate) fn seguir_guia(&mut self, i: usize, guia: Guia, evita_agua: bool) -> Paso {
        let (mut yaw, rapidez) = (guia.yaw, guia.velocidad);
        let mut salta = false;
        if guia.bloqueado {
            (yaw, salta) = self.rodear(i, guia.yaw, 1.6);
        } else if rapidez > 0.5 {
            let enfrente = self.sondear(i, yaw, 1.8);
            if enfrente.estorbo == Some(Estorbo::Caida) {
                (yaw, _) = self.rodear(i, guia.yaw, 1.8);
            } else {
                salta = enfrente.estorbo == Some(Estorbo::Escalon) && enfrente.dist < 1.8;
            }
        }
        Paso {
            yaw,
            rapidez,
            salta,
            nada: false,
            evita_agua,
        }
    }

    /// `botGoalFloorY(bot, goal)`: a qué altura está la meta. En el barco, la de quien o lo que está ahí.
    fn piso_de_la_meta(&mut self, i: usize, [x, z]: [f64; 2]) -> f64 {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        if mapa.map_id() != IdEscenario::Carguero.map_id() {
            return mapa.terreno(x, z);
        }
        let ahi = |ox: f64, oz: f64| js::abs(ox - x) < 0.6 && js::abs(oz - z) < 0.6;
        let gente = self.jugadores.values().enumerate();
        let mut alguien = gente.filter(|&(k, p)| k != i && p.vivo && ahi(p.cuerpo.x, p.cuerpo.z));
        if let Some((_, p)) = alguien.next() {
            return p.cuerpo.y;
        }
        if let Some(o) = self.botin.values().find(|o| ahi(o.x, o.z)) {
            return o.y;
        }
        let y = self.jugadores[i].cuerpo.y;
        mapa.piso_bajo(x, y, z)
    }

    /// `botCrowdFor(nav)`: la misma mientras no cambie la malla.
    fn multitud(&mut self) -> Option<&mut MultitudBots> {
        let malla = self.navegacion.as_ref()?.malla();
        let mapa = (self.map_id, self.seed);
        if self.multitud_de != mapa {
            self.multitud = None;
            self.multitud_de = mapa;
        }
        let nueva = || MultitudBots::nueva(malla.clone());
        Some(self.multitud.get_or_insert_with(nueva))
    }

    /// Lo que pide la multitud de Detour para llegar a `meta`; `None`, si va quieto o no tiene sitio en ella.
    pub(crate) fn guiar_con_la_multitud(
        &mut self,
        i: usize,
        meta: V3,
        rapidez: f64,
    ) -> Option<Guia> {
        if rapidez <= 0.0 {
            return None;
        }
        let ahora = self.ahora;
        let (id, pies) = (self.jugadores[i].id.clone(), self.jugadores[i].pies());
        self.multitud()?.guiar(&id, pies, meta, rapidez, ahora)
    }

    /// `updateBotCrowd(dt, now)`
    pub(crate) fn avanzar_multitud(&mut self) {
        if let Some(m) = self.multitud() {
            m.avanzar(TICK_DT);
        }
    }

    /// `nextNavWaypoint(ai, bot, goal, now, nav, groundY, budget, random)`: la próxima esquina de la ruta, o la meta
    /// (`true`) si ya las pasó todas; `None` si no hay ruta.
    pub(crate) fn siguiente_esquina(&mut self, i: usize, meta: V3) -> Option<([f64; 2], bool)> {
        let ahora = self.ahora;
        let nav = self.navegacion.as_mut()?;
        let p = &mut self.jugadores[i];
        let pies = p.pies();
        let ia = p.ia_mut();
        let cambio = ia
            .ruta_a
            .is_none_or(|[gx, gz]| js::hypot(&[meta[0] - gx, meta[2] - gz]) > NAV_REPATH_GOAL_M);
        if (cambio || ahora >= ia.ruta_en) && self.rutas_del_tick > 0 {
            self.rutas_del_tick -= 1;
            ia.ruta = nav.ruta(pies, meta);
            ia.esquina = 1; // la 0 es de donde sale
            ia.ruta_a = Some([meta[0], meta[2]]);
            ia.ruta_en = ahora + NAV_REPATH_MS + self.azar.pedir() * 500.0;
        }
        let ruta = ia.ruta.as_ref()?;
        while let Some(e) = ruta.get(ia.esquina) {
            if js::hypot(&[e[0] - pies[0], e[2] - pies[2]]) >= NAV_CORNER_REACHED_M {
                return Some(([e[0], e[2]], false));
            }
            ia.esquina += 1;
        }
        Some(([meta[0], meta[2]], true))
    }

    /// `isFinalNavLeg(ai, waypoint, goal)`: va por el último tramo de su ruta, o directo.
    fn ultimo_tramo(&self, i: usize, esquina: Option<([f64; 2], bool)>) -> bool {
        let ia = self.jugadores[i].ia();
        let ruta = ia.ruta.as_ref().filter(|r| !r.is_empty());
        esquina.is_none_or(|(_, ultima)| ultima) || ruta.is_some_and(|r| ia.esquina + 1 >= r.len())
    }

    /// `senseObstacleAhead` desde el bot.
    fn sondear(&mut self, i: usize, yaw: f64, hasta: f64) -> Sonda {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let pies = self.jugadores[i].pies();
        let segura = fall_damage_config::SAFE_FALL_HEIGHT;
        sondear(mapa, pies, yaw, hasta, segura, PLAYER_RADIUS)
    }

    /// `steerWithWhiskers(entity, desiredYaw, lookDist, radius, memo, now)`: por dónde rodear lo que hay enfrente y si
    /// toca saltar.
    pub(crate) fn rodear(&mut self, i: usize, yaw: f64, mira: f64) -> (f64, bool) {
        let enfrente = self.sondear(i, yaw, mira);
        if !enfrente.bloqueada() {
            return (yaw, false);
        }
        let izquierda = self.sondear(i, yaw + 0.7, mira);
        let derecha = self.sondear(i, yaw - 0.7, mira);
        let ahora = self.ahora;
        let ia = self.jugadores[i].ia_mut();
        (
            ia.elegir_lado(yaw, izquierda, derecha, ahora),
            enfrente.estorbo == Some(Estorbo::Escalon) && enfrente.dist < 1.8,
        )
    }

    /// Salto, deslizamiento o nado, lo que frenan la cura y el escudo, y el borde al que no se tira.
    fn acelerar(&mut self, i: usize, mut paso: Paso, con_enemigo: bool) -> Paso {
        let ahora = self.ahora;
        let p = &mut self.jugadores[i];
        if paso.salta && p.cuerpo.on_ground && !paso.nada {
            p.brincar(7.6);
        }
        let en_suelo = p.cuerpo.on_ground;
        let ia = p.ia.as_deref_mut().expect("un bot sin memoria");
        if self.nivel_bots.id == "hard"
            && en_suelo
            && !paso.nada
            && paso.rapidez > 7.0
            && ahora > ia.desliza_en
            && con_enemigo
            && self.azar.pedir() < 0.02
        {
            ia.desliza_hasta = ahora + 850.0;
            ia.desliza_en = ahora + 4500.0;
        }
        p.cuerpo.is_sliding =
            !paso.nada && p.cura_hasta <= ahora && ahora < ia.desliza_hasta && en_suelo;
        if paso.nada {
            paso.rapidez = if paso.rapidez > 6.5 {
                swim_config::SWIM_SPRINT_SPEED
            } else {
                swim_config::SWIM_SPEED
            };
        } else if p.cuerpo.is_sliding {
            paso.rapidez = 10.5;
        }
        if p.cura_hasta > ahora {
            paso.rapidez *= heal_config::MOVE_SPEED_MULT;
        } else if p.lleva.shield > 0.0
            && !p.cuerpo.is_prone
            && escudo_levantado_con(p.lleva.equipped)
        {
            paso.rapidez *= SHIELD_FRONT_SPEED;
        }
        if !paso.nada && paso.rapidez > 0.0 && self.frena_en_el_borde(i, paso) {
            paso.rapidez = 0.0;
        }
        paso
    }

    /// ¿El paso lo lleva a una caída casi mortal o, en el Malecón, al agua? Mira varios puntos: las gradas tienen huecos
    /// entre un tramo y otro.
    fn frena_en_el_borde(&mut self, i: usize, paso: Paso) -> bool {
        let p = &self.jugadores[i];
        let [x, y, z] = p.pies();
        let desde = if p.cuerpo.on_ground {
            y
        } else {
            js::max(y, p.pico_caida)
        };
        for s in 1..=BORDE_PUNTOS {
            let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
            let d = (f64::from(s) / f64::from(BORDE_PUNTOS)) * BORDE_M;
            let (px, pz) = (x + js::sin(paso.yaw) * d, z + js::cos(paso.yaw) * d);
            let piso = mapa.piso_bajo(px, y + 1.0, pz);
            if desde - piso > CAIDA_A_PROPOSITO_M
                && profundidad_agua(mapa, px, pz) <= swim_config::SWIM_DEPTH
            {
                return true;
            }
            if paso.evita_agua && self.mapa_malecon().is_some_and(|m| mojado(m, px, pz)) {
                self.no_tirarse(i);
                return true;
            }
        }
        false
    }

    /// Da el paso, se separa de los demás y, si venía cayendo, recibe el golpe.
    pub(crate) fn caminar(&mut self, i: usize, paso: Paso) {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let p = &mut self.jugadores[i];
        let (pisaba, alto) = (p.cuerpo.on_ground, p.alto());
        paso_fisico_personaje(
            mapa,
            &mut p.cuerpo,
            js::sin(paso.yaw) * paso.rapidez,
            js::cos(paso.yaw) * paso.rapidez,
            TICK_DT,
            if paso.nada { 0.0 } else { 22.0 },
            PLAYER_RADIUS,
            alto,
        );
        self.separar(i);
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let p = &mut self.jugadores[i];
        let c = &mut p.cuerpo;
        if paso.nada {
            c.y = altura_flote(mapa, c.x, c.z);
            c.vy = 0.0;
            c.on_ground = true;
        }
        if !c.on_ground {
            p.pico_caida = if pisaba {
                c.y
            } else {
                js::max(p.pico_caida, c.y)
            };
            return;
        }
        let cayo = p.pico_caida - c.y;
        p.pico_caida = c.y;
        if pisaba || profundidad_agua(mapa, c.x, c.z) > swim_config::SWIM_DEPTH {
            return;
        }
        let golpe = dano_por_caida(cayo);
        if golpe > 0.0 {
            self.danar(i, golpe, Dano::de("fall"));
        }
    }

    /// Con el lanzador sin un solo cohete, cambia al arma que más daño haga de las que puede disparar.
    fn dejar_lanzador_vacio(&mut self, i: usize) {
        let ahora = self.ahora;
        let p = &mut self.jugadores[i];
        let l = &mut p.lleva;
        let propia = |id: &str| arma(id).is_some_and(|w| w.own_reserve);
        let vacio = l
            .armas
            .get(l.equipped)
            .is_some_and(|r| r.mag <= 0.0 && r.reserve <= 0.0);
        if !propia(l.equipped) || !vacio || p.recarga_hasta > ahora {
            return;
        }
        let mut mejor = "fists";
        for id in RANURAS_ARMAS.into_iter().filter(|id| *id != LANZABLE) {
            let Some(r) = l.armas.get(id).filter(|r| r.unlocked && id != l.equipped) else {
                continue;
            };
            if propia(id) && r.mag + r.reserve <= 0.0 {
                continue;
            }
            let dano = |id: &str| arma(id).map_or(0.0, |w| w.damage);
            if mejor == "fists" || dano(id) > dano(mejor) {
                mejor = id;
            }
        }
        l.equipped = mejor;
    }

    /// Si en 1,2 s casi no avanzó, brinca y sale hacia un lado.
    fn desatascar(&mut self, i: usize, emplazado: bool, yaw: f64) {
        let ahora = self.ahora;
        let p = &mut self.jugadores[i];
        let aqui = [p.cuerpo.x, p.cuerpo.z];
        let ia = p.ia_mut();
        if emplazado {
            ia.atasco = 0.0;
            ia.atasco_ref = aqui;
        }
        ia.atasco += TICK_DT;
        if ia.atasco < 1.2 {
            return;
        }
        let avance = js::hypot(&[aqui[0] - ia.atasco_ref[0], aqui[1] - ia.atasco_ref[1]]);
        ia.atasco_ref = aqui;
        ia.atasco = 0.0;
        if avance >= 0.45 {
            return;
        }
        let lado = if self.azar.pedir() < 0.5 { 1.0 } else { -1.0 };
        ia.esquiva_yaw = normalizar_angulo(yaw + (0.5 + self.azar.pedir() * 0.25) * PI * lado);
        ia.esquiva_hasta = ahora + 1200.0;
        ia.paseo = ia.esquiva_yaw;
        ia.ruta_en = 0.0;
        if p.cuerpo.on_ground {
            p.brincar(7.8);
        }
    }
}

/// `len || 1`
pub(crate) fn largo_o_uno(x: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        1.0
    } else {
        x
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::jugador::Punto;
    use cocora_map::escenarios::Escenario;
    use cocora_rayos::Campo;
    use cocora_sim::mapa::MapaJugable;

    /// Un bot con el lanzacohetes en la mano, sin cohetes, y estas otras armas.
    fn con_lanzador_vacio(otras: &[&str]) -> Sala {
        let mut sala = Sala::nueva(1, 0.0);
        let i = sala.crear_bot(1).expect("cabe un bot");
        let l = &mut sala.jugadores[i].lleva;
        for id in otras {
            l.armas.get_mut(id).expect("un arma").unlocked = true;
        }
        let lanzador = l.armas.get_mut("rocket_launcher").expect("un arma");
        (lanzador.unlocked, lanzador.mag, lanzador.reserve) = (true, 0.0, 0.0);
        l.equipped = "rocket_launcher";
        sala
    }

    // En las partidas grabadas los bots mueren antes de gastar los siete cohetes del arsenal
    #[test]
    fn sin_cohetes_saca_la_que_mas_dano_hace() {
        for (otras, queda) in [
            (&["pistol", "sniper", "assault_rifle"][..], "sniper"),
            (&["assault_rifle", "pistol"], "pistol"),
            (&["javelin"], "fists"), // también vacío
            (&[], "fists"),
        ] {
            let mut sala = con_lanzador_vacio(otras);
            sala.dejar_lanzador_vacio(0);
            assert_eq!(sala.jugadores[0].lleva.equipped, queda, "{otras:?}");
        }
    }

    #[test]
    fn con_un_cohete_o_recargando_no_cambia() {
        let mut sala = con_lanzador_vacio(&["sniper"]);
        sala.jugadores[0].recarga_hasta = 1.0;
        sala.dejar_lanzador_vacio(0);
        assert_eq!(sala.jugadores[0].lleva.equipped, "rocket_launcher");

        sala.jugadores[0].recarga_hasta = 0.0;
        sala.jugadores[0]
            .lleva
            .armas
            .get_mut("rocket_launcher")
            .expect("un arma")
            .reserve = 1.0;
        sala.dejar_lanzador_vacio(0);
        assert_eq!(sala.jugadores[0].lleva.equipped, "rocket_launcher");
    }

    /// Un bot en el suelo, en el origen.
    fn con_un_bot() -> Sala {
        let mut sala = Sala::nueva(1, 0.0);
        let i = sala.crear_bot(1).expect("cabe un bot");
        let c = &mut sala.jugadores[i].cuerpo;
        (c.x, c.y, c.z) = (0.0, 0.0, 0.0);
        sala
    }

    #[test]
    fn deja_25_s_lo_que_no_alcanza() {
        let mut sala = con_un_bot();
        let ia = sala.jugadores[0].ia_mut();
        assert!(!ia.perseguir("loot_1", 9.0, 0.0, 1.0));
        assert!(ia.perseguir("loot_1", 9.0, 1000.0, 1.0));
        assert!(ia.desistio("loot_1", 25_999.0));
        assert!(!ia.desistio("loot_1", 26_000.0));
    }

    // En Resurgimiento no hay lanzables en el suelo, salvo con el arsenal, y con el arsenal los bots ya los llevan
    #[test]
    fn sin_enemigos_va_por_lo_que_no_lleva() {
        let en = [10.0, 0.0];
        for (tipo, lanzables, va) in [
            (LANZABLE, 0.0, true),
            (LANZABLE, 1.0, false),
            ("lmg_m60", 1.0, true),
            ("pistol", 0.0, false),
        ] {
            let mut sala = con_un_bot();
            sala.jugadores[0]
                .lleva
                .throwables
                .poner("v2:granada-humo", lanzables);
            let [x, z] = en;
            sala.crear_objeto(tipo, Punto { x, y: 0.0, z }, true, None);
            assert_eq!(
                sala.botin_de_guerra(0),
                va.then_some(en),
                "{tipo}, {lanzables}"
            );
        }
        let mut sala = con_un_bot();
        let m60 = sala.jugadores[0].lleva.armas.get_mut("lmg_m60");
        m60.expect("un arma").unlocked = true;
        sala.crear_objeto("lmg_m60", Punto::en([10.0, 0.0, 0.0]), true, None);
        assert_eq!(sala.botin_de_guerra(0), None, "ya la tiene");
    }

    // Ningún bot de las partidas grabadas llega a un borde con la multitud guiándolo. El rumbo sale de
    // `steerWithWhiskers` de Node en ese mismo punto, lo alto del barco del Carguero
    #[test]
    fn la_multitud_no_lo_tira_al_vacio() {
        let mut sala = Sala::nueva(1, 0.0);
        sala.map_id = "carguero";
        let mapa = Escenario::generar(IdEscenario::Carguero, 1.0);
        sala.campo = Some(Campo::de_mapa(MapaJugable::Escenario(Box::new(mapa))));
        let i = sala.crear_bot(1).expect("cabe un bot");
        let c = &mut sala.jugadores[i].cuerpo;
        (c.x, c.y, c.z) = (13.0, 22.345, -52.0);
        let guia = Guia {
            yaw: std::f64::consts::FRAC_PI_2,
            velocidad: 5.0,
            bloqueado: false,
        };
        let paso = sala.seguir_guia(i, guia, false);
        assert_eq!((paso.yaw, paso.salta), (3.0207963267948967, false));
    }
}
