//! El mapa unido del Gran Malecón (`generateUnifiedMaleconMap` de `shared/map/maleconUnified.js`): los tres sectores
//! colocados en un solo corredor, más lo que solo tiene el mapa unido.
//!
//! En JS el índice de cada sector y el del mapa unido guardan los mismos objetos: el sector los mueve al mundo sin
//! cambiarlos de celda y el mapa unido los adopta. Aquí el índice del sector sigue siendo el original (sus consultas,
//! como `getSafePromenadeRespawn`, lo recorren con sus celdas viejas) y el índice unido guarda una copia; cada cambio
//! posterior (el reloj, los apagados, `treeId`) se hace en los dos.

use crate::espacial::{Forma, IndiceColisiones, Meta, RejillaExclusion};
use crate::huella::Valor;
use crate::malecon::datos::datos_malecon;
use crate::malecon::moviles::reiniciar_envolvente;
use crate::malecon::sector::Sector;
use crate::malecon::sur::levadizo::MandoLevadizo;
use crate::malecon::unido::borde::BordeUrbano;
use crate::malecon::unido::colocar::{correr, Colocacion, Marco};
use crate::malecon::unido::datos::{constantes_unido, Tramo};
use crate::malecon::unido::listas::{armar_listas, Listas};
use crate::malecon::unido::monte::{monte_sur, ArbolMonte};
use crate::malecon::unido::piezas::agregar_piezas;
use crate::malecon::unido::tramos::urbanizacion;
use crate::malecon::IdSector;
use std::collections::HashMap;
use std::f64::consts::FRAC_1_SQRT_2 as S;

/// Un sector puesto en su tramo.
pub(crate) struct TramoColocado {
    pub(crate) tramo: &'static Tramo,
    pub(crate) marco: Marco,
    pub(crate) sector: Sector,
    /// `(−shift·√½, shift·√½)`: cuánto se corre la urbanización del lado ciudad (`urbanD`).
    pub(crate) urbano: (f64, f64),
    /// Id de cada colisionador del sector en el índice unido (`None`: quedó fuera de la ventana).
    unido: Vec<Option<usize>>,
    /// Id de cada `meta` del sector en el índice unido (los colisionadores que comparten uno lo siguen compartiendo).
    metas: HashMap<usize, usize>,
}

impl TramoColocado {
    /// `inWindow(seg, localCx, margin)`.
    pub(crate) fn en_ventana(&self, cx_local: f64, margen: f64) -> bool {
        en_ventana(self.tramo, cx_local, margen)
    }

    /// `isUrban(seg, x, z)`: ¿(x, z) del marco del sector está en la urbanización que se corre tierra adentro?
    pub(crate) fn es_urbano(&self, x: f64, z: f64) -> bool {
        es_urbano(self.tramo, x, z)
    }

    /// `moveUrban(seg, p)`: (x, z) corrido con la urbanización si está en ella.
    pub(crate) fn mover_urbano(&self, x: f64, z: f64) -> (f64, f64) {
        if self.es_urbano(x, z) {
            (x + self.urbano.0, z + self.urbano.1)
        } else {
            (x, z)
        }
    }
}

fn en_ventana(t: &Tramo, cx_local: f64, margen: f64) -> bool {
    cx_local >= t.window[0] - margen && cx_local <= t.window[1] + margen
}

fn es_urbano(t: &Tramo, x: f64, z: f64) -> bool {
    urbanizacion(&t.key).is_some_and(|u| (-x + z) * S > u.from_cz)
}

/// `generateUnifiedMaleconMap(seed)`.
pub struct MapaUnido {
    pub(crate) seed: f64,
    pub(crate) tramos: Vec<TramoColocado>,
    pub(crate) colisiones: IndiceColisiones,
    /// Franja de árboles y malla del lado ciudad de cada tramo (`edges`; `None` en el Sur).
    pub(crate) bordes: Vec<Option<BordeUrbano>>,
    /// Centro del skatepark en el corredor unido (`skCx`, `skCz`); NaN si no hay.
    pub(crate) skate: (f64, f64),
    /// Monte por dentro del límite en el Sur (`innerTrees`).
    pub(crate) monte: Vec<ArbolMonte>,
    /// Árboles, destructibles, atracciones, hitos, botín y vehículos (pasos 2 a 4).
    listas: Option<Listas>,
    /// `heightGrid` y `surfaceGrid`.
    pub(crate) alturas: Vec<f32>,
    pub(crate) superficies: Vec<u8>,
    /// `map.exclusion`: empieza vacía y la llena el botín de la partida.
    pub exclusion: RejillaExclusion,
}

