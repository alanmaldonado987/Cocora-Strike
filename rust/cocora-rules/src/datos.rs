//! Datos de las reglas de combate horneados desde `shared/`: `config.js`, `hitbox.js`, `reloadPlan.js`, `sights.js`,
//! `suppressor.js`, `weaponVariants.js`, `weaponGroups.js`, `heavyFlight.js`, `drones.js`, `teamMode.js` y
//! `resurgenceMode.js`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con `node tools/rust/hornearReglas.mjs` (el CI lo comprueba con
//! `--comprobar`).

use crate::bandera::ConfigBandera;
use crate::arma::{Arma, Botin, DisparoAlterno, EstiloRecarga, Explosivo, RecargaArma, TipoAlterno, Zona};
use crate::bots::NivelBot;
use crate::carrera::ConfigCarrera;
use crate::dron::ArmaHalcon;
use crate::equipos::ConfigEquipos;
use crate::melee::{Paso, Perfil};
use crate::fauna::{Conducta, Especie};
use crate::resurgimiento::ConfigResurgimiento;
use crate::vuelo::PerfilCohete;

/// `WEAPONS`, en su orden
pub const ARMAS: [Arma; 20] = [
    Arma { id: "fists", slot: 1.0, mag_size: 0.0, fire_rate_ms: 420.0, damage: 38.0, headshot_mult: 1.5, reload_ms: 0.0, range: 2.7, spread: 0.02, pellets: 1.0, move_speed_mult: 1.04, automatica: false, armor_pen: Some(1.0), pen_power: Some(0.0), draw_ms: Some(240.0), door_damage: Some(45.0), armored_immune: true, start_ammo: None, muzzle_velocity: None, bullet_gravity: None, zero_range: None, falloff_start: None, falloff_end: None, min_damage_mult: None, burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "pistol", slot: 2.0, mag_size: 15.0, fire_rate_ms: 210.0, damage: 27.0, headshot_mult: 1.85, reload_ms: 1050.0, range: 115.0, spread: 0.01, pellets: 1.0, move_speed_mult: 1.02, automatica: false, armor_pen: Some(0.15), pen_power: Some(0.0), draw_ms: Some(260.0), door_damage: None, armored_immune: false, start_ammo: Some(30.0), muzzle_velocity: Some(295.0), bullet_gravity: Some(13.2), zero_range: Some(25.0), falloff_start: Some(18.0), falloff_end: Some(65.0), min_damage_mult: Some(0.58), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "revolver", slot: 2.0, mag_size: 6.0, fire_rate_ms: 430.0, damage: 44.0, headshot_mult: 2.28, reload_ms: 1680.0, range: 145.0, spread: 0.006, pellets: 1.0, move_speed_mult: 1.01, automatica: false, armor_pen: Some(0.35), pen_power: Some(1.0), draw_ms: Some(340.0), door_damage: None, armored_immune: false, start_ammo: Some(18.0), muzzle_velocity: Some(390.0), bullet_gravity: Some(13.2), zero_range: Some(35.0), falloff_start: Some(25.0), falloff_end: Some(85.0), min_damage_mult: Some(0.62), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "shotgun", slot: 3.0, mag_size: 6.0, fire_rate_ms: 780.0, damage: 13.5, headshot_mult: 1.35, reload_ms: 1950.0, range: 42.0, spread: 0.076, pellets: 9.0, move_speed_mult: 0.98, automatica: false, armor_pen: Some(0.12), pen_power: Some(0.0), draw_ms: Some(460.0), door_damage: None, armored_immune: false, start_ammo: Some(18.0), muzzle_velocity: Some(330.0), bullet_gravity: Some(14.5), zero_range: Some(15.0), falloff_start: Some(7.0), falloff_end: Some(28.0), min_damage_mult: Some(0.22), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "smg", slot: 3.0, mag_size: 32.0, fire_rate_ms: 75.0, damage: 16.0, headshot_mult: 1.75, reload_ms: 1320.0, range: 95.0, spread: 0.026, pellets: 1.0, move_speed_mult: 1.06, automatica: true, armor_pen: Some(0.18), pen_power: Some(1.0), draw_ms: Some(340.0), door_damage: None, armored_immune: false, start_ammo: Some(64.0), muzzle_velocity: Some(360.0), bullet_gravity: Some(13.2), zero_range: Some(35.0), falloff_start: Some(20.0), falloff_end: Some(68.0), min_damage_mult: Some(0.58), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "assault_rifle", slot: 3.0, mag_size: 30.0, fire_rate_ms: 100.0, damage: 19.0, headshot_mult: 1.95, reload_ms: 1560.0, range: 265.0, spread: 0.0095, pellets: 1.0, move_speed_mult: 0.98, automatica: true, armor_pen: Some(0.38), pen_power: Some(2.0), draw_ms: Some(450.0), door_damage: None, armored_immune: false, start_ammo: Some(60.0), muzzle_velocity: Some(740.0), bullet_gravity: Some(13.2), zero_range: Some(100.0), falloff_start: Some(55.0), falloff_end: Some(195.0), min_damage_mult: Some(0.74), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "rifle", slot: 3.0, mag_size: 30.0, fire_rate_ms: 150.0, damage: 24.0, headshot_mult: 2.1, reload_ms: 1720.0, range: 250.0, spread: 0.013, pellets: 1.0, move_speed_mult: 0.97, automatica: true, armor_pen: Some(0.46), pen_power: Some(3.0), draw_ms: Some(500.0), door_damage: None, armored_immune: false, start_ammo: Some(60.0), muzzle_velocity: Some(610.0), bullet_gravity: Some(13.2), zero_range: Some(100.0), falloff_start: Some(50.0), falloff_end: Some(185.0), min_damage_mult: Some(0.76), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "sniper", slot: 3.0, mag_size: 5.0, fire_rate_ms: 900.0, damage: 68.0, headshot_mult: 2.35, reload_ms: 2250.0, range: 540.0, spread: 0.0015, pellets: 1.0, move_speed_mult: 0.93, automatica: false, armor_pen: Some(0.65), pen_power: Some(4.0), draw_ms: Some(680.0), door_damage: None, armored_immune: false, start_ammo: Some(15.0), muzzle_velocity: Some(860.0), bullet_gravity: Some(12.5), zero_range: Some(150.0), falloff_start: Some(120.0), falloff_end: Some(480.0), min_damage_mult: Some(0.88), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "sawed_off", slot: 2.0, mag_size: 2.0, fire_rate_ms: 260.0, damage: 10.0, headshot_mult: 1.25, reload_ms: 1700.0, range: 24.0, spread: 0.16, pellets: 10.0, move_speed_mult: 1.02, automatica: false, armor_pen: Some(0.1), pen_power: Some(0.0), draw_ms: Some(380.0), door_damage: None, armored_immune: false, start_ammo: Some(12.0), muzzle_velocity: Some(310.0), bullet_gravity: Some(14.5), zero_range: Some(12.0), falloff_start: Some(4.0), falloff_end: Some(16.0), min_damage_mult: Some(0.15), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "burst_pistol", slot: 2.0, mag_size: 18.0, fire_rate_ms: 300.0, damage: 17.0, headshot_mult: 1.55, reload_ms: 1150.0, range: 100.0, spread: 0.012, pellets: 1.0, move_speed_mult: 1.02, automatica: false, armor_pen: Some(0.16), pen_power: Some(0.0), draw_ms: Some(280.0), door_damage: None, armored_immune: false, start_ammo: Some(36.0), muzzle_velocity: Some(300.0), bullet_gravity: Some(13.2), zero_range: Some(25.0), falloff_start: Some(18.0), falloff_end: Some(62.0), min_damage_mult: Some(0.58), burst: Some(3.0), burst_interval_ms: Some(60.0), alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "rapid_pistol", slot: 2.0, mag_size: 21.0, fire_rate_ms: 240.0, damage: 13.0, headshot_mult: 1.4, reload_ms: 1100.0, range: 70.0, spread: 0.02, pellets: 1.0, move_speed_mult: 1.04, automatica: true, armor_pen: Some(0.12), pen_power: Some(0.0), draw_ms: Some(250.0), door_damage: None, armored_immune: false, start_ammo: Some(42.0), muzzle_velocity: Some(285.0), bullet_gravity: Some(13.2), zero_range: Some(20.0), falloff_start: Some(14.0), falloff_end: Some(45.0), min_damage_mult: Some(0.52), burst: None, burst_interval_ms: None, alt_fire: Some(DisparoAlterno { kind: TipoAlterno::Triangulo, pellets: 3.0, spread_rad: 0.045, fire_rate_ms: 520.0 }), deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "burst_rifle", slot: 3.0, mag_size: 32.0, fire_rate_ms: 360.0, damage: 17.0, headshot_mult: 1.6, reload_ms: 1650.0, range: 270.0, spread: 0.008, pellets: 1.0, move_speed_mult: 0.97, automatica: false, armor_pen: Some(0.38), pen_power: Some(2.0), draw_ms: Some(450.0), door_damage: None, armored_immune: false, start_ammo: Some(64.0), muzzle_velocity: Some(730.0), bullet_gravity: Some(13.2), zero_range: Some(100.0), falloff_start: Some(60.0), falloff_end: Some(205.0), min_damage_mult: Some(0.74), burst: Some(4.0), burst_interval_ms: Some(65.0), alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "battle_rifle", slot: 3.0, mag_size: 20.0, fire_rate_ms: 290.0, damage: 40.0, headshot_mult: 1.7, reload_ms: 1950.0, range: 330.0, spread: 0.006, pellets: 1.0, move_speed_mult: 0.95, automatica: false, armor_pen: Some(0.5), pen_power: Some(3.0), draw_ms: Some(520.0), door_damage: None, armored_immune: false, start_ammo: Some(40.0), muzzle_velocity: Some(680.0), bullet_gravity: Some(13.2), zero_range: Some(100.0), falloff_start: Some(80.0), falloff_end: Some(290.0), min_damage_mult: Some(0.78), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "drum_shotgun", slot: 3.0, mag_size: 12.0, fire_rate_ms: 250.0, damage: 8.0, headshot_mult: 1.3, reload_ms: 2700.0, range: 36.0, spread: 0.085, pellets: 8.0, move_speed_mult: 0.95, automatica: true, armor_pen: Some(0.12), pen_power: Some(0.0), draw_ms: Some(560.0), door_damage: None, armored_immune: false, start_ammo: Some(24.0), muzzle_velocity: Some(320.0), bullet_gravity: Some(14.5), zero_range: Some(15.0), falloff_start: Some(6.0), falloff_end: Some(25.0), min_damage_mult: Some(0.22), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "heavy_sniper", slot: 3.0, mag_size: 3.0, fire_rate_ms: 1900.0, damage: 115.0, headshot_mult: 1.6, reload_ms: 3300.0, range: 620.0, spread: 0.0015, pellets: 1.0, move_speed_mult: 0.86, automatica: false, armor_pen: Some(0.75), pen_power: Some(5.0), draw_ms: Some(780.0), door_damage: None, armored_immune: false, start_ammo: Some(9.0), muzzle_velocity: Some(820.0), bullet_gravity: Some(12.5), zero_range: Some(150.0), falloff_start: Some(140.0), falloff_end: Some(560.0), min_damage_mult: Some(0.92), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "lmg_m60", slot: 3.0, mag_size: 100.0, fire_rate_ms: 92.0, damage: 17.5, headshot_mult: 1.85, reload_ms: 4200.0, range: 260.0, spread: 0.022, pellets: 1.0, move_speed_mult: 0.84, automatica: true, armor_pen: Some(0.38), pen_power: Some(2.0), draw_ms: Some(780.0), door_damage: None, armored_immune: false, start_ammo: Some(100.0), muzzle_velocity: Some(720.0), bullet_gravity: Some(13.2), zero_range: Some(100.0), falloff_start: Some(55.0), falloff_end: Some(190.0), min_damage_mult: Some(0.72), burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "hmg_m2", slot: 3.0, mag_size: 50.0, fire_rate_ms: 150.0, damage: 36.0, headshot_mult: 1.9, reload_ms: 5200.0, range: 340.0, spread: 0.028, pellets: 1.0, move_speed_mult: 0.72, automatica: true, armor_pen: Some(0.72), pen_power: Some(5.0), draw_ms: Some(950.0), door_damage: None, armored_immune: false, start_ammo: Some(50.0), muzzle_velocity: Some(810.0), bullet_gravity: Some(12.5), zero_range: Some(150.0), falloff_start: Some(90.0), falloff_end: Some(320.0), min_damage_mult: Some(0.82), burst: None, burst_interval_ms: None, alt_fire: None, deploy: Some("tripod"), house_chunk_damage: Some(14.0), own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false },
    Arma { id: "rocket_launcher", slot: 3.0, mag_size: 1.0, fire_rate_ms: 1200.0, damage: 0.0, headshot_mult: 1.0, reload_ms: 2600.0, range: 220.0, spread: 0.004, pellets: 1.0, move_speed_mult: 0.86, automatica: false, armor_pen: None, pen_power: None, draw_ms: Some(850.0), door_damage: None, armored_immune: false, start_ammo: Some(3.0), muzzle_velocity: None, bullet_gravity: None, zero_range: None, falloff_start: None, falloff_end: None, min_damage_mult: None, burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: true, projectile: Some("rocket"), lock_on: false, min_range: None, throwable: false },
    Arma { id: "javelin", slot: 3.0, mag_size: 1.0, fire_rate_ms: 2000.0, damage: 0.0, headshot_mult: 1.0, reload_ms: 3400.0, range: 320.0, spread: 0.0, pellets: 1.0, move_speed_mult: 0.8, automatica: false, armor_pen: None, pen_power: None, draw_ms: Some(950.0), door_damage: None, armored_immune: false, start_ammo: Some(2.0), muzzle_velocity: None, bullet_gravity: None, zero_range: None, falloff_start: None, falloff_end: None, min_damage_mult: None, burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: true, projectile: Some("javelin"), lock_on: true, min_range: Some(18.0), throwable: false },
    Arma { id: "throwable", slot: 5.0, mag_size: 0.0, fire_rate_ms: 900.0, damage: 0.0, headshot_mult: 1.0, reload_ms: 0.0, range: 40.0, spread: 0.0, pellets: 1.0, move_speed_mult: 1.0, automatica: false, armor_pen: None, pen_power: None, draw_ms: None, door_damage: None, armored_immune: false, start_ammo: None, muzzle_velocity: None, bullet_gravity: None, zero_range: None, falloff_start: None, falloff_end: None, min_damage_mult: None, burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: None, own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: true },
];
/// `EXPLOSIVES`, en su orden
pub const EXPLOSIVOS: [(&str, Explosivo); 12] = [
    ("v2:granada-fragmentacion", Explosivo { kind: "frag", fuse_ms: Some(3000.0), radius: 6.5, damage: 110.0, throw_speed: Some(19.0), max_carry: Some(4.0), bounce: true, stun_ms: None, duration_ms: None, place: None, remote: false, vehicle_damage: None, place_reach: None, max_planted: None, bot_fuse_ms: None, dps: None, impact: false, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: None, gravity: None, guided: false, apex_height: None }),
    ("v2:granada-aturdidora", Explosivo { kind: "stun", fuse_ms: Some(1800.0), radius: 10.0, damage: 0.0, throw_speed: Some(19.0), max_carry: Some(3.0), bounce: true, stun_ms: Some(3200.0), duration_ms: None, place: None, remote: false, vehicle_damage: None, place_reach: None, max_planted: None, bot_fuse_ms: None, dps: None, impact: false, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: None, gravity: None, guided: false, apex_height: None }),
    ("v2:granada-humo", Explosivo { kind: "smoke", fuse_ms: Some(1500.0), radius: 7.5, damage: 0.0, throw_speed: Some(18.0), max_carry: Some(3.0), bounce: true, stun_ms: None, duration_ms: Some(16000.0), place: None, remote: false, vehicle_damage: None, place_reach: None, max_planted: None, bot_fuse_ms: None, dps: None, impact: false, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: None, gravity: None, guided: false, apex_height: None }),
    ("v2:bomba-tubo", Explosivo { kind: "frag", fuse_ms: Some(5000.0), radius: 7.5, damage: 125.0, throw_speed: Some(15.0), max_carry: Some(2.0), bounce: true, stun_ms: None, duration_ms: None, place: None, remote: false, vehicle_damage: None, place_reach: None, max_planted: None, bot_fuse_ms: None, dps: None, impact: false, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: None, gravity: None, guided: false, apex_height: None }),
    ("v2:bomba-mochila", Explosivo { kind: "frag", fuse_ms: None, radius: 9.0, damage: 165.0, throw_speed: Some(8.0), max_carry: Some(2.0), bounce: false, stun_ms: None, duration_ms: None, place: Some("c4"), remote: true, vehicle_damage: Some(1600.0), place_reach: Some(2.3), max_planted: Some(3.0), bot_fuse_ms: Some(2500.0), dps: None, impact: false, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: None, gravity: None, guided: false, apex_height: None }),
    ("v2:molotov", Explosivo { kind: "fire", fuse_ms: Some(6000.0), radius: 4.0, damage: 0.0, throw_speed: Some(17.0), max_carry: Some(3.0), bounce: false, stun_ms: None, duration_ms: Some(7000.0), place: None, remote: false, vehicle_damage: None, place_reach: None, max_planted: None, bot_fuse_ms: None, dps: Some(14.0), impact: true, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: None, gravity: None, guided: false, apex_height: None }),
    ("glb:landmine", Explosivo { kind: "mine", fuse_ms: Some(0.0), radius: 6.0, damage: 135.0, throw_speed: None, max_carry: Some(2.0), bounce: false, stun_ms: None, duration_ms: None, place: Some("claymore"), remote: false, vehicle_damage: Some(450.0), place_reach: None, max_planted: Some(2.0), bot_fuse_ms: None, dps: None, impact: false, cone_deg: Some(60.0), back_radius: Some(1.5), back_damage: Some(40.0), arm_ms: Some(1500.0), sensor_len: Some(3.5), sensor_height: Some(0.17), speed: None, gravity: None, guided: false, apex_height: None }),
    ("rocket", Explosivo { kind: "frag", fuse_ms: Some(6000.0), radius: 5.5, damage: 130.0, throw_speed: None, max_carry: None, bounce: false, stun_ms: None, duration_ms: None, place: None, remote: false, vehicle_damage: Some(1000.0), place_reach: None, max_planted: None, bot_fuse_ms: None, dps: None, impact: true, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: Some(58.0), gravity: Some(1.5), guided: false, apex_height: None }),
    ("uav_missile", Explosivo { kind: "frag", fuse_ms: Some(15000.0), radius: 6.5, damage: 150.0, throw_speed: None, max_carry: None, bounce: false, stun_ms: None, duration_ms: None, place: None, remote: false, vehicle_damage: Some(1500.0), place_reach: None, max_planted: None, bot_fuse_ms: None, dps: None, impact: true, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: Some(85.0), gravity: None, guided: true, apex_height: None }),
    ("uav_gbu12", Explosivo { kind: "frag", fuse_ms: Some(15000.0), radius: 9.5, damage: 210.0, throw_speed: None, max_carry: None, bounce: false, stun_ms: None, duration_ms: None, place: None, remote: false, vehicle_damage: Some(2600.0), place_reach: None, max_planted: None, bot_fuse_ms: None, dps: None, impact: true, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: Some(55.0), gravity: None, guided: true, apex_height: None }),
    ("uav_bt500", Explosivo { kind: "frag", fuse_ms: Some(15000.0), radius: 16.0, damage: 260.0, throw_speed: None, max_carry: None, bounce: false, stun_ms: None, duration_ms: None, place: None, remote: false, vehicle_damage: Some(5200.0), place_reach: None, max_planted: None, bot_fuse_ms: None, dps: None, impact: true, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: Some(45.0), gravity: None, guided: true, apex_height: None }),
    ("javelin", Explosivo { kind: "frag", fuse_ms: Some(16000.0), radius: 8.0, damage: 160.0, throw_speed: None, max_carry: None, bounce: false, stun_ms: None, duration_ms: None, place: None, remote: false, vehicle_damage: Some(3000.0), place_reach: None, max_planted: None, bot_fuse_ms: None, dps: None, impact: true, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: Some(44.0), gravity: None, guided: true, apex_height: Some(42.0) }),
];
/// `LOOT_TYPES`, en su orden
pub const TIPOS_BOTIN: [(&str, Botin); 40] = [
    ("pistol", Botin { id: "pistol", label: "Pistola Makarov PM", pickup_radius: 1.65, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("revolver", Botin { id: "revolver", label: "Revólver .357 Magnum", pickup_radius: 1.68, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("shotgun", Botin { id: "shotgun", label: "Escopeta de Corredera 870", pickup_radius: 1.75, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("smg", Botin { id: "smg", label: "Subfusil HK MP5", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("assault_rifle", Botin { id: "assault_rifle", label: "Carabina M4A1", pickup_radius: 1.75, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("rifle", Botin { id: "rifle", label: "Fusil AK-47", pickup_radius: 1.75, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("sniper", Botin { id: "sniper", label: "Francotirador AWM .338", pickup_radius: 1.8, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("lmg_m60", Botin { id: "lmg_m60", label: "Ametralladora M249", pickup_radius: 1.9, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("hmg_m2", Botin { id: "hmg_m2", label: "Ametralladora M2 .50", pickup_radius: 2.0, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("rocket_launcher", Botin { id: "rocket_launcher", label: "Lanzacohetes RPG-7", pickup_radius: 1.9, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("javelin", Botin { id: "javelin", label: "Lanzamisiles Javelin", pickup_radius: 1.9, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("sawed_off", Botin { id: "sawed_off", label: "Escopeta recortada de doble cañón", pickup_radius: 1.68, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("burst_pistol", Botin { id: "burst_pistol", label: "Pistola de ráfagas", pickup_radius: 1.65, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("rapid_pistol", Botin { id: "rapid_pistol", label: "Pistola rápida", pickup_radius: 1.65, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("burst_rifle", Botin { id: "burst_rifle", label: "Fusil de ráfagas bullpup", pickup_radius: 1.75, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("battle_rifle", Botin { id: "battle_rifle", label: "Fusil de infantería 7.62", pickup_radius: 1.8, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("drum_shotgun", Botin { id: "drum_shotgun", label: "Escopeta automática de tambor", pickup_radius: 1.8, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("heavy_sniper", Botin { id: "heavy_sniper", label: "Francotirador pesado .50", pickup_radius: 1.9, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("throwable", Botin { id: "throwable", label: "Explosivo", pickup_radius: 1.75, auto_pickup: true, amount: None, heal: None, sight: None }),
    ("melee", Botin { id: "melee", label: "Arma blanca", pickup_radius: 1.65, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("ammo", Botin { id: "ammo", label: "Caja de Munición (+36)", pickup_radius: 1.75, auto_pickup: true, amount: Some(36.0), heal: None, sight: None }),
    ("medkit", Botin { id: "medkit", label: "Botiquín (+50 HP)", pickup_radius: 1.75, auto_pickup: true, amount: None, heal: Some(50.0), sight: None }),
    ("bandage", Botin { id: "bandage", label: "Vendas Rápidas (+20 HP)", pickup_radius: 1.7, auto_pickup: true, amount: None, heal: Some(20.0), sight: None }),
    ("drink", Botin { id: "drink", label: "Bebida", pickup_radius: 1.7, auto_pickup: true, amount: None, heal: None, sight: None }),
    ("armor", Botin { id: "armor", label: "Blindaje (100 %)", pickup_radius: 1.8, auto_pickup: true, amount: None, heal: None, sight: None }),
    ("shield", Botin { id: "shield", label: "Escudo antidisturbios", pickup_radius: 1.9, auto_pickup: true, amount: None, heal: None, sight: None }),
    ("crate", Botin { id: "crate", label: "Caja militar", pickup_radius: 2.4, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("gift", Botin { id: "gift", label: "Regalo", pickup_radius: 2.2, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("drone_atlas", Botin { id: "drone_atlas", label: "Dron Atlas X1", pickup_radius: 2.0, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("drone_halcon", Botin { id: "drone_halcon", label: "Halcón MQ-X (mando)", pickup_radius: 2.0, auto_pickup: false, amount: None, heal: None, sight: None }),
    ("sight_red_dot", Botin { id: "sight_red_dot", label: "Mira de punto rojo", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: Some("red_dot") }),
    ("sight_reflex", Botin { id: "sight_reflex", label: "Mira réflex (círculo rojo)", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: Some("reflex") }),
    ("sight_holo", Botin { id: "sight_holo", label: "Mira holográfica 1.25x", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: Some("holo") }),
    ("sight_x1_5", Botin { id: "sight_x1_5", label: "Mira telescópica 1.5x", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: Some("x1_5") }),
    ("sight_x2", Botin { id: "sight_x2", label: "Mira telescópica 2x", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: Some("x2") }),
    ("sight_x2_5", Botin { id: "sight_x2_5", label: "Mira telescópica 2.5x", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: Some("x2_5") }),
    ("sight_x3", Botin { id: "sight_x3", label: "Mira telescópica 3x", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: Some("x3") }),
    ("sight_x4", Botin { id: "sight_x4", label: "Mira telescópica 4x", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: Some("x4") }),
    ("sight_night", Botin { id: "sight_night", label: "Mira de visión nocturna 3x", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: Some("night") }),
    ("suppressor", Botin { id: "suppressor", label: "Silenciador", pickup_radius: 1.7, auto_pickup: false, amount: None, heal: None, sight: None }),
];
/// `WEAPON_SLOTS`
pub const RANURAS_ARMAS: [&str; 19] = ["pistol", "revolver", "shotgun", "smg", "assault_rifle", "rifle", "sniper", "sawed_off", "burst_pistol", "rapid_pistol", "burst_rifle", "battle_rifle", "drum_shotgun", "heavy_sniper", "lmg_m60", "hmg_m2", "rocket_launcher", "javelin", "throwable"];
/// `ONE_HAND_WEAPON_IDS` (`weaponGroups.js`)
pub const ARMAS_UNA_MANO: [&str; 5] = ["pistol", "revolver", "sawed_off", "burst_pistol", "rapid_pistol"];
/// `TWO_HAND_WEAPON_IDS` (`weaponGroups.js`)
pub const ARMAS_DOS_MANOS: [&str; 13] = ["shotgun", "smg", "assault_rifle", "rifle", "sniper", "burst_rifle", "battle_rifle", "drum_shotgun", "heavy_sniper", "lmg_m60", "hmg_m2", "rocket_launcher", "javelin"];
/// `SUPPRESSIBLE_WEAPONS` (`suppressor.js`)
pub const ARMAS_CON_ROSCA: [&str; 2] = ["pistol", "smg"];
/// `EXPLOSIVE_GRAVITY`
pub const EXPLOSIVE_GRAVITY: f64 = 16.0;
/// `BALLISTICS_CONFIG.gravityScale`
pub const GRAVITY_SCALE: f64 = 1.0;
/// `BLAST_ENV_CONFIG`
pub mod blast_env_config {
    pub const DOOR_RADIUS_MULT: f64 = 1.25;
    pub const DOOR_DAMAGE_MULT: f64 = 2.2;
    pub const BURN_MS: f64 = 2500.0;
    pub const BURN_DPS: f64 = 6.0;
    pub const FIRE_DOOR_DPS: f64 = 22.0;
}
/// `FALL_DAMAGE_CONFIG`
pub mod fall_damage_config {
    pub const SAFE_FALL_HEIGHT: f64 = 4.5;
    pub const SEVERE_FALL_HEIGHT: f64 = 16.0;
    pub const MIN_FALL_DAMAGE: f64 = 5.0;
    pub const MAX_PROGRESSIVE_DAMAGE: f64 = 50.0;
    pub const LETHAL_DAMAGE: f64 = 100.0;
}
/// `HEAL_CONFIG.durationMs`
pub const HEAL_DURATION_MS: f64 = 2000.0;
/// `HEAL_CONFIG.durationByItem`
pub const HEAL_DURATION_BY_ITEM: [(&str, f64); 2] = [("bandage", 3000.0), ("medkit", 4000.0)];
/// `ARMING_CONFIG`: metros hasta que se arma la espoleta
pub const ARMING_M: [(&str, f64); 2] = [("rocket", 5.0), ("javelin", 8.0)];
/// Zona y `[x1, y1, z1, x2, y2, z2, radio]` de cada cápsula
pub type Capsula = (Zona, [f64; 7]);
/// `HITBOX_POSES`
pub const POSTURAS: [(&str, &[Capsula]); 32] = [
    ("stand", &[(Zona::Cabeza, [0.0, 1.52, 0.04, 0.0, 1.66, 0.07, 0.13]), (Zona::Pecho, [0.0, 1.1, -0.03, 0.0, 1.28, 0.0, 0.19]), (Zona::Pecho, [-0.13, 1.32, -0.02, 0.13, 1.32, 0.06, 0.1]), (Zona::Abdomen, [0.0, 0.92, -0.03, 0.0, 1.04, -0.03, 0.17]), (Zona::Brazo, [0.19, 1.33, 0.1, 0.13, 1.12, 0.21, 0.07]), (Zona::Brazo, [0.13, 1.12, 0.21, -0.02, 1.2, 0.38, 0.06]), (Zona::Brazo, [-0.19, 1.33, -0.04, -0.33, 1.15, 0.0, 0.07]), (Zona::Brazo, [-0.33, 1.15, 0.0, -0.22, 1.27, 0.18, 0.06]), (Zona::Pierna, [0.07, 0.84, 0.03, 0.01, 0.53, 0.2, 0.1]), (Zona::Pierna, [0.01, 0.53, 0.2, 0.08, 0.08, 0.24, 0.08]), (Zona::Pierna, [-0.08, 0.84, -0.07, -0.17, 0.49, -0.11, 0.1]), (Zona::Pierna, [-0.17, 0.49, -0.11, -0.06, 0.1, -0.25, 0.08])]),
    ("walk", &[(Zona::Cabeza, [0.0, 1.52, 0.04, 0.0, 1.66, 0.07, 0.13]), (Zona::Pecho, [0.0, 1.1, -0.03, 0.0, 1.28, 0.0, 0.19]), (Zona::Pecho, [-0.13, 1.32, -0.02, 0.13, 1.32, 0.06, 0.1]), (Zona::Abdomen, [0.0, 0.92, -0.03, 0.0, 1.04, -0.03, 0.17]), (Zona::Brazo, [0.19, 1.33, 0.1, 0.13, 1.12, 0.21, 0.07]), (Zona::Brazo, [0.13, 1.12, 0.21, -0.02, 1.2, 0.38, 0.06]), (Zona::Brazo, [-0.19, 1.33, -0.04, -0.33, 1.15, 0.0, 0.07]), (Zona::Brazo, [-0.33, 1.15, 0.0, -0.22, 1.27, 0.18, 0.06]), (Zona::Pierna, [0.09, 0.85, 0.0, 0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [0.12, 0.52, 0.04, 0.09, 0.16, -0.12, 0.14]), (Zona::Pierna, [-0.09, 0.85, 0.0, -0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [-0.12, 0.52, 0.04, -0.09, 0.16, -0.12, 0.14])]),
    ("crouch", &[(Zona::Cabeza, [-0.17, 1.25, 0.32, -0.21, 1.35, 0.43, 0.135]), (Zona::Pecho, [0.0, 0.92, 0.08, -0.1, 1.1, 0.2, 0.18]), (Zona::Pecho, [-0.24, 1.12, 0.12, -0.05, 1.1, 0.38, 0.1]), (Zona::Abdomen, [0.01, 0.78, 0.08, 0.01, 0.9, 0.08, 0.17]), (Zona::Brazo, [-0.03, 1.09, 0.42, 0.02, 0.88, 0.5, 0.07]), (Zona::Brazo, [0.02, 0.88, 0.5, -0.08, 1.0, 0.63, 0.06]), (Zona::Brazo, [-0.26, 1.13, 0.11, -0.36, 0.93, 0.2, 0.07]), (Zona::Brazo, [-0.36, 0.93, 0.2, -0.28, 1.06, 0.38, 0.06]), (Zona::Pierna, [0.08, 0.69, 0.15, 0.01, 0.53, 0.47, 0.1]), (Zona::Pierna, [0.01, 0.53, 0.47, 0.05, 0.1, 0.42, 0.08]), (Zona::Pierna, [-0.05, 0.69, 0.01, -0.19, 0.36, 0.11, 0.1]), (Zona::Pierna, [-0.19, 0.36, 0.11, -0.15, 0.18, -0.27, 0.08])]),
    ("crouchWalk", &[(Zona::Cabeza, [-0.17, 1.25, 0.32, -0.21, 1.35, 0.43, 0.135]), (Zona::Pecho, [0.0, 0.92, 0.08, -0.1, 1.1, 0.2, 0.18]), (Zona::Pecho, [-0.24, 1.12, 0.12, -0.05, 1.1, 0.38, 0.1]), (Zona::Abdomen, [0.01, 0.78, 0.08, 0.01, 0.9, 0.08, 0.17]), (Zona::Brazo, [-0.03, 1.09, 0.42, 0.02, 0.88, 0.5, 0.07]), (Zona::Brazo, [0.02, 0.88, 0.5, -0.08, 1.0, 0.63, 0.06]), (Zona::Brazo, [-0.26, 1.13, 0.11, -0.36, 0.93, 0.2, 0.07]), (Zona::Brazo, [-0.36, 0.93, 0.2, -0.28, 1.06, 0.38, 0.06]), (Zona::Pierna, [0.07, 0.71, 0.08, 0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [0.1, 0.46, 0.3, 0.1, 0.17, 0.05, 0.14]), (Zona::Pierna, [-0.07, 0.71, 0.08, -0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [-0.1, 0.46, 0.3, -0.1, 0.17, 0.05, 0.14])]),
    ("slide", &[(Zona::Cabeza, [-0.4, 0.67, -0.18, -0.5, 0.72, -0.12, 0.18]), (Zona::Pecho, [-0.07, 0.47, -0.1, -0.3, 0.6, -0.18, 0.2]), (Zona::Abdomen, [0.0, 0.41, -0.02, -0.05, 0.48, -0.07, 0.19]), (Zona::Brazo, [-0.28, 0.62, -0.05, -0.16, 0.46, 0.21, 0.09]), (Zona::Pierna, [0.03, 0.38, 0.05, -0.04, 0.31, 0.42, 0.11]), (Zona::Pierna, [-0.04, 0.31, 0.42, 0.0, 0.12, 0.78, 0.09]), (Zona::Pierna, [-0.06, 0.36, 0.0, -0.27, 0.18, 0.12, 0.11]), (Zona::Pierna, [-0.27, 0.18, 0.12, 0.06, 0.15, 0.26, 0.1])]),
    ("prone", &[(Zona::Cabeza, [0.02, 0.45, 0.5, 0.02, 0.53, 0.62, 0.13]), (Zona::Pecho, [0.0, 0.32, 0.1, 0.01, 0.34, 0.37, 0.18]), (Zona::Abdomen, [0.0, 0.3, -0.06, 0.0, 0.31, 0.06, 0.17]), (Zona::Brazo, [0.16, 0.3, 0.49, -0.02, 0.36, 0.88, 0.08]), (Zona::Brazo, [-0.18, 0.37, 0.4, -0.21, 0.35, 0.64, 0.08]), (Zona::Pierna, [0.08, 0.27, -0.13, 0.26, 0.16, -0.43, 0.1]), (Zona::Pierna, [0.26, 0.16, -0.43, 0.13, 0.17, -0.86, 0.09]), (Zona::Pierna, [-0.1, 0.27, -0.12, -0.36, 0.18, -0.37, 0.1]), (Zona::Pierna, [-0.36, 0.18, -0.37, -0.34, 0.18, -0.82, 0.09])]),
    ("downed", &[(Zona::Cabeza, [-0.005, 0.69, 0.45, -0.015, 0.76, 0.54, 0.14]), (Zona::Pecho, [0.0, 0.55, 0.05, 0.0, 0.57, 0.28, 0.19]), (Zona::Pecho, [-0.14, 0.56, 0.3, 0.14, 0.56, 0.3, 0.1]), (Zona::Abdomen, [0.0, 0.5, -0.14, 0.0, 0.52, -0.02, 0.17]), (Zona::Brazo, [0.04, 0.53, 0.45, 0.07, 0.29, 0.47, 0.07]), (Zona::Brazo, [0.07, 0.29, 0.47, 0.08, 0.06, 0.5, 0.07]), (Zona::Brazo, [-0.19, 0.55, 0.29, -0.22, 0.3, 0.31, 0.07]), (Zona::Brazo, [-0.22, 0.3, 0.31, -0.22, 0.07, 0.34, 0.07]), (Zona::Pierna, [0.09, 0.47, -0.21, 0.13, 0.1, -0.19, 0.1]), (Zona::Pierna, [0.13, 0.1, -0.19, 0.13, 0.07, -0.59, 0.09]), (Zona::Pierna, [-0.09, 0.48, -0.21, -0.13, 0.11, -0.19, 0.1]), (Zona::Pierna, [-0.13, 0.11, -0.19, -0.13, 0.07, -0.58, 0.09])]),
    ("crawl", &[(Zona::Cabeza, [-0.07, 0.48, 0.13, -0.1, 0.54, 0.28, 0.15]), (Zona::Pecho, [-0.02, 0.41, -0.27, -0.05, 0.42, 0.0, 0.18]), (Zona::Abdomen, [0.0, 0.38, -0.42, -0.02, 0.4, -0.28, 0.17]), (Zona::Brazo, [0.07, 0.33, 0.09, 0.03, 0.16, 0.38, 0.1]), (Zona::Brazo, [-0.25, 0.4, 0.0, -0.18, 0.3, 0.36, 0.09]), (Zona::Pierna, [0.09, 0.34, -0.48, 0.33, 0.16, -0.67, 0.11]), (Zona::Pierna, [0.33, 0.16, -0.67, 0.21, 0.19, -1.08, 0.11]), (Zona::Pierna, [-0.07, 0.36, -0.51, -0.25, 0.2, -0.78, 0.11]), (Zona::Pierna, [-0.25, 0.2, -0.78, -0.19, 0.19, -1.16, 0.11])]),
    ("air", &[(Zona::Cabeza, [0.01, 1.55, 0.1, 0.02, 1.7, 0.16, 0.14]), (Zona::Pecho, [0.0, 1.16, -0.01, 0.01, 1.32, 0.08, 0.19]), (Zona::Pecho, [-0.13, 1.37, 0.1, 0.13, 1.37, 0.12, 0.1]), (Zona::Abdomen, [0.0, 0.98, -0.03, 0.0, 1.1, -0.03, 0.17]), (Zona::Brazo, [0.19, 1.38, 0.18, 0.02, 1.26, 0.58, 0.08]), (Zona::Brazo, [-0.19, 1.38, 0.14, -0.23, 1.28, 0.4, 0.08]), (Zona::Pierna, [0.09, 0.93, -0.03, 0.1, 0.62, 0.14, 0.11]), (Zona::Pierna, [0.1, 0.62, 0.14, 0.06, 0.22, 0.14, 0.1]), (Zona::Pierna, [-0.09, 0.93, -0.05, -0.1, 0.6, -0.16, 0.11]), (Zona::Pierna, [-0.1, 0.6, -0.16, -0.08, 0.5, -0.5, 0.1])]),
    ("kneel", &[(Zona::Cabeza, [0.23, 1.13, 0.33, 0.26, 1.25, 0.42, 0.15]), (Zona::Pecho, [0.26, 0.74, 0.2, 0.24, 0.94, 0.28, 0.19]), (Zona::Pecho, [0.07, 0.94, 0.33, 0.43, 1.0, 0.28, 0.1]), (Zona::Abdomen, [0.27, 0.6, 0.18, 0.26, 0.72, 0.2, 0.17]), (Zona::Brazo, [0.44, 1.0, 0.28, 0.42, 0.85, 0.34, 0.09]), (Zona::Brazo, [0.05, 0.93, 0.34, -0.1, 0.62, 0.45, 0.1]), (Zona::Pierna, [0.37, 0.51, 0.15, 0.56, 0.56, 0.47, 0.1]), (Zona::Pierna, [0.56, 0.56, 0.47, 0.56, 0.1, 0.42, 0.08]), (Zona::Pierna, [0.19, 0.49, 0.18, 0.16, 0.19, 0.41, 0.1]), (Zona::Pierna, [0.16, 0.19, 0.41, 0.08, 0.22, 0.03, 0.09])]),
    ("swim", &[(Zona::Cabeza, [0.0, 1.43, 0.44, 0.0, 1.55, 0.52, 0.14]), (Zona::Pecho, [0.0, 1.32, 0.02, 0.0, 1.36, 0.28, 0.19]), (Zona::Abdomen, [0.0, 1.34, -0.12, 0.0, 1.32, 0.0, 0.17]), (Zona::Brazo, [0.19, 1.37, 0.27, 0.3, 1.2, 0.4, 0.12]), (Zona::Brazo, [-0.19, 1.37, 0.27, -0.28, 1.2, 0.4, 0.12]), (Zona::Pierna, [0.09, 1.35, -0.2, 0.2, 1.23, -0.46, 0.12]), (Zona::Pierna, [0.2, 1.23, -0.46, 0.16, 1.32, -0.86, 0.13]), (Zona::Pierna, [-0.09, 1.35, -0.2, -0.2, 1.23, -0.46, 0.12]), (Zona::Pierna, [-0.2, 1.23, -0.46, -0.16, 1.32, -0.86, 0.13])]),
    ("float", &[(Zona::Cabeza, [0.02, 1.42, 0.18, 0.04, 1.52, 0.29, 0.14]), (Zona::Pecho, [0.03, 1.04, -0.07, 0.02, 1.24, 0.05, 0.19]), (Zona::Abdomen, [0.02, 0.9, -0.14, 0.03, 1.0, -0.1, 0.17]), (Zona::Brazo, [0.21, 1.27, 0.15, 0.38, 1.2, 0.43, 0.1]), (Zona::Brazo, [-0.18, 1.27, 0.12, -0.37, 1.2, 0.4, 0.1]), (Zona::Pierna, [0.09, 0.85, -0.18, 0.15, 0.59, 0.05, 0.13]), (Zona::Pierna, [0.15, 0.59, 0.05, 0.19, 0.28, -0.14, 0.16]), (Zona::Pierna, [-0.09, 0.85, -0.18, -0.15, 0.59, 0.05, 0.13]), (Zona::Pierna, [-0.15, 0.59, 0.05, -0.19, 0.28, -0.14, 0.16])]),
    ("dive", &[(Zona::Cabeza, [0.0, 1.3, 0.47, 0.0, 1.4, 0.53, 0.14]), (Zona::Pecho, [0.0, 1.1, 0.1, 0.0, 1.18, 0.33, 0.19]), (Zona::Pecho, [-0.13, 1.19, 0.36, 0.13, 1.19, 0.36, 0.1]), (Zona::Abdomen, [0.0, 1.04, -0.1, 0.0, 1.05, 0.04, 0.17]), (Zona::Brazo, [0.19, 1.19, 0.36, 0.4, 1.21, 0.36, 0.07]), (Zona::Brazo, [0.4, 1.21, 0.36, 0.44, 1.19, 0.63, 0.07]), (Zona::Brazo, [-0.19, 1.19, 0.36, -0.4, 1.21, 0.36, 0.07]), (Zona::Brazo, [-0.4, 1.21, 0.36, -0.43, 1.19, 0.63, 0.07]), (Zona::Pierna, [0.1, 1.04, -0.11, 0.155, 1.13, -0.47, 0.11]), (Zona::Pierna, [0.155, 1.13, -0.47, 0.21, 1.49, -0.68, 0.09]), (Zona::Pierna, [-0.1, 1.04, -0.11, -0.155, 1.13, -0.47, 0.11]), (Zona::Pierna, [-0.155, 1.13, -0.47, -0.21, 1.49, -0.68, 0.09])]),
    ("diveHead", &[(Zona::Cabeza, [0.0, 1.3, 0.47, 0.0, 1.4, 0.53, 0.14]), (Zona::Pecho, [0.0, 1.1, 0.1, 0.0, 1.18, 0.33, 0.19]), (Zona::Pecho, [-0.13, 1.19, 0.36, 0.13, 1.19, 0.36, 0.1]), (Zona::Abdomen, [0.0, 1.04, -0.1, 0.0, 1.05, 0.04, 0.17]), (Zona::Brazo, [0.19, 1.19, 0.36, 0.35, 1.33, 0.31, 0.07]), (Zona::Brazo, [0.35, 1.33, 0.31, 0.27, 1.18, 0.14, 0.06]), (Zona::Brazo, [-0.19, 1.19, 0.36, -0.35, 1.33, 0.31, 0.07]), (Zona::Brazo, [-0.35, 1.33, 0.31, -0.27, 1.18, 0.14, 0.06]), (Zona::Pierna, [0.1, 1.03, -0.12, 0.115, 0.98, -0.49, 0.11]), (Zona::Pierna, [0.115, 0.98, -0.49, 0.14, 1.03, -0.93, 0.09]), (Zona::Pierna, [-0.1, 1.03, -0.12, -0.115, 0.98, -0.49, 0.11]), (Zona::Pierna, [-0.115, 0.98, -0.49, -0.14, 1.03, -0.93, 0.09])]),
    ("chute", &[(Zona::Cabeza, [0.0, 1.55, -0.08, 0.0, 1.7, -0.05, 0.14]), (Zona::Pecho, [0.0, 1.12, -0.06, 0.0, 1.33, -0.07, 0.19]), (Zona::Pecho, [-0.13, 1.38, -0.07, 0.13, 1.38, -0.07, 0.1]), (Zona::Abdomen, [0.0, 0.94, -0.06, 0.0, 1.04, -0.06, 0.17]), (Zona::Brazo, [0.19, 1.4, -0.07, 0.38, 1.47, 0.01, 0.07]), (Zona::Brazo, [0.38, 1.47, 0.01, 0.25, 1.72, 0.06, 0.07]), (Zona::Brazo, [-0.19, 1.4, -0.07, -0.38, 1.47, 0.01, 0.07]), (Zona::Brazo, [-0.38, 1.47, 0.01, -0.25, 1.72, 0.06, 0.07]), (Zona::Pierna, [0.1, 0.89, -0.06, 0.09, 0.56, 0.06, 0.12]), (Zona::Pierna, [0.09, 0.56, 0.06, 0.08, 0.17, -0.03, 0.11]), (Zona::Pierna, [-0.1, 0.89, -0.06, -0.09, 0.56, 0.06, 0.12]), (Zona::Pierna, [-0.09, 0.56, 0.06, -0.08, 0.17, -0.03, 0.11])]),
    ("seat", &[(Zona::Cabeza, [0.0, 1.2, 0.0, 0.0, 1.31, 0.0, 0.18]), (Zona::Pecho, [0.0, 0.86, 0.0, 0.0, 1.0, 0.0, 0.26]), (Zona::Abdomen, [0.0, 0.62, 0.0, 0.0, 0.74, 0.0, 0.25])]),
    ("walk_f", &[(Zona::Cabeza, [-0.01, 1.41, 0.18, -0.01, 1.56, 0.19, 0.13]), (Zona::Pecho, [0.02, 1.01, 0.03, 0.0, 1.18, 0.1, 0.19]), (Zona::Pecho, [-0.13, 1.21, 0.1, 0.13, 1.22, 0.17, 0.1]), (Zona::Abdomen, [0.01, 0.84, -0.03, 0.01, 0.95, 0.01, 0.17]), (Zona::Brazo, [0.19, 1.23, 0.2, 0.15, 1.0, 0.27, 0.07]), (Zona::Brazo, [0.14, 1.03, 0.28, 0.04, 1.13, 0.47, 0.06]), (Zona::Brazo, [-0.18, 1.23, 0.08, -0.28, 1.03, 0.13, 0.07]), (Zona::Brazo, [-0.28, 1.03, 0.13, -0.16, 1.2, 0.25, 0.06]), (Zona::Pierna, [0.09, 0.85, 0.0, 0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [0.12, 0.52, 0.04, 0.09, 0.16, -0.12, 0.14]), (Zona::Pierna, [-0.09, 0.85, 0.0, -0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [-0.12, 0.52, 0.04, -0.09, 0.16, -0.12, 0.14])]),
    ("walk_fl", &[(Zona::Cabeza, [0.04, 1.49, 0.05, 0.05, 1.63, 0.04, 0.13]), (Zona::Pecho, [0.01, 1.07, -0.02, 0.03, 1.25, 0.02, 0.19]), (Zona::Pecho, [-0.09, 1.29, 0.06, 0.17, 1.28, 0.01, 0.1]), (Zona::Abdomen, [0.0, 0.89, -0.08, 0.01, 1.01, -0.05, 0.17]), (Zona::Brazo, [0.24, 1.29, 0.03, 0.22, 1.09, 0.16, 0.07]), (Zona::Brazo, [0.21, 1.12, 0.16, 0.18, 1.27, 0.34, 0.06]), (Zona::Brazo, [-0.14, 1.31, 0.06, -0.23, 1.14, 0.18, 0.07]), (Zona::Brazo, [-0.23, 1.15, 0.18, -0.06, 1.31, 0.21, 0.06]), (Zona::Pierna, [0.09, 0.85, 0.0, 0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [0.12, 0.52, 0.04, 0.09, 0.16, -0.12, 0.14]), (Zona::Pierna, [-0.09, 0.85, 0.0, -0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [-0.12, 0.52, 0.04, -0.09, 0.16, -0.12, 0.14])]),
    ("walk_l", &[(Zona::Cabeza, [-0.05, 1.51, 0.01, -0.09, 1.65, -0.01, 0.13]), (Zona::Pecho, [-0.01, 1.08, 0.0, -0.02, 1.27, 0.01, 0.19]), (Zona::Pecho, [-0.14, 1.3, -0.06, 0.07, 1.32, 0.11, 0.1]), (Zona::Abdomen, [-0.05, 0.91, 0.0, -0.03, 1.02, 0.0, 0.17]), (Zona::Brazo, [0.12, 1.33, 0.16, 0.02, 1.14, 0.28, 0.07]), (Zona::Brazo, [0.02, 1.17, 0.28, -0.11, 1.32, 0.42, 0.06]), (Zona::Brazo, [-0.19, 1.31, -0.09, -0.34, 1.14, -0.03, 0.07]), (Zona::Brazo, [-0.33, 1.15, -0.02, -0.22, 1.33, 0.1, 0.06]), (Zona::Pierna, [0.09, 0.85, 0.0, 0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [0.12, 0.52, 0.04, 0.09, 0.16, -0.12, 0.14]), (Zona::Pierna, [-0.09, 0.85, 0.0, -0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [-0.12, 0.52, 0.04, -0.09, 0.16, -0.12, 0.14])]),
    ("walk_bl", &[(Zona::Cabeza, [-0.01, 1.51, -0.07, -0.02, 1.65, -0.11, 0.13]), (Zona::Pecho, [-0.01, 1.09, 0.02, -0.01, 1.27, -0.01, 0.19]), (Zona::Pecho, [-0.13, 1.3, -0.06, 0.12, 1.33, 0.04, 0.1]), (Zona::Abdomen, [-0.01, 0.89, -0.03, 0.0, 1.01, -0.03, 0.17]), (Zona::Brazo, [0.17, 1.36, 0.08, 0.09, 1.2, 0.24, 0.07]), (Zona::Brazo, [0.08, 1.23, 0.23, -0.05, 1.4, 0.33, 0.06]), (Zona::Brazo, [-0.18, 1.31, -0.1, -0.32, 1.18, 0.03, 0.07]), (Zona::Brazo, [-0.32, 1.17, 0.03, -0.19, 1.37, 0.08, 0.06]), (Zona::Pierna, [0.09, 0.85, 0.0, 0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [0.12, 0.52, 0.04, 0.09, 0.16, -0.12, 0.14]), (Zona::Pierna, [-0.09, 0.85, 0.0, -0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [-0.12, 0.52, 0.04, -0.09, 0.16, -0.12, 0.14])]),
    ("walk_b", &[(Zona::Cabeza, [-0.02, 1.51, -0.1, -0.02, 1.65, -0.13, 0.13]), (Zona::Pecho, [0.0, 1.09, -0.02, 0.0, 1.27, -0.05, 0.19]), (Zona::Pecho, [-0.14, 1.3, -0.07, 0.13, 1.33, -0.02, 0.1]), (Zona::Abdomen, [0.02, 0.9, -0.02, 0.01, 1.02, -0.03, 0.17]), (Zona::Brazo, [0.18, 1.35, 0.01, 0.13, 1.19, 0.18, 0.07]), (Zona::Brazo, [0.13, 1.22, 0.18, 0.01, 1.39, 0.3, 0.06]), (Zona::Brazo, [-0.18, 1.31, -0.1, -0.29, 1.17, 0.05, 0.07]), (Zona::Brazo, [-0.3, 1.17, 0.05, -0.16, 1.36, 0.08, 0.06]), (Zona::Pierna, [0.09, 0.85, 0.0, 0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [0.12, 0.52, 0.04, 0.09, 0.16, -0.12, 0.14]), (Zona::Pierna, [-0.09, 0.85, 0.0, -0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [-0.12, 0.52, 0.04, -0.09, 0.16, -0.12, 0.14])]),
    ("walk_br", &[(Zona::Cabeza, [-0.01, 1.5, -0.02, -0.02, 1.64, -0.03, 0.13]), (Zona::Pecho, [0.01, 1.07, -0.02, 0.01, 1.25, -0.02, 0.19]), (Zona::Pecho, [-0.12, 1.29, 0.02, 0.14, 1.3, -0.03, 0.1]), (Zona::Abdomen, [0.02, 0.88, -0.06, 0.01, 1.0, -0.05, 0.17]), (Zona::Brazo, [0.21, 1.32, -0.01, 0.21, 1.15, 0.16, 0.07]), (Zona::Brazo, [0.2, 1.18, 0.16, 0.16, 1.35, 0.33, 0.06]), (Zona::Brazo, [-0.18, 1.3, 0.0, -0.24, 1.14, 0.15, 0.07]), (Zona::Brazo, [-0.25, 1.14, 0.15, -0.1, 1.33, 0.17, 0.06]), (Zona::Pierna, [0.09, 0.85, 0.0, 0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [0.12, 0.52, 0.04, 0.09, 0.16, -0.12, 0.14]), (Zona::Pierna, [-0.09, 0.85, 0.0, -0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [-0.12, 0.52, 0.04, -0.09, 0.16, -0.12, 0.14])]),
    ("walk_r", &[(Zona::Cabeza, [-0.12, 1.48, 0.02, -0.15, 1.62, 0.01, 0.13]), (Zona::Pecho, [-0.07, 1.05, -0.03, -0.09, 1.23, 0.0, 0.19]), (Zona::Pecho, [-0.21, 1.26, -0.06, 0.0, 1.28, 0.11, 0.1]), (Zona::Abdomen, [-0.04, 0.88, 0.0, -0.05, 1.0, -0.01, 0.17]), (Zona::Brazo, [0.05, 1.29, 0.16, -0.04, 1.08, 0.26, 0.07]), (Zona::Brazo, [-0.05, 1.11, 0.26, -0.18, 1.24, 0.41, 0.06]), (Zona::Brazo, [-0.26, 1.28, -0.09, -0.4, 1.1, -0.05, 0.07]), (Zona::Brazo, [-0.39, 1.1, -0.04, -0.29, 1.28, 0.09, 0.06]), (Zona::Pierna, [0.09, 0.85, 0.0, 0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [0.12, 0.52, 0.04, 0.09, 0.16, -0.12, 0.14]), (Zona::Pierna, [-0.09, 0.85, 0.0, -0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [-0.12, 0.52, 0.04, -0.09, 0.16, -0.12, 0.14])]),
    ("walk_fr", &[(Zona::Cabeza, [-0.11, 1.47, 0.1, -0.13, 1.61, 0.09, 0.13]), (Zona::Pecho, [-0.06, 1.06, 0.01, -0.08, 1.23, 0.06, 0.19]), (Zona::Pecho, [-0.21, 1.27, 0.03, 0.03, 1.27, 0.14, 0.1]), (Zona::Abdomen, [-0.02, 0.88, -0.02, -0.04, 1.0, 0.0, 0.17]), (Zona::Brazo, [0.08, 1.28, 0.19, 0.01, 1.07, 0.28, 0.07]), (Zona::Brazo, [0.0, 1.11, 0.28, -0.12, 1.24, 0.43, 0.06]), (Zona::Brazo, [-0.25, 1.28, 0.0, -0.38, 1.1, 0.05, 0.07]), (Zona::Brazo, [-0.38, 1.1, 0.05, -0.27, 1.27, 0.18, 0.06]), (Zona::Pierna, [0.09, 0.85, 0.0, 0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [0.12, 0.52, 0.04, 0.09, 0.16, -0.12, 0.14]), (Zona::Pierna, [-0.09, 0.85, 0.0, -0.12, 0.52, 0.04, 0.12]), (Zona::Pierna, [-0.12, 0.52, 0.04, -0.09, 0.16, -0.12, 0.14])]),
    ("crouchWalk_f", &[(Zona::Cabeza, [-0.12, 1.2, 0.21, -0.16, 1.34, 0.22, 0.13]), (Zona::Pecho, [0.0, 0.84, 0.0, -0.05, 0.98, 0.11, 0.19]), (Zona::Pecho, [-0.18, 1.01, 0.08, 0.05, 1.01, 0.21, 0.1]), (Zona::Abdomen, [0.0, 0.67, -0.04, -0.01, 0.78, 0.0, 0.17]), (Zona::Brazo, [0.1, 1.01, 0.27, 0.02, 0.79, 0.32, 0.07]), (Zona::Brazo, [0.01, 0.82, 0.33, -0.12, 0.91, 0.51, 0.06]), (Zona::Brazo, [-0.24, 1.03, 0.06, -0.33, 0.82, 0.06, 0.07]), (Zona::Brazo, [-0.32, 0.82, 0.06, -0.27, 0.98, 0.23, 0.06]), (Zona::Pierna, [0.07, 0.71, 0.08, 0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [0.1, 0.46, 0.3, 0.1, 0.17, 0.05, 0.14]), (Zona::Pierna, [-0.07, 0.71, 0.08, -0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [-0.1, 0.46, 0.3, -0.1, 0.17, 0.05, 0.14])]),
    ("crouchWalk_fl", &[(Zona::Cabeza, [0.06, 1.21, 0.14, 0.06, 1.35, 0.15, 0.13]), (Zona::Pecho, [0.01, 0.85, -0.08, 0.05, 0.99, 0.03, 0.19]), (Zona::Pecho, [-0.08, 1.04, 0.07, 0.19, 0.99, 0.07, 0.1]), (Zona::Abdomen, [0.01, 0.67, -0.08, 0.02, 0.78, -0.05, 0.17]), (Zona::Brazo, [0.25, 0.98, 0.13, 0.15, 0.78, 0.22, 0.07]), (Zona::Brazo, [0.16, 0.81, 0.23, 0.14, 0.92, 0.44, 0.06]), (Zona::Brazo, [-0.13, 1.08, 0.07, -0.25, 0.88, 0.11, 0.07]), (Zona::Brazo, [-0.24, 0.88, 0.11, -0.08, 1.02, 0.23, 0.06]), (Zona::Pierna, [0.07, 0.71, 0.08, 0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [0.1, 0.46, 0.3, 0.1, 0.17, 0.05, 0.14]), (Zona::Pierna, [-0.07, 0.71, 0.08, -0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [-0.1, 0.46, 0.3, -0.1, 0.17, 0.05, 0.14])]),
    ("crouchWalk_l", &[(Zona::Cabeza, [-0.24, 1.21, 0.04, -0.29, 1.35, 0.03, 0.13]), (Zona::Pecho, [-0.05, 0.85, -0.08, -0.13, 0.99, -0.01, 0.19]), (Zona::Pecho, [-0.24, 1.01, -0.09, -0.07, 1.03, 0.12, 0.1]), (Zona::Abdomen, [0.03, 0.69, -0.03, -0.02, 0.8, -0.03, 0.17]), (Zona::Brazo, [-0.05, 1.04, 0.19, -0.12, 0.81, 0.22, 0.07]), (Zona::Brazo, [-0.13, 0.85, 0.22, -0.32, 0.92, 0.34, 0.06]), (Zona::Brazo, [-0.28, 1.04, -0.13, -0.38, 0.83, -0.14, 0.07]), (Zona::Brazo, [-0.38, 0.82, -0.14, -0.38, 0.99, 0.04, 0.06]), (Zona::Pierna, [0.07, 0.71, 0.08, 0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [0.1, 0.46, 0.3, 0.1, 0.17, 0.05, 0.14]), (Zona::Pierna, [-0.07, 0.71, 0.08, -0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [-0.1, 0.46, 0.3, -0.1, 0.17, 0.05, 0.14])]),
    ("crouchWalk_bl", &[(Zona::Cabeza, [-0.21, 1.2, 0.12, -0.26, 1.34, 0.11, 0.13]), (Zona::Pecho, [-0.05, 0.82, 0.03, -0.11, 0.98, 0.08, 0.19]), (Zona::Pecho, [-0.24, 0.99, 0.02, -0.03, 1.03, 0.19, 0.1]), (Zona::Abdomen, [-0.01, 0.65, -0.05, -0.04, 0.76, -0.01, 0.17]), (Zona::Brazo, [0.0, 1.05, 0.25, -0.07, 0.83, 0.33, 0.07]), (Zona::Brazo, [-0.08, 0.86, 0.32, -0.26, 0.97, 0.44, 0.06]), (Zona::Brazo, [-0.29, 1.0, -0.02, -0.38, 0.79, 0.01, 0.07]), (Zona::Brazo, [-0.38, 0.8, 0.01, -0.34, 1.0, 0.15, 0.06]), (Zona::Pierna, [0.07, 0.71, 0.08, 0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [0.1, 0.46, 0.3, 0.1, 0.17, 0.05, 0.14]), (Zona::Pierna, [-0.07, 0.71, 0.08, -0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [-0.1, 0.46, 0.3, -0.1, 0.17, 0.05, 0.14])]),
    ("crouchWalk_b", &[(Zona::Cabeza, [-0.11, 1.22, 0.17, -0.15, 1.36, 0.18, 0.13]), (Zona::Pecho, [0.0, 0.83, 0.05, -0.05, 0.99, 0.11, 0.19]), (Zona::Pecho, [-0.17, 1.02, 0.06, 0.05, 1.03, 0.22, 0.1]), (Zona::Abdomen, [0.01, 0.67, -0.07, 0.0, 0.78, -0.02, 0.17]), (Zona::Brazo, [0.08, 1.03, 0.29, -0.01, 0.81, 0.36, 0.07]), (Zona::Brazo, [-0.02, 0.86, 0.35, -0.18, 0.99, 0.48, 0.06]), (Zona::Brazo, [-0.22, 1.03, 0.03, -0.33, 0.83, 0.05, 0.07]), (Zona::Brazo, [-0.32, 0.83, 0.05, -0.28, 1.02, 0.19, 0.06]), (Zona::Pierna, [0.07, 0.71, 0.08, 0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [0.1, 0.46, 0.3, 0.1, 0.17, 0.05, 0.14]), (Zona::Pierna, [-0.07, 0.71, 0.08, -0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [-0.1, 0.46, 0.3, -0.1, 0.17, 0.05, 0.14])]),
    ("crouchWalk_br", &[(Zona::Cabeza, [0.03, 1.21, 0.15, 0.02, 1.36, 0.16, 0.13]), (Zona::Pecho, [0.0, 0.86, -0.09, 0.02, 0.99, 0.03, 0.19]), (Zona::Pecho, [-0.1, 1.03, 0.07, 0.17, 1.0, 0.07, 0.1]), (Zona::Abdomen, [0.0, 0.67, -0.05, 0.01, 0.79, -0.03, 0.17]), (Zona::Brazo, [0.23, 1.01, 0.13, 0.15, 0.8, 0.21, 0.07]), (Zona::Brazo, [0.15, 0.83, 0.22, 0.13, 0.92, 0.44, 0.06]), (Zona::Brazo, [-0.16, 1.07, 0.06, -0.26, 0.86, 0.09, 0.07]), (Zona::Brazo, [-0.25, 0.86, 0.09, -0.11, 1.0, 0.23, 0.06]), (Zona::Pierna, [0.07, 0.71, 0.08, 0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [0.1, 0.46, 0.3, 0.1, 0.17, 0.05, 0.14]), (Zona::Pierna, [-0.07, 0.71, 0.08, -0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [-0.1, 0.46, 0.3, -0.1, 0.17, 0.05, 0.14])]),
    ("crouchWalk_r", &[(Zona::Cabeza, [-0.26, 1.21, 0.04, -0.32, 1.34, 0.03, 0.13]), (Zona::Pecho, [-0.07, 0.85, -0.09, -0.16, 0.99, -0.01, 0.19]), (Zona::Pecho, [-0.27, 1.01, -0.09, -0.09, 1.02, 0.12, 0.1]), (Zona::Abdomen, [0.01, 0.68, -0.03, -0.04, 0.79, -0.03, 0.17]), (Zona::Brazo, [-0.07, 1.03, 0.19, -0.14, 0.8, 0.22, 0.07]), (Zona::Brazo, [-0.15, 0.84, 0.21, -0.34, 0.92, 0.34, 0.06]), (Zona::Brazo, [-0.31, 1.03, -0.13, -0.4, 0.82, -0.13, 0.07]), (Zona::Brazo, [-0.4, 0.81, -0.13, -0.41, 0.98, 0.04, 0.06]), (Zona::Pierna, [0.07, 0.71, 0.08, 0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [0.1, 0.46, 0.3, 0.1, 0.17, 0.05, 0.14]), (Zona::Pierna, [-0.07, 0.71, 0.08, -0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [-0.1, 0.46, 0.3, -0.1, 0.17, 0.05, 0.14])]),
    ("crouchWalk_fr", &[(Zona::Cabeza, [-0.21, 1.21, 0.14, -0.25, 1.34, 0.14, 0.13]), (Zona::Pecho, [-0.05, 0.85, -0.03, -0.12, 0.99, 0.06, 0.19]), (Zona::Pecho, [-0.24, 1.01, 0.0, -0.03, 1.02, 0.18, 0.1]), (Zona::Abdomen, [0.01, 0.67, -0.04, -0.03, 0.79, -0.02, 0.17]), (Zona::Brazo, [0.0, 1.03, 0.24, -0.07, 0.8, 0.28, 0.07]), (Zona::Brazo, [-0.08, 0.83, 0.28, -0.24, 0.92, 0.44, 0.06]), (Zona::Brazo, [-0.29, 1.04, -0.03, -0.38, 0.82, -0.03, 0.07]), (Zona::Brazo, [-0.38, 0.82, -0.03, -0.35, 0.98, 0.15, 0.06]), (Zona::Pierna, [0.07, 0.71, 0.08, 0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [0.1, 0.46, 0.3, 0.1, 0.17, 0.05, 0.14]), (Zona::Pierna, [-0.07, 0.71, 0.08, -0.1, 0.46, 0.3, 0.12]), (Zona::Pierna, [-0.1, 0.46, 0.3, -0.1, 0.17, 0.05, 0.14])]),
];
/// `RELOAD_SPECS` (`reloadPlan.js`)
pub const RECARGAS: [(&str, RecargaArma); 15] = [
    ("pistol", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(1350.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("revolver", RecargaArma { style: EstiloRecarga::Revolver, empty_ms: None, start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("shotgun", RecargaArma { style: EstiloRecarga::Cartuchos, empty_ms: None, start_ms: Some(380.0), shell_ms: Some(430.0), end_ms: Some(280.0), pump_ms: Some(520.0) }),
    ("smg", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(1700.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("assault_rifle", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(2000.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("rifle", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(2200.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("sniper", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(2850.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("lmg_m60", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(5100.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("sawed_off", RecargaArma { style: EstiloRecarga::Revolver, empty_ms: None, start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("burst_pistol", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(1450.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("rapid_pistol", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(1400.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("burst_rifle", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(2100.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("battle_rifle", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(2400.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("drum_shotgun", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(3200.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
    ("heavy_sniper", RecargaArma { style: EstiloRecarga::Cargador, empty_ms: Some(3900.0), start_ms: None, shell_ms: None, end_ms: None, pump_ms: None }),
];
/// `MAG_RELOAD_PHASES`: `magIn` de la recarga táctica, en vacío y la de siempre
pub const MAG_IN_TACTICAL: f64 = 0.66;
pub const MAG_IN_EMPTY: f64 = 0.54;
pub const MAG_IN_LEGACY: f64 = 0.62;
/// `compatibleSights(weaponId)` de cada arma que admite alguna
pub const MIRAS_COMPATIBLES: [(&str, &[&str]); 12] = [
    ("pistol", &["red_dot", "reflex"]),
    ("revolver", &["red_dot", "reflex"]),
    ("shotgun", &["red_dot", "reflex"]),
    ("smg", &["red_dot", "reflex", "holo", "x1_5", "x2"]),
    ("assault_rifle", &["red_dot", "reflex", "holo", "x1_5", "x2", "x2_5", "x3", "x4", "night"]),
    ("rifle", &["red_dot", "reflex", "holo", "x1_5", "x2", "x2_5", "x3", "x4", "night"]),
    ("sniper", &["night"]),
    ("burst_rifle", &["red_dot", "reflex", "holo", "x1_5", "x2", "x2_5", "x3", "x4", "night"]),
    ("battle_rifle", &["red_dot", "reflex", "holo", "x1_5", "x2", "x2_5", "x3", "x4", "night"]),
    ("drum_shotgun", &["red_dot", "reflex", "holo"]),
    ("heavy_sniper", &["night"]),
    ("lmg_m60", &["red_dot", "reflex", "holo", "x1_5", "x2", "x2_5", "x3", "x4", "night"]),
];
/// `ATTACHABLE_SIGHT_IDS`
pub const MIRAS_RECOGIBLES: [&str; 9] = ["red_dot", "reflex", "holo", "x1_5", "x2", "x2_5", "x3", "x4", "night"];
/// `SIGHTS`: id, `lootWeight` y `lootCopies`
pub const MIRAS_BOTIN: [(&str, f64, f64); 11] = [("iron", 0.0, 0.0), ("red_dot", 5.0, 3.0), ("reflex", 4.0, 3.0), ("holo", 3.0, 2.0), ("x1_5", 3.0, 2.0), ("x2", 2.6, 2.0), ("x2_5", 2.4, 2.0), ("x3", 1.8, 2.0), ("x4", 1.0, 1.0), ("night", 0.6, 1.0), ("hunter_scope", 0.0, 0.0)];
/// Modelos de regalo (`REGALOS` de `regalos.data.js`)
pub const MODELOS_REGALO: usize = 4;
/// `SIGHTS`: id y `tier`
pub const MIRAS: [(&str, f64); 11] = [("iron", 0.0), ("red_dot", 1.0), ("reflex", 2.0), ("holo", 3.0), ("x1_5", 4.0), ("x2", 5.0), ("x2_5", 6.0), ("x3", 7.0), ("x4", 8.0), ("night", 9.0), ("hunter_scope", 0.0)];
/// `WEAPON_VARIANTS`: los ids de cada ranura; el primero es el de fábrica
pub const VARIANTES: [(&str, &[&str]); 20] = [
    ("fists", &["cafetero", "glb:knife_tactical", "glb:knife_combat"]),
    ("pistol", &["glb:makarov"]),
    ("revolver", &["glb:revolver_357"]),
    ("shotgun", &["glb:shotgun_870"]),
    ("smg", &["glb:mp5"]),
    ("assault_rifle", &["glb:m4a1"]),
    ("rifle", &["glb:ak47"]),
    ("sniper", &["glb:awm"]),
    ("sawed_off", &["glb:sawed_off"]),
    ("burst_pistol", &["glb:burst_pistol"]),
    ("rapid_pistol", &["glb:rapid_pistol"]),
    ("burst_rifle", &["glb:burst_rifle"]),
    ("battle_rifle", &["glb:battle_rifle"]),
    ("drum_shotgun", &["glb:drum_shotgun"]),
    ("heavy_sniper", &["glb:heavy_sniper"]),
    ("lmg_m60", &["glb:m249"]),
    ("hmg_m2", &["glb:m2_50cal"]),
    ("rocket_launcher", &["glb:rpg7"]),
    ("javelin", &["glb:javelin"]),
    ("throwable", &["v2:granada-fragmentacion", "v2:granada-aturdidora", "v2:granada-humo", "v2:bomba-tubo", "v2:bomba-mochila", "v2:molotov", "glb:landmine"]),
];
/// `ROCKET_FLIGHT` (`heavyFlight.js`)
pub const VUELO_COHETES: [(&str, PerfilCohete); 1] = [("rocket", PerfilCohete { eject_speed: 30.0, ignite_s: 0.1, accel: 160.0, max_speed: 92.0 })];
/// `JAVELIN_LAUNCH`
pub mod javelin_launch {
    pub const EJECT_SPEED: f64 = 13.0;
    pub const EJECT_PITCH: f64 = 0.25;
    pub const EJECT_S: f64 = 0.32;
    pub const EJECT_GRAVITY: f64 = 9.81;
}
/// `DRONE_KILL_BONUS_TEST`: cada baja da el Halcón
pub const DRONE_KILL_BONUS_TEST: bool = true;
/// `DRONE_TYPES`: los nombres, en su orden
pub const NOMBRES_DRON: [&str; 2] = ["Atlas X1", "Halcón MQ-X"];
/// `ATLAS`
pub mod atlas {
    pub const SIZE: f64 = 1.3;
    pub const HP: f64 = 90.0;
    pub const RADIUS: f64 = 0.6;
    pub const MAX_SPEED: f64 = 16.0;
    pub const ACCEL: f64 = 24.0;
    pub const CLIMB: f64 = 7.0;
    pub const MAX_ALTITUDE: f64 = 70.0;
    pub const MAX_RANGE: f64 = 260.0;
    pub const CRASH_SPEED: f64 = 6.0;
    pub const CRASH_PLAYER_DAMAGE: f64 = 60.0;
    pub const SPOT_RANGE: f64 = 75.0;
}
/// `DRONE_TYPES.atlas.crashBlast`, con el tipo que le pone `crashDrone`
pub const ESTALLIDO_ATLAS: Explosivo = Explosivo { kind: "frag", fuse_ms: None, radius: 3.2, damage: 70.0, throw_speed: None, max_carry: None, bounce: false, stun_ms: None, duration_ms: None, place: None, remote: false, vehicle_damage: None, place_reach: None, max_planted: None, bot_fuse_ms: None, dps: None, impact: false, cone_deg: None, back_radius: None, back_damage: None, arm_ms: None, sensor_len: None, sensor_height: None, speed: None, gravity: None, guided: false, apex_height: None };
/// `HALCON`
pub mod halcon {
    pub const SIZE: f64 = 20.2;
    pub const HP: f64 = 900.0;
    pub const RADIUS: f64 = 6.0;
    pub const ORBIT_RADIUS: f64 = 70.0;
    pub const ALTITUDE: f64 = 90.0;
    pub const SPEED: f64 = 30.0;
    pub const LASER_RANGE: f64 = 420.0;
    pub const LEAVE_SEC: f64 = 6.0;
}
/// `HALCON_WEAPONS` sin la torreta, en su orden
pub const ARMAS_HALCON: [ArmaHalcon; 3] = [
    ArmaHalcon { id: "missile", projectile: "uav_missile", cooldown_ms: 1100.0, parts: &["misil_1", "misil_4", "misil_2", "misil_3"] },
    ArmaHalcon { id: "gbu", projectile: "uav_gbu12", cooldown_ms: 2500.0, parts: &["bomba_gbu12_izq", "bomba_gbu12_der"] },
    ArmaHalcon { id: "bt500", projectile: "uav_bt500", cooldown_ms: 6000.0, parts: &["bomba_bt500_1", "bomba_bt500_2"] },
];
/// `HALCON_WEAPONS.gun.count`: balas de la torreta
pub const BALAS_TORRETA: f64 = 500.0;
/// `HALCON_GUN`: solo lo que cambia frente a las demás balas; `throughBounds` lo lleva la bala
pub const TORRETA_HALCON: Arma = Arma { id: "hmg_m2", slot: 0.0, mag_size: 0.0, fire_rate_ms: 100.0, damage: 40.0, headshot_mult: 1.5, reload_ms: 0.0, range: 500.0, spread: 0.004, pellets: 1.0, move_speed_mult: 1.0, automatica: false, armor_pen: None, pen_power: Some(5.0), draw_ms: None, door_damage: None, armored_immune: false, start_ammo: None, muzzle_velocity: Some(900.0), bullet_gravity: Some(0.0), zero_range: Some(0.0), falloff_start: None, falloff_end: None, min_damage_mult: None, burst: None, burst_interval_ms: None, alt_fire: None, deploy: None, house_chunk_damage: Some(14.0), own_reserve: false, projectile: None, lock_on: false, min_range: None, throwable: false };
/// `MELEE_HANDS`: el valor de `weaponSkins.fists` cuando se va a puños
pub const MELEE_HANDS: &str = "punos";
/// `MELEE_COMBO.steps`
pub const PASOS_CADENA: usize = 3;
/// `MELEE_COMBO.windowMs`
pub const VENTANA_CADENA_MS: f64 = 1000.0;
/// `MELEE_PROFILES.blade`
pub const PERFIL_HOJA: Perfil = Perfil { kind: "blade", damage: 38.0, range: 2.7, headshot_mult: 1.5, knockback: 11.0, steps: [Paso { mult: 1.0, recover_ms: 420.0 }, Paso { mult: 1.1, recover_ms: 420.0 }, Paso { mult: 1.6, recover_ms: 700.0 }] };
/// `MELEE_PROFILES.hands`
pub const PERFIL_PUNOS: Perfil = Perfil { kind: "hands", damage: 14.0, range: 2.0, headshot_mult: 1.3, knockback: 8.0, steps: [Paso { mult: 1.0, recover_ms: 290.0 }, Paso { mult: 1.0, recover_ms: 290.0 }, Paso { mult: 2.15, recover_ms: 640.0 }] };
/// `MELEE_THROW`
pub mod melee_throw {
    pub const MIN_HOLD_MS: f64 = 220.0;
    pub const SPEED: f64 = 27.0;
    pub const GRAVITY: f64 = 9.81;
    pub const LIFT: f64 = 0.05;
    pub const DAMAGE: f64 = 70.0;
    pub const HEAVY_DAMAGE: f64 = 85.0;
    pub const HEADSHOT_MULT: f64 = 1.6;
    pub const REACH: f64 = 0.14;
    pub const MAX_LIFE_MS: f64 = 4000.0;
    pub const RECOVER_MS: f64 = 450.0;
}
/// `WILDLIFE_TYPES`, en su orden
pub const ESPECIES: [(&str, Especie); 5] = [
    ("bear", Especie { id: "bear", name: "Oso de Anteojos", behavior: Conducta::Depredador, max_hp: 185.0, radius: 0.8, height: 1.48, walk_speed: 2.8, run_speed: 9.6, attack_range: 1.85, attack_damage: 42.0, attack_cooldown_ms: 1000.0, alert_range: Some(20.0), alert_patience_ms: Some(4500.0), charge_range: Some(8.0), flee_range: None, hear_range: Some(60.0), noise_aggro_range: Some(28.0), hostile_ms: Some(18000.0), loot_drop: &["sniper", "medkit", "ammo"] }),
    ("jaguar", Especie { id: "jaguar", name: "Jaguar Colombiano", behavior: Conducta::Depredador, max_hp: 95.0, radius: 0.65, height: 1.05, walk_speed: 3.4, run_speed: 9.2, attack_range: 1.55, attack_damage: 19.0, attack_cooldown_ms: 880.0, alert_range: Some(26.0), alert_patience_ms: Some(3000.0), charge_range: Some(11.0), flee_range: None, hear_range: Some(70.0), noise_aggro_range: Some(35.0), hostile_ms: Some(18000.0), loot_drop: &["rifle", "bandage"] }),
    ("capybara", Especie { id: "capybara", name: "Chigüiro", behavior: Conducta::Timido, max_hp: 50.0, radius: 0.48, height: 0.75, walk_speed: 2.0, run_speed: 7.8, attack_range: 0.0, attack_damage: 0.0, attack_cooldown_ms: 0.0, alert_range: Some(16.0), alert_patience_ms: None, charge_range: None, flee_range: Some(9.0), hear_range: Some(80.0), noise_aggro_range: None, hostile_ms: None, loot_drop: &["bandage"] }),
    ("tapir", Especie { id: "tapir", name: "Danta de Páramo", behavior: Conducta::Defensivo, max_hp: 130.0, radius: 0.7, height: 1.2, walk_speed: 2.4, run_speed: 8.4, attack_range: 1.6, attack_damage: 14.0, attack_cooldown_ms: 1100.0, alert_range: Some(15.0), alert_patience_ms: Some(6000.0), charge_range: Some(5.0), flee_range: None, hear_range: Some(70.0), noise_aggro_range: None, hostile_ms: Some(9000.0), loot_drop: &["medkit", "bandage"] }),
    ("condor", Especie { id: "condor", name: "Cóndor de los Andes", behavior: Conducta::Volador, max_hp: 70.0, radius: 0.95, height: 0.9, walk_speed: 12.5, run_speed: 15.0, attack_range: 0.0, attack_damage: 0.0, attack_cooldown_ms: 0.0, alert_range: None, alert_patience_ms: None, charge_range: None, flee_range: None, hear_range: None, noise_aggro_range: None, hostile_ms: None, loot_drop: &["sniper", "medkit"] }),
];
/// `BOT_DIFFICULTIES`: sus ids
pub const DIFICULTADES_BOT: [&str; 3] = ["easy", "normal", "hard"];
/// `BOT_DIFFICULTIES`, en su orden
pub const NIVELES_BOT: [(&str, NivelBot); 3] = [
    ("easy", NivelBot { id: "easy", reaction_ms: 1500.0, spread_mult: 3.4, damage_mult: 0.55, fire_chance: 0.09, burst_pause_ms: 1150.0, vision_range: 72.0, grenade_cooldown_ms: 0.0 }),
    ("normal", NivelBot { id: "normal", reaction_ms: 720.0, spread_mult: 1.75, damage_mult: 0.82, fire_chance: 0.21, burst_pause_ms: 520.0, vision_range: 105.0, grenade_cooldown_ms: 16000.0 }),
    ("hard", NivelBot { id: "hard", reaction_ms: 260.0, spread_mult: 0.92, damage_mult: 1.0, fire_chance: 0.36, burst_pause_ms: 180.0, vision_range: 145.0, grenade_cooldown_ms: 9000.0 }),
];
/// `BOT_AI_CONFIG`
pub mod bot_ai_config {
    pub const VISION_HZ: f64 = 8.0;
    pub const VISION_INTERVAL_MS: f64 = 125.0;
    pub const STAGGER_STEP_MS: f64 = 16.0;
    pub const DOOR_SENSE_RADIUS: f64 = 2.1;
    pub const DOOR_SENSE_VERTICAL: f64 = 1.6;
}
/// `TEAM_PRESETS`: id y `teamSize` (`None` en la personalizada)
pub const TEAM_PRESETS: [(&str, Option<f64>); 3] = [("2v2", Some(2.0)), ("4v4", Some(4.0)), ("custom", None)];
/// `TEAM_SIZE_MAX`
pub const TEAM_SIZE_MAX: f64 = 8.0;
/// `ROUNDS_TO_WIN_OPTIONS`
pub const ROUNDS_TO_WIN_OPTIONS: [f64; 6] = [1.0, 2.0, 3.0, 4.0, 5.0, 7.0];
/// `ROUND_TIME_OPTIONS`
pub const ROUND_TIME_OPTIONS: [f64; 6] = [60.0, 120.0, 180.0, 300.0, 600.0, 0.0];
/// `REVIVE_SEC_OPTIONS`
pub const REVIVE_SEC_OPTIONS: [f64; 5] = [2.0, 3.0, 4.0, 6.0, 8.0];
/// `REVIVE_HP_OPTIONS`
pub const REVIVE_HP_OPTIONS: [f64; 4] = [25.0, 40.0, 60.0, 100.0];
/// `START_HP_OPTIONS`
pub const START_HP_OPTIONS: [f64; 3] = [100.0, 150.0, 200.0];
/// `STORM_DELAY_OPTIONS`
pub const STORM_DELAY_OPTIONS: [f64; 7] = [0.0, 15.0, 30.0, 45.0, 60.0, 90.0, 120.0];
/// `STORM_CLOSE_OPTIONS`
pub const STORM_CLOSE_OPTIONS: [f64; 8] = [0.0, 45.0, 60.0, 90.0, 120.0, 180.0, 240.0, 300.0];
/// `STORM_FINAL_RADIUS_OPTIONS`
pub const STORM_FINAL_RADIUS_OPTIONS: [f64; 4] = [3.0, 8.0, 15.0, 25.0];
/// `TEAM_WEAPON_MODES`
pub const TEAM_WEAPON_MODES: [&str; 19] = ["loot", "all", "fists", "pistol", "revolver", "shotgun", "smg", "assault_rifle", "rifle", "sniper", "lmg_m60", "rocket_launcher", "sawed_off", "burst_pistol", "rapid_pistol", "burst_rifle", "battle_rifle", "drum_shotgun", "heavy_sniper"];
/// `TEAM_STORM_CLOSED_DPS`
pub const TEAM_STORM_CLOSED_DPS: f64 = 20.0;
/// `TEAM_ZONE_DPS`
pub const TEAM_ZONE_DPS: f64 = 8.0;
/// `DOWNED_BLEEDOUT_SEC` (`downed.js`)
pub const DOWNED_BLEEDOUT_SEC: f64 = 60.0;
/// `DOWNED_HP` (`downed.js`)
pub const DOWNED_HP: f64 = 100.0;
/// `DOWNED_GRACE_MS` (`downed.js`)
pub const DOWNED_GRACE_MS: f64 = 1000.0;
/// `ZONE_SIZES`: id, `baseDistance`, `radius` y `fullMap`
pub const ZONE_SIZES: [(&str, f64, f64, bool); 5] = [("tiny", 30.0, 32.0, false), ("small", 45.0, 48.0, false), ("medium", 80.0, 75.0, false), ("large", 130.0, 115.0, false), ("full", 300.0, 365.0, true)];
/// `DEFAULT_TEAM_CONFIG`
pub const EQUIPOS_DE_FABRICA: ConfigEquipos = ConfigEquipos { preset: "4v4", team_size: 4.0, plane_drop: true, rounds_to_win: 3.0, round_time_sec: 180.0, friendly_fire: false, revive: true, revive_sec: 4.0, revive_hp: 40.0, weapons: "loot", loot: true, start_hp: 100.0, fill_bots: true, bot_difficulty: "normal", zone: "small", storm_delay_sec: 30.0, storm_close_sec: 120.0, storm_final_radius: 8.0, wildlife: false };
/// `RESURGENCE_TEAM_SIZES`
pub const RESURGENCE_TEAM_SIZES: [f64; 3] = [2.0, 3.0, 4.0];
/// `RESURGENCE_DURATIONS`
pub const RESURGENCE_DURATIONS: [f64; 3] = [300.0, 600.0, 900.0];
/// `RESURGENCE_MAP_IDS`
pub const RESURGENCE_MAP_IDS: [&str; 3] = ["pueblo_atomico", "carguero", "castillo_san_felipe"];
/// `RESURGENCE_WEAPON_MODES`
pub const RESURGENCE_WEAPON_MODES: [&str; 18] = ["all", "fists", "pistol", "revolver", "shotgun", "smg", "assault_rifle", "rifle", "sniper", "lmg_m60", "rocket_launcher", "sawed_off", "burst_pistol", "rapid_pistol", "burst_rifle", "battle_rifle", "drum_shotgun", "heavy_sniper"];
/// `STORM_PHASES`: `[waitSec, shrinkSec, targetRadius, dps]` de cada fase del Valle
pub const STORM_PHASES: [[f64; 4]; 5] = [[70.0, 48.0, 245.0, 1.0], [45.0, 38.0, 160.0, 2.0], [35.0, 32.0, 92.0, 5.0], [25.0, 26.0, 38.0, 8.0], [20.0, 21.0, 0.0, 10.0]];
/// `STORM_PHASES_LONG`: `[waitSec, shrinkSec, targetRadius, dps]` de cada fase del Gran Malecón
pub const STORM_PHASES_LONG: [[f64; 4]; 6] = [[45.0, 70.0, 520.0, 1.0], [25.0, 45.0, 330.0, 2.0], [20.0, 34.0, 190.0, 3.0], [15.0, 24.0, 92.0, 5.0], [12.0, 18.0, 38.0, 8.0], [10.0, 16.0, 0.0, 10.0]];
/// `STORM_CLOSED_DPS`
pub const STORM_CLOSED_DPS: f64 = 12.0;
/// `RESPAWN_DELAY_MS`
pub const RESPAWN_DELAY_MS: f64 = 5000.0;
/// `DEFAULT_RESURGENCE_CONFIG`
pub const RESURGIMIENTO_DE_FABRICA: ConfigResurgimiento = ConfigResurgimiento { team_size: 4.0, duration_sec: 600.0, weapons: "assault_rifle", fill_bots: true, bot_difficulty: "normal", map_id: "pueblo_atomico" };
/// `GUN_GAME_WEAPON_IDS`
pub const GUN_GAME_WEAPON_IDS: [&str; 16] = ["pistol", "revolver", "shotgun", "smg", "assault_rifle", "rifle", "sniper", "lmg_m60", "rocket_launcher", "sawed_off", "burst_pistol", "rapid_pistol", "burst_rifle", "battle_rifle", "drum_shotgun", "heavy_sniper"];
/// `GUN_GAME_PLAYER_COUNTS`
pub const GUN_GAME_PLAYER_COUNTS: [f64; 5] = [4.0, 6.0, 8.0, 10.0, 12.0];
/// `GUN_GAME_DURATIONS`
pub const GUN_GAME_DURATIONS: [f64; 3] = [300.0, 600.0, 900.0];
/// `GUN_GAME_MAP_IDS`
pub const GUN_GAME_MAP_IDS: [&str; 3] = ["pueblo_atomico", "carguero", "castillo_san_felipe"];
/// `DEFAULT_GUN_GAME_CONFIG`
pub const CARRERA_DE_FABRICA: ConfigCarrera = ConfigCarrera { players: 8.0, duration_sec: 600.0, fill_bots: true, bot_difficulty: "normal", map_id: "pueblo_atomico" };
/// `CTF_DURATIONS` (`ctfMode.js`)
pub const CTF_DURATIONS: [f64; 3] = [300.0, 600.0, 900.0];
/// `CTF_CAPTURES_TO_WIN` (`ctfMode.js`)
pub const CTF_CAPTURES_TO_WIN: [f64; 4] = [1.0, 3.0, 5.0, 7.0];
/// `CTF_RETURN_OPTIONS` (`ctfMode.js`)
pub const CTF_RETURN_OPTIONS: [f64; 4] = [10.0, 20.0, 30.0, 60.0];
/// `CTF_MAP_IDS` (`ctfMode.js`)
pub const CTF_MAP_IDS: [&str; 2] = ["pueblo_atomico", "carguero"];
/// `CTF_PICKUP_RADIUS` (`ctfMode.js`)
pub const CTF_PICKUP_RADIUS: f64 = 1.8;
/// `CTF_CAPTURE_RADIUS` (`ctfMode.js`)
pub const CTF_CAPTURE_RADIUS: f64 = 2.6;
/// `CTF_REACH_HEIGHT` (`ctfMode.js`)
pub const CTF_REACH_HEIGHT: f64 = 2.2;
/// `DEFAULT_CTF_CONFIG`
pub const BANDERA_DE_FABRICA: ConfigBandera = ConfigBandera { team_size: 4.0, duration_sec: 600.0, captures_to_win: 3.0, return_sec: 20.0, weapons: "assault_rifle", fill_bots: true, bot_difficulty: "normal", map_id: "pueblo_atomico" };
/// `TRANSPORT_AIRCRAFT_TYPES`
pub const AVIONES: [&str; 3] = ["auto", "ac130", "ch47"];
/// `CHARACTER_OPTIONS`: sus ids
pub const PERSONAJES: [&str; 25] = ["auto", "base", "selva", "oficial", "montana", "paisa", "guerrillero", "Abelardo", "Petro", "Uribe", "garra", "bollo", "neblina", "cunado", "maga", "drifter", "pibe", "scout", "ejecutiva", "novia", "operadora", "juan", "andres", "eduard", "comando"];
/// Los personajes que se reparten entre los bots (`randomCharacter`)
pub const PERSONAJES_DE_BOTS: [&str; 6] = ["base", "selva", "oficial", "montana", "paisa", "guerrillero"];
/// `PARACHUTE_OPTIONS`: sus ids, con `auto` primero
pub const PARACAIDAS: [&str; 8] = ["auto", "parachute_military", "parachute_tactical", "parachute_airdrop", "parachute_trash", "parachute_umbrella", "parachute_balloons", "parachute_bicycle"];
