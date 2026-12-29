//! Dónde le da un rayo a un cuerpo (`shared/hitbox.js`): cápsulas por postura, iguales para todos los personajes, y el
//! daño de cada zona. Las medidas de las cápsulas están horneadas en `datos::POSTURAS`.

use crate::arma::{Arma, Zona};
use crate::datos::POSTURAS;
use crate::rayos::V3;
use crate::{buscar, o};
use cocora_math::js;
use cocora_sim::cobertura::alto_impacto;
use cocora_sim::config_datos::{cover_mode, cover_peek, move_mode as mm, player_state as ps};
use cocora_sim::estado::EstadoJugador;
use std::sync::LazyLock;

/// `zoneDamageMult(zone, spec)`: la cabeza usa el `headshotMult` del arma; las demás, `ZONE_DAMAGE`.
pub fn dano_zona(zona: Zona, w: &Arma) -> f64 {
    match zona {
        Zona::Cabeza => o(w.headshot_mult, 1.0),
        Zona::Pecho => 1.0,
        Zona::Abdomen => 0.92,
        Zona::Brazo => 0.68,
        Zona::Pierna => 0.72,
    }
}

type Capsulas = &'static [(Zona, [f64; 7])];

/// Punto medio del cuerpo, sobre los pies.
const MID_Y: f64 = 0.85;
/// `REACH`: lo más lejos que llega alguna cápsula de ese punto, para descartar deprisa los tiros que pasan lejos.
static REACH: LazyLock<f64> = LazyLock::new(|| {
    let capsulas = POSTURAS.iter().flat_map(|(_, cs)| cs.iter());
    let lejos = capsulas.map(|(_, c)| {
        js::max(
            js::hypot(&[c[0], c[1] - MID_Y, c[2]]),
            js::hypot(&[c[3], c[4] - MID_Y, c[5]]),
        ) + c[6]
    });
    lejos.fold(f64::NEG_INFINITY, js::max) + 0.2
});

fn capsulas(postura: &str) -> Capsulas {
    // `|| HITBOX_POSES.stand`, la primera
    buscar(&POSTURAS, postura).copied().unwrap_or(POSTURAS[0].1)
}

/// Las posturas de caminar y de caminar agachado en las 8 direcciones (`LOCO8_KEYS`): f, fl, l, bl, b, br, r y fr.
const CAMINAR: [&str; 8] = [
    "walk_f", "walk_fl", "walk_l", "walk_bl", "walk_b", "walk_br", "walk_r", "walk_fr",
];
const CAMINAR_AGACHADO: [&str; 8] = [
    "crouchWalk_f",
    "crouchWalk_fl",
    "crouchWalk_l",
    "crouchWalk_bl",
    "crouchWalk_b",
    "crouchWalk_br",
    "crouchWalk_r",
    "crouchWalk_fr",
];

/// `moveDirKey(p)`: hacia dónde avanza respecto de su vista (la más cercana de las 8); nada a menos de 1 m/s.
fn direccion_de_avance(p: &EstadoJugador) -> Option<usize> {
    let (vx, vz) = (o(p.vx, 0.0), o(p.vz, 0.0));
    if vx * vx + vz * vz < 1.0 {
        return None;
    }
    let yaw = o(p.yaw, 0.0);
    let (s, c) = (js::sin(yaw), js::cos(yaw));
    let az = js::atan2(vx * c - vz * s, vx * s + vz * c);
    let k = js::round(az / (std::f64::consts::PI / 4.0));
    Some((((k % 8.0) + 8.0) % 8.0) as usize)
}

/// `dirPose(base, p)`: la variante de la postura hacia donde avanza, si está medida.
fn postura_al_avanzar(
    base: &'static str,
    variantes: &[&'static str; 8],
    p: &EstadoJugador,
) -> &'static str {
    direccion_de_avance(p)
        .map(|k| variantes[k])
        .filter(|v| buscar(&POSTURAS, v).is_some())
        .unwrap_or(base)
}

/// `isHeadFirst(p)`: cae en picada (avanza rápido hacia donde mira, o mira muy abajo sin frenar).
fn en_picada(p: &EstadoJugador) -> bool {
    let yaw = o(p.yaw, 0.0);
    let de_frente = o(p.vx, 0.0) * js::sin(yaw) + o(p.vz, 0.0) * js::cos(yaw);
    de_frente > 9.1 || (de_frente >= 5.6 && o(p.pitch, 0.0) < -0.7)
}

