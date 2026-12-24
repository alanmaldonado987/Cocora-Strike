//! Colisión del personaje con el mapa: agua y nado, física simple de personaje (`shared/physics/collision.js`), la
//! cápsula, el apoyo bajo los pies, la fricción y la aceleración (`shared/physics/playerController.js`) y la velocidad
//! de descenso (`shared/config.js`).

use crate::config_datos::{
    movement_config, parachute_config, player_state, swim_config, PLAYER_HEIGHT, PLAYER_RADIUS,
    WATER_LEVEL, WORLD_HALF,
};
use crate::estado::EstadoJugador;
use crate::mapa::MapaFisico;
use cocora_map::deslizar::deslizar_horizontal;
use cocora_map::espacial::Forma;
use cocora_math::js;

/// `x || 0` de JS: 0, −0 y NaN dan +0.
pub(crate) fn o_cero(x: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        0.0
    } else {
        x
    }
}

/// `isMaleconMapId(id)` (`shared/maps.js`).
pub fn es_malecon(id: &str) -> bool {
    matches!(
        id,
        "malecon_rio" | "malecon_sur" | "malecon_central" | "malecon_norte" | "malecon"
    )
}

/// `map.waterLevel ?? WATER_LEVEL`
pub fn nivel_agua(m: &dyn MapaFisico) -> f64 {
    m.nivel_agua().unwrap_or(WATER_LEVEL)
}

/// `map.worldHalf ?? WORLD_HALF`
pub(crate) fn medio_ancho(m: &dyn MapaFisico) -> f64 {
    m.medio_ancho().unwrap_or(WORLD_HALF)
}

/// `resolveSlidingHorizontal(map, x, y, z, radius, height)`
pub fn deslizar(
    m: &mut dyn MapaFisico,
    x: f64,
    y: f64,
    z: f64,
    radius: f64,
    height: f64,
) -> (f64, f64) {
    let half = medio_ancho(m);
    deslizar_horizontal(m.colisiones(), half, x, y, z, radius, height)
}

/// `getWaterDepthAt(map, x, z)`
pub fn profundidad_agua(m: &mut dyn MapaFisico, x: f64, z: f64) -> f64 {
    let water_y = nivel_agua(m);
    if !m.en_agua(x, water_y, z) {
        return 0.0;
    }
    let bed = m.piso_bajo(x, water_y, z);
    js::max(0.0, water_y - bed)
}

/// `isSwimmingAt(map, x, y, z)`
pub fn nadando_en(m: &mut dyn MapaFisico, x: f64, y: f64, z: f64) -> bool {
    let water_y = nivel_agua(m);
    let trigger_y = if es_malecon(m.map_id()) {
        water_y + 0.15
    } else {
        water_y - 0.35
    };
    y <= trigger_y && profundidad_agua(m, x, z) > swim_config::SWIM_DEPTH
}

/// `getSwimFloatY(map, x, z)`
pub fn altura_flote(m: &mut dyn MapaFisico, x: f64, z: f64) -> f64 {
    let water_y = nivel_agua(m);
    let bed = m.piso_bajo(x, water_y, z);
    js::max(bed, water_y - swim_config::FLOAT_DEPTH)
}

