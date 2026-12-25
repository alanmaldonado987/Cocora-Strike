//! Las especies de la fauna del Valle (`WILDLIFE_TYPES` de `shared/config.js`).

use crate::datos::ESPECIES;

/// `behavior`
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Conducta {
    /// `'predator'`: herido, persigue a quien lo hirió.
    Depredador,
    /// `'timid'`: huye.
    Timido,
    /// `'aerial'`: da vueltas en el aire.
    Volador,
}

/// Una especie de `WILDLIFE_TYPES`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Especie {
    pub id: &'static str,
    pub name: &'static str,
    pub behavior: Conducta,
    pub max_hp: f64,
    pub radius: f64,
    pub height: f64,
    pub walk_speed: f64,
    pub run_speed: f64,
    pub attack_range: f64,
    pub attack_damage: f64,
    pub attack_cooldown_ms: f64,
    pub loot_drop: &'static [&'static str],
}

/// `WILDLIFE_TYPES[species]`
pub fn especie(id: &str) -> Option<&'static Especie> {
    ESPECIES.iter().find(|(k, _)| *k == id).map(|(_, e)| e)
}
