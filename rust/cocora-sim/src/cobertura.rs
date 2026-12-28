//! Cobertura táctica (`shared/physics/cover.js`): detectar un obstáculo bajo o una pared junto al jugador, leer los
//! botones que le importan y resolver tras cada paso entrar, seguir pegado, agacharse y asomarse.

use crate::colision::o_cero;
use crate::config_datos::{
    cover_config as cfg, cover_in, cover_mode, cover_peek, player_input_buttons as bt,
    player_state, PLAYER_CROUCH_EYE_HEIGHT, PLAYER_CROUCH_HEIGHT, PLAYER_HEIGHT, PLAYER_RADIUS,
};
use crate::estado::EstadoJugador;
use crate::mapa::MapaFisico;
use cocora_map::espacial::{Colisionador, Forma, IndiceColisiones};
use cocora_math::js;
use std::f64::consts::PI;

/// `createCoverHit()`: lo que devuelve `detectCover`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Cobertura {
    pub mode: f64,
    pub nx: f64,
    pub nz: f64,
    pub top: f64,
    pub side: f64,
    pub dist: f64,
}

/// `packCover(p)`: la cobertura en un entero de 16 bits: modo, asomarse, lado y el ángulo de la normal.
pub fn empacar_cobertura(e: &EstadoJugador) -> f64 {
    if e.cover_mode.is_nan() || e.cover_mode <= 0.0 {
        return 0.0;
    }
    let ang = js::atan2(o_cero(e.cover_nx), o_cero(e.cover_nz));
    let a8 = js::to_int32(js::round(((ang + PI) / (2.0 * PI)) * 256.0)) & 255;
    let lado = if e.cover_side > 0.0 {
        1
    } else if e.cover_side < 0.0 {
        2
    } else {
        0
    };
    let modo = js::to_int32(e.cover_mode) & 3;
    let asoma = (js::to_int32(e.cover_peek) & 3) << 2;
    f64::from(modo | asoma | (lado << 4) | (a8 << 6))
}

/// `x` como condición de JS (0 y NaN son falsos).
fn verdad(x: f64) -> bool {
    x != 0.0 && !x.is_nan()
}

/// `containsXZ(c, px, pz, m)`
fn contiene_xz(c: &Colisionador, px: f64, pz: f64, m: f64) -> bool {
    match c.forma {
        Forma::Cilindro { x, z, r, .. } => js::hypot(&[px - x, pz - z]) <= r + m,
        Forma::Caja {
            min_x,
            max_x,
            min_z,
            max_z,
            ..
        } => px >= min_x - m && px <= max_x + m && pz >= min_z - m && pz <= max_z + m,
    }
}

/// `solidAt(near, px, pz, y0, y1, margin)`
fn solido_en(
    idx: &IndiceColisiones,
    near: &[usize],
    px: f64,
    pz: f64,
    y0: f64,
    y1: f64,
    margin: f64,
) -> bool {
    near.iter().any(|&id| {
        let c = idx.colisionador(id);
        c.enabled && !(c.max_y() <= y0 || c.min_y() >= y1) && contiene_xz(c, px, pz, margin)
    })
}

/// `edgeOpen(near, bx, bz, nx, nz, side, y0, y1)`: ¿se acaba el obstáculo hacia `side`?
#[allow(clippy::too_many_arguments)]
fn borde_abierto(
    idx: &IndiceColisiones,
    near: &[usize],
    bx: f64,
    bz: f64,
    nx: f64,
    nz: f64,
    side: f64,
    y0: f64,
    y1: f64,
) -> bool {
    let tx = nz * side;
    let tz = -nx * side;
    for s in cfg::CORNER_PROBE {
        for d in cfg::CORNER_DEPTH {
            if solido_en(
                idx,
                near,
                bx + tx * s - nx * d,
                bz + tz * s - nz * d,
                y0,
                y1,
                cfg::CORNER_GAP,
            ) {
                return false;
            }
        }
    }
    true
}

