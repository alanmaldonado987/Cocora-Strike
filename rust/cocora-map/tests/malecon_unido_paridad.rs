//! El mapa unido del Gran Malecón (`cocora_map::malecon::unido::mapa::MapaUnido`) es igual a `generateMap(seed,
//! 'malecon_rio')` de `shared/map/mapRegistry.js`: cada sección, las respuestas de sus consultas y el hash del mapa
//! entero, en 5 semillas. Vectores de `node tools/rust/vectoresMalecon.mjs` (con `--detalle`, la prueba dice la primera
//! hoja distinta).

use cocora_map::huella::{huella, sha_lineas, sha_seccion, Valor};
use cocora_map::malecon::unido::mapa::MapaUnido;
use std::collections::BTreeMap;

const SEMILLAS: [f64; 5] = [0.0, 7.0, 12345.0, 202699.0, 4294967295.0];

fn leer(nombre: &str) -> String {
    std::fs::read_to_string(format!(
        "{}/tests/data/{nombre}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap_or_else(|_| panic!("falta tests/data/{nombre}"))
}

/// Lo que escribió Node en `malecon_rio_<semilla>.txt`.
struct DeNode {
    secciones: BTreeMap<String, String>,
    n_consultas: usize,
    sha_consultas: String,
    mapa: String,
    consultas: Vec<String>,
}

fn de_node(seed: f64) -> DeNode {
    let mut out = DeNode {
        secciones: BTreeMap::new(),
        n_consultas: 0,
        sha_consultas: String::new(),
        mapa: String::new(),
        consultas: Vec::new(),
    };
    for l in leer(&format!("malecon_rio_{seed}.txt")).lines() {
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
            "#" => {}
            _ => out.consultas.push(l.to_string()),
        }
    }
    out
}

/// Con la huella entera de Node (`--detalle`), la primera hoja distinta de la sección; si no, solo el nombre.
fn primera_diferencia(seed: f64, seccion: &str, v: &Valor) -> String {
    let ruta = format!(
        "{}/tests/data/trazas/malecon_rio_{seed}.txt",
        env!("CARGO_MANIFEST_DIR")
    );
    let Ok(texto) = std::fs::read_to_string(ruta) else {
        return format!(
            "sección {seccion} distinta (corre vectoresMalecon.mjs --detalle para ver dónde)"
        );
    };
    let es_de = |l: &&str| {
        l.strip_prefix(seccion)
            .is_some_and(|r| r.starts_with([' ', '.', '[']))
    };
    let node: Vec<&str> = texto.lines().filter(es_de).collect();
    let rust = huella(v, seccion);
    for (i, (a, b)) in rust.iter().zip(&node).enumerate() {
        if a != b {
            return format!("sección {seccion}, hoja {i}:\n  rust {a}\n  node {b}");
        }
    }
    format!(
        "sección {seccion}: {} hojas en Rust y {} en Node",
        rust.len(),
        node.len()
    )
}

/// Secciones, consultas (línea por línea en 202699) y hash del mapa entero, en las 5 semillas. Con
/// `COCORA_SECCION=<clave>`, solo esa sección y en 202699 (para ver la primera hoja distinta mientras se porta); con
/// `COCORA_VOLCAR=<archivo>`, además escribe ahí las hojas de Rust, para compararlas con las de Node.
#[test]
fn unido_igual_que_node() {
    if let Ok(k) = std::env::var("COCORA_SECCION") {
        let m = MapaUnido::generar(202699.0);
        let v = m
            .secciones()
            .into_iter()
            .find(|(c, _)| *c == k)
            .unwrap_or_else(|| panic!("no hay sección {k}"))
            .1;
        if let Ok(archivo) = std::env::var("COCORA_VOLCAR") {
            std::fs::write(archivo, huella(&v, &k).join("\n") + "\n").unwrap();
        }
        let node = de_node(202699.0);
        if sha_seccion(&v, &k) != node.secciones[&k] {
            panic!("{}", primera_diferencia(202699.0, &k, &v));
        }
        return;
    }
    for seed in SEMILLAS {
        let node = de_node(seed);
        let mut m = MapaUnido::generar(seed);
        let secciones: BTreeMap<String, Valor> = m.secciones().into_iter().collect();
        assert_eq!(
            secciones.keys().collect::<Vec<_>>(),
            node.secciones.keys().collect::<Vec<_>>(),
            "malecon_rio {seed}: nombres de las secciones"
        );
        for (k, v) in &secciones {
            if sha_seccion(v, k) != node.secciones[k] {
                panic!("malecon_rio {seed}: {}", primera_diferencia(seed, k, v));
            }
        }
        let consultas = m.consultas();
        if seed == 202699.0 {
            for (i, (a, b)) in consultas.iter().zip(&node.consultas).enumerate() {
                assert_eq!(a, b, "malecon_rio {seed}: consulta {i}");
            }
        }
        assert_eq!(
            consultas.len(),
            node.n_consultas,
            "malecon_rio {seed}: consultas"
        );
        assert_eq!(
            sha_lineas(&consultas),
            node.sha_consultas,
            "malecon_rio {seed}: consultas"
        );
        assert_eq!(m.huella().1, node.mapa, "malecon_rio {seed}: hash del mapa");
    }
}
