//! Las secciones del mapa unido y sus consultas, como `seccionesUnido` y `consultasUnido` de
//! `tools/rust/huellaMalecon.mjs`.

use crate::consultas::{bandera as flag, hx};
use crate::espacial::{Forma, Meta, RejillaExclusion};
use crate::huella::{huella, sha_lineas, AHuella, Valor};
use crate::malecon::corredor::{a_corredor, a_mundo};
use crate::malecon::datos::{campo, datos_malecon};
use crate::malecon::sector::{alturas_de_superficie, INTERIORES, LIMITES, RELOJES, VACIAS};
use crate::malecon::sur::levadizo::Orden;
use crate::malecon::sur::suelo::{linea_estado, PASOS_PUENTE};
use crate::malecon::unido::borde::BordeUrbano;
use crate::malecon::unido::datos::constantes_unido;
use crate::malecon::unido::mapa::MapaUnido;
use crate::malecon::unido::suelo::flujo_del_rio;
use crate::malecon::unido::tramos::{limites, matriz, urbanizacion};
use crate::malecon::unido::zona::{centro_tormenta, inicio_tormenta, limitar_posicion};
use cocora_math::{js, Mulberry32};

/// `UNIFIED_MALECON_ID`.
pub const ID_MAPA_UNIDO: &str = "malecon_rio";
/// `riverCurrentSpeed` del mapa unido (m/s): con él, nadar en el Malecón es nadar contra la corriente.
pub const VELOCIDAD_CORRIENTE_RIO: f64 = 3.5;

/// Márgenes de `limitPosition` en las líneas `zona` (`MARGENES_ZONA` de `tools/rust/huellaMalecon.mjs`).
const MARGENES_ZONA: [f64; 4] = [0.0, 1.2, 5.0, 30.0];

/// `MALECON_DATA.<clave>`, un número.
fn dato(clave: &str) -> f64 {
    datos_malecon()
        .pieza(&format!("data.{clave}"))
        .and_then(Valor::num)
        .unwrap_or_else(|| panic!("MALECON_DATA.{clave} no es un número"))
}

/// `x || 0` de JS.
fn o_cero(x: f64) -> f64 {
    if x.is_nan() {
        0.0
    } else {
        x
    }
}

fn valor_borde(b: &BordeUrbano) -> Valor {
    Valor::objeto([("trees", b.trees.valor()), ("fence", b.fence.valor())])
}

impl MapaUnido {
    /// Los colisionadores del índice unido que mueve el reloj (`meta.moving`), en su orden (`movilesUnido`).
    fn valor_moviles(&self) -> Valor {
        let idx = &self.colisiones;
        Valor::Arreglo(
            (0..idx.todos().len())
                .filter(|&id| {
                    idx.colisionador(id).meta.is_some_and(
                        |m| matches!(idx.meta(m), Meta::Objeto(v) if v.campo("moving").is_some()),
                    )
                })
                .map(|id| idx.valor_colisionador(id))
                .collect(),
        )
    }

    /// `maleconData`: bordes del mapa, orilla en cada extremo, monte del Sur y cada tramo con los datos de su sector.
    fn datos_malecon_unido(&self) -> Valor {
        let l = limites();
        let boundary = Valor::objeto([
            ("cx0", Valor::Num(l.cx0)),
            ("cx1", Valor::Num(l.cx1)),
            ("czCity", Valor::Num(l.cz_city)),
            (
                "riverCz",
                Valor::numeros(&[self.borde_rio(l.cx0 + 2.0), self.borde_rio(l.cx1 - 2.0)]),
            ),
            (
                "innerTrees",
                Valor::Arreglo(self.monte.iter().map(|a| a.valor()).collect()),
            ),
        ]);
        let segments = self.tramos.iter().zip(&self.bordes).map(|(t, borde)| {
            let u = urbanizacion(&t.tramo.key);
            Valor::objeto([
                ("key", Valor::Texto(t.tramo.key.clone())),
                ("mapId", Valor::Texto(t.tramo.map_id.clone())),
                ("shift", Valor::numeros(&t.tramo.shift)),
                ("window", Valor::numeros(&t.tramo.window)),
                ("mirror", Valor::Bool(t.tramo.mirror)),
                ("urbanShift", Valor::Num(u.map_or(0.0, |u| o_cero(u.shift)))),
                (
                    "urbanFromCz",
                    Valor::Num(u.map_or(0.0, |u| o_cero(u.from_cz))),
                ),
                ("edge", borde.as_ref().map_or(Valor::Nulo, valor_borde)),
                ("offset", Valor::numeros(&[t.marco.ox, t.marco.oz])),
                ("matrix", Valor::numeros(&matriz(t.tramo))),
                ("data", t.sector.seccion("maleconData")),
            ])
        });
        Valor::objeto([
            ("sectorKey", Valor::Texto("unified".into())),
            ("mapId", Valor::Texto(ID_MAPA_UNIDO.into())),
            ("unified", Valor::Bool(true)),
            ("boundary", boundary),
            ("worldHalf", Valor::Num(constantes_unido().world_half)),
            ("waterY", Valor::Num(dato("waterY"))),
            ("corridorRotY", Valor::Num(dato("corridorRotY"))),
            ("segments", Valor::Arreglo(segments.collect())),
        ])
    }

