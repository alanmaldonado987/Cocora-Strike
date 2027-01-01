//! Los archivos del juego por HTTP, en las mismas direcciones que `server/index.js`: la página, `shared/`, los modelos y las
//! librerías de `node_modules/` que resuelve el importmap (`server/staticFiles.js`). Bajo `/v/<versión>/` una respuesta vale
//! un año; sin versión se pregunta cada vez (`no-cache`, con ETag). La página sale de `pagina` y lo que se manda comprimido
//! a otros equipos, de `comprimidos`.

use axum::body::{Body, Bytes};
use axum::extract::{ConnectInfo, Request, State};
use axum::http::header::{
    HeaderName, ACCEPT_RANGES, CACHE_CONTROL, CONTENT_ENCODING, CONTENT_LENGTH, CONTENT_RANGE,
    CONTENT_TYPE, ETAG, IF_NONE_MATCH, RANGE, VARY,
};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use percent_encoding::percent_decode_str;
use sha2::{Digest, Sha256};
use std::fs::{self, Metadata};
use std::io::{self, SeekFrom};
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;

use crate::comprimidos::{forma_para, se_comprime, Comprimidos, Forma};
use crate::pagina::{Pagina, Paginas};
use crate::red::Cable;

/// Prefijo de la dirección → carpeta del proyecto, del más largo al más corto (`mounts`). Bajo la versión el cliente va en
/// `/client/`, como en el repositorio: hay módulos que importan `../../../shared/…`.
pub const CARPETAS: [(&str, &str); 15] = [
    (
        "/vendor/robust-predicates",
        "node_modules/robust-predicates",
    ),
    // El trabajador que arma los árboles de rayos en un hilo aparte (client/js/world/raycastAccel.js)
    (
        "/vendor/three-mesh-bvh-workers",
        "node_modules/three-mesh-bvh/src/workers",
    ),
    (
        "/vendor/three-mesh-bvh",
        "node_modules/three-mesh-bvh/build",
    ),
    (
        "/vendor/postprocessing",
        "node_modules/postprocessing/build",
    ),
    ("/vendor/three-addons", "node_modules/three/examples/jsm"),
    ("/vendor/three.quarks", "node_modules/three.quarks/dist"),
    ("/vendor/quarks.core", "node_modules/quarks.core/dist"),
    ("/vendor/delaunator", "node_modules/delaunator"),
    ("/vendor/animouse", "node_modules/animouse/dist"),
    ("/vendor/ferrsign", "node_modules/ferrsign/dist"),
    (
        "/vendor/rapier",
        "node_modules/@dimforge/rapier3d-deterministic-compat/dist",
    ),
    ("/vendor/three", "node_modules/three/build"),
    ("/client", "client"),
    ("/shared", "shared"),
    ("", "client"),
];
/// El cliente de Socket.IO, que en Node sirve la propia librería.
const CLIENTE_SOCKET: &str = "node_modules/socket.io/client-dist/socket.io.js";
const SIN_GUARDAR: &str = "no-cache";
const UN_ANO: &str = "public, max-age=31536000, immutable";
const LETRAS_VERSION: usize = 12;
/// Lo que se lee del disco cada vez mientras se manda un archivo.
const TROZO: usize = 64 * 1024;

/// `resolve(urlPath)`: el archivo de una dirección, o `None` si se sale de las carpetas o es uno escondido.
pub fn archivo_de(raiz: &Path, direccion: &str) -> Option<PathBuf> {
    let direccion = percent_decode_str(direccion).decode_utf8().ok()?;
    if direccion == "/socket.io/socket.io.js" {
        return Some(raiz.join(CLIENTE_SOCKET));
    }
    let (carpeta, resto) = CARPETAS.iter().find_map(|(prefijo, carpeta)| {
        let resto = direccion.strip_prefix(prefijo)?;
        resto.starts_with('/').then_some((carpeta, resto))
    })?;
    let mut archivo = raiz.join(carpeta);
    for parte in resto[1..].split('/') {
        // Tramo a tramo: ni «..» ni escondidos, ni lo que Windows lee de otra forma (discos, flujos, un punto al final)
        let raro = parte.contains(['\\', ':', '\0']) || parte.ends_with(['.', ' ']);
        if parte.is_empty() || parte.starts_with('.') || raro {
            return None;
        }
        archivo.push(parte);
    }
    Some(archivo)
}

