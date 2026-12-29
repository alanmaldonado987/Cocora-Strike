//! Saltar obstáculos (`shared/physics/vault.js`): cercas, muros bajos, barriles y troncos etiquetados, barandas y
//! rejas del Malecón (se trepan), contenedores del Carguero (se sube encima) y carros parados (`findVaultableVehicle`:
//! por encima del capó o del maletero).

use crate::colision::{deslizar, medio_ancho, nadando_en, nivel_agua, o_cero};
use crate::config_datos::{
    swim_config, vault_duration, vault_kind, CLIMBABLE_ERA_KEYS, CONTAINER_CLIMB_MAX,
    PLAYER_CROUCH_HEIGHT, PLAYER_HEIGHT, PLAYER_RADIUS, SILL_CLIMB_MAX, VAULT_CLIMB_MAX,
    VAULT_LOW_MAX,
};
use crate::mapa::MapaFisico;
use crate::vehiculo::{tipo_vehiculo, Caja, EstadoVehiculo};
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
    /// `vehicleId`: el carro que se salta (`veh.id ?? null`); `None` en los obstáculos fijos
    pub vehicle_id: Option<String>,
}

/// El campo `clave` del `meta` del colisionador, si es texto.
fn meta_texto<'a>(idx: &'a IndiceColisiones, c: &Colisionador, clave: &str) -> Option<&'a str> {
    match (idx.meta(c.meta?), clave) {
        (Meta::Era { key, .. }, "key") => Some(key),
        (Meta::Ventana { window_id }, "windowId") => Some(window_id),
        (
            Meta::Alfeizar {
                window_id: Some(w), ..
            },
            "windowId",
        ) => Some(w),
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
    } else if c.tag == "sill" {
        SILL_CLIMB_MAX
    } else if ETIQUETAS_TREPAR.contains(&c.tag) {
        VAULT_CLIMB_MAX
    } else {
        VAULT_LOW_MAX
    }
}

/// `shuttersClosed(map, sill)`: ¿hay una hoja cerrada delante del alféizar? (sus puertas, a 20 cm del vidrio)
fn contraventanas_cerradas(m: &mut dyn MapaFisico, sill: ([f64; 4], f64)) -> bool {
    let ([x0, x1, z0, z1], max_y) = sill;
    let (cx, cz) = ((x0 + x1) / 2.0, (z0 + z1) / 2.0);
    let idx = m.colisiones();
    let near = idx.cerca(cx, cz, 2.0, 2.0);
    near.iter().any(|&id| {
        let c = idx.colisionador(id);
        if c.tag != "door"
            || !c.enabled
            || !matches!(c.forma, Forma::Caja { .. })
            || c.max_y() <= max_y + 0.2
            || c.min_y() >= max_y + 0.2
        {
            return false;
        }
        let [a0, a1, b0, b1] = c.xz();
        a1 > x0 - 0.3 && a0 < x1 + 0.3 && b1 > z0 - 0.3 && b0 < z1 + 0.3
    })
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
    vehiculos: Option<&[EstadoVehiculo]>,
) -> Option<Salto> {
    let carro = vehiculos.and_then(|l| carro_saltable(m, x, y, z, yaw, l));
    let fijo = obstaculo_fijo(m, x, y, z, yaw);
    match (carro, fijo) {
        (Some(c), Some(f)) if c.dist < f.dist => Some(c),
        (Some(c), None) => Some(c),
        (_, f) => f,
    }
}

/// Velocidad máxima (m/s) de un carro que se salta y alto máximo de su carrocería sobre los pies (`HOOD_MAX_SPEED` y
/// `HOOD_MAX` de `vault.js`).
const HOOD_MAX_SPEED: f64 = 1.5;
const HOOD_MAX: f64 = 1.3;

/// `toVehicleLocal(veh, wx, wz, out)`: (x, z) del mundo en los ejes del carro, solo con el rumbo.
fn a_local_carro(v: &EstadoVehiculo, wx: f64, wz: f64) -> (f64, f64) {
    let dx = wx - v.x;
    let dz = wz - v.z;
    let h = o_cero(v.heading);
    let (ch, sh) = (js::cos(h), js::sin(h));
    (dx * ch - dz * sh, dx * sh + dz * ch)
}

