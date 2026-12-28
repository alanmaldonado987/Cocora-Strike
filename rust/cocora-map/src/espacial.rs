//! Índices espaciales de `shared/spatial.js`: la rejilla de exclusión (círculos en XZ para no encimar objetos) y el
//! índice de colisionadores (cajas y cilindros), con las mismas celdas, las mismas claves enteras y el mismo orden de
//! respuesta de `queryNear` y `querySegmentXZ` (lo usa, por ejemplo, el botín de las casas).

use crate::huella::{AHuella, Valor};
use cocora_math::js;
use std::collections::HashMap;

/// `SPATIAL_GRID_CONFIG` de `shared/config.js`.
const CELL_OFFSET: i64 = 512;
const CELL_SHIFT: u32 = 10;
const MAX_QUERY_STAMP: i32 = 0x7fff_ffff;
/// Radio desde el que un registro de exclusión va a la lista `large`.
const LARGE_RADIUS: f64 = 6.0;

/// `Math.floor(v / cs) | 0`.
fn celda(v: f64, cs: f64) -> i32 {
    js::to_int32(js::floor(v / cs))
}

/// `(((c + 512) << 10) + zPart) | 0` con `zPart = (cz + 512) | 0`, en aritmética de 32 bits como JS.
fn clave(cx: i32, cz: i32) -> i32 {
    let x = (i64::from(cx) + CELL_OFFSET) as i32;
    let z = (i64::from(cz) + CELL_OFFSET) as i32;
    (i64::from(x.wrapping_shl(CELL_SHIFT)) + i64::from(z)) as i32
}

/// Forma de un colisionador.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Forma {
    Caja {
        min_x: f64,
        max_x: f64,
        min_y: f64,
        max_y: f64,
        min_z: f64,
        max_z: f64,
    },
    Cilindro {
        x: f64,
        z: f64,
        r: f64,
        min_y: f64,
        max_y: f64,
    },
}

/// Un colisionador de `allColliders`. `meta` es un índice a la tabla de metas del índice (varios colisionadores
/// comparten la misma, como el objeto `meta` de JS) o `None` para `null`.
#[derive(Clone, Debug)]
pub struct Colisionador {
    pub forma: Forma,
    pub walkable_top: bool,
    pub tag: &'static str,
    pub enabled: bool,
    pub meta: Option<usize>,
}

impl Colisionador {
    /// Huella XZ (`minX`, `maxX`, `minZ`, `maxZ`); un cilindro, su cuadrado (`x ± r`).
    pub fn xz(&self) -> [f64; 4] {
        match self.forma {
            Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                ..
            } => [min_x, max_x, min_z, max_z],
            Forma::Cilindro { x, z, r, .. } => [x - r, x + r, z - r, z + r],
        }
    }
    pub fn min_y(&self) -> f64 {
        match self.forma {
            Forma::Caja { min_y, .. } | Forma::Cilindro { min_y, .. } => min_y,
        }
    }
    pub fn max_y(&self) -> f64 {
        match self.forma {
            Forma::Caja { max_y, .. } | Forma::Cilindro { max_y, .. } => max_y,
        }
    }
}

/// El objeto `meta` de un colisionador.
#[derive(Clone, Debug, PartialEq)]
pub enum Meta {
    /// Edificación de época: `{ era, key }`, y en los puentes `{ era, key, bridge, section }`.
    Era {
        era: f64,
        key: String,
        tramo: Option<(f64, f64)>,
    },
    /// Trozo de casa destructible: `{ house, cell }`.
    Casa { house: f64, cell: f64 },
    /// Base (piso y zócalo) de una casa destructible, que no se rompe: `{ house, base: true }`.
    CasaBase { house: f64 },
    /// `{ doorId }`
    Puerta { door_id: String },
    /// `{ windowId }`
    Ventana { window_id: String },
    /// Alféizar saltable: `{ windowId, house }`; un vano sin vidrio solo trae `{ house }`.
    Alfeizar {
        window_id: Option<String>,
        house: f64,
    },
    /// Tronco del arbolito de una casa: `{ house }`.
    Arbolito { house: f64 },
    /// Cualquier otro objeto, tal cual (los de los escenarios: `{ model }`, `{ noNav }`, `{ model, container, part }`…).
    Objeto(Valor),
}

