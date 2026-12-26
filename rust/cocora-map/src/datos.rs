//! Datos grandes de las estructuras del Valle (`shared/map/eraCollisionProxy.data.js`, `casas3d.data.js`,
//! `puentes3d.data.js` y `eventos3d.data.js`) horneados a binario por `tools/rust/hornearValle.mjs` en
//! `datos/estructuras.bin`. Formato (little-endian): cabecera `CCVALLE1` y un valor; cada valor empieza con su tipo:
//! 0 null, 1 false, 2 true, 3 f64, 4 texto (u32 + UTF-8), 5 arreglo (u32 + valores), 6 objeto (u32 + pares
//! texto/valor, en el orden de JS), 7 enteros i16, 8 enteros i32, 9 números f64 (u32 + elementos).

use crate::huella::Valor;
use cocora_math::js;
use std::sync::OnceLock;

const BIN: &[u8] = include_bytes!("../datos/estructuras.bin");
const CABECERA: &[u8] = b"CCVALLE1";

/// Proxy de colisión de un modelo (`ERA_COLLISION_PROXY.models[key]`).
#[derive(Debug)]
pub struct ModeloProxy {
    /// Cajas `[ix0, ix1, iy0, iy1, iz0, iz1, ...]` en celdas y niveles.
    pub boxes: Vec<i32>,
    pub treads: Option<Vec<f64>>,
    pub cylinders: Option<Vec<f64>>,
    pub roots: Option<Vec<f64>>,
    pub carves: Option<Vec<f64>>,
    pub walls: Option<Vec<f64>>,
}

/// Casa de `CASAS_3D`.
#[derive(Debug)]
pub struct Casa3d {
    pub dims: Vec<f64>,
    pub doors: Vec<Vec<f64>>,
    pub windows: Vec<Vec<f64>>,
}

impl Casa3d {
    /// `floorY` de `DH_TYPES`: la altura del piso, la base de sus puertas (sin puertas, el suelo).
    pub fn piso(&self) -> f64 {
        if self.doors.is_empty() {
            return 0.0;
        }
        self.doors
            .iter()
            .fold(f64::INFINITY, |a, d| js::min(a, d[1]))
    }
}

/// Puente de `PUENTES_3D` (con su `deck`).
#[derive(Debug)]
pub struct Puente3d {
    pub dims: Vec<f64>,
    pub half: f64,
    pub end_y: f64,
    pub width: f64,
    pub step: f64,
    pub profile: Vec<f64>,
}

/// Modelo de evento de `EVENTOS_3D`.
#[derive(Debug)]
pub struct Evento3d {
    pub dims: Vec<f64>,
    pub ground: Option<f64>,
}

/// Todo lo horneado, en el orden de las claves de JS.
#[derive(Debug)]
pub struct DatosEstructuras {
    crudo: Vec<(String, Valor)>,
    pub cell: f64,
    pub y_step: f64,
    pub gap: f64,
    pub modelos: Vec<(String, ModeloProxy)>,
    pub casas: Vec<(String, Casa3d)>,
    pub puentes: Vec<(String, Puente3d)>,
    pub eventos: Vec<(String, Evento3d)>,
}

fn buscar<'a, T>(v: &'a [(String, T)], clave: &str) -> Option<&'a T> {
    v.iter().find(|(k, _)| k == clave).map(|(_, x)| x)
}

impl DatosEstructuras {
    /// La sección tal como vino (`proxy`, `casas`, `puentes` o `eventos`), para compararla con Node.
    pub fn crudo(&self, seccion: &str) -> Option<&Valor> {
        buscar(&self.crudo, seccion)
    }
    pub fn modelo(&self, key: &str) -> Option<&ModeloProxy> {
        buscar(&self.modelos, key)
    }
    pub fn casa(&self, key: &str) -> Option<&Casa3d> {
        buscar(&self.casas, key)
    }
    pub fn puente(&self, key: &str) -> Option<&Puente3d> {
        buscar(&self.puentes, key)
    }
    pub fn evento(&self, key: &str) -> Option<&Evento3d> {
        buscar(&self.eventos, key)
    }
}

/// Los datos, leídos una sola vez.
pub fn estructuras() -> &'static DatosEstructuras {
    static DATOS: OnceLock<DatosEstructuras> = OnceLock::new();
    DATOS.get_or_init(|| armar(leer(BIN)))
}

struct Lector<'a> {
    b: &'a [u8],
    i: usize,
}

