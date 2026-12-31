//! Lo que se pide al arrancar: por la línea de comandos o, como en `server/index.js`, por variables de entorno.

use crate::admin::{Acceso, Clave};
use crate::red::Proxy;
use crate::sala_prueba;
use std::net::{IpAddr, Ipv4Addr};
use std::path::PathBuf;
use std::time::Duration;

pub const USO: &str = "Uso: cocora-server [--puerto <n>] [--raiz <carpeta>] [--personas <n>]
  [--gracia <ms>] [--gracia-sala <ms>] [--relevo-ficha <ms>] [--panel] [--semilla <n>] [--eco [--bytes-tick <n>]]
Variables, en el sistema o en un archivo .env de la carpeta (las del sistema mandan): PORT (3000), HOST (0.0.0.0, abierto a la red; 127.0.0.1 es solo este equipo), MAX_PLAYERS, PUBLIC_URL, LOG_CONNECTIONS=0,
  COCORA_CANAL=1 (el estado del mundo por UDP, en el mismo número de puerto), COCORA_GRABAR=1, COCORA_GRABAR_DIR, ERROR_LOG_DIR (la carpeta del registro de errores: logs), DATA_DIR (la de las cuentas de los jugadores: datos), ACCOUNTS=0 (sin cuentas), TRUST_PROXY=1 y,
  para el panel /admin, ADMIN_PASSWORD, ADMIN_USER, ADMIN_ALLOWED_IPS y ADMIN_SESSION_HOURS";

/// La sesión del panel más larga.
const MAX_HORAS_SESION: f64 = 24.0 * 30.0;

#[derive(Debug, PartialEq)]
pub struct Opciones {
    pub puerto: u16,
    pub direccion: IpAddr,
    /// La carpeta del proyecto: de ahí salen `client/`, `shared/` y `node_modules/`.
    pub raiz: PathBuf,
    /// `MAX_PLAYERS`
    pub personas: usize,
    /// `MAX_ROOMS`
    pub salas: usize,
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
    /// La carpeta de `cuentas.db`, si hay cuentas (`DATA_DIR`, `ACCOUNTS`).
    pub cuentas_en: Option<PathBuf>,
    /// `TRUST_PROXY`
    pub proxy: Proxy,
    /// Ofrecer el canal UDP. Con un proxy delante no: la dirección por donde entra el jugador no es la de este equipo.
    pub canal: bool,
    /// `ADMIN_*`
    pub admin: Acceso,
    /// Lo maneja quien lo arrancó, por ejemplo `npm start` (`estado.rs`).
    pub panel: bool,
    /// Azar fijo, para que las medidas usen siempre el mismo mapa y el mismo botín.
    pub semilla: Option<u32>,
    /// La sala de prueba de la conexión en vez de la del juego, y lo que ocupan sus ticks.
    pub eco: bool,
    pub bytes_tick: usize,
}

/// `adminConfigFromEnv(env)`
fn acceso(entorno: &impl Fn(&str) -> Option<String>) -> Acceso {
    let variable = |k: &str| entorno(k).filter(|v| !v.is_empty());
    let horas = variable("ADMIN_SESSION_HOURS").and_then(|h| h.trim().parse::<f64>().ok());
    let horas = horas.filter(|h| h.is_finite() && *h > 0.0).unwrap_or(12.0);
    let permitidas = variable("ADMIN_ALLOWED_IPS").unwrap_or_default();
    let permitidas = permitidas.split(',').map(str::trim);
    Acceso {
        clave: variable("ADMIN_PASSWORD").map(Clave::nueva),
        usuario: { variable("ADMIN_USER").as_deref().unwrap_or("admin").trim() }.to_string(),
        permitidas: { permitidas.filter(|p| !p.is_empty()) }
            .map(str::to_string)
            .collect(),
        sesion: Duration::from_secs_f64(horas.min(MAX_HORAS_SESION) * 3600.0),
    }
}

/// La carpeta que se pidió con `--raiz`: hace falta antes que lo demás, porque ahí está el `.env`.
pub fn raiz(argumentos: &[String]) -> PathBuf {
    let mut desde = argumentos.iter().skip_while(|a| *a != "--raiz");
    desde.nth(1).map_or_else(|| ".".into(), PathBuf::from)
}

