//! El botín (`server/room/loot.js`): cómo se reparte al empezar, los regalos, las cajas y qué pasa al recoger algo.

use crate::bebidas::BEBIDA;
use crate::equipos::{Partida, Tipo};
use crate::explosivos::LANZABLE;
use crate::jugador::{accesorios_json, armas_json, mapa_json, Jugador, Punto};
use crate::resurgimiento::cuantizar;
use crate::sala::{Azar, Sala};
use cocora_map::contexto::Botin as Sitio;
use cocora_map::datos::estructuras;
use cocora_map::escenarios::IdEscenario;
use cocora_map::espacial::Forma;
use cocora_map::rio::river_center_x;
use cocora_map::valle_datos::WATER_LEVEL;
use cocora_math::js;
use cocora_rules::arma::{arma, explosivo, tipo_botin, Botin};
use cocora_rules::caja::{tomar_de_caja, Entrada, Toma};
use cocora_rules::datos::{
    MIRAS_BOTIN, MIRAS_RECOGIBLES, MODELOS_REGALO, RANURAS_ARMAS, VARIANTES,
};
use cocora_rules::disparo::{puede_silenciar, SUPPRESSOR_LOOT_COPIES, SUPPRESSOR_LOOT_SHARE};
use cocora_rules::dron::TipoDron;
use cocora_rules::grupos::{arma_del_grupo, sincronizar_primarias};
use cocora_rules::proteccion::{ARMOR_MAX, SHIELD_MAX};
use cocora_rules::rayos::hay_vision;
use cocora_rules::recarga::miras_compatibles;
use cocora_sim::cobertura::alto_impacto;
use cocora_sim::config_datos::{
    PLAYER_CROUCH_HEIGHT, PLAYER_HEIGHT, PLAYER_PRONE_HEIGHT, PLAYER_SLIDE_HEIGHT, SEATED_HEIGHT,
};
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use serde_json::{json, Value};
use std::f64::consts::PI;

/// `SUPPRESSOR_LOOT_TYPE`
const SILENCIADOR: &str = "suppressor";
/// `CATALOG_COPIES`: copias garantizadas de cada variante. Las que no están aquí llevan 3.
const COPIAS_ESCASAS: [(&str, usize); 5] = [
    ("fists", 1),
    ("sniper", 2),
    ("javelin", 2),
    ("drum_shotgun", 2),
    ("heavy_sniper", 1),
];
const COPIAS: usize = 3;
/// `SIGHT_COPY_MULT`
const SIGHT_COPY_MULT: f64 = 2.0;
/// `SIGHT_LOOT_SHARE`
const SIGHT_LOOT_SHARE: f64 = 0.17;
/// `WEAPON_SIGHT_CHANCE`, `SNIPER_NIGHT_CHANCE` y `WEAPON_SUPPRESSOR_CHANCE`
const WEAPON_SIGHT_CHANCE: f64 = 0.5;
const SNIPER_NIGHT_CHANCE: f64 = 0.12;
const WEAPON_SUPPRESSOR_CHANCE: f64 = 0.15;
const ARMOR_LOOT_SHARE: f64 = 0.06;
const ARMOR_CATALOG_COPIES: usize = 30;
const SHIELD_CATALOG_COPIES: usize = 8;
const SHIELD_LOOT_SHARE: f64 = 0.015;
/// `LOOT_SPOT_USE`: parte de los puntos fijos que recibe botín.
const LOOT_SPOT_USE: f64 = 0.65;
/// `SCENARIO_FIELD_SPOTS`
const SCENARIO_FIELD_SPOTS: usize = 12;
/// `LOOT_FIELD_SPOTS`, `LOOT_EXPECTED_SPOTS` y `fieldHalf` del Valle
const LOOT_FIELD_SPOTS: usize = 65;
const LOOT_EXPECTED_SPOTS: usize = 170;
const FIELD_HALF_VALLE: f64 = 260.0;
/// A cuánto del centro del río no cae botín en el Valle.
const ORILLA_VALLE: f64 = 16.0;
/// A cuánto del límite del Malecón no cae botín.
const MARGEN_MALECON: f64 = 4.0;
/// Intentos para encontrar los sueltos.
const INTENTOS_SUELTOS: usize = 1500;
const GIFT_MIN: usize = 2;
const GIFT_MAX: usize = 4;
const GIFT_BOXES: usize = 150;
/// `ZONE_LOOT_*`: en Equipos, un regalo más por cada tantos metros de radio de la zona, entre un mínimo y un máximo.
const ZONE_LOOT_M: f64 = 4.0;
const ZONE_LOOT_MIN: f64 = 10.0;
const ZONE_LOOT_MAX: f64 = 30.0;
/// `HEAVY_WEAPON_IDS`
pub const PESADAS: [&str; 4] = ["lmg_m60", "hmg_m2", "rocket_launcher", "javelin"];
/// `FIREARM_LOOT_WEIGHTS`
const FIREARM_LOOT_WEIGHTS: [(&str, f64); 14] = [
    ("pistol", 0.065),
    ("revolver", 0.05),
    ("sawed_off", 0.04),
    ("burst_pistol", 0.04),
    ("rapid_pistol", 0.035),
    ("shotgun", 0.06),
    ("drum_shotgun", 0.03),
    ("smg", 0.07),
    ("assault_rifle", 0.06),
    ("burst_rifle", 0.035),
    ("rifle", 0.045),
    ("battle_rifle", 0.035),
    ("sniper", 0.02),
    ("heavy_sniper", 0.01),
];

/// Algo dentro de un regalo.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EnRegalo {
    pub tipo: &'static str,
    pub variante: Option<&'static str>,
    pub mira: Option<&'static str>,
    pub silenciador: bool,
}

impl EnRegalo {
    fn json(&self) -> Value {
        let mut v = json!({ "type": self.tipo });
        if let Some(variante) = self.variante {
            v["variant"] = json!(variante);
        }
        if let Some(mira) = self.mira {
            v["sight"] = json!(mira);
        }
        if self.silenciador {
            v["suppressor"] = json!(true);
        }
        v
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Contenido {
    Nada,
    Regalo(Vec<EnRegalo>),
    Caja(Vec<Entrada>),
}

/// Lo que recuerda un arma que alguien soltó (`dropped`).
#[derive(Clone, Debug, PartialEq)]
pub struct Soltada {
    pub por: String,
    pub mag: f64,
    /// Solo las armas de munición propia.
    pub reserva: Option<f64>,
}

/// Un objeto en el suelo (`createLootItem`).
#[derive(Clone, Debug, PartialEq)]
pub struct Objeto {
    pub id: String,
    pub tipo: &'static str,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    /// `onFlatStructure`
    pub plano: bool,
    pub variante: Option<&'static str>,
    /// `count` de un lanzable
    pub cuantos: Option<f64>,
    pub mira: Option<&'static str>,
    pub silenciador: bool,
    pub contenido: Contenido,
    /// `opened` de un regalo
    pub abierto: bool,
    /// `model` y `rotY` de un regalo
    pub modelo: usize,
    pub giro: f64,
    /// `scatter` de un regalo del árbol de Navidad (`treeGift`) o con un dron: a cuánto cae lo suyo.
    pub del_arbol: Option<f64>,
    /// `houseGift` o `houseChest`: la casa de su regalo, y si es un cofre. Van más chicos y lo suyo cae cerca.
    pub de_casa: Option<(usize, bool)>,
    /// `fromGift`
    pub de_regalo: Option<String>,
    pub soltada: Option<Soltada>,
    /// `ownerName` de la caja de un caído
    pub dueno: Option<String>,
    /// `droneGift`: regalo con un dron, en los mapas sin árbol de Navidad; lo suyo cae igual de cerca.
    pub con_dron: bool,
    /// `thrownBy`: quién lanzó esta arma blanca.
    pub lanzada_por: Option<String>,
    /// `airdrop`: la caja de un paquete aéreo
    pub del_avion: bool,
}

/// Una entrada por repartir: el objeto y su sitio.
#[derive(Clone, Copy, Debug)]
struct PorPoner {
    que: EnRegalo,
    sitio: Punto,
    plano: bool,
    /// `keep`: su punto del mapa pide ese tipo.
    fijo: bool,
}

/// `isGun(type)`
pub(crate) fn es_arma_de_fuego(tipo: &str) -> bool {
    arma(tipo).is_some() && tipo != LANZABLE && tipo != "fists"
}

/// `sightIdFromLootType(type)`
pub fn mira_de(tipo: &str) -> Option<&'static str> {
    tipo_botin(tipo)?.sight
}

/// `isAttachmentLoot(type)`
pub fn es_accesorio(tipo: &str) -> bool {
    tipo == SILENCIADOR || mira_de(tipo).is_some()
}

/// `sightLootType(id)`
fn tipo_de_mira(mira: &str) -> &'static str {
    let tipos = cocora_rules::datos::TIPOS_BOTIN.iter();
    let fila = tipos.map(|(_, b)| b).find(|b| b.sight == Some(mira));
    fila.expect("mira sin tipo de botín").id
}

