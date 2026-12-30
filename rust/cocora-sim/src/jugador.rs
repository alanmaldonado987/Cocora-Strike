//! Un paso del jugador: `stepPlayer`, `stepPlayerCore` e `integrateGroundAirMotor` de
//! `shared/physics/playerController.js`, en su orden. Suelo, aire, salto, agacharse, cuerpo a tierra, plancha,
//! deslizarse, nadar (y salir trepando), saltar obstáculos y carros, cobertura, caída libre y paracaídas, abatido, arma
//! emplazada, curación y escudo; en un vehículo (conductor y pasajeros) y en la Luna del Río.

use crate::carroceria::posicion_asiento;
use crate::cobertura::{leer_cobertura, paso_cobertura};
use crate::colision::{
    acelerar_horizontal, altura_flote, cabe_capsula, cima_para_trepar_nadando, friccion_aire,
    friccion_suelo, nadando_en, nivel_agua, o_cero, paso_fisico_personaje, profundidad_agua,
    superficie_apoyo, velocidad_descenso,
};
use crate::config_datos::{
    deploy_config, heal_config, move_mode, movement_config as mc, parachute_config as pc,
    player_input_buttons as bt, player_state as ps, slide_config, slide_feel_config as sf,
    swim_config, vault_kind, ARMAS, DOWNED_CRAWL_SPEED, ONE_HAND_WEAPON_IDS, PLAYER_CROUCH_HEIGHT,
    PLAYER_HEIGHT, PLAYER_PRONE_HEIGHT, PLAYER_RADIUS, PLAYER_SLIDE_HEIGHT, SEATED_FEET_BELOW_SEAT,
    SHIELD_FRONT_SPEED,
};
use crate::estado::{Entrada, EstadoJugador, Eventos, Opciones};
use crate::mapa::MapaFisico;
use crate::rueda::paso_pasajero_rueda;
use crate::salto::obstaculo_saltable;
use crate::vehiculo::{paso_vehiculo, tipo_vehiculo, EstadoVehiculo, EventosVehiculo};
use cocora_map::deslizar::sube_como_escalon;
use cocora_map::espacial::Forma;
use cocora_map::huella::Valor;
use cocora_math::js;
use std::f64::consts::PI;

/// `SWIM_CLIMB_MAX`: alto máximo del borde sobre el agua al salir trepando.
const SWIM_CLIMB_MAX: f64 = 2.4;
/// `SWIM_CLIMB_REACH`
const SWIM_CLIMB_REACH: [f64; 4] = [0.8, 1.3, 1.9, 2.5];
/// `SWIM_CLIMB_PUSH_SEC`
const SWIM_CLIMB_PUSH_SEC: f64 = 0.35;
/// `SWIM_CLIMB_OVER_MAX`
const SWIM_CLIMB_OVER_MAX: f64 = 1.35;

/// `x || d` de JS con un número: 0, −0 y NaN dan `d`.
fn o(x: f64, d: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        d
    } else {
        x
    }
}

/// `dampScalar(current, target, lambda, dt)`
fn amortiguar(current: f64, target: f64, lambda: f64, dt: f64) -> f64 {
    current + (target - current) * (1.0 - js::exp(-lambda * dt))
}

/// `WEAPONS[id]`: `deploy` y `moveSpeedMult` (`None` si el arma no existe).
fn arma(id: &str) -> Option<(bool, Option<f64>)> {
    ARMAS
        .iter()
        .find(|(a, _, _)| *a == id)
        .map(|&(_, d, m)| (d, m))
}

/// `shieldRaisedWith(equipped)` (`shared/shield.js`)
fn escudo_levantado(equipped: &str) -> bool {
    equipped == "fists" || equipped == "melee" || ONE_HAND_WEAPON_IDS.contains(&equipped)
}

/// `enterProne(state)`
fn tirarse(e: &mut EstadoJugador) {
    e.is_prone = true;
    e.is_crouching = false;
    e.prone_lock_timer = mc::PRONE_TRANSITION_SEC;
}

/// `leaveProne(map, state)`: de pie si cabe, si no agachado; si tampoco cabe, sigue tendido.
fn levantarse(m: &mut dyn MapaFisico, e: &mut EstadoJugador) {
    if cabe_capsula(m, e.x, e.y, e.z, PLAYER_RADIUS, PLAYER_HEIGHT) {
        e.is_prone = false;
        e.is_crouching = false;
    } else if cabe_capsula(m, e.x, e.y, e.z, PLAYER_RADIUS, PLAYER_CROUCH_HEIGHT) {
        e.is_prone = false;
        e.is_crouching = true;
    } else {
        return;
    }
    e.prone_lock_timer = mc::PRONE_TRANSITION_SEC;
}

/// Terminar el deslizamiento (lo que repiten varias ramas de `stepPlayerCore`).
fn cortar_desliz(e: &mut EstadoJugador, ev: &mut Eventos) {
    if e.is_sliding {
        e.is_sliding = false;
        e.slide_timer = 0.0;
        ev.slide_ended = true;
    }
}

/// `clipVelocityAgainstCollision(state, desiredX, desiredZ)`
fn recortar_velocidad(e: &mut EstadoJugador, desired_x: f64, desired_z: f64) {
    let push_x = e.x - desired_x;
    let push_z = e.z - desired_z;
    let push_len = js::hypot(&[push_x, push_z]);
    if push_len <= 1e-5 {
        return;
    }
    let nx = push_x / push_len;
    let nz = push_z / push_len;
    let into_wall = e.vx * nx + e.vz * nz;
    if into_wall < 0.0 {
        e.vx -= into_wall * nx;
        e.vz -= into_wall * nz;
    }
}

