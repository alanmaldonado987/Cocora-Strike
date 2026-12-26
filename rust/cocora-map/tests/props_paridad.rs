//! Los props del Valle (`cocora_map::props`) dejan el mapa igual que `buildProps` de `shared/map/props.js`, y sus
//! formas (`cocora_map::formas`) dan lo mismo que `shared/map/rockShape.js` y `natureColliders.js`. Vectores de
//! `node tools/rust/vectoresValle.mjs formas props` (con `--traza`, también la traza entera de los props para ver la
//! primera diferencia).

use cocora_map::contexto::Contexto;
use cocora_map::formas::{base_tronco, roca, tronco, tronco_caido};
use cocora_map::huella::{sha_lineas, sha_seccion};
use cocora_map::terreno::Terreno;
use cocora_map::valle_datos::{BOULDER_HULL, COBBLE_HULL, ROCK_DRAW_Y_OFFSET};
use cocora_map::{estructuras, props};
use std::collections::BTreeMap;

/// Listas de `props` ya portadas. Con las 27, también se comparan el índice de colisión, las rejillas, la fauna y la
/// traza entera.
const PROPS_PORTADOS: &[&str] = &[
    "waxPalms",
    "cloudTrees",
    "stealthBushes",
    "coffeeBushes",
    "ferns",
    "tallGrass",
    "boulders",
    "riverCobbles",
    "riverFoam",
    "stoneWalls",
    "coffeeSacks",
    "barrels",
    "woodenCarts",
    "fences",
    "fallenLogs",
    "parkBenchesRustic",
    "parkBenchesModern",
    "equestrianTrails",
    "mossyPaths",
    "stoneSteps",
    "streetlightsMountain",
    "streetlightsTwin",
    "streetlightsLantern",
    "jungleTrees",
    "junglePalms",
    "guadua",
    "plantains",
];
const LISTAS: usize = 27;
const SEMILLAS: [f64; 5] = [0.0, 7.0, 12345.0, 202699.0, 4294967295.0];

fn h(s: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(s, 16).unwrap())
}

