//! El modo Resurgimiento (`server/room/resurgence.js`): dos bandos en un escenario pequeño, quien cae reaparece y gana
//! el bando con más bajas al acabarse el tiempo.

use crate::combate::Atacante;
use crate::equipos::{etiqueta, por_bando, Partida, Tipo};
use crate::jugador::Jugador;
use crate::paquetes::Paquetes;
use crate::sala::{Fase, NoEntra, Sala};
use crate::tormenta::{Tormenta, SIN_TORMENTA};
use cocora_math::js;
use cocora_rules::caja::contenido_de_caja;
use cocora_rules::datos::{EQUIPOS_DE_FABRICA, RESPAWN_DELAY_MS};
use cocora_rules::equipos::{son_aliados, Bando, ConfigEquipos};
use cocora_rules::rayos::hay_vision;
use cocora_rules::resurgimiento::{
    ganador_resurgimiento, limpiar_config_resurgimiento, punto_de_reaparicion,
};
use cocora_sim::mapa::MapaFisico;
use serde_json::{json, Map, Value};

/// `EYE`: alto de los ojos de quien podría ver aparecer a alguien.
const OJOS: f64 = 1.5;
/// `MAX_RESURGENCE_DEATH_CRATES`
const MAX_CAJAS_DE_CAIDOS: usize = 20;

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
        let config = self.config_del_resurgimiento();
        self.preparar_bandos(&config);
        self.poner_mapa_siguiente(self.config_resurgimiento.map_id);
        self.armar_mapa()?;
        self.paquetes = Paquetes::default();
        let dura = config.round_time_sec;
        let bases = self.plano.bases;
        self.partida = Some(Partida {
            acaba_en: self.ahora + dura * 1000.0,
            ..Partida::nueva(Tipo::Resurgimiento, config, bases)
        });
        self.tormenta = Tormenta::fija(SIN_TORMENTA, dura);
        self.sin_explosivos();
        self.sin_drones();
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
        self.reaparecer_a_los_que_toca();
    }

    /// Las reapariciones pendientes de `updateResurgence` y `updateGunGame`.
    pub(crate) fn reaparecer_a_los_que_toca(&mut self) {
        let Some(p) = &self.partida else {
            return;
        };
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
        // La baja de quien ya salió de la sala (su bala seguía en el aire) no es de ningún bando
        let sigue = atacante.filter(|a| self.jugadores.contains_key(&a.id));
        let enemigo = sigue.filter(|a| a.id != v.id && !son_aliados(a.ficha(), v.ficha()));
        // En Captura la bandera los puntos son las capturas, no las bajas
        let cuentan_las_bajas = matches!(p.tipo, Tipo::Resurgimiento);
        if let Some(b) = enemigo.and_then(|a| a.bando).filter(|_| cuentan_las_bajas) {
            p.puntos[b as usize] += 1.0;
        }
        if causa != "quit" {
            let (id, nombre, sitio, se_fue) = (v.id.clone(), v.nombre.clone(), v.punto(), v.se_fue);
            let dentro = contenido_de_caja(&v.lleva);
            if let Some(caja) = self.soltar_caja(dentro, sitio, Some(nombre)) {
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
        let campo = self.campo.as_mut().expect("sin mapa");
        let salidas = &self.plano.salidas;
        let puntos: Vec<[f64; 2]> = salidas.iter().map(|s| [s.x, s.z]).collect();
        let suelos: Vec<f64> = puntos
            .iter()
            .map(|&[x, z]| campo.mapa.suelo(x, z, None))
            .collect();
        let vista = campo.vista();
        let mut ve = |punto: usize, enemigo: usize| {
            let (e, [x, z]) = (&enemigos[enemigo].cuerpo, puntos[punto]);
            hay_vision(
                &vista,
                [e.x, e.y + OJOS, e.z],
                [x, suelos[punto] + OJOS, z],
                crate::sala::TOLERANCIA_VISION,
            )
        };
        let punto = punto_de_reaparicion(&puntos, &xz(&enemigos), &xz(&aliados), Some(&mut ve));
        let sitio = salidas[punto.expect("el escenario no tiene spawnPoints")];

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
            datos["loadout"] = p.lleva_puesto();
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
        let (bajas, muertes) = (p.puntos, p.muertes);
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

    /// `emitResurgenceState()` y `emitGunGameState()`
    pub(crate) fn avisar_marcador(&mut self) {
        if let Some(p) = &self.partida {
            let aviso = match p.tipo {
                Tipo::Carrera(_) => "gun_game_state",
                _ => "resurgence_state",
            };
            let datos = self.marcador();
            self.emitir(aviso, datos);
        }
    }

    /// `respawnAt` del marcador: cuánto le falta a cada quien.
    pub(crate) fn faltan_para_reaparecer(&self, p: &Partida) -> Map<String, Value> {
        { p.reaparecen.iter() }
            .map(|(id, &t)| (id.clone(), js::max(0.0, t - self.ahora).into()))
            .collect()
    }

    /// `serializeResurgence()`
    pub(crate) fn marcador_de_resurgimiento(&self, p: &Partida) -> Value {
        let mut config = p.config.json();
        config["durationSec"] = json!(p.config.round_time_sec);
        config["mapId"] = json!(self.map_id);
        json!({
            "kind": "resurgence",
            "round": 1,
            "score": por_bando(p.puntos),
            "deaths": por_bando(p.muertes),
            "config": config,
            "roundTimeLeftMs": js::max(0.0, p.acaba_en - self.ahora),
            "respawnAt": self.faltan_para_reaparecer(p),
            "bases": p.bases_json(),
        })
    }

    /// `teamMatch.config`: la del modo Equipos con lo del Resurgimiento encima.
    fn config_del_resurgimiento(&self) -> ConfigEquipos {
        let r = &self.config_resurgimiento;
        ConfigEquipos {
            team_size: r.team_size,
            plane_drop: false,
            rounds_to_win: 1.0,
            round_time_sec: r.duration_sec,
            friendly_fire: false,
            revive: false,
            weapons: r.weapons,
            loot: true,
            start_hp: 100.0,
            fill_bots: r.fill_bots,
            bot_difficulty: r.bot_difficulty,
            wildlife: false,
            ..EQUIPOS_DE_FABRICA
        }
    }
}

/// `quantize(v, decimales)`
pub(crate) fn cuantizar(v: f64, decimales: u32) -> f64 {
    js::to_fixed(v, decimales) + 0.0
}

/// `Math.round(v * k) / k`: en los empates no da lo mismo que `quantize`, y JS usa las dos.
pub(crate) fn redondear(v: f64, k: f64) -> f64 {
    js::round(v * k) / k + 0.0
}

/// `Math.round(v * 100) / 100`
pub(crate) fn a_centimetros(v: f64) -> f64 {
    redondear(v, 100.0)
}

#[cfg(test)]
mod pruebas {
    use super::*;

    // La altura de un carro que saltó en una partida grabada, y lo que Node mandó
    #[test]
    fn los_dos_redondeos_difieren_en_un_empate() {
        assert_eq!(redondear(1.0525, 1000.0), 1.053);
        assert_eq!(cuantizar(1.0525, 3), 1.052);
    }
}