    /// `maleconTrees` y `maleconDestructibles`, con sus colisionadores como están ahora.
    fn arboles_y_destructibles(&self) -> (Valor, Valor) {
        let l = self.listas();
        let arboles = l.arboles.iter().map(|a| {
            let t = &self.tramos[a.tramo];
            let (mut v, _) = t.sector.arbol(a.k);
            v.poner("id", Valor::Num(a.id as f64));
            v.poner("x", Valor::Num(a.x));
            v.poner("z", Valor::Num(a.z));
            if a.destroyed {
                v.poner("destroyed", Valor::Bool(true));
            }
            v.poner("sector", Valor::Texto(t.tramo.key.clone()));
            v
        });
        let por_tramo: Vec<_> = self
            .tramos
            .iter()
            .map(|t| t.sector.destructibles())
            .collect();
        let destructibles = l.destructibles.iter().map(|d| {
            let mut v = por_tramo[d.tramo][d.k].0.clone();
            v.poner("pivot", Valor::numeros(&d.pivot));
            v.poner("size", Valor::numeros(&d.size));
            v
        });
        (
            Valor::Arreglo(arboles.collect()),
            Valor::Arreglo(destructibles.collect()),
        )
    }

    /// `basculeCabinWorld`: la caseta del puente levadizo, llevada al marco unido.
    pub(crate) fn valor_caseta(&self) -> Valor {
        let Some(t) = self.tramos.iter().find(|t| t.tramo.key == "south") else {
            return Valor::Nulo;
        };
        let mut cab = t.sector.seccion("basculeCabinWorld");
        if cab != Valor::Nulo {
            let n = |k: &str| campo(&cab, k).num().expect("caseta del levadizo");
            let (x, z) = t.marco.a_mundo(n("x"), n("z"));
            cab.poner("x", Valor::Num(x));
            cab.poner("z", Valor::Num(z));
        }
        cab
    }

