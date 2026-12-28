//! La huella canónica de Rust (`cocora_map::huella`) escribe lo mismo que `tools/rust/huellaValle.mjs`, y los datos
//! horneados a binario (`cocora_map::datos`) son los mismos objetos de `shared/map/*.data.js`.

use cocora_map::datos;
use cocora_map::huella::{huella, sha_lineas, Valor};
use std::collections::BTreeMap;

fn datos_txt(nombre: &str) -> String {
    let ruta = format!("{}/tests/data/{nombre}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(&ruta).unwrap_or_else(|e| panic!("{ruta}: {e}"))
}

/// Líneas de cada muestra (`muestra <nombre>` abre una nueva).
fn muestras_de_node() -> BTreeMap<String, Vec<String>> {
    let mut out: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut actual = String::new();
    for l in datos_txt("huella_muestras.txt")
        .lines()
        .filter(|l| !l.starts_with('#'))
    {
        if let Some(n) = l.strip_prefix("muestra ") {
            actual = n.to_string();
            out.insert(actual.clone(), Vec::new());
        } else {
            out.get_mut(&actual)
                .expect("línea antes de «muestra»")
                .push(l.to_string());
        }
    }
    out
}

fn obj(pares: Vec<(&str, Valor)>) -> Valor {
    Valor::Objeto(pares.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}
fn num(x: f64) -> Valor {
    Valor::Num(x)
}
fn texto(s: &str) -> Valor {
    Valor::Texto(s.to_string())
}

fn caja(
    min_x: f64,
    max_x: f64,
    max_y: f64,
    min_z: f64,
    max_z: f64,
    walk: bool,
    tag: &str,
) -> Valor {
    obj(vec![
        ("type", texto("box")),
        ("minX", num(min_x)),
        ("maxX", num(max_x)),
        ("minY", num(0.0)),
        ("maxY", num(max_y)),
        ("minZ", num(min_z)),
        ("maxZ", num(max_z)),
        ("walkableTop", Valor::Bool(walk)),
        ("tag", texto(tag)),
        ("enabled", Valor::Bool(true)),
        (
            "meta",
            obj(vec![("era", num(3.0)), ("key", texto("tienda"))]),
        ),
    ])
}

#[test]
fn huella_igual_que_node() {
    let node = muestras_de_node();
    let variado = obj(vec![
        ("zeta", num(1.0)),
        (
            "alfa",
            Valor::Arreglo(vec![
                num(-0.0),
                Valor::Nulo,
                obj(vec![]),
                Valor::Arreglo(vec![]),
                texto("comillas \" y tildes: ñandú"),
                Valor::Bool(true),
                Valor::Bool(false),
            ]),
        ),
        ("Mayus", num(0.1)),
        ("_bajo", num(f64::INFINITY)),
        (
            "mapa",
            obj(vec![
                ("10", texto("diez")),
                ("2", texto("dos")),
                ("-1", Valor::Nulo),
            ]),
        ),
        ("vacio", obj(vec![])),
        ("tipado", Valor::tipado_f32(&[1.5, -0.0, 3.25])),
        ("bytes", Valor::tipado_u8(&[0, 7, 255])),
    ]);
    let cajas = Valor::Arreglo(vec![
        caja(-1.25, 2.0, 3.5, -400.125, 1e-7, true, "era_structure"),
        caja(0.0, 1.0, 1.0, 0.0, 1.0, false, "wall"),
    ]);
    let cilindro = obj(vec![
        ("type", texto("cylinder")),
        ("x", num(3.0)),
        ("z", num(-4.0)),
        ("r", num(0.55)),
        ("minY", num(12.4)),
        ("maxY", num(16.6)),
        ("walkableTop", Valor::Bool(false)),
        ("tag", texto("ruin_pillar")),
        ("enabled", Valor::Bool(true)),
        ("meta", Valor::Nulo),
    ]);
    for (nombre, v) in [
        ("variado", variado),
        ("caja", cajas),
        ("cilindro", cilindro),
    ] {
        let rust = huella(&v, nombre);
        let esperado = &node[nombre];
        for (i, (a, b)) in rust.iter().zip(esperado).enumerate() {
            assert_eq!(a, b, "muestra {nombre}, línea {i}");
        }
        assert_eq!(
            rust.len(),
            esperado.len(),
            "muestra {nombre}: número de líneas"
        );
    }
}

#[test]
fn datos_iguales_que_node() {
    let d = datos::estructuras();
    let mut vistas = 0;
    for l in datos_txt("datos_estructuras.txt")
        .lines()
        .filter(|l| !l.starts_with('#'))
    {
        let p: Vec<&str> = l.split(' ').collect();
        assert_eq!(p[0], "seccion");
        let v = d
            .crudo(p[1])
            .unwrap_or_else(|| panic!("falta la sección {}", p[1]));
        assert_eq!(
            sha_lineas(&huella(v, p[1])),
            p[2],
            "sección {} de los datos",
            p[1]
        );
        vistas += 1;
    }
    assert_eq!(vistas, 4);
}
