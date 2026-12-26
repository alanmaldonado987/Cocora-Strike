//! Un sector del Gran Malecón como lo arma `generateMaleconMap(seed, id)` de `shared/map/maleconMap.js`:
//! colisionadores (barandas, miradores, muro, árboles, rueda, carrusel y destructibles; en la Zona Sur, los de
//! `sur::colisiones`), piezas móviles, botín, rejillas y las consultas del mapa. En la Zona Sur, el suelo, el agua, el
//! botín y los lugares salen de [`SueloSur`].

use super::atracciones::{disco_carrusel, levantar, losa_girada, losa_rueda, FERRIS_PLATFORM_TOP};
use super::corredor::{
    a_corredor, a_mundo, escalonar, perfil_cz, radio_arbol, velocidad_corriente,
};
use super::datos::{datos_malecon, Ferris, SectorDatos};
use super::moviles::Moviles;
use super::muro::{muro_cz, postes_muro, RIVER_WALL_BOTTOM, RIVER_WALL_TOP};
use super::sur::colisiones::{caja_glb_omitida, colisiones_paseo};
use super::sur::levadizo::Orden;
use super::sur::suelo::{linea_estado, SueloSur, PASOS_PUENTE};
use super::sur::trazado::{franjas, MarcoCalle72};
use super::sur::zonas::arbol_oculto_sur;
use super::IdSector;
use crate::consultas::{bandera as flag, hash_mapa, hx};
use crate::deslizar::deslizar_horizontal;
use crate::espacial::{Forma, IndiceColisiones, Meta, RejillaExclusion};
use crate::huella::{huella, sha_lineas, AHuella, Valor};
use cocora_math::{js, Mulberry32};
use std::collections::{BTreeMap, HashSet};
use std::f64::consts::FRAC_1_SQRT_2 as S;