/// El centro XZ de una forma (en JS, `(min + max) / 2` en las cajas).
fn centro(f: &Forma) -> (f64, f64) {
    match *f {
        Forma::Cilindro { x, z, .. } => (x, z),
        Forma::Caja {
            min_x,
            max_x,
            min_z,
            max_z,
            ..
        } => ((min_x + max_x) / 2.0, (min_z + max_z) / 2.0),
    }
}

/// ¿El colisionador lleva `meta.treeId` (un árbol destructible, que no se corre con la urbanización)?
fn es_arbol(idx: &IndiceColisiones, id: usize) -> bool {
    idx.colisionador(id)
        .meta
        .is_some_and(|m| matches!(idx.meta(m), Meta::Objeto(v) if v.campo("treeId").is_some()))
}

impl MapaUnido {
    pub fn generar(seed: f64) -> MapaUnido {
        let mut m = MapaUnido {
            seed,
            tramos: Vec::new(),
            colisiones: IndiceColisiones::nuevo(10.0, 2.0),
            bordes: Vec::new(),
            skate: (f64::NAN, f64::NAN),
            monte: Vec::new(),
            listas: None,
            alturas: Vec::new(),
            superficies: Vec::new(),
            exclusion: RejillaExclusion::nueva(8.0),
        };
        for tramo in &constantes_unido().tramos {
            m.colocar_sector(tramo);
            m.bordes.push(None);
        }
        agregar_piezas(&mut m);
        m.monte = monte_sur(&mut m);
        m.listas = Some(armar_listas(&mut m));
        m.rejillas();
        m
    }

    /// Paso 1 de JS para un tramo: los colisionadores del sector, corridos a su lugar (los de fuera de la ventana,
    /// apagados), y sus piezas móviles puestas en el reloj 0 con la misma regla.
    fn colocar_sector(&mut self, tramo: &'static Tramo) {
        let id_sector = IdSector::desde(&tramo.map_id).expect("tramo de un sector con puerto");
        let sh = urbanizacion(&tramo.key).map_or(0.0, |u| u.shift);
        let mut t = TramoColocado {
            tramo,
            marco: Marco::de(tramo),
            sector: Sector::generar(id_sector, self.seed),
            urbano: (-sh * S, sh * S),
            unido: Vec::new(),
            metas: HashMap::new(),
        };
        let n = t.sector.colisiones().todos().len();
        t.unido = vec![None; n];
        for id in 0..n {
            let (idx, mov) = t.sector.partes_mut();
            let movil = reiniciar_envolvente(idx, id);
            let (x, z) = centro(&idx.colisionador(id).forma);
            if !en_ventana(tramo, (x + z) * S, 0.5) {
                idx.colisionador_mut(id).enabled = false;
                if movil {
                    mov.marcar(idx, id, None);
                }
                continue;
            }
            let urbano = es_urbano(tramo, x, z) && !es_arbol(idx, id);
            if movil {
                mov.marcar(idx, id, Some(urbano));
            }
            let forma = &mut idx.colisionador_mut(id).forma;
            if urbano {
                correr(forma, t.urbano.0, t.urbano.1);
            }
            t.marco.colocar(forma);
            let mut copia = idx.colisionador(id).clone();
            copia.meta = copia.meta.map(|mm| {
                *t.metas
                    .entry(mm)
                    .or_insert_with(|| self.colisiones.nuevo_meta(idx.meta(mm).clone()))
            });
            t.unido[id] = Some(self.colisiones.adoptar(copia));
        }
        let (_, mov) = t.sector.partes_mut();
        mov.poner_colocacion(Colocacion {
            marco: t.marco,
            urbano: t.urbano,
        });
        t.sector.mover_reloj(0.0);
        self.tramos.push(t);
        self.sincronizar(self.tramos.len() - 1);
    }

    /// Copia al índice unido lo que el reloj cambió en el sector `i`: forma, `enabled` y `walkableTop` de las piezas
    /// móviles y de las `basculeColliders`.
    fn sincronizar(&mut self, i: usize) {
        let t = &mut self.tramos[i];
        let mut ids = t.sector.partes_mut().1.ids();
        ids.extend_from_slice(t.sector.ids_levadizo());
        let idx = t.sector.colisiones();
        for id in ids {
            if let Some(u) = t.unido[id] {
                let c = idx.colisionador(id);
                let copia = self.colisiones.colisionador_mut(u);
                copia.forma = c.forma;
                copia.enabled = c.enabled;
                copia.walkable_top = c.walkable_top;
            }
        }
    }

