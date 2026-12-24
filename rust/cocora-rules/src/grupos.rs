//! Ranuras del personaje (`shared/weaponGroups.js`) y lo que lleva encima (`shared/weapons.js`): cuerpo a cuerpo, una
//! arma de una mano, dos principales y los lanzables. Los ids son los de los datos horneados.

use crate::arma::{arma, Arma};
use crate::buscar;
use crate::datos::{ARMAS_DOS_MANOS, ARMAS_UNA_MANO, RANURAS_ARMAS, VARIANTES};

/// `PRIMARY_SLOT_COUNT`: las armas principales que se llevan a la vez (teclas 3 y 4).
pub const PRIMARY_SLOT_COUNT: usize = 2;

/// Lo que devuelve `weaponGroupOf`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Grupo {
    CuerpoACuerpo,
    UnaMano,
    DosManos,
    Lanzable,
}

impl Grupo {
    pub fn id(self) -> &'static str {
        match self {
            Grupo::CuerpoACuerpo => "melee",
            Grupo::UnaMano => "oneHand",
            Grupo::DosManos => "twoHand",
            Grupo::Lanzable => "throwable",
        }
    }
}

/// `weaponGroupOf(type)`
pub fn grupo_de(tipo: &str) -> Option<Grupo> {
    match tipo {
        "fists" | "melee" => Some(Grupo::CuerpoACuerpo),
        t if ARMAS_UNA_MANO.contains(&t) => Some(Grupo::UnaMano),
        t if ARMAS_DOS_MANOS.contains(&t) => Some(Grupo::DosManos),
        "throwable" => Some(Grupo::Lanzable),
        _ => None,
    }
}

/// Un arma del inventario: `reserve` es la munición propia de las que tienen `own_reserve`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Ranura {
    pub unlocked: bool,
    pub mag: f64,
    pub reserve: f64,
}

