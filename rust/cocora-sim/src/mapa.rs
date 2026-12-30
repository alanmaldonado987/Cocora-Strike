//! Lo que el movimiento del jugador le pregunta al mapa (`map.*` en `shared/physics/`), y los mapas jugables que lo
//! responden: el Valle (`Mapa`), los escenarios (`Escenario`) y el Gran Malecón (`MapaUnido`), todos de `cocora-map`.

use cocora_map::consultas::ConsultasMapa;
use cocora_map::contexto::Botin;
use cocora_map::escenarios::{Escenario, IdEscenario};
use cocora_map::espacial::{IndiceColisiones, RejillaExclusion};
use cocora_map::malecon::sur::levadizo::{Fase, MandoLevadizo};
use cocora_map::malecon::unido::mapa::MapaUnido;
use cocora_map::mapa::{Mapa, LANDMARKS};
use cocora_map::plano::pisos;

/// El mapa visto desde `shared/physics/`.
pub trait MapaFisico {
    /// `map.mapId`
    fn map_id(&self) -> &str;
    /// `map.waterLevel` (`None` si el mapa no lo declara: cada sitio de JS pone su valor por defecto)
    fn nivel_agua(&self) -> Option<f64>;
    /// `map.worldHalf` (`None` si el mapa no lo declara)
    fn medio_ancho(&self) -> Option<f64>;
    /// ¿Tiene `map.riverCrossings`? Solo el Valle: los puentes y vados por donde se cruza el río.
    fn hay_cruces(&self) -> bool {
        false
    }
    /// `map.colliders`
    fn colisiones(&mut self) -> &mut IndiceColisiones;
    /// `map.colliders`, solo para mirar
    fn colisionadores(&self) -> &IndiceColisiones;
    /// `map.getGroundHeightAt(x, z, refY)`
    fn suelo(&mut self, x: f64, z: f64, ref_y: Option<f64>) -> f64;
    /// `map.getTerrainHeightAt(x, z)`
    fn terreno(&mut self, x: f64, z: f64) -> f64;
    /// `map.getFloorBelowY(x, y, z)`
    fn piso_bajo(&mut self, x: f64, y: f64, z: f64) -> f64;
    /// `map.isInWater(x, y, z)`
    fn en_agua(&mut self, x: f64, y: f64, z: f64) -> bool;
    /// `map.getWaterFlowAt(x, z, out)`; `None` si el mapa no tiene esa función
    fn corriente(&mut self, x: f64, z: f64) -> Option<(f64, f64)>;
    /// El colisionador de la ventana `id` de `map.windows` (`w.collider`), si existe y tiene uno
    fn colisionador_ventana(&self, id: &str) -> Option<usize>;
    /// `map.playBounds`: `[minX, maxX, minZ, maxZ]`
    fn limites_juego(&self) -> Option<[f64; 4]>;
    /// `map.multiLevel`: se camina a varias alturas (los pisos del barco), así que el terreno no es el suelo.
    fn multinivel(&self) -> bool {
        false
    }
    /// `map.riverCurrentSpeed` (solo el Malecón)
    fn velocidad_rio(&self) -> Option<f64> {
        None
    }
    /// Los colisionadores de `map.windows`, en su orden (`w.collider`)
    fn colisionadores_ventana(&self) -> Vec<usize>;
    /// `map.limitPosition(x, z, margin)`; `None` si el mapa no tiene esa función (solo la tiene el Malecón)
    fn limitar_posicion(&self, _x: f64, _z: f64, _margen: f64) -> Option<(f64, f64)> {
        None
    }
    /// `map.attractions?.ferris?.corridorRotY` (solo el Malecón tiene la Luna del Río)
    fn giro_corredor_rueda(&self) -> Option<f64> {
        None
    }
}

impl MapaFisico for Mapa {
    fn map_id(&self) -> &str {
        "cocora"
    }
    fn hay_cruces(&self) -> bool {
        !self.ctx.plano
    }
    fn colisionadores(&self) -> &IndiceColisiones {
        &self.ctx.colisiones
    }
    fn nivel_agua(&self) -> Option<f64> {
        None
    }
    fn medio_ancho(&self) -> Option<f64> {
        None
    }
    fn colisiones(&mut self) -> &mut IndiceColisiones {
        ConsultasMapa::colisiones(self)
    }
    fn suelo(&mut self, x: f64, z: f64, ref_y: Option<f64>) -> f64 {
        ConsultasMapa::suelo(self, x, z, ref_y)
    }
    fn terreno(&mut self, x: f64, z: f64) -> f64 {
        ConsultasMapa::terreno(self, x, z)
    }
    fn piso_bajo(&mut self, x: f64, y: f64, z: f64) -> f64 {
        ConsultasMapa::piso_bajo(self, x, y, z)
    }
    fn en_agua(&mut self, x: f64, y: f64, z: f64) -> bool {
        ConsultasMapa::en_agua(self, x, y, z)
    }
    fn corriente(&mut self, _x: f64, _z: f64) -> Option<(f64, f64)> {
        None
    }
    fn colisionador_ventana(&self, id: &str) -> Option<usize> {
        self.estructuras
            .windows
            .iter()
            .find(|w| w.id == id)
            .map(|w| w.collider)
    }
    fn colisionadores_ventana(&self) -> Vec<usize> {
        self.estructuras
            .windows
            .iter()
            .map(|w| w.collider)
            .collect()
    }
    fn limites_juego(&self) -> Option<[f64; 4]> {
        None
    }
}

