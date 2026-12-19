//! El mapa completo del Valle del Cocora: `generateMap(seed, 'cocora')` (`generateCocoraMapSteps` y `assembleMap` de
//! `shared/mapGen.js`), con sus datos y las consultas que agrega `assembleMap`. `huella` da el hash del mapa entero,
//! el mismo que `hashMapa` de `tools/rust/huellaValle.mjs`. Pruebas: `tests/mapa_paridad.rs`.

use crate::contexto::Contexto;
use crate::deslizar::deslizar_horizontal;
use crate::espacial::Forma;
use crate::estructuras::{self, altura_suelo, Estructuras};
use crate::huella::{sha_lineas, sha_seccion, AHuella, Valor};
use crate::props::{self, Props};
use crate::rio::{river_center_x, water_profile_at};
use crate::terreno::senderos;
use crate::valle_datos::{
    Poi, BLOCK_AIR, BLOCK_WATER, BODEGA_RIO, BRIDGE_Z_COORDS, CASERIO_ESTE, FINCA_OCASO,
    FINCA_PALMA, FORD_Z_COORDS, LUMBER_CAMP, MIRADOR, MOUNTAIN_PEAKS, MOUNTAIN_RUINS, PUESTO_NORTE,
    PUESTO_SUR, SALENTO, WATER_LEVEL,
};
use cocora_math::grid::grid_to_world;
use cocora_math::{js, Mulberry32};
use std::collections::BTreeMap;

/// `landmarks`: los POIs en el orden de `buildTerrain`.
const LANDMARKS: [Poi; 10] = [
    SALENTO,
    FINCA_OCASO,
    FINCA_PALMA,
    LUMBER_CAMP,
    BODEGA_RIO,
    PUESTO_NORTE,
    PUESTO_SUR,
    CASERIO_ESTE,
    MOUNTAIN_RUINS,
    MIRADOR,
];

/// Las listas de `interiorItems` (todas vacías: los muebles hechos por código se quitaron).
const INTERIOR_ITEMS: [&str; 16] = [
    "beds",
    "tables",
    "chairs",
    "cabinets",
    "counters",
    "benches",
    "rugs",
    "paintings",
    "baskets",
    "lamps",
    "schoolDesks",
    "schoolChalkboards",
    "restaurantTables",
    "cafeBars",
    "shopShelves",
    "colonialSofas",
];

/// Lo que sale de `buildStructuresSteps` y entra al mapa (las demás claves de `seccionesEstructuras` son del `ctx`).
const DE_ESTRUCTURAS: [&str; 18] = [
    "heightGrid",
    "surfaceGrid",
    "surfaceHeights",
    "colliders",
    "exclusion",
    "lootSpawns",
    "caves",
    "bridges",
    "logPiles",
    "ruins",
    "doors",
    "windows",
    "eraStructures",
    "destructibleHouses",
    "cocoraMonument",
    "helicopterWreck",
    "christmasTree",
    "blastCrater",
];

fn hx(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

fn flag(b: bool) -> &'static str {
    if b {
        "1"
    } else {
        "0"
    }
}

/// El mapa del Valle: el `ctx` (terreno, colisión, exclusión, arbustos, fauna y botín), las estructuras y los props.
#[derive(Clone, Debug)]
pub struct Mapa {
    pub ctx: Contexto,
    pub estructuras: Estructuras,
    pub props: Props,
}

impl Mapa {
    /// `generateMap(seed, 'cocora')`.
    pub fn generar(seed: f64) -> Mapa {
        let mut ctx = Contexto::nuevo(seed, false);
        let estructuras = estructuras::construir(&mut ctx, &mut |_, _, _| {});
        let props = props::construir(&mut ctx, &estructuras);
        Mapa {
            ctx,
            estructuras,
            props,
        }
    }

    /// `getGroundHeightAt`.
    pub fn suelo(&self, wx: f64, wz: f64, ref_y: Option<f64>) -> f64 {
        altura_suelo(&self.ctx, &self.estructuras, wx, wz, ref_y)
    }

