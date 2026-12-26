//! Lo que agrega el mapa unido a los colisionadores de sus sectores (`generateUnifiedMaleconMap`, en el orden de JS):
//! franjas de árboles y mallas del lado ciudad, bodegas del Norte, límite del lado ciudad, paredes de los extremos,
//! choques que tapan las vías, piezas mudadas a la plaza del Sur y el skatepark.

use crate::espacial::{Colisionador, Forma, IndiceColisiones};
use crate::huella::Valor;
use crate::malecon::corredor::{a_mundo, perfil_cz, radio_arbol};
use crate::malecon::datos::{campo, datos_malecon, lista, numeros};
use crate::malecon::sur::datos::constantes_sur;
use crate::malecon::unido::bodegas::colisiones_bodegas_norte;
use crate::malecon::unido::borde::{borde_urbano, choques};
use crate::malecon::unido::colocar::Marco;
use crate::malecon::unido::datos::constantes_unido;
use crate::malecon::unido::mapa::MapaUnido;
use crate::malecon::unido::skatepark::celdas_elevadas;
use crate::malecon::unido::tramos::{limites, urbanizacion, ventana_global};
use cocora_math::js;
use std::f64::consts::FRAC_1_SQRT_2 as S;

/// `{ type: 'box', minX, maxX, minY, maxY, minZ, maxZ }`.
fn caja(min_x: f64, max_x: f64, min_y: f64, max_y: f64, min_z: f64, max_z: f64) -> Forma {
    Forma::Caja {
        min_x,
        max_x,
        min_y,
        max_y,
        min_z,
        max_z,
    }
}

/// `colliders.adopt({ ...forma, walkableTop, tag, enabled: true, meta: null })`, colocada antes con `marco` si lo hay
/// (`placeCollider`).
fn adoptar(
    idx: &mut IndiceColisiones,
    mut forma: Forma,
    marco: Option<&Marco>,
    walkable_top: bool,
    tag: &'static str,
) {
    if let Some(m) = marco {
        m.colocar(&mut forma);
    }
    idx.adoptar(Colisionador {
        forma,
        walkable_top,
        tag,
        enabled: true,
        meta: None,
    });
}

/// Un poste cuadrado de lado `2·half` en (cx, cz) del corredor unido, del piso a `(min_y, max_y)`.
fn poste(
    idx: &mut IndiceColisiones,
    cx: f64,
    cz: f64,
    half: f64,
    y: (f64, f64),
    tag: &'static str,
) {
    let (x, z) = a_mundo(cx, cz);
    adoptar(
        idx,
        caja(x - half, x + half, y.0, y.1, z - half, z + half),
        None,
        false,
        tag,
    );
}

/// La pieza `id` de `SOUTH_PLAZA.moved`: `(from, to)`.
fn pieza_mudada(id: &str) -> Option<([f64; 2], [f64; 2])> {
    let moved = lista(campo(constantes_sur().crudo("SOUTH_PLAZA"), "moved"));
    moved
        .iter()
        .find(|p| matches!(p.campo("id"), Some(Valor::Texto(t)) if t == id))
        .map(|p| {
            let par = |k: &str| {
                let v = numeros(campo(p, k));
                [v[0], v[1]]
            };
            (par("from"), par("to"))
        })
}

/// Agrega las piezas del mapa unido al índice unido, después de los sectores.
pub(crate) fn agregar_piezas(m: &mut MapaUnido) {
    franjas_del_lado_ciudad(m);
    bodegas_del_norte(m);
    limites_del_mapa(m);
    choques_en_las_vias(m);
    piezas_mudadas(m);
    skatepark(m);
}

