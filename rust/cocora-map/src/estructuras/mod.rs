//! Estructuras del Valle del Cocora: `buildStructuresSteps` de `shared/map/buildings.js`, con `eraStructures.js` y
//! `destructibleHouses.js`, en las mismas secciones y el mismo orden. `construir` avisa en los mismos puntos que los
//! `yield` de JS (etapas 0 a 4), para comparar el estado a mitad de camino. Pruebas: `tests/estructuras_paridad.rs`.

pub mod epoca;

mod accidente;
pub mod casas;
mod cuevas;
mod poblado;
mod puentes;
pub mod salento;

use crate::contexto::Contexto;
use crate::huella::{AHuella, Valor};
use crate::terreno::V;
use crate::valle_datos::{superficie as sup, CELL_SIZE, GRID_SIZE, WATER_LEVEL};
use cocora_math::js;

/// Un elemento de `caves`.
#[derive(Clone, Debug, PartialEq)]
pub struct Cueva {
    pub name: &'static str,
    pub x: f64,
    pub z: f64,
    pub floor_y: f64,
    pub roof_top_y: f64,
    pub clearance_h: f64,
    pub yaw: f64,
    pub width: f64,
    pub length: f64,
}

/// Un elemento de `bridges` (`spanFlatHalf` y `totalHalf` valen `spanHalf`; `leftGround` y `rightGround`, `deckY`).
#[derive(Clone, Debug, PartialEq)]
pub struct Puente {
    pub x: f64,
    pub z: f64,
    pub key: String,
    pub mode: &'static str,
    pub deck_y: f64,
    pub model_y: f64,
    pub profile: Vec<f64>,
    pub profile_step: f64,
    pub span_half: f64,
    pub total_half: f64,
    pub width_half: f64,
    pub section_len: f64,
    /// Tramos caídos (la partida los cambia; al generar, todos en `false`).
    pub broken: Vec<bool>,
}

/// Un elemento de `fixedEraStructures`: colocación fija de un modelo de época (puentes y árbol de Navidad).
#[derive(Clone, Debug, PartialEq)]
pub struct EraFija {
    pub key: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub rot_y: f64,
    /// Índice en `bridges` (solo los puentes).
    pub bridge: Option<usize>,
}

/// Un elemento de `logPiles`.
#[derive(Clone, Debug, PartialEq)]
pub struct PilaTroncos {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub rot_y: f64,
}

/// Un pilar de unas ruinas.
#[derive(Clone, Debug, PartialEq)]
pub struct Pilar {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub h: f64,
}

/// Un elemento de `ruins`.
#[derive(Clone, Debug, PartialEq)]
pub struct Ruina {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub pillars: Vec<Pilar>,
}

/// `christmasTree`.
#[derive(Clone, Debug, PartialEq)]
pub struct ArbolNavidad {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub height: f64,
}

/// `cocoraMonument`.
#[derive(Clone, Debug, PartialEq)]
pub struct Monumento {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub width: f64,
    pub letter_height: f64,
}

/// `blastCrater`.
#[derive(Clone, Debug, PartialEq)]
pub struct Crater {
    pub x: f64,
    pub y: f64,
    pub rim_y: f64,
    pub z: f64,
    pub radius: f64,
}

/// Un militar caído junto al helicóptero (`helicopterWreck.fallen`).
#[derive(Clone, Debug, PartialEq)]
pub struct Caido {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
}

/// `helicopterWreck`.
#[derive(Clone, Debug, PartialEq)]
pub struct Helicoptero {
    pub model_id: &'static str,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub tail_x: f64,
    pub tail_y: f64,
    pub tail_z: f64,
    pub tail_yaw: f64,
    pub atmosphere_radius: f64,
    pub fallen: Vec<Caido>,
}

/// Todo lo que deja `buildStructuresSteps`: lo que guarda en el `ctx` y lo que devuelve.
#[derive(Clone, Debug, Default)]
pub struct Estructuras {
    pub caves: Vec<Cueva>,
    pub bridges: Vec<Puente>,
    /// `ctx.fixedEraStructures` (no existe hasta la sección de los puentes).
    pub fixed_era: Option<Vec<EraFija>>,
    pub log_piles: Vec<PilaTroncos>,
    pub ruins: Vec<Ruina>,
    pub christmas_tree: Option<ArbolNavidad>,
    pub cocora_monument: Option<Monumento>,
    pub blast_crater: Option<Crater>,
    /// `craterX`, `craterZ` y `craterInnerR`.
    pub crater: Option<(f64, f64, f64)>,
    pub helicopter_wreck: Option<Helicoptero>,
    pub era_structures: Vec<epoca::EraEstructura>,
    pub destructible_houses: Vec<casas::Casa>,
    /// `ctx.doors` y `ctx.windows`: puertas, contraventanas y vidrios de las casas.
    pub doors: Vec<casas::Puerta>,
    pub windows: Vec<casas::Ventana>,
}

