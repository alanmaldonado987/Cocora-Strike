//! Paridad de Rapier nativo frente al WASM de `@dimforge/rapier3d-deterministic-compat` 0.21.0 que usa el juego
//! (fase 1a de la migración a Rust, `docs/MIGRACION_RUST.md`).
//!
//! Reconstruye los colliders de una escena exportada por `tools/rust/escenaRapier.mjs`, en el mismo orden, y lanza los
//! mismos rayos que se lanzaron en el WASM.

mod escena;

pub use escena::{leer_escena, ColliderExportado, Escena, Forma, Impacto, Rayo};

use rapier3d::parry::utils::Array2;
use rapier3d::prelude::*;
use std::collections::HashMap;

/// Resultado de comparar una escena.
#[derive(Debug, Default, Clone)]
pub struct Informe {
    pub rayos: usize,
    /// Rayos que chocaron con algo en el WASM (castRay)
    pub con_impacto: usize,
    /// castRay y castRayAndGetNormal idénticos, bit a bit
    pub identicos: usize,
    /// El de Rust chocó con otro collider (sin contar empates)
    pub otro_collider: usize,
    /// Uno chocó y el otro no
    pub impacto_distinto: usize,
    /// Mismo collider, distancia distinta
    pub otra_distancia: usize,
    /// Mayor diferencia de distancia, en ULP de f32
    pub max_ulp_distancia: u64,
    /// Mismo impacto, normal distinta
    pub otra_normal: usize,
    /// Distinto collider a la misma distancia exacta
    pub empates: usize,
}

impl Informe {
    pub fn sin_diferencias(&self) -> bool {
        self.identicos == self.rayos
    }
}

fn v3(a: [f32; 3]) -> Vector {
    Vector::new(a[0], a[1], a[2])
}

/// Collider de Rapier con la forma y la posición exportadas.
fn construir(c: &ColliderExportado) -> Collider {
    let builder = match &c.forma {
        Forma::Heightfield {
            filas,
            columnas,
            escala,
            banderas,
            alturas,
        } => {
            let matriz = Array2::new(*filas as usize + 1, *columnas as usize + 1, alturas.clone());
            ColliderBuilder::heightfield_with_flags(
                matriz,
                v3(*escala),
                HeightFieldFlags::from_bits_truncate(*banderas as u8),
            )
        }
        Forma::Trimesh {
            banderas,
            vertices,
            indices,
        } => {
            let vs = vertices
                .as_chunks::<3>()
                .0
                .iter()
                .map(|&[x, y, z]| Vector::new(x, y, z))
                .collect();
            let is = indices.as_chunks::<3>().0.to_vec();
            let flags = TriMeshFlags::from_bits_truncate(*banderas as u16);
            ColliderBuilder::trimesh_with_flags(vs, is, flags).expect("trimesh inválida")
        }
        Forma::Cuboid { semiejes } => {
            ColliderBuilder::cuboid(semiejes[0], semiejes[1], semiejes[2])
        }
        Forma::Cilindro {
            media_altura,
            radio,
        } => ColliderBuilder::cylinder(*media_altura, *radio),
    };
    let [x, y, z, w] = c.rotacion;
    let rot = Rotation::from_xyzw(x, y, z, w);
    builder
        .position(Pose::from_parts(v3(c.traslacion), rot))
        .build()
}

/// Bits de f32 como entero ordenado, para medir la distancia en ULP.
fn orden(x: f32) -> i64 {
    let b = x.to_bits() as i32;
    i64::from(if b < 0 { i32::MIN - b } else { b })
}

/// Reconstruye la escena en Rapier nativo, lanza sus rayos y compara con lo que dio el WASM.
pub fn comparar(escena: &Escena) -> Informe {
    let mut world = PhysicsWorld::new();
    let mut indice: HashMap<ColliderHandle, i32> = HashMap::new();
    for (i, c) in escena.colliders.iter().enumerate() {
        let h = world.insert_collider(construir(c), None);
        indice.insert(h, i as i32);
    }
    // Como buildPhysicsSteps: sin cuerpos, un paso arma la estructura de las consultas
    world.step();

    let mut inf = Informe {
        rayos: escena.rayos.len(),
        ..Informe::default()
    };
    let qp = world.query_pipeline();
    for r in &escena.rayos {
        let ray = Ray::new(v3(r.origen), v3(r.direccion));
        let a = qp.cast_ray(&ray, r.max, true).map(|(h, t)| Impacto {
            collider: indice[&h],
            distancia: t,
        });
        let b = qp
            .cast_ray_and_get_normal(&ray, r.max, true)
            .map(|(h, hit)| {
                (
                    Impacto {
                        collider: indice[&h],
                        distancia: hit.time_of_impact,
                    },
                    [hit.normal.x, hit.normal.y, hit.normal.z],
                )
            });
        if r.cast_ray.is_some() {
            inf.con_impacto += 1;
        }
        let bits_imp = |x: &Option<Impacto>| x.map(|i| (i.collider, i.distancia.to_bits()));
        let bits_nor = |x: &Option<(Impacto, [f32; 3])>| {
            x.map(|(i, n)| (i.collider, i.distancia.to_bits(), n.map(f32::to_bits)))
        };
        if bits_imp(&a) == bits_imp(&r.cast_ray) && bits_nor(&b) == bits_nor(&r.cast_ray_normal) {
            inf.identicos += 1;
            continue;
        }
        match (a, r.cast_ray) {
            (Some(x), Some(y)) if x.collider != y.collider => {
                if x.distancia.to_bits() == y.distancia.to_bits() {
                    inf.empates += 1;
                } else {
                    inf.otro_collider += 1;
                }
            }
            (Some(x), Some(y)) if x.distancia.to_bits() != y.distancia.to_bits() => {
                inf.otra_distancia += 1;
                let ulp = (orden(x.distancia) - orden(y.distancia)).unsigned_abs();
                inf.max_ulp_distancia = inf.max_ulp_distancia.max(ulp);
            }
            (Some(_), None) | (None, Some(_)) => inf.impacto_distinto += 1,
            _ => {
                // castRay coincide: la diferencia está en castRayAndGetNormal
                if let (Some((x, _)), Some((y, _))) = (b, r.cast_ray_normal) {
                    if x.collider == y.collider && x.distancia.to_bits() == y.distancia.to_bits() {
                        inf.otra_normal += 1;
                        continue;
                    }
                }
                inf.impacto_distinto += 1;
            }
        }
    }
    inf
}
