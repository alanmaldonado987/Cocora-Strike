//! El mapa de la Zona Sur como lo arma `generateMaleconMap(seed, 'malecon_sur')` de `shared/map/maleconMap.js`, sin
//! colisionadores (fase 1d-2b-1): suelo, agua, superficie, orilla, corriente, rejillas, puente levadizo, lugares, botín y
//! vehículos. Los colisionadores y las piezas móviles son de la 1d-2b-2, que reusa este suelo.

use super::contexto::{ContextoSur, ZonaAleta};
use super::datos::constantes_sur;
use super::levadizo::{ordenar, EstadoLevadizo, MandoLevadizo, Orden};
use super::trazado::{corrimiento_orilla, franjas, orilla_off, parche_orilla};
use super::zonas::{botin_bodegas, caseta_levadizo, pose_parqueo, reubicar, Arena};
use crate::consultas::{bandera as flag, hash_mapa, hx};
use crate::huella::Valor;
use crate::malecon::corredor::{a_corredor, a_mundo, perfil_cz, velocidad_corriente};
use crate::malecon::datos::{campo, datos_malecon, lista, num, numeros, texto, SectorDatos};
use crate::malecon::sector::{alturas_de_superficie, LOOT_HINTS};
use cocora_math::{js, Mulberry32};
use std::collections::BTreeMap;
use std::f64::consts::FRAC_1_SQRT_2 as S;

/// `riverEdgeProfile || [[-250, -28], [0, -26], [250, -26]]`
const BORDE_POR_DEFECTO: [[f64; 2]; 3] = [[-250.0, -28.0], [0.0, -26.0], [250.0, -26.0]];

/// Puntos no finitos de las líneas `limite` (`LIMITES` de `tools/rust/huellaMalecon.mjs`).
const LIMITES: [[f64; 3]; 9] = [
    [f64::NAN, 0.0, 0.0],
    [0.0, 0.0, f64::NAN],
    [0.0, f64::NAN, 0.0],
    [f64::INFINITY, 0.0, 0.0],
    [f64::NEG_INFINITY, 0.0, 5.0],
    [0.0, 0.0, f64::INFINITY],
    [5.0, f64::NEG_INFINITY, 5.0],
    [-0.0, -0.0, -0.0],
    [f64::NAN, f64::NAN, f64::NAN],
];

/// `PASOS_PUENTE` de `tools/rust/geometriaSur.mjs`: reloj y orden de cada paso de la secuencia del levadizo.
pub(crate) const PASOS_PUENTE: [(f64, Option<&str>); 42] = [
    (0.0, None),
    (5.0, Some("raise")),
    (8.0, None),
    (11.0, None),
    (14.0, None),
    (19.0, None),
    (30.0, None),
    (49.0, None),
    (55.0, None),
    (57.0, None),
    (60.0, Some("raise")),
    (61.0, Some("lower")),
    (62.0, Some("lower")),
    (70.0, Some("raise")),
    (72.0, Some("lower")),
    (80.0, Some("toggle")),
    (83.0, Some("toggle")),
    (90.0, Some("toggle")),
    (95.0, Some("toggle")),
    (40.0, None),
    (200.0, None),
    (200.0, Some("raise")),
    (199.0, None),
    (207.0, Some("toggle")),
    (209.0, None),
    (210.0, Some("toggle")),
    (215.0, None),
    (230.0, Some("raise")),
    (240.0, None),
    (262.0, Some("toggle")),
    (263.0, Some("raise")),
    (264.0, Some("lower")),
    (264.5, Some("raise")),
    (300.0, None),
    (300.0, Some("raise")),
    (310.0, Some("toggle")),
    (312.0, Some("lower")),
    (320.0, Some("raise")),
    (322.0, Some("raise")),
    (340.0, None),
    (345.0, Some("lower")),
    (1e9, None),
];

/// `lineaEstado(st)` de `tools/rust/geometriaSur.mjs`: fase, ángulo, inicio y fin de la fase, barreras y paso.
pub(crate) fn linea_estado(st: &EstadoLevadizo) -> String {
    format!(
        "{} {} {} {} {} {}",
        st.fase.texto(),
        hx(st.angle),
        hx(st.since),
        hx(st.ends_at),
        flag(st.barriers_down),
        flag(st.passable)
    )
}

