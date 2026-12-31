//! El Modo Zombie (`zombis.rs`): las pruebas de sala de `test/zombieMode.test.js` del commit 26bb48ad, que iban contra el
//! servidor de Node.

use super::{avisos, jugando, lugar, mapa, pedir, poner, poner_en, ticks};
use crate::combate::{Atacante, Dano};
use crate::equipos::Tipo;
use crate::jugador::Punto;
use crate::sala::Fase;
use crate::zombis::Zombis;
use crate::Sala;
use cocora_math::js;
use cocora_rules::arma::{arma, Zona};
use cocora_rules::zombis::{
    distribucion_de, escala_por_jugadores, golpe_de_la_ronda, se_llega, vida_de_la_ronda,
    zombis_de_la_oleada, zombis_de_la_ronda, ArmaDePared, Barrera, Distribucion, Eje, BRAZO_DER,
    BRAZO_IZQ, PIERNA_DER, PIERNA_IZQ,
};
use cocora_rules::zombis_datos as cfg;
use cocora_sim::config_datos::move_mode;
use cocora_sim::mapa::MapaFisico;
use serde_json::json;

/// Una partida de zombis recién empezada, con los avisos del inicio ya sacados.
fn partida(personas: usize) -> Sala {
    partida_en(personas, "pueblo_atomico")
}

/// Una partida del modo en ese mapa.
fn partida_en(personas: usize, mapa: &str) -> Sala {
    let mut s = jugando(personas, json!({ "zombies": true, "mapId": mapa }));
    s.sacar_avisos();
    s
}

/// La distribución del Pueblo atómico, la de las pruebas de siempre.
fn dist() -> &'static Distribucion {
    distribucion_de("pueblo_atomico").expect("el Pueblo tiene distribución")
}

fn zm(s: &Sala) -> &Zombis {
    match &s.partida.as_ref().expect("sin partida").tipo {
        Tipo::Zombis(z) => z,
        _ => panic!("no es una partida de zombis"),
    }
}

fn puntos(s: &Sala, id: &str) -> f64 {
    zm(s).cuentas[id].puntos
}

/// Sin más zombis por salir en la ronda: solo los que ponga la prueba.
fn sin_cola(s: &mut Sala) {
    let Some(Tipo::Zombis(z)) = s.partida.as_mut().map(|p| &mut p.tipo) else {
        panic!("no es una partida de zombis");
    };
    z.por_salir = 0.0;
}

fn dar_puntos(s: &mut Sala, id: &str, cuantos: f64) {
    let Some(Tipo::Zombis(z)) = s.partida.as_mut().map(|p| &mut p.tipo) else {
        panic!("no es una partida de zombis");
    };
    z.cuentas[id].puntos = cuantos;
}

/// Los zombis vivos, por su puesto en la sala.
fn zombis_vivos(s: &Sala) -> Vec<usize> {
    let todos = 0..s.jugadores.len();
    todos
        .filter(|&i| s.jugadores[i].zombi.is_some() && s.jugadores[i].vivo)
        .collect()
}

/// Un zombi nuevo de la ronda en curso: su id.
fn zombi_nuevo(s: &mut Sala) -> String {
    assert!(s.aparecer_zombi(), "no hubo dónde poner el zombi");
    s.jugadores.last().expect("hay alguien").0.clone()
}

/// Un golpe de `de` a `a`.
fn golpe(s: &mut Sala, a: &str, de: &str, cantidad: f64, d: Dano) {
    let atacante = Atacante::es(&s.jugadores[lugar(s, de)]);
    let i = lugar(s, a);
    let d = Dano {
        atacante: Some(atacante),
        ..d
    };
    s.danar(i, cantidad, d);
}

fn con(causa: &'static str) -> Dano {
    Dano::de(causa)
}

fn a_la_cabeza(causa: &'static str) -> Dano {
    Dano {
        a_la_cabeza: true,
        zona: Some(Zona::Cabeza),
        ..Dano::de(causa)
    }
}

fn hp(s: &Sala, id: &str) -> f64 {
    s.jugadores[id].hp
}

/// La primera ronda ya en curso, sin esperar los 6 s del comienzo.
fn en_la_primera_ronda(personas: usize) -> Sala {
    let mut s = partida(personas);
    s.empezar_ronda_de_zombis(1.0);
    s.sacar_avisos();
    s
}

fn llevar_a(s: &mut Sala, id: &str, sitio: [f64; 2]) {
    let i = lugar(s, id);
    poner_en(s, i, sitio);
}

fn comprar(s: &mut Sala, clase: &str, cual: &str) -> bool {
    s.comprar_en_zombis("p1", clase, cual)
}

#[test]
fn empieza_en_el_escenario_de_noche_solo_con_la_pistola_y_500_puntos_sin_bots() {
    let mut s = super::sala_de_espera(1);
    pedir(&mut s, "add_bot", "p1", json!({}));
    pedir(&mut s, "start_game", "p1", json!({ "zombies": true }));
    assert_eq!(s.fase, Fase::Jugando);
    assert_eq!(s.map_id, "cocora", "sin mapId, el mapa elegido en la sala");
    assert!(s.de_noche);
    assert_eq!(puntos(&s, "p1"), cfg::START_POINTS);
    let l = &s.jugadores["p1"].lleva;
    assert_eq!(l.equipped, cfg::START_WEAPON);
    let pistola = l.armas.get(cfg::START_WEAPON).expect("tiene ranura");
    assert!(pistola.unlocked && pistola.mag > 0.0);
    assert_eq!(l.reserve_ammo, cfg::START_RESERVE_AMMO);
    assert_eq!(
        l.throwables.get(cfg::START_GRENADE_TYPE).unwrap_or(0.0),
        0.0,
        "las granadas se compran"
    );
    assert_eq!(s.jugadores.values().filter(|p| p.es_bot).count(), 0);
    assert_eq!(zm(&s).ronda, 0.0);
    let inicio = avisos(&mut s, "game_started").pop().expect("hubo inicio");
    assert_eq!(inicio["zombies"]["round"], 0.0);
    assert_eq!(inicio["zombies"]["state"], "break");
    assert_eq!(inicio["zombies"]["points"]["p1"], cfg::START_POINTS);
    assert!(
        inicio["practiceLoadouts"]["p1"].is_object(),
        "el cliente recibe su inventario"
    );
    assert!(inicio.get("teams").is_none());
}

