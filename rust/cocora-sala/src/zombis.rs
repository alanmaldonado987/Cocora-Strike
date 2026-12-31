//! El Modo Zombie (`server/room/zombies.js`, que quedó en el commit 26bb48ad): supervivencia por rondas en el Pueblo
//! atómico. Las reglas y los ajustes están en `cocora_rules::zombis` (`shared/zombieMode.js`).
//!
//! - Rondas: `empezar_ronda_de_zombis` y `avanzar_zombis` (cola de aparición, tope de vivos y pausa entre rondas).
//! - Zombis: participantes con `zombi`, como los bots: salen en la instantánea y reciben balas y explosiones con las
//!   zonas del cuerpo de siempre. Su IA es `mover_zombi`: ir a la persona más cercana y golpearla. Nacen en manada
//!   en un sitio libre al azar (`sitio_para_manada`) y tumban a golpes las puertas que les estorban.
//! - Jefe: al caer el último zombi de la ronda sale uno (`aparecer_jefe`), distinto en cada ronda: corre, salta,
//!   tumba las casas que toca (`tumbar_casas`) y tiene su habilidad (`habilidad_del_jefe`). La ronda acaba cuando cae.
//! - Puntos: `sumar_puntos`, desde el daño y las bajas (`danar` y `eliminar` de `combate.rs`).
//! - Compras: `comprar_en_zombis` (barreras, armas de pared, caja de armas, mejora y ventajas).

use crate::bots::Paso;
use crate::combate::{Atacante, Dano};
use crate::equipos::{Partida, Tipo};
use crate::explosivos::LANZABLE;
use crate::jugador::{accesorios_json, armas_json, mapa_json, Jugador};
use crate::paquetes::Paquetes;
use crate::puertas::puerta_de;
use crate::resurgimiento::cuantizar;
use crate::sala::{NoEntra, Sala, TICK_DT};
use crate::tormenta::{Tormenta, SIN_TORMENTA};
use crate::vestibulo::limpiar_mapa;
use cocora_map::escenarios::base::Salida;
use cocora_map::espacial::{Forma, Meta};
use cocora_math::{js, Mulberry32};
use cocora_rules::arma::{arma, Arma};
use cocora_rules::datos::{fall_damage_config, EQUIPOS_DE_FABRICA};
use cocora_rules::equipos::ConfigEquipos;
use cocora_rules::grupos::{arma_del_grupo, Inventario, Mapa};
use cocora_rules::rayos::V3;
use cocora_rules::zombis::{
    brazos_perdidos, costo_de_ventaja, distribucion_de, distribucion_del_pueblo,
    escala_por_jugadores, extremidad_golpeada, golpe_de_la_ronda, intervalo_de_aparicion,
    jefe_de_la_ronda, muros, piernas_perdidas, puntos_por_baja, rapidez_de_la_ronda, se_llega,
    sitios_de_aparicion, talla_de_la_manada, vida_de_la_ronda, zombis_de_la_oleada,
    zombis_de_la_ronda, ArmaDePared, Distribucion, Eje, Escala, Puesto,
};
use cocora_rules::zombis_datos as cfg;
use cocora_sim::colision::{medio_ancho, nivel_agua, sondear, Estorbo};
use cocora_sim::config_datos::{move_mode, PLAYER_RADIUS};
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use indexmap::IndexMap;
use serde_json::{json, Map, Value};
use std::f64::consts::PI;

/// `ZOMBIE_CORPSE_MS`: el cuerpo de un zombi queda en el suelo este tiempo antes de quitarse.
const CUERPO_MS: f64 = 2600.0;
/// `ZOMBIE_HIT_HEIGHT`: la diferencia de altura con la que un zombi aún alcanza a golpear hacia abajo.
const ALTO_DEL_GOLPE: f64 = 1.7;
/// Hacia arriba alcanza más, con los brazos estirados: a quien está subido en algo bajo (una jardinera, un carro).
const ALTO_DEL_GOLPE_ARRIBA: f64 = 2.3;
/// Alcance de lado (m) que gana al pegarle a quien tiene más de un metro por encima (brazos estirados).
const ALCANCE_HACIA_ARRIBA: f64 = 0.5;
/// Alcance (m) al que un zombi golpea la puerta, o estalla el vidrio, que tiene delante.
const ALCANCE_A_LA_PUERTA: f64 = 1.6;
/// Radio libre que pide un zombi para nacer, y cuántos sitios se sortean antes de usar los de los bordes.
const RADIO_AL_NACER: f64 = 0.7;
const INTENTOS_DE_SITIO: usize = 30;
/// El jefe avisa su vida como mucho cada tanto (ms).
const AVISO_DEL_JEFE_MS: f64 = 200.0;

/// Lo que pega un zombi según los brazos que le quedan (`zombieLimbDamageScale`).
fn factor_de_brazos(brazos: u32) -> f64 {
    match brazos {
        0 => 1.0,
        1 => cfg::LIMBS_ONE_ARM_DAMAGE,
        _ => cfg::LIMBS_NO_ARMS_DAMAGE,
    }
}

/// `MELEE_SOURCES`: el machete es el arma `fists`.
fn es_cuerpo_a_cuerpo(causa: &str) -> bool {
    matches!(causa, "fists" | "melee")
}

/// Lo que lleva un participante que es un zombi (`isZombie` y sus campos `z…`).
#[derive(Clone, Debug, Default)]
pub struct Zombi {
    /// `zSpeed` y `zHit`
    rapidez: f64,
    golpe: f64,
    /// `ai.nextHitAt`
    pega_en: f64,
    /// `zRemoveAt`: cuándo se quita el cuerpo.
    quitar_en: f64,
    /// `zLimbs`: las extremidades que perdió, y `zLimbDmg`, el daño que lleva cada una (por su bit).
    pub perdidas: u8,
    dano_en: [f64; 4],
    /// `zLastHit`: si el último golpe fue a la cabeza y con qué.
    ultimo: Option<(bool, &'static str)>,
    /// El jefe de la ronda: su habilidad (`""` en un zombi corriente) y cuántas veces más grande es.
    habilidad: &'static str,
    talla: f64,
    /// Cuándo vuelve a usar su habilidad, cuándo lo hirieron por última vez y, si embiste, hasta cuándo y hacia dónde.
    habilidad_en: f64,
    herido_en: f64,
    embiste_hasta: f64,
    embiste_yaw: f64,
    /// El jefe: cuándo vuelve a arrojar algo y hasta cuándo se queda quieto arrojándolo (`zombis_lanzar.rs`).
    pub(crate) lanza_en: f64,
    pub(crate) lanza_hasta: f64,
    /// Si va trepando ahora (un árbol, una jardinera, el muro de una casa).
    trepando: bool,
    /// Bestia de cuatro patas (`ZOMBIE_BEASTS`): no pierde extremidades; su `talla` es la del cuerpo que recibe los tiros.
    bestia: bool,
}

impl Zombi {
    /// Su rapidez (m/s) y su golpe.
    #[cfg(test)]
    pub(crate) fn rapidez(&self) -> f64 {
        self.rapidez
    }

    #[cfg(test)]
    pub(crate) fn golpe(&self) -> f64 {
        self.golpe
    }

    /// ¿Es el jefe de la ronda?
    pub fn es_jefe(&self) -> bool {
        !self.habilidad.is_empty()
    }

    /// Cuántas veces más grande que una persona se dibuja y recibe los tiros (1 en un zombi corriente).
    pub fn talla(&self) -> f64 {
        if self.talla > 0.0 {
            self.talla
        } else {
            1.0
        }
    }
}

/// Lo de cada persona en el modo (`zPoints`, `zEarned`, `zLastHurtAt`, `zPerks`, `zUpgraded` y `zShieldUntil`).
#[derive(Clone, Debug, Default)]
pub struct Cuenta {
    pub puntos: f64,
    ganados: f64,
    herido_en: f64,
    ventajas: Vec<&'static str>,
    mejoradas: Vec<&'static str>,
    a_salvo_hasta: f64,
}

/// Un potenciador en el suelo.
#[derive(Clone, Debug)]
struct Potenciador {
    tipo: &'static str,
    x: f64,
    y: f64,
    z: f64,
    vence_en: f64,
}

/// `zombieMatch`
#[derive(Clone, Debug)]
pub struct Zombis {
    /// `prevTimeOfDay`: la hora elegida en la sala vuelve al terminar.
    noche_antes: Option<bool>,
    pub ronda: f64,
    /// `state === 'fighting'`; si no, es la pausa entre rondas.
    pub peleando: bool,
    /// `nextRoundAt`, `toSpawn`, `roundTotal` y `nextSpawnAt`
    siguiente_en: f64,
    pub por_salir: f64,
    total: f64,
    aparece_en: f64,
    /// `kills` y `seq`
    pub bajas: f64,
    serie: u32,
    azar: Mulberry32,
    escala: Escala,
    /// La distribución del mapa (`ZOMBIE_LAYOUTS[mapId]`) y el área donde se juega, `[minX, maxX, minZ, maxZ]`.
    pub(crate) dist: &'static Distribucion,
    pub(crate) area: [f64; 4],
    /// `barriers`: las cajas del muro de cada barrera (un tramo por cada `LAYOUT_SEGMENT` m), y `opened`, las compradas.
    pub(crate) barreras: Vec<(&'static str, Vec<usize>)>,
    pub abiertas: Vec<&'static str>,
    potenciadores: IndexMap<String, Potenciador>,
    serie_potenciadores: u32,
    potenciadores_en_ronda: f64,
    tiro_mortal_hasta: f64,
    puntos_dobles_hasta: f64,
    pub cuentas: IndexMap<String, Cuenta>,
    /// El jefe de la ronda: cuándo llega (ya cayó el último zombi) y, cuando ya salió, su id.
    jefe_en: Option<f64>,
    pub jefe: Option<String>,
    aviso_del_jefe_en: f64,
    /// El jefe llamó una manada: sale junto a ese sitio al acabar el tick.
    llamado: Option<[f64; 2]>,
    /// Cuántas personas juegan la ronda.
    personas: f64,
    /// Las casas que tumbó un jefe: la huella `[minX, maxX, minZ, maxZ]` de cada una.
    pub casas_caidas: Vec<[f64; 4]>,
    /// La oleada de la ronda (1..`wavesPerRound`) y si alguien pagó el cartel de revivir: los caídos vuelven al empezar
    /// la siguiente oleada.
    pub oleada: f64,
    pub revivir: bool,
    /// Lo que arrojaron los jefes y sigue en la mano o en el aire (`zombis_lanzar.rs`).
    pub(crate) lanzados: Vec<crate::zombis_lanzar::Lanzado>,
    pub(crate) serie_lanzados: u32,
}

impl Zombis {
    /// Mientras alguien arma el mapa, la primera ronda espera.
    pub(crate) fn esperar(&mut self, ms: f64) {
        self.siguiente_en += ms;
    }

    pub(crate) fn pedir(&mut self) -> f64 {
        self.azar.next_f64()
    }

    /// `Math.floor(zm.rng() * n)`
    fn indice(&mut self, n: usize) -> usize {
        js::floor(self.pedir() * n as f64) as usize
    }

    fn cuenta(&mut self, id: &str) -> &mut Cuenta {
        self.cuentas.entry(id.to_string()).or_default()
    }

    fn tiene(&self, id: &str, ventaja: &str) -> bool {
        let c = self.cuentas.get(id);
        c.is_some_and(|c| c.ventajas.contains(&ventaja))
    }

    fn abierta(&self, id: &str) -> bool {
        self.abiertas.contains(&id)
    }

    /// Lo que se resume de la partida en cada tick (`resumen.rs`).
    pub(crate) fn resumen(&self) -> Value {
        let puntos: Map<String, Value> = { self.cuentas.iter() }
            .map(|(id, c)| (id.clone(), json!(c.puntos)))
            .collect();
        json!({
            "round": self.ronda,
            "fighting": self.peleando,
            "toSpawn": self.por_salir,
            "kills": self.bajas,
            "opened": self.abiertas,
            "powerups": self.potenciadores.len(),
            "points": puntos,
            "boss": self.jefe,
            "razed": self.casas_caidas.len(),
            "thrown": self.lanzados.len(),
            "wave": self.oleada,
            "revive": self.revivir,
        })
    }
}

impl Partida {
    pub(crate) fn zombis(&self) -> Option<&Zombis> {
        match &self.tipo {
            Tipo::Zombis(z) => Some(z),
            _ => None,
        }
    }

