//! Cercas de los senderos y obstáculos tácticos de cobertura de `buildProps`: muros, sacos de café, barriles,
//! carretas, cercas rurales y troncos caídos alrededor de `tacticalHubs`.

use super::{giro_ortogonal, vuelta, Gen, Instancia};
use crate::formas::tronco_caido;
use crate::terreno::senderos;
use crate::valle_datos::{
    superficie as sup, Poi, BODEGA_RIO, CASERIO_ESTE, FINCA_OCASO, FINCA_PALMA, LUMBER_CAMP,
    PUESTO_NORTE, PUESTO_SUR, SALENTO, WATER_LEVEL, WORLD_SIZE,
};
use cocora_math::js;
use std::f64::consts::PI;

/// `tacticalHubs`: centro y radio.
fn hubs() -> [(f64, f64, f64); 8] {
    let h = |p: Poi, r: f64| (p.x, p.z, r);
    [
        h(SALENTO, 58.0),
        h(FINCA_OCASO, 34.0),
        h(FINCA_PALMA, 34.0),
        h(BODEGA_RIO, 32.0),
        h(PUESTO_NORTE, 28.0),
        h(PUESTO_SUR, 28.0),
        h(CASERIO_ESTE, 32.0),
        h(LUMBER_CAMP, 32.0),
    ]
}

/// Cercas de madera bordeando los 8 primeros senderos.
pub(super) fn cercas_senderos(g: &mut Gen) {
    let trails = senderos();
    for &[ax, az, bx, bz] in trails.iter().take(8) {
        let seg_len = js::hypot(&[bx - ax, bz - az]);
        if seg_len < 18.0 {
            continue;
        }
        let dir_x = (bx - ax) / seg_len;
        let dir_z = (bz - az) / seg_len;
        let perp_x = -dir_z;
        let perp_z = dir_x;
        let fence_rot_y = js::atan2(dir_x, dir_z) + PI * 0.5;
        let mut d = 10.0;
        while d < seg_len - 10.0 {
            let side = if js::floor(d / 14.0) % 2.0 == 0.0 {
                1.0
            } else {
                -1.0
            };
            let fx = ax + dir_x * d + perp_x * (side * 4.7);
            let fz = az + dir_z * d + perp_z * (side * 4.7);
            d += 14.5;
            if g.agua(fx, fz).dist_from_edge < 8.5 {
                continue;
            }
            let fy = g.altura(fx, fz);
            let surf = g.superficie(fx, fz);
            if fy <= WATER_LEVEL + 0.9
                || surf == sup::TOWN_COBBLESTONE
                || surf == sup::SCORCHED_EARTH
            {
                continue;
            }
            if g.pendiente(fx, fz) > 0.45 || !g.cabe(fx, fz, 1.8) {
                continue;
            }
            g.ctx.excluir(fx, fz, 1.8);
            g.ctx.caja_orientada(
                fx,
                fz,
                1.76,
                0.24,
                fence_rot_y,
                fy - 0.4,
                fy + 1.14,
                false,
                "fence",
            );
            g.p.fences.push(Instancia {
                x: fx,
                y: fy,
                z: fz,
                scale: 1.0,
                rot_y: fence_rot_y,
            });
        }
    }
}

/// Punto al azar alrededor de un hub: `ang = rng()·2π`, `dist = base + rng()·r·k`.
fn alrededor(g: &mut Gen, hub: (f64, f64, f64), base: f64, k: f64) -> (f64, f64) {
    let ang = vuelta(g.r());
    let dist = base + g.r() * (hub.2 * k);
    (hub.0 + js::cos(ang) * dist, hub.1 + js::sin(ang) * dist)
}

