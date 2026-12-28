//! Los mensajes que la sala manda a los clientes (`this.io.emit`, `this.io.to(id).emit` y `socket.emit`). Quien los
//! reparte es la red (`cocora-server`); aquí se acumulan en orden.

use crate::codificador::Mensaje;
use crate::sala::Sala;
use serde_json::{Map, Value};

/// A quién va un mensaje.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Para {
    Todos,
    Uno(String),
    /// `io.to(ids)`
    Estos(Vec<String>),
    /// `io.except(ids)`
    Menos(Vec<String>),
}

impl Para {
    /// Como se congelaron: los ids con comas, con `!` delante si se excluyen.
    pub fn texto(&self) -> Option<String> {
        match self {
            Para::Todos => None,
            Para::Uno(id) => Some(id.clone()),
            Para::Estos(ids) => Some(ids.join(",")),
            Para::Menos(ids) => Some(format!("!,{}", ids.join(","))),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Aviso {
    pub para: Para,
    /// El texto de `S2C` (`shared/protocol.js`).
    pub nombre: &'static str,
    pub datos: Value,
    /// Las tablas binarias de `datos`, por su clave: en la red son adjuntos.
    pub binarios: Vec<(&'static str, Vec<u8>)>,
}

impl Aviso {
    /// Los datos con cada tabla binaria en su clave, como los arma `en_json`.
    pub fn con_binarios(&self, en_json: impl Fn(&[u8]) -> Value) -> Value {
        if self.binarios.is_empty() {
            return self.datos.clone();
        }
        let mut datos: Map<String, Value> = self.datos.as_object().cloned().unwrap_or_default();
        for (clave, bytes) in &self.binarios {
            datos.insert((*clave).to_string(), en_json(bytes));
        }
        Value::Object(datos)
    }
}

impl Sala {
    /// `this.io.emit(nombre, datos)`
    pub(crate) fn emitir(&mut self, nombre: &'static str, datos: Value) {
        self.avisos.push(Aviso {
            para: Para::Todos,
            nombre,
            datos,
            binarios: Vec::new(),
        });
    }

    /// `this.io.to(id).emit(nombre, datos)`. A un bot no se le manda nada: no hay quien lo lea.
    pub(crate) fn emitir_a(&mut self, id: &str, nombre: &'static str, datos: Value) {
        if self.jugadores.get(id).is_some_and(|p| p.es_bot) {
            return;
        }
        self.avisos.push(Aviso {
            para: Para::Uno(id.to_string()),
            nombre,
            datos,
            binarios: Vec::new(),
        });
    }

    /// `this.io.to(ids).emit(…)` y `this.io.except(ids).emit(…)`
    pub(crate) fn emitir_para(&mut self, para: Para, nombre: &'static str, datos: Value) {
        self.avisos.push(Aviso {
            para,
            nombre,
            datos,
            binarios: Vec::new(),
        });
    }

    /// Un mensaje con tablas binarias.
    pub(crate) fn emitir_mensaje(&mut self, para: Para, nombre: &'static str, m: Mensaje) {
        self.avisos.push(Aviso {
            para,
            nombre,
            datos: m.datos,
            binarios: m.binarios,
        });
    }

    /// Los avisos desde la última vez, en el orden en que salieron.
    pub fn sacar_avisos(&mut self) -> Vec<Aviso> {
        std::mem::take(&mut self.avisos)
    }
}
