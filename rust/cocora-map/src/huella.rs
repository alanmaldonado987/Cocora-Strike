//! Huella canónica de un valor, igual a la de `tools/rust/huellaValle.mjs`: una línea por hoja,
//! `<ruta> <tipo> <valor>`, con las claves de cada objeto ordenadas y los números como los 64 bits del double en
//! hexadecimal. Sirve para comparar con Node estados grandes (decenas de miles de colisionadores) por SHA-256.
//!
//! Tipos: `n` número, `s` texto (como `JSON.stringify`), `b` booleano (0/1), `z` null, `o` objeto vacío, `a` arreglo
//! vacío y `t` arreglo tipado (`t f32|u8|i32|u32 <sha256 de los bytes little-endian>`).

use sha2::{Digest, Sha256};
use std::fmt::Write as _;

/// Un valor de JS tal como lo ve la huella. Los objetos guardan sus pares en cualquier orden: se ordenan al escribir.
#[derive(Clone, Debug, PartialEq)]
pub enum Valor {
    Nulo,
    Bool(bool),
    Num(f64),
    Texto(String),
    Arreglo(Vec<Valor>),
    Objeto(Vec<(String, Valor)>),
    /// Arreglo tipado: tipo (`f32`, `u8` o `i32`) y SHA-256 de sus bytes.
    Tipado(&'static str, String),
}

/// Lo que se puede escribir en una huella.
pub trait AHuella {
    fn valor(&self) -> Valor;
}

impl AHuella for Valor {
    fn valor(&self) -> Valor {
        self.clone()
    }
}

/// SHA-256 en hexadecimal.
pub fn sha_hex(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

fn hex(b: &[u8]) -> String {
    let mut s = String::with_capacity(b.len() * 2);
    for x in b {
        let _ = write!(s, "{x:02x}");
    }
    s
}

impl Valor {
    pub fn tipado_f32(v: &[f32]) -> Valor {
        let bytes: Vec<u8> = v.iter().flat_map(|x| x.to_le_bytes()).collect();
        Valor::Tipado("f32", sha_hex(&bytes))
    }
    pub fn tipado_u32(v: &[u32]) -> Valor {
        let bytes: Vec<u8> = v.iter().flat_map(|x| x.to_le_bytes()).collect();
        Valor::Tipado("u32", sha_hex(&bytes))
    }
    pub fn tipado_u8(v: &[u8]) -> Valor {
        Valor::Tipado("u8", sha_hex(v))
    }
    /// Objeto a partir de pares (clave, valor).
    pub fn objeto<const N: usize>(pares: [(&str, Valor); N]) -> Valor {
        Valor::Objeto(pares.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
    }
    /// Arreglo de números.
    pub fn numeros(v: &[f64]) -> Valor {
        Valor::Arreglo(v.iter().map(|&x| Valor::Num(x)).collect())
    }
    /// `null` si no hay valor.
    pub fn opcion<T: AHuella>(v: &Option<T>) -> Valor {
        v.as_ref().map_or(Valor::Nulo, |x| x.valor())
    }
    /// `o[clave] = v` de JS en un objeto: cambia la clave si ya está (en su lugar) o la agrega al final.
    pub fn poner(&mut self, clave: &str, v: Valor) {
        let Valor::Objeto(p) = self else {
            panic!("poner {clave} en algo que no es un objeto");
        };
        match p.iter_mut().find(|(k, _)| k == clave) {
            Some(par) => par.1 = v,
            None => p.push((clave.to_string(), v)),
        }
    }
    /// Para cambiar el valor de una clave de un objeto.
    pub fn campo_mut(&mut self, clave: &str) -> Option<&mut Valor> {
        match self {
            Valor::Objeto(p) => p.iter_mut().find(|(k, _)| k == clave).map(|(_, v)| v),
            _ => None,
        }
    }
    /// Valor de una clave de un objeto.
    pub fn campo(&self, clave: &str) -> Option<&Valor> {
        match self {
            Valor::Objeto(p) => p.iter().find(|(k, _)| k == clave).map(|(_, v)| v),
            _ => None,
        }
    }
    pub fn num(&self) -> Option<f64> {
        match self {
            Valor::Num(x) => Some(*x),
            _ => None,
        }
    }
}

impl<T: AHuella> AHuella for Vec<T> {
    fn valor(&self) -> Valor {
        Valor::Arreglo(self.iter().map(AHuella::valor).collect())
    }
}

impl AHuella for f64 {
    fn valor(&self) -> Valor {
        Valor::Num(*self)
    }
}

/// Texto como lo escribe `JSON.stringify`.
fn json_texto(s: &str, out: &mut String) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

/// Las líneas de la huella de `v`, con `ruta` como prefijo.
pub fn huella(v: &Valor, ruta: &str) -> Vec<String> {
    let mut out = Vec::new();
    escribir(v, ruta, &mut out);
    out
}

fn escribir(v: &Valor, ruta: &str, out: &mut Vec<String>) {
    match v {
        Valor::Nulo => out.push(format!("{ruta} z")),
        Valor::Bool(b) => out.push(format!("{ruta} b {}", u8::from(*b))),
        Valor::Num(x) => out.push(format!("{ruta} n {:016x}", x.to_bits())),
        Valor::Texto(s) => {
            let mut l = format!("{ruta} s ");
            json_texto(s, &mut l);
            out.push(l);
        }
        Valor::Tipado(t, sha) => out.push(format!("{ruta} t {t} {sha}")),
        Valor::Arreglo(a) => {
            if a.is_empty() {
                out.push(format!("{ruta} a"));
            }
            for (i, x) in a.iter().enumerate() {
                escribir(x, &format!("{ruta}[{i}]"), out);
            }
        }
        Valor::Objeto(p) => {
            if p.is_empty() {
                out.push(format!("{ruta} o"));
            }
            // Orden de `Array.prototype.sort` sobre textos: por unidades UTF-16
            let mut orden: Vec<&(String, Valor)> = p.iter().collect();
            orden.sort_by(|a, b| a.0.encode_utf16().cmp(b.0.encode_utf16()));
            for (k, x) in orden {
                let hijo = if ruta.is_empty() {
                    k.clone()
                } else {
                    format!("{ruta}.{k}")
                };
                escribir(x, &hijo, out);
            }
        }
    }
}

/// SHA-256 de las líneas unidas con `\n`, como `shaLineas` de Node.
pub fn sha_lineas(lineas: &[String]) -> String {
    let mut h = Sha256::new();
    for (i, l) in lineas.iter().enumerate() {
        if i > 0 {
            h.update(b"\n");
        }
        h.update(l.as_bytes());
    }
    hex(&h.finalize())
}

/// SHA de la huella de una sección (`huellaPorSeccion` de Node para una clave).
pub fn sha_seccion(v: &Valor, nombre: &str) -> String {
    sha_lineas(&huella(v, nombre))
}
