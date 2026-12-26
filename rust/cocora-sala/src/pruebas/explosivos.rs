//! Claymore y C4 (`placedExplosives.test.js`).

use super::*;
use crate::explosivos::LANZABLE;
use cocora_math::js;
use cocora_rules::colocados::ORPHAN_C4_MS;
use std::f64::consts::PI;

const CLAYMORE: &str = "glb:landmine";
const C4: &str = "v2:bomba-mochila";
/// Un claro plano, sin agua ni nada con qué chocar, del Valle de estas partidas.
const CLARO: [f64; 2] = [-225.0, 235.0];

/// `p1` en el claro con esos lanzables en la mano desde hace rato, y un bot quieto si se pide.
fn con(tipo: &'static str, cuantos: f64, bots: usize) -> Sala {
    let mut s = jugando(
        1,
        json!({ "autoFillBots": bots > 0, "botCount": bots, "botDifficulty": "easy" }),
    );
    poner_en(&mut s, 0, CLARO);
    dar(&mut s, tipo, cuantos);
    s
}

fn dar(s: &mut Sala, tipo: &'static str, cuantos: f64) {
    let l = &mut s.jugadores[0].lleva;
    l.throwables.poner(tipo, cuantos);
    l.weapon_skins.poner(LANZABLE, tipo);
    l.armas.get_mut(LANZABLE).expect("la ranura").unlocked = true;
    l.equipped = LANZABLE;
    s.jugadores[0].empunada_en = 0.0;
}

/// Lanza lo que lleva `p1`, desde los ojos.
fn lanzar(s: &mut Sala, dir: V3) {
    let c = &s.jugadores[0].cuerpo;
    let ojos = [c.x, c.y + 1.6, c.z];
    assert!(s.lanzar_explosivo(0, ojos, dir, None, 0.0));
}

/// Al suelo, unos 0,75 m adelante.
fn al_suelo() -> V3 {
    let l = js::hypot(&[0.45, 1.0]);
    [0.45 / l, -1.0 / l, 0.0]
}

/// Solo los explosivos, a esa hora.
fn avanzar(s: &mut Sala, a_las: f64) {
    s.ahora = a_las;
    s.avanzar_explosivos();
}

fn correr(s: &mut Sala, ms: f64) {
    let hasta = s.ahora + ms;
    while s.ahora < hasta {
        avanzar(s, s.ahora + TICK);
    }
}

fn puestos(s: &Sala, dueno: &str) -> Vec<u64> {
    let suyos = s.proyectiles.iter();
    let suyos = suyos.filter(|(_, p)| p.puesto.is_some() && p.dueno == dueno);
    suyos.map(|(&id, _)| id).collect()
}

#[test]
fn el_c4_de_un_muerto_dura_un_rato_y_el_de_quien_se_fue_se_quita() {
    let mut s = con(C4, 2.0, 0);
    lanzar(&mut s, al_suelo());
    let id = puestos(&s, "p1")[0];
    s.jugadores[0].vivo = false;
    let murio = HORA + 100.0;
    avanzar(&mut s, murio);
    pedir(&mut s, "player_detonate", "p1", Value::Null);
    assert_eq!(
        s.proyectiles[&id].estalla,
        f64::INFINITY,
        "un muerto no detona"
    );
    avanzar(&mut s, murio + ORPHAN_C4_MS - 1000.0);
    assert!(s.proyectiles.contains_key(&id), "sigue un rato");
    avanzar(&mut s, murio + ORPHAN_C4_MS + 500.0);
    assert!(!s.proyectiles.contains_key(&id), "desaparece");

    s.jugadores[0].vivo = true;
    lanzar(&mut s, al_suelo());
    assert_eq!(puestos(&s, "p1").len(), 1);
    s.jugadores.shift_remove("p1");
    correr(&mut s, TICK);
    assert!(s.proyectiles.is_empty(), "salió de la partida");
}

#[test]
fn el_c4_huerfano_vuelve_a_contar_si_el_dueno_revive() {
    let mut s = con(C4, 1.0, 0);
    lanzar(&mut s, al_suelo());
    let id = puestos(&s, "p1")[0];
    for vivo in [false, true, false] {
        s.jugadores[0].vivo = vivo;
        correr(&mut s, ORPHAN_C4_MS - 1000.0);
        assert!(s.proyectiles.contains_key(&id));
    }
}

