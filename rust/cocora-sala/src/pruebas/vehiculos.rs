//! Vehículos con gente y contenedores que caen (`vehicleDamage.test.js`, `helicopterCombat.test.js`,
//! `contenedores.test.js`, `antitanque.test.js`).

use super::*;
use crate::combate::Atacante;
use crate::explosivos::Blanco;
use crate::vehiculos::Golpe;
use cocora_map::escenarios::datos::CONTAINER_FLOOR_Y;
use cocora_math::js;
use cocora_rules::arma::{arma, Explosivo};
use cocora_sim::asientos::asiento_dispara;
use cocora_sim::carroceria::posicion_asiento;
use cocora_sim::config_datos::PLAYER_EYE_HEIGHT;
use cocora_sim::vehiculo::tipo_vehiculo;

/// Tan alto que no hay nada con qué chocar.
const CIELO: f64 = 300.0;

/// Una práctica con esas personas, y ese vehículo quieto en `(0, CIELO, 0)` mirando a +z, con los demás lejos.
fn con_vehiculo(tipo: &str, personas: usize) -> (Sala, usize) {
    let opciones = json!({ "autoFillBots": false, "botCount": 0, "practice": true });
    let mut s = jugando(personas, opciones);
    for i in 0..personas {
        poner_en(&mut s, i, [500.0, 10.0 * i as f64]);
    }
    let v = { s.vehiculos.values() }
        .position(|v| v.tipo.id == tipo)
        .expect("uno de ese tipo");
    for (k, otro) in s.vehiculos.values_mut().enumerate() {
        let c = &mut otro.cuerpo;
        if k != v {
            c.x += 2000.0;
            continue;
        }
        (c.x, c.y, c.z) = (0.0, CIELO, 0.0);
        (c.heading, c.pitch, c.roll) = (0.0, 0.0, 0.0);
        (c.vx, c.vy, c.vz, c.speed) = (0.0, 0.0, 0.0, 0.0);
        c.on_ground = true;
    }
    (s, v)
}

/// Un tiro de rifle de `p1`, de pie donde haga falta, y su bala hasta que llega.
fn tirarle(s: &mut Sala, de: V3, a: V3) {
    poner(s, 0, [de[0], de[1] - PLAYER_EYE_HEIGHT, de[2]]);
    con_rifle(s, 0);
    let d: V3 = std::array::from_fn(|e| a[e] - de[e]);
    disparar(s, "p1", de, d);
    for _ in 0..5 {
        s.ahora += TICK;
        s.avanzar_balas();
    }
}

fn con_rifle(s: &mut Sala, i: usize) {
    let l = &mut s.jugadores[i].lleva;
    let r = l.armas.get_mut("rifle").expect("el rifle");
    (r.unlocked, r.mag) = (true, 10.0);
    l.equipped = "rifle";
    s.jugadores[i].arma_lista = 0.0;
}

fn disparar(s: &mut Sala, id: &str, de: V3, d: V3) {
    let i = lugar(s, id);
    s.jugadores[i].cuerpo.yaw = js::atan2(d[0], d[2]);
    let l = js::hypot(&d);
    let v3 = |[x, y, z]: V3| json!({ "x": x, "y": y, "z": z });
    let datos = json!({ "origin": v3(de), "dir": v3(d.map(|v| v / l)) });
    pedir(s, "player_shoot", id, datos);
}

#[test]
fn el_pasajero_dispara_por_su_ventana_y_el_conductor_nunca() {
    let hummer = tipo_vehiculo("hummer").expect("el Hummer");
    let moto = tipo_vehiculo("moto").expect("la moto");
    // Con rumbo 0, el copiloto dispara hacia −x y hasta 100° a cada lado
    let ventana = js::atan2(-1.0, 0.0);
    for (t, asiento, yaw, pitch, puede) in [
        (hummer, 1.0, ventana, 0.0, true),
        (hummer, 1.0, ventana + 1.6, 0.0, true),
        (hummer, 1.0, ventana + 1.9, 0.0, false),
        (hummer, 1.0, ventana, 0.7, false),
        (hummer, 1.0, ventana, -0.6, false),
        (hummer, 0.0, js::atan2(1.0, 0.0), 0.0, false),
        (moto, 0.0, 0.0, 0.0, false),
        (moto, 1.0, ventana, 0.0, true),
    ] {
        let da = asiento_dispara(t, asiento, 0.0, yaw, pitch);
        assert_eq!(da, puede, "{} {asiento} {yaw} {pitch}", t.id);
    }

    let (mut s, v) = con_vehiculo("hummer", 2);
    for i in 0..2 {
        s.sentar(i, v, i);
    }
    for (i, x, queda) in [(0, 1.0, 10.0), (1, -1.0, 9.0), (1, 1.0, 10.0)] {
        con_rifle(&mut s, i);
        s.ahora += 1000.0;
        let c = &s.jugadores[i].cuerpo;
        let (id, ojos) = (format!("p{}", i + 1), [c.x, c.y + 1.25, c.z]);
        disparar(&mut s, &id, ojos, [x, 0.0, 0.0]);
        let r = s.jugadores[i].lleva.armas.get_mut("rifle");
        assert_eq!(r.expect("el rifle").mag, queda, "asiento {i} hacia {x}");
    }
}

