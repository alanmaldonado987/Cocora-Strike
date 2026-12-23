//! Mando del puente levadizo de la Zona Sur (`createBasculeControl`, `basculeControlState` y `commandBascule` de
//! `shared/map/maleconSouthLayout.js`): aviso con las plumas, subida, arriba hasta que alguien lo baja (o solo tras
//! `autoLowerSec`) y bajada, en segundos del reloj de atracciones.

use super::datos::constantes_sur;
use cocora_math::js;

/// `BASCULE_PHASE`
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Fase {
    #[default]
    Cerrado,
    Aviso,
    Subiendo,
    Arriba,
    Bajando,
}

impl Fase {
    /// El texto de `BASCULE_PHASE` (`'closed'`, `'warning'`…).
    pub fn texto(self) -> &'static str {
        match self {
            Fase::Cerrado => "closed",
            Fase::Aviso => "warning",
            Fase::Subiendo => "raising",
            Fase::Arriba => "open",
            Fase::Bajando => "lowering",
        }
    }

    /// Desde el texto de `BASCULE_PHASE`; `None` con otro texto.
    pub fn desde_texto(t: &str) -> Option<Fase> {
        match t {
            "closed" => Some(Fase::Cerrado),
            "warning" => Some(Fase::Aviso),
            "raising" => Some(Fase::Subiendo),
            "open" => Some(Fase::Arriba),
            "lowering" => Some(Fase::Bajando),
            _ => None,
        }
    }
}

/// Mando del puente (`createBasculeControl()` es `MandoLevadizo::default()`): fase de la última orden, reloj en que
/// empezó (`since`) y ángulo de partida (`from`).
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct MandoLevadizo {
    pub fase: Fase,
    pub since: f64,
    pub from: f64,
}

/// Lo que devuelve `basculeControlState`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EstadoLevadizo {
    pub fase: Fase,
    pub angle: f64,
    pub since: f64,
    pub ends_at: f64,
    pub barriers_down: bool,
    pub passable: bool,
}

/// Orden desde la caseta (`'raise' | 'lower' | 'toggle'`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Orden {
    Subir,
    Bajar,
    Alternar,
}

impl Orden {
    /// Desde el texto de JS; `None` con otro texto.
    pub fn desde_texto(t: &str) -> Option<Orden> {
        match t {
            "raise" => Some(Orden::Subir),
            "lower" => Some(Orden::Bajar),
            "toggle" => Some(Orden::Alternar),
            _ => None,
        }
    }
}

/// `smooth01(t)`
fn suave01(t: f64) -> f64 {
    let c = js::max(0.0, js::min(1.0, t));
    c * c * (3.0 - 2.0 * c)
}

/// `basculeControlState(ctrl, clockSec)`: recorre las fases que ya pasaron desde la última orden.
pub fn estado_mando(m: &MandoLevadizo, reloj: f64) -> EstadoLevadizo {
    let c = constantes_sur().mando;
    let max = c.max_angle;
    let mut fase = m.fase;
    let mut since = if m.since.is_finite() { m.since } else { 0.0 };
    // (`ctrl?.from || 0`: 0, −0 y NaN dan 0)
    let from0 = if m.from == 0.0 || m.from.is_nan() {
        0.0
    } else {
        m.from
    };
    let mut from = js::max(0.0, js::min(max, from0));
    let mut angle = 0.0;
    let mut ends_at = f64::INFINITY;
    for _ in 0..6 {
        let u = reloj - since;
        match fase {
            Fase::Aviso => {
                if u < c.warning {
                    angle = 0.0;
                    ends_at = since + c.warning;
                    break;
                }
                fase = Fase::Subiendo;
                since += c.warning;
                from = 0.0;
            }
            Fase::Subiendo => {
                let dur = js::max(0.2, (c.raising * (max - from)) / max);
                if u < dur {
                    angle = from + (max - from) * suave01(u / dur);
                    ends_at = since + dur;
                    break;
                }
                fase = Fase::Arriba;
                since += dur;
            }
            Fase::Arriba => {
                if u < c.auto_lower_sec {
                    angle = max;
                    ends_at = since + c.auto_lower_sec;
                    break;
                }
                fase = Fase::Bajando;
                since += c.auto_lower_sec;
                from = max;
            }
            Fase::Bajando => {
                let dur = js::max(0.2, (c.lowering * from) / max);
                if u < dur {
                    angle = from * (1.0 - suave01(u / dur));
                    ends_at = since + dur;
                    break;
                }
                fase = Fase::Cerrado;
                since += dur;
            }
            Fase::Cerrado => {
                angle = 0.0;
                break;
            }
        }
    }
    EstadoLevadizo {
        fase,
        angle,
        since,
        ends_at,
        barriers_down: fase != Fase::Cerrado,
        passable: angle < 0.02,
    }
}

/// `commandBascule(ctrl, clockSec, action)`: cambia el mando y dice si hizo algo.
pub fn ordenar(m: &mut MandoLevadizo, reloj: f64, orden: Orden) -> bool {
    let st = estado_mando(m, reloj);
    let subiendo = matches!(st.fase, Fase::Aviso | Fase::Subiendo | Fase::Arriba);
    let quiere = match orden {
        Orden::Alternar if subiendo => Orden::Bajar,
        Orden::Alternar => Orden::Subir,
        o => o,
    };
    let nuevo = |fase, from| MandoLevadizo {
        fase,
        since: reloj,
        from,
    };
    match (quiere, st.fase) {
        (Orden::Subir, Fase::Cerrado) => *m = nuevo(Fase::Aviso, 0.0),
        (Orden::Subir, Fase::Bajando) => *m = nuevo(Fase::Subiendo, st.angle),
        (Orden::Subir, Fase::Arriba) => *m = nuevo(Fase::Arriba, st.angle),
        (Orden::Bajar, Fase::Aviso) => *m = nuevo(Fase::Cerrado, 0.0),
        (Orden::Bajar, Fase::Subiendo | Fase::Arriba) => *m = nuevo(Fase::Bajando, st.angle),
        _ => return false,
    }
    true
}
