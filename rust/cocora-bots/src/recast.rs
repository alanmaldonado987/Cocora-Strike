//! Envoltura segura del puente de C++ (`puente/puente.cpp`): malla, rutas y multitud.

use std::ffi::{c_int, c_uchar};
use std::ptr::NonNull;
use std::sync::Arc;

/// Esquinas que caben en una ruta (`maxStraightPathPoints`).
const MAX_ESQUINAS: usize = 256;

/// `buildNavConfig` de `server/nav/navGeometry.js`, con los números de JavaScript.
#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct Configuracion {
    pub cs: f64,
    pub ch: f64,
    pub tile_size: f64,
    pub walkable_slope_angle: f64,
    pub walkable_height: f64,
    pub walkable_climb: f64,
    pub walkable_radius: f64,
    pub max_edge_len: f64,
    pub max_simplification_error: f64,
    pub min_region_area: f64,
    pub merge_region_area: f64,
    pub max_verts_per_poly: f64,
    pub detail_sample_dist: f64,
    pub detail_sample_max_error: f64,
    pub tris_per_chunk: f64,
}

/// Lo que se compara de un agente en cada paso.
#[repr(C)]
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Agente {
    pub activo: u8,
    pub estado: u8,
    pub objetivo: u8,
    relleno: u8,
    pub pos: [f32; 3],
    pub vel: [f32; 3],
}

impl Agente {
    pub fn nuevo(activo: u8, estado: u8, objetivo: u8, pos: [f32; 3], vel: [f32; 3]) -> Self {
        Self {
            activo,
            estado,
            objetivo,
            relleno: 0,
            pos,
            vel,
        }
    }

    /// Iguales bit a bit (`==` da por iguales 0 y −0, y por distintos dos NaN).
    pub fn mismos_bits(&self, otro: &Self) -> bool {
        (self.activo, self.estado, self.objetivo) == (otro.activo, otro.estado, otro.objetivo)
            && self.pos.map(f32::to_bits) == otro.pos.map(f32::to_bits)
            && self.vel.map(f32::to_bits) == otro.vel.map(f32::to_bits)
    }
}

#[repr(C)]
struct NavMeshC {
    _privado: [u8; 0],
}
#[repr(C)]
struct ConsultaC {
    _privado: [u8; 0],
}
#[repr(C)]
struct MultitudC {
    _privado: [u8; 0],
}

extern "C" {
    fn cr_malla_construir(
        c: *const Configuracion,
        verts: *const f32,
        tris: *const c_int,
        indices: c_int,
    ) -> *mut NavMeshC;
    fn cr_malla_exportar(nav: *const NavMeshC, salida: *mut c_uchar) -> usize;
    fn cr_malla_importar(bytes: *const c_uchar, tam: usize) -> *mut NavMeshC;
    fn cr_malla_soltar(nav: *mut NavMeshC);
    fn cr_consulta_crear(nav: *const NavMeshC) -> *mut ConsultaC;
    fn cr_consulta_soltar(c: *mut ConsultaC);
    fn cr_consulta_ruta(
        c: *mut ConsultaC,
        desde: *const f32,
        hasta: *const f32,
        esquinas: *mut f32,
    ) -> c_int;
    fn cr_multitud_crear(nav: *mut NavMeshC, agentes: c_int, radio: f32) -> *mut MultitudC;
    fn cr_multitud_soltar(m: *mut MultitudC);
    fn cr_multitud_agregar(m: *mut MultitudC, pos: *const f32, velocidad: f32) -> c_int;
    fn cr_multitud_quitar(m: *mut MultitudC, i: c_int);
    fn cr_multitud_objetivo(m: *mut MultitudC, i: c_int, pos: *const f32) -> bool;
    fn cr_multitud_velocidad(m: *mut MultitudC, i: c_int, velocidad: f32);
    fn cr_multitud_teletransportar(m: *mut MultitudC, i: c_int, destino: *const f32);
    fn cr_multitud_avanzar(m: *mut MultitudC, dt: f32);
    fn cr_multitud_leer(m: *const MultitudC, i: c_int, salida: *mut Agente);
}

