//! El recorrido de los vehículos (`recorrido_vehiculos`) da, paso a paso, la misma huella que `recorridoVehiculos` de
//! Node (`tests/data/sim_veh_<mapId>.txt`, de `node tools/rust/vectoresSim.mjs vehiculos --traza`). Con las trazas
//! (`tests/data/trazas/`, fuera de git) dice además la primera hoja distinta del primer paso distinto.

use cocora_map::huella::{huella, sha_lineas};
use cocora_sim::config_datos::{player_input_buttons, player_state, SIM_DT};
use cocora_sim::estado::{Entrada, EstadoJugador, Eventos, Opciones};
use cocora_sim::jugador::paso_jugador;
use cocora_sim::mapa::MapaJugable;
use cocora_sim::recorrido_vehiculos::{recorrido_vehiculos, SEMILLA_VEHICULOS};
use cocora_sim::vehiculo::EstadoVehiculo;
use std::fs;
use std::path::Path;

/// Semilla de cada mapa en los vectores (`MAPAS_SIM` de `tools/rust/vectoresSim.mjs`).
const MAPAS: [(&str, f64); 4] = [
    ("cocora", 202699.0),
    ("malecon_rio", 202699.0),
    ("pueblo_atomico", 7.0),
    ("carguero", 7.0),
];

/// La primera hoja distinta entre la traza de Node y la de Rust, con el paso en que está.
fn primera_hoja_distinta(node: &str, rust: &[String]) -> String {
    let mut paso = "";
    for (k, l) in node.lines().enumerate() {
        let r = rust.get(k).map(String::as_str).unwrap_or("<fin>");
        if !l.contains(' ') || l.starts_with("conduce ") || l.starts_with("jugador ") {
            paso = l;
        }
        if l != r {
            return format!("{paso}: Node «{l}», Rust «{r}»");
        }
    }
    "las trazas son iguales".to_string()
}

#[test]
fn vehiculos_igual_que_node() {
    let datos = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data");
    for (id, seed) in MAPAS {
        let texto = fs::read_to_string(datos.join(format!("sim_veh_{id}.txt")))
            .unwrap_or_else(|_| panic!("{id}: faltan los vectores (vectoresSim.mjs vehiculos)"));
        let esperado: Vec<&str> = texto.lines().filter(|l| !l.starts_with('#')).collect();
        let mut m = MapaJugable::generar(id, seed).expect("mapa jugable");
        let mut lineas = recorrido_vehiculos(&mut m, SEMILLA_VEHICULOS, false);
        lineas.push(format!("mapa {id} {seed} {}", sha_lineas(&lineas)));
        let distinta = (0..esperado.len().max(lineas.len()))
            .find(|&k| lineas.get(k).map(String::as_str) != esperado.get(k).copied());
        if let Some(k) = distinta {
            let detalle = match fs::read_to_string(datos.join(format!("trazas/sim_veh_{id}.txt"))) {
                Ok(traza) => {
                    let mut m = MapaJugable::generar(id, seed).expect("mapa jugable");
                    primera_hoja_distinta(
                        &traza,
                        &recorrido_vehiculos(&mut m, SEMILLA_VEHICULOS, true),
                    )
                }
                Err(_) => "sin trazas: corre node tools/rust/vectoresSim.mjs vehiculos --traza"
                    .to_string(),
            };
            panic!(
                "{id}: línea {k} distinta. Node «{}», Rust «{}». {detalle}",
                esperado.get(k).unwrap_or(&"<fin>"),
                lineas.get(k).map(String::as_str).unwrap_or("<fin>")
            );
        }
    }
}

/// Un jugador en un vehículo de tipo desconocido: en JS, `seatWorldPos` lanza un `TypeError`; en Rust se detiene con un
/// mensaje que lo nombra, en vez de seguir con un asiento inventado.
#[test]
#[should_panic(expected = "tipo de vehículo")]
fn vehiculo_desconocido_detiene() {
    let mut m = MapaJugable::generar("pueblo_atomico", 7.0).expect("mapa jugable");
    let mut e = EstadoJugador::nuevo();
    e.state = player_state::VEHICLE;
    e.seat = 1.0;
    let mut v = EstadoVehiculo::nuevo("bicycle", 0.0, 0.0, 0.0, 0.0);
    v.tipo = "ovni".to_string();
    let mut ev = Eventos::nuevos();
    paso_jugador(
        &mut e,
        &Entrada::default(),
        SIM_DT,
        &mut m,
        &mut Opciones {
            vehiculo: Some(&mut v),
            ..Opciones::default()
        },
        &mut ev,
    );
}

/// En estado `VEHICLE` sin `options.vehicle` el paso no mueve al jugador: solo guarda los botones (`prev*`) y deja los
/// eventos recién reiniciados.
#[test]
fn vehiculo_ausente_no_mueve() {
    let mut m = MapaJugable::generar("pueblo_atomico", 7.0).expect("mapa jugable");
    let mut e = EstadoJugador::nuevo();
    e.state = player_state::VEHICLE;
    (e.x, e.y, e.z, e.vx, e.vz) = (3.0, 4.0, 5.0, 2.0, -1.0);
    let antes = e.clone();
    let mut ev = Eventos::nuevos();
    let entrada = Entrada {
        buttons: f64::from(player_input_buttons::JUMP),
        move_x: Some(1.0),
        move_z: Some(1.0),
        ..Entrada::default()
    };
    paso_jugador(
        &mut e,
        &entrada,
        SIM_DT,
        &mut m,
        &mut Opciones::default(),
        &mut ev,
    );
    let mut esperado = antes;
    esperado.prev_jump_held = true;
    esperado.prev_parachute_held = Some(false);
    assert_eq!(
        huella(&e.valor(), "e"),
        huella(&esperado.valor(), "e"),
        "el jugador no se mueve sin vehículo"
    );
    assert_eq!(
        huella(&ev.valor(), "v"),
        huella(&Eventos::nuevos().valor(), "v"),
        "los eventos quedan reiniciados"
    );
}
