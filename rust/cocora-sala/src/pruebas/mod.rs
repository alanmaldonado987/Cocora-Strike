//! Las reglas de la sala que ninguna partida congelada recorre (`tests/data/partidas/`), con los mismos casos y las
//! mismas cifras de las pruebas de JavaScript de donde vienen. `docs/EQUIVALENCIA_PRUEBAS.md` dice cuál es cuál.

mod bandera;
mod bots;
mod cerca;
mod drones;
mod explosivos;
mod fauna;
mod melee;
mod partidas;
mod personas;
mod vehiculos;
mod zombis;

use crate::sala::DEFAULT_MAP_SEED;
use crate::Sala;
use cocora_rules::rayos::V3;
use cocora_sim::config_datos::player_state;
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use serde_json::{json, Value};

/// La hora a la que empiezan estas partidas. No es 0: varias marcas de la sala usan el 0 para «nunca».
pub(crate) const HORA: f64 = 1_000_000.0;
/// Un tick, en milisegundos.
pub(crate) const TICK: f64 = 50.0;

/// La sala de espera con `p1`, `p2`…, siempre con el mismo mapa.
pub(crate) fn sala_de_espera(personas: usize) -> Sala {
    let mut s = Sala::nueva(1, HORA);
    s.semilla_siguiente = DEFAULT_MAP_SEED;
    for n in 1..=personas {
        pedir(
            &mut s,
            "op:join",
            &format!("p{n}"),
            json!({ "name": format!("J{n}") }),
        );
    }
    s
}

/// Una partida recién empezada con las opciones de `start_game`.
pub(crate) fn jugando(personas: usize, opciones: Value) -> Sala {
    let mut s = sala_de_espera(personas);
    pedir(&mut s, "start_game", "p1", opciones);
    s
}

/// Una entrada a la hora de la sala.
pub(crate) fn pedir(s: &mut Sala, ev: &str, id: &str, datos: Value) {
    let ahora = s.ahora;
    s.entrada(ev, Some(id), &datos, ahora)
        .expect("la sala la juega");
}

/// `n` ticks sin instantánea.
pub(crate) fn ticks(s: &mut Sala, n: usize) {
    for _ in 0..n {
        let ahora = s.ahora + TICK;
        s.tick(ahora, None, false);
    }
}

pub(crate) fn mapa(s: &mut Sala) -> &mut MapaJugable {
    &mut s.campo.as_mut().expect("sin mapa").mapa
}

pub(crate) fn lugar(s: &Sala, id: &str) -> usize {
    s.jugadores.get_index_of(id).expect("está en la sala")
}

/// Vivo, quieto y de pie en un punto.
pub(crate) fn poner(s: &mut Sala, i: usize, [x, y, z]: V3) {
    let p = &mut s.jugadores[i];
    p.vivo = true;
    p.hp = 100.0;
    p.blindaje = 0.0;
    p.pico_caida = y;
    let c = &mut p.cuerpo;
    c.state = player_state::GROUND;
    c.on_ground = true;
    (c.x, c.y, c.z) = (x, y, z);
    (c.vx, c.vy, c.vz) = (0.0, 0.0, 0.0);
    c.air_peak_y = y;
}

/// Lo mismo, sobre el terreno.
pub(crate) fn poner_en(s: &mut Sala, i: usize, [x, z]: [f64; 2]) {
    let y = mapa(s).terreno(x, z);
    poner(s, i, [x, y, z]);
}

/// Los datos de los avisos con ese nombre desde la última vez.
pub(crate) fn avisos(s: &mut Sala, nombre: &str) -> Vec<Value> {
    let todos = s.sacar_avisos();
    let suyos = todos.into_iter().filter(|a| a.nombre == nombre);
    suyos.map(|a| a.datos).collect()
}