/// Un punto de botín (`lootSpawns`).
#[derive(Debug, Clone)]
struct Botin {
    x: f64,
    y: f64,
    z: f64,
    hint: &'static str,
    high: bool,
}

/// El suelo de la Zona Sur.
#[derive(Debug, Clone)]
pub struct SueloSur {
    seed: f64,
    datos: &'static SectorDatos,
    ctx: ContextoSur,
    arena: Arena,
    borde: Vec<[f64; 2]>,
    landmarks: Vec<Valor>,
    botin: Vec<Botin>,
    vehiculos: Vec<Valor>,
    alturas: Vec<f32>,
    superficies: Vec<u8>,
    world_half: f64,
    water_y: f64,
    river_bed_y: f64,
}

/// `Number(x.toFixed(2))`
fn fijo2(x: f64) -> f64 {
    js::to_fixed(x, 2)
}

/// `{ name, x, z, radius }` de un lugar en (cx, off) del corredor.
fn lugar(perfil: &[[f64; 2]], nombre: &str, cx: f64, off: f64, radio: f64) -> Valor {
    let (x, z) = a_mundo(cx, perfil_cz(perfil, cx) + off);
    Valor::objeto([
        ("name", Valor::Texto(nombre.into())),
        ("x", Valor::Num(fijo2(x))),
        ("z", Valor::Num(fijo2(z))),
        ("radius", Valor::Num(radio)),
    ])
}

/// 5. Los lugares del trazado propio (`landmarks` del Sur).
fn lugares(perfil: &[[f64; 2]]) -> Vec<Valor> {
    let s = constantes_sur();
    let plaza = s.crudo("SOUTH_PLAZA");
    let mut out = vec![
        lugar(perfil, "Glorieta Calle 72", s.calle72_cx, 0.0, 24.0),
        lugar(perfil, "Puente Caño La Campiña", s.canos[0].cx, 0.0, 22.0),
        lugar(perfil, "Puente Levadizo", s.canos[1].cx, 0.0, 22.0),
        lugar(
            perfil,
            "Aleta del Tiburón",
            s.aleta.cx,
            s.aleta.cz_off,
            34.0,
        ),
    ];
    for m in lista(campo(plaza, "moved")) {
        let to = numeros(campo(m, "to"));
        let half = numeros(campo(m, "half"));
        out.push(lugar(
            perfil,
            &texto(m, "name"),
            to[0],
            to[1],
            js::max(half[0], half[1]),
        ));
    }
    let kiosks = lista(campo(plaza, "kiosks"));
    let cx = (num(&kiosks[0], "cx0") + num(&kiosks[3], "cx1")) / 2.0;
    out.push(lugar(perfil, "Locales del Malecón", cx, -44.0, 18.0));
    out
}

/// Los vehículos del GLB fuera de caños y bodegas, y los dos carros del parqueadero.
fn vehiculos(datos: &SectorDatos, perfil: &[[f64; 2]]) -> Vec<Valor> {
    let mut out: Vec<Valor> = datos
        .vehicle_spawns
        .iter()
        .map(|v| {
            let [x, z] = reubicar(perfil, num(v, "x"), num(v, "z"));
            // `{ ...v, x, z }`: las claves quedan donde estaban
            let Valor::Objeto(pares) = v else {
                panic!("malecon.bin: vehicleSpawns trae algo que no es objeto")
            };
            Valor::Objeto(
                pares
                    .iter()
                    .map(|(k, val)| match k.as_str() {
                        "x" => (k.clone(), Valor::Num(fijo2(x))),
                        "z" => (k.clone(), Valor::Num(fijo2(z))),
                        _ => (k.clone(), val.clone()),
                    })
                    .collect(),
            )
        })
        .collect();
    for (tipo, puesto) in [("taxi_co", 2), ("spark_gt", 8)] {
        let p = pose_parqueo(perfil, puesto);
        out.push(Valor::objeto([
            ("type", Valor::Texto(tipo.into())),
            ("x", Valor::Num(fijo2(p.x))),
            ("z", Valor::Num(fijo2(p.z))),
            ("heading", Valor::Num(js::to_fixed(p.heading, 4))),
        ]));
    }
    out
}

