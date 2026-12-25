//! Lo común de las pruebas de rayos de los mapas grandes: cómo se escribe un rayo (`rayosDe` de
//! `tools/rust/vectoresReglas.mjs`) y cómo se compara con lo de Node.

use cocora_map::consultas::{bandera, hx};
use cocora_map::espacial::IndiceColisiones;
use cocora_map::huella::sha_lineas;
use cocora_math::js;
use cocora_rayos::MundoRayos;
use cocora_rules::rayos::{hay_vision, raycast_voxels, Rayo, Rayos};

const BLOQUE: usize = 200;

fn hs(v: &[f64]) -> String {
    v.iter().map(|&x| hx(x)).collect::<Vec<_>>().join(" ")
}

fn contra(r: &Rayo) -> String {
    match (r.colisionador, r.malla) {
        (Some(i), _) => i.to_string(),
        (None, None) => "-".to_string(),
        (None, Some(m)) => match m.tramo {
            None => format!("m{}", m.era),
            Some((_, k)) => format!("m{}.{k}", m.era),
        },
    }
}

/// Un rayo desde `o` hacia `d`: lo que da con y sin normal, y si hay vista hasta `o + d`.
pub fn linea(
    (mundo, idx): (&MundoRayos, &IndiceColisiones),
    o: [f64; 3],
    d: [f64; 3],
    max: f64,
) -> String {
    let vista = mundo.con(idx);
    let r = raycast_voxels(&vista, o, d, max);
    let l = js::hypot(&d);
    let normal = vista.rayo_con_normal(o, [d[0] / l, d[1] / l, d[2] / l], max);
    let normal = normal.map_or("-".to_string(), |g| {
        format!("{} {}", hx(g.t), hs(&g.normal))
    });
    let hasta = [o[0] + d[0], o[1] + d[1], o[2] + d[2]];
    let ve = hay_vision(&vista, o, hasta, 0.12);
    format!(
        "{} {} {max} = {} {} {} {} {normal} {}",
        hs(&o),
        hs(&d),
        bandera(r.hit),
        hx(r.dist),
        contra(&r),
        hs(&r.punto),
        bandera(ve)
    )
}

/// Compara con `tests/data/<nombre>`, y con su traza dice cuál es el primer rayo distinto.
pub fn comparar(nombre: &str, todas: &[String]) {
    let ruta = format!("tests/data/{nombre}");
    let esperado = std::fs::read_to_string(&ruta).expect(&ruta);
    let distinto = todas
        .chunks(BLOQUE)
        .zip(esperado.lines())
        .position(|(b, l)| l.split(' ').nth(1) != Some(sha_lineas(b).as_str()));
    assert_eq!(esperado.lines().count(), todas.len().div_ceil(BLOQUE));
    let Some(bloque) = distinto else {
        return;
    };
    let traza = format!("tests/data/trazas/{nombre}");
    let node = std::fs::read_to_string(&traza).unwrap_or_default();
    let primera = node.lines().zip(todas).position(|(n, r)| n != r);
    match primera {
        Some(i) => panic!(
            "{nombre}, rayo {i}:\n  Node {}\n  Rust {}",
            node.lines().nth(i).unwrap(),
            todas[i]
        ),
        None => panic!("{nombre}: difiere el bloque {bloque} (corre con --traza)"),
    }
}
