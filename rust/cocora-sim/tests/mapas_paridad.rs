//! Cada mapa jugable responde a `MapaFisico` como el de Node (`tests/data/sim_mapas.txt`, de
//! `node tools/rust/vectoresSim.mjs mapas`).

use cocora_map::consultas::{bandera, hx};
use cocora_sim::mapa::{MapaFisico, MapaJugable};

fn de_hx(h: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(h, 16).unwrap_or_else(|_| panic!("bits: {h}")))
}

fn nu(v: Option<f64>) -> String {
    v.map_or_else(|| "undefined".to_string(), hx)
}

/// Semilla de cada mapa en los vectores (`MAPAS_SIM` de `tools/rust/vectoresSim.mjs`).
const MAPAS: [(&str, f64); 4] = [
    ("cocora", 202699.0),
    ("malecon_rio", 202699.0),
    ("pueblo_atomico", 7.0),
    ("carguero", 7.0),
];

#[test]
fn mapas_responden_como_en_node() {
    let datos = include_str!("data/sim_mapas.txt");
    for (id, seed) in MAPAS {
        let mut m = MapaJugable::generar(id, seed).expect("mapa jugable");
        let mut n = 0;
        for linea in datos.lines() {
            let p: Vec<&str> = linea.split(' ').collect();
            if p.get(1) != Some(&id) {
                continue;
            }
            n += 1;
            let rust = match p[0] {
                "info" => {
                    let pb = m.limites_juego().map_or_else(
                        || "undefined".to_string(),
                        |b| b.iter().map(|&v| hx(v)).collect::<Vec<_>>().join(" "),
                    );
                    format!(
                        "info {id} {} {} {} {} {} {pb}",
                        m.map_id(),
                        nu(m.nivel_agua()),
                        nu(m.medio_ancho()),
                        nu(m.velocidad_rio()),
                        nu(m.giro_corredor_rueda())
                    )
                }
                "ventana" => format!(
                    "ventana {id} {} = {}",
                    p[2],
                    m.colisionador_ventana(p[2]).map_or(-1, |c| c as i64)
                ),
                "mapa" => {
                    let (x, y, z) = (de_hx(p[2]), de_hx(p[3]), de_hx(p[4]));
                    let r = [
                        m.suelo(x, z, None),
                        m.suelo(x, z, Some(y)),
                        m.terreno(x, z),
                        m.piso_bajo(x, y, z),
                    ];
                    let agua = m.en_agua(x, y, z);
                    let flujo = m.corriente(x, z).map_or_else(
                        || "-".to_string(),
                        |(fx, fz)| format!("{} {}", hx(fx), hx(fz)),
                    );
                    format!(
                        "mapa {id} {} {} {} = {} {} {flujo}",
                        p[2],
                        p[3],
                        p[4],
                        r.iter().map(|&v| hx(v)).collect::<Vec<_>>().join(" "),
                        bandera(agua)
                    )
                }
                "limite" => {
                    let (x, z, margen) = (de_hx(p[2]), de_hx(p[3]), de_hx(p[4]));
                    let r = m.limitar_posicion(x, z, margen).map_or_else(
                        || "-".to_string(),
                        |(lx, lz)| format!("{} {}", hx(lx), hx(lz)),
                    );
                    format!("limite {id} {} {} {} = {r}", p[2], p[3], p[4])
                }
                otro => panic!("línea desconocida: {otro}"),
            };
            assert_eq!(rust, linea, "{id}");
        }
        assert!(n > 300, "{id}: {n} líneas");
    }
}

/// El campo de pruebas (`shared/map/flatMap.js`) es el Valle con una semilla reservada: con ella sale el mapa plano y no
/// un Valle más. En los otros mapas esa semilla no quiere decir nada.
#[test]
fn el_campo_de_pruebas_es_el_valle_con_su_semilla() {
    let campo = cocora_sim::config_datos::FLAT_TEST_MAP_SEED;
    let es_plano = |id: &str, seed: f64| match MapaJugable::generar(id, seed) {
        Some(MapaJugable::Valle(m)) => m.ctx.plano,
        otro => otro.is_none(),
    };
    assert!(es_plano("cocora", campo));
    assert!(!es_plano("cocora", 7.0));
    assert!(!es_plano("pueblo_atomico", campo));
}