/// Una calle de `SECTOR_LINK_ROADS`: puntos `[cx, cz]` del sector y media anchura.
type Calle = (&'static [[f64; 2]], f64);

/// `SECTOR_LINK_ROADS.central` y `.north`: calles que unen los sectores (sin árboles encima).
const CALLES_CENTRAL: [Calle; 2] = [
    (&[[100.0, 24.06], [100.0, 337.56]], 3.5),
    (
        &[
            [202.0, 336.96],
            [210.0, 338.06],
            [220.0, 345.06],
            [228.0, 353.06],
            [234.0, 358.86],
        ],
        3.5,
    ),
];
const CALLES_NORTE: [Calle; 1] = [(
    &[
        [-201.0, 334.07],
        [-193.0, 335.17],
        [-183.0, 342.17],
        [-175.0, 350.17],
        [-169.0, 355.97],
    ],
    3.5,
)];

/// `EXTRA_DESTRUCTIBLE_WALLS.destructible_pabellon_cristal`: `[x0, z0, x1, z1, top, base]` (en JS la base que falta es
/// 0,08). El vidrio trae su puerta con el dintel, y el muro de servicio va relleno por el medio.
const PAREDES_PABELLON: [[f64; 6]; 19] = [
    [29.77, 17.18, 36.79, 10.17, 5.6, 0.08],
    [36.79, 10.17, 37.96, 8.99, 5.6, 0.08],
    [37.96, 8.99, 38.97, 9.65, 5.6, 0.08],
    [38.97, 9.65, 44.68, 13.44, 5.6, 0.08],
    [44.68, 13.44, 45.43, 14.21, 5.6, 0.08],
    [45.43, 14.21, 46.45, 15.22, 5.6, 0.08],
    [46.45, 15.22, 48.42, 17.19, 5.6, 2.5],
    [48.42, 17.19, 50.19, 18.96, 5.6, 0.08],
    [50.19, 18.96, 50.99, 20.17, 5.6, 0.08],
    [50.99, 20.17, 54.65, 25.68, 5.6, 0.08],
    [54.65, 25.68, 53.47, 26.85, 5.6, 0.08],
    [53.47, 26.85, 46.46, 33.87, 5.6, 0.08],
    [29.2, 17.47, 46.17, 34.44, 4.9, 0.08],
    [30.05, 16.62, 47.02, 33.59, 4.9, 0.08],
    [29.2, 17.47, 30.05, 16.62, 4.9, 0.08],
    [46.17, 34.44, 47.02, 33.59, 4.9, 0.08],
    [29.63, 17.05, 46.6, 34.02, 4.9, 0.08],
    [29.77, 17.18, 29.2, 17.47, 5.6, 0.08],
    [46.46, 33.87, 46.17, 34.44, 5.6, 0.08],
];
/// `PAVILION_SLAB` (`maleconOpenings.js`), la única de `DESTRUCTIBLE_SLABS`: `[cx0, cx1, cz0, cz1]`, base y tope.
const LOSA_PABELLON: [f64; 4] = [33.0, 57.0, -21.25, -7.75];
const LOSA_PABELLON_BASE: f64 = 0.1;
const LOSA_PABELLON_TOPE: f64 = 0.5;
/// `CORRIDOR_ROT_Y`.
const GIRO_CORREDOR: f64 = -std::f64::consts::PI / 4.0;
/// `DESTRUCTIBLE_FOOTPRINTS` (no se exporta): huella real de las estructuras giradas 45° en el marco del sector,
/// `[cx0, cx1, cz0, cz1]`, alto y, si va en alto, desde dónde.
#[rustfmt::skip]
const HUELLAS: [(&str, [f64; 4], f64, Option<f64>); 22] = [
    ("central:destructible_commercial_03", [-55.0, -37.0, 60.96, 70.96], 4.4, None),
    ("central:destructible_commercial_04", [-33.0, -19.0, 60.96, 70.96], 4.4, None),
    ("central:destructible_commercial_05", [9.0, 31.0, 60.46, 71.46], 4.4, None),
    ("central:destructible_warehouse_01", [67.0, 93.0, 70.96, 86.96], 6.49, None),
    ("central:destructible_warehouse_02", [98.0, 122.0, 72.46, 87.46], 6.49, None),
    ("central:destructible_warehouse_03", [147.0, 169.0, 74.46, 89.46], 6.49, None),
    ("central:destructible_warehouse_04", [174.0, 194.0, 74.96, 88.96], 6.49, None),
    ("north:destructible_restaurant_01", [59.8, 72.2, -7.33, 0.27], 4.05, None),
    ("north:destructible_restaurant_02", [77.8, 90.2, -7.33, 0.27], 4.05, None),
    ("north:destructible_restaurant_03", [95.8, 108.2, -7.33, 0.27], 4.05, None),
    ("north:destructible_restaurant_04", [113.8, 126.2, -7.33, 0.27], 4.05, None),
    ("north:destructible_restaurant_05", [131.8, 144.2, -7.33, 0.27], 4.05, None),
    ("north:destructible_kiosk_01", [-45.1, -38.9, -11.73, -8.03], 3.1, None),
    ("north:destructible_kiosk_02", [-57.2, -50.8, -16.83, -12.83], 3.1, None),
    ("north:destructible_kiosk_03", [-69.2, -62.8, -8.83, -4.83], 3.1, None),
    ("north:destructible_kiosk_04", [-81.2, -74.8, -13.43, -9.63], 3.1, None),
    ("north:destructible_kiosk_05", [-141.2, -134.8, -13.93, -9.73], 3.1, None),
    ("north:destructible_kiosk_06", [-151.2, -144.8, -21.33, -17.43], 3.1, None),
    ("north:destructible_caiman_sculpture_01", [-88.0, -85.2, -22.43, -20.13], 4.5, None),
    ("north:destructible_caiman_sculpture_01", [-99.4, -82.4, -22.63, -18.03], 8.3, Some(3.6)),
    ("north:destructible_caiman_sculpture_02", [-132.0, -129.2, -22.23, -19.73], 4.5, None),
    ("north:destructible_caiman_sculpture_02", [-134.6, -117.4, -21.83, -18.53], 8.3, Some(3.6)),
];

/// `footprintPosts([cx0, cx1, cz0, cz1, top, from])`: las cajas de una huella y si se pisan. En tierra, el contorno y un
/// techo pisable; en alto, rellena.
fn postes_de_huella(
    [cx0, cx1, cz0, cz1]: [f64; 4],
    top: f64,
    desde: Option<f64>,
    out: &mut Vec<([f64; 6], bool)>,
) {
    let (half, inset) = (0.3, 0.3);
    let paso = if desde.is_none() { 0.6 } else { 0.75 };
    let nx = js::max(1.0, js::ceil((cx1 - cx0 - 2.0 * inset) / paso));
    let nz = js::max(1.0, js::ceil((cz1 - cz0 - 2.0 * inset) / paso));
    for i in 0..=nx as usize {
        for j in 0..=nz as usize {
            let (i, j) = (i as f64, j as f64);
            if desde.is_none() && i > 0.0 && i < nx && j > 0.0 && j < nz {
                continue;
            }
            let cx = cx0 + inset + ((cx1 - cx0 - 2.0 * inset) * i) / nx;
            let cz = cz0 + inset + ((cz1 - cz0 - 2.0 * inset) * j) / nz;
            let (x, z) = ((cx - cz) * S, (cx + cz) * S);
            let y0 = desde.unwrap_or(0.08);
            out.push(([x - half, x + half, y0, top, z - half, z + half], false));
        }
    }
    if desde.is_none() {
        let rx = js::max(1.0, js::ceil((cx1 - cx0 - 1.2) / 0.75));
        let rz = js::max(1.0, js::ceil((cz1 - cz0 - 1.2) / 0.75));
        for i in 0..=rx as usize {
            for j in 0..=rz as usize {
                let cx = cx0 + 0.6 + ((cx1 - cx0 - 1.2) * i as f64) / rx;
                let cz = cz0 + 0.6 + ((cz1 - cz0 - 1.2) * j as f64) / rz;
                let (x, z) = ((cx - cz) * S, (cx + cz) * S);
                out.push(([x - 0.6, x + 0.6, top - 0.3, top, z - 0.6, z + 0.6], true));
            }
        }
    }
}
/// `EXTRA_STATIC_BOXES.north` y `EXTRA_STATIC_CYLINDERS.north`.
const CAJAS_NORTE: [[f64; 6]; 2] = [
    [8.27, 12.09, 0.25, 2.94, 4.31, 8.13],
    [17.32, 21.14, 0.25, 2.94, 13.36, 17.18],
];
const CILINDROS_NORTE: [[f64; 5]; 1] = [[4.95, -19.09, 0.75, 0.45, 3.85]];

pub(crate) const LOOT_HINTS: [&str; 10] = [
    "rifle", "smg", "shotgun", "sniper", "pistol", "medkit", "bandage", "ammo", "grenade", "armor",
];
/// `FRUIT_TREE.maxFruits`.
const MAX_FRUTAS: f64 = 3.0;
/// Las listas de `interiorItems`, vacías.
pub(crate) const INTERIORES: [&str; 17] = [
    "tables",
    "chairs",
    "shelves",
    "counters",
    "beds",
    "rugs",
    "paintings",
    "lamps",
    "schoolDesks",
    "schoolChalkboards",
    "restaurantTables",
    "cafeBars",
    "shopShelves",
    "churchPews",
    "churchAltars",
    "sofas",
    "coffeeBags",
];
/// Claves del Valle que el sector trae como `[]`.
pub(crate) const VACIAS: [&str; 15] = [
    "mountainPeaks",
    "trailSegments",
    "riverCrossings",
    "buildings",
    "eraStructures",
    "destructibleHouses",
    "ruinedHouses",
    "caves",
    "bridges",
    "ruins",
    "logPiles",
    "doors",
    "windows",
    "props",
    "wildlifeSpawns",
];
/// Puntos no finitos de las líneas `limite` (`LIMITES` de `tools/rust/huellaMalecon.mjs`).
pub(crate) const LIMITES: [[f64; 3]; 9] = [
    [f64::NAN, 0.0, 0.0],
    [0.0, 0.0, f64::NAN],
    [0.0, f64::NAN, 0.0],
    [f64::INFINITY, 0.0, 0.0],
    [f64::NEG_INFINITY, 0.0, 5.0],
    [0.0, 0.0, f64::INFINITY],
    [5.0, f64::NEG_INFINITY, 5.0],
    [-0.0, -0.0, -0.0],
    [f64::NAN, f64::NAN, f64::NAN],
];
/// Tiempos fijos del reloj en las consultas `reloj` (`RELOJES` de `tools/rust/huellaMalecon.mjs`).
pub(crate) const RELOJES: [f64; 11] = [
    0.0, 0.05, 1.0, 2.5, 10.0, 33.3, 60.0, 125.75, 600.0, 3599.9, 86400.0,
];

/// ¿`texto` contiene alguna de `partes`, sin importar mayúsculas? (las expresiones `/a|b/i` de JS)
fn contiene(texto: &str, partes: &[&str]) -> bool {
    let t = texto.to_lowercase();
    partes.iter().any(|p| t.contains(p))
}

/// `x || 1`
fn o_uno(x: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        1.0
    } else {
        x
    }
}

/// Una palmera o un mangle (`maleconTrees`).
#[derive(Debug, Clone)]
struct Arbol {
    mangle: bool,
    variant: f64,
    inst_index: f64,
    x: f64,
    y: f64,
    z: f64,
    scale: f64,
    destroyed: bool,
    frutas: f64,
    col: usize,
}

/// Un punto de botín (`lootSpawns`).
#[derive(Debug, Clone)]
struct Botin {
    x: f64,
    y: f64,
    z: f64,
    hint: &'static str,
    high: bool,
}

/// El mapa de un sector.
#[derive(Debug, Clone)]
pub struct Sector {
    id: IdSector,
    seed: f64,
    datos: &'static SectorDatos,
    colisiones: IndiceColisiones,
    exclusion: RejillaExclusion,
    moviles: Moviles,
    arboles: Vec<Arbol>,
    /// Índice en `datos.destructibles` y sus colisionadores.
    destructibles: Vec<(usize, Vec<usize>)>,
    ferris: Option<Ferris>,
    /// Zona Sur: su suelo, agua, botín y lugares (`None` en Central y Norte).
    sur: Option<SueloSur>,
    /// Zona Sur: `basculeColliders`, que solo chocan con el tablero del levadizo abajo.
    levadizo: Vec<usize>,
    landmarks: Vec<Valor>,
    botin: Vec<Botin>,
    alturas: Vec<f32>,
    superficies: Vec<u8>,
    world_half: f64,
    water_y: f64,
    river_bed_y: f64,
    span_cx: f64,
}

