//! Edificaciones de época (`shared/map/eraStructures.js`): medidas de cada modelo (`ERA_STRUCTURE_MODELS`) y su
//! colocación.

use super::Estructuras;
use crate::ayudantes::{
    colocar_proxy, cortes_de_tramos, cuarto_de_vuelta, cuartos, girar_cuartos,
    rango_alturas_huella, restar_caja, Lcg,
};
use crate::contexto::Contexto;
use crate::datos::{self, ModeloProxy};
use crate::espacial::Meta;
use crate::huella::{AHuella, Valor};
use crate::valle_datos::{
    Poi, BODEGA_RIO, CASERIO_ESTE, FINCA_OCASO, FINCA_PALMA, LUMBER_CAMP, MIRADOR, MOUNTAIN_RUINS,
    PUESTO_NORTE, PUESTO_SUR, SALENTO, WATER_LEVEL,
};
use cocora_math::js;
use std::f64::consts::PI;

/// Alto final (m, del piso a la punta) de los modelos de evento (`EVENT_HEIGHTS`).
const EVENT_HEIGHTS: [(&str, f64); 1] = [("arbol_navidad", 100.0)];

/// Modelos con medidas fijas: proporciones `dims` del GLB y lado mayor `size` en metros.
const FIJOS: [(&str, [f64; 3], f64); 16] = [
    ("tienda", [0.95, 0.55, 0.95], 9.0),
    ("church", [2.0, 1.63, 1.53], 15.0),
    ("finca_1f", [0.95, 0.6, 0.95], 11.0),
    ("lab_shack", [0.95, 0.6, 0.91], 7.0),
    ("outpost", [0.96, 0.86, 0.96], 8.0),
    ("warehouse", [0.96, 0.59, 0.92], 13.0),
    ("rural_house", [0.96, 0.86, 0.79], 9.0),
    ("lumber_house", [0.95, 0.63, 0.89], 9.0),
    ("camp_shelter", [0.93, 0.7, 0.95], 6.0),
    ("andean_ruins", [0.96, 0.51, 0.31], 12.0),
    ("barrels", [0.95, 0.48, 0.77], 2.6),
    ("colonial_villa", [10.5, 6.081, 9.469], 10.5),
    ("stone_cottage", [8.199, 8.261, 8.6], 8.6),
    ("hacienda_courtyard", [12.0, 4.378, 6.917], 12.0),
    ("terracotta_cottages", [13.5, 4.331, 5.884], 13.5),
    ("colonial_park", [12.838, 2.157, 13.0], 13.0),
];
/// Modelos de CocoraStrikeUnity (van después de los horneados en `ERA_STRUCTURE_MODELS`).
const FINALES: [(&str, [f64; 3], f64); 3] = [
    ("ruined_house", [0.95, 0.55, 0.94], 10.0),
    ("uh1h_wreck", [0.96, 0.28, 0.19], 14.0),
    ("ah64_wreck", [0.95, 0.27, 0.77], 15.0),
];

/// Una entrada de `ERA_STRUCTURE_MODELS`.
#[derive(Clone, Debug, PartialEq)]
pub struct ModeloEra {
    pub dims: Vec<f64>,
    pub size: f64,
    /// `ground` de los modelos de evento (`m.ground ?? 0`).
    pub ground: f64,
}

/// `Math.max(...v)`.
pub(crate) fn maximo(v: &[f64]) -> f64 {
    v.iter().fold(f64::NEG_INFINITY, |a, &b| js::max(a, b))
}

