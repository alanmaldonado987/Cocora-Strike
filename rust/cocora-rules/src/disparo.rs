//! Reglas de cada disparo: cadencia, ráfagas y triángulo (`shared/fireModes.js`), ancho del cono, bloom y perdigones
//! (`shared/spread.js`) y silenciador (`shared/suppressor.js`). Lo que solo usa el cliente (`stepBurstTrigger`,
//! `cancelBurst`) no está.

use crate::arma::Arma;
use crate::datos::ARMAS_CON_ROSCA;
use crate::rayos::V3;
use crate::{buscar, o};
use cocora_math::js;
use cocora_sim::config_datos::movement_config::WALK_SPEED;
use std::f64::consts::PI;

/// Margen con el que se acepta un disparo antes de tiempo (latencia y reloj del cliente).
pub const CADENCE_SLACK: f64 = 0.82;
/// Una bala sigue la ráfaga si llega antes de este múltiplo de `burstIntervalMs`.
pub const BURST_GRACE: f64 = 3.0;

/// `ShotClock`: lo que la sala recuerda de los disparos de un jugador.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RelojTiro {
    pub last_shot_at: f64,
    pub burst_left: f64,
}

/// `isBurstWeapon(spec)`
pub fn dispara_rafagas(w: &Arma) -> bool {
    o(w.burst.unwrap_or(0.0), 1.0) > 1.0 && w.burst_interval_ms.unwrap_or(0.0) > 0.0
}

/// `hasAltFire(spec)`: el único disparo alterno que hay es el triángulo.
pub fn tiene_alterno(w: &Arma) -> bool {
    w.alt_fire.is_some()
}

/// `continuesBurst(spec, s, now, alt)`
fn sigue_rafaga(w: &Arma, s: &RelojTiro, now: f64, alt: bool) -> bool {
    !alt && dispara_rafagas(w)
        && s.burst_left > 0.0
        && now - s.last_shot_at <= w.burst_interval_ms.unwrap_or(f64::NAN) * BURST_GRACE
}

/// `shotCadenceOk(spec, s, now, alt)`: ¿se acepta el disparo? Si sí, después va `anotar_tiro`.
pub fn cadencia_ok(w: &Arma, s: &RelojTiro, now: f64, alt: bool) -> bool {
    let pausa = now - s.last_shot_at;
    if alt {
        return w
            .alt_fire
            .is_some_and(|a| pausa >= a.fire_rate_ms * CADENCE_SLACK);
    }
    if sigue_rafaga(w, s, now, alt) {
        return pausa >= w.burst_interval_ms.unwrap_or(f64::NAN) * CADENCE_SLACK;
    }
    pausa >= w.fire_rate_ms * CADENCE_SLACK
}

/// `noteShot(spec, s, now, alt)`
pub fn anotar_tiro(w: &Arma, s: &mut RelojTiro, now: f64, alt: bool) {
    s.burst_left = if alt || !dispara_rafagas(w) {
        0.0
    } else if sigue_rafaga(w, s, now, alt) {
        s.burst_left - 1.0
    } else {
        w.burst.unwrap_or(f64::NAN) - 1.0
    };
    s.last_shot_at = now;
}

/// `TRIANGLE_ANGLES`: arriba, abajo a la izquierda y abajo a la derecha.
const ANGULOS_TRIANGULO: [f64; 3] = [PI / 2.0, (7.0 * PI) / 6.0, (11.0 * PI) / 6.0];

/// `triangleDirs(dir, spreadRad)`
pub fn triangulo(dir: V3, ancho: f64) -> [V3; 3] {
    let mut rx = -dir[2];
    let mut rz = dir[0];
    let mut rl = js::hypot(&[rx, rz]);
    if rl < 1e-6 {
        (rx, rz, rl) = (1.0, 0.0, 1.0);
    }
    rx /= rl;
    rz /= rl;
    // arriba = derecha × dir; los productos por 0 se quedan, por el signo del cero
    let ux = 0.0 * dir[2] - rz * dir[1];
    let uy = rz * dir[0] - rx * dir[2];
    let uz = rx * dir[1] - 0.0 * dir[0];
    let t = js::tan(ancho);
    ANGULOS_TRIANGULO.map(|a| {
        let c = js::cos(a) * t;
        let s = js::sin(a) * t;
        let x = dir[0] + rx * c + ux * s;
        let y = dir[1] + uy * s;
        let z = dir[2] + rz * c + uz * s;
        let l = o(js::hypot(&[x, y, z]), 1.0);
        [x / l, y / l, z / l]
    })
}

