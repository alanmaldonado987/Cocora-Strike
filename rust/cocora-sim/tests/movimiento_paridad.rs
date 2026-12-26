//! El recorrido del movimiento (`recorrido`, 40 corridas de 250 pasos) da, paso a paso, la misma huella del estado y
//! los eventos que `recorridoSim` de Node (`tests/data/sim_<mapId>.txt`, de
//! `node tools/rust/vectoresSim.mjs recorrido --traza`). Con las trazas (`tests/data/trazas/`, fuera de git) dice
//! además la primera hoja distinta del primer paso distinto.

use cocora_map::huella::sha_lineas;
use cocora_sim::mapa::MapaJugable;
use cocora_sim::recorrido::{recorrido, SEMILLA_RECORRIDO};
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
        if l.starts_with("paso ") {
            paso = l;
        }
        if l != r {
            return format!("{paso}: Node «{l}», Rust «{r}»");
        }
    }
    "las trazas son iguales".to_string()
}

#[test]
fn movimiento_igual_que_node() {
    let datos = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data");
    let mut mapas = 0;
    for (id, seed) in MAPAS {
        let Ok(texto) = fs::read_to_string(datos.join(format!("sim_{id}.txt"))) else {
            continue;
        };
        mapas += 1;
        let esperado: Vec<&str> = texto.lines().filter(|l| !l.starts_with('#')).collect();
        let mut m = MapaJugable::generar(id, seed).expect("mapa jugable");
        let mut lineas = recorrido(&mut m, SEMILLA_RECORRIDO, false);
        lineas.push(format!("mapa {id} {seed} {}", sha_lineas(&lineas)));
        let distinta = (0..esperado.len().max(lineas.len()))
            .find(|&k| lineas.get(k).map(String::as_str) != esperado.get(k).copied());
        if let Some(k) = distinta {
            let detalle = match fs::read_to_string(datos.join(format!("trazas/sim_{id}.txt"))) {
                Ok(traza) => {
                    let mut m = MapaJugable::generar(id, seed).expect("mapa jugable");
                    primera_hoja_distinta(&traza, &recorrido(&mut m, SEMILLA_RECORRIDO, true))
                }
                Err(_) => "sin trazas: corre node tools/rust/vectoresSim.mjs recorrido --traza"
                    .to_string(),
            };
            panic!(
                "{id}: línea {k} distinta. Node «{}», Rust «{}». {detalle}",
                esperado.get(k).unwrap_or(&"<fin>"),
                lineas.get(k).map(String::as_str).unwrap_or("<fin>")
            );
        }
        assert_eq!(
            lineas.len(),
            10_001,
            "{id}: 10.000 pasos y la línea del mapa"
        );
    }
    assert!(mapas > 0, "no hay vectores del recorrido");
}