    /// Las secciones del mapa, como `seccionesUnido` de `tools/rust/huellaMalecon.mjs`.
    pub fn secciones(&self) -> Vec<(String, Valor)> {
        let d = datos_malecon();
        let u = constantes_unido();
        let l = self.listas();
        let water_y = dato("waterY");
        let vacio = || Valor::Arreglo(Vec::new());
        let sur = self.tramos.iter().find(|t| t.tramo.key == "south");
        let contexto_sur = sur.map_or(Valor::Nulo, |t| t.sector.seccion("southContext"));
        let caseta = self.valor_caseta();
        let inicio = inicio_tormenta();
        let (arboles, destructibles) = self.arboles_y_destructibles();
        let mut out: Vec<(String, Valor)> = vec![
            ("mapId".into(), Valor::Texto(ID_MAPA_UNIDO.into())),
            ("sectorKey".into(), Valor::Texto("unified".into())),
            ("worldHalf".into(), Valor::Num(u.world_half)),
            ("seed".into(), Valor::Num(self.seed)),
            ("heightGrid".into(), Valor::tipado_f32(&self.alturas)),
            ("surfaceGrid".into(), Valor::tipado_u8(&self.superficies)),
            ("surfaceHeights".into(), alturas_de_superficie(water_y)),
            ("landmarks".into(), Valor::Arreglo(l.landmarks.clone())),
            (
                "interiorItems".into(),
                Valor::Objeto(
                    INTERIORES
                        .iter()
                        .map(|k| (k.to_string(), vacio()))
                        .collect(),
                ),
            ),
            ("cocoraMonument".into(), Valor::Nulo),
            ("helicopterWreck".into(), Valor::Nulo),
            ("blastCrater".into(), Valor::Nulo),
            ("lootSpawns".into(), Valor::Arreglo(l.botin.clone())),
            ("colliders".into(), self.colisiones.valor()),
            ("exclusion".into(), RejillaExclusion::nueva(8.0).valor()),
            ("waterLevel".into(), Valor::Num(water_y)),
            ("riverFlowDir".into(), Valor::numeros(&flujo_del_rio())),
            (
                "riverCurrentSpeed".into(),
                Valor::Num(VELOCIDAD_CORRIENTE_RIO),
            ),
            ("playerSpawn".into(), l.player_spawn.clone()),
            ("vehicleSpawns".into(), Valor::Arreglo(l.vehiculos.clone())),
            (
                "stormPhases".into(),
                u.crudo("config.STORM_PHASES_LONG").clone(),
            ),
            (
                "stormStart".into(),
                Valor::objeto([
                    ("x", Valor::Num(inicio.x)),
                    ("z", Valor::Num(inicio.z)),
                    ("radius", Valor::Num(inicio.radius)),
                ]),
            ),
            ("maleconData".into(), self.datos_malecon_unido()),
            ("maleconDestructibles".into(), destructibles),
            ("maleconTrees".into(), arboles),
            ("attractions".into(), l.atracciones.clone()),
            ("southContext".into(), contexto_sur),
            ("basculeCabinWorld".into(), caseta),
            ("BLOCK".into(), d.block().clone()),
        ];
        out.extend(VACIAS.iter().map(|k| (k.to_string(), vacio())));
        out
    }

    /// Una línea `consulta`, como en `consultasSector`.
    fn consulta(&mut self, wx: f64, wy: f64, wz: f64) -> String {
        let g = self.suelo(wx, wz, None);
        let gr = self.suelo(wx, wz, Some(wy));
        let f = self.piso_bajo(wx, wy, wz);
        let top = self.cima_solida(wx, wz);
        let agua = self.en_agua(wx, wy, wz);
        let sup = self
            .superficie(wx, wz)
            .map_or_else(|| "undefined".to_string(), |s| s.to_string());
        let ter = self.terreno(wx, wz);
        let (cx, _) = a_corredor(wx, wz);
        let borde = self.borde_rio(cx);
        let (fx, fz) = self.corriente(wx, wz);
        let (lx, ly, lz) = self.botin_seguro(wx, wy, wz);
        let nums = |v: &[f64]| v.iter().map(|&x| hx(x)).collect::<Vec<_>>().join(" ");
        // (pendiente 0 y normal (0, 1, 0); findSafeLootPlacement siempre da onFlatStructure)
        format!(
            "consulta {} = {} {} {sup} {} 1",
            nums(&[wx, wy, wz]),
            nums(&[g, gr, f, top]),
            flag(agua),
            nums(&[ter, 0.0, 0.0, 1.0, 0.0, borde, fx, fz, lx, ly, lz]),
        )
    }

    /// Un colisionador al azar del índice unido (`r` en [0, 1)): su centro XZ y su `maxY`.
    fn centro_de(&self, r: f64) -> (f64, f64, f64) {
        let cols = self.colisiones.todos();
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
    }