/// Agrega una caja sin `meta` a la rejilla general.
#[allow(clippy::too_many_arguments)]
fn caja(
    col: &mut IndiceColisiones,
    b: [f64; 6],
    walkable: bool,
    tag: &'static str,
    meta: Option<usize>,
) -> usize {
    col.agregar_caja(
        b[0], b[1], b[2], b[3], b[4], b[5], walkable, tag, meta, false,
    )
}

impl Sector {
    /// `generateMaleconMap(seed, id)`.
    pub fn generar(id: IdSector, seed: f64) -> Sector {
        let d = datos_malecon();
        let datos = match id {
            IdSector::Central => &d.central,
            IdSector::Norte => &d.norte,
            IdSector::Sur => &d.sur,
        };
        let norte = id == IdSector::Norte;
        let es_sur = id == IdSector::Sur;
        let salt: i32 = match id {
            IdSector::Norte => 0x4e4f5254,
            IdSector::Sur => 0x534f5554,
            IdSector::Central => 0x43454e54,
        };
        // `((seed || DEFAULT_MAP_SEED) ^ salt) >>> 0`
        let base = if seed == 0.0 || seed.is_nan() {
            d.default_seed
        } else {
            seed
        };
        let mut rng = Mulberry32::new((js::to_int32(base) ^ salt) as u32);
        let mut col = IndiceColisiones::nuevo(10.0, 2.0);
        let exclusion = RejillaExclusion::nueva(8.0);

        let walk_y = datos.walkable_y;
        // 1. Colisiones extra del GLB (sin las piezas mudadas a la plaza del Sur), barrotes, miradores y muro de la
        // orilla. En la Zona Sur, la baranda la pone colisiones_paseo y no hay muro
        if !es_sur {
            for g in datos.extra.iter().filter(|g| g.piece.is_none()) {
                for c in g.cells.as_chunks::<4>().0 {
                    let (x, z) = (c[0], c[1]);
                    caja(
                        &mut col,
                        [x - 0.2, x + 0.2, js::min(c[2], 0.2), c[3], z - 0.2, z + 0.2],
                        g.walkable,
                        "malecon_static",
                        None,
                    );
                }
            }
            let rail = &datos.railings;
            assert!(
                !rail.is_empty(),
                "el sector {} no trae MALECON_RAILINGS: railingBoxPosts no tiene puerto",
                datos.clave
            );
            for p in rail.as_chunks::<2>().0 {
                let (x, z) = (p[0], p[1]);
                caja(
                    &mut col,
                    [x - 0.2, x + 0.2, 0.24, 1.47, z - 0.2, z + 0.2],
                    false,
                    "railing",
                    None,
                );
            }
            // (la clave de JS es el texto `${kx},${kz}`: −0 y 0 son la misma)
            let mut celdas: HashSet<(i64, i64)> = HashSet::new();
            for p in rail.as_chunks::<2>().0 {
                let (pcx, pcz) = a_corredor(p[0], p[1]);
                let edge = perfil_cz(&datos.river_edge_profile, pcx);
                if pcz > edge - 0.3 {
                    continue;
                }
                let mut cz = pcz + 0.2;
                while cz <= edge + 0.6 {
                    let kx = js::round(pcx / 0.6);
                    let kz = js::round(cz / 0.6);
                    if celdas.insert((kx as i64, kz as i64)) {
                        let (x, z) = a_mundo(kx * 0.6, kz * 0.6);
                        caja(
                            &mut col,
                            [
                                x - 0.55,
                                x + 0.55,
                                walk_y - 0.35,
                                walk_y,
                                z - 0.55,
                                z + 0.55,
                            ],
                            true,
                            "bridge_deck",
                            None,
                        );
                    }
                    cz += 0.6;
                }
            }

            // 1a. Muro de la orilla
            let (from, to) = if norte {
                (-175.0, 175.0)
            } else {
                (-230.0, 228.0)
            };
            let muro = col.nuevo_meta(Meta::Objeto(Valor::objeto([(
                "riverWall",
                Valor::Bool(true),
            )])));
            for [x, z, r] in postes_muro(id, from, to) {
                col.agregar_cilindro(
                    x,
                    z,
                    r,
                    RIVER_WALL_BOTTOM,
                    RIVER_WALL_TOP,
                    "malecon_static",
                    Some(muro),
                );
            }
        }

        // 1b. Cajas fijas del sector (la cerca de malla del GLB se trepa). En la Zona Sur, sin las que reemplaza o tapa
        // su trazado, y después las del paseo ensanchado
        let perfil = &datos.road_profile;
        let c72 = es_sur.then(|| MarcoCalle72::new(perfil));
        for b in &datos.static_boxes {
            if es_sur && caja_glb_omitida(perfil, b) {
                continue;
            }
            let cerca = js::abs(b[2] - 0.24) < 0.02 && js::abs(b[3] - 2.05) < 0.02;
            caja(
                &mut col,
                *b,
                false,
                if cerca {
                    "tall_fence"
                } else {
                    "malecon_static"
                },
                None,
            );
        }

        let levadizo = c72
            .as_ref()
            .map_or_else(Vec::new, |m| colisiones_paseo(&mut col, perfil, m));

        // 1b-2. Tablero del puente del GLB (en la Zona Sur, los tableros son de colisiones_paseo)
        if let Some(p) = datos
            .destructibles
            .iter()
            .find(|d| !es_sur && contiene(&d.name, &["bridge_campina"]))
        {
            let (bx, bz) = (p.pivot[0], p.pivot[2]);
            caja(
                &mut col,
                [bx - 16.0, bx + 16.0, -0.2, 0.34, bz - 16.0, bz + 16.0],
                true,
                "bridge_deck",
                None,
            );
        }

        // 1c. Palmeras y mangles
        let mut arboles: Vec<Arbol> = Vec::new();
        for (mangle, flat) in [(false, &datos.palms_flat), (true, &datos.mangroves_flat)] {
            let e = escalonar(flat);
            for (i, a) in e.as_chunks::<4>().0.iter().enumerate() {
                let (x, y, z) = (a[0], a[1], a[2]);
                let scale = o_uno(a[3]);
                let id_arbol = arboles.len();
                let m = col.nuevo_meta(Meta::Objeto(Valor::objeto([(
                    "treeId",
                    Valor::Num(id_arbol as f64),
                )])));
                let variant = if mangle { i % 3 } else { 0 };
                let c = if mangle {
                    let r = radio_arbol(variant, js::max(0.75, js::min(1.55, scale)), 5.4);
                    col.agregar_cilindro(x, z, r, y, y + 3.6 * scale, "malecon_tree", Some(m))
                } else {
                    col.agregar_cilindro(
                        x,
                        z,
                        0.34 * scale,
                        y,
                        y + 6.5 * scale,
                        "malecon_tree",
                        Some(m),
                    )
                };
                let hidden = arbol_oculto(datos, c72.as_ref(), mangle, x, z);
                if hidden {
                    col.colisionador_mut(c).enabled = false;
                }
                arboles.push(Arbol {
                    mangle,
                    variant: variant as f64,
                    inst_index: i as f64,
                    x,
                    y,
                    z,
                    scale,
                    destroyed: hidden,
                    frutas: if mangle && variant == 2 && !hidden {
                        MAX_FRUTAS
                    } else {
                        0.0
                    },
                    col: c,
                });
            }
        }

        // 2. Piezas fijas sin colisión en el GLB, losa de la rueda y disco del carrusel
        if norte {
            for b in CAJAS_NORTE {
                caja(&mut col, b, false, "malecon_static", None);
            }
            for c in CILINDROS_NORTE {
                col.agregar_cilindro(c[0], c[1], c[2], c[3], c[4], "malecon_static", None);
            }
        }
        let ferris = datos.ferris.as_ref().map(levantar);
        if let Some(f) = &ferris {
            for [x0, x1, z0, z1] in losa_rueda(f) {
                caja(
                    &mut col,
                    [x0, x1, 0.2, FERRIS_PLATFORM_TOP, z0, z1],
                    true,
                    "ferris_platform",
                    None,
                );
            }
        }
        if let Some(car) = &datos.carrusel {
            let deck = car.deck_y.expect("malecon.bin: carousel.deckY");
            for [x0, x1, z0, z1] in disco_carrusel(car, 0.5) {
                caja(
                    &mut col,
                    [x0, x1, car.center_world[1], deck, z0, z1],
                    true,
                    "carousel_deck",
                    None,
                );
            }
        }

        // 3. Destructibles (ni el puente viejo ni las bodegas del Sur, ni los del Central que se mudaron a su plaza)
        let mudados = ["skatepark", "shakira", "soccer", "volleyball", "playground"];
        let mut destructibles = Vec::new();
        for (k, item) in datos.destructibles.iter().enumerate() {
            if es_sur && contiene(&item.name, &["bridge_campina", "warehouse"]) {
                continue;
            }
            if id == IdSector::Central && contiene(&item.name, &mudados) {
                continue;
            }
            let m = col.nuevo_meta(Meta::Objeto(Valor::objeto([(
                "destructibleId",
                Valor::Texto(item.id.clone()),
            )])));
            let mut cajas = Vec::new();
            for (_, h, top, desde) in HUELLAS.iter().filter(|h| h.0 == item.id) {
                postes_de_huella(*h, *top, *desde, &mut cajas);
            }
            if cajas.is_empty() {
                cajas = item.boxes.iter().map(|b| (*b, false)).collect();
            }
            let mut cols: Vec<usize> = cajas
                .iter()
                .map(|(b, pisa)| caja(&mut col, *b, *pisa, "malecon_destructible", Some(m)))
                .collect();
            let es_pabellon = item.name == "destructible_pabellon_cristal";
            let paredes: &[[f64; 6]] = if es_pabellon { &PAREDES_PABELLON } else { &[] };
            for &[x0, z0, x1, z1, top, base] in paredes {
                let n = js::max(1.0, js::ceil(js::hypot(&[x1 - x0, z1 - z0]) / 0.5));
                let mut i = 0.0;
                while i <= n {
                    let x = x0 + ((x1 - x0) * i) / n;
                    let z = z0 + ((z1 - z0) * i) / n;
                    cols.push(caja(
                        &mut col,
                        [x - 0.3, x + 0.3, base, top, z - 0.3, z + 0.3],
                        false,
                        "malecon_destructible",
                        Some(m),
                    ));
                    i += 1.0;
                }
            }
            if es_pabellon {
                let [cx0, cx1, cz0, cz1] = LOSA_PABELLON;
                let cx = (cx0 + cx1) / 2.0;
                let cz = (cz0 + cz1) / 2.0;
                let (medio_x, medio_z) = ((cx1 - cx0) / 2.0, (cz1 - cz0) / 2.0);
                for [x0, x1, z0, z1] in losa_girada(
                    (cx - cz) * S,
                    (cx + cz) * S,
                    medio_x,
                    medio_z,
                    GIRO_CORREDOR,
                ) {
                    cols.push(caja(
                        &mut col,
                        [x0, x1, LOSA_PABELLON_BASE, LOSA_PABELLON_TOPE, z0, z1],
                        true,
                        "malecon_destructible",
                        Some(m),
                    ));
                }
            }
            destructibles.push((k, cols));
        }

        // 4b. Piezas móviles, en el reloj 0: parque y tablero del levadizo (Sur), rueda y carrusel
        let mut moviles = Moviles::default();
        if es_sur {
            moviles.agregar_parque(&mut col, perfil);
            moviles.agregar_hojas_levadizo(&mut col, perfil);
        }
        if let Some(f) = &ferris {
            moviles.agregar_rueda(&mut col, f);
        }
        if let Some(car) = &datos.carrusel {
            moviles.agregar_carrusel(&mut col, car);
        }
        moviles.update(&mut col, 0.0, 0.0);

        // 5. Landmarks (el skatepark y la estatua del Central se mudaron a la plaza del Sur; los del Sur, de SueloSur)
        let landmarks = if es_sur {
            Vec::new()
        } else {
            datos
                .landmarks
                .iter()
                .filter(|l| {
                    let nombre = match l.campo("name") {
                        Some(Valor::Texto(t)) => t.as_str(),
                        _ => "",
                    };
                    norte || !contiene(nombre, &["skatepark", "shakira"])
                })
                .cloned()
                .collect()
        };

        // 6. Botín a lo largo del paseo (el del Sur, de SueloSur)
        let span_cx = match id {
            IdSector::Norte => 145.0,
            IdSector::Central => 195.0,
            IdSector::Sur => 210.0,
        };
        let mut botin = Vec::with_capacity(64);
        for i in 0..if es_sur { 0 } else { 64 } {
            let cx =
                -span_cx + (f64::from(i) / 63.0) * (span_cx * 2.0) + (rng.next_f64() - 0.5) * 8.0;
            let cz = -18.0 + rng.next_f64() * 26.0;
            let wx = js::to_fixed((cx - cz) * S, 2);
            let wz = js::to_fixed((cx + cz) * S, 2);
            let hint = LOOT_HINTS[js::floor(rng.next_f64() * LOOT_HINTS.len() as f64) as usize];
            // Norte: el que cae en el pabellón va sobre su losa
            let [cx0, cx1, cz0, cz1] = LOSA_PABELLON;
            let en_losa = norte && cx > cx0 && cx < cx1 && cz > cz0 && cz < cz1;
            let piso = if en_losa { LOSA_PABELLON_TOPE } else { walk_y };
            botin.push(Botin {
                x: js::to_fixed(wx, 2),
                y: piso + 0.04,
                z: js::to_fixed(wz, 2),
                hint,
                high: i % 5 == 0,
            });
        }

        let world_half = datos.world_half;
        let water_y = datos.water_y;
        let mut s = Sector {
            id,
            seed,
            datos,
            colisiones: col,
            exclusion,
            moviles,
            arboles,
            destructibles,
            ferris,
            sur: es_sur.then(|| SueloSur::generar(seed)),
            levadizo,
            landmarks,
            botin,
            alturas: Vec::new(),
            superficies: Vec::new(),
            world_half,
            water_y,
            river_bed_y: water_y - 2.6,
            span_cx,
        };
        if !es_sur {
            s.rejillas(d.grid_size);
        }
        s
    }