impl MapaFisico for Escenario {
    fn map_id(&self) -> &str {
        self.id.map_id()
    }
    fn colisionadores(&self) -> &IndiceColisiones {
        &self.colisiones
    }
    fn nivel_agua(&self) -> Option<f64> {
        None
    }
    fn medio_ancho(&self) -> Option<f64> {
        None
    }
    fn colisiones(&mut self) -> &mut IndiceColisiones {
        ConsultasMapa::colisiones(self)
    }
    fn suelo(&mut self, x: f64, z: f64, ref_y: Option<f64>) -> f64 {
        ConsultasMapa::suelo(self, x, z, ref_y)
    }
    fn terreno(&mut self, x: f64, z: f64) -> f64 {
        ConsultasMapa::terreno(self, x, z)
    }
    fn piso_bajo(&mut self, x: f64, y: f64, z: f64) -> f64 {
        ConsultasMapa::piso_bajo(self, x, y, z)
    }
    fn en_agua(&mut self, x: f64, y: f64, z: f64) -> bool {
        ConsultasMapa::en_agua(self, x, y, z)
    }
    fn corriente(&mut self, _x: f64, _z: f64) -> Option<(f64, f64)> {
        None
    }
    fn colisionador_ventana(&self, id: &str) -> Option<usize> {
        self.ventanas.iter().find(|(w, _)| w == id).map(|&(_, c)| c)
    }
    fn colisionadores_ventana(&self) -> Vec<usize> {
        self.ventanas.iter().map(|&(_, c)| c).collect()
    }
    fn limites_juego(&self) -> Option<[f64; 4]> {
        let a = &self.area;
        Some([a.min_x, a.max_x, a.min_z, a.max_z])
    }
    fn multinivel(&self) -> bool {
        self.id == IdEscenario::Carguero
    }
}

impl MapaFisico for MapaUnido {
    fn map_id(&self) -> &str {
        cocora_map::malecon::unido::secciones::ID_MAPA_UNIDO
    }
    fn colisionadores(&self) -> &IndiceColisiones {
        MapaUnido::colisiones(self)
    }
    fn nivel_agua(&self) -> Option<f64> {
        Some(MapaUnido::nivel_agua(self))
    }
    fn medio_ancho(&self) -> Option<f64> {
        Some(cocora_map::malecon::unido::datos::constantes_unido().world_half)
    }
    fn colisiones(&mut self) -> &mut IndiceColisiones {
        self.colisiones_mut()
    }
    fn suelo(&mut self, x: f64, z: f64, ref_y: Option<f64>) -> f64 {
        MapaUnido::suelo(self, x, z, ref_y)
    }
    fn terreno(&mut self, x: f64, z: f64) -> f64 {
        MapaUnido::terreno(self, x, z)
    }
    fn piso_bajo(&mut self, x: f64, y: f64, z: f64) -> f64 {
        MapaUnido::piso_bajo(self, x, y, z)
    }
    fn en_agua(&mut self, x: f64, y: f64, z: f64) -> bool {
        MapaUnido::en_agua(self, x, y, z)
    }
    fn corriente(&mut self, x: f64, z: f64) -> Option<(f64, f64)> {
        Some(MapaUnido::corriente(self, x, z))
    }
    fn colisionador_ventana(&self, _id: &str) -> Option<usize> {
        // `windows: []`
        None
    }
    fn colisionadores_ventana(&self) -> Vec<usize> {
        Vec::new()
    }
    fn velocidad_rio(&self) -> Option<f64> {
        Some(cocora_map::malecon::unido::secciones::VELOCIDAD_CORRIENTE_RIO)
    }
    fn limitar_posicion(&self, x: f64, z: f64, margen: f64) -> Option<(f64, f64)> {
        Some(cocora_map::malecon::unido::zona::limitar_posicion(
            x, z, margen,
        ))
    }
    fn giro_corredor_rueda(&self) -> Option<f64> {
        MapaUnido::giro_corredor_rueda(self)
    }
    fn limites_juego(&self) -> Option<[f64; 4]> {
        None
    }
}

