//! Bots junto al agua: levantar a quien cayó, caer y conducir (`reviveDistance.test.js`, `botsMalecon.test.js`).

use super::*;
use crate::bots_conducir::Viaje;
use crate::bots_equipo::MetaDeEquipo;
use crate::combate::{Atacante, Dano};
use crate::jugador::Punto;
use cocora_math::js;
use cocora_sim::colision::profundidad_agua;
use std::f64::consts::FRAC_1_SQRT_2;

/// Una orilla del Valle de estas partidas: tierra seca, y desde un metro hacia +x agua de nadar.
const ORILLA: V3 = [-64.5, 11.191_098_451_614_38, -293.0];
/// La altura del agua de nadar más honda, a 1 y a 8 m de la orilla.
const A_1_M: V3 = [-63.5, 10.711_311_101_913_452, -293.0];
const A_8_M: V3 = [-56.5, 9.850_000_381_469_727, -293.0];

/// `p1` tendido y un bot de su bando sin nadie más cerca. Devuelve el bot.
fn con_un_caido(en: V3) -> (Sala, usize) {
    let mut s = sala_de_espera(1);
    pedir(&mut s, "set_team", "p1", json!({ "team": "A" }));
    let config = json!({ "preset": "2v2", "fillBots": true, "revive": true });
    pedir(&mut s, "set_team_config", "p1", json!({ "config": config }));
    pedir(&mut s, "start_game", "p1", json!({ "teams": true }));
    let del_bando = |mismo: bool| {
        let suyo = s.jugadores[0].bando;
        let bots = s.jugadores.values().skip(1);
        1 + { bots }.take_while(|p| (p.bando == suyo) != mismo).count()
    };
    let (aliado, rival) = (del_bando(true), del_bando(false));
    poner_en(&mut s, 0, [40.0, 10.0]);
    s.jugadores[0].lleva.shield = 0.0;
    let atacante = Some(Atacante::es(&s.jugadores[rival]));
    let golpe = Dano {
        atacante,
        ..Dano::de("rifle")
    };
    s.danar(0, 999.0, golpe);
    let tendido = s.jugadores[0].abatido.as_mut().expect("quedó tendido");
    tendido.en = Punto::en(en);
    (s, aliado)
}

/// Adónde va por el caído y a qué velocidad. `None`: no va por él.
fn va_por_el(s: &mut Sala, bot: usize) -> Option<([f64; 2], f64)> {
    match s.meta_de_equipo(bot)? {
        MetaDeEquipo::Levantar { meta, rapidez, .. } => Some((meta, rapidez)),
        MetaDeEquipo::Buscar { .. } => None,
    }
}

#[test]
fn a_quien_cayo_cerca_de_la_orilla_lo_levantan_desde_tierra() {
    let (mut s, bot) = con_un_caido(A_1_M);
    // Seis metros tierra adentro
    poner_en(&mut s, bot, [ORILLA[0] - 6.0, ORILLA[2]]);
    let ([x, z], rapidez) = va_por_el(&mut s, bot).expect("no se descarta el cuerpo");
    assert!(rapidez > 0.0);
    let del_cuerpo = js::hypot(&[x - A_1_M[0], z - A_1_M[2]]);
    assert!(del_cuerpo > 0.0 && del_cuerpo <= 1.0 + 1e-6, "{del_cuerpo}");
    // En el puesto lo levanta
    poner_en(&mut s, bot, [x, z]);
    let (_, rapidez) = va_por_el(&mut s, bot).expect("sigue con él");
    assert_eq!(rapidez, 0.0);
    assert!(s.lo_reaniman("p1"));
}

#[test]
fn quien_no_puede_levantarlo_lo_deja_un_rato_y_despues_vuelve() {
    let (mut s, bot) = con_un_caido(A_1_M);
    poner_en(&mut s, bot, [ORILLA[0] - 6.0, ORILLA[2]]);
    let (puesto, _) = va_por_el(&mut s, bot).expect("va por él");
    poner_en(&mut s, bot, puesto);
    s.jugadores[bot].cuerpo.is_swimming = true;
    let mut a_los = |ms: f64| {
        s.ahora = HORA + ms;
        s.jugadores[bot].cuerpo.is_swimming = ms < 4200.0;
        va_por_el(&mut s, bot).map(|(_, rapidez)| rapidez)
    };
    assert_eq!(a_los(0.0), Some(0.0), "quieto un momento");
    assert_eq!(a_los(600.0), Some(0.0));
    assert_eq!(a_los(1200.0), None, "lo deja");
    assert_eq!(a_los(4200.0), None, "un rato");
    assert!(a_los(10_200.0).is_some(), "después vuelve por él");
}

