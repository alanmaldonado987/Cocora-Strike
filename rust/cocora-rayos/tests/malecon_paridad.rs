//! Los rayos contra el Gran Malecón dan lo mismo que en Node (`tests/data/rayos_malecon.txt`, de
//! `node tools/rust/vectoresReglas.mjs rayosMalecon`): las piezas que se mueven con el reloj no los detienen. La receta
//! es la de `lineasRayosMalecon`. Con `--traza` allá, la prueba dice cuál es el primer rayo distinto.

mod comun;

use cocora_map::espacial::{Forma, Meta};
use cocora_map::huella::Valor;
use cocora_map::malecon::unido::mapa::MapaUnido;
use cocora_math::{js, Mulberry32};
use cocora_rayos::MundoRayos;
use comun::{comparar, linea};
use std::f64::consts::FRAC_1_SQRT_2;

#[test]
fn rayos_del_malecon() {
    let mut mapa = MapaUnido::generar(7.0);
    let mundo = MundoRayos::del_malecon(&mapa);
    let idx = mapa.colisiones();
    let todos: Vec<usize> = (0..idx.todos().len()).collect();
    let mueven: Vec<usize> = { todos.iter().copied() }
        .filter(|&i| {
            let meta = idx.todos()[i].meta.map(|m| idx.meta(m));
            matches!(meta, Some(Meta::Objeto(v)) if v.campo("moving").is_some_and(|m| *m != Valor::Nulo))
        })
        .collect();
    let mut rng = Mulberry32::new(20_261_403);
    let mut azar = || rng.next_f64();
    let mut tiros = Vec::new();
    for i in 0..20_000usize {
        let max = [900.0, 60.0, 8.0][i % 3];
        if i % 2 == 1 {
            let de = if i % 8 == 1 { &mueven } else { &todos };
            let c = de[js::floor(azar() * de.len() as f64) as usize];
            let c = &mapa.colisiones().todos()[c];
            let y = (c.min_y() + c.max_y()) / 2.0;
            let a = match c.forma {
                Forma::Caja {
                    min_x,
                    max_x,
                    min_z,
                    max_z,
                    ..
                } => [(min_x + max_x) / 2.0, y, (min_z + max_z) / 2.0],
                Forma::Cilindro { x, z, .. } => [x, y, z],
            };
            let mut o = a;
            for (k, v) in o.iter_mut().enumerate() {
                *v += (azar() - 0.5) * if k == 1 { 6.0 } else { 24.0 };
            }
            tiros.push((o, [a[0] - o[0], a[1] - o[1], a[2] - o[2]], max));
            continue;
        }
        let cx = (azar() - 0.5) * 1700.0;
        let cz = (azar() - 0.5) * 300.0;
        let (x, z) = ((cx - cz) * FRAC_1_SQRT_2, (cx + cz) * FRAC_1_SQRT_2);
        let y = mapa.suelo(x, z, None) + [1.64, 1.02, 0.42, 12.0][(i / 2) % 4];
        let empinado = if i % 3 != 0 { 2.0 } else { 0.2 };
        let d = [
            (azar() - 0.5) * 2.0,
            (azar() - 0.5) * empinado,
            (azar() - 0.5) * 2.0,
        ];
        tiros.push(([x, y, z], d, max));
    }
    let rayos = (&mundo, mapa.colisiones());
    let lineas: Vec<_> = { tiros.into_iter() }
        .map(|(o, d, max)| linea(rayos, o, d, max))
        .collect();
    comparar("rayos_malecon.txt", &lineas);
}
