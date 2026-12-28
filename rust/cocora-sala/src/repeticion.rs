//! Repite una partida grabada y compara cada tick con lo que se anotó al grabarla: el estado de la sala y, en las partidas
//! congeladas (`tests/data/partidas/`), también los avisos a los clientes. Lo usan `repetir` y `tests/partidas.rs`.

use crate::aviso::Aviso;
use crate::grabacion::{leer_lineas, Grabacion, Linea};
use crate::resumen::{filas, huella};
use crate::sala::Sala;
use cocora_bots::Navegacion;
use cocora_sim::mapa::MapaJugable;
use flate2::write::GzEncoder;
use flate2::Compression;
use serde_json::Value;
use sha1::{Digest, Sha1};
use std::fs::File;
use std::io::Write;
use std::ops::ControlFlow;
use std::path::Path;
use std::time::{Duration, Instant};

/// Un tick recién repetido.
pub struct Paso<'a> {
    pub t: f64,
    pub sala: &'a Sala,
    /// `stateRows(room)`
    pub estado: Value,
    /// Los de las entradas que llegaron antes del tick y los del tick, en orden.
    pub avisos: Vec<Aviso>,
    pub resumen: String,
    pub huella_de_avisos: String,
    pub difiere: Option<Diferencia>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Diferencia {
    Estado,
    Avisos,
}

/// Lo que queda al terminar.
pub struct Repetida {
    pub ticks: u32,
    /// Solo la sala: sin leer el archivo ni armar las mallas.
    pub tardo: Duration,
    /// Los de las entradas que llegaron después del último tick.
    pub sobrantes: Vec<Aviso>,
}

/// La malla del mapa que se juega, recién generado: lo que el servidor construye en otro hilo.
fn construir_malla(sala: &Sala) -> Result<Navegacion, String> {
    let mut mapa =
        MapaJugable::generar(sala.map_id, sala.seed).ok_or("la malla de un mapa que no está")?;
    Navegacion::construir(&mut mapa).ok_or("no se pudo construir la malla".into())
}

/// Repite `g` y llama a `al_tick` después de cada tick; con `Break` se detiene ahí. Falla si la grabación usa algo que la
/// sala no cubre.
pub fn repetir(
    g: Grabacion,
    mut al_tick: impl FnMut(Paso) -> ControlFlow<()>,
) -> Result<Repetida, String> {
    let mut sala = Sala::nueva(g.cabecera.semilla, g.cabecera.empieza);
    if sala.semilla_siguiente != g.cabecera.semilla_siguiente {
        return Err("la sala no nace con la misma semilla de mapa".into());
    }
    let mut anterior = 0.0;
    let mut r = Repetida {
        ticks: 0,
        tardo: Duration::ZERO,
        sobrantes: Vec::new(),
    };
    for linea in g.lineas {
        match linea {
            Linea::Entrada { ms, ev, id, datos } => {
                let antes = Instant::now();
                sala.entrada(&ev, id.as_deref(), &datos, ms).map_err(|e| {
                    format!("la sala de Rust no cubre {e} (después del tick {anterior})")
                })?;
                r.tardo += antes.elapsed();
            }
            Linea::Tick {
                t,
                ms,
                reloj,
                malla,
                manda,
                resumen,
                avisos: esperados,
            } => {
                if malla && sala.navegacion.is_none() {
                    sala.navegacion = Some(construir_malla(&sala)?);
                }
                let antes = Instant::now();
                sala.tick(ms, reloj, manda);
                r.tardo += antes.elapsed();
                r.ticks += 1;
                anterior = t;
                let avisos = sala.sacar_avisos();
                let huella_de_avisos = huella_de_avisos(&avisos);
                let estado = filas(&sala);
                let obtenido = huella(&estado);
                let difiere = if obtenido != resumen {
                    Some(Diferencia::Estado)
                } else if esperados.is_some_and(|e| e != huella_de_avisos) {
                    Some(Diferencia::Avisos)
                } else {
                    None
                };
                let paso = Paso {
                    t,
                    sala: &sala,
                    estado,
                    avisos,
                    resumen: obtenido,
                    huella_de_avisos,
                    difiere,
                };
                if al_tick(paso).is_break() {
                    return Ok(r);
                }
            }
        }
    }
    r.sobrantes = sala.sacar_avisos();
    Ok(r)
}

