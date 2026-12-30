//! Atascos y ráfagas de los pasos de entrada de cada jugador. El servidor solo mueve a un humano con los pasos que manda su
//! juego: si dejan de llegar se queda quieto y, cuando llegan juntos, se pone al día más rápido de lo normal. Los demás lo
//! ven «pegarse» y luego «lanzarse». Esto solo mide, no cambia el movimiento ni gasta azar: el servidor recoge los
//! renglones (`tomar`) y los escribe en `logs/tirones-AAAA-MM-DD.log`.

use indexmap::IndexMap;

/// Ticks seguidos sin pasos (150 ms) para contarlo como atasco: uno o dos son el vaivén normal de la red.
const MINIMO_TICKS: u32 = 3;
/// Atascos que se escriben uno por uno por jugador y partida; el resumen los cuenta todos.
const RENGLONES_POR_JUGADOR: u32 = 40;
/// Renglones que se guardan si nadie los recoge (las pruebas y el navegador no los miran).
const RENGLONES_SIN_RECOGER: usize = 500;
const TICK_MS: u32 = 50;
const PASOS_POR_TICK: f64 = 3.0;

#[derive(Default)]
struct Cuenta {
    nombre: String,
    vacios: u32,
    desde: (f64, f64),
    rapidez: f64,
    rafaga: Option<Rafaga>,
    ticks: u32,
    atascos: u32,
    quieto_ms: u32,
    peor_ms: u32,
    maximo: usize,
    acelerados: u32,
    tirados: usize,
    renglones: u32,
}

struct Rafaga {
    quieto_ms: u32,
    llegaron: usize,
    ticks: u32,
    pasos: usize,
    maximo: usize,
    rapidez: f64,
    desde: (f64, f64),
}

/// Lo que se sabe de un jugador en el tick que se anota.
pub struct Estampa<'a> {
    pub id: &'a str,
    pub nombre: &'a str,
    pub x: f64,
    pub z: f64,
    pub vx: f64,
    pub vz: f64,
}

#[derive(Default)]
pub struct Tirones {
    cuentas: IndexMap<String, Cuenta>,
    renglones: Vec<String>,
}

fn redondo(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}

impl Tirones {
    fn de(&mut self, p: &Estampa) -> &mut Cuenta {
        self.cuentas
            .entry(p.id.to_string())
            .or_insert_with(|| Cuenta {
                nombre: p
                    .nombre
                    .chars()
                    .map(|c| {
                        if c.is_alphanumeric() || " _.-".contains(c) {
                            c
                        } else {
                            '?'
                        }
                    })
                    .take(20)
                    .collect(),
                ..Cuenta::default()
            })
    }

    fn anotar(&mut self, renglon: String) {
        if self.renglones.len() < RENGLONES_SIN_RECOGER {
            self.renglones.push(renglon);
        }
    }

    /// Un tick sin pasos de un jugador que está jugando.
    pub fn vacio(&mut self, p: &Estampa) {
        let s = self.de(p);
        s.ticks += 1;
        if s.vacios == 0 {
            s.desde = (p.x, p.z);
            s.rapidez = (p.vx * p.vx + p.vz * p.vz).sqrt();
        }
        s.vacios += 1;
    }

