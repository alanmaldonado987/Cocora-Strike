//! Drones contra personas, balas, la Claymore y el Javelin (`drones.test.js`, `integracionEstructuras.test.js`).

use super::*;
use crate::drones::Dron;
use cocora_math::js;
use cocora_rules::arma::{arma, explosivo};
use cocora_rules::dron::TipoDron;

/// Un campo abierto de 10 m del Valle de estas partidas.
const CAMPO: [f64; 2] = [94.0, -150.0];

fn en_el_campo(personas: usize) -> Sala {
    let mut s = jugando(personas, json!({ "autoFillBots": false, "botCount": 0 }));
    for i in 0..personas {
        poner_en(&mut s, i, [CAMPO[0], CAMPO[1] + 40.0 * i as f64]);
    }
    s
}

/// Quien lo pide lanza uno, y queda con su mando.
fn soltar(s: &mut Sala, id: &str, tipo: TipoDron) -> String {
    let i = lugar(s, id);
    s.dar_dron(i, tipo, None);
    pedir(s, "drone_use", id, json!({ "type": tipo.id() }));
    let suyo = s
        .drones
        .values()
        .find(|d| d.dueno == id && d.tipo() == tipo);
    suyo.expect("en el aire").id.clone()
}

/// Un Atlas de otro, quieto en un punto.
fn ajeno(s: &mut Sala, id: &str, pos: V3) -> Dron {
    if s.drones.is_empty() {
        soltar(s, "p1", TipoDron::Atlas);
    }
    let mut d = s.drones[0].clone();
    d.id = id.to_string();
    d.dueno = "otro".to_string();
    d.vuelo.pos = pos;
    d.vuelo.vel = [0.0; 3];
    d.hp = d.tipo().hp();
    d
}

#[test]
fn el_atlas_contra_una_persona_la_golpea_y_se_pierde() {
    let mut s = en_el_campo(2);
    poner_en(&mut s, 1, [CAMPO[0], CAMPO[1] + 9.0]);
    s.jugadores[0].cuerpo.yaw = 0.0;
    let id = soltar(&mut s, "p1", TipoDron::Atlas);
    let piso = s.jugadores[1].cuerpo.y;
    for _ in 0..80 {
        let Some(d) = s.drones.get(&id) else { break };
        let y = d.vuelo.pos[1];
        // A la altura del pecho
        let up = if y > piso + 1.5 {
            -0.5
        } else if y < piso + 1.1 {
            0.5
        } else {
            0.0
        };
        let mando = json!({ "mx": 0, "mz": 1, "up": up, "yaw": 0, "pitch": 0 });
        pedir(&mut s, "drone_input", "p1", mando);
        s.avanzar_drones();
    }
    assert!(!s.drones.contains_key(&id), "explotó");
    assert!(s.jugadores[1].hp < 60.0, "le quedan {}", s.jugadores[1].hp);
    let golpes = avisos(&mut s, "player_damaged");
    assert!(golpes.iter().any(|d| d["source"] == "drone"), "{golpes:?}");
}

#[test]
fn una_bala_da_en_su_esfera_menos_la_del_dueno_y_derribarlo_se_avisa() {
    let mut s = en_el_campo(2);
    let id = soltar(&mut s, "p1", TipoDron::Atlas);
    let [x, y, z] = s.drones[&id].vuelo.pos;
    let (de, hacia) = ([x, y, z - 20.0], [0.0, 0.0, 1.0]);
    let (cual, lejos) = s.rayo_a_dron(de, hacia, 50.0, "p2").expect("le da");
    assert_eq!(cual.id, id);
    assert!(js::abs(lejos - (20.0 - TipoDron::Atlas.radio())) < 0.01);
    assert!(s.rayo_a_dron(de, hacia, 50.0, "p1").is_none(), "su dueño");
    s.danar_dron(&id, 200.0, Some("p2"));
    assert!(s.drones.is_empty());
    let todos = s.sacar_avisos();
    let datos = |nombre: &str| { todos.iter().rfind(|a| a.nombre == nombre) }.map(|a| &a.datos);
    assert_eq!(
        datos("drone_destroyed").expect("se avisa")["reason"],
        "shot"
    );
    let al_dueno = datos("drone_items").expect("y a su dueño");
    let nombre = TipoDron::Atlas.nombre();
    assert_eq!(al_dueno["message"], format!("J2 derribó tu {nombre}"));
}

