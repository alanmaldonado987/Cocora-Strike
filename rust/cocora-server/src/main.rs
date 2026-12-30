//! Servidor de partidas de CocoraStrike en Rust (docs/MIGRACION_RUST.md). Juega todos los modos en los cuatro mapas, y el
//! campo de pruebas, con el cliente de hoy.
//!
//! `archivos` (con `pagina` y `comprimidos`) y `web` son lo que se pide por HTTP, `red` recibe y limpia los mensajes, `canal` es el estado del mundo por UDP, `ritmo` es el hilo de la sala (`cocora-sala`), `conexiones` sabe quién es quién y
//! `mallas` arma el mapa y la navegación de los bots en otro hilo. `registro` guarda los errores en `logs/` y `red_local` da las
//! direcciones de este equipo. `entorno` lee el archivo `.env` y `estado` le cuenta a quien lo arrancó cómo va. `admin` es el panel `/admin` y `consola` guarda lo último que se escribió, para él. Con `--eco` abre en su lugar la sala de prueba de la
//! conexión, la de `test/rustSocket.test.js`. `cuentas` guarda las de los jugadores y `con_cuenta` sabe cuál es de quién en la sala. `vigia` avisa si `shared/` cambia en el disco. Las opciones están en `opciones`.

mod admin;
mod archivos;
mod canal;
mod comprimidos;
mod con_cuenta;
mod conexiones;
mod consola;
mod cuentas;
mod entorno;
mod entregas;
mod envio;
mod estado;
mod fichas;
mod informe;
mod limpieza;
mod mallas;
mod opciones;
mod pagina;
mod paquete;
mod red;
mod red_local;
mod registro;
mod ritmo;
mod sala_prueba;
mod salas;
mod vigia;
mod web;

use archivos::Archivos;
use axum::routing::get;
use axum::{Json, Router};
use canal::{Canal, Tarea};
use cocora_sala::grabacion::Grabador;
use cocora_sala::Sala;
use con_cuenta::ConCuenta;
use conexiones::{Conexiones, Orden, Reglas};
use consola::CONSOLA;
use cuentas::Cuentas;
use opciones::Opciones;
use red_local::Direccion;
use registro::Registro;
use serde_json::{json, Value};
use std::net::IpAddr;
use std::process::ExitCode;
use std::sync::atomic::AtomicBool;
use std::sync::mpsc::{channel, Sender};
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio::sync::oneshot;

/// `getLocalIPv4Addresses()`. Abierto solo a este equipo, ninguna.
fn direcciones_lan(direccion: IpAddr) -> Vec<Direccion> {
    if direccion.is_loopback() {
        return Vec::new();
    }
    red_local::direcciones()
}

/// Las cuentas de los jugadores. Que no se puedan abrir no es motivo para no jugar.
fn abrir_cuentas(o: &Opciones) -> Option<ConCuenta> {
    let archivo = o.raiz.join(o.cuentas_en.as_ref()?).join("cuentas.db");
    let abiertas = Cuentas::abrir(&archivo, conexiones::reloj).and_then(|c| Ok((c.cuantas()?, c)));
    match abiertas {
        Ok((n, cuentas)) => {
            CONSOLA.decir(&format!("[cuentas] {n} cuentas guardadas"));
            Some(ConCuenta::nueva(cuentas))
        }
        Err(e) => {
            CONSOLA.avisar(&format!(
                "[cuentas] no se pudo abrir la base de datos, se juega sin cuentas: {e}"
            ));
            None
        }
    }
}

