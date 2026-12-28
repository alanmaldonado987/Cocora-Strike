//! Terreno base del Valle del Cocora: la malla de alturas y superficies de `buildTerrainSteps` (`shared/map/terrain.js`)
//! y sus consultas de suelo (`getTerrainHeightAt`, y `getTerrainNormalAt`, `getSlopeAt` y `getSurfaceAt` de
//! `createGroundQueries`). Pruebas: `tests/terreno_paridad.rs`.
//!
//! Las alturas se calculan en `f64` como en JavaScript y se guardan como `f32`, igual que en el `Float32Array` de JS
//! (`as f32` redondea al par más cercano, como `ToFloat32`). Cada operación va en el mismo orden que en JS.

use crate::rio::{river_center_x, water_profile_at};
use crate::valle_datos::{
    superficie as sup, CELL_SIZE, COFFEE_TERRACE_ZONES, FORD_Z_COORDS, GRID_SIZE, LAGUNA,
    LUMBER_CAMP, MOUNTAIN_PEAKS, MOUNTAIN_RUINS, RIVER_CENTER_DEPTH, RIVER_FORD_DEPTH, SALENTO,
    WATER_LEVEL, WORLD_HALF,
};
use crate::valle_datos::{
    BODEGA_RIO, CASERIO_ESTE, FINCA_OCASO, FINCA_PALMA, MIRADOR, PUESTO_NORTE, PUESTO_SUR,
};
use cocora_math::geom::dist_to_segment;
use cocora_math::grid::world_to_grid;
use cocora_math::js;
use cocora_math::noise::{fbm_2d, smoothstep, value_noise_2d};

/// Vértices por lado de la malla (`V = GRID_SIZE + 1`).
pub const V: usize = GRID_SIZE as usize + 1;

/// Núcleo de una plataforma ya nivelada (`levelledCores`).
#[derive(Clone, Copy, Debug)]
pub(crate) struct Nucleo {
    pub(crate) min_x: f64,
    pub(crate) max_x: f64,
    pub(crate) min_z: f64,
    pub(crate) max_z: f64,
}

/// Malla del Valle: `heightGrid` y `surfaceGrid` de `buildTerrain`, `V * V` vértices, fila a fila en Z.
#[derive(Clone, Debug)]
pub struct Terreno {
    pub heights: Vec<f32>,
    pub surfaces: Vec<u8>,
    pub(crate) nucleos: Vec<Nucleo>,
}

/// `(vz - GRID_SIZE / 2) * CELL_SIZE`: vértice → mundo.
fn a_mundo(v: usize) -> f64 {
    (v as f64 - GRID_SIZE / 2.0) * CELL_SIZE
}

