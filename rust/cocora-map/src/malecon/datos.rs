//! Datos del Gran Malecón (`shared/map/maleconData.data.js`, `maleconExtraColliders.data.js`,
//! `maleconRailings.data.js` y las constantes de `shared/config.js` que usa el generador), horneados por
//! `tools/rust/hornearMalecon.mjs` en `datos/malecon.bin` con el formato de `crate::datos`.

use crate::datos::leer;
use crate::huella::Valor;
use std::sync::OnceLock;

const BIN: &[u8] = include_bytes!("../../datos/malecon.bin");

/// Un grupo de `MALECON_EXTRA_COLLIDERS[sector]`: celdas `[x, z, y0, y1]` de 0,4 m.
#[derive(Debug)]
pub struct GrupoExtra {
    pub walkable: bool,
    /// Pieza mudada a la plaza del Sur (su id en `SOUTH_PLAZA.moved`): la pone el mapa unido, no el sector.
    pub piece: Option<String>,
    pub cells: Vec<f64>,
}

/// Una cabina de la Luna del Río.
#[derive(Debug, Clone)]
pub struct Cabina {
    pub angle0: f64,
    /// `localZ || 0`.
    pub local_z: f64,
}

/// La Luna del Río de un sector (`sectorData.ferris`), tal como viene en los datos (sin `FERRIS_LIFT`).
#[derive(Debug, Clone)]
pub struct Ferris {
    pub pivot_world: [f64; 3],
    pub corridor_rot_y: f64,
    pub radius: f64,
    pub angular_speed: f64,
    pub cabin_floor_offset_y: f64,
    pub cabin_height: Option<f64>,
    pub cabin_half_width: Option<f64>,
    pub cabin_half_depth: Option<f64>,
    pub cabins: Vec<Cabina>,
    pub crudo: Valor,
}

/// El Carrusel Veneciano de un sector (`sectorData.carousel`).
#[derive(Debug)]
pub struct Carrusel {
    pub center_world: [f64; 3],
    pub radius: f64,
    pub deck_y: Option<f64>,
    pub angular_speed: f64,
    pub crudo: Valor,
}

/// Una estructura destructible de los datos del sector.
#[derive(Debug)]
pub struct Destructible {
    pub id: String,
    pub sector: String,
    pub name: String,
    pub structure_type: String,
    pub pivot: Vec<f64>,
    pub size: Vec<f64>,
    pub hp: f64,
    pub boxes: Vec<[f64; 6]>,
}

/// Un sector de `MALECON_DATA.sectors`.
#[derive(Debug)]
pub struct SectorDatos {
    /// `sectorKey`: `"central"`, `"north"` o `"south"`.
    pub clave: String,
    /// El objeto entero: es la sección `maleconData` del mapa.
    pub crudo: Valor,
    pub world_half: f64,
    pub walkable_y: f64,
    pub water_y: f64,
    pub river_flow_dir: Option<[f64; 3]>,
    pub road_profile: Vec<[f64; 2]>,
    pub river_edge_profile: Vec<[f64; 2]>,
    pub water_boxes: Vec<[f64; 4]>,
    pub static_boxes: Vec<[f64; 6]>,
    pub ferris: Option<Ferris>,
    pub carrusel: Option<Carrusel>,
    pub destructibles: Vec<Destructible>,
    pub landmarks: Vec<Valor>,
    pub vehicle_spawns: Vec<Valor>,
    pub player_spawn: Valor,
    pub palms_flat: Vec<f64>,
    pub mangroves_flat: Vec<f64>,
    /// `MALECON_EXTRA_COLLIDERS[sectorKey]`, en el orden de `Object.values`.
    pub extra: Vec<GrupoExtra>,
    /// `MALECON_RAILINGS[sectorKey]`: puntos `[x, z]` seguidos (vacío si el sector no tiene).
    pub railings: Vec<f64>,
}

/// Todo `malecon.bin`.
#[derive(Debug)]
pub struct DatosMalecon {
    crudo: Valor,
    pub central: SectorDatos,
    pub norte: SectorDatos,
    pub sur: SectorDatos,
    /// `GRID_SIZE` de `shared/config.js`.
    pub grid_size: f64,
    /// `DEFAULT_MAP_SEED`.
    pub default_seed: f64,
}

