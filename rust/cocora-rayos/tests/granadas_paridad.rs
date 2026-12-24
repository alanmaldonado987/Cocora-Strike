//! Granadas lanzadas en los escenarios pequeños, seguidas paso a paso hasta 6 s, iguales a `stepGrenade`
//! (`tests/data/granadas_<mapId>.txt`, de `node tools/rust/vectoresReglas.mjs lanzables`). El archivo trae el SHA-256 de
//! los estados; con `--traza`, `tests/data/trazas/` los trae todos y la prueba dice el primer paso distinto.

use cocora_map::consultas::{bandera, hx};
use cocora_map::escenarios::{Escenario, IdEscenario};
use cocora_map::huella::sha_lineas;
use cocora_rayos::Campo;
use cocora_rules::granada::{paso_granada, Granada};

fn estado(g: &Granada) -> String {
    let n: Vec<String> = g.pos.iter().chain(&g.vel).map(|&x| hx(x)).collect();
    format!("{} {}", n.join(" "), bandera(g.resting))
}

/// El primer paso del lanzamiento `n` que no está en la traza de Node.
fn primer_paso_distinto(id: IdEscenario, n: usize, pasos: &[String]) -> String {
    let ruta = format!("tests/data/trazas/granadas_{}.txt", id.map_id());
    let Ok(traza) = std::fs::read_to_string(&ruta) else {
        return "corre vectoresReglas.mjs lanzables --traza para ver el paso".to_string();
    };
    let prefijo = format!("{n} ");
    let node = traza.lines().filter(|l| l.starts_with(&prefijo));
    for (i, (l, dio)) in node.zip(pasos).enumerate() {
        let esperado = l.splitn(3, ' ').nth(2).unwrap_or("");
        if esperado != dio {
            return format!("paso {i}\n  Node {esperado}\n  Rust {dio}");
        }
    }
    "distinto número de pasos".to_string()
}

fn comparar(id: IdEscenario) {
    let ruta = format!("tests/data/granadas_{}.txt", id.map_id());
    let texto = std::fs::read_to_string(&ruta).expect(&ruta);
    let mut campo = Campo::de_escenario(Escenario::generar(id, 7.0));
    let mut distintas = Vec::new();
    for (n, linea) in texto.lines().enumerate() {
        let (izq, esperado) = linea.split_once(" = ").expect(linea);
        let p: Vec<&str> = izq.split(' ').collect();
        let a = |i: usize| -> f64 { p[i].parse().expect(linea) };
        let mut g = Granada {
            pos: [a(1), a(2), a(3)],
            vel: [a(4), a(5), a(6)],
            resting: false,
            gravity: (p[7] != "-").then(|| a(7)),
        };
        let mut pasos = Vec::new();
        while pasos.len() < 360 && !g.resting {
            paso_granada(&mut campo, &mut g);
            pasos.push(estado(&g));
        }
        let ultimo = pasos.last().expect("sin pasos");
        let dio = format!("{} {} {ultimo}", pasos.len(), sha_lineas(&pasos));
        if dio != esperado {
            let donde = primer_paso_distinto(id, n, &pasos);
            distintas.push(format!("lanzamiento {n}: {izq}\n  {donde}"));
        }
    }
    assert!(
        distintas.is_empty(),
        "{} distintas en {}; las primeras:\n{}",
        distintas.len(),
        id.map_id(),
        distintas[..distintas.len().min(3)].join("\n")
    );
}

#[test]
fn granadas_en_el_pueblo_atomico() {
    comparar(IdEscenario::Pueblo);
}

#[test]
fn granadas_en_el_carguero() {
    comparar(IdEscenario::Carguero);
}
