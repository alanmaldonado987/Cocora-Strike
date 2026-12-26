//! La página del juego con todas sus direcciones bajo `/v/<versión>/` (`server/staticFiles.js`): lo que lleva la versión de
//! ahora vale un año sin volver a preguntar, y al cambiar cualquier archivo la página trae direcciones nuevas. Lleva
//! además la lista de módulos, para que el navegador no los descubra uno por uno.

use crate::archivos::{archivo_de, CARPETAS};
use crate::consola::CONSOLA;
use axum::body::Bytes;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use percent_encoding::{utf8_percent_encode, AsciiSet, CONTROLS};
use regex::{Captures, Regex};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::OnceCell;

/// `RECHECK_UNWATCHED_MS`: cada cuánto se vuelve a mirar, como mucho, si algo cambió.
const CADA_REVISION: Duration = Duration::from_millis(1500);
/// `encodeURI` de una carpeta: hoy ninguna de las que se sirven tiene espacios.
const EN_DIRECCION: &AsciiSet = &CONTROLS.add(b' ');

static IMPORTMAP: LazyLock<Regex> =
    LazyLock::new(|| expresion(r#"(?s)<script type="importmap">(.*?)</script>"#));
static ESTILOS: LazyLock<Regex> =
    LazyLock::new(|| expresion(r#"(<link rel="stylesheet" href=")\./"#));
static MODULO: LazyLock<Regex> = LazyLock::new(|| expresion(r#"(<script type="module" src=")\./"#));
static IMPORTA: LazyLock<Regex> = LazyLock::new(|| {
    expresion(r#"(?m)^\s*(?:import|export)(?-u:\b)(?:[^'"`;()]*?(?-u:\b)from)?\s*['"]([^'"]+)['"]"#)
});

fn expresion(texto: &str) -> Regex {
    Regex::new(texto).expect("expresión mal escrita")
}

/// La página de una versión.
pub struct Pagina {
    pub version: String,
    /// Cuándo se empezó a mirar esa versión: lo que cambió después no es de ella.
    pub mirada: SystemTime,
    pub html: Bytes,
    pub etiqueta: String,
    /// La página en brotli y en gzip: se comprimen la primera vez que alguien las pide.
    pub en_brotli: OnceCell<Bytes>,
    pub en_gzip: OnceCell<Bytes>,
}

/// La página de ahora y cuándo se comprobó por última vez.
pub struct Paginas {
    raiz: Arc<Path>,
    ultima: Mutex<(Instant, Arc<Pagina>)>,
    /// Quien revisa los archivos: los demás esperan su resultado.
    revisando: tokio::sync::Mutex<()>,
}

impl Paginas {
    /// `warm()`: deja lista la primera, para que la primera visita no espere.
    pub fn abrir(raiz: Arc<Path>) -> Self {
        let pagina = Arc::new(armar(&raiz, None));
        Self {
            raiz,
            ultima: Mutex::new((Instant::now(), pagina)),
            revisando: tokio::sync::Mutex::default(),
        }
    }

    /// La última que se armó, sin mirar si algo cambió.
    pub fn ultima(&self) -> Arc<Pagina> {
        self.leer().1
    }

    fn leer(&self) -> (Instant, Arc<Pagina>) {
        let ultima = self.ultima.lock().unwrap_or_else(PoisonError::into_inner);
        ultima.clone()
    }

    /// `currentPage()`
    pub async fn de_ahora(&self) -> Arc<Pagina> {
        let _turno = self.revisando.lock().await;
        let (cuando, anterior) = self.leer();
        if cuando.elapsed() < CADA_REVISION {
            return anterior;
        }
        let (raiz, vieja) = (self.raiz.clone(), anterior.clone());
        let nueva = tokio::task::spawn_blocking(move || match version_de(&raiz) {
            v if v == vieja.version => vieja,
            v => Arc::new(armar(&raiz, Some(v))),
        });
        let nueva = nueva.await.unwrap_or(anterior);
        let mut ultima = self.ultima.lock().unwrap_or_else(PoisonError::into_inner);
        *ultima = (Instant::now(), nueva.clone());
        nueva
    }
}

fn resumen(datos: impl AsRef<[u8]>, letras: usize) -> String {
    let mut texto = URL_SAFE_NO_PAD.encode(Sha256::digest(datos));
    texto.truncate(letras);
    texto
}

/// `buildPage(v)`; sin versión, la calcula.
fn armar(raiz: &Path, version: Option<String>) -> Pagina {
    let mirada = SystemTime::now();
    let version = version.unwrap_or_else(|| version_de(raiz));
    let origen = fs::read(raiz.join("client/index.html")).unwrap_or_default();
    let html = pagina_con(raiz, &String::from_utf8_lossy(&origen), &version);
    Pagina {
        etiqueta: format!("\"p-{}\"", resumen(&html, 16)),
        version,
        mirada,
        html: html.into(),
        en_brotli: OnceCell::new(),
        en_gzip: OnceCell::new(),
    }
}

fn pagina_con(raiz: &Path, origen: &str, version: &str) -> String {
    let base = format!("/v/{version}");
    let imports = importmap_de(origen);
    let modulos = modulos_de(raiz, &imports);
    let con_mapa = IMPORTMAP.replace(origen, |_: &Captures| {
        let mut imports = imports.clone();
        for direccion in imports.values_mut() {
            if let Some(d) = direccion.as_str().filter(|d| d.starts_with('/')) {
                *direccion = format!("{base}{d}").into();
            }
        }
        // Los import con ruta absoluta («/shared/…») también van a la versión: un solo módulo por archivo
        let propias = CARPETAS.iter().filter(|(d, _)| !["", "/client"].contains(d));
        for (direccion, _) in propias {
            let direccion = format!("{}/", utf8_percent_encode(direccion, EN_DIRECCION));
            let versionada = format!("{base}{direccion}");
            imports.insert(direccion, versionada.into());
        }
        imports.insert("/js/".to_string(), format!("{base}/client/js/").into());
        let mapa = serde_json::json!({ "imports": imports });
        let precarga: String = modulos
            .iter()
            .map(|m| format!("<link rel=\"modulepreload\" href=\"{base}{m}\">"))
            .collect();
        format!("<script>window.__assetBase=\"{base}\"</script>\n  <script type=\"importmap\">{mapa}</script>\n  {precarga}")
    });
    let al_cliente = format!("${{1}}{base}/client/");
    let con_estilos = ESTILOS.replace_all(&con_mapa, &al_cliente);
    MODULO.replace_all(&con_estilos, &al_cliente).into_owned()
}

fn importmap_de(html: &str) -> Map<String, Value> {
    let mapa = IMPORTMAP.captures(html);
    let mapa = mapa.and_then(|m| serde_json::from_str::<Value>(&m[1]).ok());
    match mapa.map(|mut m| m["imports"].take()) {
        Some(Value::Object(imports)) => imports,
        _ => Map::new(),
    }
}

/// `moduleList(html)`: los módulos que alcanza `js/main.js` con imports estáticos, ordenados.
fn modulos_de(raiz: &Path, imports: &Map<String, Value>) -> BTreeSet<String> {
    let mut vistos = BTreeSet::new();
    let mut faltan = Vec::new();
    let mut por_ver = vec!["/client/js/main.js".to_string()];
    while let Some(direccion) = por_ver.pop() {
        if vistos.contains(&direccion) || faltan.contains(&direccion) {
            continue;
        }
        let codigo = archivo_de(raiz, &direccion).and_then(|a| fs::read(a).ok());
        let Some(codigo) = codigo else {
            faltan.push(direccion);
            continue;
        };
        let codigo = String::from_utf8_lossy(&codigo);
        let importa = IMPORTA.captures_iter(&codigo);
        por_ver.extend(importa.filter_map(|m| destino(&direccion, &m[1], imports)));
        vistos.insert(direccion);
    }
    if !faltan.is_empty() {
        let faltan = faltan.join(", ");
        CONSOLA.avisar(&format!("[estáticos] imports sin archivo: {faltan}"));
    }
    vistos
}

/// A qué dirección lleva un import escrito en otra, o `None` si no es de los nuestros.
fn destino(desde: &str, nombre: &str, imports: &Map<String, Value>) -> Option<String> {
    if nombre.starts_with('/') {
        return Some(unir("/", nombre));
    }
    if nombre.starts_with('.') {
        return Some(unir(desde, nombre));
    }
    if let Some(d) = imports.get(nombre) {
        return d.as_str().map(str::to_string);
    }
    let (carpeta, d) =
        { imports.iter() }.find(|(k, _)| k.ends_with('/') && nombre.starts_with(*k))?;
    Some(format!("{}{}", d.as_str()?, &nombre[carpeta.len()..]))
}

/// `new URL(relativa, desde).pathname`
fn unir(desde: &str, relativa: &str) -> String {
    let relativa = relativa.split(['?', '#']).next().unwrap_or_default();
    let mut partes: Vec<&str> = desde.split('/').collect();
    partes.pop(); // el archivo desde el que se importa
    for parte in relativa.trim_start_matches('/').split('/') {
        match parte {
            "." => {}
            ".." if partes.len() > 1 => {
                partes.pop();
            }
            ".." => {}
            _ => partes.push(parte),
        }
    }
    utf8_percent_encode(&partes.join("/"), EN_DIRECCION).to_string()
}

/// `computeVersion()`: un resumen de la ruta, el tamaño y la fecha de cada archivo servido. De las librerías basta su
/// `package.json`.
fn version_de(raiz: &Path) -> String {
    let mut lineas = Vec::new();
    let mut anotar = |ruta: &Path| {
        let Ok(datos) = fs::metadata(ruta) else {
            return;
        };
        let fecha = datos.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        lineas.push(format!("{}|{}|{fecha:?}", ruta.display(), datos.len()));
    };
    for (direccion, carpeta) in CARPETAS {
        if direccion == "/client" {
            continue; // la misma de «/»
        }
        let carpeta = raiz.join(carpeta);
        if direccion.starts_with("/vendor/") {
            let paquete = { carpeta.ancestors() }.map(|c| c.join("package.json"));
            if let Some(paquete) = paquete.into_iter().find(|p| p.exists()) {
                anotar(&paquete);
            }
        } else {
            recorrer(&carpeta, &mut anotar);
        }
    }
    lineas.sort();
    resumen(lineas.join("\n"), 12)
}

/// `walk(dir, visit)`: sin lo escondido ni `node_modules`.
fn recorrer(carpeta: &PathBuf, ver: &mut impl FnMut(&Path)) {
    let Ok(entradas) = fs::read_dir(carpeta) else {
        return;
    };
    for entrada in entradas.flatten() {
        let nombre = entrada.file_name();
        if nombre == "node_modules" || nombre.as_encoded_bytes().starts_with(b".") {
            continue;
        }
        if entrada.file_type().is_ok_and(|t| t.is_dir()) {
            recorrer(&entrada.path(), ver);
        } else {
            ver(&entrada.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encuentra_los_imports_y_a_donde_llevan() {
        let codigo = "import './a.js';\n  export { x } from \"../b.js\"\nimport {\n  y\n} from 'lib';\nconst z = import('./no.js');\nimport 'mas/c.js'; // import './no.js'\nexport const t = 'no';\n";
        let imports = serde_json::json!({ "lib": "/vendor/lib/l.js", "mas/": "/vendor/mas/" });
        let imports = imports.as_object().unwrap();
        let a = |m: Captures| destino("/client/js/u/main.js", &m[1], imports);
        let salen: Vec<_> = IMPORTA.captures_iter(codigo).filter_map(a).collect();
        let esperados = [
            "/client/js/u/a.js",
            "/client/js/b.js",
            "/vendor/lib/l.js",
            "/vendor/mas/c.js",
        ];
        assert_eq!(salen, esperados);
        assert_eq!(unir("/a/b.js", "../../../c.js?x=1"), "/c.js");
        assert_eq!(unir("/a%20b/c.js", "./d e.js"), "/a%20b/d%20e.js");
        assert_eq!(destino("/a.js", "three", imports), None);
    }
}