/// `stepCharacterPhysics(map, entity, moveX, moveZ, dt, gravity, radius, height)`: gravedad, colisión deslizante y
/// apoyo en el suelo. Mueve `x`, `y`, `z`, `vy` y `onGround` del estado.
#[allow(clippy::too_many_arguments)]
pub fn paso_fisico_personaje(
    m: &mut dyn MapaFisico,
    e: &mut EstadoJugador,
    move_x: f64,
    move_z: f64,
    dt: f64,
    gravity: f64,
    radius: f64,
    height: f64,
) {
    let desired_x = e.x + move_x * dt;
    let desired_z = e.z + move_z * dt;

    let cur_ground = m.suelo(e.x, e.z, Some(e.y));
    let next_ground = m.suelo(desired_x, desired_z, Some(e.y));
    let mut target_x = desired_x;
    let mut target_z = desired_z;

    let step_dist = js::hypot(&[desired_x - e.x, desired_z - e.z]);
    if e.on_ground && step_dist > 0.001 && (next_ground - cur_ground) / step_dist > 1.75 {
        let gx_only = m.suelo(desired_x, e.z, Some(e.y));
        let gz_only = m.suelo(e.x, desired_z, Some(e.y));
        let o1 = |v: f64| if v == 0.0 || v.is_nan() { 1.0 } else { v };
        if gx_only - cur_ground < gz_only - cur_ground
            && (gx_only - cur_ground) / o1(js::abs(desired_x - e.x)) <= 1.75
        {
            target_z = e.z;
        } else if (gz_only - cur_ground) / o1(js::abs(desired_z - e.z)) <= 1.75 {
            target_x = e.x;
        } else {
            target_x = e.x;
            target_z = e.z;
        }
    }

    let (sx, sz) = deslizar(m, target_x, e.y, target_z, radius, height);
    e.x = sx;
    e.z = sz;

    let min_terrain_y = m.terreno(e.x, e.z);
    if gravity == 0.0 {
        let min_surface = m.suelo(e.x, e.z, Some(e.y));
        if e.y < min_surface {
            e.y = min_surface;
        }
        return;
    }

    let support_y = m.piso_bajo(e.x, e.y, e.z);
    e.vy = o_cero(e.vy) - gravity * dt;
    let mut next_y = e.y + e.vy * dt;

    if e.vy > 0.0 {
        let idx = m.colisiones();
        let near = idx.cerca(e.x, e.z, radius, radius);
        let head_top = next_y + height;
        for id in near {
            let c = idx.colisionador(id);
            if !c.enabled {
                continue;
            }
            if let Forma::Caja {
                min_x,
                max_x,
                min_y,
                min_z,
                max_z,
                ..
            } = c.forma
            {
                if e.x >= min_x
                    && e.x <= max_x
                    && e.z >= min_z
                    && e.z <= max_z
                    && e.y + height <= min_y + 0.2
                    && head_top >= min_y
                {
                    e.vy = 0.0;
                    next_y = min_y - height - 0.02;
                    break;
                }
            }
        }
    }

    if e.vy <= 0.0 && next_y <= support_y + 0.09 {
        e.y = support_y;
        e.vy = 0.0;
        e.on_ground = true;
    } else if e.on_ground && e.vy <= 0.0 && js::abs(e.y - support_y) <= 0.62 {
        // Seguir suavemente rampas de puentes y escaleras interiores cuesta arriba y cuesta abajo
        e.y = support_y;
        e.vy = 0.0;
        e.on_ground = true;
    } else {
        e.y = js::max(min_terrain_y, next_y);
        if e.y <= min_terrain_y + 0.001 && e.vy < 0.0 {
            e.vy = 0.0;
            e.on_ground = true;
        } else {
            e.on_ground = false;
        }
    }
}

/// `hasCapsuleClearance(map, x, footY, z, radius, height)`: ¿cabe la cápsula del jugador?
pub fn cabe_capsula(
    m: &mut dyn MapaFisico,
    x: f64,
    foot_y: f64,
    z: f64,
    radius: f64,
    height: f64,
) -> bool {
    let y_bottom = foot_y + 0.05;
    let y_top = foot_y + height - 0.01;
    let r_check = radius * 0.92;
    let idx = m.colisiones();
    let r = r_check + 0.5;
    for id in idx.cerca(x, z, r, r) {
        let c = idx.colisionador(id);
        if !c.enabled {
            continue;
        }
        if y_top <= c.min_y() || y_bottom >= c.max_y() {
            continue;
        }
        match c.forma {
            Forma::Cilindro {
                x: cx, z: cz, r, ..
            } => {
                let dx = x - cx;
                let dz = z - cz;
                let min_d = r_check + r;
                if dx * dx + dz * dz < min_d * min_d {
                    return false;
                }
            }
            Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                ..
            } => {
                let cx = js::max(min_x, js::min(max_x, x));
                let cz = js::max(min_z, js::min(max_z, z));
                let dx = x - cx;
                let dz = z - cz;
                if dx * dx + dz * dz < r_check * r_check {
                    return false;
                }
            }
        }
    }
    true
}

