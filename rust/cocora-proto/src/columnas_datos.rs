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
    Columna::Prefijo, // id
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
pub const VEHICULOS: [Columna; 23] = [
    Columna::Prefijo, // id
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
    Columna::I32 { escala: 1000.0 }, // tyaw
    Columna::I32 { escala: 1000.0 }, // tpitch
    Columna::U16, // tammo
    Columna::U8, // tammo2
    Columna::U8, // treload
    Columna::U8, // treload2
];

/// `DRONE_COLUMNS`
pub const DRONES: [Columna; 8] = [
    Columna::Prefijo, // id
    Columna::I32 { escala: 100.0 }, // x
    Columna::I32 { escala: 100.0 }, // y
    Columna::I32 { escala: 100.0 }, // z
    Columna::I32 { escala: 1000.0 }, // yaw
    Columna::I32 { escala: 1000.0 }, // pitch
    Columna::U16, // hp
    Columna::I32 { escala: 1000.0 }, // aimYaw
];