    fn zombis_mut(&mut self) -> Option<&mut Zombis> {
        match &mut self.tipo {
            Tipo::Zombis(z) => Some(z),
            _ => None,
        }
    }
}

/// `zombieStartSpots()`: los de la distribución, mirando al centro de su franja.
fn salidas_de_personas(d: &Distribucion) -> Vec<Salida> {
    let [cx, cz] = d.centro;
    let sitio = |&[x, z]: &[f64; 2]| Salida {
        x,
        z,
        yaw: js::atan2(cx - x, cz - z),
    };
    d.salidas.iter().map(sitio).collect()
}

/// Altura donde se pisa en (x, z): el terreno o, en un mapa con pisos (el barco), el suelo más alto.
fn piso(mapa: &mut MapaJugable, x: f64, z: f64) -> f64 {
    if mapa.multinivel() {
        mapa.suelo(x, z, None)
    } else {
        mapa.terreno(x, z)
    }
}

/// `weapons[id]` de un arma que carga balas (`spec?.magSize`).
fn con_cargador(id: &str) -> Option<&'static Arma> {
    arma(id).filter(|a| a.mag_size > 0.0)
}

/// `spec.startAmmo || 2`
fn municion_propia(a: &Arma) -> f64 {
    a.start_ammo.filter(|n| *n != 0.0).unwrap_or(2.0)
}

impl Sala {
    /// El modo, si la partida en curso es de zombis y no ha terminado.
    pub(crate) fn zm(&mut self) -> Option<&mut Zombis> {
        let p = self.partida.as_mut().filter(|p| !p.acabada)?;
        p.zombis_mut()
    }

    /// ¿Se juega el Modo Zombie?
    pub(crate) fn en_zombis(&self) -> bool {
        { self.partida.as_ref() }.is_some_and(|p| matches!(p.tipo, Tipo::Zombis(_)))
    }

    fn es_zombi(&self, id: &str) -> bool {
        self.jugadores.get(id).is_some_and(|p| p.zombi.is_some())
    }

    /// `startZombies()`: todas las personas juntas en el mapa elegido en la sala (el que pida `mapId` o, si no viene,
    /// el del selector; si no tiene distribución, el Pueblo atómico), con la pistola y los puntos iniciales.
    pub(crate) fn empezar_zombis(&mut self, opciones: &Value) -> Result<(), NoEntra> {
        let pedido = { opciones["mapId"].as_str() }
            .filter(|s| !s.is_empty())
            .map_or(self.mapa_siguiente, limpiar_mapa);
        let dist = distribucion_de(pedido).unwrap_or_else(distribucion_del_pueblo);
        self.dejar_la_practica();
        // Solo personas: los bots de la sala no juegan este modo
        self.jugadores.retain(|_, p| !p.es_bot);
        for p in self.jugadores.values_mut() {
            p.mirando = false;
            p.bando = None;
        }
        let noche_antes = self.de_noche;
        self.poner_mapa_siguiente(dist.map_id);
        self.armar_mapa()?;
        self.de_noche = cfg::TIME_OF_DAY == "night";

        let area = self.area_de_zombis(dist);
        let barreras = self.levantar_barreras(dist, area);
        let mut cuentas = IndexMap::new();
        for p in self.jugadores.values() {
            let cuenta = Cuenta {
                puntos: cfg::START_POINTS,
                ..Cuenta::default()
            };
            cuentas.insert(p.id.clone(), cuenta);
        }
        let zombis = Zombis {
            noche_antes: Some(noche_antes),
            ronda: 0.0,
            peleando: false,
            siguiente_en: self.ahora + cfg::FIRST_ROUND_DELAY_MS,
            por_salir: 0.0,
            total: 0.0,
            aparece_en: 0.0,
            bajas: 0.0,
            serie: 0,
            azar: Mulberry32::new(js::to_uint32(self.seed + 31.0)),
            escala: escala_por_jugadores(1.0),
            dist,
            area,
            barreras,
            abiertas: Vec::new(),
            potenciadores: IndexMap::new(),
            serie_potenciadores: 0,
            potenciadores_en_ronda: 0.0,
            tiro_mortal_hasta: 0.0,
            puntos_dobles_hasta: 0.0,
            cuentas,
            jefe_en: None,
            jefe: None,
            aviso_del_jefe_en: 0.0,
            llamado: None,
            personas: 1.0,
            casas_caidas: Vec::new(),
            lanzados: Vec::new(),
            serie_lanzados: 0,
            oleada: 0.0,
            revivir: false,
        };
        let config = ConfigEquipos {
            plane_drop: false,
            rounds_to_win: 1.0,
            round_time_sec: 0.0,
            friendly_fire: false,
            revive: false,
            weapons: "zombies",
            loot: false,
            start_hp: cfg::PLAYER_HP,
            fill_bots: false,
            wildlife: false,
            ..EQUIPOS_DE_FABRICA
        };
        let tipo = Tipo::Zombis(Box::new(zombis));
        self.partida = Some(Partida::nueva(tipo, config, self.plano.bases));
        self.tormenta = Tormenta::fija(SIN_TORMENTA, 0.0);
        self.sin_explosivos();
        self.sin_drones();
        self.paquetes = Paquetes::default();
        self.botin.clear(); // sin botín en el suelo: las armas se compran con puntos

        let salidas = salidas_de_personas(dist);
        for i in 0..self.jugadores.len() {
            self.empezar_ronda(i, salidas[i % salidas.len()]);
        }
        self.avisar_inicio();
        Ok(())
    }

    /// `zombieArea(map, layout)`: el `area` de la distribución o, en un escenario, su `playBounds`.
    fn area_de_zombis(&self, d: &Distribucion) -> [f64; 4] {
        let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
        d.area.or_else(|| mapa.limites_juego()).unwrap_or_else(|| {
            let h = medio_ancho(mapa);
            [-h, h, -h, h]
        })
    }

    /// `addZombieBarriers(map)`: los muros del modo, las barreras y la cerca, por tramos que siguen el suelo. El cliente
    /// pone los mismos en su mapa (`client/js/world/zombieWorld.js`). Devuelve las cajas de cada barrera.
    fn levantar_barreras(
        &mut self,
        d: &Distribucion,
        area: [f64; 4],
    ) -> Vec<(&'static str, Vec<usize>)> {
        let campo = self.campo.as_mut().expect("sin mapa");
        let mapa = &mut campo.mapa;
        let muros = muros(d, area, &mut |x, z| {
            (mapa.terreno(x, z), mapa.suelo(x, z, None))
        });
        let mut barreras = Vec::new();
        for (id, cajas) in muros {
            let mut puestas = Vec::with_capacity(cajas.len());
            for [x0, x1, y0, y1, z0, z1] in cajas {
                let caja = campo
                    .mapa
                    .colisiones()
                    .agregar_caja(x0, x1, y0, y1, z0, z1, false, "wall", None, false);
                campo.mundo.agregar(campo.mapa.colisionadores(), caja);
                puestas.push(caja);
            }
            if id != cocora_rules::zombis::CERCA {
                barreras.push((id, puestas));
            }
        }
        campo.mundo.refrescar();
        barreras
    }

    /// `applyZombieLoadout(p)`: la pistola con poca munición y el machete; las granadas se compran. Un zombi va a mano limpia.
    pub(crate) fn dar_equipo_de_zombis(&mut self, i: usize) {
        let p = &mut self.jugadores[i];
        p.blindaje = 0.0;
        p.accesorios.clear();
        p.bebidas.clear();
        p.efecto = None;
        p.recarga_hasta = 0.0;
        p.recarga_arma = None;
        let l = &mut p.lleva;
        l.armas = Inventario::default();
        l.throwables = Mapa::default();
        l.equipped = "fists";
        l.reserve_ammo = 0.0;
        l.medkits = 0.0;
        l.bandages = 0.0;
        l.shield = 0.0;
        l.full_arsenal = false;
        if p.zombi.is_some() {
            return;
        }
        if let Some(a) = arma(cfg::START_WEAPON) {
            if let Some(ranura) = l.armas.get_mut(a.id) {
                ranura.unlocked = true;
                ranura.mag = a.mag_size;
                l.equipped = a.id;
            }
        }
        l.reserve_ammo = cfg::START_RESERVE_AMMO;
        if cfg::START_GRENADES > 0.0 {
            l.throwables
                .poner(cfg::START_GRENADE_TYPE, cfg::START_GRENADES);
            if let Some(ranura) = l.armas.get_mut(LANZABLE) {
                ranura.unlocked = true;
            }
            l.weapon_skins.poner(LANZABLE, cfg::START_GRENADE_TYPE);
        }
    }

    // ---------------------------------------------------------------- Rondas

    /// Las personas que juegan (ni bots ni quien solo mira o ya se fue), por su lugar.
    fn personas_que_juegan(&self) -> Vec<usize> {
        (0..self.jugadores.len())
            .filter(|&i| {
                let p = &self.jugadores[i];
                !p.es_bot && !p.mirando && !p.se_fue
            })
            .collect()
    }

    /// `startZombieRound(round, now)`: cuántos zombis trae; llegan en `wavesPerRound` oleadas.
    pub(crate) fn empezar_ronda_de_zombis(&mut self, ronda: f64) {
        let cuantas = self.personas_que_juegan().len() as f64;
        let Some(z) = self.zm() else {
            return;
        };
        z.ronda = ronda;
        // Más personas: más zombis, con más vida, más rápidos y más seguidos
        z.escala = escala_por_jugadores(cuantas);
        z.total = zombis_de_la_ronda(ronda, cuantas);
        z.potenciadores_en_ronda = 0.0;
        z.jefe_en = None;
        z.jefe = None;
        z.llamado = None;
        z.personas = js::max(1.0, cuantas);
        self.empezar_oleada(1.0);
    }

    /// Una oleada de la ronda: su parte de los zombis y, si alguien pagó el cartel, la vuelta de los caídos.
    pub(crate) fn empezar_oleada(&mut self, oleada: f64) {
        let ahora = self.ahora;
        let personas = self.personas_que_juegan();
        let Some(z) = self.zm() else {
            return;
        };
        z.oleada = oleada;
        z.peleando = true;
        z.por_salir = zombis_de_la_oleada(z.total, oleada, cfg::WAVES_PER_ROUND);
        z.aparece_en = ahora;
        let (ronda, total, cuantos) = (z.ronda, z.total, z.por_salir);
        // Quien cayó solo vuelve si alguien pagó el cartel de revivir, con el equipo inicial (conserva sus puntos)
        if std::mem::take(&mut z.revivir) {
            for i in personas {
                if !self.jugadores[i].vivo {
                    self.volver_a_los_zombis(i);
                }
            }
        }
        let datos = json!({
            "round": ronda,
            "total": total,
            "wave": oleada,
            "waves": cfg::WAVES_PER_ROUND,
            "waveTotal": cuantos,
        });
        self.emitir("zombie_round", datos);
        self.avisar_zombis();
    }

