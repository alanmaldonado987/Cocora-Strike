//! La sala y el curso de una partida (`cargaMapa.test.js`, `jugadorAusente.test.js`, `resurgence.test.js`,
//! `teamMode.test.js`, `maleconAttractions.test.js`, `avionesV1.test.js`).

use super::*;
use crate::combate::{Atacante, Dano};
use crate::sala::Fase;
use cocora_math::js;
use cocora_sim::rueda::Paseo;

fn avion(s: &Sala) -> f64 {
    s.avion.as_ref().expect("en el Valle hay avión").x
}

/// Lo tumba o lo mata `quien`.
fn matar(s: &mut Sala, a: &str, quien: &str) {
    let atacante = Some(Atacante::es(&s.jugadores[quien]));
    let golpe = Dano {
        atacante,
        ..Dano::de("rifle")
    };
    let i = lugar(s, a);
    s.danar(i, 999.0, golpe);
}

#[test]
fn el_avion_espera_a_quien_arma_el_mapa() {
    let mut s = jugando(1, json!({ "practice": true, "mapId": "cocora" }));
    pedir(&mut s, "map_loading", "p1", Value::Null);
    let x = avion(&s);
    ticks(&mut s, 20);
    assert_eq!(avion(&s), x);
    pedir(&mut s, "player_jump", "p1", Value::Null);
    assert_eq!(
        s.jugadores[0].cuerpo.state,
        player_state::PLANE,
        "nadie salta"
    );
    pedir(&mut s, "map_ready", "p1", Value::Null);
    ticks(&mut s, 20);
    assert_ne!(avion(&s), x);
}

#[test]
fn sale_el_avion_pedido() {
    for tipo in ["ch47", "ac130"] {
        let s = jugando(1, json!({ "botCount": 2, "aircraftType": tipo }));
        assert_eq!(s.avion.expect("en el Valle hay avión").tipo, tipo);
    }
}

#[test]
fn no_se_espera_a_quien_no_avisa_se_fue_o_tarda_de_mas() {
    let nueva = || jugando(1, json!({ "practice": true, "mapId": "cocora" }));
    let mut s = nueva();
    let x = avion(&s);
    ticks(&mut s, 1);
    assert_ne!(avion(&s), x, "sin aviso no espera");

    pedir(&mut s, "map_loading", "p1", Value::Null);
    assert!(s.esperando_mapa());
    s.jugadores.shift_remove("p1");
    assert!(!s.esperando_mapa(), "se fue");

    let mut s = nueva();
    pedir(&mut s, "map_loading", "p1", Value::Null);
    let hasta = s.espera_mapa.as_ref().expect("espera").hasta;
    s.ahora = hasta;
    assert!(s.esperando_mapa());
    s.ahora = hasta + 1.0;
    assert!(!s.esperando_mapa(), "tarda de más");
    pedir(&mut s, "map_loading", "p1", Value::Null);
    assert!(
        !s.esperando_mapa(),
        "un aviso tardío no la vuelve a detener"
    );
}

#[test]
fn el_anfitrion_que_vuelve_recupera_el_mando() {
    let mut s = sala_de_espera(3);
    let manda = |s: &mut Sala| {
        let todos = avisos(s, "lobby_state");
        todos.last().expect("se avisa")["hostId"].clone()
    };
    for (ev, quien, anfitrion) in [
        ("op:away", "p1", "p2"),
        ("op:away", "p2", "p3"),
        ("op:resume", "p2", "p3"),
        ("op:resume", "p1", "p1"),
    ] {
        pedir(&mut s, ev, quien, Value::Null);
        assert_eq!(manda(&mut s), anfitrion, "{ev} {quien}");
    }
    // Si no vuelve a tiempo, se queda quien lo tiene
    pedir(&mut s, "op:away", "p1", Value::Null);
    pedir(&mut s, "op:remove", "p1", Value::Null);
    assert_eq!(manda(&mut s), "p2");
    // Y si quien manda se lo da a otro a propósito, vale eso
    pedir(&mut s, "op:away", "p2", Value::Null);
    pedir(&mut s, "transfer_host", "p3", json!({ "targetId": "p2" }));
    assert_eq!(s.anfitrion.as_deref(), Some("p3"), "a quien no está, no");
    pedir(&mut s, "op:join", "p4", json!({ "name": "J4" }));
    pedir(&mut s, "transfer_host", "p3", json!({ "targetId": "p4" }));
    pedir(&mut s, "op:resume", "p2", Value::Null);
    assert_eq!(manda(&mut s), "p4");
}

#[test]
fn con_todos_sin_red_manda_el_primero_que_vuelve_o_entra() {
    let mut s = sala_de_espera(2);
    for (ev, quien, anfitrion) in [
        ("op:away", "p2", "p1"),
        ("op:away", "p1", "p1"),
        ("op:resume", "p2", "p2"),
        ("op:away", "p2", "p2"),
        ("op:join", "p3", "p3"),
        ("op:resume", "p1", "p1"),
    ] {
        pedir(&mut s, ev, quien, json!({ "name": "J" }));
        assert_eq!(s.anfitrion.as_deref(), Some(anfitrion), "{ev} {quien}");
    }
}

