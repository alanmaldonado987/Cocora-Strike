//! Los escenarios pequeños del modo Resurgimiento (`shared/map/scenarios/`): Pueblo atómico, Carguero y Castillo. Usan las
//! medidas del Valle (marco de 640 m) con su propia área, y se arman con `assembleScenario`: la misma forma de objeto
//! que el Valle, sin nada del Valle. `huella` da el hash del mapa entero, igual a `hashMapa` de
//! `tools/rust/huellaValle.mjs` sobre `seccionesEscenario` y `consultasEscenario` (`tools/rust/huellaEscenarios.mjs`).
//! Pruebas: `tests/escenarios_paridad.rs`.

pub mod barco;
pub mod base;
pub mod carguero;
pub mod castillo;
pub mod contenedores;
// Generado por tools/rust/hornearEscenarios.mjs: cargo fmt no lo toca, para que --comprobar siga al día
#[rustfmt::skip]
pub mod datos;
pub mod pueblo;

use crate::consultas::{bandera, hash_mapa, hx, ConsultasMapa};
use crate::contexto::Botin;
use crate::espacial::{Forma, IndiceColisiones, RejillaExclusion};
use crate::huella::{AHuella, Valor};
use crate::props::Props;
use crate::terreno::{superficie_en, V};
use base::{Area, Tormenta};
use cocora_math::{js, Mulberry32};
use std::collections::BTreeMap;

/// Un escenario.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum IdEscenario {
    Pueblo,
    Carguero,
    Castillo,
}

impl IdEscenario {
    /// Su `mapId` (`shared/maps.js`).
    pub fn map_id(self) -> &'static str {
        match self {
            IdEscenario::Pueblo => "pueblo_atomico",
            IdEscenario::Carguero => "carguero",
            IdEscenario::Castillo => "castillo_san_felipe",
        }
    }

    /// El escenario de un `mapId`.
    pub fn desde(map_id: &str) -> Option<IdEscenario> {
        match map_id {
            "pueblo_atomico" => Some(IdEscenario::Pueblo),
            "carguero" => Some(IdEscenario::Carguero),
            "castillo_san_felipe" => Some(IdEscenario::Castillo),
            _ => None,
        }
    }
}

/// De dónde salen `getGroundHeightAt` y `getTerrainHeightAt`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Suelo {
    /// Una llanura a esa altura (Pueblo atómico).
    Plano(f64),
    /// El barco del Carguero: `terrainAt` y `shipGround`.
    Barco,
    /// La rejilla fina del Castillo: `castilloTerrainAt`.
    Castillo,
}

/// Un escenario armado (`generateMap(seed, id)`).
#[derive(Clone, Debug)]
pub struct Escenario {
    pub id: IdEscenario,
    pub seed: f64,
    /// `heightGrid` (`Float32Array` de `V × V`).
    pub alturas: Vec<f32>,
    /// `surfaceGrid`
    pub superficies: Vec<u8>,
    pub colisiones: IndiceColisiones,
    pub exclusion: RejillaExclusion,
    /// `stealthBushGrid` (vacío: no hay arbustos de sigilo).
    pub arbustos: RejillaExclusion,
    /// `lootSpawns`
    pub botin: Vec<Botin>,
    /// `playBounds`
    pub area: Area,
    pub tormenta: Tormenta,
    pub(crate) suelo: Suelo,
    /// `doors` y `windows` (las del barco; vacías en el Pueblo).
    pub doors: Valor,
    pub windows: Valor,
    /// `windows`: id de cada ventana y su colisionador en `colisiones` (los saltos por la ventana la apagan un momento).
    pub ventanas: Vec<(String, usize)>,
    /// `doors`, `windows` y `containers` del barco con su colisionador, para la sala (vacías en el Pueblo).
    pub puertas: Vec<barco::PuertaBarco>,
    pub vidrios: Vec<barco::VentanaBarco>,
    pub contenedores: Vec<contenedores::Contenedor>,
    /// `spawnPoints`
    pub salidas: Vec<base::Salida>,
    /// `teamBases`: `[x, z]` de A y de B.
    pub bases: [[f64; 2]; 2],
    /// `teamSlots` de A y de B (`None` en el Pueblo: se calculan con `teamSpawnSlots`).
    pub puestos: Option<[Vec<base::Salida>; 2]>,
    /// `map.props`: vacías salvo las plantas del Castillo.
    pub props: Props,
    /// El suelo fino de rayos y bots (`map.collisionMesh`), solo en el Castillo.
    pub malla: Option<castillo::MallaSuelo>,
    /// Los datos propios del escenario que no dependen de los colisionadores (`groundHalf`, `spawnPoints`…).
    pub datos: Vec<(&'static str, Valor)>,
}

impl Escenario {
    /// `generateMap(seed, id)`.
    pub fn generar(id: IdEscenario, seed: f64) -> Escenario {
        match id {
            IdEscenario::Pueblo => pueblo::generar(seed),
            IdEscenario::Carguero => carguero::generar(seed),
            IdEscenario::Castillo => castillo::generar(seed),
        }
    }

