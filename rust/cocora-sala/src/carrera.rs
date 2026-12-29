//! El modo Carrera de armas (`server/room/gunGame.js`): todos contra todos en un escenario pequeño. Cada baja sube a quien
//! la hace al arma que sigue; el último nivel es el machete, y una baja con él gana. Si se acaba el tiempo, gana quien
//! vaya más adelante. Se reaparece como en el Resurgimiento.

use crate::combate::Atacante;
use crate::equipos::{Partida, Tipo};
use crate::paquetes::Paquetes;
use crate::sala::{Fase, NoEntra, Sala};
use crate::tormenta::{Tormenta, SIN_TORMENTA};
use cocora_math::{js, Mulberry32};
use cocora_rules::arma::arma;
use cocora_rules::carrera::{
    arma_del_nivel, gana_la_carrera, limpiar_config_carrera, orden_de_armas, puestos_de_carrera,
    Avance, ARMA_FINAL,
};
use cocora_rules::datos::{EQUIPOS_DE_FABRICA, RESPAWN_DELAY_MS};
use cocora_rules::equipos::ConfigEquipos;
use cocora_rules::grupos::{Inventario, Mapa};
use cocora_rules::resurgimiento::punto_de_reaparicion;
use indexmap::IndexMap;
use serde_json::{json, Map, Value};

/// `MAX_GUN_GAME_BOTS`
const MAX_BOTS_DE_CARRERA: usize = 11;

/// Lo de la Carrera de armas en `teamMatch`.
#[derive(Clone, Debug)]
pub struct Carrera {
    /// `config.players`
    participantes: f64,
    /// `order`
    orden: Vec<&'static str>,
    /// `levels`: el nivel de cada quien (quien no está va en el 0).
    pub niveles: IndexMap<String, usize>,
    /// `deaths`
    pub muertes: IndexMap<String, f64>,
    /// `winnerId`: quien mató con el machete. La partida termina en el tick que sigue.
    gana: Option<String>,
}

impl Carrera {
    /// `gunGameLevel(p)`
    fn nivel(&self, id: &str) -> usize {
        self.niveles.get(id).copied().unwrap_or(0)
    }
}

impl Partida {
    fn carrera(&self) -> Option<&Carrera> {
        match &self.tipo {
            Tipo::Carrera(c) => Some(c),
            _ => None,
        }
    }
}

impl Sala {
    /// `setGunGameConfig(raw)`
    pub(crate) fn configurar_carrera(&mut self, cruda: &Value) {
        if self.fase != Fase::Jugando {
            self.config_carrera = limpiar_config_carrera(cruda, &self.config_carrera);
            if self.fase == Fase::Sala {
                self.avisar_sala();
            }
        }
    }

    /// `prepareGunGameRoster(cfg)`: nadie tiene bando, y sin rivales entra al menos un bot.
    fn preparar_corredores(&mut self) {
        let config = self.config_carrera;
        self.dejar_la_practica();
        self.elegir_nivel_bots(&json!(config.bot_difficulty));
        self.jugadores.retain(|_, p| !p.es_bot);
        for p in self.jugadores.values_mut() {
            p.mirando = false;
            p.bando = None;
        }
        if config.fill_bots {
            while (self.jugadores.len() as f64) < config.players && self.sumar_corredor() {}
        }
        if self.jugadores.len() < 2 {
            self.sumar_corredor();
        }
    }

    /// `addBot()` de `prepareGunGameRoster`: `false` si ya no cabe otro.
    fn sumar_corredor(&mut self) -> bool {
        let Some(i) = self.crear_bot(MAX_BOTS_DE_CARRERA) else {
            return false;
        };
        self.jugadores[i].bot_de_equipo = true;
        true
    }

    /// `startGunGame()`
    pub(crate) fn empezar_carrera(&mut self) -> Result<(), NoEntra> {
        self.preparar_corredores();
        self.poner_mapa_siguiente(self.config_carrera.map_id);
        self.armar_mapa()?;
        let config = self.config_de_la_carrera();
        let mut azar = Mulberry32::new(js::to_uint32(self.seed * 7919.0 + self.ahora));
        let carrera = Carrera {
            participantes: self.config_carrera.players,
            orden: orden_de_armas(&mut azar),
            niveles: IndexMap::new(),
            muertes: IndexMap::new(),
            gana: None,
        };
        let dura = config.round_time_sec;
        self.partida = Some(Partida {
            acaba_en: self.ahora + dura * 1000.0,
            ..Partida::nueva(Tipo::Carrera(carrera), config, self.plano.bases)
        });
        self.tormenta = Tormenta::fija(SIN_TORMENTA, dura);
        self.sin_explosivos();
        self.sin_drones();
        self.paquetes = Paquetes::default();
        self.botin.clear();
        self.repartir_por_el_mapa();
        self.avisar_inicio();
        Ok(())
    }

