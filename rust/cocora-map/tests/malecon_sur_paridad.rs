//! La Zona Sur del Gran Malecón (`cocora_map::malecon::sur`) da lo mismo que `shared/map/maleconSouthLayout.js` y que
//! `generateMaleconMap(seed, 'malecon_sur')` sin colisionadores: el trazado, las zonas y el suelo. Vectores de
//! `node tools/rust/vectoresMalecon.mjs` (`malecon_sur_geometria.txt`, escrito con `tools/rust/geometriaSur.mjs`).

use cocora_map::huella::{huella, sha_lineas, sha_seccion, Valor};
use cocora_map::malecon::corredor::perfil_cz;
use cocora_map::malecon::datos::datos_malecon;
use cocora_map::malecon::sur::canos::{
    bifurcacion, cano_adentro, centro_cano, filete, media_anchura_cano, orillas_cano, Cauce,
};
use cocora_map::malecon::sur::datos::constantes_sur;
use cocora_map::malecon::sur::levadizo::{
    estado_mando, ordenar, EstadoLevadizo, Fase, MandoLevadizo, Orden,
};
use cocora_map::malecon::sur::suelo::SueloSur;
use cocora_map::malecon::sur::trazado::{
    baranda_rio, boca_vial_aleta, cano_en, corrimiento_orilla, distancia_aleta, franjas,
    orilla_off, parche_orilla, MarcoCalle72,
};
use cocora_map::malecon::sur::zonas::{
    bloqueo_industrial, bloqueo_plaza, bloqueo_plaza_cano, botin_bodegas, caseta_levadizo,
    pose_parqueo, reubicar, Arena,
};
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

/// `f64` desde los 16 dígitos hexadecimales de sus bits.
fn de_bits(h: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(h, 16).unwrap_or_else(|_| panic!("bits: {h}")))
}

fn n(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

fn on(x: Option<f64>) -> String {
    x.map_or_else(|| "null".to_string(), n)
}

fn b(x: bool) -> &'static str {
    if x {
        "1"
    } else {
        "0"
    }
}

fn ns(v: &[f64]) -> String {
    v.iter().map(|&x| n(x)).collect::<Vec<_>>().join(" ")
}

fn id(c: Option<Cauce>) -> &'static str {
    c.map_or("null", |c| c.id())
}

fn id_cano(c: Option<usize>) -> &'static str {
    c.map_or("null", |i| constantes_sur().canos[i].id.as_str())
}

fn perfil() -> &'static [[f64; 2]] {
    &datos_malecon().sur.road_profile
}

fn estado(e: &EstadoLevadizo) -> String {
    format!(
        "{} {} {} {} {} {}",
        e.fase.texto(),
        n(e.angle),
        n(e.since),
        n(e.ends_at),
        b(e.barriers_down),
        b(e.passable)
    )
}

