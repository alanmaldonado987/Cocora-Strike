//! Contexto de la Zona Sur (`createSouthContext(profile)` de `shared/map/maleconSouthLayout.js`): el marco de la Calle
//! 72, el centro de la Aleta, el reloj de atracciones y el mando del puente levadizo, con las preguntas que el suelo le
//! hace (zona de la rotonda, agua de los caños y caño bajo un tablero).

use super::canos::{cano_adentro, Cauce};
use super::datos::constantes_sur;
use super::levadizo::{estado_mando, EstadoLevadizo, MandoLevadizo};
use super::trazado::{boca_vial_aleta, cano_en, centro_aleta, franjas, MarcoCalle72};
use crate::huella::Valor;
use crate::malecon::corredor::perfil_cz;
use cocora_math::js;

/// Lo que devuelve `aletaZone`: `'plaza'`, `'ring'` o `'walk'`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ZonaAleta {
    Plaza,
    Anillo,
    Anden,
}

/// `createSouthContext(profile)`
#[derive(Debug, Clone)]
pub struct ContextoSur {
    pub perfil: Vec<[f64; 2]>,
    pub marco: MarcoCalle72,
    /// `aleta: { cx, cz }`
    pub aleta: [f64; 2],
    /// Reloj de atracciones (s).
    pub clock: f64,
    /// `bascule`: el mando del puente levadizo.
    pub mando: MandoLevadizo,
}

impl ContextoSur {
    /// `createSouthContext(profile)`
    pub fn new(perfil: &[[f64; 2]]) -> ContextoSur {
        ContextoSur {
            perfil: perfil.to_vec(),
            marco: MarcoCalle72::new(perfil),
            aleta: centro_aleta(perfil),
            clock: 0.0,
            mando: MandoLevadizo::default(),
        }
    }

    /// `basculeState()`
    pub fn estado_levadizo(&self) -> EstadoLevadizo {
        estado_mando(&self.mando, self.clock)
    }

    /// `basculePassable()`
    pub fn levadizo_pasable(&self) -> bool {
        self.estado_levadizo().passable
    }

    /// `aletaZone(cx, cz)`: las bocas viales del andén quedan a nivel del anillo.
    pub fn zona_aleta(&self, cx: f64, cz: f64) -> Option<ZonaAleta> {
        let a = &constantes_sur().aleta;
        let [acx, acz] = self.aleta;
        let d = js::hypot(&[cx - acx, cz - acz]);
        if d <= a.plaza_r {
            return Some(ZonaAleta::Plaza);
        }
        if d <= a.ring_outer_r {
            return Some(ZonaAleta::Anillo);
        }
        if d <= a.walk_outer_r {
            return Some(if boca_vial_aleta(js::atan2(cz - acz, cx - acx), 0.0) {
                ZonaAleta::Anillo
            } else {
                ZonaAleta::Anden
            });
        }
        None
    }

    /// ¿El tablero del caño con levadizo está levantado en `cx` (hueco abierto)?
    fn hueco_levadizo(&self, cano: usize, cx: f64) -> bool {
        let c = &constantes_sur().canos[cano];
        c.bascule && !self.levadizo_pasable() && js::abs(cx - c.cx) <= c.deck_half - c.frame
    }

    /// ¿(off) sobre el tablero de un puente (entre el pretil y el andén oeste)? Con NaN, no.
    fn en_tablero(off: f64) -> bool {
        let s = constantes_sur();
        off <= s.bandas.west_walk_outer + 0.3 && off >= s.puente.parapet_outer - 0.3
    }

    /// `canalWaterAt(cx, cz)`: el caño o brazo cuyo agua está bajo (cx, cz), fuera de un tablero transitable.
    pub fn agua_cano(&self, cx: f64, cz: f64) -> Option<Cauce> {
        let off = cz - perfil_cz(&self.perfil, cx);
        if off > constantes_sur().fin_canos {
            return None;
        }
        let c = cano_en(cx, 0.0);
        if let Some(i) = c {
            if Self::en_tablero(off) {
                return self.hueco_levadizo(i, cx).then_some(Cauce::Cano(i));
            }
        }
        if off < franjas(cx).rail_center - 0.5 {
            return None;
        }
        cano_adentro(cx, off, 0.0)
    }

    /// `canalUnderDeck(cx, cz)`: el caño (índice en `SOUTH_CANALS`) bajo el tablero de un puente en (cx, cz); el
    /// levadizo, solo si está abajo.
    pub fn cano_bajo_tablero(&self, cx: f64, cz: f64) -> Option<usize> {
        let s = constantes_sur();
        let off = cz - perfil_cz(&self.perfil, cx);
        if off > s.bandas.west_walk_outer + 0.3 || off < s.puente.parapet_outer - 0.3 {
            return None;
        }
        let i = cano_en(cx, 0.0)?;
        if self.hueco_levadizo(i, cx) {
            return None;
        }
        Some(i)
    }

    /// La sección `southContext` sin sus funciones (`seccionContextoSur` de `tools/rust/huellaMalecon.mjs`).
    pub fn valor(&self) -> Valor {
        let m = &self.marco;
        Valor::objeto([
            (
                "profile",
                Valor::Arreglo(self.perfil.iter().map(|p| Valor::numeros(p)).collect()),
            ),
            (
                "frame",
                Valor::objeto([
                    ("cx0", Valor::Num(m.cx0)),
                    ("cz0", Valor::Num(m.cz0)),
                    ("slope", Valor::Num(m.slope)),
                ]),
            ),
            (
                "aleta",
                Valor::objeto([
                    ("cx", Valor::Num(self.aleta[0])),
                    ("cz", Valor::Num(self.aleta[1])),
                ]),
            ),
            ("clock", Valor::Num(self.clock)),
            (
                "bascule",
                Valor::objeto([
                    ("phase", Valor::Texto(self.mando.fase.texto().into())),
                    ("since", Valor::Num(self.mando.since)),
                    ("from", Valor::Num(self.mando.from)),
                ]),
            ),
        ])
    }
}
