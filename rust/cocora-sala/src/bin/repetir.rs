//! Repite una partida grabada en Node y compara el resumen de cada tick.
//!
//!   repetir <archivo.cocorarec.gz> [--traza <tick>] [--avisos <archivo>] [--estados <archivo>]
//!
//! Sale con 0 si todo coincide, con 1 si un tick difiere y con 2 si la grabación usa algo que esta sala no cubre.
//! `--traza` escribe el estado de ese tick (el mismo formato que `npm run repetir -- --traza`) y `--avisos`, una línea de
//! JSON por aviso: `[tick, para, nombre, datos]`, con las tablas binarias en hexadecimal. `--estados` no se detiene en la
//! primera diferencia y escribe el estado de todos los ticks, uno por línea: sirve para ver qué parte falla primero.

use cocora_bots::Navegacion;
use cocora_sala::grabacion::{Grabacion, Linea};
use cocora_sala::resumen::{filas, filas_con_bots, huella};
use cocora_sala::Sala;
use cocora_sim::mapa::MapaJugable;
use serde_json::{json, Value};
use std::path::Path;
use std::process::ExitCode;
use std::time::{Duration, Instant};

const DIFIERE: u8 = 1;
const NO_ENTRA: u8 = 2;

fn valor_de(args: &[String], opcion: &str) -> Option<String> {
    let i = args.iter().position(|a| a == opcion)?;
    args.get(i + 1).cloned()
}

fn en_hex(bytes: &[u8]) -> Value {
    Value::String(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// La malla del mapa que se juega, recién generado: lo que el servidor construye en otro hilo.
fn construir_malla(sala: &Sala) -> Result<Navegacion, String> {
    let mut mapa =
        MapaJugable::generar(sala.map_id, sala.seed).ok_or("la malla de un mapa que no está")?;
    Navegacion::construir(&mut mapa).ok_or("no se pudo construir la malla".into())
}

fn correr(args: &[String]) -> Result<u8, String> {
    let archivo = args.first().ok_or("uso: repetir <archivo.cocorarec.gz>")?;
    let traza: Option<f64> = match valor_de(args, "--traza") {
        Some(t) => Some(
            t.parse()
                .map_err(|_| format!("--traza {t}: no es un tick"))?,
        ),
        None => None,
    };
    let mut avisos = String::new();
    let estados = valor_de(args, "--estados");
    let mut todos = String::new();
    let g = Grabacion::leer(Path::new(archivo))?;
    let mut sala = Sala::nueva(g.cabecera.semilla, g.cabecera.empieza);
    if sala.semilla_siguiente != g.cabecera.semilla_siguiente {
        return Err("la sala no nace con la misma semilla de mapa".into());
    }
    let mut anterior = 0.0;
    let mut ticks = 0u32;
    let mut tardo = Duration::ZERO;
    let mut distinto = None;
    for linea in g.lineas {
        let tick = match linea {
            Linea::Entrada { ms, ev, id, datos } => {
                let antes = Instant::now();
                if let Err(e) = sala.entrada(&ev, id.as_deref(), &datos, ms) {
                    println!("la sala de Rust no cubre {e} (después del tick {anterior})");
                    return Ok(NO_ENTRA);
                }
                tardo += antes.elapsed();
                anterior + 1.0
            }
            Linea::Tick {
                t,
                ms,
                reloj,
                malla,
                manda,
                resumen,
            } => {
                if malla && sala.navegacion.is_none() {
                    sala.navegacion = Some(construir_malla(&sala)?);
                }
                let antes = Instant::now();
                sala.tick(ms, reloj, manda);
                tardo += antes.elapsed();
                ticks += 1;
                anterior = t;
                let estado = filas(&sala);
                if traza == Some(t) {
                    let destino = format!("{archivo}.rust.tick{t}.json");
                    let texto = serde_json::to_string_pretty(&filas_con_bots(&sala))
                        .map_err(|e| e.to_string())?;
                    std::fs::write(&destino, texto).map_err(|e| format!("{destino}: {e}"))?;
                    println!("estado del tick {t} en {destino}");
                }
                if estados.is_some() {
                    todos.push_str(&format!("{estado}\n"));
                }
                if distinto.is_none() && huella(&estado) != resumen {
                    distinto = Some(t);
                    println!("difiere desde el tick {t}");
                }
                t
            }
        };
        for a in sala.sacar_avisos() {
            let fila = json!([tick, a.para.texto(), a.nombre, a.con_binarios(en_hex)]);
            avisos.push_str(&format!("{fila}\n"));
        }
        // Con una diferencia ya no hay nada más que comparar, salvo que se pida el estado de un tick posterior
        if distinto.is_some() && estados.is_none() && traza.is_none_or(|t| t <= anterior) {
            break;
        }
    }
    for (destino, texto) in [(valor_de(args, "--avisos"), avisos), (estados, todos)] {
        if let Some(destino) = destino {
            std::fs::write(&destino, texto).map_err(|e| format!("{destino}: {e}"))?;
        }
    }
    if distinto.is_some() {
        return Ok(DIFIERE);
    }
    println!(
        "{ticks} ticks iguales; {:.3} ms por tick",
        tardo.as_secs_f64() * 1000.0 / f64::from(ticks.max(1))
    );
    Ok(0)
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match correr(&args) {
        Ok(codigo) => ExitCode::from(codigo),
        Err(e) => {
            eprintln!("{e}");
            ExitCode::from(NO_ENTRA)
        }
    }
}
