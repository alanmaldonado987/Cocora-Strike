//! Geometría de entrada de la malla (`server/nav/navGeometry.js`): el terreno y las cajas y cilindros del mapa. Puertas
//! y ventanas no entran: los bots las abren y las rompen al pasar.

use crate::recast::Configuracion;
use cocora_map::escenarios::barco::rampas;
use cocora_map::escenarios::carguero::CARGUERO_SEA_Y;
use cocora_map::escenarios::castillo::MallaSuelo;
use cocora_map::escenarios::IdEscenario;
use cocora_map::espacial::{Colisionador, Forma, IndiceColisiones, Meta};
use cocora_map::huella::Valor;
use cocora_map::malecon::unido::mapa::MapaUnido;
use cocora_map::malecon::unido::tramos::limites;
use cocora_map::valle_datos::{CELL_SIZE, GRID_SIZE};
use cocora_math::js;
use cocora_sim::config_datos::swim_config::SWIM_DEPTH;
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use std::f64::consts::FRAC_1_SQRT_2;

/// Caja como 10 triángulos (sin la cara de abajo), con las normales hacia fuera (`BOX_TRIS`).
const TRIS_CAJA: [u32; 30] = [
    4, 7, 6, 4, 6, 5, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7,
];

/// `NAV_AGENT`, con las celdas más finas del barco (`map.navAgent`).
struct Agente {
    radio: f64,
    alto: f64,
    escalon: f64,
    pendiente: f64,
    celda: f64,
    celda_alto: f64,
    baldosa: f64,
}

/// El barco (`multiLevel`): todos sus pisos son cajas, y debajo solo hay mar.
fn es_el_barco(mapa: &MapaJugable) -> bool {
    matches!(mapa, MapaJugable::Escenario(e) if e.id == IdEscenario::Carguero)
}

/// `navAgentFor(map)`
fn agente(mapa: &MapaJugable) -> Agente {
    let base = Agente {
        radio: 0.4,
        alto: 1.75,
        escalon: 0.55,
        pendiente: 48.0,
        celda: 0.4,
        celda_alto: 0.2,
        baldosa: 64.0,
    };
    if !es_el_barco(mapa) {
        return base;
    }
    Agente {
        radio: 0.38,
        celda: 0.2,
        celda_alto: 0.1,
        ..base
    }
}

/// `buildNavConfig(navAgentFor(map))`
pub fn configuracion(mapa: &MapaJugable) -> Configuracion {
    let a = agente(mapa);
    let (cs, ch) = (a.celda, a.celda_alto);
    Configuracion {
        cs,
        ch,
        tile_size: a.baldosa,
        walkable_slope_angle: a.pendiente,
        walkable_height: js::ceil(a.alto / ch),
        walkable_climb: js::ceil(a.escalon / ch),
        walkable_radius: js::ceil(a.radio / cs),
        max_edge_len: js::round(12.0 / cs),
        max_simplification_error: 1.3,
        min_region_area: 8.0,
        merge_region_area: 20.0,
        max_verts_per_poly: 6.0,
        detail_sample_dist: 6.0,
        detail_sample_max_error: 1.0,
        // Lo que usa generateTiledNavMesh si no se le dice otra cosa
        tris_per_chunk: 256.0,
    }
}

/// `buildTerrainTriangles(heightGrid)`
fn terreno(alturas: &[f32], vertices: &mut Vec<f32>, indices: &mut Vec<u32>) {
    let celdas = GRID_SIZE as usize;
    let v = celdas + 1;
    for vz in 0..v {
        for vx in 0..v {
            vertices.push(((vx as f64 - GRID_SIZE / 2.0) * CELL_SIZE) as f32);
            vertices.push(alturas[vz * v + vx]);
            vertices.push(((vz as f64 - GRID_SIZE / 2.0) * CELL_SIZE) as f32);
        }
    }
    for gz in 0..celdas {
        for gx in 0..celdas {
            let i00 = (gz * v + gx) as u32;
            let (i10, i01) = (i00 + 1, i00 + v as u32);
            indices.extend([i00, i01, i10, i01 + 1, i10, i01]);
        }
    }
}

/// `withGroundMesh`: dentro del área de la malla el terreno de 2 m sobra (bajo las plataformas dejaba suelo
/// caminable); después se agrega la malla del mapa.
fn con_suelo_en_malla(m: &MallaSuelo, vertices: &mut Vec<f32>, indices: &mut Vec<u32>) {
    let [min_x, max_x, min_z, max_z] = m.area;
    let medio = |t: &[u32; 3], eje: usize| {
        t.iter()
            .map(|&i| f64::from(vertices[i as usize * 3 + eje]))
            .sum::<f64>()
            / 3.0
    };
    *indices = indices
        .as_chunks::<3>()
        .0
        .iter()
        .filter(|t| {
            let (x, z) = (medio(t, 0), medio(t, 2));
            !(x > min_x && x < max_x && z > min_z && z < max_z)
        })
        .flatten()
        .copied()
        .collect();
    let base = (vertices.len() / 3) as u32;
    vertices.extend_from_slice(&m.posiciones);
    indices.extend(m.indices.iter().map(|&i| base + i));
}

/// `MALECON_NAV_STEP_M`
const PASO_MALECON: f64 = 2.0;

