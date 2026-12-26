//! Constantes del trazado de la Zona Sur: las exportaciones de `shared/map/maleconSouthLayout.js` que no son función,
//! horneadas por `tools/rust/hornearMalecon.mjs` en `datos/malecon.bin` (piezas `sur.<NOMBRE>`). Las que se usan a menudo
//! van tipadas; las demás se leen con [`ConstantesSur::crudo`].

use crate::huella::Valor;
use crate::malecon::datos::{campo, datos_malecon, fijos, lista, num, opcional, texto, verdadero};
use std::sync::OnceLock;

/// `SOUTH_BANDS`: anchos de las franjas del malecón ensanchado (m).
#[derive(Debug, Clone, Copy)]
pub struct Bandas {
    pub road_half: f64,
    pub separator_center: f64,
    pub separator_width: f64,
    pub walk_width: f64,
    pub curb_width: f64,
    pub cycle_width: f64,
    pub paver_width: f64,
    pub green_width: f64,
    pub trail_width: f64,
    pub rail_width: f64,
    pub west_walk_outer: f64,
}

/// `SOUTH_JOINT`: donde el malecón se ensancha para empalmar con el Central.
#[derive(Debug, Clone, Copy)]
pub struct Empalme {
    pub from: f64,
    pub to: f64,
    pub extra: f64,
}

/// `SOUTH_ROAD_JOINT`.
#[derive(Debug, Clone, Copy)]
pub struct EmpalmeVia {
    pub from: f64,
    pub to: f64,
    pub half: f64,
    pub shift: f64,
    pub curb: f64,
}

/// Una pata del arco de la Aleta (`ALETA.legs`).
#[derive(Debug, Clone, Copy)]
pub struct PataAleta {
    pub lx: f64,
    pub lz: f64,
    pub hx: f64,
    pub hz: f64,
    pub top: f64,
}

/// `ALETA`: rotonda de la Aleta del Tiburón.
#[derive(Debug, Clone)]
pub struct Aleta {
    pub cx: f64,
    pub cz_off: f64,
    pub plaza_r: f64,
    pub ring_outer_r: f64,
    pub walk_outer_r: f64,
    pub plaza_top: f64,
    pub ring_top: f64,
    pub walk_top: f64,
    /// Bocas viales `[desde, hasta]` en radianes.
    pub mouths: Vec<[f64; 2]>,
    pub bump: f64,
    pub bump_half: f64,
    pub legs: Vec<PataAleta>,
}

/// `CALLE72_ARM`: ramal oeste de la Calle 72, en su marco local.
#[derive(Debug, Clone, Copy)]
pub struct BrazoCalle72 {
    pub road_half: f64,
    pub walk_width: f64,
    pub corner_radius: f64,
    pub road_start_lz: f64,
    pub road_end_lz: f64,
    pub fence_end_lz: f64,
    pub slab_min_lx: f64,
    pub slab_max_lx: f64,
}

/// `SOUTH_BRIDGE`.
#[derive(Debug, Clone, Copy)]
pub struct Puente {
    pub walk_edge: f64,
    pub parapet_outer: f64,
}

/// Un caño de `SOUTH_CANALS` (el índice en el arreglo es el que usan las consultas de Rust).
#[derive(Debug, Clone)]
pub struct Cano {
    pub id: String,
    pub name: String,
    pub cx: f64,
    pub half_water: f64,
    pub deck_half: f64,
    pub frame: f64,
    pub bascule: bool,
}

/// Un brazo de `SOUTH_CANAL_BRANCHES`.
#[derive(Debug, Clone)]
pub struct Rama {
    pub id: String,
    pub name: String,
    pub cx: f64,
    pub half_water: f64,
    pub from: f64,
    pub bascule: bool,
}

/// `BASCULE_CYCLE`.
#[derive(Debug, Clone, Copy)]
pub struct CicloLevadizo {
    pub period: f64,
    pub closed: f64,
    pub warning: f64,
    pub raising: f64,
    pub open: f64,
    pub lowering: f64,
    pub max_angle: f64,
}

/// `BASCULE_CONTROL`.
#[derive(Debug, Clone, Copy)]
pub struct TiemposMando {
    pub warning: f64,
    pub raising: f64,
    pub lowering: f64,
    pub auto_lower_sec: f64,
    pub max_angle: f64,
}

/// `SOUTH_FURNITURE_SIZE`.
#[derive(Debug, Clone, Copy)]
pub struct Muebles {
    pub bench_half: f64,
    pub bench_top: f64,
    pub tree_radius: f64,
    pub tree_top: f64,
    pub lot_tree_radius: f64,
    pub lot_tree_top: f64,
    pub lamp_radius: f64,
    pub lamp_top: f64,
    pub rail_top: f64,
}

/// Una arboleda de `SOUTH_GROVES`.
#[derive(Debug, Clone, Copy)]
pub struct Arboleda {
    pub cx: f64,
    pub off: f64,
    pub rx: f64,
    pub ro: f64,
    pub shrubs: bool,
}

