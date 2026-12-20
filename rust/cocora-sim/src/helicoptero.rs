//! Vuelo arcade del helicóptero (`stepHelicopter` de `shared/physics/helicopterController.js`): `paso_vehiculo` lo
//! llama cuando el tipo tiene `flight`.

use crate::carroceria::empujar_cuerpo;
use crate::colision::{medio_ancho, nivel_agua, profundidad_agua};
use crate::config_datos::player_input_buttons as bt;
use crate::estado::Entrada;
use crate::mapa::MapaFisico;
use crate::vehiculo::{
    acotar, finito, Circulo, EstadoVehiculo, EventosVehiculo, TipoVehiculo, Vuelo,
};
use cocora_math::js;

const G: f64 = 9.8;
const STEP_UP: f64 = 0.45;
/// Respuesta vertical (m/s²) y horizontal en el aire (amortiguación sin teclas).
const VERTICAL_ACCEL: f64 = 14.0;
const AIR_BRAKE: f64 = 1.2;
const SIDE_DAMP: f64 = 2.5;
const GROUND_FRICTION: f64 = 6.0;
const YAW_ACCEL: f64 = 8.0;
const TILT_RATE: f64 = 5.0;
const ROTOR_STOP_SEC: f64 = 3.0;
/// A menos de esta altura sobre el suelo, bajando, no pasa de FLARE_DESCENT m/s.
const FLARE_HEIGHT: f64 = 5.0;
const FLARE_DESCENT: f64 = 2.5;
/// El rotor sustenta del 80 % de régimen al 100 %.
const LIFT_FROM: f64 = 0.8;
/// Cuerpo y botalón: alturas sobre los patines.
const BODY_Y0: f64 = 0.3;
const BODY_H: f64 = 2.1;
const TAIL_Y0: f64 = 1.2;
const TAIL_H: f64 = 0.8;

/// `approach(v, target, step)`: acercamiento lineal.
fn acercar(v: f64, target: f64, step: f64) -> f64 {
    if v < target {
        js::min(target, v + step)
    } else {
        js::max(target, v - step)
    }
}

/// `resolveCircles(veh, circles, y0, h, map, ev, rotor)`: saca del obstáculo los círculos (cuerpo, botalón o rotor) y
/// quita la velocidad contra él.
#[allow(clippy::too_many_arguments)]
fn resolver_circulos(
    v: &mut EstadoVehiculo,
    circulos: &[Circulo],
    y0: f64,
    h: f64,
    m: &mut dyn MapaFisico,
    ev: &mut EventosVehiculo,
    rotor: bool,
) {
    let base = v.y + y0;
    empujar_cuerpo(v, circulos, m, h, &mut |_, _, _| base, &mut |impact| {
        // El rotor que roza algo aunque no vaya hacia él: golpe mínimo
        if rotor {
            ev.rotor_strike = js::max(ev.rotor_strike, if impact > 0.0 { impact } else { 3.0 });
        } else if impact > 0.0 {
            ev.crash_speed = js::max(ev.crash_speed, impact);
        }
    });
}

