//! Texto y GLB comprimidos con brotli o gzip, una vez por archivo, en la carpeta temporal del sistema
//! (`server/staticFiles.js`). En el mismo equipo no se comprime: no hay red que ahorrar.

use crate::consola::CONSOLA;
use axum::http::header::ACCEPT_ENCODING;
use axum::http::HeaderMap;
use flate2::write::GzEncoder;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, Metadata};
use std::io::{self, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use tokio::sync::{OnceCell, Semaphore};

/// `MIN_COMPRESS_BYTES`: menos que un paquete no gana nada.
const MIN_BYTES: u64 = 1400;
const MAX_BYTES: u64 = 24 * 1024 * 1024;
/// Un comprimido que no baja de esto no vale la pena.
const MAX_PROPORCION: f64 = 0.92;
/// Cuántos archivos se comprimen a la vez, como en Node: la partida necesita los demás núcleos.
const A_LA_VEZ: usize = 4;
const CALIDAD_ARCHIVO: i32 = 5;
const CALIDAD_PAGINA: i32 = 11;
const NIVEL_GZIP: u32 = 6;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Forma {
    Brotli,
    Gzip,
}

impl Forma {
    /// Como va en `Content-Encoding`.
    pub fn nombre(self) -> &'static str {
        match self {
            Forma::Brotli => "br",
            Forma::Gzip => "gzip",
        }
    }

    fn comprimir(self, datos: &[u8], calidad: i32) -> io::Result<Vec<u8>> {
        match self {
            Forma::Brotli => {
                let mut salen = Vec::new();
                let opciones = brotli::enc::BrotliEncoderParams {
                    quality: calidad,
                    size_hint: datos.len(),
                    ..Default::default()
                };
                brotli::BrotliCompress(&mut &datos[..], &mut salen, &opciones)?;
                Ok(salen)
            }
            Forma::Gzip => {
                let nivel = flate2::Compression::new(NIVEL_GZIP);
                let mut gzip = GzEncoder::new(Vec::new(), nivel);
                gzip.write_all(datos)?;
                gzip.finish()
            }
        }
    }

    pub fn pagina(self, html: &[u8]) -> io::Result<Vec<u8>> {
        self.comprimir(html, CALIDAD_PAGINA)
    }
}

/// `COMPRESSIBLE`: texto, y los GLB, que quedan en la mitad.
pub fn se_comprime(extension: &str) -> bool {
    let si = [
        "js", "mjs", "css", "html", "json", "svg", "glb", "gltf", "bin",
    ];
    si.contains(&extension)
}

/// `encodingFor(req, ext, size)`: en qué forma se le manda a quien lo pide.
pub fn forma_para(ip: IpAddr, cabeceras: &HeaderMap, bytes: u64) -> Option<Forma> {
    let aqui = [
        IpAddr::V4(Ipv4Addr::LOCALHOST),
        IpAddr::V6(Ipv6Addr::LOCALHOST),
    ];
    if aqui.contains(&ip.to_canonical()) || !(MIN_BYTES..=MAX_BYTES).contains(&bytes) {
        return None;
    }
    let acepta = cabeceras.get(ACCEPT_ENCODING)?.to_str().ok()?;
    let acepta = |forma: Forma| {
        let mut formas = acepta.split(',').filter_map(|f| f.split(';').next());
        formas.any(|f| f.trim() == forma.nombre())
    };
    { [Forma::Brotli, Forma::Gzip].into_iter() }.find(|f| acepta(*f))
}

type Trabajo = Arc<OnceCell<Option<PathBuf>>>;

pub struct Comprimidos {
    carpeta: PathBuf,
    /// Compresiones en curso o hechas, por su clave.
    trabajos: Mutex<HashMap<String, Trabajo>>,
    turnos: Semaphore,
}

impl Comprimidos {
    pub fn nuevo() -> Self {
        Self {
            carpeta: std::env::temp_dir().join("cocora-comprimidos-rust"),
            trabajos: Mutex::default(),
            turnos: Semaphore::new(A_LA_VEZ),
        }
    }

