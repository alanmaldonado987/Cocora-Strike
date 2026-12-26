//! El modo Equipos (`server/room/teams.js`): rondas de un bando contra otro. Gana la ronda el que deja al otro sin nadie en
//! pie, o el que tenga más gente cuando se acaba el tiempo, y la partida, el primero que gana `roundsToWin`.

use crate::avion::Ruta;
use crate::bases::{buscar_bases, zona_de_combate, Bases};
use crate::combate::Dano;
use crate::equipos::{etiqueta, por_bando, Partida, Tipo};
use crate::jugador::Jugador;
use crate::sala::{NoEntra, Sala, TICK_DT};
use crate::tormenta::Tormenta;
use cocora_math::{js, Mulberry32};
use cocora_rules::datos::TEAM_ZONE_DPS;
use cocora_rules::equipos::{fases_tormenta, ganador_por_tiempo, Bando, EnPie, FaseTormenta};
use cocora_sim::colision::medio_ancho;
use cocora_sim::config_datos::player_state;
use serde_json::{json, Value};

/// `ROUND_INTERMISSION_MS`: la pausa entre rondas, con el marcador en pantalla.
const ROUND_INTERMISSION_MS: f64 = 5000.0;
/// `PLANE_LANDING_SEC`: con avión, lo que la ronda espera además del vuelo, mientras caen (s).
const PLANE_LANDING_SEC: f64 = 20.0;

/// Lo del modo Equipos en `teamMatch`.
#[derive(Clone, Debug)]
pub struct Rondas {
    /// `round`
    pub numero: f64,
    /// `intermissionUntil`, mientras `roundState` es `intermission`.
    pub pausa_hasta: Option<f64>,
    /// `bases.center`
    pub centro: [f64; 2],
    /// `zone.radius`
    pub radio: f64,
    /// `stormPhases`: vacío, la zona es fija.
    pub fases: Vec<FaseTormenta>,
    /// `roundRng`
    pub azar: Mulberry32,
}

impl Partida {
    /// Las rondas de una partida del modo Equipos.
    pub(crate) fn rondas(&self) -> Option<&Rondas> {
        match &self.tipo {
            Tipo::Equipos(r) => Some(r),
            _ => None,
        }
    }

    fn rondas_mut(&mut self) -> &mut Rondas {
        match &mut self.tipo {
            Tipo::Equipos(r) => r,
            _ => unreachable!("la partida no es del modo Equipos"),
        }
    }

    /// ¿Un bando ya ganó las rondas que piden?
    fn decidida(&self) -> bool {
        self.puntos.iter().any(|&n| n >= self.config.rounds_to_win)
    }
}

impl Sala {
    fn rondas_mut(&mut self) -> &mut Rondas {
        self.partida.as_mut().expect("sin partida").rondas_mut()
    }

    /// `startTeamMatch()`
    pub(crate) fn empezar_equipos(&mut self) -> Result<(), NoEntra> {
        let config = self.config_equipos;
        self.preparar_bandos(&config);
        self.armar_mapa()?;
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let zona = zona_de_combate(mapa, &self.plano, config.zone);
        let bases = if self.plano.salidas.is_empty() {
            let mut azar = Mulberry32::new(js::to_uint32(self.seed + 131.0));
            buscar_bases(mapa, &self.plano, &mut azar, zona)
        } else {
            let [a, b] = self.plano.bases;
            Bases {
                centro: [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0],
                de: [a, b],
            }
        };
        let rondas = Rondas {
            numero: 0.0,
            pausa_hasta: None,
            centro: bases.centro,
            radio: zona.radio,
            fases: Vec::new(),
            azar: Mulberry32::new(js::to_uint32(self.seed + 7.0)),
        };
        self.partida = Some(Partida::nueva(Tipo::Equipos(rondas), config, bases.de));
        self.nueva_ronda();
        Ok(())
    }

