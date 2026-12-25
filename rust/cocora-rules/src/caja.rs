//! La caja militar (`shared/crate.js`): lo que suelta un jugador al morir y cómo se toma de ella. Los textos y colores
//! del panel son del cliente.

use crate::arma::{arma, explosivo};
use crate::datos::RANURAS_ARMAS;
use crate::grupos::{arma_del_grupo, con_reserva_propia, Portador};
use crate::proteccion::SHIELD_MAX;
use cocora_math::js;

/// `CRATE_CARRY_LIMITS`: los topes de lo que se puede cargar.
pub mod topes {
    pub const MEDKIT: f64 = 3.0;
    pub const BANDAGE: f64 = 5.0;
}

const LANZABLE: &str = "throwable";

/// Una entrada de la caja (`kind`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Entrada {
    /// `'weapon'`. `variante: None` es el campo ausente, y `Some(None)`, el `null` que deja un cambio de arma.
    Arma {
        id: &'static str,
        variante: Option<Option<&'static str>>,
        mag: f64,
        reserva: f64,
    },
    /// `'ammo'`
    Municion(f64),
    /// `'medkit'`
    Botiquin(f64),
    /// `'bandage'`
    Venda(f64),
    /// `'throwable'`
    Lanzable {
        variante: &'static str,
        cuantos: f64,
    },
    /// `'shield'`
    Escudo(f64),
}

/// `Math.max(0, x | 0)`
fn entero(x: f64) -> f64 {
    js::max(0.0, f64::from(js::to_int32(x)))
}

/// `buildDeathCrateContents(p)`
pub fn contenido_de_caja(p: &Portador) -> Vec<Entrada> {
    let mut out = Vec::new();
    for id in RANURAS_ARMAS.into_iter().filter(|id| *id != LANZABLE) {
        let Some(w) = p.armas.get(id).filter(|w| w.unlocked) else {
            continue;
        };
        out.push(Entrada::Arma {
            id,
            variante: p.weapon_skins.get(id).map(Some),
            mag: entero(w.mag),
            reserva: entero(w.reserve),
        });
    }
    let recursos = [
        (p.reserve_ammo, Entrada::Municion as fn(f64) -> Entrada),
        (p.medkits, Entrada::Botiquin),
        (p.bandages, Entrada::Venda),
        (p.shield, Entrada::Escudo),
    ];
    for (n, hacer) in recursos {
        if entero(n) > 0.0 {
            out.push(hacer(entero(n)));
        }
    }
    for &(variante, n) in p.throwables.iter() {
        if entero(n) > 0.0 && explosivo(variante).is_some() {
            out.push(Entrada::Lanzable {
                variante,
                cuantos: entero(n),
            });
        }
    }
    out
}

/// `AIRDROP_RARE`, `AIRDROP_MAIN` y `AIRDROP_THROWABLES`: lo que puede traer un paquete aéreo.
const RARAS_DEL_PAQUETE: [&str; 7] = [
    "sniper",
    "heavy_sniper",
    "lmg_m60",
    "rocket_launcher",
    "hmg_m2",
    "javelin",
    "javelin",
];
const PRINCIPALES_DEL_PAQUETE: [&str; 7] = [
    "assault_rifle",
    "rifle",
    "smg",
    "shotgun",
    "burst_rifle",
    "battle_rifle",
    "drum_shotgun",
];
const LANZABLES_DEL_PAQUETE: [&str; 3] =
    ["v2:granada-fragmentacion", "v2:granada-humo", "v2:molotov"];

/// `buildAirdropContents(rng)`
pub fn contenido_del_paquete(mut azar: impl FnMut() -> f64) -> Vec<Entrada> {
    let mut una = |lista: &[&'static str]| {
        let n = lista.len() as f64;
        lista[js::floor(azar() * n) as usize % lista.len()]
    };
    let llena = |id: &'static str| {
        let spec = arma(id).expect("un arma de WEAPONS");
        let propia = spec.start_ammo.filter(|&n| n != 0.0).unwrap_or(2.0);
        Entrada::Arma {
            id: spec.id,
            variante: None,
            mag: spec.mag_size,
            reserva: if spec.own_reserve { propia } else { 0.0 },
        }
    };
    vec![
        llena(una(&RARAS_DEL_PAQUETE)),
        llena(una(&PRINCIPALES_DEL_PAQUETE)),
        Entrada::Municion(120.0),
        Entrada::Venda(5.0),
        Entrada::Botiquin(2.0),
        Entrada::Lanzable {
            variante: una(&LANZABLES_DEL_PAQUETE),
            cuantos: 2.0,
        },
    ]
}

/// Lo que devuelve `applyCrateEntry`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tomado {
    pub tomo: bool,
    /// Lo que queda en la caja.
    pub resto: Option<Entrada>,
}

const fn tomado(resto: Option<Entrada>) -> Tomado {
    Tomado { tomo: true, resto }
}

const fn se_queda(e: Entrada) -> Tomado {
    Tomado {
        tomo: false,
        resto: Some(e),
    }
}

