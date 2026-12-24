//! Lo que comparten las pruebas de `cocora-rules`: leer las líneas `<función> <entradas> = <resultado>` de
//! `tests/data/` (de `tools/rust/vectoresReglas.mjs`) y decir cuáles dan distinto.

#![allow(dead_code)] // cada prueba usa una parte

use cocora_map::consultas::hx;

/// Las entradas de una línea. Un número va en decimal, o en los 16 dígitos hexadecimales de sus bits.
pub struct Entradas<'a> {
    pub funcion: &'a str,
    /// Lo que dio Node, para que una prueba explique mejor una diferencia.
    pub esperado: &'a str,
    partes: Vec<&'a str>,
    linea: &'a str,
}

impl<'a> Entradas<'a> {
    pub fn texto(&self, i: usize) -> &'a str {
        self.partes
            .get(i)
            .unwrap_or_else(|| panic!("falta la entrada {i}: {}", self.linea))
    }
    /// `None` si es `-` (en JS, `undefined` o `null`).
    pub fn opcion(&self, i: usize) -> Option<&'a str> {
        Some(self.texto(i)).filter(|t| *t != "-")
    }
    pub fn n(&self, i: usize) -> f64 {
        numero(self.texto(i)).unwrap_or_else(|| panic!("entrada {i}: {}", self.linea))
    }
    pub fn n_opcion(&self, i: usize) -> Option<f64> {
        self.opcion(i).map(|_| self.n(i))
    }
    pub fn si(&self, i: usize) -> bool {
        self.texto(i) == "1"
    }
    pub fn v3(&self, i: usize) -> [f64; 3] {
        [self.n(i), self.n(i + 1), self.n(i + 2)]
    }
    pub fn cuantas(&self) -> usize {
        self.partes.len()
    }
}

fn numero(t: &str) -> Option<f64> {
    if t.len() == 16 && t.bytes().all(|b| b.is_ascii_hexdigit()) {
        return u64::from_str_radix(t, 16).ok().map(f64::from_bits);
    }
    t.parse().ok()
}

/// Números en los 16 dígitos hexadecimales de sus bits.
pub fn hs(v: &[f64]) -> String {
    v.iter().map(|&x| hx(x)).collect::<Vec<_>>().join(" ")
}

/// Compara cada línea de `tests/data/<archivo>` con lo que da `calcular`.
pub fn comparar(archivo: &str, mut calcular: impl FnMut(&Entradas) -> String) {
    let ruta = format!("tests/data/{archivo}");
    let texto = std::fs::read_to_string(&ruta).unwrap_or_else(|e| panic!("{ruta}: {e}"));
    let mut distintas = Vec::new();
    let mut total = 0;
    for (n, linea) in texto.lines().enumerate() {
        let (izq, esperado) = linea.split_once(" = ").expect(linea);
        let mut partes = izq.split(' ');
        let entradas = Entradas {
            funcion: partes.next().expect(linea),
            esperado,
            partes: partes.collect(),
            linea,
        };
        let dio = calcular(&entradas);
        total += 1;
        if dio != esperado {
            distintas.push(format!(
                "línea {}: {izq}\n  Node {esperado}\n  Rust {dio}",
                n + 1
            ));
        }
    }
    assert!(total > 0, "{ruta} está vacío");
    assert!(
        distintas.is_empty(),
        "{} de {total} líneas de {archivo} distintas; las primeras:\n{}",
        distintas.len(),
        distintas[..distintas.len().min(3)].join("\n")
    );
}
