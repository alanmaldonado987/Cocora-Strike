//! Las piezas del mapa unido del Gran Malecón (`cocora_map::malecon::unido`) son iguales a las de
//! `shared/map/maleconUnified.js` y `shared/map/skatepark.js`. Vectores de `node tools/rust/vectoresMalecon.mjs` (con
//! `--detalle`, la prueba dice la primera hoja distinta).

use cocora_map::consultas::{bandera, hx};
use cocora_map::huella::{huella, sha_hex, sha_lineas, AHuella, Valor};
use cocora_map::malecon::unido::bodegas::{botin_bodegas_norte, colisiones_bodegas_norte};
use cocora_map::malecon::unido::borde::{borde_urbano, choques};
use cocora_map::malecon::unido::datos::constantes_unido;
use cocora_map::malecon::unido::skatepark::{altura_skatepark, celdas_elevadas};
use cocora_map::malecon::unido::tramos::{
    cx_global, cx_local, desplazamiento, edificio_del_norte, indice_tramo, limites, matriz,
    ventana_global,
};
use cocora_map::malecon::unido::zona::{centro_tormenta, inicio_tormenta, limitar_posicion};
use std::collections::BTreeMap;

/// La rejilla de alturas del skatepark sale de su base64 igual que en Node.
#[test]
fn alturas_skatepark_iguales_que_node() {
    let s = &constantes_unido().skate;
    assert_eq!((s.nx, s.nz), (97, 65));
    assert_eq!(s.alturas.len(), 97 * 65);
    // Lo mismo que cuenta Node: celdas sin piso, celdas elevadas (> 30 cm) y la suma de las demás
    let sin_piso = s.alturas.iter().filter(|&&v| v == -32768).count();
    let elevadas = s.alturas.iter().filter(|&&v| v != -32768 && v > 30).count();
    let suma: i64 = s
        .alturas
        .iter()
        .filter(|&&v| v != -32768)
        .map(|&v| v as i64)
        .sum();
    assert_eq!((sin_piso, elevadas, suma), (148, 331, -15026));
    // y los mismos bytes que decodifica Node
    let bytes: Vec<u8> = s.alturas.iter().flat_map(|v| v.to_le_bytes()).collect();
    let linea = leer("malecon_unido_geometria.txt")
        .lines()
        .find_map(|l| l.strip_prefix("skate.alturas ").map(str::to_string))
        .expect("falta la línea skate.alturas");
    assert_eq!(sha_hex(&bytes), linea);
}

fn leer(nombre: &str) -> String {
    std::fs::read_to_string(format!(
        "{}/tests/data/{nombre}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap_or_else(|_| {
        panic!("falta tests/data/{nombre}: corre node tools/rust/vectoresMalecon.mjs")
    })
}

fn de_bits(h: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(h, 16).unwrap_or_else(|_| panic!("bits: {h}")))
}

/// Un resultado, con NaN como el de la constante (como `sal` de geometriaUnido.mjs: el signo de un NaN no se ve desde
/// JS y V8 lo cambia según el nivel del compilador).
fn sal(x: f64) -> String {
    hx(if x.is_nan() { f64::NAN } else { x })
}

fn nums(xs: &[f64]) -> String {
    xs.iter().map(|&x| sal(x)).collect::<Vec<_>>().join(" ")
}

/// Tramos, límites, el modelo del Norte, la zona de tormenta y el límite del mapa iguales a los de Node, caso por caso.
#[test]
fn tramos_y_zona_iguales_que_node() {
    let texto = leer("malecon_unido_geometria.txt");
    let tramos = &constantes_unido().tramos;
    let mut cuenta = BTreeMap::new();
    for (i, l) in texto.lines().enumerate() {
        let q: Vec<&str> = l.split(' ').collect();
        let rust = match q[0] {
            "tramo" => {
                let t = &tramos[q[1].parse::<usize>().unwrap()];
                let v = match q[2] {
                    "desplazamiento" => {
                        let (x, z) = desplazamiento(t);
                        nums(&[x, z])
                    }
                    "ventana" => nums(&ventana_global(t)),
                    "matriz" => nums(&matriz(t)),
                    otro => panic!("tramo {otro}"),
                };
                format!("tramo {} {} = {v}", q[1], q[2])
            }
            "global" | "local" => {
                let t = &tramos[q[1].parse::<usize>().unwrap()];
                let cx = de_bits(q[2]);
                let r = if q[0] == "global" {
                    cx_global(t, cx)
                } else {
                    cx_local(t, cx)
                };
                format!("{} {} {} = {}", q[0], q[1], q[2], sal(r))
            }
            "indice" => format!("indice {} = {}", q[1], indice_tramo(de_bits(q[1]))),
            "limites" => {
                let b = limites();
                format!("limites = {}", nums(&[b.cx0, b.cx1, b.cz_city]))
            }
            "modelo" => {
                // (el nombre es lo que sigue a «= 0|1 », y puede estar vacío)
                let nombre = l.splitn(5, ' ').nth(4).unwrap_or("");
                let m = edificio_del_norte(q[1], nombre);
                format!("modelo {} = {} {nombre}", q[1], bandera(m))
            }
            "tormenta" => {
                let s = inicio_tormenta();
                format!("tormenta inicio = {}", nums(&[s.x, s.z, s.radius]))
            }
            "centro" => {
                let (x, z) = centro_tormenta(de_bits(q[1]), de_bits(q[2]), de_bits(q[3]));
                format!("centro {} {} {} = {}", q[1], q[2], q[3], nums(&[x, z]))
            }
            "limite" => {
                let (x, z) = limitar_posicion(de_bits(q[1]), de_bits(q[2]), de_bits(q[3]));
                format!("limite {} {} {} = {}", q[1], q[2], q[3], nums(&[x, z]))
            }
            _ => continue,
        };
        assert_eq!(rust, l, "línea {} de malecon_unido_geometria.txt", i + 1);
        *cuenta.entry(q[0]).or_insert(0) += 1;
    }
    assert_eq!(
        cuenta.into_iter().collect::<Vec<_>>(),
        [
            ("centro", 500),
            ("global", 600),
            ("indice", 600),
            ("limite", 500),
            ("limites", 1),
            ("local", 600),
            ("modelo", 132),
            ("tormenta", 1),
            ("tramo", 9)
        ]
    );
}

