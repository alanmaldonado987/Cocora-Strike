//! Constantes del mapa unido: las exportaciones de `shared/map/maleconUnified.js` que no son función (piezas
//! `unido.<NOMBRE>` de `datos/malecon.bin`), las de `shared/map/skatepark.js` con su rejilla de alturas
//! (`skatepark.<NOMBRE>`) y `STORM_PHASES_LONG` de `shared/config.js`, horneadas por `tools/rust/hornearMalecon.mjs`.

use crate::huella::Valor;
use crate::malecon::datos::{
    campo, datos_malecon, fijos, lista, num, numeros, opcional, texto, verdadero,
};
use std::sync::OnceLock;

/// Un tramo de `UNIFIED_SEGMENTS`: un sector, corrido (`shift`) y recortado a su ventana de cx.
#[derive(Debug, Clone)]
pub struct Tramo {
    pub key: String,
    pub map_id: String,
    pub shift: [f64; 2],
    pub window: [f64; 2],
    pub mirror: bool,
}

/// `NORTH_URBAN` o `CENTRAL_URBAN`: la urbanización del lado ciudad, corrida tierra adentro.
#[derive(Debug, Clone)]
pub struct Urbanizacion {
    pub from_cz: f64,
    pub shift: f64,
    pub fence_cz: f64,
    pub gates: Vec<f64>,
    pub gate_half: f64,
    /// `roadGate` (falso si falta).
    pub road_gate: bool,
    pub span: [f64; 2],
    pub seed: f64,
    pub clearing: f64,
}

/// Una vía de `UNIFIED_ROAD_LINKS`.
#[derive(Debug, Clone)]
pub struct Via {
    pub points: Vec<[f64; 2]>,
    pub width: f64,
    pub y: f64,
}

/// Un choque de `UNIFIED_ROADBLOCKS` en un extremo (`end` 0 o 1).
#[derive(Debug, Clone)]
pub struct Bloqueo {
    pub end: usize,
    pub cz: f64,
    pub w: f64,
    pub kind: String,
}

/// `SKATEPARK_HEIGHTS`: altura del piso en cm (`-32768` = sin piso), fila por fila (`iz * nx + ix`).
#[derive(Debug, Clone)]
pub struct RejillaSkate {
    pub x0: f64,
    pub z0: f64,
    pub step: f64,
    pub nx: usize,
    pub nz: usize,
    pub alturas: Vec<i16>,
}

/// Las constantes del mapa unido.
#[derive(Debug)]
pub struct ConstantesUnido {
    /// `UNIFIED_SEGMENTS`: central, north y south, en ese orden.
    pub tramos: Vec<Tramo>,
    /// `UNIFIED_WORLD_HALF`.
    pub world_half: f64,
    /// `UNIFIED_CITY_LIMIT_CZ`.
    pub city_limit_cz: f64,
    /// `NORTH_URBAN`.
    pub norte: Urbanizacion,
    /// `CENTRAL_URBAN`.
    pub central: Urbanizacion,
    /// `UNIFIED_ROAD_LINKS`.
    pub vias: Vec<Via>,
    /// `UNIFIED_ROADBLOCKS`.
    pub bloqueos: Vec<Bloqueo>,
    /// `SKATEPARK_DECK_Y`.
    pub skate_deck_y: f64,
    pub skate: RejillaSkate,
}

impl ConstantesUnido {
    /// La constante horneada `nombre`: `unido.<NOMBRE>`, `skatepark.<NOMBRE>` o `config.STORM_PHASES_LONG`.
    pub fn crudo(&self, nombre: &str) -> &'static Valor {
        datos_malecon().pieza(nombre).unwrap_or_else(|| {
            panic!("malecon.bin no trae {nombre}: corre node tools/rust/hornearMalecon.mjs")
        })
    }
}