/// `hitboxPoseOf(p)`; `reviviendo` es `p.reviving`, que lo lleva la sala.
pub fn postura(p: &EstadoJugador, reviviendo: bool) -> &'static str {
    match p.state {
        ps::VEHICLE => return "seat",
        ps::SKYDIVING => return if en_picada(p) { "diveHead" } else { "dive" },
        ps::PARACHUTING => return "chute",
        _ => {}
    }
    let m = p.move_mode;
    if p.is_swimming || p.state == ps::SWIMMING || m == mm::SWIM || m == mm::SWIM_FAST {
        return if m == mm::SWIM_IDLE { "float" } else { "swim" };
    }
    if p.downed == Some(true) {
        return "downed";
    }
    if p.is_prone || p.is_diving || [mm::PRONE_IDLE, mm::PRONE_CRAWL, mm::DIVE].contains(&m) {
        return if m == mm::PRONE_CRAWL {
            "crawl"
        } else {
            "prone"
        };
    }
    if p.is_sliding {
        return "slide";
    }
    if reviviendo || m == mm::REVIVING || m == mm::DEPLOYED {
        return "kneel";
    }
    // Cubierto tras algo bajo: agachado; al asomarse por encima, de pie (`bajada_cobertura` lo baja)
    if p.cover_mode == cover_mode::LOW {
        return if p.cover_peek == cover_peek::OVER {
            "stand"
        } else {
            "crouch"
        };
    }
    if p.is_crouching {
        return if m == mm::CROUCH_WALK {
            postura_al_avanzar("crouchWalk", &CAMINAR_AGACHADO, p)
        } else {
            "crouch"
        };
    }
    match m {
        mm::JUMP | mm::FALL => "air",
        mm::WALK | mm::SPRINT => postura_al_avanzar("walk", &CAMINAR, p),
        _ => "stand",
    }
}

/// `coverBodyDrop(p)`: cuánto baja el cuerpo (m) tras una cobertura baja.
pub fn bajada_cobertura(p: &EstadoJugador, reviviendo: bool) -> f64 {
    if p.cover_mode != cover_mode::LOW {
        return 0.0;
    }
    // `COVER_TOP`: a qué altura acaba la cabeza
    let tope = match postura(p, reviviendo) {
        "stand" => 1.79,
        "crouch" => 1.485,
        _ => return 0.0,
    };
    alto_impacto(p).map_or(0.0, |h| js::max(0.0, tope - h))
}

/// Al mirar arriba o abajo el tronco se inclina: metros hacia delante por metro sobre la cintura y radián.
const LEAN: f64 = 0.3;
const WAIST_Y: f64 = 1.0;
/// `LEANS`: las posturas en las que se inclina (`walk` y `crouchWalk`, también en cada dirección).
fn se_inclina(postura: &str) -> bool {
    ["stand", "air", "crouch"].contains(&postura)
        || postura.starts_with("walk")
        || postura.starts_with("crouchWalk")
}

fn punto(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn resta(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

/// `rayCapsule(…)`: entrada de un rayo (dirección unitaria) en la cápsula a-b de radio r; −1 si no la toca, 0 si sale de
/// dentro.
pub fn rayo_capsula(org: V3, d: V3, a: V3, b: V3, r: f64) -> f64 {
    let ba = resta(b, a);
    let oa = resta(org, a);
    let baba = punto(ba, ba);
    let bard = punto(ba, d);
    let baoa = punto(ba, oa);
    let rdoa = punto(d, oa);
    let oaoa = punto(oa, oa);
    let k = js::min(1.0, js::max(0.0, baoa / baba));
    if oaoa - 2.0 * k * baoa + k * k * baba <= r * r {
        return 0.0;
    }
    let en_punta = |e: V3| {
        let eb = punto(d, e);
        let eh = eb * eb - (punto(e, e) - r * r);
        if eh < 0.0 {
            return -1.0;
        }
        let te = -eb - js::sqrt(eh);
        if te >= 0.0 {
            te
        } else {
            -1.0
        }
    };
    let aa = baba - bard * bard;
    if aa > 1e-9 {
        let bb = baba * rdoa - baoa * bard;
        let c = baba * oaoa - baoa * baoa - r * r * baba;
        let h = bb * bb - aa * c;
        if h < 0.0 {
            return -1.0;
        }
        let t = (-bb - js::sqrt(h)) / aa;
        let y = baoa + t * bard;
        if y > 0.0 && y < baba {
            return if t >= 0.0 { t } else { -1.0 };
        }
        return en_punta(if y <= 0.0 { oa } else { resta(org, b) });
    }
    // Rayo a lo largo de la cápsula: la punta de delante
    en_punta(if bard > 0.0 { oa } else { resta(org, b) })
}

/// `bodyPoint(p, zone)`: el centro de una zona del cuerpo en el mundo (a dónde apuntan los bots).
pub fn punto_del_cuerpo(p: &EstadoJugador, reviviendo: bool, zona: Zona) -> V3 {
    let pose = postura(p, reviviendo);
    let cs = capsulas(pose);
    let (_, k) = cs.iter().find(|(z, _)| *z == zona).unwrap_or(&cs[0]);
    let yaw = if pose == "seat" { 0.0 } else { o(p.yaw, 0.0) };
    let (s, c) = (js::sin(yaw), js::cos(yaw));
    let lx = (k[0] + k[3]) / 2.0;
    let lz = (k[2] + k[5]) / 2.0;
    [
        p.x + lx * c + lz * s,
        p.y + (k[1] + k[4]) / 2.0 - bajada_cobertura(p, reviviendo),
        p.z - lx * s + lz * c,
    ]
}

/// Un cuerpo al que se le dispara (`body` de `rayHitsBody`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cuerpo<'a> {
    pub pies: V3,
    pub yaw: f64,
    pub pitch: f64,
    /// Lo que da `postura`.
    pub postura: &'a str,
}

/// Dónde dio un rayo.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GolpeCuerpo {
    pub dist: f64,
    pub zona: Zona,
}

