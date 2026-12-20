//! Pasos 2 a 4 de `generateUnifiedMaleconMap`: árboles destructibles con ids nuevos, estructuras destructibles,
//! atracciones del Norte, y los hitos, el botín y los vehículos de cada sector dentro de su ventana, llevados al mundo.

use crate::huella::Valor;
use crate::malecon::datos::{campo, lista, numeros};
use crate::malecon::unido::bodegas::botin_bodegas_norte;
use crate::malecon::unido::mapa::{MapaUnido, TramoColocado};
use crate::malecon::unido::tramos::edificio_del_norte;
use cocora_math::js;
use std::f64::consts::{FRAC_1_SQRT_2 as S, PI};

/// Un árbol de `maleconTrees`: el árbol `k` del sector del tramo `tramo`, con su id nuevo.
pub(crate) struct ArbolUnido {
    pub(crate) tramo: usize,
    pub(crate) k: usize,
    pub(crate) id: usize,
    pub(crate) x: f64,
    pub(crate) z: f64,
    /// Fuera de la ventana de su tramo: no existe.
    pub(crate) destroyed: bool,
}

/// Una estructura de `maleconDestructibles`: la `k` del sector del tramo `tramo`, con su pivote en el mundo y su
/// tamaño (con x y z cambiados si el tramo va reflejado).
pub(crate) struct DestructibleUnido {
    pub(crate) tramo: usize,
    pub(crate) k: usize,
    pub(crate) pivot: [f64; 3],
    pub(crate) size: [f64; 3],
}

/// Lo que el mapa unido toma de sus sectores.
pub(crate) struct Listas {
    pub(crate) arboles: Vec<ArbolUnido>,
    pub(crate) destructibles: Vec<DestructibleUnido>,
    pub(crate) atracciones: Valor,
    pub(crate) landmarks: Vec<Valor>,
    pub(crate) botin: Vec<Valor>,
    pub(crate) vehiculos: Vec<Valor>,
    pub(crate) player_spawn: Valor,
}

/// `p.x` (o `p[i]`) como número.
fn num(v: &Valor, k: &str) -> f64 {
    campo(v, k)
        .num()
        .unwrap_or_else(|| panic!("{k} no es un número"))
}

/// `pick(seg, list, sh)`: los puntos de `list` dentro de la ventana del tramo, corridos con la urbanización, llevados
/// al mundo con dos decimales y con el rumbo reflejado si el tramo va reflejado.
fn elegir(t: &TramoColocado, list: &Valor) -> Vec<Valor> {
    lista(list)
        .iter()
        .filter(|p| t.en_ventana((num(p, "x") + num(p, "z")) * S, 0.0))
        .map(|p| {
            let (mx, mz) = t.mover_urbano(num(p, "x"), num(p, "z"));
            let (x, z) = t.marco.a_mundo(mx, mz);
            let mut v = p.clone();
            v.poner("x", Valor::Num(js::to_fixed(x, 2)));
            v.poner("z", Valor::Num(js::to_fixed(z, 2)));
            if let Some(&Valor::Num(h)) = p.campo("heading") {
                v.poner("heading", Valor::Num(t.marco.rumbo(h)));
            }
            v
        })
        .collect()
}

/// `{ ...p, [clave]: placeV3(seg, p[clave]) }`, o `null` si no hay `p`.
fn atraccion(t: &TramoColocado, p: Option<&Valor>, clave: &str) -> Valor {
    match p {
        Some(v) if *v != Valor::Nulo => {
            let q = numeros(campo(v, clave));
            let (x, z) = t.marco.a_mundo(q[0], q[2]);
            let mut v = v.clone();
            v.poner(clave, Valor::numeros(&[x, q[1], z]));
            v
        }
        _ => Valor::Nulo,
    }
}

