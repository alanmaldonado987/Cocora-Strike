//! Cadencia, dispersión, balística, silenciador, caída y curación, iguales a `shared/fireModes.js`, `spread.js`,
//! `ballistics.js`, `suppressor.js` y `config.js` (`node tools/rust/vectoresReglas.mjs disparo`).

mod comun;

use cocora_map::consultas::{bandera, hx};
use cocora_rules::arma::{arma, dano_por_caida, duracion_curacion};
use cocora_rules::balistica as bal;
use cocora_rules::disparo as dis;
use comun::{comparar, hs};

#[test]
fn disparo_igual_a_node() {
    comparar("disparo.txt", |e| match e.funcion {
        "cadencia" => {
            let w = arma(e.texto(0)).unwrap();
            let mut reloj = dis::RelojTiro {
                last_shot_at: e.n(1),
                burst_left: e.n(2),
            };
            let ok = dis::cadencia_ok(w, &reloj, e.n(3), e.si(4));
            if ok {
                dis::anotar_tiro(w, &mut reloj, e.n(3), e.si(4));
            }
            format!(
                "{} {}",
                bandera(ok),
                hs(&[reloj.last_shot_at, reloj.burst_left])
            )
        }
        "gasto" => {
            let g = dis::gasto(arma(e.texto(0)).unwrap(), e.si(1), e.n(2));
            hs(&[g.rounds, g.pellets])
        }
        "dispersion" => hx(dis::dispersion(
            arma(e.texto(0)).unwrap(),
            &dis::Postura {
                ads: e.si(1),
                scoped: e.si(2),
                airborne: e.si(3),
                sliding: e.si(4),
                crouching: e.si(5),
                prone: e.si(6),
                speed: e.n(7),
                bloom: e.n(8),
            },
        )),
        "bloom" => hs(&[
            dis::bloom_tras_tiro(e.texto(0), e.n(1), e.n(2)),
            dis::decaer_bloom(e.n(1), e.n(2)),
        ]),
        "salida" => {
            let w = arma(e.texto(0)).unwrap();
            let v = bal::velocidad_salida(w, e.v3(1));
            hs(&[v[0], v[1], v[2], bal::gravedad_bala(w)])
        }
        "distancia" => {
            let w = arma(e.texto(0)).unwrap();
            hs(&[
                bal::tiempo_de_vuelo(w, e.n(1)),
                bal::dano_por_distancia(w, e.n(1)),
                bal::caida_bala(w, e.n(1)),
            ])
        }
        "silenciado" => bandera(dis::tiro_silenciado(e.si(1), e.texto(0), e.si(2))).to_string(),
        "triangulo" => hs(&dis::triangulo(e.v3(0), e.n(3)).concat()),
        "perdigon" => hs(&dis::perdigon(
            e.n(0),
            e.n(1),
            e.n(2),
            e.n(3),
            e.n(4),
            e.n(5),
        )),
        "lanzar" => {
            let v = bal::velocidad_parabola(e.v3(0), e.v3(3), e.n(6), e.n(7));
            let p = bal::punto_parabola(e.v3(0), v, e.n(8), e.n(7));
            hs(&[v, p].concat())
        }
        "alcance" => {
            let a = bal::ajustar_alcance(e.v3(0), e.v3(3), e.n(6), e.n(7));
            format!("{} {}", hs(&[a.x, a.z, a.dist]), bandera(a.clamped))
        }
        "caida" => hx(dano_por_caida(e.n(0))),
        "cura" => hx(duracion_curacion(e.texto(0))),
        otra => panic!("función desconocida: {otra}"),
    });
}
