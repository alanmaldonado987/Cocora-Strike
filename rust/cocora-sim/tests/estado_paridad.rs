//! El estado y los eventos recién creados tienen la misma huella que `createPlayerKinematicState()` y
//! `createStepEvents()`, también con un pasajero de la Luna del Río (`startFerrisEnter`), y un vehículo de cada tipo la
//! de `createVehicleState` con `createVehicleEvents()` (`tests/data/sim_estado.txt`, de
//! `node tools/rust/vectoresSim.mjs estado`).

use cocora_map::huella::huella;
use cocora_sim::config_datos::TIPOS_VEHICULO;
use cocora_sim::estado::{EstadoJugador, Eventos};
use cocora_sim::rueda::Paseo;
use cocora_sim::vehiculo::{EstadoVehiculo, EventosVehiculo};

#[test]
fn estado_y_eventos_nuevos_como_node() {
    let esperado: Vec<String> = include_str!("data/sim_estado.txt")
        .lines()
        .map(str::to_string)
        .collect();
    let mut rust = huella(&EstadoJugador::nuevo().valor(), "e");
    rust.extend(huella(&Eventos::nuevos().valor(), "v"));
    let mut en_rueda = EstadoJugador::nuevo();
    en_rueda.riding_attraction = Some(Paseo::entrar(3.0, 1.0, (1.0, 2.0, 3.0), 4.0, 5.0, 2.0));
    rust.extend(huella(&en_rueda.valor(), "e"));
    rust.extend(huella(&Eventos::nuevos().valor(), "v"));
    for t in &TIPOS_VEHICULO {
        rust.extend(huella(
            &EstadoVehiculo::nuevo(t.id, 1.0, 2.0, 3.0, 0.5).valor(),
            "c",
        ));
        rust.extend(huella(&EventosVehiculo::default().valor(), "w"));
    }
    for (i, (r, n)) in rust.iter().zip(&esperado).enumerate() {
        assert_eq!(r, n, "hoja {i}");
    }
    assert_eq!(rust.len(), esperado.len(), "número de hojas");
}