    /// 7. `heightGrid` y `surfaceGrid` sobre ±`worldHalf`.
    fn rejillas(&mut self, grid_size: f64) {
        let d = datos_malecon();
        let n = grid_size as usize + 1;
        let span = self.world_half * 2.0;
        // (asignar `undefined` a un Uint8Array guarda 0)
        let sup = |nombre| d.surface(nombre).unwrap_or(0);
        let (agua, cobble, trail, pasto) = (
            sup("WATER_BED"),
            sup("TOWN_COBBLESTONE"),
            sup("DIRT_TRAIL"),
            sup("GRASS"),
        );
        self.alturas = vec![0.0; n * n];
        self.superficies = vec![0; n * n];
        for vz in 0..n {
            let wz = (vz as f64 - grid_size / 2.0) * (span / grid_size);
            for vx in 0..n {
                let wx = (vx as f64 - grid_size / 2.0) * (span / grid_size);
                let (cx, cz) = a_corredor(wx, wz);
                let (h, s) = if self.rio_en(cx, cz, 0.35) {
                    (self.river_bed_y, agua)
                } else if cz < 10.0 {
                    (self.datos.walkable_y, cobble)
                } else if cz < 24.0 {
                    (0.25, trail)
                } else {
                    (0.2, pasto)
                };
                self.alturas[vz * n + vx] = h as f32;
                self.superficies[vz * n + vx] = s;
            }
        }
    }

