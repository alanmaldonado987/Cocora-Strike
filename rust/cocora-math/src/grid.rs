//! Rejilla del Valle del Cocora de `shared/config.js` y `shared/math.js` (`gridToWorldX/Z`, `worldToGridX/Z`).

use crate::js;

/// `GRID_SIZE`: celdas por lado.
pub const GRID_SIZE: f64 = 320.0;
/// `CELL_SIZE`: metros por celda.
pub const CELL_SIZE: f64 = 2.0;
/// `WORLD_HALF`: media anchura del Valle en metros (`GRID_SIZE * CELL_SIZE / 2`).
pub const WORLD_HALF: f64 = 320.0;

/// `gridToWorldX` / `gridToWorldZ`: índice de celda → coordenada de mundo (m).
pub fn grid_to_world(g: f64) -> f64 {
    (g - GRID_SIZE / 2.0) * CELL_SIZE
}

/// `worldToGridX` / `worldToGridZ`: coordenada de mundo (m) → índice de celda, acotado a la rejilla.
pub fn world_to_grid(w: f64) -> f64 {
    js::max(
        0.0,
        js::min(GRID_SIZE - 1.0, js::floor((w + WORLD_HALF) / CELL_SIZE)),
    )
}