// Las matemáticas de musl que Recast pide por `puente/deterministas.h`
#[no_mangle]
extern "C" fn cocora_sinf(x: f32) -> f32 {
    libm::sinf(x)
}
#[no_mangle]
extern "C" fn cocora_cosf(x: f32) -> f32 {
    libm::cosf(x)
}
#[no_mangle]
extern "C" fn cocora_atan2f(y: f32, x: f32) -> f32 {
    libm::atan2f(y, x)
}

/// Malla de navegación (`NavMesh`).
pub struct Malla(NonNull<NavMeshC>);

// SAFETY: después de armada nadie la cambia (consultas y multitudes solo la leen) y no usa datos por hilo
unsafe impl Send for Malla {}
unsafe impl Sync for Malla {}

impl Malla {
    /// `generateTiledNavMesh`. None si Recast no pudo.
    pub fn construir(c: &Configuracion, vertices: &[f32], indices: &[u32]) -> Option<Self> {
        let puntos = u32::try_from(vertices.len() / 3).ok()?;
        assert!(indices.iter().all(|&i| i < puntos), "índice sin vértice");
        let n = c_int::try_from(indices.len()).ok()?;
        // SAFETY: los índices caen dentro de `vertices` (se acaba de ver) y u32 e int miden lo mismo
        let p = unsafe {
            cr_malla_construir(c, vertices.as_ptr(), indices.as_ptr().cast::<c_int>(), n)
        };
        NonNull::new(p).map(Self)
    }

    /// `importNavMesh`. None si los bytes están cortados o no son una malla. Confía en el contenido de cada baldosa.
    pub fn importar(bytes: &[u8]) -> Option<Self> {
        // SAFETY: el puente no lee más allá de `bytes.len()`
        NonNull::new(unsafe { cr_malla_importar(bytes.as_ptr(), bytes.len()) }).map(Self)
    }

    /// `exportNavMesh`
    pub fn exportar(&self) -> Vec<u8> {
        // SAFETY: la primera llamada solo mide y la segunda escribe justo lo medido
        unsafe {
            let mut salida = vec![0; cr_malla_exportar(self.0.as_ptr(), std::ptr::null_mut())];
            cr_malla_exportar(self.0.as_ptr(), salida.as_mut_ptr());
            salida
        }
    }
}

impl Drop for Malla {
    fn drop(&mut self) {
        // SAFETY: es el único dueño; cada consulta y cada multitud guarda su `Arc`, así que ya no existen
        unsafe { cr_malla_soltar(self.0.as_ptr()) }
    }
}

/// Consultas de rutas sobre una malla (`NavMeshQuery`).
pub struct Consulta {
    crudo: NonNull<ConsultaC>,
    _malla: Arc<Malla>,
}

// SAFETY: es la única dueña de lo suyo y la malla se puede compartir
unsafe impl Send for Consulta {}

impl Consulta {
    pub fn nueva(malla: Arc<Malla>) -> Option<Self> {
        // SAFETY: la consulta guarda la malla, que se suelta después de ella
        let crudo = NonNull::new(unsafe { cr_consulta_crear(malla.0.as_ptr()) })?;
        Some(Self {
            crudo,
            _malla: malla,
        })
    }

    /// `computeNavPath` de `server/nav/navService.js`: las esquinas, o None si no hay ruta.
    pub fn ruta(&mut self, desde: [f32; 3], hasta: [f32; 3]) -> Option<Vec<[f32; 3]>> {
        let mut esquinas = [0.0; MAX_ESQUINAS * 3];
        // SAFETY: el puente escribe MAX_ESQUINAS × 3 como máximo
        let n = unsafe {
            cr_consulta_ruta(
                self.crudo.as_ptr(),
                desde.as_ptr(),
                hasta.as_ptr(),
                esquinas.as_mut_ptr(),
            )
        };
        let n = usize::try_from(n).ok()?;
        Some(esquinas.as_chunks::<3>().0[..n].to_vec())
    }
}

