//! Lo que le pasa a una persona: curas, agua, cobertura, accesorios y pasos (`healDuration.test.js`,
//! `swimming.test.js`, `cover.test.js`, `silenciador.test.js`, `shield.test.js`, `inputQueue.test.js`,
//! `jugadorAusente.test.js`, `fruitTrees.test.js`).

use super::*;
use crate::jugador::Punto;
use cocora_math::js;
use cocora_rules::arma::Zona;
use cocora_rules::proteccion::SHIELD_MAX;
use cocora_sim::cobertura::parte_asomada;
use cocora_sim::config_datos::{move_mode, player_input_buttons as botones, PLAYER_EYE_HEIGHT};

/// Una práctica con esas personas de pie en el mismo sitio de las pruebas de JavaScript.
fn de_pie(personas: usize) -> Sala {
    let mut s = jugando(personas, json!({ "practice": true }));
    for i in 0..personas {
        poner_en(&mut s, i, [40.0, 10.0 + 4.0 * i as f64]);
    }
    s
}

/// `n` pasos iguales desde `seq`. Devuelve el siguiente.
fn mandar(s: &mut Sala, id: &str, seq: u32, n: u32, paso: &Value) -> u32 {
    let pasos: Vec<Value> = (seq..seq + n)
        .map(|k| {
            let mut p =
                json!({ "seq": k, "moveX": 0, "moveZ": 0, "yaw": 0, "pitch": 0, "buttons": 0 });
            for (clave, v) in paso.as_object().into_iter().flatten() {
                p[clave] = v.clone();
            }
            p
        })
        .collect();
    let datos = json!({ "yaw": 0, "pitch": 0, "steps": pasos });
    pedir(s, "player_input", id, datos);
    seq + n
}

#[test]
fn una_cura_que_acaba_con_la_vida_llena_avisa_que_se_cancelo() {
    let mut s = de_pie(1);
    s.jugadores[0].lleva.bandages = 2.0;
    s.jugadores[0].hp = 30.0;
    pedir(
        &mut s,
        "player_heal",
        "p1",
        json!({ "itemType": "bandage" }),
    );
    assert_eq!(s.jugadores[0].cura_hasta, HORA + 3000.0);
    s.jugadores[0].hp = 100.0; // otra cosa lo curó del todo mientras se vendaba
    s.sacar_avisos();
    s.tick(HORA + 3050.0, None, false);
    let p = &s.jugadores[0];
    assert_eq!((p.cura_hasta, p.lleva.bandages), (0.0, 2.0));
    let todos = s.sacar_avisos();
    let cuantos = |nombre: &str| todos.iter().filter(|a| a.nombre == nombre).count();
    assert_eq!(
        (cuantos("heal_cancelled"), cuantos("player_healed")),
        (1, 0)
    );
}

#[test]
fn quien_se_ahoga_muere_por_el_rio() {
    let mut s = de_pie(2);
    let x = cocora_map::rio::river_center_x(0.0);
    let agua = cocora_sim::colision::nivel_agua(mapa(&mut s));
    poner(&mut s, 0, [x, agua - PLAYER_EYE_HEIGHT - 0.2, 0.0]);
    s.jugadores[0].aliento = 0.0;
    s.sacar_avisos();
    for _ in 0..400 {
        if s.jugadores[0].vivo {
            s.respirar(0);
        }
    }
    assert!(!s.jugadores[0].vivo);
    let fin = avisos(&mut s, "player_eliminated");
    assert_eq!(fin[0]["reason"], "drown");
    assert_eq!(fin[0]["killerName"], "El Río Quindío");
}

#[test]
fn asomado_por_la_esquina_solo_le_dan_en_lo_que_sale_del_borde() {
    let mut s = de_pie(1);
    let c = &s.jugadores[0].cuerpo;
    let (x, y, z) = (c.x, c.y + 60.0, c.z);
    // Una losa en el aire y un muro bajo que se acaba 20 cm a su derecha
    let col = mapa(&mut s).colisiones();
    let mut caja = |min_x, max_x, min_y, max_y, min_z, max_z, tag| {
        col.agregar_caja(
            min_x, max_x, min_y, max_y, min_z, max_z, true, tag, None, false,
        )
    };
    caja(x - 9.0, x + 9.0, y - 1.0, y, z - 9.0, z + 9.0, "floor");
    caja(x - 0.2, x + 4.0, y, y + 1.0, z + 0.5, z + 0.9, "low_wall");
    poner(&mut s, 0, [x, y, z]);
    let mut seq = 1;
    for (hundidos, veces) in [(0, 2), (botones::COVER, 1), (botones::ADS, 3)] {
        for _ in 0..veces {
            seq = mandar(&mut s, "p1", seq, 1, &json!({ "buttons": hundidos }));
            s.correr_pasos(0);
        }
    }
    let p = &s.jugadores[0];
    let asoma = parte_asomada(&p.cuerpo).expect("se asoma");
    assert!(asoma.dx < -0.3, "hacia el borde: {asoma:?}");
    let c = &p.cuerpo;
    let de = [c.x + asoma.dx, c.y + asoma.max_y - 0.1, c.z + 8.0];
    let golpe = p.donde_le_da(de, [0.0, 0.0, -1.0], 30.0, None, 0.0);
    assert_eq!(golpe.expect("le da").zona, Zona::Cabeza);
    // El hombro, un poco más abajo
    let bajo = [de[0], c.y + asoma.max_y - 0.4, de[2]];
    let golpe = p.donde_le_da(bajo, [0.0, 0.0, -1.0], 30.0, None, 0.0);
    assert_eq!(golpe.expect("le da").zona, Zona::Pecho);
    mandar(&mut s, "p1", seq, 2, &Value::Null);
    s.correr_pasos(0);
    let p = &s.jugadores[0];
    assert!(parte_asomada(&p.cuerpo).is_none());
    let golpe = p.donde_le_da(de, [0.0, 0.0, -1.0], 30.0, None, 0.0);
    assert!(golpe.is_none(), "fuera del borde no hay nada");
}

