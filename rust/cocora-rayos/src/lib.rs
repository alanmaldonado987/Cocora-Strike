//! El mundo de colisión de un mapa en Rapier (`shared/physics/rapierWorld.js`), solo para consultas: terreno, mallas de
//! las edificaciones (`mallas.rs`), cajas y cilindros, creados en el mismo orden que en JavaScript para que un empate lo
//! gane el mismo colisionador.

mod mallas;

use cocora_map::escenarios::Escenario;
use cocora_map::espacial::{Colisionador, Forma, IndiceColisiones, Meta};
use cocora_map::estructuras::epoca::EraEstructura;
use cocora_map::huella::Valor;
use cocora_map::malecon::unido::mapa::MapaUnido;
use cocora_map::mapa::Mapa;
use cocora_map::valle_datos::WORLD_HALF;
use cocora_rules::rayos::{Golpe, GolpeNormal, Malla, MapaConRayos, Rayos, V3};
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use rapier3d::parry::utils::Array2;
use rapier3d::prelude::*;

/// `user_data` del terreno: no es ningún colisionador del mapa.
const TERRENO: u128 = u128::MAX;
/// `user_data` de la primera malla de edificación: la `n` es `MALLAS + n`. Por debajo, los colisionadores del mapa.
const MALLAS: u128 = 1 << 64;

/// El mundo de Rapier de un mapa.
pub struct MundoRayos {
    medio_ancho: f64,
    mundo: PhysicsWorld,
    /// Por índice de `allColliders`: su colisionador en Rapier, si tiene.
    asas: Vec<Option<ColliderHandle>>,
    /// Las mallas de las edificaciones y si cuentan (`enabled`): un tramo de puente caído, no.
    mallas: Vec<(Malla, bool)>,
}

fn v3(x: f64, y: f64, z: f64) -> Vector {
    Vector::new(x as f32, y as f32, z as f32)
}

/// `meta.moving`: piezas que se mueven con el reloj del mapa; aquí quedarían quietas.
fn se_mueve(idx: &IndiceColisiones, c: &Colisionador) -> bool {
    let Some(Meta::Objeto(v)) = c.meta.map(|m| idx.meta(m)) else {
        return false;
    };
    !matches!(
        v.campo("moving"),
        None | Some(Valor::Nulo | Valor::Bool(false))
    )
}

/// El colisionador de Rapier de uno del mapa; `None` si no tiene volumen.
fn construir(c: &Colisionador) -> Option<ColliderBuilder> {
    match c.forma {
        Forma::Caja {
            min_x,
            max_x,
            min_y,
            max_y,
            min_z,
            max_z,
        } => {
            let hx = (max_x - min_x) * 0.5;
            let hy = (max_y - min_y) * 0.5;
            let hz = (max_z - min_z) * 0.5;
            (hx > 0.0 && hy > 0.0 && hz > 0.0).then(|| {
                ColliderBuilder::cuboid(hx as f32, hy as f32, hz as f32).translation(v3(
                    min_x + hx,
                    min_y + hy,
                    min_z + hz,
                ))
            })
        }
        Forma::Cilindro {
            x,
            z,
            r,
            min_y,
            max_y,
        } => {
            let hh = (max_y - min_y) * 0.5;
            (hh > 0.0 && r > 0.0).then(|| {
                ColliderBuilder::cylinder(hh as f32, r as f32).translation(v3(x, min_y + hh, z))
            })
        }
    }
}

impl MundoRayos {
    /// `attachPhysicsWorld(map)`: `alturas` es `map.heightGrid` (por filas en Z) y `medio_ancho`, `map.worldHalf`.
    pub fn armar(alturas: &[f32], medio_ancho: Option<f64>, idx: &IndiceColisiones) -> MundoRayos {
        MundoRayos::armar_con_mallas(alturas, medio_ancho, idx, &[])
    }

    /// `armar` con las edificaciones del mapa (`map.eraStructures`): entra su malla y no sus cajas de movimiento.
    pub fn armar_con_mallas(
        alturas: &[f32],
        medio_ancho: Option<f64>,
        idx: &IndiceColisiones,
        eras: &[EraEstructura],
    ) -> MundoRayos {
        MundoRayos::armar_todo(alturas, medio_ancho, idx, eras, None)
    }

