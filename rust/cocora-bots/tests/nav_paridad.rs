//! Geometría, malla, rutas y multitud de los bots, iguales a las que dio Node (`server/nav/`) antes de borrarlo.
//! Si un mapa o la navegación cambian a propósito, `rehacer_los_vectores` los guarda con lo que dé la navegación de hoy:
//! `cargo test --release -p cocora-bots --test nav_paridad -- --ignored`.

use cocora_bots::{geometria, MultitudBots, Navegacion};
use cocora_map::consultas::hx;
use cocora_map::huella::sha_hex;
use cocora_math::{js, Mulberry32};
use cocora_sim::mapa::MapaJugable;

const VECTORES: &str = include_str!("data/nav.txt");
const RUTAS_BLOQUE: usize = 30;
const TICKS: usize = 2000;
const TICKS_BLOQUE: usize = 100;
const TICK_MS: f64 = 50.0;
const BOTS: usize = 8;

fn hs(v: &[f64]) -> String {
    v.iter().map(|&x| hx(x)).collect::<Vec<_>>().join(" ")
}

/// Lo que sigue a `<nombre> <mapa> ` en cada línea de los vectores con ese comienzo.
fn vector(nombre: &str, mapa: &str) -> Vec<&'static str> {
    let inicio = format!("{nombre} {} ", mapa);
    let v: Vec<_> = VECTORES
        .lines()
        .filter_map(|l| l.strip_prefix(&inicio))
        .collect();
    assert!(!v.is_empty(), "sin vectores de {inicio}");
    v
}

fn puntos(mapa: &str) -> Vec<[f64; 3]> {
    let bits = |t: &str| f64::from_bits(u64::from_str_radix(t, 16).unwrap());
    vector("punto", mapa)
        .iter()
        .map(|l| {
            let v: Vec<f64> = l.split(' ').map(bits).collect();
            [v[0], v[1], v[2]]
        })
        .collect()
}

fn firma_bloque(bloque: &[String]) -> String {
    sha_hex(bloque.join("\n").as_bytes())
}

/// Compara las líneas por bloques.
fn comparar_bloques(nombre: &str, mapa: &str, lineas: &[String], n: usize) {
    let esperado = vector(nombre, mapa);
    assert_eq!(esperado.len(), lineas.len().div_ceil(n));
    for (i, (bloque, linea)) in lineas.chunks(n).zip(esperado).enumerate() {
        let da = format!("{i} {}", firma_bloque(bloque));
        assert_eq!(da, linea, "{nombre} de {mapa}, bloque {i}");
    }
}

fn sha_f32(v: &[f32]) -> String {
    sha_hex(&v.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<_>>())
}

struct Bot {
    id: String,
    pos: [f64; 3],
    objetivo: [f64; 3],
    vel: f64,
    ausente: u32,
    congelado: u32,
}

/// El recorrido con el que se sacaron los vectores: no lo cambies sin cambiarlos.
fn recorrido(nav: &Navegacion, puntos: &[[f64; 3]]) -> Vec<String> {
    let mut multitud = MultitudBots::nueva(nav.malla().clone());
    let mut rng = Mulberry32::new(99);
    let mut bots: Vec<Bot> = (0..BOTS)
        .map(|i| Bot {
            id: format!("b{i}"),
            pos: puntos[i],
            objetivo: puntos[100 + i],
            vel: 6.0,
            ausente: 0,
            congelado: 0,
        })
        .collect();
    let dt = TICK_MS / 1000.0;
    let mut lineas = Vec::with_capacity(TICKS);
    for t in 0..TICKS {
        let ahora = 1000.0 + t as f64 * TICK_MS;
        let mut partes = Vec::new();
        for b in &mut bots {
            let r = rng.next_f64();
            let otro = puntos[js::floor(rng.next_f64() * puntos.len() as f64) as usize];
            if r < 0.003 {
                b.ausente = 10;
            } else if r < 0.007 {
                b.pos[0] += 2.5;
            } else if r < 0.010 {
                b.congelado = 12;
            } else if r < 0.012 {
                b.congelado = 60;
            } else if r < 0.018 {
                b.objetivo = otro;
            } else if r < 0.020 {
                b.objetivo = [otro[0], otro[1] + 30.0, otro[2]];
            } else if r < 0.022 {
                b.pos[1] += 6.0;
            } else if r < 0.030 {
                b.vel = if b.vel == 6.0 { 3.6 } else { 6.0 };
            }
            if b.ausente > 0 {
                b.ausente -= 1;
                partes.push("-".to_string());
                continue;
            }
            let guia = multitud.guiar(&b.id, b.pos, b.objetivo, b.vel, ahora);
            partes.push(match guia {
                Some(g) => format!("{} {}", hs(&[g.yaw, g.velocidad]), u8::from(g.bloqueado)),
                None => "x".to_string(),
            });
            if let Some((_, a)) = multitud.puesto(&b.id) {
                b.pos[1] = f64::from(a.pos[1]);
            }
            if b.congelado > 0 {
                b.congelado -= 1;
            } else if let Some(g) = guia {
                b.pos[0] += js::sin(g.yaw) * g.velocidad * dt;
                b.pos[2] += js::cos(g.yaw) * g.velocidad * dt;
            } else {
                b.pos = otro;
            }
        }
        multitud.avanzar(dt);
        for b in &bots {
            partes.push(match multitud.puesto(&b.id) {
                None => "sin".to_string(),
                Some((p, a)) => {
                    let v: Vec<f64> = a.pos.iter().chain(&a.vel).map(|&x| f64::from(x)).collect();
                    let (e, o) = (a.estado, a.objetivo);
                    format!("{e} {o} {} {} {}", hs(&v), p.ticks_atascado, p.ticks_quieto)
                }
            });
        }
        lineas.push(format!("{t} {}", partes.join(" ")));
    }
    lineas
}