impl AHuella for Meta {
    fn valor(&self) -> Valor {
        match self {
            Meta::Era {
                era,
                key,
                tramo: None,
            } => Valor::objeto([
                ("era", Valor::Num(*era)),
                ("key", Valor::Texto(key.clone())),
            ]),
            Meta::Era {
                era,
                key,
                tramo: Some((b, s)),
            } => Valor::objeto([
                ("era", Valor::Num(*era)),
                ("key", Valor::Texto(key.clone())),
                ("bridge", Valor::Num(*b)),
                ("section", Valor::Num(*s)),
            ]),
            Meta::Alfeizar { window_id, house } => {
                let mut o = Valor::objeto([("house", Valor::Num(*house))]);
                if let Some(w) = window_id {
                    o.poner("windowId", Valor::Texto(w.clone()));
                }
                o
            }
            Meta::Arbolito { house } => Valor::objeto([("house", Valor::Num(*house))]),
            Meta::CasaBase { house } => {
                Valor::objeto([("house", Valor::Num(*house)), ("base", Valor::Bool(true))])
            }
            Meta::Casa { house, cell } => {
                Valor::objeto([("house", Valor::Num(*house)), ("cell", Valor::Num(*cell))])
            }
            Meta::Puerta { door_id } => Valor::objeto([("doorId", Valor::Texto(door_id.clone()))]),
            Meta::Ventana { window_id } => {
                Valor::objeto([("windowId", Valor::Texto(window_id.clone()))])
            }
            Meta::Objeto(v) => v.clone(),
        }
    }
}

/// `SpatialCollisionIndex`.
#[derive(Clone, Debug)]
pub struct IndiceColisiones {
    cell_size: f64,
    fine_cell_size: f64,
    cells: HashMap<i32, Vec<usize>>,
    fine_cells: HashMap<i32, Vec<usize>>,
    fine_buckets: HashMap<i32, Vec<usize>>,
    todos: Vec<Colisionador>,
    metas: Vec<Meta>,
    stamps: Vec<i32>,
    query_stamp: i32,
}

/// Registra `id` en las celdas (lado `cs`) que cubre el rectángulo XZ.
fn insertar(cells: &mut HashMap<i32, Vec<usize>>, cs: f64, xz: [f64; 4], id: usize) {
    let (cx0, cx1) = (celda(xz[0], cs), celda(xz[1], cs));
    let (cz0, cz1) = (celda(xz[2], cs), celda(xz[3], cs));
    for cz in cz0..=cz1 {
        for cx in cx0..=cx1 {
            cells.entry(clave(cx, cz)).or_default().push(id);
        }
    }
}

impl IndiceColisiones {
    pub fn nuevo(cell_size: f64, fine_cell_size: f64) -> IndiceColisiones {
        IndiceColisiones {
            cell_size,
            fine_cell_size,
            cells: HashMap::new(),
            fine_cells: HashMap::new(),
            fine_buckets: HashMap::new(),
            todos: Vec::new(),
            metas: Vec::new(),
            stamps: Vec::new(),
            query_stamp: 0,
        }
    }

    /// Agrega un objeto `meta` a la tabla; los colisionadores lo comparten por su índice.
    pub fn nuevo_meta(&mut self, m: Meta) -> usize {
        self.metas.push(m);
        self.metas.len() - 1
    }

    pub fn meta(&self, i: usize) -> &Meta {
        &self.metas[i]
    }

    /// Para cambiar un `meta` ya creado (lo ven todos los colisionadores que lo comparten).
    pub fn meta_mut(&mut self, i: usize) -> &mut Meta {
        &mut self.metas[i]
    }

    /// Cambia el `meta` de un colisionador ya creado (`c.meta = meta` de JS).
    pub fn poner_meta(&mut self, id: usize, meta: Option<usize>) {
        self.todos[id].meta = meta;
    }

    pub fn todos(&self) -> &[Colisionador] {
        &self.todos
    }

    pub fn colisionador(&self, id: usize) -> &Colisionador {
        &self.todos[id]
    }