    /// `armar_con_mallas` y, si el mapa lo trae, su suelo en malla (`map.collisionMesh`), que cuenta como terreno.
    fn armar_todo(
        alturas: &[f32],
        medio_ancho: Option<f64>,
        idx: &IndiceColisiones,
        eras: &[EraEstructura],
        suelo: Option<(&[f32], &[u32])>,
    ) -> MundoRayos {
        let mut mundo = PhysicsWorld::new();
        let v = alturas.len().isqrt();
        assert_eq!(v * v, alturas.len(), "la rejilla de alturas no es cuadrada");
        // `buildTerrainHeightfield`: la matriz por columnas que espera Rapier
        let mut por_columnas = vec![0f32; v * v];
        for i in 0..v {
            for j in 0..v {
                por_columnas[i * v + j] = alturas[j * v + i];
            }
        }
        let medio_ancho = medio_ancho.unwrap_or(WORLD_HALF);
        let lado = medio_ancho * 2.0;
        let terreno =
            ColliderBuilder::heightfield(Array2::new(v, v, por_columnas), v3(lado, 1.0, lado));
        mundo.insert_collider(terreno.user_data(TERRENO).build(), None);
        if let Some((puntos, indices)) = suelo {
            let puntos = puntos
                .as_chunks::<3>()
                .0
                .iter()
                .map(|p| Vector::new(p[0], p[1], p[2]));
            let triangulos = indices
                .as_chunks::<3>()
                .0
                .iter()
                .map(|t| [t[0], t[1], t[2]]);
            let malla = ColliderBuilder::trimesh_with_flags(
                puntos.collect(),
                triangulos.collect(),
                TriMeshFlags::empty(),
            )
            .expect("una malla sin triángulos");
            mundo.insert_collider(malla.user_data(TERRENO).build(), None);
        }

        let mut mallas = Vec::new();
        for (i, e) in eras.iter().enumerate() {
            for (malla, forma) in mallas::de_edificacion(i, e) {
                let forma = forma.user_data(MALLAS + mallas.len() as u128).build();
                mundo.insert_collider(forma, None);
                mallas.push((malla, true));
            }
        }

        // `meta.era` de una edificación con malla: sus cajas son del movimiento
        let ya_en_malla = |c: &Colisionador| {
            c.tag == "era_structure"
                && matches!(c.meta.map(|m| idx.meta(m)), Some(Meta::Era { era, .. }) if (*era as usize) < eras.len())
        };
        let asas = idx
            .todos()
            .iter()
            .enumerate()
            .map(|(i, c)| {
                if ya_en_malla(c) || se_mueve(idx, c) {
                    return None;
                }
                let forma = construir(c)?.user_data(i as u128).build();
                Some(mundo.insert_collider(forma, None))
            })
            .collect();
        // Sin cuerpos: un paso arma la estructura de las consultas
        mundo.step();
        MundoRayos {
            medio_ancho,
            mundo,
            asas,
            mallas,
        }
    }

    /// El mundo del Valle.
    pub fn del_valle(m: &Mapa) -> MundoRayos {
        let eras = &m.estructuras.era_structures;
        MundoRayos::armar_con_mallas(&m.ctx.terreno.heights, None, &m.ctx.colisiones, eras)
    }

    /// `map.bridgeRapier.get(bi)[k].enabled = !broken`: la malla de un tramo de puente.
    pub fn apagar_tramo(&mut self, puente: usize, tramo: usize, roto: bool) {
        for (malla, cuenta) in &mut self.mallas {
            if malla.tramo == Some((puente, tramo)) {
                *cuenta = !roto;
            }
        }
    }

    /// El mundo de un escenario pequeño.
    pub fn de_escenario(e: &Escenario) -> MundoRayos {
        // `map.physicsHeightGrid ?? map.heightGrid`, más `map.collisionMesh` (el Castillo)
        let alturas = e.malla.as_ref().map_or(&e.alturas, |m| &m.alturas);
        let suelo = e
            .malla
            .as_ref()
            .map(|m| (&m.posiciones[..], &m.indices[..]));
        MundoRayos::armar_todo(alturas, None, &e.colisiones, &[], suelo)
    }

    /// El mundo del Gran Malecón. Las piezas que se mueven con su reloj quedan por fuera (`se_mueve`).
    pub fn del_malecon(m: &MapaUnido) -> MundoRayos {
        MundoRayos::armar(m.alturas(), MapaFisico::medio_ancho(m), m.colisiones())
    }

    /// `physics.moveBox(col)`: la caja `id` cambió de altura. Después de moverlas todas, `refrescar`.
    pub fn mover_caja(&mut self, idx: &IndiceColisiones, id: usize) {
        let Forma::Caja {
            min_x,
            max_x,
            min_y,
            max_y,
            min_z,
            max_z,
        } = idx.colisionador(id).forma
        else {
            return;
        };
        if let Some(c) = self.asas[id].and_then(|h| self.mundo.colliders.get_mut(h)) {
            c.set_translation(v3(
                (min_x + max_x) / 2.0,
                (min_y + max_y) / 2.0,
                (min_z + max_z) / 2.0,
            ));
        }
    }

    /// Un colisionador que se registró en el mapa después de armar el mundo (el muro de una barrera del Modo Zombie).
    /// Después de agregarlos todos, `refrescar`.
    pub fn agregar(&mut self, idx: &IndiceColisiones, id: usize) {
        if self.asas.len() <= id {
            self.asas.resize(id + 1, None);
        }
        if self.asas[id].is_some() {
            return;
        }
        if let Some(forma) = construir(idx.colisionador(id)) {
            let forma = forma.user_data(id as u128).build();
            self.asas[id] = Some(self.mundo.insert_collider(forma, None));
        }
    }

    /// `physics.refresh()`: pone al día la estructura de las consultas.
    pub fn refrescar(&mut self) {
        self.mundo.step();
    }