/// Los 21 senderos de `trailSegments` (`[ax, az, bx, bz]`).
pub(crate) fn senderos() -> [[f64; 4]; 21] {
    let (salento, bodega_rio, mirador) = (SALENTO, BODEGA_RIO, MIRADOR);
    let (lumber_camp, puesto_norte, finca_palma) = (LUMBER_CAMP, PUESTO_NORTE, FINCA_PALMA);
    let (caserio_este, mountain_ruins, puesto_sur, finca_ocaso) =
        (CASERIO_ESTE, MOUNTAIN_RUINS, PUESTO_SUR, FINCA_OCASO);
    let b_far_north = (river_center_x(-192.0), -192.0);
    let b_north = (river_center_x(-64.0), -64.0);
    let b_center = (river_center_x(56.0), 56.0);
    let b_south = (river_center_x(186.0), 186.0);
    [
        [
            salento.x - 24.0,
            salento.z + 10.0,
            b_center.0 + 25.0,
            b_center.1,
        ],
        [
            b_center.0 - 25.0,
            b_center.1,
            bodega_rio.x + 12.0,
            bodega_rio.z,
        ],
        [bodega_rio.x - 12.0, bodega_rio.z, -210.0, 46.0],
        [
            salento.x - 22.0,
            salento.z - 16.0,
            b_north.0 + 25.0,
            b_north.1,
        ],
        [b_north.0 - 25.0, b_north.1, mirador.x + 12.0, mirador.z],
        [
            mirador.x - 10.0,
            mirador.z - 12.0,
            lumber_camp.x + 14.0,
            lumber_camp.z,
        ],
        [
            salento.x - 8.0,
            salento.z - 38.0,
            puesto_norte.x,
            puesto_norte.z + 14.0,
        ],
        [
            puesto_norte.x - 14.0,
            puesto_norte.z,
            b_far_north.0 + 25.0,
            b_far_north.1,
        ],
        [b_far_north.0 - 25.0, b_far_north.1, -98.0, -202.0],
        [
            salento.x + 26.0,
            salento.z - 20.0,
            finca_palma.x - 10.0,
            finca_palma.z + 12.0,
        ],
        [
            // (arranca al final de la calle del pueblo de Salento)
            crate::estructuras::salento::rectangulo(salento.x, salento.z).x1,
            salento.z + crate::estructuras::salento::STREET_Z,
            caserio_este.x - 14.0,
            caserio_este.z,
        ],
        [
            salento.x + 14.0,
            salento.z + 36.0,
            mountain_ruins.x - 12.0,
            mountain_ruins.z - 10.0,
        ],
        [
            mountain_ruins.x + 12.0,
            mountain_ruins.z + 12.0,
            198.0,
            178.0,
        ],
        [198.0, 178.0, 232.0, 212.0],
        [-98.0, -202.0, -96.0, -244.0],
        [-210.0, 46.0, -246.0, 56.0],
        [salento.x - 8.0, salento.z - 38.0, 8.0, -36.0],
        [8.0, -36.0, 4.0, -84.0],
        [
            salento.x + 2.0,
            salento.z + 40.0,
            puesto_sur.x,
            puesto_sur.z - 16.0,
        ],
        [
            puesto_sur.x - 14.0,
            puesto_sur.z - 6.0,
            b_south.0 + 25.0,
            b_south.1,
        ],
        [
            b_south.0 - 25.0,
            b_south.1,
            finca_ocaso.x + 14.0,
            finca_ocaso.z,
        ],
    ]
}

