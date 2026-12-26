//! Especies de CocoraStrikeUnity (`placeSpecies` de `buildProps`): árboles y palmas de selva, guadua y plátano. Van
//! al final para no cambiar dónde quedó lo anterior.

use super::vegetacion::{al_azar_jitter, densidad_bosque, plantar};
use super::{vuelta, Gen, Instancia, Props};
use crate::valle_datos::{superficie as sup, WATER_LEVEL};

/// Las opciones de `placeSpecies`. `density` es `[dx, dz, umbral, probabilidad]`.
struct OpcionesEspecie {
    margin: f64,
    water_edge: f64,
    max_water_dist: Option<f64>,
    min_above_water: f64,
    max_slope: f64,
    exclusion_r: f64,
    register_r: f64,
    scale_min: f64,
    scale_range: f64,
    density: Option<[f64; 4]>,
    forbid_trail: bool,
    key: &'static str,
    trunk_h: f64,
    tag: &'static str,
}

/// `placeSpecies(list, max, attempts, opts)`.
fn especie(
    g: &mut Gen,
    lista: fn(&mut Props) -> &mut Vec<Instancia>,
    max: usize,
    attempts: u32,
    o: &OpcionesEspecie,
) {
    let mut i = 0;
    while i < attempts && lista(&mut g.p).len() < max {
        i += 1;
        let wx = al_azar_jitter(g, o.margin, 6.0);
        let wz = al_azar_jitter(g, o.margin, 6.0);
        let edge = g.agua(wx, wz).dist_from_edge;
        if edge < o.water_edge {
            continue;
        }
        if o.max_water_dist.is_some_and(|m| edge > m) {
            continue;
        }
        if let Some([dx, dz, umbral, prob]) = o.density {
            let d = densidad_bosque(g.ctx.seed, wx + dx, wz + dz);
            if d < umbral && g.r() > prob {
                continue;
            }
        }
        let gy = g.altura(wx, wz);
        let surf = g.superficie(wx, wz);
        if gy < WATER_LEVEL + o.min_above_water
            || surf == sup::CAVE_ROCK
            || surf == sup::TOWN_COBBLESTONE
        {
            continue;
        }
        if o.forbid_trail && surf == sup::DIRT_TRAIL {
            continue;
        }
        if g.pendiente(wx, wz) > o.max_slope || !g.cabe(wx, wz, o.exclusion_r) {
            continue;
        }
        let scale = o.scale_min + g.r() * o.scale_range;
        g.ctx.excluir(wx, wz, o.register_r);
        let rot_y = vuelta(g.r());
        let by = plantar(g, o.key, wx, wz, gy, scale, rot_y, o.trunk_h, o.tag);
        lista(&mut g.p).push(Instancia {
            x: wx,
            y: by,
            z: wz,
            scale,
            rot_y,
        });
    }
}

pub(super) fn colocar(g: &mut Gen) {
    especie(
        g,
        |p| &mut p.jungle_trees,
        85,
        6000,
        &OpcionesEspecie {
            margin: 40.0,
            water_edge: 6.0,
            max_water_dist: None,
            min_above_water: 1.0,
            max_slope: 0.7,
            exclusion_r: 4.2,
            register_r: 3.8,
            scale_min: 0.8,
            scale_range: 0.6,
            density: Some([-260.0, 190.0, 0.40, 0.10]),
            forbid_trail: false,
            key: "jungleTrees",
            trunk_h: 9.0,
            tag: "tree_trunk",
        },
    );
    especie(
        g,
        |p| &mut p.jungle_palms,
        75,
        4600,
        &OpcionesEspecie {
            margin: 38.0,
            water_edge: 4.0,
            max_water_dist: None,
            min_above_water: 0.8,
            max_slope: 0.75,
            exclusion_r: 2.4,
            register_r: 2.2,
            scale_min: 0.8,
            scale_range: 0.5,
            density: Some([70.0, 310.0, 0.36, 0.18]),
            forbid_trail: false,
            key: "junglePalms",
            trunk_h: 11.0,
            tag: "palm_trunk",
        },
    );
    // Guadua: matas a orillas del río y las quebradas
    especie(
        g,
        |p| &mut p.guadua,
        60,
        5000,
        &OpcionesEspecie {
            margin: 36.0,
            water_edge: 4.0,
            max_water_dist: Some(34.0),
            min_above_water: 0.6,
            max_slope: 0.7,
            exclusion_r: 3.0,
            register_r: 2.8,
            scale_min: 0.8,
            scale_range: 0.5,
            density: None,
            forbid_trail: false,
            key: "guadua",
            trunk_h: 8.0,
            tag: "tree_trunk",
        },
    );
    especie(
        g,
        |p| &mut p.plantains,
        60,
        2000,
        &OpcionesEspecie {
            margin: 40.0,
            water_edge: 5.0,
            max_water_dist: None,
            min_above_water: 1.0,
            max_slope: 0.55,
            exclusion_r: 1.8,
            register_r: 1.6,
            scale_min: 0.8,
            scale_range: 0.45,
            density: None,
            forbid_trail: true,
            key: "plantains",
            trunk_h: 3.2,
            tag: "tree_trunk",
        },
    );
}
