//! Saltar obstáculos (`shared/physics/vault.js`): cercas, muros bajos, barriles y troncos etiquetados, barandas y
//! rejas del Malecón (se trepan) y contenedores del Carguero (se sube encima). Los carros (`findVaultableVehicle`) son
//! de la fase 1e-2.

use crate::colision::{deslizar, medio_ancho, nadando_en, nivel_agua};
use crate::config_datos::{
    swim_config, vault_duration, vault_kind, CLIMBABLE_ERA_KEYS, CONTAINER_CLIMB_MAX,
    PLAYER_CROUCH_HEIGHT, PLAYER_HEIGHT, PLAYER_RADIUS, VAULT_CLIMB_MAX, VAULT_LOW_MAX,
};
use crate::mapa::MapaFisico;
use cocora_map::espacial::{Colisionador, Forma, IndiceColisiones, Meta};
use cocora_map::huella::Valor;
use cocora_math::js;

/// `VAULTABLE_TAGS`
const ETIQUETAS_SALTABLES: [&str; 16] = [
    "fence",
    "stone_wall",
    "boulder",
    "fallen_log",
    "logs",
    "sacks",
    "cart",
    "barrel",
    "ruin_wall",
    "rubble",
    "sill",
    "parapet",
    "balcony_rail",
    "heli_low",
    "railing",
    "tall_fence",
];
/// `CLIMB_TAGS`
const ETIQUETAS_TREPAR: [&str; 1] = ["tall_fence"];
/// `CONTAINER_CLIMB_DURATION`
const DURACION_CONTENEDOR: f64 = 1.15;
/// `VAULT_LAND_DISTS`
const DIST_ATERRIZAR: [f64; 3] = [1.65, 2.05, 2.35];
/// `CLIMB_LAND_DISTS`
const DIST_TREPAR: [f64; 5] = [0.95, 1.25, 1.65, 2.05, 2.35];

/// Lo que devuelve `findVaultableObstacle` (sin `vehicleId`: los carros son de la fase 1e-2).
#[derive(Clone, Debug, PartialEq)]
pub struct Salto {
    pub end_x: f64,
    pub end_y: f64,
    pub end_z: f64,
    pub apex_y: f64,
    pub obstacle_tag: &'static str,
    pub obstacle_top_y: f64,
    /// `VAULT_KIND`
    pub kind: &'static str,
    pub duration: f64,
    pub dist: f64,
    pub break_window_id: Option<String>,
}

/// El campo `clave` del `meta` del colisionador, si es texto.
fn meta_texto<'a>(idx: &'a IndiceColisiones, c: &Colisionador, clave: &str) -> Option<&'a str> {
    match (idx.meta(c.meta?), clave) {
        (Meta::Era { key, .. }, "key") => Some(key),
        (Meta::Ventana { window_id }, "windowId") => Some(window_id),
        (Meta::Puerta { door_id }, "doorId") => Some(door_id),
        (Meta::Objeto(v), _) => match v.campo(clave) {
            Some(Valor::Texto(t)) => Some(t),
            _ => None,
        },
        _ => None,
    }
}

/// `isContainer(c)`: `c.walkableTop && c.meta?.container !== undefined`
pub(crate) fn es_contenedor(idx: &IndiceColisiones, c: &Colisionador) -> bool {
    c.walkable_top
        && c.meta.is_some_and(
            |i| matches!(idx.meta(i), Meta::Objeto(v) if v.campo("container").is_some()),
        )
}

/// `isVaultable(c)`
fn es_saltable(idx: &IndiceColisiones, c: &Colisionador) -> bool {
    es_contenedor(idx, c)
        || ETIQUETAS_SALTABLES.contains(&c.tag)
        || (c.tag == "era_structure"
            && meta_texto(idx, c, "key").is_some_and(|k| CLIMBABLE_ERA_KEYS.contains(&k)))
}

