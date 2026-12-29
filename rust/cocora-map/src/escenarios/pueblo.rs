//! Escenario «Pueblo atómico»: `shared/map/scenarios/puebloAtomico.js` y `puebloProps.js`. Un barrio de los años 50
//! con dos calles, un callejón y las bases al norte y al sur; la distribución es fija y la semilla solo cambia el botín.

use super::base::{
    botin_de_sitios, cajas_giradas, colisiones_de_piezas, indices, modelo, paredes_cuadradas,
    paredes_del_borde, punto, rejillas, Area, Pieza, Salida, Tormenta,
};
use super::datos::PUEBLO_MODELOS;
use super::{Escenario, IdEscenario, Suelo};
use crate::espacial::{IndiceColisiones, Meta, RejillaExclusion};
use crate::huella::{AHuella, Valor};
use crate::valle_datos::superficie as surface;
use cocora_math::{js, Mulberry32};
use std::f64::consts::PI;

/// `PUEBLO_GROUND_Y`: altura del suelo (m).
pub const PUEBLO_GROUND_Y: f64 = 16.0;
/// `PUEBLO_HALF`: medio lado del área jugable (m).
pub const PUEBLO_HALF: f64 = 80.0;
/// `PUEBLO_GROUND_HALF`: medio lado del suelo que se dibuja (m).
pub const PUEBLO_GROUND_HALF: f64 = 124.0;
const STREET_Z: f64 = 24.0;
const STREET_W: f64 = 10.0;
const LANE_W: f64 = 6.0;
const SLOT_X: [f64; 6] = [-60.0, -36.0, -12.0, 12.0, 36.0, 60.0];
const WALK_W: f64 = 2.0;
const LANE_WALK_W: f64 = 1.2;
const LOT_HALF_W: f64 = 10.0;
const LAWN_BACK_Z: f64 = 52.0;
/// `TOWER_AT`: distancia del centro de una torre al centro del mapa.
const TOWER_AT: f64 = 82.6;

/// `ROWS`: z del centro de cada hilera de casas y hacia dónde mira.
fn filas() -> [(f64, f64); 4] {
    [
        (-STREET_Z - 17.0, 0.0),
        (-STREET_Z + 16.0, PI),
        (STREET_Z - 16.0, 0.0),
        (STREET_Z + 17.0, PI),
    ]
}

/// `LAYOUT`: qué va en cada puesto (hilera × columna).
const LAYOUT: [[&str; 6]; 4] = [
    [
        "building-type-a",
        "building-type-h",
        "patio",
        "building-type-k",
        "building-type-c",
        "building-type-g",
    ],
    [
        "building-type-q",
        "patio",
        "building-type-p",
        "building-type-i",
        "building-type-l",
        "patio",
    ],
    [
        "patio",
        "building-type-o",
        "building-type-r",
        "building-type-j",
        "patio",
        "building-type-e",
    ],
    [
        "building-type-m",
        "building-type-u",
        "building-type-k",
        "patio",
        "building-type-s",
        "building-type-t",
    ],
];

/// `+1` si la hilera mira a +Z, `-1` si a −Z.
fn frente(yaw: f64) -> f64 {
    if yaw == 0.0 {
        1.0
    } else {
        -1.0
    }
}