#[test]
fn a_quien_cayo_lejos_de_la_orilla_no_lo_buscan() {
    let (mut s, bot) = con_un_caido(A_8_M);
    poner(&mut s, bot, ORILLA);
    assert!(va_por_el(&mut s, bot).is_none());
}

#[test]
fn el_agua_honda_le_quita_la_caida_y_la_tierra_no() {
    let mut s = jugando(1, json!({ "botCount": 1, "botDifficulty": "easy" }));
    for ([x, _, z], ileso) in [(A_8_M, true), ([40.0, 0.0, 10.0], false)] {
        poner_en(&mut s, 1, [x, z]);
        let c = &mut s.jugadores[1].cuerpo;
        c.y += 25.0;
        c.on_ground = false;
        s.jugadores[1].pico_caida = s.jugadores[1].cuerpo.y;
        ticks(&mut s, 80);
        let p = &s.jugadores[1];
        assert!(p.cuerpo.on_ground, "ya llegó abajo");
        assert_eq!(p.vivo && p.hp == 100.0, ileso, "en {x}, {z}");
    }
}

/// `(cx, cz)` del corredor del Malecón, en el mundo.
fn del_corredor([cx, cz]: [f64; 2]) -> [f64; 2] {
    [(cx - cz) * FRAC_1_SQRT_2, (cx + cz) * FRAC_1_SQRT_2]
}

/// Un bot llega al volante, lanzado desde un punto del corredor hacia otro con el río detrás, y maneja 15 s hacia un
/// destino junto a la orilla. Devuelve si maniobró hacia atrás; falla si se moja.
fn al_volante_hacia_el_rio(desde: [f64; 2], hacia: [f64; 2]) -> bool {
    let opciones = json!({ "botCount": 1, "botDifficulty": "normal", "mapId": "malecon_rio" });
    let mut s = jugando(1, opciones);
    s.botin.clear();
    let [x, z] = del_corredor(desde);
    let hacia = del_corredor(hacia);
    let y = mapa(&mut s).piso_bajo(x, 3.0, z);
    let tesla = { s.vehiculos.values() }.position(|v| v.tipo.id == "tesla_m3");
    let v = tesla.expect("un carro");
    let rumbo = js::atan2(hacia[0] - x, hacia[1] - z);
    let c = &mut s.vehiculos[v].cuerpo;
    (c.x, c.y, c.z, c.heading) = (x, y + 0.1, z, rumbo);
    (c.vx, c.vy, c.vz) = (js::sin(rumbo) * 19.0, 0.0, js::cos(rumbo) * 19.0);
    let carro = c.id.clone().expect("con id");
    poner(&mut s, 1, [x + 1.5, y, z]);
    let bot = s.jugadores[1].id.clone();
    assert!(s.subir(&bot, &carro));
    s.jugadores[1].ia_mut().viaje = Some(Viaje {
        id: carro,
        meta: del_corredor([-261.0, -54.0]),
        conduce_desde: Some(0.0),
        ..Viaje::default()
    });
    let mut retrocede = false;
    for _ in 0..300 {
        ticks(&mut s, 1);
        let c = &s.jugadores[1].cuerpo;
        let [x, z] = [c.x, c.z];
        assert!(
            profundidad_agua(mapa(&mut s), x, z) <= 0.3,
            "acabó en el río"
        );
        let viaje = s.jugadores[1].ia().viaje.as_ref();
        retrocede |= viaje.is_some_and(|v| v.reversa_hasta > s.ahora);
    }
    retrocede
}

#[test]
fn al_volante_con_el_rio_delante_frena_y_no_se_tira() {
    // El destino queda al lado de la orilla
    al_volante_hacia_el_rio([-318.8, -47.7], [-311.5, -54.5]);
    let retrocede = al_volante_hacia_el_rio([-318.8, -47.7], [-318.8, -54.5]);
    assert!(
        retrocede,
        "de frente al río, maniobra hacia atrás para girar"
    );
}
