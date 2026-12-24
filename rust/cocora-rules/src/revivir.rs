//! Reanimar desde lejos (`shared/revive.js`): el cuerpo de quien reanima se acerca al pecho del caído, y ahí es donde le
//! pueden dar. Las posiciones son `[x, z]`.

use crate::o;
use cocora_math::js;

/// `REVIVE_SHIFT_FROM`: hasta aquí (m) la mano llega inclinándose.
pub const REVIVE_SHIFT_FROM: f64 = 0.8;
/// `REVIVE_SHIFT_MAX`
pub const REVIVE_SHIFT_MAX: f64 = 0.9;
/// `REVIVE_SHIFT_RATE`, por segundo.
pub const REVIVE_SHIFT_RATE: f64 = 5.0;
/// `REVIVE_CHEST_LOCAL`: el pecho de un caído en el marco de su raíz.
pub const REVIVE_CHEST_LOCAL: [f64; 2] = [0.019, 0.23];

/// `reviveShiftFor(dist)`: cuánto se acerca el cuerpo con el pecho a `dist` m.
pub fn acercamiento(dist: f64) -> f64 {
    if dist > REVIVE_SHIFT_FROM {
        js::min(REVIVE_SHIFT_MAX, dist - REVIVE_SHIFT_FROM)
    } else {
        0.0
    }
}

/// `reviveChestXZ(pos, yaw, out)`: el pecho estimado de un caído.
pub fn pecho_xz(pos: [f64; 2], yaw: f64) -> [f64; 2] {
    let s = js::sin(o(yaw, 0.0));
    let c = js::cos(o(yaw, 0.0));
    let [px, pz] = REVIVE_CHEST_LOCAL;
    [pos[0] + px * c + pz * s, pos[1] - px * s + pz * c]
}

/// `reviveShiftGoal(fromX, fromZ, chestX, chestZ, out)`
pub fn meta_revivir(de: [f64; 2], pecho: [f64; 2]) -> [f64; 2] {
    let d = [pecho[0] - de[0], pecho[1] - de[1]];
    let dist = js::hypot(&d);
    let s = acercamiento(dist);
    if s > 0.0 {
        d.map(|x| (x / dist) * s)
    } else {
        [0.0; 2]
    }
}

/// `stepReviveShiftToward(cur, goal, dt, grounded)`
pub fn paso_revivir(cur: &mut [f64; 2], meta: [f64; 2], dt: f64, en_suelo: bool) {
    if !en_suelo {
        *cur = [0.0; 2];
        return;
    }
    let k = js::min(1.0, js::max(0.0, dt) * REVIVE_SHIFT_RATE);
    for (c, m) in cur.iter_mut().zip(meta) {
        *c += (m - *c) * k;
    }
    if cur.iter().all(|c| js::abs(*c) < 1e-4) && meta == [0.0; 2] {
        *cur = [0.0; 2];
    }
}

/// `bodyXZ(p, out)`: dónde está el cuerpo para los disparos, las explosiones y los drones.
pub fn cuerpo_xz(raiz: [f64; 2], acercado: [f64; 2]) -> [f64; 2] {
    [raiz[0] + o(acercado[0], 0.0), raiz[1] + o(acercado[1], 0.0)]
}
