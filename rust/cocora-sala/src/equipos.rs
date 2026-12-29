//! Lo que comparten los modos por bandos (`server/room/teams.js`): la partida, el reparto, las bases, con qué empieza cada
//! quien y la clasificación. Las rondas del modo Equipos están en `rondas.rs`.

use crate::avion::Cabina;
use crate::bandera::Banderas;
use crate::botin::{es_accesorio, Contenido};
use crate::carrera::Carrera;
use crate::jugador::{Gesto, MUNICION_INICIAL};
use crate::resurgimiento::cuantizar;
use crate::rondas::Rondas;
use crate::sala::{Fase, Sala};
use crate::zombis::Zombis;
use cocora_map::escenarios::base::Salida;
use cocora_math::js;
use cocora_rules::arma::arma;
use cocora_rules::datos::ARMAS;
use cocora_rules::equipos::{limpiar_config_equipos, repartir_equipos, Bando, ConfigEquipos};
use cocora_rules::grupos::{Inventario, Mapa};
use cocora_sim::colision::nadando_en;
use cocora_sim::config_datos::{move_mode, player_state, swim_config};
use cocora_sim::mapa::MapaFisico;
use indexmap::IndexMap;
use serde_json::{json, Value};

/// `TEAM_IDS`
pub const BANDOS: [Bando; 2] = [Bando::A, Bando::B];
/// `MAX_TEAM_BOTS` y `MAX_RESURGENCE_BOTS`
const MAX_BOTS_DE_EQUIPO: usize = 14;
/// `PRACTICE_OWN_RESERVE` topado a 6: la munición propia de cada arma con «Arsenal completo».
const RESERVA_PROPIA_ARSENAL: f64 = 6.0;

/// `teamMatch.kind`, con lo propio de cada modo.
#[derive(Clone, Debug)]
pub enum Tipo {
    Equipos(Rondas),
    Resurgimiento,
    Carrera(Carrera),
    Zombis(Box<Zombis>),
    Bandera(Banderas),
}

/// `teamMatch`. Lo de cada bando va por `Bando`.
#[derive(Clone, Debug)]
pub struct Partida {
    pub tipo: Tipo,
    pub config: ConfigEquipos,
    pub bases: [[f64; 2]; 2],
    /// `score`: las bajas del bando en Resurgimiento y las rondas que ha ganado en Equipos.
    pub puntos: [f64; 2],
    /// `deaths`: solo en Resurgimiento.
    pub muertes: [f64; 2],
    /// `roundEndsAt` (0: la ronda no tiene límite)
    pub acaba_en: f64,
    /// `respawnAt`: quién reaparece y cuándo.
    pub reaparecen: IndexMap<String, f64>,
    /// `deathCrates`
    pub cajas: Vec<String>,
    /// `ended`
    pub acabada: bool,
}

impl Partida {
    pub fn nueva(tipo: Tipo, config: ConfigEquipos, bases: [[f64; 2]; 2]) -> Partida {
        Partida {
            tipo,
            config,
            bases,
            puntos: [0.0; 2],
            muertes: [0.0; 2],
            acaba_en: 0.0,
            reaparecen: IndexMap::new(),
            cajas: Vec::new(),
            acabada: false,
        }
    }

    /// `round`: sin rondas siempre va en la 1.
    pub fn ronda(&self) -> f64 {
        match &self.tipo {
            Tipo::Equipos(r) => r.numero,
            Tipo::Resurgimiento | Tipo::Carrera(_) | Tipo::Zombis(_) | Tipo::Bandera(_) => 1.0,
        }
    }

    /// `roundState === FIGHTING`: en la pausa entre rondas nadie recibe daño.
    pub fn peleando(&self) -> bool {
        match &self.tipo {
            Tipo::Equipos(r) => r.pausa_hasta.is_none(),
            Tipo::Resurgimiento | Tipo::Carrera(_) | Tipo::Zombis(_) | Tipo::Bandera(_) => true,
        }
    }

    /// `bases.center`
    pub(crate) fn centro(&self) -> [f64; 2] {
        let [a, b] = self.bases;
        let medio = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
        self.rondas().map_or(medio, |r| r.centro)
    }

    pub(crate) fn bases_json(&self) -> Value {
        let base = |b: Bando| {
            let [x, z] = self.bases[b as usize];
            json!({ "x": cuantizar(x, 1), "z": cuantizar(z, 1) })
        };
        json!({ "A": base(Bando::A), "B": base(Bando::B) })
    }
}