#[test]
fn a_un_companero_lo_aparta_pero_no_lo_atropella_ni_con_fuego_amigo() {
    let mut s = sala_de_espera(3);
    for (id, bando) in [("p1", "A"), ("p2", "A"), ("p3", "B")] {
        pedir(&mut s, "set_team", id, json!({ "team": bando }));
    }
    let config = json!({ "friendlyFire": true, "fillBots": false, "preset": "2v2" });
    pedir(&mut s, "set_team_config", "p1", json!({ "config": config }));
    pedir(&mut s, "start_game", "p1", json!({ "teams": true }));
    let hasta = s.ahora + 30_000.0;
    while !s.partida.as_ref().expect("la partida").peleando() && s.ahora < hasta {
        ticks(&mut s, 1);
    }
    assert!(s.partida.as_ref().expect("la partida").config.friendly_fire);
    let hummer = tipo_vehiculo("hummer").expect("el Hummer");
    for (otro, ileso) in [(1, true), (2, false)] {
        let v = s.sacar_vehiculo(hummer, [0.0; 3]);
        let c = &mut s.vehiculos[v].cuerpo;
        (c.x, c.y, c.z) = (0.0, CIELO, 0.0);
        (c.vx, c.vz) = (0.0, 18.0);
        s.jugadores[0].pasos.callado = None;
        s.sentar(0, v, 0);
        poner(&mut s, otro, [0.0, CIELO, 2.6]);
        s.avanzar_vehiculos();
        let p = &s.jugadores[otro];
        assert_eq!(p.hp == 100.0 && p.abatido.is_none(), ileso, "p{}", otro + 1);
        let lejos = js::hypot(&[p.cuerpo.x, p.cuerpo.z - 1.5]);
        assert!(lejos >= 1.1 + 0.38 - 1e-6, "lo aparta: {lejos}");
        s.vehiculos.clear();
    }
}

#[test]
fn al_destruirlo_mueren_los_de_adentro_y_la_baja_es_de_quien_lo_dano() {
    let (mut s, v) = con_vehiculo("hummer", 3);
    s.sentar(1, v, 2);
    poner(&mut s, 0, [200.0, CIELO, 0.0]);
    poner(&mut s, 2, [3.2, CIELO, 0.0]);
    s.danar_vehiculo(v, 5000.0, Some("p1"), Golpe::Explosivo);
    assert!(!s.vehiculos[v].sirve());
    assert_eq!(s.vehiculos[v].cuerpo.hp, 0.0);
    assert!(!s.jugadores[1].vivo);
    assert_eq!(s.vehiculos[v].ocupantes[2], None);
    assert_eq!(s.jugadores[0].bajas, 1.0);
    assert!(s.jugadores[2].hp < 100.0, "la onda llega a 3 m");
    // Ya destruido no estalla otra vez ni se sube nadie
    s.sacar_avisos();
    s.danar_vehiculo(v, 100.0, Some("p1"), Golpe::Bala);
    assert!(avisos(&mut s, "vehicle_destroyed").is_empty());
    let c = &s.vehiculos[v].cuerpo;
    let (junto, id) = ([c.x + 1.5, c.y, c.z], c.id.clone().expect("con id"));
    poner(&mut s, 2, junto);
    assert!(!s.subir("p3", &id));
}

#[test]
fn en_la_cabina_del_helicoptero_solo_se_expone_quien_dispara() {
    let (mut s, v) = con_vehiculo("helicopter", 3);
    s.sentar(1, v, 0);
    s.sentar(2, v, 1);
    let entero = s.vehiculos[v].cuerpo.hp;
    for (asiento, x) in [(0, -15.0), (1, 15.0)] {
        if asiento == 1 {
            s.jugadores[2].reloj.last_shot_at = s.ahora;
        }
        let carro = &s.vehiculos[v];
        let (sx, sy, sz) = posicion_asiento(&carro.cuerpo, carro.tipo, asiento as f64);
        tirarle(&mut s, [x, sy + 0.5, sz], [sx, sy + 0.5, sz]);
        if asiento == 0 {
            assert_eq!(s.jugadores[1].hp, 100.0, "el piloto va protegido");
            assert!(s.vehiculos[v].cuerpo.hp < entero, "la cabina lo recibe");
        }
    }
    assert!(s.jugadores[2].hp < 100.0, "el copiloto acababa de disparar");
}

