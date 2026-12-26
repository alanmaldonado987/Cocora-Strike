//! Tramos del mapa unido (`UNIFIED_SEGMENTS` de `shared/map/maleconUnified.js`): cómo se pasa del cx de cada sector al
//! corredor unido, la ventana de cada tramo, su matriz al mundo y en qué tramo cae un cx.

use crate::malecon::corredor::a_mundo;
use crate::malecon::unido::datos::{constantes_unido, Tramo, Urbanizacion};
use cocora_math::js;

/// `segmentWorldOffset(seg)`: la traslación del tramo en el mundo.
pub fn desplazamiento(t: &Tramo) -> (f64, f64) {
    a_mundo(t.shift[0], t.shift[1])
}

/// `segmentToGlobalCx(seg, cx)`: cx del sector → cx del corredor unido.
pub fn cx_global(t: &Tramo, cx: f64) -> f64 {
    if t.mirror {
        t.shift[0] - cx
    } else {
        t.shift[0] + cx
    }
}

/// `segmentToLocalCx(seg, cx)`: cx del corredor unido → cx del sector.
pub fn cx_local(t: &Tramo, cx: f64) -> f64 {
    if t.mirror {
        t.shift[0] - cx
    } else {
        cx - t.shift[0]
    }
}

/// `segmentGlobalWindow(seg)`: la ventana del tramo en el corredor unido, de menor a mayor.
pub fn ventana_global(t: &Tramo) -> [f64; 2] {
    let a = cx_global(t, t.window[0]);
    let b = cx_global(t, t.window[1]);
    [js::min(a, b), js::max(a, b)]
}

/// `segmentWorldMatrix(seg)`: matriz 4x4 (fila mayor) del marco del sector al mundo; reflejada, (x, z) → (−z, −x).
pub fn matriz(t: &Tramo) -> [f64; 16] {
    let (ox, oz) = desplazamiento(t);
    if t.mirror {
        [
            0.0, 0.0, -1.0, ox, 0.0, 1.0, 0.0, 0.0, -1.0, 0.0, 0.0, oz, 0.0, 0.0, 0.0, 1.0,
        ]
    } else {
        [
            1.0, 0.0, 0.0, ox, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, oz, 0.0, 0.0, 0.0, 1.0,
        ]
    }
}

/// `segmentIndexAtCx(cx)`: el tramo del cx del corredor unido; entre ventanas o fuera de todas, el más cercano (con
/// NaN, el último).
pub fn indice_tramo(cx: f64) -> usize {
    let tramos = &constantes_unido().tramos;
    let ultimo = tramos.len() - 1;
    for (i, t) in tramos.iter().enumerate() {
        let [a, b] = ventana_global(t);
        if cx <= b || i == ultimo {
            return if cx < a && i > 0 { i - 1 } else { i };
        }
    }
    ultimo
}

/// Los bordes del mapa unido (`unifiedBounds()`).
#[derive(Debug, Clone, Copy)]
pub struct Limites {
    /// Extremo del Central.
    pub cx0: f64,
    /// Extremo del Sur.
    pub cx1: f64,
    /// Límite del lado ciudad (`UNIFIED_CITY_LIMIT_CZ`).
    pub cz_city: f64,
}

/// `unifiedBounds()`.
pub fn limites() -> Limites {
    let c = constantes_unido();
    Limites {
        cx0: ventana_global(&c.tramos[0])[0],
        cx1: ventana_global(&c.tramos[c.tramos.len() - 1])[1],
        cz_city: c.city_limit_cz,
    }
}

/// `urbanOf(key)`: la urbanización corrida del tramo `north` o `central`.
pub fn urbanizacion(clave: &str) -> Option<&'static Urbanizacion> {
    let c = constantes_unido();
    match clave {
        "north" => Some(&c.norte),
        "central" => Some(&c.central),
        _ => None,
    }
}

/// `isNorthModelBuilding(sectorKey, name)`: los edificios del modelo del Norte que reemplazan sus bodegas. El regex
/// `/destructible_(commercial|warehouse)_/i` no lleva `u`, así que solo iguala mayúsculas y minúsculas ASCII.
pub fn edificio_del_norte(clave: &str, nombre: &str) -> bool {
    let n = nombre.to_ascii_lowercase();
    clave == "north"
        && (n.contains("destructible_commercial_") || n.contains("destructible_warehouse_"))
}
