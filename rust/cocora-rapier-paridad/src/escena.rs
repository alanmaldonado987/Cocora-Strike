//! Lectura de las escenas que exporta `tools/rust/escenaRapier.mjs` (formato descrito allí, versión 2).

use flate2::read::GzDecoder;
use std::io::Read;

/// Forma de un collider, con los mismos datos que tenía en el WASM.
#[derive(Debug, Clone)]
pub enum Forma {
    Heightfield {
        filas: u32,
        columnas: u32,
        escala: [f32; 3],
        banderas: u32,
        /// (filas + 1) × (columnas + 1), por columnas
        alturas: Vec<f32>,
    },
    Trimesh {
        banderas: u32,
        vertices: Vec<f32>,
        indices: Vec<u32>,
    },
    Cuboid {
        semiejes: [f32; 3],
    },
    Cilindro {
        media_altura: f32,
        radio: f32,
    },
}

/// Un collider en orden de creación: su índice es el que usan los rayos.
#[derive(Debug, Clone)]
pub struct ColliderExportado {
    pub forma: Forma,
    pub traslacion: [f32; 3],
    /// Cuaternión (x, y, z, w)
    pub rotacion: [f32; 4],
}

/// Un impacto: índice del collider y distancia.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Impacto {
    pub collider: i32,
    pub distancia: f32,
}

/// Un rayo con lo que dio en el WASM.
#[derive(Debug, Clone)]
pub struct Rayo {
    pub origen: [f32; 3],
    pub direccion: [f32; 3],
    pub max: f32,
    /// `castRay` (None: sin impacto)
    pub cast_ray: Option<Impacto>,
    /// `castRayAndGetNormal`
    pub cast_ray_normal: Option<(Impacto, [f32; 3])>,
}

#[derive(Debug, Clone)]
pub struct Escena {
    pub colliders: Vec<ColliderExportado>,
    pub rayos: Vec<Rayo>,
}

struct Lector {
    datos: Vec<u8>,
    en: usize,
}

impl Lector {
    fn bytes<const N: usize>(&mut self) -> Result<[u8; N], String> {
        let fin = self.en + N;
        let trozo = self
            .datos
            .get(self.en..fin)
            .ok_or_else(|| format!("escena cortada en el byte {}", self.en))?;
        self.en = fin;
        Ok(trozo.try_into().unwrap())
    }
    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.bytes::<1>()?[0])
    }
    fn u32(&mut self) -> Result<u32, String> {
        Ok(u32::from_le_bytes(self.bytes()?))
    }
    fn i32(&mut self) -> Result<i32, String> {
        Ok(i32::from_le_bytes(self.bytes()?))
    }
    fn f32(&mut self) -> Result<f32, String> {
        Ok(f32::from_le_bytes(self.bytes()?))
    }
    fn f32x<const N: usize>(&mut self) -> Result<[f32; N], String> {
        let mut out = [0.0; N];
        for v in &mut out {
            *v = self.f32()?;
        }
        Ok(out)
    }
    fn f32s(&mut self) -> Result<Vec<f32>, String> {
        let n = self.u32()? as usize;
        (0..n).map(|_| self.f32()).collect()
    }
    fn u32s(&mut self) -> Result<Vec<u32>, String> {
        let n = self.u32()? as usize;
        (0..n).map(|_| self.u32()).collect()
    }
}

/// Lee una escena comprimida con gzip.
pub fn leer_escena(gz: &[u8]) -> Result<Escena, String> {
    let mut datos = Vec::new();
    GzDecoder::new(gz)
        .read_to_end(&mut datos)
        .map_err(|e| format!("gzip: {e}"))?;
    if datos.get(0..4) != Some(b"CRPS") {
        return Err("no es una escena de escenaRapier.mjs".into());
    }
    let mut l = Lector { datos, en: 4 };
    let version = l.u32()?;
    if version != 2 {
        return Err(format!("versión de escena {version}; se espera 2"));
    }
    let n = l.u32()? as usize;
    let mut colliders = Vec::with_capacity(n);
    for _ in 0..n {
        let tipo = l.u8()?;
        let traslacion = l.f32x::<3>()?;
        let rotacion = l.f32x::<4>()?;
        let forma = match tipo {
            0 => Forma::Heightfield {
                filas: l.u32()?,
                columnas: l.u32()?,
                escala: l.f32x::<3>()?,
                banderas: l.u32()?,
                alturas: l.f32s()?,
            },
            1 => Forma::Trimesh {
                banderas: l.u32()?,
                vertices: l.f32s()?,
                indices: l.u32s()?,
            },
            2 => Forma::Cuboid {
                semiejes: l.f32x::<3>()?,
            },
            3 => Forma::Cilindro {
                media_altura: l.f32()?,
                radio: l.f32()?,
            },
            otro => return Err(format!("tipo de collider desconocido: {otro}")),
        };
        colliders.push(ColliderExportado {
            forma,
            traslacion,
            rotacion,
        });
    }
    let n = l.u32()? as usize;
    let mut rayos = Vec::with_capacity(n);
    for _ in 0..n {
        let origen = l.f32x::<3>()?;
        let direccion = l.f32x::<3>()?;
        let max = l.f32()?;
        let c1 = l.i32()?;
        let d1 = l.f32()?;
        let c2 = l.i32()?;
        let d2 = l.f32()?;
        let normal = l.f32x::<3>()?;
        rayos.push(Rayo {
            origen,
            direccion,
            max,
            cast_ray: (c1 >= 0).then_some(Impacto {
                collider: c1,
                distancia: d1,
            }),
            cast_ray_normal: (c2 >= 0).then_some((
                Impacto {
                    collider: c2,
                    distancia: d2,
                },
                normal,
            )),
        });
    }
    Ok(Escena { colliders, rayos })
}