    /// `updateZombieMode(dt, now)`: comienzo de ronda, aparición por la cola, fin de ronda, cuerpos, potenciadores y la
    /// vida que vuelve sola.
    pub(crate) fn avanzar_zombis(&mut self) {
        let ahora = self.ahora;
        if self.zm().is_none() {
            return;
        }
        let mut vivos = 0.0;
        let mut idos = Vec::new();
        for p in self.jugadores.values() {
            match &p.zombi {
                Some(_) if p.vivo => vivos += 1.0,
                Some(z) if ahora >= z.quitar_en => idos.push(p.id.clone()),
                _ => {}
            }
        }
        for id in idos {
            self.jugadores.shift_remove(&id);
            if let Some(m) = &mut self.multitud {
                m.quitar(&id);
            }
        }
        self.avanzar_lanzados();

        let Some(z) = self.zm() else {
            return;
        };
        if !z.peleando {
            // Tras la pausa: la siguiente oleada o, si fue la última (y su jefe), la ronda siguiente
            if ahora >= z.siguiente_en {
                let (ronda, oleada) = (z.ronda, z.oleada);
                if ronda > 0.0 && oleada < cfg::WAVES_PER_ROUND {
                    self.empezar_oleada(oleada + 1.0);
                } else {
                    self.empezar_ronda_de_zombis(ronda + 1.0);
                }
            }
        } else {
            let escala = z.escala;
            let cupo = js::min(z.por_salir, escala.max_alive - vivos);
            // Salen en manada, todos juntos en un sitio al azar
            if cupo > 0.0 && ahora >= z.aparece_en {
                let salieron = self.aparecer_manada(cupo, None);
                vivos += salieron;
                if let Some(z) = self.zm().filter(|_| salieron > 0.0) {
                    z.por_salir -= salieron;
                    let cada = intervalo_de_aparicion(z.ronda) / escala.spawn_rate;
                    z.aparece_en = ahora + js::max(cfg::SPAWN_INTERVAL_MIN_MS, cada);
                }
            }
            // La manada que llamó el jefe sale a su lado, sin pasar del tope de vivos
            if let Some(junto_a) = self.zm().and_then(|z| z.llamado.take()) {
                let cupo = js::min(cfg::BOSS_SUMMON_COUNT, escala.max_alive - vivos);
                if cupo > 0.0 {
                    vivos += self.aparecer_manada(cupo, Some(junto_a));
                }
            }
            let Some(z) = self.zm() else {
                return;
            };
            let limpio = z.por_salir <= 0.0 && vivos == 0.0;
            if limpio && z.oleada < cfg::WAVES_PER_ROUND {
                // Cayó la oleada: pausa para comprar antes de la siguiente
                z.peleando = false;
                z.siguiente_en = ahora + cfg::WAVE_BREAK_MS;
                let datos = json!({
                    "round": z.ronda,
                    "wave": z.oleada,
                    "waves": cfg::WAVES_PER_ROUND,
                    "waveCleared": true,
                    "nextInMs": cfg::WAVE_BREAK_MS,
                });
                self.emitir("zombie_round", datos);
                self.avisar_zombis();
            } else if limpio && z.jefe.is_none() {
                // Cayó el último zombi: viene el jefe de la ronda
                match z.jefe_en {
                    None => {
                        z.jefe_en = Some(ahora + cfg::BOSS_DELAY_MS);
                        let jefe = jefe_de_la_ronda(z.ronda, z.personas);
                        let datos = json!({
                            "action": "incoming",
                            "name": jefe.nombre,
                            "inMs": cfg::BOSS_DELAY_MS,
                        });
                        self.emitir("zombie_boss", datos);
                    }
                    Some(llega) if ahora >= llega => self.aparecer_jefe(),
                    Some(_) => {}
                }
            } else if limpio {
                z.peleando = false;
                z.siguiente_en = ahora + cfg::ROUND_BREAK_MS;
                let datos = json!({
                    "round": z.ronda,
                    "wave": z.oleada,
                    "waves": cfg::WAVES_PER_ROUND,
                    "cleared": true,
                    "nextInMs": cfg::ROUND_BREAK_MS,
                });
                self.emitir("zombie_round", datos);
                self.avisar_zombis();
            }
        }
        self.avanzar_potenciadores();
        self.devolver_la_vida();
    }

    /// Los potenciadores: los recoge quien pase por encima; si nadie lo hace, se van.
    fn avanzar_potenciadores(&mut self) {
        let ahora = self.ahora;
        let Some(z) = self.zm() else {
            return;
        };
        let todos: Vec<(String, Potenciador)> = { z.potenciadores.iter() }
            .map(|(id, p)| (id.clone(), p.clone()))
            .collect();
        for (id, pu) in todos {
            if ahora >= pu.vence_en {
                if let Some(z) = self.zm() {
                    z.potenciadores.shift_remove(&id);
                }
                self.emitir("zombie_powerup", json!({ "action": "expire", "id": id }));
                continue;
            }
            let cerca = |p: &&Jugador| {
                let c = &p.cuerpo;
                p.zombi.is_none()
                    && p.vivo
                    && js::hypot(&[c.x - pu.x, c.z - pu.z]) <= cfg::POWERUP_PICKUP_DIST
            };
            if let Some(i) = self.jugadores.values().position(|p| cerca(&p)) {
                self.tomar_potenciador(&id, pu.tipo, i);
            }
        }
    }

    /// La vida vuelve sola a quien lleva un rato sin recibir golpes.
    fn devolver_la_vida(&mut self) {
        let ahora = self.ahora;
        let Some(Tipo::Zombis(z)) = self.partida.as_ref().map(|p| &p.tipo) else {
            return;
        };
        for p in self.jugadores.values_mut() {
            if p.zombi.is_some() || !p.vivo || p.hp >= p.hp_max {
                continue;
            }
            let herido_en = z.cuentas.get(&p.id).map_or(0.0, |c| c.herido_en);
            if ahora - herido_en >= cfg::REGEN_DELAY_MS {
                p.hp = js::min(p.hp_max, p.hp + cfg::REGEN_PER_SEC * TICK_DT);
            }
        }
    }

    /// ¿Está (x, z) en una franja a la que ya se llega (sin barrera cerrada de por medio)?
    fn en_lo_abierto(&mut self, x: f64, z: f64) -> bool {
        let Some(zm) = self.zm() else {
            return false;
        };
        // Medio cuerpo de margen hacia afuera del centro: pegado a la barrera, el zombi la tocaría desde el otro lado
        let d = zm.dist;
        let afuera = |c: f64, centro: f64| if c >= centro { c + 0.5 } else { c - 0.5 };
        let (lx, lz) = (afuera(x, d.centro[0]), afuera(z, d.centro[1]));
        se_llega(d, lx, lz, |b| zm.abierta(b))
    }

    /// ¿Está (x, z) dentro del área del modo, con un cuerpo de margen? Lo que naciera más afuera quedaría tras la cerca.
    fn dentro_del_area(&mut self, x: f64, z: f64) -> bool {
        let Some(zm) = self.zm() else {
            return false;
        };
        let [min_x, max_x, min_z, max_z] = zm.area;
        let m = RADIO_AL_NACER + 0.3;
        x >= min_x + m && x <= max_x - m && z >= min_z + m && z <= max_z - m
    }

    /// ¿Cabe un zombi de pie en ese punto? En tierra firme y sin nada que choque a la altura de su cuerpo.
    pub(crate) fn sitio_libre(&mut self, x: f64, z: f64) -> bool {
        const R: f64 = RADIO_AL_NACER;
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let y = piso(mapa, x, z);
        if y <= nivel_agua(mapa) + 0.3 {
            return false;
        }
        let cerca = mapa.colisiones().cerca(x, z, R + 0.5, R + 0.5);
        let colisiones = mapa.colisionadores();
        !cerca.into_iter().any(|col| {
            let c = colisiones.colisionador(col);
            if !c.enabled || c.max_y() <= y + 0.35 || c.min_y() >= y + 1.9 {
                return false;
            }
            let [min_x, max_x, min_z, max_z] = c.xz();
            x > min_x - R && x < max_x + R && z > min_z - R && z < max_z + R
        })
    }

    /// ¿Se llega andando de ese punto a la persona? Sin malla de navegación se da por bueno.
    fn hay_camino(&mut self, [x, z]: [f64; 2], a: V3) -> bool {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let y = piso(mapa, x, z);
        let Some(nav) = self.navegacion.as_mut() else {
            return true;
        };
        let ruta = nav.ruta([x, y, z], a);
        let fin = ruta.as_ref().and_then(|r| r.last());
        fin.is_some_and(|f| js::hypot(&[f[0] - a[0], f[2] - a[2]]) < 3.0)
    }

    /// Dónde nace una manada: un punto libre al azar de las franjas abiertas, entre `spawnMinDist` y `spawnMaxDist`
    /// de la persona más cercana y desde el que se llega a ella. Si no sale ninguno, un punto de los bordes.
    fn sitio_para_manada(&mut self) -> Option<[f64; 2]> {
        let personas: Vec<V3> = { self.jugadores.values() }
            .filter(|p| p.zombi.is_none() && p.vivo)
            .map(Jugador::pies)
            .collect();
        if personas.is_empty() {
            return self.sitio_para_zombi();
        }
        // Solo en las franjas a las que ya se llega (barreras compradas), y tan lejos de una barrera cerrada y de los bordes
        // del área (la cerca) que la manada entera, que se reparte alrededor, nazca de este lado
        let z = self.zm()?;
        let d = z.dist;
        let [min_x, max_x, min_z, max_z] = z.area;
        let margen = cfg::PACK_RADIUS + 1.5;
        let (mut desde_x, mut hasta_x) = (min_x + margen, max_x - margen);
        let (mut desde_z, mut hasta_z) = (min_z + margen, max_z - margen);
        for b in d.barreras {
            if z.abierta(b.id) {
                continue;
            }
            let (desde, hasta, centro) = match b.eje {
                Eje::X => (&mut desde_x, &mut hasta_x, d.centro[0]),
                Eje::Z => (&mut desde_z, &mut hasta_z, d.centro[1]),
            };
            if b.en > centro {
                *hasta = js::min(*hasta, b.en - margen);
            } else {
                *desde = js::max(*desde, b.en + margen);
            }
        }
        for _ in 0..INTENTOS_DE_SITIO {
            let z = self.zm()?;
            let x = desde_x + z.pedir() * (hasta_x - desde_x);
            let z = desde_z + z.pedir() * (hasta_z - desde_z);
            let a = |h: &V3| js::hypot(&[h[0] - x, h[2] - z]);
            let Some(presa) = personas.iter().min_by(|p, q| a(p).total_cmp(&a(q))) else {
                break;
            };
            let cerca = a(presa);
            if !(cfg::SPAWN_MIN_DIST..=cfg::SPAWN_MAX_DIST).contains(&cerca) {
                continue;
            }
            if self.sitio_libre(x, z) && self.hay_camino([x, z], *presa) {
                return Some([x, z]);
            }
        }
        self.sitio_para_zombi()
    }

    /// Una manada: hasta `cupo` zombis juntos, alrededor de un sitio al azar o de `junto_a` (la que llama un jefe).
    /// Devuelve cuántos salieron.
    pub(crate) fn aparecer_manada(&mut self, cupo: f64, junto_a: Option<[f64; 2]>) -> f64 {
        let Some([cx, cz]) = junto_a.or_else(|| self.sitio_para_manada()) else {
            return 0.0;
        };
        let Some(z) = self.zm() else {
            return 0.0;
        };
        let suerte = z.pedir();
        let cuantos = js::min(cupo, talla_de_la_manada(z.ronda, suerte));
        let mut salieron = 0.0;
        while salieron < cuantos {
            // Cada uno en su hueco, cerca del centro y dentro del área; si no lo encuentra, en el centro (se separan al andar)
            let mut sitio = [cx, cz];
            for _ in 0..4 {
                let Some(z) = self.zm() else {
                    return salieron;
                };
                let (a, r) = (
                    z.pedir() * PI * 2.0,
                    0.9 + z.pedir() * (cfg::PACK_RADIUS - 0.9),
                );
                let [x, z] = [cx + js::cos(a) * r, cz + js::sin(a) * r];
                if self.en_lo_abierto(x, z) && self.dentro_del_area(x, z) && self.sitio_libre(x, z)
                {
                    sitio = [x, z];
                    break;
                }
            }
            self.aparecer_zombi_en(sitio);
            salieron += 1.0;
        }
        salieron
    }

    /// `pickZombieSpawn()`: un punto de los bordes del área, en tierra y libre, entre `spawnMinDist` y `spawnMaxDist`
    /// de la persona más cercana; si no hay, uno más lejano, y si tampoco, el más lejano de todos.
    fn sitio_para_zombi(&mut self) -> Option<[f64; 2]> {
        let personas: Vec<[f64; 2]> = { self.jugadores.values() }
            .filter(|p| p.zombi.is_none() && p.vivo)
            .map(|p| [p.cuerpo.x, p.cuerpo.z])
            .collect();
        let z = self.zm()?;
        let (d, area, abiertas) = (z.dist, z.area, z.abiertas.clone());
        // Solo en las franjas a las que ya se llega (barreras compradas), y donde quepa de pie
        let sitios: Vec<[f64; 2]> = { sitios_de_aparicion(area).into_iter() }
            .filter(|s| se_llega(d, s[0], s[1], |b| abiertas.contains(&b)))
            .filter(|s| self.sitio_libre(s[0], s[1]))
            .collect();
        let z = self.zm()?;
        let (mut lejos, mut que_tan_lejos) = (None, -1.0);
        let (mut bien, mut lejanos) = (Vec::new(), Vec::new());
        for sitio in sitios {
            let mut cerca = f64::INFINITY;
            for h in &personas {
                cerca = js::min(cerca, js::hypot(&[h[0] - sitio[0], h[1] - sitio[1]]));
            }
            if cerca >= cfg::SPAWN_MIN_DIST {
                if cerca <= cfg::SPAWN_MAX_DIST {
                    bien.push(sitio);
                } else {
                    lejanos.push(sitio);
                }
            }
            if cerca > que_tan_lejos {
                que_tan_lejos = cerca;
                lejos = Some(sitio);
            }
        }
        let de_donde = if bien.is_empty() { lejanos } else { bien };
        if de_donde.is_empty() {
            return lejos;
        }
        Some(de_donde[z.indice(de_donde.len())])
    }

