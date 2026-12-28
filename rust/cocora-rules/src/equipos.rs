//! Modo Equipos (`shared/teamMode.js`): validar la configuración, los tramos de la zona de cada ronda, quién gana al
//! acabarse el tiempo y el reparto de bandos.

use crate::datos::{
    DIFICULTADES_BOT, REVIVE_HP_OPTIONS, REVIVE_SEC_OPTIONS, ROUNDS_TO_WIN_OPTIONS,
    ROUND_TIME_OPTIONS, START_HP_OPTIONS, STORM_CLOSE_OPTIONS, STORM_DELAY_OPTIONS,
    STORM_FINAL_RADIUS_OPTIONS, TEAM_PRESETS, TEAM_SIZE_MAX, TEAM_STORM_CLOSED_DPS,
    TEAM_WEAPON_MODES, ZONE_SIZES,
};
use cocora_math::js;
use serde_json::{json, Value};

/// `TeamConfig` (`shared/teamMode.js`)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ConfigEquipos {
    pub preset: &'static str,
    pub team_size: f64,
    pub plane_drop: bool,
    pub rounds_to_win: f64,
    pub round_time_sec: f64,
    pub friendly_fire: bool,
    pub revive: bool,
    pub revive_sec: f64,
    pub revive_hp: f64,
    pub weapons: &'static str,
    pub loot: bool,
    pub start_hp: f64,
    pub fill_bots: bool,
    pub bot_difficulty: &'static str,
    pub zone: &'static str,
    pub storm_delay_sec: f64,
    pub storm_close_sec: f64,
    pub storm_final_radius: f64,
    pub wildlife: bool,
}

impl ConfigEquipos {
    /// Con los nombres de JavaScript, como viaja en `lobby_state`.
    pub fn json(&self) -> Value {
        json!({
            "preset": self.preset,
            "teamSize": self.team_size,
            "planeDrop": self.plane_drop,
            "roundsToWin": self.rounds_to_win,
            "roundTimeSec": self.round_time_sec,
            "friendlyFire": self.friendly_fire,
            "revive": self.revive,
            "reviveSec": self.revive_sec,
            "reviveHp": self.revive_hp,
            "weapons": self.weapons,
            "loot": self.loot,
            "startHp": self.start_hp,
            "fillBots": self.fill_bots,
            "botDifficulty": self.bot_difficulty,
            "zone": self.zone,
            "stormDelaySec": self.storm_delay_sec,
            "stormCloseSec": self.storm_close_sec,
            "stormFinalRadius": self.storm_final_radius,
            "wildlife": self.wildlife,
        })
    }
}

/// Un bando (`TEAM_IDS`). Quien no tiene, o trae uno inventado, es `None`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Bando {
    A,
    B,
}

impl Bando {
    pub fn id(self) -> &'static str {
        match self {
            Bando::A => "A",
            Bando::B => "B",
        }
    }
    /// `isTeamId(t)`, y cuál es.
    pub fn desde(t: &str) -> Option<Bando> {
        match t {
            "A" => Some(Bando::A),
            "B" => Some(Bando::B),
            _ => None,
        }
    }
}

/// Los campos de una configuración que llegó de la red.
pub(crate) struct Cruda<'a>(pub &'a Value);

impl Cruda<'_> {
    /// `pick(r[k], lista, d)` con números: devuelve el que llegó (un −0 sigue siendo −0).
    pub fn numero(&self, k: &str, lista: &[f64], d: f64) -> f64 {
        let v = self.0.get(k).and_then(Value::as_f64);
        v.filter(|v| lista.contains(v)).unwrap_or(d)
    }
    /// `pick(r[k], lista, d)` con ids.
    pub fn id(&self, k: &str, lista: &[&'static str], d: &'static str) -> &'static str {
        let v = self.0.get(k).and_then(Value::as_str);
        v.and_then(|v| elegir(lista.iter().copied(), v))
            .unwrap_or(d)
    }
    /// `Object.hasOwn(tabla, r[k])`: ahí JS vuelve texto lo que llegue, y `['2v2']` vale por `'2v2'`.
    fn clave(
        &self,
        k: &str,
        tabla: impl Iterator<Item = &'static str>,
        d: &'static str,
    ) -> &'static str {
        let mut v = self.0.get(k);
        while let Some([uno]) = v.and_then(Value::as_array).map(Vec::as_slice) {
            v = Some(uno);
        }
        v.and_then(Value::as_str)
            .and_then(|v| elegir(tabla, v))
            .unwrap_or(d)
    }
    /// `typeof r[k] === 'boolean' ? r[k] : d`
    pub fn si_no(&self, k: &str, d: bool) -> bool {
        self.0.get(k).and_then(Value::as_bool).unwrap_or(d)
    }
}

