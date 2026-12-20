//! Bodegas del Norte en el mapa unido (`NORTH_WAREHOUSES` de `shared/map/maleconUnified.js`): enterables, con
//! estanterías y cargas, hechas con el sistema de bodegas de la Zona Sur sobre un perfil plano (`NORTH_FLAT_PROFILE`).

use crate::huella::Valor;
use crate::malecon::datos::{fijos, lista};
use crate::malecon::sur::industria::{colisiones_industria_con, PiezasIndustria};
use crate::malecon::sur::zonas::botin_bodegas_de;
use crate::malecon::unido::datos::constantes_unido;

/// `NORTH_FLAT_PROFILE`: perfil plano (off = cz del corredor del Norte).
pub fn perfil_norte() -> Vec<[f64; 2]> {
    let v = constantes_unido().crudo("unido.NORTH_FLAT_PROFILE");
    lista(v).iter().map(fijos::<2>).collect()
}

/// `southIndustrialColliders(NORTH_FLAT_PROFILE, { warehouses: NORTH_WAREHOUSES, roads: [], yards: [], piles: [],
/// containers: [] })`: solo las bodegas (sin planta), en el marco del Norte.
pub fn colisiones_bodegas_norte() -> PiezasIndustria {
    let bodegas = constantes_unido().crudo("unido.NORTH_WAREHOUSES").clone();
    let vacia = || Valor::Arreglo(Vec::new());
    let zona = Valor::objeto([
        ("warehouses", bodegas),
        ("roads", vacia()),
        ("yards", vacia()),
        ("piles", vacia()),
        ("containers", vacia()),
    ]);
    colisiones_industria_con(&perfil_norte(), &zona)
}

/// `southIndustrialLoot(NORTH_FLAT_PROFILE, NORTH_WAREHOUSES)`: dos puntos de botín por bodega, en el marco del Norte.
pub fn botin_bodegas_norte() -> Vec<[f64; 2]> {
    botin_bodegas_de(
        &perfil_norte(),
        constantes_unido().crudo("unido.NORTH_WAREHOUSES"),
    )
}