    /// `compressedFile(file, st, encoding)`: el comprimido y su tamaño, o `None` si no se pudo o no gana nada. También si lo
    /// borraron: esta vez va sin comprimir y la siguiente se vuelve a hacer.
    pub async fn de(
        &self,
        archivo: &Path,
        datos: &Metadata,
        forma: Forma,
    ) -> Option<(PathBuf, u64)> {
        let clave = clave(archivo, datos, forma);
        let trabajo = self.con_trabajos(|t| t.entry(clave.clone()).or_default().clone());
        let destino = trabajo
            .get_or_init(|| self.hacer(archivo, &clave, forma))
            .await;
        let destino = destino.as_ref()?;
        if let Ok(hecho) = tokio::fs::metadata(destino).await {
            return Some((destino.clone(), hecho.len()));
        }
        self.con_trabajos(|t| {
            if t.get(&clave).is_some_and(|t| Arc::ptr_eq(t, &trabajo)) {
                t.remove(&clave);
            }
        });
        None
    }

    fn con_trabajos<T>(&self, usar: impl FnOnce(&mut HashMap<String, Trabajo>) -> T) -> T {
        usar(&mut self.trabajos.lock().unwrap_or_else(PoisonError::into_inner))
    }

    async fn hacer(&self, archivo: &Path, clave: &str, forma: Forma) -> Option<PathBuf> {
        let destino = self.carpeta.join(format!("{clave}.{}", forma.nombre()));
        let _turno = self.turnos.acquire().await.ok()?;
        let (origen, carpeta) = (archivo.to_path_buf(), self.carpeta.clone());
        let hecho = tokio::task::spawn_blocking(move || {
            comprimir_en(&origen, &carpeta, &destino, forma).map(|vale| vale.then_some(destino))
        });
        match hecho.await.ok()? {
            Ok(destino) => destino,
            Err(e) => {
                let cual = archivo.display();
                CONSOLA.avisar(&format!("[estáticos] sin comprimir: {cual}: {e}"));
                None
            }
        }
    }
}

/// Escribe el comprimido si no estaba. Falso si no gana nada.
fn comprimir_en(origen: &Path, carpeta: &Path, destino: &Path, forma: Forma) -> io::Result<bool> {
    if destino.exists() {
        return Ok(true);
    }
    let crudo = fs::read(origen)?;
    let comprimido = forma.comprimir(&crudo, CALIDAD_ARCHIVO)?;
    if comprimido.len() as f64 > crudo.len() as f64 * MAX_PROPORCION {
        return Ok(false);
    }
    fs::create_dir_all(carpeta)?;
    // Con otro nombre hasta que está completo: otro servidor puede estar leyendo la misma carpeta
    let a_medias = destino.with_extension(format!("{}.{}", forma.nombre(), std::process::id()));
    fs::write(&a_medias, comprimido)?;
    fs::rename(&a_medias, destino)?;
    Ok(true)
}

fn clave(archivo: &Path, datos: &Metadata, forma: Forma) -> String {
    let que = format!(
        "{}|{}|{:?}|{}",
        archivo.display(),
        datos.len(),
        datos.modified().ok(),
        forma.nombre()
    );
    let resumen = Sha256::digest(que);
    resumen[..16].iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_quien_se_le_comprime_y_como() {
        let forma = |ip: &str, acepta: &str, bytes| {
            let mut c = HeaderMap::new();
            c.insert(ACCEPT_ENCODING, acepta.parse().unwrap());
            forma_para(ip.parse().unwrap(), &c, bytes)
        };
        let telefono = "192.168.1.50";
        assert_eq!(forma(telefono, "gzip, br;q=1.0", 5000), Some(Forma::Brotli));
        assert_eq!(forma(telefono, "gzip", 5000), Some(Forma::Gzip));
        assert_eq!(forma(telefono, "zstd", 5000), None);
        assert_eq!(forma(telefono, "br", MIN_BYTES - 1), None);
        assert_eq!(forma(telefono, "br", MAX_BYTES + 1), None);
        for aqui in ["127.0.0.1", "::1", "::ffff:127.0.0.1"] {
            assert_eq!(forma(aqui, "br", 5000), None, "{aqui}");
        }
    }
}