/// Lo que devuelve `shotRounds`: balas que gasta del cargador y perdigones que salen.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Gasto {
    pub rounds: f64,
    pub pellets: f64,
}

/// `shotRounds(spec, alt, mag)`
pub fn gasto(w: &Arma, alt: bool, mag: f64) -> Gasto {
    if let Some(a) = w.alt_fire.filter(|_| alt) {
        let n = js::max(0.0, js::min(a.pellets, mag));
        return Gasto {
            rounds: n,
            pellets: n,
        };
    }
    Gasto {
        rounds: 1.0,
        pellets: o(w.pellets, 1.0),
    }
}

const MOVE_ADD: f64 = 0.016;
const STILL_SPEED: f64 = 0.8;
const AIR_ADD: f64 = 0.05;
const SLIDE_ADD: f64 = 0.016;
const ADS_MOVE: f64 = 0.25;
const ADS_MOVE_SNIPER: f64 = 0.4;
const CROUCH_MULT: f64 = 0.8;
const PRONE_MULT: f64 = 0.6;
/// Apuntando con la mira, la parte del bloom que queda.
const BLOOM_ADS: f64 = 0.4;
/// `BLOOM_DECAY_S`
pub const BLOOM_DECAY_S: f64 = 0.28;

/// `HANDLING`: cuánto se nota moverse con cada arma.
const HANDLING: [(&str, f64); 16] = [
    ("pistol", 0.8),
    ("revolver", 1.0),
    ("shotgun", 0.5),
    ("smg", 0.55),
    ("assault_rifle", 1.0),
    ("rifle", 1.15),
    ("sniper", 2.2),
    ("lmg_m60", 1.4),
    ("hmg_m2", 1.6),
    ("sawed_off", 0.4),
    ("burst_pistol", 0.8),
    ("rapid_pistol", 0.7),
    ("burst_rifle", 1.0),
    ("battle_rifle", 1.3),
    ("drum_shotgun", 0.5),
    ("heavy_sniper", 2.6),
];
/// `HIP_ADD`: de más sin usar la mira.
const HIP_ADD: [(&str, f64); 7] = [
    ("sniper", 0.07),
    ("heavy_sniper", 0.085),
    ("assault_rifle", 0.018),
    ("rifle", 0.022),
    ("burst_rifle", 0.018),
    ("battle_rifle", 0.022),
    ("lmg_m60", 0.032),
];
/// `BLOOM_PER_SHOT`
const BLOOM_PER_SHOT: [(&str, f64); 7] = [
    ("pistol", 0.003),
    ("revolver", 0.006),
    ("smg", 0.0035),
    ("assault_rifle", 0.0055),
    ("rifle", 0.0065),
    ("lmg_m60", 0.005),
    ("hmg_m2", 0.0018),
];
/// `BLOOM_MAX`
const BLOOM_MAX: [(&str, f64); 5] = [
    ("smg", 0.022),
    ("assault_rifle", 0.026),
    ("rifle", 0.032),
    ("lmg_m60", 0.038),
    ("hmg_m2", 0.02),
];

/// Cómo está el tirador al disparar (el último argumento de `shotSpread`).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Postura {
    pub ads: bool,
    /// Francotirador con su óptica.
    pub scoped: bool,
    pub airborne: bool,
    pub sliding: bool,
    pub crouching: bool,
    pub prone: bool,
    /// m/s en horizontal.
    pub speed: f64,
    /// Lo abierto por el fuego sostenido.
    pub bloom: f64,
}

