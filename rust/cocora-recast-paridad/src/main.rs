//! `cargo run --release -p cocora-recast-paridad -- escenas/<mapa>.bin.gz [...]`: compara cada escena y termina con
//! código 0 solo si ninguna tiene diferencias.

use cocora_recast_paridad::{comparar, leer_escena};
use std::process::ExitCode;

fn revisar(archivo: &str) -> Result<bool, String> {
    let datos = std::fs::read(archivo).map_err(|e| e.to_string())?;
    let escena = leer_escena(&datos)?;
    let inf = comparar(&escena);
    let malla = match inf.malla_distinta {
        None => "igual".to_string(),
        Some(byte) => format!("DISTINTA desde el byte {byte}"),
    };
    let multitud = match inf.paso_distinto {
        None => "iguales".to_string(),
        Some((paso, puesto)) => format!("DISTINTOS desde el paso {paso}, bot {puesto}"),
    };
    println!(
        "{archivo}: malla de {} bytes {malla} ({:.0} ms) · rutas distintas {} de {} · {} pasos con {} bots {multitud} \
         (mediana {:.3} ms, p99 {:.3} ms)",
        escena.malla.len(),
        inf.tiempo_malla.as_secs_f64() * 1e3,
        inf.rutas_distintas,
        escena.rutas.len(),
        escena.pasos.len(),
        escena.puestos,
        inf.cuantil(0.5).as_secs_f64() * 1e3,
        inf.cuantil(0.99).as_secs_f64() * 1e3,
    );
    Ok(inf.sin_diferencias())
}

fn main() -> ExitCode {
    let archivos: Vec<String> = std::env::args().skip(1).collect();
    if archivos.is_empty() {
        eprintln!("uso: cocora-recast-paridad <escena.bin.gz> [...]");
        return ExitCode::from(2);
    }
    let mut todo_igual = true;
    for archivo in &archivos {
        match revisar(archivo) {
            Ok(igual) => todo_igual &= igual,
            Err(e) => {
                eprintln!("{archivo}: {e}");
                return ExitCode::from(2);
            }
        }
    }
    if todo_igual {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
