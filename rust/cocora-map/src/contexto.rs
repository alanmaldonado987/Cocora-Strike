//! El `ctx` de JS al salir de `buildTerrain` (`shared/map/terrain.js`), con lo que usan las estructuras: la malla, la
//! rejilla de exclusión (ya con los senderos), el índice de colisionadores, el botín y `surfaceHeights`.
//!
//! Todo cambio pasa por aquí para que la traza (si se pidió) lleve las mismas líneas que
//! `tools/rust/vectoresValle.mjs estructuras` y `props`: `caja`, `cilindro`, `nivelar`, `exclusion`, `botin`,
//! `arbusto` y `fauna`, con los números como los 64 bits del double en hexadecimal.

use crate::ayudantes::cajas_orientadas;
use crate::espacial::{IndiceColisiones, RejillaExclusion};
use crate::estructuras::epoca::poi;
use crate::huella::{AHuella, Valor};
use crate::plano::poi_del_barrio;
use crate::terreno::{senderos, Terreno};
use crate::valle_datos::{Poi, GRID_SIZE};
use cocora_math::js;

/// Un punto de `lootSpawns`.
#[derive(Clone, Debug, PartialEq)]
pub struct Botin {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub preferred_type: Option<&'static str>,
    pub on_flat_structure: bool,
}

impl AHuella for Botin {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("x", Valor::Num(self.x)),
            ("y", Valor::Num(self.y)),
            ("z", Valor::Num(self.z)),
            (
                "preferredType",
                self.preferred_type
                    .map_or(Valor::Nulo, |t| Valor::Texto(t.to_string())),
            ),
            ("onFlatStructure", Valor::Bool(self.on_flat_structure)),
        ])
    }
}

/// Un animal de `wildlifeSpawns`.
#[derive(Clone, Debug, PartialEq)]
pub struct Fauna {
    pub species: &'static str,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl AHuella for Fauna {
    fn valor(&self) -> Valor {
        Valor::objeto([
            ("species", Valor::Texto(self.species.to_string())),
            ("x", Valor::Num(self.x)),
            ("y", Valor::Num(self.y)),
            ("z", Valor::Num(self.z)),
        ])
    }
}

/// Estado compartido de la generación del Valle.
#[derive(Clone, Debug)]
pub struct Contexto {
    pub seed: f64,
    pub terreno: Terreno,
    /// `surfaceHeights` (`GRID_SIZE²`, en ceros hasta la pasada final de las estructuras).
    pub surface_heights: Vec<u8>,
    pub colisiones: IndiceColisiones,
    pub exclusion: RejillaExclusion,
    pub botin: Vec<Botin>,
    /// `stealthBushGrid`: los arbustos de sigilo (celdas de 6 m).
    pub arbustos: RejillaExclusion,
    /// `wildlifeSpawns`.
    pub fauna: Vec<Fauna>,
    /// El campo de pruebas (`plano.rs`): suelo plano que no se nivela, sin agua ni puntos de interés del Valle.
    pub plano: bool,
    /// Las parcelas de café, mientras se reparten los props (`None` fuera de ahí).
    pub cultivos: Option<crate::parcelas::Cultivos>,
    /// `ctx.salentoTown`: la calle del pueblo (solo el Valle).
    pub salento_town: Option<crate::estructuras::salento::Pueblo>,
    /// Traza de mutaciones, si se pidió.
    pub traza: Option<Vec<String>>,
}

fn hx(x: f64) -> String {
    format!("{:016x}", x.to_bits())
}

fn hexs(v: &[f64]) -> String {
    v.iter().map(|&x| hx(x)).collect::<Vec<_>>().join(" ")
}

impl Contexto {
    /// `{ seed, ...buildTerrain(seed) }`.
    pub fn nuevo(seed: f64, con_traza: bool) -> Contexto {
        let mut exclusion = RejillaExclusion::nueva(8.0);
        for [ax, az, bx, bz] in senderos() {
            let steps = js::ceil(js::hypot(&[bx - ax, bz - az]) / 3.2);
            let mut i = 0.0;
            while i <= steps {
                let t = i / steps;
                exclusion.registrar(ax + (bx - ax) * t, az + (bz - az) * t, 3.2);
                i += 1.0;
            }
        }
        let g = GRID_SIZE as usize;
        Contexto {
            seed,
            terreno: Terreno::generar(seed),
            surface_heights: vec![0; g * g],
            colisiones: IndiceColisiones::nuevo(10.0, 2.0),
            exclusion,
            botin: Vec::new(),
            arbustos: RejillaExclusion::nueva(6.0),
            fauna: Vec::new(),
            plano: false,
            cultivos: None,
            salento_town: None,
            traza: con_traza.then(Vec::new),
        }
    }

    /// El `ctx` del campo de pruebas (`buildFlatTestMapSteps`): todo a la altura `suelo`, sin senderos.
    pub fn plano(seed: f64, suelo: f64) -> Contexto {
        let g = GRID_SIZE as usize;
        Contexto {
            seed,
            terreno: Terreno::plano(suelo),
            surface_heights: vec![suelo as u8; g * g],
            colisiones: IndiceColisiones::nuevo(10.0, 2.0),
            exclusion: RejillaExclusion::nueva(8.0),
            botin: Vec::new(),
            arbustos: RejillaExclusion::nueva(6.0),
            fauna: Vec::new(),
            plano: true,
            cultivos: None,
            salento_town: None,
            traza: None,
        }
    }

    /// `ctx[poiKey]`: un punto de interés del Valle o, en el campo de pruebas, del barrio.
    pub(crate) fn poi(&self, clave: &str) -> Option<Poi> {
        if self.plano {
            poi_del_barrio(clave)
        } else {
            poi(clave)
        }
    }

