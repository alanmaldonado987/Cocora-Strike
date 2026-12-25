//! Las funciones sueltas del movimiento dan lo mismo que las de Node (`tests/data/sim_funciones.txt`, de
//! `node tools/rust/vectoresSim.mjs funciones`): agua y nado, cápsula, física simple de personaje, fricción,
//! aceleración, velocidad de descenso, saltar obstáculos (`vault.js`) y cobertura (`cover.js`); y de los vehículos, los
//! ejes (`vehicleLocalToWorld`, `worldToVehicleLocal`), los asientos (`seatWorldPos`, `seatCanShoot`,
//! `findExitPosition`) y el choque del cuerpo (`pushBodyOut`).

use cocora_map::consultas::{bandera, hx};
use cocora_math::js;
use cocora_sim::asientos::{asiento_dispara, salida_libre};
use cocora_sim::carroceria::{empujar_cuerpo, local_a_mundo, mundo_a_local, posicion_asiento};
use cocora_sim::cobertura::{detectar_cobertura, leer_cobertura, paso_cobertura};
use cocora_sim::colision::{
    acelerar_horizontal, altura_flote, cabe_capsula, friccion_aire, friccion_suelo, nadando_en,
    paso_fisico_personaje, profundidad_agua, velocidad_descenso,
};
use cocora_sim::config_datos::player_state;
use cocora_sim::estado::EstadoJugador;
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use cocora_sim::salto::obstaculo_saltable;
use cocora_sim::vehiculo::{tipo_vehiculo, EstadoVehiculo};

fn de_hx(h: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(h, 16).unwrap_or_else(|_| panic!("bits: {h}")))
}

fn hs(v: &[f64]) -> String {
    v.iter().map(|&x| hx(x)).collect::<Vec<_>>().join(" ")
}

const MAPAS: [(&str, f64); 4] = [
    ("cocora", 202699.0),
    ("malecon_rio", 202699.0),
    ("pueblo_atomico", 7.0),
    ("carguero", 7.0),
];

/// `state` de la línea como la constante de `PLAYER_STATE`.
fn estado_de(s: &str) -> &'static str {
    [
        player_state::GROUND,
        player_state::SKYDIVING,
        player_state::PARACHUTING,
        player_state::SWIMMING,
    ]
    .into_iter()
    .find(|e| *e == s)
    .unwrap_or_else(|| panic!("estado: {s}"))
}

/// Lo que cambia `stepCover` (`salidaCob` de `vectoresSim.mjs`).
fn salida_cob(e: &EstadoJugador) -> String {
    format!(
        "{} {}",
        hs(&[
            e.cover_mode,
            e.cover_nx,
            e.cover_nz,
            e.cover_top,
            e.cover_side,
            e.cover_peek,
            e.vx,
            e.vz
        ]),
        bandera(e.is_crouching)
    )
}

/// Un vehículo con los ejes de la línea (`x y z heading pitch roll` desde `p[i]`).
fn vehiculo_de(p: &[&str], i: usize) -> EstadoVehiculo {
    let a = |k: usize| de_hx(p[i + k]);
    let mut v = EstadoVehiculo::nuevo("moto", a(0), a(1), a(2), a(3));
    (v.pitch, v.roll) = (a(4), a(5));
    v
}