    /// El mundo con el estado de los colisionadores: las puertas abiertas y los vidrios rotos (`enabled`) se miran en
    /// cada rayo, como en JavaScript.
    pub fn con<'a>(&'a self, idx: &'a IndiceColisiones) -> VistaRayos<'a> {
        VistaRayos {
            mundo: self,
            idx,
            sin_limites: false,
        }
    }
}

/// Un `MundoRayos` listo para lanzar rayos.
#[derive(Clone, Copy)]
pub struct VistaRayos<'a> {
    mundo: &'a MundoRayos,
    idx: &'a IndiceColisiones,
    /// Los rayos atraviesan el techo y las paredes invisibles de los escenarios pequeños.
    sin_limites: bool,
}

impl VistaRayos<'_> {
    /// `raycastVoxels(..., skipScenarioBounds)` (`shared/drones.js`): las armas del Halcón vienen de arriba y no chocan
    /// con lo que lleva la etiqueta `bounds`, que solo debe frenar lo que se lanza desde dentro.
    pub fn sin_limites(self) -> Self {
        VistaRayos {
            sin_limites: true,
            ..self
        }
    }

    /// `enabledFilter`
    fn cuenta(&self, c: &Collider) -> bool {
        match c.user_data {
            TERRENO => true,
            n if n >= MALLAS => self.mundo.mallas[(n - MALLAS) as usize].1,
            n => {
                let c = self.idx.colisionador(n as usize);
                c.enabled && !(self.sin_limites && c.tag == "bounds")
            }
        }
    }
}

impl Rayos for VistaRayos<'_> {
    fn medio_ancho(&self) -> f64 {
        self.mundo.medio_ancho
    }

    fn rayo(&self, o: V3, d: V3, max: f64) -> Option<Golpe> {
        let ray = Ray::new(v3(o[0], o[1], o[2]), v3(d[0], d[1], d[2]));
        let filtro = |_: ColliderHandle, c: &Collider| self.cuenta(c);
        let mundo = &self.mundo.mundo;
        let (asa, t) = mundo
            .query_pipeline_with_filter(QueryFilter::new().predicate(&filtro))
            .cast_ray(&ray, max as f32, true)?;
        let dato = mundo.colliders[asa].user_data;
        Some(Golpe {
            t: f64::from(t),
            colisionador: (dato < MALLAS).then_some(dato as usize),
            malla: (dato != TERRENO && dato >= MALLAS)
                .then(|| self.mundo.mallas[(dato - MALLAS) as usize].0),
        })
    }

    fn rayo_con_normal(&self, o: V3, d: V3, max: f64) -> Option<GolpeNormal> {
        let ray = Ray::new(v3(o[0], o[1], o[2]), v3(d[0], d[1], d[2]));
        let filtro = |_: ColliderHandle, c: &Collider| self.cuenta(c);
        let (_, golpe) = self
            .mundo
            .mundo
            .query_pipeline_with_filter(QueryFilter::new().predicate(&filtro))
            .cast_ray_and_get_normal(&ray, max as f32, true)?;
        let n = golpe.normal;
        Some(GolpeNormal {
            t: f64::from(golpe.time_of_impact),
            normal: [f64::from(n.x), f64::from(n.y), f64::from(n.z)],
        })
    }
}

/// Un mapa con su mundo de Rapier: lo que lleva una sala.
pub struct Campo<M> {
    pub mapa: M,
    pub mundo: MundoRayos,
}

impl Campo<Escenario> {
    pub fn de_escenario(mapa: Escenario) -> Campo<Escenario> {
        let mundo = MundoRayos::de_escenario(&mapa);
        Campo { mapa, mundo }
    }
}

impl Campo<MapaJugable> {
    /// El mapa con su mundo.
    pub fn de_mapa(mapa: MapaJugable) -> Campo<MapaJugable> {
        let mundo = match &mapa {
            MapaJugable::Valle(m) => MundoRayos::del_valle(m),
            MapaJugable::Escenario(m) => MundoRayos::de_escenario(m),
            MapaJugable::Malecon(m) => MundoRayos::del_malecon(m),
        };
        Campo { mapa, mundo }
    }
}

impl<M: MapaFisico> Campo<M> {
    /// El mundo con las puertas y los vidrios como están: listo para lanzar rayos.
    pub fn vista(&self) -> VistaRayos<'_> {
        self.mundo.con(self.mapa.colisionadores())
    }
}

impl<M: MapaFisico> MapaConRayos for Campo<M> {
    fn mapa(&mut self) -> &mut dyn MapaFisico {
        &mut self.mapa
    }
    fn rayo(&mut self, o: V3, d: V3, max: f64) -> Option<Golpe> {
        self.mundo.con(self.mapa.colisiones()).rayo(o, d, max)
    }
    fn rayo_con_normal(&mut self, o: V3, d: V3, max: f64) -> Option<GolpeNormal> {
        let vista = self.mundo.con(self.mapa.colisiones());
        vista.rayo_con_normal(o, d, max)
    }
}