/// Mirando hacia arriba el cuerpo se echa atrás más que hacia delante al mirar abajo.
const LEAN_UP: f64 = 0.44;
/// Metros que baja la cabeza mirando abajo a 1 rad, y el alto de la cabeza sobre la cintura al que se refieren.
const LOOK_DOWN_DROP: f64 = 0.14;
const HEAD_OVER_WAIST: f64 = 0.6;
/// Agachado la cadera va más abajo.
const CROUCH_WAIST_Y: f64 = 0.75;

/// `hitboxWaistY(pose)`
fn cintura_de(postura: &str) -> f64 {
    if postura.starts_with("crouch") {
        CROUCH_WAIST_Y
    } else {
        WAIST_Y
    }
}

/// `hitboxLook(pitch, pose)`: `(lean, drop)`, metros hacia delante y hacia abajo por metro sobre la cintura.
fn mirada(pitch: f64, postura: &str) -> (f64, f64) {
    if o(pitch, 0.0) == 0.0 || !se_inclina(postura) {
        return (0.0, 0.0);
    }
    let p = js::max(-1.0, js::min(1.0, pitch));
    let inclina = -p * if p > 0.0 { LEAN_UP } else { LEAN };
    let baja = if p < 0.0 {
        (LOOK_DOWN_DROP * js::pow(-p, 1.5)) / HEAD_OVER_WAIST
    } else {
        0.0
    };
    (inclina, baja)
}

/// `rayHitsBody(o, d, body, maxDist, inflate)`: `de_mas` ensancha cada cápsula (el machete es un tajo, no un punto).
pub fn rayo_a_cuerpo(
    org: V3,
    d: V3,
    cuerpo: &Cuerpo,
    max: f64,
    de_mas: f64,
) -> Option<GolpeCuerpo> {
    let r = resta(org, cuerpo.pies);
    // Lejos de la línea del tiro: ni se mira
    let largo = -(r[0] * d[0] + (r[1] - MID_Y) * d[1] + r[2] * d[2]);
    let alcance = *REACH + de_mas;
    if largo < -alcance || largo > max + alcance {
        return None;
    }
    let cx = r[0] + d[0] * largo;
    let cy = r[1] - MID_Y + d[1] * largo;
    let cz = r[2] + d[2] * largo;
    if cx * cx + cy * cy + cz * cz > alcance * alcance {
        return None;
    }
    // Al marco del cuerpo (el giro del avatar lleva su +Z a (sin yaw, cos yaw))
    let yaw = if cuerpo.postura == "seat" {
        0.0
    } else {
        o(cuerpo.yaw, 0.0)
    };
    let (s, c) = (js::sin(yaw), js::cos(yaw));
    let lo = [r[0] * c - r[2] * s, r[1], r[0] * s + r[2] * c];
    let ld = [d[0] * c - d[2] * s, d[1], d[0] * s + d[2] * c];
    let (inclina, baja) = mirada(cuerpo.pitch, cuerpo.postura);
    let cintura = if inclina != 0.0 || baja != 0.0 {
        cintura_de(cuerpo.postura)
    } else {
        WAIST_Y
    };
    let mut primero: Option<GolpeCuerpo> = None;
    // Lo primero que no es un brazo: el arma en la mano no hace de escudo
    let mut tronco: Option<GolpeCuerpo> = None;
    for &(zona, k) in capsulas(cuerpo.postura) {
        let ha = if k[1] > cintura { k[1] - cintura } else { 0.0 };
        let hb = if k[4] > cintura { k[4] - cintura } else { 0.0 };
        let a = [k[0], k[1] - ha * baja, k[2] + ha * inclina];
        let b = [k[3], k[4] - hb * baja, k[5] + hb * inclina];
        let t = rayo_capsula(lo, ld, a, b, k[6] + de_mas);
        if t < 0.0 || t > max {
            continue;
        }
        let golpe = Some(GolpeCuerpo { dist: t, zona });
        if primero.is_none_or(|g| t < g.dist) {
            primero = golpe;
        }
        if zona != Zona::Brazo && tronco.is_none_or(|g| t < g.dist) {
            tronco = golpe;
        }
    }
    let golpe = primero?;
    let zona = match tronco {
        Some(g) if golpe.zona == Zona::Brazo && g.zona != Zona::Pierna => g.zona,
        _ => golpe.zona,
    };
    Some(GolpeCuerpo { zona, ..golpe })
}
