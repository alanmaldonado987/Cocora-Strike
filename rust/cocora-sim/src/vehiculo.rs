//! Vehículos de tierra y helicópteros (`shared/physics/vehicleController.js`): los tipos de `VEHICLE_TYPES`
//! (`shared/vehicles.js`, horneados en `config_datos.rs`), el estado de `createVehicleState` y los eventos de
//! `createVehicleEvents`.

use crate::carroceria::{empujar_cuerpo, Pose};
use crate::colision::{medio_ancho, nivel_agua, profundidad_agua};
use crate::config_datos::{movement_config, player_input_buttons as bt, TIPOS_VEHICULO};
use crate::estado::Entrada;
use crate::helicoptero::paso_helicoptero;
use crate::mapa::MapaFisico;
use cocora_map::huella::Valor;
use cocora_math::js;
use std::f64::consts::PI;

/// Un asiento de `VehicleType.seats`: donde va la cadera del ocupante (ejes del vehículo).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Asiento {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub driver: bool,
    pub can_shoot: bool,
    /// De qué lado se baja y tiene la ventana (+1, la izquierda del vehículo).
    pub exit_side: f64,
    /// Dentro de una cabina blindada.
    pub cabin: bool,
    /// Arco de cabeceo propio al disparar (`None`, el de `SEAT_FIRE_ARC`).
    pub pitch_min: Option<f64>,
    pub pitch_max: Option<f64>,
}

/// Un círculo del cuerpo (`bodyCircles`, `tailCircles`): centro a lo largo del eje y radio.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Circulo {
    pub z: f64,
    pub r: f64,
}

/// Una rueda de `VehicleType.wheels`: lado (`x`, + izquierda), posición a lo largo (`z`) y radio.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RuedaTipo {
    pub x: f64,
    pub z: f64,
    pub r: f64,
}

/// Una caja de la carrocería (`VehicleHullBox`): `[min, max]` en cada eje del vehículo, `y` desde el suelo.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Caja {
    pub x: [f64; 2],
    pub y: [f64; 2],
    pub z: [f64; 2],
    /// La cabina con ventanas: el tiro que entra por un lado es para quien va en ese asiento.
    pub glass: bool,
    /// Lo que le da es para quien va en el asiento 0 (la bicicleta).
    pub to_rider: bool,
}

/// `VehicleType.boost`
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Turbo {
    pub mult: f64,
    pub sec: f64,
    pub cooldown_sec: f64,
}

/// `HelicopterFlight`
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Vuelo {
    pub max_speed: f64,
    pub max_back: f64,
    pub boost_mult: f64,
    pub accel: f64,
    pub climb: f64,
    pub descend: f64,
    pub ceiling: f64,
    pub spool_sec: f64,
    pub yaw_rate: f64,
    pub max_tilt: f64,
    pub max_roll: f64,
    pub fall_speed: f64,
    pub rotor_radius: f64,
    pub rotor_y: f64,
}

/// Un tipo de `VEHICLE_TYPES` con lo que leen la física (`vehicleController.js`, `helicopterController.js`,
/// `bodyPush.js`), los asientos (`seatWorldPos`) y saltar carros (`findVaultableVehicle` de `vault.js`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TipoVehiculo {
    pub id: &'static str,
    pub name: &'static str,
    pub length: f64,
    pub width: f64,
    pub height: f64,
    pub wheel_base: f64,
    pub max_speed: f64,
    pub max_reverse: f64,
    pub accel: f64,
    pub brake: f64,
    pub steer_max: f64,
    pub steer_at_speed: f64,
    pub grip: f64,
    pub handbrake_grip: f64,
    pub max_slope: f64,
    pub wade_depth: f64,
    /// Masa (kg) y cuánto le hacen las balas y los explosivos: solo los usa la sala.
    pub mass: f64,
    pub bullet_mult: f64,
    pub explosive_mult: f64,
    /// `maxHp` (`null` en la bicicleta: los tiros le dan al ciclista)
    pub max_hp: Option<f64>,
    pub seats: &'static [Asiento],
    pub body_circles: &'static [Circulo],
    pub wheels: &'static [RuedaTipo],
    pub tail_circles: Option<&'static [Circulo]>,
    /// `hull` (vacío si el tipo no lo declara: `!t.hull?.length` da lo mismo)
    pub hull: &'static [Caja],
    pub boost: Option<Turbo>,
    pub flight: Option<Vuelo>,
}

/// `VEHICLE_TYPES[id]`
pub fn tipo_vehiculo(id: &str) -> Option<&'static TipoVehiculo> {
    TIPOS_VEHICULO.iter().find(|t| t.id == id)
}

