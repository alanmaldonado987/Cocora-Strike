//! El plan de cada recarga (`shared/reloadPlan.js`): qué recarga es, cuánto dura y en qué momentos entra la munición.
//! También las miras que admite cada arma (`compatibleSights` de `shared/sights.js`).

use crate::arma::{arma, EstiloRecarga, RecargaArma};
use crate::datos::{MAG_IN_EMPTY, MAG_IN_LEGACY, MAG_IN_TACTICAL, MIRAS_COMPATIBLES, RECARGAS};
use crate::{buscar, o};
use cocora_math::js;

/// `ReloadPlan.kind`
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TipoRecarga {
    Tactica,
    EnVacio,
    Revolver,
    Cartuchos,
    /// `'legacy'`: la munición entra al terminar.
    DeSiempre,
}

impl TipoRecarga {
    pub fn id(self) -> &'static str {
        match self {
            TipoRecarga::Tactica => "tactical",
            TipoRecarga::EnVacio => "empty",
            TipoRecarga::Revolver => "revolver",
            TipoRecarga::Cartuchos => "shells",
            TipoRecarga::DeSiempre => "legacy",
        }
    }
}

/// Una tanda de munición: en qué fracción de la recarga entra y cuántas balas.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tanda {
    pub at: f64,
    pub rounds: f64,
}

/// `ReloadPlan`
#[derive(Clone, Debug, PartialEq)]
pub struct PlanRecarga {
    pub kind: TipoRecarga,
    pub duration_ms: f64,
    pub inserts: Vec<Tanda>,
    pub shells: f64,
    pub pump: bool,
    pub start_frac: f64,
    pub end_frac: f64,
}

/// `planReload(weaponId, mag, need)`
pub fn planear_recarga(id: &str, mag: f64, falta: f64) -> PlanRecarga {
    let reload_ms = o(arma(id).map_or(0.0, |w| w.reload_ms), 1500.0);
    let rounds = js::max(0.0, f64::from(js::to_int32(falta)));
    let de_una = |kind, duration_ms, at| PlanRecarga {
        kind,
        duration_ms,
        inserts: vec![Tanda { at, rounds }],
        shells: 0.0,
        pump: false,
        start_frac: 0.0,
        end_frac: 1.0,
    };
    let Some(spec) = buscar(&RECARGAS, id) else {
        return de_una(TipoRecarga::DeSiempre, reload_ms, 1.0);
    };
    match spec.style {
        EstiloRecarga::Revolver => de_una(TipoRecarga::Revolver, reload_ms, MAG_IN_LEGACY),
        EstiloRecarga::Cartuchos => por_cartuchos(spec, mag, rounds),
        EstiloRecarga::Cargador if mag <= 0.0 => {
            let vacia = spec.empty_ms.unwrap_or(0.0);
            let ms = o(vacia, js::round(reload_ms * 1.25));
            de_una(TipoRecarga::EnVacio, ms, MAG_IN_EMPTY)
        }
        EstiloRecarga::Cargador => de_una(TipoRecarga::Tactica, reload_ms, MAG_IN_TACTICAL),
    }
}

/// Escopeta: preparación, un ciclo por cartucho y, si estaba vacía, bombeo.
fn por_cartuchos(spec: &RecargaArma, mag: f64, rounds: f64) -> PlanRecarga {
    let n = js::max(1.0, rounds);
    let pump = mag <= 0.0;
    let inicio = spec.start_ms.unwrap_or(0.0);
    let ciclo = o(spec.shell_ms.unwrap_or(0.0), 400.0);
    let fin = if pump { spec.pump_ms } else { spec.end_ms }.unwrap_or(0.0);
    let duration_ms = inicio + n * ciclo + fin;
    let inserts = (0..n as usize).map(|i| {
        let i = i as f64;
        Tanda {
            at: (inicio + (i + 0.62) * ciclo) / duration_ms,
            rounds: if i < rounds { 1.0 } else { 0.0 },
        }
    });
    PlanRecarga {
        kind: TipoRecarga::Cartuchos,
        duration_ms,
        inserts: inserts.collect(),
        shells: n,
        pump,
        start_frac: inicio / duration_ms,
        end_frac: (inicio + n * ciclo) / duration_ms,
    }
}

/// `compatibleSights(weaponId)`
pub fn miras_compatibles(id: &str) -> &'static [&'static str] {
    buscar(&MIRAS_COMPATIBLES, id).copied().unwrap_or(&[])
}
