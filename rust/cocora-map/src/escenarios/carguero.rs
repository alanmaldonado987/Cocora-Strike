//! Escenario «Carguero»: `shared/map/scenarios/carguero.js`. Un buque portacontenedores en altamar, con su torre de
//! mando y dos pisos bajo cubierta (`map.multiLevel`). La distribución es fija; la semilla solo cambia el botín.

use super::barco::{en_escotilla, medio_ancho, poner_barco, rampas, suelo_barco};
use super::base::{
    botin_de_sitios, indices, paredes_del_borde, punto, rejillas, Area, Pieza, Salida, Tormenta,
};
use super::contenedores::{crear, pilas_con_marca};
use super::datos::{CONTAINER_FLOOR_Y, SHIP_DECK, SHIP_FUNNEL};
use super::{Escenario, IdEscenario, Suelo};
use crate::contexto::Botin;
use crate::espacial::{Forma, IndiceColisiones};
use crate::huella::{AHuella, Valor};
use crate::valle_datos::{superficie as surface, WATER_LEVEL};
use cocora_math::{js, Mulberry32};
use std::f64::consts::PI;

/// `CARGUERO_SEA_Y`: nivel del mar (m), el del agua del valle.
pub const CARGUERO_SEA_Y: f64 = WATER_LEVEL;
/// `CARGUERO_DECK_Y`: altura de la cubierta (m).
pub const CARGUERO_DECK_Y: f64 = CARGUERO_SEA_Y + SHIP_DECK;
/// Fondo del mar bajo el barco (m).
const SEABED_Y: f64 = 4.0;
/// `SHIP_FLOORS.lower`: el piso de abajo (m sobre el mar).
const PISO_BAJO: f64 = 1.8;
/// `SHIP`: proa, popa y media manga.
const BOW_Z: f64 = -70.0;
const STERN_Z: f64 = 70.0;
const HALF_BEAM: f64 = 16.0;
/// Tramo con pisos bajo cubierta (z); más a proa, el casco es macizo.
const HOLD_FROM_Z: f64 = -42.0;

fn en_cubierta(x: f64, z: f64) -> bool {
    js::abs(x) <= medio_ancho(z) + 1e-6
}

/// `terrainAt`: bajo el piso inferior donde hay bodega, casi al ras de la cubierta en la proa y el fondo del mar fuera.
pub fn terreno(x: f64, z: f64) -> f64 {
    if !en_cubierta(x, z) {
        SEABED_Y
    } else if z >= HOLD_FROM_Z {
        CARGUERO_SEA_Y + PISO_BAJO - 0.1
    } else {
        CARGUERO_DECK_Y - 0.4
    }
}

/// `shipGround(terrainAt, CARGUERO_SEA_Y)`
pub fn suelo(x: f64, z: f64, ref_y: Option<f64>) -> f64 {
    suelo_barco(terreno, CARGUERO_SEA_Y, x, z, ref_y)
}

/// `boundaryWalls()`: los costados, la popa y la proa en escalones de 1 m por dentro de la borda.
fn paredes() -> Vec<[f64; 4]> {
    let hb = HALF_BEAM;
    let straight = -38.0;
    let mut walls = vec![
        [hb - 0.1, hb + 2.0, straight, STERN_Z + 2.0],
        [-hb - 2.0, -hb + 0.1, straight, STERN_Z + 2.0],
        [14.95, hb + 2.0, 1.9, 14.1],
        [-hb - 2.0, -14.95, 1.9, 14.1],
        [-hb - 2.0, hb + 2.0, STERN_Z - 0.15, STERN_Z + 2.0],
        [-6.0, 6.0, BOW_Z - 2.0, BOW_Z + 1.6],
    ];
    let mut z0 = BOW_Z;
    while z0 < straight {
        let inner = js::max(0.6, medio_ancho(z0) - 0.3);
        walls.push([inner, inner + 4.0, z0, z0 + 1.0]);
        walls.push([-inner - 4.0, -inner, z0, z0 + 1.0]);
        z0 += 1.0;
    }
    walls
}

/// `spawnPoints()`: los pasillos de los costados, los de través y la proa, mirando al centro.
fn salidas() -> Vec<Salida> {
    let mut pts: Vec<[f64; 2]> = Vec::new();
    for x in [-13.2, 13.2] {
        for z in [-32.0, -10.0, 22.0, 44.0] {
            pts.push([x, z]);
        }
    }
    for z in [-16.0, 6.0, 28.0] {
        for x in [-8.0, 8.0] {
            pts.push([x, z]);
        }
    }
    pts.extend([[-5.0, -43.4], [5.0, -43.4], [0.0, 34.0], [0.0, -5.0]]);
    pts.into_iter()
        .map(|[x, z]| Salida {
            x,
            z,
            yaw: js::atan2(-x, -z),
        })
        .collect()
}

