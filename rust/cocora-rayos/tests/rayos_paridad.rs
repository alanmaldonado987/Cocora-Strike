//! Los rayos contra los escenarios pequeños dan lo mismo que `raycastVoxels`, `raycastNormal` y `hasLineOfSight` en Node
//! (`tests/data/rayos_<mapId>.txt`, de `node tools/rust/vectoresReglas.mjs rayos`): distancia, colisionador, punto y
//! normal, también con puertas abiertas, vidrios rotos y contenedores caídos.

use cocora_map::consultas::{bandera, hx};
use cocora_map::escenarios::{Escenario, IdEscenario};
use cocora_map::espacial::Forma;
use cocora_math::js;
use cocora_rayos::MundoRayos;
use cocora_rules::rayos::{hay_vision, raycast_voxels, Rayos};

fn hs(v: &[f64]) -> String {
    v.iter().map(|&x| hx(x)).collect::<Vec<_>>().join(" ")
}

fn comparar(id: IdEscenario) {
    let ruta = format!("tests/data/rayos_{}.txt", id.map_id());
    let texto = std::fs::read_to_string(&ruta).expect(&ruta);
    let mut e = Escenario::generar(id, 7.0);
    let mut mundo = MundoRayos::de_escenario(&e);
    let mut distintas = Vec::new();
    for (n, linea) in texto.lines().enumerate() {
        let (izq, esperado) = linea.split_once(" = ").unwrap_or((linea, ""));
        let p: Vec<&str> = izq.split(' ').collect();
        let a = |i: usize| -> f64 { p[i].parse().unwrap_or_else(|_| panic!("{linea}")) };
        let v = |i: usize| [a(i), a(i + 1), a(i + 2)];
        let vista = mundo.con(&e.colisiones);
        let dio = match p[0] {
            "rayo" => {
                let r = raycast_voxels(&vista, v(1), v(4), a(7));
                let col = r.colisionador.map_or("-".to_string(), |i| i.to_string());
                format!("{} {} {col} {}", bandera(r.hit), hx(r.dist), hs(&r.punto))
            }
            "sin_limites" => {
                let r = raycast_voxels(&vista.sin_limites(), v(1), v(4), a(7));
                let col = r.colisionador.map_or("-".to_string(), |i| i.to_string());
                format!("{} {} {col}", bandera(r.hit), hx(r.dist))
            }
            "normal" => {
                let d = v(4);
                let l = js::hypot(&d);
                match vista.rayo_con_normal(v(1), [d[0] / l, d[1] / l, d[2] / l], a(7)) {
                    None => "-".to_string(),
                    Some(g) => format!("{} {}", hx(g.t), hs(&g.normal)),
                }
            }
            "vision" => bandera(hay_vision(&vista, v(1), v(4), a(7))).to_string(),
            "apagar" => {
                e.colisiones.colisionador_mut(a(1) as usize).enabled = false;
                continue;
            }
            "mover" => {
                let c = e.colisiones.colisionador_mut(a(1) as usize);
                c.enabled = p[2] == "1";
                if let Forma::Caja { min_y, max_y, .. } = &mut c.forma {
                    (*min_y, *max_y) = (a(3), a(4));
                }
                mundo.mover_caja(&e.colisiones, a(1) as usize);
                continue;
            }
            "refrescar" => {
                mundo.refrescar();
                continue;
            }
            otra => panic!("línea desconocida: {otra}"),
        };
        if dio != esperado {
            distintas.push(format!(
                "línea {}: {izq}\n  Node {esperado}\n  Rust {dio}",
                n + 1
            ));
        }
    }
    assert!(
        distintas.is_empty(),
        "{} distintas en {}; las primeras:\n{}",
        distintas.len(),
        id.map_id(),
        distintas[..distintas.len().min(3)].join("\n")
    );
}

#[test]
fn rayos_del_pueblo_atomico() {
    comparar(IdEscenario::Pueblo);
}

#[test]
fn rayos_del_carguero() {
    comparar(IdEscenario::Carguero);
}