    /// `startTeamRound()`: todos vivos en su base, con el armamento elegido; el botín y los explosivos se reponen.
    fn nueva_ronda(&mut self) {
        self.soltar_atracciones();
        self.reponer_contenedores();
        let ahora = self.ahora;
        let partida = self.partida.as_mut().expect("sin partida");
        let config = partida.config;
        let dura = config.round_time_sec;
        partida.acaba_en = if dura > 0.0 {
            ahora + dura * 1000.0
        } else {
            0.0
        };
        let rondas = partida.rondas_mut();
        rondas.numero += 1.0;
        rondas.pausa_hasta = None;
        let (centro, radio, mut azar) = (rondas.centro, rondas.radio, rondas.azar.clone());
        // Como en Battle Royale: el avión cruza por encima de la zona, y el reloj descuenta el vuelo y la caída
        let en_tierra = !self.plano.salidas.is_empty();
        self.avion = (config.plane_drop && !en_tierra).then(|| {
            let ancho = medio_ancho(&self.campo.as_ref().expect("sin mapa").mapa);
            let ruta = Ruta {
                sobre: centro,
                medio: js::min(radio + 45.0, ancho + 30.0),
            };
            self.crear_avion(&mut azar, Some(ruta))
        });
        let partida = self.partida.as_mut().expect("sin partida");
        if let Some(a) = self.avion.as_ref().filter(|_| partida.acaba_en != 0.0) {
            partida.acaba_en += js::round((a.dura + PLANE_LANDING_SEC) * 1000.0);
        }
        let rondas = partida.rondas_mut();
        // createTeamZone()
        rondas.fases = fases_tormenta(&config, rondas.radio);
        let primera = match rondas.fases.first() {
            Some(f) => [f.wait_sec, f.shrink_sec, f.target_radius, f.dps],
            None => [dura, 0.0, rondas.radio, TEAM_ZONE_DPS],
        };
        self.tormenta = Tormenta::quieta(rondas.centro, rondas.radio, primera);
        self.dano_tormenta = 0.0;
        self.sin_explosivos();
        self.sin_drones();
        self.reponer_puentes();
        self.sacar_vehiculos();
        self.botin.clear();
        self.fauna.clear();
        if config.loot {
            self.botin_inicial();
            if !en_tierra {
                self.botin_de_la_zona(centro, radio);
            }
            self.filtrar_botin();
        }
        if config.wildlife {
            self.poblar_fauna(&mut azar);
        }
        // Quien llegó a mitad de partida entra en esta ronda, en el bando con menos gente
        self.dar_bando_a_los_que_faltan();
        let quienes = self.poner_en_bases();
        if let Some(avion) = self.avion.clone() {
            for (asiento, i) in quienes.into_iter().enumerate() {
                let p = &mut self.jugadores[i];
                p.abordar(&avion, asiento as f64);
                if let Some(ia) = &mut p.ia {
                    // En la mitad central del vuelo, para caer cerca de la zona
                    ia.salta_en = avion.dura * (0.3 + azar.next_f64() * 0.4);
                }
            }
        }
        // El mismo azar sigue en la ronda que viene
        self.rondas_mut().azar = azar;
        self.avisar_inicio();
    }

    /// `updateTeamMatch(dt, now)` del modo Equipos.
    pub(crate) fn avanzar_rondas(&mut self) {
        let ahora = self.ahora;
        let partida = self.partida.as_mut().expect("sin partida");
        let (decidida, acaba_en) = (partida.decidida(), partida.acaba_en);
        let rondas = partida.rondas_mut();
        if let Some(hasta) = rondas.pausa_hasta {
            if ahora < hasta {
                return;
            }
            if decidida {
                self.terminar_equipos();
            } else {
                self.nueva_ronda();
            }
            return;
        }
        let se_cierra = !rondas.fases.is_empty();
        // Mientras alguien sigue en el aire, la zona no se cierra
        let vuela = |p: &Jugador| {
            use player_state::{PARACHUTING, PLANE, SKYDIVING};
            p.vivo && matches!(p.cuerpo.state, PLANE | SKYDIVING | PARACHUTING)
        };
        if se_cierra && !self.jugadores.values().any(vuela) {
            self.tormenta.avanzar_en_equipos(&rondas.fases, TICK_DT);
        }
        if acaba_en != 0.0 {
            if !se_cierra {
                self.tormenta.timer = js::max(0.0, (acaba_en - ahora) / 1000.0);
            }
            if ahora >= acaba_en {
                let gente = self.jugadores.values().filter(|p| !p.mirando);
                let gana = ganador_por_tiempo(gente.map(|p| EnPie {
                    bando: p.bando,
                    alive: p.vivo,
                    downed: p.abatido.is_some(),
                    hp: p.hp,
                }));
                self.acabar_ronda(gana, "time");
                return;
            }
        }
        self.danar_afuera();
        self.avanzar_abatidos();
        self.avanzar_reanimaciones();
    }