    /// `getRiverEdgeCz(cx)`: en Central y Norte, el muro de la orilla más 10 cm.
    pub fn borde_rio(&self, cx: f64) -> f64 {
        match &self.sur {
            Some(sur) => sur.borde_rio(cx),
            None => muro_cz(self.id, cx).expect("Central y Norte tienen muro") + 0.1,
        }
    }

    /// `riverAt(cx, cz, pad)`: JS pregunta `cz >= borde - pad` para decir que no, así que con NaN sí hay río.
    fn rio_en(&self, cx: f64, cz: f64, pad: f64) -> bool {
        let limite = self.borde_rio(cx) - pad;
        cz < limite || cz.is_nan() || limite.is_nan()
    }

    /// `riverAt(…) || isInsideWaterBox(wx, wz)`
    fn agua_en(&self, wx: f64, wz: f64, pad: f64) -> bool {
        let (cx, cz) = a_corredor(wx, wz);
        self.rio_en(cx, cz, pad)
            || self
                .datos
                .water_boxes
                .iter()
                .any(|b| wx >= b[0] && wx <= b[1] && wz >= b[2] && wz <= b[3])
    }

    /// `getTerrainHeightAt(wx, wz)`
    pub fn terreno(&self, wx: f64, wz: f64) -> f64 {
        if let Some(sur) = &self.sur {
            return sur.terreno(wx, wz);
        }
        if self.agua_en(wx, wz, 0.25) {
            self.river_bed_y
        } else {
            self.datos.walkable_y
        }
    }

    /// `getGroundHeightAt(wx, wz, refY)`: el terreno o la caja transitable más alta (con `refY`, solo las que no pasan
    /// de `refY + 1.05`). Los cilindros nunca son transitables.
    pub fn suelo(&mut self, wx: f64, wz: f64, ref_y: Option<f64>) -> f64 {
        let mut best = self.terreno(wx, wz);
        for id in self.colisiones.cerca(wx, wz, 0.9, 0.9) {
            let c = self.colisiones.colisionador(id);
            if !c.enabled || !c.walkable_top {
                continue;
            }
            let Forma::Caja {
                min_x,
                max_x,
                max_y,
                min_z,
                max_z,
                ..
            } = c.forma
            else {
                continue;
            };
            if wx >= min_x - 0.12 && wx <= max_x + 0.12 && wz >= min_z - 0.12 && wz <= max_z + 0.12
            {
                let bajo = ref_y.is_none_or(|r| max_y <= r + 1.05);
                if bajo && max_y > best {
                    best = max_y;
                }
            }
        }
        best
    }

    /// `getFloorBelowY(wx, wy, wz)`
    pub fn piso_bajo(&mut self, wx: f64, wy: f64, wz: f64) -> f64 {
        self.suelo(wx, wz, Some(wy))
    }

    /// `getTopSolidY(wx, wz)`
    pub fn cima_solida(&mut self, wx: f64, wz: f64) -> f64 {
        self.suelo(wx, wz, Some(260.0))
    }

    /// `isInWater(wx, wy, wz)`: con `wy` NaN, JS no sale en el primer `if` (`wy > waterY + 0.5`).
    pub fn en_agua(&self, wx: f64, wy: f64, wz: f64) -> bool {
        if let Some(sur) = &self.sur {
            return sur.en_agua(wx, wy, wz);
        }
        if wy > self.water_y + 0.5 {
            return false;
        }
        self.agua_en(wx, wz, 0.35)
    }

    /// `getSurfaceAt(wx, wz)`: `None` es `undefined` (`SURFACE.WATER_BED` y `SURFACE.GRASS` no existen).
    pub fn superficie(&self, wx: f64, wz: f64) -> Option<u8> {
        if let Some(sur) = &self.sur {
            return sur.superficie(wx, wz);
        }
        let d = datos_malecon();
        let (_, cz) = a_corredor(wx, wz);
        if self.agua_en(wx, wz, 0.35) {
            d.surface("WATER_BED")
        } else if cz < 10.0 {
            d.surface("TOWN_COBBLESTONE")
        } else if cz < 24.0 {
            d.surface("DIRT_TRAIL")
        } else {
            d.surface("GRASS")
        }
    }

    /// `riverFlowDir || [-SQRT1_2, 0, -SQRT1_2]`
    fn flujo(&self) -> [f64; 3] {
        self.datos.river_flow_dir.unwrap_or([-S, 0.0, -S])
    }

    /// `getWaterFlowAt(wx, wz, out)`: la corriente (m/s) en x y z.
    pub fn corriente(&self, wx: f64, wz: f64) -> (f64, f64) {
        if let Some(sur) = &self.sur {
            return sur.corriente(wx, wz);
        }
        if self.agua_en(wx, wz, 0.35) {
            let (cx, cz) = a_corredor(wx, wz);
            let fd = self.flujo();
            let v = velocidad_corriente(self.borde_rio(cx) - cz);
            (fd[0] * v, fd[2] * v)
        } else {
            // caño: hacia el río
            let v = velocidad_corriente(f64::NAN);
            (S * v, -S * v)
        }
    }