fn suelto(tipo: &'static str, variante: Option<&'static str>) -> EnRegalo {
    EnRegalo {
        tipo,
        variante,
        mira: None,
        silenciador: false,
    }
}

/// `catalogLootEntries()` y `sightCatalogEntries()`
fn catalogo() -> Vec<EnRegalo> {
    let mut out = Vec::new();
    for (ranura, variantes) in VARIANTES {
        let escasa = COPIAS_ESCASAS.iter().find(|(k, _)| *k == ranura);
        let tipo = if ranura == "fists" { "melee" } else { ranura };
        for _ in 0..escasa.map_or(COPIAS, |c| c.1) {
            out.extend(variantes.iter().map(|v| suelto(tipo, Some(v))));
        }
    }
    for mira in MIRAS_RECOGIBLES {
        let copias = peso_de_mira(mira).1 * SIGHT_COPY_MULT;
        out.extend((0..copias as usize).map(|_| suelto(tipo_de_mira(mira), None)));
    }
    out.extend((0..SUPPRESSOR_LOOT_COPIES).map(|_| suelto(SILENCIADOR, None)));
    out
}

/// `lootWeight` y `lootCopies` de una mira.
fn peso_de_mira(id: &str) -> (f64, f64) {
    let fila = MIRAS_BOTIN.iter().find(|m| m.0 == id);
    fila.map(|m| (m.1, m.2)).expect("mira desconocida")
}

/// La mira de `lista` que toca con `r` en [0, 1), según sus pesos.
fn mira_por_peso(lista: &[&'static str], r: f64) -> &'static str {
    let total = lista.iter().fold(0.0, |s, id| s + peso_de_mira(id).0);
    let mut acc = r * total;
    for id in lista {
        acc -= peso_de_mira(id).0;
        if acc <= 0.0 {
            return id;
        }
    }
    lista[lista.len() - 1]
}

/// El arma de fuego que toca con `r`; `None` si `r` se pasa de los pesos.
fn arma_por_peso(mut r: f64) -> Option<&'static str> {
    for (tipo, peso) in FIREARM_LOOT_WEIGHTS {
        r -= peso;
        if r < 0.0 {
            return Some(tipo);
        }
    }
    None
}

/// `randomLootType()`
fn tipo_al_azar(azar: &mut Azar) -> &'static str {
    let r = azar.pedir();
    if r < SIGHT_LOOT_SHARE {
        return tipo_de_mira(mira_por_peso(&MIRAS_RECOGIBLES, r / SIGHT_LOOT_SHARE));
    }
    let extras = SIGHT_LOOT_SHARE + SUPPRESSOR_LOOT_SHARE;
    if r < extras {
        return SILENCIADOR;
    }
    if r < extras + ARMOR_LOOT_SHARE {
        return "armor";
    }
    let usado = extras + ARMOR_LOOT_SHARE + SHIELD_LOOT_SHARE;
    if r < usado {
        return "shield";
    }
    let r = (r - usado) / (1.0 - usado);
    match r {
        r if r < 0.54 => arma_por_peso(r).unwrap_or("heavy_sniper"),
        r if r < 0.6 => PESADAS[azar.indice(PESADAS.len())],
        r if r < 0.72 => LANZABLE,
        r if r < 0.74 => "melee",
        r if r < 0.83 => "ammo",
        r if r < 0.9 => "bandage",
        r if r < 0.94 => BEBIDA,
        _ => "medkit",
    }
}

/// `pickGunType(rng)`
fn arma_al_azar(azar: &mut Azar) -> &'static str {
    let r = azar.pedir() * 0.6;
    arma_por_peso(r).unwrap_or_else(|| PESADAS[azar.indice(PESADAS.len())])
}

/// `pickVariant(type, rng)`: sin lista de variantes no gasta azar.
fn variante_al_azar(tipo: &str, azar: &mut Azar) -> Option<&'static str> {
    if tipo == BEBIDA {
        return Some(crate::bebidas::al_azar(azar));
    }
    let ranura = if tipo == "melee" { "fists" } else { tipo };
    let (_, lista) = VARIANTES.iter().find(|(k, _)| *k == ranura)?;
    Some(lista[azar.indice(lista.len())])
}

/// `mountAttachments(item, rng)`
fn montar_accesorios(e: &mut EnRegalo, azar: &mut Azar) {
    let miras = miras_compatibles(e.tipo);
    let probabilidad = if miras == ["night"] {
        SNIPER_NIGHT_CHANCE
    } else {
        WEAPON_SIGHT_CHANCE
    };
    if !miras.is_empty() && azar.pedir() < probabilidad {
        e.mira = Some(mira_por_peso(miras, azar.pedir()));
    }
    if puede_silenciar(e.tipo) && azar.pedir() < WEAPON_SUPPRESSOR_CHANCE {
        e.silenciador = true;
    }
}

/// `shuffle(list, rng)`
fn barajar<T>(lista: &mut [T], azar: &mut Azar) {
    for i in (1..lista.len()).rev() {
        lista.swap(i, azar.indice(i + 1));
    }
}

/// Tamaño del regalo de una casa (los del valle miden 1 m) y a qué distancia caen sus objetos: está en un cuarto.
const HOUSE_GIFT_SCALE: f64 = 0.5;
const HOUSE_GIFT_SCATTER: f64 = 1.3;

/// De cada casa: su número, su tipo, dónde va el regalo del arbolito y los sitios de sus cofres.
type CasaConRegalos = (usize, String, Option<[f64; 3]>, Vec<[f64; 3]>);

/// `gunWeight(type)`: menos es más escasa.
fn peso_de(tipo: &str) -> f64 {
    { FIREARM_LOOT_WEIGHTS.iter() }
        .find(|(t, _)| *t == tipo)
        .map_or(0.06 / PESADAS.len().max(1) as f64, |&(_, p)| p)
}

/// `HOUSE_GIFTS`: tiradas del arma (queda la más escasa), si trae mira y lo demás.
fn regalo_de_casa(key: &str) -> (usize, bool, &'static [&'static str]) {
    match key {
        "choza_destructible" => (1, false, &["ammo"]),
        "finca_destructible_v2" => (1, false, &["ammo", "bandage"]),
        "finca_destructible" => (2, false, &["armor", "medkit"]),
        "finca_modular_v1" => (2, true, &["armor", "medkit", "ammo"]),
        "finca_modular_v2" => (3, true, &["armor", "shield", "medkit"]),
        "casa_pueblo_terraza" => (2, false, &["armor", "bandage"]),
        "bar_pueblo" => (2, true, &["ammo", "medkit"]),
        "centro_medico_pueblo" => (2, false, &["shield", "medkit", "medkit"]),
        "escuela_pueblo" => (3, true, &["armor", "shield", "ammo"]),
        _ => (1, false, &["ammo", "bandage"]),
    }
}