/// `integrateGroundAirMotor(map, state, dt, radius, height, wasOnGround, jumpedThisTick, ev)`: aceleración ya
/// aplicada, gravedad, escalones (hasta `maxStepHeight`), adhesión en bajadas y colisión.
#[allow(clippy::too_many_arguments)]
fn integrar_motor(
    m: &mut dyn MapaFisico,
    e: &mut EstadoJugador,
    dt: f64,
    radius: f64,
    height: f64,
    was_on_ground: bool,
    jumped_this_tick: bool,
    ev: &mut Eventos,
) {
    let start_x = e.x;
    let start_y = e.y;
    let start_z = e.z;
    let desired_x = start_x + e.vx * dt;
    let desired_z = start_z + e.vz * dt;

    let cur_ground = m.suelo(start_x, start_z, Some(start_y));
    let next_ground = m.suelo(desired_x, desired_z, Some(start_y + mc::MAX_STEP_HEIGHT));
    let mut target_x = desired_x;
    let mut target_z = desired_z;

    let step_dist = js::hypot(&[desired_x - start_x, desired_z - start_z]);
    let terrain_rise = next_ground - cur_ground;
    if e.on_ground
        && step_dist > 0.001
        && terrain_rise > mc::MAX_STEP_HEIGHT
        && terrain_rise / step_dist > mc::MAX_WALKABLE_SLOPE
    {
        let gx_only = m.suelo(desired_x, start_z, Some(start_y));
        let gz_only = m.suelo(start_x, desired_z, Some(start_y));
        let rx = gx_only - cur_ground;
        let rz = gz_only - cur_ground;
        if rx < rz
            && (rx <= mc::MAX_STEP_HEIGHT
                || rx / o(js::abs(desired_x - start_x), 1.0) <= mc::MAX_WALKABLE_SLOPE)
        {
            target_z = start_z;
        } else if rz <= mc::MAX_STEP_HEIGHT
            || rz / o(js::abs(desired_z - start_z), 1.0) <= mc::MAX_WALKABLE_SLOPE
        {
            target_x = start_x;
        } else {
            target_x = start_x;
            target_z = start_z;
        }
    }

    let (low_x, low_z) = crate::colision::deslizar(m, target_x, start_y, target_z, radius, height);
    let mut final_x = low_x;
    let mut final_z = low_z;
    let mut stepped_up = false;

    let horiz_speed = js::hypot(&[e.vx, e.vz]);
    let can_attempt_step = (was_on_ground || e.on_ground || e.vy <= 0.0)
        && !jumped_this_tick
        && horiz_speed >= mc::STEP_MIN_HORIZ_SPEED;

    // Caso A: un obstáculo bloqueó el avance horizontal en startY -> probar elevar hasta maxStepHeight
    let low_blocked_dist = js::hypot(&[low_x - target_x, low_z - target_z]);
    if can_attempt_step && low_blocked_dist > 0.004 {
        let test_high_y = start_y + mc::MAX_STEP_HEIGHT;
        let (high_x, high_z) =
            crate::colision::deslizar(m, target_x, test_high_y, target_z, radius, height);
        let high_blocked_dist = js::hypot(&[high_x - target_x, high_z - target_z]);

        if high_blocked_dist + 0.008 < low_blocked_dist {
            let move_dir_len = o(js::hypot(&[target_x - start_x, target_z - start_z]), 1.0);
            let dir_x = (target_x - start_x) / move_dir_len;
            let dir_z = (target_z - start_z) / move_dir_len;
            let probe_x = high_x + dir_x * 0.12;
            let probe_z = high_z + dir_z * 0.12;
            let a = superficie_apoyo(
                m,
                high_x,
                start_y,
                high_z,
                radius + 0.02,
                mc::MAX_STEP_HEIGHT + 0.02,
            );
            let b = superficie_apoyo(
                m,
                probe_x,
                start_y,
                probe_z,
                radius,
                mc::MAX_STEP_HEIGHT + 0.02,
            );
            let cand_surface_y = js::max(a, b);
            let step_delta = cand_surface_y - start_y;
            if step_delta > 0.01
                && step_delta <= mc::MAX_STEP_HEIGHT + 1e-4
                && cabe_capsula(m, high_x, cand_surface_y, high_z, radius, height)
                && cabe_capsula(m, probe_x, cand_surface_y, probe_z, radius, height)
            {
                final_x = high_x;
                final_z = high_z;
                e.x = final_x;
                e.z = final_z;
                e.y = cand_surface_y;
                e.vy = 0.0;
                e.on_ground = true;
                ev.step_up_delta_y = step_delta;
                stepped_up = true;
            }
        }
    }

    // Caso B: escalón bajo que no bloqueó yBottom pero eleva el piso bajo los pies
    if !stepped_up && can_attempt_step {
        let low_step_surface_y = superficie_apoyo(
            m,
            final_x,
            start_y,
            final_z,
            radius,
            mc::MAX_STEP_HEIGHT + 0.01,
        );
        let low_delta = low_step_surface_y - start_y;
        if low_delta > 0.015 && low_delta <= mc::MAX_STEP_HEIGHT + 1e-4 {
            if cabe_capsula(m, final_x, low_step_surface_y, final_z, radius, height) {
                e.x = final_x;
                e.z = final_z;
                e.y = low_step_surface_y;
                e.vy = 0.0;
                e.on_ground = true;
                ev.step_up_delta_y = low_delta;
                stepped_up = true;
            } else {
                // Sin espacio libre de techo sobre el escalón: impedir penetrar bajo el techo bajo
                final_x = start_x;
                final_z = start_z;
            }
        }
    }

    if !stepped_up {
        e.x = final_x;
        e.z = final_z;

        let min_terrain_y = m.terreno(e.x, e.z);
        let support_y = superficie_apoyo(m, e.x, e.y, e.z, radius, 0.10);
        e.vy = o_cero(e.vy) - mc::GRAVITY * dt;
        let mut next_y = e.y + e.vy * dt;

        // Colisión vertical de cabeza contra techos al subir saltando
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
                    let r = radius * 0.6;
                    if e.x >= min_x - r
                        && e.x <= max_x + r
                        && e.z >= min_z - r
                        && e.z <= max_z + r
                        && e.y + height <= min_y + 0.22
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
        } else if was_on_ground
            && !jumped_this_tick
            && e.vy <= 0.0
            && e.y - support_y <= mc::GROUND_SNAP_DIST
            && e.y >= support_y - 0.08
        {
            // snapToGround: adhesión continua al bajar escaleras, puentes y pendientes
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

    recortar_velocidad(e, desired_x, desired_z);
}

/// La rama `VEHICLE` de `stepPlayerCore`: el conductor (asiento 0) mueve el vehículo (`stepVehicle`) y cada ocupante
/// queda en su asiento, sin saltar, agacharse ni deslizarse. Un tipo de vehículo desconocido detiene la simulación: en
/// JS, `seatWorldPos` lanza un `TypeError`.
fn en_vehiculo(
    e: &mut EstadoJugador,
    entrada: &Entrada,
    dt: f64,
    m: &mut dyn MapaFisico,
    v: &mut EstadoVehiculo,
    ev: &mut EventosVehiculo,
) {
    if e.seat == 0.0 {
        paso_vehiculo(v, Some(entrada), dt, m, ev);
    }
    let t = tipo_vehiculo(&v.tipo)
        .unwrap_or_else(|| panic!("tipo de vehículo desconocido: {}", v.tipo));
    let (x, y, z) = posicion_asiento(v, t, e.seat);
    e.x = x;
    e.y = y - SEATED_FEET_BELOW_SEAT;
    e.z = z;
    e.vx = v.vx;
    e.vy = v.vy;
    e.vz = v.vz;
    e.on_ground = true;
    e.is_crouching = false;
    e.is_prone = false;
    e.is_sliding = false;
    e.is_swimming = false;
    e.is_vaulting = false;
    e.move_mode = move_mode::VEHICLE;
}

/// La rama de la Luna del Río de `stepPlayerCore` (`shared/map/ferrisRide.js`): el paso solo mueve al pasajero dentro
/// de su cabina (`stepFerrisRider`); quien la monta lo pone en el mundo después.
fn en_rueda(
    e: &mut EstadoJugador,
    entrada: &Entrada,
    dt: f64,
    m: &mut dyn MapaFisico,
    jump_just_pressed: bool,
    crouch_held: bool,
) {
    let Some(mut ride) = e.riding_attraction.take() else {
        return;
    };
    e.vy = 0.0;
    e.on_ground = true;
    e.air_peak_y = e.y;
    e.is_sliding = false;
    e.is_prone = false;
    e.is_vaulting = false;
    e.is_swimming = false;
    let dentro = ride.phase == "in";
    let speed = if dentro {
        // `input?.moveX || 0`
        let mx = o_cero(entrada.move_x.unwrap_or(0.0));
        let mz = o_cero(entrada.move_z.unwrap_or(0.0));
        let len = js::hypot(&[mx, mz]);
        let k = if len > 1.0 { 1.0 / len } else { 1.0 };
        let rot_y = o_cero(m.giro_corredor_rueda().unwrap_or(0.0));
        let (vx, vz, speed) =
            paso_pasajero_rueda(&mut ride, mx * k, mz * k, jump_just_pressed, dt, rot_y);
        e.vx = vx;
        e.vz = vz;
        speed
    } else {
        // Subiendo o bajando: la velocidad la pone el recorrido
        js::hypot(&[e.vx, e.vz])
    };
    // Sentado cuenta como agachado para la altura de los ojos y del cuerpo
    e.is_crouching = dentro && (ride.seated || crouch_held);
    let walking = speed > 0.3;
    if walking {
        e.walk_phase += dt * 6.0 * js::max(0.6, js::min(1.3, speed / 1.3));
    }
    e.move_mode = if dentro && ride.seated {
        move_mode::SEATED
    } else if e.is_crouching {
        if walking {
            move_mode::CROUCH_WALK
        } else {
            move_mode::CROUCH_IDLE
        }
    } else if walking {
        move_mode::WALK
    } else {
        move_mode::IDLE
    };
    e.riding_attraction = Some(ride);
}

/// `stepPlayer(state, input, dt, map, { eventsOut, reloading, vehicle, vaultVehicles })`: un paso fijo de la simulación
/// del jugador. Los eventos del paso quedan en `ev` (reiniciado al empezar).
pub fn paso_jugador(
    e: &mut EstadoJugador,
    entrada: &Entrada,
    dt: f64,
    m: &mut dyn MapaFisico,
    op: &mut Opciones,
    ev: &mut Eventos,
) {
    // Cobertura (cover.js): los botones se leen antes del paso y se resuelve después; en la cabina de la rueda no hay
    // pared en que apoyarse
    let riding = e.riding_attraction.is_some();
    let cover_bits = if riding {
        0
    } else {
        leer_cobertura(
            e,
            js::to_uint32(entrada.buttons),
            entrada.move_x.unwrap_or(0.0),
            entrada.move_z.unwrap_or(0.0),
        )
    };
    paso_nucleo(e, entrada, dt, m, op, ev);
    if dt > 0.0 && !riding {
        paso_cobertura(e, cover_bits, m);
    }
}

/// `stepPlayerCore(state, input, dt, map, options)`
// (`!(… > 0)` a propósito: con NaN debe dar verdadero, como en JS)
#[allow(clippy::neg_cmp_op_on_partial_ord)]
fn paso_nucleo(
    e: &mut EstadoJugador,
    entrada: &Entrada,
    dt: f64,
    m: &mut dyn MapaFisico,
    op: &mut Opciones,
    ev: &mut Eventos,
) {
    ev.reiniciar();
    if !(dt > 0.0) {
        return;
    }

    let finito = |v: f64| if v.is_finite() { v } else { 0.0 };
    e.vx = finito(e.vx);
    e.vz = finito(e.vz);
    e.vy = finito(e.vy);
    e.walk_phase = finito(e.walk_phase);
    e.slide_cooldown_timer = js::max(0.0, o_cero(e.slide_cooldown_timer) - dt);

    if let Some(yaw) = entrada.yaw.filter(|v| v.is_finite()) {
        e.yaw = yaw;
    }
    if let Some(pitch) = entrada.pitch.filter(|v| v.is_finite()) {
        e.pitch = js::max(-1.45, js::min(1.45, pitch));
    }
    if let Some(eq) = &entrada.equipped {
        e.equipped = eq.clone();
    }

    let mut buttons = js::to_uint32(entrada.buttons);
    // Arma emplazada (mortero, tatuco): en el suelo y con ADS mantenido, se arrodilla y planta el arma
    let arma_eq = arma(&e.equipped);
    let deploying = buttons & bt::ADS != 0
        && arma_eq.is_some_and(|(d, _)| d)
        && e.state == ps::GROUND
        && e.on_ground
        && !e.is_swimming
        && !e.is_sliding
        && !e.is_vaulting;
    e.deploy_timer = if deploying {
        js::min(deploy_config::SETUP_SEC, o_cero(e.deploy_timer) + dt)
    } else {
        0.0
    };
    // Abatido (shared/downed.js): siempre cuerpo a tierra; solo puede arrastrarse
    if e.downed == Some(true) {
        buttons &= !(bt::JUMP | bt::SLIDE | bt::SPRINT | bt::CROUCH | bt::PRONE | bt::ADS);
        e.is_prone = true;
        e.is_crouching = false;
        e.is_sliding = false;
    }
    if deploying {
        buttons &= !(bt::JUMP | bt::SLIDE | bt::SPRINT | bt::CROUCH | bt::PARACHUTE | bt::PRONE);
        e.is_prone = false;
    }
    let jump_held = buttons & bt::JUMP != 0;
    let jump_just_pressed = jump_held && !e.prev_jump_held;
    let crouch_held = buttons & bt::CROUCH != 0;
    let crouch_just_pressed = crouch_held && !e.prev_crouch_held;
    let slide_held = buttons & bt::SLIDE != 0;
    let slide_just_pressed = slide_held && !e.prev_slide_held;
    let prone_held = buttons & bt::PRONE != 0;
    let prone_just_pressed = prone_held && !e.prev_prone_held;
    let sprint_held = buttons & bt::SPRINT != 0;
    let ads_held = buttons & bt::ADS != 0;
    // Paracaídas: solo cuenta el instante de pulsar
    let parachute_held = buttons & bt::PARACHUTE != 0;
    let parachute_pressed =
        (parachute_held && !e.prev_parachute_held.unwrap_or(false)) || jump_just_pressed;
    e.prev_parachute_held = Some(parachute_held);
    if let Some(cd) = e.parachute_toggle_cooldown.filter(|c| *c > 0.0) {
        e.parachute_toggle_cooldown = Some(js::max(0.0, cd - dt));
    }
    let can_toggle_chute = !e.parachute_toggle_cooldown.is_some_and(|c| c > 0.0);

    e.prev_jump_held = jump_held;
    e.prev_crouch_held = crouch_held;
    e.prev_slide_held = slide_held;
    e.prev_prone_held = prone_held;
    if e.prone_lock_timer > 0.0 {
        e.prone_lock_timer = js::max(0.0, e.prone_lock_timer - dt);
    }
    // Cuerpo a tierra solo en suelo firme
    if e.is_prone && (e.state != ps::GROUND || e.is_swimming) {
        e.is_prone = false;
    }

    if [ps::PLANE, ps::LOBBY, ps::DEAD, ps::SPECTATING].contains(&e.state) {
        return;
    }
    // En un vehículo: el conductor lo mueve con sus entradas; todos van en su asiento
    if e.state == ps::VEHICLE {
        if let Some(v) = op.vehiculo.as_deref_mut() {
            en_vehiculo(e, entrada, dt, m, v, &mut ev.vehicle);
        }
        return;
    }
    // En la Luna del Río: el paso solo mueve al pasajero dentro de su cabina
    if e.state == ps::GROUND && e.riding_attraction.is_some() {
        return en_rueda(e, entrada, dt, m, jump_just_pressed, crouch_held);
    }

    // Dirección de movimiento deseada en el plano horizontal
    let mut wish_x = match entrada.move_x {
        Some(v) if !deploying && v.is_finite() => v,
        _ => 0.0,
    };
    let mut wish_z = match entrada.move_z {
        Some(v) if !deploying && v.is_finite() => v,
        _ => 0.0,
    };
    let wish_len = js::hypot(&[wish_x, wish_z]);
    if wish_len > 1e-5 {
        wish_x /= wish_len;
        wish_z /= wish_len;
    } else {
        wish_x = 0.0;
        wish_z = 0.0;
    }

    // Cuerpo a tierra + correr hacia algún lado: se levanta para correr (si hay sitio)
    if e.is_prone
        && sprint_held
        && wish_len > 0.0
        && !ads_held
        && e.on_ground
        && e.prone_lock_timer <= 0.0
    {
        levantarse(m, e);
    }
    // Disparando no se esprinta: el arma sube y se sigue al trote (FIRE_HOLD lo marca el cliente tras cada disparo)
    let sprinting = sprint_held
        && !ads_held
        && !op.reloading
        && !e.is_sliding
        && !e.is_prone
        && buttons & bt::FIRE_HOLD == 0;
    if sprinting && e.is_crouching && cabe_capsula(m, e.x, e.y, e.z, PLAYER_RADIUS, PLAYER_HEIGHT) {
        e.is_crouching = false;
    }

    // ==================== 1. CAÍDA LIBRE Y PARACAÍDAS ====================
    if e.state == ps::SKYDIVING || e.state == ps::PARACHUTING {
        paso_aire(
            e,
            dt,
            m,
            ev,
            wish_x,
            wish_z,
            wish_len,
            parachute_pressed,
            can_toggle_chute,
        );
        return;
    }

    // ==================== 2. ESTADO EN TIERRA / AIRE CORTO / AGUA ====================
    let was_on_ground = e.on_ground;
    let pre_vy = e.vy;
    let prev_x = e.x;
    let prev_y = e.y;
    let prev_z = e.z;

    // Coyote time y jump buffering
    e.coyote_timer = if was_on_ground {
        // En el suelo se recupera el segundo salto
        e.air_jump_used = false;
        mc::COYOTE_TIME_SEC
    } else {
        js::max(0.0, o_cero(e.coyote_timer) - dt)
    };
    e.jump_buffer_timer = if jump_just_pressed {
        mc::JUMP_BUFFER_TIME_SEC
    } else {
        js::max(0.0, o_cero(e.jump_buffer_timer) - dt)
    };

    let swimming_now = !e.is_vaulting && nadando_en(m, e.x, e.y, e.z);
    if swimming_now {
        // En el agua también se recupera el segundo salto
        e.air_jump_used = false;
        let nado = Nado {
            wish_x,
            wish_z,
            wish_len,
            sprinting,
            crouch_held,
            jump_just_pressed,
            pre_vy,
            prev_x,
            prev_z,
        };
        paso_nado(e, dt, m, ev, &nado);
        return;
    } else if e.is_swimming {
        e.is_swimming = false;
        ev.exited_water = true;
    }

    // Activación de slide en carrera o alternancia de postura agachada
    if e.on_ground && !e.is_vaulting {
        let cur_horiz_speed = js::hypot(&[e.vx, e.vz]);
        let fwd_x = js::sin(e.yaw);
        let fwd_z = js::cos(e.yaw);
        let vel_dir_x = if cur_horiz_speed > 0.1 {
            e.vx / cur_horiz_speed
        } else {
            fwd_x
        };
        let vel_dir_z = if cur_horiz_speed > 0.1 {
            e.vz / cur_horiz_speed
        } else {
            fwd_z
        };
        let forward_align = vel_dir_x * fwd_x + vel_dir_z * fwd_z;
        let wants_slide = (slide_just_pressed || (crouch_just_pressed && sprint_held))
            && !e.is_sliding
            && !e.is_prone;
        let mut posture_handled = false;
        if prone_just_pressed
            && sprint_held
            && !e.is_prone
            && !e.is_sliding
            && cur_horiz_speed >= mc::DIVE_MIN_SPEED
            && forward_align > 0.3
        {
            posture_handled = true;
            // Plancha: lanzarse de frente en la dirección de la carrera
            e.is_diving = true;
            e.is_crouching = false;
            let k =
                js::max(cur_horiz_speed, mc::DIVE_FORWARD_SPEED) / js::max(0.001, cur_horiz_speed);
            e.vx *= k;
            e.vz *= k;
            e.vy = mc::DIVE_UP_VELOCITY;
            e.on_ground = false;
            e.coyote_timer = 0.0;
            e.jump_buffer_timer = 0.0;
            e.air_peak_y = e.y;
            if e.is_healing {
                ev.cancel_heal = true;
            }
            ev.dive_started = Some(true);
        } else if prone_just_pressed && !e.is_sliding && e.prone_lock_timer <= 0.0 {
            posture_handled = true;
            if e.is_prone {
                levantarse(m, e);
            } else {
                tirarse(e);
            }
        } else if e.is_prone && crouch_just_pressed && e.prone_lock_timer <= 0.0 {
            posture_handled = true;
            if cabe_capsula(m, e.x, e.y, e.z, PLAYER_RADIUS, PLAYER_CROUCH_HEIGHT) {
                e.is_prone = false;
                e.is_crouching = true;
                e.prone_lock_timer = mc::PRONE_TRANSITION_SEC;
            }
        }

        if posture_handled || e.is_prone {
            // sin slide ni cambio de agachado en este paso
        } else if wants_slide
            && e.slide_cooldown_timer <= 0.0
            && cur_horiz_speed >= sf::MIN_ENTRY_SPEED
            && forward_align > 0.25
        {
            e.is_crouching = false;
            e.is_sliding = true;
            e.slide_timer = slide_config::DURATION_SEC;
            e.slide_cooldown_timer = slide_config::COOLDOWN_SEC;
            e.slide_speed = js::min(
                sf::MAX_DOWNHILL_SPEED,
                js::min(
                    slide_config::INITIAL_SPEED,
                    cur_horiz_speed + sf::IMPULSE_BONUS,
                ),
            );
            e.slide_dir_x = vel_dir_x;
            e.slide_dir_z = vel_dir_z;
            e.vx = vel_dir_x * e.slide_speed;
            e.vz = vel_dir_z * e.slide_speed;
            if e.is_healing {
                ev.cancel_heal = true;
            }
            ev.slide_started = true;
        } else if crouch_just_pressed && !e.is_sliding {
            if e.is_crouching {
                if cabe_capsula(m, e.x, e.y, e.z, PLAYER_RADIUS, PLAYER_HEIGHT) {
                    e.is_crouching = false;
                }
            } else {
                e.is_crouching = true;
            }
        }
    }

    // Cuerpo a tierra: Espacio no salta, levanta al jugador
    if e.is_prone && e.jump_buffer_timer > 0.0 {
        if e.prone_lock_timer <= 0.0 {
            levantarse(m, e);
        }
        e.jump_buffer_timer = 0.0;
    }

    // Activación de salto (suelo + coyote time + jump buffer) / saltar obstáculos / paracaídas en altura
    let can_coyote_or_ground_jump = e.on_ground || e.coyote_timer > 0.0;
    if !e.is_vaulting && e.jump_buffer_timer > 0.0 && can_coyote_or_ground_jump {
        let fwd_x = js::sin(e.yaw);
        let fwd_z = js::cos(e.yaw);
        let pressing_forward = wish_x * fwd_x + wish_z * fwd_z > 0.45;
        let vault_target = if e.on_ground && pressing_forward {
            obstaculo_saltable(m, e.x, e.y, e.z, e.yaw, op.vehiculos_saltables)
        } else {
            None
        };

        cortar_desliz(e, ev);
        e.is_crouching = false;
        if e.is_healing {
            ev.cancel_heal = true;
        }
        if let Some(v) = vault_target {
            e.is_vaulting = true;
            e.vault_timer = 0.0;
            e.vault_duration = o(v.duration, 0.42);
            e.vault_mode = match v.kind {
                vault_kind::CLIMB => move_mode::VAULT_CLIMB,
                vault_kind::HOOD => move_mode::VAULT_HOOD,
                vault_kind::WINDOW => move_mode::VAULT_WINDOW,
                _ => move_mode::VAULT,
            };
            e.vault_start_x = e.x;
            e.vault_start_y = e.y;
            e.vault_start_z = e.z;
            e.vault_end_x = v.end_x;
            e.vault_end_y = v.end_y;
            e.vault_end_z = v.end_z;
            e.vault_apex_y = v.apex_y;
            e.vy = 0.0;
            e.on_ground = false;
            e.coyote_timer = 0.0;
            e.jump_buffer_timer = 0.0;
            e.move_mode = e.vault_mode;
            ev.vault_started = true;
            ev.vault_break_window_id = match v.break_window_id {
                Some(w) if !w.is_empty() => Valor::Texto(w),
                _ => Valor::Nulo,
            };
        } else {
            // Conserva el impulso horizontal y consume coyote + buffer
            e.vy = mc::JUMP_VELOCITY;
            e.on_ground = false;
            e.coyote_timer = 0.0;
            e.jump_buffer_timer = 0.0;
            e.air_peak_y = e.y;
            ev.jumped = true;
        }
    } else if !e.is_vaulting && !e.on_ground && e.coyote_timer <= 0.0 && !e.is_swimming {
        // En el aire tras saltar o caer de un sitio alto: a mano con Espacio / F, o solo si la caída es grande
        let drop_so_far = e.air_peak_y - (e.y - e.current_ground_clearance);
        let manual_open = (jump_just_pressed || parachute_pressed)
            && e.current_ground_clearance >= pc::GROUND_MANUAL_MIN_CLEARANCE
            && drop_so_far >= pc::GROUND_MANUAL_MIN_DROP;
        let auto_open = e.vy < -pc::GROUND_AUTO_OPEN_MIN_FALL_SPEED
            && e.current_ground_clearance >= pc::GROUND_AUTO_OPEN_CLEARANCE;
        if manual_open || auto_open {
            e.parachute_toggle_cooldown = Some(pc::TOGGLE_COOLDOWN_SEC);
            let floor_y = e.y - e.current_ground_clearance;
            e.jump_start_altitude = js::max(pc::MIN_JUMP_HEIGHT_REF, e.air_peak_y - floor_y);
            e.current_descent_speed = js::max(4.0, -e.vy);
            e.state = ps::PARACHUTING;
            e.jump_buffer_timer = 0.0;
            e.air_peak_y = e.y;
            ev.parachute_opened = true;
            return;
        }
        // Segundo salto: Espacio otra vez en el aire da un impulso más fuerte que el salto normal, una vez por vuelo.
        // No en plancha ni a ras del suelo cayendo (ahí el pulso es el salto encadenado: lo guarda jump_buffer_timer)
        let near_landing = e.vy < 0.0 && e.current_ground_clearance < mc::AIR_JUMP_MIN_CLEARANCE;
        if jump_just_pressed && !e.air_jump_used && !e.is_diving && !e.is_prone && !near_landing {
            e.air_jump_used = true;
            e.vy = mc::AIR_JUMP_VELOCITY;
            e.jump_buffer_timer = 0.0;
            if e.is_healing {
                ev.cancel_heal = true;
            }
            // Empujón hacia donde se lleva la palanca, sin pasar de la velocidad de esprint
            let wish = js::hypot(&[wish_x, wish_z]);
            if wish > 0.1 {
                let before = js::hypot(&[e.vx, e.vz]);
                let nvx = e.vx + (wish_x / wish) * mc::AIR_JUMP_PUSH;
                let nvz = e.vz + (wish_z / wish) * mc::AIR_JUMP_PUSH;
                let after = js::hypot(&[nvx, nvz]);
                let cap = js::max(before, mc::SPRINT_SPEED);
                let k = if after > cap { cap / after } else { 1.0 };
                e.vx = nvx * k;
                e.vz = nvz * k;
            }
            ev.air_jumped = true;
        }
    }

    // Salto cinemático sobre obstáculos
    if e.is_vaulting {
        e.vault_timer += dt;
        let vt = js::min(1.0, e.vault_timer / js::max(0.1, e.vault_duration));
        let smooth_t = vt * vt * (3.0 - 2.0 * vt);
        e.x = e.vault_start_x + (e.vault_end_x - e.vault_start_x) * smooth_t;
        e.z = e.vault_start_z + (e.vault_end_z - e.vault_start_z) * smooth_t;
        let base_linear_y = e.vault_start_y + (e.vault_end_y - e.vault_start_y) * smooth_t;
        let arc_lift = js::sin(vt * PI) * js::max(0.35, e.vault_apex_y - base_linear_y);
        e.y = base_linear_y + arc_lift;
        e.vy = 0.0;
        e.vx = (e.x - prev_x) / dt;
        e.vz = (e.z - prev_z) / dt;
        e.move_mode = e.vault_mode;
        ev.moved_horiz_dist = js::hypot(&[e.x - prev_x, e.z - prev_z]);
        if vt >= 1.0 {
            e.is_vaulting = false;
            e.y = e.vault_end_y;
            e.on_ground = true;
            e.air_peak_y = e.y;
            ev.landed = true;
            ev.landing_impact_speed = 2.8;
        }
        return;
    }

    // Deslizamiento: impulso en carrera, respuesta a la pendiente y salida suave a agachado
    if e.is_sliding {
        e.slide_timer -= dt;
        let sample_span = 0.75;
        let behind_y = m.suelo(
            e.x - e.slide_dir_x * sample_span,
            e.z - e.slide_dir_z * sample_span,
            Some(e.y),
        );
        let ahead_y = m.suelo(
            e.x + e.slide_dir_x * sample_span,
            e.z + e.slide_dir_z * sample_span,
            Some(e.y),
        );
        // slope > 0 cuesta abajo, slope < 0 cuesta arriba
        let slope = (behind_y - ahead_y) / (sample_span * 2.0);

        let mut net_accel = -sf::FLAT_FRICTION;
        if slope > 0.01 {
            net_accel += slope * (sf::FLAT_FRICTION + sf::DOWNHILL_ACCEL_FACTOR);
            if slope > 0.16 && e.slide_timer > 0.04 {
                e.slide_timer = js::min(
                    slide_config::DURATION_SEC * 1.35,
                    e.slide_timer + dt * js::min(0.85, slope * 1.8),
                );
            }
        } else if slope < -0.01 {
            net_accel += slope * sf::UPHILL_BRAKE_FACTOR;
        }

        e.slide_speed = js::max(
            0.0,
            js::min(sf::MAX_DOWNHILL_SPEED, e.slide_speed + net_accel * dt),
        );
        e.vx = e.slide_dir_x * e.slide_speed;
        e.vz = e.slide_dir_z * e.slide_speed;

        let jumped = ev.jumped;
        integrar_motor(
            m,
            e,
            dt,
            PLAYER_RADIUS,
            PLAYER_SLIDE_HEIGHT,
            was_on_ground,
            jumped,
            ev,
        );

        let post_speed = js::hypot(&[e.vx, e.vz]);
        e.slide_speed = js::min(e.slide_speed, post_speed);

        if !e.on_ground {
            e.is_sliding = false;
            e.slide_timer = 0.0;
            ev.slide_ended = true;
        } else if e.slide_speed <= sf::EXIT_TO_CROUCH_SPEED || e.slide_timer <= 0.0 {
            e.is_sliding = false;
            e.slide_timer = 0.0;
            e.is_crouching = true;
            ev.slide_ended = true;
            ev.slide_ended_to_crouch = true;
            e.move_mode = if post_speed > 0.25 {
                move_mode::CROUCH_WALK
            } else {
                move_mode::CROUCH_IDLE
            };
            ev.moved_horiz_dist = js::hypot(&[e.x - prev_x, e.z - prev_z]);
            return;
        }

        e.move_mode = move_mode::SLIDE;
        ev.moved_horiz_dist = js::hypot(&[e.x - prev_x, e.z - prev_z]);
        return;
    }

    // Locomoción en suelo o aire con aceleración y fricción progresivas
    if e.is_healing && ((sprinting && wish_len > 0.0) || !e.on_ground) {
        ev.cancel_heal = true;
    }

    let w_move_mult = match arma_eq {
        Some((_, Some(v))) => o(v, 1.0),
        _ => 1.0,
    };
    let heal_mult = if e.is_healing {
        o(heal_config::MOVE_SPEED_MULT, 0.45)
    } else {
        1.0
    };
    // Con el escudo levantado se anda más despacio (shared/shield.js)
    let shield_mult = if e.shield.is_some_and(|s| s > 0.0)
        && !e.is_prone
        && !e.is_healing
        && escudo_levantado(&e.equipped)
    {
        SHIELD_FRONT_SPEED
    } else {
        1.0
    };
    let base_speed = if e.is_prone {
        if e.downed == Some(true) {
            DOWNED_CRAWL_SPEED
        } else {
            mc::PRONE_SPEED
        }
    } else if e.is_crouching {
        mc::CROUCH_SPEED
    } else if sprinting {
        mc::SPRINT_SPEED
    } else {
        mc::WALK_SPEED
    };
    // Vadeando: con los pies bajo la superficie del agua de ESTE mapa
    let wading = e.y < nivel_agua(m) - 0.4 && profundidad_agua(m, e.x, e.z) > 0.45;
    let wade_mult = if wading {
        swim_config::WADE_SPEED_MULT
    } else {
        1.0
    };
    // Mientras se tira al suelo o se levanta no avanza
    let target_speed = if wish_len > 0.0 && !(e.prone_lock_timer > 0.0) {
        base_speed * w_move_mult * heal_mult * shield_mult * wade_mult
    } else {
        0.0
    };
    let eff_h = if e.is_prone || e.is_diving {
        PLAYER_PRONE_HEIGHT
    } else if e.is_crouching {
        PLAYER_CROUCH_HEIGHT
    } else {
        PLAYER_HEIGHT
    };

    if e.on_ground {
        friccion_suelo(e, dt);
        acelerar_horizontal(e, wish_x, wish_z, target_speed, mc::GROUND_ACCEL, dt);
    } else {
        // Arrastre aéreo solo sin dirección pulsada: con ella se conserva el impulso del salto
        if wish_len <= 0.0 {
            friccion_aire(e, dt);
        }
        let air_wish_cap = js::min(target_speed, mc::MAX_AIR_WISH_SPEED);
        let pre_air_speed = js::hypot(&[e.vx, e.vz]);
        acelerar_horizontal(e, wish_x, wish_z, air_wish_cap, mc::AIR_ACCEL, dt);
        let post_air_speed = js::hypot(&[e.vx, e.vz]);
        let air_cap = js::max(pre_air_speed, mc::BHOP_MAX_SPEED);
        if post_air_speed > air_cap {
            let k = air_cap / post_air_speed;
            e.vx *= k;
            e.vz *= k;
        }
    }

    let jumped = ev.jumped;
    integrar_motor(m, e, dt, PLAYER_RADIUS, eff_h, was_on_ground, jumped, ev);

    let floor_y = superficie_apoyo(m, e.x, e.y, e.z, PLAYER_RADIUS, 0.35);
    e.current_ground_clearance = js::max(0.0, e.y - floor_y);

    let moved = js::hypot(&[e.x - prev_x, e.z - prev_z]);
    ev.moved_horiz_dist = moved;
    let horiz_speed = js::hypot(&[e.vx, e.vz]);

    if !e.on_ground {
        e.is_prone = false; // se arrastró fuera de un borde: cae de pie
        e.air_peak_y = if was_on_ground && !ev.jumped {
            prev_y
        } else {
            js::max(e.air_peak_y, e.y)
        };
        e.move_mode = if e.is_diving {
            move_mode::DIVE
        } else if e.vy > 0.6 {
            move_mode::JUMP
        } else {
            move_mode::FALL
        };
    } else {
        e.coyote_timer = mc::COYOTE_TIME_SEC;
        if !was_on_ground && e.is_diving {
            // Fin de la plancha: queda tumbado
            e.is_diving = false;
            e.is_prone = true;
            e.jump_buffer_timer = 0.0;
            ev.dive_landed = Some(true);
        }
        if !was_on_ground {
            ev.landed = true;
            ev.landing_impact_speed = js::max(0.0, -pre_vy);
            ev.fall_distance = js::max(0.0, e.air_peak_y - floor_y);
            ev.water_depth = profundidad_agua(m, e.x, e.z);
        }
        e.air_peak_y = e.y;

        // Jump buffering: si se pulsó salto poco antes de tocar tierra, despegar al instante
        if !was_on_ground && e.jump_buffer_timer > 0.0 && !e.is_prone {
            let hop_speed = js::hypot(&[e.vx, e.vz]);
            if (mc::BHOP_MIN_SPEED..mc::BHOP_MAX_SPEED).contains(&hop_speed) {
                let k = js::min(mc::BHOP_PERFECT_BOOST, mc::BHOP_MAX_SPEED / hop_speed);
                e.vx *= k;
                e.vz *= k;
            }
            e.is_crouching = false;
            e.vy = mc::JUMP_VELOCITY;
            e.on_ground = false;
            e.coyote_timer = 0.0;
            e.jump_buffer_timer = 0.0;
            ev.jumped = true;
            e.move_mode = move_mode::JUMP;
        } else if horiz_speed > 0.25 && moved > 0.002 * (dt / (1.0 / 60.0)) {
            let speed_ratio = js::min(1.35, horiz_speed / js::max(1.0, base_speed));
            let base_freq = if sprinting {
                13.0
            } else if e.is_prone {
                4.0
            } else if e.is_crouching {
                7.0
            } else {
                9.5
            };
            e.walk_phase += dt * base_freq * js::max(0.45, speed_ratio);
            e.move_mode = if e.is_prone {
                move_mode::PRONE_CRAWL
            } else if sprinting && horiz_speed > 6.2 {
                move_mode::SPRINT
            } else if e.is_crouching {
                move_mode::CROUCH_WALK
            } else {
                move_mode::WALK
            };
        } else if deploying {
            e.move_mode = move_mode::DEPLOYED;
        } else {
            e.move_mode = if e.is_prone {
                move_mode::PRONE_IDLE
            } else if e.is_crouching {
                move_mode::CROUCH_IDLE
            } else {
                move_mode::IDLE
            };
        }
    }

    let min_g = m.terreno(e.x, e.z);
    if e.y < min_g {
        e.y = min_g;
    }
}

/// `queryLandingStepY(map, wx, wy, wz, radius)`: apoyo para aterrizar del paracaídas. La cima más alta que toca la huella
/// de los pies entre lo que el choque horizontal deja pasar como escalón (`sube_como_escalon`); −∞ si no hay nada.
fn escalon_al_aterrizar(m: &mut dyn MapaFisico, wx: f64, wy: f64, wz: f64, radius: f64) -> f64 {
    let mut mejor = f64::NEG_INFINITY;
    let idx = m.colisiones();
    for id in idx.cerca(wx, wz, radius + 0.35, radius + 0.35) {
        let c = idx.colisionador(id);
        if !c.enabled || c.max_y() <= mejor || !sube_como_escalon(c, wy) {
            continue;
        }
        let toca = match c.forma {
            Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                ..
            } => {
                let dx = wx - js::max(min_x, js::min(max_x, wx));
                let dz = wz - js::max(min_z, js::min(max_z, wz));
                dx * dx + dz * dz < radius * radius
            }
            Forma::Cilindro { x, z, r, .. } => {
                let dx = wx - x;
                let dz = wz - z;
                let suma = r + radius;
                dx * dx + dz * dz < suma * suma
            }
        };
        if toca {
            mejor = c.max_y();
        }
    }
    mejor
}