/// Rehace en Rust la línea `l` de la geometría del Sur (solo los tipos de `tipos`); `None` si es de otro tipo.
fn rehacer(l: &str, mando: &mut MandoLevadizo, tipos: &[&str]) -> Option<String> {
    let (izq, _) = l.split_once(" = ").expect("línea sin =");
    let mut p = izq.split(' ');
    let tipo = p.next().unwrap();
    if !tipos.contains(&tipo) {
        return None;
    }
    let ent: Vec<&str> = p.collect();
    let x = |i: usize| de_bits(ent[i]);
    let salida = match tipo {
        "franjas" => {
            let cx = x(0);
            let f = franjas(cx);
            let v = [
                f.separator[0],
                f.separator[1],
                f.walk[0],
                f.walk[1],
                f.curb1[0],
                f.curb1[1],
                f.cycle[0],
                f.cycle[1],
                f.curb2[0],
                f.curb2[1],
                f.paver[0],
                f.paver[1],
                f.green[0],
                f.green[1],
                f.trail[0],
                f.trail[1],
                f.rail_center,
                f.rail[0],
                f.rail[1],
            ];
            format!(
                "{} {} {} {}",
                ns(&v),
                n(corrimiento_orilla(cx)),
                b(baranda_rio(cx, 0.0)),
                b(baranda_rio(cx, 2.0))
            )
        }
        "orilla" => format!("{} {}", on(orilla_off(x(0))), b(parche_orilla(x(0), x(1)))),
        "cano" => format!(
            "{} {} {}",
            id_cano(cano_en(x(0), 0.0)),
            id_cano(cano_en(x(0), 2.0)),
            id_cano(cano_en(x(0), 3.0))
        ),
        "adentro" => {
            let (cx, off) = (x(0), x(1));
            let r: Vec<Option<Cauce>> = [0.0, 1.0, 2.0, 3.0]
                .iter()
                .map(|&m| cano_adentro(cx, off, m))
                .collect();
            let mut s = r.iter().map(|&c| id(c)).collect::<Vec<_>>().join(" ");
            if let Some(c) = r[0] {
                let o = orillas_cano(c, off);
                s += &format!(
                    " {} {} {}",
                    ns(&o),
                    n(centro_cano(c, off)),
                    n(media_anchura_cano(c, off))
                );
            }
            s
        }
        "filete" => {
            let f = filete();
            let (o1, o2) = bifurcacion(0);
            ns(&[
                f.tip[0],
                f.tip[1],
                f.center[0],
                f.center[1],
                f.r,
                f.p1[0],
                f.p1[1],
                f.p2[0],
                f.p2[1],
                f.dir[0],
                f.dir[1],
                o1,
                o2,
            ])
        }
        "aleta" => format!(
            "{} {} {}",
            n(distancia_aleta(perfil(), x(0), x(1))),
            b(boca_vial_aleta(x(2), 0.0)),
            b(boca_vial_aleta(x(2), 0.1))
        ),
        "marco72" => {
            let m = MarcoCalle72::new(perfil());
            ns(&[m.cx0, m.cz0, m.slope])
        }
        "calle72" => {
            let m = MarcoCalle72::new(perfil());
            let (cx, cz) = (x(0), x(1));
            let loc = m.a_local(cx, cz);
            let cor = m.a_corredor(cx - m.cx0, cz - m.cz0);
            format!(
                "{} {} {}",
                ns(&[loc[0], loc[1], cor[0], cor[1]]),
                b(m.en_brazo(cx, cz, 0.0)),
                b(m.en_brazo(cx, cz, 1.5))
            )
        }
        "puente" => {
            let t = x(0);
            let hizo = match ent[1] {
                "-" => "-".to_string(),
                o => b(ordenar(mando, t, Orden::desde_texto(o).expect("orden"))).to_string(),
            };
            format!("{hizo} {}", estado(&estado_mando(mando, t)))
        }
        "mando" => {
            // (mandos hechos a mano: todo NaN se escribe `nan`)
            let f = |t: &str| if t == "nan" { f64::NAN } else { de_bits(t) };
            let nn = |v: f64| if v.is_nan() { "nan".to_string() } else { n(v) };
            let fase = [
                Fase::Cerrado,
                Fase::Aviso,
                Fase::Subiendo,
                Fase::Arriba,
                Fase::Bajando,
            ]
            .into_iter()
            .find(|k| k.texto() == ent[0])
            .expect("fase");
            let m = MandoLevadizo {
                fase,
                since: f(ent[1]),
                from: f(ent[2]),
            };
            let e = estado_mando(&m, f(ent[3]));
            format!(
                "{} {} {} {} {} {}",
                e.fase.texto(),
                nn(e.angle),
                nn(e.since),
                nn(e.ends_at),
                b(e.barriers_down),
                b(e.passable)
            )
        }
        "bloqueo" => {
            let (cx, off) = (x(0), x(1));
            let p = perfil();
            format!(
                "{} {} {} {} {} {} {} {}",
                b(bloqueo_industrial(p, cx, off, 0.0, true)),
                b(bloqueo_industrial(p, cx, off, 1.0, true)),
                b(bloqueo_industrial(p, cx, off, 3.5, true)),
                b(bloqueo_industrial(p, cx, off, 1.0, false)),
                b(bloqueo_plaza(cx, off, 0.0)),
                b(bloqueo_plaza(cx, off, 1.0)),
                b(bloqueo_plaza_cano(cx, off, 0.0)),
                b(bloqueo_plaza_cano(cx, off, 1.0))
            )
        }
        "reubicar" => ns(&reubicar(perfil(), x(0), x(1))),
        "arena" => {
            let a = Arena::new(perfil());
            format!("{} {}", on(a.cima(x(0), x(1))), b(a.es_arena(x(0), x(1))))
        }
        "parqueo" => {
            let q = pose_parqueo(perfil(), ent[0].parse().expect("puesto"));
            ns(&[q.cx, q.off, q.x, q.z, q.heading])
        }
        "bodegas" => {
            let p = botin_bodegas(perfil())[ent[0].parse::<usize>().expect("índice")];
            ns(&p)
        }
        "caseta" => {
            let c = caseta_levadizo(perfil()).expect("caseta");
            ns(&[c.cx, c.off, c.x, c.z, c.hl, c.hw, c.h, c.hx, c.hz])
        }
        otro => panic!("tipo de caso desconocido: {otro}"),
    };
    Some(format!("{izq} = {salida}"))
}

