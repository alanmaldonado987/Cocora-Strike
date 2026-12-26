//! Las grabaciones (`server/recording/matchRecorder.js`): un `.cocorarec.gz` con una línea de JSON por entrada y por tick.
//! `Grabador` las escribe y `Grabacion` las lee, también las que congeló el servidor de Node.

use crate::resumen::resumen;
use crate::sala::Sala;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use serde_json::{json, Value};
use std::fs::File;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

/// `RECORDING_VERSION`
pub const VERSION: f64 = 5.0;

#[derive(Clone, Debug)]
pub struct Cabecera {
    pub semilla: u32,
    /// La semilla de la próxima partida al empezar a grabar: comprueba que la sala nace igual.
    pub semilla_siguiente: f64,
    pub empieza: f64,
}

#[derive(Clone, Debug)]
pub enum Linea {
    Entrada {
        ms: f64,
        ev: String,
        id: Option<String>,
        datos: Value,
    },
    Tick {
        t: f64,
        ms: f64,
        /// `_tickClockMs`
        reloj: Option<f64>,
        /// Si la malla de los bots ya estaba lista.
        malla: bool,
        /// `_emitWorldTick`: si le toca mandar la instantánea (tras un atasco, solo al último de los ticks seguidos).
        manda: bool,
        resumen: String,
        /// La huella de los avisos (`av`), que solo traen las partidas congeladas.
        avisos: Option<String>,
    },
}

#[derive(Clone, Debug)]
pub struct Grabacion {
    pub cabecera: Cabecera,
    pub lineas: Vec<Linea>,
    /// `truncated`: le falta el final (el servidor se cerró de golpe) o lo que sigue a una línea ilegible.
    pub cortada: bool,
}

fn numero(v: &Value, k: &str) -> Result<f64, String> {
    v[k].as_f64().ok_or_else(|| format!("falta «{k}» en {v}"))
}

fn texto(v: &Value, k: &str) -> Result<String, String> {
    let s = v[k].as_str().ok_or_else(|| format!("falta «{k}» en {v}"))?;
    Ok(s.to_string())
}

fn cabecera(v: &Value) -> Result<Cabecera, String> {
    let version = numero(v, "v")?;
    if version != VERSION {
        return Err(format!(
            "la grabación es de la versión {version} y se espera la {VERSION}"
        ));
    }
    if v["physics"] != "rapier" {
        return Err("la grabación no usó Rapier: sus rayos no tienen puerto".into());
    }
    if v["seed"].is_null() {
        return Err("la grabación no trae la semilla del azar".into());
    }
    Ok(Cabecera {
        semilla: cocora_math::js::to_uint32(numero(v, "seed")?),
        semilla_siguiente: numero(v, "nextSeed")?,
        empieza: numero(v, "startMs")?,
    })
}

/// Las líneas de JSON de una grabación, sin leerlas, y si al gzip le falta el cierre.
pub fn leer_lineas(archivo: &Path) -> Result<(Vec<String>, bool), String> {
    let error = |e: std::io::Error| format!("{}: {e}", archivo.display());
    let mut todo = Vec::new();
    let mut gzip = GzDecoder::new(File::open(archivo).map_err(error)?);
    let sin_cierre = match gzip.read_to_end(&mut todo) {
        Ok(_) => false,
        // Lo que alcanzó a leer queda en `todo`
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => true,
        Err(e) => return Err(error(e)),
    };
    let todo = String::from_utf8_lossy(&todo);
    let lineas = todo.lines().filter(|l| !l.is_empty());
    Ok((lineas.map(str::to_string).collect(), sin_cierre))
}

