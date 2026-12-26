//! Repite una partida grabada y compara el resumen de cada tick.
//!
//!   repetir <archivo.cocorarec.gz> [--traza <tick>] [--avisos <archivo>] [--estados <archivo>]
//!   repetir <archivo.cocorarec.gz> --rehacer <salida>
//!
//! Sale con 0 si todo coincide, con 1 si un tick difiere y con 2 si la grabación usa algo que esta sala no cubre.
//! `--traza` escribe el estado de ese tick y `--avisos`, una línea de
//! JSON por aviso: `[tick, para, nombre, datos]`, con las tablas binarias en hexadecimal. `--estados` no se detiene en la
//! primera diferencia y escribe el estado de todos los ticks, uno por línea: sirve para ver qué parte falla primero.
//! `--rehacer` guarda la partida congelada con lo que responde hoy la sala, cuando una regla cambió a propósito.

use cocora_sala::aviso::Aviso;
use cocora_sala::grabacion::Grabacion;
use cocora_sala::repeticion::{rehacer, repetir, Diferencia, Paso};
use cocora_sala::resumen::filas_con_bots;
use serde_json::{json, Value};
use std::ops::ControlFlow;
use std::path::Path;
use std::process::ExitCode;

const DIFIERE: u8 = 1;
const NO_ENTRA: u8 = 2;

fn valor_de(args: &[String], opcion: &str) -> Option<String> {
    let i = args.iter().position(|a| a == opcion)?;
    args.get(i + 1).cloned()
}

fn en_hex(bytes: &[u8]) -> Value {
    Value::String(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn correr(args: &[String]) -> Result<u8, String> {
    let archivo = args.first().ok_or("uso: repetir <archivo.cocorarec.gz>")?;
    if let Some(salida) = valor_de(args, "--rehacer") {
        let cambiaron = rehacer(Path::new(archivo), Path::new(&salida))?;
        println!("{cambiaron} ticks cambiaron; en {salida}");
        return Ok(0);
    }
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
    let mut distinto = false;
    let mut error = None;
    let mut anotar = |tick: f64, lista: &[Aviso]| {
        for a in lista {
            let fila = json!([tick, a.para.texto(), a.nombre, a.con_binarios(en_hex)]);
            avisos.push_str(&format!("{fila}\n"));
        }
    };
    let mut ultimo = 0.0;
    let grabacion = Grabacion::leer(Path::new(archivo))?;
    if grabacion.cortada {
        println!("a la grabación le falta el final: se repite hasta donde llega");
    }
    let r = repetir(grabacion, |paso| {
        ultimo = paso.t;
        if traza == Some(paso.t) {
            error = escribir_estado(archivo, &paso).err();
        }
        if estados.is_some() {
            todos.push_str(&format!("{}\n", paso.estado));
        }
        if let (false, Some(d)) = (distinto, paso.difiere) {
            distinto = true;
            let que = if d == Diferencia::Avisos {
                " en los avisos"
            } else {
                ""
            };
            println!("difiere{que} desde el tick {}", paso.t);
        }
        anotar(paso.t, &paso.avisos);
        // Con una diferencia ya no hay nada más que comparar, salvo que se pida el estado de un tick posterior
        let falta = estados.is_some() || traza.is_some_and(|t| t > paso.t);
        if distinto && !falta {
            return ControlFlow::Break(());
        }
        ControlFlow::Continue(())
    });
    let r = match r {
        Ok(r) => r,
        Err(e) => {
            println!("{e}");
            return Ok(NO_ENTRA);
        }
    };
    if let Some(e) = error {
        return Err(e);
    }
    anotar(ultimo + 1.0, &r.sobrantes);
    for (destino, texto) in [(valor_de(args, "--avisos"), avisos), (estados, todos)] {
        if let Some(destino) = destino {
            std::fs::write(&destino, texto).map_err(|e| format!("{destino}: {e}"))?;
        }
    }
    if distinto {
        return Ok(DIFIERE);
    }
    println!(
        "{} ticks iguales; {:.3} ms por tick",
        r.ticks,
        r.tardo.as_secs_f64() * 1000.0 / f64::from(r.ticks.max(1))
    );
    Ok(0)
}

/// El estado del tick, con lo que recuerda cada bot, junto a la grabación.
fn escribir_estado(archivo: &str, paso: &Paso) -> Result<(), String> {
    let destino = format!("{archivo}.rust.tick{}.json", paso.t);
    let texto =
        serde_json::to_string_pretty(&filas_con_bots(paso.sala)).map_err(|e| e.to_string())?;
    std::fs::write(&destino, texto).map_err(|e| format!("{destino}: {e}"))?;
    println!("estado del tick {} en {destino}", paso.t);
    Ok(())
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
