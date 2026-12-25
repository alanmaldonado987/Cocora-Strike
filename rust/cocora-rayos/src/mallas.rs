//! Las mallas reales de las edificaciones (`eraMeshes` de `shared/physics/rapierWorld.js`), horneadas por
//! `tools/rust/hornearMallas.mjs` en `datos/edificaciones.bin` (allí está el formato).

use cocora_map::ayudantes::{tramo_de_x, BRIDGE_SECTIONS};
use cocora_map::estructuras::epoca::EraEstructura;
use cocora_math::js;
use cocora_rules::rayos::Malla;
use rapier3d::prelude::*;
use std::collections::HashMap;
use std::sync::OnceLock;

const BIN: &[u8] = include_bytes!("../datos/edificaciones.bin");

/// Una malla normalizada, en el espacio del modelo.
struct Modelo {
    puntos: Vec<Vector>,
    triangulos: Vec<[u32; 3]>,
}

/// Lee el binario de corrido.
struct Lector(&'static [u8]);

impl Lector {
    fn tomar(&mut self, n: usize) -> &'static [u8] {
        let (a, resto) = self.0.split_at(n);
        self.0 = resto;
        a
    }

    fn u32(&mut self) -> u32 {
        u32::from_le_bytes(self.tomar(4).try_into().expect("cuatro bytes"))
    }

    fn trios<T>(&mut self, n: usize, leer: impl Fn([u8; 4]) -> T) -> Vec<[T; 3]> {
        let bytes = self.tomar(n * 12).as_chunks::<4>().0;
        let trio = |t: &[[u8; 4]; 3]| t.map(&leer);
        bytes.as_chunks::<3>().0.iter().map(trio).collect()
    }
}

fn modelos() -> &'static HashMap<&'static str, Modelo> {
    static MODELOS: OnceLock<HashMap<&'static str, Modelo>> = OnceLock::new();
    MODELOS.get_or_init(|| {
        let mut l = Lector(BIN);
        assert_eq!(l.tomar(8), b"CCMALLA1", "edificaciones.bin no es una malla");
        (0..l.u32())
            .map(|_| {
                let largo = l.u32() as usize;
                let clave = std::str::from_utf8(l.tomar(largo)).expect("clave en UTF-8");
                let (vertices, caras) = (l.u32() as usize, l.u32() as usize);
                let puntos = l.trios(vertices, f32::from_le_bytes);
                let puntos = puntos
                    .into_iter()
                    .map(|[x, y, z]| Vector::new(x, y, z))
                    .collect();
                let triangulos = l.trios(caras, u32::from_le_bytes);
                (clave, Modelo { puntos, triangulos })
            })
            .collect()
    })
}

/// Las mallas de la edificación `i`: una, o una por tramo si es un puente (sin los tramos vacíos).
pub(crate) fn de_edificacion(i: usize, e: &EraEstructura) -> Vec<(Malla, ColliderBuilder)> {
    let modelo = modelos()
        .get(e.key.as_str())
        .unwrap_or_else(|| panic!("sin malla de {}: corre tools/rust/hornearMallas.mjs", e.key));
    let medio = e.rot_y * 0.5;
    let giro = Rotation::from_xyzw(0.0, js::sin(medio) as f32, 0.0, js::cos(medio) as f32);
    let sitio = Pose::from_parts(Vector::new(e.x as f32, e.y as f32, e.z as f32), giro);
    let armar = |triangulos: Vec<[u32; 3]>| {
        ColliderBuilder::trimesh_with_flags(
            modelo.puntos.clone(),
            triangulos,
            TriMeshFlags::empty(),
        )
        .expect("una malla sin triángulos")
        .position(sitio)
    };
    let Some(puente) = e.bridge else {
        let malla = Malla {
            era: i,
            tramo: None,
        };
        return vec![(malla, armar(modelo.triangulos.clone()))];
    };
    let mut tramos: [Vec<[u32; 3]>; BRIDGE_SECTIONS] = Default::default();
    for t in &modelo.triangulos {
        let [a, b, c] = t.map(|v| f64::from(modelo.puntos[v as usize].x));
        let k = tramo_de_x(0.0, e.w, (a + b + c) / 3.0).expect("un triángulo sin centro");
        tramos[k].push(*t);
    }
    let con_algo = tramos
        .into_iter()
        .enumerate()
        .filter(|(_, t)| !t.is_empty());
    con_algo
        .map(|(k, t)| {
            let tramo = Some((puente, k));
            (Malla { era: i, tramo }, armar(t))
        })
        .collect()
}
