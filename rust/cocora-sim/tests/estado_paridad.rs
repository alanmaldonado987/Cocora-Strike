//! El estado y los eventos recién creados tienen la misma huella que `createPlayerKinematicState()` y
//! `createStepEvents()` (`tests/data/sim_estado.txt`, de `node tools/rust/vectoresSim.mjs estado`).

use cocora_map::huella::huella;
use cocora_sim::estado::{EstadoJugador, Eventos};

#[test]
fn estado_y_eventos_nuevos_como_node() {
    let esperado: Vec<String> = include_str!("data/sim_estado.txt")
        .lines()
        .map(str::to_string)
        .collect();
    let mut rust = huella(&EstadoJugador::nuevo().valor(), "e");
    rust.extend(huella(&Eventos::nuevos().valor(), "v"));
    for (i, (r, n)) in rust.iter().zip(&esperado).enumerate() {
        assert_eq!(r, n, "hoja {i}");
    }
    assert_eq!(rust.len(), esperado.len(), "número de hojas");
}
