//! Piso del skatepark de la plaza del Sur (`shared/map/skatepark.js`): el bowl y el snake run hundidos y los módulos
//! elevados, en el marco del modelo (lx a lo largo del corredor, lz transversal, relativos al centro).

use crate::huella::{AHuella, Valor};
use crate::malecon::unido::datos::constantes_unido;
use cocora_math::js;

/// `cell(ix, iz)` en cm: `None` es el `null` de JS (fuera de la rejilla o sin piso). Con un índice NaN, JS pasa las
/// comparaciones y lee `heights()[NaN]`, que es `undefined`: aquí, `Some(NaN)`, que sigue igual en las cuentas.
fn celda(ix: f64, iz: f64) -> Option<f64> {
    let s = &constantes_unido().skate;
    if ix < 0.0 || iz < 0.0 || ix >= s.nx as f64 || iz >= s.nz as f64 {
        return None;
    }
    if ix.is_nan() || iz.is_nan() {
        return Some(f64::NAN);
    }
    let v = s.alturas[(iz * s.nx as f64 + ix) as usize];
    (v != -32768).then_some(v as f64)
}

/// `skateparkHeightAt(lx, lz)`: altura del piso (m, relativa a la losa), interpolada; `None` fuera. Junto a un hueco o
/// en el borde, el piso más cercano a menos de 1,5 m.
pub fn altura_skatepark(lx: f64, lz: f64) -> Option<f64> {
    let s = &constantes_unido().skate;
    let fx = (lx - s.x0) / s.step;
    let fz = (lz - s.z0) / s.step;
    let ix = js::floor(fx);
    let iz = js::floor(fz);
    let (Some(a), Some(b), Some(c), Some(d)) = (
        celda(ix, iz),
        celda(ix + 1.0, iz),
        celda(ix, iz + 1.0),
        celda(ix + 1.0, iz + 1.0),
    ) else {
        // Huecos sueltos (rejillas, juntas) o el borde: anillos de 0 a 3 celdas, el primero de menor distancia
        let cx = js::round(fx);
        let cz = js::round(fz);
        for r in 0..=3i32 {
            let mut best = None;
            let mut best_d = f64::INFINITY;
            for dz in -r..=r {
                for dx in -r..=r {
                    if dx.abs().max(dz.abs()) != r {
                        continue;
                    }
                    let Some(v) = celda(cx + dx as f64, cz + dz as f64) else {
                        continue;
                    };
                    let dd = (dx * dx + dz * dz) as f64;
                    if dd < best_d {
                        best_d = dd;
                        best = Some(v);
                    }
                }
            }
            if let Some(v) = best {
                return Some(v / 100.0);
            }
        }
        return None;
    };
    let tx = fx - ix;
    let tz = fz - iz;
    Some(((a * (1.0 - tx) + b * tx) * (1.0 - tz) + (c * (1.0 - tx) + d * tx) * tz) / 100.0)
}

/// Un bloque elevado `{ lx, lz, top }` (top relativo a la losa).
#[derive(Debug, Clone, Copy)]
pub struct CeldaSkate {
    pub lx: f64,
    pub lz: f64,
    pub top: f64,
}

impl AHuella for CeldaSkate {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("lx", Valor::Num(self.lx)),
            ("lz", Valor::Num(self.lz)),
            ("top", Valor::Num(self.top)),
        ])
    }
}

/// `skateparkRaisedCells()`: las celdas de más de 30 cm sobre la losa, fila por fila.
pub fn celdas_elevadas() -> Vec<CeldaSkate> {
    let s = &constantes_unido().skate;
    let mut out = Vec::new();
    for iz in 0..s.nz {
        for ix in 0..s.nx {
            let Some(v) = celda(ix as f64, iz as f64) else {
                continue;
            };
            if v <= 30.0 {
                continue;
            }
            out.push(CeldaSkate {
                lx: s.x0 + ix as f64 * s.step,
                lz: s.z0 + iz as f64 * s.step,
                top: v / 100.0,
            });
        }
    }
    out
}
