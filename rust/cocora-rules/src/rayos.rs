//! Rayos contra el mapa (`shared/physics/raycast.js`), sobre un mundo que responde el primer impacto. La versión sin
//! Rapier (`raycastLegacy`) no se porta: el servidor siempre arma su mundo.

use cocora_math::js;
use cocora_sim::mapa::MapaFisico;

/// Un punto o una dirección (x, y, z).
pub type V3 = [f64; 3];

/// La malla real de una edificación (`{ type: 'mesh', tag: 'era_structure', meta }`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Malla {
    /// `meta.era`: su puesto en `eraStructures`.
    pub era: usize,
    /// `meta.bridge` y `meta.section`, si es el tramo de un puente.
    pub tramo: Option<(usize, usize)>,
}

/// Primer impacto de un rayo (`physics.raycast`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Golpe {
    pub t: f64,
    /// El colisionador del mapa (su índice en `allColliders`); `None` si es el terreno o una malla.
    pub colisionador: Option<usize>,
    pub malla: Option<Malla>,
}

/// Primer impacto con la normal de la superficie (`physics.raycastNormal`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GolpeNormal {
    pub t: f64,
    pub normal: V3,
}

/// El mundo contra el que se lanzan los rayos. La dirección va normalizada.
pub trait Rayos {
    /// `map.worldHalf ?? WORLD_HALF`: donde se acaba el mundo.
    fn medio_ancho(&self) -> f64;
    /// `physics.raycast(ox, oy, oz, dx, dy, dz, maxDist)`
    fn rayo(&self, o: V3, d: V3, max: f64) -> Option<Golpe>;
    /// `physics.raycastNormal(ox, oy, oz, dx, dy, dz, maxDist)`
    fn rayo_con_normal(&self, o: V3, d: V3, max: f64) -> Option<GolpeNormal>;
}

/// Lo que devuelve `raycastVoxels`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rayo {
    pub hit: bool,
    pub dist: f64,
    pub colisionador: Option<usize>,
    pub malla: Option<Malla>,
    pub punto: V3,
}

/// `x || 1`
fn o_uno(x: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        1.0
    } else {
        x
    }
}

/// `distanceToWorldEdge(ox, oz, dx, dz, half)`
fn distancia_al_borde(ox: f64, oz: f64, dx: f64, dz: f64, medio: f64) -> f64 {
    let mut t = f64::INFINITY;
    if dx > 1e-9 {
        t = js::min(t, (medio - ox) / dx);
    } else if dx < -1e-9 {
        t = js::min(t, (-medio - ox) / dx);
    }
    if dz > 1e-9 {
        t = js::min(t, (medio - oz) / dz);
    } else if dz < -1e-9 {
        t = js::min(t, (-medio - oz) / dz);
    }
    js::max(0.0, t)
}

/// `raycastVoxels(map, origin, dir, maxDist)`
pub fn raycast_voxels(mundo: &dyn Rayos, o: V3, dir: V3, max: f64) -> Rayo {
    let len = o_uno(js::hypot(&dir));
    let d = [dir[0] / len, dir[1] / len, dir[2] / len];
    let resultado = |hit: bool, dist: f64, golpe: Option<Golpe>| {
        let atras = if hit { js::max(0.0, dist - 0.03) } else { max };
        Rayo {
            hit,
            dist,
            colisionador: golpe.and_then(|g| g.colisionador),
            malla: golpe.and_then(|g| g.malla),
            punto: [
                o[0] + d[0] * atras,
                o[1] + d[1] * atras,
                o[2] + d[2] * atras,
            ],
        }
    };
    let borde = distancia_al_borde(o[0], o[2], d[0], d[2], mundo.medio_ancho());
    let limite = js::min(max, borde);
    let golpe = if limite > 0.0 {
        mundo.rayo(o, d, limite)
    } else {
        None
    };
    match golpe {
        Some(g) => resultado(true, js::max(0.001, g.t), Some(g)),
        None if borde <= max => resultado(true, borde, None),
        None => resultado(false, max, None),
    }
}

/// `hasLineOfSight(map, fromPt, toPt, tolerance)`
pub fn hay_vision(mundo: &dyn Rayos, de: V3, a: V3, tolerancia: f64) -> bool {
    let d = [a[0] - de[0], a[1] - de[1], a[2] - de[2]];
    let dist = js::hypot(&d);
    if dist <= 0.05 {
        return true;
    }
    let dir = [d[0] / dist, d[1] / dist, d[2] / dist];
    let r = raycast_voxels(mundo, de, dir, dist);
    !r.hit || r.dist >= dist - tolerancia
}

/// Un mapa con su mundo de rayos: lo que necesitan las reglas que miran los dos (granadas, minas). La sala tiene uno.
pub trait MapaConRayos {
    fn mapa(&mut self) -> &mut dyn MapaFisico;
    fn rayo(&mut self, o: V3, d: V3, max: f64) -> Option<Golpe>;
    /// `castGrenadeRay(map, …)`: con el mundo de Rapier es `raycastNormal`.
    fn rayo_con_normal(&mut self, o: V3, d: V3, max: f64) -> Option<GolpeNormal>;
}