    /// `spawnZombie(now)`: un zombi de la ronda actual en un sitio al azar. `false` si no hay dónde ponerlo.
    #[cfg(test)]
    pub(crate) fn aparecer_zombi(&mut self) -> bool {
        match self.sitio_para_manada() {
            Some(sitio) => self.aparecer_zombi_en(sitio).is_some(),
            None => false,
        }
    }

    /// Un zombi de la ronda actual en ese sitio; devuelve su lugar entre los participantes.
    fn aparecer_zombi_en(&mut self, [x, z]: [f64; 2]) -> Option<usize> {
        let zm = self.zm()?;
        zm.serie += 1;
        let (ronda, escala) = (zm.ronda, zm.escala);
        let id = format!("zombie_{ronda}_{}", zm.serie);
        let personaje = cfg::CHARACTERS[zm.indice(cfg::CHARACTERS.len())];
        // Una bestia de cuatro patas: el cuerpo que recibe los tiros a su escala, y su rapidez, vida y golpe por lo suyo
        let bestia = cfg::BEASTS.iter().find(|b| b.0 == personaje);
        let (talla, por_rapidez, por_vida, por_golpe) =
            bestia.map_or((0.0, 1.0, 1.0, 1.0), |b| (b.1, b.2, b.3, b.4));
        // Un poco corrido del punto para que no nazcan uno encima de otro
        let a = zm.pedir() * PI * 2.0;
        let suerte = zm.pedir();
        let mut p = self.participante_bot(&id, "Zombi");
        p.personaje = personaje;
        p.bot_de_equipo = true; // se va con la partida
        p.zombi = Some(Box::new(Zombi {
            rapidez: rapidez_de_la_ronda(ronda + escala.pace_rounds, suerte)
                * escala.speed
                * por_rapidez,
            golpe: golpe_de_la_ronda(ronda) * escala.hit_damage * por_golpe,
            talla,
            bestia: bestia.is_some(),
            ..Zombi::default()
        }));
        let i = self.jugadores.insert_full(id, p).0;
        // Sin pasar a una franja cerrada, fuera del área ni a donde no quepa (el borde de la cubierta) por correrlo
        let (cx, cz) = (x + js::cos(a) * 0.8, z + js::sin(a) * 0.8);
        let corrido =
            self.en_lo_abierto(cx, cz) && self.dentro_del_area(cx, cz) && self.sitio_libre(cx, cz);
        let sitio = Salida {
            x: if corrido { cx } else { x },
            z: if corrido { cz } else { z },
            yaw: 0.0,
        };
        self.empezar_ronda(i, sitio);
        let p = &mut self.jugadores[i];
        p.bajas = 0.0;
        p.hp = js::round(vida_de_la_ronda(ronda) * escala.hp * por_vida);
        p.hp_max = p.hp;
        Some(i)
    }

    /// El jefe de la ronda: sale cuando cae el último zombi, en un sitio al azar como una manada. Si no hay dónde
    /// ponerlo, la ronda se da por limpia.
    pub(crate) fn aparecer_jefe(&mut self) {
        let ahora = self.ahora;
        let sitio = self.sitio_para_manada();
        let Some(zm) = self.zm() else {
            return;
        };
        let Some([x, z]) = sitio else {
            zm.jefe = Some(String::new());
            return;
        };
        let ronda = zm.ronda;
        let jefe = jefe_de_la_ronda(ronda, zm.personas);
        let id = format!("zombie_{ronda}{}", cfg::BOSS_SUFFIX);
        zm.jefe = Some(id.clone());
        let mut p = self.participante_bot(&id, jefe.nombre);
        p.personaje = jefe.personaje;
        p.bot_de_equipo = true;
        p.zombi = Some(Box::new(Zombi {
            rapidez: jefe.rapidez,
            golpe: jefe.golpe,
            habilidad: jefe.habilidad,
            talla: jefe.talla,
            // No la usa nada más salir
            habilidad_en: ahora + cfg::BOSS_LEAP_EVERY_MS,
            // Ni arroja nada más salir
            lanza_en: ahora + cfg::BOSS_THROW_EVERY_MS,
            ..Zombi::default()
        }));
        let i = self.jugadores.insert_full(id.clone(), p).0;
        self.empezar_ronda(i, Salida { x, z, yaw: 0.0 });
        let p = &mut self.jugadores[i];
        p.bajas = 0.0;
        p.hp = jefe.vida;
        p.hp_max = jefe.vida;
        let c = &p.cuerpo;
        let datos = json!({
            "action": "spawn",
            "id": id,
            "name": jefe.nombre,
            "ability": jefe.habilidad,
            "scale": jefe.talla,
            "hp": jefe.vida,
            "maxHp": jefe.vida,
            "x": cuantizar(c.x, 1),
            "y": cuantizar(c.y, 1),
            "z": cuantizar(c.z, 1),
        });
        self.emitir("zombie_boss", datos);
        self.avisar_zombis();
    }

    /// La vida del jefe, para la barra de todos (su vida no viaja en la instantánea a quien está lejos).
    fn avisar_vida_del_jefe(&mut self, i: usize) {
        let ahora = self.ahora;
        let p = &self.jugadores[i];
        let datos = json!({ "action": "hp", "id": p.id, "hp": p.hp, "maxHp": p.hp_max });
        let Some(z) = self.zm().filter(|z| ahora >= z.aviso_del_jefe_en) else {
            return;
        };
        z.aviso_del_jefe_en = ahora + AVISO_DEL_JEFE_MS;
        self.emitir("zombie_boss", datos);
    }

    /// El jefe tumba las casas que tiene a menos de `radio`: sus cajas dejan de chocar (quedan los escombros, por los
    /// que se pasa) y el cliente la dibuja caída. Una casa son las cajas `scenario_house` que se tocan entre sí.
    fn tumbar_casas(&mut self, [x, y, z]: V3, radio: f64) {
        let campo = self.campo.as_mut().expect("sin mapa");
        let cerca = campo
            .mapa
            .colisiones()
            .cerca(x, z, radio + 20.0, radio + 20.0);
        let colisiones = campo.mapa.colisionadores();
        let de_casa = |col: &usize| {
            let c = colisiones.colisionador(*col);
            c.enabled && c.tag == "scenario_house"
        };
        // Con cada caja, si le estorba: la que queda bajo sus pies (subido al techo) no cuenta para tumbarla
        let cajas: Vec<(usize, [f64; 4], bool)> = { cerca.into_iter().filter(de_casa) }
            .map(|col| {
                let c = colisiones.colisionador(col);
                (col, c.xz(), c.max_y() > y + 0.4)
            })
            .collect();
        // Lo que separa dos huellas (0 si se tocan o se montan)
        let hueco = |a: &[f64; 4], b: &[f64; 4]| {
            let dx = js::max(0.0, js::max(a[0] - b[1], b[0] - a[1]));
            let dz = js::max(0.0, js::max(a[2] - b[3], b[2] - a[3]));
            js::hypot(&[dx, dz])
        };
        let aqui = [x, x, z, z];
        let mut casa: Vec<usize> = (0..cajas.len())
            .filter(|&k| cajas[k].2 && hueco(&cajas[k].1, &aqui) <= radio)
            .collect();
        if casa.is_empty() {
            return;
        }
        // Las demás cajas de esas casas: las que se tocan con alguna ya contada
        let mut k = 0;
        while k < casa.len() {
            let esta = cajas[casa[k]].1;
            for (otra, caja) in cajas.iter().enumerate() {
                if !casa.contains(&otra) && hueco(&caja.1, &esta) <= 1.0 {
                    casa.push(otra);
                }
            }
            k += 1;
        }
        let mut huella = [
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
        ];
        for &k in &casa {
            let (col, c, _) = cajas[k];
            huella = [
                js::min(huella[0], c[0]),
                js::max(huella[1], c[1]),
                js::min(huella[2], c[2]),
                js::max(huella[3], c[3]),
            ];
            campo.mapa.colisiones().colisionador_mut(col).enabled = false;
        }
        campo.mundo.refrescar();
        let huella = huella.map(|v| cuantizar(v, 2));
        if let Some(z) = self.zm() {
            z.casas_caidas.push(huella);
        }
        self.emitir("zombie_boss", json!({ "action": "raze", "box": huella }));
    }

    /// Lo propio de cada jefe, cuando le toca: el pisotón (`slam`), la embestida (`leap`), el llamado (`summon`) o
    /// curarse (`regen`). `d` es la distancia a su presa, que está hacia `hacia`.
    fn habilidad_del_jefe(&mut self, i: usize, d: f64, hacia: f64) {
        let ahora = self.ahora;
        let p = &mut self.jugadores[i];
        let sitio = p.pies();
        let (id, en_el_suelo) = (p.id.clone(), p.cuerpo.on_ground);
        let atacante = Atacante::es(p);
        let Some(zombi) = p.zombi.as_deref_mut() else {
            return;
        };
        let habilidad = zombi.habilidad;
        if habilidad == "regen" {
            // Se cura si lo dejan de herir
            if ahora - zombi.herido_en >= cfg::BOSS_REGEN_DELAY_MS && p.hp < p.hp_max {
                p.hp = js::min(
                    p.hp_max,
                    p.hp + p.hp_max * cfg::BOSS_REGEN_PER_SEC * TICK_DT,
                );
                self.avisar_vida_del_jefe(i);
            }
            return;
        }
        if ahora < zombi.habilidad_en {
            return;
        }
        let aviso = |accion: &str| {
            json!({
                "action": accion,
                "id": id,
                "x": cuantizar(sitio[0], 1),
                "y": cuantizar(sitio[1], 1),
                "z": cuantizar(sitio[2], 1),
            })
        };
        match habilidad {
            "slam" if d <= cfg::BOSS_SLAM_RADIUS * 0.75 && en_el_suelo => {
                zombi.habilidad_en = ahora + cfg::BOSS_SLAM_EVERY_MS;
                let mut datos = aviso("slam");
                datos["radius"] = json!(cfg::BOSS_SLAM_RADIUS);
                self.emitir("zombie_boss", datos);
                self.tumbar_casas(sitio, cfg::BOSS_SLAM_RADIUS);
                // Hiere a todas las personas del círculo, menos cuanto más lejos
                let cerca = |k: &usize| {
                    let q = &self.jugadores[*k];
                    q.zombi.is_none() && q.en_tierra() && !q.mirando
                };
                let personas: Vec<usize> = (0..self.jugadores.len()).filter(cerca).collect();
                for k in personas {
                    let t = self.jugadores[k].pies();
                    let lejos = js::hypot(&[t[0] - sitio[0], t[2] - sitio[2]]);
                    if lejos > cfg::BOSS_SLAM_RADIUS || js::abs(t[1] - sitio[1]) > 3.0 {
                        continue;
                    }
                    let dano = Dano {
                        atacante: Some(atacante.clone()),
                        ..Dano::de("zombie")
                    };
                    let cae = 1.0 - 0.6 * (lejos / cfg::BOSS_SLAM_RADIUS);
                    self.danar(k, cfg::BOSS_SLAM_DAMAGE * cae, dano);
                }
            }
            "leap" if (cfg::BOSS_LEAP_MIN..=cfg::BOSS_LEAP_MAX).contains(&d) && en_el_suelo => {
                zombi.habilidad_en = ahora + cfg::BOSS_LEAP_EVERY_MS;
                zombi.embiste_hasta = ahora + cfg::BOSS_LEAP_MS;
                zombi.embiste_yaw = hacia;
                p.brincar(8.2);
                self.emitir("zombie_boss", aviso("leap"));
            }
            "summon" => {
                zombi.habilidad_en = ahora + cfg::BOSS_SUMMON_EVERY_MS;
                self.emitir("zombie_boss", aviso("summon"));
                if let Some(z) = self.zm() {
                    z.llamado = Some([sitio[0], sitio[2]]);
                }
            }
            _ => {}
        }
    }

