//! Fichas para volver al mismo jugador tras un corte (`ResumeTokens` de `server/connections.js`): una vigente por jugador
//! y, un momento, la que acaba de usar.

use base64::prelude::{Engine, BASE64_URL_SAFE_NO_PAD};
use std::collections::HashMap;
use std::time::{Duration, Instant};

/// 192 bits al azar.
const BYTES: usize = 24;

struct Vale {
    jugador: String,
    /// `None`: mientras no se cambie por otra.
    hasta: Option<Instant>,
}

struct Suyas {
    ficha: String,
    /// Con la que volvió, si el cliente aún no da señal de haber recibido la nueva.
    usada: Option<String>,
}

pub struct Fichas {
    /// `overlapMs`: cuánto vale aún la usada.
    relevo: Duration,
    vales: HashMap<String, Vale>,
    de_jugador: HashMap<String, Suyas>,
}

impl Fichas {
    pub fn nuevas(relevo: Duration) -> Fichas {
        Fichas {
            relevo,
            vales: HashMap::new(),
            de_jugador: HashMap::new(),
        }
    }

    /// `issue(playerId, used)`: ficha nueva. Las demás del jugador dejan de valer, salvo `usada`, con la que acaba de
    /// volver: vale hasta `confirmar` o hasta que pase el plazo.
    pub fn emitir(&mut self, jugador: &str, usada: Option<&str>, ahora: Instant) -> String {
        let usada = usada
            .filter(|f| self.jugador_de(f, ahora) == Some(jugador))
            .map(str::to_string);
        self.revocar(jugador);
        let mut azar = [0; BYTES];
        // Sin azar del sistema las fichas se podrían adivinar: mejor no arrancar una sesión así
        getrandom::fill(&mut azar).expect("el sistema no da números al azar");
        let ficha = BASE64_URL_SAFE_NO_PAD.encode(azar);
        let mut anotar = |ficha: &str, hasta| {
            let jugador = jugador.to_string();
            self.vales
                .insert(ficha.to_string(), Vale { jugador, hasta });
        };
        anotar(&ficha, None);
        if let Some(usada) = &usada {
            anotar(usada, Some(ahora + self.relevo));
        }
        let suyas = Suyas {
            ficha: ficha.clone(),
            usada,
        };
        self.de_jugador.insert(jugador.to_string(), suyas);
        ficha
    }

    /// `playerOf(token)`: de quién es, si vale.
    pub fn jugador_de(&self, ficha: &str, ahora: Instant) -> Option<&str> {
        let vale = self.vales.get(ficha)?;
        let vigente = vale.hasta.is_none_or(|hasta| ahora < hasta);
        vigente.then_some(vale.jugador.as_str())
    }

    /// `confirm(playerId)`: el cliente recibió la ficha nueva, así que la usada ya no vale.
    pub fn confirmar(&mut self, jugador: &str) {
        let usada = self
            .de_jugador
            .get_mut(jugador)
            .and_then(|suyas| suyas.usada.take());
        if let Some(usada) = usada {
            self.vales.remove(&usada);
        }
    }

    /// `revoke(playerId)`
    pub fn revocar(&mut self, jugador: &str) {
        if let Some(suyas) = self.de_jugador.remove(jugador) {
            self.vales.remove(&suyas.ficha);
            if let Some(usada) = suyas.usada {
                self.vales.remove(&usada);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// El caso «fichas: al azar; …» de `test/connections.test.js`.
    #[test]
    fn la_usada_vale_hasta_que_se_confirma_la_nueva_o_pasa_el_plazo_y_ninguna_otra() {
        let inicio = Instant::now();
        let ms = |n| inicio + Duration::from_millis(n);
        let mut t = Fichas::nuevas(Duration::from_secs(10));
        let de = |t: &Fichas, f: &str, n| t.jugador_de(f, ms(n)).is_some();
        let a = t.emitir("p1", None, inicio);
        assert_eq!(a.len(), 32);
        assert!(a
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_".contains(c)));
        let b = t.emitir("p1", None, inicio);
        assert_ne!(a, b);
        assert!(!de(&t, &a, 0), "sin usarla, la anterior ya no vale");
        // Se vuelve con b, pero la respuesta (con c) se pierde: se vuelve otra vez con b
        let c = t.emitir("p1", Some(&b), inicio);
        assert_eq!([de(&t, &b, 0), de(&t, &c, 0)], [true, true]);
        let d = t.emitir("p1", Some(&b), inicio);
        assert_eq!(
            [de(&t, &b, 0), de(&t, &c, 0), de(&t, &d, 0)],
            [true, false, true],
            "c nunca llegó a nadie"
        );
        t.confirmar("p1");
        assert_eq!([de(&t, &b, 0), de(&t, &d, 0)], [false, true]);
        // Sin confirmar: el plazo
        let e = t.emitir("p1", Some(&d), inicio);
        assert!(de(&t, &d, 9_999));
        assert_eq!([de(&t, &d, 10_000), de(&t, &e, 10_000)], [false, true]);
        t.confirmar("p1");
        let f = t.emitir("p1", Some(&e), ms(10_000));
        // La ficha de otro no se queda con quien la presenta
        t.emitir("p2", Some(&f), ms(10_000));
        assert_eq!(t.jugador_de(&f, ms(10_000)), Some("p1"));
        t.revocar("p2");
        t.revocar("p1");
        assert_eq!([de(&t, &e, 10_000), de(&t, &f, 10_000)], [false, false]);
        assert!(t.vales.is_empty());
    }
}