impl Grabacion {
    pub fn leer(archivo: &Path) -> Result<Grabacion, String> {
        let (lineas, mut cortada) = leer_lineas(archivo)?;
        let mut filas = { lineas.iter() }.map(|l| serde_json::from_str::<Value>(l));
        let primera = filas.next().ok_or("la grabación está vacía")?;
        let primera = primera.map_err(|e| e.to_string())?;
        let cabecera = cabecera(&primera)?;
        let mut lineas = Vec::new();
        for fila in filas {
            let Ok(mut v) = fila else {
                cortada = true; // a medias (la última) o dañada
                break;
            };
            match v["k"].as_str() {
                Some("i") => lineas.push(Linea::Entrada {
                    ms: numero(&v, "ms")?,
                    ev: texto(&v, "ev")?,
                    id: v["id"].as_str().map(str::to_string),
                    datos: v["d"].take(),
                }),
                Some("t") => lineas.push(Linea::Tick {
                    t: numero(&v, "t")?,
                    ms: numero(&v, "ms")?,
                    reloj: v["tt"].as_f64(),
                    malla: v["nav"].as_bool().unwrap_or(false),
                    manda: v["em"]
                        .as_bool()
                        .ok_or_else(|| format!("falta «em» en {v}"))?,
                    resumen: texto(&v, "dg")?,
                    avisos: v["av"].as_str().map(str::to_string),
                }),
                _ => {}
            }
        }
        Ok(Grabacion {
            cabecera,
            lineas,
            cortada,
        })
    }
}

/// `FLUSH_MS`: cada cuánto se vacía el gzip al disco. Si el servidor se cae, se pierde como mucho esto.
const CADA_VACIADO: Duration = Duration::from_secs(5);

/// `MatchRecorder`. Escribe en otro hilo: el disco no detiene la partida, y si falla se avisa una vez y se deja de grabar.
pub struct Grabador {
    pub ruta: PathBuf,
    lineas: Sender<String>,
    hilo: JoinHandle<io::Result<()>>,
    ticks: f64,
}

impl Grabador {
    /// `startRecording(dir, opts)`, con la sala recién creada con `semilla`. `fecha`: con la que empieza el nombre del
    /// archivo (`stamp()`).
    pub fn empezar(carpeta: &Path, fecha: &str, sala: &Sala, semilla: u32) -> io::Result<Grabador> {
        std::fs::create_dir_all(carpeta)?;
        let nombre = format!("{fecha}_{}.cocorarec.gz", sala.mapa_siguiente);
        let ruta = carpeta.join(nombre);
        let gzip = GzEncoder::new(File::create_new(&ruta)?, Compression::default());
        let (lineas, llegan) = channel();
        let hilo = std::thread::Builder::new()
            .name("grabacion".into())
            .spawn(move || escribir(gzip, &llegan))?;
        let grabador = Grabador {
            ruta,
            lineas,
            hilo,
            ticks: 0.0,
        };
        grabador.anotar(&json!({
            "k": "h", "v": VERSION, "seed": semilla, "nextSeed": sala.semilla_siguiente,
            "nextMapId": sala.mapa_siguiente, "startMs": sala.ahora, "physics": "rapier", "nav": true,
        }));
        Ok(grabador)
    }

    fn anotar(&self, linea: &Value) {
        // (falla si el hilo ya paró por un error de disco, que él mismo avisó)
        self.lineas.send(linea.to_string()).ok();
    }

    /// `input(ev, playerId, data, ms)`: una entrada, justo antes de aplicarla.
    pub fn entrada(&self, ev: &str, id: &str, datos: &Value, ms: f64) {
        self.anotar(
            &json!({ "k": "i", "t": self.ticks, "ms": ms, "ev": ev, "id": id, "d": datos }),
        );
    }

    /// `tick(ms, tickTime, navReady, emits, digest)`: el tick que acaba de correr.
    pub fn tick(&mut self, sala: &Sala, reloj: f64, manda: bool) {
        self.ticks += 1.0;
        self.anotar(&json!({
            "k": "t", "t": self.ticks, "ms": sala.ahora, "tt": reloj, "nav": sala.navegacion.is_some(),
            "em": manda, "dg": resumen(sala),
        }));
    }

    /// `close()`: su ruta, o `None` si el disco falló.
    pub fn cerrar(self) -> Option<PathBuf> {
        drop(self.lineas);
        matches!(self.hilo.join(), Ok(Ok(()))).then_some(self.ruta)
    }
}

fn escribir(mut gzip: GzEncoder<File>, lineas: &Receiver<String>) -> io::Result<()> {
    let r = escribir_todo(&mut gzip, lineas).and_then(|()| gzip.finish().map(drop));
    if let Err(e) = &r {
        eprintln!("[grabación] se deja de grabar: {e}");
    }
    r
}