/// Lee las opciones. Una que no se entiende es un error: arrancar en otro puerto confundiría más.
pub fn leer(
    mut argumentos: impl Iterator<Item = String>,
    entorno: impl Fn(&str) -> Option<String>,
) -> Result<Opciones, String> {
    let variable = |k: &str| entorno(k).filter(|v| !v.trim().is_empty());
    let numero = |k: &str| variable(k).and_then(|v| v.trim().parse::<u32>().ok());
    let direccion = match variable("HOST").as_deref() {
        None => IpAddr::V4(Ipv4Addr::UNSPECIFIED),
        Some("localhost") => IpAddr::V4(Ipv4Addr::LOCALHOST),
        Some(h) => h.parse().map_err(|_| format!("HOST ilegible: {h}"))?,
    };
    let grabar = variable("COCORA_GRABAR").as_deref() == Some("1");
    let proxy = Proxy::nuevo(entorno("TRUST_PROXY").as_deref() == Some("1"));
    let mut o = Opciones {
        puerto: numero("PORT")
            .and_then(|p| p.try_into().ok())
            .filter(|p| *p > 0)
            .unwrap_or(3000),
        direccion,
        raiz: PathBuf::from("."),
        salas: numero("MAX_ROOMS")
            .filter(|n| *n > 0)
            .map_or(crate::salas::POR_DEFECTO, |n| n as usize),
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
        cuentas_en: (entorno("ACCOUNTS").as_deref() != Some("0"))
            .then(|| variable("DATA_DIR").map_or_else(|| "datos".into(), PathBuf::from)),
        proxy,
        canal: variable("COCORA_CANAL").as_deref() == Some("1") && !proxy.confia(),
        admin: acceso(&entorno),
        panel: false,
        semilla: None,
        eco: false,
        bytes_tick: sala_prueba::BYTES_TICK,
    };
    while let Some(nombre) = argumentos.next() {
        if nombre == "--eco" {
            o.eco = true;
            continue;
        }
        if nombre == "--panel" {
            o.panel = true;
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
            "--semilla" => o.semilla = Some(valor.parse().map_err(ilegible)?),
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
        assert_eq!((o.puerto, o.personas, o.bytes_tick), (3000, 24, 800));
        assert_eq!(
            o.direccion,
            IpAddr::V4(Ipv4Addr::UNSPECIFIED),
            "como Node: abierto a la red"
        );
        assert!(!o.canal, "el canal UDP se pide");
        for solo_aqui in ["localhost", "127.0.0.1"] {
            let o = con(&[], &[("HOST", solo_aqui)]).unwrap();
            assert!(o.direccion.is_loopback(), "{solo_aqui}");
        }
        assert!(!o.eco && !o.panel && o.anotar && o.grabar_en.is_none());
        assert_eq!(o.registro_en, PathBuf::from("logs"));
        assert_eq!(o.cuentas_en, Some("datos".into()));
        let en_otra = con(&[], &[("DATA_DIR", "otra")]).unwrap().cuentas_en;
        assert_eq!(en_otra, Some("otra".into()));
        assert_eq!(con(&[], &[("ACCOUNTS", "0")]).unwrap().cuentas_en, None);
        let o = con(
            &["--eco", "--bytes-tick", "9", "--puerto", "0"],
            &[("PORT", "80")],
        );
        let o = o.unwrap();
        assert_eq!((o.puerto, o.bytes_tick, o.eco), (0, 9, true));
        assert!(con(&["--panel"], &[]).unwrap().panel);
        assert_eq!(con(&[], &[]).unwrap().semilla, None, "al azar");
        let fija = con(&["--semilla", "20261211"], &[]).unwrap().semilla;
        assert_eq!(fija, Some(20_261_211));
        assert!(con(&["--semilla", "-1"], &[]).is_err());
        assert_eq!(
            raiz(&["--panel", "--raiz", "a b"].map(String::from)),
            PathBuf::from("a b")
        );
        assert_eq!(raiz(&["--raiz".to_string()]), PathBuf::from("."));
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
        assert_eq!((o.admin.clave, o.proxy), (None, Proxy::nuevo(false)));
    }

    #[test]
    fn el_canal_se_pide_y_detras_de_un_proxy_no_se_ofrece() {
        let canal = |variables: &[(&str, &str)]| con(&[], variables).unwrap().canal;
        assert!(!canal(&[]));
        assert!(canal(&[("COCORA_CANAL", "1")]));
        assert!(!canal(&[("COCORA_CANAL", "1"), ("TRUST_PROXY", "1")]));
    }

    /// Los casos de `test/adminWeb.test.js`.
    #[test]
    fn el_panel_se_configura_por_variables() {
        let de = |variables: &[(&str, &str)]| con(&[], variables).unwrap().admin;
        let a = de(&[
            ("ADMIN_PASSWORD", "una-de-prueba"),
            ("ADMIN_ALLOWED_IPS", " 10.0.0.0/8, 203.0.113.7 ,"),
            ("ADMIN_SESSION_HOURS", "2"),
        ]);
        assert_eq!(a.clave, Some(Clave::nueva("una-de-prueba".into())));
        assert_eq!(a.usuario, "admin");
        assert_eq!(a.permitidas, ["10.0.0.0/8", "203.0.113.7"]);
        assert_eq!(a.sesion, Duration::from_secs(7200));
        for (horas, segundos) in [
            ("", 43200),
            ("-1", 43200),
            ("x", 43200),
            ("9999", 2_592_000),
        ] {
            let a = de(&[("ADMIN_SESSION_HOURS", horas)]);
            assert_eq!(a.sesion.as_secs(), segundos, "{horas}");
        }
    }
}
