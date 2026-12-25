//! Lo que cambia del Gran Malecón mientras se juega: árboles, estructuras que se rompen, la Luna del Río, el carrusel y
//! el mando del puente levadizo, con los tipos que usa la sala (`cocora-sala`).

use crate::espacial::Forma;
use crate::huella::Valor;
use crate::malecon::corredor::a_corredor;
use crate::malecon::datos::{campo, carrusel, ferris, Carrusel, Ferris};
use crate::malecon::sur::datos::constantes_sur;
use crate::malecon::sur::levadizo::{MandoLevadizo, Orden};
use crate::malecon::unido::mapa::MapaUnido;
use cocora_math::js;

/// Un colisionador de un sector: el índice de su tramo y su id allá. `MapaUnido::apagar_pieza` lo quita de los dos
/// índices.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pieza {
    tramo: usize,
    id: usize,
}

/// Un árbol de `maleconTrees`, como empieza la partida.
#[derive(Clone, Debug)]
pub struct ArbolMalecon {
    /// `kind`: `'palm'` o `'mangrove'`
    pub kind: &'static str,
    pub variant: f64,
    pub inst_index: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub scale: f64,
    pub hp: f64,
    pub max_hp: f64,
    pub destroyed: bool,
    /// `fruits`; las palmas no tienen.
    pub fruits: f64,
    pub pieza: Pieza,
}

/// Una estructura de `maleconDestructibles`, como empieza la partida.
#[derive(Clone, Debug)]
pub struct EstructuraMalecon {
    pub id: String,
    pub sector: String,
    pub name: String,
    pub pivot: [f64; 3],
    pub size: [f64; 3],
    pub hp: f64,
    /// Sus colisionadores, y la caja de cada uno (`[minX, maxX, minY, maxY, minZ, maxZ]`).
    pub piezas: Vec<Pieza>,
    pub cajas: Vec<[f64; 6]>,
}

/// `basculeCabinWorld`: la caseta del puente levadizo, con sus medidas a lo largo y a lo ancho de la avenida.
#[derive(Clone, Copy, Debug)]
pub struct CasetaLevadizo {
    pub x: f64,
    pub z: f64,
    pub hl: f64,
    pub hw: f64,
}

impl CasetaLevadizo {
    /// `nearBasculeCabin(cab, x, z)`
    pub fn alcanza(&self, x: f64, z: f64) -> bool {
        let (cx, cz) = a_corredor(x - self.x, z - self.z);
        let dx = js::max(0.0, js::abs(cx) - self.hl);
        let dz = js::max(0.0, js::abs(cz) - self.hw);
        js::hypot(&[dx, dz]) <= constantes_sur().alcance_caseta
    }
}

fn numero(v: &Valor, k: &str) -> f64 {
    { campo(v, k).num() }.unwrap_or_else(|| panic!("{k} no es un número"))
}

fn texto(v: &Valor, k: &str) -> String {
    match campo(v, k) {
        Valor::Texto(t) => t.clone(),
        _ => panic!("{k} no es un texto"),
    }
}

impl MapaUnido {
    /// `map.landmarks`: dónde queda cada lugar, `[x, z]`.
    pub fn lugares(&self) -> Vec<[f64; 2]> {
        let hitos = self.listas().landmarks.iter();
        hitos.map(|v| ["x", "z"].map(|k| numero(v, k))).collect()
    }

    /// `map.maleconTrees`: el id de cada uno es su lugar en la lista.
    pub fn arboles(&self) -> Vec<ArbolMalecon> {
        let arboles = self.listas().arboles.iter().map(|a| {
            let (v, id) = self.tramos[a.tramo].sector.arbol(a.k);
            let n = |k| numero(&v, k);
            ArbolMalecon {
                kind: if texto(&v, "kind") == "mangrove" {
                    "mangrove"
                } else {
                    "palm"
                },
                variant: n("variant"),
                inst_index: n("instIndex"),
                x: a.x,
                y: n("y"),
                z: a.z,
                scale: n("scale"),
                hp: n("hp"),
                max_hp: n("maxHp"),
                destroyed: a.destroyed || *campo(&v, "destroyed") == Valor::Bool(true),
                fruits: v.campo("fruits").and_then(Valor::num).unwrap_or(0.0),
                pieza: Pieza { tramo: a.tramo, id },
            }
        });
        arboles.collect()
    }

    /// `map.maleconDestructibles`
    pub fn estructuras(&self) -> Vec<EstructuraMalecon> {
        let por_tramo: Vec<_> = { self.tramos.iter() }
            .map(|t| t.sector.destructibles())
            .collect();
        let estructuras = self.listas().destructibles.iter().map(|d| {
            let (v, cols) = &por_tramo[d.tramo][d.k];
            let idx = self.tramos[d.tramo].sector.colisiones();
            let caja = |&id: &usize| match idx.colisionador(id).forma {
                Forma::Caja {
                    min_x,
                    max_x,
                    min_y,
                    max_y,
                    min_z,
                    max_z,
                } => Some([min_x, max_x, min_y, max_y, min_z, max_z]),
                Forma::Cilindro { .. } => None,
            };
            EstructuraMalecon {
                id: texto(v, "id"),
                sector: texto(v, "sector"),
                name: texto(v, "name"),
                pivot: d.pivot,
                size: d.size,
                hp: numero(v, "hp"),
                piezas: { cols.iter() }
                    .map(|&id| Pieza { tramo: d.tramo, id })
                    .collect(),
                cajas: cols.iter().filter_map(caja).collect(),
            }
        });
        estructuras.collect()
    }

    /// `col.enabled = false`: la pieza ya no detiene a nadie.
    pub fn apagar_pieza(&mut self, p: Pieza) {
        self.apagar(p.tramo, p.id);
    }

    /// `map.attractions.ferris`
    pub fn rueda(&self) -> Option<Ferris> {
        let v = self.listas().atracciones.campo("ferris")?;
        (*v != Valor::Nulo).then(|| ferris(v))
    }

    /// `map.attractions.carousel`
    pub fn carrusel(&self) -> Option<Carrusel> {
        let v = self.listas().atracciones.campo("carousel")?;
        (*v != Valor::Nulo).then(|| carrusel(v))
    }

    /// `map.basculeCabinWorld`
    pub fn caseta_levadizo(&self) -> Option<CasetaLevadizo> {
        let cab = self.valor_caseta();
        let n = |k| numero(&cab, k);
        (cab != Valor::Nulo).then(|| CasetaLevadizo {
            x: n("x"),
            z: n("z"),
            hl: n("hl"),
            hw: n("hw"),
        })
    }

    /// `map.southContext.bascule`
    pub fn mando_levadizo(&self) -> Option<MandoLevadizo> {
        let sur = self.tramos.iter().find_map(|t| t.sector.sur())?;
        Some(sur.contexto().mando)
    }

    /// `commandBascule(map.southContext.bascule, clock, action)`: si hizo algo.
    pub fn ordenar_levadizo(&mut self, reloj: f64, orden: Orden) -> bool {
        let sur = self.tramos.iter_mut().find_map(|t| t.sector.sur_mut());
        sur.is_some_and(|s| s.ordenar_levadizo(reloj, orden))
    }
}