impl SueloSur {
    /// `generateMaleconMap(seed, 'malecon_sur')`, sin colisionadores.
    pub fn generar(seed: f64) -> SueloSur {
        let d = datos_malecon();
        let datos = &d.sur;
        let perfil = &datos.road_profile;
        // `((seed || DEFAULT_MAP_SEED) ^ 0x534f5554) >>> 0`
        let base = if seed == 0.0 || seed.is_nan() {
            d.default_seed
        } else {
            seed
        };
        let mut rng = Mulberry32::new((js::to_int32(base) ^ 0x534f5554) as u32);

        // 6. Botín a lo largo del paseo, fuera de caños, tablero y Aleta; y dentro de las bodegas
        let span_cx = 210.0;
        let mut botin = Vec::with_capacity(86);
        let pista = |rng: &mut Mulberry32| {
            LOOT_HINTS[js::floor(rng.next_f64() * LOOT_HINTS.len() as f64) as usize]
        };
        for i in 0..64 {
            let cx =
                -span_cx + (f64::from(i) / 63.0) * (span_cx * 2.0) + (rng.next_f64() - 0.5) * 8.0;
            let cz = -22.0 + rng.next_f64() * 26.0;
            let wx = fijo2((cx - cz) * S);
            let wz = fijo2((cx + cz) * S);
            let hint = pista(&mut rng);
            let [lx, lz] = reubicar(perfil, wx, wz);
            botin.push(Botin {
                x: fijo2(lx),
                y: datos.walkable_y + 0.04,
                z: fijo2(lz),
                hint,
                high: i % 5 == 0,
            });
        }
        for (i, [x, z]) in botin_bodegas(perfil).into_iter().enumerate() {
            let hint = pista(&mut rng);
            botin.push(Botin {
                x: fijo2(x),
                y: 0.32,
                z: fijo2(z),
                hint,
                high: i % 3 == 0,
            });
        }

        let borde = if datos.river_edge_profile.is_empty() {
            BORDE_POR_DEFECTO.to_vec()
        } else {
            datos.river_edge_profile.clone()
        };
        let mut s = SueloSur {
            seed,
            datos,
            ctx: ContextoSur::new(perfil),
            arena: Arena::new(perfil),
            borde,
            landmarks: lugares(perfil),
            botin,
            vehiculos: vehiculos(datos, perfil),
            alturas: Vec::new(),
            superficies: Vec::new(),
            world_half: datos.world_half,
            water_y: datos.water_y,
            river_bed_y: datos.water_y - 2.6,
        };
        s.rejillas(d.grid_size);
        s
    }

    /// 7. `heightGrid` y `surfaceGrid` sobre ±`worldHalf` (con el reloj y el mando en su estado inicial).
    fn rejillas(&mut self, grid_size: f64) {
        let d = datos_malecon();
        let n = grid_size as usize + 1;
        let span = self.world_half * 2.0;
        // (asignar `undefined` a un Uint8Array guarda 0)
        let sup = |nombre| d.surface(nombre).unwrap_or(0);
        let (agua, cobble, trail, pasto) = (
            sup("WATER_BED"),
            sup("TOWN_COBBLESTONE"),
            sup("DIRT_TRAIL"),
            sup("GRASS"),
        );
        self.alturas = vec![0.0; n * n];
        self.superficies = vec![0; n * n];
        for vz in 0..n {
            let wz = (vz as f64 - grid_size / 2.0) * (span / grid_size);
            for vx in 0..n {
                let wx = (vx as f64 - grid_size / 2.0) * (span / grid_size);
                let (cx, cz) = a_corredor(wx, wz);
                let (h, s) = if self.rio_en(cx, cz, 0.35) || self.agua_o_tablero(cx, cz) {
                    (self.river_bed_y, agua)
                } else if cz < 10.0 {
                    (self.datos.walkable_y, cobble)
                } else if cz < 24.0 {
                    (0.25, trail)
                } else {
                    (0.2, pasto)
                };
                self.alturas[vz * n + vx] = h as f32;
                self.superficies[vz * n + vx] = s;
            }
        }
    }

    /// `south.canalWaterAt(cx, cz) || south.canalUnderDeck(cx, cz)`
    fn agua_o_tablero(&self, cx: f64, cz: f64) -> bool {
        self.ctx.agua_cano(cx, cz).is_some() || self.ctx.cano_bajo_tablero(cx, cz).is_some()
    }

