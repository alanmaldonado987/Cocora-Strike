//! Las tablas que escribe `Escritor` son los mismos bytes que los de `packRows` y `packDeltaRows`
//! (`shared/snapshotBinary.js`), con la misma tabla de cadenas y los mismos escapes. Los vectores son de
//! `tools/rust/vectoresProto.mjs`.

use cocora_proto::escribir::{Celda, Diferencia, Escape, Escritor};
use cocora_proto::Tabla;
use serde_json::Value;

fn celda(v: &Value) -> Celda {
    match v {
        Value::Null => Celda::Nada,
        Value::String(s) => Celda::Texto(s.clone().into()),
        v => Celda::Num(v.as_f64().expect("celda")),
    }
}

fn filas(v: &Value) -> Vec<Vec<Celda>> {
    let filas = v.as_array().expect("filas").iter();
    filas
        .map(|f| f.as_array().expect("fila").iter().map(celda).collect())
        .collect()
}

fn hex(datos: &[u8]) -> String {
    datos.iter().map(|b| format!("{b:02x}")).collect()
}

#[test]
fn escribe_los_mismos_bytes() {
    let ruta = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/data/escribir.jsonl");
    let texto = std::fs::read_to_string(ruta).expect("corre node tools/rust/vectoresProto.mjs");
    let mut mensajes = 0;
    for (i, linea) in texto.lines().enumerate() {
        let m: Value = serde_json::from_str(linea).expect("vector");
        let mut escritor = Escritor::default();
        for t in m["tablas"].as_array().expect("tablas") {
            let id = t["id"].as_u64().expect("id") as u8;
            let tabla = Tabla::desde(id).expect("tabla");
            let filas_t = filas(&t["filas"]);
            let datos = if tabla == Tabla::Jugadores {
                let bases = t["bases"].as_array().expect("bases").iter();
                let bases: Vec<Option<Vec<Celda>>> = bases
                    .map(|b| b.as_array().map(|b| b.iter().map(celda).collect()))
                    .collect();
                let ids = t["ids"].as_array().expect("ids").iter();
                let filas: Vec<Diferencia> = ids
                    .zip(&filas_t)
                    .zip(&bases)
                    .map(|((id, fila), base)| Diferencia {
                        id: id.as_u64().expect("id") as u16,
                        fila,
                        base: base.as_deref(),
                    })
                    .collect();
                escritor.diferencial(tabla, &filas)
            } else {
                escritor.filas(tabla, &filas_t)
            };
            assert_eq!(
                hex(&datos),
                t["hex"].as_str().expect("hex"),
                "mensaje {i}, tabla {tabla:?}"
            );
        }
        let textos = m["st"].as_array().expect("st").iter().map(celda);
        assert_eq!(escritor.textos, textos.collect::<Vec<_>>(), "mensaje {i}");
        let escapes = m["bx"].as_array().expect("bx").iter().map(|e| {
            let n = |k: usize| e[k].as_u64().expect("escape") as usize;
            Escape {
                tabla: Tabla::desde(n(0) as u8).expect("tabla"),
                fila: n(1),
                columna: n(2),
                valor: celda(&e[3]),
            }
        });
        assert_eq!(escritor.escapes, escapes.collect::<Vec<_>>(), "mensaje {i}");
        mensajes += 1;
    }
    assert!(mensajes >= 60, "solo {mensajes} mensajes");
}
