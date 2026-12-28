//! El archivo `.env` de la carpeta del juego, como lo lee `process.loadEnvFile` de Node en `server/index.js`. Lo que ya está
//! definido en el sistema manda sobre el archivo.
//!
//! No usa la crate `dotenvy`: reemplaza `$X` por la variable, no corta un comentario pegado al valor (`X=1#nota`) y rechaza
//! el archivo entero si una línea no trae `=` o si empieza con BOM. Una contraseña con `$` quedaría distinta de la que lee Node.

use std::collections::HashMap;
use std::io::ErrorKind;
use std::path::Path;

/// `trim_spaces` de Node: también quita saltos de línea.
fn recortar(texto: &str) -> &str {
    texto.trim_matches([' ', '\t', '\n'])
}

/// Lo que sigue a la línea en la que empieza `texto`.
fn tras_la_linea(texto: &str) -> &str {
    texto.split_once('\n').map_or("", |(_, resto)| resto)
}

/// `parseEnv(texto)` de `node:util`, clave por clave y en orden. Si una se repite, vale la última. De esto no se escribe nada en
/// la consola: aquí puede venir la contraseña del panel.
pub fn leer(texto: &str) -> Vec<(String, String)> {
    let limpio = texto.replace('\r', "");
    let mut pares = Vec::new();
    let mut resto = recortar(&limpio);
    while !resto.is_empty() {
        let linea = resto.split('\n').next().unwrap_or_default();
        let clave = linea.split_once('=').map(|(clave, _)| clave);
        let Some(clave) = clave.filter(|c| !c.starts_with('#') && !recortar(c).is_empty()) else {
            resto = recortar(tras_la_linea(resto));
            continue;
        };
        let nombre = recortar(clave);
        let nombre = nombre.strip_prefix("export ").map_or(nombre, recortar);
        let (valor, sigue) = valor(&resto[clave.len() + 1..]);
        pares.push((nombre.to_string(), valor));
        resto = recortar(sigue);
    }
    pares
}

/// El valor que empieza justo después del `=`, y lo que sigue a su línea.
fn valor(desde: &str) -> (String, &str) {
    if let Some(sigue) = desde.strip_prefix('\n') {
        return (String::new(), sigue);
    }
    // Como en Node: con solo espacios tras el `=`, toma la línea siguiente
    let desde = recortar(desde);
    let comilla = desde.chars().next().filter(|c| "\"'`".contains(*c));
    if let Some(comilla) = comilla {
        if let Some((dentro, sigue)) = desde[1..].split_once(comilla) {
            let dentro = if comilla == '"' {
                dentro.replace("\\n", "\n")
            } else {
                dentro.to_string()
            };
            return (dentro, tras_la_linea(sigue));
        }
    }
    let linea = desde.split('\n').next().unwrap_or_default();
    let util = match comilla {
        Some(_) => linea, // sin cerrar: la línea entera, con su comilla
        None => recortar(linea.split('#').next().unwrap_or_default()),
    };
    (util.to_string(), tras_la_linea(desde))
}

/// Dónde buscar las variables: las del sistema y, si falta, las del `.env` de `raiz`. Que no haya archivo es lo normal.
pub fn buscador(raiz: &Path) -> Result<impl Fn(&str) -> Option<String>, String> {
    let archivo = raiz.join(".env");
    let bytes = match std::fs::read(&archivo) {
        Err(e) if e.kind() != ErrorKind::NotFound => {
            return Err(format!("no se pudo leer {}: {e}", archivo.display()));
        }
        leido => leido.unwrap_or_default(),
    };
    let pares = leer(&String::from_utf8_lossy(&bytes));
    let pares: HashMap<String, String> = pares.into_iter().collect();
    Ok(move |k: &str| std::env::var(k).ok().or_else(|| pares.get(k).cloned()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;
    use std::collections::BTreeMap;

    #[derive(Deserialize)]
    struct Caso {
        texto: String,
        pares: Vec<(String, String)>,
    }

    /// Sacados de Node por `tools/rust/vectoresEntorno.mjs`.
    #[test]
    fn lee_lo_mismo_que_node() {
        let casos = include_str!("../tests/data/entorno.jsonl");
        for (i, linea) in casos.lines().enumerate() {
            let caso: Caso = serde_json::from_str(linea).unwrap();
            let leidos: BTreeMap<_, _> = leer(&caso.texto).into_iter().collect();
            let esperados: BTreeMap<_, _> = caso.pares.into_iter().collect();
            assert_eq!(leidos, esperados, "línea {}: {:?}", i + 1, caso.texto);
        }
        assert!(casos.lines().count() > 40);
    }
}
