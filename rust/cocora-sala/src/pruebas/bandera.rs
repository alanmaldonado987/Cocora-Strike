//! El modo Captura la bandera (`bandera.rs`): robar, entregar, soltar y devolver, y cómo termina la partida.

use super::{avisos, lugar, pedir, poner, sala_de_espera, ticks};
use crate::bandera::{Banderas, Estado};
use crate::combate::{Atacante, Dano};
use crate::equipos::Tipo;
use crate::sala::Fase;
use crate::Sala;
use cocora_rules::datos::{CTF_PICKUP_RADIUS, RESPAWN_DELAY_MS};
use cocora_rules::equipos::Bando;
use serde_json::{json, Value};

const A: usize = Bando::A as usize;
const B: usize = Bando::B as usize;

/// `p1` en la escuadra A y `p2` en la B, sin bots, ya jugando y con los avisos del inicio sacados.
fn partida(config: Value) -> Sala {
    let mut s = sala_de_espera(2);
    let mut config = config;
    config["fillBots"] = json!(false);
    pedir(&mut s, "set_ctf_config", "p1", json!({ "config": config }));
    pedir(&mut s, "set_team", "p1", json!({ "team": "A" }));
    pedir(&mut s, "set_team", "p2", json!({ "team": "B" }));
    pedir(&mut s, "start_game", "p1", json!({ "ctf": true }));
    s.sacar_avisos();
    s
}

fn banderas(s: &Sala) -> &Banderas {
    match &s.partida.as_ref().expect("sin partida").tipo {
        Tipo::Bandera(b) => b,
        _ => panic!("no es una partida de banderas"),
    }
}

fn estado(s: &Sala, bando: usize) -> Estado {
    banderas(s).de[bando].estado.clone()
}

fn base(s: &Sala, bando: usize) -> [f64; 3] {
    banderas(s).de[bando].base
}

fn capturas(s: &Sala) -> [f64; 2] {
    s.partida.as_ref().expect("sin partida").puntos
}

/// `id` de pie en `sitio`, y un tick para que la sala lo vea ahí.
fn llevar(s: &mut Sala, id: &str, sitio: [f64; 3]) {
    let i = lugar(s, id);
    poner(s, i, sitio);
    ticks(s, 1);
}

fn matar(s: &mut Sala, a: &str, de: &str) {
    let atacante = Atacante::es(&s.jugadores[lugar(s, de)]);
    let i = lugar(s, a);
    let d = Dano {
        atacante: Some(atacante),
        ..Dano::de("pistol")
    };
    s.danar(i, 1000.0, d);
}

/// Lo que le pasó a las banderas desde la última vez: `(bandera, acción)`.
fn sucesos(s: &mut Sala) -> Vec<(String, String)> {
    let txt = |v: &Value| v.as_str().unwrap_or_default().to_string();
    let todos = avisos(s, "ctf_flag");
    todos
        .iter()
        .map(|a| (txt(&a["flag"]), txt(&a["action"])))
        .collect()
}

#[test]
fn empieza_con_cada_bandera_en_su_base_y_nadie_toma_la_suya() {
    let mut s = partida(json!({}));
    assert_eq!(s.fase, Fase::Jugando);
    assert_eq!(s.jugadores["p1"].bando, Some(Bando::A));
    assert_eq!(s.jugadores["p2"].bando, Some(Bando::B));
    // Cada quien sale junto a su bandera: no la recoge
    let suya = base(&s, A);
    llevar(&mut s, "p1", suya);
    ticks(&mut s, 5);
    assert_eq!(estado(&s, A), Estado::EnBase);
    assert_eq!(estado(&s, B), Estado::EnBase);
    assert!(sucesos(&mut s).is_empty());
    let marcador = s.marcador();
    assert_eq!(marcador["kind"], "ctf");
    assert_eq!(marcador["flags"]["A"]["state"], "base");
    assert_eq!(
        marcador["flags"]["B"]["x"],
        marcador["flags"]["B"]["base"]["x"]
    );
}

#[test]
fn robar_la_bandera_y_llevarla_a_la_base_propia_da_una_captura() {
    let mut s = partida(json!({ "capturesToWin": 3 }));
    let (casa, ajena) = (base(&s, A), base(&s, B));
    // p2 se quita de su base: si no, nada le impide estar ahí, pero no estorba a la prueba
    llevar(&mut s, "p2", [ajena[0] + 20.0, ajena[1], ajena[2]]);
    // A un paso de más no la alcanza
    llevar(
        &mut s,
        "p1",
        [ajena[0] + CTF_PICKUP_RADIUS + 0.5, ajena[1], ajena[2]],
    );
    assert_eq!(estado(&s, B), Estado::EnBase);
    llevar(&mut s, "p1", ajena);
    assert!(matches!(estado(&s, B), Estado::Llevada { por, .. } if por == "p1"));
    assert_eq!(sucesos(&mut s), [("B".to_string(), "taken".to_string())]);
    assert_eq!(s.marcador()["flags"]["B"]["carrier"], "p1");

    llevar(&mut s, "p1", casa);
    assert_eq!(estado(&s, B), Estado::EnBase);
    assert_eq!(capturas(&s), [1.0, 0.0]);
    assert_eq!(sucesos(&mut s), [("B".to_string(), "captured".to_string())]);
    assert_eq!(s.fase, Fase::Jugando);
}

