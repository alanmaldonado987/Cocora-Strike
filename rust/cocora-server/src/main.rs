//! Servidor de partidas de CocoraStrike en Rust (fase 2 de docs/MIGRACION_RUST.md). Juega Resurgimiento en los dos
//! escenarios pequeños, con el cliente de hoy; el resto sigue en `server/index.js`.
//!
//! `archivos` y `web` son lo que se pide por HTTP, `red` recibe y limpia los mensajes, `ritmo` es el hilo de la sala (`cocora-sala`), `conexiones` sabe quién es quién y
//! `mallas` construye la navegación de los bots en otro hilo. `registro` guarda los errores en `logs/` y `red_local` da las
//! direcciones de este equipo. Con `--eco` abre en su lugar la sala de prueba de la
//! conexión, la de `test/rustSocket.test.js`. Las opciones están en `opciones`.

mod archivos;
mod conexiones;
mod envio;
mod fichas;
mod limpieza;
mod mallas;
mod opciones;
mod red;
mod red_local;
mod registro;
mod ritmo;
mod sala_prueba;
mod web;

use axum::routing::get;
use axum::{Json, Router};
use cocora_sala::grabacion::Grabador;
use cocora_sala::Sala;
use conexiones::{Conexiones, Orden, Reglas};
use opciones::Opciones;
use registro::Registro;
use serde_json::{json, Value};
use std::net::IpAddr;
use std::process::ExitCode;
use std::sync::mpsc::{channel, Sender};
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio::sync::oneshot;

/// `getLocalIPv4Addresses(port)`. Abierto solo a este equipo, ninguna.
fn direcciones_lan(direccion: IpAddr, puerto: u16) -> Vec<String> {
    if direccion.is_loopback() {
        return Vec::new();
    }
    let todas = red_local::direcciones().into_iter();
    todas.map(|ip| format!("http://{ip}:{puerto}")).collect()
}

/// Abre el hilo de la sala. Devuelve por dónde hablarle.
fn abrir_sala(o: &Opciones, red: Value) -> Result<Sender<Orden>, String> {
    let mut azar = [0; 4];
    getrandom::fill(&mut azar).map_err(|e| format!("sin números al azar: {e}"))?;
    let semilla = u32::from_le_bytes(azar);
    let sala = Sala::nueva(semilla, conexiones::reloj());
    let grabador = match &o.grabar_en {
        Some(carpeta) => {
            let fecha = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S");
            let g = Grabador::empezar(&o.raiz.join(carpeta), &fecha.to_string(), &sala, semilla)
                .map_err(|e| format!("no se puede grabar en {}: {e}", carpeta.display()))?;
            println!("[grabación] grabando la sesión en {}", g.ruta.display());
            Some(g)
        }
        None => None,
    };
    let reglas = Reglas {
        personas: o.personas,
        gracia: o.gracia,
        gracia_sala: o.gracia_sala,
        relevo_ficha: o.relevo_ficha,
        red,
        anotar: o.anotar,
    };
    let (ordenes, llegan) = channel();
    let entregar = ordenes.clone();
    let taller = mallas::abrir_taller(move |malla| {
        entregar.send(Orden::Malla(malla)).ok(); // (falla si el servidor se está cerrando)
    });
    let propias = ordenes.clone();
    // Cerrar una conexión desde el hilo de la sala lanza tareas: necesita saber en qué entorno
    let entorno = tokio::runtime::Handle::current();
    std::thread::Builder::new()
        .name("sala".into())
        .spawn(move || {
            let _dentro = entorno.enter();
            let sala = Conexiones::nuevas(sala, reglas, taller, grabador);
            ritmo::correr(sala, &llegan, propias);
        })
        .map_err(|e| e.to_string())?;
    Ok(ordenes)
}

/// Espera Ctrl+C (o el cierre del sistema) y cierra bien la grabación.
async fn esperar_cierre(sala: Sender<Orden>) {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut fin = signal(SignalKind::terminate()).expect("no se puede escuchar SIGTERM");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = fin.recv() => {}
        }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c().await.ok();
    let (responder, respuesta) = oneshot::channel();
    sala.send(Orden::Parar(responder)).ok();
    if let Ok(Some(ruta)) = respuesta.await {
        println!("[grabación] guardada: {}", ruta.display());
    }
}

async fn arrancar(o: Opciones) -> Result<(), String> {
    let al_escuchar = |e| format!("no se pudo escuchar en {}:{}: {e}", o.direccion, o.puerto);
    let escucha = TcpListener::bind((o.direccion, o.puerto))
        .await
        .map_err(al_escuchar)?;
    let puerto = escucha.local_addr().map_err(al_escuchar)?.port();
    let (capa, io) = red::socket_io();
    if o.eco {
        sala_prueba::abrir(io, o.bytes_tick);
        let rutas = Router::new().route("/health", get(async || Json(json!({ "status": "ok" }))));
        println!("escuchando en http://127.0.0.1:{puerto} (sala de prueba)");
        return red::servir(escucha, rutas.layer(capa))
            .await
            .map_err(|e| e.to_string());
    }
    let lan = direcciones_lan(o.direccion, puerto);
    let version = archivos::version_del_codigo(&o.raiz)
        .map_err(|e| format!("no se pudo leer el juego en {}: {e}", o.raiz.display()))?;
    let red = json!({
        "port": puerto, "lanUrls": lan, "publicUrl": o.direccion_publica, "buildId": version,
    });
    let registro = Arc::new(Registro::en(o.raiz.join(&o.registro_en)));
    registro.clone().anotar_panicos();
    let sala = abrir_sala(&o, red.clone())?;
    red::abrir_sala(&io, sala.clone(), o.personas);
    let rutas = web::rutas(o.raiz.into(), sala.clone(), red, registro, capa);
    println!("Batalla en el Cocora, servidor en Rust (solo Resurgimiento)");
    println!("escuchando en http://127.0.0.1:{puerto}");
    for url in &lan {
        println!("en la red local: {url}");
    }
    tokio::select! {
        r = red::servir(escucha, rutas) => r.map_err(|e| e.to_string()),
        () = esperar_cierre(sala) => Ok(()),
    }
}

#[tokio::main]
async fn main() -> ExitCode {
    let entorno = |k: &str| std::env::var(k).ok();
    let opciones = match opciones::leer(std::env::args().skip(1), entorno) {
        Ok(opciones) => opciones,
        Err(error) => {
            eprintln!("{error}\n{}", opciones::USO);
            return ExitCode::from(2);
        }
    };
    match arrancar(opciones).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
