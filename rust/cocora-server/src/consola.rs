//! Lo que el servidor escribe en su consola, con las últimas líneas guardadas para el panel de administración
//! (`server/logBuffer.js`).

use chrono::Local;
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::io::{stderr, stdout, Write};
use std::sync::{Mutex, PoisonError};

/// `max`: líneas que se guardan.
const GUARDADAS: usize = 500;

/// La de este proceso.
pub static CONSOLA: Consola = Consola::nueva();

#[derive(Default)]
struct Lineas {
    /// Cada una con su número de secuencia: el panel pide solo las nuevas.
    ultimas: VecDeque<(u64, String)>,
    secuencia: u64,
}

pub struct Consola(Mutex<Lineas>);

impl Consola {
    const fn nueva() -> Self {
        Self(Mutex::new(Lineas {
            ultimas: VecDeque::new(),
            secuencia: 0,
        }))
    }

    /// `console.log`
    pub fn decir(&self, texto: &str) {
        writeln!(stdout(), "{texto}").ok(); // (falla si quien la leía ya se cerró: `println!` pararía la partida)
        self.guardar(texto);
    }

    /// `console.error`
    pub fn avisar(&self, texto: &str) {
        writeln!(stderr(), "{texto}").ok();
        self.guardar(texto);
    }

    /// `push(text)`: sin escribirlo.
    pub fn guardar(&self, texto: &str) {
        let hora = Local::now().format("%H:%M:%S");
        self.con(|l| {
            for parte in texto.lines().filter(|p| !p.trim().is_empty()) {
                l.secuencia += 1;
                l.ultimas
                    .push_back((l.secuencia, format!("[{hora}] {parte}")));
            }
            let sobran = l.ultimas.len().saturating_sub(GUARDADAS);
            l.ultimas.drain(..sobran);
        });
    }

    /// `since(since)`: las líneas posteriores a una secuencia.
    pub fn desde(&self, secuencia: f64) -> Value {
        self.con(|l| {
            let nuevas = l.ultimas.iter().filter(|(s, _)| *s as f64 > secuencia);
            let nuevas: Vec<&str> = nuevas.map(|(_, linea)| linea.as_str()).collect();
            json!({ "seq": l.secuencia, "lines": nuevas })
        })
    }

    /// `clear()`
    pub fn limpiar(&self) {
        self.con(|l| l.ultimas.clear());
    }

    fn con<T>(&self, usar: impl FnOnce(&mut Lineas) -> T) -> T {
        usar(&mut self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// El caso de `test/adminWeb.test.js`, con el tope de verdad.
    #[test]
    fn guarda_las_ultimas_da_lo_nuevo_y_se_limpia() {
        let c = Consola::nueva();
        c.guardar("uno");
        c.guardar("dos\r\n \ntres");
        for i in 0..GUARDADAS - 1 {
            c.guardar(&i.to_string());
        }
        let todas = c.desde(0.0);
        assert_eq!(todas["seq"], GUARDADAS + 2);
        let lineas = todas["lines"].as_array().unwrap();
        assert_eq!(lineas.len(), GUARDADAS);
        assert!(lineas[0].as_str().unwrap().ends_with("] tres"));
        let ultima = c.desde((GUARDADAS + 1) as f64);
        assert_eq!(ultima["lines"].as_array().unwrap().len(), 1);
        c.limpiar();
        assert_eq!(
            c.desde(0.0),
            json!({ "seq": GUARDADAS + 2, "lines": Vec::<&str>::new() })
        );
    }
}