/// `HOUSE_CHEST_LOOT`: qué trae cada cofre de un edificio; `"gun"` es un arma sorteada con sus accesorios.
fn receta_de_cofre(key: &str, i: usize) -> &'static [&'static str] {
    let recetas: &[&[&str]] = match key {
        "escuela_pueblo" => &[
            &["gun", "ammo"],
            &["gun", "ammo", "bandage"],
            &["armor", "ammo"],
            &["gun", "ammo"],
            &[LANZABLE, LANZABLE, "ammo"],
            &["gun", "medkit"],
        ],
        "centro_medico_pueblo" => &[
            &["medkit", "medkit", "bandage"],
            &["shield", "bandage", "bandage"],
            &["medkit", "armor"],
            &["gun", "medkit"],
        ],
        "bar_pueblo" => &[
            &["gun", "ammo"],
            &[BEBIDA, BEBIDA, LANZABLE],
            &["gun", BEBIDA],
        ],
        "casa_pueblo_terraza" => &[&["gun", "ammo"], &["armor", "bandage"], &["gun", "medkit"]],
        "finca_modular_v1" => &[&["gun", "ammo"], &["armor", "bandage"]],
        "finca_modular_v2" => &[&["gun", "ammo"], &["shield", "medkit"]],
        _ => &[],
    };
    recetas.get(i).copied().unwrap_or(&["gun", "ammo"])
}

/// Copias garantizadas de cada bebida en el mapa (además de las que salgan al azar).
const DRINK_CATALOG_COPIES: usize = 5;

/// `groupIntoGifts(entries, rng, count)`: `cuantas` cajas o más, regalos de `GIFT_MIN` a `GIFT_MAX` objetos, cada uno con su arma.
fn en_regalos(todo: Vec<PorPoner>, cuantas: usize, azar: &mut Azar) -> Vec<Vec<PorPoner>> {
    let (armas, mut resto): (Vec<_>, Vec<_>) =
        todo.into_iter().partition(|e| es_arma_de_fuego(e.que.tipo));
    let mut cajas: Vec<Vec<PorPoner>> = armas.into_iter().map(|e| vec![e]).collect();
    barajar(&mut resto, azar);
    let arma_en = |sitio: PorPoner, azar: &mut Azar| {
        let tipo = arma_al_azar(azar);
        PorPoner {
            que: EnRegalo {
                tipo,
                variante: variante_al_azar(tipo, azar),
                ..sitio.que
            },
            ..sitio
        }
    };
    for i in (0..resto.len()).rev() {
        if resto[i].fijo {
            let e = resto.remove(i);
            cajas.push(vec![e, arma_en(e, azar)]);
        }
    }
    for &e in &resto {
        if cajas.len() >= cuantas {
            break;
        }
        cajas.push(vec![arma_en(e, azar)]);
    }
    // Cada objeto suelto a un regalo con sitio (los accesorios, uno por regalo)
    let mut orden: Vec<usize> = (0..cajas.len()).collect();
    barajar(&mut orden, azar);
    let mut siguiente = 0;
    let accesorio = |e: &PorPoner| es_accesorio(e.que.tipo);
    let primero = resto.iter().filter(|e| accesorio(e));
    for e in primero.chain(resto.iter().filter(|e| !accesorio(e))) {
        for k in 0..orden.len() {
            let caja = &mut cajas[orden[(siguiente + k) % orden.len()]];
            if caja.len() >= GIFT_MAX || (accesorio(e) && caja.iter().any(accesorio)) {
                continue;
            }
            caja.push(*e);
            siguiente = (siguiente + k + 1) % orden.len();
            break;
        }
    }
    for caja in &mut cajas {
        while caja.len() < GIFT_MIN {
            let mut e = caja[0];
            e.que.tipo = ["ammo", "bandage", "medkit"][azar.indice(3)];
            e.que.variante = None;
            caja.push(e);
        }
    }
    cajas
}

impl Objeto {
    /// El objeto como lo manda JavaScript: los campos ausentes no van.
    pub fn json(&self) -> Value {
        let mut v = json!({
            "id": self.id,
            "type": self.tipo,
            "x": self.x,
            "y": self.y,
            "z": self.z,
            "onFlatStructure": self.plano,
        });
        if let Some(variante) = self.variante {
            v["variant"] = json!(variante);
        }
        if let Some(n) = self.cuantos {
            v["count"] = json!(n);
        }
        if let Some(mira) = self.mira {
            v["sight"] = json!(mira);
        }
        if self.silenciador {
            v["suppressor"] = json!(true);
        }
        if let Some(id) = &self.de_regalo {
            v["fromGift"] = json!(id);
        }
        if let Some(s) = &self.soltada {
            v["dropped"] = json!(true);
            v["droppedBy"] = json!(s.por);
            v["mag"] = json!(s.mag);
            if let Some(r) = s.reserva {
                v["reserve"] = json!(r);
            }
        }
        if self.tipo == "gift" {
            v["model"] = json!(self.modelo);
            v["rotY"] = json!(self.giro);
            v["opened"] = json!(self.abierto);
            if let Some((casa, cofre)) = self.de_casa {
                v["scale"] = json!(HOUSE_GIFT_SCALE);
                v["scatter"] = json!(HOUSE_GIFT_SCATTER);
                v[if cofre { "houseChest" } else { "houseGift" }] = json!(casa);
            }
            if let Some(cerca) = self.del_arbol {
                v["scatter"] = json!(cerca);
                v[if self.con_dron {
                    "droneGift"
                } else {
                    "treeGift"
                }] = json!(true);
            }
        }
        match &self.contenido {
            Contenido::Regalo(dentro) => {
                v["contents"] = dentro.iter().map(EnRegalo::json).collect()
            }
            Contenido::Caja(dentro) => v["contents"] = caja_json(dentro),
            Contenido::Nada => {}
        }
        if let Some(d) = &self.dueno {
            v["ownerName"] = json!(d);
        }
        if let Some(id) = &self.lanzada_por {
            v["thrownBy"] = json!(id);
        }
        if self.del_avion {
            v["airdrop"] = json!(true);
        }
        v
    }
}

/// `contents` de una caja, como lo manda JavaScript.
pub fn caja_json(dentro: &[Entrada]) -> Value {
    let fila = |e: &Entrada| match *e {
        Entrada::Arma {
            id,
            variante,
            mag,
            reserva,
        } => {
            let mut v = json!({ "kind": "weapon", "type": id, "mag": mag, "reserve": reserva });
            if let Some(variante) = variante {
                v["variant"] = json!(variante);
            }
            v
        }
        Entrada::Municion(n) => json!({ "kind": "ammo", "amount": n }),
        Entrada::Botiquin(n) => json!({ "kind": "medkit", "count": n }),
        Entrada::Venda(n) => json!({ "kind": "bandage", "count": n }),
        Entrada::Lanzable { variante, cuantos } => {
            json!({ "kind": "throwable", "variant": variante, "count": cuantos })
        }
        Entrada::Escudo(hp) => json!({ "kind": "shield", "hp": hp }),
    };
    dentro.iter().map(fila).collect()
}

impl Sala {
    /// `createLootItem(type, x, y, z, onFlatStructure, variant)`
    pub(crate) fn crear_objeto(
        &mut self,
        tipo: &'static str,
        sitio: Punto,
        plano: bool,
        variante: Option<&'static str>,
    ) -> &mut Objeto {
        let id = format!("loot_{}", self.siguiente_botin);
        self.siguiente_botin += 1.0;
        let objeto = Objeto {
            id: id.clone(),
            tipo,
            x: cuantizar(sitio.x, 2),
            y: cuantizar(sitio.y, 2),
            z: cuantizar(sitio.z, 2),
            plano,
            variante,
            cuantos: (tipo == LANZABLE).then_some(1.0),
            mira: None,
            silenciador: false,
            contenido: Contenido::Nada,
            abierto: false,
            modelo: 0,
            giro: 0.0,
            del_arbol: None,
            de_casa: None,
            con_dron: false,
            lanzada_por: None,
            de_regalo: None,
            soltada: None,
            dueno: None,
            del_avion: false,
        };
        self.botin.entry(id).insert_entry(objeto).into_mut()
    }

    /// `findSafeLootPlacement(x, y, z)`
    pub(crate) fn sitio_seguro(&mut self, x: f64, y: f64, z: f64) -> (Punto, bool) {
        let (x, y, z, plano) =
            { &mut self.campo.as_mut().expect("sin mapa").mapa }.botin_seguro(x, y, z);
        (Punto { x, y, z }, plano)
    }