/// Altura y superficie de un vértice antes del suavizado de la ribera (el cuerpo del bucle de `buildTerrainSteps`).
fn vertice(seed: f64, wx: f64, wz: f64, ford_factor: f64, trails: &[[f64; 4]]) -> (f64, u8) {
    let macro_ = fbm_2d((wx + 520.0) / 175.0, (wz + 520.0) / 175.0, seed, 4);
    let ridge = 1.0
        - js::abs(fbm_2d((wx - 310.0) / 125.0, (wz + 240.0) / 125.0, seed + 503.0, 3) * 2.0 - 1.0);
    let micro = value_noise_2d((wx + 950.0) / 30.0, (wz + 950.0) / 30.0, seed + 991.0);

    let mut h = 6.2 + macro_ * 18.5 + ridge * ridge * 9.5 + (micro - 0.5) * 1.25;

    for pk in &MOUNTAIN_PEAKS {
        let dp = js::hypot(&[wx - pk.x, wz - pk.z]);
        if dp < pk.radius {
            let pf = smoothstep(1.0 - dp / pk.radius);
            let crag = value_noise_2d((wx + 200.0) / 16.0, (wz - 200.0) / 16.0, seed + 733.0) * 4.5;
            h += (pf * pf * pk.add_height) + pf * crag;
        }
    }

    let d_cocora_hill = js::hypot(&[wx - 4.0, wz - (-88.0)]);
    if d_cocora_hill < 36.0 {
        let chf = smoothstep(1.0 - d_cocora_hill / 36.0);
        h += chf * chf * 11.8;
    }

    let edge_dist = WORLD_HALF - js::max(js::abs(wx), js::abs(wz));
    if edge_dist < 54.0 {
        let ef = smoothstep(1.0 - edge_dist / 54.0);
        h += ef * ef * 28.0;
    }

    let mut in_coffee_terrace = false;
    for cz in &COFFEE_TERRACE_ZONES {
        let dc = js::hypot(&[wx - cz.x, wz - cz.z]);
        if dc < cz.r {
            let tf = smoothstep(1.0 - dc / cz.r);
            // `%` de f64 es fmod, como `%` de JS (también con h negativo)
            let terraced = js::floor(h / 1.65) * 1.65 + smoothstep((h % 1.65) / 1.65) * 0.45;
            h = h * (1.0 - tf * 0.68) + terraced * (tf * 0.68);
            if tf > 0.35 {
                in_coffee_terrace = true;
            }
        }
    }

    let poi_surf = if js::hypot(&[wx - SALENTO.x, wz - SALENTO.z]) < SALENTO.radius * 0.68 {
        Some(sup::TOWN_COBBLESTONE)
    } else if js::hypot(&[wx - LUMBER_CAMP.x, wz - LUMBER_CAMP.z]) < 22.0 {
        Some(sup::LUMBER_EARTH)
    } else if js::hypot(&[wx - MOUNTAIN_RUINS.x, wz - MOUNTAIN_RUINS.z]) < 20.0 {
        Some(sup::RUINS_STONE)
    } else {
        None
    };

    let mut min_trail_dist = 999.0;
    for &[ax, az, bx, bz] in trails {
        let td = dist_to_segment(wx, wz, ax, az, bx, bz);
        if td < min_trail_dist {
            min_trail_dist = td;
        }
    }
    let on_trail = min_trail_dist < 3.8;

    let wp = water_profile_at(wx, wz);
    let mut surf = sup::GRASS_VALLEY;

    if wp.active && wp.dist_from_edge < 36.0 {
        if wp.dist_from_edge > 0.0 {
            let valley_t = smoothstep(wp.dist_from_edge / 36.0);
            let meadow_target = WATER_LEVEL + 1.12 + (micro - 0.5) * 0.42;
            h = meadow_target + (h - meadow_target) * (0.18 + 0.82 * valley_t);
        }

        if wp.dist_from_edge <= 0.0 {
            let inward = js::max(
                0.0,
                js::min(1.0, -wp.dist_from_edge / js::max(1.0, wp.half_width)),
            );
            let bed_curve = smoothstep(js::min(1.0, inward / 0.72));
            let channel_max_depth =
                RIVER_CENTER_DEPTH + (LAGUNA.max_depth - RIVER_CENTER_DEPTH) * wp.lagoon_factor;
            let eff_max_depth = if ford_factor > 0.05 && wp.lagoon_factor < 0.05 {
                channel_max_depth * (1.0 - ford_factor) + RIVER_FORD_DEPTH * ford_factor
            } else {
                channel_max_depth
            };
            let depth = eff_max_depth * bed_curve;
            h = WATER_LEVEL + 0.04 * (1.0 - smoothstep(inward / 0.16)) - depth;
            surf = if inward < 0.14 {
                sup::RIVER_SAND
            } else {
                sup::RIVER_BED
            };
        } else if wp.dist_from_edge < 14.5 {
            let bank_t = smoothstep(wp.dist_from_edge / 14.5);
            let shore_edge_y = WATER_LEVEL + 0.04;
            h = shore_edge_y + (h - shore_edge_y) * bank_t;
            let sand_width = 4.6 + wp.lagoon_factor * 2.4 + micro * 1.3;
            surf = if wp.dist_from_edge < sand_width {
                sup::RIVER_SAND
            } else {
                poi_surf.unwrap_or(sup::GRASS_VALLEY)
            };
        } else if let Some(p) = poi_surf {
            surf = p;
        } else if on_trail && h > WATER_LEVEL + 0.45 {
            surf = sup::DIRT_TRAIL;
        } else if in_coffee_terrace && h > WATER_LEVEL + 1.0 {
            surf = sup::COFFEE_TERRACE;
        } else if h >= 24.0 {
            surf = sup::GRASS_MOUNTAIN;
        }
    } else if let Some(p) = poi_surf {
        surf = p;
    } else if on_trail && h > WATER_LEVEL + 0.5 {
        surf = sup::DIRT_TRAIL;
    } else if in_coffee_terrace && h > WATER_LEVEL + 1.2 {
        surf = sup::COFFEE_TERRACE;
    } else if h >= 24.0 {
        surf = sup::GRASS_MOUNTAIN;
    }

    (h, surf)
}

impl Terreno {
    /// `buildTerrain(seed)`: la malla del Valle con el río, la laguna y el suavizado de la ribera.
    pub fn generar(seed: f64) -> Terreno {
        let mut t = Self::generar_sin_suavizar(seed);
        t.suavizar_ribera();
        t
    }

    /// Una malla plana de pasto a `suelo` m (el campo de pruebas).
    pub(crate) fn plano(suelo: f64) -> Terreno {
        Terreno {
            heights: vec![suelo as f32; V * V],
            surfaces: vec![sup::GRASS_VALLEY; V * V],
            nucleos: Vec::new(),
        }
    }

