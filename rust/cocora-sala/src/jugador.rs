//! Un participante de la sala (`createFreshParticipant` de `server/gameRoom.js`): su cuerpo, lo que lleva y su lugar en
//! la partida.

use crate::abatidos::{Abatido, Reanimacion};
use crate::avion::Cabina;
use crate::bots::Memoria;
use crate::bots_equipo::Puesto;
use crate::explosivos::Fuego;
use crate::rebobinado::Pasado;
use crate::vehiculos::Atropello;
use crate::zombis::Zombi;
use cocora_rules::disparo::RelojTiro;
use cocora_rules::equipos::Bando;
use cocora_rules::grupos::{Inventario, Mapa, Portador};
use cocora_rules::melee::Cadena;
use cocora_rules::recarga::TipoRecarga;
use cocora_sim::config_datos::{parachute_config, player_state, swim_config};
use cocora_sim::estado::{Entrada, EstadoJugador};
use serde_json::{json, Map, Value};
use std::collections::VecDeque;

/// `reserveAmmo` de quien acaba de entrar y al empezar una ronda.
pub const MUNICION_INICIAL: f64 = 24.0;

/// Un punto del mundo (`{ x, y, z }`).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Punto {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Punto {
    pub fn en([x, y, z]: [f64; 3]) -> Punto {
        Punto { x, y, z }
    }
}

#[derive(Clone, Debug)]
pub struct Jugador {
    pub id: String,
    pub nombre: String,
    pub es_bot: bool,
    /// `isDummy`: muñeco de tiro de la Práctica; cuenta como bot, pero sin memoria.
    pub muneco: bool,
    /// Posición, velocidad y postura: lo que mueve `cocora-sim`.
    pub cuerpo: EstadoJugador,
    /// Armas, munición, curas, escudo y lanzables. `lleva.equipped` y `lleva.shield` mandan sobre los de `cuerpo`.
    pub lleva: Portador,
    /// `attachments`: miras y silenciador, en el orden en que llegaron.
    pub accesorios: Vec<&'static str>,
    /// `drinks`: las bebidas que lleva, en el orden en que las recogió, y la que le hace efecto.
    pub bebidas: Vec<&'static str>,
    pub efecto: Option<crate::bebidas::EnEfecto>,
    /// `preferredSkins`: las apariencias elegidas en la armería.
    pub skins_elegidas: Option<Mapa<&'static str>>,
    /// `colorIdx`
    pub color: f64,
    /// `loadout.character` y `loadout.parachute`
    pub personaje: &'static str,
    pub paracaidas: &'static str,
    /// `level`: el del perfil, para la vitrina de la sala.
    pub nivel: f64,

    pub vivo: bool,
    /// `spectating`
    pub mirando: bool,
    /// `away`: perdió la red.
    pub ausente: bool,
    /// `droneItems`: cuántos Atlas y Halcones guarda. `None` antes de la primera partida: los da `resetDrones` al empezar.
    pub drones: Option<[f64; 2]>,
    /// `droneControl`: el dron que maneja.
    pub dron: Option<String>,
    /// Ya no es `undefined` lo que Node manda como `control`: pasó por `resetDrones` o usó uno.
    pub(crate) dron_dicho: bool,
    /// `leftMatch`
    pub se_fue: bool,
    /// `godMode`, `testDeadAt` y `testPassive`, del campo de pruebas: nada lo hiere, desde cuándo está caído (0: no lo
    /// está) y el bot que no se mueve.
    pub dios: bool,
    pub(crate) caido_en: f64,
    pub(crate) quieto: bool,

    pub hp: f64,
    pub hp_max: f64,
    /// `armor`
    pub blindaje: f64,
    /// `breath`
    pub aliento: f64,
    /// `drownDamageAccum`
    pub ahogo: f64,
    /// `ridingAttraction` del carrusel (`type: 'carousel'`); el de la rueda va en `cuerpo.riding_attraction`.
    pub en_carrusel: bool,

    pub bando: Option<Bando>,
    /// `teamPref`
    pub bando_elegido: Option<Bando>,
    pub bajas: f64,
    pub puesto: f64,
    /// `downed` y lo suyo: tendido, con «Revivir».
    pub abatido: Option<Abatido>,
    /// `reviveSpotCache`: desde dónde lo levanta un bot, y para qué sitio se buscó.
    pub puesto_visto: Option<([f64; 2], Option<Puesto>)>,
    /// `reviving`
    pub reviviendo: Option<Reanimacion>,
    /// `reviveShiftX` y `reviveShiftZ`: lo que se acerca su cuerpo al caído que reanima.
    pub acercado: [f64; 2],

