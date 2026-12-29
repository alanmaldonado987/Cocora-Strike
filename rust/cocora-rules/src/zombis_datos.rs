//! Ajustes del Modo Zombie (`ZOMBIE_CONFIG` de `shared/zombieMode.js`). Generado por `tools/rust/hornearZombis.mjs`: no
//! se edita a mano.

pub const MAP_ID: &str = "pueblo_atomico";
pub const TIME_OF_DAY: &str = "night";
pub const WAVES_PER_ROUND: f64 = 3.0;
pub const WAVE_BREAK_MS: f64 = 12000.0;
pub const ROUND_BREAK_MS: f64 = 25000.0;
pub const FIRST_ROUND_DELAY_MS: f64 = 10000.0;
pub const MAX_ALIVE: f64 = 36.0;
pub const SPAWN_INTERVAL_MS: f64 = 3600.0;
pub const SPAWN_INTERVAL_DECAY: f64 = 0.92;
pub const SPAWN_INTERVAL_MIN_MS: f64 = 1000.0;
pub const SPAWN_MIN_DIST: f64 = 15.0;
pub const SPAWN_MAX_DIST: f64 = 46.0;
pub const BASE_HP: f64 = 160.0;
pub const HP_PER_ROUND: f64 = 125.0;
pub const HP_LINEAR_UNTIL: f64 = 9.0;
pub const HP_GROWTH: f64 = 1.12;
pub const WALK_SPEED: f64 = 3.6;
pub const JOG_SPEED: f64 = 5.6;
pub const SPRINT_SPEED: f64 = 7.4;
pub const JOG_FROM_ROUND: f64 = 2.0;
pub const SPRINT_FROM_ROUND: f64 = 5.0;
pub const SPRINT_SPEED_PER_ROUND: f64 = 0.1;
pub const SPRINT_SPEED_MAX: f64 = 8.4;
pub const HIT_DAMAGE_START: f64 = 20.0;
pub const HIT_DAMAGE_PER_ROUND: f64 = 6.0;
pub const HIT_DAMAGE: f64 = 50.0;
pub const HIT_RANGE: f64 = 1.3;
pub const HIT_COOLDOWN_MS: f64 = 650.0;
pub const HIT_GRACE_MS: f64 = 400.0;
pub const CLIMB_FROM_ROUND: f64 = 3.0;
pub const CLIMB_MIN_HEIGHT: f64 = 1.3;
pub const CLIMB_REACH: f64 = 3.0;
pub const CLIMB_SPEED: f64 = 4.2;
pub const START_POINTS: f64 = 500.0;
pub const START_WEAPON: &str = "pistol";
pub const START_RESERVE_AMMO: f64 = 32.0;
pub const START_GRENADES: f64 = 0.0;
pub const START_GRENADE_TYPE: &str = "v2:granada-fragmentacion";
pub const GRENADE_PACK: f64 = 2.0;
pub const GRENADE_MAX: f64 = 4.0;
pub const PLAYER_HP: f64 = 100.0;
pub const REGEN_DELAY_MS: f64 = 6500.0;
pub const REGEN_PER_SEC: f64 = 30.0;
pub const POWERUP_CHANCE: f64 = 0.04;
pub const POWERUPS_PER_ROUND: f64 = 4.0;
pub const POWERUP_LIFE_MS: f64 = 30000.0;
pub const POWERUP_PICKUP_DIST: f64 = 1.5;
pub const UPGRADE_DAMAGE_MULT: f64 = 2.0;
pub const UPGRADE_RESERVE_AMMO: f64 = 120.0;
pub const CHARACTERS: [&str; 7] = ["zombi1", "zombi2", "zombi3", "zombi4", "zombi5", "zombi6", "zombi7"];
pub const BOX_WEAPONS: [&str; 8] = ["revolver", "shotgun", "smg", "assault_rifle", "rifle", "sniper", "lmg_m60", "rocket_launcher"];

