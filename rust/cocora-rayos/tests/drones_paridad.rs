//! Contra qué choca un dron en los escenarios pequeños, igual a `droneSphereHit` de `shared/drones.js`
//! (`tests/data/drones_<mapId>.txt`, de `node tools/rust/vectoresReglas.mjs drones`).

use cocora_map::consultas::hx;
use cocora_map::escenarios::{Escenario, IdEscenario};
use cocora_rules::dron::choque_dron;

fn comparar(id: IdEscenario) {
    let ruta = format!("tests/data/drones_{}.txt", id.map_id());
    let texto = std::fs::read_to_string(&ruta).expect(&ruta);
    let mut mapa = Escenario::generar(id, 7.0);
    let mut distintas = Vec::new();
    for linea in texto.lines() {
        let (izq, esperado) = linea.split_once(" = ").expect(linea);
        let n: Vec<f64> = { izq.split(' ').skip(1) }
            .map(|t| t.parse().expect(linea))
            .collect();
        let dio = choque_dron(&mut mapa, [n[0], n[1], n[2]], n[3]).map_or("-".into(), |c| {
            let contra = c.colisionador.map_or("piso".into(), |i| i.to_string());
            format!("{contra} {}", hx(c.piso))
        });
        if dio != esperado {
            distintas.push(format!("{izq}\n  Node {esperado}\n  Rust {dio}"));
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
fn choques_de_dron_en_el_pueblo_atomico() {
    comparar(IdEscenario::Pueblo);
}

#[test]
fn choques_de_dron_en_el_carguero() {
    comparar(IdEscenario::Carguero);
}