/// `layoutPieces`: las piezas fijas del pueblo.
fn piezas() -> Vec<Pieza> {
    let mut out = Vec::new();
    let mut add = |model: &str, x: f64, z: f64, yaw: f64| {
        out.push(Pieza {
            model: model.to_string(),
            x,
            z,
            yaw,
            y: None,
        })
    };
    for (r, (rz, ryaw)) in filas().into_iter().enumerate() {
        for (c, &x) in SLOT_X.iter().enumerate() {
            let what = LAYOUT[r][c];
            let front = frente(ryaw);
            if what == "patio" {
                add("fence-2x3", x, rz, ryaw);
                add("tree-large", x - 3.0, rz - front * 1.5, 0.0);
                add("planter", x + 3.0, rz + front * 1.5, ryaw);
                continue;
            }
            add(what, x, rz, ryaw);
            let d = modelo(&PUEBLO_MODELOS, what).dims[2];
            add("path-long", x, rz + front * (d / 2.0 + 2.0), ryaw);
            add("driveway-long", x + 6.5, rz + front * (d / 2.0 + 2.0), ryaw);
        }
    }
    for sz in [-STREET_Z, STREET_Z] {
        for x in [-48.0, -24.0, 24.0, 48.0] {
            add("tree-small", x, sz - STREET_W / 2.0 - 1.5, 0.0);
            add("tree-small", x + 4.0, sz + STREET_W / 2.0 + 1.5, 0.0);
        }
    }
    for (bz, yaw) in [(-68.0, 0.0), (68.0, PI)] {
        let hacia = |d: f64| if yaw == 0.0 { d } else { -d };
        add("fence-1x4", -30.0, bz, yaw);
        add("fence-1x4", 30.0, bz, yaw);
        add("fence", -10.0, bz + hacia(6.0), yaw);
        add("fence", 10.0, bz + hacia(6.0), yaw);
        for x in [-56.0, 56.0] {
            add("fence-low", x, bz + hacia(2.0), yaw);
        }
        add("planter", 0.0, bz + hacia(10.0), yaw);
    }
    for sz in [-STREET_Z, STREET_Z] {
        add("planter", -6.0, sz, 0.0);
        add("planter", 6.0, sz, PI / 2.0);
        add(
            "fence",
            0.0,
            sz + if sz < 0.0 { -9.0 } else { 9.0 },
            PI / 2.0,
        );
    }
    add("planter", 0.0, 0.0, PI / 2.0);
    add("fence", -18.0, 0.0, 0.0);
    add("fence", 18.0, 0.0, 0.0);
    out
}

/// `spawnRing`: reaparición por el perímetro interior, mirando al centro.
fn anillo() -> Vec<Salida> {
    let mut pts = Vec::new();
    let mira = |x: f64, z: f64| js::atan2(-x, -z);
    for z in [-48.0, -16.0, 16.0, 48.0] {
        for x in [-73.0, 73.0] {
            pts.push(Salida {
                x,
                z,
                yaw: mira(x, z),
            });
        }
    }
    for x in [-48.0, -16.0, 16.0, 48.0] {
        for z in [-73.0, 73.0] {
            pts.push(Salida {
                x,
                z,
                yaw: mira(x, z),
            });
        }
    }
    pts
}

/// `surfaceAtWorld`: calles, callejón y aceras duras; jardines de césped; el resto, arena.
fn superficie(x: f64, z: f64) -> u8 {
    for sz in [-STREET_Z, STREET_Z] {
        if js::abs(z - sz) <= STREET_W / 2.0 + WALK_W && js::abs(x) <= PUEBLO_HALF {
            return surface::TOWN_COBBLESTONE;
        }
    }
    if js::abs(x) <= LANE_W / 2.0 + LANE_WALK_W && js::abs(z) <= STREET_Z + STREET_W / 2.0 {
        return surface::TOWN_COBBLESTONE;
    }
    let en_lote = SLOT_X.iter().any(|&sx| js::abs(x - sx) <= LOT_HALF_W);
    let en_banda = js::abs(z) <= STREET_Z - STREET_W / 2.0
        || (js::abs(z) >= STREET_Z + STREET_W / 2.0 && js::abs(z) <= LAWN_BACK_Z);
    if en_lote && en_banda {
        surface::GRASS_VALLEY
    } else {
        surface::RIVER_SAND
    }
}

/// Un objeto de `puebloProps` (`scenarioProps`): tipo, sitio, giro y variante del dibujo.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Objeto {
    pub kind: &'static str,
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
    pub v: f64,
}

impl AHuella for Objeto {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("kind", Valor::Texto(self.kind.to_string())),
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("yaw", Valor::Num(self.yaw)),
            ("v", Valor::Num(self.v)),
        ])
    }
}

/// `PUEBLO_PROP_BOXES`: cajas de choque de cada objeto (lo que falta no choca).
fn cajas_de(kind: &str) -> &'static [[f64; 6]] {
    match kind {
        "picnic" => &[[-0.95, 0.0, -0.8, 0.95, 0.78, 0.8]],
        "crates" => &[
            [-1.05, 0.0, -0.5, -0.05, 1.0, 0.5],
            [0.05, 0.0, -0.4, 0.85, 1.6, 0.4],
        ],
        "clothesline" => &[
            [-2.08, 0.0, -0.07, -1.94, 2.1, 0.07],
            [1.94, 0.0, -0.07, 2.08, 2.1, 0.07],
        ],
        "lamp" => &[[-0.12, 0.0, -0.12, 0.12, 5.4, 0.12]],
        "hydrant" => &[[-0.2, 0.0, -0.2, 0.2, 0.85, 0.2]],
        "mailbox" => &[[-0.14, 0.0, -0.26, 0.14, 1.2, 0.26]],
        "bus" => &[
            [-5.1, 0.0, -1.25, 3.5, 3.0, 1.25],
            [3.5, 0.0, -1.1, 5.1, 1.75, 1.1],
        ],
        "sedan" => &[
            [-2.65, 0.0, -0.95, 2.65, 0.98, 0.95],
            [-1.35, 0.98, -0.8, 0.95, 1.55, 0.8],
        ],
        "tower" => &[
            [-1.75, 0.0, -1.75, -1.4, 6.4, -1.4],
            [1.4, 0.0, -1.75, 1.75, 6.4, -1.4],
            [-1.75, 0.0, 1.4, -1.4, 6.4, 1.75],
            [1.4, 0.0, 1.4, 1.75, 6.4, 1.75],
            [-1.8, 6.4, -1.8, 1.8, 7.5, 1.8],
        ],
        _ => &[],
    }
}