    /// Apaga el colisionador `id` del sector `i` y su copia.
    pub(crate) fn apagar(&mut self, i: usize, id: usize) {
        let t = &mut self.tramos[i];
        t.sector.partes_mut().0.colisionador_mut(id).enabled = false;
        if let Some(u) = t.unido[id] {
            self.colisiones.colisionador_mut(u).enabled = false;
        }
    }

    /// `col.meta[clave] = v` en el colisionador `id` del sector `i` (y en su copia, si la tiene).
    pub(crate) fn poner_meta(&mut self, i: usize, id: usize, clave: &str, v: Valor) {
        let t = &mut self.tramos[i];
        let (idx, _) = t.sector.partes_mut();
        let Some(m) = idx.colisionador(id).meta else {
            return;
        };
        if let Meta::Objeto(o) = idx.meta_mut(m) {
            o.poner(clave, v.clone());
        }
        if let Some(&mu) = t.metas.get(&m) {
            if let Meta::Objeto(o) = self.colisiones.meta_mut(mu) {
                o.poner(clave, v);
            }
        }
    }

    /// `map.heightGrid`.
    pub fn alturas(&self) -> &[f32] {
        &self.alturas
    }

    /// `map.lootSpawns`. Ninguno pide un tipo ni está sobre una estructura (`preferredType`, `onFlatStructure`).
    pub fn puntos_de_botin(&self) -> impl Iterator<Item = [f64; 3]> + '_ {
        let n = |v: &Valor, k| v.campo(k).and_then(Valor::num).expect("un punto de botín");
        { self.listas().botin.iter() }.map(move |v| [n(v, "x"), n(v, "y"), n(v, "z")])
    }

    /// `map.vehicleSpawns`: tipo, x, z y rumbo.
    pub fn puestos_de_vehiculos(&self) -> impl Iterator<Item = (&str, [f64; 3])> + '_ {
        let n = |v: &Valor, k| {
            v.campo(k)
                .and_then(Valor::num)
                .expect("un puesto de vehículo")
        };
        self.listas().vehiculos.iter().map(move |v| {
            let Some(Valor::Texto(tipo)) = v.campo("type") else {
                panic!("un puesto de vehículo sin tipo");
            };
            (tipo.as_str(), [n(v, "x"), n(v, "z"), n(v, "heading")])
        })
    }

    /// `updateSouthClock(sec)`: el reloj de atracciones en cada sector.
    pub fn mover_reloj(&mut self, t: f64) {
        for i in 0..self.tramos.len() {
            self.tramos[i].sector.mover_reloj(t);
            self.sincronizar(i);
        }
    }

    /// `Object.assign(map.southContext.bascule, { phase, since, from })`: el mando del puente levadizo de la Zona Sur
    /// (el mapa unido comparte el contexto del tramo Sur). Se ve en el suelo de una vez y en los colisionadores con el
    /// siguiente `mover_reloj`, como en JS.
    pub fn poner_mando_levadizo(&mut self, mando: MandoLevadizo) {
        if let Some(t) = self.tramos.iter_mut().find(|t| t.tramo.key == "south") {
            if let Some(sur) = t.sector.sur_mut() {
                sur.poner_mando(mando);
            }
        }
    }

    /// `map.attractions?.ferris?.corridorRotY`: el giro del corredor de la Luna del Río (`None` si no hay rueda o no
    /// es un número).
    pub fn giro_corredor_rueda(&self) -> Option<f64> {
        self.listas()
            .atracciones
            .campo("ferris")?
            .campo("corridorRotY")?
            .num()
    }

    pub(crate) fn listas(&self) -> &Listas {
        self.listas
            .as_ref()
            .expect("el mapa unido arma sus listas al generarse")
    }

    /// Paso 6: las rejillas de alturas y de superficies (minimapa, Rapier) sobre todo el mapa unido; donde la superficie
    /// es `undefined`, el `Uint8Array` guarda 0.
    fn rejillas(&mut self) {
        let g = datos_malecon().grid_size;
        let v = g as usize + 1;
        let step = (constantes_unido().world_half * 2.0) / g;
        self.alturas = Vec::with_capacity(v * v);
        self.superficies = Vec::with_capacity(v * v);
        for vz in 0..v {
            let wz = (vz as f64 - g / 2.0) * step;
            for vx in 0..v {
                let wx = (vx as f64 - g / 2.0) * step;
                self.alturas.push(self.terreno(wx, wz) as f32);
                self.superficies.push(self.superficie(wx, wz).unwrap_or(0));
            }
        }
    }

    /// `(SHA por sección, hash del mapa)`: las secciones van antes que las consultas, que mueven el reloj.
    pub fn huella(&mut self) -> (std::collections::BTreeMap<String, String>, String) {
        let secciones = self.secciones();
        let consultas = self.consultas();
        crate::consultas::hash_mapa(secciones, &consultas)
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use crate::malecon::sur::levadizo::{Fase, Orden};

    /// Por colisionador, `enabled`, `walkableTop` y su forma; si se puede pasar; por punto, los bits del suelo y si hay
    /// agua.
    type Foto = (Vec<(bool, bool, Forma)>, bool, Vec<(u64, bool)>);

    /// Lo que cambia el mando del levadizo: los colisionadores, si se puede pasar y el suelo y el agua sobre el tablero.
    fn foto(m: &mut MapaUnido, puntos: &[(f64, f64)]) -> Foto {
        let cols = m
            .colisiones
            .todos()
            .iter()
            .map(|c| (c.enabled, c.walkable_top, c.forma))
            .collect();
        let sur = m
            .tramos
            .iter_mut()
            .find(|t| t.tramo.key == "south")
            .and_then(|t| t.sector.sur_mut())
            .expect("Zona Sur");
        let pasable = sur.contexto().levadizo_pasable();
        let suelo = puntos
            .iter()
            .map(|&(x, z)| (m.suelo(x, z, None).to_bits(), m.en_agua(x, 0.0, z)))
            .collect();
        (cols, pasable, suelo)
    }

    fn sur(m: &mut MapaUnido) -> &mut crate::malecon::sur::suelo::SueloSur {
        m.tramos
            .iter_mut()
            .find(|t| t.tramo.key == "south")
            .and_then(|t| t.sector.sur_mut())
            .expect("Zona Sur")
    }

    /// El mando que copia el cliente (`Object.assign(southContext.bascule, …)`) mueve el puente igual que las órdenes
    /// de la caseta (`commandBascule`), también al volver a subirlo a medio bajar.
    #[test]
    fn mando_puesto_igual_que_ordenado() {
        let mut m = MapaUnido::generar(202699.0);
        let puntos: Vec<(f64, f64)> = m
            .colisiones
            .todos()
            .iter()
            .filter(|c| c.tag == "bascule_leaf")
            .step_by(97)
            .map(|c| match c.forma {
                Forma::Caja {
                    min_x,
                    max_x,
                    min_z,
                    max_z,
                    ..
                } => ((min_x + max_x) / 2.0, (min_z + max_z) / 2.0),
                Forma::Cilindro { x, z, .. } => (x, z),
            })
            .collect();
        assert!(puntos.len() >= 5, "hojas del levadizo");
        let guion: [(f64, Option<Orden>); 9] = [
            (100.0, Some(Orden::Subir)),
            (103.0, None),
            (110.0, None),
            (118.0, None),
            (125.0, Some(Orden::Bajar)),
            (127.0, Some(Orden::Subir)),
            (130.0, None),
            (170.0, None),
            (200.0, None),
        ];
        // Como el servidor: órdenes desde la caseta
        let mut mandos = Vec::new();
        let mut ordenado = Vec::new();
        for &(t, orden) in &guion {
            if let Some(o) = orden {
                assert!(sur(&mut m).ordenar_levadizo(t, o));
            }
            mandos.push(sur(&mut m).contexto().mando);
            m.mover_reloj(t);
            ordenado.push(foto(&mut m, &puntos));
        }
        sur(&mut m).reiniciar_mando();
        m.mover_reloj(0.0);
        let cerrado = foto(&mut m, &puntos);
        // Como el cliente: el mando copiado antes de cada reloj
        for (k, &(t, _)) in guion.iter().enumerate() {
            m.poner_mando_levadizo(mandos[k]);
            m.mover_reloj(t);
            assert!(foto(&mut m, &puntos) == ordenado[k], "t = {t}");
        }
        // El puente de verdad subió: no se pasa, las hojas se movieron y cambia el suelo
        let arriba = &ordenado[3];
        assert_eq!(mandos[3].fase, Fase::Aviso);
        assert!(cerrado.1 && !arriba.1, "levantado no se pasa");
        assert!(arriba.0 != cerrado.0, "las hojas se mueven");
        assert!(arriba.2 != cerrado.2, "el suelo del tablero cambia");
    }
}
