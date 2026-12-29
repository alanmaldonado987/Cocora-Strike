//! Secciones 4, 5 y 5B (primera parte) de `buildStructuresSteps`: plaza de Salento con el árbol de Navidad y sus
//! raíces (`growRootMounds`), pilas de troncos del campamento maderero, ruinas andinas y monumento COCORA.

use super::epoca::{maximo, modelo_era, tamano_era};
use super::{ArbolNavidad, EraFija, Estructuras, Monumento, PilaTroncos, Pilar, Ruina};
use crate::contexto::Contexto;
use crate::datos;
use crate::terreno::V;
use crate::valle_datos::{
    superficie as sup, CELL_SIZE, GRID_SIZE, LUMBER_CAMP, MOUNTAIN_RUINS, SALENTO, WATER_LEVEL,
    WORLD_HALF,
};
use cocora_math::js;
use cocora_math::noise::smoothstep;
use std::f64::consts::PI;

/// Radio (m) de la plaza del árbol que queda libre (`CHRISTMAS_PLAZA_RADIUS`).
const CHRISTMAS_PLAZA_RADIUS: f64 = 43.0;
/// Raíces del árbol: pendiente y alto máximo del montículo, y cuánto quedan enterradas.
const ROOT_MOUND_SLOPE: f64 = 0.4;
const ROOT_MOUND_MAX: f64 = 1.5;
const ROOT_BURY: f64 = 0.35;

/// Sección 4: plaza nivelada, árbol de Navidad (colocación fija) con sus raíces y el botín del borde.
pub(super) fn plaza(ctx: &mut Contexto, e: &mut Estructuras) {
    let s = SALENTO;
    let mut plaza_h = WATER_LEVEL + 4.5;
    let mut dz = -36.0;
    while dz <= 36.0 {
        let mut dx = -36.0;
        while dx <= 36.0 {
            if dx * dx + dz * dz <= 36.0 * 36.0 {
                plaza_h = js::max(plaza_h, ctx.altura(s.x + dx, s.z + dz));
            }
            dx += 4.0;
        }
        dz += 4.0;
    }
    ctx.nivelar(
        s.x,
        s.z,
        40.0,
        40.0,
        plaza_h,
        10.0,
        false,
        Some(sup::TOWN_COBBLESTONE),
    );
    ctx.excluir(s.x, s.z, CHRISTMAS_PLAZA_RADIUS);
    if let Some(m) = modelo_era("arbol_navidad") {
        let k = m.size / maximo(&m.dims);
        let (_, alto, _) = tamano_era("arbol_navidad");
        let ground_offset = m.ground * k;
        e.christmas_tree = Some(ArbolNavidad {
            x: s.x,
            y: js::to_fixed(plaza_h, 3),
            z: s.z,
            height: js::to_fixed(alto - ground_offset, 2),
        });
        let tree_y = js::to_fixed(plaza_h - ground_offset, 3);
        e.fixed_era.get_or_insert_with(Vec::new).push(EraFija {
            key: "arbol_navidad".to_string(),
            x: s.x,
            y: tree_y,
            z: s.z,
            rot_y: 0.0,
            bridge: None,
        });
        raices(ctx, s.x, tree_y, s.z, plaza_h);
    }
    ctx.agregar_botin(s.x - 40.0, plaza_h + 0.02, s.z - 6.0, Some("smg"), true);
    ctx.agregar_botin(s.x + 40.0, plaza_h + 0.02, s.z + 6.0, Some("medkit"), true);

    // Pueblo de Salento: la calle y sus lotes, empedrados y reservados (las casas, en casas.rs)
    let town = super::salento::rectangulo(s.x, s.z);
    ctx.nivelar(
        town.cx,
        town.cz,
        town.half_x,
        town.half_z,
        plaza_h,
        8.0,
        false,
        Some(sup::TOWN_COBBLESTONE),
    );
    let mut x = town.x0 + 6.0;
    while x < town.x1 + 6.0 {
        let mut z = town.z0 + 6.0;
        while z < town.z1 + 6.0 {
            ctx.excluir(js::min(x, town.x1), js::min(z, town.z1), 8.0);
            z += 10.0;
        }
        x += 10.0;
    }
    ctx.salento_town = Some(super::salento::Pueblo {
        y: js::to_fixed(plaza_h, 3),
        sidewalks: None,
    });
}

