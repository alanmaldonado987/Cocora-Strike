//! Colisión deslizante horizontal: `resolveSlidingHorizontal` de `shared/physics/collision.js`, que usa
//! `findSafeLootPlacement` del mapa. El resto de `collision.js` (movimiento) es de la fase 1e.

use crate::espacial::{Colisionador, Forma, IndiceColisiones};
use cocora_math::js;

/// Altura (sobre los pies) hasta la que una caja transitable deja de bloquear en horizontal (`WALKABLE_SKIP_HEIGHT`,
/// privada en `collision.js`).
const WALKABLE_SKIP_HEIGHT: f64 = 0.85;
/// Lo mismo para el proxy de las edificaciones y los muebles del barco: el escalón que el controlador sube solo
/// (`ERA_PROXY_SKIP_HEIGHT` = `MOVEMENT_CONFIG.maxStepHeight`).
const ERA_PROXY_SKIP_HEIGHT: f64 = 0.45;
/// Margen de consulta de las cajas finas (`FINE_SLIDE_MARGIN`): lo que el punto puede moverse en las 3 pasadas.
const FINE_SLIDE_MARGIN: f64 = 1.2;

/// `slideStepsOver(c, y)`: si el choque horizontal deja pasar el colisionador a esta altura de los pies porque se sube
/// como escalón. Lo que no pasa de 0,38 m sobre los pies (las rocas, solo hasta 5 cm) y las cajas transitables hasta su
/// altura de escalón.
pub fn sube_como_escalon(c: &Colisionador, y: f64) -> bool {
    let pie = if c.tag == "boulder" {
        y + 0.05
    } else {
        y + 0.38
    };
    if pie >= c.max_y() {
        return true;
    }
    let salto = if c.tag == "era_structure" || c.tag == "ship_prop" {
        ERA_PROXY_SKIP_HEIGHT
    } else {
        WALKABLE_SKIP_HEIGHT
    };
    c.walkable_top && c.max_y() <= y + salto
}

/// `resolveSlidingHorizontal({ colliders, worldHalf }, x, y, z, radius, height)`: empuja (x, z) fuera de las cajas y cilindros
/// cercanos, en 3 pasadas sobre una sola consulta y en el orden de `queryNear`. `y` son los pies; `world_half` es
/// `map.worldHalf ?? WORLD_HALF`.
pub fn deslizar_horizontal(
    idx: &mut IndiceColisiones,
    world_half: f64,
    x: f64,
    y: f64,
    z: f64,
    radius: f64,
    height: f64,
) -> (f64, f64) {
    let limit = world_half - 2.2;
    let mut rx = js::max(-limit, js::min(limit, x));
    let mut rz = js::max(-limit, js::min(limit, z));

    let y_top = y + height - 0.04;

    let nearby = idx.cerca(rx, rz, radius + 2.2, radius + FINE_SLIDE_MARGIN);

    for _ in 0..3 {
        for &id in &nearby {
            let c = idx.colisionador(id);
            if !c.enabled {
                continue;
            }
            // Las rocas no se "saltan" por la franja de 0.38 m de los escalones
            if y_top <= c.min_y() || sube_como_escalon(c, y) {
                continue;
            }
            match c.forma {
                Forma::Cilindro {
                    x: cx, z: cz, r, ..
                } => {
                    let dx = rx - cx;
                    let dz = rz - cz;
                    let dist_sq = dx * dx + dz * dz;
                    let min_dist = radius + r;
                    if dist_sq < min_dist * min_dist {
                        // `Math.sqrt(distSq) || 0.0001`: en el eje del cilindro no se divide entre 0
                        let d = dist_sq.sqrt();
                        let dist = if d == 0.0 || d.is_nan() { 0.0001 } else { d };
                        let overlap = min_dist - dist;
                        rx += (dx / dist) * overlap;
                        rz += (dz / dist) * overlap;
                    }
                }
                Forma::Caja {
                    min_x,
                    max_x,
                    min_z,
                    max_z,
                    ..
                } => {
                    let closest_x = js::max(min_x, js::min(max_x, rx));
                    let closest_z = js::max(min_z, js::min(max_z, rz));
                    let dx = rx - closest_x;
                    let dz = rz - closest_z;
                    let dist_sq = dx * dx + dz * dz;
                    if dist_sq < radius * radius {
                        if dist_sq > 1e-6 {
                            let dist = dist_sq.sqrt();
                            let overlap = radius - dist;
                            rx += (dx / dist) * overlap;
                            rz += (dz / dist) * overlap;
                        } else {
                            // Dentro de la caja: sale por el lado más cercano
                            let d_left = js::abs(rx - min_x);
                            let d_right = js::abs(max_x - rx);
                            let d_back = js::abs(rz - min_z);
                            let d_front = js::abs(max_z - rz);
                            let m = js::min(js::min(js::min(d_left, d_right), d_back), d_front);
                            if m == d_left {
                                rx = min_x - radius;
                            } else if m == d_right {
                                rx = max_x + radius;
                            } else if m == d_back {
                                rz = min_z - radius;
                            } else {
                                rz = max_z + radius;
                            }
                        }
                    }
                }
            }
        }
    }
    (rx, rz)
}