/// `{ A: …, B: … }`
pub(crate) fn por_bando(v: [f64; 2]) -> Value {
    json!({ "A": v[0], "B": v[1] })
}

/// `TEAMS[t].label`
pub(crate) fn etiqueta(b: Bando) -> &'static str {
    match b {
        Bando::A => "Amarillo",
        Bando::B => "Azul",
    }
}

/// `isWeaponLoot(type)`
fn es_arma(tipo: &str) -> bool {
    arma(tipo).is_some() || tipo == "throwable" || tipo == "melee"
}

/// `teamSpawnSlots(base, enemyBase, count)`: filas de cuatro mirando a la otra base.
fn puestos_de_salida(base: [f64; 2], enemiga: [f64; 2], cuantos: usize) -> Vec<Salida> {
    const POR_FILA: usize = 4;
    let (dx, dz) = (enemiga[0] - base[0], enemiga[1] - base[1]);
    let largo = js::hypot(&[dx, dz]);
    let largo = if largo == 0.0 { 1.0 } else { largo };
    let (fx, fz) = (dx / largo, dz / largo);
    let yaw = js::atan2(fx, fz);
    (0..cuantos)
        .map(|i| {
            let fila = i / POR_FILA;
            let en_fila = POR_FILA.min(cuantos - fila * POR_FILA) as f64;
            let lado = (i % POR_FILA) as f64 - (en_fila - 1.0) / 2.0;
            let fila = fila as f64;
            Salida {
                x: base[0] - fz * lado * 2.4 - fx * fila * 2.6,
                z: base[1] + fx * lado * 2.4 - fz * fila * 2.6,
                yaw,
            }
        })
        .collect()
}

impl Sala {
    /// `setTeamConfig(raw)`
    pub(crate) fn configurar_equipos(&mut self, cruda: &Value) {
        if self.fase == Fase::Sala {
            self.config_equipos = limpiar_config_equipos(cruda, &self.config_equipos);
            self.avisar_sala();
        }
    }

    /// `setPlayerTeam(socketId, team)`
    pub(crate) fn elegir_bando(&mut self, id: &str, bando: Option<&str>) {
        if self.fase != Fase::Sala {
            return;
        }
        if let Some(p) = self.jugadores.get_mut(id).filter(|p| !p.es_bot) {
            p.bando_elegido = bando.and_then(Bando::desde);
            self.avisar_sala();
        }
    }

    /// `moveToTeam(byId, targetId, team)`
    pub(crate) fn mover_de_bando(&mut self, de: &str, a: &str, bando: Option<&str>) {
        if self.es_anfitrion(de) {
            self.elegir_bando(a, bando);
        }
    }

    /// `prepareTeamRoster(cfg)`: fuera los bots de la sala de espera y cada persona a su bando. Un bando sin nadie, o
    /// `fillBots`, pide bots.
    pub(crate) fn preparar_bandos(&mut self, config: &ConfigEquipos) {
        self.dejar_la_practica();
        self.elegir_nivel_bots(&json!(config.bot_difficulty));
        self.jugadores.retain(|_, p| !p.es_bot);
        for p in self.jugadores.values_mut() {
            p.mirando = false;
            p.bando = p.bando_elegido;
        }
        let mut cuantos = self.dar_bando_a_los_que_faltan();
        if config.fill_bots {
            for (cuantos, bando) in cuantos.iter_mut().zip(BANDOS) {
                while (*cuantos as f64) < config.team_size && self.sumar_bot(bando) {
                    *cuantos += 1;
                }
            }
        }
        for (cuantos, bando) in cuantos.into_iter().zip(BANDOS) {
            if cuantos == 0 {
                self.sumar_bot(bando);
            }
        }
    }

    /// `assignMissingTeams(players)`: cuántos quedan en cada bando.
    pub(crate) fn dar_bando_a_los_que_faltan(&mut self) -> [usize; 2] {
        let mut bandos: Vec<_> = self.jugadores.values().map(|p| p.bando).collect();
        let cuantos = repartir_equipos(&mut bandos);
        for (p, bando) in self.jugadores.values_mut().zip(bandos) {
            p.bando = bando;
        }
        cuantos
    }

    /// `addBot(t)` de `prepareTeamRoster`: `false` si ya no cabe otro.
    fn sumar_bot(&mut self, bando: Bando) -> bool {
        let Some(i) = self.crear_bot(MAX_BOTS_DE_EQUIPO) else {
            return false;
        };
        let p = &mut self.jugadores[i];
        p.bando = Some(bando);
        p.bot_de_equipo = true;
        true
    }