/// `maxHeightFor(c)`
fn altura_max(idx: &IndiceColisiones, c: &Colisionador) -> f64 {
    if es_contenedor(idx, c) {
        CONTAINER_CLIMB_MAX
    } else if ETIQUETAS_TREPAR.contains(&c.tag) {
        VAULT_CLIMB_MAX
    } else {
        VAULT_LOW_MAX
    }
}

/// `standClear(map, x, landY, z)`: ¿hay sitio para quedar de pie?
fn de_pie_libre(m: &mut dyn MapaFisico, x: f64, land_y: f64, z: f64) -> bool {
    let (sx, sz) = deslizar(m, x, land_y + 0.06, z, PLAYER_RADIUS * 0.9, PLAYER_HEIGHT);
    js::hypot(&[sx - x, sz - z]) < 0.06
}

/// `roofOverhead(map, x, y, z, topY)`: ¿un techo encima (dentro de un contenedor) impide subir?
fn techo_encima(m: &mut dyn MapaFisico, x: f64, y: f64, z: f64, top_y: f64) -> bool {
    let idx = m.colisiones();
    idx.cerca(x, z, 0.5, 0.5).into_iter().any(|id| {
        let c = idx.colisionador(id);
        match c.forma {
            Forma::Caja {
                min_x,
                max_x,
                min_y,
                min_z,
                max_z,
                ..
            } if c.enabled && !(min_y < y + 1.0 || min_y > top_y + PLAYER_HEIGHT) => {
                x > min_x - 0.1 && x < max_x + 0.1 && z > min_z - 0.1 && z < max_z + 0.1
            }
            _ => false,
        }
    })
}

/// `landingFloorY(map, x, z, topY)`: altura de los pies al aterrizar, y si cae al agua.
fn piso_aterrizaje(m: &mut dyn MapaFisico, x: f64, z: f64, top_y: f64) -> (f64, bool) {
    let land_y = m.piso_bajo(x, top_y + 0.45, z);
    if nadando_en(m, x, land_y, z) {
        let water_y = nivel_agua(m);
        return (js::max(land_y, water_y - swim_config::FLOAT_DEPTH), true);
    }
    (land_y, false)
}

/// `findVaultableObstacle(map, x, y, z, yaw, null)`: el obstáculo saltable justo delante y dónde se aterriza.
pub fn obstaculo_saltable(
    m: &mut dyn MapaFisico,
    x: f64,
    y: f64,
    z: f64,
    yaw: f64,
) -> Option<Salto> {
    // 1e-2: con `vehicles`, aquí va `findVaultableVehicle` y gana el más cercano.
    obstaculo_fijo(m, x, y, z, yaw)
}