/// `stackTopAt(near, px, pz, y)`: el techo de lo apilado sobre los pies.
fn cima_apilada(idx: &IndiceColisiones, near: &[usize], px: f64, pz: f64, y: f64) -> f64 {
    let mut top = f64::NEG_INFINITY;
    for &id in near {
        let c = idx.colisionador(id);
        if !c.enabled || c.max_y() <= y + 0.3 || c.min_y() > y + 2.4 {
            continue;
        }
        if contiene_xz(c, px, pz, 0.03) && c.max_y() > top {
            top = c.max_y();
        }
    }
    top - y
}

/// `detectCover(map, x, y, z, yaw, out, reach)`
pub fn detectar_cobertura(
    m: &mut dyn MapaFisico,
    x: f64,
    y: f64,
    z: f64,
    yaw: f64,
    reach: f64,
) -> Cobertura {
    let mut out = Cobertura::default();
    let idx = m.colisiones();
    let r = PLAYER_RADIUS + reach + 2.5;
    let near = idx.cerca(x, z, r, r);
    let mut best = f64::INFINITY;
    let mut bx = 0.0;
    let mut bz = 0.0;
    for &id in &near {
        let c = idx.colisionador(id);
        if !c.enabled {
            continue;
        }
        // Tiene que llegar al suelo donde está el jugador y sobresalir algo
        if c.min_y() > y + 0.45 || c.max_y() < y + cfg::LOW_MIN - 0.02 {
            continue;
        }
        let (cx, cz) = match c.forma {
            Forma::Cilindro {
                x: ox, z: oz, r, ..
            } => {
                let dx = x - ox;
                let dz = z - oz;
                let d = js::hypot(&[dx, dz]);
                let d = if verdad(d) { d } else { 1e-4 };
                (ox + (dx / d) * r, oz + (dz / d) * r)
            }
            Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                ..
            } => (
                js::max(min_x, js::min(max_x, x)),
                js::max(min_z, js::min(max_z, z)),
            ),
        };
        let d = js::hypot(&[x - cx, z - cz]);
        if d < 1e-3 || d - PLAYER_RADIUS > reach || d >= best {
            continue;
        }
        best = d;
        bx = cx;
        bz = cz;
    }
    if best == f64::INFINITY {
        return out;
    }
    let nx = (x - bx) / best;
    let nz = (z - bz) / best;
    // Alto real en el punto de contacto (un poco dentro del obstáculo: cajas apiladas, muro + baranda...)
    let top = cima_apilada(idx, &near, bx - nx * 0.08, bz - nz * 0.08, y);
    let mode = if (cfg::LOW_MIN..=cfg::LOW_MAX).contains(&top) {
        cover_mode::LOW
    } else if top >= cfg::WALL_MIN {
        cover_mode::WALL
    } else {
        return out;
    };
    let tx = nz;
    let tz = -nx;
    let low = mode == cover_mode::LOW;
    let probe_y0 = y + if low { 0.35 } else { 0.9 };
    let probe_y1 = y + if low { js::max(0.5, top - 0.1) } else { 1.6 };
    let right = borde_abierto(idx, &near, bx, bz, nx, nz, 1.0, probe_y0, probe_y1);
    let left = borde_abierto(idx, &near, bx, bz, nx, nz, -1.0, probe_y0, probe_y1);
    let side = if right && left && low {
        // Caja o jardinera estrecha: se asoma por encima
        0.0
    } else if right && left {
        // Columna: hacia donde mira
        let look_right = js::sin(yaw) * tx + js::cos(yaw) * tz;
        if look_right >= 0.0 {
            1.0
        } else {
            -1.0
        }
    } else if right {
        1.0
    } else if left {
        -1.0
    } else {
        0.0
    };
    out.mode = mode;
    out.nx = nx;
    out.nz = nz;
    out.top = top;
    out.side = side;
    out.dist = best;
    out
}