/// `shotSpread(weapon, spec, s)`: ancho del cono (rad).
pub fn dispersion(w: &Arma, s: &Postura) -> f64 {
    let bloom = o(s.bloom, 0.0) * if s.ads { BLOOM_ADS } else { 1.0 };
    let mira = match (s.ads, s.scoped) {
        (true, true) => 0.08,
        (true, false) => 0.35,
        _ => 1.0,
    };
    let base = w.spread * mira;
    let Some(&manejo) = buscar(&HANDLING, w.id) else {
        return base; // machete, lanzadores y lanzables: van adonde se apunta
    };
    let postura = if s.prone {
        PRONE_MULT
    } else if s.crouching && !s.sliding {
        CROUCH_MULT
    } else {
        1.0
    };
    let rapidez = js::max(0.0, o(s.speed, 0.0) - STILL_SPEED) / (WALK_SPEED - STILL_SPEED);
    let mut de_mas = if s.airborne {
        AIR_ADD
    } else if s.sliding {
        SLIDE_ADD
    } else {
        MOVE_ADD * js::min(1.6, rapidez)
    };
    de_mas *= manejo
        * match (s.ads, s.scoped) {
            (true, true) => ADS_MOVE_SNIPER,
            (true, false) => ADS_MOVE,
            _ => 1.0,
        };
    if !s.ads {
        de_mas += buscar(&HIP_ADD, w.id).copied().unwrap_or(0.0);
    }
    (base + de_mas + bloom) * postura
}

/// `decayBloom(bloom, dt)`
pub fn decaer_bloom(bloom: f64, dt: f64) -> f64 {
    if bloom > 1e-6 {
        bloom * js::exp(-js::max(0.0, dt) / BLOOM_DECAY_S)
    } else {
        0.0
    }
}

/// `bloomAfterShot(weapon, bloom, sinceShot)`
pub fn bloom_tras_tiro(arma: &str, bloom: f64, desde_el_anterior: f64) -> f64 {
    let Some(por_tiro) = buscar(&BLOOM_PER_SHOT, arma) else {
        return 0.0;
    };
    js::min(
        buscar(&BLOOM_MAX, arma).copied().unwrap_or(0.025),
        decaer_bloom(bloom, desde_el_anterior) + por_tiro,
    )
}

/// `PELLET_INNER`: perdigones en el anillo interior.
const PELLET_INNER: f64 = 2.0;
const PELLET_INNER_R: f64 = 0.2;
const PELLET_OUTER_R: f64 = 0.6;

/// `pelletOffset(i, count, cone, rot, jA, jR)`: el desvío `[u, v]` del perdigón `i` de `cuantos`.
pub fn perdigon(i: f64, cuantos: f64, cono: f64, giro: f64, j_a: f64, j_r: f64) -> [f64; 2] {
    let dentro = if cuantos > PELLET_INNER + 1.0 {
        PELLET_INNER
    } else {
        0.0
    };
    let en_anillo = i < dentro;
    let (n, k, extra, radio) = if en_anillo {
        (dentro, i, PI / 2.0, PELLET_INNER_R)
    } else {
        (cuantos - dentro, i - dentro, 0.0, PELLET_OUTER_R)
    };
    let a = giro + extra + ((k + 0.25 * j_a) / n) * PI * 2.0;
    let r = cono * radio * (1.0 + 0.15 * j_r);
    [js::cos(a) * r, js::sin(a) * r]
}

/// `canSuppress(weaponId)`
pub fn puede_silenciar(arma: &str) -> bool {
    ARMAS_CON_ROSCA.contains(&arma)
}

/// `isShotSuppressed(attachments, weaponId, fitted)`
pub fn tiro_silenciado(tiene: bool, arma: &str, puesto: bool) -> bool {
    puesto && tiene && puede_silenciar(arma)
}

/// `SUPPRESSOR_LOOT_COPIES`
pub const SUPPRESSOR_LOOT_COPIES: u32 = 4;
/// `SUPPRESSOR_LOOT_SHARE`
pub const SUPPRESSOR_LOOT_SHARE: f64 = 0.035;
/// `SUPPRESSED_MAX_HEAR`
pub const SUPPRESSED_MAX_HEAR: f64 = 90.0;
