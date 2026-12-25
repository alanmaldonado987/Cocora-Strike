//! El ritmo de los ticks (`server/room/tickScheduler.js`) y el hilo que es dueño de la sala: atiende lo que llega de la
//! red en su orden y corre cada tick a su hora. Nadie más toca la sala.

use crate::conexiones::{reloj, Conexiones, Orden};
use crate::consola::CONSOLA;
use cocora_sala::sala::TICK_MS;
use serde_json::{json, Value};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::thread;
use std::time::{Duration, Instant};

/// `TICK_EARLY_TOLERANCE_MS`: un disparo así de temprano ya cuenta como a su hora.
const ANTES_VALE: f64 = 4.0;
/// `MAX_CATCHUP_TICKS`: con más ticks debidos que estos fue una pausa larga, y se retoma desde ahora.
const MAX_SEGUIDOS: f64 = 4.0;
/// `size` de `createTickStats`: 60 s.
const MUESTRAS: usize = 1200;

#[derive(Debug, PartialEq)]
struct Debidos {
    ticks: u32,
    siguiente: f64,
    /// Hubo una pausa larga: la hora de los ticks vuelve a la del reloj.
    retoma: bool,
}

/// `dueTicks(now, nextAt, tickMs, earlyToleranceMs, maxCatchup)`, en milisegundos.
fn debidos(ahora: f64, siguiente: f64) -> Debidos {
    let atraso = ahora - siguiente + ANTES_VALE;
    if atraso < 0.0 {
        return Debidos {
            ticks: 0,
            siguiente,
            retoma: false,
        };
    }
    let ticks = (atraso / TICK_MS).floor() + 1.0;
    if ticks > MAX_SEGUIDOS {
        return Debidos {
            ticks: 1,
            siguiente: ahora + TICK_MS,
            retoma: true,
        };
    }
    Debidos {
        ticks: ticks as u32,
        siguiente: siguiente + ticks * TICK_MS,
        retoma: false,
    }
}

/// `createTickStats()`: cuánto tarda cada tick y con cuánto retraso empieza, para `/health?perf`.
#[derive(Default)]
struct Medidas {
    /// Duración y retraso (ms) de los últimos `MUESTRAS` ticks.
    muestras: Vec<[f64; 2]>,
    sigue: usize,
    recuperaciones: u32,
    pausas: u32,
    /// Desde que abrió el servidor: cuántos ticks, y la duración y el retraso más grandes (ms).
    ticks: u32,
    peor: [f64; 2],
}

impl Medidas {
    fn anotar(&mut self, duracion: f64, retraso: f64) {
        self.ticks += 1;
        self.peor = [self.peor[0].max(duracion), self.peor[1].max(retraso)];
        if self.muestras.len() < MUESTRAS {
            self.muestras.push([duracion, retraso]);
        } else {
            self.muestras[self.sigue] = [duracion, retraso];
            self.sigue = (self.sigue + 1) % MUESTRAS;
        }
    }

    fn json(&self) -> Value {
        let columna = |cual: usize| {
            let mut v: Vec<f64> = self.muestras.iter().map(|m| m[cual]).collect();
            v.sort_by(f64::total_cmp);
            let en = |p: f64| {
                let i = ((v.len() as f64 * p) as usize).min(v.len().saturating_sub(1));
                v.get(i).map_or(0.0, |x| (x * 100.0).round() / 100.0)
            };
            json!({ "p50": en(0.5), "p95": en(0.95), "p99": en(0.99), "max": en(1.0) })
        };
        json!({
            "samples": self.muestras.len(), "tickMs": columna(0), "lateMs": columna(1),
            "catchups": self.recuperaciones, "resyncs": self.pausas,
        })
    }

    /// Lo que se copia en el reporte de una sesión, al cerrar el servidor.
    fn resumen(&self) -> String {
        let [duracion, retraso] = self.peor;
        format!(
            "[ticks] {}: el más largo, {duracion:.1} ms; el más atrasado, {retraso:.1} ms; pausas: {}",
            self.ticks, self.pausas
        )
    }
}

