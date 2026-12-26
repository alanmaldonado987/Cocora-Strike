//! Repite las partidas congeladas de `tests/data/partidas/`: en cada tick, el estado de la sala y los avisos deben ser los
//! que dio el servidor de Node cuando se grabaron, antes de borrarlo.
//!
//! Si una regla cambió a propósito, `repetir <archivo> --rehacer <salida>` las vuelve a guardar con la sala de hoy.

use cocora_sala::grabacion::Grabacion;
use cocora_sala::repeticion::{repetir, Diferencia};
use std::ops::ControlFlow;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Cada sala arma su mapa y su malla: más a la vez gastan memoria sin ir más rápido.
const A_LA_VEZ: usize = 8;

fn partidas() -> Vec<PathBuf> {
    let carpeta = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/partidas");
    let archivos = std::fs::read_dir(carpeta).unwrap();
    let mut rutas: Vec<PathBuf> = archivos.map(|a| a.unwrap().path()).collect();
    // Las más largas al final de la lista, que es por donde se empieza
    rutas.sort_by_key(|r| std::fs::metadata(r).unwrap().len());
    rutas
}

/// Qué pasó con la partida, si no salió igual.
fn revisar(archivo: &Path) -> Result<(), String> {
    let grabacion = Grabacion::leer(archivo)?;
    if grabacion.cortada {
        return Err("le falta el final".into());
    }
    let mut distinto = None;
    let r = repetir(grabacion, |paso| {
        let Some(que) = paso.difiere else {
            return ControlFlow::Continue(());
        };
        distinto = Some((que, paso.t));
        ControlFlow::Break(())
    })?;
    match distinto {
        Some((Diferencia::Estado, t)) => Err(format!("el estado difiere desde el tick {t}")),
        Some((Diferencia::Avisos, t)) => Err(format!("los avisos difieren desde el tick {t}")),
        None if r.ticks == 0 => Err("no tiene ticks".into()),
        None => Ok(()),
    }
}

#[test]
fn las_partidas_congeladas_salen_iguales() {
    let pendientes = Mutex::new(partidas());
    assert!(!pendientes.lock().unwrap().is_empty(), "no hay partidas");
    let fallas = Mutex::new(Vec::new());
    let hilos = std::thread::available_parallelism().map_or(1, usize::from);
    std::thread::scope(|s| {
        for _ in 0..hilos.min(A_LA_VEZ) {
            s.spawn(|| loop {
                let Some(archivo) = pendientes.lock().unwrap().pop() else {
                    break;
                };
                if let Err(e) = revisar(&archivo) {
                    let nombre = archivo.file_name().unwrap().to_string_lossy();
                    fallas.lock().unwrap().push(format!("{nombre}: {e}"));
                }
            });
        }
    });
    let mut fallas = fallas.into_inner().unwrap();
    fallas.sort();
    assert!(fallas.is_empty(), "\n{}", fallas.join("\n"));
}
