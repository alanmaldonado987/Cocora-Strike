//! Vegetación de `buildProps`: cafetales, peñascos, palmas de cera, árboles de niebla, arbustos de sigilo, helechos y
//! hierba alta, en ese orden.

use super::rocas::{color, forma};
use super::{vuelta, Gen, Instancia, Roca};
use crate::formas::{base_tronco, tronco};
use crate::rio::river_center_x;
use crate::valle_datos::{
    superficie as sup, BOULDER_HULL, COFFEE_TERRACE_ZONES, WATER_LEVEL, WORLD_HALF, WORLD_SIZE,
};
use cocora_math::js;
use cocora_math::noise::fbm_2d;

const ANDEAN_GREY_TINTS: [&str; 4] = ["#8a929d", "#7c8591", "#959da8", "#7e848a"];
const MOSSY_FOREST_TINTS: [&str; 3] = ["#627d59", "#6e8664", "#587252"];
const WET_BANK_TINTS: [&str; 3] = ["#4b5663", "#535f6d", "#495e54"];

/// `getForestDensity`: máscara de bosques densos y claros. `seed + 1777` se suma en `f64`, como en JS.
pub(super) fn densidad_bosque(seed: f64, wx: f64, wz: f64) -> f64 {
    fbm_2d((wx + 810.0) / 92.0, (wz - 430.0) / 92.0, seed + 1777.0, 3)
}

/// Tronco de una especie plantado en (wx, wz): su cilindro desde la base del tronco hasta `alto · scale`. Devuelve
/// la base (`trunkBaseY`), que es la `y` del objeto.
#[allow(clippy::too_many_arguments)]
pub(super) fn plantar(
    g: &mut Gen,
    especie: &str,
    wx: f64,
    wz: f64,
    gy: f64,
    scale: f64,
    rot_y: f64,
    alto: f64,
    tag: &'static str,
) -> f64 {
    let t = tronco(especie, wx, wz, scale, rot_y);
    let by = base_tronco(&g.ctx.terreno, t.x, t.z, t.r, gy);
    g.ctx
        .cilindro(t.x, t.z, t.r, by - 0.25, by + alto * scale, tag, None);
    by
}

/// `(rng() - 0.5) * (WORLD_SIZE - margen)`.
fn al_azar(g: &mut Gen, margen: f64) -> f64 {
    (g.r() - 0.5) * (WORLD_SIZE - margen)
}

/// `(rng() - 0.5) * (WORLD_SIZE - margen) + (rng() - 0.5) * jitter`.
pub(super) fn al_azar_jitter(g: &mut Gen, margen: f64, jitter: f64) -> f64 {
    let a = al_azar(g, margen);
    a + (g.r() - 0.5) * jitter
}

/// `{ scale: 0.75 + rng() * 0.70, rotY: rng() * 2π }`, en ese orden.
fn escala_giro(g: &mut Gen, base: f64, rango: f64) -> (f64, f64) {
    let scale = base + g.r() * rango;
    (scale, vuelta(g.r()))
}

pub(super) fn colocar(g: &mut Gen) {
    cafetales(g);
    penascos(g);
    palmas(g);
    arboles(g);
    arbustos(g);
    helechos(g);
    hierba(g);
}

fn cafetales(g: &mut Gen) {
    for cz in COFFEE_TERRACE_ZONES {
        let mut placed = 0;
        let mut attempt = 0;
        while attempt < 950 && placed < 85 {
            attempt += 1;
            let ang = vuelta(g.r());
            let rad = g.r().sqrt() * (cz.r - 4.0);
            let wx = cz.x + js::cos(ang) * rad + (g.r() - 0.5) * 2.8;
            let wz = cz.z + js::sin(ang) * rad + (g.r() - 0.5) * 2.8;
            if g.agua(wx, wz).dist_from_edge < 7.0 {
                continue;
            }
            let gy = g.altura(wx, wz);
            let surf = g.superficie(wx, wz);
            if gy <= WATER_LEVEL + 1.0 || surf == sup::DIRT_TRAIL || g.pendiente(wx, wz) > 0.78 {
                continue;
            }
            if !g.cabe(wx, wz, 1.3) {
                continue;
            }
            g.ctx.excluir(wx, wz, 1.25);
            let (scale, rot_y) = escala_giro(g, 0.75, 0.65);
            g.p.coffee_bushes.push(Instancia {
                x: wx,
                y: gy,
                z: wz,
                scale,
                rot_y,
            });
            placed += 1;
        }
    }
}

