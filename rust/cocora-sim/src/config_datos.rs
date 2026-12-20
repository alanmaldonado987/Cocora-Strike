//! Constantes del movimiento del jugador horneadas desde `shared/`: `config.js`, `shield.js`, `downed.js`,
//! `weaponGroups.js`, `map/eraStructures.js` y `physics/cover.js`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con `node tools/rust/hornearSim.mjs` (el CI lo comprueba con
//! `--comprobar`).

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
/// `WATER_LEVEL`
pub const WATER_LEVEL: f64 = 12.4;
/// `WORLD_HALF`
pub const WORLD_HALF: f64 = 320.0;
/// `SHIELD_FRONT_SPEED` (`shield.js`)
pub const SHIELD_FRONT_SPEED: f64 = 0.85;
/// `DOWNED_CRAWL_SPEED` (`downed.js`)
pub const DOWNED_CRAWL_SPEED: f64 = 0.85;
/// `ONE_HAND_WEAPON_IDS` (`weaponGroups.js`)
pub const ONE_HAND_WEAPON_IDS: [&str; 2] = ["pistol", "revolver"];
/// `CLIMBABLE_ERA_KEYS` (`map/eraStructures.js`), en su orden
pub const CLIMBABLE_ERA_KEYS: [&str; 2] = ["barrels", "camp_shelter"];
/// `WEAPONS`: id, `deploy` y `moveSpeedMult` (`None` si no lo declara), en su orden
pub const ARMAS: [(&str, bool, Option<f64>); 15] = [
    ("fists", false, Some(1.04)),
    ("pistol", false, Some(1.02)),
    ("revolver", false, Some(1.01)),
    ("shotgun", false, Some(0.98)),
    ("smg", false, Some(1.06)),
    ("assault_rifle", false, Some(0.98)),
    ("rifle", false, Some(0.97)),
    ("sniper", false, Some(0.93)),
    ("lmg_m60", false, Some(0.84)),
    ("hmg_m2", true, Some(0.72)),
    ("rocket_launcher", false, Some(0.86)),
    ("javelin", false, Some(0.8)),
    ("mortar_60mm", true, Some(0.8)),
    ("tatuco", true, Some(0.85)),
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
    pub const CROUCH_SPEED: f64 = 3.4;
    pub const PRONE_SPEED: f64 = 1.15;
    pub const PRONE_TRANSITION_SEC: f64 = 0.45;
    pub const JUMP_VELOCITY: f64 = 7.6;
    pub const GRAVITY: f64 = 22.0;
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
pub const CONTAINER_CLIMB_MAX: f64 = 2.75;
