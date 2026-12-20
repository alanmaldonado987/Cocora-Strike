//! Gran Malecón (puerto de `shared/map/maleconMap.js` y sus ayudantes): por ahora los sectores Central y Norte, cada
//! uno como lo arma `generateMaleconMap(seed, id)` (docs/MIGRACION_RUST.md, «Fase 1d-2a»). La Zona Sur y el mapa
//! unido vienen en la 1d-2b y la 1d-2c.

pub mod atracciones;
pub mod corredor;
pub mod datos;
pub mod moviles;
pub mod muro;
pub mod sector;
pub mod sur;

/// Un sector con puerto (`malecon_central` o `malecon_norte`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IdSector {
    Central,
    Norte,
}

impl IdSector {
    /// El id del mapa.
    pub fn map_id(self) -> &'static str {
        match self {
            IdSector::Central => "malecon_central",
            IdSector::Norte => "malecon_norte",
        }
    }

    /// `sectorKey` (`maleconSectorKey`).
    pub fn clave(self) -> &'static str {
        match self {
            IdSector::Central => "central",
            IdSector::Norte => "north",
        }
    }

    /// El sector de un id de mapa (con el alias `malecon` de `sanitizeMapId`); `None` para los que aún no tienen
    /// puerto (`malecon_sur`, `malecon_rio`) y para los demás mapas.
    pub fn desde(map_id: &str) -> Option<IdSector> {
        match map_id {
            "malecon_central" | "malecon" => Some(IdSector::Central),
            "malecon_norte" => Some(IdSector::Norte),
            _ => None,
        }
    }
}