/// Vuelve a escribir la partida congelada con lo que responde hoy la sala: las mismas entradas, y en cada tick su resumen
/// y sus avisos nuevos. Es para cuando una regla cambia a propósito. Devuelve cuántos ticks cambiaron.
pub fn rehacer(archivo: &Path, salida: &Path) -> Result<u32, String> {
    let error = |e: std::io::Error| format!("{}: {e}", salida.display());
    let grabacion = Grabacion::leer(archivo)?;
    if grabacion.cortada {
        return Err("a la grabación le falta el final".into());
    }
    let mut nuevas = Vec::new();
    repetir(grabacion, |paso| {
        nuevas.push((paso.resumen, paso.huella_de_avisos));
        ControlFlow::Continue(())
    })?;
    let mut nuevas = nuevas.into_iter();
    let mut cambiaron = 0;
    let mut gzip = GzEncoder::new(File::create(salida).map_err(error)?, Compression::best());
    for linea in leer_lineas(archivo)?.0 {
        let v: Value = serde_json::from_str(&linea).map_err(|e| e.to_string())?;
        let mut linea = linea;
        if v["k"] == "t" {
            let (resumen, avisos) = nuevas.next().ok_or("faltó un tick")?;
            // Se cambia el texto y no se escribe otra vez el JSON: así lo que no cambió queda igual byte a byte
            let mut cambio = false;
            for (clave, nuevo) in [("dg", resumen), ("av", avisos)] {
                let Some(viejo) = v[clave].as_str().filter(|viejo| *viejo != nuevo) else {
                    continue;
                };
                linea = linea.replace(
                    &format!("\"{clave}\":\"{viejo}\""),
                    &format!("\"{clave}\":\"{nuevo}\""),
                );
                cambio = true;
            }
            cambiaron += u32::from(cambio);
        }
        writeln!(gzip, "{linea}").map_err(error)?;
    }
    gzip.finish().map_err(error)?;
    Ok(cambiaron)
}

/// `avisosDigest(avisos)` (la huella con la que se congelaron las partidas): 8 cifras hexadecimales.
pub fn huella_de_avisos(avisos: &[Aviso]) -> String {
    let mut texto = String::new();
    for a in avisos {
        let en_hex =
            |bytes: &[u8]| Value::String(bytes.iter().map(|b| format!("{b:02x}")).collect());
        texto.push('[');
        canonico(
            &a.para.texto().map_or(Value::Null, Value::String),
            &mut texto,
        );
        canonico(&Value::from(a.nombre), &mut texto);
        canonico(&a.con_binarios(en_hex), &mut texto);
        texto.push(']');
    }
    let sha = Sha1::digest(texto);
    sha.iter().take(4).map(|b| format!("{b:02x}")).collect()
}

/// `canonical(v)`: un texto por valor, que no depende del orden de las claves ni de cómo escribe los números cada lenguaje.
fn canonico(v: &Value, en: &mut String) {
    match v {
        Value::Null => en.push_str("null;"),
        Value::Bool(b) => en.push_str(&format!("{b};")),
        Value::String(s) => en.push_str(&format!("\"{}:{s}", s.len())),
        Value::Number(n) => {
            let n = n.as_f64().unwrap_or(f64::NAN) + 0.0; // −0 llega por la red como 0
            en.push_str(&format!("#{:x};", n.to_bits()));
        }
        Value::Array(lista) => {
            en.push('[');
            lista.iter().for_each(|v| canonico(v, en));
            en.push(']');
        }
        Value::Object(o) => {
            let mut claves: Vec<&String> = o.keys().collect();
            claves.sort();
            en.push('{');
            for k in claves {
                en.push_str(&format!("\"{}:{k}", k.len()));
                canonico(&o[k], en);
            }
            en.push('}');
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aviso::Para;
    use serde_json::json;

    /// Los mismos avisos y las mismas cifras que da `avisosDigest` en Node.
    #[test]
    fn la_huella_de_los_avisos_es_la_de_node() {
        let suelto = Aviso {
            para: Para::Todos,
            nombre: "player_jumped",
            datos: json!({ "nada": f64::NAN, "n": -0.0, "id": "h1", "y": 1.5 }),
            binarios: Vec::new(),
        };
        let con_tabla = Aviso {
            para: Para::Estos(vec!["h1".into(), "h2".into()]),
            nombre: "world_tick",
            datos: json!({ "a": "ñandú «1»", "b": [1, 2.25, true, null] }),
            binarios: vec![("players", vec![0, 255, 16])],
        };
        assert_eq!(huella_de_avisos(&[suelto, con_tabla]), "8df8ced9");
        assert_eq!(huella_de_avisos(&[]), "da39a3ee");
    }
}