/// `clearCover(state)`
fn quitar_cobertura(e: &mut EstadoJugador) {
    e.cover_mode = cover_mode::NONE;
    e.cover_peek = cover_peek::NONE;
    e.cover_side = 0.0;
}

/// `readCoverInput(state, buttons, wishX, wishZ)`: los bits de `COVER_IN` de este paso (y la memoria del botón COVER).
pub fn leer_cobertura(e: &mut EstadoJugador, buttons: u32, wish_x: f64, wish_z: f64) -> u32 {
    let held = buttons & bt::COVER != 0;
    let mut bits = 0;
    if held && !e.prev_cover_held {
        bits |= cover_in::TOGGLE;
    }
    e.prev_cover_held = held;
    if buttons & bt::CROUCH != 0 && !e.prev_crouch_held {
        bits |= cover_in::CROUCH;
    }
    if buttons & bt::ADS != 0 {
        bits |= cover_in::ADS;
    }
    let moving = js::hypot(&[o_cero(wish_x), o_cero(wish_z)]) > 1e-3;
    if buttons & (bt::JUMP | bt::PRONE | bt::SLIDE) != 0 {
        bits |= cover_in::BREAK;
    }
    if buttons & bt::SPRINT != 0 && moving {
        bits |= cover_in::BREAK;
    }
    bits
}

/// `canCover(state)`
// (`!(… > 0)` a propósito: con NaN debe dar verdadero, como en JS)
#[allow(clippy::neg_cmp_op_on_partial_ord)]
fn puede_cubrirse(e: &EstadoJugador) -> bool {
    e.state == player_state::GROUND
        && e.on_ground
        && !e.is_swimming
        && !e.is_sliding
        && !e.is_vaulting
        && !e.is_prone
        && !e.is_diving
        && !(e.deploy_timer > 0.0)
}

/// `cornerStillThere(map, state, side)`
fn esquina_sigue(m: &mut dyn MapaFisico, e: &EstadoJugador, side: f64) -> bool {
    let idx = m.colisiones();
    let r = PLAYER_RADIUS + 1.6;
    let near = idx.cerca(e.x, e.z, r, r);
    let nx = e.cover_nx;
    let nz = e.cover_nz;
    let bx = e.x - nx * PLAYER_RADIUS;
    let bz = e.z - nz * PLAYER_RADIUS;
    let low = e.cover_mode == cover_mode::LOW;
    let top = if verdad(e.cover_top) {
        e.cover_top
    } else {
        1.0
    };
    let y0 = e.y + if low { 0.35 } else { 0.9 };
    let y1 = e.y + if low { js::max(0.5, top - 0.1) } else { 1.6 };
    borde_abierto(idx, &near, bx, bz, nx, nz, side, y0, y1)
}

