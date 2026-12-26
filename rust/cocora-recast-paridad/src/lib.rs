//! ¿Da Recast nativo lo mismo que el WASM de Recast que usaba el servidor de Node? Repite una escena guardada y la compara
//! bit a bit: la malla exportada, las rutas y, paso a paso, la multitud de bots. No lo usa el juego: avisa si otro
//! compilador u otra versión de Recast cambian el resultado.

mod escena;

pub use cocora_bots::recast::{Agente, Configuracion, Consulta, IdAgente, Malla, Multitud};
pub use escena::{leer_escena, Escena, Orden, Paso, Ruta};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// `CROWD_MAX_AGENTS` y `maxAgentRadius` de `server/nav/botCrowd.js`.
const MAX_AGENTES: u16 = 48;
const RADIO_MAXIMO: f32 = 0.6;

#[derive(Debug, Default)]
pub struct Informe {
    /// Primer byte distinto de la malla exportada (None: iguales)
    pub malla_distinta: Option<usize>,
    pub rutas_distintas: usize,
    /// Primer paso y puesto distintos de la multitud
    pub paso_distinto: Option<(usize, usize)>,
    pub tiempo_malla: Duration,
    /// Lo que tardó cada paso de la multitud, de menor a mayor
    pub tiempos: Vec<Duration>,
}

impl Informe {
    pub fn sin_diferencias(&self) -> bool {
        self.malla_distinta.is_none() && self.rutas_distintas == 0 && self.paso_distinto.is_none()
    }

    /// Tiempo por paso en el cuantil `q` (0 a 1).
    pub fn cuantil(&self, q: f64) -> Duration {
        let i = (q * self.tiempos.len().saturating_sub(1) as f64) as usize;
        self.tiempos.get(i).copied().unwrap_or_default()
    }
}

/// Primer sitio donde dos bloques de bytes difieren (o donde se acaba el más corto).
fn primera_diferencia(a: &[u8], b: &[u8]) -> Option<usize> {
    (a != b).then(|| {
        a.iter()
            .zip(b)
            .position(|(x, y)| x != y)
            .unwrap_or(a.len().min(b.len()))
    })
}

fn bits(ruta: &Option<Vec<[f32; 3]>>) -> Option<Vec<[u32; 3]>> {
    ruta.as_ref()
        .map(|r| r.iter().map(|p| p.map(f32::to_bits)).collect())
}

fn aplicar(multitud: &mut Multitud, agente: &mut Option<IdAgente>, orden: Orden) {
    match (orden, *agente) {
        (Orden::Agregar { pos, velocidad }, _) => *agente = multitud.agregar(pos, velocidad),
        (Orden::Objetivo(pos), Some(id)) => {
            multitud.objetivo(id, pos);
        }
        (Orden::Teletransportar(pos), Some(id)) => multitud.teletransportar(id, pos),
        (Orden::Velocidad(v), Some(id)) => multitud.velocidad(id, v),
        (Orden::Quitar, Some(id)) => {
            multitud.quitar(id);
            *agente = None;
        }
        (_, None) => panic!("orden para un puesto sin agente"),
    }
}

fn comparar_multitud(escena: &Escena, malla: Arc<Malla>, inf: &mut Informe) {
    let mut multitud = Multitud::nueva(malla, MAX_AGENTES, RADIO_MAXIMO).expect("multitud");
    let mut agentes: Vec<Option<IdAgente>> = vec![None; escena.puestos];
    for (n, paso) in escena.pasos.iter().enumerate() {
        let t0 = Instant::now();
        for &(puesto, orden) in &paso.ordenes {
            aplicar(&mut multitud, &mut agentes[puesto], orden);
        }
        multitud.avanzar(escena.dt);
        inf.tiempos.push(t0.elapsed());
        let distinto = agentes.iter().zip(&paso.esperado).position(|(id, e)| {
            let a = id.map(|id| multitud.agente(id)).unwrap_or_default();
            !a.mismos_bits(e)
        });
        if let (Some(puesto), None) = (distinto, inf.paso_distinto) {
            inf.paso_distinto = Some((n, puesto));
        }
    }
    inf.tiempos.sort_unstable();
}

/// Construye la malla y repite rutas y multitud (sobre la malla del WASM, para que un fallo no arrastre a los demás).
pub fn comparar(escena: &Escena) -> Informe {
    let mut inf = Informe::default();
    let t0 = Instant::now();
    let propia = Malla::construir(&escena.configuracion, &escena.vertices, &escena.indices);
    inf.tiempo_malla = t0.elapsed();
    let propia = propia.map(|m| m.exportar()).unwrap_or_default();
    inf.malla_distinta = primera_diferencia(&propia, &escena.malla);

    let malla = Arc::new(Malla::importar(&escena.malla).expect("la malla de la escena"));
    let mut consulta = Consulta::nueva(malla.clone()).expect("consulta");
    inf.rutas_distintas = escena
        .rutas
        .iter()
        .filter(|r| bits(&consulta.ruta(r.desde, r.hasta)) != bits(&r.esquinas))
        .count();
    comparar_multitud(escena, malla, &mut inf);
    inf
}
