//! Ajustes del Modo Zombie (`ZOMBIE_CONFIG` de `shared/zombieMode.js`). Generado por `tools/rust/hornearZombis.mjs`: no
//! se edita a mano.

use crate::zombis::{ArmaDePared, Barrera, Distribucion, Eje, Puesto};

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
pub const CLIMB_MIN_HEIGHT: f64 = 1.3;
pub const CLIMB_REACH: f64 = 3.0;
pub const CLIMB_FAR: f64 = 12.0;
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
pub const CHARACTERS: [&str; 23] = ["zombi1", "zombi2", "zombi3", "zombi4", "zombi5", "zombi6", "zombi7", "zombi_ejecutivo", "zombi_terror", "zombi_enfermera", "zombi_errante", "zombi_fauces", "zombi_espectro", "zombi_segador", "zombi_doctor", "zombi_caminante", "zombi_desposada", "zombi_policia", "zombi_hongo", "zombi_primero", "zombi_grimfang", "zombi_acechador", "zombi_criatura"];
pub const BOX_WEAPONS: [&str; 8] = ["revolver", "shotgun", "smg", "assault_rifle", "rifle", "sniper", "lmg_m60", "rocket_launcher"];
/// `ZOMBIE_BEASTS`: cuerpos de cuatro patas: id, escala del cuerpo que recibe los tiros, y por cuánto van su rapidez, vida y golpe
pub const BEASTS: [(&str, f64, f64, f64, f64); 3] = [("zombi_grimfang", 0.8, 1.35, 0.6, 0.75), ("zombi_acechador", 0.9, 1.25, 0.8, 0.9), ("zombi_criatura", 0.9, 1.2, 0.9, 1.0)];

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

