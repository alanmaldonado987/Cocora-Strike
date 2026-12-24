//! La bitácora de `SimCliente`: las llamadas que recibió el WASM en una partida repetida (`tools/replay/simLog.mjs`),
//! con la salida de cada paso. `repetir` las da otra vez en Rust nativo y compara cada salida bit a bit: así se sabe que
//! el WASM y el servidor nativo juegan igual (cierre de la fase 1 de docs/MIGRACION_RUST.md).
//!
//! Todo va en little-endian. Un texto es un `u32` de largo y su UTF-8; un registro del puente, `u32` tipos + bytes, `u32`
//! números + `f64` y un texto con los suyos unidos por `\u{1}`. Cada registro de la bitácora empieza con un `u8`:
//!
//! | Tipo | Contenido |
//! |---|---|
//! | 1 mapa | texto `mapId`, `f64` semilla, texto con el sha de `mapHash` |
//! | 2 colisionadores | `u32` n, n × `u32`, 3n × `f64` |
//! | 3 reloj | `f64` |
//! | 4 levadizo | texto fase, 2 × `f64` |
//! | 5 puente | `u32`, `u32`, `u8` |
//! | 6 paso | `f64` dt, registro de entrada, `u8` ok y, si es 1, registro de salida |
//! | 7 fin | `u64` pasos |

use crate::cliente::SimCliente;
use crate::mapa::MapaJugable;
use crate::puente::{
    campos_estado, campos_eventos, campos_vehiculo, Registro, T_AUSENTE, T_BOOL, T_NULO, T_NUM,
    T_OBJETO, T_TEXTO,
};
use std::fmt;
use std::io::{ErrorKind, Read};

const MAPA: u8 = 1;
const COLISIONADORES: u8 = 2;
const RELOJ: u8 = 3;
const LEVADIZO: u8 = 4;
const PUENTE: u8 = 5;
const PASO: u8 = 6;
const FIN: u8 = 7;

/// Separa los textos de un registro (`SEPARADOR` de `cocora-wasm/src/cliente.rs`).
const SEPARADOR: char = '\u{1}';

/// Lo más que puede medir una lista o un texto (elementos o bytes). El mapa con más colisionadores tiene unos 47.000: un
/// largo mayor que esto es un dato dañado.
const LARGO_MAX: u32 = 1 << 20;

/// Lo que se repitió sin diferencias.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Resumen {
    pub mapas: u32,
    pub pasos: u64,
}

/// Por qué una bitácora no se repite igual.
#[derive(Clone, Debug, PartialEq)]
pub enum Fallo {
    /// La bitácora está cortada o dañada, o trae una llamada que este núcleo no acepta
    Formato(String),
    /// El mapa que se genera aquí no es el grabado (`mapHash`)
    Mapa {
        map_id: String,
        esperado: String,
        obtenido: String,
    },
    /// El paso `paso` (desde 1, contando toda la bitácora) no da lo grabado; `campo` es el primero distinto, u `ok` si
    /// solo uno de los dos dio error
    Paso {
        paso: u64,
        campo: String,
        esperado: String,
        obtenido: String,
    },
}

impl fmt::Display for Fallo {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Fallo::Formato(m) => write!(f, "bitácora ilegible: {m}"),
            Fallo::Mapa {
                map_id,
                esperado,
                obtenido,
            } => write!(
                f,
                "mapa {map_id} distinto: grabado {esperado}, nativo {obtenido}"
            ),
            Fallo::Paso {
                paso,
                campo,
                esperado,
                obtenido,
            } => write!(
                f,
                "paso {paso}, campo {campo}: grabado {esperado}, nativo {obtenido}"
            ),
        }
    }
}

impl std::error::Error for Fallo {}

/// Lee los datos de la bitácora. Lo que falte o no cuadre es `Fallo::Formato`.
struct Lector<'a, R: Read> {
    entrada: &'a mut R,
    /// Los bytes del último `bytes`; se reutiliza.
    buf: Vec<u8>,
}

