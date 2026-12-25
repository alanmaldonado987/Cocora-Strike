//! El panel de administración, `/admin` (`server/adminWeb.js`): las mismas páginas de `server/admin/`, con quién juega, la
//! consola y el registro de entradas. Sin `ADMIN_PASSWORD` no existe.
//!
//! La cookie de la sesión es `HttpOnly` y `SameSite=Strict` (y `Secure` con HTTPS), la contraseña se compara por su resumen,
//! los intentos se limitan por dirección y los cambios solo se aceptan como JSON.

use crate::conexiones::{reloj, Orden};
use crate::consola::CONSOLA;
use crate::limpieza::numero_a_texto;
use crate::opciones::Opciones;
use crate::red::{Cable, Proxy};
use crate::red_local::{ip_permitida, Direccion};
use crate::web::preguntar;
use axum::body::Bytes;
use axum::extract::rejection::{BytesRejection, FormRejection};
use axum::extract::{ConnectInfo, DefaultBodyLimit, Form, Query, Request, State};
use axum::http::header::{
    CACHE_CONTROL, CONTENT_SECURITY_POLICY, CONTENT_TYPE, COOKIE, LOCATION, REFERRER_POLICY,
    SET_COOKIE, X_CONTENT_TYPE_OPTIONS, X_FRAME_OPTIONS,
};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::middleware::{from_fn_with_state, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::{Json, Router};
use base64::prelude::{Engine, BASE64_URL_SAFE_NO_PAD};
use chrono::Utc;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fmt;
use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

const GALLETA: &str = "cocora_admin";
/// `LOGIN_WINDOW_MS`
const VENTANA_INTENTOS: Duration = Duration::from_secs(10 * 60);
/// `LOGIN_MAX_TRIES`
const MAX_INTENTOS: u32 = 8;
const MAX_BYTES: usize = 4 * 1024;
/// 256 bits al azar.
const BYTES_FICHA: usize = 32;
const PLAZO_IP_PUBLICA: Duration = Duration::from_secs(6);
const CONSULTA_IP: &str = "https://api.ipify.org?format=json";
const SEGURIDAD: &str = "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'";
/// Las páginas de `server/admin/` y su tipo. Lo que no está aquí no se sirve.
const PAGINAS: [(&str, &str); 6] = [
    ("index.html", HTML),
    ("login.html", HTML),
    ("panel.css", CSS),
    ("ui.css", CSS),
    ("panel.js", JS),
    ("web.js", JS),
];
const HTML: &str = "text/html; charset=utf-8";
const CSS: &str = "text/css; charset=utf-8";
const JS: &str = "application/javascript; charset=utf-8";
const TEXTO: &str = "text/plain; charset=utf-8";

/// Una contraseña. No se puede escribir en ningún lado por accidente.
#[derive(PartialEq)]
pub struct Clave(String);

impl Clave {
    pub fn nueva(clave: String) -> Self {
        Self(clave)
    }

    /// `safeEqual(a, b)`: sobre el resumen, para no decir su largo, y sin parar en la primera letra distinta.
    fn es(&self, otra: &str) -> bool {
        iguales(&self.0, otra)
    }
}

impl fmt::Debug for Clave {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("(oculta)")
    }
}

fn iguales(a: &str, b: &str) -> bool {
    let (a, b) = (Sha256::digest(a), Sha256::digest(b));
    let distintos = a.iter().zip(&b).fold(0, |d, (a, b)| d | (a ^ b));
    distintos == 0
}

/// `adminConfigFromEnv(env)`
#[derive(Debug, PartialEq)]
pub struct Acceso {
    /// `None`: no hay panel.
    pub clave: Option<Clave>,
    pub usuario: String,
    /// `allowedIps`: vacía, cualquiera que tenga la contraseña.
    pub permitidas: Vec<String>,
    pub sesion: Duration,
}

/// Lo que el panel enseña de cómo se abrió el servidor.
pub struct Datos {
    pub puerto: u16,
    pub escucha: IpAddr,
    pub publica: Option<String>,
    pub lan: Vec<Direccion>,
    pub proxy: Proxy,
    /// `LOG_CONNECTIONS`: se cambia desde el panel.
    pub anotar: Arc<AtomicBool>,
    pub abierto: f64,
    /// `server/admin/`
    pub carpeta: PathBuf,
}

