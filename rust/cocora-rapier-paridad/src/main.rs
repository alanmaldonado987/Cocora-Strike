//! `cargo run --release -p cocora-rapier-paridad -- escenas/<mapa>.bin.gz [...]`: compara cada escena y termina con
//! código 0 solo si ninguna tiene diferencias.

use cocora_rapier_paridad::{comparar, leer_escena};
use std::process::ExitCode;
use std::time::Instant;

fn main() -> ExitCode {
    let archivos: Vec<String> = std::env::args().skip(1).collect();
    if archivos.is_empty() {
        eprintln!("uso: cocora-rapier-paridad <escena.bin.gz> [...]");
        return ExitCode::from(2);
    }
    let mut todo_igual = true;
    for archivo in &archivos {
        let t0 = Instant::now();
        let datos = match std::fs::read(archivo) {
            Ok(d) => d,
            Err(e) => {
                eprintln!("{archivo}: {e}");
                return ExitCode::from(2);
            }
        };
        let escena = match leer_escena(&datos) {
            Ok(e) => e,
            Err(e) => {
                eprintln!("{archivo}: {e}");
                return ExitCode::from(2);
            }
        };
        let inf = comparar(&escena);
        todo_igual &= inf.sin_diferencias();
        println!(
            "{archivo}: {} colliders, {} rayos ({} con impacto) · idénticos {} · otro collider {} · empates {} · \
             impacto sí/no {} · otra distancia {} (máx {} ULP) · otra normal {} · {:.1} s",
            escena.colliders.len(),
            inf.rayos,
            inf.con_impacto,
            inf.identicos,
            inf.otro_collider,
            inf.empates,
            inf.impacto_distinto,
            inf.otra_distancia,
            inf.max_ulp_distancia,
            inf.otra_normal,
            t0.elapsed().as_secs_f64()
        );
    }
    if todo_igual {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