fn penascos(g: &mut Gen) {
    let mut i = 0;
    while i < 2000 && g.p.boulders.len() < 165 {
        let near_water = i < 340;
        i += 1;
        let wz = al_azar(g, 36.0);
        if js::abs(wz + 250.0) < 4.5 {
            continue;
        }
        let wx = if near_water {
            let wp_c = g.agua(river_center_x(wz), wz);
            if !wp_c.active {
                continue;
            }
            let lado = if g.r() < 0.5 { -1.0 } else { 1.0 };
            wp_c.center_x + lado * (wp_c.half_width + 3.2 + g.r() * 11.5)
        } else {
            al_azar(g, 36.0)
        };
        if js::abs(wx) > WORLD_HALF - 16.0 {
            continue;
        }
        let wp_here = g.agua(wx, wz);
        if wp_here.active && wp_here.dist_from_edge < 1.2 {
            continue;
        }
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy < WATER_LEVEL + 0.1
            || surf == sup::CAVE_ROCK
            || surf == sup::TOWN_COBBLESTONE
            || g.pendiente(wx, wz) > 0.95
        {
            continue;
        }
        let size_meters = 0.8 + js::pow(g.r(), 1.35) * 3.7;
        let radius = size_meters * 0.5;
        if !g.cabe(wx, wz, radius + 0.85) {
            continue;
        }
        g.ctx.excluir(wx, wz, radius + 0.55);
        let color_hex = if wp_here.active && wp_here.dist_from_edge < 12.0 {
            color(g, &WET_BANK_TINTS)
        } else if densidad_bosque(g.ctx.seed, wx, wz) > 0.42 && gy < 30.0 {
            color(g, &MOSSY_FOREST_TINTS)
        } else {
            color(g, &ANDEAN_GREY_TINTS)
        };
        let (s, rot) = forma(
            g,
            size_meters,
            [(0.88, 0.26), (0.8, 0.32), (0.88, 0.26)],
            0.62,
        );
        g.roca(wx, gy, wz, s, rot, 0.8, &BOULDER_HULL);
        g.p.boulders.push(Roca {
            x: wx,
            y: gy,
            z: wz,
            scale: size_meters,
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

fn palmas(g: &mut Gen) {
    let mut i = 0;
    while i < 4200 && g.p.wax_palms.len() < 195 {
        i += 1;
        let wx = al_azar_jitter(g, 42.0, 6.0);
        let wz = al_azar_jitter(g, 42.0, 6.0);
        if g.agua(wx, wz).dist_from_edge < 6.5 {
            continue;
        }
        // Agrupación orgánica: el generador solo se llama si la densidad es baja
        let density = densidad_bosque(g.ctx.seed, wx, wz);
        if density < 0.34 && g.r() > 0.18 {
            continue;
        }
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy < WATER_LEVEL + 1.0
            || gy > 44.0
            || surf == sup::CAVE_ROCK
            || surf == sup::TOWN_COBBLESTONE
        {
            continue;
        }
        if g.pendiente(wx, wz) > 0.68 || !g.cabe(wx, wz, 2.8) {
            continue;
        }
        let scale = 0.75 + g.r() * 0.70;
        g.ctx.excluir(wx, wz, 2.55);
        let rot_y = vuelta(g.r());
        let by = plantar(g, "waxPalms", wx, wz, gy, scale, rot_y, 16.4, "palm_trunk");
        g.p.wax_palms.push(Instancia {
            x: wx,
            y: by,
            z: wz,
            scale,
            rot_y,
        });
    }
}

fn arboles(g: &mut Gen) {
    let mut i = 0;
    while i < 4600 && g.p.cloud_trees.len() < 225 {
        i += 1;
        let wx = al_azar_jitter(g, 38.0, 5.0);
        let wz = al_azar_jitter(g, 38.0, 5.0);
        if g.agua(wx, wz).dist_from_edge < 5.5 {
            continue;
        }
        let density = densidad_bosque(g.ctx.seed, wx + 120.0, wz - 90.0);
        if density < 0.36 && g.r() > 0.20 {
            continue;
        }
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy < WATER_LEVEL + 0.9 || surf == sup::CAVE_ROCK || surf == sup::TOWN_COBBLESTONE {
            continue;
        }
        if g.pendiente(wx, wz) > 0.72 || !g.cabe(wx, wz, 3.6) {
            continue;
        }
        let scale = 0.75 + g.r() * 0.70;
        g.ctx.excluir(wx, wz, 3.2);
        let rot_y = vuelta(g.r());
        let by = plantar(g, "cloudTrees", wx, wz, gy, scale, rot_y, 6.5, "tree_trunk");
        g.p.cloud_trees.push(Instancia {
            x: wx,
            y: by,
            z: wz,
            scale,
            rot_y,
        });
    }
}

/// Superficie donde no crece la vegetación baja: empedrado, sendero o roca de cueva.
fn sin_vegetacion_baja(surf: u8) -> bool {
    surf == sup::TOWN_COBBLESTONE || surf == sup::DIRT_TRAIL || surf == sup::CAVE_ROCK
}

fn arbustos(g: &mut Gen) {
    let mut i = 0;
    while i < 4600 && g.p.stealth_bushes.len() < 290 {
        i += 1;
        let wx = al_azar(g, 32.0);
        let wz = al_azar(g, 32.0);
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy < WATER_LEVEL + 0.6 || sin_vegetacion_baja(surf) {
            continue;
        }
        if g.pendiente(wx, wz) > 0.72 || !g.cabe(wx, wz, 1.35) {
            continue;
        }
        let scale = 0.82 + g.r() * 0.52;
        g.ctx.excluir(wx, wz, 1.25);
        g.ctx.arbusto(wx, wz, 1.38);
        let rot_y = vuelta(g.r());
        g.p.stealth_bushes.push(Instancia {
            x: wx,
            y: gy,
            z: wz,
            scale,
            rot_y,
        });
    }
}

fn helechos(g: &mut Gen) {
    let mut i = 0;
    while i < 3400 && g.p.ferns.len() < 230 {
        i += 1;
        let wx = al_azar(g, 30.0);
        let wz = al_azar(g, 30.0);
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy < WATER_LEVEL + 0.35 || sin_vegetacion_baja(surf) {
            continue;
        }
        if g.pendiente(wx, wz) > 0.8 || !g.cabe(wx, wz, 1.05) {
            continue;
        }
        g.ctx.excluir(wx, wz, 0.95);
        let (scale, rot_y) = escala_giro(g, 0.75, 0.70);
        g.p.ferns.push(Instancia {
            x: wx,
            y: gy,
            z: wz,
            scale,
            rot_y,
        });
    }
}

fn hierba(g: &mut Gen) {
    let mut i = 0;
    while i < 4000 && g.p.tall_grass.len() < 310 {
        i += 1;
        let wx = al_azar(g, 28.0);
        let wz = al_azar(g, 28.0);
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy < WATER_LEVEL + 0.45 || sin_vegetacion_baja(surf) {
            continue;
        }
        if g.pendiente(wx, wz) > 0.75 || !g.cabe(wx, wz, 0.8) {
            continue;
        }
        g.ctx.excluir(wx, wz, 0.75);
        let (scale, rot_y) = escala_giro(g, 0.75, 0.70);
        g.p.tall_grass.push(Instancia {
            x: wx,
            y: gy,
            z: wz,
            scale,
            rot_y,
        });
    }
}