/// `ERA_STRUCTURE_MODELS[key]`.
pub fn modelo_era(key: &str) -> Option<ModeloEra> {
    let fijo = |t: &[(&str, [f64; 3], f64)]| {
        t.iter()
            .find(|(k, ..)| *k == key)
            .map(|(_, d, s)| ModeloEra {
                dims: d.to_vec(),
                size: *s,
                ground: 0.0,
            })
    };
    let d = datos::estructuras();
    fijo(&FINALES)
        .or_else(|| {
            d.evento(key).map(|e| {
                let h = EVENT_HEIGHTS
                    .iter()
                    .find(|(k, _)| *k == key)
                    .map(|(_, h)| *h);
                let ground = e.ground.unwrap_or(0.0);
                let above = e.dims[1] - ground;
                let size = maximo(&e.dims) * h.map_or(1.0, |h| h / above);
                ModeloEra {
                    dims: e.dims.clone(),
                    size,
                    ground,
                }
            })
        })
        .or_else(|| {
            d.puente(key).map(|p| ModeloEra {
                dims: p.dims.clone(),
                size: maximo(&p.dims),
                ground: 0.0,
            })
        })
        .or_else(|| {
            d.casa(key).map(|c| ModeloEra {
                dims: c.dims.clone(),
                size: maximo(&c.dims),
                ground: 0.0,
            })
        })
        .or_else(|| fijo(&FIJOS))
}

/// Las claves de `ERA_STRUCTURE_MODELS`, sin orden.
pub fn claves_era() -> Vec<String> {
    let d = datos::estructuras();
    let fijas = FIJOS.iter().chain(&FINALES).map(|(k, ..)| k.to_string());
    fijas
        .chain(d.casas.iter().map(|(k, _)| k.clone()))
        .chain(d.puentes.iter().map(|(k, _)| k.clone()))
        .chain(d.eventos.iter().map(|(k, _)| k.clone()))
        .collect()
}

/// `eraStructureSize`: medidas en metros (ancho X, alto, fondo Z) sin girar.
pub fn tamano_era(key: &str) -> (f64, f64, f64) {
    let m = modelo_era(key).unwrap_or_else(|| panic!("modelo de época desconocido: {key}"));
    let s = m.size / js::max(js::max(m.dims[0], m.dims[1]), m.dims[2]);
    (m.dims[0] * s, m.dims[1] * s, m.dims[2] * s)
}

/// Grosor máximo (m) de una caja para pisarla: modelos de `ERA_PROXY_PARTS` (el árbol) y el resto.
const PARTS_WALKABLE_THICKNESS: f64 = 1.2;
const PROXY_WALKABLE_THICKNESS: f64 = 0.6;
/// Modelos de `ERA_PROXY_PARTS` (su colisión sale solo de algunas piezas).
const PROXY_PARTS: [&str; 1] = ["arbol_navidad"];
/// Edificaciones a las que se puede trepar (`CLIMBABLE_ERA_KEYS`): todas sus cajas se pisan.
const CLIMBABLE: [&str; 2] = ["barrels", "camp_shelter"];
/// Huecos fijos en la colisión de un modelo (`ERA_COLLISION_CARVES`): `[x0, x1, y0, y1, z0, z1]` del modelo.
const CARVES: [(&str, [f64; 6]); 1] = [("ruined_house", [-0.2, 1.0, 0.0, 2.3, 3.3, 4.8])];
/// Alto y grosor de la baranda de los peldaños.
const TREAD_RAIL_H: f64 = 1.1;
const TREAD_RAIL_HALF: f64 = 0.08;
/// Botín de cada edificación (`ERA_LOOT`).
const ERA_LOOT: [(&str, &str); 5] = [
    ("camp_shelter", "bandage"),
    ("andean_ruins", "revolver"),
    ("ah64_wreck", "ammo"),
    ("uh1h_wreck", "ammo"),
    ("colonial_park", "medkit"),
];
/// Qué edificaciones van junto a cada POI (`PLAN`).
const PLAN: [(&str, &str); 9] = [
    ("salento", "colonial_park"),
    ("fincaOcaso", "barrels"),
    ("fincaPalma", "barrels"),
    ("lumberCamp", "camp_shelter"),
    ("bodegaRio", "barrels"),
    ("mountainRuins", "andean_ruins"),
    ("mirador", "camp_shelter"),
    ("puestoNorte", "ah64_wreck"),
    ("puestoSur", "uh1h_wreck"),
];

/// Un elemento de `eraStructures`.
#[derive(Clone, Debug, PartialEq)]
pub struct EraEstructura {
    pub key: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub rot_y: f64,
    pub w: f64,
    pub h: f64,
    pub d: f64,
    pub bridge: Option<usize>,
}