/// Un mapa jugable: `generateMap(seed, mapId)` con `cocora`, `malecon_rio`, `pueblo_atomico`, `carguero` o `castillo_san_felipe`.
pub enum MapaJugable {
    Valle(Box<Mapa>),
    Escenario(Box<Escenario>),
    Malecon(Box<MapaUnido>),
}

impl MapaJugable {
    /// `generateMap(seed, mapId)`; `None` si `map_id` no es un mapa jugable. `cocora` con `FLAT_TEST_MAP_SEED` es el
    /// campo de pruebas.
    pub fn generar(map_id: &str, seed: f64) -> Option<MapaJugable> {
        Some(match map_id {
            "cocora" => MapaJugable::Valle(Box::new(Mapa::generar(seed))),
            "malecon_rio" => MapaJugable::Malecon(Box::new(MapaUnido::generar(seed))),
            _ => MapaJugable::Escenario(Box::new(Escenario::generar(
                IdEscenario::desde(map_id)?,
                seed,
            ))),
        })
    }

    /// `updateSouthClock(t)`: mueve las piezas de las atracciones del Malecón (el puente levadizo y la Luna del Río) al
    /// segundo `t` del reloj compartido. Los demás mapas no tienen piezas que se muevan.
    pub fn mover_reloj(&mut self, t: f64) {
        if let MapaJugable::Malecon(m) = self {
            m.mover_reloj(t);
        }
    }

    /// `Object.assign(map.southContext.bascule, { phase, since, from })`: el mando del puente levadizo que copia el
    /// cliente (`maleconLoader.js`). `fase` es un texto de `BASCULE_PHASE` (con otro, `Err`); `since` y `from` van
    /// tal cual (`basculeControlState` ya trata los que no son finitos). Fuera del Malecón no hace nada.
    pub fn levadizo(&mut self, fase: &str, since: f64, from: f64) -> Result<(), String> {
        let fase = Fase::desde_texto(fase)
            .ok_or_else(|| format!("fase del levadizo desconocida: {fase:?}"))?;
        if let MapaJugable::Malecon(m) = self {
            m.poner_mando_levadizo(MandoLevadizo { fase, since, from });
        }
        Ok(())
    }

    /// `br.broken[k] = broken` de `setBridgeSectionBroken(map, bi, k, broken)` (`shared/map/bridges.js`): el tramo
    /// caído que mira `evaluateBridgeHeight`. Sus colisionadores no: esos van con `ajustar_colisionadores`. Solo el
    /// Valle tiene puentes; un puente o un tramo que no existe es `Err` y no cambia nada.
    pub fn puente_roto(&mut self, bi: usize, k: usize, roto: bool) -> Result<(), String> {
        let tramo = match self {
            MapaJugable::Valle(m) => m
                .estructuras
                .bridges
                .get_mut(bi)
                .and_then(|br| br.broken.get_mut(k)),
            _ => None,
        };
        let tramo =
            tramo.ok_or_else(|| format!("puente_roto: no hay tramo {k} del puente {bi}"))?;
        *tramo = roto;
        Ok(())
    }

    /// `map.findSafeLootPlacement(x, y, z)`: `(x, y, z, onFlatStructure)`.
    pub fn botin_seguro(&mut self, x: f64, y: f64, z: f64) -> (f64, f64, f64, bool) {
        match self {
            MapaJugable::Valle(m) => ConsultasMapa::botin_seguro(m.as_mut(), x, y, z),
            MapaJugable::Escenario(m) => ConsultasMapa::botin_seguro(m.as_mut(), x, y, z),
            MapaJugable::Malecon(m) => {
                let (x, y, z) = m.botin_seguro(x, y, z);
                (x, y, z, true)
            }
        }
    }

    /// `map.getTopSolidY(x, z)`
    pub fn cima_solida(&mut self, x: f64, z: f64) -> f64 {
        match self {
            MapaJugable::Valle(m) => ConsultasMapa::cima_solida(m.as_mut(), x, z),
            MapaJugable::Escenario(m) => ConsultasMapa::cima_solida(m.as_mut(), x, z),
            MapaJugable::Malecon(m) => m.cima_solida(x, z),
        }
    }

    /// `map.landmarks`, `[x, z]`: los lugares a los que van los bots. En los escenarios se empieza en tierra y no hay
    /// vehículos: nadie los usa.
    pub fn lugares(&self) -> Vec<[f64; 2]> {
        match self {
            MapaJugable::Valle(m) if m.ctx.plano => pisos().iter().map(|p| [p.x, p.z]).collect(),
            MapaJugable::Valle(_) => LANDMARKS.iter().map(|l| [l.x, l.z]).collect(),
            MapaJugable::Escenario(_) => Vec::new(),
            MapaJugable::Malecon(m) => m.lugares(),
        }
    }