    /// `createGiftItem(contents, x, y, z, onFlatStructure)`
    fn crear_regalo(&mut self, dentro: Vec<EnRegalo>, sitio: Punto, plano: bool) -> &mut Objeto {
        let modelo = self.azar.indice(MODELOS_REGALO);
        let giro = cuantizar(self.azar.pedir() * PI * 2.0, 2);
        let regalo = self.crear_objeto("gift", sitio, plano, None);
        regalo.contenido = Contenido::Regalo(dentro);
        regalo.modelo = modelo;
        regalo.giro = giro;
        regalo
    }

    /// `spawnInitialLoot()`
    pub(crate) fn botin_inicial(&mut self) {
        self.botin.clear();
        self.siguiente_botin = 1.0;
        let todo = self.por_repartir();
        self.poner_regalos(todo, GIFT_BOXES);
        self.regalos_del_arbol();
        self.regalos_con_drones();
        self.regalos_de_las_casas();
    }

    /// `spawnZoneLoot(center, radius)`: en Equipos, más regalos dentro de la zona de combate. Se compara con el agua del
    /// Valle también en el Malecón, como en Node: allá no sale ninguno.
    pub(crate) fn botin_de_la_zona(&mut self, centro: [f64; 2], radio: f64) {
        let cuantos = js::round(js::max(
            ZONE_LOOT_MIN,
            js::min(ZONE_LOOT_MAX, radio / ZONE_LOOT_M),
        ));
        let azar = &mut self.azar;
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let mut todo: Vec<PorPoner> = Vec::new();
        for _ in 0..600 {
            if todo.len() as f64 >= cuantos {
                break;
            }
            let a = azar.pedir() * PI * 2.0;
            let r = azar.pedir().sqrt() * radio * 0.85;
            let (x, z) = (centro[0] + js::cos(a) * r, centro[1] + js::sin(a) * r);
            let y = mapa.terreno(x, z);
            if y <= WATER_LEVEL + 0.8 || mapa.pendiente(x, z) > 0.55 {
                continue;
            }
            let junto = |o: &PorPoner| js::hypot(&[o.sitio.x - x, o.sitio.z - z]) < 3.0;
            if todo.iter().any(junto) {
                continue;
            }
            let (x, y, z, plano) = mapa.botin_seguro(x, y, z);
            let tipo = ["ammo", "bandage", "medkit", "armor", "throwable"][azar.indice(5)];
            todo.push(PorPoner {
                que: suelto(tipo, None),
                sitio: Punto { x, y, z },
                plano,
                fijo: false,
            });
        }
        for e in &mut todo {
            e.que.variante = variante_al_azar(e.que.tipo, azar);
        }
        let cajas = todo.len();
        self.poner_regalos(todo, cajas);
    }

    /// Los reparte en regalos (`groupIntoGifts`) y pone cada uno en su sitio.
    fn poner_regalos(&mut self, todo: Vec<PorPoner>, cajas: usize) {
        for mut grupo in en_regalos(todo, cajas, &mut self.azar) {
            for e in &mut grupo {
                montar_accesorios(&mut e.que, &mut self.azar);
            }
            let en = grupo[0];
            let dentro = grupo.iter().map(|e| e.que).collect();
            let (sitio, plano) = self.sitio_alcanzable(en.sitio, en.plano, None);
            self.crear_regalo(dentro, sitio, plano);
        }
    }

    /// `canReachSpot(at)`: ¿alguien de pie alrededor tiene línea de visión hasta un objeto puesto ahí?
    fn se_alcanza(&mut self, at: Punto) -> bool {
        let meta = [at.x, at.y + 0.16, at.z];
        for k in 0..16 {
            let a = (f64::from(k) / 16.0) * PI * 2.0;
            for d in [0.6, 1.0, 1.5] {
                let (x, z) = (at.x + js::cos(a) * d, at.z + js::sin(a) * d);
                let campo = self.campo.as_mut().expect("sin mapa");
                let y = campo.mapa.piso_bajo(x, at.y + 0.9, z);
                if at.y < y - 0.85 || at.y > y + 2.35 {
                    continue;
                }
                if hay_vision(&campo.vista(), [x, y + 0.95, z], meta, 0.22) {
                    return true;
                }
            }
        }
        false
    }

    /// `reachableSpot(at, fallback)`: el mismo sitio si se alcanza; si no (dentro del casco del helicóptero, bajo el
    /// piso de una casa), el alcanzable más cercano.
    pub(crate) fn sitio_alcanzable(
        &mut self,
        at: Punto,
        plano: bool,
        respaldo: Option<(Punto, bool)>,
    ) -> (Punto, bool) {
        if self.se_alcanza(at) {
            return (at, plano);
        }
        let mut d = 0.6;
        while d <= 6.0 {
            for k in 0..12 {
                let a = (f64::from(k) / 12.0) * PI * 2.0;
                let (s, p) = self.sitio_seguro(at.x + js::cos(a) * d, at.y, at.z + js::sin(a) * d);
                if self.se_alcanza(s) {
                    return (s, p);
                }
            }
            d += 0.6;
        }
        respaldo.unwrap_or((at, plano))
    }

    /// `spawnHouseTreeGifts()`: un regalo al pie del arbolito de cada casa y los cofres de los edificios grandes.
    fn regalos_de_las_casas(&mut self) {
        let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
        let MapaJugable::Valle(valle) = mapa else {
            return;
        };
        let casas: Vec<CasaConRegalos> = valle
            .estructuras
            .destructible_houses
            .iter()
            .map(|h| {
                (
                    h.id,
                    h.key.clone(),
                    h.tree_gift,
                    h.chests.clone().unwrap_or_default(),
                )
            })
            .collect();
        for (id, key, regalo, _) in &casas {
            let Some(at) = regalo else { continue };
            let (tiradas, con_mira, extras) = regalo_de_casa(key);
            let mut arma = arma_al_azar(&mut self.azar);
            for _ in 1..tiradas {
                let otra = arma_al_azar(&mut self.azar);
                if peso_de(otra) < peso_de(arma) {
                    arma = otra;
                }
            }
            let mut que = suelto(arma, variante_al_azar(arma, &mut self.azar));
            montar_accesorios(&mut que, &mut self.azar);
            let miras = miras_compatibles(arma);
            if con_mira && que.mira.is_none() && !miras.is_empty() {
                que.mira = Some(mira_por_peso(miras, self.azar.pedir()));
            }
            let mut dentro = vec![que];
            for tipo in extras {
                dentro.push(suelto(tipo, variante_al_azar(tipo, &mut self.azar)));
            }
            dentro.truncate(GIFT_MAX);
            self.regalo_en_casa(dentro, *at, *id, false);
        }
        for (id, key, _, cofres) in &casas {
            for (i, at) in cofres.iter().enumerate() {
                let mut dentro = Vec::new();
                for tipo in receta_de_cofre(key, i).iter().take(GIFT_MAX) {
                    if *tipo == "gun" {
                        let arma = arma_al_azar(&mut self.azar);
                        let mut que = suelto(arma, variante_al_azar(arma, &mut self.azar));
                        montar_accesorios(&mut que, &mut self.azar);
                        dentro.push(que);
                    } else {
                        dentro.push(suelto(tipo, variante_al_azar(tipo, &mut self.azar)));
                    }
                }
                self.regalo_en_casa(dentro, *at, *id, true);
            }
        }
    }

    fn regalo_en_casa(&mut self, dentro: Vec<EnRegalo>, at: [f64; 3], casa: usize, cofre: bool) {
        let sitio = Punto {
            x: at[0],
            y: at[1] + 0.02,
            z: at[2],
        };
        let regalo = self.crear_regalo(dentro, sitio, true);
        regalo.de_casa = Some((casa, cofre));
    }

