//! `SimCliente`: el paso de `stepPlayer` que el cliente da con el WASM (fase 1f-1 de docs/MIGRACION_RUST.md). Guarda un
//! `MapaJugable`, recibe los cambios que JS hace al mapa (colisionadores prendidos o apagados, el reloj de las
//! atracciones) y da un paso a partir de un `Registro` del puente (`puente.rs`), con el resultado en otro registro.

use crate::estado::Opciones;
use crate::jugador::paso_jugador;
use crate::mapa::{MapaFisico, MapaJugable};
use crate::puente::{
    campos_entrada, campos_estado, campos_eventos, campos_saltable, campos_vehiculo,
    escribir_estado, escribir_eventos, escribir_vehiculo, leer_entrada, leer_estado, leer_eventos,
    leer_saltable, leer_vehiculo, Registro, T_BOOL, T_NUM,
};
use crate::vehiculo::EstadoVehiculo;
use cocora_map::espacial::Forma;

/// El paso del jugador del cliente sobre un mapa de Rust.
pub struct SimCliente {
    mapa: MapaJugable,
    /// El resultado del último paso (`[estado | eventos | vehículo?]`); se reutiliza en cada paso.
    salida: Registro,
    /// Los vehículos del mundo del paso (`vaultVehicles`); se reutiliza en cada paso.
    saltables: Vec<EstadoVehiculo>,
    n_estado: usize,
    n_entrada: usize,
    n_eventos: usize,
    n_vehiculo: usize,
    n_saltable: usize,
}

impl SimCliente {
    /// `generateMap(seed, mapId)`; `None` si el mapa no es jugable.
    pub fn nuevo(map_id: &str, seed: f64) -> Option<SimCliente> {
        Some(SimCliente {
            mapa: MapaJugable::generar(map_id, seed)?,
            salida: Registro::default(),
            saltables: Vec::new(),
            n_estado: campos_estado().len(),
            n_entrada: campos_entrada().len(),
            n_eventos: campos_eventos().len(),
            n_vehiculo: campos_vehiculo().len(),
            n_saltable: campos_saltable().len(),
        })
    }

    /// `[enabled (1 o 0), minY, maxY]` de cada colisionador, en el orden de `allColliders`.
    pub fn colisionadores(&mut self) -> Vec<f64> {
        let todos = self.mapa.colisiones().todos();
        let mut m = Vec::with_capacity(3 * todos.len());
        for c in todos {
            m.push(if c.enabled { 1.0 } else { 0.0 });
            m.push(c.min_y());
            m.push(c.max_y());
        }
        m
    }

    /// Pone `enabled`, `minY` y `maxY` (3 valores por id, como los da `colisionadores`). No cambia al colisionador de
    /// celda: las celdas solo dependen de x y z. Un id que no existe se ignora; si `datos` no tiene 3 valores por id, es
    /// un error y no cambia nada.
    pub fn ajustar_colisionadores(&mut self, ids: &[u32], datos: &[f64]) -> Result<(), String> {
        if datos.len() != 3 * ids.len() {
            return Err(format!(
                "ajustar_colisionadores: {} ids piden {} valores y vinieron {}",
                ids.len(),
                3 * ids.len(),
                datos.len()
            ));
        }
        let idx = self.mapa.colisiones();
        let n = idx.todos().len();
        let (trios, _) = datos.as_chunks::<3>();
        for (&id, d) in ids.iter().zip(trios) {
            let id = id as usize;
            if id >= n {
                continue;
            }
            let c = idx.colisionador_mut(id);
            c.enabled = d[0] != 0.0;
            match &mut c.forma {
                Forma::Caja { min_y, max_y, .. } | Forma::Cilindro { min_y, max_y, .. } => {
                    *min_y = d[1];
                    *max_y = d[2];
                }
            }
        }
        Ok(())
    }

    /// `updateSouthClock(t)`: nada fuera del Malecón.
    pub fn reloj(&mut self, t: f64) {
        self.mapa.mover_reloj(t);
    }

