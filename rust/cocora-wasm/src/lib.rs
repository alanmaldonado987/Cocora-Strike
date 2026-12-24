//! Funciones del núcleo de Rust para JavaScript (`shared/wasm/cocora_wasm.js`, generado con `npm run wasm`).
//!
//! Cada una da lo mismo que su original de `shared/`, bit a bit (prueba: `test/cocoraWasm.test.js`).

mod cliente;

use cocora_map::contexto::Contexto;
use cocora_map::escenarios::{Escenario, IdEscenario};
use cocora_map::estructuras::{construir, secciones};
use cocora_map::huella::{sha_lineas, sha_seccion};
use cocora_map::malecon::sector::Sector;
use cocora_map::malecon::unido::mapa::MapaUnido;
use cocora_map::malecon::unido::secciones::ID_MAPA_UNIDO;
use cocora_map::malecon::IdSector;
use cocora_map::mapa::Mapa;
use cocora_map::terreno::Terreno;
use cocora_math::{noise, Mulberry32};
use cocora_proto::{leer_tabla, Tabla};
use cocora_sim::mapa::MapaJugable;
use cocora_sim::recorrido::{recorrido, SEMILLA_RECORRIDO};
use cocora_sim::recorrido_vehiculos::{recorrido_vehiculos, SEMILLA_VEHICULOS};
use wasm_bindgen::prelude::*;

/// Los `n` primeros valores de `createRNG(seed)`.
#[wasm_bindgen]
pub fn rng_values(seed: u32, n: u32) -> Vec<f64> {
    let mut rng = Mulberry32::new(seed);
    (0..n).map(|_| rng.next_f64()).collect()
}

/// `fbm2D(x, z, seed, octaves)`
#[wasm_bindgen]
pub fn fbm_2d(x: f64, z: f64, seed: f64, octaves: u32) -> f64 {
    noise::fbm_2d(x, z, seed, octaves)
}

/// `valueNoise2D` en una rejilla de `nx × nz` puntos desde `(x0, z0)` cada `step` metros, por filas en Z. Una sola
/// llamada para toda la rejilla: así se mide el costo de cruzar entre JavaScript y WASM.
#[wasm_bindgen]
pub fn value_noise_grid(x0: f64, z0: f64, step: f64, nx: u32, nz: u32, seed: f64) -> Vec<f64> {
    let mut out = Vec::with_capacity(nx as usize * nz as usize);
    for iz in 0..nz {
        for ix in 0..nx {
            let x = x0 + f64::from(ix) * step;
            let z = z0 + f64::from(iz) * step;
            out.push(noise::value_noise_2d(x, z, seed));
        }
    }
    out
}

/// Alturas de `buildTerrain(seed).heightGrid` (Valle del Cocora, 321 × 321, por filas en Z).
#[wasm_bindgen]
pub fn valle_alturas(seed: f64) -> Vec<f32> {
    Terreno::generar(seed).heights
}

/// Superficies de `buildTerrain(seed).surfaceGrid` (códigos de `SURFACE`).
#[wasm_bindgen]
pub fn valle_superficies(seed: f64) -> Vec<u8> {
    Terreno::generar(seed).surfaces
}

/// Huella de las estructuras del Valle: un JSON `{ sección: sha256 }` con las secciones de `seccionesEstructuras`
/// (`tools/rust/huellaValle.mjs`) al terminar `buildStructuresSteps(seed)`.
#[wasm_bindgen]
pub fn valle_huella_estructuras(seed: f64) -> String {
    let mut ctx = Contexto::nuevo(seed, false);
    let e = construir(&mut ctx, &mut |_, _, _| {});
    let pares: Vec<String> = secciones(&ctx, &e, true)
        .into_iter()
        .map(|(k, v)| format!("\"{k}\":\"{}\"", sha_seccion(&v, k)))
        .collect();
    format!("{{{}}}", pares.join(","))
}

/// Huella del mapa completo del Valle (`generateMap(seed, 'cocora')`): un JSON `{ sección: sha256 }` con las secciones
/// de `seccionesMapa` (`tools/rust/huellaValle.mjs`), `consultas` (las de `consultasMapa`) y `mapa` (`hashMapa`).
#[wasm_bindgen]
pub fn valle_huella_mapa(seed: f64) -> String {
    let (shas, total) = Mapa::generar(seed).huella();
    json_huella(&shas, &total)
}