    /// `placeTeamsAtBases(bases)`: cada quien en su base. Devuelve sus puestos en la sala, en el orden en que se pusieron.
    pub(crate) fn poner_en_bases(&mut self) -> Vec<usize> {
        let bases = self.partida.as_ref().expect("sin partida").bases;
        let puestos = self.plano.puestos.clone();
        let mut puestos_en_orden = Vec::new();
        for (t, bando) in BANDOS.into_iter().enumerate() {
            let quienes: Vec<usize> = (0..self.jugadores.len())
                .filter(|&i| {
                    let p = &self.jugadores[i];
                    p.bando == Some(bando) && !p.se_fue
                })
                .collect();
            let sitios = match &puestos {
                Some(p) => p[t].clone(),
                None => puestos_de_salida(bases[t], bases[1 - t], quienes.len()),
            };
            for (i, quien) in quienes.into_iter().enumerate() {
                self.empezar_ronda(quien, sitios[i % sitios.len()]);
                puestos_en_orden.push(quien);
            }
        }
        puestos_en_orden
    }

    /// `resetForTeamRound(p, slot)`: de pie en `sitio`, con toda la vida y lo que da la configuración.
    pub(crate) fn empezar_ronda(&mut self, i: usize, sitio: Salida) {
        let partida = self.partida.as_ref().expect("sin partida");
        let (bases, primera, vida) = (
            partida.bases,
            partida.ronda() == 1.0,
            partida.config.start_hp,
        );
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let Salida { mut x, mut z, yaw } = sitio;
        let mut y = mapa.suelo(x, z, None);
        let p = &mut self.jugadores[i];
        let base = p.bando.map_or([x, z], |b| bases[b as usize]);
        for _ in 0..6 {
            if !nadando_en(mapa, x, y, z) {
                break;
            }
            x = (x + base[0]) / 2.0;
            z = (z + base[1]) / 2.0;
            y = mapa.suelo(x, z, None);
        }
        let c = &mut p.cuerpo;
        (c.x, c.y, c.z) = (x, y, z);
        (c.vx, c.vy, c.vz) = (0.0, 0.0, 0.0);
        (c.yaw, c.pitch) = (yaw, 0.0);
        c.state = player_state::GROUND;
        c.on_ground = true;
        c.move_mode = move_mode::IDLE;
        c.is_sliding = false;
        c.is_crouching = false;
        c.is_prone = false;
        c.is_vaulting = false;
        c.is_swimming = false;
        c.air_peak_y = y;
        p.cabina = Cabina::default();
        p.dejar_de_estar_abatido();
        p.reviviendo = None;
        p.acercado = [0.0; 2];
        p.vivo = true;
        p.mirando = false;
        p.hp = vida;
        p.hp_max = vida;
        p.puesto = 0.0;
        p.aliento = swim_config::MAX_BREATH;
        p.ahogo = 0.0;
        if p.cura_hasta > 0.0 {
            p.acabo_la_cura("cancel");
        }
        p.cura_hasta = 0.0;
        p.cura = None;
        p.recarga_hasta = 0.0;
        p.recarga_arma = None;
        p.recarga_tipo = None;
        p.recarga_tandas = None;
        p.gesto = Gesto::default();
        p.fuego.hasta = 0.0;
        p.fuego.acumulado = 0.0;
        p.pico_caida = y;
        p.alertado_por = None;
        p.alertado_hasta = 0.0;
        p.aturdido_hasta = 0.0;
        if let Some(ia) = &mut p.ia {
            ia.empezar_ronda();
        }
        p.pasos.callado = None;
        p.pasos.resincronia = 0.0;
        if primera {
            p.bajas = 0.0; // cuentan para toda la partida; quien reaparece recupera las suyas después
        }
        if let Some(skins) = &p.skins_elegidas {
            p.lleva.weapon_skins = skins.clone();
        }
        p.recuperar_el_filo();
        self.repartir_armas(i);
    }