    fn generar_sin_suavizar(seed: f64) -> Terreno {
        let trails = senderos();
        let mut heights = vec![0.0f32; V * V];
        let mut surfaces = vec![0u8; V * V];
        for vz in 0..V {
            let wz = a_mundo(vz);
            let mut ford_factor = 0.0;
            for &fz in &FORD_Z_COORDS {
                let df = js::abs(wz - fz);
                if df < 13.0 {
                    ford_factor = js::max(ford_factor, smoothstep(1.0 - df / 13.0));
                }
            }
            for vx in 0..V {
                let (h, surf) = vertice(seed, a_mundo(vx), wz, ford_factor, &trails);
                heights[vz * V + vx] = h as f32;
                surfaces[vz * V + vx] = surf;
            }
        }
        Terreno {
            heights,
            surfaces,
            nucleos: Vec::new(),
        }
    }

    /// Suavizado laplaciano de la franja ribereña: lee la malla anterior y escribe en una copia (`smoothedHeights`).
    fn suavizar_ribera(&mut self) {
        let h = &self.heights;
        let mut suave = h.clone();
        for vz in 1..V - 1 {
            let wz = a_mundo(vz);
            for vx in 1..V - 1 {
                let wp = water_profile_at(a_mundo(vx), wz);
                if !wp.active || wp.dist_from_edge < -2.8 || wp.dist_from_edge > 15.5 {
                    continue;
                }
                let idx = vz * V + vx;
                let avg = (f64::from(h[idx - 1])
                    + f64::from(h[idx + 1])
                    + f64::from(h[idx - V])
                    + f64::from(h[idx + V]))
                    * 0.25;
                suave[idx] = (f64::from(h[idx]) * 0.58 + avg * 0.42) as f32;
            }
        }
        self.heights = suave;
    }

    fn h(&self, gx: usize, gz: usize) -> f64 {
        f64::from(self.heights[gz * V + gx])
    }

    /// `getTerrainHeightAt(wx, wz)`: altura de la malla de triángulos, acotada al borde. `NaN` si la entrada lo es.
    pub fn altura(&self, wx: f64, wz: f64) -> f64 {
        let fx = js::max(
            0.0,
            js::min(GRID_SIZE - 0.001, (wx + WORLD_HALF) / CELL_SIZE),
        );
        let fz = js::max(
            0.0,
            js::min(GRID_SIZE - 0.001, (wz + WORLD_HALF) / CELL_SIZE),
        );
        if fx.is_nan() || fz.is_nan() {
            // En JS el índice NaN lee `undefined` y la cuenta da NaN
            return f64::NAN;
        }
        let gx = js::floor(fx);
        let gz = js::floor(fz);
        let tx = fx - gx;
        let tz = fz - gz;
        let (gx, gz) = (gx as usize, gz as usize);

        let h00 = self.h(gx, gz);
        let h10 = self.h(gx + 1, gz);
        let h01 = self.h(gx, gz + 1);
        let h11 = self.h(gx + 1, gz + 1);

        if tx + tz <= 1.0 {
            return h00 + tx * (h10 - h00) + tz * (h01 - h00);
        }
        h11 + (1.0 - tx) * (h01 - h11) + (1.0 - tz) * (h10 - h11)
    }

    /// `getTerrainNormalAt(wx, wz)`: normal unitaria `[x, y, z]` por diferencias centrales.
    pub fn normal(&self, wx: f64, wz: f64) -> [f64; 3] {
        let eps = 0.6;
        let h_l = self.altura(wx - eps, wz);
        let h_r = self.altura(wx + eps, wz);
        let h_d = self.altura(wx, wz - eps);
        let h_u = self.altura(wx, wz + eps);
        let nx = h_l - h_r;
        let ny = 2.0 * eps;
        let nz = h_d - h_u;
        let len = js::hypot(&[nx, ny, nz]);
        // `|| 1` de JS: 0 y NaN pasan a 1
        let len = if len == 0.0 || len.is_nan() { 1.0 } else { len };
        [nx / len, ny / len, nz / len]
    }

    /// `getSlopeAt(wx, wz)`: pendiente (m por m).
    pub fn pendiente(&self, wx: f64, wz: f64) -> f64 {
        let d = 1.2;
        let hx = self.altura(wx + d, wz) - self.altura(wx - d, wz);
        let hz = self.altura(wx, wz + d) - self.altura(wx, wz - d);
        js::hypot(&[hx, hz]) / (2.0 * d)
    }

