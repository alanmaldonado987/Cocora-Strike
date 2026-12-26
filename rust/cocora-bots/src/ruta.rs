//! La malla de una partida y sus rutas (`server/nav/navService.js` y `navWorker.js`).

use crate::geometria::{configuracion, geometria};
use crate::recast::{Consulta, Malla};
use cocora_sim::mapa::MapaJugable;
use std::sync::Arc;

/// La malla de un mapa, lista para pedirle rutas (`{ navMesh, query }`).
pub struct Navegacion {
    malla: Arc<Malla>,
    consulta: Consulta,
}

impl Navegacion {
    /// Lo que hace el hilo de navegación con un mapa recién generado; `None` si Recast no pudo. En el Valle tarda más de un
    /// segundo.
    pub fn construir(mapa: &mut MapaJugable) -> Option<Navegacion> {
        let (vertices, indices) = geometria(mapa);
        let armada = Malla::construir(&configuracion(mapa), &vertices, &indices)?;
        // Como el servidor de Node: la sala usa la malla importada, no la que armó el hilo
        let malla = Arc::new(Malla::importar(&armada.exportar())?);
        let consulta = Consulta::nueva(malla.clone())?;
        Some(Navegacion { malla, consulta })
    }

    pub fn malla(&self) -> &Arc<Malla> {
        &self.malla
    }

    /// `computeNavPath(nav, from, to)`: las esquinas, con la de partida; `None` si no hay ruta.
    pub fn ruta(&mut self, desde: [f64; 3], hasta: [f64; 3]) -> Option<Vec<[f64; 3]>> {
        let esquinas = self
            .consulta
            .ruta(desde.map(|v| v as f32), hasta.map(|v| v as f32))?;
        Some(esquinas.iter().map(|p| p.map(f64::from)).collect())
    }
}
