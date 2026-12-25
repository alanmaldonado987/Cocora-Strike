//! Equipos, Resurgimiento y revivir, iguales a `shared/teamMode.js`, `resurgenceMode.js` y `revive.js`
//! (`node tools/rust/vectoresReglas.mjs modos`).

mod comun;

use cocora_map::consultas::{bandera, hx};
use cocora_map::huella::sha_lineas;
use cocora_math::Mulberry32;
use cocora_rules::carrera::{
    arma_del_nivel, gana_la_carrera, limpiar_config_carrera, orden_de_armas, puestos_de_carrera,
    Avance, ConfigCarrera,
};
use cocora_rules::datos::{
    CARRERA_DE_FABRICA, EQUIPOS_DE_FABRICA, RESURGIMIENTO_DE_FABRICA, TEAM_ZONE_DPS,
};
use cocora_rules::equipos::{
    avanzar_tormenta, fases_tormenta, ganador_por_tiempo, limpiar_config_equipos, repartir_equipos,
    son_aliados, Bando, ConfigEquipos, EnPie, EstadoTormenta, FaseTormenta, TormentaEquipos,
};
use cocora_rules::resurgimiento::{
    ganador_resurgimiento, limpiar_config_resurgimiento, punto_de_reaparicion, ConfigResurgimiento,
};
use cocora_rules::revivir::{acercamiento, cuerpo_xz, meta_revivir, paso_revivir, pecho_xz};
use comun::{comparar, hs, Entradas};
use serde_json::Value;

fn json(t: &str) -> Value {
    serde_json::from_str(t).expect(t)
}

fn texto_equipos(c: &ConfigEquipos) -> String {
    let b = bandera;
    [
        c.preset.to_string(),
        hx(c.team_size),
        b(c.plane_drop).into(),
        hs(&[c.rounds_to_win, c.round_time_sec]),
        b(c.friendly_fire).into(),
        b(c.revive).into(),
        hs(&[c.revive_sec, c.revive_hp]),
        c.weapons.into(),
        b(c.loot).into(),
        hx(c.start_hp),
        b(c.fill_bots).into(),
        c.bot_difficulty.into(),
        c.zone.into(),
        hs(&[c.storm_delay_sec, c.storm_close_sec, c.storm_final_radius]),
        b(c.wildlife).into(),
    ]
    .join(" ")
}

fn texto_carrera(c: &ConfigCarrera) -> String {
    let n = hs(&[c.players, c.duration_sec]);
    let bots = bandera(c.fill_bots);
    format!("{n} {bots} {} {}", c.bot_difficulty, c.map_id)
}

fn texto_resurgimiento(c: &ConfigResurgimiento) -> String {
    let n = hs(&[c.team_size, c.duration_sec]);
    let bots = bandera(c.fill_bots);
    format!("{n} {} {bots} {} {}", c.weapons, c.bot_difficulty, c.map_id)
}

/// La de fábrica, o la que queda de limpiar la base de la línea.
fn con_base<C: Copy>(e: &Entradas, fabrica: C, limpiar: fn(&Value, &C) -> C) -> C {
    let base = match e.texto(0) {
        "null" => fabrica,
        t => limpiar(&json(t), &fabrica),
    };
    limpiar(&json(e.texto(1)), &base)
}

fn fases(e: &Entradas) -> Vec<FaseTormenta> {
    let cfg = ConfigEquipos {
        storm_delay_sec: e.n(0),
        storm_close_sec: e.n(1),
        storm_final_radius: e.n(2),
        ..EQUIPOS_DE_FABRICA
    };
    fases_tormenta(&cfg, e.n(3))
}

fn texto_tormenta(s: &TormentaEquipos) -> String {
    let fase = s.phase_index as f64;
    let n = [
        s.radius,
        s.start_radius,
        s.target_radius,
        fase,
        s.timer,
        s.dps,
    ];
    format!("{} {}", s.state.id(), hs(&n))
}

fn tormenta(e: &Entradas) -> String {
    let fases = fases(e);
    let r = e.n(3);
    let mut s = TormentaEquipos {
        radius: r,
        start_radius: r,
        target_radius: r,
        phase_index: 0,
        state: EstadoTormenta::Esperando,
        timer: fases.first().map_or(0.0, |f| f.wait_sec),
        dps: TEAM_ZONE_DPS,
    };
    let (mut bloques, mut bloque) = (Vec::new(), Vec::new());
    for _ in 0..12000 {
        if s.state == EstadoTormenta::Cerrada {
            break;
        }
        avanzar_tormenta(&mut s, &fases, e.n(4));
        bloque.push(texto_tormenta(&s));
        if bloque.len() == 200 {
            bloques.push(sha_lineas(&std::mem::take(&mut bloque)));
        }
    }
    bloques.push(sha_lineas(&bloque));
    format!("{} {}", bloques.join(" "), texto_tormenta(&s))
}

fn bando(t: &str) -> Option<Bando> {
    Bando::desde(t)
}

fn gente(e: &Entradas) -> Vec<EnPie> {
    let uno = |i| {
        let p: Vec<&str> = e.texto(i).split(',').collect();
        EnPie {
            bando: bando(p[0]),
            alive: p[1] == "1",
            downed: p[2] == "1",
            hp: p[3].parse().unwrap(),
        }
    };
    (0..e.cuantas()).map(uno).collect()
}

