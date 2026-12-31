//! El registro de errores, `logs/errores-AAAA-MM-DD.log` (`server/clientErrors.js`): lo que avisan los navegadores de los
//! jugadores y los errores del propio servidor. Lo leen las personas y `npm run informes`, así que queda escrito igual que
//! con Node, y los dos servidores pueden escribir en el mismo archivo.
//!
//! Lo que llega de fuera se limpia y se acorta: va a un archivo y a una terminal.

use crate::consola::CONSOLA;
use crate::limpieza::{numero_a_texto, recortar, sin_espacios_al_borde};
use chrono::{DateTime, Local, TimeDelta};
use serde_json::Value;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};

/// `MAX_FILE_BYTES`: cuando un archivo lo pasa, no se le escribe más.
const MAX_BYTES_ARCHIVO: u64 = 5 * 1024 * 1024;
/// `KEEP_DAYS`
const DIAS_GUARDADOS: TimeDelta = TimeDelta::days(14);
const MAX_VECES: f64 = 1e6;

/// `clean(v, max)`: en un renglón, sin caracteres de control ni secuencias de la terminal.
fn renglon(texto: &str, max: usize) -> String {
    let mut sale = String::new();
    let mut en_control = false;
    for c in recortar(texto, max).chars() {
        if !c.is_control() {
            sale.push(c);
        } else if !en_control {
            sale.push(' ');
        }
        en_control = c.is_control();
    }
    sin_espacios_al_borde(&sale).to_string()
}

/// `clean(v, max, true)`: igual, con sus saltos de línea.
fn renglones(texto: &str, max: usize) -> String {
    let limpio: String = { recortar(texto, max).chars() }
        .map(|c| if c.is_control() && c != '\n' { ' ' } else { c })
        .collect();
    sin_espacios_al_borde(&limpio).to_string()
}

/// `String(v ?? '')`
fn texto_js(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => numero_a_texto(n.as_f64().unwrap_or(f64::NAN)),
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().map(texto_js).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}

/// `indent(s)`. Nada de lo que llega de fuera empieza un renglón: solo así no puede fingir otra cabecera.
fn sangria(texto: &str) -> String {
    let lineas: Vec<_> = texto.split('\n').map(|l| format!("    {l}")).collect();
    lineas.join("\n")
}

/// El aviso de un navegador, ya limpio.
pub struct Aviso {
    /// Lo que va al archivo.
    pub texto: String,
    /// Lo que sale en la consola.
    pub linea: String,
}

/// `sanitizeClientError(p)` y el texto que arma `mountClientErrors`. `None`: no es un aviso.
pub fn leer_aviso(p: &Value, ip: IpAddr) -> Option<Aviso> {
    let clase = match p["kind"].as_str()? {
        "error" => "ERROR",
        "congelado" => "CONGELADO",
        "grafica" => "GRÁFICA",
        "cierre" => "CIERRE DE GOLPE",
        "medida" => "MEDIDA",
        _ => return None,
    };
    let mensaje = p["message"].as_str()?;
    if sin_espacios_al_borde(mensaje).is_empty() {
        return None;
    }
    let datos: Vec<(String, String)> = { p["ctx"].as_object().into_iter().flatten().take(24) }
        .filter_map(|(k, v)| {
            let v = match v {
                Value::Bool(b) => if *b { "sí" } else { "no" }.into(),
                Value::String(_) | Value::Number(_) => renglon(&texto_js(v), 100),
                _ => return None,
            };
            Some((renglon(k, 24), v))
        })
        .collect();
    let quien = datos.iter().find(|(k, _)| k == "jugador").map(|(_, v)| v);
    let quien = quien.filter(|v| !v.is_empty()).map_or("sin nombre", |v| v);
    let veces = p["count"].as_f64().filter(|n| n.fract() == 0.0 && *n > 1.0);
    let veces = veces.map(|n| format!(" · {} veces", n.min(MAX_VECES)));
    let cabecera = format!("{clase} · {quien} ({ip}){}", veces.unwrap_or_default());
    let resto: Vec<_> = { datos.iter().filter(|(k, _)| k != "jugador") }
        .map(|(k, v)| format!("{k}: {v}"))
        .collect();
    let mensaje = renglones(mensaje, 1500);
    let primera = mensaje.split('\n').next().unwrap_or("");
    let linea = format!("[error de jugador] {cabecera} · {}", recortar(primera, 160));
    let mut texto = format!("{cabecera}\n{}", sangria(&mensaje));
    let mas = [
        resto.join(" · "),
        renglones(&texto_js(&p["stack"]), 3000),
        renglon(&texto_js(&p["agent"]), 200),
    ];
    for parte in mas.iter().filter(|parte| !parte.is_empty()) {
        texto = format!("{texto}\n{}", sangria(parte));
    }
    Some(Aviso { texto, linea })
}

/// Si es un registro de este programa (`FILE`), su día.
fn dia_del_archivo(nombre: &str) -> Option<&str> {
    let dia = nombre.strip_prefix("errores-")?.strip_suffix(".log")?;
    let forma = |(i, b): (usize, u8)| match i {
        4 | 7 => b == b'-',
        _ => b.is_ascii_digit(),
    };
    (dia.len() == 10 && dia.bytes().enumerate().all(forma)).then_some(dia)
}