/// `decodeBase64` de `shared/map/skatepark.js`: quita los `=` del final y salta lo que no es del alfabeto.
pub fn decodificar_base64(s: &str) -> Vec<u8> {
    const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut mapa = [-1i16; 128];
    for (i, &c) in A.iter().enumerate() {
        mapa[c as usize] = i as i16;
    }
    let limpio = s.trim_end_matches('=');
    let mut out = Vec::with_capacity(limpio.len() * 3 / 4);
    let (mut buf, mut bits) = (0u32, 0u32);
    for c in limpio.chars() {
        // (charCodeAt fuera de 0..128 da undefined en el Int16Array: tampoco cuenta)
        let v = if (c as u32) < 128 {
            mapa[c as usize]
        } else {
            -1
        };
        if v < 0 {
            continue;
        }
        buf = (buf << 6) | v as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    out
}

fn urbanizacion(v: &Valor) -> Urbanizacion {
    Urbanizacion {
        from_cz: num(v, "fromCz"),
        shift: num(v, "shift"),
        fence_cz: num(v, "fenceCz"),
        gates: numeros(campo(v, "gates")),
        gate_half: num(v, "gateHalf"),
        road_gate: opcional(v, "roadGate").is_some_and(verdadero),
        span: fijos::<2>(campo(v, "span")),
        seed: num(v, "seed"),
        clearing: num(v, "clearing"),
    }
}

fn leer() -> ConstantesUnido {
    let d = datos_malecon();
    let c = |ruta: &str| {
        d.pieza(ruta).unwrap_or_else(|| {
            panic!("malecon.bin no trae {ruta}: corre node tools/rust/hornearMalecon.mjs")
        })
    };
    let solo = |ruta: &str| {
        c(ruta)
            .num()
            .unwrap_or_else(|| panic!("{ruta} no es un número"))
    };
    let tramos = lista(c("unido.UNIFIED_SEGMENTS"))
        .iter()
        .map(|s| Tramo {
            key: texto(s, "key"),
            map_id: texto(s, "mapId"),
            shift: fijos::<2>(campo(s, "shift")),
            window: fijos::<2>(campo(s, "window")),
            mirror: verdadero(campo(s, "mirror")),
        })
        .collect();
    let vias = lista(c("unido.UNIFIED_ROAD_LINKS"))
        .iter()
        .map(|v| Via {
            points: lista(campo(v, "points")).iter().map(fijos::<2>).collect(),
            width: num(v, "width"),
            y: num(v, "y"),
        })
        .collect();
    let bloqueos = lista(c("unido.UNIFIED_ROADBLOCKS"))
        .iter()
        .map(|b| Bloqueo {
            end: num(b, "end") as usize,
            cz: num(b, "cz"),
            w: num(b, "w"),
            kind: texto(b, "kind"),
        })
        .collect();
    let h = c("skatepark.SKATEPARK_HEIGHTS");
    let bytes = decodificar_base64(&texto(h, "b64"));
    // new Int16Array(bytes.buffer): little-endian, y un byte suelto al final no cuenta
    let alturas = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&p| i16::from_le_bytes(p))
        .collect();
    ConstantesUnido {
        tramos,
        world_half: solo("unido.UNIFIED_WORLD_HALF"),
        city_limit_cz: solo("unido.UNIFIED_CITY_LIMIT_CZ"),
        norte: urbanizacion(c("unido.NORTH_URBAN")),
        central: urbanizacion(c("unido.CENTRAL_URBAN")),
        vias,
        bloqueos,
        skate_deck_y: solo("skatepark.SKATEPARK_DECK_Y"),
        skate: RejillaSkate {
            x0: num(h, "x0"),
            z0: num(h, "z0"),
            step: num(h, "step"),
            nx: num(h, "nx") as usize,
            nz: num(h, "nz") as usize,
            alturas,
        },
    }
}

/// Las constantes del mapa unido, leídas una vez.
pub fn constantes_unido() -> &'static ConstantesUnido {
    static C: OnceLock<ConstantesUnido> = OnceLock::new();
    C.get_or_init(leer)
}