#[test]
fn las_rondas_traen_manadas_en_sitios_al_azar_y_al_matarlas_sale_el_jefe_y_luego_la_pausa() {
    let mut s = partida(1);
    let p1 = lugar(&s, "p1");
    s.jugadores[p1].dios = true; // aquí no se mira el golpe de los zombis
    let espera = (cfg::FIRST_ROUND_DELAY_MS / super::TICK) as usize;
    ticks(&mut s, espera - 2);
    assert_eq!(zm(&s).ronda, 0.0);
    ticks(&mut s, 4);
    assert_eq!(zm(&s).ronda, 1.0);
    assert!(zm(&s).peleando);
    let total = zombis_de_la_ronda(1.0, 1.0);
    let olas = cfg::WAVES_PER_ROUND;
    let primera = zombis_de_la_oleada(total, 1.0, olas);
    assert!(primera < total);
    let ronda = avisos(&mut s, "zombie_round")
        .pop()
        .expect("avisó la ronda");
    let aviso =
        json!({ "round": 1.0, "total": total, "wave": 1.0, "waves": olas, "waveTotal": primera });
    assert_eq!(ronda, aviso);

    // La primera manada: de 4 a 7, todos juntos, lejos de los bordes fijos de antes y a tiro de la persona
    let manada = zombis_vivos(&s);
    let cuantos = manada.len() as f64;
    assert!(
        cuantos <= cfg::PACK_MAX && (cuantos >= cfg::PACK_MIN || cuantos == primera),
        "{cuantos}"
    );
    assert_eq!(zm(&s).por_salir, primera - cuantos);
    let sitios: Vec<[f64; 2]> = { manada.iter() }
        .map(|&i| [s.jugadores[i].cuerpo.x, s.jugadores[i].cuerpo.z])
        .collect();
    let c = &s.jugadores["p1"].cuerpo;
    for [x, z] in &sitios {
        let de_la_primera = js_hypot(x - sitios[0][0], z - sitios[0][1]);
        assert!(
            de_la_primera <= cfg::PACK_RADIUS * 2.0 + 2.0,
            "{de_la_primera}"
        );
        let de_la_persona = js_hypot(x - c.x, z - c.z);
        assert!(de_la_persona >= cfg::SPAWN_MIN_DIST - cfg::PACK_RADIUS - 2.0);
        assert!(de_la_persona <= cfg::SPAWN_MAX_DIST + cfg::PACK_RADIUS + 2.0);
        assert!(z.abs() < 70.0, "nació en el borde: {z}");
    }

    // Manada tras manada, hasta que sale toda la cola
    let mut vueltas = 0;
    while zm(&s).por_salir > 0.0 && vueltas < 2000 {
        ticks(&mut s, 1);
        vueltas += 1;
    }
    assert_eq!(zm(&s).por_salir, 0.0);
    assert_eq!(zombis_vivos(&s).len(), primera as usize);
    for i in zombis_vivos(&s) {
        let z = &s.jugadores[i];
        assert!(z.id.starts_with("zombie_1_"), "{}", z.id);
        assert_eq!(z.hp_max, vida_de_la_ronda(1.0));
        assert!(cfg::CHARACTERS.contains(&z.personaje));
        assert_eq!(z.lleva.equipped, "fists");
    }

    // Mueren todos: cae la primera oleada y viene una pausa para comprar; luego las otras dos
    let matar_a_todos = |s: &mut Sala| {
        for i in zombis_vivos(s) {
            let id = s.jugadores[i].id.clone();
            golpe(s, &id, "p1", 99_999.0, con("pistol"));
        }
    };
    matar_a_todos(&mut s);
    assert_eq!(zm(&s).bajas, primera);
    s.sacar_avisos();
    ticks(&mut s, 1);
    assert!(!zm(&s).peleando);
    let pausa = avisos(&mut s, "zombie_round");
    let aviso = json!({ "round": 1.0, "wave": 1.0, "waves": olas, "waveCleared": true, "nextInMs": cfg::WAVE_BREAK_MS });
    assert_eq!(pausa, vec![aviso]);
    let espera = (cfg::WAVE_BREAK_MS / super::TICK) as usize;
    ticks(&mut s, espera - 2);
    assert_eq!((zm(&s).oleada, zm(&s).peleando), (1.0, false));
    for oleada in 2..=(olas as usize) {
        ticks(&mut s, if oleada == 2 { 3 } else { espera + 1 });
        assert_eq!((zm(&s).oleada, zm(&s).peleando), (oleada as f64, true));
        let mut vueltas = 0;
        while zm(&s).por_salir > 0.0 && vueltas < 2000 {
            ticks(&mut s, 1);
            vueltas += 1;
        }
        let suyos = zombis_de_la_oleada(total, oleada as f64, olas);
        assert_eq!(zombis_vivos(&s).len(), suyos as usize, "oleada {oleada}");
        matar_a_todos(&mut s);
        if oleada < olas as usize {
            ticks(&mut s, 1);
            assert!(!zm(&s).peleando);
        }
    }
    // Tras la última, la ronda no acaba: viene el jefe
    assert_eq!(zm(&s).bajas, total);
    s.sacar_avisos();
    ticks(&mut s, 1);
    assert!(zm(&s).peleando);
    let llega = avisos(&mut s, "zombie_boss");
    let (nombre, _, _, vida, ..) = cfg::BOSSES[0];
    assert_eq!(
        llega,
        vec![json!({ "action": "incoming", "name": nombre, "inMs": cfg::BOSS_DELAY_MS })]
    );
    let espera = (cfg::BOSS_DELAY_MS / super::TICK) as usize;
    ticks(&mut s, espera - 2);
    assert!(zombis_vivos(&s).is_empty());
    ticks(&mut s, 3);
    let jefe = format!("zombie_1{}", cfg::BOSS_SUFFIX);
    assert_eq!(zm(&s).jefe.as_deref(), Some(jefe.as_str()));
    let j = &s.jugadores[&jefe];
    assert_eq!((j.hp, j.hp_max, j.nombre.as_str()), (vida, vida, nombre));
    assert!(j.zombi.as_deref().is_some_and(|z| z.es_jefe()));
    let sale = avisos(&mut s, "zombie_boss");
    assert!(sale
        .iter()
        .any(|a| a["action"] == "spawn" && a["id"] == jefe.as_str()));

    // Cae el jefe: puntos para quien está en pie, munición en el suelo, y ahora sí la pausa y la ronda 2
    let antes = puntos(&s, "p1");
    golpe(&mut s, &jefe, "p1", 99_999.0, con("pistol"));
    assert_eq!(
        puntos(&s, "p1"),
        antes + cfg::POINTS_KILL_BODY + cfg::BOSS_POINTS
    );
    assert_eq!(zm(&s).bajas, total + 1.0);
    let cae = avisos(&mut s, "zombie_powerup");
    assert!(cae
        .iter()
        .any(|a| a["action"] == "spawn" && a["type"] == "maxAmmo"));
    ticks(&mut s, 1);
    assert!(!zm(&s).peleando);
    let rondas = avisos(&mut s, "zombie_round");
    assert!(rondas
        .iter()
        .any(|r| r["cleared"] == true && r["round"] == 1.0));
    let pausa = (cfg::ROUND_BREAK_MS / super::TICK) as usize;
    ticks(&mut s, pausa - 2);
    assert_eq!(zm(&s).ronda, 1.0);
    ticks(&mut s, 3);
    assert_eq!(zm(&s).ronda, 2.0);
    assert_eq!(zm(&s).jefe, None, "el jefe de la ronda 2 aún no sale");
}

#[test]
fn al_jefe_no_lo_mata_un_tiro_a_la_cabeza_tumba_casas_y_pisa_a_los_que_tiene_cerca() {
    let mut s = en_la_primera_ronda(2);
    sin_cola(&mut s);
    s.aparecer_jefe();
    let jefe = format!("zombie_1{}", cfg::BOSS_SUFFIX);
    let (_, _, habilidad, ..) = cfg::BOSSES[0];
    assert_eq!(habilidad, "slam");
    // Con dos personas trae más vida
    let vida = cocora_rules::zombis::jefe_de_la_ronda(1.0, 2.0).vida;
    assert_eq!(vida, 2400.0 * (1.0 + cfg::PER_PLAYER_BOSS_HP));
    // La cabeza le duele el doble, pero no lo mata ni pierde nada
    golpe(&mut s, &jefe, "p1", 100.0, a_la_cabeza("pistol"));
    assert_eq!(hp(&s, &jefe), vida - 100.0 * cfg::BOSS_HEADSHOT_MULT);
    let pierna = Dano {
        zona: Some(Zona::Pierna),
        ..con("pistol")
    };
    golpe(&mut s, &jefe, "p1", 1500.0, pierna);
    assert_eq!(perdidas_de(&s, &jefe), 0);
    assert!(s.jugadores[&jefe].vivo);

    // Pegado a una casa: la tumba, y por donde estaba se pasa
    let de_casa = |c: &cocora_map::espacial::Colisionador| c.enabled && c.tag == "scenario_house";
    let antes = mapa(&mut s)
        .colisionadores()
        .todos()
        .iter()
        .filter(|c| de_casa(c))
        .count();
    let pared = { mapa(&mut s).colisionadores().todos().iter() }
        .find(|c| de_casa(c))
        .map(|c| c.xz())
        .expect("hay casas");
    let junto = [pared[0] - 1.0, (pared[2] + pared[3]) / 2.0];
    let p1 = lugar(&s, "p1");
    s.jugadores[p1].dios = true; // su presa: no se mira el zarpazo
    llevar_a(&mut s, "p2", [junto[0] - 5.0, junto[1]]);
    llevar_a(&mut s, "p1", [junto[0] - 2.0, junto[1]]);
    llevar_a(&mut s, &jefe, junto);
    s.sacar_avisos();
    ticks(&mut s, 1);
    let quedan = mapa(&mut s)
        .colisionadores()
        .todos()
        .iter()
        .filter(|c| de_casa(c))
        .count();
    assert!(quedan < antes, "{quedan} de {antes}");
    let cae = avisos(&mut s, "zombie_boss");
    let huella =
        { cae.iter().find(|a| a["action"] == "raze") }.expect("avisó la casa")["box"].clone();
    assert_eq!(json!(zm(&s).casas_caidas), json!([huella]));
    assert!(huella[0].as_f64() <= Some(pared[0]) && huella[1].as_f64() >= Some(pared[1]));
    assert_eq!(
        s.estado_de_zombis().expect("hay modo")["razed"],
        json!([huella])
    );

    // Y a los que tiene cerca les cae el pisotón, menos fuerte cuanto más lejos
    let mut pisa = Vec::new();
    let mut vueltas = 0;
    while pisa.is_empty() && vueltas < 300 {
        ticks(&mut s, 1);
        vueltas += 1;
        pisa = avisos(&mut s, "zombie_boss");
        pisa.retain(|a| a["action"] == "slam");
    }
    assert_eq!(pisa.len(), 1, "no pisó");
    let (j, q) = (&s.jugadores[&jefe].cuerpo, &s.jugadores["p2"].cuerpo);
    let lejos = js_hypot(j.x - q.x, j.z - q.z);
    let golpe = cfg::BOSS_SLAM_DAMAGE * (1.0 - 0.6 * (lejos / cfg::BOSS_SLAM_RADIUS));
    assert!(
        (hp(&s, "p2") - (cfg::PLAYER_HP - golpe)).abs() < 1e-9,
        "{}",
        hp(&s, "p2")
    );
}

