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

/// `p1` con su Halcón en órbita y `p2` a 20 m.
fn con_halcon() -> (Sala, String) {
    let mut s = en_el_campo(2);
    let c = &s.jugadores[0].cuerpo;
    let en = [c.x + 20.0, c.z];
    poner_en(&mut s, 1, en);
    let id = soltar(&mut s, "p1", TipoDron::Halcon);
    (s, id)
}

fn apuntar(s: &mut Sala, [ax, az]: [f64; 2], fija: bool, dispara: bool) {
    let mando = json!({ "mx": 0, "mz": 0, "up": 0, "yaw": 0, "pitch": 0,
        "ax": ax, "az": az, "lock": fija, "trigger": dispara });
    pedir(s, "drone_input", "p1", mando);
}

fn pasar(s: &mut Sala, ticks: usize) {
    for _ in 0..ticks {
        s.ahora += TICK;
        s.avanzar_drones();
    }
}

#[test]
fn el_halcon_fija_un_punto_del_suelo_y_dispara_ahi() {
    let (mut s, id) = con_halcon();
    let c = &s.jugadores[0].cuerpo;
    let en = [c.x - 20.0, c.z - 10.0];
    apuntar(&mut s, en, false, false);
    let o = s.drones[&id].orbita.as_ref().expect("en órbita");
    assert!(o.fijado.is_none());
    let suelo = o.apunta_y;
    assert!(js::abs(suelo - mapa(&mut s).terreno(en[0], en[1])) < 0.5);
    apuntar(&mut s, en, true, false);
    let fijado = |s: &Sala| s.drones[&id].orbita.as_ref()?.fijado.clone();
    let punto = fijado(&s).expect("fijado").en;
    assert!(js::hypot(&[punto[0] - en[0], punto[2] - en[1]]) < 3.0);
    // La mira se va y el punto se queda
    apuntar(&mut s, [en[0] + 50.0, en[1] + 50.0], true, false);
    assert_eq!(fijado(&s).expect("sigue").en, punto);
    pedir(
        &mut s,
        "drone_fire",
        "p1",
        json!({ "weapon": "missile", "salvo": false }),
    );
    let misil = s.proyectiles.values().next().expect("salió");
    assert_eq!(misil.tipo, "uav_missile");
    apuntar(&mut s, en, false, false);
    assert!(fijado(&s).is_none(), "suelto");
}

#[test]
fn el_fijado_sigue_al_enemigo_y_no_se_engancha_a_un_aliado() {
    let (mut s, id) = con_halcon();
    let sigue = |s: &Sala| {
        s.drones[&id]
            .orbita
            .as_ref()?
            .fijado
            .as_ref()?
            .sigue
            .clone()
    };
    let c = &s.jugadores[1].cuerpo;
    let cerca = [c.x + 3.0, c.z];
    apuntar(&mut s, cerca, true, false);
    assert_eq!(sigue(&s).as_deref(), Some("p2"));
    s.jugadores[1].cuerpo.x += 12.0;
    pasar(&mut s, 1);
    let en = { s.drones[&id].orbita.as_ref() }.and_then(|o| Some(o.fijado.as_ref()?.en));
    assert_eq!(en.expect("fijado")[0], s.jugadores[1].cuerpo.x);
    // Muerto: el punto se queda donde estaba
    s.jugadores[1].vivo = false;
    pasar(&mut s, 1);
    assert!(sigue(&s).is_none());
    s.jugadores[1].vivo = true;
    for p in s.jugadores.values_mut() {
        p.bando = Some(cocora_rules::equipos::Bando::A);
    }
    apuntar(&mut s, cerca, false, false);
    apuntar(&mut s, [cerca[0] + 9.0, cerca[1]], true, false);
    assert!(sigue(&s).is_none(), "a un aliado no");
}

#[test]
fn la_rafaga_pide_el_punto_fijado_y_lanza_tres_uno_tras_otro() {
    let (mut s, id) = con_halcon();
    let c = &s.jugadores[0].cuerpo;
    let en = [c.x - 20.0, c.z];
    let rafaga = json!({ "weapon": "missile", "salvo": true, "dx": 0, "dz": 1 });
    apuntar(&mut s, en, false, false);
    pedir(&mut s, "drone_fire", "p1", rafaga.clone());
    assert!(s.proyectiles.is_empty(), "sin punto fijado no hay ráfaga");
    apuntar(&mut s, en, true, false);
    s.sacar_avisos();
    pedir(&mut s, "drone_fire", "p1", rafaga);
    assert_eq!(s.proyectiles.len(), 1, "el primero, en el acto");
    pedir(
        &mut s,
        "drone_fire",
        "p1",
        json!({ "weapon": "gbu", "salvo": false }),
    );
    assert_eq!(
        s.proyectiles.len(),
        1,
        "mientras dura no se dispara otra cosa"
    );
    pasar(&mut s, 25);
    assert_eq!(s.proyectiles.len(), 3);
    assert_eq!(
        s.drones[&id].orbita.as_ref().expect("en órbita").municion[0],
        1.0
    );
    assert_eq!(avisos(&mut s, "drone_fired").len(), 3);
}

