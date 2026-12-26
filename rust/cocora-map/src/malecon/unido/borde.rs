//! Bosquecitos y malla del lado ciudad de las urbanizaciones corridas (`urbanEdgeLayout` de
//! `shared/map/maleconUnified.js`) y choques que tapan las vías en los extremos del mapa unido (`roadblockLayout`).

use crate::huella::{AHuella, Valor};
use crate::malecon::corredor::a_mundo;
use crate::malecon::unido::datos::{constantes_unido, Urbanizacion};
use crate::malecon::unido::tramos::limites;
use cocora_math::js;
use std::collections::HashMap;
use std::f64::consts::PI;

/// Separación mínima entre árboles de un bosquecito (`minGap` de `urbanEdgeLayout`).
const MIN_GAP: f64 = 4.2;
/// Largo de cada tramo de la malla (`span` de `urbanEdgeLayout`).
const TRAMO_MALLA: f64 = 3.2;
/// `WRECK_CARS` de `maleconUnified.js` (no se exporta).
const CARROS: [&str; 7] = [
    "taxi_co",
    "spark_gt",
    "suzuki_swift",
    "tesla_m3",
    "hummer",
    "taxi_co",
    "suzuki_swift",
];
/// El 6.28 con que JS gira los bosquecitos (no es `TAU`: así está en `urbanEdgeLayout`).
#[allow(clippy::approx_constant)]
pub(crate) const GIRO: f64 = 6.28;
/// Semilla de `roadblockLayout` (no se exporta).
const SEMILLA_CHOQUES: f64 = 0x63686f71 as f64;

/// El `rnd` de `maleconUnified.js`: `seed = (seed * 1664525 + 1013904223) >>> 0`, dividido entre 2^32.
pub(crate) struct Lcg(f64);

impl Lcg {
    pub(crate) fn new(semilla: f64) -> Self {
        Lcg(semilla)
    }

    pub(crate) fn sig(&mut self) -> f64 {
        self.0 = js::to_uint32(self.0 * 1664525.0 + 1013904223.0) as f64;
        self.0 / 4294967296.0
    }
}

/// Un árbol o arbusto de la franja (`{ x, z, scale, kind }`, en el marco del sector).
#[derive(Debug, Clone, Copy)]
pub struct ArbolBorde {
    pub x: f64,
    pub z: f64,
    pub scale: f64,
    pub kind: f64,
}

impl AHuella for ArbolBorde {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("scale", Valor::Num(self.scale)),
            ("kind", Valor::Num(self.kind)),
        ])
    }
}

/// Un tramo de la malla (`{ x0, z0, x1, z1 }`).
#[derive(Debug, Clone, Copy)]
pub struct TramoMalla {
    pub x0: f64,
    pub z0: f64,
    pub x1: f64,
    pub z1: f64,
}

impl AHuella for TramoMalla {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x0", Valor::Num(self.x0)),
            ("z0", Valor::Num(self.z0)),
            ("x1", Valor::Num(self.x1)),
            ("z1", Valor::Num(self.z1)),
        ])
    }
}

/// Lo que devuelve `urbanEdgeLayout(U)`.
#[derive(Debug, Clone, Default)]
pub struct BordeUrbano {
    pub trees: Vec<ArbolBorde>,
    pub fence: Vec<TramoMalla>,
}

/// El claro chico de un bosquecito (`hole`).
struct Claro {
    a: f64,
    d: f64,
    r: f64,
}

struct Bosquecito {
    cx: f64,
    cz: f64,
    r: f64,
    p1: f64,
    p2: f64,
    hole: Option<Claro>,
}

impl Bosquecito {
    /// La parte de `inGrove` de un bosquecito: dentro de su borde deformado y fuera de su claro.
    fn contiene(&self, x: f64, z: f64) -> bool {
        let dx = x - self.cx;
        let dz = z - self.cz;
        if js::abs(dx) > self.r * 1.4 || js::abs(dz) > self.r * 1.4 {
            return false;
        }
        let a = js::atan2(dz, dx);
        let rr =
            self.r * (1.0 + 0.22 * js::sin(3.0 * a + self.p1) + 0.12 * js::sin(5.0 * a + self.p2));
        if js::hypot(&[dx, dz]) > rr {
            return false;
        }
        if let Some(h) = &self.hole {
            let hx = self.cx + js::cos(h.a) * self.r * h.d;
            let hz = self.cz + js::sin(h.a) * self.r * h.d;
            if js::hypot(&[x - hx, z - hz]) < h.r {
                return false;
            }
        }
        true
    }
}