#[test]
fn los_puntos_son_10_por_impacto_60_por_baja_100_a_la_cabeza_y_130_con_el_machete() {
    let mut s = en_la_primera_ronda(1);
    let z = zombi_nuevo(&mut s);
    golpe(&mut s, &z, "p1", 20.0, con("pistol"));
    assert_eq!(puntos(&s, "p1"), 510.0);
    let aviso = avisos(&mut s, "zombie_points").pop().expect("le avisó");
    assert_eq!(aviso["gain"], 10.0);
    assert_eq!(aviso["reason"], "hit");
    assert!(aviso["at"].is_object());
    golpe(&mut s, &z, "p1", 9999.0, con("pistol"));
    assert_eq!(puntos(&s, "p1"), 570.0, "la baja no suma además el impacto");
    let z = zombi_nuevo(&mut s);
    golpe(&mut s, &z, "p1", 1.0, a_la_cabeza("pistol"));
    assert!(!s.jugadores[&z].vivo, "en la cabeza muere");
    assert_eq!(puntos(&s, "p1"), 670.0);
    let z = zombi_nuevo(&mut s);
    golpe(&mut s, &z, "p1", 9999.0, con("fists"));
    assert_eq!(puntos(&s, "p1"), 800.0);
    assert_eq!(zm(&s).bajas, 3.0);
    assert_eq!(s.jugadores["p1"].bajas, 3.0);
    let drones = s.jugadores["p1"].drones.unwrap_or_default();
    assert_eq!(drones, [0.0; 2], "sin el bono del dron");
    assert!(s.drones.is_empty());
}

#[test]
fn las_personas_no_se_hieren_entre_si_ni_los_zombis_entre_ellos() {
    let mut s = en_la_primera_ronda(2);
    golpe(&mut s, "p2", "p1", 50.0, con("pistol"));
    assert_eq!(hp(&s, "p2"), cfg::PLAYER_HP);
    let (a, b) = (zombi_nuevo(&mut s), zombi_nuevo(&mut s));
    let vida = hp(&s, &b);
    golpe(&mut s, &b, &a, 50.0, con("zombie"));
    assert_eq!(hp(&s, &b), vida);
    golpe(&mut s, "p2", &a, 50.0, con("zombie"));
    assert_eq!(hp(&s, "p2"), cfg::PLAYER_HP - 50.0);
    golpe(&mut s, &b, "p1", 20.0, con("pistol"));
    assert_eq!(hp(&s, &b), vida - 20.0);
}

#[test]
fn rodeada_por_la_manada_a_una_persona_no_le_pegan_todos_a_la_vez() {
    let mut s = en_la_primera_ronda(1);
    sin_cola(&mut s);
    let c = &s.jugadores["p1"].cuerpo;
    let (x, zz) = (c.x, c.z);
    for lado in [[0.9, 0.0], [-0.9, 0.0], [0.0, 0.9], [0.0, -0.9]] {
        let z = zombi_nuevo(&mut s);
        llevar_a(&mut s, &z, [x + lado[0], zz + lado[1]]);
    }
    s.sacar_avisos();
    // Los cuatro la alcanzan, pero solo pega uno; el siguiente, tras hitGraceMs
    let respiro = (cfg::HIT_GRACE_MS / super::TICK) as usize;
    ticks(&mut s, respiro - 1);
    assert_eq!(avisos(&mut s, "zombie_attack").len(), 1);
    let golpe = golpe_de_la_ronda(1.0);
    assert_eq!(hp(&s, "p1"), cfg::PLAYER_HP - golpe);
    ticks(&mut s, 2);
    assert_eq!(avisos(&mut s, "zombie_attack").len(), 1);
    assert_eq!(hp(&s, "p1"), cfg::PLAYER_HP - 2.0 * golpe);
}

#[test]
fn un_zombi_llega_hasta_la_persona_y_la_golpea_y_sin_nadie_en_pie_termina_la_partida() {
    let mut s = en_la_primera_ronda(1);
    let z = zombi_nuevo(&mut s);
    let c = &s.jugadores["p1"].cuerpo;
    let (x, zz) = (c.x, c.z);
    // A 6 m, por la calle: camina hasta la persona
    llevar_a(&mut s, &z, [x + 6.0, zz]);
    ticks(&mut s, 1);
    assert_eq!(hp(&s, "p1"), cfg::PLAYER_HP, "todavía no la alcanza");
    let mut tardo = 0;
    while hp(&s, "p1") == cfg::PLAYER_HP && tardo < 200 {
        ticks(&mut s, 1);
        tardo += 1;
    }
    // En la primera oleada pegan flojo
    let golpe = golpe_de_la_ronda(1.0);
    assert!(golpe < cfg::HIT_DAMAGE / 2.0);
    assert_eq!(hp(&s, "p1"), cfg::PLAYER_HP - golpe);
    let c = &s.jugadores[&z].cuerpo;
    assert!(js_hypot(c.x - x, c.z - zz) < cfg::HIT_RANGE + 0.5);
    let zarpazos = avisos(&mut s, "zombie_attack");
    assert_eq!(zarpazos, vec![json!({ "zombieId": z, "targetId": "p1" })]);
    // El segundo golpe llega tras hitCooldownMs, y siguen hasta tumbarla
    let espera = (cfg::HIT_COOLDOWN_MS / super::TICK) as usize;
    ticks(&mut s, espera - 2);
    assert_eq!(hp(&s, "p1"), cfg::PLAYER_HP - golpe);
    ticks(&mut s, 4);
    assert_eq!(hp(&s, "p1"), cfg::PLAYER_HP - 2.0 * golpe);
    assert!(s.jugadores["p1"].vivo);
    let faltan = js::ceil(cfg::PLAYER_HP / golpe) as usize - 2;
    ticks(&mut s, (espera + 1) * faltan);
    assert!(!s.jugadores["p1"].vivo);
    assert_eq!(s.fase, Fase::Terminada);
    let fin = avisos(&mut s, "game_over").pop().expect("hubo final");
    assert_eq!(fin["winnerId"], json!(null));
    assert_eq!(fin["winnerName"], "Ronda 1");
    assert_eq!(fin["zombies"]["round"], 1.0);
    assert_eq!(fin["ranking"][0]["id"], "p1");
    assert!(!s.de_noche, "vuelve la hora de la sala");
}

fn js_hypot(a: f64, b: f64) -> f64 {
    cocora_math::js::hypot(&[a, b])
}

#[test]
fn la_vida_vuelve_sola_y_quien_cae_vuelve_en_la_ronda_siguiente() {
    let mut s = en_la_primera_ronda(2);
    sin_cola(&mut s);
    let z = zombi_nuevo(&mut s);
    golpe(&mut s, "p1", &z, 60.0, con("zombie"));
    assert_eq!(hp(&s, "p1"), 40.0);
    let i = lugar(&s, &z);
    s.jugadores[i].quieto = true;
    s.jugadores[i].zombi = None; // ya no persigue a nadie
                                 // Otro, encerrado tras la barrera del este: la ronda sigue sin que nadie llegue hasta las personas
    let lejos = zombi_nuevo(&mut s);
    llevar_a(&mut s, &lejos, [40.0, 60.0]);
    let espera = (cfg::REGEN_DELAY_MS / super::TICK) as usize;
    ticks(&mut s, espera - 2);
    assert_eq!(hp(&s, "p1"), 40.0);
    ticks(&mut s, 2 + 10);
    let sube = hp(&s, "p1");
    assert!(sube > 40.0 && sube < cfg::PLAYER_HP, "{sube}");
    ticks(&mut s, 60);
    assert_eq!(hp(&s, "p1"), cfg::PLAYER_HP);

    // Cae p2: la partida sigue, pero no vuelve sola, ni en la siguiente ronda
    let z = zombi_nuevo(&mut s);
    dar_puntos(&mut s, "p2", 1234.0);
    golpe(&mut s, "p2", &z, 999.0, con("zombie"));
    assert!(!s.jugadores["p2"].vivo);
    assert_eq!(s.fase, Fase::Jugando);
    s.sacar_avisos();
    s.empezar_ronda_de_zombis(2.0);
    assert!(!s.jugadores["p2"].vivo, "sin el cartel no vuelve");
    assert!(avisos(&mut s, "zombie_respawn").is_empty());

    // p1 paga el cartel de revivir: lejos de él no se puede, y vuelve al empezar la siguiente oleada
    dar_puntos(&mut s, "p1", cfg::COSTS_REVIVE + 100.0);
    assert!(!comprar(&mut s, "revive", "revive"), "lejos del cartel");
    llevar_a(&mut s, "p1", dist().revivir);
    assert!(comprar(&mut s, "revive", "revive"));
    assert_eq!(puntos(&s, "p1"), 100.0);
    assert_eq!(avisos(&mut s, "zombie_revive")[0]["by"], "p1");
    dar_puntos(&mut s, "p1", 9_000.0);
    assert!(!comprar(&mut s, "revive", "revive"), "ya está pagado");
    assert!(!s.jugadores["p2"].vivo, "no vuelve ya");
    s.empezar_oleada(2.0);
    let p2 = &s.jugadores["p2"];
    assert!(p2.vivo);
    assert_eq!(p2.hp, cfg::PLAYER_HP);
    assert_eq!(p2.lleva.equipped, cfg::START_WEAPON);
    assert_eq!(puntos(&s, "p2"), 1234.0);
    let vuelve = avisos(&mut s, "zombie_respawn").pop().expect("avisó");
    assert_eq!(vuelve["playerId"], "p2");
    assert_eq!(vuelve["loadout"]["equipped"], cfg::START_WEAPON);
    // Sin nadie caído, el cartel no cobra
    assert!(!comprar(&mut s, "revive", "revive"));
    assert_eq!(puntos(&s, "p1"), 9_000.0);
}

