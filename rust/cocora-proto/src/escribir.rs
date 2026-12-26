//! Escritor de las tablas binarias del `world_tick` (`packRows` y `packDeltaRows` de `shared/snapshotBinary.js`): los
//! mismos bytes, la misma tabla de cadenas y los mismos escapes.

use crate::{Columna, Tabla};
use cocora_math::js;
use std::borrow::Cow;

/// Un valor de una fila. Los booleanos ya vienen como 1 y 0 (`packFields`).
#[derive(Clone, Debug, PartialEq)]
pub enum Celda {
    /// `null`
    Nada,
    Num(f64),
    Texto(Cow<'static, str>),
}

impl Celda {
    /// `Object.is(a, b)`: distingue 0 de −0 y NaN es igual a sí mismo.
    pub fn misma(&self, otra: &Celda) -> bool {
        match (self, otra) {
            (Celda::Num(a), Celda::Num(b)) => {
                a.to_bits() == b.to_bits() || (a.is_nan() && b.is_nan())
            }
            _ => self == otra,
        }
    }

    fn numero(&self) -> f64 {
        match self {
            Celda::Num(n) => *n,
            _ => f64::NAN,
        }
    }
}

/// Un valor que no cupo en su columna y viaja aparte: `[tableId, fila, columna, valor]`.
#[derive(Clone, Debug, PartialEq)]
pub struct Escape {
    pub tabla: Tabla,
    pub fila: usize,
    pub columna: usize,
    pub valor: Celda,
}

/// Una fila diferencial: va solo lo que cambió desde `base` (`None`: la fila completa).
#[derive(Clone, Copy, Debug)]
pub struct Diferencia<'a> {
    pub id: u16,
    pub fila: &'a [Celda],
    pub base: Option<&'a [Celda]>,
}

/// Lo que comparten las tablas de un mismo mensaje: la tabla de cadenas (`StringTable`) y los escapes.
#[derive(Debug, Default)]
pub struct Escritor {
    pub textos: Vec<Celda>,
    pub escapes: Vec<Escape>,
}

impl Escritor {
    /// `packRows(rows, columns, strings, escapes, tableId)`
    pub fn filas(&mut self, tabla: Tabla, filas: &[Vec<Celda>]) -> Vec<u8> {
        let mut out = (filas.len() as u16).to_le_bytes().to_vec();
        for (r, fila) in filas.iter().enumerate() {
            for (c, celda) in fila.iter().enumerate().take(tabla.columnas().len()) {
                self.celda(&mut out, tabla, (r, c), celda);
            }
        }
        out
    }

    /// `packDeltaRows(rows, prev, rowIds, columns, strings, escapes, tableId)`
    pub fn diferencial(&mut self, tabla: Tabla, filas: &[Diferencia]) -> Vec<u8> {
        let mut out = (filas.len() as u16).to_le_bytes().to_vec();
        for (r, f) in filas.iter().enumerate() {
            let cambia = |c: &usize| f.base.is_none_or(|b| !b[*c].misma(&f.fila[*c]));
            let columnas: Vec<usize> = (0..tabla.columnas().len()).filter(cambia).collect();
            let mascara = columnas.iter().fold(0u32, |m, c| m | 1 << c);
            out.extend(f.id.to_le_bytes());
            out.extend(mascara.to_le_bytes());
            for c in columnas {
                self.celda(&mut out, tabla, (r, c), &f.fila[c]);
            }
        }
        out
    }

    /// `strings.add(value)`: su índice, o `None` si la tabla está llena.
    fn indice(&mut self, v: &Celda) -> Option<u8> {
        if let Some(i) = self.textos.iter().position(|t| t == v) {
            return Some(i as u8);
        }
        if self.textos.len() >= usize::from(u8::MAX) {
            return None;
        }
        self.textos.push(v.clone());
        Some((self.textos.len() - 1) as u8)
    }

    /// `writeCell(...)`: lo que no cabe queda como el centinela y va a los escapes.
    fn celda(
        &mut self,
        out: &mut Vec<u8>,
        tabla: Tabla,
        (fila, columna): (usize, usize),
        v: &Celda,
    ) {
        let cupo = match tabla.columnas()[columna] {
            Columna::I32 { escala } => {
                let q = js::round(v.numero() * escala);
                let cabe = q.is_finite()
                    && q / escala == v.numero()
                    && q > f64::from(i32::MIN)
                    && q <= f64::from(i32::MAX);
                out.extend(if cabe { q as i32 } else { i32::MIN }.to_le_bytes());
                cabe
            }
            Columna::U8 => {
                let n = entero_menor_que(v.numero(), u8::MAX.into());
                out.push(n.map_or(u8::MAX, |n| n as u8));
                n.is_some()
            }
            Columna::U16 => {
                let n = entero_menor_que(v.numero(), u16::MAX);
                out.extend(n.unwrap_or(u16::MAX).to_le_bytes());
                n.is_some()
            }
            Columna::Prefijo { prefijo } => {
                let n = numero_de_id(v, prefijo);
                out.extend(n.unwrap_or(u16::MAX).to_le_bytes());
                n.is_some()
            }
            Columna::Texto => {
                let i = self.indice(v);
                out.push(i.unwrap_or(u8::MAX));
                i.is_some()
            }
        };
        if !cupo {
            self.escapes.push(Escape {
                tabla,
                fila,
                columna,
                valor: v.clone(),
            });
        }
    }
}

/// `v` si es un entero de `[0, max)`.
fn entero_menor_que(v: f64, max: u16) -> Option<u16> {
    (v >= 0.0 && v < f64::from(max) && js::floor(v) == v).then_some(v as u16)
}

/// El número de un id como `veh_12`. Con ceros a la izquierda no vale: el cliente no podría rehacer el id.
fn numero_de_id(v: &Celda, prefijo: &str) -> Option<u16> {
    let Celda::Texto(id) = v else {
        return None;
    };
    let cifras = id.strip_prefix(prefijo)?;
    let n: u16 = cifras.parse().ok()?;
    (n < u16::MAX && n.to_string() == cifras).then_some(n)
}