/// La caída libre y el paracaídas (la rama 1 de `stepPlayerCore`).
#[allow(clippy::too_many_arguments)]
fn paso_aire(
    e: &mut EstadoJugador,
    dt: f64,
    m: &mut dyn MapaFisico,
    ev: &mut Eventos,
    wish_x: f64,
    wish_z: f64,
    wish_len: f64,
    parachute_pressed: bool,
    can_toggle_chute: bool,
) {
    cortar_desliz(e, ev);
    e.is_crouching = false;

    let floor_y = m.piso_bajo(e.x, e.y, e.z);
    e.current_ground_clearance = js::max(0.0, e.y - floor_y);

    if e.state == ps::SKYDIVING
        && parachute_pressed
        && can_toggle_chute
        && e.current_ground_clearance >= pc::MIN_CLEARANCE_TO_OPEN
    {
        e.state = ps::PARACHUTING;
        e.air_peak_y = e.y;
        e.parachute_toggle_cooldown = Some(pc::TOGGLE_COOLDOWN_SEC);
        ev.parachute_opened = true;
    } else if e.state == ps::PARACHUTING
        && parachute_pressed
        && can_toggle_chute
        && e.current_ground_clearance >= pc::MIN_CLEARANCE_TO_CLOSE
    {
        // Cerrar la vela: vuelve a caída libre
        e.state = ps::SKYDIVING;
        e.air_peak_y = e.y;
        e.parachute_toggle_cooldown = Some(pc::TOGGLE_COOLDOWN_SEC);
        ev.parachute_closed = true;
    }

    e.air_momentum_x = o_cero(e.air_momentum_x) * js::exp(-1.9 * dt);
    e.air_momentum_z = o_cero(e.air_momentum_z) * js::exp(-1.9 * dt);

    let skydiving = e.state == ps::SKYDIVING;
    let base_h_speed = if skydiving {
        pc::FREEFALL_HORIZONTAL_SPEED
    } else {
        pc::CANOPY_HORIZONTAL_SPEED
    };
    // En caída libre: mirar al horizonte maximiza el planeo; mirar en picada concentra la caída vertical
    let mut pitch_horiz_scale = 1.0;
    if skydiving {
        if e.pitch < -0.25 {
            let dive_t = js::min(1.0, (-e.pitch - 0.25) / 0.95);
            pitch_horiz_scale = 1.0 - 0.42 * dive_t;
        } else if e.pitch > -0.1 {
            pitch_horiz_scale = 1.0 + 0.06 * js::min(1.0, (e.pitch + 0.1) / 0.45);
        }
    }
    let h_speed = base_h_speed * pitch_horiz_scale;

    let mut target_descent = velocidad_descenso(
        o(e.jump_start_altitude, pc::PLANE_HEIGHT_ABOVE_VALLEY),
        e.state,
        e.pitch,
    );
    if skydiving && wish_len > 0.0 {
        let yaw = o_cero(e.yaw);
        let fwd_align = wish_x * js::sin(yaw) + wish_z * js::cos(yaw);
        if fwd_align > 0.2 && e.pitch < 0.05 {
            // Impulsar con W hacia adelante/abajo refuerza la velocidad de picada
            let w_boost = 1.4 * fwd_align * js::min(1.0, (-e.pitch + 0.15) / 0.55);
            target_descent = js::min(
                pc::FREEFALL_MAX_SPEED + pc::FREEFALL_DIVE_BONUS,
                target_descent + w_boost,
            );
        } else if fwd_align < -0.2 {
            // Frenar con S estabiliza el planeo reduciendo la caída vertical
            target_descent = js::max(13.2, target_descent + 1.4 * fwd_align);
        }
    }

    let mut descent = o(e.current_descent_speed, pc::FREEFALL_INITIAL_SPEED);
    if e.state == ps::PARACHUTING && descent > target_descent {
        descent = js::max(target_descent, descent - pc::CANOPY_OPEN_DECEL * dt);
    } else if descent < target_descent {
        let ratio = descent / js::max(1.0, target_descent);
        let aero_accel = pc::FREEFALL_GRAVITY_ACCEL * js::max(0.25, 1.0 - ratio * ratio * 0.72);
        descent = js::min(target_descent, descent + aero_accel * dt);
    } else {
        descent = amortiguar(descent, target_descent, 5.0, dt);
    }
    e.current_descent_speed = descent;

    let prev_x = e.x;
    let prev_z = e.z;
    let (target_air_vx, target_air_vz) = if wish_len > 0.0 {
        (
            wish_x * h_speed + e.air_momentum_x,
            wish_z * h_speed + e.air_momentum_z,
        )
    } else {
        // Sin teclas: planea hacia donde mira la cámara (menos avance si cae en picada)
        let auto_ratio = if skydiving {
            pc::FREEFALL_AUTO_GLIDE_RATIO * js::max(0.16, js::cos(o_cero(e.pitch)))
        } else {
            pc::CANOPY_AUTO_GLIDE_RATIO
        };
        let auto_speed = base_h_speed * auto_ratio;
        let yaw = o_cero(e.yaw);
        (
            js::sin(yaw) * auto_speed + e.air_momentum_x,
            js::cos(yaw) * auto_speed + e.air_momentum_z,
        )
    };
    let air_vx = amortiguar(o_cero(e.vx), target_air_vx, 10.0, dt);
    let air_vz = amortiguar(o_cero(e.vz), target_air_vz, 10.0, dt);
    paso_fisico_personaje(m, e, air_vx, air_vz, dt, 0.0, PLAYER_RADIUS, PLAYER_HEIGHT);
    // El choque frena o desvía el planeo, pero no lo lleva más lejos de lo que quiso avanzar. Con el centro del cuerpo
    // dentro de una caja del alero lo sacaba por la cara más cercana y, de caja en caja, terminaba 2 m adentro, al otro
    // lado del muro. Ese paso se anula: sigue bajando donde estaba y se apoya en lo que tenga debajo. (Fuera del límite
    // del mapa no se aplica: ahí el salto es el del borde, que lo devuelve adentro.)
    let air_limit = crate::colision::medio_ancho(m) - 2.2;
    if prev_x.abs() <= air_limit
        && prev_z.abs() <= air_limit
        && js::hypot(&[e.x - prev_x, e.z - prev_z])
            > js::hypot(&[air_vx, air_vz]) * dt + PLAYER_RADIUS
    {
        // Y si donde estaba ya pisaba algo (un muro que un momento antes le quedaba a la altura de un escalón y ahora,
        // más abajo, es pared), se le saca de ahí: si no, cada paso se anulaba igual y bajaba montado en el muro
        let (ox, oz) =
            crate::colision::deslizar(m, prev_x, e.y, prev_z, PLAYER_RADIUS, PLAYER_HEIGHT);
        let clear = js::hypot(&[ox - prev_x, oz - prev_z]) <= PLAYER_RADIUS;
        e.x = if clear { ox } else { prev_x };
        e.z = if clear { oz } else { prev_z };
    }
    e.vx = air_vx;
    e.vz = air_vz;
    e.vy = -descent;
    e.y += e.vy * dt;
    ev.moved_horiz_dist = js::hypot(&[e.x - prev_x, e.z - prev_z]);

    if e.state == ps::SKYDIVING && e.y - floor_y <= pc::AUTO_DEPLOY_HEIGHT {
        e.state = ps::PARACHUTING;
        e.air_peak_y = e.y;
        ev.parachute_opened = true;
    }

    let was_unprotected_skydive = e.state == ps::SKYDIVING;
    let was_parachuting = e.state == ps::PARACHUTING;
    e.air_peak_y = if was_unprotected_skydive {
        js::max(e.air_peak_y, e.y)
    } else {
        e.y
    };

    let piso = m.piso_bajo(e.x, e.y + 0.7, e.z);
    let updated_floor_y = js::max(piso, escalon_al_aterrizar(m, e.x, e.y, e.z, PLAYER_RADIUS));
    let splash_water_depth = profundidad_agua(m, e.x, e.z);
    if splash_water_depth > swim_config::SWIM_DEPTH && e.y <= nivel_agua(m) + 0.2 {
        let float_y = altura_flote(m, e.x, e.z);
        ev.landed = true;
        ev.from_parachute = was_parachuting;
        ev.landed_in_deep_water = true;
        ev.entered_water = true;
        ev.water_depth = splash_water_depth;
        ev.landing_impact_speed = descent;
        ev.fall_distance = js::max(0.0, e.air_peak_y - float_y);
        ev.was_unprotected_skydive = was_unprotected_skydive;
        e.y = float_y;
        e.vy = 0.0;
        e.vx = 0.0;
        e.vz = 0.0;
        e.current_descent_speed = 0.0;
        e.air_momentum_x = 0.0;
        e.air_momentum_z = 0.0;
        e.on_ground = true;
        e.is_swimming = true;
        e.state = ps::GROUND;
        e.move_mode = move_mode::SWIM_IDLE;
        e.air_peak_y = e.y;
    } else if e.y <= updated_floor_y + 0.12 {
        ev.landed = true;
        ev.from_parachute = was_parachuting;
        ev.water_depth = splash_water_depth;
        ev.landing_impact_speed = descent;
        ev.fall_distance = js::max(0.0, e.air_peak_y - updated_floor_y);
        ev.was_unprotected_skydive = was_unprotected_skydive;
        e.y = updated_floor_y;
        e.vy = 0.0;
        e.vx *= 0.5;
        e.vz *= 0.5;
        e.current_descent_speed = 0.0;
        e.air_momentum_x = 0.0;
        e.air_momentum_z = 0.0;
        e.on_ground = true;
        e.state = ps::GROUND;
        e.air_peak_y = updated_floor_y;
        e.move_mode = move_mode::FALL;
    } else {
        e.move_mode = move_mode::FALL;
    }

    let min_g = m.terreno(e.x, e.z);
    if e.y < min_g {
        e.y = min_g;
    }
}

