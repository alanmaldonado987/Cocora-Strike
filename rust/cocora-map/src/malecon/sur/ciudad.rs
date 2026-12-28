//! Lado ciudad de la Zona Sur entre la Calle 69 y la 72 (`SOUTH_CITY` de `shared/map/maleconSouthLayout.js`): vías,
//! construcción, muro, patio de contenedores y parque de diversiones.

use super::datos::constantes_sur;
use super::industria::{Caja, Cilindro, PosteTag};
use super::trazado::{caja, en_poligono};
use super::zonas::{distancia_via, punto_rect, Rect};
use crate::huella::{AHuella, Valor};
use crate::malecon::corredor::{a_mundo, perfil_cz};
use crate::malecon::datos::{campo, lista, num, numeros, texto};
use cocora_math::js;
use std::f64::consts::PI;
use std::sync::OnceLock;

/// `SOUTH_CITY.calle69`.
#[derive(Debug, Clone, Copy)]
pub struct Calle69 {
    pub cx: f64,
    pub half: f64,
    pub off0: f64,
    pub off1: f64,
}

/// Las partes de `SOUTH_CITY` que usan los bloqueos y las piezas.
#[derive(Debug)]
pub(crate) struct Ciudad {
    pub calle72_road: Vec<[f64; 3]>,
    pub calle69: Calle69,
    pub access: Vec<Rect>,
    pub construction: Rect,
    pub containers: Rect,
    /// `wall`: `[cx0, cx1, off, h]`.
    pub wall: [f64; 4],
    pub park_poly: Vec<[f64; 2]>,
    pub caja_park: [f64; 4],
    /// `park.entrance`: `[cx0, cx1]`.
    pub park_entrance: [f64; 2],
    pub groves: Vec<Rect>,
}

pub(crate) fn rect(v: &Valor) -> Rect {
    Rect {
        cx0: num(v, "cx0"),
        cx1: num(v, "cx1"),
        off0: num(v, "off0"),
        off1: num(v, "off1"),
    }
}

fn leer() -> Ciudad {
    let c = constantes_sur().crudo("SOUTH_CITY");
    let c69 = campo(c, "calle69");
    let wall = campo(c, "wall");
    let park = campo(c, "park");
    let pe = campo(park, "entrance");
    let park_poly: Vec<[f64; 2]> = lista(campo(park, "poly"))
        .iter()
        .map(|p| {
            let n = numeros(p);
            [n[0], n[1]]
        })
        .collect();
    Ciudad {
        calle72_road: lista(campo(c, "calle72Road"))
            .iter()
            .map(|p| {
                let n = numeros(p);
                [n[0], n[1], n[2]]
            })
            .collect(),
        calle69: Calle69 {
            cx: num(c69, "cx"),
            half: num(c69, "half"),
            off0: num(c69, "off0"),
            off1: num(c69, "off1"),
        },
        access: lista(campo(c, "access")).iter().map(rect).collect(),
        construction: rect(campo(c, "construction")),
        containers: rect(campo(c, "containers")),
        wall: [
            num(wall, "cx0"),
            num(wall, "cx1"),
            num(wall, "off"),
            num(wall, "h"),
        ],
        caja_park: caja(&park_poly),
        park_poly,
        park_entrance: [num(pe, "cx0"), num(pe, "cx1")],
        groves: lista(campo(c, "groves")).iter().map(rect).collect(),
    }
}

pub(crate) fn ciudad() -> &'static Ciudad {
    static C: OnceLock<Ciudad> = OnceLock::new();
    C.get_or_init(leer)
}

