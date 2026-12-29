//! Parcelas de café (`shared/map/coffeePlots.js`): un rectángulo con hileras por zona. El reparto de naturaleza no deja
//! nada más que las matas adentro: lo que cae ahí reserva su sitio igual (así el resto del mapa queda donde estaba),
//! pero ni choca ni se dibuja, y al final se borra su reserva.

use crate::valle_datos::COFFEE_TERRACE_ZONES;
use cocora_math::js;

const ROW_STEP: f64 = 2.92;
const HALF_ALONG: f64 = 21.0;
const HALF_ACROSS: f64 = ROW_STEP * 5.5;
/// Margen alrededor de la parcela que también queda libre, y hasta dónde llegan los choques de un objeto desde el
/// punto que reservó.
const PLOT_MARGIN: f64 = 1.0;
const GHOST_REACH: f64 = 6.0;

/// `coffeePlotAt(x, z, PLOT_MARGIN) !== null`
pub fn en_parcela(x: f64, z: f64) -> bool {
    COFFEE_TERRACE_ZONES.iter().enumerate().any(|(i, p)| {
        let ang: f64 = if i == 1 { -0.82 } else { 0.71 };
        let (nx, nz) = (js::cos(ang), js::sin(ang));
        let (dx, dz) = (x - p.x, z - p.z);
        js::abs(dx * nx + dz * nz) <= HALF_ACROSS + PLOT_MARGIN
            && js::abs(-dx * nz + dz * nx) <= HALF_ALONG + PLOT_MARGIN
    })
}

/// Lo que se lleva mientras se reparten los props.
#[derive(Clone, Debug, Default)]
pub struct Cultivos {
    ultimo: Option<(f64, f64)>,
    pub fantasmas: Vec<(f64, f64, f64)>,
}

impl Cultivos {
    /// Cada sitio reserva primero y agrega sus choques después: basta con mirar la última reserva.
    pub fn reservar(&mut self, x: f64, z: f64, r: f64) {
        self.ultimo = en_parcela(x, z).then_some((x, z));
        if self.ultimo.is_some() {
            self.fantasmas.push((x, z, r));
        }
    }

    /// ¿El choque en (x, z) es del objeto que cayó en la parcela?
    pub fn junto_al_fantasma(&self, x: f64, z: f64) -> bool {
        self.ultimo
            .is_some_and(|(gx, gz)| js::hypot(&[x - gx, z - gz]) < GHOST_REACH)
    }
}