/// `urbanEdgeLayout(U)`: bosquecitos de borde irregular (con algunos claros chicos y uno grande) y la malla junto a la
/// avenida, con sus pasos. En el marco del sector.
pub fn borde_urbano(u: &Urbanizacion) -> BordeUrbano {
    let mut rnd = Lcg::new(u.seed);
    let top = u.from_cz + u.shift - 8.0;
    let mut groves = Vec::new();
    let mut cx = u.span[0] + 32.0;
    while cx <= u.span[1] - 12.0 {
        let mut cz = 52.0;
        while cz <= top - 18.0 {
            let gcx = cx + (rnd.sig() - 0.5) * 22.0;
            let gcz = cz + (rnd.sig() - 0.5) * 20.0;
            let r = 17.0 + rnd.sig() * 14.0;
            let p1 = rnd.sig() * GIRO;
            let p2 = rnd.sig() * GIRO;
            let hole = (rnd.sig() < 0.35).then(|| {
                let a = rnd.sig() * GIRO;
                let d = 0.35 + rnd.sig() * 0.3;
                let r = 4.0 + rnd.sig() * 4.0;
                Claro { a, d, r }
            });
            groves.push(Bosquecito {
                cx: gcx,
                cz: gcz,
                r,
                p1,
                p2,
                hole,
            });
            cz += 54.0;
        }
        cx += 52.0;
    }
    let (claro_cx, claro_cz, claro_r) = (u.clearing, (52.0 + top) / 2.0, 34.0);
    let en_bosque = |x: f64, z: f64| groves.iter().any(|g| g.contiene(x, z));
    // Rejilla de los ya plantados (las claves de texto de JS no distinguen −0 de 0, ni la división entera)
    let celda = |x: f64, z: f64| (js::floor(x / MIN_GAP) as i64, js::floor(z / MIN_GAP) as i64);
    let mut rejilla: HashMap<(i64, i64), Vec<[f64; 2]>> = HashMap::new();
    let muy_cerca = |rejilla: &HashMap<(i64, i64), Vec<[f64; 2]>>, x: f64, z: f64| {
        let (gx, gz) = celda(x, z);
        (-1..=1).any(|i| {
            (-1..=1).any(|j| {
                rejilla.get(&(gx + i, gz + j)).is_some_and(|c| {
                    c.iter()
                        .any(|&[px, pz]| js::hypot(&[px - x, pz - z]) < MIN_GAP)
                })
            })
        })
    };
    let mut out = BordeUrbano::default();
    let mut plantados = 0usize;
    for g in &groves {
        let want = js::round((PI * g.r * g.r) / 34.0);
        let (mut k, mut tries) = (0.0, 0.0);
        while k < want && tries < want * 12.0 {
            tries += 1.0;
            let a = rnd.sig() * PI * 2.0;
            let d = rnd.sig().sqrt() * g.r * 1.35;
            let jx = g.cx + js::cos(a) * d;
            let jz = g.cz + js::sin(a) * d;
            if jz < u.fence_cz + 4.0 || jz > top || jx < u.span[0] + 12.0 || jx > u.span[1] {
                continue;
            }
            // pasos peatonales (o la vía de entrada, que va hasta el fondo)
            if u.gates
                .iter()
                .any(|&gt| js::abs(jx - gt) < u.gate_half + 2.5 && (u.road_gate || jz < 80.0))
            {
                continue;
            }
            if js::hypot(&[jx - claro_cx, jz - claro_cz]) < claro_r {
                continue;
            }
            if !en_bosque(jx, jz) || muy_cerca(&rejilla, jx, jz) {
                continue;
            }
            plantados += 1;
            rejilla.entry(celda(jx, jz)).or_default().push([jx, jz]);
            k += 1.0;
            let (x, z) = a_mundo(jx, jz);
            let n = plantados;
            let scale = if n.is_multiple_of(3) {
                1.2 + rnd.sig() * 0.4
            } else {
                3.2 + rnd.sig() * 0.8
            };
            out.trees.push(ArbolBorde {
                x,
                z,
                scale,
                kind: (n % 3) as f64,
            });
        }
    }
    let mut cx = u.span[0];
    while cx < u.span[1] {
        let paso = u
            .gates
            .iter()
            .any(|&g| cx + TRAMO_MALLA > g - u.gate_half && cx < g + u.gate_half);
        if !paso {
            let (x0, z0) = a_mundo(cx, u.fence_cz);
            let (x1, z1) = a_mundo(cx + TRAMO_MALLA, u.fence_cz);
            out.fence.push(TramoMalla { x0, z0, x1, z1 });
        }
        cx += TRAMO_MALLA;
    }
    out
}