/// `deckFree(colliders, x, z, 0.7)`: sitio libre para alguien de pie en la cubierta.
fn cubierta_libre(col: &mut IndiceColisiones, x: f64, z: f64) -> bool {
    let r = 0.7;
    if !en_cubierta(x, z) || en_escotilla(x, z) {
        return false;
    }
    let ids = col.cerca(x, z, r, r);
    !ids.into_iter().any(|id| {
        let c = col.colisionador(id);
        if c.max_y() <= CARGUERO_DECK_Y + 0.05 || c.min_y() >= CARGUERO_DECK_Y + 2.0 {
            return false;
        }
        match c.forma {
            Forma::Cilindro {
                x: cx,
                z: cz,
                r: cr,
                ..
            } => js::hypot(&[x - cx, z - cz]) < cr + r,
            Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                ..
            } => {
                js::hypot(&[
                    js::max(js::max(min_x - x, 0.0), x - max_x),
                    js::max(js::max(min_z - z, 0.0), z - max_z),
                ]) < r
            }
        }
    })
}

/// `teamSlots(colliders, bases)`: los 20 puestos libres más cercanos a cada base.
fn puestos(col: &mut IndiceColisiones, bases: [[f64; 2]; 2]) -> [Vec<Salida>; 2] {
    let mut pick = |[bx, bz]: [f64; 2], z0: f64, z1: f64, yaw: f64| {
        let mut out = Vec::new();
        let mut z = z0;
        while z <= z1 + 1e-6 {
            let mut x = -12.6;
            while x <= 12.7 {
                if cubierta_libre(col, x, z) {
                    out.push(Salida { x, z, yaw });
                }
                x += 1.8;
            }
            z += 1.8;
        }
        let d = |s: &Salida| js::hypot(&[s.x - bx, s.z - bz]);
        // `sort` estable de JS con `d(a) - d(b)`
        out.sort_by(|a, b| d(a).partial_cmp(&d(b)).expect("distancia NaN"));
        out.truncate(20);
        out
    };
    [
        pick(bases[0], -56.0, -42.2, 0.0),
        pick(bases[1], 49.0, 51.0, PI),
    ]
}

/// `INDOOR_LOOT`: botín bajo cubierta y en la torre, `[x, z, altura del piso sobre el mar]`.
fn botin_adentro() -> Vec<[f64; 3]> {
    let mut v = Vec::new();
    let mut piso = |pts: &[[f64; 2]], y: f64| v.extend(pts.iter().map(|&[x, z]| [x, z, y]));
    piso(
        &[
            [-5.0, 38.0],
            [4.0, 33.0],
            [8.0, 21.0],
            [-8.0, 21.0],
            [0.0, 24.0],
            [8.0, 3.0],
            [-8.0, 3.0],
            [6.0, -9.0],
            [-6.0, -9.0],
            [6.0, -24.0],
            [-6.0, -24.0],
            [0.0, -20.0],
        ],
        5.4,
    );
    piso(
        &[
            [5.0, 36.0],
            [-6.0, 36.0],
            [6.0, 16.0],
            [-6.0, 16.0],
            [6.0, -6.0],
            [-6.0, -6.0],
            [5.0, -22.0],
            [-6.0, -22.0],
            [0.0, 10.0],
            [0.0, -30.0],
        ],
        1.8,
    );
    piso(&[[0.0, 48.0], [-1.5, 64.5], [-13.0, 47.0]], 1.8);
    piso(&[[0.0, 56.0], [13.0, 56.0]], 5.4);
    piso(&[[0.0, 55.0], [6.0, 56.0], [-6.0, 56.0]], 8.6);
    for [x, z] in [[0.0, 56.0], [6.0, 62.0], [-6.0, 62.0]] {
        v.push([x, z, 12.05]);
        v.push([x, z, 15.5]);
    }
    let mut piso = |pts: &[[f64; 2]], y: f64| v.extend(pts.iter().map(|&[x, z]| [x, z, y]));
    piso(&[[5.0, 57.0], [-5.0, 57.0], [0.0, 64.0]], 18.95);
    v
}