    /// Cada uno en un punto de reaparición, lo más lejos posible de los ya puestos.
    fn repartir_por_el_mapa(&mut self) {
        let salidas = self.plano.salidas.clone();
        let puntos: Vec<[f64; 2]> = salidas.iter().map(|s| [s.x, s.z]).collect();
        let mut puestos = Vec::new();
        for i in 0..self.jugadores.len() {
            if self.jugadores[i].se_fue {
                continue;
            }
            let punto = punto_de_reaparicion(&puntos, &puestos, &[], None);
            self.empezar_ronda(
                i,
                salidas[punto.expect("el escenario no tiene spawnPoints")],
            );
            let c = &self.jugadores[i].cuerpo;
            puestos.push([c.x, c.z]);
        }
    }

    /// `applyGunGameLoadout(p)`: el arma de su nivel, con munición de sobra, y el machete.
    pub(crate) fn dar_arma_del_nivel(&mut self, i: usize) {
        let Some(carrera) = self.partida.as_ref().and_then(Partida::carrera) else {
            return;
        };
        let p = &mut self.jugadores[i];
        let id = arma_del_nivel(&carrera.orden, carrera.nivel(&p.id));
        p.blindaje = 0.0;
        p.accesorios.clear();
        p.bebidas.clear();
        p.efecto = None;
        p.recarga_hasta = 0.0;
        p.recarga_arma = None;
        let l = &mut p.lleva;
        l.armas = Inventario::default();
        l.throwables = Mapa::default();
        l.equipped = ARMA_FINAL;
        l.reserve_ammo = 0.0;
        l.medkits = 0.0;
        l.bandages = 2.0;
        l.shield = 0.0;
        l.full_arsenal = false;
        let Some(a) = arma(id).filter(|_| id != ARMA_FINAL) else {
            return;
        };
        let Some(ranura) = l.armas.get_mut(a.id) else {
            return;
        };
        ranura.unlocked = true;
        ranura.mag = a.mag_size;
        if a.own_reserve {
            ranura.reserve = js::max(8.0, a.mag_size * 4.0);
        }
        l.reserve_ammo = js::max(120.0, a.mag_size * 6.0);
        l.equipped = a.id;
    }

    /// `onGunGameDeath(victim, attacker, sourceName)`
    pub(crate) fn muerte_en_la_carrera(
        &mut self,
        victima: usize,
        atacante: Option<&Atacante>,
        causa: &str,
    ) {
        let v = &self.jugadores[victima];
        let (id, se_fue) = (v.id.clone(), v.se_fue);
        let rival = atacante.filter(|a| a.id != id && self.jugadores.contains_key(&a.id));
        let Some(p) = self.partida.as_mut().filter(|p| !p.acabada) else {
            return;
        };
        let Tipo::Carrera(c) = &mut p.tipo else {
            return;
        };
        *c.muertes.entry(id.clone()).or_insert(0.0) += 1.0;
        let mut sube = None;
        if let Some(a) = rival.filter(|_| c.gana.is_none()) {
            let nivel = c.nivel(&a.id);
            if gana_la_carrera(&c.orden, nivel, causa) {
                c.gana = Some(a.id.clone());
            } else if nivel + 1 < c.orden.len() {
                c.niveles.insert(a.id.clone(), nivel + 1);
                sube = Some(a);
            }
        }
        if let Some(a) = sube {
            self.subir_de_nivel(a);
        }
        if causa != "quit" && !se_fue {
            if let Some(p) = &mut self.partida {
                p.reaparecen.insert(id, self.ahora + RESPAWN_DELAY_MS);
            }
        }
        self.avisar_marcador();
    }

    /// `gunGameLevelUp(p)`: a quien está vivo le cambia el arma ya.
    fn subir_de_nivel(&mut self, quien: &Atacante) {
        let sigue = self.jugadores.get_index_of(&quien.id);
        let vivo = sigue.filter(|&i| !quien.salio && self.jugadores[i].vivo);
        if let Some(i) = vivo {
            self.cancelar_cura(i);
            self.dar_arma_del_nivel(i);
        }
        let Some(c) = self.partida.as_ref().and_then(Partida::carrera) else {
            return;
        };
        let nivel = c.nivel(&quien.id);
        let mut datos = json!({
            "playerId": quien.id,
            "playerName": quien.nombre,
            "level": nivel,
            "weapon": arma_del_nivel(&c.orden, nivel),
            "total": c.orden.len(),
        });
        if let Some(p) = vivo.map(|i| &self.jugadores[i]).filter(|p| !p.es_bot) {
            datos["loadout"] = p.lleva_puesto();
        }
        self.emitir("gun_game_level", datos);
    }