impl AHuella for EraEstructura {
    fn valor(&self) -> Valor {
        let mut p: Vec<(String, Valor)> = [
            ("key", Valor::Texto(self.key.clone())),
            ("x", Valor::Num(self.x)),
            ("y", Valor::Num(self.y)),
            ("z", Valor::Num(self.z)),
            ("rotY", Valor::Num(self.rot_y)),
            ("w", Valor::Num(self.w)),
            ("h", Valor::Num(self.h)),
            ("d", Valor::Num(self.d)),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v))
        .collect();
        if let Some(b) = self.bridge {
            p.push(("bridge".to_string(), Valor::Num(b as f64)));
        }
        Valor::Objeto(p)
    }
}

/// POI por su clave de JS (`ctx[poiKey]`).
pub(crate) fn poi(clave: &str) -> Option<Poi> {
    Some(match clave {
        "salento" => SALENTO,
        "fincaOcaso" => FINCA_OCASO,
        "fincaPalma" => FINCA_PALMA,
        "lumberCamp" => LUMBER_CAMP,
        "bodegaRio" => BODEGA_RIO,
        "puestoNorte" => PUESTO_NORTE,
        "puestoSur" => PUESTO_SUR,
        "caserioEste" => CASERIO_ESTE,
        "mountainRuins" => MOUNTAIN_RUINS,
        "mirador" => MIRADOR,
        _ => return None,
    })
}

/// `placeProxyWithCarves`: las cajas del proxy colocadas, sin los huecos fijos ni los del horneado.
fn proxy_con_huecos(
    key: &str,
    proxy: &ModeloProxy,
    x: f64,
    y: f64,
    z: f64,
    rot_y: f64,
    mut emit: impl FnMut([f64; 6]),
) {
    let d = datos::estructuras();
    let mut locales: Vec<[f64; 6]> = CARVES
        .iter()
        .filter(|(k, _)| *k == key)
        .map(|(_, c)| *c)
        .collect();
    if let Some(c) = &proxy.carves {
        let mut i = 0;
        while i + 5 < c.len() {
            locales.push([c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4], c[i + 5]]);
            i += 6;
        }
    }
    let huecos: Vec<[f64; 6]> = locales
        .iter()
        .map(|c| {
            let [min_x, max_x, min_z, max_z] = cuarto_de_vuelta(rot_y, c[0], c[1], c[4], c[5]);
            [
                x + min_x,
                x + max_x,
                y + c[2],
                y + c[3],
                z + min_z,
                z + max_z,
            ]
        })
        .collect();
    colocar_proxy(d.cell, d.y_step, &proxy.boxes, x, y, z, rot_y, |b| {
        let mut trozos = vec![b];
        for c in &huecos {
            let mut sig = Vec::new();
            for t in trozos {
                restar_caja(t, c, &mut sig);
            }
            trozos = sig;
        }
        for t in trozos {
            emit(t);
        }
    });
}