    /// `healingUntil` y `healingItem`
    pub cura_hasta: f64,
    pub cura: Option<&'static str>,
    /// `healEnd` y `healEndSeq`: cómo acabó la última cura y cuántas van.
    pub fin_de_cura: Option<&'static str>,
    pub curas: u32,
    /// `reloadingUntil` y `reloadWeapon`
    pub recarga_hasta: f64,
    pub recarga_arma: Option<&'static str>,
    /// `reloadKind` y `reloadInserts`: cuándo entra cada tanda de balas y de cuántas es.
    pub recarga_tipo: Option<TipoRecarga>,
    pub recarga_tandas: Option<VecDeque<(f64, f64)>>,
    /// `equippedAt` y `weaponReadyAt`
    pub empunada_en: f64,
    pub arma_lista: f64,

    /// `lastShotAt` y `burstLeft`
    pub reloj: RelojTiro,
    /// `comboStep` y `comboAt`: por dónde va la cadena de golpes.
    pub cadena: Cadena,
    /// `sheathed`: el arma blanca que guardó para ir a puños.
    pub guardada: Option<&'static str>,
    /// `hitSeq`: cuántos golpes le han llegado.
    pub(crate) golpes: u32,
    /// `suppressorFitted` y `adsShot`: cómo mandó su último tiro.
    pub silenciador_puesto: bool,
    pub tiro_con_mira: bool,
    /// `posHistory`
    pub recorrido: VecDeque<Pasado>,
    pub(crate) atropello: Atropello,
    pub fuego: Fuego,

    /// `ai`: lo que recuerda un bot. Una persona no tiene.
    pub ia: Option<Box<Memoria>>,
    /// `teamBot`: entró a completar un bando y se va con la partida.
    pub bot_de_equipo: bool,
    /// `isZombie`: es un zombi del Modo Zombie, con lo suyo (`zombis.rs`).
    pub zombi: Option<Box<Zombi>>,
    /// `fallPeakY` de un bot: desde dónde viene cayendo.
    pub pico_caida: f64,
    /// `lastAlertedById` y `alertedUntil`: a quién oyó o quién le dio, y hasta cuándo lo busca.
    pub alertado_por: Option<String>,
    pub alertado_hasta: f64,
    /// `stunnedUntil`: solo lo miran los bots.
    pub aturdido_hasta: f64,

    pub pasos: PasosPendientes,
    pub gesto: Gesto,
    /// `emoteSeq`: cuántos bailes ha empezado.
    pub bailes: u32,

    /// `adsHeld`: con la mira a la cara.
    pub apunta: bool,
    /// `animWalk`: por dónde va el paso al andar.
    pub andar: f64,
    /// `jumpAltitude`
    pub altura_de_salto: f64,
    pub cabina: Cabina,
    /// `selfSig`: lo privado que ya sabe su cliente.
    pub privado: Option<Value>,
    /// `nearSig`: la vida y el cargador de quien ve de cerca que ya sabe su cliente.
    pub cerca: Option<Value>,
}

/// Los pasos que mandó el cliente y aún no corren, y cuántos se le deben (`server/room/playerActions.js`).
#[derive(Clone, Debug, Default)]
pub struct PasosPendientes {
    /// `inputQueue`: número de paso y entrada
    pub cola: VecDeque<(f64, Entrada)>,
    /// `lastProcessedSeq`
    pub ultimo: f64,
    /// `stepCredit` y `stepBank`
    pub credito: f64,
    pub banco: f64,
    /// `silentTicks`: ticks sin entradas (`None`, aún no manda la primera).
    pub callado: Option<f64>,
    /// `resyncTicks`
    pub resincronia: f64,
}

/// El baile en curso (`emote`, `emoteUntil`) y el que espera su paso (`emotePending`).
#[derive(Clone, Debug, Default)]
pub struct Gesto {
    pub activo: Option<&'static str>,
    pub hasta: f64,
    pub pendiente: Option<GestoPendiente>,
}

#[derive(Clone, Debug)]
pub struct GestoPendiente {
    pub id: &'static str,
    pub seq: Option<f64>,
    pub hasta: f64,
}