fn escribir_todo(gzip: &mut GzEncoder<File>, lineas: &Receiver<String>) -> io::Result<()> {
    let mut vaciar = Instant::now() + CADA_VACIADO;
    loop {
        match lineas.recv_timeout(vaciar.saturating_duration_since(Instant::now())) {
            Ok(linea) => writeln!(gzip, "{linea}")?,
            Err(RecvTimeoutError::Timeout) => {
                gzip.flush()?;
                vaciar = Instant::now() + CADA_VACIADO;
            }
            Err(RecvTimeoutError::Disconnected) => return Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lo_que_se_graba_se_lee_igual() {
        let carpeta = std::env::temp_dir().join(format!("cocora-graba-{}", std::process::id()));
        let mut sala = Sala::nueva(7, 1_766_600_000_000.0);
        let mut g = Grabador::empezar(&carpeta, "2026-12-24_08-00-00", &sala, 7).unwrap();
        g.entrada("op:join", "h1", &json!({ "name": "Ana" }), sala.ahora);
        sala.entrada("op:join", Some("h1"), &json!({ "name": "Ana" }), sala.ahora)
            .unwrap();
        sala.tick(sala.ahora + 50.0, Some(sala.ahora + 50.0), false);
        g.tick(&sala, sala.ahora, false);
        let esperado = resumen(&sala);
        let ruta = g.cerrar().unwrap();
        let leida = Grabacion::leer(&ruta).unwrap();
        std::fs::remove_file(&ruta).unwrap();
        std::fs::remove_dir(&carpeta).unwrap();
        assert_eq!(leida.cabecera.semilla, 7);
        assert_eq!(leida.cabecera.semilla_siguiente, sala.semilla_siguiente);
        let [Linea::Entrada { ev, id, datos, .. }, Linea::Tick {
            t, manda, resumen, ..
        }] = &leida.lineas[..]
        else {
            panic!("{:?}", leida.lineas);
        };
        assert_eq!((ev.as_str(), id.as_deref()), ("op:join", Some("h1")));
        assert_eq!(datos["name"], "Ana");
        assert_eq!((*t, *manda), (1.0, false));
        assert_eq!(*resumen, esperado);
    }

    /// Los casos que probaba `test/replayMatch.test.js`.
    #[test]
    fn una_cortada_o_con_una_linea_ilegible_se_lee_hasta_ahi() {
        let carpeta = std::env::temp_dir().join(format!("cocora-corta-{}", std::process::id()));
        std::fs::create_dir_all(&carpeta).unwrap();
        let archivo = carpeta.join("una.cocorarec.gz");
        let mut filas = vec![json!({
            "k": "h", "v": VERSION, "seed": 1, "nextSeed": 2, "startMs": 0, "physics": "rapier",
        })
        .to_string()];
        for t in 1..=400 {
            let tick =
                json!({ "k": "t", "t": t, "ms": t * 50, "em": true, "dg": format!("{t:08x}") });
            filas.push(tick.to_string());
        }
        let gzip = |filas: &[String]| {
            let mut g = GzEncoder::new(Vec::new(), Compression::default());
            writeln!(g, "{}", filas.join("\n")).unwrap();
            g.finish().unwrap()
        };
        let leer = |bytes: &[u8]| {
            std::fs::write(&archivo, bytes).unwrap();
            let g = Grabacion::leer(&archivo).unwrap();
            (g.lineas.len(), g.cortada)
        };
        let entera = gzip(&filas);
        assert_eq!(leer(&entera), (400, false));
        assert_eq!(leer(&entera[..entera.len() - 8]), (400, true), "sin cierre");
        let (ticks, cortada) = leer(&entera[..entera.len() / 2]);
        assert!(cortada && 0 < ticks && ticks < 400, "a la mitad: {ticks}");
        filas[101].truncate(20);
        assert_eq!(leer(&gzip(&filas)), (100, true), "ilegible");
        std::fs::remove_file(&archivo).unwrap();
        std::fs::remove_dir(&carpeta).unwrap();
    }
}
