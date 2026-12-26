//! La vida y el cargador de un rival solo le llegan a quien lo tiene cerca (`vidaCercana.test.js`).

use super::*;
use crate::aviso::{Aviso, Para};
use crate::combate::{Atacante, Dano};
use cocora_rules::equipos::Bando;
use cocora_rules::proteccion::SHIELD_MAX;

/// `p1` y `p2` a 10 m; `p3`, a 300 m de los dos.
fn tres() -> Sala {
    let mut s = jugando(3, json!({ "autoFillBots": false, "botCount": 0 }));
    for (i, x) in [0.0, 10.0, 300.0].into_iter().enumerate() {
        poner(&mut s, i, [x, 20.0, 0.0]);
    }
    s.sacar_avisos();
    s
}

/// Lo que recibió `id` de un tipo de aviso.
fn recibio(todos: &[Aviso], id: &str, nombre: &str) -> Vec<Value> {
    let le_llega = |a: &&Aviso| match &a.para {
        Para::Todos => true,
        Para::Uno(x) => x == id,
        Para::Estos(ids) => ids.iter().any(|x| x == id),
        Para::Menos(ids) => ids.iter().all(|x| x != id),
    };
    let suyos = todos.iter().filter(|a| a.nombre == nombre).filter(le_llega);
    suyos.map(|a| a.datos.clone()).collect()
}

/// A quiénes ve `id` en su último `near_state`.
fn ve_a(s: &mut Sala, id: &str) -> Option<Value> {
    s.mandar_lo_privado(false);
    recibio(&s.sacar_avisos(), id, "near_state").pop()
}

fn ids(v: &Value) -> Vec<&str> {
    let mut ids: Vec<_> = v.as_object().expect("por id").keys().collect();
    ids.sort();
    ids.into_iter().map(String::as_str).collect()
}

#[test]
fn cada_uno_recibe_la_suya_y_la_del_rival_cercano() {
    let mut s = tres();
    s.jugadores[1].hp = 37.0;
    s.jugadores[1].blindaje = 55.0;
    s.jugadores[1].lleva.shield = 33.0;
    let suyo = ve_a(&mut s, "p1").expect("cambió");
    assert_eq!(ids(&suyo), ["p1", "p2"]);
    let [hp, _mag, chaleco, escudo] = [0, 1, 2, 3].map(|k| suyo["p2"][k].as_f64());
    assert_eq!([hp, chaleco, escudo], [37.0, 55.0, 33.0].map(Some));
    assert_eq!(ve_a(&mut s, "p1"), None, "sin cambios no se repite");

    s.jugadores[2].cuerpo.x = 49.0;
    assert_eq!(ids(&ve_a(&mut s, "p3").expect("se acercó")), ["p2", "p3"]);
    s.jugadores[2].cuerpo.x = 300.0;
    assert_eq!(ids(&ve_a(&mut s, "p3").expect("se alejó")), ["p3"]);
}

#[test]
fn el_companero_se_ve_de_lejos_y_el_muerto_ve_a_todos() {
    let mut s = tres();
    s.jugadores[0].bando = Some(Bando::A);
    s.jugadores[2].bando = Some(Bando::A);
    assert_eq!(ids(&ve_a(&mut s, "p3").expect("cambió")), ["p1", "p3"]);
    s.jugadores[2].bando = None;
    s.jugadores[2].vivo = false;
    assert_eq!(
        ids(&ve_a(&mut s, "p3").expect("cambió")),
        ["p1", "p2", "p3"]
    );
}

#[test]
fn el_golpe_le_cuenta_la_vida_solo_a_quien_le_toca() {
    let mut s = tres();
    s.jugadores[1].lleva.shield = 0.0;
    let golpe = |s: &mut Sala, de: usize| {
        let mut d = Dano::de("pistol");
        d.atacante = Some(Atacante::es(&s.jugadores[de]));
        s.danar(1, 10.0, d);
        s.sacar_avisos()
    };
    // De lejos, quien pegó sí la sabe
    let todos = golpe(&mut s, 2);
    for id in ["p1", "p2", "p3"] {
        let d = &recibio(&todos, id, "player_damaged")[0];
        assert_eq!(
            (d["hp"].as_f64(), d["hpBefore"].as_f64()),
            (Some(90.0), Some(100.0))
        );
    }
    let todos = golpe(&mut s, 0);
    let lejos = recibio(&todos, "p3", "player_damaged");
    assert_eq!(lejos.len(), 1, "se entera del golpe");
    assert_eq!(lejos[0]["damage"].as_f64(), Some(10.0));
    for clave in ["hp", "hpBefore", "armor", "shield"] {
        assert!(lejos[0].get(clave).is_none(), "{clave}");
    }
}

#[test]
fn al_eliminado_le_llega_la_vida_de_quien_lo_elimino() {
    let mut s = tres();
    s.jugadores[2].hp = 64.0;
    let mut d = Dano::de("pistol");
    d.atacante = Some(Atacante::es(&s.jugadores[2]));
    s.danar(1, 500.0, d);
    let todos = s.sacar_avisos();
    let vida = |id| recibio(&todos, id, "player_eliminated")[0]["killerHp"].as_f64();
    assert_eq!((vida("p2"), vida("p1")), (Some(64.0), None));
}

#[test]
fn a_toda_la_sala_solo_va_si_lleva_escudo() {
    let mut s = tres();
    s.jugadores[1].lleva.shield = 33.0;
    s.contar_a_quien_mira("p3");
    s.avisar_inicio();
    let inicio = recibio(&s.sacar_avisos(), "p3", "game_started");
    let de = |id: &str| inicio.last().expect("empezó")["players"][id].clone();
    assert_eq!(de("p2")["shield"].as_f64(), Some(SHIELD_MAX));
    assert_eq!(de("p1")["shield"].as_f64(), Some(0.0));
    for clave in ["hp", "mag", "armor"] {
        assert!(de("p2").get(clave).is_none(), "{clave}");
    }
}
