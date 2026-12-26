//! Colisionadores fijos de la Zona Sur como los pone `generateMaleconMap(seed, 'malecon_sur')` de
//! `shared/map/maleconMap.js`: el filtro de las cajas fijas del GLB y `addSouthPromenadeColliders`, en el mismo orden
//! (fase 1d-2b-2).

use super::canos::cano_adentro;
use super::ciudad::{colisiones_ciudad, colisiones_plaza};
use super::datos::constantes_sur;
use super::industria::colisiones_industria;
use super::paseo::{
    bordillo, cerca_oeste, farolas_oeste, muebles_paseo, patas_aleta, patas_portico, plaza_aleta,
};
use super::trazado::{baranda_rio, cano_en, distancia_aleta, franjas, tramo_corte, MarcoCalle72};
use super::zonas::{bloqueo_industrial, caseta_levadizo};
use crate::espacial::IndiceColisiones;
use crate::malecon::corredor::{a_corredor, a_mundo, perfil_cz, radio_arbol};
use cocora_math::js;

/// Paso entre postes de barandas y cercas.
const STEP: f64 = 0.7;
/// Media anchura de un poste.
const HALF: f64 = 0.26;

/// ¿Se salta en la Zona Sur la caja fija `b` del GLB? La cerca y las farolas (se ponen las que se dibujan), lo que cae
/// en la rotonda de la Aleta, sobre un caño, en la zona industrial o en el patio viejo de bodegas.
pub(crate) fn caja_glb_omitida(perfil: &[[f64; 2]], b: &[f64; 6]) -> bool {
    let s = constantes_sur();
    let (cx, cz) = a_corredor((b[0] + b[1]) * 0.5, (b[4] + b[5]) * 0.5);
    let cerca = js::abs(b[2] - 0.24) < 0.02 && js::abs(b[3] - 2.05) < 0.02;
    let farola = b[1] - b[0] < 0.8 && b[5] - b[4] < 0.8 && b[3] > 4.0;
    if cerca || farola {
        return true;
    }
    if distancia_aleta(perfil, cx, cz) <= s.aleta.walk_outer_r + 3.0 {
        return true;
    }
    let off = cz - perfil_cz(perfil, cx);
    if cano_en(cx, 2.0).is_some() && off < 14.0 {
        return true;
    }
    if cano_adentro(cx, off, 2.0).is_some() || bloqueo_industrial(perfil, cx, off, 1.0, true) {
        return true;
    }
    cx > -262.0 && cx < -60.0 && off > 12.0
}

/// Un poste `post(x, z, top, tag)` de `addSouthPromenadeColliders`.
fn poste(col: &mut IndiceColisiones, x: f64, z: f64, top: f64, tag: &'static str) -> usize {
    col.agregar_caja(
        x - HALF,
        x + HALF,
        0.24,
        top,
        z - HALF,
        z + HALF,
        false,
        tag,
        None,
        false,
    )
}

/// Una caja sin `meta` en la rejilla general.
#[allow(clippy::too_many_arguments)]
fn caja(
    col: &mut IndiceColisiones,
    x0: f64,
    x1: f64,
    y0: f64,
    y1: f64,
    z0: f64,
    z1: f64,
    walkable: bool,
    tag: &'static str,
) -> usize {
    col.agregar_caja(x0, x1, y0, y1, z0, z1, walkable, tag, None, false)
}