/// Abre el hilo de la sala `n`. Devuelve por dónde hablarle.
fn abrir_sala(
    o: &Opciones,
    n: u32,
    red: Value,
    anotar: Arc<AtomicBool>,
    canal: Option<Canal>,
    viejo: Arc<AtomicBool>,
    registro: Arc<Registro>,
) -> Result<Sender<Orden>, String> {
    let mut azar = [0; 4];
    getrandom::fill(&mut azar).map_err(|e| format!("sin números al azar: {e}"))?;
    let semilla = o.semilla.unwrap_or(u32::from_le_bytes(azar));
    let sala = Sala::nueva(semilla, conexiones::reloj());
    // Solo se graba la sala 1
    let grabador = match o.grabar_en.as_ref().filter(|_| n == 1) {
        Some(carpeta) => {
            let fecha = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S");
            let g = Grabador::empezar(&o.raiz.join(carpeta), &fecha.to_string(), &sala, semilla)
                .map_err(|e| format!("no se puede grabar en {}: {e}", carpeta.display()))?;
            let ruta = g.ruta.display();
            CONSOLA.decir(&format!("[grabación] grabando la sesión en {ruta}"));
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
        anotar,
        canal,
        viejo,
        cuentas: abrir_cuentas(o),
    };
    let (ordenes, llegan) = channel();
    let entregar = ordenes.clone();
    let taller = mallas::abrir_taller(move |listo| {
        entregar.send(Orden::Listo(listo)).ok(); // (falla si el servidor se está cerrando)
    });
    let propias = ordenes.clone();
    // Cerrar una conexión desde el hilo de la sala lanza tareas: necesita saber en qué entorno
    let entorno = tokio::runtime::Handle::current();
    std::thread::Builder::new()
        .name(format!("sala {n}"))
        .spawn(move || {
            let _dentro = entorno.enter();
            let mut sala = Conexiones::nuevas(sala, reglas, taller, grabador);
            sala.registro = Some(registro);
            ritmo::correr(sala, &llegan, propias);
        })
        .map_err(|e| e.to_string())?;
    Ok(ordenes)
}

/// Espera Ctrl+C, el cierre del sistema o el de quien lo arrancó, y cierra bien la grabación.
async fn esperar_cierre(sala: Sender<Orden>, panel: bool) {
    tokio::select! {
        () = pedido_del_sistema() => {}
        () = estado::entrada_cerrada(), if panel => {}
    }
    let (responder, respuesta) = oneshot::channel();
    sala.send(Orden::Parar(responder)).ok();
    if let Ok(Some(ruta)) = respuesta.await {
        CONSOLA.decir(&format!("[grabación] guardada: {}", ruta.display()));
    }
}

async fn pedido_del_sistema() {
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
}

/// El canal UDP, si se pidió. Sin él se juega por el WebSocket: que no abra no es motivo para no arrancar.
async fn abrir_canal(o: &Opciones, puerto: u16) -> Option<(Canal, Tarea)> {
    if !o.canal {
        return None;
    }
    let abierto = Canal::abrir(o.direccion, puerto).await;
    if let Err(e) = &abierto {
        CONSOLA.decir(&format!(
            "canal UDP: no se pudo abrir el puerto {puerto} ({e}); se juega por WebSocket"
        ));
    }
    abierto.ok()
}

async fn arrancar(o: Opciones) -> Result<(), String> {
    let al_escuchar = |e| format!("no se pudo escuchar en {}:{}: {e}", o.direccion, o.puerto);
    let escucha = TcpListener::bind((o.direccion, o.puerto))
        .await
        .map_err(al_escuchar)?;
    let puerto = escucha.local_addr().map_err(al_escuchar)?.port();
    let (capa, io) = red::socket_io();
    let canal = abrir_canal(&o, puerto).await;
    if o.eco {
        sala_prueba::abrir(io, o.bytes_tick, canal);
        let rutas = Router::new().route("/health", get(async || Json(json!({ "status": "ok" }))));
        println!("escuchando en http://127.0.0.1:{puerto} (sala de prueba)");
        return red::servir(escucha, rutas.layer(capa))
            .await
            .map_err(|e| e.to_string());
    }
    let lan = direcciones_lan(o.direccion);
    let urls: Vec<String> = { lan.iter() }
        .map(|d| format!("http://{}:{puerto}", d.ip))
        .collect();
    let version = archivos::version_del_codigo(&o.raiz)
        .map_err(|e| format!("no se pudo leer el juego en {}: {e}", o.raiz.display()))?;
    let red = json!({
        "port": puerto, "lanUrls": urls, "publicUrl": o.direccion_publica, "buildId": version,
    });
    let registro = Arc::new(Registro::en(o.raiz.join(&o.registro_en)));
    registro.clone().anotar_panicos();
    let anotar = Arc::new(AtomicBool::new(o.anotar));
    let (canal, tarea) = canal.unzip();
    let hay_canal = canal.is_some();
    let viejo = Arc::new(AtomicBool::new(false));
    vigia::vigilar(o.raiz.clone(), viejo.clone());
    // La 1 es la de siempre, con el canal UDP; las demás se abren cuando alguien las pide
    let de_la_sala = |n: u32| {
        let mut red = red.clone();
        red["room"] = json!(n);
        red
    };
    let sala = abrir_sala(
        &o,
        1,
        de_la_sala(1),
        anotar.clone(),
        canal.clone(),
        viejo.clone(),
        registro.clone(),
    )?;
    if let Some(tarea) = tarea {
        let sala = sala.clone();
        tokio::spawn(tarea.correr(move |suceso| {
            sala.send(suceso.into()).ok(); // (falla si el servidor se está cerrando)
        }));
    }
    red::abrir_sala(
        &io,
        salas::espacio(1),
        sala.clone(),
        o.personas,
        o.proxy,
        canal,
    );
    let o = Arc::new(o);
    let abrir: salas::Abrir = {
        let (o, io, red) = (o.clone(), io.clone(), red.clone());
        let (anotar, viejo, registro) = (anotar.clone(), viejo.clone(), registro.clone());
        let entorno = tokio::runtime::Handle::current();
        Box::new(move |n| {
            let _dentro = entorno.enter();
            let mut red = red.clone();
            red["room"] = json!(n);
            let sala = abrir_sala(
                &o,
                n,
                red,
                anotar.clone(),
                None,
                viejo.clone(),
                registro.clone(),
            )?;
            red::abrir_sala(
                &io,
                salas::espacio(n),
                sala.clone(),
                o.personas,
                o.proxy,
                None,
            );
            Ok(sala)
        })
    };
    let abiertas = Arc::new(salas::Salas::nuevas(
        sala.clone(),
        o.salas,
        o.personas,
        abrir,
    ));
    let datos = admin::Datos::de(&o, puerto, lan, anotar);
    let hay_panel = o.admin.clave.is_some();
    let panel = admin::rutas(o.admin.clone(), datos, sala.clone());
    let rutas = web::rutas(
        Archivos::abrir(o.raiz.clone().into()),
        abiertas,
        web::Codigo { red, viejo },
        registro,
        o.proxy,
        panel,
        capa,
    );
    CONSOLA.decir("Batalla en el Cocora, servidor en Rust");
    CONSOLA.decir(&format!("escuchando en http://127.0.0.1:{puerto}"));
    if hay_canal {
        CONSOLA.decir(&format!("canal UDP: abierto en el puerto {puerto}"));
    }
    for url in &urls {
        CONSOLA.decir(&format!("en la red local: {url}"));
    }
    CONSOLA.decir(&if hay_panel {
        format!("administración: http://127.0.0.1:{puerto}/admin/")
    } else {
        "administración: desactivada (define ADMIN_PASSWORD)".to_string()
    });
    if o.panel {
        tokio::spawn(estado::contar(sala.clone()));
    }
    tokio::select! {
        r = red::servir(escucha, rutas) => r.map_err(|e| e.to_string()),
        () = esperar_cierre(sala, o.panel) => Ok(()),
    }
}

#[tokio::main]
async fn main() -> ExitCode {
    let argumentos: Vec<String> = std::env::args().skip(1).collect();
    let leidas = entorno::buscador(&opciones::raiz(&argumentos))
        .and_then(|entorno| opciones::leer(argumentos.into_iter(), entorno));
    let opciones = match leidas {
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
