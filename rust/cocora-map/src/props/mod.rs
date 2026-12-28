//! Props del Valle del Cocora: `buildProps` de `shared/map/props.js`, en las mismas secciones y con las mismas llamadas
//! al generador, en el mismo orden. Usa un `Mulberry32` nuevo de la semilla: el terreno y las estructuras no gastan el
//! `rng` del `ctx`, así que al llegar aquí está intacto. Pruebas: `tests/props_paridad.rs`.

mod cobertura;
mod especies;
mod fauna;
mod rocas;
mod urbano;
mod vegetacion;

use crate::contexto::Contexto;
pub use crate::contexto::Fauna;
use crate::estructuras::Estructuras;
use crate::formas;
use crate::huella::{AHuella, Valor};
use crate::rio::{water_profile_at, PerfilAgua};
use crate::valle_datos::ROCK_DRAW_Y_OFFSET;
use cocora_math::{js, Mulberry32};
use std::collections::HashSet;

/// Un objeto de las listas sin forma propia: `{ x, y, z, scale, rotY }`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Instancia {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub scale: f64,
    pub rot_y: f64,
}

/// Una roca de `boulders` o `riverCobbles`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Roca {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub scale: f64,
    pub sx: f64,
    pub sy: f64,
    pub sz: f64,
    pub rot_x: f64,
    pub rot_y: f64,
    pub rot_z: f64,
    pub color_hex: &'static str,
}

/// Un farol de `streetlights*`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Farol {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub scale: f64,
    pub rot_y: f64,
    pub emit_light: bool,
}

fn n(x: f64) -> Valor {
    Valor::Num(x)
}

impl AHuella for Instancia {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("scale", n(self.scale)),
            ("rotY", n(self.rot_y)),
        ])
    }
}

impl AHuella for Roca {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("scale", n(self.scale)),
            ("sx", n(self.sx)),
            ("sy", n(self.sy)),
            ("sz", n(self.sz)),
            ("rotX", n(self.rot_x)),
            ("rotY", n(self.rot_y)),
            ("rotZ", n(self.rot_z)),
            ("colorHex", Valor::Texto(self.color_hex.to_string())),
        ])
    }
}

impl AHuella for Farol {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("scale", n(self.scale)),
            ("rotY", n(self.rot_y)),
            ("emitLight", Valor::Bool(self.emit_light)),
        ])
    }
}

/// `props`: una lista por cada una de las 27 de JS.
#[derive(Clone, Debug, Default)]
pub struct Props {
    pub wax_palms: Vec<Instancia>,
    pub cloud_trees: Vec<Instancia>,
    pub stealth_bushes: Vec<Instancia>,
    pub coffee_bushes: Vec<Instancia>,
    pub ferns: Vec<Instancia>,
    pub tall_grass: Vec<Instancia>,
    pub boulders: Vec<Roca>,
    pub river_cobbles: Vec<Roca>,
    pub river_foam: Vec<Instancia>,
    pub stone_walls: Vec<Instancia>,
    pub coffee_sacks: Vec<Instancia>,
    pub barrels: Vec<Instancia>,
    pub wooden_carts: Vec<Instancia>,
    pub fences: Vec<Instancia>,
    pub fallen_logs: Vec<Instancia>,
    pub park_benches_rustic: Vec<Instancia>,
    pub park_benches_modern: Vec<Instancia>,
    pub equestrian_trails: Vec<Instancia>,
    pub mossy_paths: Vec<Instancia>,
    pub stone_steps: Vec<Instancia>,
    pub streetlights_mountain: Vec<Farol>,
    pub streetlights_twin: Vec<Farol>,
    pub streetlights_lantern: Vec<Farol>,
    pub jungle_trees: Vec<Instancia>,
    pub jungle_palms: Vec<Instancia>,
    pub guadua: Vec<Instancia>,
    pub plantains: Vec<Instancia>,
}