/// `SOUTH_SHORE`: orillas reales del lado río, en (cx, off).
#[derive(Debug, Clone)]
pub struct Orilla {
    /// Polígono de tierra entre la Campiña y el levadizo.
    pub mid: Vec<[f64; 2]>,
    /// Orilla al sur del levadizo (cx decreciente).
    pub south: Vec<[f64; 2]>,
    /// Polígono del parche de césped rodeado de río.
    pub patch: Vec<[f64; 2]>,
    /// Polígono de la tierra ganada al río desde la Campiña hacia el norte.
    pub plaza: Vec<[f64; 2]>,
    pub forest_to: f64,
    /// `soil`: `[cx0, cx1, width]`.
    pub soil: [f64; 3],
}

/// Las constantes del trazado de la Zona Sur.
#[derive(Debug)]
pub struct ConstantesSur {
    pub bandas: Bandas,
    pub empalme: Empalme,
    pub empalme_via: EmpalmeVia,
    /// `SOUTH_WIDEN_EXTRA`.
    pub ensanche_extra: f64,
    pub aleta: Aleta,
    /// `CALLE72_CENTER_CX`.
    pub calle72_cx: f64,
    pub brazo72: BrazoCalle72,
    pub puente: Puente,
    pub orilla: Orilla,
    pub canos: Vec<Cano>,
    pub ramas: Vec<Rama>,
    /// `SOUTH_CANAL_COURSE`: cauce de cada caño y brazo, por su `id`, en el orden de JS.
    pub cursos: Vec<(String, Vec<[f64; 2]>)>,
    /// `SOUTH_CANAL_WEST_END`.
    pub fin_canos: f64,
    /// `SOUTH_PROMENADE_END`.
    pub fin_paseo: f64,
    pub ciclo: CicloLevadizo,
    pub mando: TiemposMando,
    /// `BASCULE_OPERATE_REACH`.
    pub alcance_caseta: f64,
    /// `SOUTH_LAWN_CURB`: `[half, top]`.
    pub bordillo: [f64; 2],
    pub muebles: Muebles,
    /// `GROVE_TREE_TRUNK`.
    pub tronco_arboleda: [f64; 3],
    pub arboledas: Vec<Arboleda>,
}

impl ConstantesSur {
    /// La constante `nombre` tal como se horneó (`SOUTH_SHORE`, `SOUTH_INDUSTRIAL`…).
    pub fn crudo(&self, nombre: &str) -> &'static Valor {
        pieza(nombre)
    }
}

/// La pieza `sur.<nombre>` de malecon.bin.
fn pieza(nombre: &str) -> &'static Valor {
    datos_malecon()
        .pieza(&format!("sur.{nombre}"))
        .unwrap_or_else(|| {
            panic!("malecon.bin no trae sur.{nombre}: corre node tools/rust/hornearMalecon.mjs")
        })
}

fn pares(v: &Valor) -> Vec<[f64; 2]> {
    lista(v).iter().map(fijos::<2>).collect()
}