/// En cada uno de los cinco mapas: se empieza en la franja del centro, en tierra; los zombis nacen dentro del área, en
/// las franjas abiertas, en tierra y donde caben de pie; y una barrera se compra junto a su muro y abre su franja.
#[test]
fn se_juega_en_los_cinco_mapas_y_los_zombis_nacen_donde_deben() {
    for d in cfg::DISTRIBUCIONES.iter() {
        let mut s = partida_en(2, d.map_id);
        assert_eq!(s.map_id, d.map_id, "{}", d.map_id);
        assert!(s.de_noche);
        let area = zm(&s).area;
        if let Some(a) = d.area {
            assert_eq!(area, a);
        }
        let dentro = |x: f64, z: f64| x >= area[0] && x <= area[1] && z >= area[2] && z <= area[3];
        let agua = cocora_sim::colision::nivel_agua(mapa(&mut s));
        for id in ["p1", "p2"] {
            let c = &s.jugadores[id].cuerpo;
            assert!(
                dentro(c.x, c.z),
                "{}: {id} empieza fuera del área",
                d.map_id
            );
            assert!(c.y > agua, "{}: {id} empieza en el agua", d.map_id);
            assert!(
                se_llega(d, c.x, c.z, |_| false),
                "{}: {id} empieza en una franja cerrada",
                d.map_id
            );
        }
        // Tantas barreras como dice la distribución, cada una con sus tramos, y la cerca solo donde toca
        assert_eq!(zm(&s).barreras.len(), d.barreras.len(), "{}", d.map_id);
        for (id, cajas) in &zm(&s).barreras {
            assert!(!cajas.is_empty(), "{}: {id} sin tramos", d.map_id);
        }
        // Nacen manadas: todas dentro del área, en la franja del centro, en tierra y de pie
        for id in ["p1", "p2"] {
            let i = lugar(&s, id);
            s.jugadores[i].dios = true;
        }
        // Dónde nace cada uno: se mira en el tick en que aparece, antes de que se separen o echen a andar
        s.empezar_ronda_de_zombis(1.0);
        let mut nacidos: Vec<(String, f64, f64, f64)> = Vec::new();
        for _ in 0..4 {
            ticks(&mut s, 1);
            for i in zombis_vivos(&s) {
                let id = &s.jugadores[i].id;
                if !nacidos.iter().any(|n| &n.0 == id) {
                    let c = &s.jugadores[i].cuerpo;
                    nacidos.push((id.clone(), c.x, c.y, c.z));
                }
            }
        }
        assert!(
            nacidos.len() >= 4,
            "{}: solo {} zombis",
            d.map_id,
            nacidos.len()
        );
        for (id, x, y, z) in nacidos {
            assert!(
                dentro(x, z),
                "{}: {id} nació fuera del área ({x}, {z})",
                d.map_id
            );
            assert!(y > agua, "{}: {id} nació en el agua", d.map_id);
            assert!(
                se_llega(d, x, z, |_| false),
                "{}: {id} nació en una franja cerrada ({x}, {z})",
                d.map_id
            );
            assert!(
                s.sitio_libre(x, z),
                "{}: {id} nació donde no cabe ({x}, {z})",
                d.map_id
            );
        }
        // La primera barrera se compra a un paso de su muro, desde el lado del centro
        let b = d.barreras[0];
        let [cx, cz] = d.centro;
        let junto = match b.eje {
            Eje::X => [b.en + if cx < b.en { -1.5 } else { 1.5 }, cz],
            Eje::Z => [cx, b.en + if cz < b.en { -1.5 } else { 1.5 }],
        };
        dar_puntos(&mut s, "p1", b.costo);
        assert!(
            !comprar(&mut s, "barrier", b.id),
            "{}: lejos del muro",
            d.map_id
        );
        llevar_a(&mut s, "p1", junto);
        assert!(
            comprar(&mut s, "barrier", b.id),
            "{}: no se compró {}",
            d.map_id,
            b.id
        );
        assert!(zm(&s).abiertas.contains(&b.id));
        for &caja in &zm(&s).barreras[0].1.clone() {
            assert!(!mapa(&mut s).colisionadores().colisionador(caja).enabled);
        }
    }
}

#[test]
fn sin_barreras_compradas_los_zombis_solo_nacen_en_la_franja_del_centro() {
    let mut s = partida(1);
    let p1 = lugar(&s, "p1");
    s.jugadores[p1].dios = true;
    s.empezar_ronda_de_zombis(12.0);
    sin_cola(&mut s);
    // Manadas alrededor de un punto pegado a la barrera cerrada del este (como la que llama un jefe a su lado): se
    // reparten hasta 3,5 m, pero ninguna nace del otro lado
    let borde = { dist().barreras.iter() }
        .map(|b| b.en.abs())
        .fold(f64::INFINITY, f64::min);
    let mut vistos = 0;
    for k in 0..40 {
        let z = -40.0 + 2.0 * k as f64;
        s.aparecer_manada(cfg::PACK_MAX_SIZE, Some([borde - 0.8, z]));
        for i in zombis_vivos(&s) {
            let x = s.jugadores[i].cuerpo.x;
            assert!(x < borde, "{} nació en x = {x}", s.jugadores[i].id);
            s.jugadores[i].vivo = false;
            vistos += 1;
        }
    }
    assert!(vistos > 100, "{vistos}");
}

#[test]
fn al_volver_a_la_sala_no_queda_nada_del_modo() {
    let mut s = en_la_primera_ronda(1);
    zombi_nuevo(&mut s);
    assert!(s.de_noche);
    pedir(&mut s, "reset_lobby", "p1", json!({}));
    assert_eq!(s.fase, Fase::Sala);
    assert!(s.partida.is_none());
    assert_eq!(
        s.jugadores.values().filter(|p| p.zombi.is_some()).count(),
        0
    );
    assert!(!s.de_noche);
    // Y después se juega otro modo sin rastro de este
    pedir(&mut s, "start_game", "p1", json!({ "practice": true }));
    assert!(!s.en_zombis());
    assert!(!s.comprar_en_zombis("p1", "box", "box"));
}

#[test]
fn las_barreras_cierran_el_paso_y_se_compran_con_puntos_junto_a_ellas() {
    let mut s = en_la_primera_ronda(1);
    let Barrera {
        id: este,
        en: x_este,
        costo,
        ..
    } = dist().barreras[0];
    let muro = zm(&s).barreras[0].1.clone();
    assert!(!muro.is_empty());
    for &caja in &muro {
        assert!(mapa(&mut s).colisionadores().colisionador(caja).enabled);
    }
    // Los zombis solo nacen en la franja abierta
    for _ in 0..12 {
        let z = zombi_nuevo(&mut s);
        let x = s.jugadores[&z].cuerpo.x;
        assert!(
            x.abs() < x_este.abs() + 1.0,
            "nació en una franja cerrada ({x})"
        );
    }
    // Lejos no se compra; cerca, solo con puntos
    assert!(!comprar(&mut s, "barrier", este));
    llevar_a(&mut s, "p1", [x_este - 2.0, -24.0]);
    assert!(costo > cfg::START_POINTS);
    assert!(!comprar(&mut s, "barrier", este), "no le alcanza");
    assert_eq!(puntos(&s, "p1"), cfg::START_POINTS);
    dar_puntos(&mut s, "p1", 2000.0);
    s.sacar_avisos();
    assert!(comprar(&mut s, "barrier", este));
    assert_eq!(puntos(&s, "p1"), 2000.0 - costo);
    assert_eq!(zm(&s).abiertas, vec![este]);
    for &caja in &muro {
        assert!(!mapa(&mut s).colisionadores().colisionador(caja).enabled);
    }
    let aviso = avisos(&mut s, "zombie_barrier").pop().expect("avisó");
    assert_eq!(aviso, json!({ "id": este, "by": "p1", "name": "J1" }));
    assert!(!comprar(&mut s, "barrier", este), "ya estaba abierta");
    assert!(!comprar(&mut s, "barrier", "no_existe"));
    // Ahora también nacen en esa franja
    let mut afuera = 0;
    for _ in 0..40 {
        let z = zombi_nuevo(&mut s);
        if s.jugadores[&z].cuerpo.x > x_este + 1.0 {
            afuera += 1;
        }
    }
    assert!(afuera > 0);
}

#[test]
fn un_arma_de_pared_se_compra_y_si_ya_se_tiene_se_compra_su_municion() {
    let mut s = en_la_primera_ronda(1);
    let ArmaDePared {
        id: puesto,
        arma: tipo,
        sitio,
        costo,
        costo_municion,
    } = dist().armas[0];
    dar_puntos(&mut s, "p1", 2000.0);
    assert!(!comprar(&mut s, "weapon", puesto), "lejos del puesto");
    llevar_a(&mut s, "p1", sitio);
    s.sacar_avisos();
    assert!(comprar(&mut s, "weapon", puesto));
    assert_eq!(puntos(&s, "p1"), 2000.0 - costo);
    let l = &s.jugadores["p1"].lleva;
    assert!(l.armas.tiene(tipo));
    assert_eq!(l.equipped, tipo, "sale a la mano");
    assert!(
        !l.armas.tiene(cfg::START_WEAPON),
        "reemplaza a la del mismo grupo"
    );
    let a = arma(tipo).expect("existe");
    assert_eq!(l.armas.get(tipo).expect("ranura").mag, a.mag_size);
    let inventario = avisos(&mut s, "loot_picked").pop().expect("le llegó");
    assert_eq!(inventario["type"], tipo);
    assert_eq!(inventario["weapons"][tipo]["unlocked"], true);
    let municion = |s: &Sala| {
        let l = &s.jugadores["p1"].lleva;
        l.reserve_ammo + l.armas.get(tipo).expect("ranura").reserve
    };
    let antes = municion(&s);
    assert!(comprar(&mut s, "weapon", puesto));
    assert_eq!(puntos(&s, "p1"), 2000.0 - costo - costo_municion);
    assert!(municion(&s) > antes);
}