/// `addSouthPromenadeColliders(colliders, profile, c72, basculeColliders)`: devuelve las `basculeColliders`, las que
/// solo chocan con el tablero del levadizo abajo.
pub(crate) fn colisiones_paseo(
    col: &mut IndiceColisiones,
    perfil: &[[f64; 2]],
    c72: &MarcoCalle72,
) -> Vec<usize> {
    let s = constantes_sur();
    let f = s.muebles;
    let mut levadizo = Vec::new();
    // Baranda del río, salvo en las bocas de los caños y en la tierra nueva
    let mut cx = -280.0;
    while cx <= 580.0 {
        if baranda_rio(cx, 0.0) {
            let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + franjas(cx).rail_center);
            poste(col, x, z, f.rail_top, "railing");
        }
        cx += STEP;
    }
    // Tableros de los puentes (sobre el batiente, solo con el tablero abajo)
    for canal in &s.canos {
        let mut cx = canal.cx - canal.deck_half + 0.5;
        while cx <= canal.cx + canal.deck_half - 0.5 {
            let mut off = s.puente.parapet_outer;
            while off <= s.bandas.west_walk_outer {
                let r_cz = perfil_cz(perfil, cx);
                let top = if (-7.0..=7.1).contains(&off) {
                    0.25
                } else if off > 7.1 {
                    0.31
                } else {
                    0.32
                };
                let (x, z) = a_mundo(cx, r_cz + off);
                let id = caja(
                    col,
                    x - 0.72,
                    x + 0.72,
                    top - 0.35,
                    top,
                    z - 0.72,
                    z + 0.72,
                    true,
                    "bridge_deck",
                );
                if canal.bascule && js::abs(cx - canal.cx) <= canal.deck_half - canal.frame {
                    levadizo.push(id);
                }
                off += 1.0;
            }
            cx += 1.0;
        }
    }
    for (i, canal) in s.canos.iter().enumerate() {
        // Pretiles del marco rojo a ambos lados del puente
        let mut cx = canal.cx - canal.deck_half;
        while cx <= canal.cx + canal.deck_half {
            for off in [
                s.bandas.west_walk_outer + 0.15,
                (s.puente.walk_edge + s.puente.parapet_outer) / 2.0,
            ] {
                let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + off);
                let id = poste(col, x, z, 1.35, "malecon_static");
                if canal.bascule && js::abs(cx - canal.cx) <= canal.deck_half - canal.frame {
                    levadizo.push(id);
                }
            }
            cx += STEP;
        }
        // Baranda de cierre de los andenes en cada orilla de la boca del caño
        for edge_cx in tramo_corte(i) {
            let cx = edge_cx + if edge_cx < canal.cx { -0.15 } else { 0.15 };
            let rail = franjas(cx).rail_center;
            let mut off = s.puente.parapet_outer;
            while off >= rail {
                let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + off);
                poste(col, x, z, f.rail_top, "railing");
                off -= STEP;
            }
        }
    }
    // Cerca del lado ciudad (se trepa) y farolas del andén oeste
    for seg in cerca_oeste(perfil) {
        let len = js::hypot(&[seg.x1 - seg.x0, seg.z1 - seg.z0]);
        let n = js::max(1.0, js::ceil(len / STEP));
        let mut i = 0.0;
        while i <= n {
            let x = seg.x0 + ((seg.x1 - seg.x0) * i) / n;
            let z = seg.z0 + ((seg.z1 - seg.z0) * i) / n;
            poste(col, x, z, 2.05, "tall_fence");
            i += 1.0;
        }
    }
    for l in farolas_oeste(perfil) {
        col.agregar_cilindro(
            l.x,
            l.z,
            f.lamp_radius,
            0.24,
            f.lamp_top,
            "malecon_static",
            None,
        );
    }
    // Caseta del levadizo: postes por su eje
    if let Some(cab) = caseta_levadizo(perfil) {
        let cz = perfil_cz(perfil, cab.cx) + cab.off;
        let n = js::ceil((2.0 * (cab.hl - 1.2)) / 0.8);
        let mut i = 0.0;
        while i <= n {
            let cx = cab.cx - cab.hl + 1.2 + ((2.0 * (cab.hl - 1.2)) * i) / n;
            let (x, z) = a_mundo(cx, cz);
            caja(
                col,
                x - 1.25,
                x + 1.25,
                0.08,
                cab.h,
                z - 1.25,
                z + 1.25,
                true,
                "malecon_static",
            );
            i += 1.0;
        }
    }
    // Estribos del levadizo, bajo los extremos del tablero: rectos, girados como el puente (la tangente de la avenida en
    // el centro del caño), no siguiendo la curva
    if let Some(bc) = s.canos.iter().find(|k| k.bascule) {
        let en = |cx: f64| a_mundo(cx, perfil_cz(perfil, cx));
        let (wx, wz) = en(bc.cx);
        let (x0, z0) = en(bc.cx - 1.0);
        let (x1, z1) = en(bc.cx + 1.0);
        let len = js::hypot(&[x1 - x0, z1 - z0]);
        let tx = (x1 - x0) / len;
        let tz = (z1 - z0) / len;
        let leaf_half = bc.deck_half - bc.frame;
        for end in [-1.0, 1.0] {
            for d in [leaf_half - 1.0, leaf_half - 0.45, leaf_half - 0.15] {
                let mut w = -10.0;
                while w <= 10.0 {
                    let x = wx + tx * end * d - tz * w;
                    let z = wz + tz * end * d + tx * w;
                    caja(
                        col,
                        x - 0.4,
                        x + 0.4,
                        -5.9,
                        -0.82,
                        z - 0.4,
                        z + 0.4,
                        false,
                        "malecon_static",
                    );
                    w += 0.625;
                }
            }
        }
    }
    // Patas del pórtico del levadizo y del arco de la Aleta
    for p in patas_portico(perfil) {
        let (x, z, h) = (p.x, p.z, p.half);
        caja(
            col,
            x - h,
            x + h,
            -2.5,
            p.top,
            z - h,
            z + h,
            false,
            "malecon_static",
        );
    }
    let plaza_top = s.aleta.plaza_top;
    for p in patas_aleta(perfil) {
        let (x, z, h) = (p.x, p.z, p.half);
        let y0 = plaza_top - 0.1;
        caja(
            col,
            x - h,
            x + h,
            y0,
            p.top,
            z - h,
            z + h,
            false,
            "malecon_static",
        );
    }
    let plaza = plaza_aleta(perfil);
    for t in &plaza.trees {
        col.agregar_cilindro(
            t.x,
            t.z,
            f.tree_radius,
            plaza_top,
            4.5 * t.scale,
            "malecon_static",
            None,
        );
    }
    for b in &plaza.benches {
        let (x, z, h) = (b.x, b.z, f.bench_half);
        caja(
            col,
            x - h,
            x + h,
            plaza_top,
            plaza_top + 0.46,
            z - h,
            z + h,
            true,
            "malecon_bench",
        );
    }
    // Muebles del paseo: árboles de los lotes, bancas, árboles y farolas
    let m = muebles_paseo(perfil);
    for t in &m.lot_trees {
        let r = radio_arbol(t.kind as usize, t.scale, 2.6);
        col.agregar_cilindro(
            t.x,
            t.z,
            r,
            0.08,
            f.lot_tree_top * t.scale,
            "malecon_static",
            None,
        );
    }
    for b in &m.benches {
        let (x, z, h) = (b.x, b.z, f.bench_half);
        caja(
            col,
            x - h,
            x + h,
            0.24,
            f.bench_top,
            z - h,
            z + h,
            true,
            "malecon_bench",
        );
    }
    for t in &m.trees {
        col.agregar_cilindro(
            t.x,
            t.z,
            f.tree_radius,
            0.24,
            f.tree_top * t.scale,
            "malecon_static",
            None,
        );
    }
    for l in &m.lamps {
        col.agregar_cilindro(
            l.x,
            l.z,
            f.lamp_radius,
            0.24,
            f.lamp_top,
            "malecon_static",
            None,
        );
    }
    // Bordillo bajo alrededor del césped (se pisa)
    let [half, top] = s.bordillo;
    let h = half + 0.02;
    for p in bordillo(perfil) {
        caja(
            col,
            p.x - h,
            p.x + h,
            0.2,
            top,
            p.z - h,
            p.z + h,
            true,
            "malecon_static",
        );
    }
    // Zona industrial, plaza entre la Campiña y la Calle 72, y lado ciudad
    let ind = colisiones_industria(perfil);
    for p in &ind.posts {
        let (x, z, h) = (p.x, p.z, p.half);
        caja(
            col,
            x - h,
            x + h,
            0.08,
            p.top,
            z - h,
            z + h,
            false,
            "malecon_static",
        );
    }
    for b in &ind.boxes {
        caja(
            col,
            b.min_x,
            b.max_x,
            b.min_y,
            b.max_y,
            b.min_z,
            b.max_z,
            b.walkable,
            "malecon_static",
        );
    }
    for c in &ind.cylinders {
        col.agregar_cilindro(c.x, c.z, c.r, 0.08, c.top, "malecon_static", None);
    }
    let pl = colisiones_plaza(perfil);
    for p in &pl.posts {
        let (x, z, h) = (p.x, p.z, p.half);
        caja(col, x - h, x + h, 0.08, p.top, z - h, z + h, false, p.tag);
    }
    for b in &pl.boxes {
        caja(
            col,
            b.min_x,
            b.max_x,
            b.min_y,
            b.max_y,
            b.min_z,
            b.max_z,
            b.walkable,
            "malecon_static",
        );
    }
    let city = colisiones_ciudad(perfil);
    for p in &city.posts {
        let (x, z, h) = (p.x, p.z, p.half);
        // (`p.minY ?? 0.08`: ningún poste del lado ciudad trae minY)
        let walkable = p.walkable.unwrap_or(false);
        let tag = p.tag.unwrap_or("malecon_static");
        caja(col, x - h, x + h, 0.08, p.top, z - h, z + h, walkable, tag);
    }
    for c in &city.cylinders {
        col.agregar_cilindro(c.x, c.z, c.r, 0.08, c.top, "malecon_static", None);
    }
    // Cerca a ambos lados del ramal oeste de la Calle 72 (se trepa)
    let a = s.brazo72;
    for side in [1.0, -1.0] {
        let mut lz = a.road_start_lz + a.corner_radius;
        while lz <= a.fence_end_lz {
            let [cx, cz] = c72.a_corredor(side * (a.road_half + a.walk_width + 0.05), lz);
            let (x, z) = a_mundo(cx, cz);
            caja(
                col,
                x - HALF,
                x + HALF,
                0.24,
                2.05,
                z - HALF,
                z + HALF,
                false,
                "tall_fence",
            );
            lz += STEP;
        }
    }
    levadizo
}
