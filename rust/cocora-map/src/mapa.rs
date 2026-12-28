//! El mapa completo del Valle del Cocora: `generateMap(seed, 'cocora')` (`generateCocoraMapSteps` y `assembleMap` de
//! `shared/mapGen.js`), con sus datos y las consultas que agrega `assembleMap`. `huella` da el hash del mapa entero,
//! el mismo que `hashMapa` de `tools/rust/huellaValle.mjs`. Pruebas: `tests/mapa_paridad.rs`.

use crate::consultas::{
    bandera as flag, bloque_del_valle, en_agua_del_valle, hash_mapa, hx, ConsultasMapa,
};
use crate::contexto::Contexto;
use crate::espacial::{Forma, IndiceColisiones, RejillaExclusion};
use crate::estructuras::{self, altura_suelo, Estructuras};
use crate::huella::{AHuella, Valor};
use crate::plano::{self, pisos, SEMILLA_PLANO};
use crate::props::{self, Props};
use crate::rio::river_center_x;
use crate::terreno::senderos;
use crate::valle_datos::{
    Poi, BLOCK_AIR, BODEGA_RIO, BRIDGE_Z_COORDS, CASERIO_ESTE, FINCA_OCASO, FINCA_PALMA,
    FORD_Z_COORDS, LUMBER_CAMP, MIRADOR, MOUNTAIN_PEAKS, MOUNTAIN_RUINS, PUESTO_NORTE, PUESTO_SUR,
    SALENTO,
};
use cocora_math::{js, Mulberry32};
use std::collections::BTreeMap;

/// `landmarks`: los POIs en el orden de `buildTerrain`.
pub const LANDMARKS: [Poi; 10] = [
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

/// El mapa del Valle: el `ctx` (terreno, colisión, exclusión, arbustos, fauna y botín), las estructuras y los props.
#[derive(Clone, Debug)]
pub struct Mapa {
    pub ctx: Contexto,
    pub estructuras: Estructuras,
    pub props: Props,
}

impl Mapa {
    /// `generateMap(seed, 'cocora')`: el Valle o, con `FLAT_TEST_MAP_SEED`, el campo de pruebas.
    pub fn generar(seed: f64) -> Mapa {
        if seed == SEMILLA_PLANO {
            let (ctx, estructuras) = plano::construir(seed);
            return Mapa {
                ctx,
                estructuras,
                props: Props::default(),
            };
        }
        let mut ctx = Contexto::nuevo(seed, false);
        let estructuras = estructuras::construir(&mut ctx, &mut |_, _, _| {});
        let props = props::construir(&mut ctx, &estructuras);
        Mapa {
            ctx,
            estructuras,
            props,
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
        let lugar = |nombre: &str, x: f64, z: f64, radio: f64| {
            Valor::objeto([
                ("name", t(nombre)),
                ("x", n(x)),
                ("z", n(z)),
                ("radius", n(radio)),
            ])
        };
        let (mut peaks, mut trails, mut crossings) = (Vec::new(), Vec::new(), Vec::new());
        let landmarks = if self.ctx.plano {
            out.push(("kind".to_string(), t("flat")));
            pisos()
                .iter()
                .map(|p| lugar(p.nombre, p.x, p.z, p.radio))
                .collect()
        } else {
            peaks.extend(MOUNTAIN_PEAKS.iter().map(|p| {
                Valor::objeto([
                    ("name", t(p.name)),
                    ("x", n(p.x)),
                    ("z", n(p.z)),
                    ("radius", n(p.radius)),
                    ("addHeight", n(p.add_height)),
                ])
            }));
            trails.extend(senderos().iter().map(|s| Valor::numeros(s)));
            let cruce = |tipo: &str, z: f64| {
                Valor::objeto([("type", t(tipo)), ("x", n(river_center_x(z))), ("z", n(z))])
            };
            crossings.extend(BRIDGE_Z_COORDS.iter().map(|&z| cruce("bridge", z)));
            crossings.extend(FORD_Z_COORDS.iter().map(|&z| cruce("ford", z)));
            LANDMARKS
                .iter()
                .map(|p| lugar(p.name, p.x, p.z, p.radius))
                .collect()
        };
        let interior = INTERIOR_ITEMS
            .iter()
            .map(|k| (k.to_string(), Valor::Arreglo(Vec::new())))
            .collect();
        out.extend([
            ("seed".to_string(), n(self.ctx.seed)),
            (
                "salentoTown".to_string(),
                self.ctx
                    .salento_town
                    .as_ref()
                    .map_or(Valor::Nulo, |p| p.valor()),
            ),
            ("mapId".to_string(), t("cocora")),
            ("landmarks".to_string(), Valor::Arreglo(landmarks)),
            ("mountainPeaks".to_string(), Valor::Arreglo(peaks)),
            ("trailSegments".to_string(), Valor::Arreglo(trails)),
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
            } else if t < 0.6 && !self.props.stealth_bushes.is_empty() {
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
        let consultas = self.consultas();
        hash_mapa(self.secciones(), &consultas)
    }
}

impl ConsultasMapa for Mapa {
    fn colisiones(&mut self) -> &mut IndiceColisiones {
        &mut self.ctx.colisiones
    }

    fn arbustos(&self) -> &RejillaExclusion {
        &self.ctx.arbustos
    }

    /// `getGroundHeightAt`: terreno, puentes y edificaciones (`estructuras::altura_suelo`).
    fn suelo(&self, wx: f64, wz: f64, ref_y: Option<f64>) -> f64 {
        altura_suelo(&self.ctx, &self.estructuras, wx, wz, ref_y)
    }

    fn terreno(&self, wx: f64, wz: f64) -> f64 {
        self.ctx.altura(wx, wz)
    }

    /// `isInWater`: el campo de pruebas no tiene agua.
    fn en_agua(&self, wx: f64, wy: f64, wz: f64) -> bool {
        !self.ctx.plano && en_agua_del_valle(wx, wy, wz)
    }

    /// `getBlock`: en el campo de pruebas todo es aire.
    fn bloque(&self, gx: f64, gy: f64, gz: f64) -> u8 {
        if self.ctx.plano {
            BLOCK_AIR
        } else {
            bloque_del_valle(gx, gy, gz)
        }
    }
}