#[test]
fn la_caja_de_armas_da_una_al_azar_que_no_se_tiene_y_la_deja_en_la_mano() {
    let mut s = en_la_primera_ronda(1);
    llevar_a(&mut s, "p1", dist().caja);
    assert!(!comprar(&mut s, "box", "box"), "no le alcanza");
    dar_puntos(&mut s, "p1", 1000.0);
    assert!(comprar(&mut s, "box", "box"));
    assert_eq!(puntos(&s, "p1"), 1000.0 - cfg::COSTS_MYSTERY_BOX);
    let l = &s.jugadores["p1"].lleva;
    let salio: Vec<_> = { cfg::BOX_WEAPONS.iter() }
        .filter(|w| l.armas.tiene(w))
        .collect();
    assert_eq!(salio.len(), 1);
    assert_eq!(l.equipped, *salio[0]);
}

#[test]
fn las_granadas_se_compran_en_su_puesto_de_a_dos_y_hasta_cuatro() {
    let mut s = en_la_primera_ronda(1);
    sin_cola(&mut s);
    let granadas = |s: &Sala| {
        let l = &s.jugadores["p1"].lleva;
        l.throwables.get(cfg::START_GRENADE_TYPE).unwrap_or(0.0)
    };
    // Lejos del puesto no se compra
    assert!(!comprar(&mut s, "grenade", "grenade"));
    llevar_a(&mut s, "p1", dist().granadas);
    s.sacar_avisos();
    assert!(comprar(&mut s, "grenade", "grenade"));
    assert_eq!(granadas(&s), cfg::GRENADE_PACK);
    assert_eq!(puntos(&s, "p1"), cfg::START_POINTS - cfg::COSTS_GRENADES);
    let aviso = avisos(&mut s, "loot_picked").pop().expect("avisó");
    assert_eq!(
        aviso["throwables"][cfg::START_GRENADE_TYPE],
        cfg::GRENADE_PACK
    );
    // Sin puntos no hay más; con puntos, hasta el tope y ni una más
    assert!(!comprar(&mut s, "grenade", "grenade"));
    dar_puntos(&mut s, "p1", 5_000.0);
    assert!(comprar(&mut s, "grenade", "grenade"));
    assert_eq!(granadas(&s), cfg::GRENADE_MAX);
    assert!(!comprar(&mut s, "grenade", "grenade"));
    assert_eq!(puntos(&s, "p1"), 5_000.0 - cfg::COSTS_GRENADES);
}

#[test]
fn las_ventajas_se_compran_una_vez_y_se_pierden_al_caer() {
    let mut s = en_la_primera_ronda(1);
    dar_puntos(&mut s, "p1", 10_000.0);
    let puesto = |ventaja: &str| {
        let hallado = dist().ventajas.iter().find(|p| p.ventaja == ventaja);
        let p = hallado.expect("hay puesto");
        (p.id, p.sitio)
    };
    // Vida 250
    let (id, sitio) = puesto("health");
    llevar_a(&mut s, "p1", sitio);
    s.sacar_avisos();
    assert!(comprar(&mut s, "perk", id));
    assert_eq!(puntos(&s, "p1"), 10_000.0 - cfg::PERK_HEALTH_COST);
    assert_eq!(s.jugadores["p1"].hp_max, cfg::PERK_HEALTH_MAX_HP);
    assert_eq!(hp(&s, "p1"), cfg::PERK_HEALTH_MAX_HP);
    let aviso = avisos(&mut s, "zombie_perks").pop().expect("avisó");
    assert_eq!(aviso["perks"], json!(["health"]));
    assert_eq!(aviso["bought"], "health");
    assert!(!comprar(&mut s, "perk", id), "una sola vez");
    // Daño +50 %
    let (id, sitio) = puesto("damage");
    llevar_a(&mut s, "p1", sitio);
    assert!(comprar(&mut s, "perk", id));
    let z = zombi_nuevo(&mut s);
    let vida = hp(&s, &z);
    golpe(&mut s, &z, "p1", 20.0, con("pistol"));
    assert_eq!(hp(&s, &z), vida - 20.0 * cfg::PERK_DAMAGE_DAMAGE_MULT);
    golpe(&mut s, &z, "p1", 20.0, con("explosion"));
    assert_eq!(
        hp(&s, &z),
        vida - 20.0 * cfg::PERK_DAMAGE_DAMAGE_MULT - 20.0 * cfg::PERK_DAMAGE_DAMAGE_MULT,
        "la ventaja vale para todo golpe suyo que no mate de una"
    );
    // Segundo Aire: jugando solo cuesta menos, y levanta una vez
    let (id, sitio) = puesto("revive");
    llevar_a(&mut s, "p1", sitio);
    let antes = puntos(&s, "p1");
    assert!(comprar(&mut s, "perk", id));
    assert_eq!(puntos(&s, "p1"), antes - cfg::PERK_REVIVE_SOLO_COST);
    s.sacar_avisos();
    golpe(&mut s, "p1", &z, 9999.0, con("zombie"));
    assert!(s.jugadores["p1"].vivo);
    assert_eq!(hp(&s, "p1"), cfg::PERK_HEALTH_MAX_HP);
    let aviso = avisos(&mut s, "zombie_perks").pop().expect("avisó");
    assert_eq!(aviso["revived"], true);
    assert_eq!(aviso["perks"], json!(["health", "damage"]));
    golpe(&mut s, "p1", &z, 9999.0, con("zombie"));
    assert!(s.jugadores["p1"].vivo, "un momento a salvo");
    s.ahora += cfg::PERK_REVIVE_SHIELD_MS + 1.0;
    golpe(&mut s, "p1", &z, 9999.0, con("zombie"));
    assert!(!s.jugadores["p1"].vivo);
    assert_eq!(s.jugadores["p1"].hp_max, cfg::PLAYER_HP);
}

#[test]
fn la_maquina_de_mejora_dobla_el_dano_del_arma_de_la_mano_una_vez_por_arma() {
    let mut s = en_la_primera_ronda(1);
    llevar_a(&mut s, "p1", dist().mejora);
    assert!(!comprar(&mut s, "upgrade", "upgrade"), "no le alcanza");
    dar_puntos(&mut s, "p1", 12_000.0);
    s.sacar_avisos();
    assert!(comprar(&mut s, "upgrade", "upgrade"));
    assert_eq!(puntos(&s, "p1"), 12_000.0 - cfg::COSTS_UPGRADE);
    let aviso = avisos(&mut s, "zombie_perks").pop().expect("avisó");
    assert_eq!(aviso["upgraded"], json!([cfg::START_WEAPON]));
    assert_eq!(aviso["upgradedNow"], cfg::START_WEAPON);
    assert!(s.jugadores["p1"].lleva.reserve_ammo >= cfg::UPGRADE_RESERVE_AMMO);
    assert!(!comprar(&mut s, "upgrade", "upgrade"), "una vez por arma");
    let z = zombi_nuevo(&mut s);
    let vida = hp(&s, &z);
    golpe(&mut s, &z, "p1", 20.0, con(cfg::START_WEAPON));
    assert_eq!(hp(&s, &z), vida - 20.0 * cfg::UPGRADE_DAMAGE_MULT);
    golpe(&mut s, &z, "p1", 20.0, con("fists"));
    assert_eq!(hp(&s, &z), vida - 20.0 * cfg::UPGRADE_DAMAGE_MULT - 20.0);
    // A puños no hay nada que mejorar
    let p1 = lugar(&s, "p1");
    s.jugadores[p1].lleva.equipped = "fists";
    assert!(!comprar(&mut s, "upgrade", "upgrade"));
    // La mejora se va con el arma: la del mismo grupo la reemplaza
    let ArmaDePared {
        id: puesto,
        arma: tipo,
        sitio,
        ..
    } = dist().armas[0];
    llevar_a(&mut s, "p1", sitio);
    s.sacar_avisos();
    assert!(comprar(&mut s, "weapon", puesto));
    assert!(s.jugadores["p1"].lleva.armas.tiene(tipo));
    let aviso = avisos(&mut s, "zombie_perks").pop().expect("avisó");
    assert_eq!(aviso["upgraded"], json!([]));
}