/// `growRootMounds`: la tierra sube a medio enterrar las raíces del árbol y se ensancha al pie del tronco.
fn raices(ctx: &mut Contexto, tx: f64, tree_y: f64, tz: f64, plaza_y: f64) {
    let Some(proxy) = datos::estructuras().modelo("arbol_navidad") else {
        return;
    };
    let Some(roots) = &proxy.roots else { return };
    let reach = ROOT_MOUND_MAX / ROOT_MOUND_SLOPE + 1.0;
    // Arranque de las escaleras: peldaños a menos de 1,5 m del piso (ahí no se toca el suelo)
    let mut low_treads = Vec::new();
    if let Some(tr) = &proxy.treads {
        for p in tr.chunks(6) {
            if tree_y + p[5] - plaza_y < 1.5 {
                low_treads.push((tx + p[0], tz + p[1]));
            }
        }
    }
    let raiz: Vec<&[f64]> = roots.chunks(3).collect();
    let max_r = raiz
        .iter()
        .fold(0.0, |a, r| js::max(a, js::hypot(&[r[0], r[1]])));
    let r_max = max_r + reach;
    let vx0 = js::max(0.0, js::floor((tx - r_max + WORLD_HALF) / CELL_SIZE));
    let vx1 = js::min(GRID_SIZE, js::ceil((tx + r_max + WORLD_HALF) / CELL_SIZE));
    let vz0 = js::max(0.0, js::floor((tz - r_max + WORLD_HALF) / CELL_SIZE));
    let vz1 = js::min(GRID_SIZE, js::ceil((tz + r_max + WORLD_HALF) / CELL_SIZE));
    let t = &mut ctx.terreno;
    let mut vz = vz0;
    while vz <= vz1 {
        let wz = vz * CELL_SIZE - WORLD_HALF;
        let mut vx = vx0;
        while vx <= vx1 {
            let wx = vx * CELL_SIZE - WORLD_HALF;
            let idx = vz as usize * V + vx as usize;
            vx += 1.0;
            let r = js::hypot(&[wx - tx, wz - tz]);
            if r > r_max {
                continue;
            }
            if low_treads
                .iter()
                .any(|&(sx, sz)| js::hypot(&[wx - sx, wz - sz]) < 3.0)
            {
                continue;
            }
            let mut target = f64::NEG_INFINITY;
            let mut near_root = false;
            for p in &raiz {
                let d = js::hypot(&[wx - (tx + p[0]), wz - (tz + p[1])]);
                if d > reach {
                    continue;
                }
                if d < 1.5 {
                    near_root = true;
                }
                target = js::max(target, tree_y + p[2] + ROOT_BURY - d * ROOT_MOUND_SLOPE);
            }
            let flare =
                plaza_y + 1.2 * smoothstep(js::max(0.0, js::min(1.0, 1.0 - (r - 4.0) / 8.0)));
            target = js::min(plaza_y + ROOT_MOUND_MAX, js::max(target, flare));
            if target > f64::from(t.heights[idx]) {
                t.heights[idx] = target as f32;
            }
            if near_root || r < 11.0 {
                t.surfaces[idx] = sup::DIRT_TRAIL;
            }
        }
        vz += 1.0;
    }
}

/// Campamento maderero: tres pilas de troncos sobre parcelas niveladas, con su caja orientada y botín encima.
pub(super) fn troncos(ctx: &mut Contexto, e: &mut Estructuras) {
    for (ox, oz, rot) in [(-15.0, 9.0, 0.2), (15.0, -8.0, -0.4), (-11.0, -14.0, 0.9)] {
        let lx = LUMBER_CAMP.x + ox;
        let lz = LUMBER_CAMP.z + oz;
        let ly = ctx.altura(lx, lz);
        ctx.nivelar(lx, lz, 2.8, 1.8, ly, 3.0, false, Some(sup::LUMBER_EARTH));
        let flat = ctx.altura(lx, lz);
        ctx.excluir(lx, lz, 4.8);
        ctx.caja_orientada(
            lx,
            lz,
            2.05,
            1.55,
            rot,
            flat - 0.8,
            flat + 1.55,
            true,
            "logs",
        );
        e.log_piles.push(PilaTroncos {
            x: lx,
            y: flat,
            z: lz,
            rot_y: rot,
        });
        ctx.agregar_botin(
            lx,
            flat + 1.56,
            lz,
            Some(if ox < 0.0 { "smg" } else { "ammo" }),
            true,
        );
    }
}