    /// `spawnTreeGifts()`: los drones del árbol de Navidad del Valle, dos en la copa y uno a media escalera.
    fn regalos_del_arbol(&mut self) {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let MapaJugable::Valle(valle) = mapa else {
            return;
        };
        let e = &valle.estructuras;
        let era = e.era_structures.iter().find(|s| s.key == "arbol_navidad");
        let modelo = estructuras().modelo("arbol_navidad");
        let peldanos = modelo.and_then(|m| m.treads.as_deref());
        let (Some(arbol), Some(era), Some(peldanos)) = (&e.christmas_tree, era, peldanos) else {
            return;
        };
        let (arbol, era) = (arbol.clone(), era.clone());
        let tablas = || peldanos.as_chunks::<6>().0.iter();
        let copa = tablas().fold(f64::NEG_INFINITY, |alto, t| js::max(alto, era.y + t[5]));

        let mut arriba: Vec<(f64, f64)> = Vec::new();
        'anillos: for r in 6..=10 {
            for k in 0..16 {
                if arriba.len() >= 2 {
                    break 'anillos;
                }
                let a = (f64::from(k) / 16.0) * PI * 2.0 + 0.3;
                let x = arbol.x + js::cos(a) * f64::from(r);
                let z = arbol.z + js::sin(a) * f64::from(r);
                let aparte = |t: &(f64, f64)| js::hypot(&[t.0 - x, t.1 - z]) > 6.0;
                if libre_en_la_copa(mapa, x, z, copa) && arriba.iter().all(aparte) {
                    arriba.push((x, z));
                }
            }
        }
        for ((x, z), dron) in arriba.into_iter().zip(["drone_halcon", "drone_atlas"]) {
            let sitio = Punto {
                x,
                y: copa + 0.02,
                z,
            };
            let regalo = self.crear_regalo(vec![suelto(dron, None)], sitio, true);
            regalo.del_arbol = Some(1.2);
        }

        // Media escalera: el peldaño más cerca de la mitad del árbol
        let medio = arbol.y + arbol.height * 0.5;
        let mut mejor: Option<Punto> = None;
        for t in tablas() {
            let y = era.y + t[5];
            if mejor.is_none_or(|m| (y - medio).abs() < (m.y - medio).abs()) {
                mejor = Some(Punto {
                    x: era.x + t[0],
                    y,
                    z: era.z + t[1],
                });
            }
        }
        if let Some(p) = mejor {
            let sitio = Punto { y: p.y + 0.02, ..p };
            let regalo = self.crear_regalo(vec![suelto("drone_atlas", None)], sitio, true);
            regalo.del_arbol = Some(0.6);
        }
    }

    /// `spawnDroneGifts()`: en los mapas sin árbol, los mismos tres regalos junto a puntos de botín separados entre sí. Por
    /// bandos, los más cercanos al centro entre las bases, para que nadie los tenga en casa.
    fn regalos_con_drones(&mut self) {
        let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
        if matches!(mapa, MapaJugable::Valle(v) if v.estructuras.christmas_tree.is_some()) {
            return;
        }
        let pequeno = mapa.limites_juego().is_some();
        let mut puntos = mapa.puntos_de_botin();
        if puntos.is_empty() {
            return;
        }
        if let Some([cx, cz]) = self.partida.as_ref().map(Partida::centro) {
            let lejos = |p: &Sitio| js::hypot(&[p.x - cx, p.z - cz]);
            puntos.sort_by(|a, b| lejos(a).total_cmp(&lejos(b)));
        } else {
            for i in (1..puntos.len()).rev() {
                puntos.swap(i, self.azar.indice(i + 1));
            }
        }
        let aparte = if pequeno { 18.0 } else { 60.0 };
        let mut elegidos: Vec<Sitio> = Vec::new();
        for p in puntos {
            let lejos = |e: &Sitio| js::hypot(&[e.x - p.x, e.z - p.z]) >= aparte;
            if elegidos.iter().all(lejos) {
                elegidos.push(p);
            }
            if elegidos.len() == REGALOS_CON_DRONES.len() {
                break;
            }
        }
        for (p, dron) in elegidos.into_iter().zip(REGALOS_CON_DRONES) {
            // Un poco al lado del botín que ya hay en ese punto
            let a = self.azar.pedir() * PI * 2.0;
            let (x, z) = (p.x + js::cos(a) * 1.4, p.z + js::sin(a) * 1.4);
            let (sitio, plano) = self.sitio_seguro(x, p.y, z);
            let regalo = self.crear_regalo(vec![suelto(dron, None)], sitio, plano);
            regalo.del_arbol = Some(1.2);
            regalo.con_dron = true;
        }
    }

    /// La primera parte de `spawnInitialLoot`: qué objeto va en cada punto.
    fn por_repartir(&mut self) -> Vec<PorPoner> {
        let azar = &mut self.azar;
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let mut todo: Vec<PorPoner> = Vec::new();

        let mut catalogo = catalogo();
        for (tipo, copias) in [
            ("armor", ARMOR_CATALOG_COPIES),
            ("shield", SHIELD_CATALOG_COPIES),
        ] {
            for _ in 0..copias {
                let i = azar.indice(catalogo.len() + 1);
                catalogo.insert(i, suelto(tipo, None));
            }
        }
        // Bebidas: unas pocas de cada una, también mezcladas
        for _ in 0..DRINK_CATALOG_COPIES {
            for (id, ..) in crate::bebidas::BEBIDAS {
                let i = azar.indice(catalogo.len() + 1);
                catalogo.insert(i, suelto(BEBIDA, Some(id)));
            }
        }
        let mut puntos = mapa.puntos_de_botin();
        let puntos_del_mapa = puntos.len();
        puntos.retain(|_| azar.pedir() < LOOT_SPOT_USE);
        barajar(&mut puntos, azar);

        // Un punto con tipo preferido lo conserva, con la variante del catálogo si le queda alguna
        for p in &puntos {
            let Some(tipo) = p.preferred_type else {
                continue;
            };
            let guardada = catalogo.iter().position(|e| e.tipo == tipo);
            let variante = match guardada {
                Some(i) => catalogo.remove(i).variante,
                None => variante_al_azar(tipo, azar),
            };
            todo.push(PorPoner {
                que: suelto(tipo, variante),
                sitio: Punto {
                    x: p.x,
                    y: p.y,
                    z: p.z,
                },
                plano: p.on_flat_structure,
                fijo: true,
            });
        }
        // Los demás reparten el resto del catálogo y, agotado, botín al azar
        let mut pendiente = catalogo.into_iter();
        let que_toca = |pendiente: &mut std::vec::IntoIter<EnRegalo>, azar: &mut Azar| {
            pendiente.next().unwrap_or_else(|| {
                let tipo = tipo_al_azar(azar);
                suelto(tipo, variante_al_azar(tipo, azar))
            })
        };
        for p in puntos.iter().filter(|p| p.preferred_type.is_none()) {
            todo.push(PorPoner {
                que: que_toca(&mut pendiente, azar),
                sitio: Punto {
                    x: p.x,
                    y: p.y,
                    z: p.z,
                },
                plano: p.on_flat_structure,
                fijo: false,
            });
        }
        // Los sueltos: en un escenario, unos pocos dentro de sus paredes; en el Valle, hasta acabar además el catálogo
        let limites = mapa.limites_juego();
        let en_el_campo = match limites {
            Some(_) => SCENARIO_FIELD_SPOTS,
            None => {
                let sin_usar = puntos_del_mapa - puntos.len();
                LOOT_FIELD_SPOTS + sin_usar + LOOT_EXPECTED_SPOTS.saturating_sub(puntos_del_mapa)
            }
        };
        // El Malecón va a lo largo del río, con el agua más abajo; `limitPosition` marca su lado de la ciudad
        let agua = mapa.nivel_agua().unwrap_or(WATER_LEVEL);
        let (medio_campo, sobre_el_agua) = match mapa {
            MapaJugable::Malecon(_) => (mapa.medio_ancho().unwrap_or(300.0) - 10.0, 0.1),
            _ => (FIELD_HALF_VALLE, 0.8),
        };
        let mut puestos = 0;
        for _ in 0..INTENTOS_SUELTOS {
            if puestos >= en_el_campo && (limites.is_some() || pendiente.len() == 0) {
                break;
            }
            let (x, z) = match limites {
                Some([min_x, max_x, min_z, max_z]) => (
                    min_x + 3.0 + azar.pedir() * (max_x - min_x - 6.0),
                    min_z + 3.0 + azar.pedir() * (max_z - min_z - 6.0),
                ),
                None => (
                    (azar.pedir() - 0.5) * 2.0 * medio_campo,
                    (azar.pedir() - 0.5) * 2.0 * medio_campo,
                ),
            };
            let fuera = match mapa {
                MapaJugable::Valle(_) => (x - river_center_x(z)).abs() < ORILLA_VALLE,
                MapaJugable::Escenario(_) => false,
                MapaJugable::Malecon(_) => {
                    let limite = mapa.limitar_posicion(x, z, MARGEN_MALECON);
                    limite != Some((x, z)) || mapa.en_agua(x, agua + 0.2, z)
                }
            };
            if fuera {
                continue;
            }
            // El Carguero tiene pisos (`multiLevel`): su suelo no es el del terreno
            let y = if mapa.map_id() == IdEscenario::Carguero.map_id() {
                mapa.suelo(x, z, None)
            } else {
                mapa.terreno(x, z)
            };
            if y <= agua + sobre_el_agua || y >= 40.0 || mapa.pendiente(x, z) > 0.55 {
                continue;
            }
            let ocupado = mapa.exclusion();
            if !ocupado.puede_colocar(x, z, 0.95) {
                continue;
            }
            ocupado.registrar(x, z, 0.9);
            let (x, y, z, plano) = mapa.botin_seguro(x, y, z);
            puestos += 1;
            todo.push(PorPoner {
                que: que_toca(&mut pendiente, azar),
                sitio: Punto { x, y, z },
                plano,
                fijo: false,
            });
        }
        todo
    }

    /// `spawnCrate(contents, x, y, z, meta)`: el id de la caja, si hay algo que guardar. Sin dueño, es la de un paquete
    /// aéreo.
    pub(crate) fn soltar_caja(
        &mut self,
        dentro: Vec<Entrada>,
        en: Punto,
        dueno: Option<String>,
    ) -> Option<String> {
        if dentro.is_empty() {
            return None;
        }
        let (sitio, plano) = self.sitio_seguro(en.x, en.y, en.z);
        let caja = self.crear_objeto("crate", sitio, plano, None);
        caja.contenido = Contenido::Caja(dentro);
        caja.del_avion = dueno.is_none();
        caja.dueno = dueno;
        let (id, datos) = (caja.id.clone(), caja.json());
        self.emitir("loot_spawned", json!({ "items": [datos] }));
        Some(id)
    }

    /// `syncPrimaries(p)` de todos los que juegan, como al mandar `self_state` (`sendSelfStates`).
    pub(crate) fn sincronizar_principales(&mut self) {
        for p in self.jugadores.values_mut() {
            if !p.es_bot && !p.mirando {
                sincronizar_primarias(&mut p.lleva);
            }
        }
    }
}