fn dia(cuando: DateTime<Local>) -> String {
    cuando.format("%Y-%m-%d").to_string()
}

#[derive(Default)]
struct Estado {
    /// La carpeta no se deja escribir (instalado sin permiso): queda la consola.
    roto: bool,
    /// El último día en que se escribió.
    dia: String,
}

/// `createErrorFile({ dir })`
pub struct Registro {
    carpeta: PathBuf,
    estado: Mutex<Estado>,
}

impl Registro {
    pub fn en(carpeta: PathBuf) -> Self {
        Self {
            carpeta,
            estado: Mutex::default(),
        }
    }

    /// Los atascos de los pasos de los jugadores, en `tirones-AAAA-MM-DD.log`, aparte de los errores. Si no se puede
    /// escribir, se pierde el renglón: es solo una medida.
    pub fn tirones(&self, renglon: &str) {
        let ahora = Local::now();
        let ruta = self.carpeta.join(format!("tirones-{}.log", dia(ahora)));
        if fs::metadata(&ruta).is_ok_and(|m| m.len() > MAX_BYTES_ARCHIVO) {
            return;
        }
        let _ = fs::create_dir_all(&self.carpeta).and_then(|()| {
            let mut archivo = OpenOptions::new().append(true).create(true).open(&ruta)?;
            archivo.write_all(format!("[{}] {renglon}\n", ahora.format("%H:%M:%S")).as_bytes())
        });
    }

    /// `write(text)`: al momento, porque si el servidor se está cayendo no hay otra ocasión.
    pub fn escribir(&self, texto: &str) {
        let mut estado = self.estado.lock().unwrap_or_else(PoisonError::into_inner);
        if estado.roto {
            return;
        }
        if let Err(e) = self.agregar(&mut estado.dia, texto, Local::now()) {
            estado.roto = true;
            let carpeta = self.carpeta.display();
            CONSOLA.decir(&format!("[errores] no se puede escribir en {carpeta}: {e}"));
        }
    }

    fn agregar(&self, ultimo: &mut String, texto: &str, ahora: DateTime<Local>) -> io::Result<()> {
        let hoy = dia(ahora);
        if *ultimo != hoy {
            fs::create_dir_all(&self.carpeta)?;
            self.borrar_viejos(&dia(ahora - DIAS_GUARDADOS))?;
            ultimo.clone_from(&hoy);
        }
        let ruta = self.carpeta.join(format!("errores-{hoy}.log"));
        let mut archivo = OpenOptions::new().append(true).create(true).open(ruta)?;
        if archivo.metadata()?.len() > MAX_BYTES_ARCHIVO {
            return Ok(());
        }
        // En una sola escritura: Node puede estar agregando al mismo archivo
        let entrada = format!("[{}] {texto}\n", ahora.format("%H:%M:%S"));
        archivo.write_all(entrada.as_bytes())
    }

    /// `prune(today)`
    fn borrar_viejos(&self, limite: &str) -> io::Result<()> {
        for entrada in fs::read_dir(&self.carpeta)? {
            let entrada = entrada?;
            let nombre = entrada.file_name();
            let dia = nombre.to_str().and_then(dia_del_archivo);
            if dia.is_some_and(|d| d < limite) {
                fs::remove_file(entrada.path())?;
            }
        }
        Ok(())
    }

    /// `captureServerErrors(file)`: un pánico, de la sala o de donde sea, queda además en el registro.
    pub fn anotar_panicos(self: Arc<Self>) {
        let anterior = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |p| {
            anterior(p);
            CONSOLA.guardar(&p.to_string());
            self.escribir(&format!("SERVIDOR\n{}", sangria(&p.to_string())));
        }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_panico_queda_en_el_registro() {
        let carpeta = std::env::temp_dir().join(format!("cocora-panico-{}", std::process::id()));
        Arc::new(Registro::en(carpeta.clone())).anotar_panicos();
        let hilo = std::thread::spawn(|| panic!("se rompió\nla sala"));
        assert!(hilo.join().is_err());
        let archivo = fs::read_dir(&carpeta).unwrap().next().unwrap().unwrap();
        let texto = fs::read_to_string(archivo.path()).unwrap();
        fs::remove_dir_all(&carpeta).unwrap();
        assert!(texto.contains("] SERVIDOR\n    panicked at "), "{texto}");
        assert!(texto.contains("\n    se rompió\n    la sala\n"), "{texto}");
    }

    #[test]
    fn solo_son_del_registro_los_que_tienen_fecha() {
        assert_eq!(
            dia_del_archivo("errores-2026-12-24.log"),
            Some("2026-12-24")
        );
        for otro in [
            "errores-2026-12-24.log.txt",
            "errores-2026-1-2.log",
            "errores-20261224-1.log",
            "apuntes.txt",
        ] {
            assert_eq!(dia_del_archivo(otro), None, "{otro}");
        }
    }
}
