//! El `world_tick` compacto (`WorldTickEncoder` de `shared/snapshotCodec.js`): recuerda lo último que mandó y arma solo lo
//! que cambió, con las filas calientes en binario (`cocora_proto::escribir`).
//!
//! La fauna, los vehículos, el avión y los drones son de otros modos: aquí van vacíos, como los manda Node en el
//! Resurgimiento.

use cocora_proto::columnas_datos::{KEYFRAME_TICKS, STORM_EVERY_TICKS, WILDLIFE_EVERY_TICKS};
use cocora_proto::escribir::{Celda, Diferencia, Escritor};
use cocora_proto::Tabla;
use serde_json::{json, Map, Value};
use std::collections::HashMap;

/// Una fila por jugador: su id, lo que cambia casi en cada tick (`PLAYER_HOT_FIELDS`) y lo que cambia rara vez
/// (`PLAYER_COLD_FIELDS`), en el orden de esas listas.
#[derive(Clone, Debug, PartialEq)]
pub struct Fila {
    pub id: String,
    pub caliente: Vec<Celda>,
    pub fria: Vec<Value>,
}

/// El estado completo de un tick (`full` de `encode`).
#[derive(Clone, Debug, PartialEq)]
pub struct Lleno {
    pub t: f64,
    /// `aliveCount`
    pub vivos: f64,
    pub jugadores: Vec<Fila>,
    /// `storm`
    pub tormenta: Value,
    /// `projectiles`: `[id, tipo, x, y, z]`
    pub proyectiles: Vec<Value>,
    /// `placed`: las filas de `packPlaced`
    pub colocados: Vec<Value>,
}

/// Un mensaje con sus tablas binarias aparte: en la red son adjuntos de Socket.IO.
#[derive(Clone, Debug, PartialEq)]
pub struct Mensaje {
    pub datos: Value,
    pub binarios: Vec<(&'static str, Vec<u8>)>,
}

/// `WorldTickEncoder`: uno por sala.
#[derive(Clone, Debug, Default)]
pub struct Codificador {
    /// `pidSig`: la última tabla de ids que se mandó.
    ids: Vec<String>,
    /// `lastRows`: la última fila caliente de cada jugador.
    calientes: HashMap<String, Vec<Celda>>,
    /// `coldSig`: lo frío que ya tiene la gente de cada jugador.
    frias: HashMap<String, Vec<Value>>,
    /// `tickCount`
    ticks: u32,
    /// `dronesSent`
    drones_avisados: bool,
    /// `placedSig`
    colocados: Option<Vec<Value>>,
}

/// ¿Dan el mismo texto en `JSON.stringify`? En un objeto también cuenta el orden de las claves.
pub(crate) fn mismo_json(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Object(a), Value::Object(b)) => {
            let pares = a.iter().zip(b);
            a.len() == b.len() && { pares }.all(|((k, v), (q, w))| k == q && mismo_json(v, w))
        }
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(v, w)| mismo_json(v, w))
        }
        _ => a == b,
    }
}

fn valor_de(c: &Celda) -> Value {
    match c {
        Celda::Nada => Value::Null,
        Celda::Num(n) => json!(n),
        Celda::Texto(t) => json!(t),
    }
}

impl Codificador {
    /// `reset()`: el próximo tick va completo.
    pub fn reiniciar(&mut self) {
        self.ids.clear();
        self.calientes.clear();
        self.frias.clear();
        self.ticks = 0;
    }

    /// `encodeKeyframe(full)`: el mismo tick que el último `codificar`, completo y para una sola persona, sin tocar lo que
    /// se da por mandado a las demás.
    pub fn clave(&self, lleno: &Lleno) -> Mensaje {
        let mut uno = Codificador {
            drones_avisados: true, // sin drones también lo dice: pudo quedarse con alguno que ya no está
            ..Codificador::default()
        };
        let mut msg = uno.codificar(lleno);
        msg.datos["n"] = json!(f64::from(self.ticks) - 1.0);
        msg
    }

