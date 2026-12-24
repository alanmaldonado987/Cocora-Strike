//! El modo Resurgimiento (`server/room/resurgence.js`): dos bandos en un escenario pequeño, quien cae reaparece y gana
//! el bando con más bajas al acabarse el tiempo.

use crate::combate::Atacante;
use crate::equipos::BANDOS;
use crate::jugador::{armas_json, Jugador};
use crate::sala::{Fase, NoEntra, Sala, Tormenta};
use cocora_map::consultas::ConsultasMapa;
use cocora_math::js;
use cocora_rules::caja::contenido_de_caja;
use cocora_rules::datos::{EQUIPOS_DE_FABRICA, RESPAWN_DELAY_MS};
use cocora_rules::equipos::{son_aliados, Bando};
use cocora_rules::rayos::hay_vision;
use cocora_rules::resurgimiento::{
    ganador_resurgimiento, limpiar_config_resurgimiento, punto_de_reaparicion,
};
use indexmap::IndexMap;
use serde_json::{json, Map, Value};

/// `NO_STORM_RADIUS`: una zona más grande que el escenario.
const SIN_TORMENTA: f64 = 5000.0;
/// `EYE`: alto de los ojos de quien podría ver aparecer a alguien.
const OJOS: f64 = 1.5;
/// `MAX_RESURGENCE_DEATH_CRATES`
const MAX_CAJAS_DE_CAIDOS: usize = 20;

/// `teamMatch` de tipo `'resurgence'`. `score` y `deaths` van por `Bando`.
#[derive(Clone, Debug)]
pub struct Partida {
    pub bajas: [f64; 2],
    pub muertes: [f64; 2],
    /// `roundEndsAt`
    pub acaba_en: f64,
    /// `respawnAt`: quién reaparece y cuándo.
    pub reaparecen: IndexMap<String, f64>,
    /// `deathCrates`
    pub cajas: Vec<String>,
    /// `ended`
    pub acabada: bool,
}

/// `{ A: …, B: … }`
fn por_bando(v: [f64; 2]) -> Value {
    json!({ "A": v[0], "B": v[1] })
}

/// `TEAMS[t].label`
fn etiqueta(b: Bando) -> &'static str {
    match b {
        Bando::A => "Amarillo",
        Bando::B => "Azul",
    }
}

impl Sala {
    /// `setResurgenceConfig(raw)`
    pub(crate) fn configurar_resurgimiento(&mut self, cruda: &Value) {
        if self.fase != Fase::Jugando {
            self.config_resurgimiento =
                limpiar_config_resurgimiento(cruda, &self.config_resurgimiento);
            if self.fase == Fase::Sala {
                self.avisar_sala();
            }
        }
    }

    /// `startResurgence()`
    pub(crate) fn empezar_resurgimiento(&mut self) -> Result<(), NoEntra> {
        self.preparar_bandos();
        self.poner_mapa_siguiente(self.config_resurgimiento.map_id);
        self.armar_mapa()?;
        let dura = self.config_resurgimiento.duration_sec;
        self.partida = Some(Partida {
            bajas: [0.0; 2],
            muertes: [0.0; 2],
            acaba_en: self.ahora + dura * 1000.0,
            reaparecen: IndexMap::new(),
            cajas: Vec::new(),
            acabada: false,
        });
        self.tormenta = Tormenta {
            x: 0.0,
            z: 0.0,
            radio: SIN_TORMENTA,
            timer: dura,
        };
        self.sin_explosivos();
        for p in self.jugadores.values_mut() {
            p.con_drones = true; // resetDrones()
        }
        self.botin_inicial();
        self.filtrar_botin();
        self.poner_en_bases();
        self.avisar_inicio();
        Ok(())
    }

    /// `updateResurgence(dt, now)`
    pub(crate) fn avanzar_resurgimiento(&mut self) {
        let Some(p) = self.partida.as_mut().filter(|p| !p.acabada) else {
            return;
        };
        self.tormenta.timer = js::max(0.0, (p.acaba_en - self.ahora) / 1000.0);
        if self.ahora >= p.acaba_en {
            self.terminar_resurgimiento();
            return;
        }
        let tocan: Vec<String> = p
            .reaparecen
            .iter()
            .filter(|(_, &cuando)| self.ahora >= cuando)
            .map(|(id, _)| id.clone())
            .collect();
        for id in tocan {
            let i = self.jugadores.get_index_of(&id);
            match i.filter(|&i| !self.jugadores[i].se_fue && !self.jugadores[i].vivo) {
                Some(i) => self.reaparecer(i),
                None => {
                    if let Some(p) = &mut self.partida {
                        p.reaparecen.shift_remove(&id);
                    }
                }
            }
        }
    }