/// Un puesto del pueblo (`lots`): sitio, hacia dónde queda la calle y qué va.
struct Lote {
    x: f64,
    z: f64,
    front: f64,
    what: &'static str,
}

/// `puebloProps({ patios, houses, streetZ, walkOut })`
fn objetos(lotes: &[Lote]) -> Vec<Objeto> {
    let (street_z, walk_out) = (STREET_Z, STREET_W / 2.0 + WALK_W);
    let mut out = Vec::new();
    let mut add = |kind: &'static str, x: f64, z: f64, yaw: f64, v: f64| {
        out.push(Objeto { kind, x, z, yaw, v })
    };
    let giro = |front: f64| if front > 0.0 { 0.0 } else { PI };
    for (i, l) in lotes.iter().filter(|l| l.what == "patio").enumerate() {
        let (x, z, front) = (l.x, l.z, l.front);
        let v = i as f64;
        if i % 3 == 2 {
            add("crates", x - 2.6, z + front * 1.9, giro(front), v);
        } else {
            let yaw = if i % 2 == 1 { PI / 2.0 } else { 0.0 };
            add("picnic", x - 2.6, z + front * 1.7, yaw, v);
        }
        add("clothesline", x + 1.5, z - front * 6.6, 0.0, v);
    }
    for s in [-1.0, 1.0] {
        for x in [-66.0, -18.0, 30.0, 72.0] {
            let yaw = if s > 0.0 { PI } else { 0.0 };
            add("lamp", x, s * (street_z + walk_out - 0.5), yaw, 0.0);
        }
        for x in [-42.0, 6.0, 54.0] {
            let yaw = if s > 0.0 { 0.0 } else { PI };
            add("lamp", x, s * (street_z - walk_out + 0.5), yaw, 0.0);
        }
        add(
            "hydrant",
            -50.5 * s,
            s * (street_z + walk_out - 0.45),
            0.0,
            0.0,
        );
        add(
            "hydrant",
            45.5 * s,
            s * (street_z - walk_out + 0.45),
            0.0,
            0.0,
        );
    }
    for (i, l) in lotes.iter().filter(|l| l.what != "patio").enumerate() {
        if i % 2 == 0 {
            let (x, z, front) = (l.x, l.z, l.front);
            let dz = front * (js::abs(js::abs(z) - street_z) - walk_out + 0.35);
            add("mailbox", x - 1.9, z + dz, giro(front), i as f64);
        }
    }
    add("bus", -43.0, -58.5, 0.0, 0.0);
    add("sedan", 43.0, 58.5, PI, 0.0);
    for sx in [-1.0, 1.0] {
        for sz in [-1.0, 1.0] {
            add("tower", sx * TOWER_AT, sz * TOWER_AT, 0.0, 0.0);
        }
    }
    out
}

/// `addPropColliders`: las cajas de cada objeto sobre el suelo `y` (`scenario_prop`, rejilla fina); el autobús y el
/// sedán van al minimapa y a la exclusión.
fn colisiones_de_objetos(
    col: &mut IndiceColisiones,
    exclusion: &mut RejillaExclusion,
    objetos: &[Objeto],
    y: f64,
) {
    for p in objetos {
        let vehiculo = p.kind == "bus" || p.kind == "sedan";
        for [x0, y0, z0, x1, y1, z1] in cajas_giradas(cajas_de(p.kind), p.x, p.z, p.yaw) {
            let mut meta = vec![("model".to_string(), Valor::Texto(p.kind.to_string()))];
            if vehiculo {
                meta.push(("minimap".to_string(), Valor::Bool(true)));
            }
            let meta = col.nuevo_meta(Meta::Objeto(Valor::Objeto(meta)));
            col.agregar_caja(
                x0,
                x1,
                y + y0,
                y + y1,
                z0,
                z1,
                true,
                "scenario_prop",
                Some(meta),
                true,
            );
        }
        if vehiculo {
            exclusion.registrar(p.x, p.z, 5.2);
        }
    }
}

