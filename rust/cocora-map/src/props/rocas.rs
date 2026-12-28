//! Rocas de `buildProps`: las del borde del cráter, las del cauce del río (con su espuma) y los cantos de las orillas.

use super::{vuelta, Gen, Instancia, Roca};
use crate::rio::river_center_x;
use crate::valle_datos::{BOULDER_HULL, COBBLE_HULL, LAGUNA, WATER_LEVEL, WORLD_HALF, WORLD_SIZE};
use cocora_math::js;
use std::f64::consts::PI;

const CRATER_COLORS: [&str; 3] = ["#57534e", "#65605b", "#4d5359"];
const WET_RIVER_ROCK_COLORS: [&str; 4] = ["#46525e", "#3e4a56", "#505e6b", "#4b6154"];
/// Alto del canto rodado del cauce con escala 1 (`RIVER_COBBLE_MODEL_HEIGHT`).
const RIVER_COBBLE_MODEL_HEIGHT: f64 = 0.68;

/// Color al azar de una lista: `lista[Math.floor(rng() * lista.length)]`.
pub(super) fn color(g: &mut Gen, lista: &[&'static str]) -> &'static str {
    lista[js::floor(g.r() * lista.len() as f64) as usize]
}

/// Escalas y giro de una roca: `s * (base + rng() * rango)` en cada eje y `(rng() - 0.5) * k` / `rng() * 2π`.
pub(super) fn forma(g: &mut Gen, s: f64, ejes: [(f64, f64); 3], k: f64) -> ([f64; 3], [f64; 3]) {
    let sx = s * (ejes[0].0 + g.r() * ejes[0].1);
    let sy = s * (ejes[1].0 + g.r() * ejes[1].1);
    let sz = s * (ejes[2].0 + g.r() * ejes[2].1);
    let rx = (g.r() - 0.5) * k;
    let ry = vuelta(g.r());
    let rz = (g.r() - 0.5) * k;
    ([sx, sy, sz], [rx, ry, rz])
}

/// Diez peñascos alrededor del cráter de explosión.
pub(super) fn crater(g: &mut Gen) {
    let (craterx, craterz, inner_r) = g.e.crater.expect("falta el cráter de las estructuras");
    for i in 0..10 {
        let ang = (f64::from(i) / 10.0) * PI * 2.0 + (g.r() - 0.5) * 0.28;
        let rr = inner_r + 1.4 + g.r() * 1.6;
        let rx = craterx + js::cos(ang) * rr;
        let rz = craterz + js::sin(ang) * rr;
        let ry = g.altura(rx, rz);
        let sz = 1.05 + g.r() * 0.85;
        let (s, rot) = forma(g, sz, [(0.9, 0.22), (0.82, 0.28), (0.9, 0.22)], 0.45);
        g.roca(rx, ry, rz, s, rot, 0.5, &BOULDER_HULL);
        g.p.boulders.push(Roca {
            x: rx,
            y: ry,
            z: rz,
            scale: sz,
            sx: s[0],
            sy: s[1],
            sz: s[2],
            rot_x: rot[0],
            rot_y: rot[1],
            rot_z: rot[2],
            color_hex: CRATER_COLORS[i as usize % CRATER_COLORS.len()],
        });
    }
}

/// Rocas del cauce cada 13,5 m, que asoman del agua, con su espuma.
pub(super) fn cauce(g: &mut Gen) {
    let mut wz = -WORLD_HALF + 18.0;
    while wz <= LAGUNA.mouth_start_z - 8.0 {
        let cerca_puente = g.e.bridges.iter().any(|br| js::abs(wz - br.z) < 12.0);
        if cerca_puente || js::abs(wz + 250.0) < 4.5 {
            wz += 13.5;
            continue;
        }
        let cx = river_center_x(wz) + (g.r() - 0.5) * 9.2;
        let bed_y = g.altura(cx, wz);
        let rock_scale = 1.35 + g.r() * 1.15;
        let emergence_y = js::max(bed_y + 0.15, WATER_LEVEL - 0.18);
        let (s, rot) = forma(
            g,
            rock_scale,
            [(0.95, 0.22), (0.78, 0.22), (0.95, 0.22)],
            0.55,
        );
        // El modelo tiene la base en y=0 (alto 0.68·sy): se apoya en el lecho y se estira lo justo para asomar
        let drawn_sy = s[1] + (emergence_y - bed_y) / RIVER_COBBLE_MODEL_HEIGHT;
        g.roca(
            cx,
            bed_y,
            wz,
            [s[0], drawn_sy, s[2]],
            rot,
            0.4,
            &COBBLE_HULL,
        );
        let color_hex = color(g, &WET_RIVER_ROCK_COLORS);
        g.p.river_cobbles.push(Roca {
            x: cx,
            y: bed_y,
            z: wz,
            scale: rock_scale,
            sx: s[0],
            sy: drawn_sy,
            sz: s[2],
            rot_x: rot[0],
            rot_y: rot[1],
            rot_z: rot[2],
            color_hex,
        });
        let rot_y = vuelta(g.r());
        g.p.river_foam.push(Instancia {
            x: cx,
            y: WATER_LEVEL + 0.05,
            z: wz,
            scale: rock_scale * 0.95,
            rot_y,
        });
        wz += 13.5;
    }
}

/// Cantos rodados en las orillas del río y la desembocadura de la laguna, hasta tener 110 en `riverCobbles`.
pub(super) fn orillas(g: &mut Gen) {
    let mut i = 0;
    while i < 950 && g.p.river_cobbles.len() < 110 {
        let in_lagoon_zone = i % 3 == 0;
        i += 1;
        let wz = if in_lagoon_zone {
            LAGUNA.mouth_start_z + g.r() * (LAGUNA.end_z - LAGUNA.mouth_start_z)
        } else {
            (g.r() - 0.5) * (WORLD_SIZE - 44.0)
        };
        if js::abs(wz + 250.0) < 4.5 || g.e.bridges.iter().any(|br| js::abs(wz - br.z) < 9.5) {
            continue;
        }
        let side = if g.r() < 0.5 { -1.0 } else { 1.0 };
        let wp_center = g.agua(river_center_x(wz), wz);
        if !wp_center.active {
            continue;
        }
        let shore_offset = wp_center.half_width + 0.6 + g.r() * 6.8;
        let rx = wp_center.center_x + side * shore_offset;
        if js::abs(rx) > WORLD_HALF - 16.0 {
            continue;
        }
        let ry = g.altura(rx, wz);
        if ry < WATER_LEVEL - 0.15 || g.pendiente(rx, wz) > 0.72 {
            continue;
        }
        let sz = 0.68 + js::pow(g.r(), 1.3) * 1.65;
        if !g.cabe(rx, wz, sz * 0.5 + 0.55) {
            continue;
        }
        g.ctx.excluir(rx, wz, sz * 0.45 + 0.35);
        let (s, rot) = forma(g, sz, [(0.92, 0.28), (0.72, 0.28), (0.92, 0.28)], 0.85);
        g.roca(rx, ry, wz, s, rot, 0.6, &COBBLE_HULL);
        let color_hex = color(g, &WET_RIVER_ROCK_COLORS);
        g.p.river_cobbles.push(Roca {
            x: rx,
            y: ry,
            z: wz,
            scale: sz,
            sx: s[0],
            sy: s[1],
            sz: s[2],
            rot_x: rot[0],
            rot_y: rot[1],
            rot_z: rot[2],
            color_hex,
        });
    }
}