    /// `onResurgenceDeath(victim, attacker, sourceName)`
    pub(crate) fn muerte_en_resurgimiento(
        &mut self,
        victima: usize,
        atacante: Option<&Atacante>,
        causa: &str,
    ) {
        let Some(p) = self.partida.as_mut().filter(|p| !p.acabada) else {
            return;
        };
        let v = &self.jugadores[victima];
        if let Some(b) = v.bando {
            p.muertes[b as usize] += 1.0;
        }
        let enemigo = atacante.filter(|a| a.id != v.id && !son_aliados(a.ficha(), v.ficha()));
        if let Some(b) = enemigo.and_then(|a| a.bando) {
            p.bajas[b as usize] += 1.0;
        }
        if causa != "quit" {
            let (id, nombre, sitio, se_fue) = (v.id.clone(), v.nombre.clone(), v.punto(), v.se_fue);
            let dentro = contenido_de_caja(&v.lleva);
            if let Some(caja) = self.soltar_caja(dentro, sitio, nombre) {
                self.recordar_caja(caja);
            }
            if !se_fue {
                if let Some(p) = &mut self.partida {
                    p.reaparecen.insert(id, self.ahora + RESPAWN_DELAY_MS);
                }
            }
        }
        self.avisar_marcador();
    }

    /// `trackResurgenceCrate(lootId)`: pasado el tope, desaparece la caja más vieja.
    fn recordar_caja(&mut self, id: String) {
        let Some(p) = &mut self.partida else {
            return;
        };
        p.cajas.push(id);
        while self
            .partida
            .as_ref()
            .is_some_and(|p| p.cajas.len() > MAX_CAJAS_DE_CAIDOS)
        {
            let vieja = self.partida.as_mut().map(|p| p.cajas.remove(0));
            let vieja = vieja.unwrap_or_default();
            if self.botin.shift_remove(&vieja).is_some() {
                self.emitir("crate_taken", json!({ "lootId": vieja, "contents": [] }));
            }
        }
    }

    /// `respawnParticipant(p)`
    fn reaparecer(&mut self, i: usize) {
        let quien = &self.jugadores[i];
        let id = quien.id.clone();
        if let Some(p) = &mut self.partida {
            p.reaparecen.shift_remove(&id);
        }
        let otros = |de_los_suyos: bool| -> Vec<&Jugador> {
            self.jugadores
                .values()
                .filter(|o| o.en_juego() && o.id != id)
                .filter(|o| son_aliados(o.ficha(), quien.ficha()) == de_los_suyos)
                .collect()
        };
        let (aliados, enemigos) = (otros(true), otros(false));
        let xz = |v: &[&Jugador]| -> Vec<[f64; 2]> {
            v.iter().map(|o| [o.cuerpo.x, o.cuerpo.z]).collect()
        };
        let campo = self.campo.as_ref().expect("sin mapa");
        let vista = campo.mundo.con(&campo.mapa.colisiones);
        let puntos: Vec<[f64; 2]> = campo.mapa.salidas.iter().map(|s| [s.x, s.z]).collect();
        let mut ve = |punto: usize, enemigo: usize| {
            let (e, [x, z]) = (&enemigos[enemigo].cuerpo, puntos[punto]);
            let suelo = campo.mapa.suelo(x, z, None);
            hay_vision(
                &vista,
                None,
                [e.x, e.y + OJOS, e.z],
                [x, suelo + OJOS, z],
                crate::sala::TOLERANCIA_VISION,
            )
        };
        let punto = punto_de_reaparicion(&puntos, &xz(&enemigos), &xz(&aliados), Some(&mut ve));
        let sitio = campo.mapa.salidas[punto.expect("el escenario no tiene spawnPoints")];

        let bajas = quien.bajas;
        self.empezar_ronda(i, sitio);
        let p = &mut self.jugadores[i];
        p.bajas = bajas;
        if let Some(ia) = &mut p.ia {
            ia.olvidar_ruta();
        }
        if let Some(m) = &mut self.multitud {
            m.quitar(&id);
        }
        let p = &self.jugadores[i];
        let mut datos = json!({
            "playerId": p.id,
            "playerName": p.nombre,
            "x": p.cuerpo.x,
            "y": p.cuerpo.y,
            "z": p.cuerpo.z,
            "yaw": p.cuerpo.yaw,
            "hp": p.hp,
            "maxHp": p.hp_max,
        });
        if !p.es_bot {
            datos["loadout"] = json!({
                "weapons": armas_json(&p.lleva.armas),
                "reserveAmmo": p.lleva.reserve_ammo,
                "equipped": p.lleva.equipped,
                "bandages": p.lleva.bandages,
                "medkits": p.lleva.medkits,
            });
        }
        self.emitir("resurgence_respawn", datos);
        self.avisar_marcador();
    }

