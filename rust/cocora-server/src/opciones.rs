//! Lo que se pide al arrancar: por la línea de comandos o, como en `server/index.js`, por variables de entorno.

use crate::sala_prueba;
use std::net::{IpAddr, Ipv4Addr};
use std::path::PathBuf;
use std::time::Duration;

pub const USO: &str = "Uso: cocora-server [--puerto <n>] [--raiz <carpeta>] [--personas <n>]
  [--gracia <ms>] [--gracia-sala <ms>] [--relevo-ficha <ms>] [--eco [--bytes-tick <n>]]
Variables: PORT, HOST (0.0.0.0 abre la red local), MAX_PLAYERS, PUBLIC_URL, LOG_CONNECTIONS=0,
  COCORA_GRABAR=1, COCORA_GRABAR_DIR y ERROR_LOG_DIR (la carpeta del registro de errores: logs)";

#[derive(Debug, PartialEq)]
pub struct Opciones {
    pub puerto: u16,
    pub direccion: IpAddr,
    /// La carpeta del proyecto: de ahí salen `client/`, `shared/` y `node_modules/`.
    pub raiz: PathBuf,
    /// `MAX_PLAYERS`
    pub personas: usize,
    /// `RESUME_GRACE_MS`, `RESUME_GRACE_LOBBY_MS` y `TOKEN_OVERLAP_MS`: las pruebas los acortan.
    pub gracia: Duration,
    pub gracia_sala: Duration,
    pub relevo_ficha: Duration,
    pub direccion_publica: Option<String>,
    pub anotar: bool,
    /// Dónde grabar la sesión, si se pide.
    pub grabar_en: Option<PathBuf>,
    /// Dónde va el registro de errores.
    pub registro_en: PathBuf,
    /// La sala de prueba de la conexión en vez de la del juego, y lo que ocupan sus ticks.
    pub eco: bool,
    pub bytes_tick: usize,
}

/// Lee las opciones. Una que no se entiende es un error: arrancar en otro puerto confundiría más.
pub fn leer(
    mut argumentos: impl Iterator<Item = String>,
    entorno: impl Fn(&str) -> Option<String>,
) -> Result<Opciones, String> {
    let variable = |k: &str| entorno(k).filter(|v| !v.trim().is_empty());
    let numero = |k: &str| variable(k).and_then(|v| v.trim().parse::<u32>().ok());
    let direccion = match variable("HOST").as_deref() {
        None | Some("localhost") => IpAddr::V4(Ipv4Addr::LOCALHOST),
        Some(h) => h.parse().map_err(|_| format!("HOST ilegible: {h}"))?,
    };
    let grabar = variable("COCORA_GRABAR").as_deref() == Some("1");
    let mut o = Opciones {
        puerto: numero("PORT")
            .and_then(|p| p.try_into().ok())
            .filter(|p| *p > 0)
            .unwrap_or(3001),
        direccion,
        raiz: PathBuf::from("."),
        personas: numero("MAX_PLAYERS")
            .filter(|n| *n > 0)
            .map_or(24, |n| n as usize),
        gracia: Duration::from_secs(60),
        gracia_sala: Duration::from_secs(30),
        relevo_ficha: Duration::from_secs(10),
        direccion_publica: variable("PUBLIC_URL").map(|v| v.trim().to_string()),
        anotar: entorno("LOG_CONNECTIONS").as_deref() != Some("0"),
        grabar_en: grabar.then(|| {
            variable("COCORA_GRABAR_DIR").map_or_else(|| "recordings".into(), PathBuf::from)
        }),
        registro_en: variable("ERROR_LOG_DIR").map_or_else(|| "logs".into(), PathBuf::from),
        eco: false,
        bytes_tick: sala_prueba::BYTES_TICK,
    };
    while let Some(nombre) = argumentos.next() {
        if nombre == "--eco" {
            o.eco = true;
            continue;
        }
        let valor = argumentos
            .next()
            .ok_or(format!("falta el valor de {nombre}"))?;
        let ilegible = |_| format!("valor ilegible en {nombre}: {valor}");
        let ms = || valor.parse().map(Duration::from_millis).map_err(ilegible);
        match nombre.as_str() {
            "--puerto" => o.puerto = valor.parse().map_err(ilegible)?,
            "--raiz" => o.raiz = PathBuf::from(valor),
            "--personas" => o.personas = valor.parse().map_err(ilegible)?,
            "--gracia" => o.gracia = ms()?,
            "--gracia-sala" => o.gracia_sala = ms()?,
            "--relevo-ficha" => o.relevo_ficha = ms()?,
            "--bytes-tick" => o.bytes_tick = valor.parse().map_err(ilegible)?,
            _ => return Err(format!("opción desconocida: {nombre}")),
        }
    }
    Ok(o)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn con(argumentos: &[&str], entorno: &[(&str, &str)]) -> Result<Opciones, String> {
        let buscar = |k: &str| {
            let par = entorno.iter().find(|(nombre, _)| *nombre == k);
            par.map(|(_, v)| v.to_string())
        };
        leer(argumentos.iter().map(ToString::to_string), buscar)
    }

    #[test]
    fn lee_las_opciones_y_rechaza_lo_que_no_entiende() {
        let o = con(&[], &[]).unwrap();
        assert_eq!((o.puerto, o.personas, o.bytes_tick), (3001, 24, 800));
        assert!(o.direccion.is_loopback(), "sin pedirlo no se abre a la red");
        assert!(!o.eco && o.anotar && o.grabar_en.is_none());
        assert_eq!(o.registro_en, PathBuf::from("logs"));
        let o = con(
            &["--eco", "--bytes-tick", "9", "--puerto", "0"],
            &[("PORT", "80")],
        );
        let o = o.unwrap();
        assert_eq!((o.puerto, o.bytes_tick, o.eco), (0, 9, true));
        assert!(con(&["--puerto"], &[]).is_err());
        assert!(con(&["--puerto", "70000"], &[]).is_err());
        assert!(con(&["--port", "3000"], &[]).is_err());
    }

    #[test]
    fn las_variables_de_entorno_son_las_de_node() {
        let o = con(
            &[],
            &[
                ("PORT", "3100"),
                ("HOST", "0.0.0.0"),
                ("MAX_PLAYERS", "0"),
                ("LOG_CONNECTIONS", "0"),
                ("PUBLIC_URL", " "),
                ("COCORA_GRABAR", "1"),
            ],
        );
        let o = o.unwrap();
        assert_eq!((o.puerto, o.personas, o.anotar), (3100, 24, false));
        assert!(o.direccion.is_unspecified());
        assert_eq!(o.direccion_publica, None);
        assert_eq!(o.grabar_en, Some("recordings".into()));
        assert!(con(&[], &[("HOST", "aquí")]).is_err());
    }
}