/// `createVehicleState(type, x, y, z, heading)`, más las claves que pone el servidor y lee `vault.js` (`id`,
/// `destroyedAt` y `burnt`; `None` es la clave ausente).
#[derive(Clone, Debug, PartialEq)]
pub struct EstadoVehiculo {
    /// `type`
    pub tipo: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub heading: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub speed: f64,
    pub yaw_rate: f64,
    pub pitch: f64,
    pub roll: f64,
    pub on_ground: bool,
    pub steer: f64,
    pub boost_t: f64,
    pub boost_cd: f64,
    pub flipped: bool,
    pub flip_t: f64,
    pub engine: bool,
    pub hp: f64,
    pub wheel_spin: f64,
    pub rotor: f64,
    pub id: Option<String>,
    pub destroyed_at: Option<f64>,
    pub burnt: Option<bool>,
}

impl EstadoVehiculo {
    /// `createVehicleState(type, x, y, z, heading)`
    pub fn nuevo(tipo: &str, x: f64, y: f64, z: f64, heading: f64) -> Self {
        Self {
            tipo: tipo.to_string(),
            x,
            y,
            z,
            heading,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            speed: 0.0,
            yaw_rate: 0.0,
            pitch: 0.0,
            roll: 0.0,
            on_ground: true,
            steer: 0.0,
            boost_t: 0.0,
            boost_cd: 0.0,
            flipped: false,
            flip_t: 0.0,
            engine: true,
            // `t?.maxHp ?? 0`
            hp: tipo_vehiculo(tipo).and_then(|t| t.max_hp).unwrap_or(0.0),
            wheel_spin: 0.0,
            rotor: 0.0,
            id: None,
            destroyed_at: None,
            burnt: None,
        }
    }

    /// Dónde está y hacia dónde mira.
    pub fn pose(&self) -> Pose {
        Pose {
            x: self.x,
            y: self.y,
            z: self.z,
            heading: self.heading,
            pitch: self.pitch,
            roll: self.roll,
        }
    }

    /// El vehículo como objeto de JS, con las claves de `CAMPOS_VEHICULO` (`tools/rust/huellaSim.mjs`).
    pub fn valor(&self) -> Valor {
        let n = Valor::Num;
        let b = Valor::Bool;
        let mut o = Valor::objeto([
            ("type", Valor::Texto(self.tipo.clone())),
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("heading", n(self.heading)),
            ("vx", n(self.vx)),
            ("vy", n(self.vy)),
            ("vz", n(self.vz)),
            ("speed", n(self.speed)),
            ("yawRate", n(self.yaw_rate)),
            ("pitch", n(self.pitch)),
            ("roll", n(self.roll)),
            ("onGround", b(self.on_ground)),
            ("steer", n(self.steer)),
            ("boostT", n(self.boost_t)),
            ("boostCd", n(self.boost_cd)),
            ("flipped", b(self.flipped)),
            ("flipT", n(self.flip_t)),
            ("engine", b(self.engine)),
            ("hp", n(self.hp)),
            ("wheelSpin", n(self.wheel_spin)),
            ("rotor", n(self.rotor)),
        ]);
        if let Some(id) = &self.id {
            o.poner("id", Valor::Texto(id.clone()));
        }
        if let Some(d) = self.destroyed_at {
            o.poner("destroyedAt", n(d));
        }
        if let Some(q) = self.burnt {
            o.poner("burnt", b(q));
        }
        o
    }
}

/// `createVehicleEvents()`: lo que pasó al vehículo en el paso (choque, aterrizaje, motor ahogado, vuelco y golpe del
/// rotor).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct EventosVehiculo {
    pub crash_speed: f64,
    pub landed_speed: f64,
    pub drowned: bool,
    pub flipped_now: bool,
    pub rotor_strike: f64,
}

impl EventosVehiculo {
    /// `resetVehicleEvents(ev)`
    pub fn reiniciar(&mut self) {
        *self = Self::default();
    }

    /// Los eventos como objeto de JS.
    pub fn valor(&self) -> Valor {
        Valor::objeto([
            ("crashSpeed", Valor::Num(self.crash_speed)),
            ("landedSpeed", Valor::Num(self.landed_speed)),
            ("drowned", Valor::Bool(self.drowned)),
            ("flippedNow", Valor::Bool(self.flipped_now)),
            ("rotorStrike", Valor::Num(self.rotor_strike)),
        ])
    }
}

