//! Sección 5B, parte 2, de `buildStructuresSteps`: cráter en el centro del mapa y el helicóptero AH-64D estrellado en
//! él (piso aplanado, colisión de fuselaje, alas, cola y restos, y botín).

use super::{Caido, Crater, Estructuras, Helicoptero};
use crate::contexto::Contexto;
use crate::terreno::V;
use crate::valle_datos::{superficie as sup, CELL_SIZE, GRID_SIZE, WATER_LEVEL, WORLD_HALF};
use cocora_math::js;
use std::f64::consts::PI;

/// Recorre los vértices de la malla entre `[x0, x1]` y `[z0, z1]` (en el mundo, ya calculados como en JS), en el
/// orden de los bucles de JS (`wx = (vx - GRID_SIZE / 2) * CELL_SIZE`).
fn vertices([x0, x1, z0, z1]: [f64; 4], mut f: impl FnMut(f64, f64, usize)) {
    let vx0 = js::max(0.0, js::floor((x0 + WORLD_HALF) / CELL_SIZE));
    let vx1 = js::min(GRID_SIZE, js::ceil((x1 + WORLD_HALF) / CELL_SIZE));
    let vz0 = js::max(0.0, js::floor((z0 + WORLD_HALF) / CELL_SIZE));
    let vz1 = js::min(GRID_SIZE, js::ceil((z1 + WORLD_HALF) / CELL_SIZE));
    let mut vz = vz0;
    while vz <= vz1 {
        let mut vx = vx0;
        while vx <= vx1 {
            let wx = (vx - GRID_SIZE / 2.0) * CELL_SIZE;
            let wz = (vz - GRID_SIZE / 2.0) * CELL_SIZE;
            f(wx, wz, vz as usize * V + vx as usize);
            vx += 1.0;
        }
        vz += 1.0;
    }
}