#[test]
fn los_potenciadores_se_recogen_al_pasar_valen_para_todos_y_caducan() {
    let mut s = en_la_primera_ronda(1);
    let p1 = lugar(&s, "p1");
    s.jugadores[p1].dios = true;
    let aqui = s.jugadores[p1].pies();
    let lejos = [aqui[0] + 12.0, aqui[1], aqui[2]];

    // Dinamita: mueren todos los zombis vivos y da puntos
    let (a, b) = (zombi_nuevo(&mut s), zombi_nuevo(&mut s));
    s.poner_potenciador("nuke", aqui);
    let puesto = avisos(&mut s, "zombie_powerup").pop().expect("avisó");
    assert_eq!(puesto["action"], "spawn");
    assert_eq!(puesto["type"], "nuke");
    let antes = puntos(&s, "p1");
    ticks(&mut s, 1);
    assert!(!s.jugadores[&a].vivo && !s.jugadores[&b].vivo);
    assert_eq!(puntos(&s, "p1"), antes + cfg::POWERUP_NUKE_POINTS);
    let tomado = avisos(&mut s, "zombie_powerup").pop().expect("avisó");
    assert_eq!(tomado["action"], "take");
    assert_eq!(tomado["by"], "p1");

    // Tiro Mortal: cualquier bala mata
    s.poner_potenciador("instaKill", aqui);
    ticks(&mut s, 1);
    let z = zombi_nuevo(&mut s);
    golpe(&mut s, &z, "p1", 1.0, con("pistol"));
    assert!(!s.jugadores[&z].vivo);

    // Puntos Dobles
    s.poner_potenciador("doublePoints", aqui);
    ticks(&mut s, 1);
    let estado = s.estado_de_zombis().expect("se juega");
    assert!(estado["effects"]["instaKill"].as_f64() > Some(0.0));
    assert!(estado["effects"]["doublePoints"].as_f64() > Some(0.0));
    s.ahora += cfg::POWERUP_INSTA_KILL_MS; // ya sin Tiro Mortal, aún con Puntos Dobles
    s.poner_potenciador("doublePoints", aqui);
    ticks(&mut s, 1);
    let z = zombi_nuevo(&mut s);
    let antes = puntos(&s, "p1");
    golpe(&mut s, &z, "p1", 20.0, con("pistol"));
    assert_eq!(puntos(&s, "p1"), antes + cfg::POINTS_HIT * 2.0);

    // Munición Llena
    let l = &mut s.jugadores[p1].lleva;
    l.reserve_ammo = 0.0;
    l.armas.get_mut(cfg::START_WEAPON).expect("ranura").mag = 1.0;
    s.poner_potenciador("maxAmmo", aqui);
    ticks(&mut s, 1);
    let l = &s.jugadores[p1].lleva;
    assert_eq!(l.reserve_ammo, cfg::POWERUP_MAX_AMMO_RESERVE);
    let pistola = arma(cfg::START_WEAPON).expect("existe");
    assert_eq!(
        l.armas.get(cfg::START_WEAPON).expect("ranura").mag,
        pistola.mag_size
    );

    // Lejos de todos, se va solo
    s.sacar_avisos();
    s.poner_potenciador("nuke", lejos);
    ticks(&mut s, (cfg::POWERUP_LIFE_MS / super::TICK) as usize + 2);
    let avisados = avisos(&mut s, "zombie_powerup");
    assert!(avisados.iter().any(|a| a["action"] == "expire"));
    assert_eq!(
        s.estado_de_zombis().expect("se juega")["powerups"],
        json!([])
    );
}

#[test]
fn las_extremidades_se_pierden_por_el_lado_del_disparo() {
    let mut s = en_la_primera_ronda(1);
    let p1 = lugar(&s, "p1");
    s.jugadores[p1].dios = true;
    let z = zombi_nuevo(&mut s);
    let i = lugar(&s, &z);
    s.jugadores[i].cuerpo.yaw = 0.0;
    let c = &s.jugadores[i].cuerpo;
    let (x, y, zz) = (c.x, c.y, c.z);
    // Con yaw 0, +X del mundo es su izquierda
    let en = |zona: Zona, lado: f64| Dano {
        zona: Some(zona),
        punto: Some(Punto {
            x: x + lado,
            y: y + 0.5,
            z: zz,
        }),
        ..Dano::de("pistol")
    };
    let umbral = f64::max(
        cfg::LIMBS_MIN_DAMAGE,
        vida_de_la_ronda(1.0) * cfg::LIMBS_HP_FRACTION,
    );
    let perdidas = |s: &Sala| s.jugadores[i].zombi.as_ref().expect("es zombi").perdidas;
    golpe(&mut s, &z, "p1", umbral - 5.0, en(Zona::Pierna, 0.2));
    assert_eq!(perdidas(&s), 0, "todavía aguanta");
    s.sacar_avisos();
    golpe(&mut s, &z, "p1", 5.0, en(Zona::Pierna, 0.2));
    assert_eq!(perdidas(&s), PIERNA_IZQ);
    let aviso = avisos(&mut s, "zombie_limb").pop().expect("avisó");
    assert_eq!(aviso, json!({ "id": z, "limbs": PIERNA_IZQ }));
    // Por el mismo lado, ya sin esa pierna, se va la otra
    golpe(&mut s, &z, "p1", umbral, en(Zona::Pierna, 0.2));
    assert_eq!(perdidas(&s), PIERNA_IZQ | PIERNA_DER);
    assert!(s.jugadores[i].vivo);
    let estado = s.estado_de_zombis().expect("se juega");
    assert_eq!(estado["limbs"][&z], PIERNA_IZQ | PIERNA_DER);
    // Sin piernas se arrastra, despacio
    let antes = s.jugadores[i].pies();
    ticks(&mut s, 20);
    let c = &s.jugadores[i].cuerpo;
    assert!(c.is_prone);
    assert!(matches!(
        c.move_mode,
        move_mode::PRONE_CRAWL | move_mode::PRONE_IDLE
    ));
    let anduvo = js_hypot(c.x - antes[0], c.z - antes[2]);
    assert!(anduvo <= cfg::LIMBS_CRAWL_SPEED * 1.0 + 0.3, "{anduvo}");

    // Sin brazos pega menos
    s.jugadores[p1].dios = false;
    let z = zombi_nuevo(&mut s);
    let i = lugar(&s, &z);
    s.jugadores[i].cuerpo.yaw = 0.0;
    let c = &s.jugadores[i].cuerpo;
    let (x, y, zz) = (c.x, c.y, c.z);
    let en = |lado: f64| Dano {
        zona: Some(Zona::Brazo),
        punto: Some(Punto {
            x: x + lado,
            y: y + 1.2,
            z: zz,
        }),
        ..Dano::de("pistol")
    };
    golpe(&mut s, &z, "p1", umbral, en(-0.2));
    assert_eq!(perdidas_de(&s, &z), BRAZO_DER);
    golpe(&mut s, &z, "p1", umbral, en(-0.2));
    assert_eq!(perdidas_de(&s, &z), BRAZO_DER | BRAZO_IZQ);
    let c = &s.jugadores["p1"].cuerpo;
    let junto = [c.x + 0.8, c.z];
    llevar_a(&mut s, &z, junto);
    let otros: Vec<usize> = zombis_vivos(&s).into_iter().filter(|&k| k != i).collect();
    for k in otros {
        s.jugadores[k].quieto = true;
        s.jugadores[k].vivo = false;
    }
    ticks(&mut s, 1);
    assert_eq!(
        hp(&s, "p1"),
        cfg::PLAYER_HP - golpe_de_la_ronda(1.0) * cfg::LIMBS_NO_ARMS_DAMAGE
    );
}

fn perdidas_de(s: &Sala, id: &str) -> u8 {
    s.jugadores[id].zombi.as_ref().expect("es zombi").perdidas
}

#[test]
fn con_mas_personas_hay_mas_zombis_con_mas_vida_y_pegan_mas() {
    let mut s = en_la_primera_ronda(3);
    let escala = escala_por_jugadores(3.0);
    let estado = s.estado_de_zombis().expect("se juega");
    assert_eq!(estado["total"], zombis_de_la_ronda(1.0, 3.0));
    assert!(zombis_de_la_ronda(1.0, 3.0) > zombis_de_la_ronda(1.0, 1.0));
    let z = zombi_nuevo(&mut s);
    assert_eq!(hp(&s, &z), (vida_de_la_ronda(1.0) * escala.hp).round());
    // Su golpe también sube
    let c = &s.jugadores["p1"].cuerpo;
    let junto = [c.x + 0.8, c.z];
    llevar_a(&mut s, &z, junto);
    ticks(&mut s, 1);
    let golpeada = ["p1", "p2", "p3"]
        .into_iter()
        .find(|id| hp(&s, id) < cfg::PLAYER_HP)
        .expect("golpeó a alguien");
    assert_eq!(
        hp(&s, golpeada),
        cfg::PLAYER_HP - golpe_de_la_ronda(1.0) * escala.hit_damage
    );
}

#[test]
fn en_las_primeras_oleadas_caminan_y_pegan_flojo_y_luego_corren_y_pegan_fuerte() {
    let mut s = partida(1);
    let p1 = lugar(&s, "p1");
    s.jugadores[p1].dios = true;
    let de_la_ronda = |s: &mut Sala, ronda: f64| {
        s.empezar_ronda_de_zombis(ronda);
        let z = zombi_nuevo(s);
        let zombi = s.jugadores[&z].zombi.as_deref().expect("es zombi").clone();
        (zombi.rapidez(), zombi.golpe())
    };
    let (rapidez, golpe) = de_la_ronda(&mut s, 1.0);
    assert_eq!((rapidez, golpe), (cfg::WALK_SPEED, golpe_de_la_ronda(1.0)));
    let (rapidez, golpe) = de_la_ronda(&mut s, 12.0);
    assert!(rapidez > cfg::SPRINT_SPEED, "{rapidez}");
    assert_eq!(golpe, cfg::HIT_DAMAGE);
}