impl Drop for Consulta {
    fn drop(&mut self) {
        // SAFETY: es el único dueño
        unsafe { cr_consulta_soltar(self.crudo.as_ptr()) }
    }
}

/// Agente dentro de una multitud.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IdAgente(c_int);

/// Multitud de Detour (`Crowd`) con los parámetros de `server/nav/botCrowd.js`.
pub struct Multitud {
    crudo: NonNull<MultitudC>,
    maximo: c_int,
    _malla: Arc<Malla>,
}

// SAFETY: es la única dueña de lo suyo y la malla se puede compartir
unsafe impl Send for Multitud {}

impl Multitud {
    pub fn nueva(malla: Arc<Malla>, maximo: u16, radio: f32) -> Option<Self> {
        let maximo = c_int::from(maximo);
        // SAFETY: la multitud guarda la malla, que se suelta después de ella; Detour solo la lee
        let crudo = NonNull::new(unsafe { cr_multitud_crear(malla.0.as_ptr(), maximo, radio) })?;
        Some(Self {
            crudo,
            maximo,
            _malla: malla,
        })
    }

    /// Los métodos solo reciben `IdAgente` de esta multitud; aun así, el puente indexa sin mirar.
    fn indice(&self, id: IdAgente) -> c_int {
        assert!((0..self.maximo).contains(&id.0), "agente de otra multitud");
        id.0
    }

    /// `crowd.addAgent`. None si no caben más.
    pub fn agregar(&mut self, pos: [f32; 3], velocidad: f32) -> Option<IdAgente> {
        // SAFETY: `pos` tiene tres números
        let i = unsafe { cr_multitud_agregar(self.crudo.as_ptr(), pos.as_ptr(), velocidad) };
        (i >= 0).then_some(IdAgente(i))
    }

    pub fn quitar(&mut self, id: IdAgente) {
        let i = self.indice(id);
        // SAFETY: índice dentro de la multitud
        unsafe { cr_multitud_quitar(self.crudo.as_ptr(), i) }
    }

    /// `agent.requestMoveTarget`: false si el punto no cae en la malla.
    pub fn objetivo(&mut self, id: IdAgente, pos: [f32; 3]) -> bool {
        let i = self.indice(id);
        // SAFETY: índice dentro de la multitud
        unsafe { cr_multitud_objetivo(self.crudo.as_ptr(), i, pos.as_ptr()) }
    }

    /// `agent.updateParameters({ maxSpeed })`
    pub fn velocidad(&mut self, id: IdAgente, velocidad: f32) {
        let i = self.indice(id);
        // SAFETY: índice dentro de la multitud
        unsafe { cr_multitud_velocidad(self.crudo.as_ptr(), i, velocidad) }
    }

    /// `agent.teleport`
    pub fn teletransportar(&mut self, id: IdAgente, destino: [f32; 3]) {
        let i = self.indice(id);
        // SAFETY: índice dentro de la multitud
        unsafe { cr_multitud_teletransportar(self.crudo.as_ptr(), i, destino.as_ptr()) }
    }

    /// `crowd.update(dt)`
    pub fn avanzar(&mut self, dt: f32) {
        // SAFETY: la multitud está iniciada
        unsafe { cr_multitud_avanzar(self.crudo.as_ptr(), dt) }
    }

    pub fn agente(&self, id: IdAgente) -> Agente {
        let i = self.indice(id);
        let mut salida = Agente::default();
        // SAFETY: índice dentro de la multitud y salida con la forma de `CrAgente`
        unsafe { cr_multitud_leer(self.crudo.as_ptr(), i, &mut salida) }
        salida
    }
}

impl Drop for Multitud {
    fn drop(&mut self) {
        // SAFETY: es el único dueño
        unsafe { cr_multitud_soltar(self.crudo.as_ptr()) }
    }
}
