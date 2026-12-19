//! Fauna de `buildProps`: osos, jaguares y capibaras en tierra (`placeGroundAnimal`) y los 6 cóndores.

use super::{vuelta, Gen};
use crate::rio::river_center_x;
use crate::valle_datos::{superficie as sup, SALENTO, WATER_LEVEL, WORLD_HALF, WORLD_SIZE};
use cocora_math::js;

/// `placeGroundAnimal`: hasta `count` animales en 1300 intentos; con `river_near`, junto al río.
fn en_tierra(g: &mut Gen, species: &'static str, count: usize, river_near: bool) {
    let mut placed = 0;
    let mut attempt = 0;
    while attempt < 1300 && placed < count {
        attempt += 1;
        let wz = (g.r() - 0.5) * (WORLD_SIZE - 90.0);
        let wx = if river_near {
            let wp_c = g.agua(river_center_x(wz), wz);
            if !wp_c.active {
                continue;
            }
            let lado = if g.r() < 0.5 { -1.0 } else { 1.0 };
            wp_c.center_x + lado * (wp_c.half_width + 2.5 + g.r() * 11.0)
        } else {
            (g.r() - 0.5) * (WORLD_SIZE - 90.0)
        };
        if js::abs(wx) > WORLD_HALF - 20.0 {
            continue;
        }
        if !river_near && js::hypot(&[wx - SALENTO.x, wz - SALENTO.z]) < 62.0 {
            continue;
        }
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy <= WATER_LEVEL + 0.4 || surf == sup::CAVE_ROCK || g.pendiente(wx, wz) > 0.58 {
            continue;
        }
        if !g.cabe(wx, wz, 2.2) {
            continue;
        }
        g.ctx.excluir(wx, wz, 1.9);
        g.ctx.animal(species, wx, gy, wz);
        placed += 1;
    }
}

pub(super) fn colocar(g: &mut Gen) {
    en_tierra(g, "bear", 8, false);
    en_tierra(g, "jaguar", 7, false);
    en_tierra(g, "capybara", 12, true);
    for _ in 0..6 {
        let angle = vuelta(g.r());
        let rad = 85.0 + g.r() * 115.0;
        let cx = js::cos(angle) * rad;
        let cz = js::sin(angle) * rad;
        let y = js::max(58.0, g.altura(cx, cz) + 36.0 + g.r() * 16.0);
        g.ctx.animal("condor", cx, y, cz);
    }
}
