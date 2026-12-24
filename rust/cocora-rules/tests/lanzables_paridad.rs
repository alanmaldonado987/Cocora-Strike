//! Mecha, vuelo de los cohetes y explosivos colocados, iguales a `shared/grenade.js`, `heavyFlight.js` y
//! `placedExplosives.js` (`node tools/rust/vectoresReglas.mjs lanzables`). La física de las granadas necesita el mundo de
//! Rapier: su prueba está en `cocora-rayos`.

mod comun;

use cocora_map::consultas::{bandera, hx};
use cocora_rules::arma::explosivo;
use cocora_rules::colocados as col;
use cocora_rules::datos::VUELO_COHETES;
use cocora_rules::granada::{mecha_tras_cocinar, se_cocina};
use cocora_rules::rayos::V3;
use cocora_rules::vuelo::{paso_vuelo, CuerpoVuelo, PerfilCohete};
use comun::{comparar, hs, Entradas};

fn motor(id: &str) -> Option<PerfilCohete> {
    VUELO_COHETES
        .iter()
        .find(|(k, _)| *k == id)
        .map(|(_, p)| *p)
}

/// El piso inclinado de mentira de `lineasLanzables`.
struct Falsa {
    pies: V3,
    cuesta: [f64; 2],
    escalon_x: f64,
    hueco_z: f64,
    agua_x: f64,
    pared_z: f64,
}

impl col::Sonda for Falsa {
    fn piso(&mut self, x: f64, _: f64, z: f64) -> f64 {
        if z > self.hueco_z {
            return f64::NEG_INFINITY;
        }
        let p = self.pies;
        let escalon = if x > self.escalon_x { 0.7 } else { 0.0 };
        p[1] + (x - p[0]) * self.cuesta[0] + (z - p[2]) * self.cuesta[1] + escalon
    }
    fn agua(&mut self, x: f64, _: f64) -> bool {
        x > self.agua_x
    }
    fn libre(&mut self, _: V3, b: V3) -> bool {
        b[2] + b[1] * 0.1 < self.pared_z
    }
}

fn empacar(e: &Entradas) -> String {
    let sin_normal = e.si(16);
    let p = col::Colocado {
        id: e.texto(0),
        tipo: if e.si(1) {
            "glb:landmine"
        } else {
            "v2:bomba-mochila"
        },
        pos: e.v3(2),
        normal: (!sin_normal).then(|| e.v3(5)),
        yaw: e.n(8),
        armada_en: e.si(1).then_some(1000.0),
        sensor_len: if e.si(1) { 3.456 } else { 0.0 },
        sensor_slope: if sin_normal { 0.0 } else { e.n(15) },
        dueno: e.opcion(17),
        vehiculo: e.opcion(18).map(|id| (id, e.v3(9), e.v3(12))),
    };
    let datos = col::empacar_colocado(&p, e.n(19)).map(|d| match d {
        col::Dato::Num(x) => hx(x),
        col::Dato::Texto(t) => format!("\"{t}\""),
    });
    datos.join(" ")
}

#[test]
fn lanzables_iguales_a_node() {
    let mut cuerpo = None;
    comparar("lanzables.txt", |e| match e.funcion {
        "se_cocina" => bandera(se_cocina(explosivo(e.texto(0)).unwrap())).to_string(),
        "limite" => hx(col::limite_plantados(
            explosivo(e.texto(0)).unwrap(),
            e.si(1),
        )),
        "mecha" => hx(mecha_tras_cocinar(e.n(0), e.n(1))),
        "cohete" => {
            let m = motor(e.texto(0)).unwrap();
            hs(&[m.distancia(e.n(1)), m.rapidez(e.n(1))])
        }
        "vuelo_nuevo" => {
            cuerpo = Some(CuerpoVuelo {
                motor: motor(e.texto(0)),
                vel: e.v3(1),
                gravity: e.n(4),
                dir: e.v3(5),
                flight_t: 0.0,
            });
            "0".to_string()
        }
        "vuelo" => {
            let c = cuerpo.as_mut().unwrap();
            let m = paso_vuelo(c, e.n(0));
            hs(&[m[0], m[1], m[2], c.vel[0], c.vel[1], c.vel[2], c.flight_t])
        }
        "plantar" => {
            let mut sonda = Falsa {
                pies: e.v3(0),
                cuesta: [e.n(4), e.n(5)],
                escalon_x: e.n(6),
                hueco_z: e.n(7),
                agua_x: e.n(8),
                pared_z: e.n(9),
            };
            let s = col::punto_de_plante(e.v3(0), e.n(3), &mut sonda);
            let n = hs(&[s.pos[0], s.pos[1], s.pos[2], s.dist]);
            format!("{n} {}", bandera(s.fallback))
        }
        "sensor" => {
            let s = col::linea_del_sensor(e.v3(0), e.n(3), e.n(4), e.n(5), e.n(6));
            let de = [e.n(7), e.n(8)];
            let cruza = col::sensor_cruzado(&s, de, [e.n(9), e.n(10)], e.n(11), e.n(12));
            format!("{} {}", hs(&[s.a, s.b].concat()), bandera(cruza))
        }
        "segmentos" => {
            let p = |i: usize| [e.n(i), e.n(i + 1)];
            hx(col::distancia2_segmentos(p(0), p(2), p(4), p(6)))
        }
        "claymore" => {
            let x = explosivo(e.texto(0)).unwrap();
            hx(col::factor_claymore(x, e.n(1), e.n(2), e.n(3), e.n(4)))
        }
        "empacar" => empacar(e),
        otra => panic!("función desconocida: {otra}"),
    });
}