    /// `respawnZombiePlayer(p)`: quien cayó vuelve al empezar la ronda, cerca de un compañero en pie.
    fn volver_a_los_zombis(&mut self, i: usize) {
        let id = self.jugadores[i].id.clone();
        let en_pie = |p: &&Jugador| p.zombi.is_none() && p.vivo && p.id != id;
        let junto_a = { self.jugadores.values().find(en_pie) }.map(|p| Salida {
            x: p.cuerpo.x + 1.2,
            z: p.cuerpo.z + 0.6,
            yaw: 0.0,
        });
        let Some(z) = self.zm() else {
            return;
        };
        let salidas = salidas_de_personas(z.dist);
        let sitio = junto_a.unwrap_or_else(|| salidas[z.indice(salidas.len())]);
        // Las ventajas y las mejoras se pierden al caer
        let cuenta = z.cuenta(&id);
        cuenta.herido_en = 0.0;
        cuenta.ventajas.clear();
        cuenta.mejoradas.clear();
        cuenta.a_salvo_hasta = 0.0;
        let bajas = self.jugadores[i].bajas;
        self.empezar_ronda(i, sitio);
        let p = &mut self.jugadores[i];
        p.bajas = bajas;
        let c = &p.cuerpo;
        let datos = json!({
            "playerId": p.id,
            "playerName": p.nombre,
            "x": c.x,
            "y": c.y,
            "z": c.z,
            "yaw": c.yaw,
            "hp": p.hp,
            "maxHp": p.hp_max,
            "loadout": p.lleva_puesto(),
        });
        self.emitir("zombie_respawn", datos);
    }

    // ---------------------------------------------------------------- Zombis

    /// `updateZombie(z, dt, now, allParticipants)`: va por la malla hacia la persona más cercana y, al alcanzarla, la
    /// golpea cada `hitCooldownMs`.
    pub(crate) fn mover_zombi(&mut self, i: usize) {
        let ahora = self.ahora;
        let yo = &self.jugadores[i];
        let [x, y, z] = yo.pies();
        let mut presa: Option<(usize, f64)> = None;
        for (k, p) in self.jugadores.values().enumerate() {
            if p.zombi.is_some() || !p.en_tierra() || p.mirando {
                continue;
            }
            let d = js::hypot(&[p.cuerpo.x - x, p.cuerpo.z - z]);
            if presa.is_none_or(|(_, mejor)| d < mejor) {
                presa = Some((k, d));
            }
        }

        // Extremidades: sin piernas se arrastra, con una va más lento; sin brazos pega menos
        let zombi = yo.zombi.as_deref().expect("no es un zombi");
        let (piernas, brazos) = (
            piernas_perdidas(zombi.perdidas),
            brazos_perdidos(zombi.perdidas),
        );
        let (paso_suyo, golpe_suyo, pega_en) = (zombi.rapidez, zombi.golpe, zombi.pega_en);
        let (jefe, embiste) = (zombi.es_jefe(), ahora < zombi.embiste_hasta);
        let embiste_yaw = zombi.embiste_yaw;
        let trepaba = zombi.trepando;
        let mut lanza = ahora < zombi.lanza_hasta;
        let mut trepando = false;
        let alcance = if jefe {
            cfg::BOSS_HIT_RANGE
        } else {
            cfg::HIT_RANGE
        };
        let se_arrastra = piernas >= 2;
        let mut rapidez = 0.0;
        let mut yaw = yo.cuerpo.yaw;
        self.jugadores[i].cuerpo.is_prone = se_arrastra;
        if let Some((k, d)) = presa {
            let t = self.jugadores[k].pies();
            let alto = if jefe { 2.6 } else { ALTO_DEL_GOLPE };
            let arriba = if jefe { 2.6 } else { ALTO_DEL_GOLPE_ARRIBA };
            let dy = t[1] - y;
            let estira = if dy > 1.0 { ALCANCE_HACIA_ARRIBA } else { 0.0 };
            let alcanza = d <= alcance + estira && dy > -alto && dy < arriba;
            yaw = js::atan2(t[0] - x, t[2] - z);
            if jefe {
                // Tumba la casa que toca, usa lo suyo y, si su presa no está ni encima ni lejísimos, le arroja algo
                self.tumbar_casas([x, y, z], cfg::BOSS_BREAK_RADIUS);
                if !lanza {
                    self.habilidad_del_jefe(i, d, yaw);
                }
                let embiste =
                    { self.jugadores[i].zombi.as_deref() }.is_some_and(|z| ahora < z.embiste_hasta);
                if !lanza && !embiste && !alcanza {
                    lanza = self.lanzar_del_jefe(i, k, d);
                }
            }
            // Trepa por lo que tenga delante si su presa está en alto, hasta pasar su altura: pegado a ella (un árbol, una
            // jardinera) o, más lejos, cuando lo que le cierra el paso remata a la altura de la presa o más abajo (el muro
            // de la casa en cuyo techo está subida). Sin piernas, nada
            let sobre = t[1] - y;
            trepando = piernas < 2
                && if trepaba {
                    sobre > -0.3 && d < cfg::CLIMB_FAR + 1.0
                } else {
                    sobre > cfg::CLIMB_MIN_HEIGHT
                        && (d < cfg::CLIMB_REACH
                            || d < cfg::CLIMB_FAR && self.pared_que_se_remata(i, yaw, t[1]))
                };
            if alcanza {
                // Rodeada por la manada, a una persona no le pegan todos a la vez
                let presa = &self.jugadores[k].id;
                let herida_en = { self.partida.as_ref() }
                    .and_then(|p| p.zombis())
                    .and_then(|z| z.cuentas.get(presa))
                    .map_or(0.0, |c| c.herido_en);
                let respiro = !jefe && ahora - herida_en < cfg::HIT_GRACE_MS;
                if ahora >= pega_en && !respiro {
                    self.golpe_de_zombi(i, k, golpe_suyo, brazos);
                }
            } else if lanza || trepando {
                // Quieto, de cara a su presa, mientras levanta lo que arroja; o trepando (más abajo)
            } else if embiste {
                // La embestida: en línea recta hacia donde estaba su presa al saltar
                yaw = embiste_yaw;
                rapidez = cfg::BOSS_LEAP_SPEED;
            } else if self.romper_lo_que_estorba(
                i,
                yaw,
                golpe_suyo * factor_de_brazos(brazos),
                ahora,
            ) {
                // Quieto frente a la puerta que le cierra el paso, tumbándola a golpes
            } else {
                rapidez = if se_arrastra {
                    js::min(paso_suyo, cfg::LIMBS_CRAWL_SPEED)
                } else if piernas == 1 {
                    paso_suyo * cfg::LIMBS_ONE_LEG_SPEED
                } else {
                    paso_suyo
                };
                let salta;
                (yaw, rapidez, salta) = self.rumbo_de_zombi(i, t, rapidez);
                let p = &mut self.jugadores[i];
                // El jefe salta cercas y sube a por quien esté en alto
                let en_alto = jefe && t[1] - y > 1.2 && d < 7.0;
                if (salta || en_alto) && p.cuerpo.on_ground && !se_arrastra {
                    p.brincar(if jefe { cfg::BOSS_JUMP_VELOCITY } else { 7.6 });
                }
            }
        }
        if !self.jugadores[i].vivo {
            return;
        }
        if trepando && !lanza {
            // Contra el tronco o la pared, hacia su presa: sube a ritmo fijo (pegando si ya la alcanza) y, al pasar su
            // altura, se le echa encima
            rapidez = js::min(paso_suyo, cfg::JOG_SPEED);
            self.jugadores[i].brincar(cfg::CLIMB_SPEED);
        }
        self.jugadores[i].cuerpo.yaw = yaw;
        if let Some(z) = self.jugadores[i].zombi.as_deref_mut() {
            z.trepando = trepando;
        }

        let paso = Paso {
            yaw,
            rapidez,
            salta: false,
            nada: false,
            evita_agua: false,
        };
        self.caminar(i, paso);
        let p = &mut self.jugadores[i];
        let c = &mut p.cuerpo;
        p.pico_caida = c.y; // no se hacen daño al caer
        let camino = js::hypot(&[c.x - x, c.z - z]) > 0.01;
        if camino {
            p.andar += TICK_DT * if rapidez > 5.0 { 12.0 } else { 8.5 };
        }
        c.move_mode = match (se_arrastra, camino) {
            (true, true) => move_mode::PRONE_CRAWL,
            (true, false) => move_mode::PRONE_IDLE,
            _ if trepando => move_mode::VAULT_CLIMB,
            _ if !c.on_ground => move_mode::FALL,
            (_, true) if rapidez > 5.0 => move_mode::SPRINT,
            (_, true) => move_mode::WALK,
            _ => move_mode::IDLE,
        };
    }

    /// El zarpazo: lo ven todos (`zombie_attack`) y hace el daño del zombi, menor si le faltan brazos.
    fn golpe_de_zombi(&mut self, i: usize, a: usize, golpe: f64, brazos: u32) {
        let ahora = self.ahora;
        let p = &mut self.jugadores[i];
        if let Some(z) = &mut p.zombi {
            let cada = if z.es_jefe() {
                cfg::BOSS_HIT_COOLDOWN_MS
            } else {
                cfg::HIT_COOLDOWN_MS
            };
            z.pega_en = ahora + cada;
        }
        let atacante = Atacante::es(p);
        let datos = json!({ "zombieId": p.id, "targetId": self.jugadores[a].id });
        self.emitir("zombie_attack", datos);
        let factor = factor_de_brazos(brazos);
        let dano = Dano {
            atacante: Some(atacante),
            ..Dano::de("zombie")
        };
        self.danar(a, golpe * factor, dano);
    }

    /// ¿Lo que el zombi tiene delante (hacia `yaw`) le cierra el paso y remata, a lo más, a la altura de su presa? Entonces
    /// trepándolo llega a donde está ella (el techo de una casa, un contenedor). Si la pared sigue hacia arriba (la persona
    /// está adentro, en un piso alto) o no hay nada que estorbe, no: va a pie.
    fn pared_que_se_remata(&mut self, i: usize, yaw: f64, alto_presa: f64) -> bool {
        let pies = self.jugadores[i].pies();
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let segura = fall_damage_config::SAFE_FALL_HEIGHT;
        let sonda = sondear(mapa, pies, yaw, 1.3, segura, PLAYER_RADIUS);
        if !matches!(sonda.estorbo, Some(Estorbo::Pared | Estorbo::Escalon)) {
            return false;
        }
        let (px, pz) = (pies[0] + js::sin(yaw) * 1.2, pies[2] + js::cos(yaw) * 1.2);
        // Lo más alto que se pisa ahí sin pasar de la presa (una caja con cima transitable, o el suelo)
        let remate = mapa.piso_bajo(px, alto_presa + 0.5, pz);
        remate >= pies[1] + cfg::CLIMB_MIN_HEIGHT - 0.2 && remate <= alto_presa + 0.5
    }