/// Un árbol grande del pueblo (tronco de 1 m y 7,7 m de alto): su caja.
fn un_arbol(s: &mut Sala) -> ([f64; 4], f64) {
    let todos = mapa(s).colisionadores().todos();
    let arbol = { todos.iter() }
        .find(|c| {
            let [a, b, c2, d] = c.xz();
            c.enabled
                && b - a < 1.1
                && d - c2 < 1.1
                && c.max_y() - c.min_y() > 7.0
                && a.abs() < 60.0
        })
        .expect("hay árboles");
    (arbol.xz(), arbol.max_y())
}

/// Hasta `cuantos` ticks: ¿subió el zombi hasta `alto` trepando (`VAULT_CLIMB`)?
fn sube_trepando(s: &mut Sala, z: &str, alto: f64, cuantos: usize) -> bool {
    let mut trepo = false;
    for _ in 0..cuantos {
        ticks(s, 1);
        trepo |= s.jugadores[z].cuerpo.move_mode == move_mode::VAULT_CLIMB;
        if s.jugadores[z].cuerpo.y > alto - 0.3 {
            return trepo;
        }
    }
    false
}

/// Una partida del pueblo en la ronda 1 con una sola persona (p1, invencible) y sin zombis por salir.
fn p1_sola(mapa: &str) -> Sala {
    let mut s = partida_en(1, mapa);
    s.empezar_ronda_de_zombis(1.0);
    sin_cola(&mut s);
    for i in zombis_vivos(&s) {
        s.jugadores[i].vivo = false;
    }
    let p1 = lugar(&s, "p1");
    s.jugadores[p1].dios = true;
    s
}

#[test]
fn los_zombis_trepan_al_arbol_donde_se_subio_la_persona() {
    let mut s = p1_sola("pueblo_atomico");
    let p1 = lugar(&s, "p1");
    let (caja, alto) = un_arbol(&mut s);
    let centro = [(caja[0] + caja[1]) / 2.0, (caja[2] + caja[3]) / 2.0];
    poner(&mut s, p1, [centro[0], alto, centro[1]]);
    let z = zombi_nuevo(&mut s);
    llevar_a(&mut s, &z, [centro[0] + 2.5, centro[1]]);
    assert!(sube_trepando(&mut s, &z, alto, 120), "no trepó el árbol");
    // Arriba, se le echa encima y la golpea
    ticks(&mut s, 40);
    let zarpazos = avisos(&mut s, "zombie_attack");
    assert!(!zarpazos.is_empty(), "no la alcanzó arriba");
}

/// Una casa del pueblo (caja sólida `scenario_house` de 8 m o más de lado y de 7 a 8 m de alto): `(caja xz, alto)`.
fn una_casa(s: &mut Sala) -> ([f64; 4], f64) {
    let todos = mapa(s).colisionadores().todos();
    let casa = { todos.iter() }
        .find(|c| {
            let [a, b, c2, d] = c.xz();
            let alto = c.max_y() - c.min_y();
            c.enabled
                && c.tag == "scenario_house"
                && c.walkable_top
                && b - a >= 8.0
                && d - c2 >= 8.0
                && (7.0..=8.0).contains(&alto)
        })
        .expect("hay casas");
    (casa.xz(), casa.max_y())
}

#[test]
fn los_zombis_trepan_la_casa_en_cuyo_techo_esta_la_persona() {
    let mut s = p1_sola("pueblo_atomico");
    let p1 = lugar(&s, "p1");
    let (caja, alto) = una_casa(&mut s);
    let centro = [(caja[0] + caja[1]) / 2.0, (caja[2] + caja[3]) / 2.0];
    // En medio del techo, a más de climbReach del borde: solo llega quien trepa el muro
    poner(&mut s, p1, [centro[0], alto, centro[1]]);
    let z = zombi_nuevo(&mut s);
    llevar_a(&mut s, &z, [caja[1] + 1.0, centro[1]]);
    assert!(sube_trepando(&mut s, &z, alto, 300), "no trepó la casa");
    // Arriba, cruza el techo hasta ella y la golpea
    ticks(&mut s, 200);
    assert!(
        !avisos(&mut s, "zombie_attack").is_empty(),
        "no la alcanzó en el techo"
    );
}

/// El eje en que es delgada una caja: hacia dónde se cruza una puerta o una ventana.
fn a_traves(s: &mut Sala, colisionador: usize) -> [f64; 2] {
    let [a, b, c, d] = mapa(s).colisionadores().colisionador(colisionador).xz();
    if b - a < d - c {
        [1.0, 0.0]
    } else {
        [0.0, 1.0]
    }
}

#[test]
fn los_zombis_tumban_a_golpes_la_puerta_que_les_cierra_el_paso() {
    let mut s = p1_sola("cocora");
    // Una puerta cerrada y entera (de noche lo están todas), que no sea contraventana
    let k = (0..s.plano.puertas.len())
        .find(|&k| {
            !s.plano.puertas[k].contraventana && !s.puertas[k].abierta && !s.puertas[k].destruida
        })
        .expect("hay puertas cerradas");
    let (x, z, col) = (
        s.plano.puertas[k].x,
        s.plano.puertas[k].z,
        s.plano.puertas[k].collider,
    );
    let [nx, nz] = a_traves(&mut s, col);
    let vida = s.puertas[k].hp;
    // La persona al otro lado de la puerta; el zombi, a un metro de ella
    llevar_a(&mut s, "p1", [x - nx * 3.0, z - nz * 3.0]);
    let zb = zombi_nuevo(&mut s);
    llevar_a(&mut s, &zb, [x + nx, z + nz]);
    let mut tumbada = false;
    for _ in 0..200 {
        ticks(&mut s, 1);
        if s.puertas[k].destruida {
            tumbada = true;
            break;
        }
    }
    assert!(
        tumbada,
        "la puerta sigue en pie con {} de vida",
        s.puertas[k].hp
    );
    // Un golpe cada hitCooldownMs, con el golpe de la ronda, y cada uno se avisa (el zarpazo y lo que le queda a la puerta)
    let golpes = js::ceil(vida / golpe_de_la_ronda(1.0)) as usize;
    let todos = s.sacar_avisos();
    let cuantos = |nombre: &str| todos.iter().filter(|a| a.nombre == nombre).count();
    assert_eq!(cuantos("door_state_changed"), golpes);
    assert_eq!(cuantos("zombie_attack"), golpes);
    let ultimo = todos
        .iter()
        .rev()
        .find(|a| a.nombre == "door_state_changed");
    assert_eq!(ultimo.expect("hubo avisos").datos["destroyed"], json!(true));
    assert!(!mapa(&mut s).colisionadores().colisionador(col).enabled);
}

#[test]
fn los_zombis_estallan_el_vidrio_que_tocan() {
    let mut s = p1_sola("cocora");
    let k = (0..s.plano.vidrios.len())
        .find(|&k| !s.vidrios_rotos[k])
        .expect("hay vidrios");
    let (x, z, col) = (
        s.plano.vidrios[k].x,
        s.plano.vidrios[k].z,
        s.plano.vidrios[k].collider,
    );
    let [nx, nz] = a_traves(&mut s, col);
    llevar_a(&mut s, "p1", [x - nx * 3.0, z - nz * 3.0]);
    let zb = zombi_nuevo(&mut s);
    llevar_a(&mut s, &zb, [x + nx, z + nz]);
    ticks(&mut s, 5);
    assert!(s.vidrios_rotos[k], "el vidrio sigue entero");
    let rotos = avisos(&mut s, "window_broken");
    assert_eq!(rotos.len(), 1);
    assert_eq!(rotos[0]["windowId"], json!(s.plano.vidrios[k].id));
    assert!(!mapa(&mut s).colisionadores().colisionador(col).enabled);
}

#[test]
fn ninguna_manada_nace_fuera_de_la_cerca() {
    let mut s = partida_en(2, "malecon_rio");
    let [min_x, max_x, min_z, max_z] = zm(&s).area;
    s.empezar_ronda_de_zombis(1.0);
    sin_cola(&mut s);
    // Con todas las barreras compradas, el barrio entero hasta la cerca; las personas en dos esquinas: las manadas se
    // sortean cerca de ellas, pegadas a la cerca
    let barreras: Vec<&'static str> = zm(&s).dist.barreras.iter().map(|b| b.id).collect();
    s.zm().expect("hay zombis").abiertas.extend(barreras);
    llevar_a(&mut s, "p1", [min_x + 3.0, min_z + 3.0]);
    llevar_a(&mut s, "p2", [max_x - 3.0, max_z - 3.0]);
    let mut nacidos = 0;
    for _ in 0..40 {
        let antes = s.jugadores.len();
        s.aparecer_manada(8.0, None);
        for p in s.jugadores.values().skip(antes) {
            let c = &p.cuerpo;
            assert!(
                c.x > min_x && c.x < max_x && c.z > min_z && c.z < max_z,
                "{} nació fuera de la cerca: ({}, {})",
                p.id,
                c.x,
                c.z
            );
            nacidos += 1;
        }
    }
    assert!(nacidos >= 40, "nacieron {nacidos}");
}