impl DatosMalecon {
    /// La pieza de `ruta` (`data.<clave>`, `data.sectors.<sector>`, `extra.<sector>`, `railings.<sector>` o `config`),
    /// como la nombra `huellaDatosMalecon()` de `tools/rust/huellaMalecon.mjs`.
    pub fn pieza(&self, ruta: &str) -> Option<&Valor> {
        let mut v = &self.crudo;
        for parte in ruta.split('.') {
            v = v.campo(parte)?;
        }
        Some(v)
    }

    /// `SURFACE[nombre]`; `None` si no existe (como `SURFACE.WATER_BED`, que da `undefined`).
    pub fn surface(&self, nombre: &str) -> Option<u8> {
        self.pieza("config.SURFACE")
            .and_then(|s| s.campo(nombre))
            .and_then(Valor::num)
            .map(|n| n as u8)
    }

    /// `BLOCK`, tal cual.
    pub fn block(&self) -> &Valor {
        self.pieza("config.BLOCK").expect(FALTA)
    }
}

const FALTA: &str = "malecon.bin no está al día: corre node tools/rust/hornearMalecon.mjs";

pub(crate) fn campo<'a>(v: &'a Valor, clave: &str) -> &'a Valor {
    v.campo(clave)
        .unwrap_or_else(|| panic!("malecon.bin: falta {clave} ({FALTA})"))
}

pub(crate) fn opcional<'a>(v: &'a Valor, clave: &str) -> Option<&'a Valor> {
    v.campo(clave).filter(|x| !matches!(x, Valor::Nulo))
}

/// ¿Verdadero para JS? (`null`, `false`, 0, −0, NaN y el texto vacío no lo son)
pub(crate) fn verdadero(v: &Valor) -> bool {
    match v {
        Valor::Nulo => false,
        Valor::Bool(b) => *b,
        Valor::Num(n) => *n != 0.0 && !n.is_nan(),
        Valor::Texto(t) => !t.is_empty(),
        _ => true,
    }
}

pub(crate) fn num(v: &Valor, clave: &str) -> f64 {
    campo(v, clave)
        .num()
        .unwrap_or_else(|| panic!("malecon.bin: {clave} no es un número"))
}

pub(crate) fn num_opcional(v: &Valor, clave: &str) -> Option<f64> {
    opcional(v, clave).and_then(Valor::num)
}

pub(crate) fn texto(v: &Valor, clave: &str) -> String {
    match campo(v, clave) {
        Valor::Texto(s) => s.clone(),
        _ => panic!("malecon.bin: {clave} no es texto"),
    }
}

pub(crate) fn lista(v: &Valor) -> &[Valor] {
    match v {
        Valor::Arreglo(a) => a,
        _ => panic!("malecon.bin: se esperaba un arreglo ({FALTA})"),
    }
}

pub(crate) fn numeros(v: &Valor) -> Vec<f64> {
    lista(v)
        .iter()
        .map(|x| x.num().expect("malecon.bin: se esperaba un número"))
        .collect()
}

pub(crate) fn fijos<const N: usize>(v: &Valor) -> [f64; N] {
    numeros(v)
        .try_into()
        .unwrap_or_else(|_| panic!("malecon.bin: se esperaban {N} números"))
}

pub(crate) fn filas<const N: usize>(v: Option<&Valor>) -> Vec<[f64; N]> {
    v.map(|v| lista(v).iter().map(fijos::<N>).collect())
        .unwrap_or_default()
}

pub(crate) fn ferris(v: &Valor) -> Ferris {
    Ferris {
        pivot_world: fijos(campo(v, "pivotWorld")),
        corridor_rot_y: num(v, "corridorRotY"),
        radius: num(v, "radius"),
        angular_speed: num(v, "angularSpeed"),
        cabin_floor_offset_y: num(v, "cabinFloorOffsetY"),
        cabin_height: num_opcional(v, "cabinHeight"),
        cabin_half_width: num_opcional(v, "cabinHalfWidth"),
        cabin_half_depth: num_opcional(v, "cabinHalfDepth"),
        cabins: lista(campo(v, "cabins"))
            .iter()
            .map(|c| Cabina {
                angle0: num(c, "angle0"),
                local_z: num_opcional(c, "localZ")
                    .filter(|z| *z != 0.0 && !z.is_nan())
                    .unwrap_or(0.0),
            })
            .collect(),
        crudo: v.clone(),
    }
}