    /// Las secciones de `seccionesEscenario`: las del mapa del Valle tal como las deja `assembleScenario` (vacías
    /// casi todas) y las del escenario.
    pub fn secciones(&self) -> Vec<(String, Valor)> {
        let vacio = || Valor::Arreglo(Vec::new());
        let mut out: Vec<(String, Valor)> = vec![
            ("seed".into(), Valor::Num(self.seed)),
            ("mapId".into(), Valor::Texto(self.id.map_id().into())),
            ("heightGrid".into(), Valor::tipado_f32(&self.alturas)),
            ("surfaceGrid".into(), Valor::tipado_u8(&self.superficies)),
            (
                "surfaceHeights".into(),
                Valor::tipado_u8(&vec![0u8; (V - 1) * (V - 1)]),
            ),
            ("lootSpawns".into(), self.botin.valor()),
            ("colliders".into(), self.colisiones.valor()),
            ("exclusion".into(), self.exclusion.valor()),
            ("playBounds".into(), self.area.valor()),
            ("stormStart".into(), self.tormenta.valor_inicio()),
            ("stormPhases".into(), self.tormenta.valor_fases()),
            ("doors".into(), self.doors.clone()),
            ("windows".into(), self.windows.clone()),
        ];
        for k in [
            "landmarks",
            "mountainPeaks",
            "trailSegments",
            "riverCrossings",
            "buildings",
            "eraStructures",
            "destructibleHouses",
            "ruinedHouses",
            "caves",
            "bridges",
            "ruins",
            "logPiles",
            "interiorItems",
            "wildlifeSpawns",
        ] {
            out.push((k.into(), vacio()));
        }
        for k in [
            "cocoraMonument",
            "helicopterWreck",
            "christmasTree",
            "blastCrater",
            "salentoTown",
        ] {
            out.push((k.into(), Valor::Nulo));
        }
        for (k, v) in self.props.listas() {
            out.push((format!("props.{k}"), v));
        }
        out.extend(self.datos.iter().map(|(k, v)| (k.to_string(), v.clone())));
        out
    }

    /// Una línea `consulta` de `consultasEscenario`.
    fn consulta(&mut self, wx: f64, wy: f64, wz: f64) -> String {
        let f = self.piso_bajo(wx, wy, wz);
        let t = self.cima_solida(wx, wz);
        let a = self.en_agua(wx, wy, wz);
        let m = self.oculto_en_arbusto(wx, wz);
        let (sx, sy, sz, plano) = self.botin_seguro(wx, wy, wz);
        let g = self.suelo(wx, wz, None);
        let h = self.terreno(wx, wz);
        let sup = superficie_en(&self.superficies, wx, wz);
        let pend = self.pendiente_terreno(wx, wz);
        let [nx, ny, nz] = self.normal_terreno(wx, wz);
        let hs = |v: &[f64]| v.iter().map(|&x| hx(x)).collect::<Vec<_>>().join(" ");
        format!(
            "consulta {} = {} {} {} {} {} {} {sup} {}",
            hs(&[wx, wy, wz]),
            hs(&[f, t]),
            bandera(a),
            bandera(m),
            hs(&[sx, sy, sz]),
            bandera(plano),
            hs(&[g, h]),
            hs(&[pend, nx, ny, nz]),
        )
    }

    /// `consultasEscenario`: 50 consultas en el centro exacto de colisionadores al azar, 2.950 cerca de
    /// colisionadores, en el área (con 3 m de más) y en todo el marco, 100 de `clampStormCenter` y 500 de
    /// `getBlock`, con `createRNG(20261225)`.
    pub fn consultas(&mut self) -> Vec<String> {
        let mut rng = Mulberry32::new(20261225);
        let mut r = move || rng.next_f64();
        let mut lineas = Vec::with_capacity(3600);
        let al_azar = |e: &Escenario, r: f64| {
            let cols = e.colisiones.todos();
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
        let b = self.area;
        for _ in 0..2950 {
            let t = r();
            let mut u = |a: f64, b: f64| a + (b - a) * r();
            let (x, y, z) = if t < 0.5 {
                let (cx, cz, max_y) = al_azar(self, u(0.0, 1.0));
                (cx + u(-2.0, 2.0), max_y + u(-1.5, 0.5), cz + u(-2.0, 2.0))
            } else if t < 0.85 {
                (
                    u(b.min_x - 3.0, b.max_x + 3.0),
                    u(0.0, 40.0),
                    u(b.min_z - 3.0, b.max_z + 3.0),
                )
            } else {
                (u(-330.0, 330.0), u(-5.0, 80.0), u(-330.0, 330.0))
            };
            lineas.push(self.consulta(x, y, z));
        }
        for _ in 0..100 {
            let mut u = |a: f64, b: f64| a + (b - a) * r();
            let x = u(-120.0, 120.0);
            let z = u(-120.0, 120.0);
            let (sx, sz) = self.tormenta.clamp_centro(x, z);
            lineas.push(format!(
                "tormenta {} {} = {} {}",
                hx(x),
                hx(z),
                hx(sx),
                hx(sz)
            ));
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

    /// Los SHA de cada sección y de `consultas`, y el hash del mapa entero.
    pub fn huella(&mut self) -> (BTreeMap<String, String>, String) {
        let consultas = self.consultas();
        hash_mapa(self.secciones(), &consultas)
    }
}

impl ConsultasMapa for Escenario {
    fn colisiones(&mut self) -> &mut IndiceColisiones {
        &mut self.colisiones
    }

    fn arbustos(&self) -> &RejillaExclusion {
        &self.arbustos
    }

    /// `getGroundHeightAt`: sin edificaciones ni puentes, el terreno; en el barco, `shipGround`.
    fn suelo(&self, wx: f64, wz: f64, ref_y: Option<f64>) -> f64 {
        match self.suelo {
            Suelo::Plano(y) => y,
            Suelo::Barco => carguero::suelo(wx, wz, ref_y),
            Suelo::Castillo => castillo::terreno(wx, wz),
        }
    }

    /// `getTerrainHeightAt`
    fn terreno(&self, wx: f64, wz: f64) -> f64 {
        match self.suelo {
            Suelo::Plano(y) => y,
            Suelo::Barco => carguero::terreno(wx, wz),
            Suelo::Castillo => castillo::terreno(wx, wz),
        }
    }
}