/// `free(x, z, y)` de `spawnTreeGifts`: hay piso a esa altura y nada sólido a la altura del pecho.
fn libre_en_la_copa(mapa: &mut MapaJugable, x: f64, z: f64, y: f64) -> bool {
    if (mapa.piso_bajo(x, y + 1.0, z) - y).abs() > 0.4 {
        return false;
    }
    let cerca = mapa.colisiones().cerca(x, z, 1.2, 1.2);
    let col = mapa.colisionadores();
    let estorba = |&id: &usize| {
        let c = col.colisionador(id);
        let [min_x, max_x, min_z, max_z] = c.xz();
        matches!(c.forma, Forma::Caja { .. })
            && !c.walkable_top
            && max_x > x - 0.8
            && min_x < x + 0.8
            && max_z > z - 0.8
            && min_z < z + 0.8
            && c.min_y() < y + 1.2
            && c.max_y() > y + 0.3
    };
    !cerca.iter().any(estorba)
}
/// `DRONE_GIFT_CONTENTS`: qué dron trae cada regalo de un mapa sin árbol de Navidad.
const REGALOS_CON_DRONES: [&str; 3] = ["drone_halcon", "drone_atlas", "drone_atlas"];
/// `GIFT_SCATTER_MIN` y `GIFT_SCATTER_MAX`: a cuánto cae lo que sale de un regalo.
const GIFT_SCATTER_MIN: f64 = 2.1;
const GIFT_SCATTER_MAX: f64 = 2.9;
/// Alcance de recoger a mano, y el de un tipo que no dice el suyo.
const ALCANCE_A_MANO: f64 = 3.6;
const ALCANCE_DE_SIEMPRE: f64 = 1.7;

/// `AUTO_LOOT_RADIUS2`: antes que nada, la distancia (al cuadrado).
fn radio_automatico_2() -> f64 {
    let radios = cocora_rules::datos::TIPOS_BOTIN.iter();
    let mayor = radios.fold(ALCANCE_DE_SIEMPRE, |m, (_, b)| js::max(m, b.pickup_radius));
    js::pow(mayor + 0.1, 2.0)
}

/// `LOOT_TYPES[type] || LOOT_TYPES.ammo`
fn ficha_de(tipo: &str) -> &'static Botin {
    let ficha = tipo_botin(tipo).or_else(|| tipo_botin("ammo"));
    ficha.expect("sin tipos de botín")
}

impl Sala {
    /// Lo que recoge solo al pasar (en `stepTick`). Por índice: lo que sale de un regalo o de un arma soltada en este
    /// recorrido también se mira.
    pub(crate) fn recoger_al_pasar(&mut self, i: usize) {
        if !self.jugadores[i].en_tierra() || self.jugadores[i].abatido.is_some() {
            return;
        }
        let alcance_2 = radio_automatico_2();
        let mut k = 0;
        while let Some((id, o)) = self.botin.get_index(k) {
            let p = &self.jugadores[i];
            let (dx, dz) = (o.x - p.cuerpo.x, o.z - p.cuerpo.z);
            let suya = o.soltada.as_ref().is_some_and(|s| s.por == p.id);
            let sola = ficha_de(o.tipo).auto_pickup
                || p.es_bot
                || (p.lleva.equipped == "fists" && !matches!(o.tipo, "melee" | "crate" | "gift"))
                // Quien lanzó su arma blanca recoge esa u otra al pasar por encima
                || (o.tipo == "melee" && p.a_punos() && p.guardada.is_none());
            if dx * dx + dz * dz > alcance_2 || suya || !sola {
                k += 1;
                continue;
            }
            let id = id.clone();
            if self.alcanza(i, &id, false) {
                self.recoger(i, &id, false);
            }
            // Si lo recogió, en `k` quedó el que seguía
            if self.botin.get_index(k).is_some_and(|(otro, _)| *otro == id) {
                k += 1;
            }
        }
    }

    /// `canPlayerReachLoot(p, item, manual)`
    fn alcanza(&self, i: usize, id: &str, a_mano: bool) -> bool {
        let (p, o) = (&self.jugadores[i], &self.botin[id]);
        if o.tipo == "gift" && o.abierto {
            return false;
        }
        let c = &p.cuerpo;
        let alcance = if a_mano {
            ALCANCE_A_MANO
        } else {
            ficha_de(o.tipo).pickup_radius
        };
        if js::hypot(&[o.x - c.x, o.z - c.z]) > alcance {
            return false;
        }
        let alto = p.alto();
        if o.y < c.y - 0.85 || o.y > c.y + alto + 0.55 {
            return false;
        }
        let tolerancia = if a_mano { 0.3 } else { 0.22 };
        let campo = self.campo.as_ref().expect("sin mapa");
        let rayos = campo.vista();
        let ve_desde = |y: f64| {
            let a = [o.x, o.y + 0.16, o.z];
            hay_vision(&rayos, [c.x, y, c.z], a, tolerancia)
        };
        ve_desde(c.y + 0.95) || (a_mano && ve_desde(c.y + js::max(1.2, alto - 0.15)))
    }

    /// `handlePickup(socketId, lootId)`
    pub(crate) fn recoger_a_mano(&mut self, id: &str, objeto: &str) {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        let hay = self.jugadores[i].en_tierra() && self.botin.contains_key(objeto);
        if hay && self.alcanza(i, objeto, true) {
            self.recoger(i, objeto, true);
        }
    }