/// `hullTopAt(hull, lx, lz, pad)`: techo de la carrocería en el punto local con margen `pad`, o −1 si no hay.
fn techo_carroceria(hull: &[Caja], lx: f64, lz: f64, pad: f64) -> f64 {
    let mut top = -1.0;
    for b in hull {
        if lx < b.x[0] - pad || lx > b.x[1] + pad || lz < b.z[0] - pad || lz > b.z[1] + pad {
            continue;
        }
        if b.y[1] > top {
            top = b.y[1];
        }
    }
    top
}

/// `findVaultableVehicle(map, x, y, z, yaw, vehicles)`: carro (o moto) justo delante, que se pasa de lado por encima
/// del capó o del maletero. Sigue la línea de la vista a través de la carrocería; aterriza pasado el otro costado.
fn carro_saltable(
    m: &mut dyn MapaFisico,
    x: f64,
    y: f64,
    z: f64,
    yaw: f64,
    vehiculos: &[EstadoVehiculo],
) -> Option<Salto> {
    let fx = js::sin(yaw);
    let fz = js::cos(yaw);
    let mut best: Option<Salto> = None;
    for v in vehiculos {
        // `veh.destroyedAt || veh.burnt`
        if v.destroyed_at.is_some_and(|d| d != 0.0 && !d.is_nan()) || v.burnt == Some(true) {
            continue;
        }
        let Some(t) = tipo_vehiculo(&v.tipo) else {
            continue;
        };
        if t.flight.is_some() || t.hull.is_empty() {
            continue;
        }
        if js::hypot(&[o_cero(v.vx), o_cero(v.vz)]) > HOOD_MAX_SPEED {
            continue;
        }
        if js::hypot(&[v.x - x, v.z - z]) > t.length * 0.5 + 2.0 {
            continue;
        }
        let base_y = if v.y.is_finite() { v.y } else { y };
        if js::abs(base_y - y) > 0.6 {
            continue;
        }
        // Recorrido por la línea de la vista: entrada (a menos de 1,25 m) y salida de la carrocería
        let (mut enter, mut exit, mut top_y) = (-1.0, -1.0, f64::NEG_INFINITY);
        let mut d = 0.2;
        while d <= 4.6 {
            let (lx, lz) = a_local_carro(v, x + fx * d, z + fz * d);
            let top = techo_carroceria(t.hull, lx, lz, PLAYER_RADIUS * 0.85);
            if top >= 0.0 {
                if enter < 0.0 {
                    enter = d;
                }
                top_y = js::max(top_y, base_y + top);
            } else if enter >= 0.0 {
                exit = d;
                break;
            }
            d += 0.1;
        }
        if enter < 0.0 || exit < 0.0 || enter > 1.25 {
            continue;
        }
        let obs_h = top_y - y;
        if obs_h < 0.42 || obs_h > HOOD_MAX || exit - enter > 2.9 {
            continue;
        }
        if best.as_ref().is_some_and(|b| enter >= b.dist) {
            continue;
        }
        // Aterrizaje: pasado el costado, de pie y sin nada sobre el capó en el camino
        for extra in [0.15, 0.45, 0.8] {
            let land_d = exit + extra;
            let lx = x + fx * land_d;
            let lz = z + fz * land_d;
            let half = medio_ancho(m);
            if js::abs(lx) > half - 2.5 || js::abs(lz) > half - 2.5 {
                continue;
            }
            let (ox, oz) = deslizar(
                m,
                lx,
                top_y + 0.08,
                lz,
                PLAYER_RADIUS * 0.88,
                PLAYER_CROUCH_HEIGHT,
            );
            if js::hypot(&[ox - lx, oz - lz]) > 0.06 {
                continue;
            }
            let (floor_y, water) = piso_aterrizaje(m, lx, lz, top_y);
            if water || js::abs(floor_y - y) > 0.8 || !de_pie_libre(m, lx, floor_y, lz) {
                continue;
            }
            best = Some(Salto {
                end_x: lx,
                end_y: floor_y,
                end_z: lz,
                apex_y: js::max(y, floor_y) + js::max(0.6, top_y - js::max(y, floor_y) + 0.12),
                obstacle_tag: "vehicle",
                obstacle_top_y: top_y,
                kind: vault_kind::HOOD,
                duration: vault_duration::HOOD,
                dist: enter,
                break_window_id: None,
                vehicle_id: v.id.clone(),
            });
            break;
        }
    }
    best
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
    let caja_alfeizar = (b.xz(), b.max_y());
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
    // Contraventanas cerradas delante del vidrio: no se cruza
    if break_window_id.is_some() && contraventanas_cerradas(m, caja_alfeizar) {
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
                    vehicle_id: None,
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