    fn anotar(&mut self, linea: impl FnOnce() -> String) {
        if let Some(t) = &mut self.traza {
            t.push(linea());
        }
    }

    /// `getTerrainHeightAt`.
    pub fn altura(&self, wx: f64, wz: f64) -> f64 {
        self.terreno.altura(wx, wz)
    }

    /// `levelRectPlatform` (en el campo de pruebas no hay nada que nivelar).
    #[allow(clippy::too_many_arguments)]
    pub fn nivelar(
        &mut self,
        cx: f64,
        cz: f64,
        half_w: f64,
        half_d: f64,
        target_y: f64,
        blend_margin: f64,
        raise_only: bool,
        surf_override: Option<u8>,
    ) {
        if self.plano {
            return;
        }
        self.anotar(|| {
            let surf = surf_override.map_or(-1, i32::from);
            let nums = hexs(&[cx, cz, half_w, half_d, target_y, blend_margin]);
            format!("nivelar {nums} {} {surf}", u8::from(raise_only))
        });
        self.terreno.nivelar_plataforma(
            cx,
            cz,
            half_w,
            half_d,
            target_y,
            blend_margin,
            raise_only,
            surf_override,
        );
    }

    /// `exclusion.register`.
    pub fn excluir(&mut self, x: f64, z: f64, r: f64) {
        self.anotar(|| format!("exclusion {}", hexs(&[x, z, r])));
        if let Some(c) = self.cultivos.as_mut() {
            c.reservar(x, z, r);
        }
        self.exclusion.registrar(x, z, r);
    }

    /// `stealthBushGrid.register`.
    pub fn arbusto(&mut self, x: f64, z: f64, r: f64) {
        // (dentro de una parcela de café no hay arbusto de sigilo)
        if self.cultivos.is_some() && crate::parcelas::en_parcela(x, z) {
            return;
        }
        self.anotar(|| format!("arbusto {}", hexs(&[x, z, r])));
        self.arbustos.registrar(x, z, r);
    }

    /// `wildlifeSpawns.push`.
    pub fn animal(&mut self, species: &'static str, x: f64, y: f64, z: f64) {
        self.anotar(|| format!("fauna {species} {}", hexs(&[x, y, z])));
        self.fauna.push(Fauna { species, x, y, z });
    }

    /// `colliders.addBox`.
    #[allow(clippy::too_many_arguments)]
    pub fn caja(
        &mut self,
        min_x: f64,
        max_x: f64,
        min_y: f64,
        max_y: f64,
        min_z: f64,
        max_z: f64,
        walkable_top: bool,
        tag: &'static str,
        meta: Option<usize>,
        fine: bool,
    ) -> usize {
        // Lo de un objeto que cayó en una parcela no choca (usize::MAX: nadie usa ese id)
        if self
            .cultivos
            .as_ref()
            .is_some_and(|c| c.junto_al_fantasma((min_x + max_x) / 2.0, (min_z + max_z) / 2.0))
        {
            return usize::MAX;
        }
        self.anotar(|| {
            let nums = hexs(&[min_x, max_x, min_y, max_y, min_z, max_z]);
            format!(
                "caja {tag} {nums} {} {}",
                u8::from(walkable_top),
                u8::from(fine)
            )
        });
        self.colisiones.agregar_caja(
            min_x,
            max_x,
            min_y,
            max_y,
            min_z,
            max_z,
            walkable_top,
            tag,
            meta,
            fine,
        )
    }

    /// `colliders.addCylinder`.
    #[allow(clippy::too_many_arguments)]
    pub fn cilindro(
        &mut self,
        x: f64,
        z: f64,
        r: f64,
        min_y: f64,
        max_y: f64,
        tag: &'static str,
        meta: Option<usize>,
    ) -> usize {
        // Lo de un objeto que cayó en una parcela no choca (usize::MAX: nadie usa ese id)
        if self
            .cultivos
            .as_ref()
            .is_some_and(|c| c.junto_al_fantasma(x, z))
        {
            return usize::MAX;
        }
        self.anotar(|| format!("cilindro {tag} {}", hexs(&[x, z, r, min_y, max_y])));
        self.colisiones
            .agregar_cilindro(x, z, r, min_y, max_y, tag, meta)
    }

    /// `addLootSpawn`.
    pub fn agregar_botin(
        &mut self,
        x: f64,
        y: f64,
        z: f64,
        tipo: Option<&'static str>,
        plano: bool,
    ) {
        self.anotar(|| {
            format!(
                "botin {} {} {}",
                hexs(&[x, y, z]),
                tipo.unwrap_or("-"),
                u8::from(plano)
            )
        });
        self.botin.push(Botin {
            x,
            y,
            z,
            preferred_type: tipo,
            on_flat_structure: plano,
        });
    }

    /// `addOrientedBox`: las AABB de un rectángulo orientado (sin `meta`, en la rejilla general). Devuelve sus ids.
    #[allow(clippy::too_many_arguments)]
    pub fn caja_orientada(
        &mut self,
        cx: f64,
        cz: f64,
        half_x: f64,
        half_z: f64,
        yaw: f64,
        min_y: f64,
        max_y: f64,
        walkable_top: bool,
        tag: &'static str,
    ) -> Vec<usize> {
        cajas_orientadas(cx, cz, half_x, half_z, yaw)
            .into_iter()
            .map(|[x0, x1, z0, z1]| {
                self.caja(x0, x1, min_y, max_y, z0, z1, walkable_top, tag, None, false)
            })
            .collect()
    }
}