pub(crate) fn carrusel(v: &Valor) -> Carrusel {
    Carrusel {
        center_world: fijos(campo(v, "centerWorld")),
        radius: num(v, "radius"),
        deck_y: num_opcional(v, "deckY"),
        angular_speed: num(v, "angularSpeed"),
        crudo: v.clone(),
    }
}

fn destructible(v: &Valor) -> Destructible {
    Destructible {
        id: texto(v, "id"),
        sector: texto(v, "sector"),
        name: texto(v, "name"),
        structure_type: texto(v, "structureType"),
        pivot: numeros(campo(v, "pivot")),
        size: numeros(campo(v, "size")),
        hp: num(v, "hp"),
        boxes: filas(Some(campo(v, "boxes"))),
    }
}

fn sector(crudo: &Valor, clave: &str) -> SectorDatos {
    let s = campo(campo(campo(crudo, "data"), "sectors"), clave);
    let extra = campo(crudo, "extra").campo(clave).map(|g| match g {
        Valor::Objeto(p) => p
            .iter()
            .map(|(_, g)| GrupoExtra {
                walkable: matches!(campo(g, "walkable"), Valor::Bool(true)),
                piece: g.campo("piece").filter(|p| verdadero(p)).map(|p| match p {
                    Valor::Texto(t) => t.clone(),
                    _ => panic!("malecon.bin: extra.{clave}: piece no es un texto"),
                }),
                cells: numeros(campo(g, "cells")),
            })
            .collect(),
        _ => panic!("malecon.bin: extra.{clave} no es un objeto"),
    });
    let objetos = |k: &str| {
        opcional(s, k)
            .map(|v| lista(v).to_vec())
            .unwrap_or_default()
    };
    SectorDatos {
        clave: texto(s, "sectorKey"),
        crudo: s.clone(),
        // `sectorData.worldHalf || 290`
        world_half: num_opcional(s, "worldHalf")
            .filter(|h| *h != 0.0 && !h.is_nan())
            .unwrap_or(290.0),
        walkable_y: num(s, "walkableY"),
        water_y: num(s, "waterY"),
        river_flow_dir: opcional(s, "riverFlowDir").map(fijos),
        road_profile: filas(opcional(s, "roadProfile")),
        river_edge_profile: filas(opcional(s, "riverEdgeProfile")),
        water_boxes: filas(opcional(s, "waterBoxes")),
        static_boxes: filas(opcional(s, "staticBoxes")),
        ferris: opcional(s, "ferris").map(ferris),
        carrusel: opcional(s, "carousel").map(carrusel),
        destructibles: objetos("destructibles").iter().map(destructible).collect(),
        landmarks: objetos("landmarks"),
        vehicle_spawns: objetos("vehicleSpawns"),
        player_spawn: campo(s, "playerSpawn").clone(),
        palms_flat: opcional(s, "palmsFlat").map(numeros).unwrap_or_default(),
        mangroves_flat: opcional(s, "mangrovesFlat")
            .map(numeros)
            .unwrap_or_default(),
        extra: extra.unwrap_or_default(),
        railings: campo(crudo, "railings")
            .campo(clave)
            .map(numeros)
            .unwrap_or_default(),
    }
}

/// Los datos de `malecon.bin`, leídos una vez.
pub fn datos_malecon() -> &'static DatosMalecon {
    static DATOS: OnceLock<DatosMalecon> = OnceLock::new();
    DATOS.get_or_init(|| {
        let crudo = leer(BIN);
        let config = campo(&crudo, "config");
        DatosMalecon {
            central: sector(&crudo, "central"),
            norte: sector(&crudo, "north"),
            sur: sector(&crudo, "south"),
            grid_size: num(config, "GRID_SIZE"),
            default_seed: num(config, "DEFAULT_MAP_SEED"),
            crudo,
        }
    })
}