impl<R: Read> Lector<'_, R> {
    fn fijos<const N: usize>(&mut self) -> Result<[u8; N], Fallo> {
        let mut b = [0; N];
        self.entrada
            .read_exact(&mut b)
            .map_err(|e| Fallo::Formato(format!("se cortó o no se pudo leer ({e})")))?;
        Ok(b)
    }

    fn u8(&mut self) -> Result<u8, Fallo> {
        Ok(self.fijos::<1>()?[0])
    }

    fn u32(&mut self) -> Result<u32, Fallo> {
        Ok(u32::from_le_bytes(self.fijos()?))
    }

    fn u64(&mut self) -> Result<u64, Fallo> {
        Ok(u64::from_le_bytes(self.fijos()?))
    }

    fn f64(&mut self) -> Result<f64, Fallo> {
        Ok(f64::from_le_bytes(self.fijos()?))
    }

    fn bool(&mut self) -> Result<bool, Fallo> {
        match self.u8()? {
            0 => Ok(false),
            1 => Ok(true),
            n => Err(Fallo::Formato(format!("se esperaba 0 o 1 y vino {n}"))),
        }
    }

    fn largo(&mut self) -> Result<usize, Fallo> {
        match self.u32()? {
            n if n <= LARGO_MAX => Ok(n as usize),
            n => Err(Fallo::Formato(format!("largo imposible: {n}"))),
        }
    }

    /// Los `n` bytes siguientes. La memoria crece con lo que llega, no con lo que dice el largo.
    fn bytes(&mut self, n: usize) -> Result<&[u8], Fallo> {
        self.buf.clear();
        let leidos = self
            .entrada
            .by_ref()
            .take(n as u64)
            .read_to_end(&mut self.buf)
            .map_err(|e| Fallo::Formato(format!("no se pudo leer ({e})")))?;
        if leidos < n {
            return Err(Fallo::Formato(format!(
                "se cortó: faltan {} bytes",
                n - leidos
            )));
        }
        Ok(&self.buf)
    }

    fn texto(&mut self) -> Result<&str, Fallo> {
        let n = self.largo()?;
        std::str::from_utf8(self.bytes(n)?)
            .map_err(|e| Fallo::Formato(format!("un texto no es UTF-8 ({e})")))
    }

    /// Pone en `v` los `n` números siguientes.
    fn numeros(&mut self, n: usize, v: &mut Vec<f64>) -> Result<(), Fallo> {
        let (ochos, _) = self.bytes(8 * n)?.as_chunks::<8>();
        v.clear();
        v.extend(ochos.iter().map(|b| f64::from_le_bytes(*b)));
        Ok(())
    }

    /// Un registro del puente, sobre la memoria de `r`.
    fn registro(&mut self, r: &mut Registro) -> Result<(), Fallo> {
        let n = self.largo()?;
        r.tipos.clear();
        r.tipos.extend_from_slice(self.bytes(n)?);
        let n = self.largo()?;
        self.numeros(n, &mut r.nums)?;
        // (como la envoltura del WASM: un texto vacío es un registro con un texto vacío)
        r.textos.clear();
        r.textos
            .extend(self.texto()?.split(SEPARADOR).map(str::to_string));
        Ok(())
    }

    /// Error si quedan datos.
    fn terminar(&mut self) -> Result<(), Fallo> {
        match self.entrada.read_exact(&mut [0]) {
            Err(e) if e.kind() == ErrorKind::UnexpectedEof => Ok(()),
            Err(e) => Err(Fallo::Formato(format!("no se pudo leer ({e})"))),
            Ok(()) => Err(Fallo::Formato("hay datos después del fin".to_string())),
        }
    }
}

/// Repite una bitácora y compara cada salida con la grabada.
pub fn repetir(entrada: &mut impl Read) -> Result<Resumen, Fallo> {
    let mut l = Lector {
        entrada,
        buf: Vec::new(),
    };
    let mut hecho = Resumen { mapas: 0, pasos: 0 };
    let mut sim: Option<SimCliente> = None;
    let nombres = [campos_estado(), campos_eventos(), campos_vehiculo()].concat();
    // Se reutilizan entre registros
    let (mut pedido, mut grabado) = (Registro::default(), Registro::default());
    let (mut ids, mut nums) = (Vec::new(), Vec::new());
    loop {
        let tipo = l.u8()?;
        if tipo == MAPA {
            // (el anterior se suelta antes de generar el nuevo)
            drop(sim.take());
            sim = Some(leer_mapa(&mut l)?);
            hecho.mapas += 1;
            continue;
        }
        if tipo == FIN {
            let pasos = l.u64()?;
            if pasos != hecho.pasos {
                return Err(Fallo::Formato(format!(
                    "el fin dice {pasos} pasos y hay {}",
                    hecho.pasos
                )));
            }
            l.terminar()?;
            return Ok(hecho);
        }
        let Some(sim) = &mut sim else {
            return Err(Fallo::Formato(format!("registro {tipo} antes del mapa")));
        };
        match tipo {
            COLISIONADORES => {
                let n = l.largo()?;
                let (cuatros, _) = l.bytes(4 * n)?.as_chunks::<4>();
                ids.clear();
                ids.extend(cuatros.iter().map(|b| u32::from_le_bytes(*b)));
                l.numeros(3 * n, &mut nums)?;
                sim.ajustar_colisionadores(&ids, &nums)
                    .map_err(Fallo::Formato)?;
            }
            RELOJ => sim.reloj(l.f64()?),
            LEVADIZO => {
                let fase = l.texto()?.to_string();
                let (since, from) = (l.f64()?, l.f64()?);
                sim.levadizo(&fase, since, from).map_err(Fallo::Formato)?;
            }
            PUENTE => {
                let (bi, k, roto) = (l.u32()?, l.u32()?, l.bool()?);
                sim.puente_roto(bi, k, roto).map_err(Fallo::Formato)?;
            }
            PASO => {
                hecho.pasos += 1;
                let dt = l.f64()?;
                l.registro(&mut pedido)?;
                let dio_salida = l.bool()?;
                if dio_salida {
                    l.registro(&mut grabado)?;
                }
                let resultado = sim.paso(&pedido, dt);
                let distinto = match (dio_salida, resultado) {
                    (true, Ok(())) => primera_diferencia(&grabado, sim.salida(), &nombres),
                    (false, Err(_)) => None,
                    (true, Err(e)) => Some(distinto_ok("salida", &format!("error: {e}"))),
                    (false, Ok(())) => Some(distinto_ok("error", "salida")),
                };
                if let Some((campo, esperado, obtenido)) = distinto {
                    return Err(Fallo::Paso {
                        paso: hecho.pasos,
                        campo,
                        esperado,
                        obtenido,
                    });
                }
            }
            _ => return Err(Fallo::Formato(format!("registro desconocido: {tipo}"))),
        }
    }
}