    /// Las consultas de `consultasUnido`, con los mismos puntos. Mueven el reloj y el mando del levadizo: al final
    /// quedan en su estado inicial.
    pub fn consultas(&mut self) -> Vec<String> {
        let mut rng = Mulberry32::new(20261235);
        let mut r = move || rng.next_f64();
        let u = |a: f64, b: f64, r: f64| a + (b - a) * r;
        let half = constantes_unido().world_half;
        let l = limites();
        let mut lineas = Vec::with_capacity(3391);
        for _ in 0..50 {
            let (cx, cz, max_y) = self.centro_de(r());
            lineas.push(self.consulta(cx, max_y - 0.5, cz));
        }
        for _ in 0..2950 {
            let t = r();
            if t < 0.4 {
                let (cx, cz, max_y) = self.centro_de(r());
                let x = cx + u(-2.0, 2.0, r());
                let y = max_y + u(-1.5, 0.5, r());
                let z = cz + u(-2.0, 2.0, r());
                lineas.push(self.consulta(x, y, z));
            } else if t < 0.8 {
                let cx = u(l.cx0, l.cx1, r());
                let cz = u(-60.0, 40.0, r());
                let y = u(-3.0, 8.0, r());
                let (x, z) = a_mundo(cx, cz);
                lineas.push(self.consulta(x, y, z));
            } else {
                let x = u(-half, half, r());
                let z = u(-half, half, r());
                let y = u(-5.0, 40.0, r());
                lineas.push(self.consulta(x, y, z));
            }
        }
        // Puntos no finitos: solo las consultas que no recorren el índice; todo NaN se escribe `nan`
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
        for _ in 0..200 {
            let x = u(-half, half, r());
            let z = u(-half, half, r());
            let (rx, ry, rz) = self.respawn_seguro(x, z);
            lineas.push(format!(
                "respawn {} {} = {} {} {}",
                hx(x),
                hx(z),
                hx(rx),
                hx(ry),
                hx(rz)
            ));
        }
        for _ in 0..50 {
            let x = u(-900.0, 900.0, r());
            let z = u(-900.0, 900.0, r());
            let radio = u(0.0, 1000.0, r());
            let (cx, cz) = centro_tormenta(x, z, radio);
            lineas.push(format!(
                "centro {} {} {} = {} {}",
                hx(x),
                hx(z),
                hx(radio),
                hx(cx),
                hx(cz)
            ));
        }
        for i in 0..50 {
            let x = u(-900.0, 900.0, r());
            let z = u(-900.0, 900.0, r());
            let margen = MARGENES_ZONA[i % 4];
            let (px, pz) = limitar_posicion(x, z, margen);
            lineas.push(format!(
                "zona {} {} {} = {} {}",
                hx(x),
                hx(z),
                hx(margen),
                hx(px),
                hx(pz)
            ));
        }
        let mut tiempos = RELOJES.to_vec();
        while tiempos.len() < 40 {
            tiempos.push(u(0.0, 7200.0, r()));
        }
        for t in tiempos {
            self.mover_reloj(t);
            let moviles = sha_lineas(&huella(&self.valor_moviles(), "moviles"));
            lineas.push(format!("reloj {} = {moviles}", hx(t)));
        }
        if let Some(i) = self.tramos.iter().position(|t| t.tramo.key == "south") {
            for (t, orden) in PASOS_PUENTE {
                let hizo = match orden {
                    Some(o) => {
                        let o = Orden::desde_texto(o).expect("orden del levadizo");
                        let sur = self.tramos[i].sector.sur_mut().expect("Zona Sur");
                        flag(sur.ordenar_levadizo(t, o))
                    }
                    None => "-",
                };
                self.mover_reloj(t);
                let sur = self.tramos[i].sector.sur_mut().expect("Zona Sur");
                let estado = linea_estado(&sur.contexto().estado_levadizo());
                let moviles = sha_lineas(&huella(&self.valor_moviles(), "moviles"));
                let encendidos: String = self
                    .colisiones
                    .todos()
                    .iter()
                    .map(|c| if c.enabled { '1' } else { '0' })
                    .collect();
                lineas.push(format!(
                    "puente {} {} = {hizo} {estado} {moviles} {}",
                    hx(t),
                    orden.unwrap_or("-"),
                    sha_lineas(&[encendidos])
                ));
            }
            self.tramos[i]
                .sector
                .sur_mut()
                .expect("Zona Sur")
                .reiniciar_mando();
        }
        self.mover_reloj(0.0);
        lineas
    }
}