    /// `updateGunGame(dt, now)`
    pub(crate) fn avanzar_carrera(&mut self) {
        let Some(p) = self.partida.as_ref().filter(|p| !p.acabada) else {
            return;
        };
        if let Some(gana) = p.carrera().and_then(|c| c.gana.clone()) {
            self.terminar_carrera(Some(&gana));
            return;
        }
        self.tormenta.timer = js::max(0.0, (p.acaba_en - self.ahora) / 1000.0);
        if self.ahora >= p.acaba_en {
            self.terminar_carrera(None);
            return;
        }
        self.reaparecer_a_los_que_toca();
    }

    /// `finishGunGame(winner)`. Si quien ganó ya no está, cuenta como si se acabara el tiempo.
    pub(crate) fn terminar_carrera(&mut self, gana: Option<&str>) {
        let gana = gana.filter(|id| self.jugadores.contains_key(*id));
        let Some(p) = self.partida.as_mut().filter(|p| !p.acabada) else {
            return;
        };
        p.acabada = true;
        p.reaparecen.clear();
        let Tipo::Carrera(c) = &p.tipo else {
            return;
        };
        let total = c.orden.len();
        let avance = |p: &crate::jugador::Jugador| Avance {
            nivel: c.nivel(&p.id),
            bajas: p.bajas,
            muertes: c.muertes.get(&p.id).copied().unwrap_or(0.0),
        };
        let corren = self.jugadores.values().filter(|p| !p.mirando);
        let mut filas: Vec<_> = corren.map(|p| (p, avance(p))).collect();
        puestos_de_carrera(&mut filas, |(_, a)| *a);
        if let Some(i) = filas.iter().position(|(p, _)| Some(p.id.as_str()) == gana) {
            filas[..=i].rotate_right(1);
        }
        let primero = filas.first().map(|(p, _)| *p);
        let id = primero.map(|p| &p.id);
        let resultado = json!({
            "winnerId": id,
            "winnerName": primero.map_or("Nadie", |p| &p.nombre),
            "winnerKills": primero.map_or(0.0, |p| p.bajas),
            "ranking": filas.iter().enumerate().map(|(i, (p, _))| json!({
                "id": p.id,
                "name": p.nombre,
                "isBot": p.es_bot,
                "kills": p.bajas,
                "placement": i + 1,
            })).collect::<Vec<_>>(),
            "teams": {
                "kind": "gungame",
                "winner": null,
                "winnerId": id,
                "reason": if gana.is_some() { "knife" } else { "time" },
                "total": total,
                "standings": filas.iter().map(|(p, a)| json!({
                    "id": p.id,
                    "name": p.nombre,
                    "level": a.nivel,
                    "kills": a.bajas,
                    "deaths": a.muertes,
                })).collect::<Vec<_>>(),
            },
        });
        self.anunciar_final(resultado);
    }

    /// `serializeGunGame()`
    pub(crate) fn marcador_de_carrera(&self, p: &Partida, c: &Carrera) -> Value {
        let mut config = p.config.json();
        config["players"] = json!(c.participantes);
        config["durationSec"] = json!(p.config.round_time_sec);
        config["mapId"] = json!(self.map_id);
        let niveles: Map<String, Value> = { c.niveles.iter() }
            .map(|(id, &n)| (id.clone(), n.into()))
            .collect();
        let muertes: Map<String, Value> = { c.muertes.iter() }
            .map(|(id, &n)| (id.clone(), n.into()))
            .collect();
        json!({
            "kind": "gungame",
            "round": 1,
            "score": { "A": 0, "B": 0 },
            "config": config,
            "roundTimeLeftMs": js::max(0.0, p.acaba_en - self.ahora),
            "respawnAt": self.faltan_para_reaparecer(p),
            "order": c.orden,
            "levels": niveles,
            "deaths": muertes,
        })
    }

    /// `teamMatch.config`: la del modo Equipos con lo de la Carrera encima.
    fn config_de_la_carrera(&self) -> ConfigEquipos {
        let c = &self.config_carrera;
        ConfigEquipos {
            plane_drop: false,
            rounds_to_win: 1.0,
            round_time_sec: c.duration_sec,
            friendly_fire: false,
            revive: false,
            weapons: "gungame",
            loot: false,
            start_hp: 100.0,
            fill_bots: c.fill_bots,
            bot_difficulty: c.bot_difficulty,
            wildlife: false,
            ..EQUIPOS_DE_FABRICA
        }
    }
}
