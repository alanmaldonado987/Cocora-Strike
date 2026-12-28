//! Dónde se pelea en el modo Equipos (`findTeamBases` y `teamZoneForMap` de `server/room/teams.js`): el tamaño de la zona
//! y una base para cada bando. Los escenarios pequeños traen las suyas; en los mapas grandes se buscan en tierra firme.

use crate::plano::Plano;
use cocora_map::malecon::corredor::{a_corredor, a_mundo};
use cocora_math::{js, Mulberry32};
use cocora_rules::datos::ZONE_SIZES;
use cocora_sim::colision::{medio_ancho, nadando_en, profundidad_agua};
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use std::f64::consts::PI;

/// Cuántos sitios se prueban.
const INTENTOS: usize = 60;
/// Con las dos bases a menos de esto de altura una de otra, no se busca más.
const ALTURAS_PARECIDAS: f64 = 6.0;

/// La zona de combate para el mapa en juego.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ZonaDeCombate {
    /// `baseDistance`
    pub distancia: f64,
    /// `radius`
    pub radio: f64,
    /// `fullMap`
    pub todo_el_mapa: bool,
}

/// `{ center, A, B }`
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bases {
    pub centro: [f64; 2],
    /// Por `Bando`.
    pub de: [[f64; 2]; 2],
}

/// `corridorFrame(map)`: el medio y la media longitud del corredor del Malecón.
fn corredor(mapa: &MapaJugable, plano: &Plano) -> Option<(f64, f64)> {
    let MapaJugable::Malecon(_) = mapa else {
        return None;
    };
    let ([x, z], radio) = plano.zona.inicio()?;
    Some((a_corredor(x, z).0, js::max(60.0, radio - 120.0)))
}

/// `teamZoneForMap(map, zone)`: un escenario entra entero, y «Mapa completo» en el Malecón cubre todo el corredor.
pub fn zona_de_combate(mapa: &MapaJugable, plano: &Plano, tamano: &str) -> ZonaDeCombate {
    let (_, distancia, radio, todo_el_mapa) = *{ ZONE_SIZES.iter() }
        .find(|z| z.0 == tamano)
        .expect("un tamaño de ZONE_SIZES");
    let zona = ZonaDeCombate {
        distancia,
        radio,
        todo_el_mapa,
    };
    let del_mapa = plano.zona.inicio().map(|(_, radio)| radio);
    match (mapa, corredor(mapa, plano), del_mapa) {
        (MapaJugable::Escenario(_), _, Some(radio)) => ZonaDeCombate { radio, ..zona },
        (_, Some((_, medio_largo)), Some(radio)) if todo_el_mapa => ZonaDeCombate {
            radio,
            distancia: js::round(medio_largo * 0.9),
            ..zona
        },
        _ => zona,
    }
}

/// `dry(x, z)`: en tierra, lejos del borde del mapa y del lado de la ciudad en el Malecón.
fn en_seco(mapa: &mut MapaJugable, [x, z]: [f64; 2]) -> bool {
    let borde = medio_ancho(mapa) - 25.0;
    if js::abs(x) > borde || js::abs(z) > borde {
        return false;
    }
    if mapa
        .limitar_posicion(x, z, 6.0)
        .is_some_and(|l| l != (x, z))
    {
        return false;
    }
    let y = mapa.suelo(x, z, None);
    !nadando_en(mapa, x, y, z) && profundidad_agua(mapa, x, z) < 0.3
}