impl Props {
    /// Las 27 listas con su nombre de JS, en el orden de `buildProps` (el de `LISTAS_PROPS`).
    pub fn listas(&self) -> [(&'static str, Valor); 27] {
        [
            ("waxPalms", self.wax_palms.valor()),
            ("cloudTrees", self.cloud_trees.valor()),
            ("stealthBushes", self.stealth_bushes.valor()),
            ("coffeeBushes", self.coffee_bushes.valor()),
            ("ferns", self.ferns.valor()),
            ("tallGrass", self.tall_grass.valor()),
            ("boulders", self.boulders.valor()),
            ("riverCobbles", self.river_cobbles.valor()),
            ("riverFoam", self.river_foam.valor()),
            ("stoneWalls", self.stone_walls.valor()),
            ("coffeeSacks", self.coffee_sacks.valor()),
            ("barrels", self.barrels.valor()),
            ("woodenCarts", self.wooden_carts.valor()),
            ("fences", self.fences.valor()),
            ("fallenLogs", self.fallen_logs.valor()),
            ("parkBenchesRustic", self.park_benches_rustic.valor()),
            ("parkBenchesModern", self.park_benches_modern.valor()),
            ("equestrianTrails", self.equestrian_trails.valor()),
            ("mossyPaths", self.mossy_paths.valor()),
            ("stoneSteps", self.stone_steps.valor()),
            ("streetlightsMountain", self.streetlights_mountain.valor()),
            ("streetlightsTwin", self.streetlights_twin.valor()),
            ("streetlightsLantern", self.streetlights_lantern.valor()),
            ("jungleTrees", self.jungle_trees.valor()),
            ("junglePalms", self.jungle_palms.valor()),
            ("guadua", self.guadua.valor()),
            ("plantains", self.plantains.valor()),
        ]
    }
}

impl AHuella for Props {
    fn valor(&self) -> Valor {
        Valor::Objeto(
            self.listas()
                .into_iter()
                .map(|(k, v)| (k.to_string(), v))
                .collect(),
        )
    }
}

/// Lo que usan las secciones: el `ctx`, las estructuras, el generador y las listas que se van llenando.
pub(crate) struct Gen<'a> {
    pub ctx: &'a mut Contexto,
    pub e: &'a Estructuras,
    rng: Mulberry32,
    pub p: Props,
}

impl Gen<'_> {
    /// `rng()`.
    pub fn r(&mut self) -> f64 {
        self.rng.next_f64()
    }

    /// `getTerrainHeightAt`.
    pub fn altura(&self, x: f64, z: f64) -> f64 {
        self.ctx.altura(x, z)
    }

    /// `getSlopeAt`.
    pub fn pendiente(&self, x: f64, z: f64) -> f64 {
        self.ctx.terreno.pendiente(x, z)
    }

    /// `getSurfaceAt`.
    pub fn superficie(&self, x: f64, z: f64) -> u8 {
        self.ctx.terreno.superficie(x, z)
    }

    /// `getWaterProfileAt`.
    pub fn agua(&self, x: f64, z: f64) -> PerfilAgua {
        water_profile_at(x, z)
    }

    /// `exclusion.canPlace`.
    pub fn cabe(&self, x: f64, z: f64, r: f64) -> bool {
        self.ctx.exclusion.puede_colocar(x, z, r)
    }

    /// `addRockCollider`: cilindro de una roca con su forma real, hundido `sink` bajo la base.
    #[allow(clippy::too_many_arguments)]
    pub fn roca(
        &mut self,
        x: f64,
        y: f64,
        z: f64,
        s: [f64; 3],
        rot: [f64; 3],
        sink: f64,
        hull: &[[f64; 3]],
    ) {
        let c = formas::roca(
            x,
            y,
            z,
            s[0],
            s[1],
            s[2],
            rot[0],
            rot[1],
            rot[2],
            ROCK_DRAW_Y_OFFSET,
            hull,
        );
        self.ctx
            .cilindro(c.x, c.z, c.r, y - sink, c.top, "boulder", None);
    }
}

/// `rng() * Math.PI * 2`, con el mismo orden de operaciones.
pub(crate) fn vuelta(r: f64) -> f64 {
    r * std::f64::consts::PI * 2.0
}

