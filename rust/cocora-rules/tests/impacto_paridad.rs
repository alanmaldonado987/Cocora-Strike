//! Zonas de impacto, chaleco y escudo, iguales a `shared/hitbox.js`, `armor.js`, `shield.js` y las alturas de
//! `physics/cover.js` (`node tools/rust/vectoresReglas.mjs impacto`).

mod comun;

use cocora_map::consultas::{bandera, hx};
use cocora_rules::arma::{arma, Zona};
use cocora_rules::impacto as imp;
use cocora_rules::proteccion as pro;
use cocora_sim::cobertura::{alto_impacto, alto_ojos, parte_asomada};
use cocora_sim::config_datos::{move_mode as mm, player_state as ps};
use cocora_sim::estado::EstadoJugador;
use comun::{comparar, hs, Entradas};

/// El texto de un estado o modo, como constante.
fn constante(t: &str) -> &'static str {
    [
        ps::LOBBY,
        ps::PLANE,
        ps::SKYDIVING,
        ps::PARACHUTING,
        ps::GROUND,
        ps::VEHICLE,
        ps::SWIMMING,
        ps::DEAD,
        ps::SPECTATING,
        mm::IDLE,
        mm::STAND,
        mm::WALK,
        mm::CROUCH_IDLE,
        mm::CROUCH_WALK,
        mm::SPRINT,
        mm::SLIDE,
        mm::VAULT,
        mm::VAULT_CLIMB,
        mm::VAULT_HOOD,
        mm::VAULT_WINDOW,
        mm::JUMP,
        mm::FALL,
        mm::SWIM,
        mm::SWIM_FAST,
        mm::SWIM_IDLE,
        mm::SWIMMING,
        mm::SEATED,
        mm::WALK_CABIN,
        mm::RAMP_JUMP,
        mm::DEPLOYED,
        mm::REVIVING,
        mm::PRONE_IDLE,
        mm::PRONE_CRAWL,
        mm::VEHICLE,
        mm::DIVE,
    ]
    .into_iter()
    .find(|k| *k == t)
    .unwrap_or_else(|| panic!("estado o modo desconocido: {t}"))
}

fn zona(t: &str) -> Option<Zona> {
    use Zona::*;
    [Cabeza, Pecho, Abdomen, Brazo, Pierna]
        .into_iter()
        .find(|z| z.id() == t)
}

fn escudo(t: &str) -> pro::PosturaEscudo {
    use pro::PosturaEscudo::*;
    [Frente, Espalda, Guardado]
        .into_iter()
        .find(|p| p.id() == t)
        .unwrap()
}

fn cuerpo(e: &Entradas) -> String {
    let mut p = EstadoJugador::nuevo();
    p.state = constante(e.texto(0));
    p.move_mode = constante(e.texto(1));
    p.is_swimming = e.si(2);
    p.downed = Some(e.si(3));
    p.is_prone = e.si(4);
    p.is_diving = e.si(5);
    p.is_sliding = e.si(6);
    let reviviendo = e.si(7);
    p.is_crouching = e.si(8);
    [p.cover_mode, p.cover_peek, p.cover_side, p.cover_top] = [e.n(9), e.n(10), e.n(11), e.n(12)];
    [p.cover_nx, p.cover_nz, p.x, p.y, p.z, p.yaw] =
        [e.n(13), e.n(14), e.n(15), e.n(16), e.n(17), e.n(18)];
    [p.vx, p.vz, p.pitch] = [e.n(20), e.n(21), e.n(22)];
    let num = |x: Option<f64>| x.map_or("-".to_string(), hx);
    let asoma = parte_asomada(&p).map_or("-".to_string(), |a| {
        hs(&[a.dx, a.dz, a.min_y, a.max_y, a.r])
    });
    format!(
        "{} {} {} {} {asoma} {}",
        imp::postura(&p, reviviendo),
        hx(imp::bajada_cobertura(&p, reviviendo)),
        num(alto_impacto(&p)),
        num(alto_ojos(&p)),
        hs(&imp::punto_del_cuerpo(
            &p,
            reviviendo,
            zona(e.texto(19)).unwrap()
        ))
    )
}

#[test]
fn impacto_igual_a_node() {
    comparar("impacto.txt", |e| match e.funcion {
        "dano_zona" => hx(imp::dano_zona(
            zona(e.texto(1)).unwrap(),
            arma(e.texto(0)).unwrap(),
        )),
        "cuerpo" => cuerpo(e),
        "capsula" => hx(imp::rayo_capsula(
            e.v3(0),
            e.v3(3),
            e.v3(6),
            e.v3(9),
            e.n(12),
        )),
        "tiro" => {
            let c = imp::Cuerpo {
                pies: e.v3(6),
                yaw: e.n(9),
                pitch: e.n(10),
                postura: e.texto(11),
            };
            imp::rayo_a_cuerpo(e.v3(0), e.v3(3), &c, e.n(12), e.n(13))
                .map_or("-".into(), |h| format!("{} {}", hx(h.dist), h.zona.id()))
        }
        "causa" => {
            let c = e.opcion(0);
            format!(
                "{} {} {}",
                bandera(pro::es_bala(c)),
                bandera(pro::escudo_para(c)),
                hx(pro::gasto_escudo(c))
            )
        }
        "chaleco" => {
            let a = pro::absorber_chaleco(e.n(0), e.n(1), e.opcion(2), e.si(3), zona(e.texto(4)));
            hs(&[a.queda, a.damage, a.absorbed])
        }
        "escudo_postura" => format!(
            "{} {}",
            pro::postura_escudo(e.texto(0), e.opcion(1), e.si(2)).id(),
            bandera(pro::escudo_levantado_con(e.texto(0)))
        ),
        "escudo_zona" => bandera(pro::escudo_tapa(
            escudo(e.texto(0)),
            zona(e.texto(1)),
            e.si(2),
        ))
        .to_string(),
        "escudo_cubre" => bandera(pro::escudo_cubre(
            [e.n(0), e.n(1)],
            e.n(2),
            [e.n(3), e.n(4)],
            escudo(e.texto(5)),
        ))
        .to_string(),
        "escudo_absorbe" => {
            let a = pro::absorber_escudo(e.n(0), e.n(1), e.si(2), e.n(3));
            format!(
                "{} {}",
                hs(&[a.queda, a.damage, a.absorbed]),
                bandera(a.broke)
            )
        }
        otra => panic!("función desconocida: {otra}"),
    });
}