/// Muros, sacos, barriles, carretas, cercas rurales y troncos caídos, en ese orden.
pub(super) fn obstaculos(g: &mut Gen) {
    let hubs = hubs();

    // 1. Muros bajos de piedra/adobe
    let mut i = 0;
    while i < 1400 && g.p.stone_walls.len() < 48 {
        let hub = (i < 900).then(|| hubs[i % hubs.len()]);
        i += 1;
        let ang = vuelta(g.r());
        let dist = match hub {
            Some(h) => 14.0 + g.r() * h.2,
            None => 0.0,
        };
        let (wx, wz) = match hub {
            Some(h) => (h.0 + js::cos(ang) * dist, h.1 + js::sin(ang) * dist),
            None => {
                let wx = (g.r() - 0.5) * (WORLD_SIZE - 60.0);
                (wx, (g.r() - 0.5) * (WORLD_SIZE - 60.0))
            }
        };
        if g.agua(wx, wz).dist_from_edge < 7.0 {
            continue;
        }
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy <= WATER_LEVEL + 0.8
            || surf == sup::CAVE_ROCK
            || surf == sup::DIRT_TRAIL
            || g.pendiente(wx, wz) > 0.42
        {
            continue;
        }
        if !g.cabe(wx, wz, 2.3) {
            continue;
        }
        let rot_y = giro_ortogonal(g, 0.14);
        g.ctx.excluir(wx, wz, 2.0);
        g.ctx.caja_orientada(
            wx,
            wz,
            1.7,
            0.28,
            rot_y,
            gy - 0.6,
            gy + 1.18,
            false,
            "stone_wall",
        );
        g.p.stone_walls.push(Instancia {
            x: wx,
            y: gy,
            z: wz,
            scale: 1.0,
            rot_y,
        });
    }

    // 2. Sacos de café apilados
    let mut i = 0;
    while i < 1400 && g.p.coffee_sacks.len() < 54 {
        let hub = hubs[i % hubs.len()];
        i += 1;
        let (wx, wz) = alrededor(g, hub, 8.0, 0.85);
        if g.agua(wx, wz).dist_from_edge < 6.5 {
            continue;
        }
        let gy = g.altura(wx, wz);
        if gy <= WATER_LEVEL + 0.8
            || g.superficie(wx, wz) == sup::CAVE_ROCK
            || g.pendiente(wx, wz) > 0.45
        {
            continue;
        }
        if !g.cabe(wx, wz, 1.35) {
            continue;
        }
        let scale = 0.9 + g.r() * 0.28;
        g.ctx.excluir(wx, wz, 1.2);
        g.ctx.caja(
            wx - 0.72 * scale,
            wx + 0.72 * scale,
            gy - 0.4,
            gy + 0.96 * scale,
            wz - 0.58 * scale,
            wz + 0.58 * scale,
            true,
            "sacks",
            None,
            false,
        );
        let rot_y = vuelta(g.r());
        g.p.coffee_sacks.push(Instancia {
            x: wx,
            y: gy,
            z: wz,
            scale,
            rot_y,
        });
    }

    // 3. Barriles de madera y metal
    let mut i = 0;
    while i < 1400 && g.p.barrels.len() < 52 {
        let hub = hubs[i % hubs.len()];
        i += 1;
        let (wx, wz) = alrededor(g, hub, 9.0, 0.9);
        if g.agua(wx, wz).dist_from_edge < 6.5 {
            continue;
        }
        let gy = g.altura(wx, wz);
        if gy <= WATER_LEVEL + 0.8
            || g.superficie(wx, wz) == sup::CAVE_ROCK
            || g.pendiente(wx, wz) > 0.48
        {
            continue;
        }
        if !g.cabe(wx, wz, 1.1) {
            continue;
        }
        let scale = 0.92 + g.r() * 0.22;
        g.ctx.excluir(wx, wz, 0.95);
        g.ctx.cilindro(
            wx,
            wz,
            0.44 * scale,
            gy - 0.4,
            gy + 1.12 * scale,
            "barrel",
            None,
        );
        let rot_y = vuelta(g.r());
        g.p.barrels.push(Instancia {
            x: wx,
            y: gy,
            z: wz,
            scale,
            rot_y,
        });
    }

    // 4. Carretas tradicionales cafeteras
    let mut i = 0;
    while i < 1000 && g.p.wooden_carts.len() < 22 {
        let hub = hubs[i % hubs.len()];
        i += 1;
        let (wx, wz) = alrededor(g, hub, 12.0, 1.0);
        if g.agua(wx, wz).dist_from_edge < 7.0 {
            continue;
        }
        let gy = g.altura(wx, wz);
        if gy <= WATER_LEVEL + 0.9
            || g.superficie(wx, wz) == sup::CAVE_ROCK
            || g.pendiente(wx, wz) > 0.35
        {
            continue;
        }
        if !g.cabe(wx, wz, 2.2) {
            continue;
        }
        let rot_y = giro_ortogonal(g, 0.14);
        g.ctx.excluir(wx, wz, 2.0);
        g.ctx
            .caja_orientada(wx, wz, 1.3, 0.78, rot_y, gy - 0.4, gy + 1.22, true, "cart");
        g.p.wooden_carts.push(Instancia {
            x: wx,
            y: gy,
            z: wz,
            scale: 1.0,
            rot_y,
        });
    }

    // 5. Cercas rurales de madera
    let mut i = 0;
    while i < 1800 && g.p.fences.len() < 72 {
        i += 1;
        let wx = (g.r() - 0.5) * (WORLD_SIZE - 56.0);
        let wz = (g.r() - 0.5) * (WORLD_SIZE - 56.0);
        if g.agua(wx, wz).dist_from_edge < 7.0 {
            continue;
        }
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy <= WATER_LEVEL + 0.8
            || surf == sup::CAVE_ROCK
            || surf == sup::DIRT_TRAIL
            || surf == sup::TOWN_COBBLESTONE
        {
            continue;
        }
        if g.pendiente(wx, wz) > 0.48 || !g.cabe(wx, wz, 2.2) {
            continue;
        }
        let rot_y = giro_ortogonal(g, 0.12);
        g.ctx.excluir(wx, wz, 1.95);
        g.ctx.caja_orientada(
            wx,
            wz,
            1.82,
            0.22,
            rot_y,
            gy - 0.4,
            gy + 1.14,
            false,
            "fence",
        );
        g.p.fences.push(Instancia {
            x: wx,
            y: gy,
            z: wz,
            scale: 1.0,
            rot_y,
        });
    }

    // 6. Troncos caídos musgosos
    let mut i = 0;
    while i < 1600 && g.p.fallen_logs.len() < 46 {
        i += 1;
        let wx = (g.r() - 0.5) * (WORLD_SIZE - 48.0);
        let wz = (g.r() - 0.5) * (WORLD_SIZE - 48.0);
        if g.agua(wx, wz).dist_from_edge < 6.5 {
            continue;
        }
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy <= WATER_LEVEL + 0.8
            || surf == sup::CAVE_ROCK
            || surf == sup::TOWN_COBBLESTONE
            || surf == sup::DIRT_TRAIL
        {
            continue;
        }
        if g.pendiente(wx, wz) > 0.48 || !g.cabe(wx, wz, 2.3) {
            continue;
        }
        let rot_y = giro_ortogonal(g, 0.18);
        let scale = 0.92 + g.r() * 0.25;
        g.ctx.excluir(wx, wz, 2.1);
        let lb = tronco_caido(wx, wz, scale, rot_y);
        g.ctx.caja_orientada(
            lb.cx,
            lb.cz,
            lb.half_long,
            lb.half_wide,
            lb.yaw,
            gy - 0.4,
            gy + lb.top,
            true,
            "fallen_log",
        );
        g.p.fallen_logs.push(Instancia {
            x: wx,
            y: gy,
            z: wz,
            scale,
            rot_y,
        });
    }
}