/// Sección 5: ruinas andinas sobre una terraza de piedra, con altar, pilares y botín.
pub(super) fn ruinas(ctx: &mut Contexto, e: &mut Estructuras) {
    let (rx, rz) = (MOUNTAIN_RUINS.x, MOUNTAIN_RUINS.z);
    let mut max_h = WATER_LEVEL + 4.0;
    let mut dz = -10.0;
    while dz <= 10.0 {
        let mut dx = -10.0;
        while dx <= 10.0 {
            max_h = js::max(max_h, ctx.altura(rx + dx, rz + dz));
            dx += 4.0;
        }
        dz += 4.0;
    }
    ctx.nivelar(
        rx,
        rz,
        11.5,
        11.5,
        max_h,
        5.5,
        false,
        Some(sup::RUINS_STONE),
    );
    let ry = max_h + 0.08;
    ctx.excluir(rx, rz, 16.0);
    ctx.caja(
        rx - 10.5,
        rx + 10.5,
        ry - 3.0,
        ry,
        rz - 10.5,
        rz + 10.5,
        true,
        "ruins_floor",
        None,
        false,
    );
    ctx.caja(
        rx - 1.6,
        rx + 1.6,
        ry,
        ry + 1.15,
        rz - 1.1,
        rz + 1.1,
        true,
        "altar",
        None,
        false,
    );
    ctx.agregar_botin(rx, ry + 1.16, rz, Some("sniper"), true);
    ctx.agregar_botin(rx - 3.5, ry + 0.04, rz + 2.5, Some("rifle"), true);
    ctx.agregar_botin(rx + 3.5, ry + 0.04, rz - 2.5, Some("medkit"), true);
    let mut pillars = Vec::new();
    for i in 0..8 {
        let ang = (f64::from(i) / 8.0) * PI * 2.0;
        let px = rx + js::cos(ang) * 8.2;
        let pz = rz + js::sin(ang) * 8.2;
        let ph = if i % 2 == 0 { 4.2 } else { 2.3 };
        ctx.cilindro(px, pz, 0.55, ry, ry + ph, "ruin_pillar", None);
        pillars.push(Pilar {
            x: px,
            y: ry,
            z: pz,
            h: ph,
        });
    }
    e.ruins.push(Ruina {
        x: rx,
        y: ry,
        z: rz,
        pillars,
    });
}

/// Sección 5B, parte 1: monumento COCORA con basamento, cercha y letras.
pub(super) fn monumento(ctx: &mut Contexto, e: &mut Estructuras) {
    let mut plaza_h = WATER_LEVEL + 6.0;
    let mut dz = -5.0;
    while dz <= 5.0 {
        let mut dx = -15.0;
        while dx <= 15.0 {
            plaza_h = js::max(plaza_h, ctx.altura(4.0 + dx, -88.0 + dz));
            dx += 3.0;
        }
        dz += 2.5;
    }
    ctx.nivelar(
        4.0,
        -88.0,
        15.5,
        5.2,
        plaza_h,
        5.5,
        false,
        Some(sup::TOWN_COBBLESTONE),
    );
    let m = Monumento {
        x: 4.0,
        y: js::to_fixed(plaza_h + 0.04, 3),
        z: -88.0,
        yaw: 0.0,
        width: 26.0,
        letter_height: 4.4,
    };
    ctx.excluir(m.x, m.z, 18.5);
    ctx.caja(
        m.x - 13.8,
        m.x + 13.8,
        m.y - 2.4,
        m.y + 0.68,
        m.z - 2.1,
        m.z + 2.1,
        true,
        "monument_plinth",
        None,
        false,
    );
    ctx.caja(
        m.x - 11.6,
        m.x + 11.6,
        m.y + 0.68,
        m.y + 4.45,
        m.z - 0.88,
        m.z - 0.46,
        false,
        "monument_truss",
        None,
        false,
    );
    for (li, cx) in [-10.5, -6.3, -2.1, 2.1, 6.3, 10.5].into_iter().enumerate() {
        let lx = m.x + cx;
        // La letra "R" sostiene la escultura del cóndor
        let extra = if li == 4 { 2.6 } else { 0.0 };
        let top = m.y + 0.68 + m.letter_height + extra;
        ctx.caja(
            lx - 1.55,
            lx + 1.55,
            m.y + 0.68,
            top,
            m.z - 0.65,
            m.z + 0.65,
            true,
            "monument_letter",
            None,
            false,
        );
    }
    ctx.agregar_botin(m.x, m.y + 0.70, m.z + 1.5, Some("sniper"), true);
    ctx.agregar_botin(m.x - 5.2, m.y + 0.04, m.z + 3.4, Some("medkit"), true);
    ctx.agregar_botin(m.x + 5.2, m.y + 0.04, m.z + 3.4, Some("ammo"), true);
    e.cocora_monument = Some(m);
}