#[test]
fn no_se_entrega_mientras_la_bandera_propia_no_este_en_casa() {
    let mut s = partida(json!({}));
    let (casa_a, casa_b) = (base(&s, A), base(&s, B));
    // Cada uno roba la del otro
    llevar(&mut s, "p1", casa_b);
    llevar(&mut s, "p2", casa_a);
    assert!(matches!(estado(&s, A), Estado::Llevada { .. }));
    assert!(matches!(estado(&s, B), Estado::Llevada { .. }));
    // p1 llega a su base con la bandera, pero la suya no está
    llevar(&mut s, "p1", casa_a);
    ticks(&mut s, 3);
    assert_eq!(capturas(&s), [0.0, 0.0]);
    assert!(matches!(estado(&s, B), Estado::Llevada { .. }));
}

#[test]
fn quien_la_lleva_la_suelta_al_caer_y_un_companero_la_devuelve() {
    let mut s = partida(json!({}));
    let (casa_a, casa_b) = (base(&s, A), base(&s, B));
    llevar(&mut s, "p1", casa_b);
    let medio = [casa_b[0], casa_b[1], (casa_a[2] + casa_b[2]) / 2.0];
    llevar(&mut s, "p2", [medio[0] + 15.0, medio[1], medio[2]]);
    llevar(&mut s, "p1", medio);
    s.sacar_avisos();
    // Donde quedó de pie (el mapa pudo correrlo de un objeto)
    let c = &s.jugadores["p1"].cuerpo;
    let cayo_en = [c.x, c.z];
    matar(&mut s, "p1", "p2");
    ticks(&mut s, 1);
    let Estado::Caida { en, .. } = estado(&s, B) else {
        panic!("no cayó: {:?}", estado(&s, B));
    };
    assert_eq!([en[0], en[2]], cayo_en);
    assert_eq!(sucesos(&mut s), [("B".to_string(), "dropped".to_string())]);
    assert_eq!(s.marcador()["flags"]["B"]["state"], "dropped");
    // Las bajas no son puntos en este modo
    assert_eq!(capturas(&s), [0.0, 0.0]);

    // Uno de los suyos la toca y vuelve a la base
    llevar(&mut s, "p2", en);
    assert_eq!(estado(&s, B), Estado::EnBase);
    assert_eq!(sucesos(&mut s), [("B".to_string(), "returned".to_string())]);
}

#[test]
fn la_bandera_caida_vuelve_sola_y_un_rival_puede_recogerla_antes() {
    let mut s = partida(json!({ "returnSec": 10 }));
    let casa_b = base(&s, B);
    let lejos = [casa_b[0] + 20.0, casa_b[1], casa_b[2] - 20.0];
    llevar(&mut s, "p2", [casa_b[0] - 20.0, casa_b[1], casa_b[2]]);
    llevar(&mut s, "p1", casa_b);
    llevar(&mut s, "p1", lejos);
    matar(&mut s, "p1", "p2");
    ticks(&mut s, 1);
    assert!(matches!(estado(&s, B), Estado::Caida { .. }));
    // p1 reaparece y la recoge otra vez antes de que vuelva
    ticks(&mut s, (RESPAWN_DELAY_MS / 50.0) as usize + 2);
    assert!(s.jugadores["p1"].vivo);
    llevar(&mut s, "p1", lejos);
    assert!(matches!(estado(&s, B), Estado::Llevada { por, .. } if por == "p1"));
    // La vuelve a perder, y esta vez nadie la toca: a los 10 s está en su base
    matar(&mut s, "p1", "p2");
    ticks(&mut s, 1);
    s.sacar_avisos();
    // Que no reaparezca mientras tanto: podría salir junto a la bandera
    let espera = s.ahora + 60_000.0;
    let partida = s.partida.as_mut().expect("sin partida");
    partida.reaparecen.insert("p1".to_string(), espera);
    ticks(&mut s, 197);
    assert!(matches!(estado(&s, B), Estado::Caida { .. }));
    ticks(&mut s, 4);
    assert_eq!(estado(&s, B), Estado::EnBase);
    assert_eq!(sucesos(&mut s), [("B".to_string(), "returned".to_string())]);
}

