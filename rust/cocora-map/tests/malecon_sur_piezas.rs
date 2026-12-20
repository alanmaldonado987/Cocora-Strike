//! Las piezas de colisión de la Zona Sur (`cocora_map::malecon::sur`) dan lo mismo que `shared/map/maleconSouthLayout.js`
//! y `maleconMovingColliders.js`: cada lista entera, por el SHA de su huella. Vectores de
//! `node tools/rust/vectoresMalecon.mjs` (`malecon_sur_piezas.txt`, escrito con `tools/rust/piezasSur.mjs`).

use cocora_map::espacial::IndiceColisiones;
use cocora_map::huella::{huella, sha_lineas, AHuella, Valor};
use cocora_map::malecon::datos::datos_malecon;
use cocora_map::malecon::moviles::Moviles;
use cocora_map::malecon::sur::ciudad::{
    bloqueo_ciudad, colisiones_ciudad, colisiones_plaza, montanas, puestos_contenedores,
    ruta_montana,
};
use cocora_map::malecon::sur::industria::{
    bodegas, cargas_bodega, colisiones_industria, estantes_bodega, paredes_bodega,
};
use cocora_map::malecon::sur::parque::{angulo_barco, pose_carro_choque, pose_silla};
use cocora_map::malecon::sur::paseo::{
    bordillo, cerca_oeste, farolas_oeste, muebles_paseo, patas_aleta, patas_portico, plaza_aleta,
    tramos_paseo,
};
use cocora_map::malecon::sur::trazado::MarcoCalle72;
use cocora_map::malecon::sur::zonas::arbol_oculto_sur;
use std::collections::BTreeMap;

fn leer(nombre: &str) -> String {
    std::fs::read_to_string(format!(
        "{}/tests/data/{nombre}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap_or_else(|_| {
        panic!("falta tests/data/{nombre}: corre node tools/rust/vectoresMalecon.mjs")
    })
}

fn perfil() -> &'static [[f64; 2]] {
    &datos_malecon().sur.road_profile
}

fn tramos<const N: usize>(v: Vec<[f64; N]>) -> Valor {
    Valor::Arreglo(v.iter().map(|t| Valor::numeros(t)).collect())
}

/// Las listas de `tools/rust/piezasSur.mjs`, por nombre.
fn listas() -> BTreeMap<String, Valor> {
    let p = perfil();
    let plaza = plaza_aleta(p);
    let mp = muebles_paseo(p);
    let ind = colisiones_industria(p);
    let plaza_cols = colisiones_plaza(p);
    let city = colisiones_ciudad(p);
    let [med, small] = montanas();
    let mut m = BTreeMap::from([
        ("spans", tramos(tramos_paseo(-280.0, 581.0))),
        ("spans.-100.300", tramos(tramos_paseo(-100.0, 300.0))),
        ("curb", bordillo(p).valor()),
        ("fence", cerca_oeste(p).valor()),
        ("lamps", farolas_oeste(p).valor()),
        ("portal", patas_portico(p).valor()),
        ("aletaLegs", patas_aleta(p).valor()),
        ("plaza.trees", plaza.trees.valor()),
        ("plaza.benches", plaza.benches.valor()),
        ("furniture.benches", mp.benches.valor()),
        ("furniture.trees", mp.trees.valor()),
        ("furniture.lotTrees", mp.lot_trees.valor()),
        ("furniture.lamps", mp.lamps.valor()),
        ("furniture.banners", mp.banners.valor()),
        ("industrial.posts", ind.posts.valor()),
        ("industrial.boxes", ind.boxes.valor()),
        ("industrial.cylinders", ind.cylinders.valor()),
        ("plazaCols.posts", plaza_cols.posts.valor()),
        ("plazaCols.boxes", plaza_cols.boxes.valor()),
        ("coaster.med.48", tramos(ruta_montana(&med, 48))),
        ("coaster.med.96", tramos(ruta_montana(&med, 96))),
        ("coaster.small.48", tramos(ruta_montana(&small, 48))),
        ("coaster.small.96", tramos(ruta_montana(&small, 96))),
        ("city.posts", city.posts.valor()),
        ("city.cylinders", city.cylinders.valor()),
        ("containerSlots", puestos_contenedores().valor()),
    ])
    .into_iter()
    .map(|(k, v)| (k.to_string(), v))
    .collect::<BTreeMap<String, Valor>>();
    for (id, w) in bodegas() {
        m.insert(format!("walls.{id}"), paredes_bodega(w).valor());
        m.insert(format!("racks.{id}"), estantes_bodega(w).valor());
        m.insert(format!("crates.{id}"), cargas_bodega(w).valor());
    }
    m
}