    /// `encode(full)`
    pub fn codificar(&mut self, lleno: &Lleno) -> Mensaje {
        let clave = self.ticks.is_multiple_of(KEYFRAME_TICKS);
        let mut msg = json!({ "t": lleno.t, "a": lleno.vivos, "n": self.ticks, "pl": null });
        if clave {
            msg["k"] = json!(1);
        }
        let frios = self.lo_frio_que_cambio(&lleno.jugadores, clave);
        if !frios.is_empty() {
            msg["pc"] = Value::Object(frios);
        }
        if clave || self.ticks.is_multiple_of(STORM_EVERY_TICKS) {
            msg["s"] = lleno.tormenta.clone();
        }
        if !lleno.proyectiles.is_empty() {
            msg["x"] = json!(lleno.proyectiles);
        }
        let nuevos = |antes: &Vec<Value>| {
            antes.len() != lleno.colocados.len()
                || !antes
                    .iter()
                    .zip(&lleno.colocados)
                    .all(|(a, b)| mismo_json(a, b))
        };
        if clave || self.colocados.as_ref().is_none_or(nuevos) {
            msg["xp"] = json!(lleno.colocados);
            self.colocados = Some(lleno.colocados.clone());
        }

        // packBinary(msg, keyframe)
        let mut escritor = Escritor::default();
        let ids = || lleno.jugadores.iter().map(|f| &f.id);
        if clave || !ids().eq(&self.ids) {
            self.ids = ids().cloned().collect();
            msg["pid"] = json!(self.ids);
        }
        let filas: Vec<Diferencia> = lleno
            .jugadores
            .iter()
            .enumerate()
            .map(|(i, f)| Diferencia {
                id: i as u16,
                fila: &f.caliente,
                base: { self.calientes.get(&f.id) }
                    .filter(|_| !clave)
                    .map(Vec::as_slice),
            })
            .collect();
        let mut binarios = vec![("pb", escritor.diferencial(Tabla::Jugadores, &filas))];
        if clave {
            self.calientes.clear();
        }
        for f in &lleno.jugadores {
            self.calientes.insert(f.id.clone(), f.caliente.clone());
        }
        if clave || self.ticks.is_multiple_of(WILDLIFE_EVERY_TICKS) {
            binarios.push(("wb", escritor.filas(Tabla::Fauna, &[])));
        }
        if self.drones_avisados {
            binarios.push(("db", escritor.filas(Tabla::Drones, &[])));
            self.drones_avisados = false;
        }
        msg["st"] = escritor.textos.iter().map(valor_de).collect();
        if !escritor.escapes.is_empty() {
            let escapes = escritor.escapes.iter();
            msg["bx"] = escapes
                .map(|e| json!([e.tabla as u8, e.fila, e.columna, valor_de(&e.valor)]))
                .collect();
        }
        self.ticks += 1;
        Mensaje {
            datos: msg,
            binarios,
        }
    }

    /// `msg.pc`: por jugador, la máscara de los campos fríos que cambiaron y sus valores.
    fn lo_frio_que_cambio(&mut self, jugadores: &[Fila], clave: bool) -> Map<String, Value> {
        let mut cambios = Map::new();
        for f in jugadores {
            let todos = (1u32 << f.fria.len()) - 1;
            let mut mascara = 0u32;
            let mut valores = Vec::new();
            match self.frias.get_mut(&f.id).filter(|_| !clave) {
                None => {
                    mascara = todos;
                    valores.extend(f.fria.iter().cloned());
                    self.frias.insert(f.id.clone(), f.fria.clone());
                }
                Some(antes) => {
                    for (i, (a, v)) in antes.iter_mut().zip(&f.fria).enumerate() {
                        if !mismo_json(a, v) {
                            a.clone_from(v);
                            mascara |= 1 << i;
                            valores.push(v.clone());
                        }
                    }
                }
            }
            if mascara != 0 {
                valores.insert(0, json!(mascara));
                cambios.insert(f.id.clone(), Value::Array(valores));
            }
        }
        // Quien se fue: si vuelve con el mismo id, se manda completo
        if self.frias.len() > jugadores.len() {
            self.frias
                .retain(|id, _| jugadores.iter().any(|f| f.id == *id));
        }
        cambios
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tick(ids: &[&str]) -> Lleno {
        let fila = |id: &&str| Fila {
            id: id.to_string(),
            caliente: vec![Celda::Num(0.0); Tabla::Jugadores.columnas().len()],
            fria: vec![json!("rifle"), json!(3)],
        };
        Lleno {
            t: 0.0,
            vivos: 1.0,
            jugadores: ids.iter().map(fila).collect(),
            tormenta: json!({}),
            proyectiles: Vec::new(),
            colocados: Vec::new(),
        }
    }

    /// En el Resurgimiento nadie vuelve a la misma partida con su id, así que ninguna partida grabada pasa por aquí.
    #[test]
    fn quien_se_va_y_vuelve_se_manda_completo_y_quien_sigue_no() {
        let mut c = Codificador::default();
        let mut frios = |ids| c.codificar(&tick(ids)).datos.get("pc").cloned();
        assert!(frios(&["a", "b"]).is_some());
        assert_eq!(frios(&["a", "b"]), None);
        assert_eq!(frios(&["a"]), None);
        assert_eq!(frios(&["a", "b"]), Some(json!({ "b": [3, "rifle", 3] })));
    }
}