    /// `getFloorBelowY`: el suelo, o la cima de una caja transitable a 0,9 m o menos que no pase de `wy + 1.05`.
    pub fn piso_bajo(&mut self, wx: f64, wy: f64, wz: f64) -> f64 {
        let mut best = self.suelo(wx, wz, Some(wy));
        let col = &mut self.ctx.colisiones;
        for id in col.cerca(wx, wz, 0.9, 0.9) {
            let c = col.colisionador(id);
            if !c.enabled || !c.walkable_top {
                continue;
            }
            // Un cilindro no tiene minX en JS: la comparación con NaN nunca entra
            let Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                max_y,
                ..
            } = c.forma
            else {
                continue;
            };
            if wx >= min_x - 0.12
                && wx <= max_x + 0.12
                && wz >= min_z - 0.12
                && wz <= max_z + 0.12
                && max_y <= wy + 1.05
                && max_y > best
            {
                best = max_y;
            }
        }
        best
    }

    /// `getTopSolidY`.
    pub fn cima_solida(&mut self, wx: f64, wz: f64) -> f64 {
        self.piso_bajo(wx, 260.0, wz)
    }

    /// `isInWater`.
    pub fn en_agua(&self, wx: f64, wy: f64, wz: f64) -> bool {
        if wy > WATER_LEVEL + 0.3 {
            return false;
        }
        let wp = water_profile_at(wx, wz);
        wp.active && wp.dist_from_edge < -0.12
    }

    /// `isConcealedInBush`.
    pub fn oculto_en_arbusto(&self, wx: f64, wz: f64) -> bool {
        !self.ctx.arbustos.puede_colocar(wx, wz, 0.15)
    }

    /// `findSafeLootPlacement`: `(x, y, z, onFlatStructure)`.
    pub fn botin_seguro(&mut self, wx: f64, wy_hint: f64, wz: f64) -> (f64, f64, f64, bool) {
        let (x, z) = deslizar_horizontal(&mut self.ctx.colisiones, wx, wy_hint, wz, 0.55, 1.0);
        let surf_y = self.piso_bajo(x, wy_hint + 0.9, z);
        (x, surf_y, z, surf_y > self.ctx.altura(x, z) + 0.03)
    }

    /// `getBlock`.
    pub fn bloque(&self, gx: f64, gy: f64, gz: f64) -> u8 {
        let wp = water_profile_at(grid_to_world(gx), grid_to_world(gz));
        if gy == 2.0 && wp.active && wp.dist_from_edge < 0.0 {
            BLOCK_WATER
        } else {
            BLOCK_AIR
        }
    }

    /// Las secciones de `seccionesMapa` (tools/rust/huellaValle.mjs).
    pub fn secciones(&self) -> Vec<(String, Valor)> {
        let n = Valor::Num;
        let t = |s: &str| Valor::Texto(s.to_string());
        let mut out: Vec<(String, Valor)> =
            estructuras::secciones(&self.ctx, &self.estructuras, true)
                .into_iter()
                .filter(|(k, _)| DE_ESTRUCTURAS.contains(k))
                .map(|(k, v)| (k.to_string(), v))
                .collect();
        let landmarks = LANDMARKS
            .iter()
            .map(|p| {
                Valor::objeto([
                    ("name", t(p.name)),
                    ("x", n(p.x)),
                    ("z", n(p.z)),
                    ("radius", n(p.radius)),
                ])
            })
            .collect();
        let peaks = MOUNTAIN_PEAKS
            .iter()
            .map(|p| {
                Valor::objeto([
                    ("name", t(p.name)),
                    ("x", n(p.x)),
                    ("z", n(p.z)),
                    ("radius", n(p.radius)),
                    ("addHeight", n(p.add_height)),
                ])
            })
            .collect();
        let cruce = |tipo: &str, z: f64| {
            Valor::objeto([("type", t(tipo)), ("x", n(river_center_x(z))), ("z", n(z))])
        };
        let crossings = BRIDGE_Z_COORDS
            .iter()
            .map(|&z| cruce("bridge", z))
            .chain(FORD_Z_COORDS.iter().map(|&z| cruce("ford", z)))
            .collect();
        let interior = INTERIOR_ITEMS
            .iter()
            .map(|k| (k.to_string(), Valor::Arreglo(Vec::new())))
            .collect();
        out.extend([
            ("seed".to_string(), n(self.ctx.seed)),
            ("mapId".to_string(), t("cocora")),
            ("landmarks".to_string(), Valor::Arreglo(landmarks)),
            ("mountainPeaks".to_string(), Valor::Arreglo(peaks)),
            (
                "trailSegments".to_string(),
                Valor::Arreglo(senderos().iter().map(|s| Valor::numeros(s)).collect()),
            ),
            ("riverCrossings".to_string(), Valor::Arreglo(crossings)),
            ("buildings".to_string(), Valor::Arreglo(Vec::new())),
            ("ruinedHouses".to_string(), Valor::Arreglo(Vec::new())),
            ("interiorItems".to_string(), Valor::Objeto(interior)),
            ("wildlifeSpawns".to_string(), self.ctx.fauna.valor()),
        ]);
        out.extend(
            self.props
                .listas()
                .into_iter()
                .map(|(k, v)| (format!("props.{k}"), v)),
        );
        out
    }

    /// Una línea `consulta`: las cinco consultas de un punto.
    fn consulta(&mut self, wx: f64, wy: f64, wz: f64) -> String {
        let f = self.piso_bajo(wx, wy, wz);
        let t = self.cima_solida(wx, wz);
        let a = self.en_agua(wx, wy, wz);
        let b = self.oculto_en_arbusto(wx, wz);
        let (sx, sy, sz, plano) = self.botin_seguro(wx, wy, wz);
        format!(
            "consulta {} {} {} = {} {} {} {} {} {} {} {}",
            hx(wx),
            hx(wy),
            hx(wz),
            hx(f),
            hx(t),
            flag(a),
            flag(b),
            hx(sx),
            hx(sy),
            hx(sz),
            flag(plano)
        )
    }

    /// `consultasMapa`: 50 consultas en el centro exacto de colisionadores al azar, 2.950 mezcladas (colisionadores,
    /// arbustos de sigilo, el río y puntos sueltos) y 500 de `getBlock`, con `createRNG(20261224)`.
    pub fn consultas(&mut self) -> Vec<String> {
        let mut rng = Mulberry32::new(20261224);
        let mut r = move || rng.next_f64();
        let mut lineas = Vec::with_capacity(3500);
        // Centro y cima de un colisionador al azar
        let al_azar = |m: &Mapa, r: f64| {
            let cols = m.ctx.colisiones.todos();
            let c = &cols[js::floor(r * cols.len() as f64) as usize];
            let (cx, cz) = match c.forma {
                Forma::Cilindro { x, z, .. } => (x, z),
                Forma::Caja {
                    min_x,
                    max_x,
                    min_z,
                    max_z,
                    ..
                } => ((min_x + max_x) / 2.0, (min_z + max_z) / 2.0),
            };
            (cx, cz, c.max_y())
        };
        for _ in 0..50 {
            let (cx, cz, max_y) = al_azar(self, r());
            lineas.push(self.consulta(cx, max_y - 0.5, cz));
        }
        for _ in 0..2950 {
            let t = r();
            // Los argumentos de consulta(…) se evalúan de izquierda a derecha: x, y, z
            let mut u = |a: f64, b: f64| a + (b - a) * r();
            let (x, y, z) = if t < 0.45 {
                let (cx, cz, max_y) = al_azar(self, u(0.0, 1.0));
                (cx + u(-2.0, 2.0), max_y + u(-1.5, 0.5), cz + u(-2.0, 2.0))
            } else if t < 0.6 {
                let lista = &self.props.stealth_bushes;
                let b = lista[js::floor(u(0.0, 1.0) * lista.len() as f64) as usize];
                (b.x + u(-1.6, 1.6), b.y + u(-0.5, 1.0), b.z + u(-1.6, 1.6))
            } else if t < 0.75 {
                let wz = u(-330.0, 330.0);
                let x = river_center_x(wz) + u(-25.0, 25.0);
                (x, u(9.0, 15.0), wz)
            } else {
                (u(-330.0, 330.0), u(-5.0, 80.0), u(-330.0, 330.0))
            };
            lineas.push(self.consulta(x, y, z));
        }
        for _ in 0..500 {
            let gx = js::floor(r() * 322.0) - 1.0;
            let gy = js::floor(r() * 4.0);
            let gz = js::floor(r() * 322.0) - 1.0;
            lineas.push(format!(
                "bloque {} {} {} = {}",
                gx as i64,
                gy as i64,
                gz as i64,
                self.bloque(gx, gy, gz)
            ));
        }
        lineas
    }

    /// Los SHA de cada sección y de `consultas`, y el hash del mapa entero (`hashMapa`).
    pub fn huella(&mut self) -> (BTreeMap<String, String>, String) {
        let mut shas: BTreeMap<String, String> = self
            .secciones()
            .into_iter()
            .map(|(k, v)| {
                let sha = sha_seccion(&v, &k);
                (k, sha)
            })
            .collect();
        let consultas = self.consultas();
        shas.insert("consultas".to_string(), sha_lineas(&consultas));
        let lineas: Vec<String> = shas.iter().map(|(k, s)| format!("{k} {s}")).collect();
        let total = sha_lineas(&lineas);
        (shas, total)
    }
}