    /// `getSafePromenadeRespawn(wx, wz)`: un punto del paseo frente a (wx, wz), fuera de los colisionadores.
    pub fn respawn_seguro(&mut self, wx: f64, wz: f64) -> (f64, f64, f64) {
        let (cx, _) = a_corredor(wx, wz);
        let clamped = js::max(-self.span_cx, js::min(self.span_cx, cx));
        let safe_cz = match &self.sur {
            // (en el Sur, 4 m tierra adentro de la baranda del malecón ensanchado)
            Some(_) => {
                perfil_cz(&self.datos.road_profile, clamped) + franjas(clamped).rail_center + 4.0
            }
            None => self.borde_rio(clamped) + 9.0,
        };
        let rx = js::to_fixed((clamped - safe_cz) * S, 2);
        let rz = js::to_fixed((clamped + safe_cz) * S, 2);
        let (x, z) = deslizar_horizontal(
            &mut self.colisiones,
            self.world_half,
            rx,
            0.5,
            rz,
            0.55,
            1.8,
        );
        (x, 0.5, z)
    }

    /// `findSafeLootPlacement(wx, wyHint, wz)` (siempre `onFlatStructure: true`).
    pub fn botin_seguro(&mut self, wx: f64, wy: f64, wz: f64) -> (f64, f64, f64) {
        let (x, z) =
            deslizar_horizontal(&mut self.colisiones, self.world_half, wx, wy, wz, 0.55, 1.0);
        let y = self.piso_bajo(x, wy + 0.9, z);
        (x, y, z)
    }

    /// `updateSouthClock(sec)`: pone las piezas móviles en el reloj de atracciones `t`. En la Zona Sur mueve antes el
    /// levadizo: las `basculeColliders` chocan solo si se puede pasar, y el tablero sube con su ángulo.
    pub fn mover_reloj(&mut self, t: f64) {
        let mut angulo = 0.0;
        if let Some(sur) = &mut self.sur {
            sur.mover_reloj(t);
            let pasable = sur.contexto().levadizo_pasable();
            for &id in &self.levadizo {
                self.colisiones.colisionador_mut(id).enabled = pasable;
            }
            angulo = sur.contexto().estado_levadizo().angle;
        }
        self.moviles.update(&mut self.colisiones, t, angulo);
    }

    fn valor_arbol(&self, id: usize, a: &Arbol) -> Valor {
        let mut pares: Vec<(String, Valor)> = vec![
            ("id".into(), Valor::Num(id as f64)),
            (
                "kind".into(),
                Valor::Texto(if a.mangle { "mangrove" } else { "palm" }.into()),
            ),
            ("variant".into(), Valor::Num(a.variant)),
            ("instIndex".into(), Valor::Num(a.inst_index)),
            ("x".into(), Valor::Num(a.x)),
            ("y".into(), Valor::Num(a.y)),
            ("z".into(), Valor::Num(a.z)),
            ("scale".into(), Valor::Num(a.scale)),
            ("hp".into(), Valor::Num(100.0)),
            ("maxHp".into(), Valor::Num(100.0)),
            ("destroyed".into(), Valor::Bool(a.destroyed)),
            ("collider".into(), self.colisiones.valor_colisionador(a.col)),
        ];
        if a.mangle {
            pares.push(("fruits".into(), Valor::Num(a.frutas)));
            pares.push(("fruitRegrowAt".into(), Valor::Num(0.0)));
        }
        Valor::Objeto(pares)
    }

    fn valor_destructible(&self, k: usize, cols: &[usize]) -> Valor {
        let d = &self.datos.destructibles[k];
        let t = |s: &str| Valor::Texto(s.to_string());
        Valor::objeto([
            ("id", t(&d.id)),
            ("sector", t(&d.sector)),
            ("name", t(&d.name)),
            ("structureType", t(&d.structure_type)),
            ("pivot", Valor::numeros(&d.pivot)),
            ("size", Valor::numeros(&d.size)),
            ("hp", Valor::Num(d.hp)),
            ("maxHp", Valor::Num(d.hp)),
            ("destroyed", Valor::Bool(false)),
            (
                "colliders",
                Valor::Arreglo(
                    cols.iter()
                        .map(|&c| self.colisiones.valor_colisionador(c))
                        .collect(),
                ),
            ),
        ])
    }

    /// `attractions`: la rueda (levantada) con sus puertas cerradas y el carrusel.
    fn atracciones(&self) -> Valor {
        let ferris = match &self.ferris {
            Some(f) => {
                let mut v = f.crudo.clone();
                if let Valor::Objeto(p) = &mut v {
                    p.push((
                        "cabinDoorsOpen".into(),
                        Valor::Arreglo(vec![Valor::Bool(false); f.cabins.len()]),
                    ));
                }
                v
            }
            None => Valor::Nulo,
        };
        let carrusel = self
            .datos
            .carrusel
            .as_ref()
            .map_or(Valor::Nulo, |c| c.crudo.clone());
        Valor::objeto([("ferris", ferris), ("carousel", carrusel)])
    }

    /// `lootSpawns` de Central y Norte.
    fn valor_botin(&self) -> Valor {
        Valor::Arreglo(
            self.botin
                .iter()
                .map(|b| {
                    Valor::objeto([
                        ("x", Valor::Num(b.x)),
                        ("y", Valor::Num(b.y)),
                        ("z", Valor::Num(b.z)),
                        ("hint", Valor::Texto(b.hint.into())),
                        ("isHighTier", Valor::Bool(b.high)),
                    ])
                })
                .collect(),
        )
    }

    /// Las secciones del mapa, como `seccionesSector` de `tools/rust/huellaMalecon.mjs`.
    pub fn secciones(&self) -> Vec<(String, Valor)> {
        let d = datos_malecon();
        let vacio = || Valor::Arreglo(Vec::new());
        let destructibles = self
            .destructibles
            .iter()
            .map(|(k, cols)| self.valor_destructible(*k, cols));
        let arboles = self
            .arboles
            .iter()
            .enumerate()
            .map(|(i, a)| self.valor_arbol(i, a));
        let mut out: Vec<(String, Valor)> = vec![
            ("mapId".into(), Valor::Texto(self.id.map_id().into())),
            ("sectorKey".into(), Valor::Texto(self.datos.clave.clone())),
            ("worldHalf".into(), Valor::Num(self.world_half)),
            ("seed".into(), Valor::Num(self.seed)),
            ("heightGrid".into(), Valor::tipado_f32(&self.alturas)),
            ("surfaceGrid".into(), Valor::tipado_u8(&self.superficies)),
            ("surfaceHeights".into(), alturas_de_superficie(self.water_y)),
            ("landmarks".into(), Valor::Arreglo(self.landmarks.clone())),
            (
                "interiorItems".into(),
                Valor::Objeto(
                    INTERIORES
                        .iter()
                        .map(|k| (k.to_string(), vacio()))
                        .collect(),
                ),
            ),
            ("cocoraMonument".into(), Valor::Nulo),
            ("helicopterWreck".into(), Valor::Nulo),
            ("blastCrater".into(), Valor::Nulo),
            ("lootSpawns".into(), self.valor_botin()),
            ("colliders".into(), self.colisiones.valor()),
            ("exclusion".into(), self.exclusion.valor()),
            ("waterLevel".into(), Valor::Num(self.water_y)),
            ("riverFlowDir".into(), Valor::numeros(&self.flujo())),
            ("riverCurrentSpeed".into(), Valor::Num(3.5)),
            ("playerSpawn".into(), self.datos.player_spawn.clone()),
            (
                "vehicleSpawns".into(),
                Valor::Arreglo(self.datos.vehicle_spawns.clone()),
            ),
            ("southContext".into(), Valor::Nulo),
            ("basculeCabinWorld".into(), Valor::Nulo),
            (
                "movingColliders".into(),
                self.moviles.valor(&self.colisiones),
            ),
            ("maleconData".into(), self.datos.crudo.clone()),
            (
                "maleconDestructibles".into(),
                Valor::Arreglo(destructibles.collect()),
            ),
            ("maleconTrees".into(), Valor::Arreglo(arboles.collect())),
            ("attractions".into(), self.atracciones()),
            ("BLOCK".into(), d.block().clone()),
        ];
        out.extend(VACIAS.iter().map(|k| (k.to_string(), vacio())));
        // Zona Sur: rejillas, lugares, botín, vehículos, contexto y caseta del levadizo
        if let Some(sur) = &self.sur {
            for (k, v) in sur.secciones() {
                let par = out
                    .iter_mut()
                    .find(|(c, _)| *c == k)
                    .expect("SueloSur trae una sección que el sector no tiene");
                par.1 = v;
            }
        }
        out
    }