/// `querySupportSurfaceY(map, wx, wy, wz, radius, maxReachAboveFeet)`: la superficie de apoyo más alta bajo los pies.
pub fn superficie_apoyo(
    m: &mut dyn MapaFisico,
    wx: f64,
    wy: f64,
    wz: f64,
    radius: f64,
    max_reach_above_feet: f64,
) -> f64 {
    let mut best_y = m.piso_bajo(wx, wy + max_reach_above_feet, wz);
    let foot_r = radius;
    let idx = m.colisiones();
    let r = foot_r + 0.35;
    for id in idx.cerca(wx, wz, r, r) {
        let c = idx.colisionador(id);
        if !c.enabled {
            continue;
        }
        let max_y = c.max_y();
        if max_y > wy + max_reach_above_feet || max_y <= best_y {
            continue;
        }
        match c.forma {
            Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                ..
            } => {
                let cx = js::max(min_x, js::min(max_x, wx));
                let cz = js::max(min_z, js::min(max_z, wz));
                let dx = wx - cx;
                let dz = wz - cz;
                if dx * dx + dz * dz <= foot_r * foot_r {
                    best_y = max_y;
                }
            }
            Forma::Cilindro { x, z, r, .. } => {
                let dx = wx - x;
                let dz = wz - z;
                let r_sum = r + foot_r;
                if dx * dx + dz * dz <= r_sum * r_sum {
                    best_y = max_y;
                }
            }
        }
    }
    best_y
}

/// `swimClimbObstacleTop(map, x0, z0, x1, z1, minY, maxY)`: el techo de lo sólido (no pisable) que cruza el camino al
/// salir del agua; −∞ si está libre.
#[allow(clippy::too_many_arguments)]
pub fn cima_para_trepar_nadando(
    m: &mut dyn MapaFisico,
    x0: f64,
    z0: f64,
    x1: f64,
    z1: f64,
    min_y: f64,
    max_y: f64,
) -> f64 {
    let len = js::hypot(&[x1 - x0, z1 - z0]);
    let n = js::max(2.0, js::ceil(len / 0.2));
    let mut top = f64::NEG_INFINITY;
    let idx = m.colisiones();
    let r = len / 2.0 + PLAYER_RADIUS + 0.5;
    let near = idx.cerca((x0 + x1) / 2.0, (z0 + z1) / 2.0, r, r);
    let mut i = 1.0;
    while i <= n {
        let t = i / n;
        let px = x0 + (x1 - x0) * t;
        let pz = z0 + (z1 - z0) * t;
        for &id in &near {
            let c = idx.colisionador(id);
            if !c.enabled || c.walkable_top || c.max_y() <= min_y || c.min_y() >= max_y {
                continue;
            }
            let rr = PLAYER_RADIUS * 0.6;
            let hit = match c.forma {
                Forma::Cilindro { x, z, r, .. } => js::hypot(&[px - x, pz - z]) <= r + rr,
                Forma::Caja {
                    min_x,
                    max_x,
                    min_z,
                    max_z,
                    ..
                } => px >= min_x - rr && px <= max_x + rr && pz >= min_z - rr && pz <= max_z + rr,
            };
            if hit && c.max_y() > top {
                top = c.max_y();
            }
        }
        i += 1.0;
    }
    top
}

/// `applyGroundFriction(state, dt)`
pub fn friccion_suelo(e: &mut EstadoJugador, dt: f64) {
    let speed = js::hypot(&[o_cero(e.vx), o_cero(e.vz)]);
    if speed < 1e-5 {
        e.vx = 0.0;
        e.vz = 0.0;
        return;
    }
    let control = js::max(speed, movement_config::STOP_SPEED);
    let drop = control * movement_config::GROUND_FRICTION * dt;
    let new_speed = js::max(0.0, speed - drop);
    let scale = new_speed / speed;
    e.vx *= scale;
    e.vz *= scale;
}

/// `applyAirFriction(state, dt)`
pub fn friccion_aire(e: &mut EstadoJugador, dt: f64) {
    // (`cfg.airFriction <= 0` nunca se cumple con la configuración horneada)
    let factor = js::max(0.0, 1.0 - movement_config::AIR_FRICTION * dt);
    e.vx = o_cero(e.vx) * factor;
    e.vz = o_cero(e.vz) * factor;
}

/// `accelerateHorizontal(state, wishDirX, wishDirZ, wishSpeed, accel, dt)`
pub fn acelerar_horizontal(
    e: &mut EstadoJugador,
    wish_x: f64,
    wish_z: f64,
    wish_speed: f64,
    accel: f64,
    dt: f64,
) {
    if wish_speed <= 0.0 || (wish_x == 0.0 && wish_z == 0.0) {
        return;
    }
    let vx = o_cero(e.vx);
    let vz = o_cero(e.vz);
    let current_proj = vx * wish_x + vz * wish_z;
    let add_speed = wish_speed - current_proj;
    if add_speed <= 0.0 {
        return;
    }
    let accel_speed = js::min(add_speed, accel * dt);
    e.vx = vx + wish_x * accel_speed;
    e.vz = vz + wish_z * accel_speed;
}

