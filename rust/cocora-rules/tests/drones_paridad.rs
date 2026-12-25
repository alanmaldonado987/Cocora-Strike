//! El vuelo del Atlas y la órbita del Halcón, iguales a `shared/drones.js`
//! (`node tools/rust/vectoresReglas.mjs drones`). Los choques contra los mapas están en `cocora-rayos`.

mod comun;

use cocora_rules::dron::{orbita_halcon, paso_atlas, Mando, VueloDron};
use comun::{comparar, hs};

#[test]
fn drones_iguales_a_node() {
    let mut d = None;
    comparar("drones.txt", |e| match e.funcion {
        "atlas_nuevo" => {
            d = Some(VueloDron {
                pos: e.v3(0),
                vel: e.v3(3),
                yaw: e.n(6),
                pitch: e.n(7),
            });
            "0".to_string()
        }
        "atlas" => {
            let d = d.as_mut().unwrap();
            let mando = e.opcion(0).map(|_| Mando {
                mx: e.n(0),
                mz: e.n(1),
                up: e.n(2),
                yaw: e.n(3),
                pitch: e.n(4),
            });
            paso_atlas(d, mando.as_ref(), e.n(5));
            let [x, y, z] = d.pos;
            let [vx, vy, vz] = d.vel;
            hs(&[x, y, z, vx, vy, vz, d.yaw, d.pitch])
        }
        "halcon" => {
            let ([x, y, z], yaw) = orbita_halcon(e.n(0), e.n(1), e.n(2), e.n(3));
            hs(&[x, y, z, yaw])
        }
        otra => panic!("función desconocida: {otra}"),
    });
}
