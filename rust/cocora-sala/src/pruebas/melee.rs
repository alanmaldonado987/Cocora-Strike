//! Cuerpo a cuerpo (`melee.test.js`): la cadena de tres golpes, ir a puños, lanzar el arma blanca y el empujón del remate.

use super::*;
use cocora_math::js;
use cocora_rules::arma::arma;
use cocora_rules::datos::{MELEE_HANDS, PERFIL_HOJA, PERFIL_PUNOS};
use cocora_rules::melee::dano_lanzada;

/// Un campo abierto de 10 m del Valle.
const CAMPO: [f64; 2] = [94.0, -150.0];

/// `p1` mira a +Z y tiene a `p2` a `lejos` metros. Los dos a puño limpio o con su arma blanca.
fn frente_a_frente(lejos: f64) -> Sala {
    let mut s = jugando(2, json!({ "autoFillBots": false, "botCount": 0 }));
    s.botin.clear();
    poner_en(&mut s, 0, CAMPO);
    poner_en(&mut s, 1, [CAMPO[0], CAMPO[1] + lejos]);
    for p in s.jugadores.values_mut() {
        p.cuerpo.yaw = 0.0;
        p.lleva.equipped = "fists";
        p.arma_lista = 0.0;
    }
    s
}

/// De los ojos de `p1` al pecho de `p2`.
fn al_pecho(s: &Sala) -> Value {
    let (a, b) = (&s.jugadores[0], &s.jugadores[1].cuerpo);
    let c = &a.cuerpo;
    let (dy, dz) = (b.y + 1.1 - c.y - a.ojos(), b.z - c.z);
    let l = js::hypot(&[dy, dz]);
    json!({ "x": 0.0, "y": dy / l, "z": dz / l })
}

/// Un golpe de `p1`, `espera` ms después del anterior. Devuelve lo que le quitó a `p2`.
fn golpe(s: &mut Sala, espera: f64) -> f64 {
    s.ahora += espera;
    s.jugadores[1].hp = 1000.0;
    s.jugadores[1].vivo = true;
    let (dir, p) = (al_pecho(s), &s.jugadores[0]);
    let origen = json!({ "x": p.cuerpo.x, "y": p.cuerpo.y + p.ojos(), "z": p.cuerpo.z });
    let datos = json!({ "origin": origen, "dir": dir, "viewTime": s.ahora, "cookMs": 0 });
    pedir(s, "player_shoot", "p1", datos);
    1000.0 - s.jugadores[1].hp
}

fn filo(s: &Sala) -> &'static str {
    s.jugadores[0].lleva.weapon_skins.get("fists").expect("uno")
}

#[test]
fn tres_golpes_seguidos_pegan_mas_y_el_cuarto_vuelve_a_empezar() {
    let mut s = frente_a_frente(1.6);
    s.sacar_avisos();
    let golpes = [0.0, 440.0, 440.0, 720.0].map(|e| golpe(&mut s, e));
    let base = arma("fists").expect("los puños").damage;
    assert_eq!(
        golpes,
        [base, js::round(base * 1.1), js::round(base * 1.6), base]
    );
    let pasos: Vec<_> = { avisos(&mut s, "shot_fired").iter() }
        .map(|d| d["combo"].as_f64())
        .collect();
    assert_eq!(pasos, [0.0, 1.0, 2.0, 0.0].map(Some));
    // Tras el remate la espera es más larga que la de un golpe
    golpe(&mut s, 440.0);
    golpe(&mut s, 440.0);
    assert_eq!(golpe(&mut s, 450.0), 0.0);
}

#[test]
fn el_remate_empuja_y_los_golpes_anteriores_no() {
    let mut s = frente_a_frente(1.6);
    let empujones = [0.0, 440.0, 440.0].map(|e| {
        let c = &mut s.jugadores[1].cuerpo;
        (c.vx, c.vz) = (0.0, 0.0);
        golpe(&mut s, e);
        s.jugadores[1].cuerpo.vz
    });
    assert_eq!(empujones[..2], [0.0, 0.0]);
    assert!(js::abs(empujones[2] - PERFIL_HOJA.knockback) < 1e-6);
}

