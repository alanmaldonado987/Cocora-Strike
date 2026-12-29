//! Con más bots que sitios en la multitud de Detour (el Modo Zombie llega a 72 zombis vivos), los que no caben siguen
//! con su ruta de siempre: `guiar` devuelve `None` en vez de tumbar el tick.

use cocora_bots::{MultitudBots, Navegacion};
use cocora_sim::mapa::{MapaFisico, MapaJugable};

#[test]
fn los_bots_que_no_caben_en_la_multitud_siguen_sin_ella() {
    let mut mapa = MapaJugable::generar("pueblo_atomico", 7.0).unwrap();
    let nav = Navegacion::construir(&mut mapa).unwrap();
    let mut multitud = MultitudBots::nueva(nav.malla().clone());
    // Una manada en la calle del pueblo, en fila, todos hacia el mismo sitio
    let pies = |i: usize| {
        [
            -20.0 + (i % 20) as f64 * 1.5,
            0.0,
            -6.0 + (i / 20) as f64 * 1.5,
        ]
    };
    let pies: Vec<[f64; 3]> = (0..60)
        .map(|i| {
            let [x, _, z] = pies(i);
            [x, mapa.terreno(x, z), z]
        })
        .collect();
    let meta = [0.0, pies[0][1], 20.0];
    let guiados = |multitud: &mut MultitudBots, ahora: f64| {
        let con = (0..pies.len())
            .filter(|&i| {
                multitud
                    .guiar(&format!("zombie_{i}"), pies[i], meta, 5.0, ahora)
                    .is_some()
            })
            .count();
        multitud.avanzar(0.05);
        con
    };
    let primero = guiados(&mut multitud, 1000.0);
    assert!(primero > 0, "ninguno sobre la malla");
    assert!(primero <= 48, "más guiados que sitios: {primero}");
    // Al siguiente tick siguen siendo los mismos: los que no cupieron no desalojan a nadie
    assert_eq!(guiados(&mut multitud, 1050.0), primero);
}
