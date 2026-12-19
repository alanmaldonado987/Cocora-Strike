//! Formas de colisión de los props del Valle: el cilindro de una roca (`fitRockCollider` de `shared/map/rockShape.js`),
//! los troncos de la vegetación (`natureTrunk` y `fallenLogBox` de `shared/map/natureColliders.js`) y la altura a la
//! que se planta un árbol (`trunkBaseY` de `shared/map/props.js`). Pruebas: `tests/props_paridad.rs`.

use crate::terreno::Terreno;
use crate::valle_datos::{FALLEN_LOG, NATURE_TRUNKS};
use cocora_math::js;

/// El contorno es un polígono y el cilindro lo envuelve: se encoge un poco para no dejar paredes invisibles
/// (`RADIUS_FIT`, privada en `rockShape.js`).
const RADIUS_FIT: f64 = 0.94;
/// La cima real puede quedar hasta ~3,5 % de la altura por encima del contorno (`TOP_MARGIN`, privada en
/// `rockShape.js`).
const TOP_MARGIN: f64 = 0.04;
/// Muestras del contorno del tronco en `trunkBaseY` (`TRUNK_BASE_SAMPLES` de `props.js`).
const TRUNK_BASE_SAMPLES: f64 = 8.0;

/// Un cilindro vertical: centro, radio y cima (`top` no se usa en los troncos y queda en 0).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CilindroRoca {
    pub x: f64,
    pub z: f64,
    pub r: f64,
    pub top: f64,
}

/// Caja orientada del tronco caído (`fallenLogBox`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CajaTronco {
    pub cx: f64,
    pub cz: f64,
    pub half_long: f64,
    pub half_wide: f64,
    pub yaw: f64,
    pub top: f64,
}

/// `fitRockCollider`: cilindro que envuelve el contorno `hull` de una roca dibujada en (x, y, z) con escala
/// (sx, sy, sz) y giro Euler XYZ (`rockHullWorld` y `fitCircle`).
#[allow(clippy::too_many_arguments)]
pub fn roca(
    x: f64,
    y: f64,
    z: f64,
    sx: f64,
    sy: f64,
    sz: f64,
    rot_x: f64,
    rot_y: f64,
    rot_z: f64,
    y_offset: f64,
    hull: &[[f64; 3]],
) -> CilindroRoca {
    // Matriz de giro como THREE.Euler 'XYZ' (R = Rx · Ry · Rz)
    let (a, b) = (js::cos(rot_x), js::sin(rot_x));
    let (c, d) = (js::cos(rot_y), js::sin(rot_y));
    let (e, f) = (js::cos(rot_z), js::sin(rot_z));
    let (ae, af, be, bf) = (a * e, a * f, b * e, b * f);
    let (m11, m12, m13) = (c * e, -c * f, d);
    let (m21, m22, m23) = (af + be * d, ae - bf * d, -b * c);
    let (m31, m32, m33) = (bf - ae * d, be + af * d, a * c);
    let base_y = y + y_offset;

    let mut top = f64::NEG_INFINITY;
    let mut pts = Vec::with_capacity(hull.len());
    for &[px, py, pz] in hull {
        let (lx, ly, lz) = (px * sx, py * sy, pz * sz);
        let wy = base_y + m21 * lx + m22 * ly + m23 * lz;
        if wy > top {
            top = wy;
        }
        pts.push((
            x + m11 * lx + m12 * ly + m13 * lz,
            z + m31 * lx + m32 * ly + m33 * lz,
        ));
    }

    // fitCircle
    let (mut min_x, mut max_x) = (f64::INFINITY, f64::NEG_INFINITY);
    let (mut min_z, mut max_z) = (f64::INFINITY, f64::NEG_INFINITY);
    for &(px, pz) in &pts {
        if px < min_x {
            min_x = px;
        }
        if px > max_x {
            max_x = px;
        }
        if pz < min_z {
            min_z = pz;
        }
        if pz > max_z {
            max_z = pz;
        }
    }
    let cx = (min_x + max_x) / 2.0;
    let cz = (min_z + max_z) / 2.0;
    let mut r = 0.0;
    for &(px, pz) in &pts {
        r = js::max(r, js::hypot(&[px - cx, pz - cz]));
    }
    CilindroRoca {
        x: cx,
        z: cz,
        r: r * RADIUS_FIT,
        top: top + TOP_MARGIN * js::max(js::max(sx, sy), sz),
    }
}

/// `modelToWorldXZ`: punto (px, pz) del modelo en el mundo, con la instancia en (wx, wz), escala y giro.
fn modelo_a_mundo(px: f64, pz: f64, wx: f64, wz: f64, scale: f64, rot_y: f64) -> (f64, f64) {
    let c = js::cos(rot_y);
    let s = js::sin(rot_y);
    (
        wx + (px * c + pz * s) * scale,
        wz + (-px * s + pz * c) * scale,
    )
}

/// `natureTrunk`: cilindro del tronco de una especie (clave de `NATURE_TRUNKS`). Entra en pánico si no existe.
pub fn tronco(especie: &str, wx: f64, wz: f64, scale: f64, rot_y: f64) -> CilindroRoca {
    let (_, t) = NATURE_TRUNKS
        .iter()
        .find(|(k, _)| *k == especie)
        .unwrap_or_else(|| panic!("especie sin tronco: {especie}"));
    let (x, z) = modelo_a_mundo(t.x, t.z, wx, wz, scale, rot_y);
    CilindroRoca {
        x,
        z,
        r: t.r * scale,
        top: 0.0,
    }
}

/// `fallenLogBox`: caja orientada del tronco caído, sobre su eje real.
pub fn tronco_caido(wx: f64, wz: f64, scale: f64, rot_y: f64) -> CajaTronco {
    let l = FALLEN_LOG;
    let (ax, az) = modelo_a_mundo(l.ax, l.az, wx, wz, scale, rot_y);
    let (bx, bz) = modelo_a_mundo(l.bx, l.bz, wx, wz, scale, rot_y);
    let dx = l.bx - l.ax;
    let dz = l.bz - l.az;
    // Con rotación Y = yaw, el eje X local apunta a (cos yaw, -sin yaw): el eje del tronco en el modelo es yaw0
    let yaw0 = js::atan2(-dz, dx);
    CajaTronco {
        cx: (ax + bx) / 2.0,
        cz: (az + bz) / 2.0,
        half_long: (js::hypot(&[dx, dz]) / 2.0 + l.half) * scale,
        half_wide: l.half * scale,
        yaw: yaw0 + rot_y,
        top: l.top * scale,
    }
}

/// `trunkBaseY`: la altura más baja del terreno bajo el tronco (centro y 8 puntos del contorno), sin pasar de `gy`.
pub fn base_tronco(t: &Terreno, x: f64, z: f64, r: f64, gy: f64) -> f64 {
    let mut y = js::min(gy, t.altura(x, z));
    let mut i = 0.0;
    while i < TRUNK_BASE_SAMPLES {
        let a = (i / TRUNK_BASE_SAMPLES) * std::f64::consts::PI * 2.0;
        y = js::min(y, t.altura(x + js::sin(a) * r, z + js::cos(a) * r));
        i += 1.0;
    }
    y
}
