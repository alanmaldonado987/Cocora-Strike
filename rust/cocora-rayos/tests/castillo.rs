//! Los disparos del Castillo San Felipe chocan con su malla fina (`map.collisionMesh`), no con la rejilla de 2 m.

use cocora_map::consultas::ConsultasMapa;
use cocora_map::escenarios::{Escenario, IdEscenario};
use cocora_rayos::MundoRayos;
use cocora_rules::rayos::raycast_voxels;

#[test]
fn los_disparos_chocan_con_los_pisos_y_el_pretil() {
    let e = Escenario::generar(IdEscenario::Castillo, 7.0);
    let mundo = MundoRayos::de_escenario(&e);
    let vista = mundo.con(&e.colisiones);
    // desde debajo del techo invisible del mapa
    let abajo =
        |x: f64, z: f64| 55.0 - raycast_voxels(&vista, [x, 55.0, z], [0.0, -1.0, 0.0], 200.0).dist;
    for (x, z) in [(13.0, 75.0), (-36.0, 62.0), (-110.0, 150.0), (10.0, 46.0)] {
        let (rayo, suelo) = (abajo(x, z), e.terreno(x, z));
        assert!(
            (rayo - suelo).abs() < 0.35,
            "en {x}, {z}: rayo {rayo} y suelo {suelo}"
        );
    }
    // Cruzando el castillo de este a oeste por encima de los pretiles se pasa; a la altura de la muralla, no
    let de_lado = |y: f64| raycast_voxels(&vista, [-115.0, y, 75.0], [1.0, 0.0, 0.0], 100.0).hit;
    assert!(de_lado(16.0 + 14.0 - 2.0), "la muralla no para la bala");
}