#[test]
fn el_de_arriba_cae_con_los_contenedores_y_el_de_abajo_muere_aplastado() {
    // Una persona más, lejos: sin ella acabaría la partida con el primero que muere
    let mut s = jugando(3, json!({ "botCount": 0, "mapId": "carguero" }));
    let lista = &s.plano.contenedores;
    let abajo = (0..lista.len())
        .find(|&k| {
            let c = &lista[k];
            c.tier == 0.0 && c.open && lista.iter().any(|o| o.stack == c.stack && o.tier == 1.0)
        })
        .expect("una pila de dos con el de abajo abierto");
    let (pila, base, yaw) = (lista[abajo].stack, lista[abajo].y, lista[abajo].yaw);
    let (x, z) = (lista[abajo].x, lista[abajo].z);
    let mut alturas: Vec<f64> = { lista.iter() }
        .filter(|c| c.stack == pila)
        .map(|c| c.y)
        .collect();
    alturas.sort_by(f64::total_cmp);
    let alto = alturas[1] - alturas[0];
    let cima = base + alturas.len() as f64 * alto;
    poner(&mut s, 0, [x, cima, z]);
    poner(&mut s, 1, [x, base + CONTAINER_FLOOR_Y, z]);
    s.plano.contenedores[abajo].hp = 1.0;
    // Una carga chica por el lado cerrado: la pared protege de la onda a quien está adentro
    let carga = Explosivo {
        radius: 3.0,
        damage: 20.0,
        ..*cocora_rules::arma::explosivo("v2:granada-fragmentacion").expect("la granada")
    };
    let quien = Atacante::es(&s.jugadores[0]);
    let en = [x, base + 1.0, z - js::cos(yaw) * 3.4];
    s.onda(en, &carga, Some(quien), None);
    assert!(s.plano.contenedores[abajo].destroyed);
    assert!(!s.jugadores[1].vivo, "aplastado");
    assert!(s.jugadores[0].vivo);
    for n in 0..20 {
        let paso = |k| json!({ "seq": n * 3 + k, "moveX": 0, "moveZ": 0, "yaw": 0, "pitch": 0, "buttons": 0 });
        let datos = json!({ "yaw": 0, "pitch": 0, "steps": [paso(1), paso(2), paso(3)] });
        pedir(&mut s, "player_input", "p1", datos);
        s.correr_pasos(0);
    }
    let y = s.jugadores[0].cuerpo.y;
    assert!(
        js::abs(y - (cima - alto)) < 0.1,
        "quedó en {y}, no en {}",
        cima - alto
    );
}

#[test]
fn el_javelin_alcanza_a_un_vehiculo_en_marcha_adelantandose() {
    let (mut s, v) = con_vehiculo("hummer", 1);
    poner(&mut s, 0, [0.0, CIELO, -70.0]);
    let carro = s.vehiculos[v].cuerpo.id.clone();
    let blanco = Blanco {
        en: [0.0, CIELO + 1.0, 0.0],
        sigue: carro,
    };
    let javelin = arma("javelin").expect("el Javelin");
    let ojos = [0.0, CIELO + 1.6, -70.0];
    s.lanzar_pesado(0, ojos, [0.0, 0.0, 1.0], javelin, Some(blanco));
    s.vehiculos[v].cuerpo.vx = 18.0;
    let mut ventaja = 0.0;
    for _ in 0..400 {
        if !s.vehiculos[v].sirve() || s.proyectiles.is_empty() {
            break;
        }
        s.ahora += TICK;
        s.vehiculos[v].cuerpo.x += 18.0 * TICK / 1000.0;
        s.avanzar_explosivos();
        if let Some(pr) = s.proyectiles.values().next() {
            let c = &s.vehiculos[v].cuerpo;
            // Por dónde pasaría, a la altura del vehículo, si siguiera derecho
            let falta = (c.y - pr.pos[1]) / pr.vel[1];
            if pr.vel[1] < 0.0 && falta > 0.0 {
                ventaja = pr.pos[0] + pr.vel[0] * falta - c.x;
            }
        }
    }
    assert!(!s.vehiculos[v].sirve(), "lo persigue aunque vaya a 65 km/h");
    assert!(ventaja > 1.0, "llega apuntando delante: {ventaja}");
}