/// `generatePuebloAtomicoSteps(seed)`
pub(super) fn generar(seed: f64) -> Escenario {
    let (alturas, superficies) = rejillas(|_, _| PUEBLO_GROUND_Y, superficie);
    let (mut col, mut exclusion, arbustos) = indices();
    let piezas = piezas();
    colisiones_de_piezas(
        &mut col,
        &mut exclusion,
        &piezas,
        &PUEBLO_MODELOS,
        |_, _| PUEBLO_GROUND_Y,
        |m| m.starts_with("building-type-"),
    );
    let lotes: Vec<Lote> = filas()
        .into_iter()
        .enumerate()
        .flat_map(|(r, (z, yaw))| {
            SLOT_X.iter().enumerate().map(move |(c, &x)| Lote {
                x,
                z,
                front: frente(yaw),
                what: LAYOUT[r][c],
            })
        })
        .collect();
    let objetos = objetos(&lotes);
    colisiones_de_objetos(&mut col, &mut exclusion, &objetos, PUEBLO_GROUND_Y);
    let h = PUEBLO_HALF;
    paredes_del_borde(&mut col, &paredes_cuadradas(h), PUEBLO_GROUND_Y);

    // Botín: lugares fijos y la semilla elige cuáles y los corre un poco
    let mut rng = Mulberry32::new(js::to_uint32(seed * 7.0 + 501.0));
    let mut sitios: Vec<[f64; 2]> = Vec::new();
    for (r, (rz, ryaw)) in filas().into_iter().enumerate() {
        let front = frente(ryaw);
        for (c, &x) in SLOT_X.iter().enumerate() {
            let what = LAYOUT[r][c];
            let d = if what == "patio" {
                8.0
            } else {
                modelo(&PUEBLO_MODELOS, what).dims[2]
            };
            sitios.push([x - 3.0, rz + front * (d / 2.0 + 1.2)]);
            sitios.push([x + 3.0, rz + front * (d / 2.0 + 4.0)]);
        }
    }
    for sz in [-STREET_Z, STREET_Z] {
        for x in [-54.0, -30.0, -18.0, 18.0, 30.0, 54.0] {
            sitios.push([x, sz + (rng.next_f64() - 0.5) * 4.0]);
        }
    }
    for bz in [-62.0, 62.0] {
        for x in [-20.0, 0.0, 20.0] {
            sitios.push([x, bz]);
        }
    }
    for z in [-12.0, 12.0] {
        sitios.push([0.0, z]);
    }
    let botin = botin_de_sitios(&sitios, &mut rng, |_, _| PUEBLO_GROUND_Y);

    let area = Area {
        min_x: -h,
        max_x: h,
        min_z: -h,
        max_z: h,
    };
    let t = |s: &str| Valor::Texto(s.to_string());
    let bases = [[0.0, -66.0], [0.0, 66.0]];
    let datos = vec![
        ("groundHalf", Valor::Num(PUEBLO_GROUND_HALF)),
        ("drawGround", Valor::Bool(false)),
        ("groundStyle", t("pueblo")),
        ("biome", t("desert")),
        ("spawnPoints", anillo().valor()),
        (
            "teamBases",
            Valor::objeto([
                ("A", punto(bases[0][0], bases[0][1])),
                ("B", punto(bases[1][0], bases[1][1])),
            ]),
        ),
        ("scenarioPieces", piezas.valor()),
        ("scenarioProps", objetos.valor()),
    ];
    Escenario {
        id: IdEscenario::Pueblo,
        seed,
        alturas,
        superficies,
        colisiones: col,
        exclusion,
        arbustos,
        botin,
        area,
        tormenta: Tormenta::nueva(area),
        suelo: Suelo::Plano(PUEBLO_GROUND_Y),
        doors: Valor::Arreglo(Vec::new()),
        windows: Valor::Arreglo(Vec::new()),
        ventanas: Vec::new(),
        puertas: Vec::new(),
        vidrios: Vec::new(),
        contenedores: Vec::new(),
        salidas: anillo(),
        bases,
        puestos: None,
        props: Default::default(),
        malla: None,
        datos,
    }
}
