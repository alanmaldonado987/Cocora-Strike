//! El campo de pruebas (`cocora_map::plano`) es igual al de `shared/map/flatMap.js`: cada sección del mapa, sus consultas
//! y las de sus pisos. Vectores de `node tools/rust/vectoresPlano.mjs`; con `--detalle`, dice la primera hoja distinta.

use cocora_map::consultas::hx;
use cocora_map::huella::{huella, sha_seccion};
use cocora_map::mapa::Mapa;
use cocora_map::plano::{
    buscar_piso, piso_en, pisos, plaza_de_vehiculo, APARICION, POLIGONO, SEMILLA_PLANO,
};
use std::collections::BTreeMap;

fn de_node(archivo: &str) -> Option<String> {
    let dir = env!("CARGO_MANIFEST_DIR");
    std::fs::read_to_string(format!("{dir}/tests/data/{archivo}")).ok()
}

fn lineas(prefijo: &str) -> Vec<String> {
    let texto = de_node("plano.txt").expect("faltan los vectores del campo de pruebas");
    let de = texto.lines().filter_map(|l| l.strip_prefix(prefijo));
    de.map(str::to_string).collect()
}

fn numero(h: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(h, 16).unwrap())
}

#[test]
fn secciones_iguales_que_node() {
    let secciones = Mapa::generar(SEMILLA_PLANO).secciones();
    if let Some(detalle) = de_node("trazas/plano.txt") {
        let rust: BTreeMap<&String, Vec<String>> =
            secciones.iter().map(|(k, v)| (k, huella(v, k))).collect();
        let mut node: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
        for l in detalle.lines() {
            let ruta = &l[..l.find([' ', '[']).unwrap()];
            // `props.<lista>` es una sección; en las demás, el punto separa una clave
            let clave = match ruta.strip_prefix("props.") {
                Some(_) => ruta,
                None => ruta.split('.').next().unwrap(),
            };
            node.entry(clave).or_default().push(l);
        }
        for (clave, hojas) in &rust {
            let suyas = &node[clave.as_str()];
            let distinta = hojas.iter().zip(suyas).find(|(a, b)| a != *b);
            assert_eq!(distinta, None, "primera hoja distinta de {clave}");
            assert_eq!(hojas.len(), suyas.len(), "hojas de {clave}");
        }
    }
    let rust: BTreeMap<String, String> = secciones
        .iter()
        .map(|(k, v)| (k.clone(), sha_seccion(v, k)))
        .collect();
    let node: BTreeMap<String, String> = lineas("seccion ")
        .iter()
        .map(|l| l.split_once(' ').unwrap())
        .map(|(k, sha)| (k.to_string(), sha.to_string()))
        .collect();
    assert_eq!(rust, node);
}

#[test]
fn consultas_y_hash_iguales_que_node() {
    let mut m = Mapa::generar(SEMILLA_PLANO);
    let (consultas, bloques) = (lineas("consulta "), lineas("bloque "));
    let node = consultas.iter().map(|l| format!("consulta {l}"));
    let node = node.chain(bloques.iter().map(|l| format!("bloque {l}")));
    for (i, (rust, node)) in m.consultas().into_iter().zip(node).enumerate() {
        assert_eq!(rust, node, "consulta {i}");
    }
    assert_eq!(consultas.len() + bloques.len(), 3500);
    assert_eq!(vec![m.huella().1], lineas("mapa "));
}

#[test]
fn pisos_iguales_que_node() {
    let rust: Vec<String> = pisos()
        .iter()
        .map(|p| {
            let l = p.llegada;
            let nums = [p.x, p.z, p.radio, l.x, l.z, l.yaw].map(hx).join(" ");
            let (clave, numero, letrero) = (p.clave, p.numero, p.letrero());
            format!("{clave} {numero} {nums} {letrero}|{}", p.nombre)
        })
        .collect();
    assert_eq!(rust, lineas("piso "));
    for l in lineas("busca ") {
        let (palabra, clave) = l.split_once(' ').unwrap();
        let rust = buscar_piso(palabra).map_or("-", |p| p.clave);
        assert_eq!(rust, clave, "tp {palabra}");
    }
    let zonas = lineas("zona ");
    assert_eq!(zonas.len(), 400);
    for l in zonas {
        let p: Vec<&str> = l.split(' ').collect();
        let rust = piso_en(numero(p[0]), numero(p[1])).unwrap_or("-");
        assert_eq!(rust, p[2], "piso en {l}");
    }
    for (i, l) in lineas("plaza ").iter().enumerate() {
        let s = plaza_de_vehiculo(i);
        assert_eq!(*l, format!("{i} {}", [s.x, s.z, s.yaw].map(hx).join(" ")));
    }
    let puntos = [APARICION, POLIGONO].map(|s| [s.x, s.z, s.yaw].map(hx).join(" "));
    assert_eq!(puntos.to_vec(), lineas("punto "));
}
