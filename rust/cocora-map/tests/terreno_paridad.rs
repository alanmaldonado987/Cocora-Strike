//! El terreno base del Valle de `cocora_map::terreno` es el mismo de `buildTerrain` (`shared/map/terrain.js`), bit a
//! bit: los hashes de la malla por semilla y las consultas de suelo. Los vectores salen de
//! `node tools/rust/vectoresValle.mjs terreno`; con `--mallas`, la prueba también dice cuál es el primer vértice distinto.

use cocora_map::rio;
use cocora_map::terreno::{Terreno, V};
use sha2::{Digest, Sha256};
use std::fmt::Write;

fn parse(hex: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(hex, 16).unwrap())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::new(), |mut s, b| {
        write!(s, "{b:02x}").unwrap();
        s
    })
}

fn sha_alturas(t: &Terreno) -> String {
    let bytes: Vec<u8> = t.heights.iter().flat_map(|h| h.to_le_bytes()).collect();
    hex(&Sha256::digest(bytes))
}

/// Si existe el volcado de Node, el primer vértice distinto con su perfil de agua.
fn primer_vertice_distinto(seed: &str, t: &Terreno) -> String {
    let ruta = format!(
        "{}/tests/data/mallas/{seed}.f32",
        env!("CARGO_MANIFEST_DIR")
    );
    let Ok(bytes) = std::fs::read(&ruta) else {
        return "(sin volcado: node tools/rust/vectoresValle.mjs terreno --mallas)".into();
    };
    for (i, (b, h)) in bytes.as_chunks::<4>().0.iter().zip(&t.heights).enumerate() {
        let js = f32::from_le_bytes(*b);
        if js.to_bits() != h.to_bits() {
            let (vx, vz) = (i % V, i / V);
            let wx = (vx as f64 - 160.0) * 2.0;
            let wz = (vz as f64 - 160.0) * 2.0;
            return format!(
                "primer vértice distinto: ({vx}, {vz}) = ({wx}, {wz}) m; Node {js:e}, Rust {h:e}; agua {:?}",
                rio::water_profile_at(wx, wz)
            );
        }
    }
    "las alturas coinciden con el volcado".into()
}

#[test]
fn malla_igual_que_node() {
    let datos = include_str!("data/terreno.txt");
    let mut semillas = 0;
    let mut fallos = Vec::new();
    for linea in datos.lines().filter(|l| l.starts_with("malla ")) {
        let c: Vec<&str> = linea.split(' ').collect();
        semillas += 1;
        let t = Terreno::generar(c[1].parse().unwrap());
        assert_eq!(t.heights.len(), V * V);
        assert_eq!(t.surfaces.len(), V * V);
        if sha_alturas(&t) != c[2] {
            fallos.push(format!(
                "semilla {}: alturas distintas; {}",
                c[1],
                primer_vertice_distinto(c[1], &t)
            ));
        }
        if hex(&Sha256::digest(&t.surfaces)) != c[3] {
            fallos.push(format!("semilla {}: superficies distintas", c[1]));
        }
    }
    assert_eq!(semillas, 5, "faltan semillas en terreno.txt");
    assert!(fallos.is_empty(), "{}", fallos.join("\n"));
}

#[test]
fn consultas_iguales_que_node() {
    let datos = include_str!("data/terreno.txt");
    let t = Terreno::generar(202_699.0);
    let mut fallos: Vec<String> = Vec::new();
    let mut casos = 0;
    let mut anotar = |funcion: &str, wx: f64, wz: f64, esperado: &str, obtenido: String| {
        casos += 1;
        if esperado != obtenido && fallos.len() < 20 {
            fallos.push(format!(
                "{funcion}({wx:e}, {wz:e}): esperado {esperado}, obtenido {obtenido}"
            ));
        }
    };
    let b = |x: f64| format!("{:016x}", x.to_bits());
    for linea in datos
        .lines()
        .filter(|l| !l.starts_with('#') && !l.starts_with("malla "))
    {
        let c: Vec<&str> = linea.split(' ').collect();
        let (wx, wz) = (parse(c[1]), parse(c[2]));
        match c[0] {
            "altura" => anotar("altura", wx, wz, c[3], b(t.altura(wx, wz))),
            "normal" => {
                let n = t.normal(wx, wz);
                let esperado = c[3..6].join(" ");
                anotar(
                    "normal",
                    wx,
                    wz,
                    &esperado,
                    format!("{} {} {}", b(n[0]), b(n[1]), b(n[2])),
                );
            }
            "pendiente" => anotar("pendiente", wx, wz, c[3], b(t.pendiente(wx, wz))),
            "superficie" => anotar("superficie", wx, wz, c[3], t.superficie(wx, wz).to_string()),
            otro => panic!("línea desconocida en terreno.txt: {otro}"),
        }
    }
    assert!(casos > 14_000, "faltan vectores: {casos}");
    assert!(fallos.is_empty(), "diferencias:\n{}", fallos.join("\n"));
}

/// `levelRectPlatform` aplicado en secuencia sobre `buildTerrain(202699)`: cada secuencia trae sus llamadas en
/// `nivelar.txt` (`node tools/rust/vectoresValle.mjs nivelar`), así que Rust aplica exactamente lo mismo que Node.
#[test]
fn nivelado_igual_que_node() {
    let datos = include_str!("data/nivelar.txt");
    let base = Terreno::generar(202_699.0);
    let mut actual = base.clone();
    let mut secuencias = Vec::new();
    let mut fallos = Vec::new();
    for linea in datos.lines().filter(|l| !l.starts_with('#')) {
        let c: Vec<&str> = linea.split(' ').collect();
        match c[0] {
            "llamada" => {
                let n: Vec<f64> = c[2..8].iter().map(|h| parse(h)).collect();
                let surf = match c[9] {
                    "-1" => None,
                    s => Some(s.parse().unwrap()),
                };
                actual.nivelar_plataforma(n[0], n[1], n[2], n[3], n[4], n[5], c[8] == "1", surf);
            }
            "secuencia" => {
                secuencias.push(c[1].to_string());
                if sha_alturas(&actual) != c[2] {
                    fallos.push(format!("{}: alturas distintas", c[1]));
                }
                if hex(&Sha256::digest(&actual.surfaces)) != c[3] {
                    fallos.push(format!("{}: superficies distintas", c[1]));
                }
                actual = base.clone();
            }
            otro => panic!("línea desconocida en nivelar.txt: {otro}"),
        }
    }
    assert_eq!(
        secuencias,
        [
            "sola",
            "solapadas",
            "solo_subir",
            "junto_al_agua",
            "borde",
            "acumulada"
        ]
    );
    assert!(fallos.is_empty(), "{}", fallos.join("\n"));
}
