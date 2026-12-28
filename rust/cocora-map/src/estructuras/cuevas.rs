//! Sección 2 de `buildStructuresSteps`: cuevas rocosas en las montañas (piso nivelado en la malla, paredes y fondo de
//! cilindros, bóveda de cajas y botín).

use super::{Cueva, Estructuras};
use crate::contexto::Contexto;
use crate::terreno::V;
use crate::valle_datos::{superficie as sup, CELL_SIZE, GRID_SIZE, WATER_LEVEL, WORLD_HALF};
use cocora_math::js;
use cocora_math::noise::smoothstep;
use std::f64::consts::PI;

struct DefCueva {
    name: &'static str,
    cx: f64,
    cz: f64,
    yaw: f64,
    width: f64,
    length: f64,
    loot: [&'static str; 3],
}

pub(super) fn colocar(ctx: &mut Contexto, e: &mut Estructuras) {
    let defs = [
        DefCueva {
            name: "Cueva del Cóndor",
            cx: 210.0,
            cz: 190.0,
            yaw: -2.35,
            width: 8.6,
            length: 16.5,
            loot: ["sniper", "medkit", "ammo"],
        },
        DefCueva {
            name: "Gruta de Morrogacho",
            cx: -98.0,
            cz: -218.0,
            yaw: 0.0,
            width: 8.6,
            length: 16.0,
            loot: ["rifle", "shotgun", "medkit"],
        },
        DefCueva {
            name: "Túnel del Farallón",
            cx: -224.0,
            cz: 52.0,
            yaw: PI / 2.0,
            width: 8.4,
            length: 16.0,
            loot: ["sniper", "smg", "bandage"],
        },
    ];
    for cd in defs {
        let sin_y = js::sin(cd.yaw);
        let cos_y = js::cos(cd.yaw);
        let ent_x = cd.cx + sin_y * (cd.length * 0.5 + 2.0);
        let ent_z = cd.cz + cos_y * (cd.length * 0.5 + 2.0);
        let floor_y = js::max(WATER_LEVEL + 4.5, ctx.altura(ent_x, ent_z));
        let half_w = cd.width * 0.5;
        let half_l = cd.length * 0.5;
        let clearance_h = 4.1;

        // Piso interior y explanada de la entrada, sobre la malla
        let rad = half_l + 9.0;
        let vx0 = js::max(0.0, js::floor((cd.cx - rad + WORLD_HALF) / CELL_SIZE));
        let vx1 = js::min(GRID_SIZE, js::ceil((cd.cx + rad + WORLD_HALF) / CELL_SIZE));
        let vz0 = js::max(0.0, js::floor((cd.cz - rad + WORLD_HALF) / CELL_SIZE));
        let vz1 = js::min(GRID_SIZE, js::ceil((cd.cz + rad + WORLD_HALF) / CELL_SIZE));
        let t = &mut ctx.terreno;
        let mut vz = vz0;
        while vz <= vz1 {
            let wz = (vz - GRID_SIZE / 2.0) * CELL_SIZE;
            let mut vx = vx0;
            while vx <= vx1 {
                let wx = (vx - GRID_SIZE / 2.0) * CELL_SIZE;
                let dx = wx - cd.cx;
                let dz = wz - cd.cz;
                let lz = dx * sin_y + dz * cos_y;
                let lx = dx * cos_y - dz * sin_y;
                let over_x = js::max(0.0, js::abs(lx) - (half_w + 0.8));
                let over_z = if lz < -half_l - 0.8 {
                    -half_l - 0.8 - lz
                } else if lz > half_l + 4.5 {
                    lz - (half_l + 4.5)
                } else {
                    0.0
                };
                let dist_out = js::hypot(&[over_x, over_z]);
                let idx = vz as usize * V + vx as usize;
                if dist_out <= 0.001 {
                    t.heights[idx] = floor_y as f32;
                    t.surfaces[idx] = sup::CAVE_ROCK;
                } else if dist_out < 5.5 && lz > 0.0 {
                    let w = smoothstep(1.0 - dist_out / 5.5);
                    t.heights[idx] = (f64::from(t.heights[idx]) * (1.0 - w) + floor_y * w) as f32;
                }
                vx += 1.0;
            }
            vz += 1.0;
        }

        ctx.excluir(cd.cx, cd.cz, half_l + 7.5);
        ctx.excluir(ent_x, ent_z, 6.5);

        // Paredes laterales y fondo: cilindros superpuestos
        let mut s = -half_l;
        while s <= half_l + 0.5 {
            for side in [-1.0, 1.0] {
                let wx = cd.cx + sin_y * s + cos_y * (side * (half_w + 0.85));
                let wz = cd.cz + cos_y * s - sin_y * (side * (half_w + 0.85));
                ctx.cilindro(
                    wx,
                    wz,
                    1.15,
                    floor_y - 1.0,
                    floor_y + 11.5,
                    "cave_wall",
                    None,
                );
            }
            s += 1.6;
        }
        // Pilares del arco de la entrada
        for side in [-1.0, 1.0] {
            let lx = side * (half_w + 0.6);
            let lz = half_l + 0.6;
            let x = cd.cx + sin_y * lz + cos_y * lx;
            let z = cd.cz + cos_y * lz - sin_y * lx;
            ctx.cilindro(x, z, 1.5, floor_y - 1.0, floor_y + 5.4, "cave_wall", None);
        }
        let mut lx = -half_w;
        while lx <= half_w {
            let bx = cd.cx - sin_y * (half_l + 0.85) + cos_y * lx;
            let bz = cd.cz - cos_y * (half_l + 0.85) - sin_y * lx;
            ctx.cilindro(
                bx,
                bz,
                1.2,
                floor_y - 1.0,
                floor_y + 11.5,
                "cave_back",
                None,
            );
            lx += 1.5;
        }

        // Bóveda de roca: rectángulo orientado en celdas de ~2,4 m, cada una con su AABB
        let roof_top_y = floor_y + 12.2;
        let roof_w = cd.width + 3.4;
        let roof_l = cd.length + 2.4;
        let nx = js::max(1.0, js::ceil(roof_w / 2.4));
        let nz = js::max(1.0, js::ceil(roof_l / 2.4));
        let cw = roof_w / nx;
        let cl = roof_l / nz;
        let ext = 0.5 * (cw * js::abs(cos_y) + cl * js::abs(sin_y));
        let ext_z = 0.5 * (cw * js::abs(sin_y) + cl * js::abs(cos_y));
        let mut iz = 0.0;
        while iz < nz {
            let lz = -0.3 - roof_l * 0.5 + (iz + 0.5) * cl;
            let mut ix = 0.0;
            while ix < nx {
                let lx = -roof_w * 0.5 + (ix + 0.5) * cw;
                let rx = cd.cx + sin_y * lz + cos_y * lx;
                let rz = cd.cz + cos_y * lz - sin_y * lx;
                let y0 = floor_y + clearance_h;
                ctx.caja(
                    rx - ext,
                    rx + ext,
                    y0,
                    roof_top_y,
                    rz - ext_z,
                    rz + ext_z,
                    true,
                    "cave_roof",
                    None,
                    false,
                );
                ix += 1.0;
            }
            iz += 1.0;
        }

        // Botín dentro de la cueva
        let y = floor_y + 0.04;
        ctx.agregar_botin(
            cd.cx - sin_y * 3.2,
            y,
            cd.cz - cos_y * 3.2,
            Some(cd.loot[0]),
            true,
        );
        ctx.agregar_botin(
            cd.cx + cos_y * 1.8,
            y,
            cd.cz - sin_y * 1.8,
            Some(cd.loot[1]),
            true,
        );
        let (x, z) = (
            cd.cx - cos_y * 1.8 + sin_y * 2.0,
            cd.cz + sin_y * 1.8 + cos_y * 2.0,
        );
        ctx.agregar_botin(x, y, z, Some(cd.loot[2]), true);

        e.caves.push(Cueva {
            name: cd.name,
            x: cd.cx,
            z: cd.cz,
            floor_y,
            roof_top_y,
            clearance_h,
            yaw: cd.yaw,
            width: cd.width,
            length: cd.length,
        });
    }
}