/// Gravedad de las pendientes (m/s²; `SLOPE_G` de `vehicleController.js`).
const SLOPE_G: f64 = 9.8;
/// Desaceleración rodando sin acelerar (m/s²) y la de un vehículo sin conductor (fracción de su frenada).
const COAST_DECEL: f64 = 1.4;
const DRIVERLESS_BRAKE: f64 = 0.35;
/// Rapidez con que el chasis sigue la inclinación del suelo (1/s) y con que gira el volante (rad/s).
const TILT_RATE: f64 = 12.0;
const STEER_RATE: f64 = 3.2;
/// Aceleración lateral máxima por unidad de agarre.
const LAT_PER_GRIP: f64 = 1.3;
/// Arrastre en el agua al vadear (1/s).
const WADE_DRAG: f64 = 0.9;
/// Alabeo a partir del cual el vehículo vuelca (rad).
const FLIP_ROLL: f64 = 1.1;
/// Altura que el vehículo sube sin chocar (`STEP_UP`).
pub(crate) const STEP_UP: f64 = 0.45;

/// `clamp` de `vehicleController.js`
pub(crate) fn acotar(v: f64, a: f64, b: f64) -> f64 {
    if v < a {
        a
    } else if v > b {
        b
    } else {
        v
    }
}

/// `approach(cur, target, rate, dt)`: acercamiento exponencial.
fn acercar(cur: f64, target: f64, rate: f64, dt: f64) -> f64 {
    cur + (target - cur) * (1.0 - js::exp(-rate * dt))
}

/// `Number.isFinite(x) ? x : 0` de una clave que puede faltar.
pub(crate) fn finito(x: Option<f64>) -> f64 {
    x.filter(|v| v.is_finite()).unwrap_or(0.0)
}

/// `x || d` de JS: 0, −0 y NaN dan `d`.
fn o(x: f64, d: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        d
    } else {
        x
    }
}

/// `_g` de `sampleGround`: alturas del suelo bajo las ruedas y bajo el centro.
struct Suelo {
    front: f64,
    back: f64,
    left: f64,
    right: f64,
    center: f64,
    avg: f64,
    two_wheels: bool,
}

/// `sampleGround(veh, t, map)`
fn muestrear_suelo(v: &EstadoVehiculo, t: &TipoVehiculo, m: &mut dyn MapaFisico) -> Suelo {
    let fx = js::sin(v.heading);
    let fz = js::cos(v.heading);
    // izquierda del conductor = (cos h, −sin h)
    let lx = fz;
    let lz = -fx;
    // Suelo que se pisa: hasta un escalón por encima; más alto es un obstáculo, no suelo
    let hint = v.y + STEP_UP;
    let (mut front, mut back, mut left, mut right) = (0.0, 0.0, 0.0, 0.0);
    let (mut nf, mut nb, mut nl, mut nr) = (0u32, 0u32, 0u32, 0u32);
    for w in t.wheels {
        let h = m.suelo(
            v.x + lx * w.x + fx * w.z,
            v.z + lz * w.x + fz * w.z,
            Some(hint),
        );
        if w.z >= 0.0 {
            front += h;
            nf += 1;
        } else {
            back += h;
            nb += 1;
        }
        if w.x > 0.01 {
            left += h;
            nl += 1;
        } else if w.x < -0.01 {
            right += h;
            nr += 1;
        }
    }
    let front = front / js::max(1.0, nf as f64);
    let back = back / js::max(1.0, nb as f64);
    let center = m.suelo(v.x, v.z, Some(hint));
    Suelo {
        front,
        back,
        left: if nl != 0 { left / nl as f64 } else { 0.0 },
        right: if nr != 0 { right / nr as f64 } else { 0.0 },
        center,
        avg: (front + back) / 2.0,
        two_wheels: nl == 0 || nr == 0,
    }
}

/// `resolveBodyCollisions(veh, t, map, ev)`: choques del cuerpo con la resolución deslizante del jugador;
/// `ev.crash_speed` = la velocidad perdida contra la superficie.
fn chocar_cuerpo(
    v: &mut EstadoVehiculo,
    t: &TipoVehiculo,
    m: &mut dyn MapaFisico,
    ev: &mut EventosVehiculo,
) {
    // Alto del vehículo sobre el escalón que se sube sin chocar
    let h = t.height - (STEP_UP - 0.38);
    // Pies a la altura del suelo bajo el círculo (pushBodyOut no cambia veh.y)
    let y = v.y;
    empujar_cuerpo(
        v,
        t.body_circles,
        m,
        h,
        &mut |m, cx, cz| js::max(y, m.suelo(cx, cz, Some(y + STEP_UP))) + STEP_UP - 0.38,
        &mut |impact| {
            if impact > ev.crash_speed {
                ev.crash_speed = impact;
            }
        },
    );
}

