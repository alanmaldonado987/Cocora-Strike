//! Constantes del movimiento del jugador horneadas desde `shared/`: `config.js`, `shield.js`, `downed.js`,
//! `weaponGroups.js`, `map/eraStructures.js` y `physics/cover.js`; y las de los vehículos y la Luna del Río:
//! `vehicles.js` y `map/ferrisRide.js`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con `node tools/rust/hornearSim.mjs` (el CI lo comprueba con
//! `--comprobar`).

// Son datos de shared/ tal cual: un 3.14 es una medida (la distancia entre ejes de un carro), no π
#![allow(clippy::approx_constant)]

use crate::vehiculo::{Asiento, Caja, Circulo, RuedaTipo, TipoVehiculo, Turbo, Vuelo};

/// `FLAT_TEST_MAP_SEED`
pub const FLAT_TEST_MAP_SEED: f64 = 2119692769.0;
/// `SIM_DT`
pub const SIM_DT: f64 = 0.016666666666666666;
/// `PLAYER_RADIUS`
pub const PLAYER_RADIUS: f64 = 0.38;
/// `PLAYER_HEIGHT`
pub const PLAYER_HEIGHT: f64 = 1.8;
/// `PLAYER_CROUCH_HEIGHT`
pub const PLAYER_CROUCH_HEIGHT: f64 = 1.15;
/// `PLAYER_PRONE_HEIGHT`
pub const PLAYER_PRONE_HEIGHT: f64 = 0.6;
/// `PLAYER_SLIDE_HEIGHT`
pub const PLAYER_SLIDE_HEIGHT: f64 = 0.95;
/// `PLAYER_EYE_HEIGHT`
pub const PLAYER_EYE_HEIGHT: f64 = 1.64;
/// `PLAYER_CROUCH_EYE_HEIGHT`
pub const PLAYER_CROUCH_EYE_HEIGHT: f64 = 1.02;
/// `PLAYER_PRONE_EYE_HEIGHT`
pub const PLAYER_PRONE_EYE_HEIGHT: f64 = 0.42;
/// `PLAYER_SLIDE_EYE_HEIGHT`
pub const PLAYER_SLIDE_EYE_HEIGHT: f64 = 0.85;
/// `WATER_LEVEL`
pub const WATER_LEVEL: f64 = 12.4;
/// `WORLD_HALF`
pub const WORLD_HALF: f64 = 320.0;
/// `SHIELD_FRONT_SPEED` (`shield.js`)
pub const SHIELD_FRONT_SPEED: f64 = 0.85;
/// `DOWNED_CRAWL_SPEED` (`downed.js`)
pub const DOWNED_CRAWL_SPEED: f64 = 0.85;
/// `ONE_HAND_WEAPON_IDS` (`weaponGroups.js`)
pub const ONE_HAND_WEAPON_IDS: [&str; 5] = ["pistol", "revolver", "sawed_off", "burst_pistol", "rapid_pistol"];
/// `CLIMBABLE_ERA_KEYS` (`map/eraStructures.js`), en su orden
pub const CLIMBABLE_ERA_KEYS: [&str; 2] = ["barrels", "camp_shelter"];
/// `WEAPONS`: id, `deploy` y `moveSpeedMult` (`None` si no lo declara), en su orden
pub const ARMAS: [(&str, bool, Option<f64>); 20] = [
    ("fists", false, Some(1.04)),
    ("pistol", false, Some(1.02)),
    ("revolver", false, Some(1.01)),
    ("shotgun", false, Some(0.98)),
    ("smg", false, Some(1.06)),
    ("assault_rifle", false, Some(0.98)),
    ("rifle", false, Some(0.97)),
    ("sniper", false, Some(0.93)),
    ("sawed_off", false, Some(1.02)),
    ("burst_pistol", false, Some(1.02)),
    ("rapid_pistol", false, Some(1.04)),
    ("burst_rifle", false, Some(0.97)),
    ("battle_rifle", false, Some(0.95)),
    ("drum_shotgun", false, Some(0.95)),
    ("heavy_sniper", false, Some(0.86)),
    ("lmg_m60", false, Some(0.84)),
    ("hmg_m2", true, Some(0.72)),
    ("rocket_launcher", false, Some(0.86)),
    ("javelin", false, Some(0.8)),
    ("throwable", false, Some(1.0)),
];
/// `PLAYER_INPUT_BUTTONS`
pub mod player_input_buttons {
    pub const JUMP: u32 = 1;
    pub const SPRINT: u32 = 2;
    pub const CROUCH: u32 = 4;
    pub const SLIDE: u32 = 8;
    pub const ADS: u32 = 16;
    pub const PARACHUTE: u32 = 32;
    pub const PRONE: u32 = 64;
    pub const COVER: u32 = 128;
    pub const FIRE_HOLD: u32 = 256;
}
/// `MOVE_MODE`
pub mod move_mode {
    pub const IDLE: &str = "idle";
    pub const STAND: &str = "stand";
    pub const WALK: &str = "walk";
    pub const CROUCH_IDLE: &str = "crouch_idle";
    pub const CROUCH_WALK: &str = "crouch_walk";
    pub const SPRINT: &str = "sprint";
    pub const SLIDE: &str = "slide";
    pub const VAULT: &str = "vault";
    pub const VAULT_CLIMB: &str = "vault_climb";
    pub const VAULT_HOOD: &str = "vault_hood";
    pub const VAULT_WINDOW: &str = "vault_window";
    pub const JUMP: &str = "jump";
    pub const FALL: &str = "fall";
    pub const SWIM: &str = "swim";
    pub const SWIM_FAST: &str = "swim_fast";
    pub const SWIM_IDLE: &str = "swim_idle";
    pub const SWIMMING: &str = "swimming";
    pub const SEATED: &str = "seated";
    pub const WALK_CABIN: &str = "walk_cabin";
    pub const RAMP_JUMP: &str = "ramp_jump";
    pub const DEPLOYED: &str = "deployed";
    pub const REVIVING: &str = "reviving";
    pub const PRONE_IDLE: &str = "prone_idle";
    pub const PRONE_CRAWL: &str = "prone_crawl";
    pub const VEHICLE: &str = "vehicle";
    pub const DIVE: &str = "dive";
}
/// `PLAYER_STATE`
pub mod player_state {
    pub const LOBBY: &str = "lobby";
    pub const PLANE: &str = "plane";
    pub const SKYDIVING: &str = "skydiving";
    pub const PARACHUTING: &str = "parachuting";
    pub const GROUND: &str = "ground";
    pub const VEHICLE: &str = "vehicle";
    pub const SWIMMING: &str = "swimming";
    pub const DEAD: &str = "dead";
    pub const SPECTATING: &str = "spectating";
}
/// `MOVEMENT_CONFIG`
pub mod movement_config {
    pub const WALK_SPEED: f64 = 5.5;
    pub const SPRINT_SPEED: f64 = 8.2;
    pub const SPRINT_FIRE_HOLD_SEC: f64 = 0.4;
    pub const CROUCH_SPEED: f64 = 3.4;
    pub const PRONE_SPEED: f64 = 1.15;
    pub const PRONE_TRANSITION_SEC: f64 = 0.45;
    pub const JUMP_VELOCITY: f64 = 7.6;
    pub const GRAVITY: f64 = 22.0;
    pub const AIR_JUMP_VELOCITY: f64 = 9.4;
    pub const AIR_JUMP_PUSH: f64 = 1.6;
    pub const AIR_JUMP_MIN_CLEARANCE: f64 = 0.45;
    pub const GROUND_ACCEL: f64 = 76.0;
    pub const GROUND_FRICTION: f64 = 8.5;
    pub const STOP_SPEED: f64 = 1.4;
    pub const AIR_ACCEL: f64 = 18.0;
    pub const AIR_FRICTION: f64 = 0.35;
    pub const MAX_AIR_WISH_SPEED: f64 = 6.2;
    pub const COYOTE_TIME_SEC: f64 = 0.1;
    pub const JUMP_BUFFER_TIME_SEC: f64 = 0.12;
    pub const BHOP_PERFECT_BOOST: f64 = 1.045;
    pub const BHOP_MIN_SPEED: f64 = 4.5;
    pub const BHOP_MAX_SPEED: f64 = 10.6;
    pub const DIVE_MIN_SPEED: f64 = 6.0;
    pub const DIVE_FORWARD_SPEED: f64 = 9.4;
    pub const DIVE_UP_VELOCITY: f64 = 3.4;
    pub const MAX_STEP_HEIGHT: f64 = 0.45;
    pub const STEP_MIN_HORIZ_SPEED: f64 = 0.15;
    pub const GROUND_SNAP_DIST: f64 = 0.5;
    pub const MAX_WALKABLE_SLOPE: f64 = 1.75;
}
/// `SWIM_CONFIG`
pub mod swim_config {
    pub const SWIM_DEPTH: f64 = 1.25;
    pub const WADE_SPEED_MULT: f64 = 0.68;
    pub const FLOAT_DEPTH: f64 = 1.24;
    pub const SWIM_SPEED: f64 = 3.4;
    pub const SWIM_SPRINT_SPEED: f64 = 4.8;
    pub const MAX_BREATH: f64 = 100.0;
    pub const DRAIN_PER_SEC: f64 = 4.0;
    pub const SPRINT_DRAIN_PER_SEC: f64 = 7.0;
    pub const REGEN_PER_SEC: f64 = 25.0;
    pub const MAX_DIVE_DEPTH: f64 = 2.0;
    pub const DIVE_SPEED: f64 = 1.5;
    pub const SURFACE_SPEED: f64 = 1.8;
    pub const DROWN_DPS: f64 = 10.0;
}
/// `SLIDE_CONFIG`
pub mod slide_config {
    pub const DURATION_SEC: f64 = 0.9;
    pub const COOLDOWN_SEC: f64 = 1.5;
    pub const INITIAL_SPEED: f64 = 12.6;
    pub const MIN_END_SPEED: f64 = 4.8;
    pub const FRICTION_DECAY: f64 = 7.5;
    pub const DOWNHILL_BOOST_FACTOR: f64 = 12.0;
}
/// `SLIDE_FEEL_CONFIG`
pub mod slide_feel_config {
    pub const MIN_ENTRY_SPEED: f64 = 6.5;
    pub const IMPULSE_BONUS: f64 = 4.4;
    pub const MAX_DOWNHILL_SPEED: f64 = 16.5;
    pub const FLAT_FRICTION: f64 = 7.5;
    pub const UPHILL_BRAKE_FACTOR: f64 = 13.0;
    pub const DOWNHILL_ACCEL_FACTOR: f64 = 12.5;
    pub const EXIT_TO_CROUCH_SPEED: f64 = 4.2;
}
/// `PARACHUTE_CONFIG`
pub mod parachute_config {
    pub const PLANE_HEIGHT_ABOVE_VALLEY: f64 = 196.0;
    pub const AUTO_DEPLOY_HEIGHT: f64 = 25.0;
    pub const MANUAL_OPEN_ONLY: bool = false;
    pub const MIN_CLEARANCE_TO_OPEN: f64 = 6.0;
    pub const MIN_CLEARANCE_TO_CLOSE: f64 = 40.0;
    pub const GROUND_AUTO_OPEN_CLEARANCE: f64 = 10.0;
    pub const GROUND_AUTO_OPEN_MIN_FALL_SPEED: f64 = 4.0;
    pub const GROUND_MANUAL_MIN_DROP: f64 = 6.0;
    pub const GROUND_MANUAL_MIN_CLEARANCE: f64 = 5.0;
    pub const TOGGLE_COOLDOWN_SEC: f64 = 0.7;
    pub const MIN_JUMP_HEIGHT_REF: f64 = 15.0;
    pub const MAX_JUMP_HEIGHT_REF: f64 = 205.0;
    pub const HEIGHT_SPEED_MODE: &str = "faster_from_high";
    pub const FREEFALL_INITIAL_SPEED: f64 = 4.5;
    pub const FREEFALL_MIN_SPEED: f64 = 15.0;
    pub const FREEFALL_MAX_SPEED: f64 = 17.5;
    pub const FREEFALL_DIVE_BONUS: f64 = 3.4;
    pub const FREEFALL_GLIDE_REDUCTION: f64 = 2.0;
    pub const FREEFALL_HORIZONTAL_SPEED: f64 = 23.5;
    pub const FREEFALL_AUTO_GLIDE_RATIO: f64 = 0.38;
    pub const FREEFALL_GRAVITY_ACCEL: f64 = 28.0;
    pub const CANOPY_MIN_SPEED: f64 = 7.6;
    pub const CANOPY_MAX_SPEED: f64 = 8.6;
    pub const CANOPY_HORIZONTAL_SPEED: f64 = 18.5;
    pub const CANOPY_AUTO_GLIDE_RATIO: f64 = 0.25;
    pub const CANOPY_OPEN_DECEL: f64 = 38.0;
}
/// `HEAL_CONFIG`
pub mod heal_config {
    pub const DURATION_MS: f64 = 2000.0;
    pub const MOVE_SPEED_MULT: f64 = 0.45;
}
/// `DEPLOY_CONFIG`
pub mod deploy_config {
    pub const SETUP_SEC: f64 = 1.1;
    pub const DROP_SEC: f64 = 0.4;
    pub const SERVER_SETUP_FRACTION: f64 = 0.6;
}
/// `COVER_CONFIG`
pub mod cover_config {
    pub const REACH: f64 = 0.42;
    pub const KEEP_REACH: f64 = 0.6;
    pub const LOW_MIN: f64 = 0.72;
    pub const LOW_MAX: f64 = 1.48;
    pub const WALL_MIN: f64 = 1.75;
    pub const CORNER_PROBE: [f64; 2] = [0.75, 0.95];
    pub const CORNER_DEPTH: [f64; 3] = [0.1, 0.3, 0.5];
    pub const CORNER_GAP: f64 = 0.14;
    pub const HUNKER_MIN: f64 = 0.92;
    pub const PEEK_OVER_EXTRA: f64 = 0.42;
    pub const SIDE_REACH: f64 = 0.5;
    pub const LEAN_REACH: f64 = 0.44;
    pub const PEEK_RADIUS: f64 = 0.24;
    pub const PEEK_PART_HEIGHT: f64 = 0.62;
    pub const MAX_SPEED: f64 = 2.6;
}
/// `COVER_MODE`
pub mod cover_mode {
    pub const NONE: f64 = 0.0;
    pub const LOW: f64 = 1.0;
    pub const WALL: f64 = 2.0;
}
/// `COVER_PEEK`
pub mod cover_peek {
    pub const NONE: f64 = 0.0;
    pub const OVER: f64 = 1.0;
    pub const SIDE: f64 = 2.0;
}
/// `COVER_IN`
pub mod cover_in {
    pub const TOGGLE: u32 = 1;
    pub const CROUCH: u32 = 2;
    pub const ADS: u32 = 4;
    pub const BREAK: u32 = 8;
}
/// `VAULT_KIND`
pub mod vault_kind {
    pub const VAULT: &str = "vault";
    pub const CLIMB: &str = "climb";
    pub const HOOD: &str = "hood";
    pub const WINDOW: &str = "window";
}
/// `VAULT_DURATION`
pub mod vault_duration {
    pub const VAULT: f64 = 0.5;
    pub const CLIMB: f64 = 1.15;
    pub const HOOD: f64 = 0.62;
    pub const WINDOW: f64 = 0.5;
}
/// `VAULT_LOW_MAX`, `VAULT_CLIMB_MAX` y `CONTAINER_CLIMB_MAX` (`physics/vault.js`)
pub const VAULT_LOW_MAX: f64 = 1.38;
pub const VAULT_CLIMB_MAX: f64 = 2.25;
pub const SILL_CLIMB_MAX: f64 = 1.8;
pub const CONTAINER_CLIMB_MAX: f64 = 2.75;
/// `SEATED_FEET_BELOW_SEAT` (`vehicles.js`)
pub const SEATED_FEET_BELOW_SEAT: f64 = 0.5;
/// `SEATED_EYE_HEIGHT` (`vehicles.js`)
pub const SEATED_EYE_HEIGHT: f64 = 1.25;
/// `SEATED_HEIGHT` (`vehicles.js`)
pub const SEATED_HEIGHT: f64 = 1.45;
/// `SEAT_FIRE_ARC`
pub mod seat_fire_arc {
    pub const YAW: f64 = 1.7453292519943295;
    pub const PITCH_MIN: f64 = -0.5;
    pub const PITCH_MAX: f64 = 0.6;
}
/// `FERRIS_RIDE`
pub mod ferris_ride {
    pub const SEATS: f64 = 2.0;
    pub const REACH: f64 = 2.4;
    pub const RAIL_Z: f64 = 2.5;
    pub const HAND_Z: f64 = 1.25;
    pub const BACK_Z: f64 = 1.5;
    pub const OUT_Z: f64 = 1.75;
    pub const OPEN_SEC: f64 = 0.65;
    pub const IN_SEC: f64 = 0.95;
    pub const CLOSE_SEC: f64 = 0.55;
    pub const EXIT_OPEN_SEC: f64 = 0.5;
    pub const EXIT_OUT_SEC: f64 = 0.95;
    pub const LIM_X: f64 = 0.45;
    pub const MIN_Z: f64 = -0.02;
    pub const MAX_Z: f64 = 0.3;
    pub const WALK_SPEED: f64 = 1.25;
    pub const SEAT_X: f64 = 0.37;
    pub const SEAT_Z: f64 = -0.3;
    pub const SIT_SPEED: f64 = 1.6;
}
/// `VEHICLE_TYPES` (`vehicles.js`): lo que leen la física de los vehículos, los asientos y saltar carros, en su
/// orden
pub const TIPOS_VEHICULO: [TipoVehiculo; 12] = [
    TipoVehiculo {
        id: "bicycle",
        name: "Bicicleta",
        length: 1.75,
        width: 0.6,
        height: 1.1,
        wheel_base: 1.1,
        max_speed: 9.0,
        max_reverse: 1.5,
        accel: 3.2,
        brake: 7.0,
        steer_max: 0.62,
        steer_at_speed: 0.4,
        grip: 9.0,
        handbrake_grip: 3.0,
        max_slope: 0.42,
        wade_depth: 0.5,
        mass: 90.0,
        bullet_mult: 1.0,
        explosive_mult: 1.0,
        max_hp: None,
        seats: &[Asiento { x: 0.0, y: 0.95, z: -0.15, driver: true, can_shoot: false, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 0.45, r: 0.33 }, Circulo { z: -0.45, r: 0.33 }],
        wheels: &[RuedaTipo { x: 0.0, z: 0.55, r: 0.34 }, RuedaTipo { x: 0.0, z: -0.55, r: 0.34 }],
        tail_circles: None,
        hull: &[Caja { x: [-0.12, 0.12], y: [0.2, 1.05], z: [-0.85, 0.85], glass: false, to_rider: true }],
        boost: None,
        flight: None,
    },
    TipoVehiculo {
        id: "moto",
        name: "Moto TTR",
        length: 2.1,
        width: 0.8,
        height: 1.2,
        wheel_base: 1.4,
        max_speed: 24.0,
        max_reverse: 2.5,
        accel: 9.0,
        brake: 14.0,
        steer_max: 0.55,
        steer_at_speed: 0.3,
        grip: 7.0,
        handbrake_grip: 2.5,
        max_slope: 0.6,
        wade_depth: 0.6,
        mass: 140.0,
        bullet_mult: 1.0,
        explosive_mult: 1.0,
        max_hp: Some(350.0),
        seats: &[Asiento { x: 0.0, y: 0.95, z: 0.02, driver: true, can_shoot: false, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: 0.0, y: 1.02, z: -0.5, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 0.55, r: 0.4 }, Circulo { z: -0.55, r: 0.4 }],
        wheels: &[RuedaTipo { x: 0.0, z: 0.72, r: 0.36 }, RuedaTipo { x: 0.0, z: -0.68, r: 0.36 }],
        tail_circles: None,
        hull: &[Caja { x: [-0.2, 0.2], y: [0.28, 0.98], z: [-0.95, 0.95], glass: false, to_rider: false }],
        boost: Some(Turbo { mult: 1.3, sec: 2.0, cooldown_sec: 8.0 }),
        flight: None,
    },
    TipoVehiculo {
        id: "hummer",
        name: "Hummer",
        length: 4.7,
        width: 2.2,
        height: 1.9,
        wheel_base: 3.3,
        max_speed: 21.0,
        max_reverse: 6.0,
        accel: 6.0,
        brake: 12.0,
        steer_max: 0.6,
        steer_at_speed: 0.35,
        grip: 6.0,
        handbrake_grip: 2.0,
        max_slope: 0.55,
        wade_depth: 1.0,
        mass: 2400.0,
        bullet_mult: 1.0,
        explosive_mult: 2.5,
        max_hp: Some(1500.0),
        seats: &[Asiento { x: 0.45, y: 0.9, z: 0.25, driver: true, can_shoot: false, exit_side: 1.0, cabin: true, pitch_min: None, pitch_max: None }, Asiento { x: -0.45, y: 0.9, z: 0.25, driver: false, can_shoot: true, exit_side: -1.0, cabin: true, pitch_min: None, pitch_max: None }, Asiento { x: 0.45, y: 0.9, z: -0.85, driver: false, can_shoot: true, exit_side: 1.0, cabin: true, pitch_min: None, pitch_max: None }, Asiento { x: -0.45, y: 0.9, z: -0.85, driver: false, can_shoot: true, exit_side: -1.0, cabin: true, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 1.5, r: 1.1 }, Circulo { z: 0.5, r: 1.1 }, Circulo { z: -0.5, r: 1.1 }, Circulo { z: -1.5, r: 1.1 }],
        wheels: &[RuedaTipo { x: 0.9, z: 1.65, r: 0.48 }, RuedaTipo { x: -0.9, z: 1.65, r: 0.48 }, RuedaTipo { x: 0.9, z: -1.65, r: 0.48 }, RuedaTipo { x: -0.9, z: -1.65, r: 0.48 }],
        tail_circles: None,
        hull: &[Caja { x: [-1.0, 1.0], y: [0.35, 1.36], z: [-2.35, 2.3], glass: false, to_rider: false }, Caja { x: [-1.0, 1.0], y: [1.36, 1.9], z: [-2.1, 0.95], glass: true, to_rider: false }],
        boost: Some(Turbo { mult: 1.25, sec: 2.5, cooldown_sec: 10.0 }),
        flight: None,
    },
    TipoVehiculo {
        id: "helicopter",
        name: "Helicóptero AH-6",
        length: 6.2,
        width: 2.5,
        height: 2.7,
        wheel_base: 1.8,
        max_speed: 38.0,
        max_reverse: 0.0,
        accel: 0.0,
        brake: 10.0,
        steer_max: 0.0,
        steer_at_speed: 1.0,
        grip: 8.0,
        handbrake_grip: 8.0,
        max_slope: 0.5,
        wade_depth: 1.2,
        mass: 1400.0,
        bullet_mult: 1.0,
        explosive_mult: 2.0,
        max_hp: Some(1200.0),
        seats: &[Asiento { x: -0.32, y: 0.95, z: 0.55, driver: true, can_shoot: false, exit_side: -1.0, cabin: true, pitch_min: None, pitch_max: None }, Asiento { x: 0.32, y: 0.95, z: 0.55, driver: false, can_shoot: true, exit_side: 1.0, cabin: true, pitch_min: Some(-1.1), pitch_max: Some(0.5) }, Asiento { x: 1.05, y: 0.85, z: -0.25, driver: false, can_shoot: true, exit_side: 1.0, cabin: false, pitch_min: Some(-1.1), pitch_max: Some(0.5) }, Asiento { x: -1.05, y: 0.85, z: -0.25, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: Some(-1.1), pitch_max: Some(0.5) }],
        body_circles: &[Circulo { z: 0.6, r: 1.0 }, Circulo { z: -0.5, r: 1.0 }],
        wheels: &[RuedaTipo { x: 0.9, z: 0.9, r: 0.05 }, RuedaTipo { x: -0.9, z: 0.9, r: 0.05 }, RuedaTipo { x: 0.9, z: -0.9, r: 0.05 }, RuedaTipo { x: -0.9, z: -0.9, r: 0.05 }],
        tail_circles: Some(&[Circulo { z: -2.4, r: 0.35 }, Circulo { z: -3.6, r: 0.35 }]),
        hull: &[Caja { x: [-0.9, 0.9], y: [0.45, 2.3], z: [-1.1, 1.6], glass: true, to_rider: false }, Caja { x: [-0.3, 0.3], y: [1.2, 2.0], z: [-4.6, -1.1], glass: false, to_rider: false }],
        boost: None,
        flight: Some(Vuelo { max_speed: 38.0, max_back: 12.0, boost_mult: 1.2, accel: 9.0, climb: 8.0, descend: 7.0, ceiling: 110.0, spool_sec: 2.5, yaw_rate: 1.6, max_tilt: 0.35, max_roll: 0.4, fall_speed: 14.0, rotor_radius: 3.6, rotor_y: 2.6 }),
    },
    TipoVehiculo {
        id: "taxi_co",
        name: "Taxi Urbano",
        length: 3.65,
        width: 1.66,
        height: 1.56,
        wheel_base: 2.34,
        max_speed: 23.0,
        max_reverse: 6.5,
        accel: 7.4,
        brake: 14.0,
        steer_max: 0.64,
        steer_at_speed: 0.38,
        grip: 7.2,
        handbrake_grip: 2.4,
        max_slope: 0.5,
        wade_depth: 0.65,
        mass: 1050.0,
        bullet_mult: 0.75,
        explosive_mult: 2.2,
        max_hp: Some(680.0),
        seats: &[Asiento { x: 0.38, y: 0.44, z: 0.18, driver: true, can_shoot: false, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: -0.38, y: 0.44, z: 0.18, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: 0.38, y: 0.44, z: -0.68, driver: false, can_shoot: true, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: -0.38, y: 0.44, z: -0.68, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 1.05, r: 0.83 }, Circulo { z: 0.0, r: 0.83 }, Circulo { z: -1.05, r: 0.83 }],
        wheels: &[RuedaTipo { x: 0.74, z: 1.18, r: 0.31 }, RuedaTipo { x: -0.74, z: 1.18, r: 0.31 }, RuedaTipo { x: 0.74, z: -1.16, r: 0.31 }, RuedaTipo { x: -0.74, z: -1.16, r: 0.31 }],
        tail_circles: None,
        hull: &[Caja { x: [-0.82, 0.82], y: [0.24, 0.98], z: [-1.82, 1.82], glass: false, to_rider: false }, Caja { x: [-0.76, 0.76], y: [0.98, 1.54], z: [-1.35, 0.88], glass: true, to_rider: false }],
        boost: Some(Turbo { mult: 1.22, sec: 2.0, cooldown_sec: 9.0 }),
        flight: None,
    },
    TipoVehiculo {
        id: "spark_gt",
        name: "Chevrolet Spark GT",
        length: 3.68,
        width: 1.66,
        height: 1.52,
        wheel_base: 2.36,
        max_speed: 23.5,
        max_reverse: 6.5,
        accel: 7.6,
        brake: 14.5,
        steer_max: 0.64,
        steer_at_speed: 0.38,
        grip: 7.4,
        handbrake_grip: 2.4,
        max_slope: 0.5,
        wade_depth: 0.65,
        mass: 1020.0,
        bullet_mult: 0.75,
        explosive_mult: 2.2,
        max_hp: Some(680.0),
        seats: &[Asiento { x: 0.38, y: 0.5, z: 0.18, driver: true, can_shoot: false, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: -0.38, y: 0.5, z: 0.18, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: 0.38, y: 0.5, z: -0.68, driver: false, can_shoot: true, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: -0.38, y: 0.5, z: -0.68, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 1.05, r: 0.83 }, Circulo { z: 0.0, r: 0.83 }, Circulo { z: -1.05, r: 0.83 }],
        wheels: &[RuedaTipo { x: 0.74, z: 1.2, r: 0.31 }, RuedaTipo { x: -0.74, z: 1.2, r: 0.31 }, RuedaTipo { x: 0.74, z: -1.16, r: 0.31 }, RuedaTipo { x: -0.74, z: -1.16, r: 0.31 }],
        tail_circles: None,
        hull: &[Caja { x: [-0.82, 0.82], y: [0.24, 0.96], z: [-1.84, 1.84], glass: false, to_rider: false }, Caja { x: [-0.76, 0.76], y: [0.96, 1.52], z: [-1.35, 0.88], glass: true, to_rider: false }],
        boost: Some(Turbo { mult: 1.22, sec: 2.0, cooldown_sec: 9.0 }),
        flight: None,
    },
    TipoVehiculo {
        id: "tesla_m3",
        name: "Tesla Model 3",
        length: 4.65,
        width: 1.88,
        height: 1.44,
        wheel_base: 2.86,
        max_speed: 29.0,
        max_reverse: 8.0,
        accel: 10.5,
        brake: 16.0,
        steer_max: 0.58,
        steer_at_speed: 0.34,
        grip: 8.2,
        handbrake_grip: 2.6,
        max_slope: 0.48,
        wade_depth: 0.6,
        mass: 1750.0,
        bullet_mult: 0.65,
        explosive_mult: 2.1,
        max_hp: Some(880.0),
        seats: &[Asiento { x: 0.42, y: 0.58, z: 0.2, driver: true, can_shoot: false, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: -0.42, y: 0.58, z: 0.2, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: 0.42, y: 0.58, z: -0.82, driver: false, can_shoot: true, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: -0.42, y: 0.58, z: -0.82, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 1.4, r: 0.94 }, Circulo { z: 0.45, r: 0.94 }, Circulo { z: -0.5, r: 0.94 }, Circulo { z: -1.4, r: 0.94 }],
        wheels: &[RuedaTipo { x: 0.84, z: 1.44, r: 0.34 }, RuedaTipo { x: -0.84, z: 1.44, r: 0.34 }, RuedaTipo { x: 0.84, z: -1.42, r: 0.34 }, RuedaTipo { x: -0.84, z: -1.42, r: 0.34 }],
        tail_circles: None,
        hull: &[Caja { x: [-0.93, 0.93], y: [0.24, 0.92], z: [-2.32, 2.32], glass: false, to_rider: false }, Caja { x: [-0.84, 0.84], y: [0.92, 1.44], z: [-1.45, 0.95], glass: true, to_rider: false }],
        boost: Some(Turbo { mult: 1.32, sec: 2.5, cooldown_sec: 8.0 }),
        flight: None,
    },
    TipoVehiculo {
        id: "suzuki_swift",
        name: "Suzuki Swift",
        length: 3.88,
        width: 1.74,
        height: 1.5,
        wheel_base: 2.44,
        max_speed: 25.5,
        max_reverse: 7.0,
        accel: 8.4,
        brake: 15.0,
        steer_max: 0.62,
        steer_at_speed: 0.36,
        grip: 8.0,
        handbrake_grip: 2.5,
        max_slope: 0.5,
        wade_depth: 0.65,
        mass: 1080.0,
        bullet_mult: 0.72,
        explosive_mult: 2.2,
        max_hp: Some(740.0),
        seats: &[Asiento { x: 0.39, y: 0.54, z: 0.18, driver: true, can_shoot: false, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: -0.39, y: 0.54, z: 0.18, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: 0.39, y: 0.54, z: -0.72, driver: false, can_shoot: true, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: -0.39, y: 0.54, z: -0.72, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 1.12, r: 0.87 }, Circulo { z: 0.0, r: 0.87 }, Circulo { z: -1.12, r: 0.87 }],
        wheels: &[RuedaTipo { x: 0.78, z: 1.24, r: 0.32 }, RuedaTipo { x: -0.78, z: 1.24, r: 0.32 }, RuedaTipo { x: 0.78, z: -1.2, r: 0.32 }, RuedaTipo { x: -0.78, z: -1.2, r: 0.32 }],
        tail_circles: None,
        hull: &[Caja { x: [-0.86, 0.86], y: [0.24, 0.95], z: [-1.94, 1.94], glass: false, to_rider: false }, Caja { x: [-0.79, 0.79], y: [0.95, 1.5], z: [-1.4, 0.9], glass: true, to_rider: false }],
        boost: Some(Turbo { mult: 1.25, sec: 2.2, cooldown_sec: 8.5 }),
        flight: None,
    },
    TipoVehiculo {
        id: "akt_nkd",
        name: "AKT NKD 125",
        length: 2.02,
        width: 0.78,
        height: 1.12,
        wheel_base: 1.34,
        max_speed: 23.0,
        max_reverse: 2.5,
        accel: 8.8,
        brake: 14.0,
        steer_max: 0.58,
        steer_at_speed: 0.32,
        grip: 7.4,
        handbrake_grip: 2.5,
        max_slope: 0.58,
        wade_depth: 0.55,
        mass: 115.0,
        bullet_mult: 1.0,
        explosive_mult: 1.5,
        max_hp: Some(330.0),
        seats: &[Asiento { x: 0.0, y: 0.76, z: -0.25, driver: true, can_shoot: false, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: 0.0, y: 0.8, z: -0.62, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 0.52, r: 0.39 }, Circulo { z: -0.52, r: 0.39 }],
        wheels: &[RuedaTipo { x: 0.0, z: 0.68, r: 0.32 }, RuedaTipo { x: 0.0, z: -0.66, r: 0.32 }],
        tail_circles: None,
        hull: &[Caja { x: [-0.22, 0.22], y: [0.24, 0.96], z: [-0.95, 0.95], glass: false, to_rider: false }],
        boost: Some(Turbo { mult: 1.25, sec: 2.0, cooldown_sec: 8.0 }),
        flight: None,
    },
    TipoVehiculo {
        id: "suzuki_gixxer",
        name: "Suzuki Gixxer 150",
        length: 2.06,
        width: 0.8,
        height: 1.14,
        wheel_base: 1.38,
        max_speed: 26.0,
        max_reverse: 2.5,
        accel: 10.2,
        brake: 15.5,
        steer_max: 0.56,
        steer_at_speed: 0.32,
        grip: 8.0,
        handbrake_grip: 2.6,
        max_slope: 0.58,
        wade_depth: 0.55,
        mass: 138.0,
        bullet_mult: 1.0,
        explosive_mult: 1.5,
        max_hp: Some(360.0),
        seats: &[Asiento { x: 0.0, y: 0.82, z: -0.25, driver: true, can_shoot: false, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: 0.0, y: 0.93, z: -0.66, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 0.54, r: 0.4 }, Circulo { z: -0.54, r: 0.4 }],
        wheels: &[RuedaTipo { x: 0.0, z: 0.7, r: 0.33 }, RuedaTipo { x: 0.0, z: -0.68, r: 0.33 }],
        tail_circles: None,
        hull: &[Caja { x: [-0.24, 0.24], y: [0.24, 0.98], z: [-0.98, 0.98], glass: false, to_rider: false }],
        boost: Some(Turbo { mult: 1.3, sec: 2.2, cooldown_sec: 7.5 }),
        flight: None,
    },
    TipoVehiculo {
        id: "suzuki_gsxr",
        name: "Suzuki GSX-R",
        length: 2.08,
        width: 0.78,
        height: 1.15,
        wheel_base: 1.4,
        max_speed: 31.0,
        max_reverse: 2.5,
        accel: 12.2,
        brake: 17.0,
        steer_max: 0.52,
        steer_at_speed: 0.3,
        grip: 8.6,
        handbrake_grip: 2.6,
        max_slope: 0.55,
        wade_depth: 0.5,
        mass: 162.0,
        bullet_mult: 1.0,
        explosive_mult: 1.5,
        max_hp: Some(380.0),
        seats: &[Asiento { x: 0.0, y: 0.9, z: -0.25, driver: true, can_shoot: false, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: 0.0, y: 1.07, z: -0.68, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 0.55, r: 0.4 }, Circulo { z: -0.55, r: 0.4 }],
        wheels: &[RuedaTipo { x: 0.0, z: 0.71, r: 0.33 }, RuedaTipo { x: 0.0, z: -0.69, r: 0.33 }],
        tail_circles: None,
        hull: &[Caja { x: [-0.26, 0.26], y: [0.24, 1.0], z: [-1.0, 1.0], glass: false, to_rider: false }],
        boost: Some(Turbo { mult: 1.35, sec: 2.4, cooldown_sec: 7.0 }),
        flight: None,
    },
    TipoVehiculo {
        id: "bajaj_boxer",
        name: "Bajaj Boxer CT 100",
        length: 2.0,
        width: 0.77,
        height: 1.1,
        wheel_base: 1.3,
        max_speed: 21.5,
        max_reverse: 2.5,
        accel: 8.2,
        brake: 13.5,
        steer_max: 0.6,
        steer_at_speed: 0.34,
        grip: 7.4,
        handbrake_grip: 2.5,
        max_slope: 0.6,
        wade_depth: 0.58,
        mass: 112.0,
        bullet_mult: 1.0,
        explosive_mult: 1.5,
        max_hp: Some(340.0),
        seats: &[Asiento { x: 0.0, y: 0.78, z: -0.2, driver: true, can_shoot: false, exit_side: 1.0, cabin: false, pitch_min: None, pitch_max: None }, Asiento { x: 0.0, y: 0.81, z: -0.56, driver: false, can_shoot: true, exit_side: -1.0, cabin: false, pitch_min: None, pitch_max: None }],
        body_circles: &[Circulo { z: 0.5, r: 0.38 }, Circulo { z: -0.5, r: 0.38 }],
        wheels: &[RuedaTipo { x: 0.0, z: 0.66, r: 0.31 }, RuedaTipo { x: 0.0, z: -0.64, r: 0.31 }],
        tail_circles: None,
        hull: &[Caja { x: [-0.22, 0.22], y: [0.24, 0.95], z: [-0.94, 0.94], glass: false, to_rider: false }],
        boost: Some(Turbo { mult: 1.22, sec: 2.0, cooldown_sec: 8.0 }),
        flight: None,
    },
];
/// `ROTOR_BYTE` (`vehicles.js`)
pub const ROTOR_BYTE: f64 = 250.0;
/// `VEHICLE_SPAWNS` (`vehicles.js`): tipo, `x`, `z` y rumbo
pub const APARICIONES_VALLE: [(&str, f64, f64, f64); 16] = [
    ("hummer", 95.0, 4.0, 3.141592653589793),
    ("hummer", 53.0, -189.0, 3.141592653589793),
    ("hummer", 78.0, 187.0, 0.0),
    ("moto", 185.0, 28.0, -1.5707963267948966),
    ("moto", 150.0, -138.0, -1.5707963267948966),
    ("moto", -147.0, -148.0, 1.5707963267948966),
    ("moto", -138.0, 146.0, 1.5707963267948966),
    ("moto", 22.0, 60.0, -1.5707963267948966),
    ("moto", -28.0, -76.0, -1.5707963267948966),
    ("bicycle", -128.0, -18.0, 1.5707963267948966),
    ("bicycle", -84.0, 58.0, 0.0),
    ("bicycle", 140.0, 122.0, 3.141592653589793),
    ("bicycle", 56.0, -35.0, 1.5707963267948966),
    ("bicycle", -50.0, -64.0, -1.5707963267948966),
    ("helicopter", 38.0, -174.0, 3.141592653589793),
    ("helicopter", 101.0, 173.0, 0.0),
];