    /// `handleCrateTake(socketId, lootId, index)`
    pub(crate) fn tomar_de_la_caja(&mut self, id: &str, objeto: &str, cual: &Value) {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        let caja = self.botin.get(objeto).map(|o| &o.contenido);
        let Some(Contenido::Caja(dentro)) = caja.filter(|_| self.jugadores[i].en_tierra()) else {
            return;
        };
        let cual = match cual.as_f64() {
            Some(n) if n < dentro.len() as f64 => Toma::Una(n as usize),
            None if cual == "all" => Toma::Todo,
            _ => return,
        };
        if self.alcanza(i, objeto, true) {
            self.vaciar_caja(i, objeto, cual);
        }
    }

    /// `takeFromCrateItem(p, item, index)`
    fn vaciar_caja(&mut self, i: usize, objeto: &str, cual: Toma) {
        let p = &mut self.jugadores[i];
        let o = &mut self.botin[objeto];
        let Contenido::Caja(dentro) = &mut o.contenido else {
            return;
        };
        let (queda, tomo) = tomar_de_caja(&mut p.lleva, dentro.clone(), cual);
        if !tomo {
            return;
        }
        let publico = json!({
            "lootId": objeto,
            "contents": caja_json(&queda),
            "playerId": p.id,
        });
        let vacia = queda.is_empty();
        *dentro = queda;
        let mut privado = publico.clone();
        let l = &p.lleva;
        for (k, v) in [
            ("medkits", json!(l.medkits)),
            ("bandages", json!(l.bandages)),
            ("drinks", json!(p.bebidas)),
            ("shield", json!(l.shield)),
            ("equipped", json!(l.equipped)),
            ("weapons", armas_json(&l.armas)),
            ("reserveAmmo", json!(l.reserve_ammo)),
            ("throwables", mapa_json(&l.throwables)),
            ("weaponSkins", mapa_json(&l.weapon_skins)),
        ] {
            privado[k] = v;
        }
        if vacia {
            self.botin.shift_remove(objeto);
        }
        self.avisar_a_cada_uno(i, "crate_taken", &publico, &privado);
    }

    /// Un aviso a cada persona: a la `i`, con su inventario.
    fn avisar_a_cada_uno(
        &mut self,
        i: usize,
        nombre: &'static str,
        publico: &Value,
        privado: &Value,
    ) {
        let personas = self.jugadores.values().enumerate();
        let personas: Vec<_> = personas
            .filter(|(_, p)| !p.es_bot)
            .map(|(k, p)| (p.id.clone(), if k == i { privado } else { publico }))
            .collect();
        for (id, datos) in personas {
            self.emitir_a(&id, nombre, datos.clone());
        }
    }

    /// `openGift(p, item)`: lo de adentro cae alrededor, a la vista.
    fn abrir_regalo(&mut self, i: usize, objeto: &str) {
        let regalo = &mut self.botin[objeto];
        if regalo.abierto {
            return;
        }
        regalo.abierto = true;
        let dentro = match std::mem::replace(&mut regalo.contenido, Contenido::Regalo(Vec::new())) {
            Contenido::Regalo(dentro) => dentro,
            _ => Vec::new(),
        };
        let en = Punto {
            x: regalo.x,
            y: regalo.y,
            z: regalo.z,
        };
        let cerca = regalo
            .del_arbol
            .or(regalo.de_casa.map(|_| HOUSE_GIFT_SCATTER));
        let en_plano = regalo.plano;
        let n = js::max(1.0, dentro.len() as f64);
        let inicio = self.azar.pedir() * PI * 2.0;
        let mut salieron = Vec::new();
        for (k, e) in dentro.iter().enumerate() {
            let a = inicio + (k as f64 / n) * PI * 2.0 + (self.azar.pedir() - 0.5) * 0.5;
            // Los del árbol dejan lo suyo cerca, sin pedir azar
            let mut r = cerca.unwrap_or_else(|| {
                GIFT_SCATTER_MIN + self.azar.pedir() * (GIFT_SCATTER_MAX - GIFT_SCATTER_MIN)
            });
            let mut lugar = None;
            for _ in 0..3 {
                let (s, plano) =
                    self.sitio_seguro(en.x + js::cos(a) * r, en.y, en.z + js::sin(a) * r);
                r *= 0.6;
                let campo = self.campo.as_ref().expect("sin mapa");
                let rayos = campo.vista();
                let de = [en.x, en.y + 0.5, en.z];
                if hay_vision(&rayos, de, [s.x, s.y + 0.3, s.z], 0.2) {
                    lugar = Some((s, plano));
                    break;
                }
            }
            // Sin sitio a la vista hacia ese lado: se prueban los demás
            for j in 1..8 {
                if lugar.is_some() {
                    break;
                }
                let b = a + (f64::from(j) * PI) / 4.0;
                let (s, plano) =
                    self.sitio_seguro(en.x + js::cos(b) * 0.9, en.y, en.z + js::sin(b) * 0.9);
                let campo = self.campo.as_ref().expect("sin mapa");
                if hay_vision(
                    &campo.vista(),
                    [en.x, en.y + 0.5, en.z],
                    [s.x, s.y + 0.3, s.z],
                    0.2,
                ) {
                    lugar = Some((s, plano));
                }
            }
            // Ninguno a la vista: en el sitio del propio regalo, que es donde alcanzó quien lo abrió
            let (s, plano) = lugar.unwrap_or((en, en_plano));
            let (s, plano) = self.sitio_alcanzable(s, plano, Some((en, en_plano)));
            let o = self.crear_objeto(e.tipo, s, plano, e.variante);
            o.mira = e.mira;
            o.silenciador = e.silenciador;
            o.de_regalo = Some(objeto.to_string());
            salieron.push(o.json());
        }
        let datos = json!({ "lootId": objeto, "playerId": self.jugadores[i].id });
        self.emitir("gift_opened", datos);
        if !salieron.is_empty() {
            self.emitir("loot_spawned", json!({ "items": salieron }));
        }
    }

    /// `handleDropWeapon(socketId)`
    pub(crate) fn soltar_la_empunada(&mut self, id: &str) {
        // En la Carrera de armas, el arma es la de su nivel
        if { self.partida.as_ref() }.is_some_and(|p| matches!(p.tipo, Tipo::Carrera(_))) {
            return;
        }
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        if self.jugadores[i].en_tierra() {
            self.soltar_arma(i, self.jugadores[i].lleva.equipped);
        }
    }

    /// `dropWeaponSlot(p, type)`
    fn soltar_arma(&mut self, i: usize, tipo: &'static str) {
        let l = &self.jugadores[i].lleva;
        let Some(a) = arma(tipo).filter(|_| l.armas.tiene(tipo) && es_arma_de_fuego(tipo)) else {
            return;
        };
        let c = &self.jugadores[i].cuerpo;
        let (x, z) = (c.x + js::sin(c.yaw) * 0.9, c.z + js::cos(c.yaw) * 0.9);
        let variante = l.weapon_skins.get(tipo);
        let (sitio, plano) = self.sitio_seguro(x, c.y, z);
        let ranura = self.jugadores[i].lleva.armas.get(tipo).copied();
        let ranura = ranura.unwrap_or_default();
        let entero = |v: f64| js::max(0.0, f64::from(js::to_int32(v)));
        let soltada = Soltada {
            por: self.jugadores[i].id.clone(),
            mag: entero(ranura.mag),
            reserva: a.own_reserve.then(|| entero(ranura.reserve)),
        };
        let o = self.crear_objeto(tipo, sitio, plano, variante);
        o.soltada = Some(soltada);
        let objeto = o.json();

        let p = &mut self.jugadores[i];
        if let Some(r) = p.lleva.armas.get_mut(tipo) {
            r.unlocked = false;
            r.mag = 0.0;
            if a.own_reserve {
                r.reserve = 0.0;
            }
        }
        if p.recarga_arma == Some(tipo) {
            p.dejar_recarga();
        }
        if p.lleva.equipped == tipo {
            let armas = &p.lleva.armas;
            let mut de_mejor_a_peor = RANURAS_ARMAS.iter().rev().filter(|w| **w != LANZABLE);
            p.lleva.equipped = de_mejor_a_peor.find(|w| armas.tiene(w)).unwrap_or(&"fists");
        }
        let mut datos = json!({
            "type": tipo,
            "equipped": p.lleva.equipped,
            "weapons": armas_json(&p.lleva.armas),
            "reserveAmmo": p.lleva.reserve_ammo,
        });
        if let Some(v) = variante {
            datos["variant"] = json!(v);
        }
        let (id, es_bot) = (p.id.clone(), p.es_bot);
        self.emitir("loot_spawned", json!({ "items": [objeto] }));
        if !es_bot {
            self.emitir_a(&id, "weapon_dropped", datos);
        }
    }