fn ganador(g: Option<Bando>) -> String {
    g.map_or("-", Bando::id).to_string()
}

fn puntos(t: &str) -> Vec<[f64; 2]> {
    let uno = |p: &str| {
        let (x, z) = p.split_once(',').expect(p);
        [x.parse().unwrap(), z.parse().unwrap()]
    };
    t.split(';').filter(|p| *p != "-").map(uno).collect()
}

fn reaparecer(e: &Entradas) -> String {
    let tabla: Vec<&[u8]> = e.texto(3).split(';').map(str::as_bytes).collect();
    let mut preguntas = 0;
    let mut ve = |punto: usize, enemigo: usize| {
        preguntas += 1;
        tabla[punto][enemigo] == b'1'
    };
    let vision: Option<&mut dyn FnMut(usize, usize) -> bool> = if e.texto(3) == "no" {
        None
    } else {
        Some(&mut ve)
    };
    let (p, en, al) = (puntos(e.texto(0)), puntos(e.texto(1)), puntos(e.texto(2)));
    let i = punto_de_reaparicion(&p, &en, &al, vision).unwrap();
    format!("{i} {preguntas}")
}

fn revivir(e: &Entradas) -> String {
    let mut cur = [e.n(0), e.n(1)];
    let mut pasos = Vec::new();
    for k in 0..50 {
        paso_revivir(&mut cur, [e.n(2), e.n(3)], e.n(4), e.si(5));
        if k % 10 == 0 || k > 45 {
            pasos.push(hs(&cur));
        }
    }
    pasos.join(" ")
}

/// El orden de las armas que da la semilla de la línea.
fn orden(e: &Entradas) -> Vec<&'static str> {
    orden_de_armas(&mut Mulberry32::new(e.n(0) as u32))
}

fn puestos(e: &Entradas) -> String {
    let uno = |i| {
        let p: Vec<f64> = { e.texto(i).split(',') }
            .map(|n| n.parse().unwrap())
            .collect();
        Avance {
            nivel: p[0] as usize,
            bajas: p[1],
            muertes: p[2],
        }
    };
    let mut gente: Vec<(usize, Avance)> = (0..e.cuantas()).map(|i| (i, uno(i))).collect();
    puestos_de_carrera(&mut gente, |(_, a)| *a);
    let ids: Vec<String> = gente.iter().map(|(i, _)| i.to_string()).collect();
    if ids.is_empty() {
        "-".to_string()
    } else {
        ids.join(" ")
    }
}

#[test]
fn modos_iguales_a_node() {
    comparar("modos.txt", |e| match e.funcion {
        "equipos" => texto_equipos(&con_base(e, EQUIPOS_DE_FABRICA, limpiar_config_equipos)),
        "resurgimiento" => {
            let c = con_base(e, RESURGIMIENTO_DE_FABRICA, limpiar_config_resurgimiento);
            texto_resurgimiento(&c)
        }
        "carrera" => texto_carrera(&con_base(e, CARRERA_DE_FABRICA, limpiar_config_carrera)),
        "orden_carrera" => orden(e).join(" "),
        "arma_carrera" => arma_del_nivel(&orden(e), e.n(1) as usize).to_string(),
        "gana_carrera" => bandera(gana_la_carrera(&orden(e), e.n(1) as usize, e.texto(2))).into(),
        "puestos_carrera" => puestos(e),
        "fases" => {
            let f = fases(e).into_iter();
            let f = f.map(|f| hs(&[f.wait_sec, f.shrink_sec, f.target_radius, f.dps]));
            match f.collect::<Vec<_>>().join(" ") {
                t if t.is_empty() => "-".to_string(),
                t => t,
            }
        }
        "tormenta" => tormenta(e),
        "por_tiempo" => ganador(ganador_por_tiempo(gente(e))),
        "repartir" => {
            let mut bandos: Vec<_> = gente(e).iter().map(|p| p.bando).collect();
            let [a, b] = repartir_equipos(&mut bandos);
            let quien: String = bandos.iter().map(|b| b.unwrap().id()).collect();
            let quien = if quien.is_empty() { "-" } else { &quien };
            format!("{a} {b} {quien}")
        }
        "resurge" => ganador(ganador_resurgimiento([e.n(0), e.n(1)], [e.n(2), e.n(3)])),
        "aliados" => {
            let a = (e.texto(1), bando(e.texto(0)));
            bandera(son_aliados(a, (e.texto(3), bando(e.texto(2))))).to_string()
        }
        "reaparecer" => reaparecer(e),
        "acercar" => hx(acercamiento(e.n(0))),
        "pecho" => hs(&pecho_xz([e.n(0), e.n(1)], e.n(2))),
        "meta" => hs(&meta_revivir([e.n(0), e.n(1)], [e.n(2), e.n(3)])),
        "paso_revivir" => revivir(e),
        "cuerpo" => hs(&cuerpo_xz([e.n(0), e.n(1)], [e.n(2), e.n(3)])),
        otra => panic!("función desconocida: {otra}"),
    });
}
