//! Los archivos del juego por HTTP, en las mismas direcciones que `server/index.js`: la página, `shared/`, los modelos y las
//! librerías de `node_modules/` que resuelve el importmap. Todo se pregunta cada vez (`no-cache`, con ETag); las direcciones
//! con versión y la compresión de `server/staticFiles.js` son para teléfonos por Wi-Fi y siguen siendo de Node.

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE, ETAG, IF_NONE_MATCH};
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use percent_encoding::percent_decode_str;
use sha2::{Digest, Sha256};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

/// Prefijo de la dirección → carpeta del proyecto, del más largo al más corto (`mounts`).
const CARPETAS: [(&str, &str); 14] = [
    (
        "/vendor/robust-predicates",
        "node_modules/robust-predicates",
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
    ("/Modelos 3D", "Modelos 3D"),
    ("/shared", "shared"),
    ("", "client"),
];
/// El cliente de Socket.IO, que en Node sirve la propia librería.
const CLIENTE_SOCKET: &str = "node_modules/socket.io/client-dist/socket.io.js";

/// `resolve(urlPath)`: el archivo de una dirección, o `None` si se sale de las carpetas o es uno escondido.
fn archivo_de(raiz: &Path, direccion: &str) -> Option<PathBuf> {
    let direccion = percent_decode_str(direccion).decode_utf8().ok()?;
    if direccion == "/socket.io/socket.io.js" {
        return Some(raiz.join(CLIENTE_SOCKET));
    }
    let (carpeta, resto) = CARPETAS.iter().find_map(|(prefijo, carpeta)| {
        let resto = direccion.strip_prefix(prefijo)?;
        resto.starts_with('/').then_some((carpeta, resto))
    })?;
    let mut archivo = raiz.join(carpeta);
    let resto = if resto == "/" { "/index.html" } else { resto };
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
fn tipo(archivo: &Path) -> &'static str {
    let extension = archivo.extension().and_then(|e| e.to_str()).unwrap_or("");
    match extension.to_ascii_lowercase().as_str() {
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
        "gz" => "application/gzip",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}

/// Lee el archivo, o solo su etiqueta si el navegador ya lo tiene.
fn leer(archivo: &Path, tiene: Option<&str>) -> io::Result<(String, Option<Vec<u8>>)> {
    let datos = fs::metadata(archivo)?;
    if !datos.is_file() {
        return Err(io::ErrorKind::NotFound.into());
    }
    let desde = datos.modified()?.duration_since(SystemTime::UNIX_EPOCH);
    let cambio = desde.map_or(0, |d| d.as_millis());
    let etiqueta = format!("\"{:x}-{cambio:x}\"", datos.len());
    let igual = tiene.is_some_and(|t| t.split(',').any(|t| t.trim() == etiqueta));
    let cuerpo = if igual {
        None
    } else {
        Some(fs::read(archivo)?)
    };
    Ok((etiqueta, cuerpo))
}

/// `middleware(req, res)`
pub async fn servir(
    State(raiz): State<Arc<Path>>,
    metodo: Method,
    cabeceras: HeaderMap,
    pedido: Request,
) -> Response {
    if metodo != Method::GET && metodo != Method::HEAD {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let Some(archivo) = archivo_de(&raiz, pedido.uri().path()) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let tipo = tipo(&archivo);
    let tiene = cabeceras.get(IF_NONE_MATCH).and_then(|v| v.to_str().ok());
    let tiene = tiene.map(str::to_string);
    let leido = tokio::task::spawn_blocking(move || leer(&archivo, tiene.as_deref())).await;
    let Ok(Ok((etiqueta, cuerpo))) = leido else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let comunes = [(ETAG, etiqueta), (CACHE_CONTROL, "no-cache".to_string())];
    match cuerpo {
        None => (StatusCode::NOT_MODIFIED, comunes).into_response(),
        Some(cuerpo) => (comunes, [(CONTENT_TYPE, tipo)], Body::from(cuerpo)).into_response(),
    }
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
    let mut archivos = Vec::new();
    for carpeta in ["client", "shared"] {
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
        assert_eq!(en("/").as_deref(), Some("r/client/index.html"));
        assert_eq!(en("/shared/a/b.js").as_deref(), Some("r/shared/a/b.js"));
        assert_eq!(en("/sharedx.js").as_deref(), Some("r/client/sharedx.js"));
        let tres = "r/node_modules/three/build/t.js";
        assert_eq!(en("/vendor/three/t.js").as_deref(), Some(tres));
        for mala in [
            "",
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
}