/// Las listas de `tools/rust/geometriaUnido.mjs`, por nombre.
fn listas() -> BTreeMap<String, Valor> {
    let c = constantes_unido();
    let norte = borde_urbano(&c.norte);
    let central = borde_urbano(&c.central);
    let ind = colisiones_bodegas_norte();
    BTreeMap::from([
        ("borde.north.trees", norte.trees.valor()),
        ("borde.north.fence", norte.fence.valor()),
        ("borde.central.trees", central.trees.valor()),
        ("borde.central.fence", central.fence.valor()),
        ("choques", choques().valor()),
        ("skate.celdas", celdas_elevadas().valor()),
        ("bodegasNorte.posts", ind.posts.valor()),
        ("bodegasNorte.boxes", ind.boxes.valor()),
        ("bodegasNorte.cylinders", ind.cylinders.valor()),
        (
            "bodegasNorte.botin",
            Valor::Arreglo(
                botin_bodegas_norte()
                    .iter()
                    .map(|&[x, z]| Valor::objeto([("x", Valor::Num(x)), ("z", Valor::Num(z))]))
                    .collect(),
            ),
        ),
    ])
    .into_iter()
    .map(|(k, v)| (k.to_string(), v))
    .collect()
}

/// Con las hojas de Node (`--detalle`), la primera distinta de la lista; si no, solo el nombre.
fn primera_diferencia(nombre: &str, v: &Valor) -> String {
    let ruta = format!(
        "{}/tests/data/trazas/malecon_unido_geometria.txt",
        env!("CARGO_MANIFEST_DIR")
    );
    let Ok(texto) = std::fs::read_to_string(ruta) else {
        return format!(
            "lista {nombre} distinta (corre vectoresMalecon.mjs --detalle para ver dónde)"
        );
    };
    let es_de = |l: &&str| {
        l.strip_prefix(nombre)
            .is_some_and(|r| r.starts_with([' ', '[']))
    };
    let node: Vec<&str> = texto.lines().filter(es_de).collect();
    let rust = huella(v, nombre);
    for (i, (a, b)) in rust.iter().zip(&node).enumerate() {
        if a != b {
            return format!("lista {nombre}, hoja {i}:\n  rust {a}\n  node {b}");
        }
    }
    format!(
        "lista {nombre}: {} hojas en Rust y {} en Node",
        rust.len(),
        node.len()
    )
}

/// Bosques y mallas de las urbanizaciones, choques de los extremos y demás listas iguales a las de Node, y ninguna de
/// más ni de menos.
#[test]
fn listas_iguales_que_node() {
    let texto = leer("malecon_unido_geometria.txt");
    let mut rust = listas();
    for l in texto.lines().filter(|l| l.starts_with("lista ")) {
        let p: Vec<&str> = l.split(' ').collect();
        let (nombre, largo, sha) = (p[1], p[2], p[3]);
        let v = rust
            .remove(nombre)
            .unwrap_or_else(|| panic!("lista {nombre} de Node sin puerto en Rust"));
        let Valor::Arreglo(items) = &v else {
            panic!("lista {nombre}: no es un arreglo")
        };
        assert_eq!(items.len().to_string(), largo, "largo de la lista {nombre}");
        if sha_lineas(&huella(&v, nombre)) != sha {
            panic!("{}", primera_diferencia(nombre, &v));
        }
    }
    assert!(
        rust.is_empty(),
        "listas de Rust sin vector de Node: {:?}",
        rust.keys()
    );
}

/// `skateparkHeightAt` igual que en Node en cada punto (también con NaN, ±Infinity y fuera de la rejilla).
#[test]
fn skatepark_igual_que_node() {
    let texto = leer("malecon_unido_geometria.txt");
    let mut n = 0;
    for (i, l) in texto.lines().enumerate() {
        let q: Vec<&str> = l.split(' ').collect();
        if q[0] != "skate" {
            continue;
        }
        let h = altura_skatepark(de_bits(q[1]), de_bits(q[2]));
        let v = h.map_or("null".to_string(), sal);
        assert_eq!(
            format!("skate {} {} = {v}", q[1], q[2]),
            l,
            "línea {} de malecon_unido_geometria.txt",
            i + 1
        );
        n += 1;
    }
    assert_eq!(n, 3000, "puntos del skatepark");
}