fn elegir(mut lista: impl Iterator<Item = &'static str>, v: &str) -> Option<&'static str> {
    lista.find(|x| *x == v)
}

/// `sanitizeTeamConfig(raw, base)`: lo que no se entiende toma el valor de `base`.
pub fn limpiar_config_equipos(cruda: &Value, base: &ConfigEquipos) -> ConfigEquipos {
    let r = Cruda(cruda);
    let preset = r.clave("preset", TEAM_PRESETS.iter().map(|p| p.0), base.preset);
    let fijo = TEAM_PRESETS.iter().find(|p| p.0 == preset);
    let pedido = cruda.get("teamSize").and_then(Value::as_f64);
    let team_size = pedido
        .filter(|n| js::floor(*n) == *n)
        .unwrap_or(base.team_size);
    ConfigEquipos {
        preset,
        team_size: fijo
            .and_then(|p| p.1)
            .unwrap_or_else(|| js::max(1.0, js::min(TEAM_SIZE_MAX, team_size))),
        plane_drop: r.si_no("planeDrop", base.plane_drop),
        rounds_to_win: r.numero("roundsToWin", &ROUNDS_TO_WIN_OPTIONS, base.rounds_to_win),
        round_time_sec: r.numero("roundTimeSec", &ROUND_TIME_OPTIONS, base.round_time_sec),
        friendly_fire: r.si_no("friendlyFire", base.friendly_fire),
        revive: r.si_no("revive", base.revive),
        revive_sec: r.numero("reviveSec", &REVIVE_SEC_OPTIONS, base.revive_sec),
        revive_hp: r.numero("reviveHp", &REVIVE_HP_OPTIONS, base.revive_hp),
        weapons: r.id("weapons", &TEAM_WEAPON_MODES, base.weapons),
        loot: r.si_no("loot", base.loot),
        start_hp: r.numero("startHp", &START_HP_OPTIONS, base.start_hp),
        fill_bots: r.si_no("fillBots", base.fill_bots),
        bot_difficulty: r.id("botDifficulty", &DIFICULTADES_BOT, base.bot_difficulty),
        zone: r.clave("zone", ZONE_SIZES.iter().map(|z| z.0), base.zone),
        storm_delay_sec: r.numero("stormDelaySec", &STORM_DELAY_OPTIONS, base.storm_delay_sec),
        storm_close_sec: r.numero("stormCloseSec", &STORM_CLOSE_OPTIONS, base.storm_close_sec),
        storm_final_radius: r.numero(
            "stormFinalRadius",
            &STORM_FINAL_RADIUS_OPTIONS,
            base.storm_final_radius,
        ),
        wildlife: r.si_no("wildlife", base.wildlife),
    }
}

/// `TEAM_STORM_STEPS`: cuánto del recorrido queda tras cada tramo, y su daño por segundo.
const TEAM_STORM_STEPS: [(f64, f64); 3] = [(0.55, 8.0), (0.22, 12.0), (0.0, 16.0)];
const STEP_SHRINK_SHARE: f64 = 0.25;
const STEP_PAUSE_SHARE: f64 = 0.125;

/// Un tramo de cierre de la zona.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FaseTormenta {
    pub wait_sec: f64,
    pub shrink_sec: f64,
    pub target_radius: f64,
    pub dps: f64,
}

/// `teamStormPhases(cfg, zone)`: vacío, zona fija.
pub fn fases_tormenta(cfg: &ConfigEquipos, radio: f64) -> Vec<FaseTormenta> {
    let total = cfg.storm_close_sec;
    if total <= 0.0 || total.is_nan() {
        return Vec::new();
    }
    let radio_final = js::min(cfg.storm_final_radius, radio * 0.5);
    let recorrido = radio - radio_final;
    let fase = |(i, (queda, dps)): (usize, (f64, f64))| FaseTormenta {
        wait_sec: if i == 0 {
            cfg.storm_delay_sec
        } else {
            total * STEP_PAUSE_SHARE
        },
        shrink_sec: total * STEP_SHRINK_SHARE,
        target_radius: radio_final + recorrido * queda,
        dps,
    };
    TEAM_STORM_STEPS.into_iter().enumerate().map(fase).collect()
}