    /// Un zombi no abre puertas: la cerrada que tiene delante, hacia su presa, la golpea cada `hitCooldownMs` con su golpe
    /// hasta tumbarla (también las contraventanas), y el vidrio que toca lo estalla. `true` mientras tenga una puerta que
    /// tumbar: se queda quieto frente a ella.
    fn romper_lo_que_estorba(&mut self, i: usize, hacia: f64, golpe: f64, ahora: f64) -> bool {
        let c = &self.jugadores[i].cuerpo;
        let (x, y, z) = (c.x, c.y, c.z);
        let (mx, mz) = (js::sin(hacia), js::cos(hacia));
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let colisiones = mapa.colisiones();
        let (mut puerta, mut vidrio) = (None, None);
        for col in colisiones.cerca(x, z, ALCANCE_A_LA_PUERTA, ALCANCE_A_LA_PUERTA) {
            let caja = colisiones.colisionador(col);
            if !caja.enabled || (caja.tag != "door" && caja.tag != "window") {
                continue;
            }
            let Forma::Caja {
                min_x,
                max_x,
                min_y,
                max_y,
                min_z,
                max_z,
            } = caja.forma
            else {
                continue;
            };
            // A la altura de su cuerpo, al alcance del brazo y hacia donde va
            if max_y < y + 0.3 || min_y > y + 1.9 {
                continue;
            }
            let dx = js::max(min_x, js::min(max_x, x)) - x;
            let dz = js::max(min_z, js::min(max_z, z)) - z;
            let dist = js::hypot(&[dx, dz]);
            if dist > ALCANCE_A_LA_PUERTA || dist > 0.0 && (dx * mx + dz * mz) / dist < 0.5 {
                continue;
            }
            let Some(meta) = caja.meta else {
                continue;
            };
            match colisiones.meta(meta) {
                Meta::Puerta { .. } => {
                    puerta = puerta.or_else(|| puerta_de(colisiones, &self.plano.puertas, col));
                }
                Meta::Ventana { window_id } => {
                    vidrio = vidrio
                        .or_else(|| self.plano.vidrios.iter().position(|v| v.id == *window_id));
                }
                _ => {}
            }
        }
        if let Some(v) = vidrio {
            self.estallar_vidrio(v);
        }
        let Some(k) = puerta else {
            return false;
        };
        let zombi = self.jugadores[i]
            .zombi
            .as_deref_mut()
            .expect("no es un zombi");
        if ahora < zombi.pega_en {
            return true;
        }
        zombi.pega_en = ahora
            + if zombi.es_jefe() {
                cfg::BOSS_HIT_COOLDOWN_MS
            } else {
                cfg::HIT_COOLDOWN_MS
            };
        let datos = json!({ "zombieId": self.jugadores[i].id, "targetId": Value::Null });
        self.emitir("zombie_attack", datos);
        self.danar_puerta(k, golpe);
        true
    }

    /// `steerZombie(z, target, speed, now)`: el rumbo hacia su presa, la rapidez y si toca saltar. Con malla lo lleva la
    /// multitud (rodea paredes y a los demás); sin sitio en ella, la ruta por esquinas, y sin malla, en línea recta con
    /// la esquiva de los bots.
    fn rumbo_de_zombi(&mut self, i: usize, meta: V3, rapidez: f64) -> (f64, f64, bool) {
        if let Some(guia) = self.guiar_con_la_multitud(i, meta, rapidez) {
            let bloqueado = guia.bloqueado;
            let paso = self.seguir_guia(i, guia, false);
            let rapidez = if bloqueado { rapidez } else { paso.rapidez };
            return (paso.yaw, rapidez, paso.salta);
        }
        let esquina = self.siguiente_esquina(i, meta);
        let [ax, az] = esquina.map_or([meta[0], meta[2]], |(e, _)| e);
        let c = &self.jugadores[i].cuerpo;
        let quiere = js::atan2(ax - c.x, az - c.z);
        // Subido en algo (el techo al que trepó, un contenedor), la sonda de los bots ve un escalón donde no lo hay y lo
        // haría dar vueltas: va derecho a su presa
        if self.subido_en_algo(i) {
            return (quiere, rapidez, false);
        }
        let (yaw, salta) = self.rodear(i, quiere, 1.6);
        (yaw, rapidez, salta)
    }

    /// ¿Está el zombi de pie sobre una caja transitable (un techo, un contenedor) y no sobre el suelo del mapa?
    fn subido_en_algo(&mut self, i: usize) -> bool {
        let [x, y, z] = self.jugadores[i].pies();
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        mapa.piso_bajo(x, y + 1.0, z) > mapa.suelo(x, z, Some(y)) + 0.5
    }

    // ---------------------------------------------------------------- Daño y puntos

    /// `zombieDamageAllowed(victim, attacker, sourceName)`: las personas no se hieren entre sí ni los zombis entre ellos.
    pub(crate) fn dano_permitido_en_zombis(&self, victima: usize, d: &Dano) -> bool {
        let Some(z) = self.partida.as_ref().and_then(Partida::zombis) else {
            return true;
        };
        if d.causa == "quit" {
            return true;
        }
        let v = &self.jugadores[victima];
        // Recién levantado por «Segundo Aire»: un momento sin recibir daño
        let a_salvo = z.cuentas.get(&v.id).map_or(0.0, |c| c.a_salvo_hasta);
        if v.zombi.is_none() && self.ahora < a_salvo {
            return false;
        }
        match d.atacante.as_ref().filter(|a| a.id != v.id) {
            Some(a) => self.es_zombi(&a.id) != v.zombi.is_some(),
            None => true,
        }
    }

    /// `zombieDamageScale(victim, attacker, amount, sourceName, zone, hitPoint, isHeadshot)`: el daño de una persona a un
    /// zombi. El Tiro Mortal y la cabeza lo matan; la ventaja de daño y la mejora del arma lo multiplican (las
    /// explosiones no), y un brazo o una pierna pueden caerse.
    pub(crate) fn dano_a_zombi(&mut self, victima: usize, d: &Dano, cantidad: f64) -> f64 {
        let ahora = self.ahora;
        let Some(a) = d.atacante.as_ref() else {
            return cantidad;
        };
        let v = &self.jugadores[victima];
        if v.zombi.is_none() || self.es_zombi(&a.id) {
            return cantidad;
        }
        let de_un_golpe = js::max(cantidad, v.hp + 1.0);
        let jefe = v.zombi.as_deref().is_some_and(Zombi::es_jefe);
        let Some(z) = self.zm() else {
            return cantidad;
        };
        let directo = d.causa != "explosion";
        let mortal = directo && ahora < z.tiro_mortal_hasta;
        let mut cantidad = cantidad;
        if jefe {
            // Al jefe nada lo mata de un golpe ni le arranca nada: la cabeza y el Tiro Mortal le duelen más
            if directo && d.a_la_cabeza {
                cantidad *= cfg::BOSS_HEADSHOT_MULT;
            }
            if mortal {
                cantidad *= cfg::BOSS_INSTA_KILL_MULT;
            }
        } else if mortal || (directo && cfg::LIMBS_HEADSHOT_KILLS && d.a_la_cabeza) {
            return de_un_golpe;
        }
        if z.tiene(&a.id, "damage") {
            cantidad *= cfg::PERK_DAMAGE_DAMAGE_MULT;
        }
        let mejorada = |c: &Cuenta| c.mejoradas.contains(&d.causa);
        if z.cuentas.get(&a.id).is_some_and(mejorada) {
            cantidad *= cfg::UPGRADE_DAMAGE_MULT;
        }
        if !jefe {
            self.golpe_en_extremidad(victima, d, cantidad);
        }
        cantidad
    }

    /// `hitZombieLimb(z, zone, hitPoint, amount)`: el daño se acumula en esa extremidad y, al pasar del umbral, la
    /// pierde. El lado sale de dónde dio la bala respecto a su cuerpo.
    fn golpe_en_extremidad(&mut self, victima: usize, d: &Dano, cantidad: f64) {
        // +X del cuerpo (su izquierda) con el avatar mirando a (sin yaw, cos yaw), como en `shared/hitbox.js`
        let c = &self.jugadores[victima].cuerpo;
        let (x, z, yaw) = (c.x, c.z, c.yaw);
        let lado = match d.punto {
            Some(p) => (p.x - x) * js::cos(yaw) - (p.z - z) * js::sin(yaw),
            None => match self.zm() {
                Some(zm) => zm.pedir() - 0.5,
                None => return,
            },
        };
        let v = &mut self.jugadores[victima];
        let umbral = js::max(cfg::LIMBS_MIN_DAMAGE, v.hp_max * cfg::LIMBS_HP_FRACTION);
        let Some(zombi) = v.zombi.as_deref_mut() else {
            return;
        };
        if zombi.bestia {
            return; // sin los huesos del soldado no hay qué encoger
        }
        let Some(bit) = extremidad_golpeada(d.zona, lado, zombi.perdidas) else {
            return;
        };
        let cual = bit.trailing_zeros() as usize;
        zombi.dano_en[cual] += cantidad;
        if zombi.dano_en[cual] < umbral {
            return;
        }
        zombi.perdidas |= bit;
        let datos = json!({ "id": v.id, "limbs": zombi.perdidas });
        self.emitir("zombie_limb", datos);
    }

    /// `onZombieModeDamage(victim, attacker, sourceName, isHeadshot)`, con la vida ya descontada: puntos por el impacto a
    /// un zombi que sigue vivo, y en una persona, la marca para la vida que vuelve y el «Segundo Aire».
    pub(crate) fn tras_el_golpe_en_zombis(&mut self, victima: usize, d: &Dano, a_la_cabeza: bool) {
        let ahora = self.ahora;
        if self.zm().is_none() {
            return;
        }
        let v = &mut self.jugadores[victima];
        let id = v.id.clone();
        let sitio = v.pies();
        let queda = v.hp;
        if let Some(zombi) = v.zombi.as_deref_mut() {
            zombi.ultimo = Some((a_la_cabeza, d.causa));
            zombi.herido_en = ahora;
            let jefe = zombi.es_jefe();
            let de_persona = d.atacante.as_ref().filter(|a| !self.es_zombi(&a.id));
            if let Some(a) = de_persona.filter(|_| queda > 0.0) {
                self.sumar_puntos(&a.id, cfg::POINTS_HIT, "hit", Some(sitio));
            }
            if jefe && queda > 0.0 {
                self.avisar_vida_del_jefe(victima);
            }
            return;
        }
        let Some(z) = self.zm() else {
            return;
        };
        let cuenta = z.cuenta(&id);
        cuenta.herido_en = ahora;
        // «Segundo Aire»: en vez de caer, se levanta una vez con la vida llena y un momento a salvo
        let se_levanta = queda <= 0.0 && d.causa != "quit" && cuenta.ventajas.contains(&"revive");
        if se_levanta {
            cuenta.ventajas.retain(|v| *v != "revive");
            cuenta.a_salvo_hasta = ahora + cfg::PERK_REVIVE_SHIELD_MS;
            let v = &mut self.jugadores[victima];
            v.hp = v.hp_max;
            self.avisar_ventajas(victima, json!({ "revived": true }));
        }
    }

    /// `onZombieModeDeath(victim, attacker)`: la de un zombi da puntos y cuenta; la de una persona le quita las ventajas
    /// (si era la última en pie, la partida la acaba `revisar_derrota`).
    pub(crate) fn muerte_en_zombis(&mut self, victima: usize, atacante: Option<&Atacante>) {
        let ahora = self.ahora;
        let v = &mut self.jugadores[victima];
        let (id, sitio) = (v.id.clone(), v.pies());
        let Some(zombi) = v.zombi.as_deref_mut() else {
            v.hp_max = cfg::PLAYER_HP;
            let Some(z) = self.zm() else {
                return;
            };
            z.cuenta(&id).ventajas.clear();
            self.avisar_ventajas(victima, json!({}));
            return;
        };
        zombi.quitar_en = ahora + CUERPO_MS;
        let ultimo = zombi.ultimo;
        let jefe = zombi.es_jefe();
        if let Some(m) = &mut self.multitud {
            m.quitar(&id);
        }
        let Some(z) = self.zm() else {
            return;
        };
        z.bajas += 1.0;
        if jefe {
            // Cayó el jefe: puntos para todas las personas en pie y munición para seguir
            let nombre = self.jugadores[victima].nombre.clone();
            let datos = json!({ "action": "dead", "id": id, "name": nombre });
            self.emitir("zombie_boss", datos);
            let en_pie = |p: &&Jugador| p.zombi.is_none() && p.vivo;
            let personas: Vec<String> = { self.jugadores.values().filter(en_pie) }
                .map(|p| p.id.clone())
                .collect();
            for persona in personas {
                self.sumar_puntos(&persona, cfg::BOSS_POINTS, "boss", None);
            }
            self.poner_potenciador("maxAmmo", sitio);
        } else {
            self.soltar_potenciador(sitio);
        }
        let de_persona =
            atacante.filter(|a| self.jugadores.get(&a.id).is_some_and(|p| p.zombi.is_none()));
        if let Some(a) = de_persona {
            let (a_la_cabeza, causa) = ultimo.unwrap_or((false, ""));
            let cuerpo_a_cuerpo = es_cuerpo_a_cuerpo(causa);
            let razon = match (cuerpo_a_cuerpo, a_la_cabeza) {
                (true, _) => "melee",
                (_, true) => "head",
                _ => "kill",
            };
            let puntos = puntos_por_baja(cuerpo_a_cuerpo, a_la_cabeza);
            self.sumar_puntos(&a.id, puntos, razon, Some(sitio));
        }
        self.avisar_zombis();
    }