#[test]
fn el_silenciador_y_el_escudo_que_ya_tiene_se_quedan_en_el_suelo() {
    let mut s = jugando(1, json!({ "botCount": 0 }));
    poner_en(&mut s, 0, [40.0, 10.0]);
    s.botin.clear();
    for tipo in ["suppressor", "shield"] {
        for (vez, quedan) in [(1, 0), (2, 1)] {
            let c = &s.jugadores[0].cuerpo;
            let sitio = Punto::en([c.x, c.y, c.z]);
            let id = s.crear_objeto(tipo, sitio, false, None).id.clone();
            s.recoger_al_pasar(0);
            pedir(&mut s, "player_pickup", "p1", json!({ "lootId": id }));
            assert_eq!(s.botin.len(), quedan, "{tipo}, vez {vez}");
        }
        s.botin.clear();
    }
    let p = &s.jugadores[0];
    assert_eq!(p.accesorios, ["suppressor"]);
    assert_eq!(p.lleva.shield, SHIELD_MAX);
}

#[test]
fn los_pasos_repetidos_se_ignoran_y_los_que_sobran_se_botan() {
    let mut s = de_pie(1);
    let numeros = |s: &Sala| -> Vec<f64> {
        let cola = &s.jugadores[0].pasos.cola;
        cola.iter().map(|c| c.0).collect()
    };
    let anda = json!({ "moveX": 1 });
    mandar(&mut s, "p1", 1, 3, &anda);
    mandar(&mut s, "p1", 2, 3, &anda);
    assert_eq!(numeros(&s), [1.0, 2.0, 3.0, 4.0]);
    // El sitio que diga el cliente no lo mueve
    let antes = s.jugadores[0].pies();
    let [x, y, z] = antes;
    let datos = json!({ "x": x + 10.0, "y": y + 5.0, "z": z, "isVaulting": true });
    pedir(&mut s, "player_input", "p1", datos);
    assert_eq!(s.jugadores[0].pies(), antes);

    // El cliente manda el cuádruple durante medio segundo: no avanza más rápido
    let mut s = de_pie(1);
    let mut seq = 1;
    for _ in 0..10 {
        seq = mandar(&mut s, "p1", seq, 12, &anda);
        s.correr_pasos(0);
        assert!(numeros(&s).len() <= 60);
    }
    let avanzo = s.jugadores[0].cuerpo.x - 40.0;
    assert!(avanzo > 1.5 && avanzo < 4.2, "{avanzo} m en 0,5 s");
}

#[test]
fn quien_manda_el_doble_no_gasta_mas_de_cuatro_pasos_por_tick() {
    let mut s = de_pie(1);
    let mut seq = 1;
    let mut gastados = 0;
    for _ in 0..100 {
        seq = mandar(&mut s, "p1", seq, 6, &Value::Null);
        let habia = s.jugadores[0].pasos.cola.len();
        s.correr_pasos(0);
        gastados += habia - s.jugadores[0].pasos.cola.len();
        assert!(s.jugadores[0].pasos.cola.len() <= 60);
    }
    assert!((300..=409).contains(&gastados), "{gastados} en 100 ticks");
}