/// `points`
pub const POINTS_HIT: f64 = 10.0;
pub const POINTS_KILL_BODY: f64 = 60.0;
pub const POINTS_KILL_HEAD: f64 = 100.0;
pub const POINTS_KILL_MELEE: f64 = 130.0;
pub const POINTS_REPAIR_BOARD: f64 = 10.0;
/// `perPlayer`
pub const PER_PLAYER_COUNT: f64 = 0.75;
pub const PER_PLAYER_BOSS_HP: f64 = 0.6;
pub const PER_PLAYER_HP: f64 = 0.25;
pub const PER_PLAYER_HIT_DAMAGE: f64 = 0.1;
pub const PER_PLAYER_SPEED: f64 = 0.05;
pub const PER_PLAYER_SPEED_MAX: f64 = 1.25;
pub const PER_PLAYER_PACE_ROUNDS: f64 = 1.0;
pub const PER_PLAYER_MAX_ALIVE: f64 = 10.0;
pub const PER_PLAYER_MAX_ALIVE_CAP: f64 = 72.0;
pub const PER_PLAYER_SPAWN_RATE: f64 = 0.4;
/// `limbs`
pub const LIMBS_HP_FRACTION: f64 = 0.3;
pub const LIMBS_MIN_DAMAGE: f64 = 30.0;
pub const LIMBS_ONE_LEG_SPEED: f64 = 0.6;
pub const LIMBS_CRAWL_SPEED: f64 = 0.9;
pub const LIMBS_ONE_ARM_DAMAGE: f64 = 0.7;
pub const LIMBS_NO_ARMS_DAMAGE: f64 = 0.4;
pub const LIMBS_HEADSHOT_KILLS: bool = true;
/// `pack`
pub const PACK_MIN: f64 = 4.0;
pub const PACK_MAX: f64 = 7.0;
pub const PACK_PER_ROUND: f64 = 0.5;
pub const PACK_MAX_SIZE: f64 = 14.0;
pub const PACK_RADIUS: f64 = 3.5;
/// `boss`
pub const BOSS_DELAY_MS: f64 = 3500.0;
pub const BOSS_HP_PER_ROUND: f64 = 0.4;
pub const BOSS_HIT_PER_ROUND: f64 = 0.08;
pub const BOSS_SPEED_PER_ROUND: f64 = 0.025;
pub const BOSS_SPEED_MAX: f64 = 10.4;
pub const BOSS_HIT_RANGE: f64 = 2.1;
pub const BOSS_HIT_COOLDOWN_MS: f64 = 850.0;
pub const BOSS_JUMP_VELOCITY: f64 = 13.0;
pub const BOSS_BREAK_RADIUS: f64 = 1.6;
pub const BOSS_HEADSHOT_MULT: f64 = 2.0;
pub const BOSS_INSTA_KILL_MULT: f64 = 3.0;
pub const BOSS_NUKE_FRACTION: f64 = 0.2;
pub const BOSS_POINTS: f64 = 1000.0;
pub const BOSS_SLAM_EVERY_MS: f64 = 6500.0;
pub const BOSS_SLAM_RADIUS: f64 = 6.5;
pub const BOSS_SLAM_DAMAGE: f64 = 45.0;
pub const BOSS_LEAP_EVERY_MS: f64 = 4200.0;
pub const BOSS_LEAP_MIN: f64 = 6.0;
pub const BOSS_LEAP_MAX: f64 = 18.0;
pub const BOSS_LEAP_SPEED: f64 = 15.0;
pub const BOSS_LEAP_MS: f64 = 900.0;
pub const BOSS_SUMMON_EVERY_MS: f64 = 9000.0;
pub const BOSS_SUMMON_COUNT: f64 = 4.0;
pub const BOSS_REGEN_PER_SEC: f64 = 0.03;
pub const BOSS_REGEN_DELAY_MS: f64 = 3000.0;
pub const BOSS_THROW_EVERY_MS: f64 = 3600.0;
pub const BOSS_THROW_MIN: f64 = 7.0;
pub const BOSS_THROW_MAX: f64 = 40.0;
pub const BOSS_THROW_WINDUP_MS: f64 = 750.0;
pub const BOSS_THROW_GRAVITY: f64 = 18.0;
pub const BOSS_THROW_FLIGHT_BASE_S: f64 = 0.55;
pub const BOSS_THROW_FLIGHT_PER_M: f64 = 0.03;
pub const BOSS_THROW_FLIGHT_MAX_S: f64 = 1.6;
pub const BOSS_THROW_DAMAGE: f64 = 42.0;
pub const BOSS_THROW_HIT_RADIUS: f64 = 1.1;
pub const BOSS_THROW_SPLASH_RADIUS: f64 = 3.0;
pub const BOSS_THROW_SPLASH_DAMAGE: f64 = 18.0;
pub const BOSS_THROW_DEBRIS_NEAR: f64 = 25.0;
pub const BOSS_SUFFIX: &str = "_jefe";
/// `ZOMBIE_BOSSES`: nombre, cuerpo, habilidad, vida, velocidad y golpe de la ronda 1, y su tamaño
pub const BOSSES: [(&str, &str, &str, f64, f64, f64, f64); 6] = [("El Mohán", "zombi5", "slam", 2400.0, 7.4, 70.0, 1.7), ("La Patasola", "zombi2", "leap", 1800.0, 9.0, 60.0, 1.45), ("El Sombrerón", "zombi3", "summon", 2200.0, 7.8, 65.0, 1.55), ("La Madremonte", "zombi4", "regen", 2600.0, 7.6, 70.0, 1.6), ("El Silbón", "zombi6", "leap", 2000.0, 9.4, 75.0, 1.9), ("El Descabezado", "zombi7", "slam", 3000.0, 8.0, 85.0, 1.8)];
/// `costs`
pub const COSTS_MYSTERY_BOX: f64 = 950.0;
pub const COSTS_UPGRADE: f64 = 5000.0;
pub const COSTS_GRENADES: f64 = 400.0;
pub const COSTS_REVIVE: f64 = 2500.0;