/// La línea que da Rust para una línea de Node (con un mapa si la función lo usa).
fn calcular(linea: &str, m: Option<&mut dyn MapaFisico>) -> String {
    let (izq, _) = linea.split_once(" = ").expect("línea con =");
    let p: Vec<&str> = izq.split(' ').collect();
    let a = |i: usize| de_hx(p[i]);
    let res = match (p[0], m) {
        ("prof", Some(m)) => hx(profundidad_agua(m, a(2), a(3))),
        ("nada", Some(m)) => bandera(nadando_en(m, a(2), a(3), a(4))).to_string(),
        ("flote", Some(m)) => hx(altura_flote(m, a(2), a(3))),
        ("cabe", Some(m)) => bandera(cabe_capsula(m, a(2), a(3), a(4), a(5), a(6))).to_string(),
        ("fisico", Some(m)) => {
            let mut e = EstadoJugador::nuevo();
            e.x = a(2);
            e.y = a(3);
            e.z = a(4);
            e.vy = a(5);
            e.on_ground = p[6] == "1";
            paso_fisico_personaje(m, &mut e, a(7), a(8), a(9), a(10), a(11), a(12));
            format!("{} {}", hs(&[e.x, e.y, e.z, e.vy]), bandera(e.on_ground))
        }
        ("fricS" | "fricA", None) => {
            let mut e = EstadoJugador::nuevo();
            e.vx = a(1);
            e.vz = a(2);
            if p[0] == "fricS" {
                friccion_suelo(&mut e, a(3));
            } else {
                friccion_aire(&mut e, a(3));
            }
            hs(&[e.vx, e.vz])
        }
        ("acel", None) => {
            let mut e = EstadoJugador::nuevo();
            e.vx = a(1);
            e.vz = a(2);
            acelerar_horizontal(&mut e, a(3), a(4), a(5), a(6), a(7));
            hs(&[e.vx, e.vz])
        }
        ("salto", Some(m)) => match obstaculo_saltable(m, a(2), a(3), a(4), a(5), None) {
            None => "-".to_string(),
            Some(v) => format!(
                "{} {} {} {} {} {}",
                hs(&[v.end_x, v.end_y, v.end_z, v.apex_y]),
                v.obstacle_tag,
                hx(v.obstacle_top_y),
                v.kind,
                hs(&[v.duration, v.dist]),
                v.break_window_id.as_deref().unwrap_or("null")
            ),
        },
        ("cober", Some(m)) => {
            let h = detectar_cobertura(m, a(2), a(3), a(4), a(5), a(6));
            hs(&[h.mode, h.nx, h.nz, h.top, h.side, h.dist])
        }
        ("pcob", Some(m)) => {
            let mut e = EstadoJugador::nuevo();
            (e.x, e.y, e.z, e.yaw, e.deploy_timer) = (a(2), a(3), a(4), a(5), a(6));
            e.state = estado_de(p[7]);
            let b: Vec<bool> = p[8].chars().map(|c| c == '1').collect();
            (e.on_ground, e.is_swimming, e.is_sliding, e.is_vaulting) = (b[0], b[1], b[2], b[3]);
            (e.is_prone, e.is_diving) = (b[4], b[5]);
            (e.cover_mode, e.cover_nx, e.cover_nz, e.cover_top) = (a(9), a(10), a(11), a(12));
            (e.cover_side, e.cover_peek, e.vx, e.vz) = (a(13), a(14), a(15), a(16));
            e.is_crouching = p[17] == "1";
            assert_eq!(b[6], e.is_crouching, "isCrouching dos veces en la línea");
            paso_cobertura(&mut e, p[18].parse().expect("bits"), m);
            salida_cob(&e)
        }
        ("leer", None) => {
            let mut e = EstadoJugador::nuevo();
            let antes: Vec<bool> = p[1].chars().map(|c| c == '1').collect();
            (e.prev_cover_held, e.prev_crouch_held) = (antes[0], antes[1]);
            let bits = leer_cobertura(&mut e, p[2].parse().expect("botones"), a(3), a(4));
            format!("{bits} {}", bandera(e.prev_cover_held))
        }
        ("desc", None) => hx(velocidad_descenso(a(1), p[2], a(3))),
        ("vmundo", None) => {
            let (x, y, z) = local_a_mundo(&vehiculo_de(&p, 1).pose(), a(7), a(8), a(9));
            hs(&[x, y, z])
        }
        ("vlocal", None) => {
            let (x, y, z) =
                mundo_a_local(&vehiculo_de(&p, 1).pose(), a(7), a(8), a(9), p[10] == "1");
            hs(&[x, y, z])
        }
        ("asiento", None) => {
            let t = tipo_vehiculo(p[1]).expect("tipo");
            let (x, y, z) = posicion_asiento(&vehiculo_de(&p, 3), t, a(2));
            hs(&[x, y, z])
        }
        ("dispara", None) => {
            let t = tipo_vehiculo(p[1]).expect("tipo");
            let asiento: f64 = p[2].parse().expect("asiento");
            bandera(asiento_dispara(t, asiento, a(3), a(4), a(5))).to_string()
        }
        ("salida", Some(m)) => {
            let t = tipo_vehiculo(p[2]).expect("tipo");
            let asiento: f64 = p[3].parse().expect("asiento");
            let ([x, y, z], libre) = salida_libre(m, &vehiculo_de(&p, 4), t, asiento);
            format!("{} {}", hs(&[x, y, z]), bandera(libre))
        }
        ("empuje", Some(m)) => {
            let t = tipo_vehiculo(p[2]).expect("tipo");
            let mut v = EstadoVehiculo::nuevo(p[2], a(3), a(4), a(5), a(6));
            (v.vx, v.vz, v.speed) = (a(7), a(8), a(9));
            let y = v.y;
            let (mut golpe, mut contactos) = (0.0, 0);
            empujar_cuerpo(
                &mut v,
                t.body_circles,
                m,
                t.height - (0.45 - 0.38),
                &mut |m, qx, qz| js::max(y, m.suelo(qx, qz, Some(y + 0.45))) + 0.45 - 0.38,
                &mut |imp| {
                    contactos += 1;
                    if imp > golpe {
                        golpe = imp;
                    }
                },
            );
            format!(
                "{} {contactos}",
                hs(&[v.x, v.z, v.vx, v.vz, v.speed, golpe])
            )
        }
        (otro, _) => panic!("función desconocida: {otro}"),
    };
    format!("{izq} = {res}")
}

#[test]
fn funciones_como_node() {
    let datos = include_str!("data/sim_funciones.txt");
    let mut n = 0;
    for (id, seed) in MAPAS {
        let mut m = MapaJugable::generar(id, seed).expect("mapa jugable");
        for linea in datos.lines().filter(|l| l.split(' ').nth(1) == Some(id)) {
            assert_eq!(
                calcular(linea, Some(&mut m as &mut dyn MapaFisico)),
                linea,
                "{id}"
            );
            n += 1;
        }
    }
    for linea in datos.lines().filter(|l| {
        [
            "fricS", "fricA", "acel", "desc", "leer", "vmundo", "vlocal", "asiento", "dispara",
        ]
        .contains(&l.split(' ').next().unwrap())
    }) {
        assert_eq!(calcular(linea, None), linea);
        n += 1;
    }
    assert_eq!(n, datos.lines().count(), "líneas sin revisar");
}
