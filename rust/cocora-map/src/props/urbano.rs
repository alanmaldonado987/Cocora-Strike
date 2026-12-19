//! Elementos urbanos y caminos de `buildProps`: bancos, faroles (dobles, coloniales y de camino), tramos de sendero
//! ecuestre, lajas musgosas y escalinatas de piedra.

use super::{Farol, Gen, Instancia};
use crate::terreno::senderos;
use crate::valle_datos::{
    BODEGA_RIO, CASERIO_ESTE, FINCA_OCASO, FINCA_PALMA, LUMBER_CAMP, MIRADOR, MOUNTAIN_RUINS,
    PUESTO_NORTE, PUESTO_SUR, SALENTO, WATER_LEVEL,
};
use cocora_math::js;
use std::f64::consts::PI;

/// `rusticHubs`: fincas, caserío, mirador, campamento y bodega.
const RUSTIC_HUBS: [(f64, f64); 6] = [
    (FINCA_OCASO.x, FINCA_OCASO.z),
    (FINCA_PALMA.x, FINCA_PALMA.z),
    (CASERIO_ESTE.x, CASERIO_ESTE.z),
    (MIRADOR.x, MIRADOR.z),
    (LUMBER_CAMP.x, LUMBER_CAMP.z),
    (BODEGA_RIO.x, BODEGA_RIO.z),
];

/// La colina del monumento COCORA (`{ x: 4, z: -88 }`).
const MONUMENTO: (f64, f64) = (4.0, -88.0);

pub(super) fn colocar(g: &mut Gen) {
    bancos(g);
    faroles(g);
    senderos_y_escalinatas(g);
}

/// `tryPlaceBench`.
fn banco(g: &mut Gen, bx: f64, bz: f64, rot_y: f64, modern: bool) -> bool {
    if g.agua(bx, bz).dist_from_edge < 6.0 {
        return false;
    }
    let by = g.altura(bx, bz);
    if by <= WATER_LEVEL + 0.8 || g.pendiente(bx, bz) > 0.38 {
        return false;
    }
    if !g.cabe(bx, bz, 1.3) {
        return false;
    }
    g.ctx.excluir(bx, bz, 1.25);
    g.ctx.caja_orientada(
        bx,
        bz,
        0.98,
        0.34,
        rot_y,
        by - 0.35,
        by + 0.52,
        true,
        "bench",
    );
    let lista = if modern {
        &mut g.p.park_benches_modern
    } else {
        &mut g.p.park_benches_rustic
    };
    lista.push(Instancia {
        x: bx,
        y: by,
        z: bz,
        scale: 1.0,
        rot_y,
    });
    true
}

fn bancos(g: &mut Gen) {
    // Plaza central de Salento
    let mut k = 0;
    while k < 12 && g.p.park_benches_modern.len() < 8 {
        let ang = (f64::from(k) / 12.0) * PI * 2.0 + 0.25;
        let r = if k % 2 == 0 { 7.4 } else { 11.8 };
        banco(
            g,
            SALENTO.x + js::cos(ang) * r,
            SALENTO.z + js::sin(ang) * r,
            ang + PI * 0.5,
            true,
        );
        k += 1;
    }
    // Explanadas de fincas, mirador, caserío y campamento
    let mut i = 0;
    while i < 420 && g.p.park_benches_rustic.len() < 12 {
        let hub = RUSTIC_HUBS[i as usize % RUSTIC_HUBS.len()];
        let ang = (f64::from(i) * 2.39996) % (PI * 2.0);
        let dist = 16.5 + f64::from(i % 7) * 3.4;
        banco(
            g,
            hub.0 + js::cos(ang) * dist,
            hub.1 + js::sin(ang) * dist,
            ang + PI,
            false,
        );
        i += 1;
    }
    let mut i = 0;
    while i < 220 && g.p.park_benches_modern.len() < 12 {
        let ang = (f64::from(i) * 1.91986) % (PI * 2.0);
        let dist = 30.0 + f64::from(i % 6) * 4.5;
        banco(
            g,
            SALENTO.x + js::cos(ang) * dist,
            SALENTO.z + js::sin(ang) * dist,
            ang + PI,
            true,
        );
        i += 1;
    }
}

/// Las listas de faroles que llenan los anillos (la de camino se llena aparte).
#[derive(Clone, Copy)]
enum Faroles {
    Twin,
    Lantern,
}

fn lista<'a>(g: &'a mut Gen, cual: Faroles) -> &'a mut Vec<Farol> {
    match cual {
        Faroles::Twin => &mut g.p.streetlights_twin,
        Faroles::Lantern => &mut g.p.streetlights_lantern,
    }
}