/// Recorre las secciones de `buildStructuresSteps`. `etapa(n, ctx, e)` se llama donde JS hace `yield`: 0 al empezar,
/// 1 tras las cuevas, 2 tras los puentes, 3 tras la plaza y 4 tras el campamento maderero.
pub fn construir(
    ctx: &mut Contexto,
    etapa: &mut dyn FnMut(u32, &Contexto, &Estructuras),
) -> Estructuras {
    let mut e = Estructuras::default();
    etapa(0, ctx, &e);
    cuevas::colocar(ctx, &mut e);
    etapa(1, ctx, &e);
    puentes::colocar(ctx, &mut e);
    etapa(2, ctx, &e);
    poblado::plaza(ctx, &mut e);
    etapa(3, ctx, &e);
    poblado::troncos(ctx, &mut e);
    etapa(4, ctx, &e);
    poblado::ruinas(ctx, &mut e);
    poblado::monumento(ctx, &mut e);
    accidente::colocar(ctx, &mut e);
    epoca::colocar(ctx, &mut e);
    casas::colocar(ctx, &mut e);
    acantilados(ctx);
    e
}

/// Las estructuras del campo de pruebas: las `fijas` de sus pisos y las casas del barrio.
pub(crate) fn construir_plano(ctx: &mut Contexto, fijas: Vec<EraFija>) -> Estructuras {
    let mut e = Estructuras {
        fixed_era: Some(fijas),
        ..Estructuras::default()
    };
    epoca::colocar(ctx, &mut e);
    casas::colocar(ctx, &mut e);
    e
}

/// Pasada final: roca de acantilado donde la pendiente pasa de 0,68 (salvo en las cuevas) y `surfaceHeights` con la
/// altura redondeada de cada celda, ya con todas las nivelaciones.
fn acantilados(ctx: &mut Contexto) {
    let n = GRID_SIZE as usize;
    let t = &mut ctx.terreno;
    for gz in 0..n {
        for gx in 0..n {
            let i = gz * V + gx;
            let h00 = f64::from(t.heights[i]);
            let h10 = f64::from(t.heights[i + 1]);
            let h01 = f64::from(t.heights[i + V]);
            let slope = js::hypot(&[h10 - h00, h01 - h00]) / CELL_SIZE;
            if slope > 0.68 && h00 > WATER_LEVEL + 1.0 && t.surfaces[i] != sup::CAVE_ROCK {
                t.surfaces[i] = sup::ROCK_CLIFF;
            }
            ctx.surface_heights[gz * n + gx] = js::max(1.0, js::min(255.0, js::round(h00))) as u8;
        }
    }
}

/// `getGroundHeightAt` del Valle: el terreno, o el tablero de un puente si queda por encima y al alcance de `ref_y`
/// (`buildings` siempre está vacío: los edificios hechos por código se quitaron).
pub fn altura_suelo(ctx: &Contexto, e: &Estructuras, wx: f64, wz: f64, ref_y: Option<f64>) -> f64 {
    let mut best = ctx.altura(wx, wz);
    if let Some(bh) = e.altura_puente(wx, wz) {
        if ref_y.is_none_or(|r| r >= bh - 2.1) {
            best = js::max(best, bh);
        }
    }
    best
}

fn n(x: f64) -> Valor {
    Valor::Num(x)
}
fn t(s: &str) -> Valor {
    Valor::Texto(s.to_string())
}

impl AHuella for Cueva {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("name", t(self.name)),
            ("x", n(self.x)),
            ("z", n(self.z)),
            ("floorY", n(self.floor_y)),
            ("roofTopY", n(self.roof_top_y)),
            ("clearanceH", n(self.clearance_h)),
            ("yaw", n(self.yaw)),
            ("width", n(self.width)),
            ("length", n(self.length)),
        ])
    }
}

