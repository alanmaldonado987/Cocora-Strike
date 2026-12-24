//! Repite la bitácora que llega por la entrada estándar (`tools/replay/simLog.mjs`, `npm run repetir:rust -- --nativo`).
//! Imprime `{"mapas":N,"pasos":N}` si todo es igual; si no, dice por qué en la salida de errores y sale con 1.

use cocora_sim::bitacora::repetir;
use std::io::{stdin, BufReader};
use std::process::ExitCode;

fn main() -> ExitCode {
    match repetir(&mut BufReader::with_capacity(1 << 16, stdin().lock())) {
        Ok(r) => {
            println!("{{\"mapas\":{},\"pasos\":{}}}", r.mapas, r.pasos);
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