/// `tryPlaceLamp`.
#[allow(clippy::too_many_arguments)]
fn farol(
    g: &mut Gen,
    cual: Faroles,
    lx: f64,
    lz: f64,
    rot_y: f64,
    r_col: f64,
    top_h: f64,
    emit_light: bool,
) -> bool {
    if g.agua(lx, lz).dist_from_edge < 6.5 {
        return false;
    }
    let ly = g.altura(lx, lz);
    if ly <= WATER_LEVEL + 0.9 || g.pendiente(lx, lz) > 0.42 || !g.cabe(lx, lz, 0.92) {
        return false;
    }
    g.ctx.excluir(lx, lz, 0.9);
    g.ctx
        .cilindro(lx, lz, r_col, ly - 0.4, ly + top_h, "streetlight", None);
    lista(g, cual).push(Farol {
        x: lx,
        y: ly,
        z: lz,
        scale: 1.0,
        rot_y,
        emit_light,
    });
    true
}

// 1.5708 y 2.0944 son los literales de JS, no π/2 ni 2π/3: cambiarlos movería los faroles
#[allow(clippy::approx_constant)]
fn faroles(g: &mut Gen) {
    // Farolas de doble brazo en la plaza y las avenidas de Salento
    let mut i = 0;
    while i < 260 && g.p.streetlights_twin.len() < 10 {
        let ring_r = if i < 16 {
            10.2
        } else {
            29.0 + f64::from(i % 5) * 6.2
        };
        let ang = (f64::from(i) * 1.5708) + js::floor(f64::from(i) / 4.0) * 0.38;
        let lx = SALENTO.x + js::cos(ang) * ring_r;
        let lz = SALENTO.z + js::sin(ang) * ring_r;
        let emit = g.p.streetlights_twin.len() < 6;
        farol(g, Faroles::Twin, lx, lz, ang, 0.22, 4.4, emit);
        i += 1;
    }

    // Faroles coloniales en fincas, caserío, monumento y Salento
    let mut i = 0;
    while i < 320 && g.p.streetlights_lantern.len() < 12 {
        let hub = if i < 40 {
            MONUMENTO
        } else {
            RUSTIC_HUBS[i as usize % RUSTIC_HUBS.len()]
        };
        let ang = (f64::from(i) * 2.0944) + js::floor(f64::from(i) / 3.0) * 0.45;
        let dist = if i < 40 {
            15.5 + f64::from(i % 3) * 2.5
        } else {
            16.0 + f64::from(i % 6) * 3.8
        };
        let emit = g.p.streetlights_lantern.len() < 6;
        farol(
            g,
            Faroles::Lantern,
            hub.0 + js::cos(ang) * dist,
            hub.1 + js::sin(ang) * dist,
            ang + PI,
            0.20,
            4.0,
            emit,
        );
        i += 1;
    }

    // Farolas de camino junto a los estribos de los puentes
    let puentes: Vec<(f64, f64, f64)> =
        g.e.bridges
            .iter()
            .map(|br| (br.x, br.z, br.total_half))
            .collect();
    for (bx, bz, total_half) in puentes {
        for side in [-1.0, 1.0] {
            let lx = bx + side * (total_half + 1.8);
            let lz = bz + if side > 0.0 { 3.8 } else { -3.8 };
            let ly = g.altura(lx, lz);
            if ly <= WATER_LEVEL + 0.9 || !g.cabe(lx, lz, 0.9) {
                continue;
            }
            g.ctx.excluir(lx, lz, 0.9);
            g.ctx
                .cilindro(lx, lz, 0.20, ly - 0.4, ly + 4.1, "streetlight", None);
            g.p.streetlights_mountain.push(Farol {
                x: lx,
                y: ly,
                z: lz,
                scale: 1.0,
                rot_y: if side > 0.0 { PI } else { 0.0 },
                emit_light: true,
            });
        }
    }
    // Y a lo largo de los 6 primeros senderos
    let trails = senderos();
    let mut seg_idx = 0;
    while seg_idx < trails.len().min(6) && g.p.streetlights_mountain.len() < 18 {
        let [ax, az, bx, bz] = trails[seg_idx];
        seg_idx += 1;
        let seg_len = js::hypot(&[bx - ax, bz - az]);
        if seg_len < 36.0 {
            continue;
        }
        let dir_x = (bx - ax) / seg_len;
        let dir_z = (bz - az) / seg_len;
        let perp_x = -dir_z;
        let perp_z = dir_x;
        for frac in [0.32, 0.68] {
            let lx = ax + dir_x * (seg_len * frac) + perp_x * 4.1;
            let lz = az + dir_z * (seg_len * frac) + perp_z * 4.1;
            if g.agua(lx, lz).dist_from_edge < 7.5 {
                continue;
            }
            let ly = g.altura(lx, lz);
            if ly <= WATER_LEVEL + 1.0 || g.pendiente(lx, lz) > 0.44 || !g.cabe(lx, lz, 0.95) {
                continue;
            }
            g.ctx.excluir(lx, lz, 0.9);
            g.ctx
                .cilindro(lx, lz, 0.20, ly - 0.4, ly + 4.1, "streetlight", None);
            g.p.streetlights_mountain.push(Farol {
                x: lx,
                y: ly,
                z: lz,
                scale: 1.0,
                rot_y: js::atan2(-perp_x, -perp_z),
                emit_light: false,
            });
        }
    }
}