/// Franjas de árboles y mallas del lado ciudad del Central y del Norte (`urbanEdgeLayout`), en el marco del sector.
fn franjas_del_lado_ciudad(m: &mut MapaUnido) {
    for i in 0..m.tramos.len() {
        let Some(u) = urbanizacion(&m.tramos[i].tramo.key) else {
            continue;
        };
        let borde = borde_urbano(u);
        let marco = m.tramos[i].marco;
        for t in &borde.trees {
            let r = radio_arbol(t.kind as usize, t.scale, 2.6);
            let c = Forma::Cilindro {
                x: t.x,
                z: t.z,
                r,
                min_y: 0.08,
                max_y: 1.9 * t.scale,
            };
            adoptar(&mut m.colisiones, c, Some(&marco), false, "malecon_static");
        }
        for f in &borde.fence {
            let n = js::max(1.0, js::ceil(js::hypot(&[f.x1 - f.x0, f.z1 - f.z0]) / 0.7));
            let mut k = 0.0;
            while k <= n {
                let x = f.x0 + ((f.x1 - f.x0) * k) / n;
                let z = f.z0 + ((f.z1 - f.z0) * k) / n;
                let c = caja(x - 0.26, x + 0.26, 0.08, 2.05, z - 0.26, z + 0.26);
                adoptar(&mut m.colisiones, c, Some(&marco), false, "tall_fence");
                k += 1.0;
            }
        }
        m.bordes[i] = Some(borde);
    }
}

/// Bodegas del Norte (`southIndustrialColliders(NORTH_FLAT_PROFILE, …)`): postes y cajas, en el marco del Norte.
fn bodegas_del_norte(m: &mut MapaUnido) {
    let Some(norte) = m.tramos.iter().find(|t| t.tramo.key == "north") else {
        return;
    };
    let marco = norte.marco;
    let ind = colisiones_bodegas_norte();
    for p in &ind.posts {
        let c = caja(
            p.x - p.half,
            p.x + p.half,
            0.08,
            p.top,
            p.z - p.half,
            p.z + p.half,
        );
        adoptar(&mut m.colisiones, c, Some(&marco), false, p.tag);
    }
    for b in &ind.boxes {
        let c = caja(b.min_x, b.max_x, b.min_y, b.max_y, b.min_z, b.max_z);
        adoptar(
            &mut m.colisiones,
            c,
            Some(&marco),
            b.walkable,
            "malecon_static",
        );
    }
}

/// Límite del lado ciudad (postes invisibles cada metro) y paredes invisibles en los dos extremos del malecón.
fn limites_del_mapa(m: &mut MapaUnido) {
    let u = constantes_unido();
    let a = ventana_global(&u.tramos[0])[0] - 30.0;
    let b = ventana_global(&u.tramos[u.tramos.len() - 1])[1] + 30.0;
    let mut cx = a;
    while cx <= b {
        poste(
            &mut m.colisiones,
            cx,
            u.city_limit_cz,
            0.75,
            (-5.0, 420.0),
            "map_limit",
        );
        cx += 1.0;
    }
    let l = limites();
    for (cx, dir) in [(l.cx0, -1.0), (l.cx1, 1.0)] {
        let mut cz = -560.0;
        while cz <= l.cz_city + 1.0 {
            poste(
                &mut m.colisiones,
                cx + dir * 1.2,
                cz,
                0.75,
                (-8.0, 420.0),
                "map_limit",
            );
            cz += 1.0;
        }
    }
}

/// Choques que tapan las vías en los extremos (`roadblockLayout`): postes a lo largo de cada vehículo (el avión,
/// sobre su huella dibujada).
fn choques_en_las_vias(m: &mut MapaUnido) {
    for p in choques() {
        if let Some(huella) = p.footprint {
            for &[dz, dx0, dx1] in huella {
                let mut dx = dx0;
                while dx <= dx1 {
                    let (cx, cz) = (p.cx + dx, p.cz + dz);
                    poste(
                        &mut m.colisiones,
                        cx,
                        cz,
                        0.45,
                        (0.0, 2.2),
                        "malecon_static",
                    );
                    dx += 1.0;
                }
            }
            continue;
        }
        let ax = js::cos(p.yaw);
        let az = js::sin(p.yaw);
        let n = js::max(2.0, js::ceil(p.len / 0.8));
        let mut i = 0.0;
        while i <= n {
            let t = (i / n - 0.5) * (p.len - p.wid * 0.6);
            let y = (0.0, p.top);
            poste(
                &mut m.colisiones,
                p.cx + ax * t,
                p.cz + az * t,
                p.wid * 0.45,
                y,
                "malecon_static",
            );
            i += 1.0;
        }
    }
}

