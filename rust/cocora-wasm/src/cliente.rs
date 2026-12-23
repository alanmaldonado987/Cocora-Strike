//! `SimCliente` para JavaScript (fase 1f-1 de docs/MIGRACION_RUST.md): solo traduce tipos y errores; el paso y el mapa
//! son de `cocora_sim::cliente`. JS manda el registro de entrada como tres arreglos (`tipos`, `nums` y `textos`, estos
//! unidos con `\u{1}`) y lee el de salida con `salida_tipos`, `salida_nums` y `salida_textos`.

use cocora_sim::cliente::SimCliente as Nucleo;
use cocora_sim::puente::{
    campos_entrada, campos_estado, campos_eventos, campos_saltable, campos_vehiculo, Registro,
};
use wasm_bindgen::prelude::*;

/// Separa los textos de un registro.
const SEPARADOR: char = '\u{1}';

/// El paso del jugador del cliente sobre un mapa de Rust.
#[wasm_bindgen(js_name = SimCliente)]
pub struct SimCliente {
    nucleo: Nucleo,
    /// El registro de entrada; se reutiliza en cada paso.
    entrada: Registro,
}

#[wasm_bindgen(js_class = SimCliente)]
impl SimCliente {
    /// `generateMap(seed, mapId)`; lanza si el mapa no es jugable.
    #[wasm_bindgen(constructor)]
    pub fn new(map_id: &str, seed: f64) -> Result<SimCliente, JsError> {
        let nucleo = Nucleo::nuevo(map_id, seed)
            .ok_or_else(|| JsError::new(&format!("mapa no jugable: {map_id}")))?;
        Ok(SimCliente {
            nucleo,
            entrada: Registro::default(),
        })
    }

    /// Los nombres de los campos de un grupo, separados por comas: `estado`, `entrada`, `eventos`, `vehiculo` o
    /// `saltable`. Lanza con otro nombre.
    pub fn campos(que: &str) -> Result<String, JsError> {
        let v = match que {
            "estado" => campos_estado(),
            "entrada" => campos_entrada(),
            "eventos" => campos_eventos(),
            "vehiculo" => campos_vehiculo(),
            "saltable" => campos_saltable(),
            _ => return Err(JsError::new(&format!("grupo de campos desconocido: {que}"))),
        };
        Ok(v.join(","))
    }

    /// `[enabled, minY, maxY]` de cada colisionador, en el orden de `allColliders`.
    pub fn colisionadores(&mut self) -> Vec<f64> {
        self.nucleo.colisionadores()
    }

    /// Pone `enabled`, `minY` y `maxY` de los colisionadores `ids` (3 valores por id).
    pub fn ajustar_colisionadores(&mut self, ids: &[u32], datos: &[f64]) -> Result<(), JsError> {
        self.nucleo
            .ajustar_colisionadores(ids, datos)
            .map_err(|e| JsError::new(&e))
    }

    /// `updateSouthClock(t)`
    pub fn reloj(&mut self, t: f64) {
        self.nucleo.reloj(t);
    }

    /// `Object.assign(map.southContext.bascule, { phase, since, from })`: el mando del puente levadizo; lanza con una
    /// fase desconocida. Fuera del Malecón no hace nada.
    pub fn levadizo(&mut self, fase: &str, since: f64, from: f64) -> Result<(), JsError> {
        self.nucleo
            .levadizo(fase, since, from)
            .map_err(|e| JsError::new(&e))
    }

    /// `map.bridges[bi].broken[k] = roto` (`setBridgeSectionBroken`, sin los colisionadores); lanza si el puente o el
    /// tramo no existen.
    pub fn puente_roto(&mut self, bi: u32, k: u32, roto: bool) -> Result<(), JsError> {
        self.nucleo
            .puente_roto(bi, k, roto)
            .map_err(|e| JsError::new(&e))
    }

    /// Un paso de `stepPlayer`; lanza con el campo que Rust no representa (JS da ese paso con `stepPlayer`).
    pub fn paso(
        &mut self,
        tipos: &[u8],
        nums: &[f64],
        textos: &str,
        dt: f64,
    ) -> Result<(), JsError> {
        let r = &mut self.entrada;
        r.limpiar_numeros();
        r.tipos.extend_from_slice(tipos);
        r.nums.extend_from_slice(nums);
        // Los textos se escriben sobre las cadenas del paso anterior (sin crear otras)
        let mut n = 0;
        for t in textos.split(SEPARADOR) {
            match r.textos.get_mut(n) {
                Some(s) => {
                    s.clear();
                    s.push_str(t);
                }
                None => r.textos.push(t.to_string()),
            }
            n += 1;
        }
        r.textos.truncate(n);
        self.nucleo.paso(r, dt).map_err(|e| JsError::new(&e))
    }

    /// Cuántos campos tiene el resultado del último paso (0 si falló).
    pub fn salida_largo(&self) -> u32 {
        self.nucleo.salida_largo() as u32
    }

    /// Dónde están en la memoria del WASM los tipos del resultado (`salida_largo()` bytes). Se leen con
    /// `new Uint8Array(memory.buffer, ptr, largo)`; el puntero vale hasta el siguiente `paso`, y la memoria puede
    /// crecer y soltar el `buffer` anterior.
    pub fn salida_ptr_tipos(&self) -> u32 {
        self.nucleo.salida().tipos.as_ptr() as u32
    }

    /// Dónde están en la memoria del WASM los números del resultado (`salida_largo()` `f64`; alineados a 8 bytes).
    /// Se leen con `new Float64Array(memory.buffer, ptr, largo)`.
    pub fn salida_ptr_nums(&self) -> u32 {
        self.nucleo.salida().nums.as_ptr() as u32
    }

    /// Los tipos del resultado del último paso.
    pub fn salida_tipos(&self) -> Vec<u8> {
        self.nucleo.salida().tipos.clone()
    }

    /// Los números del resultado del último paso.
    pub fn salida_nums(&self) -> Vec<f64> {
        self.nucleo.salida().nums.clone()
    }

    /// Los textos del resultado del último paso, unidos con `\u{1}`.
    pub fn salida_textos(&self) -> String {
        self.nucleo.salida().textos.join(&SEPARADOR.to_string())
    }
}