/// `getJumpHeightFactor(jumpAltitude)` (`shared/config.js`)
pub fn factor_altura_salto(jump_altitude: f64) -> f64 {
    use parachute_config as c;
    let span = js::max(1.0, c::MAX_JUMP_HEIGHT_REF - c::MIN_JUMP_HEIGHT_REF);
    let raw = js::max(
        0.0,
        js::min(1.0, (jump_altitude - c::MIN_JUMP_HEIGHT_REF) / span),
    );
    if c::HEIGHT_SPEED_MODE == "slower_from_high" {
        1.0 - raw
    } else {
        raw
    }
}

/// Por qué se detuvo una sonda (`reason` de `senseObstacleAhead`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Estorbo {
    /// `'border'`: el límite del mapa.
    Limite,
    /// `'steep'`: un escalón más alto de lo que se sube andando.
    Escalon,
    /// `'drop'`
    Caida,
    /// `'solid'`
    Pared,
}

/// Lo que hay enfrente: hasta dónde está libre y qué estorba.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sonda {
    pub dist: f64,
    pub estorbo: Option<Estorbo>,
}

impl Sonda {
    pub fn bloqueada(&self) -> bool {
        self.estorbo.is_some()
    }
}

/// `senseObstacleAhead(map, x, y, z, angleRad, distance, PLAYER_RADIUS)`. `caida_segura` es
/// `FALL_DAMAGE_CONFIG.safeFallHeight`, que vive en `cocora-rules`.
pub fn sondear(
    m: &mut dyn MapaFisico,
    [x, y, z]: [f64; 3],
    angulo: f64,
    distancia: f64,
    caida_segura: f64,
) -> Sonda {
    let (sin, cos) = (js::sin(angulo), js::cos(angulo));
    let pasos = js::max(3.0, js::ceil(distancia / 0.7));
    let suelo_inicial = m.suelo(x, z, Some(y));
    let mut anterior = suelo_inicial;
    for s in 1..=pasos as u32 {
        let d = (f64::from(s) / pasos) * distancia;
        let topa = |estorbo| Sonda {
            dist: d,
            estorbo: Some(estorbo),
        };
        let (px, pz) = (x + sin * d, z + cos * d);
        let borde = medio_ancho(m) - 4.0;
        if js::abs(px) > borde || js::abs(pz) > borde {
            return topa(Estorbo::Limite);
        }
        let piso = m.piso_bajo(px, y + 1.0, pz);
        if piso - suelo_inicial > 1.85 {
            return topa(Estorbo::Escalon);
        }
        if anterior - piso > caida_segura {
            return topa(Estorbo::Caida);
        }
        anterior = piso;
        let (sx, sz) = deslizar(m, px, piso, pz, PLAYER_RADIUS, PLAYER_HEIGHT);
        if js::hypot(&[sx - px, sz - pz]) > 0.05 {
            return topa(Estorbo::Pared);
        }
    }
    Sonda {
        dist: distancia,
        estorbo: None,
    }
}

/// `computeTargetDescentSpeed(jumpAltitude, state, pitch)` (`shared/config.js`)
pub fn velocidad_descenso(jump_altitude: f64, state: &str, pitch: f64) -> f64 {
    use parachute_config as c;
    let factor = factor_altura_salto(jump_altitude);
    if state == player_state::PARACHUTING {
        let base_canopy =
            c::CANOPY_MIN_SPEED + (c::CANOPY_MAX_SPEED - c::CANOPY_MIN_SPEED) * factor;
        let pitch_mod = if pitch < -0.25 {
            js::min(1.4, (-pitch - 0.25) * 1.8)
        } else {
            0.0
        };
        return js::max(5.5, base_canopy + pitch_mod);
    }
    let base_freefall =
        c::FREEFALL_MIN_SPEED + (c::FREEFALL_MAX_SPEED - c::FREEFALL_MIN_SPEED) * factor;
    let mut pitch_adjust = 0.0;
    if pitch < -0.2 {
        pitch_adjust = js::min(
            c::FREEFALL_DIVE_BONUS,
            (-pitch - 0.2) * (c::FREEFALL_DIVE_BONUS / 0.85),
        );
    } else if pitch > -0.05 {
        pitch_adjust = -c::FREEFALL_GLIDE_REDUCTION * js::min(1.0, (pitch + 0.05) / 0.5);
    }
    js::max(13.5, base_freefall + pitch_adjust)
}