    /// `map.getSlopeAt(x, z)`: el Malecón siempre responde 0.
    pub fn pendiente(&self, x: f64, z: f64) -> f64 {
        match self {
            MapaJugable::Valle(m) => m.pendiente_terreno(x, z),
            MapaJugable::Escenario(m) => m.pendiente_terreno(x, z),
            MapaJugable::Malecon(_) => 0.0,
        }
    }

    /// `map.isConcealedInBush(x, z)`: en el Malecón nadie se esconde en un arbusto.
    pub fn oculto_en_arbusto(&self, x: f64, z: f64) -> bool {
        match self {
            MapaJugable::Valle(m) => m.oculto_en_arbusto(x, z),
            MapaJugable::Escenario(m) => m.oculto_en_arbusto(x, z),
            MapaJugable::Malecon(_) => false,
        }
    }

    /// `map.exclusion`: dónde ya hay algo puesto.
    pub fn exclusion(&mut self) -> &mut RejillaExclusion {
        match self {
            MapaJugable::Valle(m) => &mut m.ctx.exclusion,
            MapaJugable::Escenario(m) => &mut m.exclusion,
            MapaJugable::Malecon(m) => &mut m.exclusion,
        }
    }

    /// `map.lootSpawns`
    pub fn puntos_de_botin(&self) -> Vec<Botin> {
        match self {
            MapaJugable::Valle(m) => m.ctx.botin.clone(),
            MapaJugable::Escenario(m) => m.botin.clone(),
            MapaJugable::Malecon(m) => {
                let puntos = m.puntos_de_botin().map(|[x, y, z]| Botin {
                    x,
                    y,
                    z,
                    preferred_type: None,
                    on_flat_structure: false,
                });
                puntos.collect()
            }
        }
    }

    fn interno(&mut self) -> &mut dyn MapaFisico {
        match self {
            MapaJugable::Valle(m) => m.as_mut(),
            MapaJugable::Escenario(m) => m.as_mut(),
            MapaJugable::Malecon(m) => m.as_mut(),
        }
    }

    fn interno_ref(&self) -> &dyn MapaFisico {
        match self {
            MapaJugable::Valle(m) => m.as_ref(),
            MapaJugable::Escenario(m) => m.as_ref(),
            MapaJugable::Malecon(m) => m.as_ref(),
        }
    }
}

impl MapaFisico for MapaJugable {
    fn map_id(&self) -> &str {
        self.interno_ref().map_id()
    }
    fn multinivel(&self) -> bool {
        self.interno_ref().multinivel()
    }
    fn hay_cruces(&self) -> bool {
        self.interno_ref().hay_cruces()
    }
    fn colisionadores(&self) -> &IndiceColisiones {
        self.interno_ref().colisionadores()
    }
    fn nivel_agua(&self) -> Option<f64> {
        self.interno_ref().nivel_agua()
    }
    fn medio_ancho(&self) -> Option<f64> {
        self.interno_ref().medio_ancho()
    }
    fn colisiones(&mut self) -> &mut IndiceColisiones {
        self.interno().colisiones()
    }
    fn suelo(&mut self, x: f64, z: f64, ref_y: Option<f64>) -> f64 {
        self.interno().suelo(x, z, ref_y)
    }
    fn terreno(&mut self, x: f64, z: f64) -> f64 {
        self.interno().terreno(x, z)
    }
    fn piso_bajo(&mut self, x: f64, y: f64, z: f64) -> f64 {
        self.interno().piso_bajo(x, y, z)
    }
    fn en_agua(&mut self, x: f64, y: f64, z: f64) -> bool {
        self.interno().en_agua(x, y, z)
    }
    fn corriente(&mut self, x: f64, z: f64) -> Option<(f64, f64)> {
        self.interno().corriente(x, z)
    }
    fn colisionador_ventana(&self, id: &str) -> Option<usize> {
        self.interno_ref().colisionador_ventana(id)
    }
    fn colisionadores_ventana(&self) -> Vec<usize> {
        self.interno_ref().colisionadores_ventana()
    }
    fn velocidad_rio(&self) -> Option<f64> {
        self.interno_ref().velocidad_rio()
    }
    fn limitar_posicion(&self, x: f64, z: f64, margen: f64) -> Option<(f64, f64)> {
        self.interno_ref().limitar_posicion(x, z, margen)
    }
    fn giro_corredor_rueda(&self) -> Option<f64> {
        self.interno_ref().giro_corredor_rueda()
    }
    fn limites_juego(&self) -> Option<[f64; 4]> {
        self.interno_ref().limites_juego()
    }
}
