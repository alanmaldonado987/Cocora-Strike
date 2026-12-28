//! Zona industrial de la Zona Sur (`SOUTH_INDUSTRIAL` de `shared/map/maleconSouthLayout.js`): paredes, estanterías y
//! cargas de las bodegas, la planta con sus tanques y los contenedores, en piezas de colisión (mundo del sector).

use super::datos::constantes_sur;
use super::zonas::{punto_rect, Rect};
use crate::huella::{AHuella, Valor};
use crate::malecon::datos::{campo, lista, num, texto};
use cocora_math::js;

/// Un poste cuadrado con etiqueta `{ x, z, half, top, tag }`.
#[derive(Debug, Clone, Copy)]
pub struct PosteTag {
    pub x: f64,
    pub z: f64,
    pub half: f64,
    pub top: f64,
    pub tag: &'static str,
}

/// Una caja `{ minX, maxX, minY, maxY, minZ, maxZ, walkable }`.
#[derive(Debug, Clone, Copy)]
pub struct Caja {
    pub min_x: f64,
    pub max_x: f64,
    pub min_y: f64,
    pub max_y: f64,
    pub min_z: f64,
    pub max_z: f64,
    pub walkable: bool,
}

/// Un cilindro `{ x, z, r, top }`.
#[derive(Debug, Clone, Copy)]
pub struct Cilindro {
    pub x: f64,
    pub z: f64,
    pub r: f64,
    pub top: f64,
}

impl AHuella for PosteTag {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("half", Valor::Num(self.half)),
            ("top", Valor::Num(self.top)),
            ("tag", Valor::Texto(self.tag.into())),
        ])
    }
}

impl AHuella for Caja {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("minX", Valor::Num(self.min_x)),
            ("maxX", Valor::Num(self.max_x)),
            ("minY", Valor::Num(self.min_y)),
            ("maxY", Valor::Num(self.max_y)),
            ("minZ", Valor::Num(self.min_z)),
            ("maxZ", Valor::Num(self.max_z)),
            ("walkable", Valor::Bool(self.walkable)),
        ])
    }
}

impl AHuella for Cilindro {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("r", Valor::Num(self.r)),
            ("top", Valor::Num(self.top)),
        ])
    }
}

/// Un tramo de pared de una bodega `{ side, u0, v0, u1, v1 }` (marco del rectángulo).
#[derive(Debug, Clone)]
pub struct ParedBodega {
    pub side: &'static str,
    pub u0: f64,
    pub v0: f64,
    pub u1: f64,
    pub v1: f64,
}

/// Una fila de estanterías `{ u0, u1, v }`.
#[derive(Debug, Clone, Copy)]
pub struct Estante {
    pub u0: f64,
    pub u1: f64,
    pub v: f64,
}

/// Una pila de cajas de carga `{ u, v, s, levels }`.
#[derive(Debug, Clone, Copy)]
pub struct Carga {
    pub u: f64,
    pub v: f64,
    pub s: f64,
    pub levels: f64,
}

impl AHuella for ParedBodega {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("side", Valor::Texto(self.side.into())),
            ("u0", Valor::Num(self.u0)),
            ("v0", Valor::Num(self.v0)),
            ("u1", Valor::Num(self.u1)),
            ("v1", Valor::Num(self.v1)),
        ])
    }
}

impl AHuella for Estante {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("u0", Valor::Num(self.u0)),
            ("u1", Valor::Num(self.u1)),
            ("v", Valor::Num(self.v)),
        ])
    }
}

impl AHuella for Carga {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("u", Valor::Num(self.u)),
            ("v", Valor::Num(self.v)),
            ("s", Valor::Num(self.s)),
            ("levels", Valor::Num(self.levels)),
        ])
    }
}

pub(crate) fn rect_de(v: &Valor) -> Rect {
    Rect {
        cx0: num(v, "cx0"),
        cx1: num(v, "cx1"),
        off0: num(v, "off0"),
        off1: num(v, "off1"),
    }
}

/// Las bodegas de `SOUTH_INDUSTRIAL.warehouses`, con su `id`, tal como se hornearon.
pub fn bodegas() -> Vec<(String, &'static Valor)> {
    let i = constantes_sur().crudo("SOUTH_INDUSTRIAL");
    lista(campo(i, "warehouses"))
        .iter()
        .map(|w| (texto(w, "id"), w))
        .collect()
}

/// Las puertas `{ side, at, w }` de una bodega.
fn puertas(w: &Valor) -> Vec<(String, f64, f64)> {
    lista(campo(w, "doors"))
        .iter()
        .map(|d| (texto(d, "side"), num(d, "at"), num(d, "w")))
        .collect()
}

