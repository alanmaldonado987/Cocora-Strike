//! Lo que para un golpe antes de la salud: el chaleco (`shared/armor.js`) y el escudo antidisturbios
//! (`shared/shield.js`).

use crate::arma::{arma, Zona};
use crate::o;
use cocora_math::js;
use cocora_sim::config_datos::{player_state as ps, ONE_HAND_WEAPON_IDS};
use std::f64::consts::PI;

/// `ARMOR_MAX`
pub const ARMOR_MAX: f64 = 100.0;
/// `SHIELD_MAX`
pub const SHIELD_MAX: f64 = 150.0;
/// `SHIELD_FRONT_HALF_ANGLE`
const MEDIO_ANGULO_FRENTE: f64 = (70.0 * PI) / 180.0;
/// `SHIELD_BACK_HALF_ANGLE`
const MEDIO_ANGULO_ESPALDA: f64 = (55.0 * PI) / 180.0;

/// `isBulletSource(source)`: ¿el daño viene de una bala?
pub fn es_bala(causa: Option<&str>) -> bool {
    match causa {
        None | Some("" | "fists" | "throwable") => false,
        Some(id) => arma(id).is_some_and(|w| w.projectile.is_none()),
    }
}

/// Un golpe repartido entre la protección y lo que sigue.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Reparto {
    /// Lo que le queda al chaleco o al escudo.
    pub queda: f64,
    /// Lo que sigue de largo.
    pub damage: f64,
    pub absorbed: f64,
    /// El escudo se rompió con este golpe.
    pub broke: bool,
}

impl Reparto {
    fn intacto(queda: f64, damage: f64) -> Reparto {
        Reparto {
            queda,
            damage,
            absorbed: 0.0,
            broke: false,
        }
    }
}

/// `absorbWithArmor(armor, amount, source, isHeadshot, zone)`: solo balas al pecho o al abdomen; sin zona cuenta como el
/// pecho.
pub fn absorber_chaleco(
    chaleco: f64,
    golpe: f64,
    causa: Option<&str>,
    a_la_cabeza: bool,
    zona: Option<Zona>,
) -> Reparto {
    let actual = js::max(0.0, o(chaleco, 0.0));
    let cubre = matches!(zona, None | Some(Zona::Pecho | Zona::Abdomen));
    if actual <= 0.0 || a_la_cabeza || !cubre || golpe <= 0.0 || !es_bala(causa) {
        return Reparto::intacto(actual, golpe);
    }
    let perfora = causa.and_then(arma).and_then(|w| w.armor_pen);
    let perfora = js::max(0.0, js::min(1.0, perfora.unwrap_or(0.0)));
    let absorbed = js::min(actual, js::round(golpe * (1.0 - perfora)));
    Reparto {
        queda: actual - absorbed,
        damage: golpe - absorbed,
        absorbed,
        broke: false,
    }
}

/// `shieldWearOf(source)`: lo que gasta cada punto parado.
pub fn gasto_escudo(causa: Option<&str>) -> f64 {
    match causa {
        Some("sniper" | "hmg_m2") => 2.0,
        _ => 1.0,
    }
}

/// `shieldRaisedWith(equipped)`
pub fn escudo_levantado_con(equipada: &str) -> bool {
    equipada == "fists" || equipada == "melee" || ONE_HAND_WEAPON_IDS.contains(&equipada)
}

/// Dónde va el escudo.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PosturaEscudo {
    Frente,
    Espalda,
    Guardado,
}

impl PosturaEscudo {
    /// El nombre de JS (`'front'`, `'back'` o `'none'`).
    pub fn id(self) -> &'static str {
        match self {
            PosturaEscudo::Frente => "front",
            PosturaEscudo::Espalda => "back",
            PosturaEscudo::Guardado => "none",
        }
    }
}

/// `shieldPoseOf(s)`; `ocupado` junta `prone`, `swimming`, `healing`, `reviving`, `emote` y `drone`: la izquierda no puede
/// sostenerlo.
pub fn postura_escudo(equipada: &str, estado: Option<&str>, ocupado: bool) -> PosturaEscudo {
    if estado.is_some_and(|e| e != ps::GROUND && e != ps::SWIMMING) {
        return PosturaEscudo::Guardado;
    }
    if !ocupado && estado != Some(ps::SWIMMING) && escudo_levantado_con(equipada) {
        PosturaEscudo::Frente
    } else {
        PosturaEscudo::Espalda
    }
}

/// `shieldCoversZone(pose, zone, low)`; `bajo`, agachado o deslizándose.
pub fn escudo_tapa(postura: PosturaEscudo, zona: Option<Zona>, bajo: bool) -> bool {
    match postura {
        PosturaEscudo::Guardado => false,
        PosturaEscudo::Espalda => !matches!(zona, Some(Zona::Cabeza | Zona::Pierna)),
        PosturaEscudo::Frente => bajo || zona != Some(Zona::Pierna),
    }
}

/// `shieldStopsSource(source)`: balas y armas blancas.
pub fn escudo_para(causa: Option<&str>) -> bool {
    matches!(causa, Some("fists" | "melee")) || es_bala(causa)
}

/// `shieldCovers(p, fromX, fromZ, pose)`: ¿queda entre el jugador y un golpe que viene de `desde` (x, z)?
pub fn escudo_cubre(p: [f64; 2], yaw: f64, desde: [f64; 2], postura: PosturaEscudo) -> bool {
    let dx = desde[0] - p[0];
    let dz = desde[1] - p[1];
    let len = js::hypot(&[dx, dz]);
    if len < 1e-3 {
        return false;
    }
    let yaw = o(yaw, 0.0);
    let de_frente = (dx * js::sin(yaw) + dz * js::cos(yaw)) / len;
    match postura {
        PosturaEscudo::Guardado => false,
        PosturaEscudo::Frente => de_frente >= js::cos(MEDIO_ANGULO_FRENTE),
        PosturaEscudo::Espalda => -de_frente >= js::cos(MEDIO_ANGULO_ESPALDA),
    }
}

/// `absorbWithShield(shield, amount, covered, wear)`: si se rompe, lo que sobra pasa.
pub fn absorber_escudo(escudo: f64, golpe: f64, cubre: bool, gasto: f64) -> Reparto {
    let actual = js::max(0.0, o(escudo, 0.0));
    if !cubre || actual <= 0.0 || golpe <= 0.0 {
        return Reparto::intacto(actual, golpe);
    }
    let absorbed = js::min(actual / gasto, golpe);
    let queda = js::max(0.0, actual - absorbed * gasto);
    Reparto {
        queda,
        damage: golpe - absorbed,
        absorbed,
        broke: queda <= 0.0,
    }
}
