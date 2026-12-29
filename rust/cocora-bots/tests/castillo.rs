//! Los bots del Castillo San Felipe andan por su malla fina (`map.collisionMesh`), no por la rejilla de 2 m.

use cocora_bots::Navegacion;
use cocora_sim::mapa::{MapaFisico, MapaJugable};

#[test]
fn los_bots_llegan_de_la_calle_a_cada_plataforma() {
    let mut mapa = MapaJugable::generar("castillo_san_felipe", 7.0).unwrap();
    let mut nav = Navegacion::construir(&mut mapa).unwrap();
    // Un punto de la planta [x, n], sobre su piso
    let mut en = |x: f64, n: f64| [x, mapa.terreno(x, -n), -n];
    let desde = en(-104.0, -56.0);
    for (nombre, x, n) in [
        ("norte", 10.0, 100.0),
        ("intermedia", -23.0, -85.0),
        ("batería norte", -15.0, 20.0),
        ("alta", 10.0, -46.0),
        ("cima", 13.0, -75.0),
        ("este", 84.0, -8.0),
    ] {
        let hasta = en(x, n);
        let ruta = nav.ruta(desde, hasta).unwrap_or_default();
        let llega = ruta.last().is_some_and(|f| {
            (f[0] - hasta[0]).hypot(f[2] - hasta[2]) < 2.0 && (f[1] - hasta[1]).abs() < 1.5
        });
        assert!(llega, "los bots no llegan a {nombre}: {:?}", ruta.last());
    }
}