/// Con las hojas de Node (`--detalle`), la primera distinta de la lista; si no, solo el nombre.
fn primera_diferencia(nombre: &str, v: &Valor) -> String {
    let ruta = format!(
        "{}/tests/data/trazas/malecon_sur_piezas.txt",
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

/// Todas las listas de piezas iguales a las de Node, y ninguna de más ni de menos.
#[test]
fn piezas_sur_iguales_que_node() {
    let texto = leer("malecon_sur_piezas.txt");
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

fn de_bits(h: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(h, 16).unwrap_or_else(|_| panic!("bits: {h}")))
}

/// `isSouthTreeHidden` y `southCityBlocked` iguales a los de Node, caso por caso.
#[test]
fn arboles_ocultos_y_ciudad_iguales_que_node() {
    let texto = leer("malecon_sur_piezas.txt");
    let marco = MarcoCalle72::new(perfil());
    let (mut arboles, mut bloqueos) = (0, 0);
    for (i, l) in texto.lines().enumerate() {
        let p: Vec<&str> = l.split(' ').collect();
        let rust = match p[0] {
            "arbol" => {
                arboles += 1;
                let mangle = p[1] == "mangrove";
                arbol_oculto_sur(perfil(), &marco, mangle, de_bits(p[2]), de_bits(p[3]))
            }
            "ciudad" => {
                bloqueos += 1;
                bloqueo_ciudad(de_bits(p[1]), de_bits(p[2]), de_bits(p[3]))
            }
            _ => continue,
        };
        let node = p[p.len() - 1] == "1";
        assert_eq!(rust, node, "línea {} de malecon_sur_piezas.txt: {l}", i + 1);
    }
    assert_eq!(
        (arboles, bloqueos),
        (1500, 600),
        "casos de árboles y del lado ciudad"
    );
}

fn n(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

/// Poses del parque y piezas móviles del parque y del tablero del levadizo iguales a las de Node tras cada `update`.
#[test]
fn moviles_sur_iguales_que_node() {
    let texto = leer("malecon_sur_piezas.txt");
    let p = perfil();
    let mut idx = IndiceColisiones::nuevo(10.0, 2.0);
    let mut m = Moviles::default();
    m.agregar_parque(&mut idx, p);
    m.agregar_hojas_levadizo(&mut idx, p);
    let mut cuenta = BTreeMap::new();
    for (i, l) in texto.lines().enumerate() {
        let q: Vec<&str> = l.split(' ').collect();
        let rust = match q[0] {
            "choque" => {
                let c = pose_carro_choque(p, q[1].parse().unwrap(), de_bits(q[2]));
                format!(
                    "choque {} {} = {} {} {} {}",
                    q[1],
                    q[2],
                    n(c.x),
                    n(c.y),
                    n(c.z),
                    n(c.rot_y)
                )
            }
            "silla" => {
                let c = pose_silla(p, q[1].parse().unwrap(), de_bits(q[2]));
                format!("silla {} {} = {} {} {}", q[1], q[2], n(c.x), n(c.y), n(c.z))
            }
            "barco" => format!("barco {} = {}", q[1], n(angulo_barco(de_bits(q[1])))),
            "moviles" => {
                m.update(&mut idx, de_bits(q[1]), de_bits(q[2]));
                let v = m.valor(&idx);
                format!(
                    "moviles {} {} = {}",
                    q[1],
                    q[2],
                    sha_lineas(&huella(&v, "movingColliders"))
                )
            }
            _ => continue,
        };
        assert_eq!(rust, l, "línea {} de malecon_sur_piezas.txt", i + 1);
        *cuenta.entry(q[0]).or_insert(0) += 1;
    }
    assert_eq!(
        cuenta.into_iter().collect::<Vec<_>>(),
        [
            ("barco", 40),
            ("choque", 240),
            ("moviles", 23),
            ("silla", 560)
        ]
    );
}