/// Huella de un escenario pequeño (`generateMap(seed, mapId)` con `pueblo_atomico` o `carguero`), con la forma de
/// `valle_huella_mapa`: secciones de `seccionesEscenario` (`tools/rust/huellaEscenarios.mjs`), `consultas` y `mapa`.
/// Con otro `map_id`, `"{}"`.
#[wasm_bindgen]
pub fn escenario_huella_mapa(seed: f64, map_id: &str) -> String {
    let Some(id) = IdEscenario::desde(map_id) else {
        return "{}".to_string();
    };
    let (shas, total) = Escenario::generar(id, seed).huella();
    json_huella(&shas, &total)
}

/// Huella de un mapa del Gran Malecón, con la forma de `valle_huella_mapa`: un sector (`generateMaleconMap(seed, mapId)`
/// con `malecon_central`, `malecon_norte` o `malecon_sur`; secciones de `seccionesSector`) o el mapa unido
/// (`generateMap(seed, 'malecon_rio')`; secciones de `seccionesUnido`), más `consultas` y `mapa`
/// (`tools/rust/huellaMalecon.mjs`). Con otro `map_id`, `"{}"`.
#[wasm_bindgen]
pub fn malecon_sector_huella(seed: f64, map_id: &str) -> String {
    let (shas, total) = if map_id == ID_MAPA_UNIDO {
        MapaUnido::generar(seed).huella()
    } else if let Some(id) = IdSector::desde(map_id) {
        Sector::generar(id, seed).huella()
    } else {
        return "{}".to_string();
    };
    json_huella(&shas, &total)
}

/// Huella del recorrido del movimiento a pie (`recorridoSim` de `tools/rust/recorridoSim.mjs`, semilla
/// `SEMILLA_RECORRIDO`) en el mapa `generateMap(seed, map_id)`: `{"mapa": sha de las líneas, "pasos": N}`. Con un
/// `map_id` que no es jugable, `"{}"`.
#[wasm_bindgen]
pub fn sim_huella(map_id: &str, seed: f64) -> String {
    let Some(mut m) = MapaJugable::generar(map_id, seed) else {
        return "{}".to_string();
    };
    let lineas = recorrido(&mut m, SEMILLA_RECORRIDO, false);
    format!(
        "{{\"mapa\":\"{}\",\"pasos\":{}}}",
        sha_lineas(&lineas),
        lineas.len()
    )
}

/// Huella del recorrido de los vehículos y la Luna del Río (`recorridoVehiculos` de
/// `tools/rust/recorridoVehiculos.mjs`, semilla `SEMILLA_VEHICULOS`) en el mapa `generateMap(seed, map_id)`:
/// `{"mapa": sha de las líneas, "pasos": N}`, con una línea por corrida. Con un `map_id` que no es jugable, `"{}"`.
#[wasm_bindgen]
pub fn sim_vehiculos_huella(map_id: &str, seed: f64) -> String {
    let Some(mut m) = MapaJugable::generar(map_id, seed) else {
        return "{}".to_string();
    };
    let lineas = recorrido_vehiculos(&mut m, SEMILLA_VEHICULOS, false);
    format!(
        "{{\"mapa\":\"{}\",\"pasos\":{}}}",
        sha_lineas(&lineas),
        lineas.len()
    )
}

/// `unpackDeltaRows` (tabla 0, jugadores) y `unpackRows` (1 fauna, 2 vehículos, 3 drones) de `snapshotBinary.js`, sin
/// bases, textos ni escapes: la lista plana de `cocora_proto::leer_tabla`. Con un mensaje cortado o una tabla que no
/// existe, lanza.
#[wasm_bindgen]
pub fn proto_leer_tabla(tabla: u8, datos: &[u8]) -> Result<Vec<f64>, JsError> {
    Ok(leer_tabla(Tabla::desde(tabla)?, datos)?)
}

/// `{ sección: sha256, …, "mapa": hash }`
fn json_huella(shas: &std::collections::BTreeMap<String, String>, total: &str) -> String {
    let pares: Vec<String> = shas
        .iter()
        .map(|(k, sha)| format!("\"{k}\":\"{sha}\""))
        .chain(std::iter::once(format!("\"mapa\":\"{total}\"")))
        .collect();
    format!("{{{}}}", pares.join(","))
}
