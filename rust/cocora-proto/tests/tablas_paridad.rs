//! Las tablas del `world_tick` dan lo mismo que `shared/snapshotBinary.js`, bit a bit, con los vectores de
//! `tools/rust/vectoresProto.mjs`; y un mensaje dañado da `Err`, nunca `panic!`.

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

use cocora_proto::{leer_tabla, ErrorProto, Tabla};

/// Anota la reserva más grande del hilo, para comprobar que `n` no reserva memoria por sí solo.
struct Medidor;

thread_local! {
    static MAYOR: Cell<usize> = const { Cell::new(0) };
}

fn anotar(n: usize) {
    let _ = MAYOR.try_with(|m| m.set(m.get().max(n)));
}

unsafe impl GlobalAlloc for Medidor {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        anotar(l.size());
        System.alloc(l)
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l)
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, n: usize) -> *mut u8 {
        anotar(n);
        System.realloc(p, l, n)
    }
}

#[global_allocator]
static MEDIDOR: Medidor = Medidor;

struct Vector {
    linea: usize,
    tabla: Tabla,
    datos: Vec<u8>,
    esperado: Vec<u64>,
}

fn vectores() -> Vec<Vector> {
    let ruta = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/data/tablas.txt");
    let texto = std::fs::read_to_string(ruta).expect("corre node tools/rust/vectoresProto.mjs");
    let lista: Vec<Vector> = texto
        .lines()
        .enumerate()
        .map(|(i, l)| {
            let mut partes = l.split(' ');
            let id: u8 = partes.next().unwrap().parse().unwrap();
            let hex = partes.next().unwrap();
            let bits = partes.next().unwrap();
            Vector {
                linea: i + 1,
                tabla: Tabla::desde(id).unwrap(),
                datos: (0..hex.len())
                    .step_by(2)
                    .map(|k| u8::from_str_radix(&hex[k..k + 2], 16).unwrap())
                    .collect(),
                esperado: bits
                    .split(',')
                    .map(|b| u64::from_str_radix(b, 16).unwrap())
                    .collect(),
            }
        })
        .collect();
    assert!(lista.len() > 200, "solo {} líneas de vectores", lista.len());
    lista
}

/// A qué fila y columna corresponde cada posición de la lista plana esperada.
fn sitios(tabla: Tabla, esperado: &[u64]) -> Vec<String> {
    let columnas = tabla.columnas().len();
    let mut out = vec!["número de filas".to_string()];
    let mut fila = 0;
    while out.len() < esperado.len() {
        if tabla == Tabla::Jugadores {
            let mascara = f64::from_bits(esperado[out.len() + 1]) as u32;
            out.push(format!("fila {fila}, id"));
            out.push(format!("fila {fila}, máscara"));
            for c in (0..columnas).filter(|c| mascara & (1 << c) != 0) {
                out.push(format!("fila {fila}, columna {c}"));
            }
        } else {
            for c in 0..columnas {
                out.push(format!("fila {fila}, columna {c}"));
            }
        }
        fila += 1;
    }
    out
}

fn bits(v: &[f64]) -> Vec<u64> {
    v.iter().map(|x| x.to_bits()).collect()
}

#[test]
fn tablas_iguales() {
    for v in vectores() {
        let donde = format!("línea {} ({:?})", v.linea, v.tabla);
        let salida = match leer_tabla(v.tabla, &v.datos) {
            Ok(s) => bits(&s),
            Err(e) => panic!("{donde}: {e}"),
        };
        let sitios = sitios(v.tabla, &v.esperado);
        for (i, esperado) in v.esperado.iter().enumerate() {
            assert!(
                salida.get(i) == Some(esperado),
                "{donde}, {}: {:?} en vez de {}",
                sitios[i],
                salida.get(i).map(|b| f64::from_bits(*b)),
                f64::from_bits(*esperado)
            );
        }
        assert_eq!(salida.len(), v.esperado.len(), "{donde}: sobran valores");
    }
}

#[test]
fn mensajes_danados() {
    for v in vectores() {
        let donde = format!("línea {} ({:?})", v.linea, v.tabla);
        for corte in 0..v.datos.len() {
            let r = leer_tabla(v.tabla, &v.datos[..corte]);
            assert!(
                matches!(r, Err(ErrorProto::Corto { en, faltan }) if en <= corte && faltan > 0),
                "{donde}, cortado en el byte {corte}: {r:?}"
            );
        }
        let mut largo = v.datos.clone();
        largo.extend_from_slice(&[0xff; 8]);
        assert_eq!(
            leer_tabla(v.tabla, &largo).map(|s| bits(&s)),
            Ok(v.esperado),
            "{donde}, con 8 bytes de más"
        );
    }

    // n = 65535 sin filas detrás: falla sin reservar memoria para ellas
    for tabla in [
        Tabla::Jugadores,
        Tabla::Fauna,
        Tabla::Vehiculos,
        Tabla::Drones,
    ] {
        MAYOR.with(|m| m.set(0));
        let r = leer_tabla(tabla, &[0xff, 0xff]);
        let mayor = MAYOR.with(Cell::get);
        assert!(
            matches!(r, Err(ErrorProto::Corto { en: 2, .. })),
            "{tabla:?}: {r:?}"
        );
        assert!(mayor < 1024, "{tabla:?}: reservó {mayor} bytes");
    }

    assert_eq!(Tabla::desde(4), Err(ErrorProto::TablaDesconocida(4)));
    assert_eq!(Tabla::desde(255), Err(ErrorProto::TablaDesconocida(255)));
}
