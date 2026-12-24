//! Lectura de las escenas que exporta `tools/rust/escenaRecast.mjs` (formato descrito allí, versión 1).

use cocora_bots::recast::{Agente, Configuracion};
use flate2::read::GzDecoder;
use std::io::Read;

/// Una ruta pedida con `computeNavPath` y lo que dio el WASM.
#[derive(Debug, Clone)]
pub struct Ruta {
    pub desde: [f32; 3],
    pub hasta: [f32; 3],
    pub esquinas: Option<Vec<[f32; 3]>>,
}

/// Lo que el servidor le pide a la multitud antes de avanzarla (`OP` en el exportador).
#[derive(Debug, Clone, Copy)]
pub enum Orden {
    Agregar { pos: [f32; 3], velocidad: f32 },
    Objetivo([f32; 3]),
    Teletransportar([f32; 3]),
    Velocidad(f32),
    Quitar,
}

#[derive(Debug, Clone)]
pub struct Paso {
    /// Puesto (bot) y su orden
    pub ordenes: Vec<(usize, Orden)>,
    /// Un agente por puesto, después de avanzar
    pub esperado: Vec<Agente>,
}

#[derive(Debug, Clone)]
pub struct Escena {
    pub configuracion: Configuracion,
    pub vertices: Vec<f32>,
    pub indices: Vec<u32>,
    /// `exportNavMesh` en el WASM
    pub malla: Vec<u8>,
    pub rutas: Vec<Ruta>,
    pub puestos: usize,
    pub dt: f32,
    pub pasos: Vec<Paso>,
}

struct Lector<'a>(&'a [u8]);

impl<'a> Lector<'a> {
    fn bytes(&mut self, n: usize) -> Result<&'a [u8], String> {
        let (a, resto) = self
            .0
            .split_at_checked(n)
            .ok_or_else(|| "la escena está cortada".to_string())?;
        self.0 = resto;
        Ok(a)
    }
    fn fijos<const N: usize>(&mut self) -> Result<[u8; N], String> {
        Ok(self.bytes(N)?.try_into().expect("N bytes"))
    }
    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.fijos::<1>()?[0])
    }
    fn u32(&mut self) -> Result<u32, String> {
        self.fijos().map(u32::from_le_bytes)
    }
    fn cuantos(&mut self) -> Result<usize, String> {
        self.u32().map(|n| n as usize)
    }
    fn f32(&mut self) -> Result<f32, String> {
        self.fijos().map(f32::from_le_bytes)
    }
    fn f64(&mut self) -> Result<f64, String> {
        self.fijos().map(f64::from_le_bytes)
    }
    fn vec3(&mut self) -> Result<[f32; 3], String> {
        Ok([self.f32()?, self.f32()?, self.f32()?])
    }
}

fn leer_configuracion(l: &mut Lector) -> Result<Configuracion, String> {
    Ok(Configuracion {
        cs: l.f64()?,
        ch: l.f64()?,
        tile_size: l.f64()?,
        walkable_slope_angle: l.f64()?,
        walkable_height: l.f64()?,
        walkable_climb: l.f64()?,
        walkable_radius: l.f64()?,
        max_edge_len: l.f64()?,
        max_simplification_error: l.f64()?,
        min_region_area: l.f64()?,
        merge_region_area: l.f64()?,
        max_verts_per_poly: l.f64()?,
        detail_sample_dist: l.f64()?,
        detail_sample_max_error: l.f64()?,
        tris_per_chunk: l.f64()?,
    })
}

fn leer_ruta(l: &mut Lector) -> Result<Ruta, String> {
    let desde = l.vec3()?;
    let hasta = l.vec3()?;
    let n = i32::from_le_bytes(l.fijos()?);
    let esquinas = usize::try_from(n)
        .ok()
        .map(|n| (0..n).map(|_| l.vec3()).collect())
        .transpose()?;
    Ok(Ruta {
        desde,
        hasta,
        esquinas,
    })
}

fn leer_orden(l: &mut Lector) -> Result<(usize, Orden), String> {
    let clase = l.u8()?;
    let puesto = usize::from(l.u8()?);
    let pos = l.vec3()?;
    let velocidad = l.f32()?;
    let orden = match clase {
        0 => Orden::Agregar { pos, velocidad },
        1 => Orden::Objetivo(pos),
        2 => Orden::Teletransportar(pos),
        3 => Orden::Velocidad(pos[0]),
        4 => Orden::Quitar,
        otra => return Err(format!("orden desconocida: {otra}")),
    };
    Ok((puesto, orden))
}

fn leer_agente(l: &mut Lector) -> Result<Agente, String> {
    let [activo, estado, objetivo] = l.fijos()?;
    Ok(Agente::nuevo(
        activo,
        estado,
        objetivo,
        l.vec3()?,
        l.vec3()?,
    ))
}

/// Descomprime y lee una escena.
pub fn leer_escena(gz: &[u8]) -> Result<Escena, String> {
    let mut datos = Vec::new();
    GzDecoder::new(gz)
        .read_to_end(&mut datos)
        .map_err(|e| format!("gzip: {e}"))?;
    let l = &mut Lector(&datos);
    if l.bytes(4)? != b"CRNV" || l.u32()? != 1 {
        return Err("no es una escena de Recast versión 1".into());
    }
    let configuracion = leer_configuracion(l)?;
    let n = l.cuantos()?;
    let vertices = (0..n).map(|_| l.f32()).collect::<Result<_, _>>()?;
    let n = l.cuantos()?;
    let indices = (0..n).map(|_| l.u32()).collect::<Result<_, _>>()?;
    let n = l.cuantos()?;
    let malla = l.bytes(n)?.to_vec();
    let n = l.cuantos()?;
    let rutas = (0..n).map(|_| leer_ruta(l)).collect::<Result<_, _>>()?;
    let puestos = l.cuantos()?;
    let dt = l.f32()?;
    let n = l.cuantos()?;
    let mut pasos = Vec::with_capacity(n);
    for _ in 0..n {
        let ordenes = l.cuantos()?;
        pasos.push(Paso {
            ordenes: (0..ordenes)
                .map(|_| leer_orden(l))
                .collect::<Result<_, _>>()?,
            esperado: (0..puestos)
                .map(|_| leer_agente(l))
                .collect::<Result<_, _>>()?,
        });
    }
    if !l.0.is_empty() {
        return Err(format!("sobran {} bytes", l.0.len()));
    }
    Ok(Escena {
        configuracion,
        vertices,
        indices,
        malla,
        rutas,
        puestos,
        dt,
        pasos,
    })
}