/// `applyCrateEntry(p, entry, swap)`: `cambiar` si el jugador eligió esa entrada en el panel.
pub fn aplicar_de_caja(p: &mut Portador, e: Entrada, cambiar: bool) -> Tomado {
    match e {
        Entrada::Arma { .. } => aplicar_arma(p, e, cambiar),
        Entrada::Municion(n) => {
            p.reserve_ammo += n;
            tomado(None)
        }
        Entrada::Botiquin(n) => cargar(&mut p.medkits, topes::MEDKIT, n, e, Entrada::Botiquin),
        Entrada::Venda(n) => cargar(&mut p.bandages, topes::BANDAGE, n, e, Entrada::Venda),
        Entrada::Escudo(hp) => {
            // Se queda con el más entero: si el suyo aguanta más, deja este en la caja
            let hp = js::min(SHIELD_MAX, hp);
            if p.shield >= hp {
                return se_queda(e);
            }
            let mio = (p.shield > 0.0).then_some(Entrada::Escudo(p.shield));
            p.shield = hp;
            tomado(mio)
        }
        Entrada::Lanzable { variante, cuantos } => {
            let Some(cfg) = explosivo(variante) else {
                return Tomado {
                    tomo: false,
                    resto: None,
                };
            };
            let mut lleva = p.throwables.get(variante).unwrap_or(0.0);
            let tope = cfg.max_carry.unwrap_or(3.0);
            let r = cargar(&mut lleva, tope, cuantos, e, |cuantos| Entrada::Lanzable {
                variante,
                cuantos,
            });
            if r.tomo {
                p.throwables.poner(variante, lleva);
                if let Some(w) = p.armas.get_mut(LANZABLE) {
                    w.unlocked = true;
                }
                let elegido = p.weapon_skins.get(LANZABLE);
                let quedan = elegido.and_then(|v| p.throwables.get(v)).unwrap_or(0.0);
                if quedan <= 0.0 {
                    p.weapon_skins.poner(LANZABLE, variante);
                }
            }
            r
        }
    }
}

/// Suma a `lleva` lo que quepa hasta `tope`; el resto vuelve a la caja.
fn cargar(
    lleva: &mut f64,
    tope: f64,
    hay: f64,
    e: Entrada,
    hacer: impl Fn(f64) -> Entrada,
) -> Tomado {
    let n = js::min(tope - *lleva, hay);
    if n <= 0.0 {
        return se_queda(e);
    }
    *lleva += n;
    tomado((hay - n > 0.0).then(|| hacer(hay - n)))
}

/// El caso `'weapon'` de `applyCrateEntry`.
fn aplicar_arma(p: &mut Portador, e: Entrada, cambiar: bool) -> Tomado {
    let Entrada::Arma {
        id,
        variante,
        mag,
        reserva,
    } = e
    else {
        return se_queda(e);
    };
    let variante = variante.flatten();
    let (Some(spec), Some(&ranura)) = (arma(id), p.armas.get(id)) else {
        return se_queda(e);
    };
    let cargador = js::min(spec.mag_size, mag);

    if !ranura.unlocked {
        // Un arma por grupo: si ya lleva otra, solo se cambia si la eligió en el panel, y la suya queda en la caja
        let mut resto = None;
        if let Some(otra) = arma_del_grupo(p, id) {
            if !cambiar {
                return se_queda(e);
            }
            resto = Some(soltar_en_caja(p, otra));
        }
        if let Some(w) = p.armas.get_mut(id) {
            w.unlocked = true;
            w.mag = cargador;
            if spec.own_reserve {
                w.reserve += reserva;
            }
        }
        if let Some(v) = variante {
            p.weapon_skins.poner(id, v);
        }
        if p.equipped == "fists" {
            p.equipped = id;
        }
        return tomado(resto);
    }

    let mia = p.weapon_skins.get(id);
    if let Some(v) = variante.filter(|v| cambiar && Some(*v) != mia) {
        // Cambio de arma: la suya (con su cargador) queda en la caja y se lleva la de la caja
        let resto = Entrada::Arma {
            id,
            variante: Some(mia),
            mag: ranura.mag,
            reserva: if spec.own_reserve {
                ranura.reserve
            } else {
                0.0
            },
        };
        if let Some(w) = p.armas.get_mut(id) {
            w.mag = cargador;
            if spec.own_reserve {
                w.reserve = reserva;
            }
        }
        p.weapon_skins.poner(id, v);
        p.equipped = id;
        return tomado(Some(resto));
    }
    // Ya la tiene: se queda con la munición
    if !spec.own_reserve {
        p.reserve_ammo += mag;
    } else if let Some(w) = p.armas.get_mut(id) {
        w.reserve = w.reserve + mag + reserva;
    }
    tomado(None)
}

/// Quita el arma `id` y devuelve la entrada que deja en la caja.
fn soltar_en_caja(p: &mut Portador, id: &'static str) -> Entrada {
    let propia = con_reserva_propia(id);
    let variante = p.weapon_skins.get(id).map(Some);
    let (mut mag, mut reserva) = (0.0, 0.0);
    if let Some(w) = p.armas.get_mut(id) {
        mag = entero(w.mag);
        w.unlocked = false;
        w.mag = 0.0;
        if propia {
            reserva = entero(w.reserve);
            w.reserve = 0.0;
        }
    }
    if p.equipped == id {
        p.equipped = "fists";
    }
    Entrada::Arma {
        id,
        variante,
        mag,
        reserva,
    }
}

/// `index` de `takeFromCrate`: una entrada o `'all'`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Toma {
    Una(usize),
    Todo,
}

/// `takeFromCrate(p, contents, index)`: el contenido que queda y si tomó algo.
pub fn tomar_de_caja(
    p: &mut Portador,
    contenido: Vec<Entrada>,
    cual: Toma,
) -> (Vec<Entrada>, bool) {
    let mut queda = Vec::with_capacity(contenido.len());
    let mut tomo = false;
    for (i, e) in contenido.into_iter().enumerate() {
        if cual != Toma::Todo && cual != Toma::Una(i) {
            queda.push(e);
            continue;
        }
        let r = aplicar_de_caja(p, e, cual != Toma::Todo);
        tomo |= r.tomo;
        queda.extend(r.resto);
    }
    (queda, tomo)
}
