//! La cadena de golpes y el arma lanzada, iguales a `shared/melee.js` (`node tools/rust/vectoresReglas.mjs melee`).

mod comun;

use cocora_map::consultas::{bandera, hx};
use cocora_rules::melee::{dano_lanzada, golpe, lanzada_en, velocidad_lanzada, Cadena};
use comun::{comparar, hs};

#[test]
fn cuerpo_a_cuerpo_igual_a_node() {
    comparar("melee.txt", |e| match e.funcion {
        "golpe" => {
            let cadena = Cadena {
                paso: e.n_opcion(1),
                en: e.n_opcion(2),
            };
            let g = golpe(e.opcion(0), &cadena, e.n(3));
            let w = g.arma;
            format!(
                "{} {} {} {} {} {} {}",
                g.perfil.kind,
                g.paso,
                hx(g.mult),
                bandera(g.remate),
                hx(g.knockback),
                hx(g.recover_ms),
                hs(&[w.damage, w.range, w.headshot_mult, w.fire_rate_ms])
            )
        }
        "dano_lanzada" => hx(dano_lanzada(e.opcion(0))),
        "lanzada" => {
            let v = velocidad_lanzada(e.v3(0), e.n(3), e.n(4));
            let p = lanzada_en(e.v3(5), v, e.n(8));
            hs(&[v[0], v[1], v[2], p[0], p[1], p[2]])
        }
        otra => panic!("función desconocida: {otra}"),
    });
}