    /// `getRiverEdgeCz(cx)`: la orilla real donde la hay; si no, el borde del GLB corrido por el malecón ensanchado.
    pub fn borde_rio(&self, cx: f64) -> f64 {
        if let Some(orilla) = orilla_off(cx) {
            return perfil_cz(&self.ctx.perfil, cx) + orilla;
        }
        // (`riverWallCz('south', cx)` es null: la Zona Sur no tiene muro)
        let shift = corrimiento_orilla(cx);
        let e = &self.borde;
        if cx <= e[0][0] {
            return e[0][1] - shift;
        }
        let last = e[e.len() - 1];
        if cx >= last[0] {
            return last[1] - shift;
        }
        for i in 0..e.len() - 1 {
            let (a, b) = (e[i], e[i + 1]);
            if cx >= a[0] && cx <= b[0] {
                let t = (cx - a[0]) / js::max(1e-4, b[0] - a[0]);
                return a[1] + (b[1] - a[1]) * t - shift;
            }
        }
        -26.0 - shift
    }

    /// `riverAt(cx, cz, pad)`: más allá del borde (con NaN, sí), salvo el césped rodeado de río.
    fn rio_en(&self, cx: f64, cz: f64, pad: f64) -> bool {
        if cz >= self.borde_rio(cx) - pad {
            return false;
        }
        !parche_orilla(cx, cz - perfil_cz(&self.ctx.perfil, cx))
    }

    /// `getTerrainHeightAt(wx, wz)`
    pub fn terreno(&self, wx: f64, wz: f64) -> f64 {
        let s = constantes_sur();
        let (cx, cz) = a_corredor(wx, wz);
        // (`waterBoxes` del Sur es vacío)
        if self.rio_en(cx, cz, 0.25) || self.agua_o_tablero(cx, cz) {
            return self.river_bed_y;
        }
        if let Some(cima) = self.arena.cima(wx, wz) {
            return cima;
        }
        match self.ctx.zona_aleta(cx, cz) {
            Some(ZonaAleta::Plaza) => return s.aleta.plaza_top,
            Some(ZonaAleta::Anillo) => return s.aleta.ring_top,
            Some(ZonaAleta::Anden) => return s.aleta.walk_top,
            None => {}
        }
        let r_cz = perfil_cz(&self.ctx.perfil, cx);
        if cz < r_cz - 7.0 {
            if cx < s.fin_paseo {
                return 0.08;
            }
            return if cz < r_cz + franjas(cx).rail_center - 0.4 {
                0.08
            } else {
                0.32
            };
        }
        if cz > r_cz + 7.0 {
            let [lx, lz] = self.ctx.marco.a_local(cx, cz);
            let a = s.brazo72;
            if lz <= a.road_end_lz {
                if js::abs(lx) <= a.road_half {
                    return 0.25;
                }
                if js::abs(lx) <= a.road_half + a.walk_width {
                    return 0.31;
                }
            }
        }
        if cz <= r_cz + 7.1 {
            return 0.25;
        }
        if cz <= r_cz + 10.3 {
            return 0.31;
        }
        0.08
    }

    /// `isInWater(wx, wy, wz)`: con `wy` NaN, JS no sale en el primer `if`.
    pub fn en_agua(&self, wx: f64, wy: f64, wz: f64) -> bool {
        if wy > self.water_y + 0.5 {
            return false;
        }
        let (cx, cz) = a_corredor(wx, wz);
        self.rio_en(cx, cz, 0.35) || self.agua_o_tablero(cx, cz)
    }

    /// `getSurfaceAt(wx, wz)`: `None` es `undefined` (`SURFACE.WATER_BED` y `SURFACE.GRASS` no existen).
    pub fn superficie(&self, wx: f64, wz: f64) -> Option<u8> {
        let d = datos_malecon();
        let (cx, cz) = a_corredor(wx, wz);
        if self.rio_en(cx, cz, 0.35) || self.ctx.agua_cano(cx, cz).is_some() {
            d.surface("WATER_BED")
        } else if self.arena.es_arena(wx, wz) {
            d.surface("RIVER_SAND")
        } else if cz < 10.0 {
            d.surface("TOWN_COBBLESTONE")
        } else if cz < 24.0 {
            d.surface("DIRT_TRAIL")
        } else {
            d.surface("GRASS")
        }
    }

