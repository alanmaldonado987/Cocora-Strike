//! Los ticks que un cliente del canal UDP aún no confirmó. Cada paquete los lleva todos: así una pérdida se repone con el
//! paquete siguiente, y el `world_tick`, que va por diferencias, llega sin saltos y sin cambiar su códec. Los fotogramas clave
//! no pasan por aquí: van por el WebSocket, porque uno grande podría no caber por el canal antes de caducar.

use bytes::Bytes;

/// Más allá de esto cuesta menos un fotograma clave que seguir repitiendo: 8 ticks son 400 ms.
const MAX_TICKS: usize = 8;
const MAX_BYTES: usize = 24 * 1024;

/// Qué pasó al agregar un tick.
#[derive(Debug, PartialEq, Eq)]
pub enum Agregado {
    /// Va en el próximo paquete con los demás.
    Listo,
    /// Se juntaron demasiados y se olvidaron todos: el próximo tick debe ser un fotograma clave.
    PideClave,
}

#[derive(Debug, Default)]
pub struct Entregas {
    /// En orden, cada uno con su número.
    pendientes: Vec<(u32, Bytes)>,
}

impl Entregas {
    /// Se le mandó un fotograma clave: no necesita los ticks anteriores.
    pub fn olvidar(&mut self) {
        self.pendientes.clear();
    }

    /// Un tick recién salido de la sala.
    pub fn agregar(&mut self, n: u32, cuerpo: Bytes) -> Agregado {
        self.pendientes.push((n, cuerpo));
        let bytes: usize = self.pendientes.iter().map(|(_, c)| c.len()).sum();
        // Uno solo sale siempre, pese lo que pese: pedir otro igual no ayudaría
        if self.pendientes.len() > 1 && (self.pendientes.len() > MAX_TICKS || bytes > MAX_BYTES) {
            self.pendientes.clear();
            return Agregado::PideClave;
        }
        Agregado::Listo
    }

    /// El cliente ya aplicó hasta el tick `n` (-1: ninguno). Devuelve si confirma alguno nuevo.
    pub fn confirmar(&mut self, n: i32) -> bool {
        let antes = self.pendientes.len();
        self.pendientes
            .retain(|(suyo, _)| i64::from(*suyo) > i64::from(n));
        self.pendientes.len() < antes
    }

    pub fn pendientes(&self) -> &[(u32, Bytes)] {
        &self.pendientes
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn numeros(e: &Entregas) -> Vec<u32> {
        e.pendientes().iter().map(|(n, _)| *n).collect()
    }

    fn con(ticks: std::ops::Range<u32>, bytes: usize) -> (Entregas, Agregado) {
        let mut e = Entregas::default();
        let mut ultimo = Agregado::Listo;
        for n in ticks {
            ultimo = e.agregar(n, Bytes::from(vec![0; bytes]));
        }
        (e, ultimo)
    }

    #[test]
    fn queda_lo_que_no_se_ha_confirmado() {
        let (mut e, _) = con(5..8, 10);
        assert!(!e.confirmar(-1));
        assert_eq!(numeros(&e), [5, 6, 7]);
        assert!(e.confirmar(6));
        assert_eq!(numeros(&e), [7]);
        assert!(!e.confirmar(4)); // una confirmación vieja que llegó tarde
        assert_eq!(numeros(&e), [7]);
    }

    #[test]
    fn un_fotograma_clave_borra_lo_anterior() {
        let (mut e, _) = con(5..8, 10);
        e.olvidar();
        assert_eq!(e.agregar(9, Bytes::new()), Agregado::Listo);
        assert_eq!(numeros(&e), [9]);
    }

    #[test]
    fn si_se_junta_demasiado_se_pide_uno_clave() {
        let (e, ultimo) = con(0..8, 3000);
        assert_eq!((numeros(&e).len(), ultimo), (8, Agregado::Listo));
        let (e, ultimo) = con(0..9, 10);
        assert_eq!(
            (numeros(&e).len(), ultimo),
            (0, Agregado::PideClave),
            "9 ticks"
        );
        let (e, ultimo) = con(0..3, 9000);
        assert_eq!(
            (numeros(&e).len(), ultimo),
            (0, Agregado::PideClave),
            "27 KB"
        );
        let (e, ultimo) = con(0..1, 30_000);
        assert_eq!(
            (numeros(&e).len(), ultimo),
            (1, Agregado::Listo),
            "uno solo"
        );
    }
}