/// `ZOMBIE_WALL`: los muros (barreras y cerca)
pub const LAYOUT_BARRIER_HEIGHT: f64 = 4.0;
pub const LAYOUT_BARRIER_THICKNESS: f64 = 0.5;
pub const LAYOUT_SEGMENT: f64 = 6.0;
pub const LAYOUT_BUY_RANGE: f64 = 3.0;
pub const LAYOUT_BLOCK_HEIGHT: f64 = 60.0;
/// `ZOMBIE_LAYOUTS`: la distribución de cada mapa, en el orden de `ZOMBIE_MAP_IDS`
pub const DISTRIBUCIONES: [Distribucion; 5] = [
    Distribucion {
        map_id: "pueblo_atomico",
        area: None,
        cerca: false,
        centro: [0.0, 0.0],
        barreras: &[Barrera { id: "este", nombre: "Barrera del Este", eje: Eje::X, en: 24.0, costo: 750.0 }, Barrera { id: "oeste", nombre: "Barrera del Oeste", eje: Eje::X, en: -24.0, costo: 1000.0 }, Barrera { id: "lejano_este", nombre: "Barrera del Lejano Este", eje: Eje::X, en: 48.0, costo: 1250.0 }, Barrera { id: "lejano_oeste", nombre: "Barrera del Lejano Oeste", eje: Eje::X, en: -48.0, costo: 1250.0 }],
        armas: &[ArmaDePared { id: "w_revolver", arma: "revolver", sitio: [8.0, -17.6], costo: 500.0, costo_municion: 250.0 }, ArmaDePared { id: "w_smg", arma: "smg", sitio: [-8.0, 17.6], costo: 1000.0, costo_municion: 500.0 }, ArmaDePared { id: "w_shotgun", arma: "shotgun", sitio: [36.0, 17.6], costo: 1200.0, costo_municion: 600.0 }, ArmaDePared { id: "w_carbine", arma: "assault_rifle", sitio: [-36.0, -17.6], costo: 1500.0, costo_municion: 750.0 }, ArmaDePared { id: "w_rifle", arma: "rifle", sitio: [64.0, -17.6], costo: 1800.0, costo_municion: 900.0 }, ArmaDePared { id: "w_lmg", arma: "lmg_m60", sitio: [-64.0, 17.6], costo: 3000.0, costo_municion: 1500.0 }],
        caja: [10.0, 30.4],
        ventajas: &[Puesto { id: "p_revive", ventaja: "revive", sitio: [-10.0, -30.4] }, Puesto { id: "p_health", ventaja: "health", sitio: [40.0, -30.4] }, Puesto { id: "p_damage", ventaja: "damage", sitio: [-40.0, 30.4] }],
        mejora: [64.0, 30.4],
        granadas: [-10.0, 30.4],
        revivir: [11.0, -30.5],
        salidas: &[[-3.0, -24.0], [3.0, -24.0], [-3.0, 24.0], [3.0, 24.0]],
    },
    Distribucion {
        map_id: "carguero",
        area: None,
        cerca: false,
        centro: [0.0, 4.0],
        barreras: &[Barrera { id: "proa", nombre: "Barrera de Proa", eje: Eje::Z, en: -22.0, costo: 750.0 }, Barrera { id: "popa", nombre: "Barrera de Popa", eje: Eje::Z, en: 22.0, costo: 1000.0 }, Barrera { id: "castillo_proa", nombre: "Barrera del Castillo de Proa", eje: Eje::Z, en: -42.0, costo: 1250.0 }, Barrera { id: "torre", nombre: "Barrera de la Torre", eje: Eje::Z, en: 46.0, costo: 1250.0 }],
        armas: &[ArmaDePared { id: "w_revolver", arma: "revolver", sitio: [-12.0, -10.0], costo: 500.0, costo_municion: 250.0 }, ArmaDePared { id: "w_smg", arma: "smg", sitio: [13.0, -12.0], costo: 1000.0, costo_municion: 500.0 }, ArmaDePared { id: "w_shotgun", arma: "shotgun", sitio: [-14.0, 30.0], costo: 1200.0, costo_municion: 600.0 }, ArmaDePared { id: "w_carbine", arma: "assault_rifle", sitio: [14.0, 30.0], costo: 1500.0, costo_municion: 750.0 }, ArmaDePared { id: "w_rifle", arma: "rifle", sitio: [-14.0, -30.0], costo: 1800.0, costo_municion: 900.0 }, ArmaDePared { id: "w_lmg", arma: "lmg_m60", sitio: [14.0, -30.0], costo: 3000.0, costo_municion: 1500.0 }],
        caja: [-12.0, 6.0],
        ventajas: &[Puesto { id: "p_revive", ventaja: "revive", sitio: [-6.0, -56.0] }, Puesto { id: "p_health", ventaja: "health", sitio: [6.0, -56.0] }, Puesto { id: "p_damage", ventaja: "damage", sitio: [0.0, 55.0] }],
        mejora: [-8.0, -48.0],
        granadas: [12.0, 6.0],
        revivir: [4.0, -20.0],
        salidas: &[[-8.0, 6.0], [8.0, 6.0], [-3.0, 6.0], [3.0, 6.0]],
    },
    Distribucion {
        map_id: "castillo_san_felipe",
        area: None,
        cerca: false,
        centro: [-18.0, -24.0],
        barreras: &[Barrera { id: "norte", nombre: "Barrera del Norte", eje: Eje::Z, en: -60.0, costo: 750.0 }, Barrera { id: "sur", nombre: "Barrera del Sur", eje: Eje::Z, en: 60.0, costo: 1000.0 }, Barrera { id: "lejano_norte", nombre: "Barrera del Lejano Norte", eje: Eje::Z, en: -120.0, costo: 1250.0 }, Barrera { id: "lejano_sur", nombre: "Barrera del Lejano Sur", eje: Eje::Z, en: 120.0, costo: 1250.0 }],
        armas: &[ArmaDePared { id: "w_revolver", arma: "revolver", sitio: [-27.0, -36.0], costo: 500.0, costo_municion: 250.0 }, ArmaDePared { id: "w_smg", arma: "smg", sitio: [-9.0, -12.0], costo: 1000.0, costo_municion: 500.0 }, ArmaDePared { id: "w_shotgun", arma: "shotgun", sitio: [0.0, -78.0], costo: 1200.0, costo_municion: 600.0 }, ArmaDePared { id: "w_carbine", arma: "assault_rifle", sitio: [6.0, -108.0], costo: 1500.0, costo_municion: 750.0 }, ArmaDePared { id: "w_rifle", arma: "rifle", sitio: [60.0, 42.0], costo: 1800.0, costo_municion: 900.0 }, ArmaDePared { id: "w_lmg", arma: "lmg_m60", sitio: [0.0, 66.0], costo: 3000.0, costo_municion: 1500.0 }],
        caja: [-12.0, -54.0],
        ventajas: &[Puesto { id: "p_revive", ventaja: "revive", sitio: [-27.0, -18.0] }, Puesto { id: "p_health", ventaja: "health", sitio: [-39.0, 72.0] }, Puesto { id: "p_damage", ventaja: "damage", sitio: [6.0, 126.0] }],
        mejora: [18.0, -126.0],
        granadas: [0.0, -54.0],
        revivir: [-21.0, -42.0],
        salidas: &[[-24.0, -27.0], [-12.0, -27.0], [-24.0, -21.0], [-12.0, -21.0]],
    },
    Distribucion {
        map_id: "cocora",
        area: Some([20.0, 200.0, -60.0, 84.0]),
        cerca: true,
        centro: [124.0, 12.0],
        barreras: &[Barrera { id: "oeste", nombre: "Barrera del Oeste", eje: Eje::X, en: 96.0, costo: 750.0 }, Barrera { id: "este", nombre: "Barrera del Este", eje: Eje::X, en: 152.0, costo: 1000.0 }, Barrera { id: "plaza", nombre: "Barrera de la Plaza", eje: Eje::X, en: 48.0, costo: 1250.0 }],
        armas: &[ArmaDePared { id: "w_revolver", arma: "revolver", sitio: [106.5, 10.0], costo: 500.0, costo_municion: 250.0 }, ArmaDePared { id: "w_smg", arma: "smg", sitio: [136.0, 15.0], costo: 1000.0, costo_municion: 500.0 }, ArmaDePared { id: "w_shotgun", arma: "shotgun", sitio: [160.0, 9.0], costo: 1200.0, costo_municion: 600.0 }, ArmaDePared { id: "w_carbine", arma: "assault_rifle", sitio: [172.0, 15.0], costo: 1500.0, costo_municion: 750.0 }, ArmaDePared { id: "w_rifle", arma: "rifle", sitio: [88.0, 9.0], costo: 1800.0, costo_municion: 900.0 }, ArmaDePared { id: "w_lmg", arma: "lmg_m60", sitio: [77.0, 15.0], costo: 3000.0, costo_municion: 1500.0 }],
        caja: [144.0, 15.0],
        ventajas: &[Puesto { id: "p_revive", ventaja: "revive", sitio: [100.0, 15.0] }, Puesto { id: "p_health", ventaja: "health", sitio: [184.0, 12.0] }, Puesto { id: "p_damage", ventaja: "damage", sitio: [70.0, -30.0] }],
        mejora: [30.0, 40.0],
        granadas: [110.0, 15.0],
        revivir: [130.0, 9.0],
        salidas: &[[118.0, 11.0], [124.0, 11.0], [118.0, 13.0], [124.0, 13.0]],
    },
    Distribucion {
        map_id: "malecon_rio",
        area: Some([-190.0, -30.0, 250.0, 410.0]),
        cerca: true,
        centro: [-110.0, 330.0],
        barreras: &[Barrera { id: "oeste", nombre: "Barrera del Oeste", eje: Eje::X, en: -140.0, costo: 750.0 }, Barrera { id: "este", nombre: "Barrera del Este", eje: Eje::X, en: -80.0, costo: 1000.0 }, Barrera { id: "norte", nombre: "Barrera del Norte", eje: Eje::Z, en: 290.0, costo: 1250.0 }, Barrera { id: "sur", nombre: "Barrera del Sur", eje: Eje::Z, en: 370.0, costo: 1250.0 }],
        armas: &[ArmaDePared { id: "w_revolver", arma: "revolver", sitio: [-130.0, 310.0], costo: 500.0, costo_municion: 250.0 }, ArmaDePared { id: "w_smg", arma: "smg", sitio: [-90.0, 350.0], costo: 1000.0, costo_municion: 500.0 }, ArmaDePared { id: "w_shotgun", arma: "shotgun", sitio: [-59.5, 331.0], costo: 1200.0, costo_municion: 600.0 }, ArmaDePared { id: "w_carbine", arma: "assault_rifle", sitio: [-160.0, 330.0], costo: 1500.0, costo_municion: 750.0 }, ArmaDePared { id: "w_rifle", arma: "rifle", sitio: [-110.0, 270.0], costo: 1800.0, costo_municion: 900.0 }, ArmaDePared { id: "w_lmg", arma: "lmg_m60", sitio: [-110.0, 390.0], costo: 3000.0, costo_municion: 1500.0 }],
        caja: [-100.0, 321.0],
        ventajas: &[Puesto { id: "p_revive", ventaja: "revive", sitio: [-125.5, 337.5] }, Puesto { id: "p_health", ventaja: "health", sitio: [-50.0, 360.0] }, Puesto { id: "p_damage", ventaja: "damage", sitio: [-170.0, 300.0] }],
        mejora: [-60.0, 270.0],
        granadas: [-120.0, 320.0],
        revivir: [-100.0, 340.0],
        salidas: &[[-113.0, 327.0], [-107.0, 327.0], [-113.0, 333.0], [-107.0, 333.0]],
    },
];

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