    /// `riverFlowDir || [-SQRT1_2, 0, -SQRT1_2]`
    fn flujo(&self) -> [f64; 3] {
        self.datos.river_flow_dir.unwrap_or([-S, 0.0, -S])
    }

    /// `getWaterFlowAt(wx, wz, out)`: la corriente (m/s) en x y z.
    pub fn corriente(&self, wx: f64, wz: f64) -> (f64, f64) {
        let (cx, cz) = a_corredor(wx, wz);
        if self.rio_en(cx, cz, 0.35) {
            let fd = self.flujo();
            let v = velocidad_corriente(self.borde_rio(cx) - cz);
            (fd[0] * v, fd[2] * v)
        } else {
            // caño: hacia el río
            let v = velocidad_corriente(f64::NAN);
            (S * v, -S * v)
        }
    }

    /// `commandBascule(southContext.bascule, reloj, orden)`
    pub fn ordenar_levadizo(&mut self, reloj: f64, orden: Orden) -> bool {
        ordenar(&mut self.ctx.mando, reloj, orden)
    }

    /// `Object.assign(southContext.bascule, { phase, since, from })`: el mando que decidió el servidor (el cliente lo
    /// copia así, `maleconLoader.js`). El puente se mueve con el siguiente `mover_reloj`; el suelo lo ve de una vez.
    pub fn poner_mando(&mut self, mando: MandoLevadizo) {
        self.ctx.mando = mando;
    }

    /// Solo el reloj del contexto. `updateSouthClock(sec)` entero, con las barandas y las piezas móviles, es
    /// `Sector::mover_reloj`.
    pub fn mover_reloj(&mut self, t: f64) {
        self.ctx.clock = t;
    }

    /// El contexto de la Zona Sur.
    pub fn contexto(&self) -> &ContextoSur {
        &self.ctx
    }

    /// `southContext.bascule = createBasculeControl()`
    pub(crate) fn reiniciar_mando(&mut self) {
        self.ctx.mando = MandoLevadizo::default();
    }

    /// Las secciones de `SECCIONES_SUELO_SUR` (`tools/rust/huellaMalecon.mjs`).
    pub fn secciones(&self) -> Vec<(String, Valor)> {
        let botin = self.botin.iter().map(|b| {
            Valor::objeto([
                ("x", Valor::Num(b.x)),
                ("y", Valor::Num(b.y)),
                ("z", Valor::Num(b.z)),
                ("hint", Valor::Texto(b.hint.into())),
                ("isHighTier", Valor::Bool(b.high)),
            ])
        });
        let caseta = caseta_levadizo(&self.ctx.perfil).map_or(Valor::Nulo, |c| {
            Valor::objeto([
                ("cx", Valor::Num(c.cx)),
                ("off", Valor::Num(c.off)),
                ("x", Valor::Num(c.x)),
                ("z", Valor::Num(c.z)),
                ("hl", Valor::Num(c.hl)),
                ("hw", Valor::Num(c.hw)),
                ("h", Valor::Num(c.h)),
                ("hx", Valor::Num(c.hx)),
                ("hz", Valor::Num(c.hz)),
            ])
        });
        vec![
            ("mapId".into(), Valor::Texto("malecon_sur".into())),
            ("sectorKey".into(), Valor::Texto(self.datos.clave.clone())),
            ("worldHalf".into(), Valor::Num(self.world_half)),
            ("seed".into(), Valor::Num(self.seed)),
            ("heightGrid".into(), Valor::tipado_f32(&self.alturas)),
            ("surfaceGrid".into(), Valor::tipado_u8(&self.superficies)),
            ("surfaceHeights".into(), alturas_de_superficie(self.water_y)),
            ("landmarks".into(), Valor::Arreglo(self.landmarks.clone())),
            ("lootSpawns".into(), Valor::Arreglo(botin.collect())),
            (
                "vehicleSpawns".into(),
                Valor::Arreglo(self.vehiculos.clone()),
            ),
            ("playerSpawn".into(), self.datos.player_spawn.clone()),
            ("waterLevel".into(), Valor::Num(self.water_y)),
            ("riverFlowDir".into(), Valor::numeros(&self.flujo())),
            ("riverCurrentSpeed".into(), Valor::Num(3.5)),
            ("southContext".into(), self.ctx.valor()),
            ("basculeCabinWorld".into(), caseta),
        ]
    }