/// `stepHelicopter(veh, input, dt, map, ev)` (`paso_vehiculo` ya reinició `ev`).
pub(crate) fn paso_helicoptero(
    v: &mut EstadoVehiculo,
    t: &TipoVehiculo,
    f: &Vuelo,
    entrada: Option<&Entrada>,
    dt: f64,
    m: &mut dyn MapaFisico,
    ev: &mut EventosVehiculo,
) {
    let piloted = entrada.is_some() && v.engine;
    let buttons = entrada.map_or(0, |e| js::to_uint32(e.buttons));

    v.rotor = if piloted {
        js::min(1.0, v.rotor + dt / f.spool_sec)
    } else {
        js::max(0.0, v.rotor - dt / ROTOR_STOP_SEC)
    };
    let lift = acotar((v.rotor - LIFT_FROM) / (1.0 - LIFT_FROM), 0.0, 1.0);
    let flying = piloted && lift > 0.0;

    let throttle = if piloted {
        acotar(finito(entrada.and_then(|e| e.move_z)), -1.0, 1.0)
    } else {
        0.0
    };
    let turn = if piloted {
        acotar(finito(entrada.and_then(|e| e.move_x)), -1.0, 1.0)
    } else {
        0.0
    };
    let up = buttons & bt::JUMP != 0;
    let down = buttons & bt::CROUCH != 0;
    let boost = buttons & bt::SPRINT != 0;

    // Vertical: con sustentación sigue la velocidad pedida; sin ella, gravedad hasta la de caída
    if flying {
        // Cerca del suelo baja despacio por sí solo
        let below = v.y - m.suelo(v.x, v.z, Some(v.y + STEP_UP));
        let descend = if below < FLARE_HEIGHT {
            js::min(f.descend, FLARE_DESCENT)
        } else {
            f.descend
        };
        let want_vy = if up && !down {
            f.climb
        } else if down && !up {
            -descend
        } else {
            0.0
        };
        v.vy = acercar(v.vy, want_vy * lift, VERTICAL_ACCEL * dt);
        v.vy -= G * (1.0 - lift) * dt;
    } else if !v.on_ground {
        v.vy = js::max(-f.fall_speed, v.vy - G * dt);
    }

    // Horizontal en ejes del helicóptero: avance (vf) y lateral (vl, a la izquierda)
    let mut fx = js::sin(v.heading);
    let mut fz = js::cos(v.heading);
    let mut vf = v.vx * fx + v.vz * fz;
    let mut vl = v.vx * fz - v.vz * fx;
    if flying && !v.on_ground {
        let want = if throttle > 0.0 {
            throttle * f.max_speed * if boost { f.boost_mult } else { 1.0 }
        } else {
            throttle * f.max_back
        };
        vf = acercar(
            vf,
            want * lift,
            (if throttle != 0.0 {
                f.accel
            } else {
                f.accel * AIR_BRAKE
            }) * dt,
        );
        vl *= js::exp(-SIDE_DAMP * dt);
    } else if v.on_ground {
        let k = js::exp(-GROUND_FRICTION * dt);
        vf *= k;
        vl *= k;
        // Despegando: con sustentación y Espacio se separa del suelo
        if flying && up {
            v.on_ground = false;
        }
    } else {
        // Cayendo sin sustentación: conserva lo que llevaba, con algo de rozamiento del aire
        let k = js::exp(-0.15 * dt);
        vf *= k;
        vl *= k;
    }

    // Giro: en el aire con A/D; en el suelo no
    let want_yaw = if flying && !v.on_ground {
        -turn * f.yaw_rate
    } else {
        0.0
    };
    v.yaw_rate = acercar(v.yaw_rate, want_yaw, YAW_ACCEL * dt);
    v.heading += v.yaw_rate * dt;
    fx = js::sin(v.heading);
    fz = js::cos(v.heading);
    v.vx = fx * vf + fz * vl;
    v.vz = fz * vf - fx * vl;
    v.speed = vf;

    // Mover; borde del mapa: el del mapa en juego
    let prev_y = v.y;
    let lim = medio_ancho(m) - 3.0;
    v.x = acotar(v.x + v.vx * dt, -lim, lim);
    v.z = acotar(v.z + v.vz * dt, -lim, lim);
    // Mapas con límite propio (Gran Malecón)
    if let Some((x, z)) = m.limitar_posicion(v.x, v.z, 2.0) {
        v.x = x;
        v.z = z;
    }
    v.y += v.vy * dt;
    let terrain = m.terreno(v.x, v.z);
    if v.y > terrain + f.ceiling {
        v.y = terrain + f.ceiling;
        if v.vy > 0.0 {
            v.vy = 0.0;
        }
    }

    // Choques con casas y troncos (cabina, botalón y rotor)
    resolver_circulos(v, t.body_circles, BODY_Y0, BODY_H, m, ev, false);
    if let Some(cola) = t.tail_circles {
        resolver_circulos(v, cola, TAIL_Y0, TAIL_H, m, ev, false);
    }
    if v.rotor > 0.2 {
        // Disco del rotor a su altura contra lo que haya ahí (`resolveRotor`)
        let disco = [Circulo {
            z: 0.2,
            r: f.rotor_radius,
        }];
        resolver_circulos(v, &disco, f.rotor_y - 0.1, 0.25, m, ev, true);
    }

    // Suelo (o azotea): se posa y registra el golpe
    let ground = m.suelo(v.x, v.z, Some(js::max(prev_y, v.y) + STEP_UP));
    if v.y <= ground {
        if !v.on_ground || v.vy < 0.0 {
            ev.landed_speed = js::max(ev.landed_speed, -v.vy);
        }
        v.y = ground;
        if v.vy < 0.0 {
            v.vy = 0.0;
        }
        v.on_ground = !(flying && up);
    } else if v.y > ground + 0.05 {
        v.on_ground = false;
    }

    // Agua honda bajo los patines: el motor se ahoga
    let water_top = nivel_agua(m);
    if v.on_ground
        && v.engine
        && v.y < water_top
        && profundidad_agua(m, v.x, v.z) > 0.0
        && water_top - v.y > t.wade_depth
    {
        v.engine = false;
        ev.drowned = true;
    }

    // Inclinación visual: morro abajo al avanzar, alabeo al girar; en el suelo, nivelado
    let target_pitch = if v.on_ground {
        0.0
    } else {
        -(vf / f.max_speed) * f.max_tilt
    };
    let target_roll = if v.on_ground {
        0.0
    } else {
        acotar(-v.yaw_rate / f.yaw_rate, -1.0, 1.0)
            * f.max_roll
            * acotar(js::abs(vf) / 10.0 + 0.3, 0.0, 1.0)
    };
    let k = 1.0 - js::exp(-TILT_RATE * dt);
    v.pitch += (acotar(target_pitch, -f.max_tilt, f.max_tilt) - v.pitch) * k;
    v.roll += (target_roll - v.roll) * k;
    v.flipped = false;
}