/// Manda `Orden::Hora` a la hora que se le pida. Va en su propio hilo porque `thread::sleep` es exacto en Windows y la
/// espera de un canal no: redondea a 15,6 ms.
fn abrir_despertador(ordenes: Sender<Orden>) -> Sender<Instant> {
    let (pedir, horas) = channel::<Instant>();
    thread::Builder::new()
        .name("despertador".into())
        .spawn(move || {
            for hora in horas {
                thread::sleep(hora.saturating_duration_since(Instant::now()));
                if ordenes.send(Orden::Hora).is_err() {
                    return;
                }
            }
        })
        .expect("no se pudo abrir el hilo del despertador");
    pedir
}

/// Atiende la sala hasta que llegue `Orden::Parar`. `runScheduledTicks()` de `server/gameRoom.js`.
pub fn correr(mut sala: Conexiones, ordenes: &Receiver<Orden>, propias: Sender<Orden>) {
    let inicio = Instant::now();
    let ms = || inicio.elapsed().as_secs_f64() * 1000.0;
    let despertador = abrir_despertador(propias);
    let despertar = |a: f64| {
        let hora = inicio + Duration::from_secs_f64(a / 1000.0);
        despertador.send(hora).expect("el despertador se cerró");
    };
    let mut medidas = Medidas::default();
    // `_tickClockMs`: la hora de los ticks, que avanza justo TICK_MS en cada uno
    let mut hora = reloj();
    let mut siguiente = ms() + TICK_MS;
    despertar(siguiente);
    for orden in ordenes {
        match orden {
            Orden::Hora => {
                let ahora = ms();
                let toca = debidos(ahora, siguiente);
                if toca.retoma {
                    hora = reloj() - TICK_MS;
                    medidas.pausas += 1;
                }
                let retraso = if toca.retoma { 0.0 } else { ahora - siguiente };
                medidas.recuperaciones += u32::from(toca.ticks > 1);
                siguiente = toca.siguiente;
                for i in 0..toca.ticks {
                    hora += TICK_MS;
                    let empieza = ms();
                    // Tras un atasco, solo el último manda: las demás instantáneas saldrían juntas
                    sala.tick(hora, i + 1 == toca.ticks);
                    if i == 0 {
                        medidas.anotar(ms() - empieza, retraso.max(0.0));
                    }
                }
                despertar(siguiente);
            }
            Orden::Pregunta(responder) => {
                let mut estado = sala.estado();
                estado["tick"] = medidas.json();
                responder.send(estado).ok(); // (falla si quien preguntó ya se fue)
            }
            Orden::Parar(responder) => {
                CONSOLA.decir(&medidas.resumen());
                responder.send(sala.cerrar()).ok();
                return;
            }
            otra => sala.atender(otra),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn toca(ticks: u32, siguiente: f64, retoma: bool) -> Debidos {
        Debidos {
            ticks,
            siguiente,
            retoma,
        }
    }

    /// Los casos de `test/tickScheduler.test.js`.
    #[test]
    fn cuantos_ticks_tocan() {
        assert_eq!(debidos(1000.0, 1000.0), toca(1, 1050.0, false));
        assert_eq!(debidos(997.0, 1000.0), toca(1, 1050.0, false), "tolerancia");
        assert_eq!(debidos(990.0, 1000.0), toca(0, 1000.0, false));
        assert_eq!(
            debidos(1012.0, 1000.0),
            toca(1, 1050.0, false),
            "el retraso no se arrastra"
        );
        assert_eq!(debidos(1120.0, 1000.0), toca(3, 1150.0, false));
        assert_eq!(
            debidos(1400.0, 1000.0),
            toca(1, 1450.0, true),
            "pausa larga"
        );
    }

    #[test]
    fn las_medidas_guardan_los_ultimos_60_segundos() {
        let mut m = Medidas::default();
        assert_eq!(m.json()["samples"], 0);
        m.anotar(99.0, 99.0);
        for i in 0..MUESTRAS {
            m.anotar(i as f64, 1.0);
        }
        let v = m.json();
        assert_eq!(v["samples"], MUESTRAS);
        assert_eq!(v["tickMs"]["max"], 1199.0, "la primera ya salió");
        assert_eq!(v["tickMs"]["p50"], 600.0);
        assert_eq!(v["lateMs"]["max"], 1.0);
        let resumen = "[ticks] 1201: el más largo, 1199.0 ms; el más atrasado, 99.0 ms; pausas: 0";
        assert_eq!(m.resumen(), resumen, "el de toda la sesión no olvida");
    }
}
