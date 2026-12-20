//! Los sectores Central y Norte del Gran Malecón (`cocora_map::malecon`) son iguales a los de `generateMaleconMap(seed,
//! id)` de `shared/map/maleconMap.js`: los datos horneados, la geometría común, cada sección del mapa, las respuestas de
//! sus consultas y el hash del mapa entero. Vectores de `node tools/rust/hornearMalecon.mjs` y
//! `node tools/rust/vectoresMalecon.mjs` (con `--detalle`, la prueba dice la primera hoja distinta).

use cocora_map::huella::{huella, sha_lineas, sha_seccion, Valor};
use cocora_map::malecon::atracciones::{disco_carrusel, levantar, losa_rueda, pose_cabina};
use cocora_map::malecon::corredor::{
    escalonar, franjas_sur, perfil_cz, radio_arbol, velocidad_corriente,
};
use cocora_map::malecon::datos::{datos_malecon, SectorDatos};
use cocora_map::malecon::muro::{muro_cz, postes_muro};
use cocora_map::malecon::sector::Sector;
use cocora_map::malecon::sur::datos::constantes_sur;
use cocora_map::malecon::unido::datos::constantes_unido;
use cocora_map::malecon::IdSector;
use std::collections::BTreeMap;

fn leer(nombre: &str) -> String {
    std::fs::read_to_string(format!(
        "{}/tests/data/{nombre}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap_or_else(|_| panic!("falta tests/data/{nombre}"))
}

/// Cada pieza de `malecon.bin` tiene la misma huella que su original de `shared/`.
#[test]
fn datos_de_malecon_iguales_que_node() {
    let d = datos_malecon();
    let texto = leer("datos_malecon.txt");
    let mut n = 0;
    for l in texto.lines().filter(|l| !l.starts_with('#')) {
        let (ruta, sha) = l.split_once(' ').unwrap();
        let v = d
            .pieza(ruta)
            .unwrap_or_else(|| panic!("malecon.bin no trae {ruta}"));
        assert_eq!(sha_seccion(v, ruta), sha, "{ruta}");
        n += 1;
    }
    assert_eq!(n, 55, "piezas comparadas");
    // Las constantes tipadas del mapa unido
    let u = constantes_unido();
    assert_eq!(u.tramos[2].key, "south");
    assert!(u.tramos[2].mirror && !u.tramos[0].mirror);
    assert_eq!(u.skate.alturas.len(), 97 * 65);
    // Las constantes tipadas del Sur salen de los mismos bits que su pieza
    let s = constantes_sur();
    let bandas = d.pieza("sur.SOUTH_BANDS").unwrap();
    assert_eq!(
        s.bandas.separator_center.to_bits(),
        bandas
            .campo("separatorCenter")
            .unwrap()
            .num()
            .unwrap()
            .to_bits()
    );
    assert_eq!(s.canos.len(), 2);
    assert!(s.canos[1].bascule && !s.canos[0].bascule);
    for s in [&d.central, &d.norte] {
        assert_eq!(
            sha_seccion(&s.crudo, "x"),
            sha_seccion(d.pieza(&format!("data.sectors.{}", s.clave)).unwrap(), "x"),
            "crudo del sector {}",
            s.clave
        );
    }
}

/// `f64` desde los 16 dígitos hexadecimales de sus bits.
fn de_bits(h: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(h, 16).unwrap_or_else(|_| panic!("bits: {h}")))
}

fn bits(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

/// `n sha` de una lista de filas, como `lista()` de `tools/rust/vectoresMalecon.mjs`.
fn lista<const N: usize>(v: &[[f64; N]]) -> String {
    let valor = Valor::Arreglo(v.iter().map(|f| Valor::numeros(f)).collect());
    format!("{} {}", v.len(), sha_seccion(&valor, "v"))
}

fn sector(nombre: &str) -> &'static SectorDatos {
    let d = datos_malecon();
    match nombre {
        "central" => &d.central,
        "north" => &d.norte,
        "south" => &d.sur,
        _ => panic!("sector desconocido: {nombre}"),
    }
}

fn id_sector(nombre: &str) -> IdSector {
    match nombre {
        "central" => IdSector::Central,
        "north" => IdSector::Norte,
        _ => panic!("el muro no es del sector {nombre}"),
    }
}

/// Cada caso de `malecon_geometria.txt` da lo mismo en Rust.
#[test]
fn geometria_igual_que_node() {
    let texto = leer("malecon_geometria.txt");
    let ferris = levantar(sector("north").ferris.as_ref().unwrap());
    let mut n = 0;
    for l in texto.lines().filter(|l| !l.starts_with('#')) {
        let (caso, esperado) = l.split_once(" = ").unwrap();
        let p: Vec<&str> = caso.split(' ').collect();
        let rust = match p[0] {
            "perfil" => {
                let cx = de_bits(p[2]);
                let perfil: &[[f64; 2]] = match p[1].split_once('.') {
                    None => &[],
                    Some((s, "road")) => &sector(s).road_profile,
                    Some((s, _)) => &sector(s).river_edge_profile,
                };
                bits(perfil_cz(perfil, cx))
            }
            "escalonar" => {
                let (s, k) = p[1].split_once('.').unwrap();
                let flat = if k == "palmsFlat" {
                    &sector(s).palms_flat
                } else {
                    &sector(s).mangroves_flat
                };
                let e = escalonar(flat);
                format!("{} {}", e.len(), sha_seccion(&Valor::numeros(&e), "v"))
            }
            "radio" => bits(radio_arbol(
                p[1].parse().unwrap(),
                de_bits(p[2]),
                de_bits(p[3]),
            )),
            "corriente" => bits(velocidad_corriente(de_bits(p[1]))),
            "franjas" => bits(franjas_sur(de_bits(p[1])).rail_center),
            "muro" => bits(muro_cz(id_sector(p[1]), de_bits(p[2])).expect("muro")),
            "postes" => lista(&postes_muro(id_sector(p[1]), de_bits(p[2]), de_bits(p[3]))),
            "losa" => lista(&losa_rueda(&ferris)),
            "disco" => lista(&disco_carrusel(
                sector("north").carrusel.as_ref().unwrap(),
                de_bits(p[1]),
            )),
            "cabina" => {
                let c = pose_cabina(&ferris, p[1].parse().unwrap(), de_bits(p[2]));
                [c.x, c.y, c.z, c.floor_y, c.rider_y, c.angle]
                    .map(bits)
                    .join(" ")
            }
            otro => panic!("caso desconocido: {otro}"),
        };
        assert_eq!(rust, esperado, "{caso}");
        n += 1;
    }
    assert_eq!(n, 2013, "casos comparados");
}

const SEMILLAS: [f64; 5] = [0.0, 7.0, 12345.0, 202699.0, 4294967295.0];

/// Lo que dice Node de un sector en una semilla (`malecon_<sector>_<semilla>.txt`).
struct DeNode {
    secciones: BTreeMap<String, String>,
    n_consultas: usize,
    sha_consultas: String,
    mapa: String,
    consultas: Vec<String>,
}

fn nombre(id: IdSector) -> &'static str {
    id.map_id().trim_start_matches("malecon_")
}