/// `southCityBlocked(profile, cx, off, margin)`: ¿vías, construcción, muro, patio o parque del lado ciudad? (no usa
/// el perfil).
pub fn bloqueo_ciudad(cx: f64, off: f64, margen: f64) -> bool {
    let c = ciudad();
    let en = |r: &Rect| {
        cx >= r.cx0 - margen
            && cx <= r.cx1 + margen
            && off >= r.off0 - margen
            && off <= r.off1 + margen
    };
    let c69 = c.calle69;
    if js::abs(cx - c69.cx) <= c69.half + margen && off >= c69.off0 - margen && off <= c69.off1 {
        return true;
    }
    let (dist, half) = distancia_via(&c.calle72_road, cx, off);
    if dist <= half + 2.0 + margen {
        return true;
    }
    if c.access.iter().any(en) || en(&c.construction) || en(&c.containers) {
        return true;
    }
    let [w0, w1, woff, _] = c.wall;
    if cx >= w0 - margen && cx <= w1 + margen && js::abs(off - woff) <= 0.5 + margen {
        return true;
    }
    en_poligono(&c.park_poly, &c.caja_park, cx, off)
}

/// `southPlazaColliders(profile)`.
#[derive(Debug, Clone, Default)]
pub struct PiezasPlaza {
    pub posts: Vec<PosteTag>,
    pub boxes: Vec<Caja>,
}

/// Postes de `(u0, v0)` a `(u1, v1)` en el marco de `r`, cada `paso` m o menos.
#[allow(clippy::too_many_arguments)]
fn cadena_rect(
    perfil: &[[f64; 2]],
    posts: &mut Vec<PosteTag>,
    r: &Rect,
    [u0, v0, u1, v1]: [f64; 4],
    half: f64,
    top: f64,
) {
    let n = js::max(1.0, js::ceil(js::hypot(&[u1 - u0, v1 - v0]) / 0.6));
    for i in 0..=(n as usize) {
        let i = i as f64;
        let [x, z] = punto_rect(
            perfil,
            r,
            u0 + ((u1 - u0) * i) / n,
            v0 + ((v1 - v0) * i) / n,
        );
        posts.push(PosteTag {
            x,
            z,
            half,
            top,
            tag: "malecon_static",
        });
    }
}

/// `CABIN_POST`.
const POSTE_CABANA: f64 = 0.25;