/// `PLANE_FOOTPRINT` (no se exporta): huella del avión estrellado a la altura del cuerpo, `[dcz, dcx0, dcx1]` desde su
/// centro.
#[rustfmt::skip]
const HUELLA_AVION: [[f64; 3]; 25] = [
    [-15.0, 2.0, 3.0], [-14.0, 2.0, 4.0], [-13.0, 2.0, 4.0], [-12.0, 1.0, 4.0], [-11.0, 1.0, 4.0], [-10.0, 1.0, 4.0],
    [-9.0, 1.0, 3.0], [-8.0, 1.0, 3.0], [-7.0, 0.0, 3.0], [-6.0, 0.0, 3.0], [-5.0, 0.0, 3.0], [-4.0, 0.0, 2.0],
    [-3.0, 1.0, 2.0], [-2.0, -9.0, -3.0], [-1.0, -9.0, 1.0], [0.0, -7.0, 5.0], [1.0, -2.0, 8.0], [2.0, 2.0, 8.0],
    [3.0, -2.0, -2.0], [4.0, -2.0, 0.0], [5.0, -2.0, 1.0], [6.0, -3.0, 0.0], [7.0, -3.0, -2.0], [8.0, -3.0, 0.0],
    [9.0, -2.0, 0.0],
];

/// Una pieza de los choques (`{ model, cx, cz, yaw, roll, len, wid, top }`; el avión también `pitch` y `footprint`), en el
/// corredor unido.
#[derive(Debug, Clone, Copy)]
pub struct PiezaChoque {
    pub model: &'static str,
    pub cx: f64,
    pub cz: f64,
    pub yaw: f64,
    pub roll: f64,
    pub pitch: Option<f64>,
    pub len: f64,
    pub wid: f64,
    pub top: f64,
    pub footprint: Option<&'static [[f64; 3]]>,
}

impl AHuella for PiezaChoque {
    fn valor(&self) -> Valor {
        let mut p = vec![
            ("model".to_string(), Valor::Texto(self.model.into())),
            ("cx".to_string(), Valor::Num(self.cx)),
            ("cz".to_string(), Valor::Num(self.cz)),
            ("yaw".to_string(), Valor::Num(self.yaw)),
            ("roll".to_string(), Valor::Num(self.roll)),
            ("len".to_string(), Valor::Num(self.len)),
            ("wid".to_string(), Valor::Num(self.wid)),
            ("top".to_string(), Valor::Num(self.top)),
        ];
        if let Some(v) = self.pitch {
            p.push(("pitch".to_string(), Valor::Num(v)));
        }
        if let Some(v) = self.footprint {
            let filas = v
                .iter()
                .map(|f| Valor::Arreglo(f.iter().map(|n| Valor::Num(*n)).collect()));
            p.push(("footprint".to_string(), Valor::Arreglo(filas.collect())));
        }
        Valor::Objeto(p)
    }
}

/// `roadblockLayout()`: el avión caído y los carros que tapan las vías en los dos extremos.
pub fn choques() -> Vec<PiezaChoque> {
    let b = limites();
    let mut rnd = Lcg::new(SEMILLA_CHOQUES);
    let mut out = Vec::new();
    let mut k = 0;
    let mut carro = || {
        let m = CARROS[k % CARROS.len()];
        k += 1;
        m
    };
    for rb in &constantes_unido().bloqueos {
        let dir = if rb.end == 0 { 1.0 } else { -1.0 };
        let edge = if rb.end == 0 { b.cx0 } else { b.cx1 };
        if rb.kind == "plane" {
            out.push(PiezaChoque {
                model: "ac130",
                cx: edge + dir * 22.0,
                cz: rb.cz,
                yaw: PI / 2.0 + 0.22,
                roll: 0.16,
                pitch: Some(-0.07),
                len: 30.0,
                wid: 4.0,
                top: 6.0,
                footprint: Some(&HUELLA_AVION),
            });
            for (dz, dx) in [(-6.0, 9.0), (5.0, 8.0)] {
                out.push(PiezaChoque {
                    model: carro(),
                    cx: edge + dir * (22.0 + dx),
                    cz: rb.cz + 14.0 + dz,
                    yaw: (rnd.sig() - 0.5) * 1.2,
                    roll: 0.0,
                    pitch: None,
                    len: 4.4,
                    wid: 1.9,
                    top: 1.6,
                    footprint: None,
                });
            }
            continue;
        }
        let n = js::max(2.0, js::round(rb.w / 3.4)) as usize;
        for i in 0..n {
            let cz =
                rb.cz - rb.w / 2.0 + (rb.w * (i as f64 + 0.5)) / n as f64 + (rnd.sig() - 0.5) * 0.8;
            let side = i % 3 == 1;
            let model = carro();
            let cx = edge + dir * (4.0 + rnd.sig() * 3.0);
            let yaw = PI / 2.0 + (rnd.sig() - 0.5) * 1.1;
            let roll = if side {
                PI / 2.0
            } else {
                (rnd.sig() - 0.5) * 0.12
            };
            out.push(PiezaChoque {
                model,
                cx,
                cz,
                yaw,
                roll,
                pitch: None,
                len: 4.4,
                wid: 1.9,
                top: if side { 2.0 } else { 1.6 },
                footprint: None,
            });
        }
    }
    out
}