    /// El mando del puente levadizo (`MapaJugable::levadizo`): JS lo manda antes de `reloj` cuando cambia.
    pub fn levadizo(&mut self, fase: &str, since: f64, from: f64) -> Result<(), String> {
        self.mapa.levadizo(fase, since, from)
    }

    /// El tramo `k` del puente `bi` caído o repuesto (`MapaJugable::puente_roto`): JS lo manda cuando cambia
    /// `map.bridges[bi].broken[k]`. Fuera de rango es `Err`.
    pub fn puente_roto(&mut self, bi: u32, k: u32, roto: bool) -> Result<(), String> {
        self.mapa.puente_roto(bi as usize, k as usize, roto)
    }

    /// Un paso de `stepPlayer`. `r` es `[estado | entrada | eventos | reloading, hayVehiculo | vehículo? | nSaltables |
    /// saltables…]`; el resultado queda en `salida()` como `[estado | eventos | vehículo?]`. Un `Err` nombra el campo
    /// que Rust no representa: JS da ese paso con `stepPlayer` y la salida no vale.
    pub fn paso(&mut self, r: &Registro, dt: f64) -> Result<(), String> {
        // Un paso que falla no deja legible la salida del anterior
        self.salida.limpiar();
        let mut pos = 0;
        let mut e = leer_estado(r, pos)?;
        pos += self.n_estado;
        let entrada = leer_entrada(r, pos)?;
        pos += self.n_entrada;
        let mut ev = leer_eventos(r, pos)?;
        pos += self.n_eventos;
        let reloading = bool_en(r, pos, "reloading")?;
        let hay_vehiculo = bool_en(r, pos + 1, "hayVehiculo")?;
        pos += 2;
        let mut vehiculo = if hay_vehiculo {
            let v = leer_vehiculo(r, pos)?;
            pos += self.n_vehiculo;
            Some(v)
        } else {
            None
        };
        let n = num_en(r, pos, "nSaltables")?;
        pos += 1;
        if !(n >= 0.0 && n.fract() == 0.0) {
            return Err(format!("nSaltables: {n} no es una cuenta"));
        }
        self.saltables.clear();
        for _ in 0..n as usize {
            self.saltables.push(leer_saltable(r, pos)?);
            pos += self.n_saltable;
        }

        paso_jugador(
            &mut e,
            &entrada,
            dt,
            &mut self.mapa,
            &mut Opciones {
                reloading,
                vehiculo: vehiculo.as_mut(),
                vehiculos_saltables: Some(&self.saltables),
            },
            &mut ev,
        );

        escribir_estado(&e, &mut self.salida);
        escribir_eventos(&ev, &mut self.salida);
        if let Some(v) = &vehiculo {
            escribir_vehiculo(v, &mut self.salida);
        }
        Ok(())
    }

    /// Cuántos campos tiene la salida (el largo de `tipos` y de `nums`; 0 si el último paso falló).
    pub fn salida_largo(&self) -> usize {
        self.salida.tipos.len()
    }

    /// El resultado del último `paso`: `[estado | eventos | vehículo?]`.
    pub fn salida(&self) -> &Registro {
        &self.salida
    }
}

/// El número del campo `i` del registro; `nombre` va en el error.
fn num_en(r: &Registro, i: usize, nombre: &str) -> Result<f64, String> {
    match (r.tipos.get(i), r.nums.get(i)) {
        (Some(&T_NUM), Some(&n)) => Ok(n),
        (Some(t), _) => Err(format!(
            "{nombre}: se esperaba un número y vino el tipo {t}"
        )),
        _ => Err(format!("{nombre}: registro corto")),
    }
}

/// El booleano del campo `i` del registro.
fn bool_en(r: &Registro, i: usize, nombre: &str) -> Result<bool, String> {
    match (r.tipos.get(i), r.nums.get(i)) {
        (Some(&T_BOOL), Some(&n)) => Ok(n != 0.0),
        (Some(t), _) => Err(format!(
            "{nombre}: se esperaba un booleano y vino el tipo {t}"
        )),
        _ => Err(format!("{nombre}: registro corto")),
    }
}