/// `southPlazaColliders(profile)`: kioscos, mesas, cabaña, pedestal de Shakira, baranda de la orilla nueva, pérgolas y
/// caseta de la plazoleta del caño.
pub fn colisiones_plaza(perfil: &[[f64; 2]]) -> PiezasPlaza {
    let s = constantes_sur();
    let p = s.crudo("SOUTH_PLAZA");
    let mut out = PiezasPlaza::default();
    let ko = numeros(campo(p, "kioskOff"));
    let (o0, o1) = (ko[0], ko[1]);
    let kh = num(p, "kioskH");
    for k in lista(campo(p, "kiosks")) {
        let r = Rect {
            cx0: num(k, "cx0"),
            cx1: num(k, "cx1"),
            off0: o0,
            off1: o1,
        };
        let l = r.cx1 - r.cx0;
        let d = o1 - o0;
        cadena_rect(perfil, &mut out.posts, &r, [0.0, 0.0, l, 0.0], 0.25, kh);
        cadena_rect(perfil, &mut out.posts, &r, [0.0, 0.0, 0.0, d], 0.25, kh);
        cadena_rect(perfil, &mut out.posts, &r, [l, 0.0, l, d], 0.25, kh);
        cadena_rect(perfil, &mut out.posts, &r, [0.0, d, l - 1.6, d], 0.25, 1.1);
    }
    for t in lista(campo(p, "tables")) {
        let n = numeros(t);
        let (x, z) = a_mundo(n[0], perfil_cz(perfil, n[0]) + n[1]);
        out.boxes.push(Caja {
            min_x: x - 0.45,
            max_x: x + 0.45,
            min_y: 0.08,
            max_y: 0.8,
            min_z: z - 0.45,
            max_z: z + 0.45,
            walkable: true,
        });
    }
    {
        let c = campo(p, "cabin");
        let r = rect(c);
        let (h, door) = (num(c, "h"), num(c, "door"));
        let l = r.cx1 - r.cx0;
        let d = r.off1 - r.off0;
        let jamba = door / 2.0 + POSTE_CABANA * std::f64::consts::SQRT_2;
        for lado in [
            [0.0, 0.0, l, 0.0],
            [0.0, 0.0, 0.0, d],
            [l, 0.0, l, d],
            [0.0, d, l / 2.0 - jamba, d],
            [l / 2.0 + jamba, d, l, d],
        ] {
            cadena_rect(perfil, &mut out.posts, &r, lado, POSTE_CABANA, h);
        }
    }
    if let Some(sh) = lista(campo(p, "moved"))
        .iter()
        .find(|m| texto(m, "id") == "shakira")
    {
        let to = numeros(campo(sh, "to"));
        let (x, z) = a_mundo(to[0], perfil_cz(perfil, to[0]) + to[1]);
        let st = campo(p, "statue");
        let (hx, hz) = (num(st, "hx"), num(st, "hz"));
        out.boxes.push(Caja {
            min_x: x - hx,
            max_x: x + hx,
            min_y: 0.1,
            max_y: num(st, "h"),
            min_z: z - hz,
            max_z: z + hz,
            walkable: false,
        });
    }
    // Baranda de la orilla nueva de la plaza
    let pz = &s.orilla.plaza;
    for k in 0..pz.len() - 1 {
        let [a0, b0] = pz[k];
        let [a1, b1] = pz[k + 1];
        if b0 > -12.0 && b1 > -12.0 {
            continue;
        }
        if a0 < s.orilla.forest_to && a1 < s.orilla.forest_to {
            continue;
        }
        let n = js::max(1.0, js::ceil(js::hypot(&[a1 - a0, b1 - b0]) / 0.7));
        for i in 0..(n as usize) {
            let i = i as f64;
            let cx = a0 + ((a1 - a0) * i) / n;
            let off = b0 + ((b1 - b0) * i) / n + 1.2;
            let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + off);
            out.posts.push(PosteTag {
                x,
                z,
                half: 0.26,
                top: s.muebles.rail_top,
                tag: "railing",
            });
        }
    }
    // Pérgolas y caseta de la plazoleta del caño
    let cp = s.crudo("SOUTH_CANO_PLAZA");
    for pg in lista(campo(cp, "pergolas")) {
        let yaw = num(pg, "yaw");
        let ca = js::cos(yaw);
        let sa = js::sin(yaw);
        let hl = num(pg, "len") * 0.5 - 0.5;
        let hw = num(pg, "wid") * 0.5 - 0.35;
        let (pcx, poff, ph) = (num(pg, "cx"), num(pg, "off"), num(pg, "h"));
        for u in [-hl, 0.0, hl] {
            for v in [-hw, hw] {
                let cx = pcx + u * ca - v * sa;
                let off = poff + u * sa + v * ca;
                let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + off);
                out.posts.push(PosteTag {
                    x,
                    z,
                    half: 0.22,
                    top: ph,
                    tag: "malecon_static",
                });
            }
        }
    }
    {
        let gb = campo(cp, "guardBooth");
        let (gcx, goff, hx, hz, gh) = (
            num(gb, "cx"),
            num(gb, "off"),
            num(gb, "hx"),
            num(gb, "hz"),
            num(gb, "h"),
        );
        let corners = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
        for k in 0..4 {
            let a = corners[k];
            let b = corners[(k + 1) % 4];
            let n = js::max(1.0, js::ceil(js::hypot(&[b[0] - a[0], b[1] - a[1]]) / 0.7));
            for i in 0..=(n as usize) {
                let i = i as f64;
                let cx = gcx + a[0] + ((b[0] - a[0]) * i) / n;
                let off = goff + a[1] + ((b[1] - a[1]) * i) / n;
                let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + off);
                out.posts.push(PosteTag {
                    x,
                    z,
                    half: 0.24,
                    top: gh,
                    tag: "malecon_static",
                });
            }
        }
    }
    out
}