pub(super) fn colocar(ctx: &mut Contexto, e: &mut Estructuras) {
    // Cráter
    let (crater_x, crater_z) = (2.0, 2.0);
    let base_rim_y = js::max(WATER_LEVEL + 3.6, ctx.altura(crater_x, crater_z));
    let outer_r = 11.2;
    let inner_r = 7.4;
    let depth = 2.65;
    {
        let t = &mut ctx.terreno;
        let caja = [
            crater_x - outer_r - 3.0,
            crater_x + outer_r + 3.0,
            crater_z - outer_r - 3.0,
            crater_z + outer_r + 3.0,
        ];
        vertices(caja, |wx, wz, idx| {
            let dc = js::hypot(&[wx - crater_x, wz - crater_z]);
            if dc > outer_r + 2.5 {
                return;
            }
            if dc <= inner_r {
                let bowl = js::cos((dc / inner_r) * PI * 0.5);
                t.heights[idx] = js::max(WATER_LEVEL + 0.55, base_rim_y - bowl * depth) as f32;
                t.surfaces[idx] = sup::SCORCHED_EARTH;
            } else if dc <= outer_r {
                let rim_t = (dc - inner_r) / (outer_r - inner_r);
                let berm = js::sin(rim_t * PI) * 0.92;
                t.heights[idx] =
                    (base_rim_y * 0.65 + f64::from(t.heights[idx]) * 0.35 + berm) as f32;
                t.surfaces[idx] = sup::SCORCHED_EARTH;
            }
        });
    }
    ctx.excluir(crater_x, crater_z, outer_r + 2.0);
    let bottom_y = ctx.altura(crater_x, crater_z);
    e.blast_crater = Some(Crater {
        x: crater_x,
        y: js::to_fixed(bottom_y, 3),
        rim_y: js::to_fixed(base_rim_y, 3),
        z: crater_z,
        radius: outer_r,
    });
    e.crater = Some((crater_x, crater_z, inner_r));

    // Piso del helicóptero, aplanado en el fondo
    let heli_floor_r = 6.2;
    let heli_floor_y = base_rim_y - depth + 0.15;
    {
        let t = &mut ctx.terreno;
        let r = heli_floor_r;
        vertices(
            [
                crater_x - r - 2.0,
                crater_x + r + 2.0,
                crater_z - r - 2.0,
                crater_z + r + 2.0,
            ],
            |wx, wz, idx| {
                let dc = js::hypot(&[wx - crater_x, wz - crater_z]);
                if dc > heli_floor_r + 2.0 {
                    return;
                }
                let tt = js::max(0.0, js::min(1.0, (dc - heli_floor_r) / 2.0));
                let h = f64::from(t.heights[idx]);
                t.heights[idx] = (heli_floor_y
                    + (js::max(h, heli_floor_y) - heli_floor_y) * tt * tt * (3.0 - 2.0 * tt))
                    as f32;
            },
        );
    }
    let heli_yaw = 0.52;
    let tail_x = crater_x - 9.6;
    let tail_z = crater_z + 4.3;
    let fallen = [(-4.0, 2.5, 2.3), (-4.5, -1.5, -0.9)]
        .into_iter()
        .map(|(ox, oz, yaw)| {
            let x = crater_x + ox * js::cos(heli_yaw) + oz * js::sin(heli_yaw);
            let z = crater_z - ox * js::sin(heli_yaw) + oz * js::cos(heli_yaw);
            Caido {
                x: js::to_fixed(x, 3),
                y: js::to_fixed(ctx.altura(x, z), 3),
                z: js::to_fixed(z, 3),
                yaw,
            }
        })
        .collect();
    let w = Helicoptero {
        model_id: "ah64d",
        x: crater_x,
        y: js::to_fixed(heli_floor_y, 3),
        z: crater_z,
        yaw: heli_yaw,
        tail_x,
        tail_y: js::to_fixed(ctx.altura(tail_x, tail_z), 3),
        tail_z,
        tail_yaw: 1.18,
        atmosphere_radius: 45.0,
        fallen,
    };
    ctx.excluir(w.x, w.z, 9.5);
    ctx.excluir(w.tail_x, w.tail_z, 6.5);

    let h_sin = js::sin(w.yaw);
    let h_cos = js::cos(w.yaw);
    let (h_right_x, h_right_z) = (h_cos, -h_sin);
    for (lz, rad, top) in [
        (5.10, 0.92, 1.75),
        (3.55, 1.24, 2.25),
        (1.80, 1.48, 2.75),
        (0.10, 1.56, 3.05),
        (-1.65, 1.32, 2.55),
    ] {
        ctx.cilindro(
            w.x + h_sin * lz,
            w.z + h_cos * lz,
            rad,
            w.y - 0.5,
            w.y + top,
            "heli_hull",
            None,
        );
    }
    for (lat, rad, top) in [(1.85, 0.88, 1.95), (3.05, 0.82, 1.75)] {
        let x = w.x + h_right_x * lat + h_sin * 0.3;
        let z = w.z + h_right_z * lat + h_cos * 0.3;
        ctx.cilindro(x, z, rad, w.y - 0.4, w.y + top, "heli_wing", None);
    }
    let t_sin = js::sin(w.tail_yaw);
    let t_cos = js::cos(w.tail_yaw);
    for (tl, rad, top) in [
        (-2.10, 0.78, 2.25),
        (-0.70, 0.72, 1.65),
        (0.75, 0.76, 1.55),
        (2.05, 0.82, 1.50),
    ] {
        let (x, z) = (w.tail_x + t_sin * tl, w.tail_z + t_cos * tl);
        ctx.cilindro(x, z, rad, w.tail_y - 0.4, w.tail_y + top, "heli_tail", None);
    }
    ctx.cilindro(
        w.x + 4.35,
        w.z + 1.95,
        1.15,
        w.y - 0.3,
        w.y + 1.15,
        "heli_debris",
        None,
    );
    ctx.cilindro(
        w.x - 3.55,
        w.z - 2.65,
        0.95,
        w.y - 0.3,
        w.y + 0.95,
        "heli_debris",
        None,
    );
    ctx.agregar_botin(w.x + 0.6, w.y + 0.05, w.z + 2.4, Some("rifle"), true);
    ctx.agregar_botin(w.x - 2.4, w.y + 0.05, w.z - 2.2, Some("medkit"), true);
    ctx.agregar_botin(
        w.tail_x + 1.2,
        w.tail_y + 0.05,
        w.tail_z + 1.5,
        Some("ammo"),
        true,
    );
    e.helicopter_wreck = Some(w);
}
