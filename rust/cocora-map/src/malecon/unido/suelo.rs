//! Suelo, agua y superficie del mapa unido (`generateUnifiedMaleconMap`, paso 5): los del sector del punto, en su
//! marco; el piso hundido del skatepark; y las cajas transitables del índice unido.

use crate::deslizar::deslizar_horizontal;
use crate::espacial::Forma;
use crate::huella::Valor;
use crate::malecon::corredor::velocidad_corriente;
use crate::malecon::datos::datos_malecon;
use crate::malecon::unido::datos::constantes_unido;
use crate::malecon::unido::mapa::MapaUnido;
use crate::malecon::unido::skatepark::altura_skatepark;
use crate::malecon::unido::tramos::{cx_local, indice_tramo};
use cocora_math::js;
use std::f64::consts::FRAC_1_SQRT_2 as S;

/// `MALECON_DATA.riverFlowDir || [-SQRT1_2, 0, -SQRT1_2]`.
pub(crate) fn flujo_del_rio() -> [f64; 3] {
    match datos_malecon().pieza("data.riverFlowDir") {
        Some(Valor::Arreglo(v)) => {
            let n = |i: usize| v[i].num().expect("riverFlowDir");
            [n(0), n(1), n(2)]
        }
        _ => [-S, 0.0, -S],
    }
}

impl MapaUnido {
    /// `segAtWorld(wx, wz)`: el tramo de (wx, wz) y el punto en el marco de su sector.
    fn local(&self, wx: f64, wz: f64) -> (usize, f64, f64) {
        let i = indice_tramo((wx + wz) * S);
        let (lx, lz) = self.tramos[i].marco.a_local(wx, wz);
        (i, lx, lz)
    }

    /// `skateDepthAt(wx, wz)`: el piso hundido del skatepark (bowl, snake run), o `None` si ahí no hay hundido.
    pub(crate) fn profundidad_skate(&self, wx: f64, wz: f64) -> Option<f64> {
        let (sk_cx, sk_cz) = self.skate;
        if !sk_cx.is_finite() {
            return None;
        }
        let dcx = (wx + wz) * S - sk_cx;
        let dcz = (-wx + wz) * S - sk_cz;
        if js::abs(dcx) > 26.0 || js::abs(dcz) > 18.0 {
            return None;
        }
        // (`h > -0.03` es falso con NaN: el NaN pasa, como en JS)
        let h = altura_skatepark(dcx, dcz).filter(|h| *h <= -0.03 || h.is_nan())?;
        Some(constantes_unido().skate_deck_y + h)
    }

    /// `map.waterLevel` (`MALECON_DATA.waterY`).
    pub fn nivel_agua(&self) -> f64 {
        datos_malecon()
            .pieza("data.waterY")
            .and_then(Valor::num)
            .expect("MALECON_DATA.waterY")
    }

    /// `map.colliders`.
    pub fn colisiones(&self) -> &crate::espacial::IndiceColisiones {
        &self.colisiones
    }

    pub fn colisiones_mut(&mut self) -> &mut crate::espacial::IndiceColisiones {
        &mut self.colisiones
    }

    /// `getTerrainHeightAt(wx, wz)`.
    pub fn terreno(&self, wx: f64, wz: f64) -> f64 {
        if let Some(sk) = self.profundidad_skate(wx, wz) {
            return sk;
        }
        let (i, lx, lz) = self.local(wx, wz);
        self.tramos[i].sector.terreno(lx, lz)
    }

    /// `isInWater(wx, wy, wz)`.
    pub fn en_agua(&self, wx: f64, wy: f64, wz: f64) -> bool {
        let (i, lx, lz) = self.local(wx, wz);
        self.tramos[i].sector.en_agua(lx, wy, lz)
    }