/// Una montaña rusa del parque (`coasterMed`, `coasterSmall`).
#[derive(Debug, Clone, Copy)]
pub struct Montana {
    pub cx: f64,
    pub off: f64,
    pub hx: f64,
    pub ho: f64,
    pub top: f64,
}

/// `[coasterMed, coasterSmall]` de `SOUTH_CITY.park`.
pub fn montanas() -> [Montana; 2] {
    let park = campo(constantes_sur().crudo("SOUTH_CITY"), "park");
    let m = |v: &Valor| Montana {
        cx: num(v, "cx"),
        off: num(v, "off"),
        hx: num(v, "hx"),
        ho: num(v, "ho"),
        top: num(v, "top"),
    };
    [m(campo(park, "coasterMed")), m(campo(park, "coasterSmall"))]
}

/// `southCoasterPath(c, n)`: `n` puntos `[cx, off, y]` de la vía de una montaña rusa.
pub fn ruta_montana(c: &Montana, n: usize) -> Vec<[f64; 3]> {
    let nf = n as f64;
    (0..n)
        .map(|i| {
            let t = (i as f64 / nf) * PI * 2.0;
            let ct = js::cos(t);
            let st = js::sin(t);
            let x = js::sign(ct) * js::pow(js::abs(ct), 0.6) * c.hx;
            let z = js::sign(st) * js::pow(js::abs(st), 0.6) * c.ho;
            let hill = 0.5 + 0.5 * js::cos(2.0 * t) * js::cos(t * 1.0 + 0.6);
            let f = if st > -0.85 { 1.0 } else { 0.25 };
            let y = 1.6 + (c.top - 1.6) * js::max(0.0, js::min(1.0, hill)) * f;
            [c.cx + x, c.off + z, y]
        })
        .collect()
}

/// `southCoasterSupports(c)`: las columnas de una montaña rusa, las mismas del dibujo y del choque.
pub fn columnas_montana(c: &Montana) -> Vec<[f64; 3]> {
    ruta_montana(c, 30)
}

/// Un poste del lado ciudad `{ x, z, half, top }` con `walkable` y `tag` solo si los lleva.
#[derive(Debug, Clone, Copy)]
pub struct PosteCiudad {
    pub x: f64,
    pub z: f64,
    pub half: f64,
    pub top: f64,
    pub walkable: Option<bool>,
    pub tag: Option<&'static str>,
}

impl AHuella for PosteCiudad {
    fn valor(&self) -> Valor {
        let mut p = vec![
            ("x".to_string(), Valor::Num(self.x)),
            ("z".to_string(), Valor::Num(self.z)),
            ("half".to_string(), Valor::Num(self.half)),
            ("top".to_string(), Valor::Num(self.top)),
        ];
        if let Some(w) = self.walkable {
            p.push(("walkable".to_string(), Valor::Bool(w)));
        }
        if let Some(t) = self.tag {
            p.push(("tag".to_string(), Valor::Texto(t.into())));
        }
        Valor::Objeto(p)
    }
}

/// `southCityColliders(profile)`.
#[derive(Debug, Clone, Default)]
pub struct PiezasCiudad {
    pub posts: Vec<PosteCiudad>,
    pub cylinders: Vec<Cilindro>,
}

/// Un contenedor del patio `{ cx, off, levels, color }`.
#[derive(Debug, Clone, Copy)]
pub struct PuestoContenedor {
    pub cx: f64,
    pub off: f64,
    pub levels: f64,
    pub color: &'static str,
}

impl AHuella for PuestoContenedor {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("cx", Valor::Num(self.cx)),
            ("off", Valor::Num(self.off)),
            ("levels", Valor::Num(self.levels)),
            ("color", Valor::Texto(self.color.into())),
        ])
    }
}