    /// Una línea `consulta` (`consultasSector` de `tools/rust/huellaMalecon.mjs`).
    fn consulta(&mut self, wx: f64, wy: f64, wz: f64) -> String {
        let g = self.suelo(wx, wz, None);
        let gr = self.suelo(wx, wz, Some(wy));
        let f = self.piso_bajo(wx, wy, wz);
        let top = self.cima_solida(wx, wz);
        let agua = self.en_agua(wx, wy, wz);
        let sup = self
            .superficie(wx, wz)
            .map_or_else(|| "undefined".to_string(), |s| s.to_string());
        let ter = self.terreno(wx, wz);
        let (cx, _) = a_corredor(wx, wz);
        let borde = self.borde_rio(cx);
        let (fx, fz) = self.corriente(wx, wz);
        let (lx, ly, lz) = self.botin_seguro(wx, wy, wz);
        let nums = |v: &[f64]| v.iter().map(|&x| hx(x)).collect::<Vec<_>>().join(" ");
        // (pendiente 0 y normal (0, 1, 0); findSafeLootPlacement siempre da onFlatStructure)
        format!(
            "consulta {} = {} {} {sup} {} 1",
            nums(&[wx, wy, wz]),
            nums(&[g, gr, f, top]),
            flag(agua),
            nums(&[ter, 0.0, 0.0, 1.0, 0.0, borde, fx, fz, lx, ly, lz]),
        )
    }

    /// Las consultas de `consultasSector`, con los mismos puntos; en la Zona Sur, además la secuencia `puente` del
    /// levadizo. Mueven el reloj (y el mando del levadizo): al final quedan en su estado inicial.
    pub fn consultas(&mut self) -> Vec<String> {
        let mut rng = Mulberry32::new(20261226);
        let mut r = move || rng.next_f64();
        let u = |a: f64, b: f64, r: f64| a + (b - a) * r;
        let half = self.world_half;
        let al_azar = |s: &Sector, r: f64| {
            let cols = s.colisiones.todos();
            let c = &cols[js::floor(r * cols.len() as f64) as usize];
            let (cx, cz) = match c.forma {
                Forma::Cilindro { x, z, .. } => (x, z),
                Forma::Caja {
                    min_x,
                    max_x,
                    min_z,
                    max_z,
                    ..
                } => ((min_x + max_x) / 2.0, (min_z + max_z) / 2.0),
            };
            (cx, cz, c.max_y())
        };
        let mut lineas = Vec::with_capacity(3249);
        for _ in 0..50 {
            let (cx, cz, max_y) = al_azar(self, r());
            lineas.push(self.consulta(cx, max_y - 0.5, cz));
        }
        for _ in 0..2950 {
            let t = r();
            if t < 0.4 {
                let (cx, cz, max_y) = al_azar(self, r());
                let x = cx + u(-2.0, 2.0, r());
                let y = max_y + u(-1.5, 0.5, r());
                let z = cz + u(-2.0, 2.0, r());
                lineas.push(self.consulta(x, y, z));
            } else if t < 0.8 {
                let cx = u(-235.0, 235.0, r());
                let cz = u(-45.0, 30.0, r());
                let y = u(-3.0, 8.0, r());
                let (x, z) = a_mundo(cx, cz);
                lineas.push(self.consulta(x, y, z));
            } else {
                let x = u(-half, half, r());
                let z = u(-half, half, r());
                let y = u(-5.0, 40.0, r());
                lineas.push(self.consulta(x, y, z));
            }
        }
        // Puntos no finitos: solo las consultas que no recorren el índice. Los bits de un NaN (signo y carga) cambian con
        // la CPU y no se ven desde JS: todo NaN se escribe `nan`
        let b = |v: f64| if v.is_nan() { "nan".to_string() } else { hx(v) };
        for [x, y, z] in LIMITES {
            let (fx, fz) = self.corriente(x, z);
            let (cx, _) = a_corredor(x, z);
            let sup = self
                .superficie(x, z)
                .map_or_else(|| "undefined".to_string(), |s| s.to_string());
            lineas.push(format!(
                "limite {} {} {} = {} {} {sup} {} {} {}",
                b(x),
                b(y),
                b(z),
                b(self.terreno(x, z)),
                flag(self.en_agua(x, y, z)),
                b(self.borde_rio(cx)),
                b(fx),
                b(fz)
            ));
        }
        for _ in 0..200 {
            let x = u(-half, half, r());
            let z = u(-half, half, r());
            let (rx, ry, rz) = self.respawn_seguro(x, z);
            lineas.push(format!(
                "respawn {} {} = {} {} {}",
                hx(x),
                hx(z),
                hx(rx),
                hx(ry),
                hx(rz)
            ));
        }
        let mut tiempos = RELOJES.to_vec();
        while tiempos.len() < 40 {
            tiempos.push(u(0.0, 7200.0, r()));
        }
        for t in tiempos {
            self.mover_reloj(t);
            let v = self.moviles.valor(&self.colisiones);
            lineas.push(format!(
                "reloj {} = {}",
                hx(t),
                sha_lineas(&huella(&v, "movingColliders"))
            ));
        }
        if self.sur.is_some() {
            for (t, orden) in PASOS_PUENTE {
                let hizo = match orden {
                    Some(o) => {
                        let o = Orden::desde_texto(o).expect("orden del levadizo");
                        let sur = self.sur.as_mut().expect("Zona Sur");
                        flag(sur.ordenar_levadizo(t, o))
                    }
                    None => "-",
                };
                self.mover_reloj(t);
                let sur = self.sur.as_ref().expect("Zona Sur");
                let estado = linea_estado(&sur.contexto().estado_levadizo());
                let v = self.moviles.valor(&self.colisiones);
                let moviles = sha_lineas(&huella(&v, "movingColliders"));
                let encendidos: String = self
                    .colisiones
                    .todos()
                    .iter()
                    .map(|c| if c.enabled { '1' } else { '0' })
                    .collect();
                lineas.push(format!(
                    "puente {} {} = {hizo} {estado} {moviles} {}",
                    hx(t),
                    orden.unwrap_or("-"),
                    sha_lineas(&[encendidos])
                ));
            }
            self.sur.as_mut().expect("Zona Sur").reiniciar_mando();
        }
        self.mover_reloj(0.0);
        lineas
    }