fn hx(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

fn datos(nombre: &str) -> Option<String> {
    std::fs::read_to_string(format!(
        "{}/tests/data/{nombre}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .ok()
}

/// `roca`, `tronco`, `caido` y `base`: 2.500 casos, todos iguales bit a bit.
#[test]
fn formas_iguales_que_node() {
    let texto = datos("formas.txt").expect("faltan los vectores de formas");
    let terreno = Terreno::generar(202699.0);
    let mut casos = 0;
    let mut distintos = Vec::new();
    for l in texto.lines().filter(|l| !l.starts_with('#')) {
        let (izq, der) = l.split_once(" = ").unwrap();
        let p: Vec<&str> = izq.split(' ').collect();
        let esperado: Vec<&str> = der.split(' ').collect();
        let n = |i: usize| h(p[i]);
        let obtenido: Vec<f64> = match p[0] {
            "roca" => {
                let hull: &[[f64; 3]] = if p[1] == "canto" {
                    &COBBLE_HULL
                } else {
                    &BOULDER_HULL
                };
                let c = roca(
                    n(2),
                    n(3),
                    n(4),
                    n(5),
                    n(6),
                    n(7),
                    n(8),
                    n(9),
                    n(10),
                    ROCK_DRAW_Y_OFFSET,
                    hull,
                );
                vec![c.x, c.z, c.r, c.top]
            }
            "tronco" => {
                let t = tronco(p[1], n(2), n(3), n(4), n(5));
                vec![t.x, t.z, t.r]
            }
            "caido" => {
                let b = tronco_caido(n(1), n(2), n(3), n(4));
                vec![b.cx, b.cz, b.half_long, b.half_wide, b.yaw, b.top]
            }
            "base" => vec![base_tronco(&terreno, n(1), n(2), n(3), n(4))],
            otro => panic!("línea desconocida: {otro}"),
        };
        let obtenido: Vec<String> = obtenido.into_iter().map(hx).collect();
        if obtenido != esperado {
            distintos.push(format!("{izq}: Node {der}, Rust {}", obtenido.join(" ")));
        }
        casos += 1;
    }
    assert_eq!(casos, 2500, "casos leídos");
    assert!(
        distintos.is_empty(),
        "{} casos distintos; el primero: {}",
        distintos.len(),
        distintos[0]
    );
}

/// Lo que dice Node de los props de una semilla (`props_<semilla>.txt`).
struct PropsNode {
    largo_estructuras: usize,
    sha_estructuras: String,
    largo: usize,
    sha: String,
    secciones: BTreeMap<String, String>,
}

fn props_de_node(seed: f64) -> PropsNode {
    let texto = datos(&format!("props_{seed}.txt")).expect("faltan los vectores de props");
    let mut out = PropsNode {
        largo_estructuras: 0,
        sha_estructuras: String::new(),
        largo: 0,
        sha: String::new(),
        secciones: BTreeMap::new(),
    };
    for l in texto.lines() {
        let p: Vec<&str> = l.split(' ').collect();
        match (p[0], p.get(1).copied()) {
            ("etapa", Some("estructuras")) => {
                out.largo_estructuras = p[2].parse().unwrap();
                out.sha_estructuras = p[3].to_string();
            }
            ("etapa", Some("props")) => {
                out.largo = p[2].parse().unwrap();
                out.sha = p[3].to_string();
            }
            ("seccion", _) => {
                out.secciones.insert(p[1].to_string(), p[2].to_string());
            }
            _ => {}
        }
    }
    out
}

/// Secciones y traza de Rust, y el largo de la traza al salir de las estructuras.
fn props_de_rust(seed: f64) -> (BTreeMap<String, String>, Vec<String>, usize) {
    let mut ctx = Contexto::nuevo(seed, true);
    let e = estructuras::construir(&mut ctx, &mut |_, _, _| {});
    let largo_estructuras = ctx.traza.as_ref().unwrap().len();
    let p = props::construir(&mut ctx, &e);
    let secs = props::secciones(&ctx, &p)
        .into_iter()
        .map(|(k, v)| {
            let sha = sha_seccion(&v, &k);
            (k, sha)
        })
        .collect();
    (secs, ctx.traza.take().unwrap(), largo_estructuras)
}

/// Cada sección portada es igual a la de Node; con las 27 listas, todas y con las mismas claves.
#[test]
fn props_iguales_que_node() {
    let completo = PROPS_PORTADOS.len() == LISTAS;
    for seed in SEMILLAS {
        let node = props_de_node(seed);
        let (rust, _, _) = props_de_rust(seed);
        let claves: Vec<String> = if completo {
            let a: Vec<&String> = node.secciones.keys().collect();
            let b: Vec<&String> = rust.keys().collect();
            assert_eq!(a, b, "semilla {seed}: claves de las secciones");
            node.secciones.keys().cloned().collect()
        } else {
            std::iter::once("heightGrid".to_string())
                .chain(PROPS_PORTADOS.iter().map(|l| format!("props.{l}")))
                .collect()
        };
        let distintas: Vec<&String> = claves
            .iter()
            .filter(|k| rust.get(*k) != node.secciones.get(*k))
            .collect();
        assert!(
            distintas.is_empty(),
            "semilla {seed}: secciones distintas {distintas:?}"
        );
    }
}

/// La traza de Rust sigue a la de las estructuras y es un prefijo de la de Node (entera, con las 27 listas). Con
/// `--traza` se ve la primera línea distinta.
#[test]
fn traza_props_igual_que_node() {
    let completo = PROPS_PORTADOS.len() == LISTAS;
    for seed in SEMILLAS {
        let node = props_de_node(seed);
        let (_, traza, largo_estructuras) = props_de_rust(seed);
        assert_eq!(
            largo_estructuras, node.largo_estructuras,
            "semilla {seed}: líneas de traza al salir de las estructuras"
        );
        assert_eq!(
            sha_lineas(&traza[..largo_estructuras]),
            node.sha_estructuras,
            "semilla {seed}: traza de las estructuras"
        );
        if let Some(texto) = datos(&format!("trazas/props_{seed}.txt")) {
            let lineas: Vec<&str> = texto.lines().collect();
            eprintln!(
                "semilla {seed}: Rust {} líneas de {} de Node",
                traza.len(),
                lineas.len()
            );
            for (i, l) in traza.iter().enumerate().skip(largo_estructuras) {
                let esperado = lineas
                    .get(i)
                    .copied()
                    .unwrap_or("<fin de la traza de Node>");
                if l != esperado {
                    let desde = i.saturating_sub(5);
                    let contexto = lineas[desde..i].join("\n    ");
                    panic!("semilla {seed}, línea {} de la traza:\n    …\n    {contexto}\n  Node: {esperado}\n  Rust: {l}", i + 1);
                }
            }
        } else {
            eprintln!("sin tests/data/trazas/props_{seed}.txt: corre node tools/rust/vectoresValle.mjs props --traza");
        }
        if completo {
            assert_eq!(traza.len(), node.largo, "semilla {seed}: líneas de traza");
            assert_eq!(sha_lineas(&traza), node.sha, "semilla {seed}: traza");
        }
    }
}