impl AHuella for Puente {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("z", n(self.z)),
            ("key", t(&self.key)),
            ("mode", t(self.mode)),
            ("deckY", n(self.deck_y)),
            ("modelY", n(self.model_y)),
            ("profile", Valor::numeros(&self.profile)),
            ("profileStep", n(self.profile_step)),
            ("spanHalf", n(self.span_half)),
            ("spanFlatHalf", n(self.span_half)),
            ("rampLen", n(0.0)),
            ("totalHalf", n(self.total_half)),
            ("widthHalf", n(self.width_half)),
            ("leftGround", n(self.deck_y)),
            ("rightGround", n(self.deck_y)),
            ("sectionLen", n(self.section_len)),
            (
                "broken",
                Valor::Arreglo(self.broken.iter().map(|&b| Valor::Bool(b)).collect()),
            ),
        ])
    }
}

impl AHuella for EraFija {
    fn valor(&self) -> Valor {
        let mut p = vec![
            ("key".to_string(), t(&self.key)),
            ("x".to_string(), n(self.x)),
            ("y".to_string(), n(self.y)),
            ("z".to_string(), n(self.z)),
            ("rotY".to_string(), n(self.rot_y)),
        ];
        if let Some(b) = self.bridge {
            p.push(("bridge".to_string(), n(b as f64)));
        }
        Valor::Objeto(p)
    }
}

impl AHuella for ArbolNavidad {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("height", n(self.height)),
        ])
    }
}

impl AHuella for Monumento {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("yaw", n(self.yaw)),
            ("width", n(self.width)),
            ("letterHeight", n(self.letter_height)),
        ])
    }
}

impl AHuella for Crater {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("rimY", n(self.rim_y)),
            ("z", n(self.z)),
            ("radius", n(self.radius)),
        ])
    }
}

impl AHuella for Caido {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("yaw", n(self.yaw)),
        ])
    }
}

impl AHuella for Helicoptero {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("modelId", t(self.model_id)),
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("yaw", n(self.yaw)),
            ("tailX", n(self.tail_x)),
            ("tailY", n(self.tail_y)),
            ("tailZ", n(self.tail_z)),
            ("tailYaw", n(self.tail_yaw)),
            ("atmosphereRadius", n(self.atmosphere_radius)),
            ("fallen", self.fallen.valor()),
        ])
    }
}

impl AHuella for PilaTroncos {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("rotY", n(self.rot_y)),
        ])
    }
}

impl AHuella for Pilar {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("h", n(self.h)),
        ])
    }
}

impl AHuella for Ruina {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("pillars", self.pillars.valor()),
        ])
    }
}

/// Las secciones de `seccionesEstructuras` (tools/rust/huellaValle.mjs) que existen en este punto: las del `ctx`
/// siempre, `fixedEraStructures` desde los puentes y, con `final_`, lo que devuelve `buildStructuresSteps`.
pub fn secciones(ctx: &Contexto, e: &Estructuras, final_: bool) -> Vec<(&'static str, Valor)> {
    let mut out = vec![
        ("heightGrid", Valor::tipado_f32(&ctx.terreno.heights)),
        ("surfaceGrid", Valor::tipado_u8(&ctx.terreno.surfaces)),
        ("surfaceHeights", Valor::tipado_u8(&ctx.surface_heights)),
        ("colliders", ctx.colisiones.valor()),
        ("exclusion", ctx.exclusion.valor()),
        ("lootSpawns", ctx.botin.valor()),
        ("caves", e.caves.valor()),
        ("bridges", e.bridges.valor()),
        ("logPiles", e.log_piles.valor()),
        ("ruins", e.ruins.valor()),
        (
            "doors",
            Valor::Arreglo(
                e.doors
                    .iter()
                    .map(|p| casas::valor_puerta(ctx, p))
                    .collect(),
            ),
        ),
        (
            "windows",
            Valor::Arreglo(
                e.windows
                    .iter()
                    .map(|v| casas::valor_ventana(ctx, v))
                    .collect(),
            ),
        ),
    ];
    if let Some(f) = &e.fixed_era {
        out.push(("fixedEraStructures", f.valor()));
    }
    if final_ {
        let (cx, cz, ci) = e.crater.unwrap_or((f64::NAN, f64::NAN, f64::NAN));
        out.extend([
            ("eraStructures", e.era_structures.valor()),
            (
                "destructibleHouses",
                Valor::Arreglo(
                    e.destructible_houses
                        .iter()
                        .map(|h| casas::valor_casa(ctx, h))
                        .collect(),
                ),
            ),
            ("cocoraMonument", Valor::opcion(&e.cocora_monument)),
            ("helicopterWreck", Valor::opcion(&e.helicopter_wreck)),
            ("christmasTree", Valor::opcion(&e.christmas_tree)),
            ("blastCrater", Valor::opcion(&e.blast_crater)),
            ("craterX", n(cx)),
            ("craterZ", n(cz)),
            ("craterInnerR", n(ci)),
        ]);
    }
    out
}
