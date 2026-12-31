//! Lo que el servidor contesta por HTTP además de los archivos (`server/index.js`): cómo va, la semilla del próximo mapa y
//! los errores que avisan los navegadores, que van al `registro` y a la consola.

use crate::archivos::{self, Archivos};
use crate::conexiones::Orden;
use crate::consola::CONSOLA;
use crate::red::{Cable, Proxy};
use crate::registro::{leer_aviso, Registro};
use crate::salas::{self, Salas};
use axum::body::Bytes;
use axum::extract::{ConnectInfo, DefaultBodyLimit, RawQuery, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{any, get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use socketioxide::layer::SocketIoLayer;
use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};
use tokio::sync::oneshot;

/// `MAX_PER_MINUTE`: avisos de error de una dirección.
const AVISOS_POR_MINUTO: u32 = 20;
const MAX_BYTES_AVISO: usize = 16 * 1024;
/// Lo que se le espera a la sala: ocupada armando un mapa, tarda; si se cerró, no contesta nunca.
const PLAZO_SALA: Duration = Duration::from_secs(2);
const MINUTO: Duration = Duration::from_secs(60);

type Recientes = Arc<Mutex<HashMap<IpAddr, (Instant, u32)>>>;

/// Lo mismo que recibe cada cliente en `network_info`.
pub struct Codigo {
    pub red: Value,
    /// `shared/` cambió en el disco (`vigia`).
    pub viejo: Arc<AtomicBool>,
}

#[derive(Clone)]
struct Estado {
    salas: Arc<Salas>,
    codigo: Arc<Codigo>,
    recientes: Recientes,
    registro: Arc<Registro>,
    proxy: Proxy,
}

/// Todas las direcciones, con la conexión de Socket.IO.
pub fn rutas(
    archivos: Archivos,
    salas: Arc<Salas>,
    codigo: Codigo,
    registro: Arc<Registro>,
    proxy: Proxy,
    admin: Router,
    conexion: SocketIoLayer,
) -> Router {
    let archivos = any(archivos::servir).with_state(Arc::new(archivos));
    let estado = Estado {
        salas,
        codigo: Arc::new(codigo),
        recientes: Recientes::default(),
        registro,
        proxy,
    };
    let avisar = post(error_de_navegador).layer(DefaultBodyLimit::max(MAX_BYTES_AVISO));
    let juego = Router::new()
        .route("/health", get(salud))
        .route("/api/next-seed", get(proxima_semilla))
        .route("/api/rooms", get(lista_de_salas).post(abrir_otra_sala))
        .route("/api/client-error", avisar)
        // Sin icono propio: el navegador lo pide igual
        .route("/favicon.ico", get(async || StatusCode::NO_CONTENT))
        .with_state(estado)
        .merge(admin)
        .fallback_service(archivos.clone())
        .layer(conexion);
    // La capa de Socket.IO atiende todo lo que empiece por /socket.io/: el archivo de su cliente va por fuera
    Router::new()
        .route("/socket.io/socket.io.js", archivos)
        .fallback_service(juego)
}

/// Cómo va la sala.
pub async fn preguntar(sala: &Sender<Orden>) -> Result<Value, StatusCode> {
    let (responder, respuesta) = oneshot::channel();
    sala.send(Orden::Pregunta(responder)).ok();
    let respuesta = tokio::time::timeout(PLAZO_SALA, respuesta).await;
    let respuesta = respuesta.map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
    respuesta.map_err(|_| StatusCode::SERVICE_UNAVAILABLE)
}

/// `/health`; con `?perf`, también cuánto duran y se atrasan los ticks de los últimos 60 s.
async fn salud(
    State(e): State<Estado>,
    RawQuery(consulta): RawQuery,
) -> Result<Json<Value>, StatusCode> {
    let s = preguntar(&primera(&e)?).await?;
    // Personas conectadas entre todas las salas: con alguna dentro, `npm run dev` no reinicia el servidor
    let abiertas = e.salas.todas();
    let mut personas = 0;
    for (_, sala) in &abiertas {
        personas += preguntar(sala).await?["humans"]
            .as_array()
            .map_or(0, Vec::len);
    }
    let Codigo { red, viejo } = &*e.codigo;
    let mut cuerpo = json!({
        "status": "ok", "phase": s["phase"], "players": s["players"], "botDifficulty": s["botDifficulty"],
        "lanUrls": red["lanUrls"], "publicUrl": red["publicUrl"], "buildId": red["buildId"],
        "staleCode": viejo.load(Ordering::Relaxed),
        "humans": personas, "rooms": abiertas.len(),
    });
    if consulta.is_some_and(|c| c.starts_with("perf")) {
        cuerpo["perf"] = json!({ "tick": s["tick"] });
    }
    Ok(Json(cuerpo))
}

fn primera(e: &Estado) -> Result<Sender<Orden>, StatusCode> {
    e.salas.una(1).ok_or(StatusCode::SERVICE_UNAVAILABLE)
}

async fn resumenes(salas: &Salas) -> Result<Vec<Value>, StatusCode> {
    let mut lista = Vec::new();
    for (n, sala) in salas.todas() {
        lista.push(salas::resumen(n, &preguntar(&sala).await?, salas.personas));
    }
    Ok(lista)
}

/// `GET /api/rooms`: fase, cuánta gente y mapa de cada una.
async fn lista_de_salas(State(e): State<Estado>) -> Result<impl IntoResponse, StatusCode> {
    let cuerpo = json!({ "max": e.salas.maximo, "rooms": resumenes(&e.salas).await? });
    Ok(([(CACHE_CONTROL, "no-store")], Json(cuerpo)))
}

/// `POST /api/rooms`: abre una sala y devuelve su número (409 si ya no caben más).
async fn abrir_otra_sala(State(e): State<Estado>) -> Result<(StatusCode, Json<Value>), StatusCode> {
    let maximo = e.salas.maximo;
    match e.salas.crear() {
        Ok(Some(id)) => {
            CONSOLA.decir(&format!("[sala {id}] abierta"));
            let lista = resumenes(&e.salas).await?;
            let cuerpo = json!({ "id": id, "max": maximo, "rooms": lista });
            Ok((StatusCode::OK, Json(cuerpo)))
        }
        Ok(None) => Ok((
            StatusCode::CONFLICT,
            Json(json!({ "error": "max", "max": maximo })),
        )),
        Err(error) => {
            CONSOLA.avisar(&format!("no se pudo abrir otra sala: {error}"));
            Err(StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

/// El cliente arma ese mapa al cargar, antes de que empiece la partida. `?sala=N`: el de esa sala (la 1 si no existe).
async fn proxima_semilla(
    State(e): State<Estado>,
    RawQuery(consulta): RawQuery,
) -> Result<Json<Value>, StatusCode> {
    let pedida = consulta.as_deref().and_then(salas::numero_pedido);
    let sala = match pedida.and_then(|n| e.salas.una(n)) {
        Some(sala) => sala,
        None => primera(&e)?,
    };
    let s = preguntar(&sala).await?;
    Ok(Json(json!({
        "seed": s["seed"], "mapId": s["mapId"], "timeOfDay": s["timeOfDay"], "cloudiness": s["cloudiness"],
    })))
}

/// `allow(ip)`
fn deja(recientes: &Recientes, ip: IpAddr) -> bool {
    let ahora = Instant::now();
    let mut recientes = recientes.lock().unwrap_or_else(PoisonError::into_inner);
    if recientes.len() > 200 {
        recientes.retain(|_, (desde, _)| ahora - *desde <= MINUTO);
    }
    let (desde, n) = recientes.entry(ip).or_insert((ahora, 0));
    if ahora - *desde > MINUTO {
        (*desde, *n) = (ahora, 0);
    }
    *n += 1;
    *n <= AVISOS_POR_MINUTO
}

async fn error_de_navegador(
    State(e): State<Estado>,
    ConnectInfo(cable): ConnectInfo<Cable>,
    cabeceras: HeaderMap,
    cuerpo: Result<Bytes, axum::extract::rejection::BytesRejection>,
) -> StatusCode {
    let ip = e.proxy.ip(cable.ip, &cabeceras);
    if !deja(&e.recientes, ip) {
        return StatusCode::TOO_MANY_REQUESTS;
    }
    let Ok(cuerpo) = cuerpo else {
        return StatusCode::PAYLOAD_TOO_LARGE;
    };
    let tipo = cabeceras.get(CONTENT_TYPE).and_then(|v| v.to_str().ok());
    let es_json = tipo.is_some_and(|t| t.starts_with("application/json"));
    let aviso = serde_json::from_slice::<Value>(&cuerpo).unwrap_or_default();
    match leer_aviso(&aviso, ip).filter(|_| es_json) {
        Some(aviso) => {
            e.registro.escribir(&aviso.texto);
            CONSOLA.decir(&aviso.linea);
            StatusCode::NO_CONTENT
        }
        None => StatusCode::BAD_REQUEST,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn una_sala_que_no_contesta_no_deja_esperando() {
        let (sala, llegan) = std::sync::mpsc::channel();
        let desde = Instant::now();
        assert!(preguntar(&sala).await.is_err(), "ocupada");
        assert!(desde.elapsed() < PLAZO_SALA * 2);
        drop(llegan);
        let desde = Instant::now();
        assert!(preguntar(&sala).await.is_err(), "cerrada");
        assert!(desde.elapsed() < PLAZO_SALA / 2);
    }
}
