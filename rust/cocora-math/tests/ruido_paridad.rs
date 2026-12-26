//! El ruido, la rejilla y la distancia a un segmento de `cocora-math` dan lo mismo que `shared/math.js`, bit a bit.
//! Los vectores salen de `node tools/rust/vectoresRuido.mjs`.

use cocora_math::{geom, grid, noise};
use std::collections::BTreeMap;

fn parse(hex: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(hex, 16).unwrap())
}

fn call(name: &str, a: &[f64]) -> f64 {
    match name {
        "hash2d" => noise::hash2d(a[0], a[1], a[2]),
        "value_noise_2d" => noise::value_noise_2d(a[0], a[1], a[2]),
        "fbm_2d" => noise::fbm_2d(a[0], a[1], a[2], a[3] as u32),
        "smoothstep" => noise::smoothstep(a[0]),
        "grid_to_world" => grid::grid_to_world(a[0]),
        "world_to_grid" => grid::world_to_grid(a[0]),
        "dist_to_segment" => geom::dist_to_segment(a[0], a[1], a[2], a[3], a[4], a[5]),
        other => panic!("función desconocida en los vectores: {other}"),
    }
}

#[test]
fn ruido_igual_que_node() {
    let data = include_str!("data/ruido.txt");
    let mut casos: BTreeMap<&str, usize> = BTreeMap::new();
    let mut fallos: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    for line in data.lines().filter(|l| !l.trim().is_empty()) {
        let mut parts: Vec<&str> = line.split_whitespace().collect();
        let name = parts.remove(0);
        let expected = parse(parts.pop().unwrap());
        let args: Vec<f64> = parts.iter().map(|h| parse(h)).collect();
        let got = call(name, &args);
        *casos.entry(name).or_default() += 1;
        if got.to_bits() != expected.to_bits() {
            fallos.entry(name).or_default().push(format!(
                "{name}{args:?}: rust {got:e} frente a node {expected:e}"
            ));
        }
    }
    assert_eq!(
        casos.len(),
        7,
        "faltan funciones en los vectores: {casos:?}"
    );
    if !fallos.is_empty() {
        let mut informe = String::new();
        for (name, lista) in &fallos {
            informe += &format!("\n{name}: {} de {} distintos", lista.len(), casos[name]);
            for ejemplo in lista.iter().take(3) {
                informe += &format!("\n    {ejemplo}");
            }
        }
        panic!("diferencias con Node:{informe}");
    }
}