/// `placeEraStructures`: primero las colocaciones fijas (puentes, árbol), después las de `PLAN` en anillos
/// alrededor de cada POI, con el generador propio sembrado con `(seed ?? 1) · 2654435761 >>> 0`.
pub(super) fn colocar(ctx: &mut Contexto, e: &mut Estructuras) {
    let d = datos::estructuras();
    let mut out: Vec<EraEstructura> = Vec::new();
    let mut rng = Lcg::nuevo(js::to_uint32(ctx.seed * 2654435761.0));

    for f in e.fixed_era.clone().unwrap_or_default() {
        let (w, h, dd) = tamano_era(&f.key);
        let meta = ctx.colisiones.nuevo_meta(Meta::Era {
            era: out.len() as f64,
            key: f.key.clone(),
            tramo: None,
        });
        if let Some(proxy) = d.modelo(&f.key) {
            let walk_max = if PROXY_PARTS.contains(&f.key.as_str()) {
                PARTS_WALKABLE_THICKNESS
            } else {
                PROXY_WALKABLE_THICKNESS
            };
            let cortes = f.bridge.map(|_| cortes_de_tramos(f.x, w));
            let era = out.len() as f64;
            proxy_con_huecos(
                &f.key,
                proxy,
                f.x,
                f.y,
                f.z,
                f.rot_y,
                |[x0, x1, y0, y1, z0, z1]| {
                    let walk = y1 - y0 <= walk_max;
                    let Some(cuts) = cortes else {
                        ctx.caja(
                            x0,
                            x1,
                            y0,
                            y1,
                            z0,
                            z1,
                            walk,
                            "era_structure",
                            Some(meta),
                            true,
                        );
                        return;
                    };
                    let n = cuts.len() - 1;
                    for k in 0..n {
                        let a = js::max(x0, if k == 0 { f64::NEG_INFINITY } else { cuts[k] });
                        let b = js::min(
                            x1,
                            if k == n - 1 {
                                f64::INFINITY
                            } else {
                                cuts[k + 1]
                            },
                        );
                        if b - a < 1e-6 {
                            continue;
                        }
                        let tramo = Some((f.bridge.unwrap() as f64, k as f64));
                        let m = ctx.colisiones.nuevo_meta(Meta::Era {
                            era,
                            key: f.key.clone(),
                            tramo,
                        });
                        ctx.caja(a, b, y0, y1, z0, z1, walk, "era_structure", Some(m), true);
                    }
                },
            );
            let q = cuartos(f.rot_y);
            // Cilindros del proxy (follaje y tronco): [cx, cz, y0, y1, r, ...]
            if let Some(c) = &proxy.cylinders {
                for p in c.chunks(5) {
                    let (x, z) = girar_cuartos(q, p[0], p[1]);
                    ctx.cilindro(
                        f.x + x,
                        f.z + z,
                        p[4],
                        f.y + p[2],
                        f.y + p[3],
                        "era_structure",
                        Some(meta),
                    );
                }
            }
            // Peldaños: [cx, cz, yaw, hx, hz, yTop, ...]; el primer metro va sin baranda
            if let Some(t) = &proxy.treads {
                let lowest = t
                    .iter()
                    .skip(5)
                    .step_by(6)
                    .fold(f64::INFINITY, |a, &b| js::min(a, b));
                for p in t.chunks(6) {
                    let (x, z) = girar_cuartos(q, p[0], p[1]);
                    let yaw = p[2] + f64::from(q) * (PI / 2.0);
                    let (hx, hz) = (p[3], p[4]);
                    let top = f.y + p[5];
                    for id in ctx.caja_orientada(
                        f.x + x,
                        f.z + z,
                        hx,
                        hz,
                        yaw,
                        top - 0.3,
                        top,
                        true,
                        "era_structure",
                    ) {
                        ctx.colisiones.poner_meta(id, Some(meta));
                    }
                    if p[5] < lowest + 1.0 {
                        continue;
                    }
                    let ox = js::cos(yaw) * (hx + TREAD_RAIL_HALF);
                    let oz = -js::sin(yaw) * (hx + TREAD_RAIL_HALF);
                    let (bx, bz) = (f.x + x + ox, f.z + z + oz);
                    let (y0, y1) = (top, top + TREAD_RAIL_H);
                    for id in ctx.caja_orientada(
                        bx,
                        bz,
                        TREAD_RAIL_HALF,
                        hz,
                        yaw,
                        y0,
                        y1,
                        false,
                        "era_structure",
                    ) {
                        ctx.colisiones.poner_meta(id, Some(meta));
                    }
                }
            }
            // Baranda de la copa: [cx, cz, yaw, hx, hz, y0, y1, ...]
            if let Some(wl) = &proxy.walls {
                let mut i = 0;
                while i + 6 < wl.len() {
                    let q = cuartos(f.rot_y);
                    let (x, z) = girar_cuartos(q, wl[i], wl[i + 1]);
                    let yaw = wl[i + 2] + f64::from(q) * (PI / 2.0);
                    let (y0, y1) = (f.y + wl[i + 5], f.y + wl[i + 6]);
                    for id in ctx.caja_orientada(
                        f.x + x,
                        f.z + z,
                        wl[i + 3],
                        wl[i + 4],
                        yaw,
                        y0,
                        y1,
                        false,
                        "era_structure",
                    ) {
                        ctx.colisiones.poner_meta(id, Some(meta));
                    }
                    i += 7;
                }
            }
        }
        out.push(EraEstructura {
            key: f.key.clone(),
            x: f.x,
            y: f.y,
            z: f.z,
            rot_y: f.rot_y,
            w,
            h,
            d: dd,
            bridge: f.bridge,
        });
    }

    // En el campo de pruebas solo van las fijas: su contexto no trae estos puntos de interés
    let plan = if ctx.plano { &[][..] } else { &PLAN[..] };
    for &(poi_key, key) in plan {
        let Some(poi) = poi(poi_key) else { continue };
        let (w, h, dd) = tamano_era(key);
        let quarter = js::floor(rng.siguiente() * 4.0);
        let rot_y = quarter * (PI / 2.0);
        let par = quarter % 2.0 == 0.0;
        let half_x = (if par { w } else { dd }) * 0.5;
        let half_z = (if par { dd } else { w }) * 0.5;
        let reach = js::hypot(&[half_x, half_z]) + 1.5;
        let start_ang = rng.siguiente() * PI * 2.0;
        let mut placed = false;
        let mut ring = 0.0;
        while ring < 5.0 && !placed {
            let r = poi.radius * 0.75 + reach + ring * 7.0;
            let mut k = 0.0;
            while k < 14.0 && !placed {
                let a = start_ang + (k / 14.0) * PI * 2.0;
                k += 1.0;
                let x = poi.x + js::cos(a) * r;
                let z = poi.z + js::sin(a) * r;
                if !ctx.exclusion.puede_colocar(x, z, reach) {
                    continue;
                }
                let (lo, hi) = rango_alturas_huella(&ctx.terreno, x, z, half_x, half_z);
                if hi - lo > 3.2 || lo < WATER_LEVEL + 1.2 {
                    continue;
                }
                let y = (lo + hi) * 0.5;
                ctx.nivelar(x, z, half_x + 1.2, half_z + 1.2, y, 4.0, false, None);
                let meta = ctx.colisiones.nuevo_meta(Meta::Era {
                    era: out.len() as f64,
                    key: key.to_string(),
                    tramo: None,
                });
                if let Some(proxy) = d.modelo(key) {
                    let trepable = CLIMBABLE.contains(&key);
                    proxy_con_huecos(key, proxy, x, y, z, rot_y, |[x0, x1, y0, y1, z0, z1]| {
                        let walk = trepable || y1 - y0 <= PROXY_WALKABLE_THICKNESS;
                        ctx.caja(
                            x0,
                            x1,
                            y0,
                            y1,
                            z0,
                            z1,
                            walk,
                            "era_structure",
                            Some(meta),
                            true,
                        );
                    });
                } else {
                    ctx.caja(
                        x - half_x,
                        x + half_x,
                        y,
                        y + h,
                        z - half_z,
                        z + half_z,
                        true,
                        "era_structure",
                        Some(meta),
                        false,
                    );
                }
                ctx.excluir(x, z, reach);
                if let Some((_, botin)) = ERA_LOOT.iter().find(|(k, _)| *k == key) {
                    // Pegado al borde de la caja, mirando al POI
                    let to_poi = js::atan2(poi.x - x, poi.z - z);
                    let ex = x + js::sin(to_poi) * (js::hypot(&[half_x, half_z]) + 0.9);
                    let ez = z + js::cos(to_poi) * (js::hypot(&[half_x, half_z]) + 0.9);
                    let ey = ctx.altura(ex, ez) + 0.03;
                    ctx.agregar_botin(ex, ey, ez, Some(botin), false);
                }
                out.push(EraEstructura {
                    key: key.to_string(),
                    x,
                    y,
                    z,
                    rot_y,
                    w,
                    h,
                    d: dd,
                    bridge: None,
                });
                placed = true;
            }
            ring += 1.0;
        }
    }
    e.era_structures = out;
}