    /// `getSurfaceAt(wx, wz)`: `None` es `undefined`.
    pub fn superficie(&self, wx: f64, wz: f64) -> Option<u8> {
        let (i, lx, lz) = self.local(wx, wz);
        self.tramos[i].sector.superficie(lx, lz)
    }

    /// `getRiverEdgeCz(cx)`: el borde del agua (cz del corredor unido) en el cx del corredor unido.
    pub fn borde_rio(&self, cx: f64) -> f64 {
        let t = &self.tramos[indice_tramo(cx)];
        t.sector.borde_rio(cx_local(t.tramo, cx)) + t.tramo.shift[1]
    }

    /// `getWaterFlowAt(wx, wz, out)`: fuerte lejos del malecón, suave en la orilla y en los caños.
    pub fn corriente(&self, wx: f64, wz: f64) -> (f64, f64) {
        let cx = (wx + wz) * S;
        let cz = (-wx + wz) * S;
        let d = self.borde_rio(cx) - cz;
        if d > 0.35 {
            let fd = flujo_del_rio();
            let v = velocidad_corriente(d);
            (fd[0] * v, fd[2] * v)
        } else {
            let v = velocidad_corriente(f64::NAN);
            (S * v, -S * v)
        }
    }

    /// `getGroundHeightAt(wx, wz, refY)`: el terreno o la caja transitable más alta del índice unido (con `refY`, solo
    /// las que no pasan de `refY + 1.05`). Los cilindros nunca son transitables.
    pub fn suelo(&mut self, wx: f64, wz: f64, ref_y: Option<f64>) -> f64 {
        let mut best = self.terreno(wx, wz);
        for id in self.colisiones.cerca(wx, wz, 0.9, 0.9) {
            let c = self.colisiones.colisionador(id);
            if !c.enabled || !c.walkable_top {
                continue;
            }
            let Forma::Caja {
                min_x,
                max_x,
                max_y,
                min_z,
                max_z,
                ..
            } = c.forma
            else {
                continue;
            };
            if wx >= min_x - 0.12 && wx <= max_x + 0.12 && wz >= min_z - 0.12 && wz <= max_z + 0.12
            {
                let bajo = ref_y.is_none_or(|r| max_y <= r + 1.05);
                if bajo && max_y > best {
                    best = max_y;
                }
            }
        }
        best
    }

    /// `getFloorBelowY(wx, wy, wz)`.
    pub fn piso_bajo(&mut self, wx: f64, wy: f64, wz: f64) -> f64 {
        self.suelo(wx, wz, Some(wy))
    }

    /// `getTopSolidY(wx, wz)`.
    pub fn cima_solida(&mut self, wx: f64, wz: f64) -> f64 {
        self.suelo(wx, wz, Some(260.0))
    }

    /// `getSafePromenadeRespawn(wx, wz)`: el del sector del punto (que busca en su propio índice), llevado al mundo y
    /// empujado fuera de los colisionadores del índice unido.
    pub fn respawn_seguro(&mut self, wx: f64, wz: f64) -> (f64, f64, f64) {
        let (i, lx, lz) = self.local(wx, wz);
        let t = &mut self.tramos[i];
        let (rx, _, rz) = t.sector.respawn_seguro(lx, lz);
        let (rx, rz) = t.marco.a_mundo(rx, rz);
        let half = constantes_unido().world_half;
        let (x, z) = deslizar_horizontal(&mut self.colisiones, half, rx, 0.5, rz, 0.55, 1.8);
        (x, 0.5, z)
    }

    /// `findSafeLootPlacement(wx, wyHint, wz)` (siempre `onFlatStructure: true`).
    pub fn botin_seguro(&mut self, wx: f64, wy: f64, wz: f64) -> (f64, f64, f64) {
        let half = constantes_unido().world_half;
        let (x, z) = deslizar_horizontal(&mut self.colisiones, half, wx, wy, wz, 0.55, 1.0);
        let y = self.piso_bajo(x, wy + 0.9, z);
        (x, y, z)
    }
}