/// `STORM_STATE`
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EstadoTormenta {
    Esperando,
    Cerrandose,
    Cerrada,
}

impl EstadoTormenta {
    pub fn id(self) -> &'static str {
        match self {
            EstadoTormenta::Esperando => "waiting",
            EstadoTormenta::Cerrandose => "shrinking",
            EstadoTormenta::Cerrada => "closed",
        }
    }
}

/// La zona de una ronda (el centro es fijo).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TormentaEquipos {
    pub radius: f64,
    pub start_radius: f64,
    pub target_radius: f64,
    pub phase_index: usize,
    pub state: EstadoTormenta,
    pub timer: f64,
    pub dps: f64,
}

impl TormentaEquipos {
    fn cerrar(&mut self) {
        self.state = EstadoTormenta::Cerrada;
        self.timer = 0.0;
        self.dps = TEAM_STORM_CLOSED_DPS;
    }
}

/// `advanceTeamStorm(storm, phases, dt)`
pub fn avanzar_tormenta(s: &mut TormentaEquipos, fases: &[FaseTormenta], dt: f64) {
    let Some(fase) = fases.get(s.phase_index) else {
        s.cerrar();
        return;
    };
    s.timer -= dt;
    if s.state == EstadoTormenta::Esperando {
        s.dps = fase.dps;
        s.target_radius = fase.target_radius;
        if s.timer > 0.0 {
            return;
        }
        s.state = EstadoTormenta::Cerrandose;
        s.start_radius = s.radius;
        s.timer += fase.shrink_sec;
    }
    if s.state != EstadoTormenta::Cerrandose {
        return;
    }
    let avance = js::min(1.0, js::max(0.0, 1.0 - s.timer / fase.shrink_sec));
    s.radius = s.start_radius + (fase.target_radius - s.start_radius) * avance;
    if s.timer > 0.0 {
        return;
    }
    s.radius = fase.target_radius;
    s.phase_index += 1;
    let Some(sigue) = fases.get(s.phase_index) else {
        s.cerrar();
        return;
    };
    s.state = EstadoTormenta::Esperando;
    s.timer = sigue.wait_sec;
    s.target_radius = sigue.target_radius;
    s.dps = sigue.dps;
}

/// `isAlly(a, b)`, con el id y el bando de cada uno.
pub fn son_aliados(a: (&str, Option<Bando>), b: (&str, Option<Bando>)) -> bool {
    a.1.is_some() && a.1 == b.1 && a.0 != b.0
}

/// Lo que `timeoutRoundWinner` mira de cada jugador.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EnPie {
    pub bando: Option<Bando>,
    pub alive: bool,
    pub downed: bool,
    pub hp: f64,
}

/// `timeoutRoundWinner(players)`: más gente en pie; si empatan, más vida sumada; si también empatan, nadie.
pub fn ganador_por_tiempo(jugadores: impl IntoIterator<Item = EnPie>) -> Option<Bando> {
    let mut cuantos = [0.0; 2];
    let mut vida = [0.0; 2];
    for p in jugadores {
        let Some(b) = p.bando.filter(|_| p.alive && !p.downed) else {
            continue;
        };
        cuantos[b as usize] += 1.0;
        vida[b as usize] += js::max(0.0, p.hp);
    }
    el_mayor(cuantos).or_else(|| el_mayor(vida))
}

/// El bando con más de algo (`[A, B]`), o `None` si empatan.
pub(crate) fn el_mayor([a, b]: [f64; 2]) -> Option<Bando> {
    if a == b {
        None
    } else if a > b {
        Some(Bando::A)
    } else {
        Some(Bando::B)
    }
}

/// `assignMissingTeams(players)`: quien no tiene bando va al que tenga menos gente (A si empatan). Devuelve cuántos
/// quedan en cada uno.
pub fn repartir_equipos(bandos: &mut [Option<Bando>]) -> [usize; 2] {
    let mut cuantos = [0; 2];
    for b in bandos.iter().flatten() {
        cuantos[*b as usize] += 1;
    }
    for sin in bandos.iter_mut().filter(|b| b.is_none()) {
        let b = if cuantos[0] <= cuantos[1] {
            Bando::A
        } else {
            Bando::B
        };
        *sin = Some(b);
        cuantos[b as usize] += 1;
    }
    cuantos
}