/// Los marcos del Central y del Sur, si los dos están.
fn marcos_central_y_sur(m: &MapaUnido) -> Option<(Marco, Marco)> {
    let de = |k: &str| m.tramos.iter().find(|t| t.tramo.key == k).map(|t| t.marco);
    Some((de("central")?, de("south")?))
}

/// Piezas del Central mudadas a la plaza del Sur (setos de Shakira, cerca de la cancha): sus celdas de
/// `MALECON_EXTRA_COLLIDERS.central`, trasladadas en el mundo.
fn piezas_mudadas(m: &mut MapaUnido) {
    let Some((central, sur)) = marcos_central_y_sur(m) else {
        return;
    };
    let d = datos_malecon();
    let prof = &d.sur.road_profile;
    for g in &d.central.extra {
        let Some((from, to)) = g.piece.as_deref().and_then(pieza_mudada) else {
            continue;
        };
        let (fx, fz) = {
            let (x, z) = a_mundo(from[0], from[1]);
            central.a_mundo(x, z)
        };
        let (tx, tz) = {
            let (x, z) = a_mundo(to[0], perfil_cz(prof, to[0]) + to[1]);
            sur.a_mundo(x, z)
        };
        for c in g.cells.as_chunks::<4>().0 {
            let (x0, z0) = central.a_mundo(c[0], c[1]);
            let x = x0 + tx - fx;
            let z = z0 + tz - fz;
            let forma = caja(
                x - 0.2,
                x + 0.2,
                js::min(c[2], 0.2) - 0.1,
                c[3] - 0.1,
                z - 0.2,
                z + 0.2,
            );
            adoptar(&mut m.colisiones, forma, None, g.walkable, "malecon_static");
        }
    }
}

/// Skatepark de la plaza del Sur: torres de luz, la barra sobre el funbox y los módulos elevados. Guarda su centro en
/// el corredor unido (`skCx`, `skCz`).
fn skatepark(m: &mut MapaUnido) {
    let Some(sur) = m
        .tramos
        .iter()
        .find(|t| t.tramo.key == "south")
        .map(|t| t.marco)
    else {
        return;
    };
    let Some((_, to)) = pieza_mudada("skatepark") else {
        return;
    };
    let prof = &datos_malecon().sur.road_profile;
    let (lx, lz) = a_mundo(to[0], perfil_cz(prof, to[0]) + to[1]);
    let (wx, wz) = sur.a_mundo(lx, lz);
    let (sk_cx, sk_cz) = ((wx + wz) * S, (-wx + wz) * S);
    m.skate = (sk_cx, sk_cz);
    let deck = constantes_unido().skate_deck_y;
    for (lx, lz) in [
        (-25.08, -17.2),
        (25.08, -17.2),
        (-25.08, 17.2),
        (25.08, 17.2),
    ] {
        let (x, z) = a_mundo(sk_cx + lx, sk_cz + lz);
        let c = Forma::Cilindro {
            x,
            z,
            r: 0.45,
            min_y: deck - 0.1,
            max_y: deck + 6.8,
        };
        adoptar(&mut m.colisiones, c, None, false, "malecon_static");
    }
    let mut lx = 9.75;
    while lx <= 13.25 {
        let (x, z) = a_mundo(sk_cx + lx, sk_cz - 2.75);
        let c = caja(
            x - 0.12,
            x + 0.12,
            deck + 0.9,
            deck + 1.46,
            z - 0.12,
            z + 0.12,
        );
        adoptar(&mut m.colisiones, c, None, true, "malecon_static");
        lx += 0.35;
    }
    for c in celdas_elevadas() {
        let (x, z) = a_mundo(sk_cx + c.lx, sk_cz + c.lz);
        let forma = caja(
            x - 0.26,
            x + 0.26,
            deck - 0.1,
            deck + c.top,
            z - 0.26,
            z + 0.26,
        );
        adoptar(&mut m.colisiones, forma, None, true, "malecon_static");
    }
}