    /// `awardZombiePoints(p, amount, reason, at)`: suma puntos a una persona y se lo avisa, con el sitio del zombi para
    /// el número flotante.
    fn sumar_puntos(&mut self, id: &str, puntos: f64, razon: &str, en: Option<V3>) {
        let ahora = self.ahora;
        if self.es_zombi(id) || !self.jugadores.contains_key(id) || puntos <= 0.0 {
            return;
        }
        let Some(z) = self.zm() else {
            return;
        };
        let doble = ahora < z.puntos_dobles_hasta; // Puntos Dobles
        let puntos = if doble { puntos * 2.0 } else { puntos };
        let cuenta = z.cuenta(id);
        cuenta.puntos += puntos;
        cuenta.ganados += puntos;
        let mut datos = json!({ "points": cuenta.puntos, "gain": puntos, "reason": razon });
        if let Some([x, y, z]) = en {
            datos["at"] = json!({
                "x": cuantizar(x, 1),
                "y": cuantizar(y + 1.6, 1),
                "z": cuantizar(z, 1),
            });
        }
        self.emitir_a(id, "zombie_points", datos);
    }

    /// `spendZombiePoints(p, cost)`: `false` si no le alcanza.
    fn gastar_puntos(&mut self, id: &str, costo: f64) -> bool {
        let Some(z) = self.zm() else {
            return false;
        };
        let cuenta = z.cuenta(id);
        if cuenta.puntos < costo {
            return false;
        }
        cuenta.puntos -= costo;
        let datos = json!({ "points": cuenta.puntos, "gain": -costo, "reason": "buy" });
        self.emitir_a(id, "zombie_points", datos);
        true
    }

    /// `refundZombiePoints(p, cost)`: devuelve los puntos de una compra que no se pudo entregar.
    fn devolver_puntos(&mut self, id: &str, costo: f64) {
        let Some(z) = self.zm() else {
            return;
        };
        let cuenta = z.cuenta(id);
        cuenta.puntos += costo;
        let datos = json!({ "points": cuenta.puntos, "gain": costo, "reason": "refund" });
        self.emitir_a(id, "zombie_points", datos);
    }

    // ---------------------------------------------------------------- Potenciadores

    /// `maybeDropZombiePowerup(z, now)`: un zombi deja a veces un potenciador al morir, con tope por ronda.
    fn soltar_potenciador(&mut self, sitio: V3) {
        let Some(z) = self.zm() else {
            return;
        };
        if z.potenciadores_en_ronda >= cfg::POWERUPS_PER_ROUND || z.pedir() >= cfg::POWERUP_CHANCE {
            return;
        }
        let tipo = cfg::POWERUPS[z.indice(cfg::POWERUPS.len())];
        self.poner_potenciador(tipo, sitio);
    }

    /// `spawnZombiePowerup(type, x, y, z, now)`
    pub(crate) fn poner_potenciador(&mut self, tipo: &'static str, [x, y, z]: V3) {
        let ahora = self.ahora;
        let Some(zm) = self.zm() else {
            return;
        };
        zm.serie_potenciadores += 1;
        let id = format!("zpu_{}", zm.serie_potenciadores);
        let pu = Potenciador {
            tipo,
            x: cuantizar(x, 1),
            y: cuantizar(y, 1),
            z: cuantizar(z, 1),
            vence_en: ahora + cfg::POWERUP_LIFE_MS,
        };
        let datos =
            json!({ "action": "spawn", "id": id, "type": tipo, "x": pu.x, "y": pu.y, "z": pu.z });
        zm.potenciadores.insert(id, pu);
        zm.potenciadores_en_ronda += 1.0;
        self.emitir("zombie_powerup", datos);
    }

    /// `takeZombiePowerup(pu, by, now)`: lo recoge una persona y vale para todas.
    fn tomar_potenciador(&mut self, id: &str, tipo: &'static str, quien: usize) {
        let ahora = self.ahora;
        let Some(z) = self.zm() else {
            return;
        };
        z.potenciadores.shift_remove(id);
        let personas: Vec<usize> = (0..self.jugadores.len())
            .filter(|&i| self.jugadores[i].zombi.is_none() && self.jugadores[i].vivo)
            .collect();
        let mut dura = 0.0;
        match tipo {
            "maxAmmo" => {
                for &i in &personas {
                    let l = &mut self.jugadores[i].lleva;
                    let armas: Vec<&'static str> = l.armas.iter().map(|&(id, _)| id).collect();
                    for arma in armas.into_iter().filter_map(con_cargador) {
                        let Some(r) = l.armas.get_mut(arma.id).filter(|r| r.unlocked) else {
                            continue;
                        };
                        r.mag = arma.mag_size;
                        if arma.own_reserve {
                            r.reserve = js::max(r.reserve, municion_propia(arma));
                        }
                    }
                    l.reserve_ammo = js::max(l.reserve_ammo, cfg::POWERUP_MAX_AMMO_RESERVE);
                    self.mandar_inventario(i, "ammo", true);
                }
            }
            "instaKill" => {
                dura = cfg::POWERUP_INSTA_KILL_MS;
                if let Some(z) = self.zm() {
                    z.tiro_mortal_hasta = ahora + dura;
                }
            }
            "doublePoints" => {
                dura = cfg::POWERUP_DOUBLE_POINTS_MS;
                if let Some(z) = self.zm() {
                    z.puntos_dobles_hasta = ahora + dura;
                }
            }
            "nuke" => {
                let zombis: Vec<String> = { self.jugadores.values() }
                    .filter(|p| p.zombi.is_some() && p.vivo)
                    .map(|p| p.id.clone())
                    .collect();
                for z in zombis {
                    let Some(i) = self.jugadores.get_index_of(&z) else {
                        continue;
                    };
                    let p = &self.jugadores[i];
                    // Al jefe la Dinamita solo le quita una parte de su vida
                    if p.zombi.as_deref().is_some_and(Zombi::es_jefe) {
                        let golpe = p.hp_max * cfg::BOSS_NUKE_FRACTION;
                        self.danar(i, golpe, Dano::de("explosion"));
                        if self.jugadores.get(&z).is_some_and(|p| p.vivo) {
                            self.avisar_vida_del_jefe(i);
                        }
                    } else {
                        self.eliminar(i, &Dano::de("explosion"));
                    }
                }
                for &i in &personas {
                    let id = self.jugadores[i].id.clone();
                    self.sumar_puntos(&id, cfg::POWERUP_NUKE_POINTS, "nuke", None);
                }
                self.revisar_ganador();
            }
            _ => {}
        }
        let p = &self.jugadores[quien];
        let datos = json!({
            "action": "take",
            "id": id,
            "type": tipo,
            "by": p.id,
            "name": p.nombre,
            "ms": dura,
        });
        self.emitir("zombie_powerup", datos);
    }

    // ---------------------------------------------------------------- Compras

    /// `sendZombieInventory(p)`: su inventario, solo a esa persona, con el mismo mensaje del botín. `callado`: sin el
    /// aviso de «recogido».
    fn mandar_inventario(&mut self, i: usize, tipo: &str, callado: bool) {
        let p = &self.jugadores[i];
        let l = &p.lleva;
        let mut datos = json!({
            "lootId": null,
            "type": tipo,
            "playerId": p.id,
            "attachments": accesorios_json(&p.accesorios),
            "hp": p.hp,
            "armor": p.blindaje,
            "shield": l.shield,
            "medkits": l.medkits,
            "bandages": l.bandages,
            "equipped": l.equipped,
            "weapons": armas_json(&l.armas),
            "reserveAmmo": l.reserve_ammo,
            "throwables": mapa_json(&l.throwables),
            "weaponSkins": mapa_json(&l.weapon_skins),
        });
        if callado {
            datos["silent"] = json!(true);
        } else {
            datos["manual"] = json!(true);
        }
        let id = p.id.clone();
        self.emitir_a(&id, "loot_picked", datos);
    }

    /// `emitZombiePerks(p, extra)`: a una persona, sus ventajas y sus armas mejoradas, con su vida y su vida máxima.
    fn avisar_ventajas(&mut self, i: usize, extra: Value) {
        let p = &self.jugadores[i];
        let (id, hp, hp_max) = (p.id.clone(), p.hp, p.hp_max);
        let Some(z) = self.zm() else {
            return;
        };
        let cuenta = z.cuenta(&id);
        let mut datos = json!({
            "perks": cuenta.ventajas,
            "upgraded": cuenta.mejoradas,
            "hp": hp,
            "maxHp": hp_max,
        });
        if let (Some(datos), Value::Object(extra)) = (datos.as_object_mut(), extra) {
            datos.extend(extra);
        }
        self.emitir_a(&id, "zombie_perks", datos);
    }

    /// `grantZombieWeapon(p, weapon)`: el arma comprada (pared o caja) reemplaza a la del mismo grupo, que no cae al
    /// suelo; llega con la carga llena y su munición, como al recogerla.
    fn dar_arma_comprada(&mut self, i: usize, a: &'static Arma) {
        let p = &mut self.jugadores[i];
        let id = p.id.clone();
        let otra = arma_del_grupo(&mut p.lleva, a.id).filter(|o| *o != a.id);
        if let Some(otra) = otra {
            if let Some(r) = p.lleva.armas.get_mut(otra) {
                r.unlocked = false;
                r.mag = 0.0;
            }
            if p.recarga_arma == Some(otra) {
                p.recarga_hasta = 0.0;
                p.recarga_arma = None;
            }
            // La mejora se va con el arma
            let Some(z) = self.zm() else {
                return;
            };
            let cuenta = z.cuenta(&id);
            let antes = cuenta.mejoradas.len();
            cuenta.mejoradas.retain(|m| *m != otra);
            if cuenta.mejoradas.len() != antes {
                self.avisar_ventajas(i, json!({}));
            }
        }
        let l = &mut self.jugadores[i].lleva;
        let empunaba_otra = otra.is_some_and(|o| o == l.equipped);
        let Some(r) = l.armas.get_mut(a.id) else {
            return;
        };
        // La parte de las armas de `applyLootToPlayer` (`tomar_arma` de `botin.rs`), para una que no estaba en el suelo
        let ya_estaba = std::mem::replace(&mut r.unlocked, true);
        let inicial = |falta: f64| a.start_ammo.filter(|n| *n != 0.0).unwrap_or(falta);
        match (a.own_reserve, ya_estaba) {
            (true, _) => {
                if !ya_estaba {
                    r.mag = a.mag_size;
                }
                r.reserve += inicial(2.0);
            }
            (false, true) => l.reserve_ammo += js::round(inicial(24.0) * 0.75),
            (false, false) => {
                r.mag = a.mag_size;
                l.reserve_ammo += inicial(30.0);
            }
        }
        // El arma nueva sale a la mano
        if !ya_estaba || empunaba_otra || l.equipped == "fists" {
            l.equipped = a.id;
        }
        self.mandar_inventario(i, a.id, false);
    }