#[test]
fn resurgimiento_acaba_con_el_tiempo_y_nadie_reaparece_despues() {
    let mut s = sala_de_espera(2);
    pedir(&mut s, "set_team", "p1", json!({ "team": "A" }));
    pedir(&mut s, "set_team", "p2", json!({ "team": "B" }));
    let config = json!({ "config": { "fillBots": false, "durationSec": 300 } });
    pedir(&mut s, "set_resurgence_config", "p1", config);
    pedir(&mut s, "start_game", "p1", json!({ "resurgence": true }));
    let acaba = s.partida.as_ref().expect("la partida").acaba_en;
    assert_eq!(acaba, HORA + 300_000.0);
    let a_las = |s: &mut Sala, t: f64| {
        s.ahora = t;
        s.avanzar_partida();
    };
    matar(&mut s, "p2", "p1");
    a_las(&mut s, acaba - 100.0);
    assert!(s.jugadores["p2"].vivo, "ya reapareció");
    s.jugadores["p1"].lleva.shield = 0.0;
    s.jugadores["p1"].blindaje = 0.0;
    matar(&mut s, "p1", "p2");
    s.sacar_avisos();
    a_las(&mut s, acaba + 100.0);
    let fin = avisos(&mut s, "game_over");
    assert_eq!(fin.len(), 1);
    assert_eq!(fin[0]["teams"]["winner"], Value::Null, "1 a 1: empate");
    assert_eq!(fin[0]["teams"]["score"], json!({ "A": 1.0, "B": 1.0 }));
    assert_eq!(s.fase, Fase::Terminada);
    a_las(&mut s, acaba + 60_000.0);
    assert!(!s.jugadores["p1"].vivo);
    matar(&mut s, "p2", "p1");
    let puntos = s.partida.as_ref().expect("la partida").puntos;
    assert_eq!(puntos, [1.0, 1.0], "nada suma");
    assert!(avisos(&mut s, "game_over").is_empty(), "acaba una sola vez");
}

#[test]
fn quien_reanima_se_acerca_al_pecho_del_caido_y_al_acabar_vuelve() {
    let mut s = sala_de_espera(3);
    for (id, bando) in [("p1", "A"), ("p2", "A"), ("p3", "B")] {
        pedir(&mut s, "set_team", id, json!({ "team": bando }));
    }
    let config = json!({ "fillBots": false, "reviveSec": 2, "reviveHp": 40, "revive": true, "preset": "2v2" });
    pedir(&mut s, "set_team_config", "p1", json!({ "config": config }));
    pedir(&mut s, "start_game", "p1", json!({ "teams": true }));
    while !s.partida.as_ref().expect("la partida").peleando() {
        ticks(&mut s, 1);
    }
    // Junto a sus bases, dentro de la zona
    let [a, b] = s.partida.as_ref().expect("la partida").bases;
    for (i, en) in [(0, a), (1, [a[0] + 1.5, a[1]]), (2, b)] {
        poner_en(&mut s, i, en);
        s.jugadores[i].lleva.shield = 0.0;
    }
    matar(&mut s, "p2", "p3");
    assert!(s.jugadores[1].abatido.is_some());
    s.ahora += 3000.0;
    pedir(
        &mut s,
        "team_revive",
        "p1",
        json!({ "targetId": "p2", "active": true }),
    );
    assert!(s.jugadores[0].reviviendo.is_some());
    ticks(&mut s, 20);
    let [dx, dz] = s.jugadores[0].acercado;
    assert!(js::hypot(&[dx, dz]) > 0.2 && dx > 0.0, "{dx}, {dz}");
    while s.jugadores[0].reviviendo.is_some() {
        ticks(&mut s, 1);
    }
    assert!(s.jugadores[1].abatido.is_none());
    assert_eq!(s.jugadores[1].hp, 40.0);
    assert_eq!(avisos(&mut s, "team_revived").len(), 1);
    ticks(&mut s, 60);
    assert_eq!(s.jugadores[0].acercado, [0.0; 2]);
}

#[test]
fn quien_muere_en_la_luna_del_rio_se_suelta_de_la_cabina() {
    let mut s = jugando(1, json!({ "practice": true, "mapId": "malecon_rio" }));
    let paseo = Paseo::entrar(1.0, 0.0, (0.0, 0.0, 0.0), 0.0, 0.0, 0.0);
    poner_en(&mut s, 0, [0.0, 0.0]);
    s.jugadores[0].cuerpo.riding_attraction = Some(paseo);
    s.danar(0, 999.0, Dano::de("storm"));
    assert!(!s.jugadores[0].vivo);
    assert!(s.jugadores[0].cuerpo.riding_attraction.is_none());
}