/// Genera el mapa del registro 1 y comprueba que sea el grabado.
fn leer_mapa<R: Read>(l: &mut Lector<R>) -> Result<SimCliente, Fallo> {
    let map_id = l.texto()?.to_string();
    let seed = l.f64()?;
    let esperado = l.texto()?.to_string();
    // La huella va sobre otro mapa: sus consultas mueven el reloj de las atracciones
    let obtenido = match MapaJugable::generar(&map_id, seed) {
        Some(MapaJugable::Valle(mut m)) => m.huella().1,
        Some(MapaJugable::Escenario(mut m)) => m.huella().1,
        Some(MapaJugable::Malecon(mut m)) => m.huella().1,
        None => "ninguno (no se juega en Rust)".to_string(),
    };
    match SimCliente::nuevo(&map_id, seed) {
        Some(sim) if obtenido == esperado => Ok(sim),
        _ => Err(Fallo::Mapa {
            map_id,
            esperado,
            obtenido,
        }),
    }
}

/// `(campo, esperado, obtenido)` de un paso distinto.
type Diferencia = (String, String, String);

fn distinto_ok(esperado: &str, obtenido: &str) -> Diferencia {
    ("ok".to_string(), esperado.to_string(), obtenido.to_string())
}

/// El primer campo distinto de dos salidas `[estado | eventos | vehículo?]`; `nombres`, los de cada posición.
fn primera_diferencia(
    grabado: &Registro,
    nativo: &Registro,
    nombres: &[&str],
) -> Option<Diferencia> {
    let largos = [grabado, nativo].map(|r| r.tipos.len().max(r.nums.len()));
    for i in 0..largos[0].max(largos[1]) {
        if !campo_igual(grabado, nativo, i) {
            let campo = match nombres.get(i) {
                Some(n) => n.to_string(),
                None => format!("campo {i}"),
            };
            return Some((campo, valor(grabado, i), valor(nativo, i)));
        }
    }
    // Los textos que ningún campo usa. Sin textos, JS manda uno vacío
    let textos = [grabado, nativo].map(|r| r.textos.join("\u{1}"));
    (textos[0] != textos[1]).then(|| {
        let [a, b] = textos.map(|t| format!("{t:?}"));
        ("textos".to_string(), a, b)
    })
}

fn campo_igual(a: &Registro, b: &Registro, i: usize) -> bool {
    a.tipos.get(i) == b.tipos.get(i)
        && a.nums.get(i).map(|n| n.to_bits()) == b.nums.get(i).map(|n| n.to_bits())
        && (a.tipos.get(i) != Some(&T_TEXTO) || texto_en(a, i) == texto_en(b, i))
}

/// El texto que usa el campo `i`.
fn texto_en(r: &Registro, i: usize) -> Option<&str> {
    let k = *r.nums.get(i)?;
    r.textos.get(k as usize).map(String::as_str)
}

/// El campo `i` para mostrarlo. Los números, también en hexadecimal: 0 y −0, o dos NaN, se ven iguales en decimal.
fn valor(r: &Registro, i: usize) -> String {
    let (Some(&tipo), Some(&n)) = (r.tipos.get(i), r.nums.get(i)) else {
        return "nada".to_string();
    };
    match tipo {
        T_AUSENTE => "ausente".to_string(),
        T_NULO => "null".to_string(),
        T_NUM => format!("{n} ({:016x})", n.to_bits()),
        T_BOOL => format!("{}", n != 0.0),
        T_TEXTO => format!("{:?}", texto_en(r, i).unwrap_or("(sin texto)")),
        T_OBJETO => "objeto".to_string(),
        _ => format!("tipo {tipo}"),
    }
}