    /// Para cambiar un colisionador ya registrado (`enabled` o la forma de una pieza que se mueve). Como en JS, no lo
    /// cambia de celda: `cerca` lo sigue encontrando donde se registró.
    pub fn colisionador_mut(&mut self, id: usize) -> &mut Colisionador {
        &mut self.todos[id]
    }

    fn alta(&mut self, c: Colisionador) -> usize {
        self.todos.push(c);
        self.stamps.push(0);
        self.todos.len() - 1
    }

    /// `adopt(col)`: registra un colisionador ya armado, siempre en la rejilla general. Su `meta` debe ser de este
    /// índice.
    pub fn adoptar(&mut self, c: Colisionador) -> usize {
        let xz = c.xz();
        let id = self.alta(c);
        insertar(&mut self.cells, self.cell_size, xz, id);
        id
    }

    /// `addBox`. `fine`: va a la rejilla fina (cajas pequeñas en grupos densos).
    #[allow(clippy::too_many_arguments)]
    pub fn agregar_caja(
        &mut self,
        min_x: f64,
        max_x: f64,
        min_y: f64,
        max_y: f64,
        min_z: f64,
        max_z: f64,
        walkable_top: bool,
        tag: &'static str,
        meta: Option<usize>,
        fine: bool,
    ) -> usize {
        let forma = Forma::Caja {
            min_x,
            max_x,
            min_y,
            max_y,
            min_z,
            max_z,
        };
        let id = self.alta(Colisionador {
            forma,
            walkable_top,
            tag,
            enabled: true,
            meta,
        });
        let xz = [min_x, max_x, min_z, max_z];
        if fine {
            insertar(&mut self.fine_cells, self.fine_cell_size, xz, id);
            insertar(&mut self.fine_buckets, self.cell_size, xz, id);
        } else {
            insertar(&mut self.cells, self.cell_size, xz, id);
        }
        id
    }

    /// `addCylinder`.
    #[allow(clippy::too_many_arguments)]
    pub fn agregar_cilindro(
        &mut self,
        x: f64,
        z: f64,
        r: f64,
        min_y: f64,
        max_y: f64,
        tag: &'static str,
        meta: Option<usize>,
    ) -> usize {
        let forma = Forma::Cilindro {
            x,
            z,
            r,
            min_y,
            max_y,
        };
        let id = self.alta(Colisionador {
            forma,
            walkable_top: false,
            tag,
            enabled: true,
            meta,
        });
        insertar(
            &mut self.cells,
            self.cell_size,
            [x - r, x + r, z - r, z + r],
            id,
        );
        id
    }

    fn siguiente_marca(&mut self) -> i32 {
        let mut next = self.query_stamp.wrapping_add(1);
        if next == MAX_QUERY_STAMP || next <= 0 {
            self.stamps.fill(0);
            next = 1;
        }
        self.query_stamp = next;
        next
    }

    /// `queryNear(x, z, radius, undefined, fineRadius)`: ids en el orden de JS. Las cajas generales vienen por celda;
    /// las finas, solo si su huella está a `radio_fino` o menos.
    pub fn cerca(&mut self, x: f64, z: f64, radio: f64, radio_fino: f64) -> Vec<usize> {
        let mut out = Vec::new();
        let cs = self.cell_size;
        let (cx0, cx1) = (celda(x - radio, cs), celda(x + radio, cs));
        let (cz0, cz1) = (celda(z - radio, cs), celda(z + radio, cs));
        let marca = self.siguiente_marca();
        for cz in cz0..=cz1 {
            for cx in cx0..=cx1 {
                let Some(lista) = self.cells.get(&clave(cx, cz)) else {
                    continue;
                };
                for &id in lista {
                    if self.stamps[id] != marca {
                        self.stamps[id] = marca;
                        out.push(id);
                    }
                }
            }
        }
        if !self.fine_cells.is_empty() {
            let fs = self.fine_cell_size;
            let (fx0, fx1) = (celda(x - radio_fino, fs), celda(x + radio_fino, fs));
            let (fz0, fz1) = (celda(z - radio_fino, fs), celda(z + radio_fino, fs));
            let r2 = radio_fino * radio_fino;
            for cz in fz0..=fz1 {
                for cx in fx0..=fx1 {
                    let Some(lista) = self.fine_cells.get(&clave(cx, cz)) else {
                        continue;
                    };
                    for &id in lista {
                        if self.stamps[id] == marca {
                            continue;
                        }
                        self.stamps[id] = marca;
                        let [min_x, max_x, min_z, max_z] = self.todos[id].xz();
                        let dx = if min_x > x {
                            min_x - x
                        } else if x > max_x {
                            x - max_x
                        } else {
                            0.0
                        };
                        let dz = if min_z > z {
                            min_z - z
                        } else if z > max_z {
                            z - max_z
                        } else {
                            0.0
                        };
                        if dx * dx + dz * dz <= r2 {
                            out.push(id);
                        }
                    }
                }
            }
        }
        out
    }