    /// `handleZombieBuy(socketId, kind, id)`: una compra con puntos, de pie junto al sitio. Una barrera (se quita el muro
    /// y los zombis empiezan a nacer también en esa franja), un arma de pared (si ya la tiene, su munición), la caja de
    /// armas (una al azar que no tenga), la mejora del arma que lleva en la mano o una ventaja (una vez cada una; se
    /// pierden al caer).
    pub(crate) fn comprar_en_zombis(&mut self, id: &str, clase: &str, cual: &str) -> bool {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return false;
        };
        if self.zm().is_none() || self.fase != crate::sala::Fase::Jugando {
            return false;
        }
        let Some(dist) = self.zm().map(|zm| zm.dist) else {
            return false;
        };
        let p = &self.jugadores[i];
        if p.zombi.is_some() || !p.vivo || p.es_bot {
            return false;
        }
        let (x, z) = (p.cuerpo.x, p.cuerpo.z);
        let alcance = cfg::LAYOUT_BUY_RANGE;
        let junto_a = |[sx, sz]: [f64; 2]| js::hypot(&[x - sx, z - sz]) <= alcance;
        match clase {
            "barrier" => {
                let Some(b) = dist.barreras.iter().find(|b| b.id == cual) else {
                    return false;
                };
                let (barrera, costo) = (b.id, b.costo);
                let abierta = self.zm().is_some_and(|z| z.abierta(barrera));
                // A un paso del muro, de cualquiera de sus dos lados
                let hasta_el_muro = match b.eje {
                    Eje::X => js::abs(x - b.en),
                    Eje::Z => js::abs(z - b.en),
                };
                if abierta || hasta_el_muro > alcance || !self.gastar_puntos(id, costo) {
                    return false;
                }
                self.abrir_barrera(barrera);
                let p = &self.jugadores[i];
                let datos = json!({ "id": barrera, "by": p.id, "name": p.nombre });
                self.emitir("zombie_barrier", datos);
                true
            }
            "weapon" => {
                let puesto = dist.armas.iter().find(|w| w.id == cual);
                let Some(&ArmaDePared {
                    arma: tipo,
                    sitio,
                    costo,
                    costo_municion,
                    ..
                }) = puesto
                else {
                    return false;
                };
                let Some(a) = arma(tipo).filter(|_| junto_a(sitio)) else {
                    return false;
                };
                let costo = if p.lleva.armas.tiene(a.id) {
                    costo_municion
                } else {
                    costo
                };
                if !self.gastar_puntos(id, costo) {
                    return false;
                }
                if p_sin_ranura(&self.jugadores[i], a) {
                    self.devolver_puntos(id, costo);
                    return false;
                }
                self.dar_arma_comprada(i, a);
                true
            }
            "box" => {
                if !junto_a(dist.caja) {
                    return false;
                }
                let faltan: Vec<&'static Arma> = { cfg::BOX_WEAPONS.iter() }
                    .filter_map(|w| arma(w))
                    .filter(|a| !p.lleva.armas.tiene(a.id))
                    .collect();
                if faltan.is_empty() || !self.gastar_puntos(id, cfg::COSTS_MYSTERY_BOX) {
                    return false;
                }
                let Some(z) = self.zm() else {
                    return false;
                };
                let a = faltan[z.indice(faltan.len())];
                if p_sin_ranura(&self.jugadores[i], a) {
                    self.devolver_puntos(id, cfg::COSTS_MYSTERY_BOX);
                    return false;
                }
                self.dar_arma_comprada(i, a);
                true
            }
            "grenade" => {
                // Las granadas no se dan al empezar: se compran aquí, de a pocas y con tope
                let tipo = cfg::START_GRENADE_TYPE;
                let tiene = p.lleva.throwables.get(tipo).unwrap_or(0.0);
                if !junto_a(dist.granadas) || tiene >= cfg::GRENADE_MAX {
                    return false;
                }
                if !self.gastar_puntos(id, cfg::COSTS_GRENADES) {
                    return false;
                }
                let l = &mut self.jugadores[i].lleva;
                let quedan = js::min(cfg::GRENADE_MAX, tiene + cfg::GRENADE_PACK);
                l.throwables.poner(tipo, quedan);
                if let Some(ranura) = l.armas.get_mut(LANZABLE) {
                    ranura.unlocked = true;
                }
                l.weapon_skins.poner(LANZABLE, tipo);
                self.mandar_inventario(i, "grenade", true);
                true
            }
            "upgrade" => {
                let tipo = p.lleva.equipped;
                let Some(a) = con_cargador(tipo).filter(|a| a.id != "fists") else {
                    return false;
                };
                let ya = |c: &Cuenta| c.mejoradas.contains(&a.id);
                let mejorada = self.zm().is_some_and(|z| z.cuentas.get(id).is_some_and(ya));
                let p = &self.jugadores[i];
                if !junto_a(dist.mejora) || !p.lleva.armas.tiene(a.id) || mejorada {
                    return false;
                }
                if !self.gastar_puntos(id, cfg::COSTS_UPGRADE) {
                    return false;
                }
                if let Some(z) = self.zm() {
                    z.cuenta(id).mejoradas.push(a.id);
                }
                let l = &mut self.jugadores[i].lleva;
                if let Some(r) = l.armas.get_mut(a.id) {
                    r.mag = a.mag_size;
                    if a.own_reserve {
                        r.reserve = js::max(r.reserve, municion_propia(a) * 2.0);
                    }
                }
                if !a.own_reserve {
                    l.reserve_ammo = js::max(l.reserve_ammo, cfg::UPGRADE_RESERVE_AMMO);
                }
                self.mandar_inventario(i, "ammo", true);
                self.avisar_ventajas(i, json!({ "upgradedNow": a.id }));
                true
            }
            "revive" => {
                // Todos los aliados caídos vuelven al empezar la siguiente oleada (o la ronda siguiente si era la última)
                let caidos = { self.jugadores.values() }
                    .any(|q| q.zombi.is_none() && !q.es_bot && !q.vivo && !q.mirando && !q.se_fue);
                let pagado = self.zm().is_some_and(|z| z.revivir);
                if !junto_a(dist.revivir)
                    || !caidos
                    || pagado
                    || !self.gastar_puntos(id, cfg::COSTS_REVIVE)
                {
                    return false;
                }
                if let Some(z) = self.zm() {
                    z.revivir = true;
                }
                let p = &self.jugadores[i];
                let datos = json!({ "by": p.id, "name": p.nombre });
                self.emitir("zombie_revive", datos);
                self.avisar_zombis();
                true
            }
            "perk" => {
                let puesto = dist.ventajas.iter().find(|s| s.id == cual);
                let Some(&Puesto { ventaja, sitio, .. }) = puesto else {
                    return false;
                };
                let personas = self.personas_en_partida().count();
                let Some(costo) = costo_de_ventaja(ventaja, personas) else {
                    return false;
                };
                let la_tiene = self.zm().is_some_and(|z| z.tiene(id, ventaja));
                if !junto_a(sitio) || la_tiene || !self.gastar_puntos(id, costo) {
                    return false;
                }
                if let Some(z) = self.zm() {
                    z.cuenta(id).ventajas.push(ventaja);
                }
                if ventaja == "health" {
                    let p = &mut self.jugadores[i];
                    p.hp_max = cfg::PERK_HEALTH_MAX_HP;
                    p.hp = cfg::PERK_HEALTH_MAX_HP;
                }
                self.avisar_ventajas(i, json!({ "bought": ventaja }));
                true
            }
            _ => false,
        }
    }

    /// Quita el muro de una barrera comprada.
    fn abrir_barrera(&mut self, barrera: &'static str) {
        let Some(z) = self.zm() else {
            return;
        };
        z.abiertas.push(barrera);
        let cajas = z
            .barreras
            .iter()
            .find(|b| b.0 == barrera)
            .map(|b| b.1.clone());
        let (Some(cajas), Some(campo)) = (cajas, self.campo.as_mut()) else {
            return;
        };
        for caja in cajas {
            campo.mapa.colisiones().colisionador_mut(caja).enabled = false;
        }
        campo.mundo.refrescar();
    }

    // ---------------------------------------------------------------- Final y resumen

    /// `checkZombieDefeat()`: la derrota, cuando no queda ninguna persona en pie (o todas salieron a la sala).
    pub(crate) fn revisar_derrota(&mut self) {
        if self.zm().is_none() {
            return;
        }
        if self.personas_en_partida().any(|p| !p.se_fue && p.vivo) {
            return;
        }
        self.terminar_zombis();
    }

    /// `finishZombies()`: hasta qué ronda llegaron, las bajas de todos y los puntos de cada persona.
    pub(crate) fn terminar_zombis(&mut self) {
        let Some(p) = self.partida.as_mut().filter(|p| !p.acabada) else {
            return;
        };
        p.acabada = true;
        let Tipo::Zombis(z) = &mut p.tipo else {
            return;
        };
        if let Some(noche) = z.noche_antes.take() {
            self.de_noche = noche;
        }
        let Some(z) = self.partida.as_ref().and_then(Partida::zombis) else {
            return;
        };
        let ganados = |id: &str| z.cuentas.get(id).map_or(0.0, |c| c.ganados);
        let mut filas: Vec<(&Jugador, f64)> = { self.personas_en_partida() }
            .map(|p| (p, ganados(&p.id)))
            .collect();
        filas.sort_by(|(p, a), (q, b)| b.total_cmp(a).then(q.bajas.total_cmp(&p.bajas)));
        let ronda = js::max(1.0, z.ronda);
        let puntos: f64 = filas.iter().map(|(_, n)| n).sum();
        let resultado = json!({
            // Nadie gana: se mide hasta dónde llegaron
            "winnerId": null,
            "winnerName": format!("Ronda {ronda}"),
            "winnerKills": z.bajas,
            "ranking": filas.iter().map(|(p, n)| json!({
                "id": p.id,
                "name": p.nombre,
                "isBot": false,
                "kills": p.bajas,
                "points": n,
                "placement": 1,
            })).collect::<Vec<_>>(),
            "zombies": { "round": ronda, "kills": z.bajas, "points": puntos },
        });
        self.anunciar_final(resultado);
    }

    /// Lo de `clearZombieMatch()` que no hace `borrar_partida`: vuelve la hora que tenía la sala.
    pub(crate) fn dejar_los_zombis(&mut self, z: &mut Zombis) {
        if let Some(noche) = z.noche_antes.take() {
            self.de_noche = noche;
        }
    }

    /// `serializeZombieMatch()`: el resumen del modo para el cliente; `None` si no se juega.
    pub(crate) fn estado_de_zombis(&self) -> Option<Value> {
        let z = self.partida.as_ref().and_then(Partida::zombis)?;
        let ahora = self.ahora;
        let mut vivos = 0.0;
        let mut puntos = Map::new();
        let mut extremidades = Map::new(); // zombis vivos a los que les falta algo, para quien llega tarde
        let mut jefe = Value::Null;
        for p in self.jugadores.values() {
            match &p.zombi {
                Some(zombi) if p.vivo => {
                    vivos += 1.0;
                    if zombi.es_jefe() {
                        jefe = json!({
                            "id": p.id,
                            "name": p.nombre,
                            "ability": zombi.habilidad,
                            "scale": zombi.talla(),
                            "hp": p.hp,
                            "maxHp": p.hp_max,
                        });
                    }
                    if zombi.perdidas != 0 {
                        extremidades.insert(p.id.clone(), json!(zombi.perdidas));
                    }
                }
                Some(_) => {}
                None => {
                    let suyos = z.cuentas.get(&p.id).map_or(0.0, |c| c.puntos);
                    puntos.insert(p.id.clone(), json!(suyos));
                }
            }
        }
        let falta = if z.peleando {
            0.0
        } else {
            js::max(0.0, z.siguiente_en - ahora)
        };
        let en_el_suelo = z
            .potenciadores
            .iter()
            .map(|(id, pu)| json!({ "id": id, "type": pu.tipo, "x": pu.x, "y": pu.y, "z": pu.z }));
        Some(json!({
            "round": z.ronda,
            "wave": z.oleada,
            "waves": cfg::WAVES_PER_ROUND,
            "revive": z.revivir,
            "state": if z.peleando { "fighting" } else { "break" },
            "nextInMs": falta,
            "remaining": z.por_salir + vivos,
            "total": z.total,
            "kills": z.bajas,
            "opened": z.abiertas,
            "powerups": en_el_suelo.collect::<Vec<_>>(),
            "effects": {
                "instaKill": js::max(0.0, z.tiro_mortal_hasta - ahora),
                "doublePoints": js::max(0.0, z.puntos_dobles_hasta - ahora),
            },
            "points": puntos,
            "limbs": extremidades,
            "boss": jefe,
            "razed": z.casas_caidas,
        }))
    }

    /// `emitZombieState()`
    pub(crate) fn avisar_zombis(&mut self) {
        if let Some(estado) = self.estado_de_zombis() {
            self.emitir("zombie_state", estado);
        }
    }
}

/// El arma no tiene ranura en el inventario: no se puede entregar.
fn p_sin_ranura(p: &Jugador, a: &Arma) -> bool {
    p.lleva.armas.get(a.id).is_none()
}