impl Datos {
    pub fn de(o: &Opciones, puerto: u16, lan: Vec<Direccion>, anotar: Arc<AtomicBool>) -> Self {
        Self {
            puerto,
            escucha: o.direccion,
            publica: o.direccion_publica.clone(),
            lan,
            proxy: o.proxy,
            anotar,
            abierto: reloj(),
            carpeta: o.raiz.join("server/admin"),
        }
    }
}

struct Intentos {
    cuantos: u32,
    hasta: Instant,
}

struct Panel {
    acceso: Acceso,
    datos: Datos,
    sala: Sender<Orden>,
    /// Ficha → cuándo vence.
    sesiones: Mutex<HashMap<String, Instant>>,
    intentos: Mutex<HashMap<IpAddr, Intentos>>,
    ip_publica: Mutex<Option<String>>,
}

type Compartido = State<Arc<Panel>>;

fn con<T, R>(mutex: &Mutex<T>, usar: impl FnOnce(&mut T) -> R) -> R {
    usar(&mut mutex.lock().unwrap_or_else(PoisonError::into_inner))
}

/// `mountAdmin(app, opts)`
pub fn rutas(acceso: Acceso, datos: Datos, sala: Sender<Orden>) -> Router {
    let panel = Arc::new(Panel {
        acceso,
        datos,
        sala,
        sesiones: Mutex::default(),
        intentos: Mutex::default(),
        ip_publica: Mutex::default(),
    });
    let con_sesion = Router::new()
        .route("/admin/", get(portada))
        .route("/admin/api/state", get(estado))
        .route("/admin/api/log", get(lineas))
        .route("/admin/api/logging", post(cambiar_registro))
        .route("/admin/api/clear-log", post(limpiar_registro))
        .route("/admin/api/public-ip", post(ip_publica))
        .route("/admin/{*resto}", any(archivo))
        .layer(from_fn_with_state(panel.clone(), pedir_sesion));
    Router::new()
        .route("/admin/login", get(pagina_entrada).post(entrar))
        .route("/admin/logout", post(salir))
        .route(
            "/admin/ui.css",
            get(async |p: Compartido| p.pagina("ui.css").await),
        )
        .merge(con_sesion)
        .layer(DefaultBodyLimit::max(MAX_BYTES))
        .layer(from_fn_with_state(panel.clone(), vigilar))
        // Las rutas relativas del panel (api/…) necesitan la barra
        .route(
            "/admin",
            get(async || a(StatusCode::MOVED_PERMANENTLY, "/admin/")),
        )
        .with_state(panel)
}

fn a(estado: StatusCode, donde: &'static str) -> Response {
    (estado, [(LOCATION, donde)]).into_response()
}

fn ir_a(donde: &'static str) -> Response {
    a(StatusCode::SEE_OTHER, donde)
}

fn texto(estado: StatusCode, que: &'static str) -> Response {
    (estado, [(CONTENT_TYPE, TEXTO)], que).into_response()
}

