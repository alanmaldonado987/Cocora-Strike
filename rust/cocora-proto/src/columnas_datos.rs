//! Columnas de las tablas del `world_tick` horneadas desde `shared/snapshotBinary.js`, en el orden de los campos
//! de `shared/snapshotCodec.js`.
//!
//! ARCHIVO GENERADO: no editar a mano. Se regenera con `node tools/rust/hornearProto.mjs` (`--comprobar` dice si está
//! al día).

use crate::Columna;

/// `PLAYER_HOT_COLUMNS`
pub const JUGADORES: [Columna; 27] = [
    Columna::I32 { escala: 1000.0 }, // x
    Columna::I32 { escala: 1000.0 }, // y
    Columna::I32 { escala: 1000.0 }, // z
    Columna::I32 { escala: 1000.0 }, // vx
    Columna::I32 { escala: 1000.0 }, // vy
    Columna::I32 { escala: 1000.0 }, // vz
    Columna::I32 { escala: 1000.0 }, // yaw
    Columna::I32 { escala: 1000.0 }, // pitch
    Columna::Texto, // state
    Columna::Texto, // moveMode
    Columna::U8, // alive
    Columna::I32 { escala: 1.0 }, // hp
    Columna::U8, // onGround
    Columna::I32 { escala: 100.0 }, // animWalk
    Columna::U8, // isSliding
    Columna::U8, // isCrouching
    Columna::U8, // isSwimming
    Columna::Texto, // equipped
    Columna::U16, // mag
    Columna::I32 { escala: 1.0 }, // lastSeq
    Columna::I32 { escala: 1000.0 }, // cabinProgress
    Columna::U8, // reloading
    Columna::U8, // isHealing
    Columna::U8, // breath
    Columna::U16, // kills
    Columna::U8, // ads
    Columna::U16, // cover
];

/// `WILDLIFE_COLUMNS`
pub const FAUNA: [Columna; 11] = [
    Columna::Prefijo { prefijo: "animal_" }, // id
    Columna::Texto, // species
    Columna::I32 { escala: 100.0 }, // x
    Columna::I32 { escala: 100.0 }, // y
    Columna::I32 { escala: 100.0 }, // z
    Columna::I32 { escala: 1000.0 }, // yaw
    Columna::U16, // hp
    Columna::U16, // maxHp
    Columna::Texto, // aiState
    Columna::Texto, // pose
    Columna::I32 { escala: 100.0 }, // animPhase
];

/// `VEHICLE_COLUMNS`
pub const VEHICULOS: [Columna; 17] = [
    Columna::Prefijo { prefijo: "veh_" }, // id
    Columna::Texto, // type
    Columna::I32 { escala: 1000.0 }, // x
    Columna::I32 { escala: 1000.0 }, // y
    Columna::I32 { escala: 1000.0 }, // z
    Columna::I32 { escala: 1000.0 }, // heading
    Columna::I32 { escala: 1000.0 }, // pitch
    Columna::I32 { escala: 1000.0 }, // roll
    Columna::I32 { escala: 1000.0 }, // vx
    Columna::I32 { escala: 1000.0 }, // vy
    Columna::I32 { escala: 1000.0 }, // vz
    Columna::I32 { escala: 1000.0 }, // speed
    Columna::I32 { escala: 1000.0 }, // steer
    Columna::I32 { escala: 1.0 }, // hp
    Columna::Texto, // occupants
    Columna::U8, // flags
    Columna::U8, // rotor
];

/// `DRONE_COLUMNS`
pub const DRONES: [Columna; 8] = [
    Columna::Prefijo { prefijo: "drone_" }, // id
    Columna::I32 { escala: 100.0 }, // x
    Columna::I32 { escala: 100.0 }, // y
    Columna::I32 { escala: 100.0 }, // z
    Columna::I32 { escala: 1000.0 }, // yaw
    Columna::I32 { escala: 1000.0 }, // pitch
    Columna::U16, // hp
    Columna::I32 { escala: 1000.0 }, // aimYaw
];

/// `PLAYER_HOT_FIELDS`
pub const CAMPOS_CALIENTES: [&str; 27] = [
    "x",
    "y",
    "z",
    "vx",
    "vy",
    "vz",
    "yaw",
    "pitch",
    "state",
    "moveMode",
    "alive",
    "hp",
    "onGround",
    "animWalk",
    "isSliding",
    "isCrouching",
    "isSwimming",
    "equipped",
    "mag",
    "lastSeq",
    "cabinProgress",
    "reloading",
    "isHealing",
    "breath",
    "kills",
    "ads",
    "cover",
];

/// `PLAYER_COLD_FIELDS`
pub const CAMPOS_FRIOS: [&str; 25] = [
    "name",
    "isBot",
    "colorIdx",
    "seatIndex",
    "maxHp",
    "jumpAltitude",
    "reserveAmmo",
    "medkits",
    "bandages",
    "healingItem",
    "unlockedWeapons",
    "weaponSkins",
    "throwables",
    "character",
    "team",
    "parachute",
    "reviving",
    "vehicleId",
    "seat",
    "armor",
    "shield",
    "emote",
    "drone",
    "healEnd",
    "downed",
];

/// `DRONE_HOT_FIELDS`
pub const DRONES_CALIENTES: [&str; 8] = [
    "id",
    "x",
    "y",
    "z",
    "yaw",
    "pitch",
    "hp",
    "aimYaw",
];

/// `DRONE_COLD_FIELDS`
pub const DRONES_FRIOS: [&str; 6] = [
    "type",
    "owner",
    "maxHp",
    "ammo",
    "fired",
    "leaving",
];

/// `PLAYER_PRIVATE_FIELDS`
pub const CAMPOS_PRIVADOS: [&str; 6] = [
    "reserveAmmo",
    "medkits",
    "bandages",
    "throwables",
    "attachments",
    "primaries",
];

/// `KEYFRAME_TICKS`
pub const KEYFRAME_TICKS: u32 = 200;

/// `WILDLIFE_EVERY_TICKS`
pub const WILDLIFE_EVERY_TICKS: u32 = 4;

/// `STORM_EVERY_TICKS`
pub const STORM_EVERY_TICKS: u32 = 5;