    /// `applyLootToPlayer(p, item, manual)`
    fn recoger(&mut self, i: usize, id: &str, a_mano: bool) {
        let o = self.botin[id].clone();
        match o.tipo {
            "crate" => return self.vaciar_caja(i, id, Toma::Todo),
            "gift" => return self.abrir_regalo(i, id),
            _ => {}
        }
        if let Some(tipo) = o.tipo.strip_prefix("drone_").and_then(TipoDron::desde) {
            let tecla = match tipo {
                TipoDron::Atlas => "J",
                TipoDron::Halcon => "K",
            };
            let mensaje = format!("¡{}! Pulsa {tecla} para activarlo", tipo.nombre());
            if !self.dar_dron(i, tipo, Some(&mensaje)) {
                return;
            }
        }
        if es_arma_de_fuego(o.tipo) {
            if let Some(otra) = arma_del_grupo(&mut self.jugadores[i].lleva, o.tipo) {
                if !a_mano {
                    return;
                }
                self.soltar_arma(i, otra);
                self.jugadores[i].lleva.equipped = o.tipo;
            }
            self.jugadores[i].tomar_arma(&o);
        } else if !self.jugadores[i].tomar(&o) {
            return;
        }

        self.botin.shift_remove(id);
        let p = &self.jugadores[i];
        let mut publico = json!({ "lootId": id, "type": o.tipo, "playerId": p.id });
        if let Some(v) = o.variante {
            publico["variant"] = json!(v);
        }
        if a_mano {
            publico["manual"] = json!(true);
        }
        let mut privado = publico.clone();
        if let Some(mira) = mira_de(o.tipo).or(o.mira) {
            privado["sight"] = json!(mira);
        }
        if o.tipo == SILENCIADOR || o.silenciador {
            privado["suppressor"] = json!(true);
        }
        let l = &p.lleva;
        for (k, v) in [
            ("attachments", accesorios_json(&p.accesorios)),
            ("hp", json!(p.hp)),
            ("armor", json!(p.blindaje)),
            ("shield", json!(l.shield)),
            ("medkits", json!(l.medkits)),
            ("bandages", json!(l.bandages)),
            ("drinks", json!(p.bebidas)),
            ("equipped", json!(l.equipped)),
            ("weapons", armas_json(&l.armas)),
            ("reserveAmmo", json!(l.reserve_ammo)),
            ("throwables", mapa_json(&l.throwables)),
            ("weaponSkins", mapa_json(&l.weapon_skins)),
        ] {
            privado[k] = v;
        }
        self.avisar_a_cada_uno(i, "loot_picked", &publico, &privado);
    }
}

impl Jugador {
    /// La parte de las armas de `applyLootToPlayer`.
    fn tomar_arma(&mut self, o: &Objeto) {
        let Some(a) = arma(o.tipo) else {
            return;
        };
        let l = &mut self.lleva;
        let Some(r) = l.armas.get_mut(a.id) else {
            return;
        };
        let ya_estaba = std::mem::replace(&mut r.unlocked, true);
        let inicial = |falta: f64| a.start_ammo.filter(|n| *n != 0.0).unwrap_or(falta);
        match (&o.soltada, a.own_reserve) {
            (Some(s), true) if ya_estaba => r.reserve += s.mag + s.reserva.unwrap_or(0.0),
            (Some(s), propia) if !ya_estaba => {
                r.mag = s.mag;
                if propia {
                    r.reserve = s.reserva.unwrap_or(0.0);
                }
            }
            (Some(s), _) => l.reserve_ammo += s.mag,
            (None, true) => {
                if !ya_estaba {
                    r.mag = a.mag_size;
                }
                r.reserve += inicial(2.0);
            }
            (None, false) if ya_estaba => l.reserve_ammo += js::round(inicial(24.0) * 0.75),
            (None, false) => {
                r.mag = a.mag_size;
                l.reserve_ammo += inicial(30.0);
            }
        }
        if let Some(v) = o.variante {
            l.weapon_skins.poner(a.id, v);
        }
        // Un bot se queda además con la de ranura más alta
        let mejor = || a.slot > arma(l.equipped).map_or(0.0, |e| e.slot);
        if l.equipped == "fists" || (self.es_bot && mejor()) {
            l.equipped = a.id;
        }
        if let Some(mira) = o.mira {
            self.montar(mira);
        }
        if o.silenciador {
            self.montar(SILENCIADOR);
        }
    }

    /// `p.attachments[id] = true`: `false` si ya lo tenía.
    fn montar(&mut self, accesorio: &'static str) -> bool {
        let nuevo = !self.accesorios.contains(&accesorio);
        if nuevo {
            self.accesorios.push(accesorio);
        }
        nuevo
    }

    /// El resto de `applyLootToPlayer`: `false` si no le cabe o ya lo tiene.
    fn tomar(&mut self, o: &Objeto) -> bool {
        let l = &mut self.lleva;
        match o.tipo {
            "melee" => match o.variante {
                Some(v) if l.weapon_skins.get("fists") != Some(v) => {
                    l.weapon_skins.poner("fists", v);
                    self.guardada = None; // si iba a puños con otra guardada, esta la reemplaza
                    self.cadena.paso = None;
                }
                _ => return false,
            },
            LANZABLE => {
                let Some((tipo, cfg)) = o.variante.and_then(|v| Some((v, explosivo(v)?))) else {
                    return false;
                };
                let (tiene, tope) = (
                    l.throwables.get(tipo).unwrap_or(0.0),
                    cfg.max_carry.unwrap_or(0.0),
                );
                if tiene >= tope {
                    return false;
                }
                l.throwables
                    .poner(tipo, js::min(tope, tiene + o.cuantos.unwrap_or(1.0)));
                if let Some(r) = l.armas.get_mut(LANZABLE) {
                    r.unlocked = true;
                }
                let elegido = l.weapon_skins.get(LANZABLE);
                if elegido.and_then(|e| l.throwables.get(e)).unwrap_or(0.0) <= 0.0 {
                    l.weapon_skins.poner(LANZABLE, tipo);
                }
            }
            SILENCIADOR => return self.montar(SILENCIADOR),
            "armor" if self.blindaje < ARMOR_MAX => self.blindaje = ARMOR_MAX,
            "shield" if l.shield < SHIELD_MAX => l.shield = SHIELD_MAX,
            "ammo" => l.reserve_ammo += ficha_de("ammo").amount.unwrap_or(0.0),
            "medkit" if l.medkits < 3.0 => l.medkits += 1.0,
            "bandage" if l.bandages < 5.0 => l.bandages += 1.0,
            BEBIDA => return self.guardar_bebida(o.variante),
            "drone_atlas" | "drone_halcon" => {} // ya lo guardó `dar_dron`
            _ => return mira_de(o.tipo).is_some_and(|m| self.montar(m)),
        }
        true
    }

    /// `getParticipantHeight(p)`
    pub(crate) fn alto(&self) -> f64 {
        if self.sentado() {
            return SEATED_HEIGHT;
        }
        let c = &self.cuerpo;
        if c.is_prone || c.is_diving {
            return PLAYER_PRONE_HEIGHT;
        }
        if c.is_sliding {
            return PLAYER_SLIDE_HEIGHT;
        }
        let cubierto = if c.cover_mode > 0.0 {
            alto_impacto(c)
        } else {
            None
        };
        cubierto.unwrap_or(if c.is_crouching {
            PLAYER_CROUCH_HEIGHT
        } else {
            PLAYER_HEIGHT
        })
    }
}