/// `findTeamBases(map, rng, zone)`: dos bases opuestas en tierra firme, de alturas parecidas si se puede.
pub fn buscar_bases(
    mapa: &mut MapaJugable,
    plano: &Plano,
    azar: &mut Mulberry32,
    zona: ZonaDeCombate,
) -> Bases {
    let medio = zona.distancia / 2.0;
    let corredor = corredor(mapa, plano);
    let mut mejor: Option<(f64, Bases)> = None;
    for i in 0..INTENTOS {
        let (cx, cz, rumbo) = if let Some((en, medio_largo)) = corredor {
            // El Malecón es largo y angosto: las bases van a lo largo del río, sobre el paseo
            let cabe = js::max(0.0, medio_largo - medio - 20.0);
            let cabe = if zona.todo_el_mapa {
                js::min(cabe, 40.0)
            } else {
                cabe
            };
            let u = en + (azar.next_f64() * 2.0 - 1.0) * cabe;
            let v = 5.0 + azar.next_f64() * 100.0;
            let (x, z) = a_mundo(u, v);
            (x, z, PI / 4.0 + (azar.next_f64() - 0.5) * 0.3)
        } else {
            let r = if zona.todo_el_mapa {
                azar.next_f64() * 40.0
            } else if i < 40 {
                30.0 + azar.next_f64() * 110.0
            } else {
                azar.next_f64() * 200.0
            };
            let a = azar.next_f64() * PI * 2.0;
            let rumbo = azar.next_f64() * PI * 2.0;
            (js::cos(a) * r, js::sin(a) * r, rumbo)
        };
        let hx = (js::cos(rumbo) * zona.distancia) / 2.0;
        let hz = (js::sin(rumbo) * zona.distancia) / 2.0;
        let de = [[cx + hx, cz + hz], [cx - hx, cz - hz]];
        let centro = [cx, cz];
        if ![de[0], de[1], centro].into_iter().all(|p| en_seco(mapa, p)) {
            continue;
        }
        let [alto_a, alto_b] = de.map(|[x, z]| mapa.suelo(x, z, None));
        let dy = js::abs(alto_a - alto_b);
        if mejor.is_none_or(|(menos, _)| dy < menos) {
            mejor = Some((dy, Bases { centro, de }));
        }
        if dy < ALTURAS_PARECIDAS {
            break;
        }
    }
    if let Some((_, bases)) = mejor {
        return bases;
    }
    match corredor {
        // Sobre el malecón, a lo largo del río
        Some((en, medio_largo)) => {
            let h = js::min(medio, medio_largo - 20.0);
            let [centro, a, b] = [en, en + h, en - h].map(|cx| {
                let (x, z) = a_mundo(cx, 40.0);
                [x, z]
            });
            Bases { centro, de: [a, b] }
        }
        None => Bases {
            centro: [0.0; 2],
            de: [[medio, 0.0], [-medio, 0.0]],
        },
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    /// Lo que dio Node (`server/room/teams.js`) antes de borrarlo.
    const VECTORES: &str = include_str!("../tests/data/bases.txt");

    /// Cada línea de los vectores de un mapa, con la que da hoy la búsqueda.
    fn lineas(id: &str) -> Vec<(&'static str, String)> {
        let mut mapa = MapaJugable::generar(id, 7.0).expect("un mapa que se arma");
        let plano = Plano::de(&mapa);
        let del_mapa = { VECTORES.lines() }.filter(|l| l.split(' ').next() == Some(id));
        del_mapa
            .map(|linea| {
                let partes: Vec<&str> = linea.split(' ').collect();
                let semilla: u32 = partes[2].parse().expect("una semilla");
                let zona = zona_de_combate(&mapa, &plano, partes[1]);
                let mut azar = Mulberry32::new(semilla);
                let Bases { centro, de: [a, b] } = buscar_bases(&mut mapa, &plano, &mut azar, zona);
                let numeros = [
                    zona.distancia,
                    zona.radio,
                    centro[0],
                    centro[1],
                    a[0],
                    a[1],
                    b[0],
                    b[1],
                ];
                let bits = numeros.map(|n| format!("{:016x}", n.to_bits()));
                let da = format!("{id} {} {semilla} {}", partes[1], bits.join(" "));
                (linea, da)
            })
            .collect()
    }

    #[test]
    fn las_mismas_bases_que_node() {
        for id in ["cocora", "malecon_rio"] {
            let lineas = lineas(id);
            assert_eq!(lineas.len(), 200, "{id}");
            for (linea, da) in lineas {
                assert_eq!(da, linea);
            }
        }
    }

    /// Si un mapa o la búsqueda cambian a propósito: `cargo test --release -p cocora-sala rehacer -- --ignored`.
    #[test]
    #[ignore = "reescribe los vectores"]
    fn rehacer_las_bases() {
        let nuevas = ["cocora", "malecon_rio"].map(|id| {
            lineas(id)
                .into_iter()
                .map(|(_, da)| da + "\n")
                .collect::<String>()
        });
        std::fs::write("tests/data/bases.txt", nuevas.concat()).unwrap();
    }
}