#[test]
fn la_claymore_les_da_adelante_y_muy_cerca_no_con_la_onda_entera() {
    let mut s = en_el_campo(1);
    let mina = explosivo("glb:landmine").expect("la Claymore");
    let c = &s.jugadores[0].cuerpo;
    let [x, y, z] = [c.x, c.y + 0.2, c.z];
    let sitios = [
        ("adelante", [x, y + 0.5, z + 2.0]),
        ("atras", [x, y + 0.5, z - 4.0]),
        ("al_lado", [x + 4.0, y + 0.5, z]),
        ("pegado_atras", [x, y, z - 0.9]),
    ];
    let todos = sitios.map(|(id, pos)| ajeno(&mut s, id, pos));
    s.drones = todos.into_iter().map(|d| (d.id.clone(), d)).collect();
    s.onda([x, y, z], mina, None, Some(0.0));
    let entero = TipoDron::Atlas.hp();
    assert!(!s.drones.contains_key("adelante"));
    assert_eq!(s.drones["atras"].hp, entero);
    assert_eq!(s.drones["al_lado"].hp, entero);
    let rebufo = s.drones["pegado_atras"].hp;
    assert!(rebufo > 0.0 && rebufo < entero, "el rebufo: {rebufo}");
    // Sin dirección, la onda sí le llega al del lado
    s.onda([x, y, z], mina, None, None);
    assert!(s.drones["al_lado"].hp < entero);
}

/// Le dispara un Javelin fijado y espera a que llegue.
fn misil(s: &mut Sala, dron: &str) {
    let c = &s.jugadores[0].cuerpo;
    let ojos = [c.x, c.y + 1.6, c.z];
    let en = s.drones[dron].vuelo.pos;
    let d: V3 = std::array::from_fn(|e| en[e] - ojos[e]);
    let largo = js::hypot(&d);
    let blanco = crate::explosivos::Blanco {
        en,
        sigue: Some(dron.to_string()),
    };
    let javelin = arma("javelin").expect("el Javelin");
    s.lanzar_pesado(0, ojos, d.map(|v| v / largo), javelin, Some(blanco));
    for _ in 0..400 {
        if s.proyectiles.is_empty() || !s.drones.contains_key(dron) {
            break;
        }
        s.ahora += TICK;
        s.avanzar_drones();
        s.avanzar_explosivos();
    }
    s.sin_explosivos();
}

#[test]
fn el_javelin_fija_un_dron_ajeno_y_lo_derriba_el_halcon_con_dos() {
    let mut s = en_el_campo(2);
    let atlas = soltar(&mut s, "p2", TipoDron::Atlas);
    s.drones[&atlas].vuelo.pos[1] += 15.0;
    let en = s.drones[&atlas].vuelo.pos;
    let javelin = arma("javelin").expect("el Javelin");
    let fija = |i: usize| s.blanco_fijado(i, javelin, en, Some(&atlas))?.sigue;
    assert_eq!(fija(0).as_ref(), Some(&atlas));
    assert_eq!(fija(1), None, "el suyo no");
    misil(&mut s, &atlas);
    assert!(!s.drones.contains_key(&atlas), "el Atlas, de uno");

    let halcon = soltar(&mut s, "p2", TipoDron::Halcon);
    for _ in 0..5 {
        s.avanzar_drones();
    }
    misil(&mut s, &halcon);
    let queda = s.drones.get(&halcon).expect("aguanta el primero").hp;
    assert!(queda < TipoDron::Halcon.hp() * 0.5, "{queda}");
    misil(&mut s, &halcon);
    assert!(!s.drones.contains_key(&halcon), "el segundo lo tumba");
}

#[test]
fn un_javelin_que_lo_alcanza_sin_armarse_no_le_hace_nada() {
    let mut s = en_el_campo(1);
    let c = &s.jugadores[0].cuerpo;
    let cerca = [c.x, c.y + 1.6, c.z + 2.0];
    let d = ajeno(&mut s, "cerca", cerca);
    s.drones.insert(d.id.clone(), d);
    // Solo el misil: al dron, sin dueño en la sala, lo quitaría su propio tick
    let blanco = crate::explosivos::Blanco {
        en: cerca,
        sigue: Some("cerca".to_string()),
    };
    let ojos = [cerca[0], cerca[1], cerca[2] - 2.0];
    let javelin = arma("javelin").expect("el Javelin");
    s.lanzar_pesado(0, ojos, [0.0, 0.0, 1.0], javelin, Some(blanco));
    s.sacar_avisos();
    s.avanzar_explosivos();
    assert!(s.proyectiles.is_empty(), "el misil se quitó");
    assert_eq!(s.drones["cerca"].hp, TipoDron::Atlas.hp());
    let golpes = avisos(&mut s, "explosion");
    assert_eq!(golpes.len(), 1);
    assert_eq!(golpes[0]["kind"], "dud");
}