#[test]
fn la_torreta_dispara_mientras_se_aprieta_y_sin_nada_se_retira() {
    let (mut s, id) = con_halcon();
    let c = &s.jugadores[1].cuerpo;
    let en = [c.x, c.z];
    let quedan = |s: &Sala| s.drones[&id].orbita.as_ref().expect("en órbita").municion;
    let apretar = |s: &mut Sala, ticks: usize, dispara: bool| {
        for _ in 0..ticks {
            s.ahora += TICK;
            apuntar(s, en, true, dispara);
            s.avanzar_drones();
        }
    };
    assert_eq!(quedan(&s), [4.0, 2.0, 2.0, 500.0]);
    apretar(&mut s, 40, true);
    let gasto = 500.0 - quedan(&s)[3];
    assert!(
        (19.0..=21.0).contains(&gasto),
        "2 s a 10 por segundo: {gasto}"
    );
    apretar(&mut s, 10, false);
    assert_eq!(500.0 - quedan(&s)[3], gasto);
    // Si se cae la red con el disparador puesto, se detiene
    apuntar(&mut s, en, true, true);
    s.ahora += 2000.0;
    s.avanzar_drones();
    assert_eq!(500.0 - quedan(&s)[3], gasto);
    let o = s.drones[&id].orbita.as_mut().expect("en órbita");
    o.municion = [0.0, 0.0, 0.0, 3.0];
    apretar(&mut s, 2, true);
    assert_eq!(s.drones[&id].orbita.as_ref().unwrap().se_va, 0.0);
    apretar(&mut s, 10, true);
    assert_eq!(quedan(&s)[3], 0.0);
    assert!(
        s.drones[&id].orbita.as_ref().unwrap().se_va > 0.0,
        "se retira"
    );
}

#[test]
fn en_los_escenarios_sus_armas_cruzan_el_techo_invisible() {
    for id_mapa in ["pueblo_atomico", "carguero"] {
        let mut s = jugando(
            1,
            json!({ "practice": true, "botCount": 0, "mapId": id_mapa }),
        );
        let halcon = soltar(&mut s, "p1", TipoDron::Halcon);
        let c = &s.jugadores[0].cuerpo;
        let (piso, en) = (c.y, [c.x + 3.0, c.z]);
        assert!(
            s.drones[&halcon].vuelo.pos[1] > piso + 25.0,
            "{id_mapa}: por encima"
        );
        apuntar(&mut s, en, false, true);
        s.avanzar_drones();
        let tiro = &avisos(&mut s, "shot_fired")[0];
        assert!(
            tiro["endPoint"]["y"].as_f64().expect("un punto") < piso + 25.0,
            "{id_mapa}: la bala llega abajo"
        );
        pedir(
            &mut s,
            "drone_fire",
            "p1",
            json!({ "weapon": "missile", "salvo": false }),
        );
        let mut cayo = None;
        for _ in 0..300 {
            s.ahora += TICK;
            s.avanzar_explosivos();
            cayo = avisos(&mut s, "explosion").pop();
            if cayo.is_some() {
                break;
            }
        }
        let y = cayo.expect("estalló")["y"].as_f64().expect("un punto");
        assert!(y < piso + 20.0, "{id_mapa}: abajo, no contra el techo: {y}");
    }
}

#[test]
fn sin_arbol_de_navidad_hay_tres_regalos_con_drones() {
    for id_mapa in ["pueblo_atomico", "carguero"] {
        let s = jugando(
            1,
            json!({ "practice": true, "botCount": 0, "mapId": id_mapa }),
        );
        let regalos: Vec<_> = s.botin.values().filter(|o| o.con_dron).collect();
        assert_eq!(regalos.len(), 3, "{id_mapa}");
        for (i, a) in regalos.iter().enumerate() {
            for b in &regalos[i + 1..] {
                assert!(
                    js::hypot(&[a.x - b.x, a.z - b.z]) >= 15.0,
                    "{id_mapa}: separados"
                );
            }
        }
    }
}

#[test]
fn la_consola_da_el_dron_solo_en_practica() {
    let mut s = en_el_campo(1);
    let halcon = json!({ "type": "halcon" });
    pedir(&mut s, "dev_grant_drone", "p1", halcon.clone());
    assert!(s.jugadores[0].drones.is_none_or(|d| d[1] == 0.0));
    let mut s = jugando(1, json!({ "practice": true }));
    pedir(&mut s, "dev_grant_drone", "p1", halcon);
    assert_eq!(s.jugadores[0].drones.expect("guardado")[1], 1.0);
}