fn de_node(id: IdSector, seed: f64) -> DeNode {
    let texto = leer(&format!("malecon_{}_{seed}.txt", nombre(id)));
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
            "consulta" | "limite" | "respawn" | "reloj" | "puente" => {
                out.consultas.push(l.to_string())
            }
            _ => {}
        }
    }
    out
}

/// Con la huella entera de Node (`--detalle`), la primera hoja distinta de la sección; si no, solo el nombre.
fn primera_diferencia(id: IdSector, seed: f64, seccion: &str, v: &Valor) -> String {
    let ruta = format!(
        "{}/tests/data/trazas/malecon_{}_{seed}.txt",
        env!("CARGO_MANIFEST_DIR"),
        nombre(id)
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

/// Secciones, consultas (línea por línea en 202699) y hash del mapa entero, en las 5 semillas.
fn comparar(id: IdSector) {
    for seed in SEMILLAS {
        let node = de_node(id, seed);
        let mut s = Sector::generar(id, seed);
        let secciones: BTreeMap<String, Valor> = s.secciones().into_iter().collect();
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
        let consultas = s.consultas();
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
            s.huella().1,
            node.mapa,
            "{} {seed}: hash del mapa",
            id.map_id()
        );
    }
}

#[test]
fn central_igual_que_node() {
    comparar(IdSector::Central);
}

#[test]
fn norte_igual_que_node() {
    comparar(IdSector::Norte);
}

#[test]
fn sur_igual_que_node() {
    comparar(IdSector::Sur);
}
