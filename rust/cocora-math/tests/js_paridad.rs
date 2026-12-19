//! Las funciones de `cocora_math::js` dan lo mismo que JavaScript, bit a bit: `sin`, `cos`, `pow` y `atan2` frente a
//! `shared/detMath.js` (`dsin`, `dcos`, `dpow`, `datan2`, el puerto de `libm` que usa `shared/` en lugar de `Math.*`,
//! docs/MIGRACION_RUST.md, «Fase 1a»); las demás frente a `Math.*` de V8 (Node). Ninguna diferencia se admite.
//! Los vectores salen de `node tools/rust/vectoresMath.mjs`.

use cocora_math::js;
use std::collections::BTreeMap;

fn parse(hex: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(hex, 16).unwrap())
}

/// Llama a la función de `js` por su nombre en los vectores.
fn call(name: &str, a: &[f64]) -> f64 {
    match name {
        "sin" => js::sin(a[0]),
        "cos" => js::cos(a[0]),
        "tan" => js::tan(a[0]),
        "atan" => js::atan(a[0]),
        "asin" => js::asin(a[0]),
        "acos" => js::acos(a[0]),
        "exp" => js::exp(a[0]),
        "sqrt" => js::sqrt(a[0]),
        "atan2" => js::atan2(a[0], a[1]),
        "pow" => js::pow(a[0], a[1]),
        "round" => js::round(a[0]),
        "floor" => js::floor(a[0]),
        "ceil" => js::ceil(a[0]),
        "sign" => js::sign(a[0]),
        "abs" => js::abs(a[0]),
        "max" => js::max(a[0], a[1]),
        "min" => js::min(a[0], a[1]),
        "hypot" => js::hypot(a),
        "imul" => f64::from(js::imul(a[0], a[1])),
        "to_int32" => f64::from(js::to_int32(a[0])),
        "to_uint32" => f64::from(js::to_uint32(a[0])),
        "to_fixed" => js::to_fixed(a[0], a[1] as u32),
        other => panic!("función desconocida en los vectores: {other}"),
    }
}

#[test]
fn cada_funcion_igual_que_js() {
    let data = include_str!("data/math.txt");
    // Cuenta todas las diferencias por función antes de fallar (no se detiene en la primera)
    let mut casos: BTreeMap<&str, usize> = BTreeMap::new();
    let mut fallos: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    // La primera línea (con #) dice con qué Node, V8 y sistema se generaron los vectores
    for line in data
        .lines()
        .filter(|l| !l.trim().is_empty() && !l.starts_with('#'))
    {
        let mut parts: Vec<&str> = line.split_whitespace().collect();
        let name = parts.remove(0);
        let expected = parse(parts.pop().unwrap());
        let args: Vec<f64> = parts.iter().map(|h| parse(h)).collect();
        let got = call(name, &args);
        *casos.entry(name).or_default() += 1;
        // JS no distingue un NaN de otro (sin DataView no se ve su carga): cualquier NaN vale por cualquier otro
        let igual = got.to_bits() == expected.to_bits() || (got.is_nan() && expected.is_nan());
        if !igual {
            fallos.entry(name).or_default().push(format!(
                "{name}{args:?}: rust {got:e} frente a js {expected:e}"
            ));
        }
    }
    assert!(
        casos.len() >= 22,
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
        panic!("diferencias con JS:{informe}");
    }
}