fn generar(id: &str, semilla: &str) -> MapaJugable {
    MapaJugable::generar(id, semilla.parse().unwrap()).unwrap()
}

fn firma_geometria(id: &str, semilla: &str) -> String {
    let (v, i) = geometria(&mut generar(id, semilla));
    let indices: Vec<u8> = i.iter().flat_map(|x| x.to_le_bytes()).collect();
    format!("{} {}", sha_f32(&v), sha_hex(&indices))
}

fn rutas(nav: &mut Navegacion, puntos: &[[f64; 3]]) -> Vec<String> {
    puntos
        .windows(2)
        .enumerate()
        .map(|(i, p)| match nav.ruta(p[0], p[1]) {
            Some(r) => format!("{i} {}", hs(r.as_flattened())),
            None => format!("{i} sin ruta"),
        })
        .collect()
}

fn revisar(id: &str) {
    for linea in vector("geometria", id) {
        let (semilla, firma) = linea.split_once(' ').unwrap();
        let propia = firma_geometria(id, semilla);
        assert_eq!(propia, firma, "geometría con la semilla {semilla}");
    }
    let mallas = vector("malla", id).into_iter().map(|malla| {
        let (semilla, sha) = malla.split_once(' ').unwrap();
        let nav = Navegacion::construir(&mut generar(id, semilla)).unwrap();
        assert_eq!(
            sha_hex(&nav.malla().exportar()),
            sha,
            "la malla con {semilla}"
        );
        nav
    });
    // Las rutas y la multitud, en la primera
    let mallas: Vec<_> = mallas.collect();
    let mut nav = mallas.into_iter().next().unwrap();

    let puntos = puntos(id);
    comparar_bloques("rutas", id, &rutas(&mut nav, &puntos), RUTAS_BLOQUE);
    comparar_bloques("multitud", id, &recorrido(&nav, &puntos), TICKS_BLOQUE);
}

#[test]
fn pueblo_atomico() {
    revisar("pueblo_atomico");
}

#[test]
fn carguero() {
    revisar("carguero");
}

#[test]
fn malecon() {
    revisar("malecon_rio");
}

#[test]
fn valle() {
    revisar("cocora");
}

/// Escribe `data/nav.txt` otra vez: los mismos mapas, semillas y puntos, con las firmas de hoy.
#[test]
#[ignore = "reescribe los vectores"]
fn rehacer_los_vectores() {
    let mut texto = String::new();
    let (mut de_rutas, mut de_multitud) = (Vec::new(), Vec::new());
    for linea in VECTORES.lines() {
        let partes: Vec<&str> = linea.splitn(4, ' ').collect();
        let (nombre, id, clave) = (partes[0], partes[1], partes[2]);
        let firma = match nombre {
            "geometria" => firma_geometria(id, clave),
            "malla" => {
                let mut nav = Navegacion::construir(&mut generar(id, clave)).unwrap();
                // Las rutas y la multitud, en la primera
                if vector("malla", id)[0].starts_with(&format!("{clave} ")) {
                    let puntos = puntos(id);
                    de_rutas = rutas(&mut nav, &puntos);
                    de_multitud = recorrido(&nav, &puntos);
                }
                sha_hex(&nav.malla().exportar())
            }
            "rutas" | "multitud" => {
                let (de, n) = match nombre {
                    "rutas" => (&de_rutas, RUTAS_BLOQUE),
                    _ => (&de_multitud, TICKS_BLOQUE),
                };
                firma_bloque(de.chunks(n).nth(clave.parse().unwrap()).unwrap())
            }
            _ => {
                texto += &format!("{linea}\n");
                continue;
            }
        };
        texto += &format!("{nombre} {id} {clave} {firma}\n");
    }
    std::fs::write("tests/data/nav.txt", texto).unwrap();
}