    /// Fuera de la zona de combate se pierde vida cada segundo. En el aire, no.
    fn danar_afuera(&mut self) {
        self.dano_tormenta += TICK_DT;
        while self.dano_tormenta >= 1.0 {
            self.dano_tormenta -= 1.0;
            for i in 0..self.jugadores.len() {
                let (p, t) = (&self.jugadores[i], self.tormenta);
                if !p.en_tierra() || p.mirando {
                    continue;
                }
                let lejos = js::hypot(&[p.cuerpo.x - t.centro[0], p.cuerpo.z - t.centro[1]]);
                if lejos > t.radio {
                    self.danar(i, js::max(1.0, js::round(t.dps)), Dano::de("storm"));
                }
            }
        }
    }

    /// `checkTeamRound()`: ¿un bando se quedó sin nadie en pie?
    pub(crate) fn revisar_ronda(&mut self) {
        let partida = self.partida.as_ref();
        if !partida.is_some_and(|p| p.peleando() && matches!(p.tipo, Tipo::Equipos(_))) {
            return;
        }
        let mut en_pie = [0; 2];
        for p in self.jugadores.values().filter(|p| p.en_pie()) {
            if let Some(b) = p.bando {
                en_pie[b as usize] += 1;
            }
        }
        let gana = match en_pie {
            [0, 0] => None,
            [_, 0] => Some(Bando::A),
            [0, _] => Some(Bando::B),
            _ => return,
        };
        // Los abatidos sin nadie en pie que los levante mueren ya
        for i in 0..self.jugadores.len() {
            let p = &self.jugadores[i];
            let solo = p.bando.is_some_and(|b| en_pie[b as usize] == 0);
            if p.vivo && p.abatido.is_some() && solo {
                self.eliminar(i, &Dano::de("bleed"));
            }
        }
        self.acabar_ronda(gana, "elimination");
    }

    /// `endTeamRound(winner, reason)`: punto para el ganador (sin él, empate) y pausa con el marcador.
    fn acabar_ronda(&mut self, gana: Option<Bando>, motivo: &str) {
        let Some(partida) = self.partida.as_mut().filter(|p| p.peleando()) else {
            return;
        };
        if let Some(b) = gana {
            partida.puntos[b as usize] += 1.0;
        }
        let (puntos, decidida) = (partida.puntos, partida.decidida());
        let rondas = partida.rondas_mut();
        rondas.pausa_hasta = Some(self.ahora + ROUND_INTERMISSION_MS);
        let numero = rondas.numero;
        for p in self.jugadores.values_mut() {
            p.reviviendo = None;
        }
        self.emitir(
            "team_round_over",
            json!({
                "round": numero,
                "winner": gana.map(Bando::id),
                "winnerLabel": gana.map(etiqueta),
                "reason": motivo,
                "score": por_bando(puntos),
                "matchOver": decidida,
                "nextInMs": ROUND_INTERMISSION_MS,
            }),
        );
    }

    /// `finishTeamMatch()`
    pub(crate) fn terminar_equipos(&mut self) {
        let [a, b] = self.partida.as_ref().expect("sin partida").puntos;
        let gana = if a == b {
            None
        } else if a > b {
            Some(Bando::A)
        } else {
            Some(Bando::B)
        };
        let filas = self.clasificacion(gana);
        let suyos = || { filas.iter() }.filter(|f| f["team"].as_str() == gana.map(Bando::id));
        let mejor = suyos().next().or(filas.first());
        let mejor = mejor.map_or(Value::Null, |f| f["id"].clone());
        let bajas: f64 = suyos().filter_map(|f| f["kills"].as_f64()).sum();
        self.anunciar_final(json!({
            "winnerId": mejor,
            "winnerName": gana.map_or("Empate".to_string(), |b| format!("Equipo {}", etiqueta(b))),
            "winnerKills": bajas + 0.0,
            "ranking": filas,
            "teams": {
                "winner": gana.map(Bando::id),
                "score": por_bando([a, b]),
                "labels": { "A": etiqueta(Bando::A), "B": etiqueta(Bando::B) },
            },
        }));
    }

    /// `serializeTeamMatch()` del modo Equipos.
    pub(crate) fn marcador_de_rondas(&self, p: &Partida, r: &Rondas) -> Value {
        let falta = if p.acaba_en != 0.0 {
            js::max(0.0, p.acaba_en - self.ahora)
        } else {
            0.0
        };
        json!({
            "round": r.numero,
            "score": por_bando(p.puntos),
            "config": p.config.json(),
            "roundTimeLeftMs": falta,
            "bases": p.bases_json(),
        })
    }
}