/// `TYPES`
fn tipo(extension: &str) -> &'static str {
    match extension {
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "html" => "text/html; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "glb" => "model/gltf-binary",
        "gltf" => "model/gltf+json",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "flac" => "audio/flac",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "gz" => "application/gzip",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}

/// `createStaticFiles(opts)`
pub struct Archivos {
    raiz: Arc<Path>,
    paginas: Paginas,
    comprimidos: Comprimidos,
}

impl Archivos {
    /// Lee el juego para dejar lista la página: la primera visita no espera.
    pub fn abrir(raiz: Arc<Path>) -> Self {
        Self {
            paginas: Paginas::abrir(raiz.clone()),
            raiz,
            comprimidos: Comprimidos::nuevo(),
        }
    }
}

/// `middleware(req, res)`
pub async fn servir(
    State(archivos): State<Arc<Archivos>>,
    ConnectInfo(cable): ConnectInfo<Cable>,
    metodo: Method,
    cabeceras: HeaderMap,
    pedido: Request,
) -> Response {
    if metodo != Method::GET && metodo != Method::HEAD {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let direccion = pedido.uri().path();
    if direccion == "/" || direccion == "/index.html" {
        let pagina = archivos.paginas.de_ahora().await;
        return mandar_pagina(&pagina, cable.ip, &cabeceras).await;
    }
    let (version, direccion) = sin_version(direccion);
    let Some(archivo) = archivo_de(&archivos.raiz, direccion) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mandado = mandar_archivo(&archivos, &archivo, version, cable.ip, &cabeceras).await;
    mandado.unwrap_or_else(|_| StatusCode::NOT_FOUND.into_response())
}

/// `/v/<versión>/js/a.js` → la versión y `/js/a.js`.
fn sin_version(direccion: &str) -> (Option<&str>, &str) {
    let partes = direccion.strip_prefix("/v/").and_then(|resto| {
        let (version, _) = resto.split_once('/')?;
        let letra = |b: u8| b.is_ascii_alphanumeric() || b == b'-' || b == b'_';
        let vale = version.len() == LETRAS_VERSION && version.bytes().all(letra);
        vale.then(|| (Some(version), &resto[LETRAS_VERSION..]))
    });
    partes.unwrap_or((None, direccion))
}

fn ya_lo_tiene(cabeceras: &HeaderMap, etiqueta: &str) -> bool {
    let tiene = cabeceras.get(IF_NONE_MATCH).and_then(|v| v.to_str().ok());
    tiene.is_some_and(|t| t.split(',').any(|t| t.trim() == etiqueta))
}

/// `sendPage(req, res)`
async fn mandar_pagina(pagina: &Pagina, ip: IpAddr, cabeceras: &HeaderMap) -> Response {
    let comunes = [
        (ETAG, pagina.etiqueta.as_str()),
        (CACHE_CONTROL, SIN_GUARDAR),
        // Permite al juego tomar muestras de su propia pila (new Profiler): con ellas el aviso de congelado dice qué
        // función lo tuvo parado (client/js/core/freezeProbe.js)
        (HeaderName::from_static("document-policy"), "js-profiling"),
        (CONTENT_TYPE, tipo("html")),
        (ACCEPT_RANGES, "none"),
        (VARY, "Accept-Encoding"),
    ];
    if ya_lo_tiene(cabeceras, &pagina.etiqueta) {
        return (StatusCode::NOT_MODIFIED, comunes).into_response();
    }
    if let Some(forma) = forma_para(ip, cabeceras, pagina.html.len() as u64) {
        if let Some(comprimida) = pagina_en(pagina, forma).await {
            return (comunes, [(CONTENT_ENCODING, forma.nombre())], comprimida).into_response();
        }
    }
    (comunes, pagina.html.clone()).into_response()
}

/// La página comprimida. Se hace una vez por versión.
async fn pagina_en(pagina: &Pagina, forma: Forma) -> Option<Bytes> {
    let hecha = match forma {
        Forma::Brotli => &pagina.en_brotli,
        Forma::Gzip => &pagina.en_gzip,
    };
    let comprimir = || async {
        let html = pagina.html.clone();
        let hecha = tokio::task::spawn_blocking(move || forma.pagina(&html)).await;
        hecha.map_err(io::Error::from)?.map(Bytes::from)
    };
    hecha.get_or_try_init(comprimir).await.ok().cloned()
}

/// `sendFile(req, res, file, immutable)`. Falla si no hay tal archivo.
async fn mandar_archivo(
    archivos: &Archivos,
    archivo: &Path,
    version: Option<&str>,
    ip: IpAddr,
    cabeceras: &HeaderMap,
) -> io::Result<Response> {
    let datos = tokio::fs::metadata(archivo).await?;
    if !datos.is_file() {
        return Err(io::ErrorKind::NotFound.into());
    }
    let extension = archivo.extension().and_then(|e| e.to_str());
    let extension = extension.unwrap_or("").to_ascii_lowercase();
    let comprimible = se_comprime(&extension);
    let forma = forma_para(ip, cabeceras, datos.len()).filter(|_| comprimible);
    let comprimido = match forma {
        Some(forma) => {
            let hecho = archivos.comprimidos.de(archivo, &datos, forma).await;
            hecho.map(|(ruta, bytes)| (forma, ruta, bytes))
        }
        None => None,
    };
    let forma = comprimido.as_ref().map(|(forma, ..)| forma.nombre());
    let etiqueta = etiqueta_de(&datos, forma)?;
    // Cambió después de calcular la versión (alguien edita con el servidor abierto): que no se quede guardado un año
    let ultima = archivos.paginas.ultima();
    let vale = version == Some(&ultima.version) && datos.modified()? < ultima.mirada;
    let es_vid = es_video(&extension);
    let comunes = [
        (ETAG, etiqueta.as_str()),
        (CACHE_CONTROL, if vale { UN_ANO } else { SIN_GUARDAR }),
        (CONTENT_TYPE, tipo(&extension)),
        (ACCEPT_RANGES, if es_vid { "bytes" } else { "none" }),
    ];
    if ya_lo_tiene(cabeceras, &etiqueta) {
        return Ok((StatusCode::NOT_MODIFIED, comunes).into_response());
    }
    let (ruta, bytes) = match &comprimido {
        Some((_, ruta, bytes)) => (ruta.as_path(), *bytes),
        None => (archivo, datos.len()),
    };
    if es_vid && forma.is_none() {
        if let Some(cab) = cabeceras.get(RANGE).and_then(|v| v.to_str().ok()) {
            match parsear_rango(cab, bytes) {
                Rango::Parcial(inicio, fin) => {
                    let largo = fin - inicio + 1;
                    let mut leido = tokio::fs::File::open(ruta).await?;
                    leido.seek(SeekFrom::Start(inicio)).await?;
                    let cuerpo =
                        Body::from_stream(ReaderStream::with_capacity(leido.take(largo), TROZO));
                    let mut respuesta =
                        (StatusCode::PARTIAL_CONTENT, comunes, cuerpo).into_response();
                    let puestas = respuesta.headers_mut();
                    puestas.insert(CONTENT_LENGTH, largo.into());
                    if let Ok(val) = HeaderValue::from_str(&format!("bytes {inicio}-{fin}/{bytes}"))
                    {
                        puestas.insert(CONTENT_RANGE, val);
                    }
                    return Ok(respuesta);
                }
                Rango::FueraDeLimites => {
                    let mut respuesta =
                        (StatusCode::RANGE_NOT_SATISFIABLE, comunes).into_response();
                    if let Ok(val) = HeaderValue::from_str(&format!("bytes */{bytes}")) {
                        respuesta.headers_mut().insert(CONTENT_RANGE, val);
                    }
                    return Ok(respuesta);
                }
                Rango::Ignorar => {}
            }
        }
    }
    let leido = tokio::fs::File::open(ruta).await?;
    let cuerpo = Body::from_stream(ReaderStream::with_capacity(leido, TROZO));
    let mut respuesta = (comunes, cuerpo).into_response();
    let puestas = respuesta.headers_mut();
    puestas.insert(CONTENT_LENGTH, bytes.into());
    if comprimible {
        puestas.insert(VARY, HeaderValue::from_static("Accept-Encoding"));
    }
    if let Some(forma) = forma {
        puestas.insert(CONTENT_ENCODING, HeaderValue::from_static(forma));
    }
    Ok(respuesta)
}

/// Video servido en streaming parcial (`206 Partial Content`): necesario para `<video>` sin descargar el archivo entero
/// antes de empezar (y obligatorio en Safari/iOS).
fn es_video(extension: &str) -> bool {
    matches!(extension, "mp4" | "webm")
}

#[derive(Debug, PartialEq, Eq)]
enum Rango {
    Parcial(u64, u64),
    FueraDeLimites,
    Ignorar,
}

/// Parsea una cabecera HTTP `Range` de un solo tramo (`bytes=A-B`, `bytes=A-`, `bytes=-N`).
fn parsear_rango(cabecera: &str, total: u64) -> Rango {
    let Some(resto) = cabecera.trim().strip_prefix("bytes=") else {
        return Rango::Ignorar;
    };
    if resto.contains(',') {
        return Rango::Ignorar;
    }
    let Some((a, b)) = resto.trim().split_once('-') else {
        return Rango::Ignorar;
    };
    let (a, b) = (a.trim(), b.trim());
    if total == 0 {
        return Rango::FueraDeLimites;
    }
    if a.is_empty() {
        let Ok(sufijo) = b.parse::<u64>() else {
            return Rango::Ignorar;
        };
        if sufijo == 0 {
            return Rango::FueraDeLimites;
        }
        let inicio = total.saturating_sub(sufijo);
        return Rango::Parcial(inicio, total - 1);
    }
    let Ok(inicio) = a.parse::<u64>() else {
        return Rango::Ignorar;
    };
    if inicio >= total {
        return Rango::FueraDeLimites;
    }
    let fin = if b.is_empty() {
        total - 1
    } else {
        let Ok(f) = b.parse::<u64>() else {
            return Rango::Ignorar;
        };
        if f < inicio {
            return Rango::FueraDeLimites;
        }
        f.min(total - 1)
    };
    Rango::Parcial(inicio, fin)
}

/// La etiqueta de lo que se manda: cada forma de comprimirlo tiene la suya.
fn etiqueta_de(datos: &Metadata, forma: Option<&str>) -> io::Result<String> {
    let desde = datos.modified()?.duration_since(SystemTime::UNIX_EPOCH);
    let cambio = desde.map_or(0, |d| d.as_millis());
    let forma = forma.map(|f| format!("-{f}")).unwrap_or_default();
    Ok(format!("\"{:x}-{cambio:x}{forma}\"", datos.len()))
}

fn codigo_de(carpeta: &Path, salen: &mut Vec<PathBuf>) {
    let Ok(entradas) = fs::read_dir(carpeta) else {
        return;
    };
    for entrada in entradas.flatten() {
        let ruta = entrada.path();
        if entrada.file_type().is_ok_and(|t| t.is_dir()) {
            // Los modelos, texturas y sonidos no cambian la simulación: solo el código
            if entrada.file_name() != "assets" && entrada.file_name() != "node_modules" {
                codigo_de(&ruta, salen);
            }
        } else if ruta
            .extension()
            .is_some_and(|e| ["js", "mjs", "css", "html", "json"].iter().any(|c| e == *c))
        {
            salen.push(ruta);
        }
    }
}

/// `computeBuildId(rootDir)`: un resumen del código que reciben los navegadores. Si cambia, la página abierta se recarga al
/// reconectarse; tiene que ser el mismo que da Node, para que pasar de un servidor al otro no recargue a nadie.
pub fn version_del_codigo(raiz: &Path) -> io::Result<String> {
    resumen_de(raiz, &["client", "shared"])
}

/// El resumen del código de esas carpetas de `raiz`.
pub fn resumen_de(raiz: &Path, carpetas: &[&str]) -> io::Result<String> {
    let mut archivos = Vec::new();
    for carpeta in carpetas {
        codigo_de(&raiz.join(carpeta), &mut archivos);
    }
    // Como texto y no como rutas (que se comparan carpeta a carpeta): el orden de `files.sort()`
    archivos.sort_by_cached_key(|a| a.to_string_lossy().encode_utf16().collect::<Vec<_>>());
    let mut resumen = Sha256::new();
    for archivo in archivos {
        let relativa = archivo.strip_prefix(raiz).unwrap_or(&archivo);
        resumen.update(relativa.to_string_lossy().replace('\\', "/"));
        let texto = fs::read(&archivo)?;
        resumen.update(String::from_utf8_lossy(&texto).replace("\r\n", "\n"));
    }
    let hex: String = resumen
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    Ok(hex[..12].to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cada_direccion_va_a_su_carpeta_y_ninguna_se_sale() {
        let en = |d: &str| {
            let archivo = archivo_de(Path::new("r"), d)?;
            Some(archivo.to_string_lossy().replace('\\', "/"))
        };
        assert_eq!(en("/client/a.js").as_deref(), Some("r/client/a.js"));
        assert_eq!(en("/shared/a/b.js").as_deref(), Some("r/shared/a/b.js"));
        assert_eq!(en("/sharedx.js").as_deref(), Some("r/client/sharedx.js"));
        let tres = "r/node_modules/three/build/t.js";
        assert_eq!(en("/vendor/three/t.js").as_deref(), Some(tres));
        for mala in [
            "",
            "/",
            "/shared/",
            "/..",
            "/%2e%2e/x",
            "/a/..%5cx",
            "/c:/x",
            "//x",
            "/a%00",
            "/%ff",
        ] {
            assert_eq!(en(mala), None, "{mala}");
        }
    }

    #[test]
    fn la_version_de_una_direccion() {
        let con = "/v/abcDEF-12_34/js/a.js";
        assert_eq!(sin_version(con), (Some("abcDEF-12_34"), "/js/a.js"));
        for sin in [
            "/v/corta/js/a.js",
            "/v/abcDEF-12_34",
            "/v/abcDEF.12.34/a.js",
            "/js/a.js",
        ] {
            assert_eq!(sin_version(sin), (None, sin));
        }
    }

    #[test]
    fn rangos_http_para_video() {
        assert_eq!(parsear_rango("bytes=0-9", 100), Rango::Parcial(0, 9));
        assert_eq!(parsear_rango("bytes=50-", 100), Rango::Parcial(50, 99));
        assert_eq!(parsear_rango("bytes=50-999", 100), Rango::Parcial(50, 99));
        assert_eq!(parsear_rango("bytes=-10", 100), Rango::Parcial(90, 99));
        assert_eq!(parsear_rango("bytes=-500", 100), Rango::Parcial(0, 99));
        assert_eq!(parsear_rango("bytes=100-110", 100), Rango::FueraDeLimites);
        assert_eq!(parsear_rango("bytes=20-10", 100), Rango::FueraDeLimites);
        assert_eq!(parsear_rango("bytes=-0", 100), Rango::FueraDeLimites);
        assert_eq!(parsear_rango("bytes=0-1", 0), Rango::FueraDeLimites);
        assert_eq!(parsear_rango("items=0-5", 100), Rango::Ignorar);
        assert_eq!(parsear_rango("bytes=0-1, 2-3", 100), Rango::Ignorar);
        assert_eq!(tipo("mp4"), "video/mp4");
        assert_eq!(tipo("webm"), "video/webm");
    }
}
