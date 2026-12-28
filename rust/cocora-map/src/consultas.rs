//! Las consultas que agrega `assembleMap` (`shared/mapGen.js`) a cualquier mapa armado con él: el Valle (`mapa.rs`) y
//! los escenarios (`escenarios/`). Cada mapa pone su suelo (`getGroundHeightAt`) y su terreno (`getTerrainHeightAt`);
//! el resto es igual para todos. También el hash del mapa entero (`hashMapa` de `tools/rust/huellaValle.mjs`).

use crate::deslizar::deslizar_horizontal;
use crate::espacial::{Forma, IndiceColisiones, RejillaExclusion};
use crate::huella::{sha_lineas, sha_seccion, Valor};
use crate::rio::water_profile_at;
use crate::valle_datos::{BLOCK_AIR, BLOCK_WATER, WATER_LEVEL, WORLD_HALF};
use cocora_math::grid::grid_to_world;
use cocora_math::js;
use std::collections::BTreeMap;

/// Un mapa armado con `assembleMap`.
pub trait ConsultasMapa {
    /// El índice de colisiones (`map.colliders`); mutable por las marcas de `queryNear`.
    fn colisiones(&mut self) -> &mut IndiceColisiones;
    /// La rejilla de los arbustos de sigilo (`stealthBushGrid`).
    fn arbustos(&self) -> &RejillaExclusion;
    /// `getGroundHeightAt(wx, wz, refY)`.
    fn suelo(&self, wx: f64, wz: f64, ref_y: Option<f64>) -> f64;
    /// `getTerrainHeightAt(wx, wz)`.
    fn terreno(&self, wx: f64, wz: f64) -> f64;

    /// `getFloorBelowY`: el suelo, o la cima de una caja transitable a 0,9 m o menos que no pase de `wy + 1.05`.
    fn piso_bajo(&mut self, wx: f64, wy: f64, wz: f64) -> f64 {
        let mut best = self.suelo(wx, wz, Some(wy));
        let col = self.colisiones();
        for id in col.cerca(wx, wz, 0.9, 0.9) {
            let c = col.colisionador(id);
            if !c.enabled || !c.walkable_top {
                continue;
            }
            // Un cilindro no tiene minX en JS: la comparación con NaN nunca entra
            let Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                max_y,
                ..
            } = c.forma
            else {
                continue;
            };
            if wx >= min_x - 0.12
                && wx <= max_x + 0.12
                && wz >= min_z - 0.12
                && wz <= max_z + 0.12
                && max_y <= wy + 1.05
                && max_y > best
            {
                best = max_y;
            }
        }
        best
    }

    /// `getTopSolidY`.
    fn cima_solida(&mut self, wx: f64, wz: f64) -> f64 {
        self.piso_bajo(wx, 260.0, wz)
    }

    /// `isInWater`: el río del Valle, también en los escenarios (su suelo queda por encima o lejos de él).
    fn en_agua(&self, wx: f64, wy: f64, wz: f64) -> bool {
        en_agua_del_valle(wx, wy, wz)
    }

    /// `isConcealedInBush`.
    fn oculto_en_arbusto(&self, wx: f64, wz: f64) -> bool {
        !self.arbustos().puede_colocar(wx, wz, 0.15)
    }

    /// `findSafeLootPlacement`: `(x, y, z, onFlatStructure)`.
    fn botin_seguro(&mut self, wx: f64, wy_hint: f64, wz: f64) -> (f64, f64, f64, bool) {
        let (x, z) = deslizar_horizontal(self.colisiones(), WORLD_HALF, wx, wy_hint, wz, 0.55, 1.0);
        let surf_y = self.piso_bajo(x, wy_hint + 0.9, z);
        (x, surf_y, z, surf_y > self.terreno(x, z) + 0.03)
    }

    /// `getBlock`.
    fn bloque(&self, gx: f64, gy: f64, gz: f64) -> u8 {
        bloque_del_valle(gx, gy, gz)
    }

    /// `getTerrainNormalAt` de `createGroundQueries`, sobre `terreno()`.
    fn normal_terreno(&self, wx: f64, wz: f64) -> [f64; 3] {
        let eps = 0.6;
        let h_l = self.terreno(wx - eps, wz);
        let h_r = self.terreno(wx + eps, wz);
        let h_d = self.terreno(wx, wz - eps);
        let h_u = self.terreno(wx, wz + eps);
        let nx = h_l - h_r;
        let ny = 2.0 * eps;
        let nz = h_d - h_u;
        let len = js::hypot(&[nx, ny, nz]);
        // `|| 1` de JS: 0 y NaN pasan a 1
        let len = if len == 0.0 || len.is_nan() { 1.0 } else { len };
        [nx / len, ny / len, nz / len]
    }

    /// `getSlopeAt` de `createGroundQueries`, sobre `terreno()`.
    fn pendiente_terreno(&self, wx: f64, wz: f64) -> f64 {
        let d = 1.2;
        let hx = self.terreno(wx + d, wz) - self.terreno(wx - d, wz);
        let hz = self.terreno(wx, wz + d) - self.terreno(wx, wz - d);
        js::hypot(&[hx, hz]) / (2.0 * d)
    }
}

/// `isInWater` con el río del Valle.
pub(crate) fn en_agua_del_valle(wx: f64, wy: f64, wz: f64) -> bool {
    if wy > WATER_LEVEL + 0.3 {
        return false;
    }
    let wp = water_profile_at(wx, wz);
    wp.active && wp.dist_from_edge < -0.12
}

/// `getBlock` con el río del Valle.
pub(crate) fn bloque_del_valle(gx: f64, gy: f64, gz: f64) -> u8 {
    let wp = water_profile_at(grid_to_world(gx), grid_to_world(gz));
    if gy == 2.0 && wp.active && wp.dist_from_edge < 0.0 {
        BLOCK_WATER
    } else {
        BLOCK_AIR
    }
}

/// Los SHA de cada sección y de `consultas`, y el hash del mapa entero: el SHA de las líneas `<clave> <sha>`
/// ordenadas por clave (`hashMapa`).
pub fn hash_mapa(
    secciones: Vec<(String, Valor)>,
    consultas: &[String],
) -> (BTreeMap<String, String>, String) {
    let mut shas: BTreeMap<String, String> = secciones
        .into_iter()
        .map(|(k, v)| {
            let sha = sha_seccion(&v, &k);
            (k, sha)
        })
        .collect();
    shas.insert("consultas".to_string(), sha_lineas(consultas));
    let lineas: Vec<String> = shas.iter().map(|(k, s)| format!("{k} {s}")).collect();
    let total = sha_lineas(&lineas);
    (shas, total)
}

/// Un número como los 64 bits del double en hexadecimal.
pub fn hx(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

/// Un booleano como `1` o `0`.
pub fn bandera(b: bool) -> &'static str {
    if b {
        "1"
    } else {
        "0"
    }
}
