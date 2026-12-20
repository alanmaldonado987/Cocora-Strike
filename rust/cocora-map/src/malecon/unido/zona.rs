//! Zona de tormenta y límite del mapa unido: `stormStart`, `clampStormCenter` y `limitPosition` del mapa que devuelve
//! `generateUnifiedMaleconMap` (`shared/map/maleconUnified.js`). No dependen de la semilla.

use crate::malecon::corredor::{a_corredor, a_mundo};
use crate::malecon::unido::datos::constantes_unido;
use crate::malecon::unido::tramos::{limites, ventana_global};
use cocora_math::js;

/// `stormStart`: la zona segura del arranque.
#[derive(Debug, Clone, Copy)]
pub struct InicioTormenta {
    pub x: f64,
    pub z: f64,
    pub radius: f64,
}

/// Del primer extremo del Central al último del Sur, en cx del corredor unido.
fn extremos() -> (f64, f64) {
    let t = &constantes_unido().tramos;
    (ventana_global(&t[0])[0], ventana_global(&t[t.len() - 1])[1])
}

/// `stormStart`: centrada en el malecón y con radio hasta pasar sus dos extremos.
pub fn inicio_tormenta() -> InicioTormenta {
    let (a, b) = extremos();
    let (x, z) = a_mundo((a + b) / 2.0, 30.0);
    InicioTormenta {
        x,
        z,
        radius: js::round((b - a) / 2.0 + 120.0),
    }
}

/// `clampStormCenter(x, z, radius)`: el centro de la siguiente zona, sobre el malecón y sin salirse del mapa.
pub fn centro_tormenta(x: f64, z: f64, radius: f64) -> (f64, f64) {
    let (a, b) = extremos();
    let (cx, cz) = a_corredor(x, z);
    let m = js::min(radius, (b - a) / 2.0 - 1.0);
    let cx = js::max(a + m, js::min(b - m, cx));
    let cz = js::max(-40.0, js::min(160.0, cz));
    a_mundo(cx, cz)
}

/// `limitPosition(x, z, margin)`: (x, z) de vuelta adentro del límite del lado ciudad y de los extremos; si ya estaba
/// adentro, el mismo punto.
pub fn limitar_posicion(x: f64, z: f64, margen: f64) -> (f64, f64) {
    let b = limites();
    let (cx, cz) = a_corredor(x, z);
    let ccz = js::min(cz, b.cz_city - margen);
    let ccx = js::max(b.cx0 + margen, js::min(b.cx1 - margen, cx));
    if ccz == cz && ccx == cx {
        return (x, z);
    }
    a_mundo(ccx, ccz)
}