/// `southContainerSlots()`: contenedores del patio, a lado y lado del camino de las mulas.
pub fn puestos_contenedores() -> Vec<PuestoContenedor> {
    const COLORES: [&str; 5] = ["#b4472f", "#2f6fa8", "#3f7f4c", "#c58b2a", "#6b7280"];
    let y = campo(constantes_sur().crudo("SOUTH_CITY"), "containers");
    let r = rect(y);
    let path = campo(y, "path");
    let (p0, p1) = (num(path, "off0"), num(path, "off1"));
    let mut out = Vec::new();
    let mut k = 0.0;
    let mut cx = r.cx0 + 9.0;
    while cx <= r.cx1 - 7.0 {
        let mut off = r.off0 + 5.0;
        while off <= r.off1 - 4.0 {
            if !(off > p0 - 2.0 && off < p1 + 2.0) {
                k += 1.0;
                if k % 7.0 != 3.0 {
                    out.push(PuestoContenedor {
                        cx,
                        off,
                        levels: 1.0 + ((k * 5.0) % 3.0),
                        color: COLORES[(k % 5.0) as usize],
                    });
                }
            }
            off += 3.4;
        }
        cx += 14.0;
    }
    out
}

/// `southCityColliders(profile)`: cerca de la construcción, volquetas, letrinas y bultos, muro, patio de contenedores y
/// parque (reja, montañas rusas, sillas, barco, carros chocones, taquilla y comidas).
pub fn colisiones_ciudad(perfil: &[[f64; 2]]) -> PiezasCiudad {
    let c = constantes_sur().crudo("SOUTH_CITY");
    let mut out = PiezasCiudad::default();
    let p = |cx: f64, off: f64| a_mundo(cx, perfil_cz(perfil, cx) + off);
    let poste = |x, z, half, top| PosteCiudad {
        x,
        z,
        half,
        top,
        walkable: None,
        tag: None,
    };
    #[allow(clippy::too_many_arguments)]
    fn linea(
        perfil: &[[f64; 2]],
        posts: &mut Vec<PosteCiudad>,
        a: [f64; 2],
        b: [f64; 2],
        half: f64,
        top: f64,
        step: f64,
        walkable: Option<bool>,
        tag: Option<&'static str>,
    ) {
        let n = js::max(1.0, js::ceil(js::hypot(&[b[0] - a[0], b[1] - a[1]]) / step));
        for i in 0..=(n as usize) {
            let i = i as f64;
            let cx = a[0] + ((b[0] - a[0]) * i) / n;
            let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + (a[1] + ((b[1] - a[1]) * i) / n));
            posts.push(PosteCiudad {
                x,
                z,
                half,
                top,
                walkable,
                tag,
            });
        }
    }
    let ps = &mut out.posts;
    let l = |ps: &mut Vec<PosteCiudad>, a, b, half, top| {
        linea(perfil, ps, a, b, half, top, 0.6, None, None)
    };
    // Construcción
    let k = campo(c, "construction");
    let kr = rect(k);
    let kg = campo(k, "gate");
    let (g0, g1) = (num(kg, "off0"), num(kg, "off1"));
    l(ps, [kr.cx0, kr.off0], [kr.cx1, kr.off0], 0.22, 2.4);
    l(ps, [kr.cx1, kr.off0], [kr.cx1, kr.off1], 0.22, 2.4);
    l(ps, [kr.cx0, kr.off1], [kr.cx1, kr.off1], 0.22, 2.4);
    l(ps, [kr.cx0, kr.off0], [kr.cx0, g0], 0.22, 2.4);
    l(ps, [kr.cx0, g1], [kr.cx0, kr.off1], 0.22, 2.4);
    for (lista_k, half, top, walk) in [
        ("trucks", 3.2, 3.2, None),
        ("toilets", 0.6, 2.3, None),
        ("bags", 1.1, 0.7, Some(true)),
    ] {
        for q in lista(campo(k, lista_k)) {
            let n = numeros(q);
            let (x, z) = p(n[0], n[1]);
            ps.push(PosteCiudad {
                walkable: walk,
                ..poste(x, z, half, top)
            });
        }
    }
    // Muro
    let w = campo(c, "wall");
    let woff = num(w, "off");
    l(
        ps,
        [num(w, "cx0"), woff],
        [num(w, "cx1"), woff],
        0.25,
        num(w, "h"),
    );
    // Patio de contenedores
    let y = campo(c, "containers");
    let yr = rect(y);
    let yg = campo(y, "gate");
    let (yg0, yg1) = (num(yg, "off0"), num(yg, "off1"));
    l(ps, [yr.cx0, yr.off1], [yr.cx1, yr.off1], 0.22, 2.6);
    l(ps, [yr.cx1, yr.off0], [yr.cx1, yr.off1], 0.22, 2.6);
    l(ps, [yr.cx0, yr.off0], [yr.cx0, yg0], 0.22, 2.6);
    l(ps, [yr.cx0, yg1], [yr.cx0, yr.off1], 0.22, 2.6);
    for s in puestos_contenedores() {
        linea(
            perfil,
            ps,
            [s.cx - 5.6, s.off],
            [s.cx + 5.6, s.off],
            1.0,
            2.6 * s.levels,
            1.4,
            Some(true),
            None,
        );
    }
    // Parque: reja con la entrada por la avenida
    let pk = campo(c, "park");
    let ciu = ciudad();
    let poly = &ciu.park_poly;
    let [pe0, pe1] = ciu.park_entrance;
    let fence = Some("tall_fence");
    for k in 0..poly.len() {
        let a = poly[k];
        let b = poly[(k + 1) % poly.len()];
        if a[1] < 15.0 && b[1] < 15.0 {
            linea(
                perfil,
                ps,
                [pe1, a[1]],
                [a[0], a[1]],
                0.1,
                1.8,
                0.6,
                None,
                fence,
            );
            linea(
                perfil,
                ps,
                [b[0], b[1]],
                [pe0, b[1]],
                0.1,
                1.8,
                0.6,
                None,
                fence,
            );
            continue;
        }
        linea(perfil, ps, a, b, 0.1, 1.8, 0.6, None, fence);
    }
    for m in montanas() {
        for [cx, off, y] in columnas_montana(&m) {
            let (x, z) = p(cx, off);
            out.cylinders.push(Cilindro {
                x,
                z,
                r: 0.25,
                top: y,
            });
        }
        let (sx, sz) = p(m.cx + m.hx, m.off);
        out.posts.push(PosteCiudad {
            walkable: Some(true),
            ..poste(sx, sz, 1.6, 0.9)
        });
    }
    let ps = &mut out.posts;
    {
        let sw = campo(pk, "swings");
        let (x, z) = p(num(sw, "cx"), num(sw, "off"));
        out.cylinders.push(Cilindro {
            x,
            z,
            r: 1.3,
            top: num(sw, "top"),
        });
    }
    {
        let sh = campo(pk, "ship");
        let (scx, soff, sw, stop) = (num(sh, "cx"), num(sh, "off"), num(sh, "w"), num(sh, "top"));
        for d in [-1.0, 1.0] {
            let o = soff + d * (sw / 2.0 + 0.8);
            linea(
                perfil,
                ps,
                [scx - 2.0, o],
                [scx + 2.0, o],
                0.3,
                stop,
                0.6,
                None,
                None,
            );
        }
    }
    {
        let b = rect(campo(pk, "bumper"));
        for [cx, off] in [
            [b.cx0, b.off0],
            [b.cx1, b.off0],
            [b.cx0, b.off1],
            [b.cx1, b.off1],
        ] {
            let (x, z) = p(cx, off);
            out.cylinders.push(Cilindro {
                x,
                z,
                r: 0.2,
                top: 4.2,
            });
        }
    }
    {
        let bo = campo(pk, "booth");
        let (x, z) = p(num(bo, "cx"), num(bo, "off"));
        ps.push(poste(x, z, 1.3, 2.6));
    }
    for f in lista(campo(pk, "food")) {
        let n = numeros(f);
        let (x, z) = p(n[0], n[1]);
        ps.push(poste(x, z, 1.8, 2.8));
    }
    out
}