impl Lector<'_> {
    fn tomar(&mut self, n: usize) -> &[u8] {
        let s = &self.b[self.i..self.i + n];
        self.i += n;
        s
    }
    fn u8(&mut self) -> u8 {
        self.tomar(1)[0]
    }
    fn u32(&mut self) -> usize {
        u32::from_le_bytes(self.tomar(4).try_into().unwrap()) as usize
    }
    fn f64(&mut self) -> f64 {
        f64::from_le_bytes(self.tomar(8).try_into().unwrap())
    }
    fn texto(&mut self) -> String {
        let n = self.u32();
        String::from_utf8(self.tomar(n).to_vec()).expect("texto UTF-8")
    }
    fn valor(&mut self) -> Valor {
        match self.u8() {
            0 => Valor::Nulo,
            1 => Valor::Bool(false),
            2 => Valor::Bool(true),
            3 => Valor::Num(self.f64()),
            4 => Valor::Texto(self.texto()),
            5 => {
                let n = self.u32();
                Valor::Arreglo((0..n).map(|_| self.valor()).collect())
            }
            6 => {
                let n = self.u32();
                Valor::Objeto((0..n).map(|_| (self.texto(), self.valor())).collect())
            }
            7 => {
                let n = self.u32();
                let v = (0..n).map(|_| {
                    Valor::Num(f64::from(i16::from_le_bytes(
                        self.tomar(2).try_into().unwrap(),
                    )))
                });
                Valor::Arreglo(v.collect())
            }
            8 => {
                let n = self.u32();
                let v = (0..n).map(|_| {
                    Valor::Num(f64::from(i32::from_le_bytes(
                        self.tomar(4).try_into().unwrap(),
                    )))
                });
                Valor::Arreglo(v.collect())
            }
            9 => {
                let n = self.u32();
                Valor::Arreglo((0..n).map(|_| Valor::Num(self.f64())).collect())
            }
            t => panic!(
                "datos horneados: tipo {t} desconocido en el byte {}",
                self.i - 1
            ),
        }
    }
}

pub(crate) fn leer(bin: &[u8]) -> Valor {
    assert_eq!(
        &bin[..CABECERA.len()],
        CABECERA,
        "datos horneados: cabecera"
    );
    let mut l = Lector {
        b: bin,
        i: CABECERA.len(),
    };
    let v = l.valor();
    assert_eq!(l.i, bin.len(), "datos horneados: sobran bytes");
    v
}

fn pares(v: &Valor) -> &[(String, Valor)] {
    match v {
        Valor::Objeto(p) => p,
        _ => panic!("se esperaba un objeto"),
    }
}

fn numeros(v: &Valor) -> Vec<f64> {
    match v {
        Valor::Arreglo(a) => a.iter().map(|x| x.num().expect("número")).collect(),
        _ => panic!("se esperaba un arreglo de números"),
    }
}

fn listas(v: &Valor) -> Vec<Vec<f64>> {
    match v {
        Valor::Arreglo(a) => a.iter().map(numeros).collect(),
        _ => panic!("se esperaba un arreglo de arreglos"),
    }
}

fn num(v: &Valor, clave: &str) -> f64 {
    v.campo(clave)
        .and_then(Valor::num)
        .unwrap_or_else(|| panic!("falta el número {clave}"))
}

fn armar(raiz: Valor) -> DatosEstructuras {
    let crudo = pares(&raiz).to_vec();
    let sec = |k: &str| buscar(&crudo, k).unwrap_or_else(|| panic!("falta la sección {k}"));
    let proxy = sec("proxy");
    let modelos = pares(proxy.campo("models").expect("models"))
        .iter()
        .map(|(k, m)| {
            let opt = |c: &str| m.campo(c).map(numeros);
            let boxes = numeros(m.campo("boxes").expect("boxes"))
                .into_iter()
                .map(|x| x as i32)
                .collect();
            let mp = ModeloProxy {
                boxes,
                treads: opt("treads"),
                cylinders: opt("cylinders"),
                roots: opt("roots"),
                carves: opt("carves"),
                walls: opt("walls"),
            };
            (k.clone(), mp)
        })
        .collect();
    let casas = pares(sec("casas"))
        .iter()
        .map(|(k, c)| {
            let windows = c.campo("windows").map(listas).unwrap_or_default();
            let casa = Casa3d {
                dims: numeros(c.campo("dims").unwrap()),
                doors: listas(c.campo("doors").unwrap()),
                windows,
            };
            (k.clone(), casa)
        })
        .collect();
    let puentes = pares(sec("puentes"))
        .iter()
        .map(|(k, p)| {
            let d = p.campo("deck").expect("deck");
            let puente = Puente3d {
                dims: numeros(p.campo("dims").unwrap()),
                half: num(d, "half"),
                end_y: num(d, "endY"),
                width: num(d, "width"),
                step: num(d, "step"),
                profile: numeros(d.campo("profile").unwrap()),
            };
            (k.clone(), puente)
        })
        .collect();
    let eventos = pares(sec("eventos"))
        .iter()
        .map(|(k, e)| {
            (
                k.clone(),
                Evento3d {
                    dims: numeros(e.campo("dims").unwrap()),
                    ground: e.campo("ground").and_then(Valor::num),
                },
            )
        })
        .collect();
    DatosEstructuras {
        cell: num(proxy, "cell"),
        y_step: num(proxy, "yStep"),
        gap: num(proxy, "gap"),
        modelos,
        casas,
        puentes,
        eventos,
        crudo,
    }
}