    /// `querySegmentXZ`: ids en el orden de JS (celdas generales y, en cada una, sus cajas finas).
    pub fn segmento_xz(&mut self, x0: f64, z0: f64, x1: f64, z1: f64) -> Vec<usize> {
        let mut out = Vec::new();
        let cs = self.cell_size;
        let min_x = (if x0 < x1 { x0 } else { x1 }) - 1.0;
        let max_x = (if x0 > x1 { x0 } else { x1 }) + 1.0;
        let min_z = (if z0 < z1 { z0 } else { z1 }) - 1.0;
        let max_z = (if z0 > z1 { z0 } else { z1 }) + 1.0;
        let (cx0, cx1) = (celda(min_x, cs), celda(max_x, cs));
        let (cz0, cz1) = (celda(min_z, cs), celda(max_z, cs));
        let marca = self.siguiente_marca();
        for cz in cz0..=cz1 {
            for cx in cx0..=cx1 {
                let k = clave(cx, cz);
                for lista in [self.cells.get(&k), self.fine_buckets.get(&k)]
                    .into_iter()
                    .flatten()
                {
                    for &id in lista {
                        if self.stamps[id] != marca {
                            self.stamps[id] = marca;
                            out.push(id);
                        }
                    }
                }
            }
        }
        out
    }

    /// El colisionador como lo escribe la huella (el objeto de `addBox` / `addCylinder`).
    pub fn valor_colisionador(&self, id: usize) -> Valor {
        let c = &self.todos[id];
        let meta = c.meta.map_or(Valor::Nulo, |m| self.metas[m].valor());
        let comunes = [
            ("walkableTop", Valor::Bool(c.walkable_top)),
            ("tag", Valor::Texto(c.tag.to_string())),
            ("enabled", Valor::Bool(c.enabled)),
            ("meta", meta),
        ];
        let mut pares: Vec<(String, Valor)> = match c.forma {
            Forma::Caja {
                min_x,
                max_x,
                min_y,
                max_y,
                min_z,
                max_z,
            } => vec![
                ("type".into(), Valor::Texto("box".into())),
                ("minX".into(), Valor::Num(min_x)),
                ("maxX".into(), Valor::Num(max_x)),
                ("minY".into(), Valor::Num(min_y)),
                ("maxY".into(), Valor::Num(max_y)),
                ("minZ".into(), Valor::Num(min_z)),
                ("maxZ".into(), Valor::Num(max_z)),
            ],
            Forma::Cilindro {
                x,
                z,
                r,
                min_y,
                max_y,
            } => vec![
                ("type".into(), Valor::Texto("cylinder".into())),
                ("x".into(), Valor::Num(x)),
                ("z".into(), Valor::Num(z)),
                ("r".into(), Valor::Num(r)),
                ("minY".into(), Valor::Num(min_y)),
                ("maxY".into(), Valor::Num(max_y)),
            ],
        };
        pares.extend(comunes.into_iter().map(|(k, v)| (k.to_string(), v)));
        Valor::Objeto(pares)
    }
}

/// `allColliders`, en orden.
impl AHuella for IndiceColisiones {
    fn valor(&self) -> Valor {
        Valor::Arreglo(
            (0..self.todos.len())
                .map(|i| self.valor_colisionador(i))
                .collect(),
        )
    }
}

