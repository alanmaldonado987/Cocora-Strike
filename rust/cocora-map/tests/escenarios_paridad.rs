//! Los escenarios del modo Resurgimiento (`cocora_map::escenarios`) son iguales a los de `generateMap(seed, id)` de
//! `shared/map/mapRegistry.js`: los datos horneados, cada sección del mapa, las respuestas de sus consultas y el hash
//! del mapa entero. Vectores de `node tools/rust/hornearEscenarios.mjs` y `node tools/rust/vectoresEscenarios.mjs`
//! (con `--detalle`, la prueba dice la primera línea distinta de la huella).

use cocora_map::escenarios::datos::*;
use cocora_map::escenarios::{Escenario, IdEscenario};
use cocora_map::huella::{huella, sha_lineas, sha_seccion, Valor};
use std::collections::BTreeMap;

const SEMILLAS: [f64; 5] = [0.0, 7.0, 12345.0, 202699.0, 4294967295.0];

fn leer(nombre: &str) -> String {
    std::fs::read_to_string(format!(
        "{}/tests/data/{nombre}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap_or_else(|_| panic!("falta tests/data/{nombre}"))
}

fn numeros(v: &[f64]) -> Valor {
    Valor::numeros(v)
}

fn filas<const N: usize>(v: &[[f64; N]]) -> Valor {
    Valor::Arreglo(v.iter().map(|f| numeros(f)).collect())
}

/// El mismo `Valor` que arma `datosEscenarios()` de `tools/rust/huellaEscenarios.mjs` para cada constante.
fn valor_de_datos(nombre: &str) -> Valor {
    let t = |s: &str| Valor::Texto(s.to_string());
    match nombre {
        "PUEBLO_ATOMICO_MODELS" => Valor::Objeto(
            PUEBLO_MODELOS
                .iter()
                .map(|m| {
                    let v = Valor::objeto([("dims", numeros(&m.dims)), ("boxes", filas(m.cajas))]);
                    (m.nombre.to_string(), v)
                })
                .collect(),
        ),
        "CARGUERO_MODELS" => Valor::Objeto(
            CARGUERO_MODELOS
                .iter()
                .map(|m| {
                    let cajas = m
                        .cajas
                        .iter()
                        .map(|(c, parte)| {
                            let mut v: Vec<Valor> = c.iter().map(|&x| Valor::Num(x)).collect();
                            v.push(t(parte));
                            Valor::Arreglo(v)
                        })
                        .collect();
                    let v = Valor::objeto([
                        ("dims", numeros(&m.dims)),
                        ("boxes", Valor::Arreglo(cajas)),
                    ]);
                    (m.nombre.to_string(), v)
                })
                .collect(),
        ),
        "CONTAINER_FLOOR_Y" => Valor::Num(CONTAINER_FLOOR_Y),
        "SHIP_DECK" => Valor::Num(SHIP_DECK),
        "SHIP_PROFILE" => filas(&SHIP_PROFILE),
        "SHIP_HATCHES" => filas(&SHIP_HATCHES),
        "SHIP_STAIRS" => filas(&SHIP_STAIRS),
        "SHIP_FUNNEL" => numeros(&SHIP_FUNNEL),
        "SHIP_DOORS" => Valor::Arreglo(
            SHIP_DOORS
                .iter()
                .map(|p| {
                    Valor::Arreglo(vec![
                        Valor::Num(p.x),
                        Valor::Num(p.y),
                        Valor::Num(p.z),
                        t(p.eje),
                        Valor::Num(p.dir),
                        Valor::Num(p.width),
                        Valor::Num(p.height),
                        t(p.tipo),
                    ])
                })
                .collect(),
        ),
        "SHIP_WINDOWS" => filas(&SHIP_WINDOWS),
        "SHIP_CYLINDERS" => filas(&SHIP_CYLINDERS),
        "SHIP_BOXES" => Valor::Arreglo(
            SHIP_BOXES
                .iter()
                .map(|(c, clase)| {
                    let mut v: Vec<Valor> = c.iter().map(|&x| Valor::Num(x)).collect();
                    v.push(Valor::Num(f64::from(*clase)));
                    Valor::Arreglo(v)
                })
                .collect(),
        ),
        "CASTILLO_RINGS" => Valor::objeto([
            ("site", filas(&CASTILLO_SITE)),
            ("t1", filas(&CASTILLO_T1)),
            ("orange", filas(&CASTILLO_ORANGE)),
            ("teal", filas(&CASTILLO_TEAL)),
            ("purple", filas(&CASTILLO_PURPLE)),
            ("bonete", filas(&CASTILLO_BONETE)),
            ("block", filas(&CASTILLO_BLOCK)),
        ]),
        _ => panic!("constante desconocida: {nombre}"),
    }
}

/// Cada constante de `escenarios/datos.rs` tiene la misma huella que su original de `shared/map/scenarios/`.
#[test]
fn datos_de_escenarios_iguales_que_node() {
    let texto = leer("datos_escenarios.txt");
    let mut n = 0;
    for l in texto.lines().filter(|l| !l.starts_with('#')) {
        let (nombre, sha) = l.split_once(' ').unwrap();
        assert_eq!(
            sha_seccion(&valor_de_datos(nombre), nombre),
            sha,
            "{nombre}"
        );
        n += 1;
    }
    assert_eq!(n, 13, "constantes comparadas");
}

/// Lo que dice Node de un escenario en una semilla (`escenario_<id>_<semilla>.txt`).
struct DeNode {
    secciones: BTreeMap<String, String>,
    n_consultas: usize,
    sha_consultas: String,
    mapa: String,
    consultas: Vec<String>,
}

fn de_node(id: IdEscenario, seed: f64) -> DeNode {
    let texto = leer(&format!("escenario_{}_{seed}.txt", id.map_id()));
    let mut out = DeNode {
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
            "consulta" | "tormenta" | "bloque" => out.consultas.push(l.to_string()),
            _ => {}
        }
    }
    out
}

/// Con la huella entera de Node (`--detalle`), la primera hoja distinta de la sección; si no, solo el nombre.
fn primera_diferencia(id: IdEscenario, seed: f64, nombre: &str, v: &Valor) -> String {
    let ruta = format!(
        "{}/tests/data/trazas/escenario_{}_{seed}.txt",
        env!("CARGO_MANIFEST_DIR"),
        id.map_id()
    );
    let Ok(texto) = std::fs::read_to_string(ruta) else {
        return format!(
            "sección {nombre} distinta (corre vectoresEscenarios.mjs --detalle para ver dónde)"
        );
    };
    let es_de = |l: &&str| {
        l.strip_prefix(nombre)
            .is_some_and(|r| r.starts_with([' ', '.', '[']))
    };
    let node: Vec<&str> = texto.lines().filter(es_de).collect();
    let rust = huella(v, nombre);
    for (i, (a, b)) in rust.iter().zip(&node).enumerate() {
        if a != b {
            return format!("sección {nombre}, hoja {i}:\n  rust {a}\n  node {b}");
        }
    }
    format!(
        "sección {nombre}: {} hojas en Rust y {} en Node",
        rust.len(),
        node.len()
    )
}

/// Secciones, consultas (línea por línea en 202699) y hash del mapa entero, en las 5 semillas.
fn comparar(id: IdEscenario) {
    for seed in SEMILLAS {
        let node = de_node(id, seed);
        let mut e = Escenario::generar(id, seed);
        let secciones: BTreeMap<String, Valor> = e.secciones().into_iter().collect();
        assert_eq!(
            secciones.keys().collect::<Vec<_>>(),
            node.secciones.keys().collect::<Vec<_>>(),
            "{} {seed}: nombres de las secciones",
            id.map_id()
        );
        for (k, v) in &secciones {
            if sha_seccion(v, k) != node.secciones[k] {
                panic!(
                    "{} {seed}: {}",
                    id.map_id(),
                    primera_diferencia(id, seed, k, v)
                );
            }
        }
        let consultas = e.consultas();
        assert_eq!(
            consultas.len(),
            node.n_consultas,
            "{} {seed}: consultas",
            id.map_id()
        );
        if seed == 202699.0 {
            for (i, (a, b)) in consultas.iter().zip(&node.consultas).enumerate() {
                assert_eq!(a, b, "{} {seed}: consulta {i}", id.map_id());
            }
        }
        assert_eq!(
            sha_lineas(&consultas),
            node.sha_consultas,
            "{} {seed}: consultas",
            id.map_id()
        );
        assert_eq!(
            e.huella().1,
            node.mapa,
            "{} {seed}: hash del mapa",
            id.map_id()
        );
    }
}

#[test]
fn pueblo_igual_que_node() {
    comparar(IdEscenario::Pueblo);
}

#[test]
fn carguero_igual_que_node() {
    comparar(IdEscenario::Carguero);
}

#[test]
fn castillo_igual_que_node() {
    comparar(IdEscenario::Castillo);
}
