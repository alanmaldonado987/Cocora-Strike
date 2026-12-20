//! Monte por dentro del límite en el Sur (`innerTrees` de `generateUnifiedMaleconMap`): bosquecitos de borde irregular
//! y una franja junto al límite, lejos de lo que ya hay en el índice unido, de las vías y del agua.

use crate::espacial::{Colisionador, Forma};
use crate::huella::Valor;
use crate::malecon::corredor::{a_mundo, perfil_cz, radio_arbol};
use crate::malecon::datos::datos_malecon;
use crate::malecon::sur::canos::cano_adentro;
use crate::malecon::sur::zonas::bloqueo_industrial;
use crate::malecon::unido::borde::{Lcg, GIRO};
use crate::malecon::unido::mapa::MapaUnido;
use crate::malecon::unido::tramos::{cx_local, limites, ventana_global};
use cocora_math::js;

/// Un árbol del monte: `{ x, z, scale, kind }` (kind 0-2 árboles, 3 arbusto, 4 copa sencilla).
#[derive(Debug, Clone, Copy)]
pub struct ArbolMonte {
    pub x: f64,
    pub z: f64,
    pub scale: f64,
    pub kind: f64,
}

impl ArbolMonte {
    pub(crate) fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("scale", Valor::Num(self.scale)),
            ("kind", Valor::Num(self.kind)),
        ])
    }
}

/// Un bosquecito del prado: centro, radio y fase de su borde.
struct Bosque {
    cx: f64,
    cz: f64,
    r: f64,
    p: f64,
}

impl Bosque {
    /// `inGrove`: ¿(cx, cz) cae dentro de su borde irregular?
    fn contiene(&self, cx: f64, cz: f64) -> bool {
        let a = js::atan2(cz - self.cz, cx - self.cx);
        js::hypot(&[cx - self.cx, cz - self.cz])
            < self.r
                * (1.0 + 0.24 * js::sin(3.0 * a + self.p) + 0.1 * js::sin(5.0 * a + self.p * 2.0))
    }
}

/// Fondo de la franja junto al límite (`depth`).
const FONDO: f64 = 75.0;

/// `busy(x, z, r)`: ¿hay en el índice unido algo encendido (salvo el límite del mapa) a menos de `r`?
fn ocupado(m: &mut MapaUnido, x: f64, z: f64, r: f64) -> bool {
    let idx = &mut m.colisiones;
    idx.cerca(x, z, r, r).into_iter().any(|id| {
        let c = idx.colisionador(id);
        if !c.enabled || c.tag == "map_limit" {
            return false;
        }
        let (px, pz) = match c.forma {
            Forma::Cilindro { x: cx, z: cz, .. } => (cx, cz),
            Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                ..
            } => (
                js::max(min_x, js::min(max_x, x)),
                js::max(min_z, js::min(max_z, z)),
            ),
        };
        js::hypot(&[px - x, pz - z]) < r
    })
}

/// Arma el monte del Sur sobre el índice unido a medio armar y agrega un cilindro por árbol.
pub(crate) fn monte_sur(m: &mut MapaUnido) -> Vec<ArbolMonte> {
    let mut rnd = Lcg::new(0x696e6e72 as f64);
    let sur = m.tramos.iter().position(|t| t.tramo.key == "south");
    let [sa, sb] = sur.map_or([0.0, -1.0], |i| ventana_global(m.tramos[i].tramo));
    let perfil = &datos_malecon().sur.road_profile;
    let cz_city = limites().cz_city;

    // Bosquecitos en el prado vacío entre los caños y el límite
    let mut bosques: Vec<Bosque> = Vec::new();
    let mut gx = 230.0;
    while gx <= sb - 20.0 {
        let mut gz = 70.0;
        while gz <= cz_city - 40.0 {
            let z0 = gz;
            gz += 58.0;
            if rnd.sig() < 0.3 {
                continue; // claros grandes
            }
            let cx = gx + (rnd.sig() - 0.5) * 30.0;
            let cz = z0 + (rnd.sig() - 0.5) * 30.0;
            let r = 16.0 + rnd.sig() * 14.0;
            let p = rnd.sig() * GIRO;
            bosques.push(Bosque { cx, cz, r, p });
        }
        gx += 58.0;
    }

    // Tresbolillo (columnas corridas media celda) con desorden
    let mut arboles: Vec<ArbolMonte> = Vec::new();
    let mut puestos: Vec<(f64, f64)> = Vec::new();
    let mut col: u32 = 0;
    let mut cx = sa + 4.0;
    while cx <= sb - 3.0 {
        let mut cz = 30.0 + f64::from(col % 2) * 2.8;
        while cz <= cz_city - 2.5 {
            let cz0 = cz;
            cz += 5.6;
            let jx = cx + (rnd.sig() - 0.5) * 4.8;
            let jz = cz0 + (rnd.sig() - 0.5) * 4.8;
            let borde =
                FONDO * (0.55 + 0.3 * js::sin(jx * 0.031) + 0.15 * js::sin(jx * 0.11 + 1.7));
            let franja = cz_city - jz <= borde && js::sin(jx * 0.07) * js::sin(jz * 0.09) <= 0.72;
            if !franja && !bosques.iter().any(|b| b.contiene(jx, jz)) {
                continue;
            }
            if jx > sb - 100.0 && jz < 135.0 {
                continue; // vías y parqueadero del extremo Sur
            }
            if jx < 112.0 {
                continue; // parque de diversiones
            }
            let (x, z) = a_mundo(jx, jz);
            if m.terreno(x, z) < -0.2 {
                continue; // caños y río
            }
            if let Some(i) = sur {
                let t = m.tramos[i].tramo;
                let lcx = cx_local(t, jx);
                let lcz = jz - t.shift[1];
                let loff = lcz - perfil_cz(perfil, lcx);
                if bloqueo_industrial(perfil, lcx, loff, 3.5, true)
                    || cano_adentro(lcx, loff, 2.5).is_some()
                {
                    continue;
                }
            }
            if ocupado(m, x, z, 6.0) {
                continue;
            }
            if puestos
                .iter()
                .any(|&(ax, az)| js::hypot(&[ax - x, az - z]) < 4.0)
            {
                continue;
            }
            puestos.push((x, z));
            let n = puestos.len();
            let r = rnd.sig();
            let kind = if r < 0.25 {
                3.0
            } else if r < 0.6 {
                4.0
            } else {
                (n % 3) as f64
            };
            let scale = if kind == 3.0 {
                1.1 + rnd.sig() * 0.5
            } else {
                3.0 + rnd.sig() * 1.2
            };
            arboles.push(ArbolMonte { x, z, scale, kind });
        }
        cx += 5.6;
        col += 1;
    }

    for t in &arboles {
        let arbusto = t.kind == 3.0;
        m.colisiones.adoptar(Colisionador {
            forma: Forma::Cilindro {
                x: t.x,
                z: t.z,
                r: if arbusto {
                    0.7
                } else {
                    radio_arbol(t.kind as usize, t.scale, 2.6)
                },
                min_y: 0.08,
                max_y: if arbusto { 1.4 } else { 1.9 * t.scale },
            },
            walkable_top: false,
            tag: "malecon_static",
            enabled: true,
            meta: None,
        });
    }
    arboles
}