/// `maleconTerrainTriangles(map)`: el suelo del corredor cada 2 m, sin el agua profunda.
fn terreno_del_malecon(m: &mut MapaUnido, vertices: &mut Vec<f32>, indices: &mut Vec<u32>) {
    let l = limites();
    let medio = MapaFisico::medio_ancho(m).expect("el Malecón dice su tamaño");
    let agua = m.nivel_agua();
    let rio = js::min(m.borde_rio(l.cx0 + 2.0), m.borde_rio(l.cx1 - 2.0));
    let (cz0, cz1) = (rio - 40.0, l.cz_city);
    let celdas = |a: f64, b: f64| js::max(1.0, js::ceil((b - a) / PASO_MALECON)) as usize;
    let (nx, nz) = (celdas(l.cx0, l.cx1), celdas(cz0, cz1));
    let mut sirve = Vec::with_capacity((nx + 1) * (nz + 1));
    for j in 0..=nz {
        let cz = js::min(cz1, cz0 + j as f64 * PASO_MALECON);
        for i in 0..=nx {
            let cx = js::min(l.cx1, l.cx0 + i as f64 * PASO_MALECON);
            let (x, z) = ((cx - cz) * FRAC_1_SQRT_2, (cx + cz) * FRAC_1_SQRT_2);
            let mut y = m.terreno(x, z);
            let mut hondo = m.en_agua(x, agua, z) && agua - y > SWIM_DEPTH;
            if hondo {
                // Bajo un puente o un muelle, el suelo es el tablero
                let cima = m.cima_solida(x, z);
                if cima > agua + 0.3 {
                    y = cima;
                    hondo = false;
                }
            }
            vertices.extend([x as f32, y as f32, z as f32]);
            sirve.push(js::abs(x) <= medio && js::abs(z) <= medio && !hondo);
        }
    }
    for j in 0..nz {
        for i in 0..nx {
            let a = j * (nx + 1) + i;
            let c = a + nx + 1;
            if sirve[a] && sirve[a + 1] && sirve[c] && sirve[c + 1] {
                indices.extend([a, c, a + 1, c + 1, a + 1, c].map(|k| k as u32));
            }
        }
    }
}

/// `col.meta?.noNav`
fn sin_nav(idx: &IndiceColisiones, c: &Colisionador) -> bool {
    matches!(
        c.meta.map(|m| idx.meta(m)),
        Some(Meta::Objeto(v)) if v.campo("noNav") == Some(&Valor::Bool(true))
    )
}

/// `[x0, y0, z0, x1, y1, z1]` de un colisionador; `None` si no tiene volumen.
fn caja(c: &Colisionador) -> Option<[f64; 6]> {
    match c.forma {
        Forma::Caja {
            min_x,
            max_x,
            min_y,
            max_y,
            min_z,
            max_z,
        } => (max_x > min_x && max_y > min_y && max_z > min_z)
            .then_some([min_x, min_y, min_z, max_x, max_y, max_z]),
        Forma::Cilindro {
            x,
            z,
            r,
            min_y,
            max_y,
        } => (r > 0.0 && max_y > min_y).then_some([x - r, min_y, z - r, x + r, max_y, z + r]),
    }
}

/// `buildNavGeometry(map)`: vértices (`x y z`) e índices de los triángulos.
pub fn geometria(mapa: &mut MapaJugable) -> (Vec<f32>, Vec<u32>) {
    let mut vertices = Vec::new();
    let mut indices = Vec::new();
    let barco = es_el_barco(mapa);
    match mapa {
        MapaJugable::Valle(m) => terreno(&m.ctx.terreno.heights, &mut vertices, &mut indices),
        MapaJugable::Escenario(e) if !barco => match &e.malla {
            None => terreno(&e.alturas, &mut vertices, &mut indices),
            Some(m) => {
                terreno(&m.alturas, &mut vertices, &mut indices);
                con_suelo_en_malla(m, &mut vertices, &mut indices);
            }
        },
        MapaJugable::Escenario(_) => {}
        MapaJugable::Malecon(m) => terreno_del_malecon(m, &mut vertices, &mut indices),
    }
    let colisiones = mapa.colisionadores();
    for c in colisiones.todos() {
        if c.tag == "door" || c.tag == "window" || sin_nav(colisiones, c) {
            continue;
        }
        let Some([x0, y0, z0, x1, y1, z1]) = caja(c) else {
            continue;
        };
        let base = (vertices.len() / 3) as u32;
        for y in [y0, y1] {
            for [x, z] in [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] {
                vertices.extend([x as f32, y as f32, z as f32]);
            }
        }
        indices.extend(TRIS_CAJA.map(|k| base + k));
    }
    // Escaleras angostas como rampas (`map.navRamps`): con los peldaños sueltos quedaban cortadas
    let rampas = if barco {
        rampas(CARGUERO_SEA_Y)
    } else {
        Vec::new()
    };
    for [a, b, c, d] in rampas {
        let base = (vertices.len() / 3) as u32;
        for p in [a, b, c, d] {
            vertices.extend(p.map(|v| v as f32));
        }
        // Con la cara hacia arriba
        let arriba = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0.0;
        let orden = if arriba {
            [0, 1, 2, 0, 2, 3]
        } else {
            [0, 2, 1, 0, 3, 2]
        };
        indices.extend(orden.map(|k: u32| base + k));
    }
    (vertices, indices)
}
