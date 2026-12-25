//! Los números de rendimiento de un cliente abierto con `?perf` (`server/perfReport.js`): un renglón por informe en la consola,
//! para leer los de un teléfono sin cables. Solo desde la red local, con los campos conocidos y textos limpios.

use crate::limpieza::{numero_a_texto, recortar};
use cocora_math::js;
use regex::Regex;
use serde_json::Value;
use std::net::IpAddr;
use std::sync::LazyLock;
use std::time::{Duration, Instant};

/// `REPORT_MIN_MS`: un informe por conexión cada tanto.
const CADA_INFORME: Duration = Duration::from_millis(1500);
const MAX_NOMBRE: usize = 20;

/// Lo que no se escribe en una terminal.
static RARO: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"[^\p{L}\p{N} .,:;()/×·%+*\-_\[\]]").expect("expresión mal escrita")
});
static RARO_EN_NOMBRE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[^\p{L}\p{N} _.-]").expect("expresión mal escrita"));

/// `isLanAddress(address)`: este equipo o la red local.
pub fn es_de_la_red(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(ip) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
    }
}

/// `sanitizePerfReport(p)` y `perfReportLine(who, r)`, sin quién lo manda. `None`: no es un informe.
pub fn leer(p: &Value) -> Option<String> {
    let p = p.as_object()?;
    let numero = |k: &str| {
        let v = p.get(k)?.as_f64().filter(|v| v.is_finite())?;
        Some(js::round(v.clamp(-1.0, 1e7) * 10.0) / 10.0)
    };
    let n = |k: &str| numero(k).map_or("?".into(), numero_a_texto);
    let t = |k: &str, max: usize| {
        let texto = p.get(k).and_then(Value::as_str).unwrap_or("");
        RARO.replace_all(&recortar(texto, max), "?").into_owned()
    };
    let tope = numero("cap").filter(|v| *v != 0.0);
    let tope = tope.map(|v| format!(" tope {}", numero_a_texto(v)));
    let nivel = Some(t("level", 24)).filter(|v| !v.is_empty());
    let nivel = nivel.map(|v| format!(" {v}"));
    Some(format!(
        "{} FPS ({}/{} ms, peor {}) · CPU {}/{} · GPU {} · {} Hz{} · {} llamadas {}k tri {} jug · escena {} lienzo {} pantalla {} ×{} · {}{} gob {} · {} {}n {}GB · tex {} js {}MB · red {} · {} · en: {}",
        n("fps"), n("p50"), n("p95"), n("worst"), n("cpuMs"), n("cpu95"), n("gpuMs"), n("hz"),
        tope.unwrap_or_default(), n("calls"), n("tris"), n("players"),
        t("scene", 24), t("canvas", 24), t("css", 24), n("dpr"),
        t("quality", 16), nivel.unwrap_or_default(), t("governor", 60),
        t("gpu", 60), n("cores"), n("mem"), n("tex"), n("heap"),
        t("net", 40), t("state", 24), t("parts", 160),
    ))
}

/// El renglón de un informe ya leído.
pub fn renglon(nombre: Option<&str>, ip: IpAddr, informe: &str) -> String {
    let nombre = nombre.filter(|n| !n.is_empty()).unwrap_or("sin nombre");
    let nombre = RARO_EN_NOMBRE.replace_all(nombre, "?");
    let nombre = recortar(&nombre, MAX_NOMBRE);
    let hora = chrono::Local::now().format("%H:%M:%S");
    format!("[perf] {hora} {nombre} {ip} · {informe}")
}

/// Cuándo se atendió el último informe de una conexión.
#[derive(Default)]
pub struct Espera(Option<Instant>);

impl Espera {
    pub fn deja(&mut self, ahora: Instant) -> bool {
        let deja = self.0.is_none_or(|ultimo| ahora - ultimo >= CADA_INFORME);
        if deja {
            self.0 = Some(ahora);
        }
        deja
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_renglon_es_el_de_node() {
        let ruta = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/data/informe.jsonl");
        let archivo = std::fs::read_to_string(ruta).unwrap();
        for linea in archivo.lines() {
            let v: Vec<String> = serde_json::from_str(linea).unwrap();
            let sale = leer(&serde_json::from_str(&v[0]).unwrap());
            let sale = sale.map(|s| format!("[perf] Ana · {s}"));
            assert_eq!(sale.as_ref(), v.get(1), "{}", v[0]);
        }
    }

    /// Los casos de `test/perfReport.test.js`.
    #[test]
    fn solo_la_red_local() {
        let es = |ip: &str| es_de_la_red(ip.parse().unwrap());
        for ip in [
            "127.0.0.1",
            "::1",
            "::ffff:192.168.1.40",
            "10.0.0.2",
            "172.20.1.1",
            "fe80::1",
            "fd12:3456::1",
        ] {
            assert!(es(ip), "{ip}");
        }
        for ip in ["8.8.8.8", "172.40.1.1", "2001:db8::1"] {
            assert!(!es(ip), "{ip}");
        }
    }

    #[test]
    fn uno_cada_segundo_y_medio() {
        let mut espera = Espera::default();
        let t = Instant::now();
        assert!(espera.deja(t));
        assert!(!espera.deja(t + CADA_INFORME / 2));
        assert!(espera.deja(t + CADA_INFORME));
    }
}