/// Los pasos 2 a 4. Apaga los colisionadores de lo que no queda (árboles fuera de la ventana, destructibles fuera de
/// ella o reemplazados por las bodegas del Norte) y pone `treeId` con el id nuevo de cada árbol.
pub(crate) fn armar_listas(m: &mut MapaUnido) -> Listas {
    // 2. Árboles destructibles
    let mut arboles: Vec<ArbolUnido> = Vec::new();
    for i in 0..m.tramos.len() {
        for k in 0..m.tramos[i].sector.n_arboles() {
            let (v, col) = m.tramos[i].sector.arbol(k);
            let (x, z) = (num(&v, "x"), num(&v, "z"));
            let id = arboles.len();
            let t = &m.tramos[i];
            let (wx, wz) = t.marco.a_mundo(x, z);
            let destroyed = !t.en_ventana((x + z) * S, 0.0);
            if destroyed {
                m.apagar(i, col);
            }
            m.poner_meta(i, col, "treeId", Valor::Num(id as f64));
            arboles.push(ArbolUnido {
                tramo: i,
                k,
                id,
                x: wx,
                z: wz,
                destroyed,
            });
        }
    }

    // 3. Estructuras destructibles (sus ids ya llevan el sector)
    let mut destructibles: Vec<DestructibleUnido> = Vec::new();
    for i in 0..m.tramos.len() {
        for (k, (v, cols)) in m.tramos[i].sector.destructibles().into_iter().enumerate() {
            let t = &m.tramos[i];
            let p = numeros(campo(&v, "pivot"));
            let nombre = match campo(&v, "name") {
                Valor::Texto(n) => n.clone(),
                _ => String::new(),
            };
            if !t.en_ventana((p[0] + p[2]) * S, 2.0) || edificio_del_norte(&t.tramo.key, &nombre) {
                for c in cols {
                    m.apagar(i, c);
                }
                continue;
            }
            let s = numeros(campo(&v, "size"));
            let size = if t.tramo.mirror {
                [s[2], s[1], s[0]]
            } else {
                [s[0], s[1], s[2]]
            };
            let (mx, mz) = t.mover_urbano(p[0], p[2]);
            let (qx, qz) = t.marco.a_mundo(mx, mz);
            destructibles.push(DestructibleUnido {
                tramo: i,
                k,
                pivot: [qx, p[1], qz],
                size,
            });
        }
    }

    // Atracciones del Norte
    let de = |k: &str| m.tramos.iter().find(|t| t.tramo.key == k);
    let atracciones = match de("north") {
        Some(t) => {
            let a = t.sector.seccion("attractions");
            Valor::objeto([
                ("ferris", atraccion(t, a.campo("ferris"), "pivotWorld")),
                ("carousel", atraccion(t, a.campo("carousel"), "centerWorld")),
            ])
        }
        None => Valor::objeto([("ferris", Valor::Nulo), ("carousel", Valor::Nulo)]),
    };

    // 4. Hitos, botín y vehículos dentro de su ventana
    let mut landmarks = Vec::new();
    let mut botin = Vec::new();
    let mut vehiculos = Vec::new();
    const PISTAS: [&str; 6] = ["rifle", "smg", "shotgun", "medkit", "ammo", "armor"];
    for t in &m.tramos {
        landmarks.extend(elegir(t, &t.sector.seccion("landmarks")));
        if t.tramo.key == "north" {
            for (i, [x, z]) in botin_bodegas_norte().into_iter().enumerate() {
                let (x, z) = t.marco.a_mundo(x, z);
                botin.push(Valor::objeto([
                    ("x", Valor::Num(js::to_fixed(x, 2))),
                    ("y", Valor::Num(0.32)),
                    ("z", Valor::Num(js::to_fixed(z, 2))),
                    ("hint", Valor::Texto(PISTAS[i % 6].into())),
                    ("isHighTier", Valor::Bool(i % 3 == 0)),
                ]));
            }
        }
        botin.extend(elegir(t, &t.sector.seccion("lootSpawns")));
        let mut vs = elegir(t, &t.sector.seccion("vehicleSpawns"));
        // Reflejado, cada carro de la avenida queda en su carril pero mirando al revés: se da la vuelta
        if t.tramo.mirror {
            for v in &mut vs {
                let Some(&Valor::Num(h)) = v.campo("heading") else {
                    continue;
                };
                let along = (js::sin(h) + js::cos(h)) * S;
                if js::abs(along) > 0.9 {
                    v.poner("heading", Valor::Num(js::to_fixed(h + PI, 4)));
                }
            }
        }
        vehiculos.extend(vs);
    }

    let player_spawn = match de("central") {
        Some(t) => {
            let mut cs = t.sector.seccion("playerSpawn");
            let (x, z) = t.marco.a_mundo(num(&cs, "x"), num(&cs, "z"));
            cs.poner("x", Valor::Num(x));
            cs.poner("z", Valor::Num(z));
            cs
        }
        None => Valor::Nulo,
    };

    Listas {
        arboles,
        destructibles,
        atracciones,
        landmarks,
        botin,
        vehiculos,
        player_spawn,
    }
}