/// Un registro de la rejilla de exclusión (`{ x, z, r }`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Circulo {
    pub x: f64,
    pub z: f64,
    pub r: f64,
}

impl AHuella for Circulo {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("z", Valor::Num(self.z)),
            ("r", Valor::Num(self.r)),
        ])
    }
}

/// `SpatialExclusionGrid`.
#[derive(Clone, Debug)]
pub struct RejillaExclusion {
    cell_size: f64,
    buckets: HashMap<i32, Vec<Circulo>>,
    large: Vec<Circulo>,
}

/// El círculo (x, z, radio) toca el registro: `dx² + dz² < minSep²`, como JS (con NaN, no toca).
fn choca(x: f64, z: f64, radio: f64, c: &Circulo) -> bool {
    let min_sep = radio + c.r;
    let dx = x - c.x;
    let dz = z - c.z;
    dx * dx + dz * dz < min_sep * min_sep
}

impl RejillaExclusion {
    pub fn nueva(cell_size: f64) -> RejillaExclusion {
        RejillaExclusion {
            cell_size,
            buckets: HashMap::new(),
            large: Vec::new(),
        }
    }

    /// `canPlace`: el círculo no toca ningún registro (los grandes siempre; los demás, en las celdas vecinas).
    pub fn puede_colocar(&self, x: f64, z: f64, radio: f64) -> bool {
        if self.large.iter().any(|c| choca(x, z, radio, c)) {
            return false;
        }
        let r_pad = radio + 7.0;
        let cs = self.cell_size;
        let (cx0, cx1) = (celda(x - r_pad, cs), celda(x + r_pad, cs));
        let (cz0, cz1) = (celda(z - r_pad, cs), celda(z + r_pad, cs));
        for cz in cz0..=cz1 {
            for cx in cx0..=cx1 {
                let Some(lista) = self.buckets.get(&clave(cx, cz)) else {
                    continue;
                };
                if lista.iter().any(|c| choca(x, z, radio, c)) {
                    return false;
                }
            }
        }
        true
    }

    /// `unregister`: quita una reserva hecha con los mismos valores.
    pub fn quitar(&mut self, x: f64, z: f64, radio: f64) {
        let cs = self.cell_size;
        let lista = if radio > LARGE_RADIUS {
            Some(&mut self.large)
        } else {
            self.buckets.get_mut(&clave(celda(x, cs), celda(z, cs)))
        };
        if let Some(l) = lista {
            if let Some(i) = l.iter().position(|c| c.x == x && c.z == z && c.r == radio) {
                l.remove(i);
            }
        }
    }

    /// `register`.
    pub fn registrar(&mut self, x: f64, z: f64, radio: f64) {
        let c = Circulo { x, z, r: radio };
        if radio > LARGE_RADIUS {
            self.large.push(c);
            return;
        }
        let cs = self.cell_size;
        self.buckets
            .entry(clave(celda(x, cs), celda(z, cs)))
            .or_default()
            .push(c);
    }
}

/// `{ buckets, large }`: los cubos por su clave (como el `Map` de JS) y los registros grandes en orden.
impl AHuella for RejillaExclusion {
    fn valor(&self) -> Valor {
        let buckets = self
            .buckets
            .iter()
            .map(|(k, v)| (k.to_string(), v.valor()))
            .collect();
        Valor::Objeto(vec![
            ("buckets".into(), Valor::Objeto(buckets)),
            ("large".into(), self.large.valor()),
        ])
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn adoptar_registra_en_la_rejilla_general() {
        let mut idx = IndiceColisiones::nuevo(10.0, 2.0);
        let c = Colisionador {
            forma: Forma::Caja {
                min_x: 31.0,
                max_x: 31.5,
                min_y: 0.0,
                max_y: 1.0,
                min_z: -12.5,
                max_z: -12.0,
            },
            walkable_top: false,
            tag: "malecon_static",
            enabled: true,
            meta: None,
        };
        let id = idx.adoptar(c);
        assert_eq!(idx.cerca(31.2, -12.2, 0.5, 0.5), vec![id]);
        assert!(idx.cerca(0.0, 0.0, 0.5, 0.5).is_empty());
    }
}
