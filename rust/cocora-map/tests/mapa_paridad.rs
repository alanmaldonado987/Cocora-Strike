//! El mapa completo del Valle (`cocora_map::mapa::Mapa`) es igual al de `generateMap(seed, 'cocora')` de
//! `shared/map/mapRegistry.js`: cada sección de datos, las respuestas de sus consultas (`getFloorBelowY`,
//! `getTopSolidY`, `isInWater`, `isConcealedInBush`, `findSafeLootPlacement` y `getBlock`) y el hash del mapa entero.
//! Vectores de `node tools/rust/vectoresValle.mjs mapa`.

use cocora_map::huella::{sha_lineas, sha_seccion};
use cocora_map::mapa::Mapa;
use std::collections::BTreeMap;

const SEMILLAS: [f64; 5] = [0.0, 7.0, 12345.0, 202699.0, 4294967295.0];

/// Lo que dice Node del mapa de una semilla (`mapa_<semilla>.txt`).
struct MapaNode {
    secciones: BTreeMap<String, String>,
    n_consultas: usize,
    sha_consultas: String,
    mapa: String,
    consultas: Vec<String>,
}

fn de_node(seed: f64) -> MapaNode {
    let texto = std::fs::read_to_string(format!(
        "{}/tests/data/mapa_{seed}.txt",
        env!("CARGO_MANIFEST_DIR")
    ))
    .expect("faltan los vectores del mapa");
    let mut out = MapaNode {
        secciones: BTreeMap::new(),
        n_consultas: 0,
        sha_consultas: String::new(),
        mapa: String::new(),
        consultas: Vec::new(),
    };
    for l in texto.lines() {
        let p: Vec<&str> = l.split(' ').collect();
        match p[0] {
            "seccion" => {
                out.secciones.insert(p[1].to_string(), p[2].to_string());
            }
            "consultas" => {
                out.n_consultas = p[1].parse().unwrap();
                out.sha_consultas = p[2].to_string();
            }
            "mapa" => out.mapa = p[1].to_string(),
            "consulta" | "bloque" => out.consultas.push(l.to_string()),
            _ => {}
        }
    }
    out
}

/// Las mismas secciones que Node, con el mismo SHA, en las 5 semillas.
#[test]
fn secciones_del_mapa_iguales_que_node() {
    for seed in SEMILLAS {
        let node = de_node(seed);
        let m = Mapa::generar(seed);
        let rust: BTreeMap<String, String> = m
            .secciones()
            .into_iter()
            .map(|(k, v)| {
                let sha = sha_seccion(&v, &k);
                (k, sha)
            })
            .collect();
        let a: Vec<&String> = node.secciones.keys().collect();
        let b: Vec<&String> = rust.keys().collect();
        assert_eq!(a, b, "semilla {seed}: claves de las secciones");
        let distintas: Vec<&String> = node
            .secciones
            .iter()
            .filter(|(k, sha)| rust.get(*k) != Some(sha))
            .map(|(k, _)| k)
            .collect();
        assert!(
            distintas.is_empty(),
            "semilla {seed}: secciones distintas {distintas:?}"
        );
    }
}

/// Las 3.500 consultas: en 202699, línea por línea; en las demás semillas, por SHA.
#[test]
fn consultas_iguales_que_node() {
    for seed in SEMILLAS {
        let node = de_node(seed);
        let mut m = Mapa::generar(seed);
        let rust = m.consultas();
        assert_eq!(rust.len(), node.n_consultas, "semilla {seed}: consultas");
        if !node.consultas.is_empty() {
            for (r, n) in rust.iter().zip(&node.consultas) {
                assert_eq!(r, n, "semilla {seed}: primera consulta distinta");
            }
        }
        assert_eq!(
            sha_lineas(&rust),
            node.sha_consultas,
            "semilla {seed}: consultas"
        );
    }
}

/// El hash del mapa entero (secciones y consultas).
#[test]
fn hash_del_mapa_igual_que_node() {
    for seed in SEMILLAS {
        let node = de_node(seed);
        let (_, hash) = Mapa::generar(seed).huella();
        assert_eq!(hash, node.mapa, "semilla {seed}: hash del mapa");
    }
}