    /// Una línea `suelo` (`consultasSueloSur` de `tools/rust/huellaMalecon.mjs`).
    fn suelo(&self, wx: f64, wy: f64, wz: f64) -> String {
        let (cx, _) = a_corredor(wx, wz);
        let (fx, fz) = self.corriente(wx, wz);
        let sup = self
            .superficie(wx, wz)
            .map_or_else(|| "undefined".to_string(), |s| s.to_string());
        format!(
            "suelo {} {} {} = {} {sup} {} {} {} {}",
            hx(wx),
            hx(wy),
            hx(wz),
            hx(self.terreno(wx, wz)),
            flag(self.en_agua(wx, wy, wz)),
            hx(self.borde_rio(cx)),
            hx(fx),
            hx(fz)
        )
    }

    /// Las consultas de `consultasSueloSur`, con los mismos puntos. Mueven el reloj y el mando del levadizo: al final
    /// quedan en su estado inicial.
    pub fn consultas(&mut self) -> Vec<String> {
        let s = constantes_sur();
        let mut rng = Mulberry32::new(20261229);
        let mut r = move || rng.next_f64();
        let u = |a: f64, b: f64, r: f64| a + (b - a) * r;
        let half = self.world_half;
        let perfil = self.ctx.perfil.clone();
        let en_corredor = |cx: f64, off: f64| a_mundo(cx, perfil_cz(&perfil, cx) + off);
        let mut lineas = Vec::with_capacity(4101);
        for _ in 0..3000 {
            let t = r();
            let (x, z) = if t < 0.4 {
                let cx = u(-285.0, 585.0, r());
                en_corredor(cx, u(-70.0, 90.0, r()))
            } else if t < 0.7 {
                let c = &s.canos[js::floor(r() * s.canos.len() as f64) as usize];
                let cx = u(
                    c.cx - (c.deck_half + 10.0),
                    c.cx + (c.deck_half + 10.0),
                    r(),
                );
                en_corredor(cx, u(-40.0, 520.0, r()))
            } else {
                let x = u(-half, half, r());
                (x, u(-half, half, r()))
            };
            lineas.push(self.suelo(x, u(-5.0, 5.0, r()), z));
        }
        // (los bits de un NaN cambian con la CPU: todo NaN se escribe `nan`)
        let b = |v: f64| if v.is_nan() { "nan".to_string() } else { hx(v) };
        for [x, y, z] in LIMITES {
            let (fx, fz) = self.corriente(x, z);
            let (cx, _) = a_corredor(x, z);
            let sup = self
                .superficie(x, z)
                .map_or_else(|| "undefined".to_string(), |s| s.to_string());
            lineas.push(format!(
                "limite {} {} {} = {} {} {sup} {} {} {}",
                b(x),
                b(y),
                b(z),
                b(self.terreno(x, z)),
                flag(self.en_agua(x, y, z)),
                b(self.borde_rio(cx)),
                b(fx),
                b(fz)
            ));
        }
        let c = s
            .canos
            .iter()
            .find(|c| c.bascule)
            .expect("SOUTH_CANALS sin levadizo");
        for (t, orden) in PASOS_PUENTE {
            let hizo = orden.map_or("-", |o| {
                let o = Orden::desde_texto(o).expect("orden del levadizo");
                flag(self.ordenar_levadizo(t, o))
            });
            self.mover_reloj(t);
            let st = self.ctx.estado_levadizo();
            lineas.push(format!(
                "puente {} {} = {hizo} {}",
                hx(t),
                orden.unwrap_or("-"),
                linea_estado(&st)
            ));
            for _ in 0..25 {
                let cx = u(c.cx - c.deck_half, c.cx + c.deck_half, r());
                let (x, z) = en_corredor(
                    cx,
                    u(
                        s.puente.parapet_outer - 1.0,
                        s.bandas.west_walk_outer + 1.0,
                        r(),
                    ),
                );
                lineas.push(self.suelo(x, u(-5.0, 5.0, r()), z));
            }
        }
        self.reiniciar_mando();
        self.mover_reloj(0.0);
        lineas
    }

    /// `(SHA por sección, hash del mapa)`: las secciones van antes que las consultas, que mueven el reloj.
    pub fn huella(&mut self) -> (BTreeMap<String, String>, String) {
        let secciones = self.secciones();
        let consultas = self.consultas();
        hash_mapa(secciones, &consultas)
    }
}
