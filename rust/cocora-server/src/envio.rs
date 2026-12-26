//! Un aviso de la sala como lo escribe Node: los números enteros sin `.0` y las tablas binarias como adjuntos.

use bytes::Bytes;
use cocora_sala::Aviso;
use serde::ser::{Serialize, SerializeMap, SerializeSeq, Serializer};
use serde_json::{Number, Value};

/// Hasta aquí todos los enteros caben en un número de JS.
const MAYOR_ENTERO: f64 = 9_007_199_254_740_992.0;

/// Los datos con los enteros como los escribe `JSON.stringify`: la sala los lleva como `f64` y `serde_json` pondría `7.0`.
/// El cliente lee lo mismo; esto es ancho de banda.
struct Compacto<'a>(&'a Value);

fn entero(n: &Number) -> Option<i64> {
    let x = n.as_f64()?;
    (n.is_f64() && x.trunc() == x && x.abs() <= MAYOR_ENTERO).then_some(x as i64)
}

impl Serialize for Compacto<'_> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        match self.0 {
            Value::Number(n) => match entero(n) {
                Some(i) => s.serialize_i64(i),
                None => n.serialize(s),
            },
            Value::Array(filas) => {
                let mut lista = s.serialize_seq(Some(filas.len()))?;
                for fila in filas {
                    lista.serialize_element(&Compacto(fila))?;
                }
                lista.end()
            }
            Value::Object(campos) => {
                let mut mapa = s.serialize_map(Some(campos.len()))?;
                for (clave, valor) in campos {
                    mapa.serialize_entry(clave, &Compacto(valor))?;
                }
                mapa.end()
            }
            otro => otro.serialize(s),
        }
    }
}

/// Un aviso listo para mandar a varios: las tablas se comparten, no se copian.
pub struct Sobre {
    datos: Value,
    tablas: Vec<(&'static str, Bytes)>,
}

impl Sobre {
    pub fn de(aviso: Aviso) -> Sobre {
        let tablas = aviso.binarios.into_iter();
        Sobre {
            datos: aviso.datos,
            tablas: tablas.map(|(k, b)| (k, Bytes::from(b))).collect(),
        }
    }

    pub fn suelto(datos: Value) -> Sobre {
        Sobre {
            datos,
            tablas: Vec::new(),
        }
    }

    /// Los datos solos, como se escriben: en el canal UDP las tablas van aparte (`paquete`).
    pub fn sin_tablas(&self) -> impl Serialize + '_ {
        Compacto(&self.datos)
    }

    pub fn tablas(&self) -> &[(&'static str, Bytes)] {
        &self.tablas
    }

    /// Un número de los datos, si lo hay.
    pub fn numero(&self, clave: &str) -> Option<f64> {
        self.datos[clave].as_f64()
    }
}

impl Serialize for Sobre {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let Value::Object(campos) = &self.datos else {
            return Compacto(&self.datos).serialize(s);
        };
        let mut mapa = s.serialize_map(Some(campos.len() + self.tablas.len()))?;
        for (clave, valor) in campos {
            mapa.serialize_entry(clave, &Compacto(valor))?;
        }
        for (clave, tabla) in &self.tablas {
            mapa.serialize_entry(clave, tabla)?;
        }
        mapa.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn los_enteros_van_sin_punto_y_los_decimales_con_todos_sus_bits() {
        let datos = json!({
            "a": [1.0, -0.0, 0.1, -7.0, 1e300, 1_766_600_000_123.0_f64],
            "b": { "c": null, "d": "1.0", "e": 3, "f": true },
        });
        assert_eq!(
            serde_json::to_string(&Sobre::suelto(datos)).unwrap(),
            r#"{"a":[1,0,0.1,-7,1e+300,1766600000123],"b":{"c":null,"d":"1.0","e":3,"f":true}}"#
        );
    }
}