    /// Un tick con pasos, ya simulados. `corrieron`: cuántos; `habia`: cuántos había antes; `quedan`: cuántos faltan;
    /// `al_dia`: con la cola en este tamaño o menos, ya se puso al día.
    pub fn corrio(
        &mut self,
        p: &Estampa,
        corrieron: usize,
        habia: usize,
        quedan: usize,
        al_dia: usize,
    ) {
        let s = self.de(p);
        s.ticks += 1;
        s.maximo = s.maximo.max(corrieron);
        if corrieron as f64 > PASOS_POR_TICK + 1.0 {
            s.acelerados += 1;
        }
        if s.vacios >= MINIMO_TICKS && s.rafaga.is_none() {
            s.rafaga = Some(Rafaga {
                quieto_ms: s.vacios * TICK_MS,
                llegaron: habia,
                ticks: 0,
                pasos: 0,
                maximo: 0,
                rapidez: s.rapidez,
                desde: s.desde,
            });
        }
        s.vacios = 0;
        let Some(b) = &mut s.rafaga else {
            return;
        };
        b.ticks += 1;
        b.pasos += corrieron;
        b.maximo = b.maximo.max(corrieron);
        if quedan > al_dia {
            return;
        }
        // Se puso al día: cuánto estuvo quieto, cuánto recorrió después y a cuántas veces el ritmo normal
        let Some(b) = s.rafaga.take() else {
            return;
        };
        s.atascos += 1;
        s.quieto_ms += b.quieto_ms;
        s.peor_ms = s.peor_ms.max(b.quieto_ms);
        if s.renglones >= RENGLONES_POR_JUGADOR {
            return;
        }
        s.renglones += 1;
        let (dx, dz) = (p.x - b.desde.0, p.z - b.desde.1);
        let ritmo = b.pasos as f64 / (f64::from(b.ticks) * PASOS_POR_TICK);
        let renglon = format!(
            "{} · quieto {} ms (iba a {} m/s) · llegaron {} pasos juntos · se puso al día en {} ms a ×{} del ritmo normal (máx {} pasos en un tick) · recorrió {} m",
            s.nombre,
            b.quieto_ms,
            redondo(b.rapidez),
            b.llegaron,
            b.ticks * TICK_MS,
            redondo(ritmo),
            b.maximo,
            redondo((dx * dx + dz * dz).sqrt()),
        );
        self.anotar(renglon);
    }

    /// Pasos tirados porque la cola se llenó: el jugador rebota a donde lo tiene el servidor.
    pub fn tirados(&mut self, p: &Estampa, cuantos: usize) {
        self.de(p).tirados += cuantos;
    }

    /// Fin de la partida: un resumen con una parte por jugador, y vuelta a empezar.
    pub fn fin_de_partida(&mut self, partida: f64) {
        let partes: Vec<String> = self
            .cuentas
            .values()
            .filter(|s| s.ticks > 0)
            .map(|s| {
                if s.atascos == 0 && s.tirados == 0 {
                    return format!("{}: sin atascos", s.nombre);
                }
                format!(
                    "{}: {} atascos, {} ms quieto en total, el peor {} ms, hasta {} pasos en un tick, {} ticks acelerado ({} %), {} pasos tirados",
                    s.nombre,
                    s.atascos,
                    s.quieto_ms,
                    s.peor_ms,
                    s.maximo,
                    s.acelerados,
                    redondo(f64::from(s.acelerados) * 100.0 / f64::from(s.ticks)),
                    s.tirados,
                )
            })
            .collect();
        self.cuentas.clear();
        if !partes.is_empty() {
            self.anotar(format!(
                "RESUMEN de la partida {partida} · {}",
                partes.join(" | ")
            ));
        }
    }

    /// Los renglones pendientes, para escribirlos.
    pub fn tomar(&mut self) -> Vec<String> {
        std::mem::take(&mut self.renglones)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_atasco_deja_su_renglon_y_sale_en_el_resumen() {
        let p = Estampa {
            id: "a",
            nombre: "Ana",
            x: 0.0,
            z: 0.0,
            vx: 4.0,
            vz: 0.0,
        };
        let mut t = Tirones::default();
        t.corrio(&p, 3, 3, 0, 9);
        for _ in 0..4 {
            t.vacio(&p);
        }
        t.corrio(&p, 4, 12, 8, 9);
        let uno = t.tomar();
        assert_eq!(uno.len(), 1);
        assert!(uno[0].contains("Ana · quieto 200 ms (iba a 4 m/s) · llegaron 12"));
        t.fin_de_partida(1.0);
        assert!(t.tomar()[0].contains("Ana: 1 atascos, 200 ms"));
        t.fin_de_partida(2.0);
        assert!(t.tomar().is_empty());
    }
}