/// Las cabeceras de seguridad de todo lo del panel, y quién puede verlo.
async fn vigilar(
    p: Compartido,
    ConnectInfo(cable): ConnectInfo<Cable>,
    pedido: Request,
    sigue: Next,
) -> Response {
    let ip = p.datos.proxy.ip(cable.ip, pedido.headers());
    let mut respuesta = if p.acceso.clave.is_none() {
        let que = "Panel de administración desactivado: define ADMIN_PASSWORD para activarlo.";
        texto(StatusCode::NOT_FOUND, que)
    } else if !ip_permitida(ip, &p.acceso.permitidas) {
        texto(StatusCode::FORBIDDEN, "Acceso no permitido desde esta IP.")
    } else {
        sigue.run(pedido).await
    };
    let fijas = [
        (CACHE_CONTROL, "no-store"),
        (X_FRAME_OPTIONS, "DENY"),
        (X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (REFERRER_POLICY, "no-referrer"),
        (CONTENT_SECURITY_POLICY, SEGURIDAD),
    ];
    for (nombre, valor) in fijas {
        let valor = HeaderValue::from_static(valor);
        respuesta.headers_mut().insert(nombre, valor);
    }
    respuesta
}

/// `readCookie(req, name)`
fn ficha_de(cabeceras: &HeaderMap) -> Option<&str> {
    let galletas = cabeceras.get(COOKIE)?.to_str().ok()?.split(';');
    let mut pares = galletas.filter_map(|g| g.trim().split_once('='));
    pares.find(|(k, _)| *k == GALLETA).map(|(_, v)| v)
}

impl Panel {
    /// `validSession(req)`
    fn con_sesion(&self, cabeceras: &HeaderMap) -> bool {
        let vence = ficha_de(cabeceras).and_then(|f| con(&self.sesiones, |s| s.get(f).copied()));
        vence.is_some_and(|v| v >= Instant::now())
    }

    async fn pagina(&self, nombre: &str) -> Response {
        let Some((nombre, tipo)) = PAGINAS.iter().find(|(n, _)| *n == nombre) else {
            return StatusCode::NOT_FOUND.into_response();
        };
        match tokio::fs::read(self.datos.carpeta.join(nombre)).await {
            Ok(pagina) => ([(CONTENT_TYPE, *tipo)], pagina).into_response(),
            Err(_) => StatusCode::NOT_FOUND.into_response(),
        }
    }

    /// Cuenta el intento y dice si esa dirección ya hizo demasiados. Los que llegan a la vez cuentan uno por uno.
    fn probar(&self, ip: IpAddr, bien: bool) -> Prueba {
        let ahora = Instant::now();
        con(&self.intentos, |intentos| {
            intentos.retain(|_, i| i.hasta > ahora);
            let de_ip = intentos.entry(ip).or_insert(Intentos {
                cuantos: 0,
                hasta: ahora + VENTANA_INTENTOS,
            });
            if de_ip.cuantos >= MAX_INTENTOS {
                Prueba::Bloqueada
            } else if bien {
                intentos.remove(&ip);
                Prueba::Pasa
            } else {
                de_ip.cuantos += 1;
                Prueba::Falla
            }
        })
    }

    fn abrir_sesion(&self) -> String {
        let mut azar = [0; BYTES_FICHA];
        getrandom::fill(&mut azar).expect("el sistema no da números al azar");
        let ficha = BASE64_URL_SAFE_NO_PAD.encode(azar);
        let ahora = Instant::now();
        con(&self.sesiones, |s| {
            s.retain(|_, vence| *vence >= ahora);
            s.insert(ficha.clone(), ahora + self.acceso.sesion);
        });
        ficha
    }
}

#[derive(Debug, PartialEq)]
enum Prueba {
    Pasa,
    Falla,
    Bloqueada,
}

async fn pagina_entrada(
    p: Compartido,
    Query(consulta): Query<HashMap<String, String>>,
    cabeceras: HeaderMap,
) -> Response {
    if p.con_sesion(&cabeceras) {
        return ir_a("./");
    }
    let error = match consulta.get("error").map(String::as_str) {
        Some("1") => "<div class=\"banner error\">Usuario o contraseña incorrectos.</div>",
        Some("2") => "<div class=\"banner error\">Demasiados intentos: espera unos minutos.</div>",
        _ => "",
    };
    match tokio::fs::read_to_string(p.datos.carpeta.join("login.html")).await {
        Ok(pagina) => {
            let pagina = pagina.replacen("<!--ERROR-->", error, 1);
            ([(CONTENT_TYPE, HTML)], pagina).into_response()
        }
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn entrar(
    p: Compartido,
    ConnectInfo(cable): ConnectInfo<Cable>,
    cabeceras: HeaderMap,
    datos: Result<Form<HashMap<String, String>>, FormRejection>,
) -> Response {
    let datos = match datos {
        Ok(Form(datos)) => datos,
        Err(FormRejection::BytesRejection(e)) => return e.into_response(),
        Err(_) => HashMap::new(),
    };
    let dato = |k: &str| datos.get(k).map_or("", String::as_str);
    let clave = p.acceso.clave.as_ref();
    let bien =
        iguales(dato("user"), &p.acceso.usuario) & clave.is_some_and(|c| c.es(dato("password")));
    let ip = p.datos.proxy.ip(cable.ip, &cabeceras);
    match p.probar(ip, bien) {
        Prueba::Bloqueada => return ir_a("login?error=2"),
        Prueba::Falla => {
            CONSOLA.avisar(&format!("[admin] intento de acceso fallido desde {ip}"));
            return ir_a("login?error=1");
        }
        Prueba::Pasa => {}
    }
    let ficha = p.abrir_sesion();
    CONSOLA.decir(&format!("[admin] sesión iniciada desde {ip}"));
    let segundos = p.acceso.sesion.as_secs();
    let vence = (Utc::now() + p.acceso.sesion).format("%a, %d %b %Y %H:%M:%S GMT");
    let segura = if p.datos.proxy.es_https(&cabeceras) {
        "; Secure"
    } else {
        ""
    };
    let galleta = format!("{GALLETA}={ficha}; Max-Age={segundos}; Path=/admin; Expires={vence}; HttpOnly{segura}; SameSite=Strict");
    ([(SET_COOKIE, galleta)], ir_a("./")).into_response()
}

async fn salir(p: Compartido, cabeceras: HeaderMap) -> Response {
    if let Some(ficha) = ficha_de(&cabeceras) {
        con(&p.sesiones, |s| s.remove(ficha));
    }
    let galleta = format!("{GALLETA}=; Path=/admin; Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    ([(SET_COOKIE, galleta)], ir_a("login")).into_response()
}

async fn pedir_sesion(p: Compartido, pedido: Request, sigue: Next) -> Response {
    if p.con_sesion(pedido.headers()) {
        return sigue.run(pedido).await;
    }
    if pedido.uri().path().starts_with("/admin/api/") {
        let error = Json(json!({ "error": "Sesión vencida" }));
        return (StatusCode::UNAUTHORIZED, error).into_response();
    }
    ir_a("/admin/login")
}

async fn portada(p: Compartido) -> Response {
    p.pagina("index.html").await
}

async fn archivo(p: Compartido, pedido: Request) -> Response {
    let nombre = pedido.uri().path().trim_start_matches("/admin/");
    p.pagina(nombre).await
}

/// `jsonOnly` y `express.json`: un formulario de otra página no puede mandar un cambio.
fn leer_json(
    cabeceras: &HeaderMap,
    cuerpo: Result<Bytes, BytesRejection>,
) -> Result<Value, Response> {
    let tipo = cabeceras.get(CONTENT_TYPE).and_then(|v| v.to_str().ok());
    let tipo = tipo.and_then(|t| t.split(';').next());
    if !tipo.is_some_and(|t| t.trim().eq_ignore_ascii_case("application/json")) {
        let error = Json(json!({ "error": "Se espera JSON" }));
        return Err((StatusCode::UNSUPPORTED_MEDIA_TYPE, error).into_response());
    }
    let cuerpo = cuerpo.map_err(IntoResponse::into_response)?;
    serde_json::from_slice(&cuerpo).map_err(|_| StatusCode::BAD_REQUEST.into_response())
}

fn hecho() -> Response {
    Json(json!({ "ok": true })).into_response()
}

async fn cambiar_registro(
    p: Compartido,
    cabeceras: HeaderMap,
    cuerpo: Result<Bytes, BytesRejection>,
) -> Result<Response, Response> {
    if let Some(si) = leer_json(&cabeceras, cuerpo)?["logConnections"].as_bool() {
        p.datos.anotar.store(si, Ordering::Relaxed);
        let como = if si { "activado" } else { "desactivado" };
        CONSOLA.decir(&format!("[admin] registro de entradas y salidas {como}"));
    }
    Ok(hecho())
}

async fn limpiar_registro(
    cabeceras: HeaderMap,
    cuerpo: Result<Bytes, BytesRejection>,
) -> Result<Response, Response> {
    leer_json(&cabeceras, cuerpo)?;
    CONSOLA.limpiar();
    Ok(hecho())
}

async fn lineas(Query(consulta): Query<HashMap<String, String>>) -> Json<Value> {
    let desde = consulta.get("since").and_then(|s| s.parse().ok());
    Json(CONSOLA.desde(desde.unwrap_or(0.0)))
}

async fn ip_publica(
    p: Compartido,
    cabeceras: HeaderMap,
    cuerpo: Result<Bytes, BytesRejection>,
) -> Result<Response, Response> {
    leer_json(&cabeceras, cuerpo)?;
    let consulta = tokio::task::spawn_blocking(consultar_ip).await;
    let respuesta = match consulta.map_err(|e| e.to_string()).flatten() {
        Ok(ip) => {
            con(&p.ip_publica, |guardada| *guardada = Some(ip.clone()));
            json!({ "ok": true, "ip": ip })
        }
        Err(e) => {
            json!({ "ok": false, "error": format!("No se pudo consultar la IP pública ({e}).") })
        }
    };
    Ok(Json(respuesta).into_response())
}

fn consultar_ip() -> Result<String, String> {
    let red = ureq::Agent::config_builder().timeout_global(Some(PLAZO_IP_PUBLICA));
    let red = ureq::Agent::new_with_config(red.build());
    let respuesta = red.get(CONSULTA_IP).call();
    let texto = respuesta.and_then(|mut r| r.body_mut().read_to_string());
    leer_ip(&texto.map_err(|e| e.to_string())?)
}

fn leer_ip(texto: &str) -> Result<String, String> {
    let respuesta = serde_json::from_str::<Value>(texto).unwrap_or_default();
    let ip = respuesta["ip"].as_str().and_then(|ip| ip.parse().ok());
    ip.map(|ip: IpAddr| ip.to_string())
        .ok_or("respuesta inválida".into())
}

/// `shareAddresses(settings, lan, publicIp)`: lo que los jugadores escriben para entrar.
fn para_compartir(d: &Datos, ip_publica: Option<&str>) -> Value {
    let puerto = d.puerto.to_string();
    let una = |que: &str, direccion: &str, puerto: &str, nota: &str| json!({ "kind": que, "address": direccion, "port": puerto, "note": nota });
    let mut salen = vec![una("Este equipo", "localhost", &puerto, "")];
    if d.escucha.is_loopback() {
        return salen.into();
    }
    for lan in &d.lan {
        let ip = lan.ip.to_string();
        salen.push(una("Red local (LAN)", &ip, &puerto, &lan.adaptador));
    }
    if let Some(publica) = &d.publica {
        let minusculas = publica.to_ascii_lowercase();
        let es_url = ["http://", "https://"]
            .iter()
            .any(|p| minusculas.starts_with(p));
        let puerto = if es_url { "" } else { &puerto };
        let nota = if d.proxy.confia() {
            "proxy / túnel"
        } else {
            ""
        };
        salen.push(una("Internet", publica, puerto, nota));
    } else if let Some(ip) = ip_publica {
        let nota = format!("abre el puerto {puerto} TCP en el router");
        salen.push(una("Internet (WAN)", ip, &puerto, &nota));
    }
    salen.into()
}

/// `getState(publicIp)` y `buildStatus()` de `server/index.js`.
async fn estado(p: Compartido) -> Result<Json<Value>, StatusCode> {
    let sala = preguntar(&p.sala).await?;
    let (d, acceso) = (&p.datos, &p.acceso);
    let publica = con(&p.ip_publica, |ip| ip.clone());
    let anotar = d.anotar.load(Ordering::Relaxed);
    let abierto_a = if d.escucha.is_loopback() {
        "local"
    } else {
        "all"
    };
    let si = |v: bool| if v { "1" } else { "0" };
    let o = |v: String, vacio: &str| if v.is_empty() { vacio.into() } else { v };
    let publicada = d.publica.clone().unwrap_or_default();
    let horas = numero_a_texto(acceso.sesion.as_secs_f64() / 3600.0);
    let memoria = memory_stats::memory_stats().map_or(0, |m| m.physical_mem);
    let retraso = sala["tick"]["lateMs"]["p95"].as_f64().unwrap_or(0.0);
    Ok(Json(json!({
        "mode": "web",
        "caps": { "control": false, "editSettings": false, "logToFile": false, "logout": true },
        "status": "running",
        "error": "",
        "startedAt": d.abierto,
        "runningPort": d.puerto,
        "runningAccess": abierto_a,
        "pendingRestart": false,
        "settings": {
            "port": d.puerto, "access": abierto_a, "publicAddress": publicada, "trustProxy": d.proxy.confia(),
            "logToFile": false, "logConnections": anotar, "autoStart": true,
        },
        "env": [
            { "name": "PORT", "value": d.puerto.to_string() },
            { "name": "HOST", "value": d.escucha.to_string() },
            { "name": "PUBLIC_URL", "value": o(publicada.clone(), "(vacía)") },
            { "name": "TRUST_PROXY", "value": si(d.proxy.confia()) },
            { "name": "LOG_CONNECTIONS", "value": si(anotar) },
            { "name": "ADMIN_USER", "value": acceso.usuario },
            { "name": "ADMIN_PASSWORD", "value": "(definida)" },
            { "name": "ADMIN_ALLOWED_IPS", "value": o(acceso.permitidas.join(", "), "(cualquiera)") },
            { "name": "ADMIN_SESSION_HOURS", "value": horas },
        ],
        "addresses": para_compartir(d, publica.as_deref()),
        "live": {
            "type": "status",
            "phase": sala["phase"],
            "humans": sala["humans"],
            "bots": sala["bots"],
            // Aquí no hay bucle de eventos: lo que se atrasa es el tick
            "eventLoopP95Ms": (retraso * 10.0).round() / 10.0,
            "rssMb": (memoria as f64 / 1_048_576.0).round(),
        },
        "publicIp": publica,
        "now": reloj(),
    })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::Ipv4Addr;

    #[test]
    fn la_clave_no_se_ve_y_se_compara_entera() {
        let clave = Clave::nueva("una-de-prueba".into());
        assert_eq!(format!("{clave:?}"), "(oculta)");
        assert!(clave.es("una-de-prueba"));
        assert!(!clave.es("una-de-prueb") && !clave.es(""));
    }

    #[test]
    fn solo_vale_una_ip_de_verdad() {
        assert_eq!(leer_ip(r#"{"ip":"203.0.113.7"}"#).unwrap(), "203.0.113.7");
        for mala in [r#"{"ip":"<b>1.2.3.4"}"#, r#"{"ip":7}"#, "<html>", ""] {
            assert!(leer_ip(mala).is_err(), "{mala}");
        }
    }

    /// Los casos de `test/desktopServer.test.js`.
    #[test]
    fn las_direcciones_para_compartir() {
        let ip = Ipv4Addr::new(192, 168, 1, 5).into();
        let mut d = Datos {
            puerto: 3000,
            escucha: Ipv4Addr::UNSPECIFIED.into(),
            publica: None,
            lan: vec![Direccion {
                ip,
                adaptador: "Wi-Fi".into(),
            }],
            proxy: Proxy::nuevo(false),
            anotar: Arc::default(),
            abierto: 0.0,
            carpeta: PathBuf::new(),
        };
        let salen = para_compartir(&d, Some("203.0.113.9"));
        assert_eq!(salen[1]["address"], "192.168.1.5");
        assert_eq!(salen[1]["note"], "Wi-Fi");
        assert_eq!(salen[2]["note"], "abre el puerto 3000 TCP en el router");
        d.publica = Some("https://juego.ejemplo.com".into());
        d.proxy = Proxy::nuevo(true);
        let salen = para_compartir(&d, Some("203.0.113.9"));
        assert_eq!(salen[2]["port"], "", "la dirección ya lo dice");
        assert_eq!(salen[2]["note"], "proxy / túnel");
        d.escucha = Ipv4Addr::LOCALHOST.into();
        assert_eq!(para_compartir(&d, None).as_array().unwrap().len(), 1);
    }
}