    /// `applyTeamLoadout(p)`
    fn repartir_armas(&mut self, i: usize) {
        let partida = self.partida.as_ref();
        if partida.is_some_and(|p| matches!(p.tipo, Tipo::Carrera(_))) {
            self.dar_arma_del_nivel(i);
            return;
        }
        if self.en_zombis() {
            self.dar_equipo_de_zombis(i);
            return;
        }
        let modo = self.partida.as_ref().expect("sin partida").config.weapons;
        let p = &mut self.jugadores[i];
        p.blindaje = 0.0;
        p.accesorios.clear();
        p.bebidas.clear();
        p.efecto = None;
        let l = &mut p.lleva;
        l.armas = Inventario::default();
        l.throwables = Mapa::default();
        l.equipped = "fists";
        l.reserve_ammo = MUNICION_INICIAL;
        l.medkits = 0.0;
        l.bandages = 1.0;
        l.shield = 0.0;
        l.full_arsenal = false;
        if modo == "all" {
            p.dar_arsenal();
            let l = &mut p.lleva;
            l.reserve_ammo = 360.0;
            l.medkits = 2.0;
            l.bandages = 3.0;
            for a in ARMAS.iter().filter(|a| a.own_reserve) {
                if let Some(r) = l.armas.get_mut(a.id) {
                    r.reserve = RESERVA_PROPIA_ARSENAL;
                }
            }
            l.equipped = "assault_rifle";
        } else if let Some(a) = arma(modo).filter(|a| a.id != "fists") {
            let Some(r) = l.armas.get_mut(a.id) else {
                return;
            };
            r.unlocked = true;
            r.mag = a.mag_size;
            if a.own_reserve {
                r.reserve = js::max(4.0, a.mag_size * 4.0);
            }
            l.reserve_ammo = js::max(60.0, a.mag_size * 5.0);
            l.equipped = a.id;
            l.bandages = 2.0;
        }
    }

    /// `filterTeamLoot()`: con un arma fija, el botín no trae armas ni miras.
    pub(crate) fn filtrar_botin(&mut self) {
        let modo = self.partida.as_ref().expect("sin partida").config.weapons;
        if matches!(modo, "loot" | "all") {
            return;
        }
        self.botin.retain(|_, o| match &mut o.contenido {
            Contenido::Regalo(dentro) => {
                dentro.retain(|e| !es_arma(e.tipo) && !es_accesorio(e.tipo));
                !dentro.is_empty() || o.abierto
            }
            _ => !es_arma(o.tipo),
        });
    }

    /// `updateTeamMatch(dt, now)`
    pub(crate) fn avanzar_partida(&mut self) {
        match self.partida.as_ref().map(|p| &p.tipo) {
            Some(Tipo::Equipos(_)) => self.avanzar_rondas(),
            Some(Tipo::Resurgimiento) => self.avanzar_resurgimiento(),
            Some(Tipo::Carrera(_)) => self.avanzar_carrera(),
            Some(Tipo::Zombis(_)) => self.avanzar_zombis(),
            Some(Tipo::Bandera(_)) => self.avanzar_bandera(),
            None => {}
        }
    }

    /// `serializeTeamMatch()`: `null` sin partida.
    pub(crate) fn marcador(&self) -> Value {
        let Some(p) = &self.partida else {
            return Value::Null;
        };
        match &p.tipo {
            Tipo::Equipos(r) => self.marcador_de_rondas(p, r),
            Tipo::Resurgimiento => self.marcador_de_resurgimiento(p),
            Tipo::Carrera(c) => self.marcador_de_carrera(p, c),
            // Su estado va aparte, en `zombies` y en el aviso `zombie_state`
            Tipo::Zombis(_) => Value::Null,
            Tipo::Bandera(b) => self.marcador_de_bandera(p, b),
        }
    }

    /// `clearTeamMatch()`
    pub(crate) fn borrar_partida(&mut self) {
        let Some(mut partida) = self.partida.take() else {
            return;
        };
        if let Tipo::Zombis(z) = &mut partida.tipo {
            self.dejar_los_zombis(z);
        }
        self.jugadores.retain(|_, p| !p.bot_de_equipo);
        for p in self.jugadores.values_mut() {
            p.bando = None;
            p.reviviendo = None;
            p.dejar_de_estar_abatido();
        }
    }

    /// `teamRanking(winner)`
    pub(crate) fn clasificacion(&self, gana: Option<Bando>) -> Vec<Value> {
        let puesto = |b: Option<Bando>| match gana {
            Some(_) if b != gana => 2.0,
            _ => 1.0,
        };
        let mut filas: Vec<_> = self
            .jugadores
            .values()
            .filter(|p| p.bando.is_some())
            .collect();
        filas.sort_by(|a, b| {
            let orden = (puesto(a.bando), -a.bajas).partial_cmp(&(puesto(b.bando), -b.bajas));
            orden.expect("bajas NaN")
        });
        let fila = |p: &crate::jugador::Jugador| {
            json!({
                "id": p.id,
                "name": p.nombre,
                "isBot": p.es_bot,
                "kills": p.bajas,
                "team": p.bando.map(Bando::id),
                "placement": puesto(p.bando),
            })
        };
        filas.into_iter().map(fila).collect()
    }
}