    /// `finishResurgence()`
    pub(crate) fn terminar_resurgimiento(&mut self) {
        let Some(p) = self.partida.as_mut().filter(|p| !p.acabada) else {
            return;
        };
        p.acabada = true;
        p.reaparecen.clear();
        let (bajas, muertes) = (p.bajas, p.muertes);
        let gana = ganador_resurgimiento(bajas, muertes);
        let filas = self.clasificacion(gana);
        // ranking.slice().sort((a, b) => b.kills - a.kills)[0]: con empate, el primero de la clasificación
        let mejor = filas.iter().reduce(|a, b| {
            if b["kills"].as_f64() > a["kills"].as_f64() {
                b
            } else {
                a
            }
        });
        let mejor = mejor.map_or(Value::Null, |f| f["id"].clone());
        self.anunciar_final(json!({
            "winnerId": mejor,
            "winnerName": gana.map_or("Empate".to_string(), |b| format!("Escuadra {}", etiqueta(b))),
            "winnerKills": bajas[gana.map_or(0, |b| b as usize)],
            "ranking": filas,
            "teams": {
                "kind": "resurgence",
                "winner": gana.map(Bando::id),
                "score": por_bando(bajas),
                "deaths": por_bando(muertes),
                "labels": { "A": etiqueta(Bando::A), "B": etiqueta(Bando::B) },
                "bestId": mejor,
            },
        }));
    }

    /// `emitResurgenceState()`
    fn avisar_marcador(&mut self) {
        if self.partida.is_some() {
            let datos = self.marcador();
            self.emitir("resurgence_state", datos);
        }
    }

    /// `serializeResurgence()`: `null` sin partida.
    pub(crate) fn marcador(&self) -> Value {
        let Some(p) = &self.partida else {
            return Value::Null;
        };
        let faltan: Map<String, Value> = p
            .reaparecen
            .iter()
            .map(|(id, &t)| (id.clone(), js::max(0.0, t - self.ahora).into()))
            .collect();
        let bases = self.campo.as_ref().expect("sin mapa").mapa.bases;
        let base = |b: Bando| {
            let [x, z] = bases[b as usize];
            json!({ "x": cuantizar(x, 1), "z": cuantizar(z, 1) })
        };
        let [a, b] = BANDOS;
        json!({
            "kind": "resurgence",
            "round": 1,
            "score": por_bando(p.bajas),
            "deaths": por_bando(p.muertes),
            "config": self.config_de_partida(),
            "roundTimeLeftMs": js::max(0.0, p.acaba_en - self.ahora),
            "respawnAt": faltan,
            "bases": { "A": base(a), "B": base(b) },
        })
    }

    /// `teamMatch.config`: la del modo Equipos con lo del Resurgimiento encima.
    fn config_de_partida(&self) -> Value {
        let (e, r) = (EQUIPOS_DE_FABRICA, &self.config_resurgimiento);
        json!({
            "preset": e.preset,
            "teamSize": r.team_size,
            "planeDrop": false,
            "roundsToWin": 1,
            "roundTimeSec": r.duration_sec,
            "friendlyFire": false,
            "revive": false,
            "reviveSec": e.revive_sec,
            "reviveHp": e.revive_hp,
            "weapons": r.weapons,
            "loot": true,
            "startHp": 100,
            "fillBots": r.fill_bots,
            "botDifficulty": r.bot_difficulty,
            "zone": e.zone,
            "stormDelaySec": e.storm_delay_sec,
            "stormCloseSec": e.storm_close_sec,
            "stormFinalRadius": e.storm_final_radius,
            "wildlife": false,
            "durationSec": r.duration_sec,
            "mapId": r.map_id,
        })
    }
}

/// `quantize(v, decimales)`
pub(crate) fn cuantizar(v: f64, decimales: u32) -> f64 {
    js::to_fixed(v, decimales) + 0.0
}
