//! El servidor visto por el programa de escritorio (`desktop/server/serverProcess.js`), sin abrir nada en la red: con
//! `--panel` escribe su estado cada segundo por la salida estándar, y se cierra en orden cuando se cierra su entrada, que es
//! también lo que pasa si el programa se cae. Reemplaza el `process.parentPort` de `server/index.js`.

use crate::conexiones::Orden;
use crate::web::preguntar;
use serde_json::{json, Value};
use std::io::{sink, stdin, stdout, Write};
use std::sync::mpsc::Sender;
use std::time::Duration;
use tokio::sync::oneshot;

/// Así empieza una línea de estado: lo demás de la salida es el registro.
const PREFIJO: &str = "@estado";
const CADA: Duration = Duration::from_secs(1);

/// `buildStatus()`, con lo que contesta la sala.
pub fn resumen(sala: &Value) -> Value {
    let memoria = memory_stats::memory_stats().map_or(0, |m| m.physical_mem);
    let retraso = sala["tick"]["lateMs"]["p95"].as_f64().unwrap_or(0.0);
    json!({
        "type": "status",
        "phase": sala["phase"],
        "humans": sala["humans"],
        "bots": sala["bots"],
        // Aquí no hay bucle de eventos: lo que se atrasa es el tick
        "eventLoopP95Ms": (retraso * 10.0).round() / 10.0,
        "rssMb": (memoria as f64 / 1_048_576.0).round(),
    })
}

/// Escribe el estado cada segundo mientras corra el servidor.
pub async fn contar(sala: Sender<Orden>) {
    let mut reloj = tokio::time::interval(CADA);
    loop {
        reloj.tick().await;
        if let Ok(s) = preguntar(&sala).await {
            writeln!(stdout(), "{PREFIJO} {}", resumen(&s)).ok(); // (falla si el programa ya no está)
        }
    }
}

/// Espera a que se cierre la entrada estándar. La lee un hilo aparte: leerla se queda esperando.
pub async fn entrada_cerrada() {
    let (avisar, aviso) = oneshot::channel();
    std::thread::spawn(move || {
        std::io::copy(&mut stdin(), &mut sink()).ok();
        avisar.send(()).ok();
    });
    aviso.await.ok();
}