/// `warehouseWallPieces(w)`: tramos de pared de una bodega, con los huecos de sus puertas.
pub fn paredes_bodega(w: &Valor) -> Vec<ParedBodega> {
    let r = rect_de(w);
    let l = r.cx1 - r.cx0;
    let d = r.off1 - r.off0;
    let doors = puertas(w);
    let sides: [(&'static str, [f64; 4]); 4] = [
        ("off0", [0.0, 0.0, l, 0.0]),
        ("off1", [0.0, d, l, d]),
        ("cx0", [0.0, 0.0, 0.0, d]),
        ("cx1", [l, 0.0, l, d]),
    ];
    let mut out = Vec::new();
    for (name, [u0, v0, u1, v1]) in sides {
        let len = js::hypot(&[u1 - u0, v1 - v0]);
        let mut gaps: Vec<[f64; 2]> = doors
            .iter()
            .filter(|(s, _, _)| s == name)
            .map(|&(_, at, dw)| [at * len - dw / 2.0, at * len + dw / 2.0])
            .collect();
        gaps.sort_by(|a, b| a[0].partial_cmp(&b[0]).unwrap_or(std::cmp::Ordering::Equal));
        gaps.push([len, len]);
        let mut t = 0.0;
        for [g0, g1] in gaps {
            if g0 > t + 0.05 {
                let a = t / len;
                let b = g0 / len;
                out.push(ParedBodega {
                    side: name,
                    u0: u0 + (u1 - u0) * a,
                    v0: v0 + (v1 - v0) * a,
                    u1: u0 + (u1 - u0) * b,
                    v1: v0 + (v1 - v0) * b,
                });
            }
            t = js::max(t, g1);
        }
    }
    out
}

/// `warehouseRacks(w)`: filas de estanterías de una bodega (las oficinas no llevan).
pub fn estantes_bodega(w: &Valor) -> Vec<Estante> {
    if num(w, "h") < 5.0 {
        return Vec::new();
    }
    let r = rect_de(w);
    let l = r.cx1 - r.cx0;
    let d = r.off1 - r.off0;
    let doors = puertas(w);
    let back = if doors.iter().any(|(s, _, _)| s == "off1") {
        None
    } else {
        Some(d - 1.4)
    };
    let mut rows = Vec::new();
    let aisle = match doors.iter().find(|(s, _, _)| s == "off0") {
        Some(&(_, at, dw)) => [at * l - dw / 2.0 - 1.5, at * l + dw / 2.0 + 1.5],
        None => [l / 2.0 - 3.0, l / 2.0 + 3.0],
    };
    if let Some(v) = back {
        rows.push(Estante {
            u0: 2.2,
            u1: l - 2.2,
            v,
        });
    }
    let mid = d * 0.58;
    if aisle[0] - 2.5 > 3.0 {
        rows.push(Estante {
            u0: 2.5,
            u1: aisle[0],
            v: mid,
        });
    }
    if l - 2.5 - aisle[1] > 3.0 {
        rows.push(Estante {
            u0: aisle[1],
            u1: l - 2.5,
            v: mid,
        });
    }
    rows
}

/// `warehouseCrates(w)`: pilas de cajas de carga dentro de una bodega.
pub fn cargas_bodega(w: &Valor) -> Vec<Carga> {
    if num(w, "h") < 5.0 {
        return Vec::new();
    }
    let r = rect_de(w);
    let l = r.cx1 - r.cx0;
    let d = r.off1 - r.off0;
    let c = |u, v, s, levels| Carga { u, v, s, levels };
    vec![
        c(2.4, 2.4, 1.2, 2.0),
        c(4.0, 2.5, 1.2, 1.0),
        c(l - 2.6, 2.6, 1.3, 2.0),
        c(l - 2.6, d * 0.3, 1.1, 1.0),
        c(2.6, d * 0.36, 1.1, 3.0),
    ]
}

/// `southIndustrialColliders(profile)`.
#[derive(Debug, Clone, Default)]
pub struct PiezasIndustria {
    pub posts: Vec<PosteTag>,
    pub boxes: Vec<Caja>,
    pub cylinders: Vec<Cilindro>,
}

/// Postes cada 0,6 m (o menos) de `(u0, v0)` a `(u1, v1)` en el marco de `rect`.
#[allow(clippy::too_many_arguments)]
fn cadena(
    perfil: &[[f64; 2]],
    posts: &mut Vec<PosteTag>,
    rect: &Rect,
    [u0, v0, u1, v1]: [f64; 4],
    half: f64,
    top: f64,
    tag: &'static str,
) {
    let len = js::hypot(&[u1 - u0, v1 - v0]);
    let n = js::max(1.0, js::ceil(len / 0.6));
    for i in 0..=(n as usize) {
        let i = i as f64;
        let [x, z] = punto_rect(
            perfil,
            rect,
            u0 + ((u1 - u0) * i) / n,
            v0 + ((v1 - v0) * i) / n,
        );
        posts.push(PosteTag {
            x,
            z,
            half,
            top,
            tag,
        });
    }
}

/// `FILL_STRIP`.
const FRANJA_RELLENO: f64 = 0.5;
/// `PLANT_ROOF_RISE`.
const ALTO_TECHO_PLANTA: f64 = 0.145;

/// `solidRectStrips(profile, rect, top)`: relleno macizo de un rectángulo en diagonal, en franjas a lo largo de z.
fn franjas_macizas(perfil: &[[f64; 2]], rect: &Rect, top: f64) -> Vec<Caja> {
    let l = rect.cx1 - rect.cx0;
    let d = rect.off1 - rect.off0;
    let esquinas =
        [[0.0, 0.0], [l, 0.0], [l, d], [0.0, d]].map(|[u, v]| punto_rect(perfil, rect, u, v));
    let z0 = esquinas.iter().fold(f64::INFINITY, |m, e| js::min(m, e[1]));
    let z1 = esquinas
        .iter()
        .fold(f64::NEG_INFINITY, |m, e| js::max(m, e[1]));
    let n = js::ceil((z1 - z0) / FRANJA_RELLENO);
    let paso = (z1 - z0) / n;
    let mut out = Vec::new();
    for i in 0..(n as usize) {
        let min_z = z0 + i as f64 * paso;
        let medio = min_z + paso * 0.5;
        let mut min_x = f64::INFINITY;
        let mut max_x = f64::NEG_INFINITY;
        for k in 0..4 {
            let [ax, az] = esquinas[k];
            let [bx, bz] = esquinas[(k + 1) % 4];
            if medio < js::min(az, bz) || medio > js::max(az, bz) {
                continue;
            }
            let x = ax + ((bx - ax) * (medio - az)) / (bz - az);
            min_x = js::min(min_x, x);
            max_x = js::max(max_x, x);
        }
        out.push(Caja {
            min_x,
            max_x,
            min_y: 0.08,
            max_y: top,
            min_z,
            max_z: min_z + paso,
            walkable: true,
        });
    }
    out
}

/// `southIndustrialColliders(profile)`: paredes y estanterías en postes, cargas y contenedores en cajas, y tanques.
pub fn colisiones_industria(perfil: &[[f64; 2]]) -> PiezasIndustria {
    colisiones_industria_con(perfil, constantes_sur().crudo("SOUTH_INDUSTRIAL"))
}

/// `southIndustrialColliders(profile, I)` con otra zona `I` (`warehouses`, `yards`, `containers` y `plant` como
/// `SOUTH_INDUSTRIAL`). Sin `plant`, solo las bodegas: así van las del Norte en el mapa unido.
pub fn colisiones_industria_con(perfil: &[[f64; 2]], ind: &Valor) -> PiezasIndustria {
    let mut out = PiezasIndustria::default();
    for w in lista(campo(ind, "warehouses")) {
        let r = rect_de(w);
        let h = num(w, "h");
        for p in paredes_bodega(w) {
            cadena(
                perfil,
                &mut out.posts,
                &r,
                [p.u0, p.v0, p.u1, p.v1],
                0.3,
                h,
                "malecon_wall",
            );
        }
        for e in estantes_bodega(w) {
            cadena(
                perfil,
                &mut out.posts,
                &r,
                [e.u0, e.v, e.u1, e.v],
                0.5,
                3.4,
                "malecon_static",
            );
        }
        for c in cargas_bodega(w) {
            let [x, z] = punto_rect(perfil, &r, c.u, c.v);
            let h = c.s / 2.0;
            out.boxes.push(Caja {
                min_x: x - h,
                max_x: x + h,
                min_y: 0.1,
                max_y: 0.1 + c.s * c.levels,
                min_z: z - h,
                max_z: z + h,
                walkable: true,
            });
        }
    }
    let Some(plant) = ind.campo("plant") else {
        return out;
    };
    let b_v = campo(plant, "building");
    let b = rect_de(b_v);
    let bh = num(b_v, "h");
    let l = b.cx1 - b.cx0;
    let d = b.off1 - b.off0;
    for lado in [
        [0.0, 0.0, l, 0.0],
        [l, 0.0, l, d],
        [l, d, 0.0, d],
        [0.0, d, 0.0, 0.0],
    ] {
        cadena(perfil, &mut out.posts, &b, lado, 0.3, bh, "malecon_wall");
    }
    out.boxes
        .extend(franjas_macizas(perfil, &b, bh + ALTO_TECHO_PLANTA));
    let yards: Vec<Rect> = lista(campo(ind, "yards")).iter().map(rect_de).collect();
    let en = |cx: f64, off: f64| {
        let y = yards
            .iter()
            .find(|y| cx >= y.cx0 && cx <= y.cx1 && off >= y.off0 && off <= y.off1)
            .unwrap_or(&yards[0]);
        punto_rect(perfil, y, cx - y.cx0, off - y.off0)
    };
    for t in lista(campo(plant, "tanks")) {
        let [x, z] = en(num(t, "cx"), num(t, "off"));
        out.cylinders.push(Cilindro {
            x,
            z,
            r: num(t, "r"),
            top: num(t, "h"),
        });
    }
    for c in lista(campo(ind, "containers")) {
        let [x, z] = en(num(c, "cx"), num(c, "off"));
        let len = num(c, "len");
        let wid = num(c, "wid");
        out.boxes.push(Caja {
            min_x: x - len / 2.0,
            max_x: x + len / 2.0,
            min_y: 0.1,
            max_y: 2.69,
            min_z: z - wid / 2.0,
            max_z: z + wid / 2.0,
            walkable: true,
        });
    }
    out
}