/// `stepVehicle(veh, input, dt, map, ev)`: un paso del vehículo. `entrada` `None` es un vehículo sin conductor. Un tipo
/// desconocido o `dt` que no es positivo solo reinician los eventos, como en JS.
pub fn paso_vehiculo(
    v: &mut EstadoVehiculo,
    entrada: Option<&Entrada>,
    dt: f64,
    m: &mut dyn MapaFisico,
    ev: &mut EventosVehiculo,
) {
    ev.reiniciar();
    let Some(t) = tipo_vehiculo(&v.tipo) else {
        return;
    };
    #[allow(clippy::neg_cmp_op_on_partial_ord)] // `!(dt > 0)`: NaN también sale
    if !(dt > 0.0) {
        return;
    }
    if let Some(f) = &t.flight {
        return paso_helicoptero(v, t, f, entrada, dt, m, ev);
    }
    let buttons = entrada.map_or(0, |e| js::to_uint32(e.buttons));
    let drivable = entrada.is_some() && v.engine && !v.flipped;
    let throttle = if drivable {
        acotar(finito(entrada.and_then(|e| e.move_z)), -1.0, 1.0)
    } else {
        0.0
    };
    let steer_in = if drivable {
        acotar(finito(entrada.and_then(|e| e.move_x)), -1.0, 1.0)
    } else {
        0.0
    };
    let handbrake = drivable && buttons & bt::JUMP != 0;

    // Turbo
    v.boost_cd = js::max(0.0, v.boost_cd - dt);
    v.boost_t = js::max(0.0, v.boost_t - dt);
    if let Some(b) = &t.boost {
        if drivable && buttons & bt::SPRINT != 0 && v.boost_cd <= 0.0 && throttle > 0.0 {
            v.boost_t = b.sec;
            v.boost_cd = b.cooldown_sec;
        }
    }
    let turbo = t.boost.filter(|_| v.boost_t > 0.0);
    let max_speed = t.max_speed * turbo.map_or(1.0, |b| b.mult);
    let accel = t.accel * if turbo.is_some() { 1.5 } else { 1.0 };

    let g0 = muestrear_suelo(v, t, m);
    let slope_along = js::atan2(g0.front - g0.back, t.wheel_base);

    // Velocidad hacia delante (vf) y lateral (vl, hacia la izquierda)
    let mut fx = js::sin(v.heading);
    let mut fz = js::cos(v.heading);
    let mut vf = v.vx * fx + v.vz * fz;
    let mut vl = v.vx * fz - v.vz * fx;

    // Agua: profundidad donde está el vehículo (nivel del agua de cada mapa)
    let water_top = nivel_agua(m);
    let depth = if v.y < water_top && profundidad_agua(m, v.x, v.z) > 0.0 {
        water_top - v.y
    } else {
        0.0
    };
    if depth > t.wade_depth && v.engine {
        v.engine = false;
        ev.drowned = true;
    }

    if v.on_ground {
        // Motor y frenos
        if throttle > 0.0 {
            if vf < -0.3 {
                vf = js::min(0.0, vf + t.brake * throttle * dt);
            } else if slope_along <= t.max_slope {
                let room = js::max(0.0, 1.0 - (vf / max_speed) * (vf / max_speed));
                vf += accel * throttle * room * dt;
            }
        } else if throttle < 0.0 {
            if vf > 0.3 {
                vf = js::max(0.0, vf + t.brake * throttle * dt);
            } else if -slope_along <= t.max_slope {
                let room = js::max(0.0, 1.0 - (vf / t.max_reverse) * (vf / t.max_reverse));
                vf += accel * 0.6 * throttle * room * dt;
            }
        } else {
            let decel = if entrada.is_some() {
                COAST_DECEL
            } else {
                t.brake * DRIVERLESS_BRAKE
            };
            vf = if vf > 0.0 {
                js::max(0.0, vf - decel * dt)
            } else {
                js::min(0.0, vf + decel * dt)
            };
        }
        if handbrake {
            vf = if vf > 0.0 {
                js::max(0.0, vf - 2.5 * dt)
            } else {
                js::min(0.0, vf + 2.5 * dt)
            };
        }
        // Pendiente: la gravedad tira cuesta abajo; sin tracción no hay quien lo sujete
        let steep = js::abs(slope_along) > t.max_slope;
        if steep || js::abs(vf) > 0.05 || throttle != 0.0 || entrada.is_none() {
            vf -= SLOPE_G * js::sin(slope_along) * dt;
        }
        vf = acotar(vf, if steep { -30.0 } else { -t.max_reverse }, max_speed);
        // Agua: arrastre al vadear; sin motor, se queda
        if depth > 0.0 {
            let k = js::exp(
                -(if v.engine {
                    WADE_DRAG * (depth / t.wade_depth)
                } else {
                    3.0
                }) * dt,
            );
            vf *= k;
            vl *= k;
        }

        // Dirección: giro máximo que baja con la velocidad; aceleración lateral limitada por el agarre
        let speed_frac = acotar(js::abs(vf) / t.max_speed, 0.0, 1.0);
        let steer_target = steer_in * t.steer_max * (1.0 - speed_frac * (1.0 - t.steer_at_speed));
        v.steer = acercar(v.steer, steer_target, STEER_RATE * 2.0, dt);
        let mut yaw_rate = (-vf * js::tan(v.steer)) / t.wheel_base;
        let lat_max = t.grip * LAT_PER_GRIP * if handbrake { 1.8 } else { 1.0 };
        let yaw_max = lat_max / js::max(1.0, js::abs(vf));
        if handbrake {
            yaw_rate *= 1.6;
        }
        yaw_rate = acotar(yaw_rate, -yaw_max, yaw_max);
        v.yaw_rate = yaw_rate;
        v.heading += yaw_rate * dt;
        // La velocidad sigue en el mundo: respecto al rumbo nuevo aparece la lateral, que el agarre come (o no)
        let vwx = fx * vf + fz * vl;
        let vwz = fz * vf - fx * vl;
        fx = js::sin(v.heading);
        fz = js::cos(v.heading);
        vf = vwx * fx + vwz * fz;
        vl = vwx * fz - vwz * fx;
        vl *= js::exp(-(if handbrake { t.handbrake_grip } else { t.grip }) * dt);
    }

    v.vx = fx * vf + fz * vl;
    v.vz = fz * vf - fx * vl;
    v.speed = vf;
    v.x += v.vx * dt;
    v.z += v.vz * dt;
    let lim = medio_ancho(m) - 3.0;
    v.x = acotar(v.x, -lim, lim);
    v.z = acotar(v.z, -lim, lim);
    chocar_cuerpo(v, t, m, ev);

    // Vertical: pegado al suelo mientras el suelo no se le escape por debajo (saltos en las lomas)
    let g1 = muestrear_suelo(v, t, m);
    let new_ground = js::max(g1.avg, g1.center);
    let g = movement_config::GRAVITY;
    if v.on_ground {
        // Velocidad vertical al seguir el suelo, acotada por lo que permite la velocidad
        let v_abs = js::abs(vf);
        let follow_vy = acotar((new_ground - v.y) / dt, -v_abs * 1.2 - 2.0, v_abs * 1.2);
        if new_ground < v.y + v.vy * dt - 0.5 * g * dt * dt - 0.03 && v.vy > 0.5 {
            // Cresta: sale volando con la velocidad vertical que llevaba
            v.on_ground = false;
            v.vy -= g * dt;
            v.y += v.vy * dt;
        } else {
            v.vy = follow_vy;
            v.y = new_ground;
        }
    } else {
        v.vy -= g * dt;
        v.y += v.vy * dt;
        if v.y <= new_ground {
            ev.landed_speed = js::max(0.0, -v.vy);
            v.y = new_ground;
            v.vy = 0.0;
            v.on_ground = true;
        }
    }

    // Inclinación: sigue el suelo (las de dos ruedas se ladean en las curvas)
    if v.on_ground {
        v.pitch = acercar(
            v.pitch,
            js::atan2(g1.front - g1.back, t.wheel_base),
            TILT_RATE,
            dt,
        );
        let roll_target = if g1.two_wheels {
            acotar(js::atan((-vf * v.yaw_rate) / SLOPE_G), -0.6, 0.6)
        } else {
            let track = o(js::abs(t.wheels[0].x - t.wheels[1].x), 1.0);
            js::atan2(g1.left - g1.right, track)
        };
        v.roll = acercar(v.roll, roll_target, TILT_RATE, dt);
        // Vuelco: de lado más allá del límite queda inutilizado
        if !v.flipped && js::abs(v.roll) > FLIP_ROLL {
            v.flipped = true;
            ev.flipped_now = true;
        }
    } else {
        // El morro cae poco a poco en el aire
        v.pitch = acercar(v.pitch, v.pitch - 0.15, 1.5, dt);
    }

    let radio = o(t.wheels.first().map_or(f64::NAN, |w| w.r), 0.4);
    v.wheel_spin = (v.wheel_spin + (vf * dt) / radio) % (PI * 2.0);
    if v.heading > PI {
        v.heading -= PI * 2.0;
    } else if v.heading <= -PI {
        v.heading += PI * 2.0;
    }
}
