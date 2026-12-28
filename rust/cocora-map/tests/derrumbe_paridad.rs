//! Lo que se cae de una casa destructible al romperle fragmentos es igual a `findUnsupportedCells` y `distanceToCell`
//! de `shared/map/destructibleHouses.js`. Vectores de `node tools/rust/vectoresValle.mjs derrumbe`: el mismo azar.

use cocora_map::estructuras::casas::Casa;
use cocora_map::mapa::Mapa;
use cocora_math::Mulberry32;

fn al_azar(rng: &mut Mulberry32, n: usize) -> usize {
    (rng.next_f64() * n as f64) as usize
}

fn lista(celdas: &[usize]) -> String {
    let v: Vec<String> = celdas.iter().map(usize::to_string).collect();
    v.join(",")
}

fn rotura(h: &mut Casa, rng: &mut Mulberry32) -> String {
    let en_pie = |h: &Casa| -> Vec<usize> {
        let enteras = h.cells.iter().filter(|f| !f.destroyed);
        enteras.map(|f| f.c).collect()
    };
    let mut enteras = en_pie(h);
    if enteras.len() * 3 < h.cells.len() {
        h.cells.iter_mut().for_each(|f| f.destroyed = false);
        enteras = en_pie(h);
    }
    let cuantas = 1 + al_azar(rng, 4);
    let rotas: Vec<usize> = (0..cuantas)
        .map(|_| enteras[al_azar(rng, enteras.len())])
        .collect();
    h.romper(&rotas);
    let caen = h.sin_apoyo();
    h.romper(&caen);
    let x = h.x + (rng.next_f64() - 0.5) * 24.0;
    let y = h.y + (rng.next_f64() - 0.2) * 12.0;
    let z = h.z + (rng.next_f64() - 0.5) * 24.0;
    let d = h.cells[al_azar(rng, h.cells.len())].distancia(x, y, z);
    let caen = if caen.is_empty() {
        "-".to_string()
    } else {
        lista(&caen)
    };
    format!("{} {} {caen} {:016x}", h.id, lista(&rotas), d.to_bits())
}

#[test]
fn casas_que_se_derrumban_iguales_que_node() {
    let node = include_str!("data/derrumbe.txt");
    let mut node = node.lines().filter(|l| !l.starts_with('#'));
    let mut m = Mapa::generar(202699.0);
    assert_eq!(m.estructuras.destructible_houses.len(), 15);
    for h in &mut m.estructuras.destructible_houses {
        let mut rng = Mulberry32::new(h.id as u32 + 1);
        for i in 0..500 {
            assert_eq!(
                Some(rotura(h, &mut rng).as_str()),
                node.next(),
                "rotura {i}"
            );
        }
    }
    assert_eq!(node.next(), None);
}
