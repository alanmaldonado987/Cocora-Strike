//! Del marco de un sector al mundo del mapa unido (`placeCollider`, `shiftUrban`, `toWorld`, `toLocal` y
//! `toWorldHeading` de `generateUnifiedMaleconMap`).

use crate::espacial::Forma;
use crate::malecon::unido::datos::Tramo;
use crate::malecon::unido::tramos::desplazamiento;
use cocora_math::js;
use std::f64::consts::PI;

/// Dónde queda el marco de un tramo en el mundo: su traslación `(ox, oz)` y si va reflejado.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Marco {
    pub mirror: bool,
    pub ox: f64,
    pub oz: f64,
}

impl Marco {
    /// El marco del tramo `t` (`segmentWorldOffset`).
    pub fn de(t: &Tramo) -> Marco {
        let (ox, oz) = desplazamiento(t);
        Marco {
            mirror: t.mirror,
            ox,
            oz,
        }
    }

    /// `toWorld(seg, lx, lz)`: reflejado, (x, z) → (ox − z, oz − x).
    pub fn a_mundo(&self, lx: f64, lz: f64) -> (f64, f64) {
        if self.mirror {
            (self.ox - lz, self.oz - lx)
        } else {
            (lx + self.ox, lz + self.oz)
        }
    }

    /// `toLocal(seg, wx, wz)`.
    pub fn a_local(&self, wx: f64, wz: f64) -> (f64, f64) {
        if self.mirror {
            (self.oz - wz, self.ox - wx)
        } else {
            (wx - self.ox, wz - self.oz)
        }
    }

    /// `toWorldHeading(seg, h)`: reflejado, `Number((−π/2 − h).toFixed(4))`.
    pub fn rumbo(&self, h: f64) -> f64 {
        if self.mirror {
            js::to_fixed(-PI / 2.0 - h, 4)
        } else {
            h
        }
    }

    /// `placeCollider(col, seg)`.
    pub fn colocar(&self, f: &mut Forma) {
        let (ox, oz) = (self.ox, self.oz);
        match f {
            Forma::Cilindro { x, z, .. } => {
                if self.mirror {
                    (*x, *z) = (ox - *z, oz - *x);
                } else {
                    *x += ox;
                    *z += oz;
                }
            }
            Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                ..
            } => {
                if self.mirror {
                    (*min_x, *max_x, *min_z, *max_z) =
                        (ox - *max_z, ox - *min_z, oz - *max_x, oz - *min_x);
                } else {
                    *min_x += ox;
                    *max_x += ox;
                    *min_z += oz;
                    *max_z += oz;
                }
            }
        }
    }
}

/// `shiftUrban(seg, col)`: corre la forma `(dx, dz)` con la urbanización.
pub fn correr(f: &mut Forma, dx: f64, dz: f64) {
    match f {
        Forma::Cilindro { x, z, .. } => {
            *x += dx;
            *z += dz;
        }
        Forma::Caja {
            min_x,
            max_x,
            min_z,
            max_z,
            ..
        } => {
            *min_x += dx;
            *max_x += dx;
            *min_z += dz;
            *max_z += dz;
        }
    }
}

/// Cómo pone las piezas móviles de un sector en el mundo (`setPlacement`): su marco y el corrimiento de la
/// urbanización, para las que van con ella.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Colocacion {
    pub marco: Marco,
    pub urbano: (f64, f64),
}

#[cfg(test)]
mod pruebas {
    use super::*;

    const REFLEJADO: Marco = Marco {
        mirror: true,
        ox: 10.0,
        oz: 20.0,
    };

    #[test]
    fn colocar_reflejado() {
        let mut c = Forma::Cilindro {
            x: 1.0,
            z: 2.0,
            r: 0.5,
            min_y: 0.0,
            max_y: 1.0,
        };
        REFLEJADO.colocar(&mut c);
        assert!(matches!(c, Forma::Cilindro { x, z, .. } if x == 8.0 && z == 19.0));
        let mut b = Forma::Caja {
            min_x: 0.0,
            max_x: 1.0,
            min_y: 0.0,
            max_y: 1.0,
            min_z: 2.0,
            max_z: 4.0,
        };
        REFLEJADO.colocar(&mut b);
        assert_eq!(
            b,
            Forma::Caja {
                min_x: 6.0,
                max_x: 8.0,
                min_y: 0.0,
                max_y: 1.0,
                min_z: 19.0,
                max_z: 20.0
            }
        );
    }

    #[test]
    // -1.5708 es `Number((-PI / 2).toFixed(4))`, no `FRAC_PI_2`
    #[allow(clippy::approx_constant)]
    fn mundo_y_local_son_inversos() {
        for m in [
            REFLEJADO,
            Marco {
                mirror: false,
                ox: -3.5,
                oz: 7.25,
            },
        ] {
            let (wx, wz) = m.a_mundo(1.5, -2.0);
            assert_eq!(m.a_local(wx, wz), (1.5, -2.0));
        }
        assert_eq!(REFLEJADO.rumbo(0.0), -1.5708);
    }

    #[test]
    fn correr_mueve_caja_y_cilindro() {
        let mut b = Forma::Caja {
            min_x: 0.0,
            max_x: 1.0,
            min_y: 0.0,
            max_y: 1.0,
            min_z: 2.0,
            max_z: 4.0,
        };
        correr(&mut b, 1.0, -1.0);
        assert!(
            matches!(b, Forma::Caja { min_x, max_x, min_z, max_z, .. } if min_x == 1.0 && max_x == 2.0 && min_z == 1.0 && max_z == 3.0)
        );
    }
}