fn senderos_y_escalinatas(g: &mut Gen) {
    // Tramos de sendero ecuestre empedrado
    let trails = senderos();
    let mut seg_idx = 0;
    while seg_idx < trails.len() && g.p.equestrian_trails.len() < 26 {
        let [ax, az, bx, bz] = trails[seg_idx];
        seg_idx += 1;
        let seg_len = js::hypot(&[bx - ax, bz - az]);
        if seg_len < 24.0 {
            continue;
        }
        let dir_x = (bx - ax) / seg_len;
        let dir_z = (bz - az) / seg_len;
        let path_yaw = js::atan2(dir_x, dir_z);
        let mut d = 14.0;
        while d < seg_len - 14.0 && g.p.equestrian_trails.len() < 26 {
            let px = ax + dir_x * d;
            let pz = az + dir_z * d;
            d += 26.0;
            if g.agua(px, pz).dist_from_edge < 9.0 {
                continue;
            }
            let py = g.altura(px, pz);
            let slope = g.pendiente(px, pz);
            if py <= WATER_LEVEL + 1.0 || slope > 0.28 {
                continue;
            }
            g.p.equestrian_trails.push(Instancia {
                x: px,
                y: py,
                z: pz,
                scale: 1.0,
                rot_y: path_yaw,
            });
        }
    }

    // Lajas musgosas de jardín
    let garden_anchors = [
        (SALENTO.x + 16.0, SALENTO.z, 0.0),
        (SALENTO.x - 16.0, SALENTO.z, 0.0),
        (FINCA_OCASO.x, FINCA_OCASO.z + 9.5, 0.0),
        (FINCA_OCASO.x + 10.5, FINCA_OCASO.z - 2.0, PI * 0.5),
        (FINCA_PALMA.x, FINCA_PALMA.z - 9.5, 0.0),
        (FINCA_PALMA.x - 10.5, FINCA_PALMA.z + 2.0, PI * 0.5),
        (CASERIO_ESTE.x, CASERIO_ESTE.z + 8.5, 0.0),
        (MIRADOR.x, MIRADOR.z + 7.5, 0.0),
        (MOUNTAIN_RUINS.x, MOUNTAIN_RUINS.z - 12.2, 0.0),
        (MONUMENTO.0, MONUMENTO.1 + 5.6, 0.0),
    ];
    for (gx, gz, rot_y) in garden_anchors {
        for step_off in [0.0, 3.3] {
            let px = gx + js::sin(rot_y) * step_off;
            let pz = gz + js::cos(rot_y) * step_off;
            if g.agua(px, pz).dist_from_edge < 7.0 {
                continue;
            }
            let py = g.altura(px, pz);
            if py <= WATER_LEVEL + 0.9 || g.pendiente(px, pz) > 0.34 {
                continue;
            }
            g.p.mossy_paths.push(Instancia {
                x: px,
                y: py,
                z: pz,
                scale: 1.0,
                rot_y,
            });
        }
    }

    // Escalinatas de piedra en los accesos elevados: la primera que cabe en cada uno
    let step_hubs = [
        (MONUMENTO.0, MONUMENTO.1, 19.5),
        (MIRADOR.x, MIRADOR.z, 15.5),
        (MOUNTAIN_RUINS.x, MOUNTAIN_RUINS.z, 17.5),
        (PUESTO_NORTE.x, PUESTO_NORTE.z, 17.5),
        (PUESTO_SUR.x, PUESTO_SUR.z, 17.5),
    ];
    for (hx, hz, hr) in step_hubs {
        for k in 0..12 {
            let ang = (f64::from(k) / 12.0) * PI * 2.0 + 0.35;
            let sx = hx + js::cos(ang) * hr;
            let sz = hz + js::sin(ang) * hr;
            if g.agua(sx, sz).dist_from_edge < 8.0 || !g.cabe(sx, sz, 2.2) {
                continue;
            }
            let uphill_yaw = js::atan2(hx - sx, hz - sz);
            let sin_u = js::sin(uphill_yaw);
            let cos_u = js::cos(uphill_yaw);
            let low_y = g.altura(sx - sin_u * 1.6, sz - cos_u * 1.6);
            let high_y = g.altura(sx + sin_u * 1.6, sz + cos_u * 1.6);
            let base_y = js::min(low_y, high_y) - 0.08;
            if base_y <= WATER_LEVEL + 0.8 || g.pendiente(sx, sz) > 0.55 {
                continue;
            }
            g.ctx.excluir(sx, sz, 2.1);
            // 4 peldaños anchos, girados según la pendiente
            for s in 0..4 {
                let local_z = -1.35 + f64::from(s) * 0.9;
                let cx_step = sx + sin_u * local_z;
                let cz_step = sz + cos_u * local_z;
                let top_y = base_y + f64::from(s + 1) * 0.27;
                g.ctx.caja_orientada(
                    cx_step,
                    cz_step,
                    1.32,
                    0.48,
                    uphill_yaw,
                    base_y - 0.35,
                    top_y,
                    true,
                    "stone_steps",
                );
            }
            g.p.stone_steps.push(Instancia {
                x: sx,
                y: base_y,
                z: sz,
                scale: 1.0,
                rot_y: uphill_yaw,
            });
            break;
        }
    }
}