/// `generateCargueroSteps(seed)`
pub(super) fn generar(seed: f64) -> Escenario {
    let (alturas, superficies) = rejillas(terreno, |x, z| {
        if en_cubierta(x, z) {
            surface::SHIP_DECK
        } else {
            surface::RIVER_BED
        }
    });
    let (mut col, mut exclusion, arbustos) = indices();
    let contenedores = crear(
        &mut col,
        &mut exclusion,
        &pilas_con_marca(),
        CARGUERO_DECK_Y,
    );
    let piezas: Vec<Pieza> = contenedores
        .iter()
        .map(|c| Pieza {
            model: c.model.clone(),
            x: c.x,
            z: c.z,
            yaw: c.yaw,
            y: Some(c.y),
        })
        .collect();
    let (puertas, ventanas) = poner_barco(&mut col, CARGUERO_SEA_Y);
    paredes_del_borde(&mut col, &paredes(), CARGUERO_DECK_Y);

    // Botín en la cubierta: pasillos del centro, de los costados y de través, la proa y la popa
    let mut rng = Mulberry32::new(js::to_uint32(seed * 7.0 + 709.0));
    let mut sitios: Vec<[f64; 2]> = Vec::new();
    for x in [-13.2, 13.2] {
        for z in [-34.0, -22.0, -8.0, 8.0, 20.0, 34.0, 46.0, 58.0] {
            sitios.push([x, z]);
        }
    }
    for z in [-28.0, -8.0, 10.0, 20.0, 38.0] {
        sitios.push([0.0, z]);
    }
    for z in [-16.0, 6.0, 28.0] {
        for x in [-5.0, 5.0, -11.0, 11.0] {
            sitios.push([x, z]);
        }
    }
    sitios.extend([
        [0.0, -57.0],
        [-6.0, -43.0],
        [6.0, -43.0],
        [-9.0, 50.0],
        [9.0, 50.0],
        [4.0, 68.0],
        [-4.0, 68.0],
    ]);
    let mut botin = botin_de_sitios(&sitios, &mut rng, |x, z| suelo(x, z, None));
    // Dentro de cada contenedor abierto, siempre uno (sobre su piso de madera)
    for c in contenedores.iter().filter(|c| c.open) {
        botin.push(Botin {
            x: c.x,
            y: CARGUERO_DECK_Y + CONTAINER_FLOOR_Y,
            z: c.z,
            preferred_type: None,
            on_flat_structure: true,
        });
    }
    for [x, z, y] in botin_adentro() {
        if rng.next_f64() < 0.8 {
            botin.push(Botin {
                x,
                y: CARGUERO_SEA_Y + y,
                z,
                preferred_type: None,
                on_flat_structure: true,
            });
        }
    }

    let area = Area {
        min_x: -HALF_BEAM,
        max_x: HALF_BEAM,
        min_z: BOW_Z,
        max_z: STERN_Z,
    };
    let bases = [[4.2, -43.4], [4.0, 50.0]];
    let [slots_a, slots_b] = puestos(&mut col, bases);
    let rampas = Valor::Arreglo(
        rampas(CARGUERO_SEA_Y)
            .iter()
            .map(|r| Valor::Arreglo(r.iter().map(|p| Valor::numeros(p)).collect()))
            .collect(),
    );
    let t = |s: &str| Valor::Texto(s.to_string());
    let n = Valor::Num;
    let datos = vec![
        ("groundHalf", n(100.0)),
        ("drawGround", Valor::Bool(false)),
        ("multiLevel", Valor::Bool(true)),
        ("navRamps", rampas),
        (
            "navAgent",
            Valor::objeto([
                ("cellSize", n(0.2)),
                ("cellHeight", n(0.1)),
                ("radius", n(0.38)),
            ]),
        ),
        ("biome", t("ocean")),
        ("seaLevel", n(CARGUERO_SEA_Y)),
        ("fenceStyle", t("none")),
        ("boundsWarning", Valor::Bool(false)),
        (
            "ship",
            Valor::objeto([
                ("deckY", n(CARGUERO_DECK_Y)),
                ("seaY", n(CARGUERO_SEA_Y)),
                ("funnel", Valor::numeros(&SHIP_FUNNEL)),
            ]),
        ),
        ("spawnPoints", salidas().valor()),
        (
            "teamBases",
            Valor::objeto([
                ("A", punto(bases[0][0], bases[0][1])),
                ("B", punto(bases[1][0], bases[1][1])),
            ]),
        ),
        (
            "teamSlots",
            Valor::objeto([("A", slots_a.valor()), ("B", slots_b.valor())]),
        ),
        ("scenarioPieces", piezas.valor()),
        (
            "containers",
            Valor::Arreglo(contenedores.iter().map(|c| c.valor(&col)).collect()),
        ),
        ("containerBaseY", n(CARGUERO_DECK_Y)),
    ];
    let doors = Valor::Arreglo(puertas.iter().map(|p| p.valor(&col)).collect());
    let windows = Valor::Arreglo(ventanas.iter().map(|v| v.valor(&col)).collect());
    Escenario {
        id: IdEscenario::Carguero,
        seed,
        alturas,
        superficies,
        colisiones: col,
        exclusion,
        arbustos,
        botin,
        area,
        tormenta: Tormenta::nueva(area),
        suelo: Suelo::Barco,
        doors,
        windows,
        ventanas: ventanas
            .iter()
            .map(|v| (v.id.clone(), v.collider))
            .collect(),
        puertas,
        vidrios: ventanas,
        contenedores,
        salidas: salidas(),
        bases,
        puestos: Some([slots_a, slots_b]),
        props: Default::default(),
        malla: None,
        datos,
    }
}