fn leer() -> ConstantesSur {
    let c = pieza;
    let solo = |nombre: &str| {
        c(nombre)
            .num()
            .unwrap_or_else(|| panic!("sur.{nombre} no es un número"))
    };
    let b = c("SOUTH_BANDS");
    let j = c("SOUTH_JOINT");
    let rj = c("SOUTH_ROAD_JOINT");
    let a = c("ALETA");
    let arm = c("CALLE72_ARM");
    let br = c("SOUTH_BRIDGE");
    let cy = c("BASCULE_CYCLE");
    let co = c("BASCULE_CONTROL");
    let lc = c("SOUTH_LAWN_CURB");
    let f = c("SOUTH_FURNITURE_SIZE");
    let cursos = match c("SOUTH_CANAL_COURSE") {
        Valor::Objeto(p) => p.iter().map(|(k, v)| (k.clone(), pares(v))).collect(),
        _ => panic!("sur.SOUTH_CANAL_COURSE no es un objeto"),
    };
    ConstantesSur {
        bandas: Bandas {
            road_half: num(b, "roadHalf"),
            separator_center: num(b, "separatorCenter"),
            separator_width: num(b, "separatorWidth"),
            walk_width: num(b, "walkWidth"),
            curb_width: num(b, "curbWidth"),
            cycle_width: num(b, "cycleWidth"),
            paver_width: num(b, "paverWidth"),
            green_width: num(b, "greenWidth"),
            trail_width: num(b, "trailWidth"),
            rail_width: num(b, "railWidth"),
            west_walk_outer: num(b, "westWalkOuter"),
        },
        empalme: Empalme {
            from: num(j, "from"),
            to: num(j, "to"),
            extra: num(j, "extra"),
        },
        empalme_via: EmpalmeVia {
            from: num(rj, "from"),
            to: num(rj, "to"),
            half: num(rj, "half"),
            shift: num(rj, "shift"),
            curb: num(rj, "curb"),
        },
        ensanche_extra: solo("SOUTH_WIDEN_EXTRA"),
        aleta: Aleta {
            cx: num(a, "cx"),
            cz_off: num(a, "czOff"),
            plaza_r: num(a, "plazaR"),
            ring_outer_r: num(a, "ringOuterR"),
            walk_outer_r: num(a, "walkOuterR"),
            plaza_top: num(a, "plazaTop"),
            ring_top: num(a, "ringTop"),
            walk_top: num(a, "walkTop"),
            mouths: pares(campo(a, "mouths")),
            bump: num(a, "bump"),
            bump_half: num(a, "bumpHalf"),
            legs: lista(campo(a, "legs"))
                .iter()
                .map(|l| PataAleta {
                    lx: num(l, "lx"),
                    lz: num(l, "lz"),
                    hx: num(l, "hx"),
                    hz: num(l, "hz"),
                    top: num(l, "top"),
                })
                .collect(),
        },
        calle72_cx: solo("CALLE72_CENTER_CX"),
        brazo72: BrazoCalle72 {
            road_half: num(arm, "roadHalf"),
            walk_width: num(arm, "walkWidth"),
            corner_radius: num(arm, "cornerRadius"),
            road_start_lz: num(arm, "roadStartLz"),
            road_end_lz: num(arm, "roadEndLz"),
            fence_end_lz: num(arm, "fenceEndLz"),
            slab_min_lx: num(arm, "slabMinLx"),
            slab_max_lx: num(arm, "slabMaxLx"),
        },
        puente: Puente {
            walk_edge: num(br, "walkEdge"),
            parapet_outer: num(br, "parapetOuter"),
        },
        orilla: {
            let o = c("SOUTH_SHORE");
            let soil = campo(o, "soil");
            Orilla {
                mid: pares(campo(o, "mid")),
                south: pares(campo(o, "south")),
                patch: pares(campo(o, "patch")),
                plaza: pares(campo(o, "plaza")),
                forest_to: num(o, "forestTo"),
                soil: [num(soil, "cx0"), num(soil, "cx1"), num(soil, "width")],
            }
        },
        canos: lista(c("SOUTH_CANALS"))
            .iter()
            .map(|k| Cano {
                id: texto(k, "id"),
                name: texto(k, "name"),
                cx: num(k, "cx"),
                half_water: num(k, "halfWater"),
                deck_half: num(k, "deckHalf"),
                frame: num(k, "frame"),
                bascule: verdadero(campo(k, "bascule")),
            })
            .collect(),
        ramas: lista(c("SOUTH_CANAL_BRANCHES"))
            .iter()
            .map(|k| Rama {
                id: texto(k, "id"),
                name: texto(k, "name"),
                cx: num(k, "cx"),
                half_water: num(k, "halfWater"),
                from: num(k, "from"),
                bascule: verdadero(campo(k, "bascule")),
            })
            .collect(),
        cursos,
        fin_canos: solo("SOUTH_CANAL_WEST_END"),
        fin_paseo: solo("SOUTH_PROMENADE_END"),
        ciclo: CicloLevadizo {
            period: num(cy, "period"),
            closed: num(cy, "closed"),
            warning: num(cy, "warning"),
            raising: num(cy, "raising"),
            open: num(cy, "open"),
            lowering: num(cy, "lowering"),
            max_angle: num(cy, "maxAngle"),
        },
        mando: TiemposMando {
            warning: num(co, "warning"),
            raising: num(co, "raising"),
            lowering: num(co, "lowering"),
            auto_lower_sec: num(co, "autoLowerSec"),
            max_angle: num(co, "maxAngle"),
        },
        alcance_caseta: solo("BASCULE_OPERATE_REACH"),
        bordillo: [num(lc, "half"), num(lc, "top")],
        muebles: Muebles {
            bench_half: num(f, "benchHalf"),
            bench_top: num(f, "benchTop"),
            tree_radius: num(f, "treeRadius"),
            tree_top: num(f, "treeTop"),
            lot_tree_radius: num(f, "lotTreeRadius"),
            lot_tree_top: num(f, "lotTreeTop"),
            lamp_radius: num(f, "lampRadius"),
            lamp_top: num(f, "lampTop"),
            rail_top: num(f, "railTop"),
        },
        tronco_arboleda: fijos(c("GROVE_TREE_TRUNK")),
        arboledas: lista(c("SOUTH_GROVES"))
            .iter()
            .map(|g| Arboleda {
                cx: num(g, "cx"),
                off: num(g, "off"),
                rx: num(g, "rx"),
                ro: num(g, "ro"),
                shrubs: opcional(g, "shrubs").is_some_and(verdadero),
            })
            .collect(),
    }
}

/// Las constantes del Sur, leídas una vez.
pub fn constantes_sur() -> &'static ConstantesSur {
    static C: OnceLock<ConstantesSur> = OnceLock::new();
    C.get_or_init(leer)
}
