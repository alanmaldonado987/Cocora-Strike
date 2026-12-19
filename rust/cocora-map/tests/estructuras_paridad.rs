//! Las estructuras del Valle (`cocora_map::estructuras`) dejan el mapa igual que `buildStructuresSteps` de
//! `shared/map/buildings.js`: la huella de cada sección en cada etapa (cada `yield`) y al final, la traza de mutaciones
//! (cajas, cilindros, nivelados, exclusiones y botín, en orden) y las alturas de `getGroundHeightAt`. Vectores de
//! `node tools/rust/vectoresValle.mjs estructuras` (con `--traza`, también la traza entera para ver la primera
//! diferencia).

use cocora_map::contexto::Contexto;
use cocora_map::estructuras::{altura_suelo, construir, secciones, Estructuras};
use cocora_map::huella::{sha_lineas, sha_seccion};
use std::collections::BTreeMap;

/// Etapas (los `yield` de `buildStructuresSteps`) que ya están portadas.
const ETAPAS_PORTADAS: &[&str] = &["0", "1", "2", "3", "4"];
const SEMILLAS: [f64; 5] = [0.0, 7.0, 12345.0, 202699.0, 4294967295.0];

fn h(s: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(s, 16).unwrap())
}

fn datos(nombre: &str) -> Option<String> {
    std::fs::read_to_string(format!(
        "{}/tests/data/{nombre}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .ok()
}

/// Lo que dice Node de una etapa: largo de la traza, su SHA y el SHA de cada sección.
#[derive(Default)]
struct Etapa {
    largo: usize,
    sha_traza: String,
    secciones: BTreeMap<String, String>,
}

fn etapas_de_node(seed: f64) -> BTreeMap<String, Etapa> {
    let texto =
        datos(&format!("estructuras_{seed}.txt")).expect("faltan los vectores de estructuras");
    let mut out: BTreeMap<String, Etapa> = BTreeMap::new();
    for l in texto.lines() {
        let p: Vec<&str> = l.split(' ').collect();
        match p[0] {
            "etapa" => {
                let e = out.entry(p[1].to_string()).or_default();
                e.largo = p[2].parse().unwrap();
                e.sha_traza = p[3].to_string();
            }
            "seccion" => {
                out.get_mut(p[1])
                    .unwrap()
                    .secciones
                    .insert(p[2].to_string(), p[3].to_string());
            }
            _ => {}
        }
    }
    out
}

/// Lo mismo, calculado en Rust.
fn etapas_de_rust(seed: f64) -> (BTreeMap<String, Etapa>, Vec<String>) {
    let mut ctx = Contexto::nuevo(seed, true);
    let mut out = BTreeMap::new();
    let mut anotar = |n: &str, ctx: &Contexto, e: &Estructuras, final_: bool| {
        let traza = ctx.traza.as_ref().unwrap();
        let secs = secciones(ctx, e, final_)
            .into_iter()
            .map(|(k, v)| (k.to_string(), sha_seccion(&v, k)))
            .collect();
        out.insert(
            n.to_string(),
            Etapa {
                largo: traza.len(),
                sha_traza: sha_lineas(traza),
                secciones: secs,
            },
        );
    };
    let e = construir(&mut ctx, &mut |n, ctx, e| {
        anotar(&n.to_string(), ctx, e, false)
    });
    anotar("final", &ctx, &e, true);
    let traza = ctx.traza.take().unwrap();
    (out, traza)
}

fn comparar_etapa(seed: f64, n: &str, node: &Etapa, rust: &Etapa) {
    let mut distintas = Vec::new();
    for (k, sha) in &node.secciones {
        match rust.secciones.get(k) {
            Some(s) if s == sha => {}
            Some(_) => distintas.push(k.clone()),
            None => distintas.push(format!("{k} (falta en Rust)")),
        }
    }
    for k in rust
        .secciones
        .keys()
        .filter(|k| !node.secciones.contains_key(*k))
    {
        distintas.push(format!("{k} (sobra en Rust)"));
    }
    assert!(
        distintas.is_empty(),
        "semilla {seed}, etapa {n}: secciones distintas {distintas:?}"
    );
    assert_eq!(
        rust.largo, node.largo,
        "semilla {seed}, etapa {n}: líneas de traza"
    );
    assert_eq!(
        rust.sha_traza, node.sha_traza,
        "semilla {seed}, etapa {n}: traza"
    );
}

#[test]
fn etapas_iguales_que_node() {
    for seed in SEMILLAS {
        let node = etapas_de_node(seed);
        let (rust, _) = etapas_de_rust(seed);
        for n in ETAPAS_PORTADAS {
            comparar_etapa(seed, n, &node[*n], &rust[*n]);
        }
    }
}

/// Al salir de las estructuras, todas las secciones de `seccionesEstructuras` (también lo que devuelve
/// `buildStructuresSteps`) y la traza entera son iguales a las de Node.
#[test]
fn estado_final_igual_que_node() {
    for seed in SEMILLAS {
        let node = etapas_de_node(seed);
        let (rust, _) = etapas_de_rust(seed);
        comparar_etapa(seed, "final", &node["final"], &rust["final"]);
    }
}

/// La traza de Rust es la de Node, entera. Con `--traza` se ve la primera
/// línea distinta; sin ella, solo el largo y el SHA.
#[test]
fn traza_igual_que_node() {
    for seed in SEMILLAS {
        let (rust_etapas, traza) = etapas_de_rust(seed);
        let node_etapas = etapas_de_node(seed);
        let ultima = "final";
        let largo = node_etapas[ultima].largo;
        assert!(
            traza.len() == largo,
            "semilla {seed}: Rust anotó {} líneas, Node {largo} hasta la etapa {ultima}",
            traza.len()
        );
        assert_eq!(
            sha_lineas(&traza[..largo]),
            node_etapas[ultima].sha_traza,
            "semilla {seed}: traza hasta la etapa {ultima}"
        );
        let _ = rust_etapas;
        let Some(texto) = datos(&format!("trazas/{seed}.txt")) else {
            eprintln!("sin tests/data/trazas/{seed}.txt: corre node tools/rust/vectoresValle.mjs estructuras --traza");
            continue;
        };
        let node: Vec<&str> = texto.lines().collect();
        eprintln!(
            "semilla {seed}: Rust {} líneas de {} de Node",
            traza.len(),
            node.len()
        );
        for (i, l) in traza.iter().enumerate() {
            let esperado = node.get(i).copied().unwrap_or("<fin de la traza de Node>");
            if l != esperado {
                let desde = i.saturating_sub(5);
                let contexto = node[desde..i].join("\n    ");
                panic!("semilla {seed}, línea {} de la traza:\n    …\n    {contexto}\n  Node: {esperado}\n  Rust: {l}", i + 1);
            }
        }
    }
}

/// Recorre las consultas de suelo de 202699 (con sus tramos caídos) y llama a `f(línea, wx, wz, refY, suelo, puente)`.
fn consultas_de_suelo(
    mut f: impl FnMut(&str, &Contexto, &Estructuras, [f64; 2], Option<f64>, &str, &str),
) -> usize {
    let texto = datos("estructuras_202699.txt").unwrap();
    let mut ctx = Contexto::nuevo(202699.0, false);
    let mut e = construir(&mut ctx, &mut |_, _, _| {});
    let mut casos = 0;
    for l in texto.lines() {
        let p: Vec<&str> = l.split(' ').collect();
        match p[0] {
            "rotura" => {
                e.bridges[p[1].parse::<usize>().unwrap()].broken[p[2].parse::<usize>().unwrap()] =
                    true
            }
            "suelo" => {
                let r = (p[3] != "-").then(|| h(p[3]));
                f(l, &ctx, &e, [h(p[1]), h(p[2])], r, p[5], p[6]);
                casos += 1;
            }
            _ => {}
        }
    }
    casos
}

/// `evaluateBridgeHeight`: no depende del terreno, así que se compara desde que los puentes están portados.
#[test]
fn puente_igual_que_node() {
    let casos = consultas_de_suelo(|l, _, e, [wx, wz], _, _, puente| {
        let y = e
            .altura_puente(wx, wz)
            .map_or("-".to_string(), |y| format!("{:016x}", y.to_bits()));
        assert_eq!(y, puente, "{l}");
    });
    assert_eq!(casos, 2999);
}

/// `getGroundHeightAt` sobre el terreno final: necesita todas las secciones portadas.
#[test]
fn suelo_igual_que_node() {
    let casos = consultas_de_suelo(|l, ctx, e, [wx, wz], r, suelo, _| {
        let y = altura_suelo(ctx, e, wx, wz, r);
        assert_eq!(format!("{:016x}", y.to_bits()), suelo, "{l}");
    });
    assert_eq!(casos, 2999);
}
