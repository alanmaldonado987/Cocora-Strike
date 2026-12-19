//! Matemáticas deterministas de CocoraStrike (puerto de `shared/math.js`).
//!
//! Todo lo de aquí debe dar exactamente lo mismo que su versión de JavaScript, bit a bit: el servidor de Rust y el
//! cliente (que usará este código compilado a WASM) tienen que generar el mismo mapa y simular igual. Cada función tiene
//! una prueba de paridad con vectores sacados de Node (`tools/rust/`).

/// Generador pseudoaleatorio con semilla (mulberry32), igual a `createRNG(seed)` de `shared/math.js`.
///
/// En JavaScript se calcula con enteros de 32 bits (`Math.imul`, `>>>`, `| 0`); aquí, con `u32` y aritmética que da la
/// vuelta (`wrapping_*`), que es lo mismo módulo 2^32.
pub mod geom;
pub mod grid;
pub mod js;
pub mod noise;

#[derive(Clone, Debug)]
pub struct Mulberry32 {
    state: u32,
}

impl Mulberry32 {
    /// `seed >>> 0` en JavaScript: la semilla ya es un `u32`.
    pub fn new(seed: u32) -> Self {
        Self { state: seed }
    }

    /// Siguiente valor en [0, 1), el mismo `f64` que devuelve la función de `createRNG`.
    pub fn next_f64(&mut self) -> f64 {
        self.state = self.state.wrapping_add(0x6d2b_79f5);
        let a = self.state;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}