/// Lo que la rama del agua usa de `stepPlayerCore`.
struct Nado {
    wish_x: f64,
    wish_z: f64,
    wish_len: f64,
    sprinting: bool,
    crouch_held: bool,
    jump_just_pressed: bool,
    pre_vy: f64,
    prev_x: f64,
    prev_z: f64,
}

/// Nadar (la rama del agua de `stepPlayerCore`): corriente, bucear, flotar y salir trepando en el Malecón.
fn paso_nado(e: &mut EstadoJugador, dt: f64, m: &mut dyn MapaFisico, ev: &mut Eventos, n: &Nado) {
    if !e.is_swimming {
        e.is_swimming = true;
        cortar_desliz(e, ev);
        e.is_crouching = false;
        e.is_prone = false;
        e.is_diving = false;
        if e.is_healing {
            ev.cancel_heal = true;
        }
        ev.entered_water = true;
        ev.landing_impact_speed = js::abs(n.pre_vy);
    }

    // En el río del Malecón se nada en cualquier dirección contra la corriente
    let is_malecon_river = m.velocidad_rio().is_some_and(|v| v != 0.0 && !v.is_nan());
    let swim_target_speed = match (is_malecon_river, n.sprinting) {
        (true, true) => 3.1,
        (true, false) => 2.5,
        (false, true) => swim_config::SWIM_SPRINT_SPEED,
        (false, false) => swim_config::SWIM_SPEED,
    };
    friccion_suelo(e, dt);
    acelerar_horizontal(
        e,
        n.wish_x,
        n.wish_z,
        swim_target_speed,
        mc::GROUND_ACCEL * 0.72,
        dt,
    );

    // Corriente del río (getWaterFlowAt). Sin esa función, JS usa riverFlowDir × riverCurrentSpeed: ningún mapa
    // jugable tiene riverFlowDir sin getWaterFlowAt, así que ahí la corriente es 0.
    let (flow_vx, flow_vz) = m.corriente(e.x, e.z).unwrap_or((0.0, 0.0));

    let (vx, vz) = (e.vx, e.vz);
    paso_fisico_personaje(
        m,
        e,
        vx + flow_vx,
        vz + flow_vz,
        dt,
        0.0,
        PLAYER_RADIUS,
        PLAYER_HEIGHT,
    );
    let target_float_y = altura_flote(m, e.x, e.z);
    // Bucear (mantener agacharse): baja hasta el lecho o maxDiveDepth; al soltar sube a la superficie
    if n.crouch_held {
        let bed = m.piso_bajo(e.x, nivel_agua(m), e.z) + 0.05;
        let dive_floor = js::min(
            target_float_y,
            js::max(bed, target_float_y - swim_config::MAX_DIVE_DEPTH),
        );
        e.y = js::max(dive_floor, e.y - swim_config::DIVE_SPEED * dt);
    } else if e.y < target_float_y - 0.25 {
        e.y = js::min(target_float_y, e.y + swim_config::SURFACE_SPEED * dt);
    } else {
        e.y = amortiguar(e.y, target_float_y, 6.0, dt);
    }
    e.vy = 0.0;
    e.on_ground = true;
    e.air_peak_y = e.y;
    e.current_ground_clearance = 0.0;

    let moved = js::hypot(&[e.x - n.prev_x, e.z - n.prev_z]);
    ev.moved_horiz_dist = moved;
    if moved > 0.004 * (dt / (1.0 / 60.0)) {
        e.walk_phase += dt * if n.sprinting { 7.5 } else { 5.2 };
        e.move_mode = if n.sprinting {
            move_mode::SWIM_FAST
        } else {
            move_mode::SWIM
        };
    } else {
        e.move_mode = move_mode::SWIM_IDLE;
    }

    let min_g = m.terreno(e.x, e.z);
    if e.y < min_g {
        e.y = min_g;
    }

    // Salir del agua trepando: nadando contra una orilla o muro, con Espacio o empujando un momento hacia él
    if is_malecon_river && n.wish_len > 0.3 {
        // (aquí JS usa `map.waterLevel ?? 0`, no `?? WATER_LEVEL`)
        let water_top = m.nivel_agua().unwrap_or(0.0);
        let mut climbed = false;
        for reach in SWIM_CLIMB_REACH {
            let ax = e.x + n.wish_x * reach;
            let az = e.z + n.wish_z * reach;
            let top_y = m.suelo(ax, az, Some(water_top + SWIM_CLIMB_MAX + 0.2));
            let rise = top_y - water_top;
            if rise < 0.25 || rise > SWIM_CLIMB_MAX || nadando_en(m, ax, top_y, az) {
                continue;
            }
            if !cabe_capsula(m, ax, top_y, az, PLAYER_RADIUS, PLAYER_HEIGHT) {
                continue;
            }
            // Lo que haya entre el agua y la llegada (baranda, muro bajo) se pasa por encima; un muro alto no
            let wall_top = cima_para_trepar_nadando(m, e.x, e.z, ax, az, water_top, top_y + 2.2);
            if wall_top - top_y > SWIM_CLIMB_OVER_MAX {
                continue;
            }
            let t = e.swim_climb_t.map_or(0.0, o_cero) + dt;
            e.swim_climb_t = Some(t);
            if n.jump_just_pressed || t >= SWIM_CLIMB_PUSH_SEC {
                // Trepada animada: sube, pasa por encima y cae del otro lado
                let apex_y = js::max(top_y + 0.4, wall_top + 0.45);
                e.is_vaulting = true;
                e.vault_timer = 0.0;
                e.vault_duration = 0.5 + 0.12 * js::max(0.0, apex_y - e.y);
                e.vault_start_x = e.x;
                e.vault_start_y = e.y;
                e.vault_start_z = e.z;
                e.vault_end_x = ax;
                e.vault_end_y = top_y;
                e.vault_end_z = az;
                e.vault_apex_y = apex_y;
                e.vault_mode = move_mode::VAULT;
                e.vx = 0.0;
                e.vz = 0.0;
                e.vy = 0.0;
                e.is_swimming = false;
                e.swim_climb_t = Some(0.0);
                e.air_peak_y = top_y;
                e.move_mode = move_mode::VAULT;
                ev.exited_water = true;
                ev.climbed_out_of_water = Some(true);
                ev.vault_started = true;
            }
            climbed = true;
            break;
        }
        if !climbed {
            e.swim_climb_t = Some(0.0);
        }
    } else {
        e.swim_climb_t = Some(0.0);
    }
}