/// `stepCover(state, bits, map)`: entrar, salir, seguir pegado, agacharse y asomarse.
pub fn paso_cobertura(e: &mut EstadoJugador, bits: u32, m: &mut dyn MapaFisico) {
    let in_cover = e.cover_mode > 0.0;
    if !in_cover && bits & cover_in::TOGGLE == 0 {
        if verdad(e.cover_peek) {
            quitar_cobertura(e);
        }
        return;
    }
    if !puede_cubrirse(e)
        || (in_cover && bits & (cover_in::BREAK | cover_in::CROUCH | cover_in::TOGGLE) != 0)
    {
        if in_cover {
            quitar_cobertura(e);
        }
        return;
    }
    let reach = if in_cover {
        cfg::KEEP_REACH
    } else {
        cfg::REACH
    };
    let hit = detectar_cobertura(m, e.x, e.y, e.z, o_cero(e.yaw), reach);
    if hit.mode == cover_mode::NONE {
        if in_cover {
            quitar_cobertura(e);
        }
        return;
    }
    // Se mantiene el lado de la esquina elegido mientras siga existiendo (no salta de lado al girar la cámara)
    let prev_side = o_cero(e.cover_side);
    e.cover_mode = hit.mode;
    e.cover_nx = js::round(hit.nx * 1000.0) / 1000.0;
    e.cover_nz = js::round(hit.nz * 1000.0) / 1000.0;
    e.cover_top = js::round(hit.top * 100.0) / 100.0;
    e.cover_side =
        if hit.side != 0.0 && prev_side != 0.0 && in_cover && esquina_sigue(m, e, prev_side) {
            prev_side
        } else {
            hit.side
        };
    let aiming = bits & cover_in::ADS != 0;
    if hit.mode == cover_mode::LOW {
        e.cover_peek = if !aiming {
            cover_peek::NONE
        } else if e.cover_side != 0.0 {
            cover_peek::SIDE
        } else {
            cover_peek::OVER
        };
        e.is_crouching = true;
    } else {
        e.cover_peek = if aiming && e.cover_side != 0.0 {
            cover_peek::SIDE
        } else {
            cover_peek::NONE
        };
    }
    // Pegado a la cobertura se avanza de lado y despacio
    let sp = js::hypot(&[o_cero(e.vx), o_cero(e.vz)]);
    if sp > cfg::MAX_SPEED {
        let k = cfg::MAX_SPEED / sp;
        e.vx *= k;
        e.vz *= k;
    }
}

/// `coverHitHeight(p)`: alto de la caja de impacto con cobertura; `None`, la de siempre.
pub fn alto_impacto(e: &EstadoJugador) -> Option<f64> {
    if e.cover_mode != cover_mode::LOW {
        return None;
    }
    let top = if verdad(e.cover_top) {
        e.cover_top
    } else {
        1.0
    };
    Some(if e.cover_peek == cover_peek::OVER {
        js::min(
            PLAYER_HEIGHT,
            js::max(PLAYER_CROUCH_HEIGHT, top + cfg::PEEK_OVER_EXTRA),
        )
    } else {
        // Agachado detrás: la cabeza queda a ras del obstáculo
        js::max(cfg::HUNKER_MIN, js::min(PLAYER_CROUCH_HEIGHT, top - 0.06))
    })
}

/// `coverEyeHeight(p)`: alto de los ojos con cobertura.
pub fn alto_ojos(e: &EstadoJugador) -> Option<f64> {
    let h = alto_impacto(e)?;
    Some(if e.cover_peek == cover_peek::SIDE {
        PLAYER_CROUCH_EYE_HEIGHT
    } else {
        h - 0.14
    })
}

/// Lo que devuelve `coverPeekPart`: un cilindro desplazado `(dx, dz)` de los pies, de `min_y` a `max_y` sobre ellos.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ParteAsomada {
    pub dx: f64,
    pub dz: f64,
    pub min_y: f64,
    pub max_y: f64,
    pub r: f64,
}

/// `coverPeekPart(p)`: la cabeza y el hombro que asoman por el lado de una esquina.
pub fn parte_asomada(e: &EstadoJugador) -> Option<ParteAsomada> {
    if e.cover_mode <= 0.0 || e.cover_peek != cover_peek::SIDE || !verdad(e.cover_side) {
        return None;
    }
    let low = e.cover_mode == cover_mode::LOW;
    let reach = if low {
        cfg::SIDE_REACH
    } else {
        cfg::LEAN_REACH
    };
    let tx = o_cero(e.cover_nz) * e.cover_side;
    let tz = -o_cero(e.cover_nx) * e.cover_side;
    let top = if low || e.is_crouching {
        PLAYER_CROUCH_HEIGHT
    } else {
        PLAYER_HEIGHT
    };
    Some(ParteAsomada {
        dx: tx * reach,
        dz: tz * reach,
        min_y: top - cfg::PEEK_PART_HEIGHT,
        max_y: top,
        r: cfg::PEEK_RADIUS,
    })
}