    /// `(SHA por sección, hash del mapa)`: las secciones van antes que las consultas, que mueven el reloj.
    pub fn huella(&mut self) -> (BTreeMap<String, String>, String) {
        let secciones = self.secciones();
        let consultas = self.consultas();
        hash_mapa(secciones, &consultas)
    }
}

/// Lo que usa el mapa unido (`generateUnifiedMaleconMap`), que coloca en el mundo los colisionadores del sector.
impl Sector {
    pub(crate) fn colisiones(&self) -> &IndiceColisiones {
        &self.colisiones
    }

    /// El índice y las piezas móviles, juntos (`Moviles::marcar` cambia el `meta` en el índice).
    pub(crate) fn partes_mut(&mut self) -> (&mut IndiceColisiones, &mut Moviles) {
        (&mut self.colisiones, &mut self.moviles)
    }

    /// Zona Sur: su suelo y su levadizo (`None` en Central y Norte).
    pub(crate) fn sur_mut(&mut self) -> Option<&mut SueloSur> {
        self.sur.as_mut()
    }

    /// Lo mismo, solo para mirar.
    pub(crate) fn sur(&self) -> Option<&SueloSur> {
        self.sur.as_ref()
    }

    /// Zona Sur: `basculeColliders`, que el reloj enciende y apaga.
    pub(crate) fn ids_levadizo(&self) -> &[usize] {
        &self.levadizo
    }

    pub(crate) fn n_arboles(&self) -> usize {
        self.arboles.len()
    }

    /// El árbol `i` de `maleconTrees` (con su colisionador como está ahora) y el id de ese colisionador.
    pub(crate) fn arbol(&self, i: usize) -> (Valor, usize) {
        let a = &self.arboles[i];
        (self.valor_arbol(i, a), a.col)
    }

    /// `maleconDestructibles` (con sus colisionadores como están ahora) y los ids de los colisionadores de cada uno.
    pub(crate) fn destructibles(&self) -> Vec<(Valor, Vec<usize>)> {
        self.destructibles
            .iter()
            .map(|(k, cols)| (self.valor_destructible(*k, cols), cols.clone()))
            .collect()
    }

    /// Una de las secciones que toma el mapa unido, sin armar las demás: `landmarks`, `lootSpawns`,
    /// `vehicleSpawns`, `playerSpawn`, `maleconData`, `attractions`, `southContext` o `basculeCabinWorld`.
    pub(crate) fn seccion(&self, clave: &str) -> Valor {
        if let Some(sur) = &self.sur {
            if let Some((_, v)) = sur.secciones().into_iter().find(|(k, _)| k == clave) {
                return v;
            }
        }
        match clave {
            "landmarks" => Valor::Arreglo(self.landmarks.clone()),
            "lootSpawns" => self.valor_botin(),
            "vehicleSpawns" => Valor::Arreglo(self.datos.vehicle_spawns.clone()),
            "playerSpawn" => self.datos.player_spawn.clone(),
            "maleconData" => self.datos.crudo.clone(),
            "attractions" => self.atracciones(),
            "southContext" | "basculeCabinWorld" => Valor::Nulo,
            _ => panic!("el mapa unido no toma la sección {clave} del sector"),
        }
    }
}

/// `surfaceHeights`: `{ [GRASS]: 0.24, [TOWN_COBBLESTONE]: 0.24, [DIRT_TRAIL]: 0.25, [WATER_BED]: waterY }`, con
/// `undefined` como clave de las superficies que no existen (la última asignación gana).
pub(crate) fn alturas_de_superficie(water_y: f64) -> Valor {
    let d = datos_malecon();
    let mut pares: Vec<(String, Valor)> = Vec::new();
    for (nombre, y) in [
        ("GRASS", 0.24),
        ("TOWN_COBBLESTONE", 0.24),
        ("DIRT_TRAIL", 0.25),
        ("WATER_BED", water_y),
    ] {
        let clave = d
            .surface(nombre)
            .map_or_else(|| "undefined".to_string(), |s| s.to_string());
        match pares.iter_mut().find(|(k, _)| *k == clave) {
            Some(par) => par.1 = Valor::Num(y),
            None => pares.push((clave, Valor::Num(y))),
        }
    }
    Valor::Objeto(pares)
}

/// `maleconTreeHidden(sectorData, kind, x, z, c72)`: en la Zona Sur (con su marco de la Calle 72), lo que tapa su
/// trazado; en Central y Norte, sobre una calle de enlace; y dentro de un edificio sin árboles (`TREE_FREE_RE`, que
/// distingue mayúsculas), salvo las bodegas del Sur.
fn arbol_oculto(
    datos: &SectorDatos,
    c72: Option<&MarcoCalle72>,
    mangle: bool,
    x: f64,
    z: f64,
) -> bool {
    let sur = c72.is_some();
    if let Some(m) = c72 {
        if arbol_oculto_sur(&datos.road_profile, m, mangle, x, z) {
            return true;
        }
    }
    if en_calle_de_enlace(&datos.clave, x, z, if mangle { 1.8 } else { 0.9 }) {
        return true;
    }
    let libres = [
        "commercial",
        "warehouse",
        "restaurant",
        "kiosk",
        "pavilion",
        "pabellon",
    ];
    datos
        .destructibles
        .iter()
        .filter(|d| libres.iter().any(|p| d.name.contains(p)))
        .filter(|d| !(sur && d.name.contains("warehouse")))
        .any(|d| {
            let r = 0.36 * js::max(d.size[0], d.size[2]) + if mangle { 1.5 } else { 0.8 };
            js::hypot(&[x - d.pivot[0], z - d.pivot[2]]) < r
        })
}

/// `onSectorLinkRoad(sectorKey, x, z, margin)`
fn en_calle_de_enlace(clave: &str, x: f64, z: f64, margen: f64) -> bool {
    let calles: &[Calle] = match clave {
        "central" => &CALLES_CENTRAL,
        "north" => &CALLES_NORTE,
        _ => return false,
    };
    let cx = (x + z) * S;
    let cz = (-x + z) * S;
    for &(puntos, half) in calles {
        let lim = half + margen;
        for par in puntos.windows(2) {
            let [ax, az] = par[0];
            let [bx, bz] = par[1];
            let dx = bx - ax;
            let dz = bz - az;
            let t = js::max(
                0.0,
                js::min(
                    1.0,
                    ((cx - ax) * dx + (cz - az) * dz) / o_uno(dx * dx + dz * dz),
                ),
            );
            if js::hypot(&[cx - ax - dx * t, cz - az - dz * t]) < lim {
                return true;
            }
        }
    }
    false
}