#[test]
fn a_un_bot_lo_desliza_la_sala_y_a_quien_va_cuerpo_a_tierra_no() {
    let mut s = frente_a_frente(1.6);
    s.jugadores[1].es_bot = true;
    let z = s.jugadores[1].cuerpo.z;
    let de = crate::combate::Atacante::es(&s.jugadores[0]);
    s.empujar(1, &de, PERFIL_PUNOS.knockback);
    for _ in 0..30 {
        s.avanzar_empujados();
    }
    let movido = s.jugadores[1].cuerpo.z - z;
    assert!(movido > 0.5 && movido < 1.4, "{movido}");
    assert!(s.empujados.is_empty(), "al pararse deja de moverlo");

    s.jugadores[1].cuerpo.is_prone = true;
    s.empujar(1, &de, 10.0);
    assert!(s.empujados.is_empty());
}

#[test]
fn a_punos_pega_menos_y_al_volver_a_pedirlo_saca_su_arma() {
    let mut s = frente_a_frente(1.4);
    let suya = filo(&s);
    pedir(&mut s, "player_melee_hands", "p1", json!({ "hands": true }));
    assert_eq!(
        (filo(&s), s.jugadores[0].guardada),
        (MELEE_HANDS, Some(suya))
    );
    assert_eq!(golpe(&mut s, 0.0), 0.0, "aún la está guardando");
    assert_eq!(golpe(&mut s, 300.0), PERFIL_PUNOS.damage);
    pedir(
        &mut s,
        "player_melee_hands",
        "p1",
        json!({ "hands": false }),
    );
    assert_eq!((filo(&s), s.jugadores[0].guardada), (suya, None));
}

#[test]
fn lanzar_el_arma_hiere_y_la_deja_en_el_suelo_para_recogerla() {
    let mut s = frente_a_frente(8.0);
    let suya = filo(&s);
    let dir = al_pecho(&s);
    s.sacar_avisos();
    pedir(
        &mut s,
        "player_throw_melee",
        "p1",
        json!({ "dir": dir.clone() }),
    );
    assert_eq!(filo(&s), MELEE_HANDS);
    pedir(
        &mut s,
        "player_melee_hands",
        "p1",
        json!({ "hands": false }),
    );
    assert_eq!(filo(&s), MELEE_HANDS, "no hay arma que sacar");
    s.ahora += 2000.0;
    pedir(&mut s, "player_throw_melee", "p1", json!({ "dir": dir }));
    assert_eq!(s.filos.len(), 1, "a puños no se lanza nada");
    for _ in 0..40 {
        s.ahora += TICK;
        s.avanzar_filos();
    }
    assert!(s.filos.is_empty());
    assert_eq!(100.0 - s.jugadores[1].hp, dano_lanzada(Some(suya)));
    let cayo = &avisos(&mut s, "melee_landed")[0];
    assert_eq!(cayo["hit"], "body");
    let objeto = cayo["lootId"].as_str().expect("queda en el suelo");
    let o = &s.botin[objeto];
    assert_eq!((o.tipo, o.variante), ("melee", Some(suya)));
    let en = [o.x, o.z];
    poner_en(&mut s, 0, en);
    pedir(&mut s, "player_pickup", "p1", json!({ "lootId": objeto }));
    assert_eq!(filo(&s), suya);
}

#[test]
fn la_que_no_da_en_nadie_cae_al_suelo() {
    let mut s = frente_a_frente(8.0);
    s.jugadores[1].cuerpo.x += 40.0;
    let dir = json!({ "x": 0, "y": 0, "z": 1 });
    pedir(&mut s, "player_throw_melee", "p1", json!({ "dir": dir }));
    for _ in 0..120 {
        s.ahora += TICK;
        s.avanzar_filos();
    }
    let cayo = &avisos(&mut s, "melee_landed")[0];
    assert_eq!(cayo["hit"], "world");
    assert!(s
        .botin
        .contains_key(cayo["lootId"].as_str().expect("queda")));
    assert_eq!(s.jugadores[1].hp, 100.0);
}

#[test]
fn una_partida_nueva_devuelve_el_arma_guardada_o_lanzada() {
    let mut s = frente_a_frente(8.0);
    let suya = filo(&s);
    let p = &mut s.jugadores[0];
    p.lleva.weapon_skins.poner("fists", MELEE_HANDS);
    p.guardada = Some(suya);
    p.recuperar_el_filo();
    assert_eq!(filo(&s), suya);
    let p = &mut s.jugadores[0];
    p.lleva.weapon_skins.poner("fists", MELEE_HANDS);
    p.recuperar_el_filo();
    assert_ne!(filo(&s), MELEE_HANDS);
}
