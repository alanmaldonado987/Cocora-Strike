//! Armas, explosivos y botín (`WEAPONS`, `EXPLOSIVES` y `LOOT_TYPES` de `shared/config.js`). Los datos están en
//! `datos.rs`; una clave que en JS no todas tienen es una `Option`, y un booleano ausente es `false`. Lo que solo usa el
//! cliente (retroceso, FOV, colores) no se hornea.

use crate::datos::{
    fall_damage_config as caida, ARMAS, EXPLOSIVOS, HEAL_DURATION_BY_ITEM, HEAL_DURATION_MS,
    TIPOS_BOTIN,
};
use crate::{buscar, o};
use cocora_math::js;

/// Una entrada de `WEAPONS`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Arma {
    pub id: &'static str,
    pub slot: f64,
    pub mag_size: f64,
    pub fire_rate_ms: f64,
    pub damage: f64,
    pub headshot_mult: f64,
    pub reload_ms: f64,
    pub range: f64,
    pub spread: f64,
    pub pellets: f64,
    pub move_speed_mult: f64,
    /// `auto`
    pub automatica: bool,
    pub armor_pen: Option<f64>,
    pub pen_power: Option<f64>,
    pub draw_ms: Option<f64>,
    pub door_damage: Option<f64>,
    pub armored_immune: bool,
    pub start_ammo: Option<f64>,
    pub muzzle_velocity: Option<f64>,
    pub bullet_gravity: Option<f64>,
    pub zero_range: Option<f64>,
    pub falloff_start: Option<f64>,
    pub falloff_end: Option<f64>,
    pub min_damage_mult: Option<f64>,
    pub burst: Option<f64>,
    pub burst_interval_ms: Option<f64>,
    pub alt_fire: Option<DisparoAlterno>,
    pub deploy: Option<&'static str>,
    pub house_chunk_damage: Option<f64>,
    pub own_reserve: bool,
    pub projectile: Option<&'static str>,
    pub lock_on: bool,
    pub min_range: Option<f64>,
    pub throwable: bool,
}

/// `altFire.kind`
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TipoAlterno {
    Triangulo,
}

/// `altFire`: el disparo del clic derecho.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DisparoAlterno {
    pub kind: TipoAlterno,
    pub pellets: f64,
    pub spread_rad: f64,
    pub fire_rate_ms: f64,
}

/// Una entrada de `EXPLOSIVES`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Explosivo {
    pub kind: &'static str,
    pub fuse_ms: Option<f64>,
    pub radius: f64,
    pub damage: f64,
    pub throw_speed: Option<f64>,
    pub max_carry: Option<f64>,
    pub bounce: bool,
    pub stun_ms: Option<f64>,
    pub duration_ms: Option<f64>,
    pub place: Option<&'static str>,
    pub remote: bool,
    pub vehicle_damage: Option<f64>,
    pub place_reach: Option<f64>,
    pub max_planted: Option<f64>,
    pub bot_fuse_ms: Option<f64>,
    pub dps: Option<f64>,
    pub impact: bool,
    pub cone_deg: Option<f64>,
    pub back_radius: Option<f64>,
    pub back_damage: Option<f64>,
    pub arm_ms: Option<f64>,
    pub sensor_len: Option<f64>,
    pub sensor_height: Option<f64>,
    pub speed: Option<f64>,
    pub gravity: Option<f64>,
    pub guided: bool,
    pub apex_height: Option<f64>,
}

impl Explosivo {
    /// Una onda sin explosivo (`{ radius, damage }`): la de un vehículo que estalla.
    pub const fn onda(radius: f64, damage: f64) -> Explosivo {
        Explosivo {
            kind: "",
            fuse_ms: None,
            radius,
            damage,
            throw_speed: None,
            max_carry: None,
            bounce: false,
            stun_ms: None,
            duration_ms: None,
            place: None,
            remote: false,
            vehicle_damage: None,
            place_reach: None,
            max_planted: None,
            bot_fuse_ms: None,
            dps: None,
            impact: false,
            cone_deg: None,
            back_radius: None,
            back_damage: None,
            arm_ms: None,
            sensor_len: None,
            sensor_height: None,
            speed: None,
            gravity: None,
            guided: false,
            apex_height: None,
        }
    }
}

/// Una entrada de `LOOT_TYPES`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Botin {
    pub id: &'static str,
    pub label: &'static str,
    pub pickup_radius: f64,
    pub auto_pickup: bool,
    pub amount: Option<f64>,
    pub heal: Option<f64>,
    pub sight: Option<&'static str>,
}

/// `style` de `RELOAD_SPECS`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EstiloRecarga {
    /// `'mag'`
    Cargador,
    /// `'revolver'`
    Revolver,
    /// `'shells'`
    Cartuchos,
}

/// Una entrada de `RELOAD_SPECS`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RecargaArma {
    pub style: EstiloRecarga,
    pub empty_ms: Option<f64>,
    pub start_ms: Option<f64>,
    pub shell_ms: Option<f64>,
    pub end_ms: Option<f64>,
    pub pump_ms: Option<f64>,
}

/// `HitZone`: la parte del cuerpo donde da un golpe.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Zona {
    Cabeza,
    Pecho,
    Abdomen,
    Brazo,
    Pierna,
}

impl Zona {
    /// El nombre que viaja en los mensajes (`'head'`, `'chest'`…).
    pub fn id(self) -> &'static str {
        match self {
            Zona::Cabeza => "head",
            Zona::Pecho => "chest",
            Zona::Abdomen => "stomach",
            Zona::Brazo => "arm",
            Zona::Pierna => "leg",
        }
    }
}

/// `WEAPONS[id]`
pub fn arma(id: &str) -> Option<&'static Arma> {
    ARMAS.iter().find(|a| a.id == id)
}

/// `getWeaponSpec(id)` (`shared/weapons.js`): los puños si no existe.
pub fn arma_o_punos(id: &str) -> &'static Arma {
    arma(id).unwrap_or(&ARMAS[0])
}

/// `EXPLOSIVES[id]`
pub fn explosivo(id: &str) -> Option<&'static Explosivo> {
    buscar(&EXPLOSIVOS, id)
}

/// `LOOT_TYPES[id]`
pub fn tipo_botin(id: &str) -> Option<&'static Botin> {
    buscar(&TIPOS_BOTIN, id)
}

/// `computeFallDamage(fallDistance)`
pub fn dano_por_caida(altura: f64) -> f64 {
    if !altura.is_finite() || altura <= caida::SAFE_FALL_HEIGHT {
        return 0.0;
    }
    if altura > caida::SEVERE_FALL_HEIGHT {
        return caida::LETHAL_DAMAGE;
    }
    let tramo = js::max(0.1, caida::SEVERE_FALL_HEIGHT - caida::SAFE_FALL_HEIGHT);
    let t = js::max(
        0.0,
        js::min(1.0, (altura - caida::SAFE_FALL_HEIGHT) / tramo),
    );
    let crudo =
        caida::MIN_FALL_DAMAGE + (caida::MAX_PROGRESSIVE_DAMAGE - caida::MIN_FALL_DAMAGE) * t;
    js::min(
        caida::MAX_PROGRESSIVE_DAMAGE,
        js::max(caida::MIN_FALL_DAMAGE, js::round(crudo)),
    )
}

/// `healDurationMs(item)`
pub fn duracion_curacion(item: &str) -> f64 {
    let por_item = buscar(&HEAL_DURATION_BY_ITEM, item).copied();
    o(por_item.unwrap_or(0.0), o(HEAL_DURATION_MS, 2000.0))
}