#[test]
fn el_detonador_estalla_solo_lo_suyo_y_pide_tenerlo_en_la_mano() {
    let mut s = con(C4, 3.0, 1);
    poner_en(&mut s, 1, [40.0, 40.0]);
    for n in 0..2 {
        poner_en(&mut s, 0, [CLARO[0], CLARO[1] + f64::from(n) * 2.0]);
        s.ahora = HORA + f64::from(n) * 600.0;
        lanzar(&mut s, al_suelo());
    }
    // La de otro, que cae y se pega al suelo
    let y = mapa(&mut s).terreno(CLARO[0] - 20.0, CLARO[1]) + 0.05;
    let ajena = s.crear_proyectil(C4, 1, [CLARO[0] - 20.0, y, CLARO[1]], [0.0; 3], None);
    s.proyectiles[&ajena].pegajoso = true;
    s.jugadores[1].ia = None;
    correr(&mut s, 200.0);
    assert_eq!((puestos(&s, "p1").len(), s.proyectiles.len()), (2, 3));
    poner_en(&mut s, 0, [CLARO[0] - 15.0, CLARO[1] + 10.0]);
    s.sacar_avisos();

    // Recién sacado, todavía no
    s.jugadores[0].empunada_en = s.ahora;
    pedir(&mut s, "player_detonate", "p1", Value::Null);
    assert!(avisos(&mut s, "explosive_detonator").is_empty());
    // Con otra cosa en la mano, tampoco
    s.jugadores[0].empunada_en = 0.0;
    s.jugadores[0].lleva.equipped = "fists";
    pedir(&mut s, "player_detonate", "p1", Value::Null);
    assert!(avisos(&mut s, "explosive_detonator").is_empty());

    s.jugadores[0].lleva.equipped = LANZABLE;
    pedir(&mut s, "player_detonate", "p1", Value::Null);
    assert_eq!(puestos(&s, "p1").len(), 2, "con el retardo del radio");
    let oyen = avisos(&mut s, "explosive_detonator");
    assert_eq!(oyen, [json!({ "playerId": "p1" })]);
    correr(&mut s, 600.0);
    assert!(puestos(&s, "p1").is_empty(), "las dos estallaron");
    assert_eq!(avisos(&mut s, "explosion").len(), 2);
    assert!(s.proyectiles.contains_key(&ajena), "la del otro sigue");
}

#[test]
fn con_una_carga_pegada_la_ranura_cerrada_se_abre_otra_vez_con_el_c4() {
    let mut s = con(C4, 1.0, 0);
    let y = mapa(&mut s).terreno(CLARO[0], CLARO[1]) + 1.0;
    let id = s.crear_proyectil(C4, 0, [CLARO[0], y, CLARO[1]], [0.0; 3], None);
    s.proyectiles[&id].pegajoso = true;
    let l = &mut s.jugadores[0].lleva;
    l.armas.get_mut(LANZABLE).expect("la ranura").unlocked = false;
    l.weapon_skins.poner(LANZABLE, CLAYMORE);
    correr(&mut s, 1000.0);
    assert_eq!(puestos(&s, "p1"), [id], "pegada al suelo");
    let l = &mut s.jugadores[0].lleva;
    assert_eq!(l.weapon_skins.get(LANZABLE), Some(C4));
    assert!(l.armas.get_mut(LANZABLE).expect("la ranura").unlocked);
}

#[test]
fn a_la_claymore_la_activa_un_vehiculo_con_un_enemigo_y_no_el_del_dueno() {
    let mut s = con(CLAYMORE, 2.0, 1);
    poner_en(&mut s, 1, [40.0, 40.0]);
    s.jugadores[0].cuerpo.yaw = PI / 2.0;
    lanzar(&mut s, [1.0, 0.0, 0.0]);
    let id = puestos(&s, "p1")[0];
    correr(&mut s, 1700.0);
    let x = s.proyectiles[&id].pos[0] + 2.0;
    let y = mapa(&mut s).terreno(x, CLARO[1]);
    let v = { s.vehiculos.values() }
        .position(|v| v.tipo.id == "hummer")
        .expect("un hummer");
    let bot = s.jugadores[1].id.clone();
    for (asiento, quien, estalla) in [(0, "p1".to_string(), false), (1, bot, true)] {
        s.vehiculos[v].ocupantes.fill(None);
        s.vehiculos[v].ocupantes[asiento] = Some(quien);
        for dz in [2.5, -2.5] {
            let c = &mut s.vehiculos[v].cuerpo;
            (c.x, c.y, c.z) = (x, y, CLARO[1] + dz);
            (c.heading, c.pitch, c.roll) = (0.0, 0.0, 0.0);
            correr(&mut s, TICK);
        }
        assert_eq!(
            !s.proyectiles.contains_key(&id),
            estalla,
            "asiento {asiento}"
        );
    }
}
