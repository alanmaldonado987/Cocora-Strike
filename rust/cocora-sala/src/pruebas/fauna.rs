//! La fauna reacciona a quien se acerca y al ruido (`faunaReacciones.test.js`).

use super::*;
use crate::combate::Atacante;
use crate::fauna::Animo;
use cocora_math::js;
use cocora_rules::fauna::{especie, Especie};

fn sola() -> Sala {
    let mut s = jugando(1, json!({ "autoFillBots": false, "botCount": 0 }));
    s.fauna.clear();
    poner_en(&mut s, 0, [94.0, -150.0]);
    s
}

fn de(cual: &str) -> &'static Especie {
    especie(cual).expect("existe")
}

/// Un animal en calma a `lejos` metros de `p1`. Devuelve su lugar.
fn animal(s: &mut Sala, cual: &str, lejos: f64) -> usize {
    let c = &s.jugadores[0].cuerpo;
    let en = [c.x + lejos, c.y, c.z];
    s.crear_animal(de(cual), en, [0.5; 5]);
    let i = s.fauna.len() - 1;
    s.fauna[i].pose = "graze";
    i
}

/// Lo que nota ahora mismo.
fn notar(s: &mut Sala, i: usize) -> (Animo, &'static str) {
    let alerta = s.fauna[i].especie.alert_range.expect("se alerta");
    s.notar_a_alguien(i, alerta);
    (s.fauna[i].animo, s.fauna[i].pose)
}

#[test]
fn el_oso_se_alerta_al_acercarse_y_embiste_mas_cerca() {
    let mut s = sola();
    let e = de("bear");
    let (alerta, embiste) = (e.alert_range.unwrap(), e.charge_range.unwrap());
    let i = animal(&mut s, "bear", alerta + 5.0);
    assert_eq!(notar(&mut s, i), (Animo::Tranquilo, "graze"));
    let i = animal(&mut s, "bear", alerta - 2.0);
    assert_eq!(notar(&mut s, i), (Animo::Tranquilo, "alert"));
    let (a, p) = (&s.fauna[i].cuerpo, &s.jugadores[0].cuerpo);
    assert!(
        js::abs(js::atan2(p.x - a.x, p.z - a.z) - a.yaw) < 1e-6,
        "lo mira"
    );
    s.sacar_avisos();
    let i = animal(&mut s, "bear", embiste - 1.0);
    assert_eq!(notar(&mut s, i).0, Animo::Hostil);
    assert_eq!(s.fauna[i].blanco.as_deref(), Some("p1"));
    assert_eq!(avisos(&mut s, "wildlife_aggro").len(), 1);
}

#[test]
fn se_cansa_de_quien_se_queda_cerca_y_agachado_se_pasa_mas_cerca() {
    let mut s = sola();
    let e = de("jaguar");
    let i = animal(&mut s, "jaguar", e.alert_range.unwrap() - 2.0);
    assert_eq!(notar(&mut s, i).0, Animo::Tranquilo);
    s.ahora += e.alert_patience_ms.unwrap() + 10.0;
    assert_eq!(notar(&mut s, i).0, Animo::Hostil);

    s.jugadores[0].cuerpo.is_crouching = true;
    let i = animal(&mut s, "bear", de("bear").charge_range.unwrap() - 1.0);
    assert_eq!(notar(&mut s, i), (Animo::Tranquilo, "alert"));
}

#[test]
fn el_chiguiro_huye_y_la_danta_embiste_acorralada() {
    let mut s = sola();
    let i = animal(&mut s, "capybara", de("capybara").flee_range.unwrap() - 1.0);
    assert_eq!(notar(&mut s, i).0, Animo::Huye);
    let i = animal(&mut s, "tapir", de("tapir").charge_range.unwrap() - 1.0);
    assert_eq!(notar(&mut s, i).0, Animo::Hostil);
}

#[test]
fn un_disparo_enfurece_de_cerca_alerta_de_lejos_y_espanta_a_los_demas() {
    let mut s = sola();
    let oso = de("bear");
    let (oye, furia) = (oso.hear_range.unwrap(), oso.noise_aggro_range.unwrap());
    let todos = [
        ("bear", furia - 3.0),
        ("bear", oye - 3.0),
        ("bear", oye + 10.0),
        ("capybara", 40.0),
        ("tapir", 40.0),
    ]
    .map(|(cual, lejos)| animal(&mut s, cual, lejos));
    let c = &s.jugadores[0].cuerpo;
    let (en, quien) = ([c.x, c.z], Atacante::es(&s.jugadores[0]));
    s.oir_ruido(en, Some(&quien), 1.0);
    let quedan = todos.map(|i| (s.fauna[i].animo, s.fauna[i].pose));
    assert_eq!(quedan[0].0, Animo::Hostil);
    assert_eq!(quedan[1], (Animo::Tranquilo, "alert"));
    assert_eq!(quedan[2], (Animo::Tranquilo, "graze"));
    assert_eq!((quedan[3].0, quedan[4].0), (Animo::Huye, Animo::Huye));

    // Una explosión, al doble; y quien ya persigue no cambia de presa
    let i = animal(
        &mut s,
        "jaguar",
        de("jaguar").noise_aggro_range.unwrap() * 2.0 - 3.0,
    );
    s.oir_ruido(en, Some(&quien), 2.0);
    assert_eq!(s.fauna[i].animo, Animo::Hostil);
    s.fauna[i].blanco = Some("otro".into());
    s.oir_ruido(en, Some(&quien), 2.0);
    assert_eq!(s.fauna[i].blanco.as_deref(), Some("otro"));
}

#[test]
fn con_la_partida_terminada_no_se_fija_en_nadie() {
    let mut s = sola();
    let i = animal(&mut s, "bear", de("bear").charge_range.unwrap() - 1.0);
    s.fase = crate::sala::Fase::Terminada;
    s.avanzar_fauna();
    assert_eq!(s.fauna[i].animo, Animo::Tranquilo);
}