/// `(ewOrient ? 0 : Math.PI * 0.5) + (rng() - 0.5) * k`, sacando los dos valores en orden.
pub(crate) fn giro_ortogonal(g: &mut Gen, k: f64) -> f64 {
    let ew = g.r() < 0.5;
    let base = if ew { 0.0 } else { std::f64::consts::PI * 0.5 };
    base + (g.r() - 0.5) * k
}

/// `buildProps`: llena las listas y deja en el `ctx` los colisionadores, las exclusiones, los arbustos de sigilo y la
/// fauna.
pub fn construir(ctx: &mut Contexto, e: &Estructuras) -> Props {
    let rng = Mulberry32::new(js::to_uint32(ctx.seed));
    let mut g = Gen {
        ctx,
        e,
        rng,
        p: Props::default(),
    };
    // Entradas de los puentes: 20 m de camino sin árboles ni rocas a cada lado, para que pasen los carros
    for br in &g.e.bridges {
        let mut d = br.span_half + 5.0;
        while d <= br.span_half + 20.0 {
            g.ctx.excluir(br.x - d, br.z, 2.6);
            g.ctx.excluir(br.x + d, br.z, 2.6);
            d += 2.5;
        }
    }
    g.ctx.cultivos = Some(crate::parcelas::Cultivos::default());
    rocas::crater(&mut g);
    rocas::cauce(&mut g);
    rocas::orillas(&mut g);
    cobertura::cercas_senderos(&mut g);
    cobertura::obstaculos(&mut g);
    vegetacion::colocar(&mut g);
    fauna::colocar(&mut g);
    urbano::colocar(&mut g);
    especies::colocar(&mut g);
    // Fuera lo que quedó dentro de una parcela de café (las matas no: son el cultivo)
    let fantasmas = g
        .ctx
        .cultivos
        .take()
        .map(|c| c.fantasmas)
        .unwrap_or_default();
    // (como la clave de texto de JS: -0 y 0 son el mismo sitio)
    let llave = |x: f64, z: f64| ((x + 0.0).to_bits(), (z + 0.0).to_bits());
    let matas: HashSet<(u64, u64)> = g.p.coffee_bushes.iter().map(|c| llave(c.x, c.z)).collect();
    let mut fuera = HashSet::new();
    for (x, z, r) in fantasmas {
        if matas.contains(&llave(x, z)) {
            continue;
        }
        fuera.insert(llave(x, z));
        g.ctx.exclusion.quitar(x, z, r);
    }
    if !fuera.is_empty() {
        macro_rules! limpiar {
            ($($lista:ident),*) => { $( g.p.$lista.retain(|o| !fuera.contains(&llave(o.x, o.z))); )* };
        }
        limpiar!(
            wax_palms,
            cloud_trees,
            stealth_bushes,
            ferns,
            tall_grass,
            boulders,
            river_cobbles,
            river_foam,
            stone_walls,
            coffee_sacks,
            barrels,
            wooden_carts,
            fences,
            fallen_logs,
            park_benches_rustic,
            park_benches_modern,
            equestrian_trails,
            mossy_paths,
            stone_steps,
            streetlights_mountain,
            streetlights_twin,
            streetlights_lantern,
            jungle_trees,
            jungle_palms,
            guadua,
            plantains
        );
    }
    g.p
}

/// Las secciones de `seccionesProps` (tools/rust/huellaValle.mjs): `heightGrid`, `colliders`, `exclusion`,
/// `stealthBushGrid`, `wildlifeSpawns` y una `props.<lista>` por lista.
pub fn secciones(ctx: &Contexto, p: &Props) -> Vec<(String, Valor)> {
    let mut out = vec![
        (
            "heightGrid".to_string(),
            Valor::tipado_f32(&ctx.terreno.heights),
        ),
        ("colliders".to_string(), ctx.colisiones.valor()),
        ("exclusion".to_string(), ctx.exclusion.valor()),
        ("stealthBushGrid".to_string(), ctx.arbustos.valor()),
        ("wildlifeSpawns".to_string(), ctx.fauna.valor()),
    ];
    out.extend(
        p.listas()
            .into_iter()
            .map(|(k, v)| (format!("props.{k}"), v)),
    );
    out
}