#[test]
fn con_las_capturas_pedidas_se_acaba_la_partida_y_gana_esa_escuadra() {
    let mut s = partida(json!({ "capturesToWin": 1 }));
    let (casa_a, casa_b) = (base(&s, A), base(&s, B));
    llevar(&mut s, "p2", [casa_b[0] + 20.0, casa_b[1], casa_b[2]]);
    llevar(&mut s, "p1", casa_b);
    llevar(&mut s, "p1", casa_a);
    let fin = avisos(&mut s, "game_over").pop().expect("terminó");
    assert_eq!(fin["teams"]["kind"], "ctf");
    assert_eq!(fin["teams"]["winner"], "A");
    assert_eq!(fin["teams"]["score"]["A"], 1.0);
    assert_eq!(fin["winnerName"], "Escuadra Amarillo");
}

#[test]
fn al_acabarse_el_tiempo_gana_quien_tenga_mas_capturas() {
    let mut s = partida(json!({ "capturesToWin": 7, "durationSec": 300 }));
    let (casa_a, casa_b) = (base(&s, A), base(&s, B));
    llevar(&mut s, "p1", [casa_a[0] + 20.0, casa_a[1], casa_a[2]]);
    llevar(&mut s, "p2", casa_a);
    llevar(&mut s, "p2", casa_b);
    assert_eq!(capturas(&s), [0.0, 1.0]);
    s.sacar_avisos();
    s.partida.as_mut().expect("sin partida").acaba_en = s.ahora;
    ticks(&mut s, 1);
    let fin = avisos(&mut s, "game_over").pop().expect("terminó");
    assert_eq!(fin["teams"]["winner"], "B");
}

#[test]
fn la_configuracion_viaja_en_la_sala_y_solo_acepta_sus_opciones() {
    let mut s = sala_de_espera(1);
    let config = json!({ "capturesToWin": 5, "returnSec": 30, "mapId": "carguero", "teamSize": 9 });
    pedir(&mut s, "set_ctf_config", "p1", json!({ "config": config }));
    let c = s.config_bandera;
    assert_eq!(
        (c.captures_to_win, c.return_sec, c.map_id),
        (5.0, 30.0, "carguero")
    );
    assert_eq!(c.team_size, 4.0);
    let sala = avisos(&mut s, "lobby_state").pop().expect("avisó");
    assert_eq!(sala["ctfConfig"]["capturesToWin"], 5.0);
}

#[test]
fn se_juega_en_el_carguero_con_las_banderas_en_sitios_donde_se_puede_parar() {
    let mut s = partida(json!({ "mapId": "carguero" }));
    assert_eq!(s.map_id, "carguero");
    let (casa_a, casa_b) = (base(&s, A), base(&s, B));
    llevar(&mut s, "p2", [casa_b[0], casa_b[1], casa_b[2] - 12.0]);
    llevar(&mut s, "p1", casa_b);
    ticks(&mut s, 10);
    // De pie en la base rival, sin que el mapa lo saque de ahí, y con la bandera
    let c = &s.jugadores["p1"].cuerpo;
    let corrido = ((c.x - casa_b[0]).powi(2) + (c.z - casa_b[2]).powi(2)).sqrt();
    assert!(corrido < 0.5, "el mapa lo corrió {corrido} m");
    assert!(
        (c.y - casa_b[1]).abs() < 0.3,
        "quedó a otra altura: {} y {}",
        c.y,
        casa_b[1]
    );
    assert!(matches!(estado(&s, B), Estado::Llevada { .. }));
    llevar(&mut s, "p1", casa_a);
    assert_eq!(capturas(&s), [1.0, 0.0]);
}

#[test]
fn los_bots_van_por_la_bandera_del_rival() {
    for mapa in ["pueblo_atomico", "carguero"] {
        let mut s = sala_de_espera(1);
        let config = json!({ "mapId": mapa, "teamSize": 4, "fillBots": true, "capturesToWin": 7 });
        pedir(&mut s, "set_ctf_config", "p1", json!({ "config": config }));
        pedir(&mut s, "start_game", "p1", json!({ "ctf": true }));
        s.jugadores["p1"].dios = true;
        s.sacar_avisos();
        // Dos minutos de partida
        let mut tomadas = 0;
        for _ in 0..120 {
            ticks(&mut s, 20);
            let pasos = sucesos(&mut s);
            tomadas += pasos.iter().filter(|(_, que)| que == "taken").count();
        }
        assert!(tomadas > 0, "en {mapa} ningún bot tomó una bandera");
    }
}