/// Compara las líneas de los `tipos` de la geometría del Sur y exige que haya casos de cada uno.
fn comparar(tipos: &[&str]) {
    let texto = leer("malecon_sur_geometria.txt");
    let mut mando = MandoLevadizo::default();
    let mut cuenta: BTreeMap<&str, usize> = BTreeMap::new();
    for (i, l) in texto
        .lines()
        .enumerate()
        .filter(|(_, l)| !l.starts_with('#'))
    {
        if let Some(rust) = rehacer(l, &mut mando, tipos) {
            assert_eq!(rust, l, "línea {} de malecon_sur_geometria.txt", i + 1);
            *cuenta.entry(l.split(' ').next().unwrap()).or_default() += 1;
        }
    }
    for t in tipos {
        assert!(cuenta.get(t).copied().unwrap_or(0) > 0, "sin casos de {t}");
    }
}

/// Franjas, orilla, caños, Aleta, Calle 72 y el mando del levadizo iguales a los de Node.
#[test]
fn trazado_sur_igual_que_node() {
    // (la Aleta y la Calle 72 se miden sobre el perfil de la Zona Sur)
    assert!(perfil_cz(perfil(), 0.0).is_finite());
    comparar(&[
        "franjas", "orilla", "cano", "adentro", "filete", "aleta", "marco72", "calle72", "puente",
        "mando",
    ]);
}

/// Bloqueos, reubicación, arena, parqueadero, botín de las bodegas y caseta iguales a los de Node.
#[test]
fn zonas_sur_igual_que_node() {
    comparar(&[
        "bloqueo", "reubicar", "arena", "parqueo", "bodegas", "caseta",
    ]);
    assert_eq!(
        botin_bodegas(perfil()).len(),
        22,
        "puntos de botín de las bodegas"
    );
}

const SEMILLAS: [f64; 5] = [0.0, 7.0, 12345.0, 202699.0, 4294967295.0];

/// Con la huella entera de Node (`--detalle`), la primera hoja distinta de la sección; si no, solo el nombre.
fn primera_diferencia(seed: f64, seccion: &str, v: &Valor) -> String {
    let ruta = format!(
        "{}/tests/data/trazas/malecon_sur_suelo_{seed}.txt",
        env!("CARGO_MANIFEST_DIR")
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

/// Secciones sin colisionadores, consultas del suelo (línea por línea en 202699) y hash, en las 5 semillas.
#[test]
fn suelo_sur_igual_que_node() {
    for seed in SEMILLAS {
        let texto = leer(&format!("malecon_sur_suelo_{seed}.txt"));
        let mut secciones_node = BTreeMap::new();
        let (mut n_consultas, mut sha_consultas, mut mapa) = (0usize, String::new(), String::new());
        let mut consultas_node = Vec::new();
        for l in texto.lines() {
            let p: Vec<&str> = l.split(' ').collect();
            match p[0] {
                "seccion" => {
                    secciones_node.insert(p[1].to_string(), p[2].to_string());
                }
                "consultas" => {
                    n_consultas = p[1].parse().expect("consultas");
                    sha_consultas = p[2].to_string();
                }
                "mapa" => mapa = p[1].to_string(),
                "suelo" | "limite" | "puente" => consultas_node.push(l.to_string()),
                _ => {}
            }
        }
        let mut s = SueloSur::generar(seed);
        let secciones: BTreeMap<String, Valor> = s.secciones().into_iter().collect();
        assert_eq!(
            secciones.keys().collect::<Vec<_>>(),
            secciones_node.keys().collect::<Vec<_>>(),
            "{seed}: nombres de las secciones"
        );
        for (k, v) in &secciones {
            if sha_seccion(v, k) != secciones_node[k] {
                panic!("{seed}: {}", primera_diferencia(seed, k, v));
            }
        }
        let consultas = s.consultas();
        assert_eq!(consultas.len(), n_consultas, "{seed}: consultas");
        if seed == 202699.0 {
            for (i, (a, b)) in consultas.iter().zip(&consultas_node).enumerate() {
                assert_eq!(a, b, "{seed}: consulta {i}");
            }
        }
        assert_eq!(sha_lineas(&consultas), sha_consultas, "{seed}: consultas");
        assert_eq!(s.huella().1, mapa, "{seed}: hash del mapa");
    }
}
