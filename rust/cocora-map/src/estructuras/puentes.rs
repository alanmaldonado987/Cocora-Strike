//! Sección 3 de `buildStructuresSteps` y `shared/map/bridges.js`: puentes de madera en los cruces del río, la tierra a
//! sus lados (`shapeBridgeLand`) y la altura del tablero (`evaluateBridgeHeight`).

use super::epoca::tamano_era;
use super::{EraFija, Estructuras, Puente};
use crate::ayudantes::{tramo_de_x, BRIDGE_SECTIONS};
use crate::contexto::Contexto;
use crate::datos;
use crate::rio::river_center_x;
use crate::terreno::V;
use crate::valle_datos::{superficie as sup, CELL_SIZE, GRID_SIZE, WATER_LEVEL, WORLD_HALF};
use cocora_math::js;

/// `BRIDGE_CROSSINGS`: z del cruce y modo.
const CRUCES: [(f64, &str); 2] = [(-64.0, "terraplen"), (56.0, "angosto")];
/// `BRIDGE_LAND_OVERLAP`: margen (m) que el tablero se apoya sobre tierra en cada extremo.
const BRIDGE_LAND_OVERLAP: f64 = 1.2;

pub(super) fn colocar(ctx: &mut Contexto, e: &mut Estructuras) {
    let d = datos::estructuras();
    // `bridgeForCrossing`: claves ordenadas, repartidas en rueda
    let mut claves: Vec<&str> = d.puentes.iter().map(|(k, _)| k.as_str()).collect();
    claves.sort_unstable();
    let mut fijas = Vec::new();
    for (i, (bz, modo)) in CRUCES.into_iter().enumerate() {
        if claves.is_empty() {
            break;
        }
        let key = claves[i % claves.len()];
        let spec = d.puente(key).unwrap();
        let cx = river_center_x(bz);
        let half = spec.half;
        let width_half = spec.width * 0.5;
        let deck_y = if modo == "terraplen" {
            let banks = (ctx.altura(cx - half - 6.0, bz) + ctx.altura(cx + half + 6.0, bz)) * 0.5;
            js::min(WATER_LEVEL + 6.5, js::max(WATER_LEVEL + 2.4, banks))
        } else {
            WATER_LEVEL + 1.6
        };
        formar_tierra(ctx, cx, bz, half, width_half, deck_y);
        let model_y = deck_y - spec.end_y;
        fijas.push(EraFija {
            key: key.to_string(),
            x: cx,
            y: js::to_fixed(model_y, 3),
            z: bz,
            rot_y: 0.0,
            bridge: Some(e.bridges.len()),
        });
        ctx.excluir(cx, bz, half + 6.0);
        e.bridges.push(Puente {
            x: cx,
            z: bz,
            key: key.to_string(),
            mode: modo,
            deck_y,
            model_y,
            profile: spec.profile.clone(),
            profile_step: spec.step,
            span_half: half,
            total_half: half,
            width_half,
            section_len: tamano_era(key).0,
            broken: vec![false; BRIDGE_SECTIONS],
        });
    }
    e.fixed_era = Some(fijas);
}

/// `shapeBridgeLand`: tierra plana a la altura del tablero bajo sus extremos, con frente empinado hacia el agua,
/// taludes a los lados y transición al terreno natural.
fn formar_tierra(ctx: &mut Contexto, cx: f64, bz: f64, half: f64, width_half: f64, deck_y: f64) {
    let inner = half - BRIDGE_LAND_OVERLAP;
    let outer = half + 4.0;
    let ramp = 10.0;
    let top_half_z = width_half + 1.6;
    let reach_z = top_half_z + 9.0;
    let vz0 = js::max(0.0, js::floor((bz - reach_z + WORLD_HALF) / CELL_SIZE));
    let vz1 = js::min(GRID_SIZE, js::ceil((bz + reach_z + WORLD_HALF) / CELL_SIZE));
    let vx0 = js::max(0.0, js::floor((cx - outer - ramp + WORLD_HALF) / CELL_SIZE));
    let vx1 = js::min(
        GRID_SIZE,
        js::ceil((cx + outer + ramp + WORLD_HALF) / CELL_SIZE),
    );
    let t = &mut ctx.terreno;
    let mut vz = vz0;
    while vz <= vz1 {
        let wz = vz * CELL_SIZE - WORLD_HALF;
        let dz = js::abs(wz - bz);
        let mut vx = vx0;
        while vx <= vx1 {
            let wx = vx * CELL_SIZE - WORLD_HALF;
            let dx = js::abs(wx - cx);
            vx += 1.0;
            // Bajo el centro del puente queda el agua
            if dx < inner - 8.0 {
                continue;
            }
            let idx = vz as usize * V + (vx - 1.0) as usize;
            let natural = f64::from(t.heights[idx]);
            let drop_x = js::max(0.0, inner - dx) / 0.6;
            let drop_z = js::max(0.0, dz - top_half_z) / 1.5;
            let body = deck_y - drop_x - drop_z;
            let h = if dx <= outer {
                if dz <= top_half_z && dx >= inner {
                    deck_y
                } else {
                    js::max(natural, body)
                }
            } else {
                let tt = js::min(1.0, (dx - outer) / ramp);
                let s = tt * tt * (3.0 - 2.0 * tt);
                let path = deck_y + (natural - deck_y) * s;
                if dz <= top_half_z {
                    path
                } else {
                    js::max(natural, js::min(path, body + (natural - deck_y) * s))
                }
            };
            if js::abs(h - natural) < 1e-6 {
                continue;
            }
            t.heights[idx] = h as f32;
            if h > natural || dz <= top_half_z {
                t.surfaces[idx] = sup::DIRT_TRAIL;
            }
        }
        vz += 1.0;
    }
}

impl Estructuras {
    /// `evaluateBridgeHeight`: altura del tablero por donde se camina, o `None` fuera de los puentes (o en un tramo
    /// caído).
    pub fn altura_puente(&self, wx: f64, wz: f64) -> Option<f64> {
        for br in &self.bridges {
            if js::abs(wz - br.z) > br.width_half || js::abs(wx - br.x) > br.total_half {
                continue;
            }
            if tramo_de_x(br.x, br.section_len, wx).is_some_and(|k| br.broken[k]) {
                continue;
            }
            let ultimo = (br.profile.len() - 1) as f64;
            let f = (wx - br.x + br.total_half) / br.profile_step;
            let k = js::max(0.0, js::min(ultimo, js::floor(f)));
            let k2 = js::min(ultimo, k + 1.0);
            let t = js::max(0.0, js::min(1.0, f - k));
            let (pk, pk2) = (br.profile[k as usize], br.profile[k2 as usize]);
            return Some(br.model_y + pk + (pk2 - pk) * t);
        }
        None
    }
}