/// `layout`
pub const LAYOUT_BARRIER_HEIGHT: f64 = 4.0;
pub const LAYOUT_BARRIER_THICKNESS: f64 = 0.5;
pub const LAYOUT_BUY_RANGE: f64 = 3.0;
/// `layout.barriers`: id, x y costo
pub const BARRIERS: [(&str, f64, f64); 4] = [("este", 24.0, 750.0), ("oeste", -24.0, 1000.0), ("lejano_este", 48.0, 1250.0), ("lejano_oeste", -48.0, 1250.0)];
/// `layout.wallWeapons`: id, arma, [x, z], costo y costo de su munición
pub const WALL_WEAPONS: [(&str, &str, [f64; 2], f64, f64); 6] = [("w_revolver", "revolver", [8.0, -17.6], 500.0, 250.0), ("w_smg", "smg", [-8.0, 17.6], 1000.0, 500.0), ("w_shotgun", "shotgun", [36.0, 17.6], 1200.0, 600.0), ("w_carbine", "assault_rifle", [-36.0, -17.6], 1500.0, 750.0), ("w_rifle", "rifle", [64.0, -17.6], 1800.0, 900.0), ("w_lmg", "lmg_m60", [-64.0, 17.6], 3000.0, 1500.0)];
pub const MYSTERY_BOX: [f64; 2] = [10.0, 30.4];
pub const UPGRADE_STATION: [f64; 2] = [64.0, 30.4];
pub const GRENADE_STATION: [f64; 2] = [-10.0, 30.4];
pub const REVIVE_STATION: [f64; 2] = [10.0, -30.4];
/// `layout.perkStations`: id, ventaja y [x, z]
pub const PERK_STATIONS: [(&str, &str, [f64; 2]); 3] = [("p_revive", "revive", [-10.0, -30.4]), ("p_health", "health", [40.0, -30.4]), ("p_damage", "damage", [-40.0, 30.4])];
pub const START_SPOTS: [[f64; 2]; 4] = [[-3.0, -24.0], [3.0, -24.0], [-3.0, 24.0], [3.0, 24.0]];
pub const SPAWN_Z: [f64; 2] = [-73.0, 73.0];
pub const SPAWN_X: [f64; 12] = [-66.0, -54.0, -42.0, -30.0, -18.0, -6.0, 6.0, 18.0, 30.0, 42.0, 54.0, 66.0];

/// `ZOMBIE_PERKS`
pub const PERK_HEALTH_COST: f64 = 2500.0;
pub const PERK_HEALTH_MAX_HP: f64 = 250.0;
pub const PERK_DAMAGE_COST: f64 = 2000.0;
pub const PERK_DAMAGE_DAMAGE_MULT: f64 = 1.5;
pub const PERK_REVIVE_COST: f64 = 1500.0;
pub const PERK_REVIVE_SOLO_COST: f64 = 500.0;
pub const PERK_REVIVE_SHIELD_MS: f64 = 2500.0;
/// `ZOMBIE_POWERUPS`: sus ids, en orden
pub const POWERUPS: [&str; 4] = ["maxAmmo", "instaKill", "doublePoints", "nuke"];
pub const POWERUP_MAX_AMMO_RESERVE: f64 = 150.0;
pub const POWERUP_INSTA_KILL_MS: f64 = 30000.0;
pub const POWERUP_DOUBLE_POINTS_MS: f64 = 30000.0;
pub const POWERUP_NUKE_POINTS: f64 = 400.0;