#[test]
fn quien_calla_en_el_aire_baja_y_al_volver_no_cierra_el_paracaidas() {
    let mut s = de_pie(2);
    let piso = mapa(&mut s).piso_bajo(0.0, 400.0, 0.0);
    poner(&mut s, 0, [0.0, piso + 150.0, 0.0]);
    let p = &mut s.jugadores[0];
    p.altura_de_salto = 150.0;
    let c = &mut p.cuerpo;
    c.state = player_state::SKYDIVING;
    c.on_ground = false;
    c.jump_start_altitude = 150.0;
    c.current_descent_speed = 10.0;
    let y = mapa(&mut s).terreno(6.0, 0.0) + 3.0;
    poner(&mut s, 1, [6.0, y, 0.0]);
    s.jugadores[1].cuerpo.on_ground = false;

    let espacio = json!({ "buttons": botones::JUMP });
    let mut seq = mandar(&mut s, "p1", 1, 3, &espacio); // abre el paracaídas y deja Espacio hundido
    mandar(&mut s, "p2", 1, 1, &Value::Null);
    ticks(&mut s, 1);
    assert_eq!(s.jugadores[0].cuerpo.state, player_state::PARACHUTING);
    let y0 = s.jugadores[0].cuerpo.y;
    ticks(&mut s, 38);
    assert_eq!(s.jugadores[0].cuerpo.y, y0, "aún no");
    ticks(&mut s, 60);
    assert!(s.jugadores[0].cuerpo.y < y0 - 15.0, "baja");
    assert!(s.jugadores[1].cuerpo.on_ground, "quien saltaba, al suelo");
    assert_eq!(s.jugadores[0].pasos.ultimo, 3.0);

    let mut y = s.jugadores[0].cuerpo.y;
    let mut de_golpe = 0.0;
    for _ in 0..10 {
        seq = mandar(&mut s, "p1", seq, 12, &espacio);
    }
    for _ in 0..15 {
        ticks(&mut s, 1);
        let ahora = s.jugadores[0].cuerpo.y;
        de_golpe = js::max(de_golpe, y - ahora);
        y = ahora;
        seq = mandar(&mut s, "p1", seq, 3, &espacio);
    }
    let p = &s.jugadores[0];
    assert_eq!(p.cuerpo.state, player_state::PARACHUTING);
    assert!(de_golpe < 0.6, "{de_golpe} m en un tick");
    assert!(f64::from(seq) - 1.0 - p.pasos.ultimo <= 9.0);
    ticks(&mut s, 800);
    let p = &s.jugadores[0];
    assert_eq!(p.cuerpo.state, player_state::GROUND);
    assert!(js::hypot(&[p.cuerpo.vx, p.cuerpo.vz]) < 0.11);
    assert_ne!(p.cuerpo.move_mode, move_mode::FALL);
    assert_eq!(p.hp, 100.0);
}

#[test]
fn la_fruta_cura_se_acaba_y_vuelve_a_crecer_racimo_a_racimo() {
    let mut s = jugando(1, json!({ "practice": true, "mapId": "malecon_rio" }));
    let arboles = &s.malecon.as_ref().expect("el Malecón").arboles;
    let con_fruta = arboles
        .iter()
        .position(|a| a.es.fruits == 3.0 && !a.es.destroyed);
    let cual = con_fruta.expect("uno con sus tres racimos");
    let t = &arboles[cual].es;
    let junto = [t.x + 1.2, t.y, t.z];
    let comer = |s: &mut Sala| {
        s.jugadores[0].hp = 40.0;
        pedir(s, "pick_fruit", "p1", json!({ "treeId": cual }));
        s.jugadores[0].hp
    };
    let quedan = |s: &Sala| {
        s.malecon.as_ref().expect("el Malecón").arboles[cual]
            .es
            .fruits
    };
    poner(&mut s, 0, [junto[0] + 30.0, junto[1], junto[2]]);
    assert_eq!((comer(&mut s), quedan(&s)), (40.0, 3.0), "de lejos no");
    poner(&mut s, 0, junto);
    for quedaran in [2.0, 1.0, 0.0] {
        assert_eq!((comer(&mut s), quedan(&s)), (55.0, quedaran));
    }
    assert_eq!(comer(&mut s), 40.0, "sin racimos no cura");
    for hay in [1.0, 2.0, 3.0, 3.0] {
        s.reloj += 45.1;
        ticks(&mut s, 1);
        assert_eq!(quedan(&s), hay);
    }
}

/// Cayendo sin abrir: tendido o en picada según cuánto avanza hacia donde mira (`isHeadFirst` de `shared/hitbox.js`).
#[test]
fn en_caida_libre_las_zonas_son_tendido_o_picada() {
    use cocora_rules::impacto::postura;
    use cocora_sim::estado::EstadoJugador;

    let cae = |vz: f64, pitch: f64| {
        let mut p = EstadoJugador::nuevo();
        p.state = player_state::SKYDIVING;
        [p.vx, p.vz, p.yaw, p.pitch] = [0.0, vz, 0.0, pitch];
        postura(&p, false)
    };
    assert_eq!(cae(8.9, 0.0), "dive", "el planeo sin teclas");
    assert_eq!(cae(23.0, 0.0), "diveHead", "avanzando con W");
    assert_eq!(cae(7.0, -1.0), "diveHead", "mirando muy abajo");
    assert_eq!(cae(2.0, -1.0), "dive", "frenando");
}