/// Una jardinera del pueblo (caja de 4 × 3 m y 1,77 m de alto): `(caja xz, alto)`.
fn una_jardinera(s: &mut Sala) -> ([f64; 4], f64) {
    let todos = mapa(s).colisionadores().todos();
    let jardinera = { todos.iter() }
        .find(|c| {
            let [a, b, c2, d] = c.xz();
            let (ancho, largo) = (b - a, d - c2);
            c.enabled
                && (c.max_y() - c.min_y() - 1.771).abs() < 0.05
                && ((ancho - 4.0).abs() < 0.05 && (largo - 3.0).abs() < 0.05
                    || (ancho - 3.0).abs() < 0.05 && (largo - 4.0).abs() < 0.05)
                && a.abs() < 60.0
        })
        .expect("hay jardineras");
    (jardinera.xz(), jardinera.max_y())
}

#[test]
fn desde_la_ronda_1_suben_a_la_jardinera_y_pegan_hacia_arriba() {
    let mut s = partida(1);
    s.empezar_ronda_de_zombis(1.0);
    sin_cola(&mut s);
    for i in zombis_vivos(&s) {
        s.jugadores[i].vivo = false;
    }
    let p1 = lugar(&s, "p1");
    s.jugadores[p1].dios = true;
    let (caja, alto) = una_jardinera(&mut s);
    let centro = [(caja[0] + caja[1]) / 2.0, (caja[2] + caja[3]) / 2.0];
    // En el centro, lejos de cualquier borde: abajo nadie la alcanza
    poner(&mut s, p1, [centro[0], alto, centro[1]]);
    let z = zombi_nuevo(&mut s);
    let lado = if caja[1] - caja[0] < caja[3] - caja[2] {
        [1.0, 0.0]
    } else {
        [0.0, 1.0]
    };
    let fuera = (if lado[0] > 0.0 {
        caja[1] - caja[0]
    } else {
        caja[3] - caja[2]
    }) / 2.0
        + 0.6;
    llevar_a(
        &mut s,
        &z,
        [centro[0] + lado[0] * fuera, centro[1] + lado[1] * fuera],
    );
    let mut subio = false;
    for _ in 0..120 {
        ticks(&mut s, 1);
        if s.jugadores[&z].cuerpo.y > alto - 0.3 {
            subio = true;
            break;
        }
    }
    let y = s.jugadores[&z].cuerpo.y;
    assert!(
        subio,
        "en la ronda 1 no subió a la jardinera: llegó a {y} de {alto}"
    );
    ticks(&mut s, 40);
    assert!(
        !avisos(&mut s, "zombie_attack").is_empty(),
        "arriba no la alcanzó"
    );

    // Al borde, el de abajo le pega con los brazos estirados sin tener que subir
    let mut s = partida(1);
    s.empezar_ronda_de_zombis(1.0);
    sin_cola(&mut s);
    for i in zombis_vivos(&s) {
        s.jugadores[i].vivo = false;
    }
    let p1 = lugar(&s, "p1");
    s.jugadores[p1].dios = true;
    let borde = fuera - 0.6 - 0.3;
    poner(
        &mut s,
        p1,
        [
            centro[0] + lado[0] * borde,
            alto,
            centro[1] + lado[1] * borde,
        ],
    );
    let z = zombi_nuevo(&mut s);
    llevar_a(
        &mut s,
        &z,
        [centro[0] + lado[0] * fuera, centro[1] + lado[1] * fuera],
    );
    avisos(&mut s, "zombie_attack");
    let mut pego_abajo = false;
    for _ in 0..30 {
        ticks(&mut s, 1);
        let abajo = s.jugadores[&z].cuerpo.y < alto - 1.0;
        pego_abajo |= abajo && !avisos(&mut s, "zombie_attack").is_empty();
    }
    assert!(pego_abajo, "desde abajo no le pegó a quien está al borde");
}

#[test]
fn el_jefe_se_para_y_le_arroja_algo_a_quien_esta_lejos_y_le_hace_dano_al_caer() {
    let mut s = en_la_primera_ronda(1);
    sin_cola(&mut s);
    for i in zombis_vivos(&s) {
        s.jugadores[i].vivo = false;
    }
    s.aparecer_jefe();
    let jefe = format!("zombie_1{}", cfg::BOSS_SUFFIX);
    let c = &s.jugadores["p1"].cuerpo;
    let (x, z) = (c.x, c.z);
    llevar_a(&mut s, &jefe, [x + 15.0, z]);
    s.sacar_avisos();
    // Todavía no le toca: no arroja nada nada más salir
    ticks(&mut s, 1);
    assert!(avisos(&mut s, "zombie_throw").is_empty());
    llevar_a(&mut s, &jefe, [x + 15.0, z]);
    s.jugadores[&jefe]
        .zombi
        .as_deref_mut()
        .expect("es zombi")
        .lanza_en = 0.0;
    ticks(&mut s, 1);
    let lanza = avisos(&mut s, "zombie_throw");
    assert_eq!(lanza.len(), 1, "no arrojó nada");
    let l = &lanza[0];
    assert_eq!(l["bossId"], jefe.as_str());
    assert!(
        ["rock", "dirt"].contains(&l["kind"].as_str().expect("tipo")),
        "{l}"
    );
    assert_eq!(l["releaseInMs"], cfg::BOSS_THROW_WINDUP_MS);
    assert_eq!(l["g"], cfg::BOSS_THROW_GRAVITY);
    assert!(l["vy"].as_f64().expect("vy") > 0.0, "sale hacia arriba");
    // Quieto mientras lo levanta
    let antes = s.jugadores[&jefe].pies();
    ticks(&mut s, 5);
    let ahora = s.jugadores[&jefe].pies();
    assert!(js_hypot(ahora[0] - antes[0], ahora[2] - antes[2]) < 0.05);
    // Cae sobre la persona quieta
    let mut cae = Vec::new();
    for _ in 0..60 {
        ticks(&mut s, 1);
        cae = avisos(&mut s, "zombie_throw_hit");
        if !cae.is_empty() {
            break;
        }
    }
    assert_eq!(cae.len(), 1, "no cayó");
    assert_eq!(cae[0]["targetId"], "p1", "{}", cae[0]);
    assert_eq!(hp(&s, "p1"), cfg::PLAYER_HP - cfg::BOSS_THROW_DAMAGE);
    assert_eq!(zm(&s).lanzados.len(), 0);
}

#[test]
fn si_todas_las_personas_abandonan_la_partida_termina() {
    let mut s = en_la_primera_ronda(2);
    pedir(&mut s, "player_forfeit", "p1", json!({}));
    assert_eq!(s.fase, Fase::Jugando);
    pedir(&mut s, "player_forfeit", "p2", json!({}));
    assert_ne!(s.fase, Fase::Jugando);
}

#[test]
fn las_bestias_nacen_a_su_talla_con_su_vida_y_no_pierden_extremidades() {
    let mut s = p1_sola("pueblo_atomico");
    // El cuerpo se sortea entre `CHARACTERS`: salen zombis hasta tener una bestia y uno corriente (los demás se retiran
    // para no llenar el cupo)
    let (mut bestia, mut corriente) = (None, None);
    for _ in 0..300 {
        let z = zombi_nuevo(&mut s);
        let personaje = s.jugadores[&z].personaje;
        let es_bestia = cfg::BEASTS.iter().any(|b| b.0 == personaje);
        let guardado = match (es_bestia, &bestia, &corriente) {
            (true, None, _) => bestia.insert(z.clone()),
            (false, _, None) => corriente.insert(z.clone()),
            _ => {
                s.jugadores[&z].vivo = false;
                continue;
            }
        };
        assert_eq!(guardado, &z);
        if bestia.is_some() && corriente.is_some() {
            break;
        }
    }
    let (bestia, corriente) = (
        bestia.expect("salió una bestia"),
        corriente.expect("salió uno corriente"),
    );
    let ajustes = cfg::BEASTS
        .iter()
        .find(|b| b.0 == s.jugadores[&bestia].personaje)
        .expect("está en la tabla");
    let zombi = |s: &Sala, id: &str| s.jugadores[id].zombi.as_deref().expect("es zombi").talla();
    assert_eq!(
        zombi(&s, &bestia),
        ajustes.1,
        "recibe los tiros a la escala de su cuerpo"
    );
    assert_eq!(zombi(&s, &corriente), 1.0);
    assert_eq!(
        s.jugadores[&bestia].hp,
        js::round(vida_de_la_ronda(1.0) * ajustes.3)
    );
    assert_eq!(s.jugadores[&corriente].hp, vida_de_la_ronda(1.0));
    // Un golpe en la pierna que a un zombi corriente se la quitaría: la bestia no tiene huesos del soldado que encoger
    let i = lugar(&s, &bestia);
    s.jugadores[i].cuerpo.yaw = 0.0;
    let c = &s.jugadores[i].cuerpo;
    let d = Dano {
        zona: Some(Zona::Pierna),
        punto: Some(Punto {
            x: c.x + 0.2,
            y: c.y + 0.5,
            z: c.z,
        }),
        ..Dano::de("pistol")
    };
    let umbral = f64::max(
        cfg::LIMBS_MIN_DAMAGE,
        s.jugadores[i].hp_max * cfg::LIMBS_HP_FRACTION,
    );
    golpe(&mut s, &bestia, "p1", umbral + 10.0, d);
    assert!(s.jugadores[i].vivo);
    assert_eq!(perdidas_de(&s, &bestia), 0);
    assert!(avisos(&mut s, "zombie_limb").is_empty());
}