    /// `getSurfaceAt(wx, wz)`: código de `SURFACE` de la celda (acotada a la malla).
    pub fn superficie(&self, wx: f64, wz: f64) -> u8 {
        superficie_en(&self.surfaces, wx, wz)
    }

    /// `insideLevelledCore(wx, wz)`
    fn dentro_de_nucleo(&self, wx: f64, wz: f64) -> bool {
        self.nucleos
            .iter()
            .any(|c| wx >= c.min_x && wx <= c.max_x && wz >= c.min_z && wz <= c.max_z)
    }

    /// `levelRectPlatform(cx, cz, halfW, halfD, targetY, blendMargin, raiseOnly, surfOverride)`: aplana un rectángulo a
    /// `target_y` y lo funde con el terreno en `blend_margin` m. No toca la orilla del agua (menos de 5,2 m) ni los
    /// núcleos de plataformas anteriores; la suya se registra al terminar. Los valores por defecto de JS son
    /// `blend_margin = 5`, `raise_only = false` y `surf_override = None`.
    #[allow(clippy::too_many_arguments)] // la misma firma de JS
    pub fn nivelar_plataforma(
        &mut self,
        cx: f64,
        cz: f64,
        half_w: f64,
        half_d: f64,
        target_y: f64,
        blend_margin: f64,
        raise_only: bool,
        surf_override: Option<u8>,
    ) {
        let vx0 = js::max(
            0.0,
            js::floor((cx - half_w - blend_margin + WORLD_HALF) / CELL_SIZE),
        );
        let vx1 = js::min(
            GRID_SIZE,
            js::ceil((cx + half_w + blend_margin + WORLD_HALF) / CELL_SIZE),
        );
        let vz0 = js::max(
            0.0,
            js::floor((cz - half_d - blend_margin + WORLD_HALF) / CELL_SIZE),
        );
        let vz1 = js::min(
            GRID_SIZE,
            js::ceil((cz + half_d + blend_margin + WORLD_HALF) / CELL_SIZE),
        );

        // Contadores en f64 como en JS: con la plataforma fuera del mapa, vx1 puede quedar negativo y el bucle no corre
        let mut vz = vz0;
        while vz <= vz1 {
            let wz = (vz - GRID_SIZE / 2.0) * CELL_SIZE;
            if js::abs(wz - cz) > half_d + blend_margin {
                vz += 1.0;
                continue;
            }
            let mut vx = vx0;
            while vx <= vx1 {
                let wx = (vx - GRID_SIZE / 2.0) * CELL_SIZE;
                let idx = vz as usize * V + vx as usize;
                vx += 1.0;
                if water_profile_at(wx, wz).dist_from_edge < 5.2 {
                    continue;
                }
                let dx = js::max(0.0, js::abs(wx - cx) - half_w);
                let dz = js::max(0.0, js::abs(wz - cz) - half_d);
                let out_dist = js::hypot(&[dx, dz]);
                if out_dist > blend_margin || self.dentro_de_nucleo(wx, wz) {
                    continue;
                }
                let cur_h = f64::from(self.heights[idx]);
                if out_dist <= 0.001 {
                    let h = if raise_only {
                        js::max(cur_h, target_y)
                    } else {
                        target_y
                    };
                    self.heights[idx] = h as f32;
                    if let Some(s) = surf_override {
                        self.surfaces[idx] = s;
                    }
                } else {
                    let w = smoothstep(1.0 - out_dist / blend_margin);
                    if !raise_only || cur_h < target_y {
                        self.heights[idx] = (cur_h * (1.0 - w) + target_y * w) as f32;
                    } else if cur_h > target_y {
                        self.heights[idx] =
                            (cur_h * (1.0 - w * 0.92) + target_y * (w * 0.92)) as f32;
                    }
                }
            }
            vz += 1.0;
        }
        self.nucleos.push(Nucleo {
            min_x: cx - half_w,
            max_x: cx + half_w,
            min_z: cz - half_d,
            max_z: cz + half_d,
        });
    }
}

/// `getSurfaceAt` de `createGroundQueries` sobre una rejilla de superficies de `V × V` (la del Valle o la de un
/// escenario): código de `SURFACE` de la celda, acotada a la malla.
pub fn superficie_en(rejilla: &[u8], wx: f64, wz: f64) -> u8 {
    let gx = world_to_grid(wx) as usize;
    let gz = world_to_grid(wz) as usize;
    rejilla[gz * V + gx]
}