/// `WeaponInventory`: una ranura por arma, con los puños primero (`WEAPON_IDS`).
#[derive(Clone, Debug, PartialEq)]
pub struct Inventario([(&'static str, Ranura); RANURAS_ARMAS.len() + 1]);

impl Default for Inventario {
    /// `createWeaponInventory()`: solo los puños.
    fn default() -> Inventario {
        let mut v = [("fists", Ranura::default()); RANURAS_ARMAS.len() + 1];
        v[0].1.unlocked = true;
        for (ranura, id) in v[1..].iter_mut().zip(RANURAS_ARMAS) {
            ranura.0 = id;
        }
        Inventario(v)
    }
}

impl Inventario {
    pub fn iter(&self) -> impl Iterator<Item = &(&'static str, Ranura)> {
        self.0.iter()
    }
    pub fn get(&self, id: &str) -> Option<&Ranura> {
        buscar(&self.0, id)
    }
    pub fn get_mut(&mut self, id: &str) -> Option<&mut Ranura> {
        self.0.iter_mut().find(|(k, _)| *k == id).map(|(_, r)| r)
    }
    /// `weapons[id]?.unlocked`
    pub fn tiene(&self, id: &str) -> bool {
        self.get(id).is_some_and(|r| r.unlocked)
    }
}

/// Un diccionario pequeño que recuerda el orden en que entraron sus claves, como los objetos de JS.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Mapa<V>(Vec<(&'static str, V)>);

impl<V: Copy> Mapa<V> {
    pub fn iter(&self) -> impl Iterator<Item = &(&'static str, V)> {
        self.0.iter()
    }
    pub fn get(&self, clave: &str) -> Option<V> {
        buscar(&self.0, clave).copied()
    }
    /// `{ ...mapa, [clave]: valor }`: una clave que ya estaba conserva su puesto.
    pub fn poner(&mut self, clave: &'static str, valor: V) {
        match self.0.iter_mut().find(|(k, _)| *k == clave) {
            Some(par) => par.1 = valor,
            None => self.0.push((clave, valor)),
        }
    }
}

/// `DEFAULT_WEAPON_SKINS[slot]`: la primera variante de cada arma.
pub fn variante_de_fabrica(ranura: &str) -> Option<&'static str> {
    buscar(&VARIANTES, ranura).map(|v| v[0])
}

/// `WeaponCarrier`: lo que las reglas del inventario leen y cambian de un jugador.
#[derive(Clone, Debug, PartialEq)]
pub struct Portador {
    pub equipped: &'static str,
    /// `weapons`
    pub armas: Inventario,
    pub primaries: [Option<&'static str>; PRIMARY_SLOT_COUNT],
    pub full_arsenal: bool,
    pub reserve_ammo: f64,
    pub medkits: f64,
    pub bandages: f64,
    pub shield: f64,
    pub throwables: Mapa<f64>,
    pub weapon_skins: Mapa<&'static str>,
}

impl Default for Portador {
    /// Quien acaba de entrar: con el machete y las variantes de fábrica.
    fn default() -> Portador {
        Portador {
            equipped: "fists",
            armas: Inventario::default(),
            primaries: [None; PRIMARY_SLOT_COUNT],
            full_arsenal: false,
            reserve_ammo: 0.0,
            medkits: 0.0,
            bandages: 0.0,
            shield: 0.0,
            throwables: Mapa::default(),
            weapon_skins: Mapa(VARIANTES.iter().map(|&(k, v)| (k, v[0])).collect()),
        }
    }
}

/// `syncPrimaries(p)`: cada principal sigue en su tecla mientras se lleve; la nueva entra en el primer hueco.
pub fn sincronizar_primarias(p: &mut Portador) -> [Option<&'static str>; PRIMARY_SLOT_COUNT] {
    let lleva = |id: &str| ARMAS_DOS_MANOS.contains(&id) && p.armas.tiene(id);
    let mut out = [None; PRIMARY_SLOT_COUNT];
    for (i, previa) in p.primaries.into_iter().enumerate() {
        if previa.is_some_and(lleva) && !out.contains(&previa) {
            out[i] = previa;
        }
    }
    for id in ARMAS_DOS_MANOS {
        if !lleva(id) || out.contains(&Some(id)) {
            continue;
        }
        let Some(libre) = out.iter_mut().find(|x| x.is_none()) else {
            break;
        };
        *libre = Some(id);
    }
    p.primaries = out;
    out
}

/// `primaryInSlot(p, index)`: la principal de la tecla 3 (0) o 4 (1).
pub fn primaria_en(p: &mut Portador, i: usize) -> Option<&'static str> {
    if !p.full_arsenal {
        return sincronizar_primarias(p).get(i).copied().flatten();
    }
    let tiene: Vec<&'static str> = ARMAS_DOS_MANOS
        .into_iter()
        .filter(|id| p.armas.tiene(id))
        .collect();
    let en_mano = tiene.iter().position(|id| *id == p.equipped).unwrap_or(0);
    match (i, tiene.len()) {
        (_, 0) => None,
        (0, _) => Some(tiene[en_mano]),
        (_, 1) => None,
        (_, n) => Some(tiene[(en_mano + n - 1) % n]),
    }
}

/// `weaponHeldInGroup(p, type)`: el arma que habría que soltar para llevar `tipo`.
pub fn arma_del_grupo(p: &mut Portador, tipo: &str) -> Option<&'static str> {
    if p.full_arsenal {
        return None;
    }
    match grupo_de(tipo) {
        Some(Grupo::DosManos) => {
            let [Some(a), Some(b)] = sincronizar_primarias(p) else {
                return None;
            };
            if a == tipo || b == tipo {
                return None;
            }
            Some(if b == p.equipped { b } else { a })
        }
        Some(Grupo::UnaMano) => ARMAS_UNA_MANO
            .into_iter()
            .find(|id| *id != tipo && p.armas.tiene(id)),
        _ => None,
    }
}

/// `WEAPONS[id]` con munición propia (`ownReserve`).
pub(crate) fn con_reserva_propia(id: &str) -> bool {
    arma(id).is_some_and(|a: &Arma| a.own_reserve)
}