/// `findVaultableStatic(map, x, y, z, yaw)`
fn obstaculo_fijo(m: &mut dyn MapaFisico, x: f64, y: f64, z: f64, yaw: f64) -> Option<Salto> {
    let fx = js::sin(yaw);
    let fz = js::cos(yaw);
    let idx = m.colisiones();
    let near = idx.cerca(x + fx * 0.95, z + fz * 0.95, 1.6, 1.6);

    let mut best: Option<usize> = None;
    let mut best_dist = f64::INFINITY;
    for probe_d in [0.58, 0.88, 1.18] {
        let px = x + fx * probe_d;
        let pz = z + fz * probe_d;
        for &id in &near {
            let c = idx.colisionador(id);
            if !c.enabled || !es_saltable(idx, c) {
                continue;
            }
            let obs_h = c.max_y() - y;
            if obs_h < 0.42 || obs_h > altura_max(idx, c) {
                continue;
            }
            // Contenedor: se trepa por una pared, no por el hueco de las puertas abiertas (ahí solo está el techo)
            if es_contenedor(idx, c) && c.min_y() > y + 0.6 {
                continue;
            }
            let hit = match c.forma {
                Forma::Cilindro {
                    x: ox, z: oz, r, ..
                } => js::hypot(&[px - ox, pz - oz]) <= r + PLAYER_RADIUS * 0.85,
                Forma::Caja {
                    min_x,
                    max_x,
                    min_z,
                    max_z,
                    ..
                } => {
                    let cx = js::max(min_x, js::min(max_x, px));
                    let cz = js::max(min_z, js::min(max_z, pz));
                    js::hypot(&[px - cx, pz - cz]) <= PLAYER_RADIUS * 0.85
                }
            };
            // (a igual distancia, el más alto: la reja manda sobre su zócalo)
            let mas_alto = best.is_some_and(|b| c.max_y() > idx.colisionador(b).max_y());
            if hit && (probe_d < best_dist || (probe_d == best_dist && mas_alto)) {
                best_dist = probe_d;
                best = Some(id);
            }
        }
    }

    let b = idx.colisionador(best?);
    let container = es_contenedor(idx, b);
    let (tag, top) = (b.tag, b.max_y());
    // Si es un alféizar de ventana ('sill'), se rompe la ventana asociada (`meta.windowId || null`)
    let break_window_id = if tag == "sill" {
        meta_texto(idx, b, "windowId")
            .filter(|w| !w.is_empty())
            .map(str::to_string)
    } else {
        None
    };
    if container && techo_encima(m, x, y, z, top) {
        return None;
    }

    let mut ventana_apagada = None;
    if let Some(w) = break_window_id
        .as_deref()
        .and_then(|w| m.colisionador_ventana(w))
    {
        let col = m.colisiones().colisionador_mut(w);
        if col.enabled {
            col.enabled = false;
            ventana_apagada = Some(w);
        }
    }

    let kind = if top - y > VAULT_LOW_MAX {
        vault_kind::CLIMB
    } else if break_window_id.is_some() {
        vault_kind::WINDOW
    } else {
        vault_kind::VAULT
    };
    // Barriles y refugios: primero se intenta quedar ENCIMA (trepar); si no hay sitio, se pasa por encima como siempre
    let climb = container || tag == "era_structure";
    let land_dists: &[f64] = if climb { &DIST_TREPAR } else { &DIST_ATERRIZAR };
    let mut landing = None;
    for &land_d in land_dists {
        let lx = x + fx * land_d;
        let lz = z + fz * land_d;
        let half = medio_ancho(m);
        if js::abs(lx) > half - 2.5 || js::abs(lz) > half - 2.5 {
            continue;
        }
        let clearance_check_y = top + 0.08;
        let (sx, sz) = deslizar(
            m,
            lx,
            clearance_check_y,
            lz,
            PLAYER_RADIUS * 0.88,
            PLAYER_CROUCH_HEIGHT,
        );
        if js::hypot(&[sx - lx, sz - lz]) < 0.24 {
            let (land_y, water) = piso_aterrizaje(m, sx, sz, top);
            // Barandas y rejas: de pie y fuera de los postes al aterrizar (el resto, como siempre)
            let need_stand = tag == "railing" || tag == "tall_fence";
            if top - land_y <= 4.4
                && (if container {
                    js::abs(land_y - top) < 0.1
                } else {
                    land_y - y <= 1.35
                })
                && (!need_stand || water || de_pie_libre(m, sx, land_y, sz))
            {
                let base = js::max(y, land_y);
                landing = Some(Salto {
                    end_x: sx,
                    end_y: land_y,
                    end_z: sz,
                    apex_y: base
                        + if container {
                            0.2
                        } else {
                            js::max(0.75, top - base + 0.24)
                        },
                    obstacle_tag: tag,
                    obstacle_top_y: top,
                    kind,
                    duration: if container {
                        DURACION_CONTENEDOR
                    } else {
                        match kind {
                            vault_kind::CLIMB => vault_duration::CLIMB,
                            vault_kind::WINDOW => vault_duration::WINDOW,
                            _ => vault_duration::VAULT,
                        }
                    },
                    dist: best_dist,
                    break_window_id: break_window_id.clone(),
                });
                break;
            }
        }
    }

    if let Some(w) = ventana_apagada {
        m.colisiones().colisionador_mut(w).enabled = true;
    }
    landing
}
