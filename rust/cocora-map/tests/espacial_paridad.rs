//! Los índices espaciales (`cocora_map::espacial`) y los ayudantes de geometría de las estructuras
//! (`cocora_map::ayudantes`) dan lo mismo que `shared/spatial.js`, `orientedBox.js`, `footprint.js`,
//! `physics/collisionProxy.js` y `bridges.js`: cada respuesta (ids en orden) y la huella final. Vectores de
//! `node tools/rust/vectoresValle.mjs espacial`.

use cocora_map::ayudantes;
use cocora_map::espacial::{IndiceColisiones, Meta, RejillaExclusion};
use cocora_map::huella::{sha_seccion, AHuella};
use cocora_map::terreno::Terreno;

fn h(s: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(s, 16).unwrap())
}
fn hx(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

fn vectores() -> String {
    let ruta = format!("{}/tests/data/espacial.txt", env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(&ruta).unwrap_or_else(|e| panic!("{ruta}: {e}"))
}

fn tag(s: &str) -> &'static str {
    match s {
        "wall" => "wall",
        "era_structure" => "era_structure",
        "house_chunk" => "house_chunk",
        "cave_wall" => "cave_wall",
        o => panic!("tag {o}"),
    }
}

fn opcional(s: &str) -> Option<f64> {
    (s != "-").then(|| s.parse().unwrap())
}

/// Meta escrita como en los vectores (`-`, `era n key bridge section`, `casa h c`, `puerta id`, `ventana id`).
fn meta(idx: &mut IndiceColisiones, p: &[&str]) -> Option<usize> {
    let m = match p[0] {
        "-" => return None,
        "era" => Meta::Era {
            era: p[1].parse().unwrap(),
            key: p[2].to_string(),
            tramo: opcional(p[3]).zip(opcional(p[4])),
        },
        "casa" => Meta::Casa {
            house: p[1].parse().unwrap(),
            cell: p[2].parse().unwrap(),
        },
        "puerta" => Meta::Puerta {
            door_id: p[1].to_string(),
        },
        "ventana" => Meta::Ventana {
            window_id: p[1].to_string(),
        },
        o => panic!("meta {o}"),
    };
    Some(idx.nuevo_meta(m))
}

fn ids(v: &[usize]) -> String {
    v.iter().map(usize::to_string).collect::<Vec<_>>().join(" ")
}

#[test]
fn indices_iguales_que_node() {
    let mut idx = IndiceColisiones::nuevo(10.0, 2.0);
    let mut exc = RejillaExclusion::nueva(8.0);
    let mut consultas = 0;
    for (n, l) in vectores()
        .lines()
        .enumerate()
        .filter(|(_, l)| !l.starts_with('#'))
    {
        let (izq, esperado) = l.split_once(" = ").map_or((l, None), |(a, b)| (a, Some(b)));
        let p: Vec<&str> = izq.split(' ').collect();
        let obtenido = match p[0] {
            "caja" => {
                let v: Vec<f64> = p[1..7].iter().map(|s| h(s)).collect();
                let m = meta(&mut idx, &p[10..]);
                idx.agregar_caja(
                    v[0],
                    v[1],
                    v[2],
                    v[3],
                    v[4],
                    v[5],
                    p[7] == "1",
                    tag(p[9]),
                    m,
                    p[8] == "1",
                );
                continue;
            }
            "cilindro" => {
                let v: Vec<f64> = p[1..6].iter().map(|s| h(s)).collect();
                let m = meta(&mut idx, &p[7..]);
                idx.agregar_cilindro(v[0], v[1], v[2], v[3], v[4], tag(p[6]), m);
                continue;
            }
            "excluir" => {
                exc.registrar(h(p[1]), h(p[2]), h(p[3]));
                continue;
            }
            "cerca" => ids(&idx.cerca(h(p[1]), h(p[2]), h(p[3]), h(p[4]))),
            "segmento" => ids(&idx.segmento_xz(h(p[1]), h(p[2]), h(p[3]), h(p[4]))),
            "puede" => u8::from(exc.puede_colocar(h(p[1]), h(p[2]), h(p[3]))).to_string(),
            "huella" => {
                let sha = match p[1] {
                    "colisiones" => sha_seccion(&idx.valor(), "colliders"),
                    "exclusion" => sha_seccion(&exc.valor(), "exclusion"),
                    o => panic!("huella {o}"),
                };
                assert_eq!(sha, p[2], "huella de {}", p[1]);
                continue;
            }
            _ => continue,
        };
        consultas += 1;
        assert_eq!(obtenido, esperado.unwrap(), "línea {}: {izq}", n + 1);
    }
    assert!(consultas > 700, "pocas consultas: {consultas}");
}

#[test]
fn ayudantes_iguales_que_node() {
    let terreno = Terreno::generar(202699.0);
    let mut casos = 0;
    for (n, l) in vectores()
        .lines()
        .enumerate()
        .filter(|(_, l)| !l.starts_with('#'))
    {
        let Some((izq, esperado)) = l.split_once(" = ") else {
            continue;
        };
        let p: Vec<&str> = izq.split(' ').collect();
        let a = |i: usize| h(p[i]);
        let obtenido = match p[0] {
            "orientada" => {
                let cajas = ayudantes::cajas_orientadas(a(1), a(2), a(3), a(4), a(5));
                let nums: Vec<String> = cajas.iter().flatten().map(|&x| hx(x)).collect();
                format!("{} {}", cajas.len(), nums.join(" "))
            }
            "rango" => {
                let (lo, hi) = ayudantes::rango_alturas_huella(&terreno, a(1), a(2), a(3), a(4));
                format!("{} {}", hx(lo), hx(hi))
            }
            "cuarto" => {
                let r = ayudantes::cuarto_de_vuelta(a(1), a(2), a(3), a(4), a(5));
                r.map(hx).join(" ")
            }
            "proxy" => {
                let cajas: Vec<i32> = p[5].split(',').map(|s| s.parse().unwrap()).collect();
                let mut out = Vec::new();
                ayudantes::colocar_proxy(0.25, 0.15, &cajas, a(1), a(2), a(3), a(4), |b| {
                    out.extend(b)
                });
                out.into_iter().map(hx).collect::<Vec<_>>().join(" ")
            }
            "tramo" => {
                ayudantes::tramo_de_x(a(1), a(2), a(3)).map_or("NaN".to_string(), |k| k.to_string())
            }
            "cortes" => ayudantes::cortes_de_tramos(a(1), a(2)).map(hx).join(" "),
            _ => continue,
        };
        casos += 1;
        assert_eq!(obtenido, esperado, "línea {}: {izq}", n + 1);
    }
    assert_eq!(casos, 3000);
}