impl Jugador {
    /// `createFreshParticipant(id, name, isBot)` sin el azar de los bots, que gasta `Sala`.
    pub fn nuevo(id: &str, nombre: &str, es_bot: bool) -> Jugador {
        let mut cuerpo = EstadoJugador::nuevo();
        cuerpo.state = player_state::LOBBY;
        Jugador {
            id: id.to_string(),
            nombre: nombre_limpio(nombre),
            es_bot,
            muneco: false,
            cuerpo,
            lleva: Portador {
                reserve_ammo: MUNICION_INICIAL,
                ..Portador::default()
            },
            accesorios: Vec::new(),
            skins_elegidas: None,
            color: 0.0,
            personaje: "auto",
            paracaidas: "auto",
            nivel: 1.0,
            vivo: true,
            mirando: false,
            ausente: false,
            drones: None,
            dron: None,
            dron_dicho: false,
            se_fue: false,
            dios: false,
            caido_en: 0.0,
            quieto: false,
            hp: 100.0,
            hp_max: 100.0,
            blindaje: 0.0,
            aliento: swim_config::MAX_BREATH,
            ahogo: 0.0,
            bando: None,
            bando_elegido: None,
            bajas: 0.0,
            puesto: 0.0,
            abatido: None,
            puesto_visto: None,
            reviviendo: None,
            acercado: [0.0; 2],
            cura_hasta: 0.0,
            cura: None,
            fin_de_cura: None,
            curas: 0,
            recarga_hasta: 0.0,
            recarga_arma: None,
            recarga_tipo: None,
            recarga_tandas: None,
            empunada_en: 0.0,
            arma_lista: 0.0,
            reloj: RelojTiro::default(),
            cadena: Cadena::default(),
            guardada: None,
            bebidas: Vec::new(),
            efecto: None,
            golpes: 0,
            silenciador_puesto: false,
            tiro_con_mira: false,
            recorrido: VecDeque::new(),
            atropello: None,
            fuego: Fuego::default(),
            ia: None,
            bot_de_equipo: false,
            zombi: None,
            pico_caida: 20.0,
            alertado_por: None,
            alertado_hasta: 0.0,
            aturdido_hasta: 0.0,
            pasos: PasosPendientes::default(),
            en_carrusel: false,
            gesto: Gesto::default(),
            bailes: 0,
            apunta: false,
            andar: 0.0,
            altura_de_salto: parachute_config::PLANE_HEIGHT_ABOVE_VALLEY,
            cabina: Cabina::default(),
            privado: None,
            cerca: None,
        }
    }

    /// `noteHealEnd(p, result)`
    pub(crate) fn acabo_la_cura(&mut self, como: &'static str) {
        self.curas = (self.curas + 1) % 1000;
        self.fin_de_cura = Some(como);
    }

    /// `p.alive && !p.spectating`
    pub fn en_juego(&self) -> bool {
        self.vivo && !self.mirando
    }

    /// En juego y de los que cuentan para que la partida siga (`getAliveCount`): un muñeco no.
    pub fn sigue_vivo(&self) -> bool {
        self.en_juego() && !self.muneco
    }

    /// Vivo y a pie (`p.alive && p.state === 'ground'`).
    pub fn en_tierra(&self) -> bool {
        self.vivo && self.cuerpo.state == player_state::GROUND
    }

    /// `(id, bando)`, como lo pide `son_aliados`.
    pub fn ficha(&self) -> (&str, Option<Bando>) {
        (&self.id, self.bando)
    }

    pub fn punto(&self) -> Punto {
        Punto {
            x: self.cuerpo.x,
            y: self.cuerpo.y,
            z: self.cuerpo.z,
        }
    }
}

/// `String(name || 'Jugador').trim().slice(0, 16) || 'Cafetero'`: JavaScript corta por unidades de UTF-16.
fn nombre_limpio(nombre: &str) -> String {
    let nombre = if nombre.is_empty() { "Jugador" } else { nombre };
    let corto = cortar(nombre.trim(), 16);
    if corto.is_empty() {
        "Cafetero".to_string()
    } else {
        corto
    }
}

/// `s.slice(0, n)`
pub fn cortar(s: &str, n: usize) -> String {
    String::from_utf16_lossy(&s.encode_utf16().take(n).collect::<Vec<_>>())
}

/// `p.weapons` como lo manda JavaScript.
pub fn armas_json(armas: &Inventario) -> Value {
    let filas = armas.iter().map(|&(id, r)| {
        (
            id.to_string(),
            json!({ "unlocked": r.unlocked, "mag": r.mag, "reserve": r.reserve }),
        )
    });
    Value::Object(filas.collect())
}

/// Un diccionario de números o de textos (`throwables`, `weaponSkins`).
pub fn mapa_json<V: Copy + Into<Value>>(m: &Mapa<V>) -> Value {
    Value::Object(m.iter().map(|&(k, v)| (k.to_string(), v.into())).collect())
}

/// `p.attachments`
pub fn accesorios_json(accesorios: &[&'static str]) -> Value {
    Value::Object(
        accesorios
            .iter()
            .map(|&a| (a.to_string(), Value::Bool(true)))
            .collect::<Map<_, _>>(),
    )
}
