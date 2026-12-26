//! Explosivos y armas de proyectil (`server/room/explosives.js`): los lanzables, el cohete y el Javelin, lo que vuela, lo
//! que estalla y lo que queda ardiendo. Los que se colocan están en `colocados.rs`.

use crate::botin::PESADAS;
use crate::combate::{Atacante, Dano};
use crate::contenedores::CajaCaida;
use crate::jugador::{Jugador, Punto};
use crate::plano::Puerta;
use crate::practica::{RESERVA_DE_PRACTICA, RESERVA_PROPIA_DE_PRACTICA};
use crate::resurgimiento::cuantizar;
use crate::sala::{Sala, TICK_DT};
use crate::vehiculos::rayo_a_vehiculo;
use cocora_map::espacial::Forma;
use cocora_math::js;
use cocora_rules::arma::{explosivo, Arma, Explosivo};
use cocora_rules::balistica::velocidad_parabola;
use cocora_rules::colocados::factor_claymore;
use cocora_rules::datos::{
    blast_env_config as entorno, javelin_launch, ARMAS, ARMING_M, EXPLOSIVE_GRAVITY,
    MIRAS_RECOGIBLES, RANURAS_ARMAS, VARIANTES, VUELO_COHETES,
};
use cocora_rules::granada::{
    config as granada, mecha_tras_cocinar, paso_granada, se_cocina, Granada,
};
use cocora_rules::rayos::{hay_vision, raycast_voxels, V3};
use cocora_rules::revivir::cuerpo_xz;
use cocora_rules::vuelo::{paso_vuelo, CuerpoVuelo, PerfilCohete};
use cocora_sim::config_datos::player_state;
use cocora_sim::mapa::MapaFisico;
use serde_json::json;

/// `THROWABLE_WEAPON_ID`
pub const LANZABLE: &str = "throwable";
/// `PRACTICE_THROWABLE`: el que queda en la mano.
const LANZABLE_DE_PRACTICA: &str = "v2:granada-fragmentacion";

/// A qué distancia (m) del punto fijado acepta un dron el Javelin, y `JAVELIN_DRONE_MULT`.
const JAVELIN_DRONE_REACH_M: f64 = 14.0;
const JAVELIN_DRONE_MULT: f64 = 3.0;
/// A qué distancia (m) del punto fijado acepta un vehículo.
const JAVELIN_VEHICLE_REACH_M: f64 = 8.0;

/// `THROWABLE_TYPES`
pub fn lanzables() -> &'static [&'static str] {
    let fila = VARIANTES.iter().find(|(k, _)| *k == LANZABLE);
    fila.expect("sin lanzables").1
}

impl Jugador {
    /// `givePracticeArsenal(p)`: todas las armas, miras y explosivos a la vez.
    pub(crate) fn dar_arsenal(&mut self) {
        let l = &mut self.lleva;
        l.full_arsenal = true;
        for a in ARMAS.iter().filter(|a| a.id != "fists" && a.id != LANZABLE) {
            let Some(r) = l.armas.get_mut(a.id) else {
                continue;
            };
            r.unlocked = true;
            r.mag = a.mag_size;
            if a.own_reserve {
                r.reserve = RESERVA_PROPIA_DE_PRACTICA;
            }
        }
        l.reserve_ammo = RESERVA_DE_PRACTICA;
        l.medkits = js::max(l.medkits, 5.0);
        l.bandages = js::max(l.bandages, 5.0);
        self.accesorios = MIRAS_RECOGIBLES.to_vec();
        self.accesorios.push("suppressor");
        for &t in lanzables() {
            if t != LANZABLE_DE_PRACTICA {
                self.dar_lanzables(t);
            }
        }
        self.dar_lanzables(LANZABLE_DE_PRACTICA);
    }

    /// `givePracticeThrowables(p, type)`
    fn dar_lanzables(&mut self, tipo: &'static str) {
        let Some(cfg) = explosivo(tipo) else {
            return;
        };
        self.lleva
            .throwables
            .poner(tipo, cfg.max_carry.unwrap_or(0.0));
        if let Some(r) = self.lleva.armas.get_mut(LANZABLE) {
            r.unlocked = true;
        }
        self.lleva.weapon_skins.poner(LANZABLE, tipo);
    }
}

/// `OWNER_GRACE_MS`: un cohete no choca con quien lo dispara al salir.
const OWNER_GRACE_MS: f64 = 250.0;
const MAX_PROJECTILE_LIFE_MS: f64 = 20_000.0;

/// Un explosivo que se quedó puesto (`placed`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Puesto {
    /// Claymore: cuándo queda armada, y el largo y la pendiente de su sensor.
    Mina {
        armada: f64,
        largo: f64,
        pendiente: f64,
    },
    /// C4 pegado; `orphanAt`: desde cuándo está muerto su dueño.
    Carga { huerfana: Option<f64> },
}

/// `guideStage`
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Etapa {
    /// `eject`: recién lanzado, sin motor.
    Sale,
    /// `climb`
    Sube,
    /// `dive`
    Pica,
}

/// El guiado del Javelin.
#[derive(Clone, Debug)]
struct Guia {
    etapa: Etapa,
    /// `tx`, `ty`, `tz`
    blanco: V3,
    /// `lockId`
    sigue: Option<String>,
    /// `startX`, `startZ`
    salio_de: [f64; 2],
    /// `apexY`
    cumbre: f64,
}

/// Un explosivo suelto (una entrada de `room.projectiles`).
#[derive(Clone, Debug)]
pub struct Proyectil {
    pub tipo: &'static str,
    pub cfg: &'static Explosivo,
    pub dueno: String,
    pub pos: V3,
    pub vel: V3,
    pub gravedad: f64,
    pub(crate) nacio: f64,
    /// `fuseAt`
    pub estalla: f64,
    /// `resting`
    pub quieto: bool,
    /// `simAcc`
    resto: f64,
    /// `flightT`
    vuela: f64,
    /// `motor` y la dirección de salida (`dx`, `dy`, `dz`).
    motor: Option<(PerfilCohete, V3)>,
    guia: Option<Guia>,
    /// `armM` y `armX`…: metros desde la salida hasta que se arma la espoleta.
    seguro: Option<(f64, V3)>,
    /// `sticky`: un C4 en vuelo.
    pub pegajoso: bool,
    pub puesto: Option<Puesto>,
    /// `botDetonateAt`: a qué hora detona un bot su carga.
    pub detona_bot: Option<f64>,
    /// `nx`, `ny`, `nz`
    pub normal: V3,
    pub yaw: f64,
    /// El vehículo en el que va pegada una carga.
    pub sobre: Option<SobreVehiculo>,
    /// `throughBounds`: lo soltó un Halcón y cruza el techo y las paredes invisibles de los escenarios.
    de_dron: bool,
}

/// A qué vehículo está pegada una carga (`vehicleId`), y dónde y hacia dónde en sus ejes (`lx`…, `lnx`…).
#[derive(Clone, Debug)]
pub struct SobreVehiculo {
    pub id: String,
    pub en: V3,
    pub normal: V3,
}

impl Proyectil {
    /// `fuzeArmed(pr)`
    fn armado(&self) -> bool {
        self.seguro.is_none_or(|(m, [x, y, z])| {
            js::hypot(&[self.pos[0] - x, self.pos[1] - y, self.pos[2] - z]) >= m
        })
    }
}

/// Humo o fuego en el suelo (`areaEffects`).
#[derive(Clone, Debug)]
pub struct Area {
    pub id: f64,
    pub tipo: &'static str,
    pub pos: V3,
    pub radio: f64,
    pub hasta: f64,
    dueno: Option<String>,
    dps: f64,
}

/// El blanco del Javelin (`sanitizeLockTarget`).
#[derive(Clone, Debug)]
pub struct Blanco {
    pub en: V3,
    pub sigue: Option<String>,
}

/// Lo que arde de un jugador (`burningUntil` y vecinos).
#[derive(Clone, Debug, Default)]
pub struct Fuego {
    pub hasta: f64,
    /// `fireDamageAccum`
    pub acumulado: f64,
    /// `burnNotifiedAt`
    avisado: f64,
    /// `inFireAt`
    dentro: Option<f64>,
    /// `burnOwner`
    de: Option<String>,
}

/// `distanceToDoor(door, x, y, z)`: a la hoja, no a su centro.
fn distancia_a_puerta(d: &Puerta, [x, y, z]: V3) -> f64 {
    let medio = o(d.width, 1.6) / 2.0;
    let (largo, cruza) = if d.axis == "z" {
        (x - d.x, z - d.z)
    } else {
        (z - d.z, x - d.x)
    };
    let da = js::max(0.0, js::abs(largo) - medio);
    let dy = js::max(js::max(0.0, d.y - y), y - (d.y + o(d.height, 2.3)));
    js::hypot(&[da, cruza, dy])
}

/// `x || y` con números.
fn o(x: f64, y: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        y
    } else {
        x
    }
}

fn resta(a: V3, b: V3) -> V3 {
    std::array::from_fn(|e| a[e] - b[e])
}

impl Jugador {
    /// `selectNextThrowable(p)`: al siguiente tipo que quede; sin ninguno, guarda la ranura.
    pub(crate) fn siguiente_lanzable(&mut self) {
        let l = &mut self.lleva;
        let queda = |t: &&&'static str| l.throwables.get(t).unwrap_or(0.0) > 0.0;
        if let Some(&t) = lanzables().iter().find(queda) {
            l.weapon_skins.poner(LANZABLE, t);
            return;
        }
        if let Some(r) = l.armas.get_mut(LANZABLE) {
            r.unlocked = false;
        }
        if l.equipped == LANZABLE {
            // [...FIREARM_SLOTS, ...HEAVY_WEAPON_IDS].reverse()
            debug_assert!(RANURAS_ARMAS.ends_with(&[PESADAS[3], LANZABLE]));
            let mut todas = RANURAS_ARMAS.iter().rev().filter(|w| **w != LANZABLE);
            l.equipped = todas.find(|w| l.armas.tiene(w)).unwrap_or(&"fists");
        }
    }
}

impl Sala {
    /// `resetExplosives()`
    pub(crate) fn sin_explosivos(&mut self) {
        self.balas = crate::balas::balas_nuevas(); // ninguna en el aire de la partida anterior
        self.proyectiles.clear();
        self.areas.clear();
        self.filos.clear();
        self.empujados.clear();
        self.siguiente_proyectil = 1;
        self.siguiente_area = 1.0;
        self.antes_del_sensor = None;
    }

    pub(crate) fn piso_bajo(&mut self, x: f64, y: f64, z: f64) -> f64 {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        mapa.piso_bajo(x, y, z)
    }

    /// `hasLineOfSight(this.map, a, b, tolerance)`
    pub(crate) fn se_ven(&self, a: V3, b: V3, tolerancia: f64) -> bool {
        let campo = self.campo.as_ref().expect("sin mapa");
        let rayos = campo.vista();
        hay_vision(&rayos, a, b, tolerancia)
    }

    /// `spawnProjectile(type, owner, x, y, z, vx, vy, vz, now, gravity)`; sin `gravedad`, la de los lanzables.
    pub(crate) fn crear_proyectil(
        &mut self,
        tipo: &'static str,
        dueno: usize,
        pos: V3,
        vel: V3,
        gravedad: Option<f64>,
    ) -> u64 {
        let id = self.siguiente_proyectil;
        self.siguiente_proyectil += 1;
        let cfg = explosivo(tipo).expect("un explosivo de EXPLOSIVES");
        let mecha = cfg.fuse_ms.filter(|&m| m != 0.0);
        let pr = Proyectil {
            tipo,
            cfg,
            dueno: self.jugadores[dueno].id.clone(),
            pos,
            vel,
            gravedad: gravedad.unwrap_or(EXPLOSIVE_GRAVITY),
            nacio: self.ahora,
            estalla: mecha.map_or(f64::INFINITY, |m| self.ahora + m),
            quieto: false,
            resto: 0.0,
            vuela: 0.0,
            motor: None,
            guia: None,
            seguro: None,
            pegajoso: false,
            puesto: None,
            detona_bot: None,
            sobre: None,
            de_dron: false,
            normal: [0.0, 1.0, 0.0],
            yaw: 0.0,
        };
        self.proyectiles.insert(id, pr);
        id
    }

    /// `throwExplosive(p, origin, dir, now, target, cookMs)`: ¿lo lanzó? Con `blanco` (los bots), el tiro parabólico
    /// que cae ahí.
    pub(crate) fn lanzar_explosivo(
        &mut self,
        i: usize,
        de: V3,
        dir: V3,
        blanco: Option<V3>,
        cocina: f64,
    ) -> bool {
        let l = &self.jugadores[i].lleva;
        let Some(tipo) = l.weapon_skins.get(LANZABLE) else {
            return false;
        };
        let quedan = l.throwables.get(tipo).unwrap_or(0.0);
        let Some(cfg) = explosivo(tipo).filter(|_| quedan > 0.0) else {
            return false;
        };
        // La Claymore se planta delante; en el aire o nadando no se puede
        if cfg.place == Some("claymore") {
            let c = &self.jugadores[i].cuerpo;
            let hacia = blanco.map_or(dir, |[x, _, z]| [x - c.x, 0.0, z - c.z]);
            let plantada = self.plantar_claymore(i, hacia, tipo);
            if plantada {
                self.jugadores[i].lleva.throwables.poner(tipo, quedan - 1.0);
                self.tras_lanzar(i, tipo, cfg, true);
            }
            return plantada;
        }
        self.jugadores[i].lleva.throwables.poner(tipo, quedan - 1.0);
        let rapidez = cfg.throw_speed.unwrap_or(0.0);
        let v = match blanco {
            Some(en) => {
                let v = velocidad_parabola(de, en, 32.0, EXPLOSIVE_GRAVITY);
                let va = js::hypot(&v);
                if va > rapidez * 1.25 {
                    let k = (rapidez * 1.25) / va;
                    v.map(|e| e * k)
                } else {
                    v
                }
            }
            None => {
                // Un poco de elevación sobre la mira: el arco natural de un lanzamiento
                let largo = o(js::hypot(&[dir[0], dir[1] + 0.16, dir[2]]), 1.0);
                [
                    (dir[0] / largo) * rapidez,
                    ((dir[1] + 0.16) / largo) * rapidez,
                    (dir[2] / largo) * rapidez,
                ]
            }
        };
        let c = &self.jugadores[i].cuerpo;
        let vel = [v[0] + o(c.vx, 0.0) * 0.5, v[1], v[2] + o(c.vz, 0.0) * 0.5];
        if cfg.place == Some("c4") {
            let pegado = self.poner_o_lanzar_carga(i, de, dir, tipo, vel, blanco.is_none());
            self.tras_lanzar(i, tipo, cfg, pegado);
            return true;
        }
        let sale = [
            de[0] + dir[0] * 0.45,
            de[1] + dir[1] * 0.45 - 0.1,
            de[2] + dir[2] * 0.45,
        ];
        let id = self.crear_proyectil(tipo, i, sale, vel, None);
        if se_cocina(cfg) {
            let mecha = mecha_tras_cocinar(cfg.fuse_ms.unwrap_or(0.0), cocina);
            self.proyectiles[&id].estalla = self.ahora + mecha;
            if mecha <= 0.0 {
                self.detonar(id); // cocinada de más: explota en la mano
            }
        }
        self.tras_lanzar(i, tipo, cfg, false);
        true
    }

    /// `afterThrowableUsed(p, type, cfg)` y el aviso `PLAYER_THREW`.
    fn tras_lanzar(&mut self, i: usize, tipo: &'static str, cfg: &Explosivo, puesto: bool) {
        if self.no_gasta(i) {
            let lleno = cfg.max_carry.unwrap_or(0.0);
            self.jugadores[i].lleva.throwables.poner(tipo, lleno);
        }
        let p = &self.jugadores[i];
        let id = p.id.clone();
        let acabo = p.lleva.throwables.get(tipo).unwrap_or(0.0) <= 0.0;
        // El C4 con cargas puestas se queda: el detonador va en su lugar
        if acabo && !(cfg.remote && self.cargas_de(&id, tipo) > 0) {
            self.jugadores[i].siguiente_lanzable();
        }
        let datos = json!({ "playerId": id, "type": tipo, "placed": puesto });
        self.emitir("player_threw", datos);
    }

    /// `handleSelectThrowable(socketId, type)`
    pub(crate) fn elegir_lanzable(&mut self, id: &str, tipo: &str) {
        let Some(&tipo) = lanzables().iter().find(|t| **t == tipo) else {
            return;
        };
        let detonador = explosivo(tipo).is_some_and(|e| e.remote) && self.cargas_de(id, tipo) > 0;
        let Some(p) = self.jugadores.get_mut(id).filter(|p| p.vivo) else {
            return;
        };
        if detonador || p.lleva.throwables.get(tipo).unwrap_or(0.0) > 0.0 {
            p.lleva.weapon_skins.poner(LANZABLE, tipo);
        }
    }

    /// `sanitizeLockTarget(room, shooter, payload, wSpec)`: el blanco fijado del Javelin, si se ve y está a su alcance.
    pub(crate) fn blanco_fijado(
        &self,
        i: usize,
        w: &Arma,
        en: V3,
        sigue: Option<&str>,
    ) -> Option<Blanco> {
        let p = &self.jugadores[i];
        let c = &p.cuerpo;
        let ojos = [c.x, c.y + p.ojos(), c.z];
        let d = resta(en, ojos);
        let lejos = js::hypot(&d);
        if lejos < w.min_range.unwrap_or(0.0) * 0.8 || lejos > w.range * 1.05 {
            return None;
        }
        // El punto fijado suele estar sobre una superficie: se mira hasta medio metro antes
        let hasta = js::max(0.0, lejos - 0.6) / lejos;
        let cerca = std::array::from_fn(|e| ojos[e] + d[e] * hasta);
        if !self.se_ven(ojos, cerca, 0.05) {
            return None;
        }
        let fijado = sigue.and_then(|id| self.jugadores.get(id)).filter(|t| {
            let lejos = js::hypot(&[t.cuerpo.x - en[0], t.cuerpo.z - en[2]]);
            t.vivo && t.id != p.id && lejos < 6.0
        });
        let fijado = fijado.map(|t| t.id.clone());
        // También un vehículo, si no señaló a una persona
        let vehiculo = { sigue.filter(|id| !self.jugadores.contains_key(*id)) }
            .filter(|id| c.vehicle_id.as_deref() != Some(*id))
            .and_then(|id| self.vehiculos.get_key_value(id))
            .filter(|(_, v)| {
                let c = &v.cuerpo;
                v.sirve() && js::hypot(&resta([c.x, c.y, c.z], en)) < JAVELIN_VEHICLE_REACH_M
            });
        let fijado = fijado.or(vehiculo.map(|(id, _)| id.clone()));
        // Un dron en el aire, que no sea suyo
        let dron = sigue.and_then(|id| self.drones.get(id)).filter(|d| {
            d.dueno != p.id && js::hypot(&resta(d.vuelo.pos, en)) < JAVELIN_DRONE_REACH_M
        });
        Some(Blanco {
            en,
            sigue: fijado.or(dron.map(|d| d.id.clone())),
        })
    }

    /// `launchHeavyProjectile(p, origin, dir, wSpec, now, target)`: el cohete del RPG-7 o el misil del Javelin.
    pub(crate) fn lanzar_pesado(
        &mut self,
        i: usize,
        de: V3,
        dir: V3,
        w: &Arma,
        blanco: Option<Blanco>,
    ) {
        let Some((tipo, cfg)) = w.projectile.and_then(|t| Some((t, explosivo(t)?))) else {
            return;
        };
        let sale: V3 = std::array::from_fn(|e| de[e] + dir[e] * 0.9);
        let seguro = ARMING_M.iter().find(|(t, _)| *t == tipo);
        let seguro = seguro.map(|&(_, m)| (m, sale));
        if !cfg.guided {
            // Cohete: sale con la carga de lanzamiento y a unos metros enciende el motor
            let motor = VUELO_COHETES.iter().find(|(t, _)| *t == tipo);
            let s = motor.map_or(o(cfg.speed.unwrap_or(0.0), 50.0), |(_, m)| m.eject_speed);
            let id = self.crear_proyectil(tipo, i, sale, dir.map(|v| v * s), cfg.gravity);
            let pr = &mut self.proyectiles[&id];
            pr.motor = motor.map(|&(_, m)| (m, dir));
            pr.seguro = seguro;
            return;
        }
        let Some(Blanco { en, sigue }) = blanco else {
            return; // una persona siempre lo fija y un bot siempre dice a dónde
        };
        // Sale despacio por delante del tubo, algo hacia arriba, y cae sin motor hasta que enciende el de vuelo
        let h = o(js::hypot(&[dir[0], dir[2]]), 1.0);
        let sube = js::asin(js::max(-1.0, js::min(1.0, dir[1]))) + javelin_launch::EJECT_PITCH;
        let ch = js::cos(sube) * javelin_launch::EJECT_SPEED;
        let vel = [
            (dir[0] / h) * ch,
            js::sin(sube) * javelin_launch::EJECT_SPEED,
            (dir[2] / h) * ch,
        ];
        let g = Some(javelin_launch::EJECT_GRAVITY);
        let id = self.crear_proyectil(tipo, i, sale, vel, g);
        let lejos = js::hypot(&[en[0] - sale[0], en[2] - sale[2]]);
        let pr = &mut self.proyectiles[&id];
        pr.guia = Some(Guia {
            etapa: Etapa::Sale,
            blanco: en,
            sigue,
            salio_de: [sale[0], sale[2]],
            // Sobre el más alto de los dos, menos en tiros cortos
            cumbre: js::max(sale[1], en[1])
                + js::min(o(cfg.apex_height.unwrap_or(0.0), 40.0), 10.0 + lejos * 0.45),
        });
        pr.seguro = seguro;
    }

    /// `handleDroneFire`: lo que lanza el Halcón sale ya guiado hacia el punto del láser o tras lo fijado.
    pub(crate) fn lanzar_desde_dron(
        &mut self,
        tipo: &'static str,
        dueno: usize,
        de: V3,
        vel: V3,
        blanco: Blanco,
    ) {
        let id = self.crear_proyectil(tipo, dueno, de, vel, Some(0.0));
        let pr = &mut self.proyectiles[&id];
        pr.de_dron = true;
        pr.guia = Some(Guia {
            etapa: Etapa::Pica,
            blanco: blanco.en,
            sigue: blanco.sigue,
            salio_de: [de[0], de[2]],
            cumbre: de[1],
        });
    }

    /// Un misil fijado a un dron estalla al alcanzarlo, con daño extra: ¿lo alcanzó?
    fn alcanzar_dron(&mut self, id: u64) -> bool {
        let pr = &self.proyectiles[&id];
        let fijado = pr.guia.as_ref().and_then(|g| g.sigue.as_ref());
        let Some(d) = fijado.and_then(|t| self.drones.get(t)) else {
            return false;
        };
        if js::hypot(&resta(d.vuelo.pos, pr.pos)) > d.tipo().radio() + 1.5 {
            return false;
        }
        if !pr.armado() {
            self.chocar(id);
            return true;
        }
        let (dron, pos) = (d.id.clone(), d.vuelo.pos);
        let (dano, dueno) = (
            o(pr.cfg.damage, 100.0) * JAVELIN_DRONE_MULT,
            pr.dueno.clone(),
        );
        self.danar_dron(&dron, dano, Some(&dueno));
        self.proyectiles[&id].pos = pos;
        self.detonar(id);
        true
    }

    /// `updateExplosives(dt, now)`
    pub(crate) fn avanzar_explosivos(&mut self) {
        let mut minas = false;
        let ids: Vec<u64> = self.proyectiles.keys().copied().collect();
        for id in ids {
            let Some(pr) = self.proyectiles.get(&id) else {
                continue; // ya detonó por otra explosión
            };
            if let Some(puesto) = pr.puesto {
                minas |= matches!(puesto, Puesto::Mina { .. });
                self.avanzar_colocado(id);
            } else if self.ahora - pr.nacio > MAX_PROJECTILE_LIFE_MS {
                self.proyectiles.shift_remove(&id);
            } else {
                if pr.guia.is_some() {
                    self.guiar(id);
                    if self.alcanzar_dron(id) {
                        continue;
                    }
                }
                let pr = &self.proyectiles[&id];
                if pr.pegajoso {
                    self.volar_carga(id, TICK_DT);
                } else if !pr.quieto {
                    self.volar(id);
                }
            }
            if self
                .proyectiles
                .get(&id)
                .is_some_and(|p| self.ahora >= p.estalla)
            {
                self.detonar(id);
            }
        }
        // El sensor de la Claymore barre el cuerpo desde la posición del tick anterior
        if minas {
            self.recordar_para_el_sensor();
        } else {
            self.antes_del_sensor = None;
        }
        self.avanzar_areas();
    }

    /// `steerGuided(pr, dt)`: sube a un punto alto a un tercio del camino y cae en picada sobre el blanco.
    fn guiar(&mut self, id: u64) {
        let pr = &mut self.proyectiles[&id];
        let Some(g) = &mut pr.guia else {
            return;
        };
        if g.etapa == Etapa::Sale {
            if pr.vuela < javelin_launch::EJECT_S - 1e-9 {
                return;
            }
            g.etapa = Etapa::Sube;
            pr.gravedad = 0.0;
        }
        let sigue = g.sigue.as_ref().and_then(|t| self.jugadores.get(t));
        if let Some(t) = sigue.filter(|t| t.vivo) {
            g.blanco = [t.cuerpo.x, t.cuerpo.y + 0.9, t.cuerpo.z];
        }
        let carro =
            { g.sigue.as_ref().filter(|_| sigue.is_none()) }.and_then(|t| self.vehiculos.get(t));
        if let Some(v) = carro.filter(|v| v.sirve()).map(|v| &v.cuerpo) {
            // En la picada, hacia donde va a estar
            let falta = if g.etapa == Etapa::Pica {
                let lejos = js::hypot(&resta([v.x, v.y, v.z], pr.pos));
                js::min(1.2, lejos / o(pr.cfg.speed.unwrap_or(0.0), 44.0))
            } else {
                0.0
            };
            g.blanco = [
                v.x + v.vx * falta,
                v.y + 1.2 + v.vy * falta,
                v.z + v.vz * falta,
            ];
        }
        if let Some(d) = g.sigue.as_ref().and_then(|t| self.drones.get(t)) {
            // A un dron, directo (sin la subida) y hacia donde va a estar
            g.etapa = Etapa::Pica;
            let (en, va) = (d.vuelo.pos, d.vuelo.vel);
            let falta = js::hypot(&resta(en, pr.pos)) / o(pr.cfg.speed.unwrap_or(0.0), 44.0);
            g.blanco = std::array::from_fn(|e| en[e] + va[e] * falta);
        }
        let [sx, sz] = g.salio_de;
        let [tx, ty, tz] = g.blanco;
        let [x, y, z] = pr.pos;
        let total = o(js::hypot(&[tx - sx, tz - sz]), 1.0);
        let lleva = js::hypot(&[x - sx, z - sz]);
        if g.etapa == Etapa::Sube && (y >= g.cumbre - 2.0 || lleva >= total * 0.45) {
            g.etapa = Etapa::Pica;
        }
        let sube = g.etapa == Etapa::Sube;
        let hacia = if sube {
            [
                sx + (tx - sx) * 0.35 - x,
                g.cumbre - y,
                sz + (tz - sz) * 0.35 - z,
            ]
        } else {
            [tx - x, ty - y, tz - z]
        };
        let al = o(js::hypot(&hacia), 1.0);
        let rapidez = o(js::hypot(&pr.vel), 1.0);
        let giro = js::min(1.0, (if sube { 2.2 } else { 4.5 }) * TICK_DT);
        let n: V3 = std::array::from_fn(|e| {
            let v = pr.vel[e] / rapidez;
            v + (hacia[e] / al - v) * giro
        });
        let nl = o(js::hypot(&n), 1.0);
        let crucero = o(pr.cfg.speed.unwrap_or(0.0), 44.0);
        let nueva = js::min(crucero, rapidez + crucero * 0.9 * TICK_DT);
        pr.vel = n.map(|v| v / nl * nueva);
    }

    /// `stepProjectile(pr, dt, now)`. Todo explosivo de impacto termina al chocar y los demás rebotan: el final de la
    /// función de JavaScript (minas y cargas que caen) no lo alcanza ningún tipo.
    fn volar(&mut self, id: u64) {
        let ahora = self.ahora;
        let campo = self.campo.as_mut().expect("sin mapa");
        let pr = &mut self.proyectiles[&id];
        if pr.cfg.bounce && !pr.cfg.impact {
            pr.resto += TICK_DT;
            let mut g = Granada {
                pos: pr.pos,
                vel: pr.vel,
                resting: pr.quieto,
                gravity: Some(pr.gravedad),
            };
            while pr.resto >= granada::STEP_DT && !g.resting {
                paso_granada(campo, &mut g);
                pr.resto -= granada::STEP_DT;
            }
            (pr.pos, pr.vel, pr.quieto) = (g.pos, g.vel, g.resting);
            if pr.pos[1] < -40.0 {
                self.proyectiles.shift_remove(&id);
            }
            return;
        }
        let mut vuelo = CuerpoVuelo {
            vel: pr.vel,
            gravity: pr.gravedad,
            motor: pr.motor.map(|(m, _)| m),
            flight_t: pr.vuela,
            dir: pr.motor.map_or([0.0; 3], |(_, d)| d),
        };
        let mueve = paso_vuelo(&mut vuelo, TICK_DT);
        (pr.vel, pr.vuela) = (vuelo.vel, vuelo.flight_t);
        let largo = js::hypot(&mueve);
        if largo < 1e-5 {
            return;
        }
        let (de, d) = (pr.pos, mueve.map(|v| v / largo));
        // El primer vehículo de la lista que toca, aunque haya otro más cerca. Recién lanzado, el de quien lo lanzó no cuenta
        let recien = ahora - pr.nacio < OWNER_GRACE_MS;
        let suyo = { self.jugadores.get(&pr.dueno).filter(|_| recien) }
            .and_then(|p| p.cuerpo.vehicle_id.as_ref());
        let ajenos = self.vehiculos.iter();
        let carro = { ajenos.filter(|(id, v)| v.sirve() && Some(*id) != suyo) }
            .find_map(|(_, v)| rayo_a_vehiculo(v.tipo, &v.cuerpo.pose(), de, d, largo));
        if let Some(g) = carro {
            pr.pos = std::array::from_fn(|e| g.punto[e] - d[e] * 0.05);
            self.chocar(id);
            return;
        }
        let le_da = self.jugadores.values().find_map(|t| {
            if !t.en_juego()
                || t.cuerpo.state == player_state::PLANE
                || (t.id == pr.dueno && recien)
                || t.protegido_en(&self.vehiculos, ahora)
            {
                return None;
            }
            t.donde_le_da(de, d, largo, None, 0.0)
        });
        if let Some(g) = le_da {
            pr.pos = std::array::from_fn(|e| de[e] + d[e] * g.dist);
            self.chocar(id);
            return;
        }
        let mut rayos = campo.vista();
        if pr.de_dron {
            rayos = rayos.sin_limites();
        }
        let choque = raycast_voxels(&rayos, de, d, largo);
        if choque.hit && choque.dist <= largo {
            pr.pos = std::array::from_fn(|e| choque.punto[e] - d[e] * 0.05);
            self.chocar(id);
            return;
        }
        // Sin construcciones en el camino: el terreno (o un piso) también detiene el proyectil
        let n: V3 = std::array::from_fn(|e| de[e] + mueve[e]);
        let piso = campo.mapa.piso_bajo(n[0], js::max(de[1], n[1]) + 0.3, n[2]);
        if n[1] > piso {
            pr.pos = n;
            if n[1] < -40.0 {
                self.proyectiles.shift_remove(&id);
            }
            return;
        }
        pr.pos = [n[0], piso + 0.02, n[2]];
        self.chocar(id);
    }

    /// `impactDetonate(pr, now)`: sin armarse la espoleta es un tiro fallido, un golpe seco.
    fn chocar(&mut self, id: u64) {
        let pr = &self.proyectiles[&id];
        if pr.armado() {
            self.detonar(id);
            return;
        }
        let [x, y, z] = pr.pos.map(|v| cuantizar(v, 2));
        let datos =
            json!({ "id": id, "type": pr.tipo, "kind": "dud", "x": x, "y": y, "z": z, "r": 0 });
        self.proyectiles.shift_remove(&id);
        self.emitir("explosion", datos);
    }

    /// `detonate(pr, now)`
    pub(crate) fn detonar(&mut self, id: u64) {
        let Some(pr) = self.proyectiles.shift_remove(&id) else {
            return;
        };
        let cfg = pr.cfg;
        let dueno = self.jugadores.get(&pr.dueno).map(Atacante::es);
        let [x, y, z] = pr.pos;
        let mina = matches!(pr.puesto, Some(Puesto::Mina { .. }));
        let mut datos = json!({
            "id": id,
            "type": pr.tipo,
            "kind": cfg.kind,
            "x": cuantizar(x, 2),
            "y": cuantizar(y, 2),
            "z": cuantizar(z, 2),
            "r": cfg.radius,
        });
        if mina {
            datos["yaw"] = json!(cuantizar(pr.yaw, 3));
        }
        self.emitir("explosion", datos);
        if matches!(pr.puesto, Some(Puesto::Carga { .. })) {
            self.tras_estallar_carga(&pr.dueno);
        }
        match cfg.kind {
            "frag" | "mine" => self.onda(pr.pos, cfg, dueno, mina.then_some(pr.yaw)),
            "stun" => self.aturdir(pr.pos, cfg),
            "smoke" => self.dejar_area("smoke", pr.pos, cfg, None),
            "fire" => {
                let piso = self.piso_bajo(x, y + 0.3, z);
                let cerca = piso.is_finite() && piso <= y + 0.3 && piso > y - 6.0;
                self.dejar_area("fire", [x, if cerca { piso } else { y }, z], cfg, dueno);
            }
            _ => {}
        }
    }

    /// `applyBlast(x, y, z, cfg, owner, now, yaw)`: `yaw`, el de la Claymore (el daño va hacia delante).
    pub(crate) fn onda(
        &mut self,
        en: V3,
        cfg: &Explosivo,
        dueno: Option<Atacante>,
        yaw: Option<f64>,
    ) {
        let [x, y, z] = en;
        let r = cfg.radius;
        let centro = [x, y + 0.35, z];
        // `fall`: cuánto queda del daño a `d` metros
        let cae = |dx: f64, dz: f64, d: f64| match yaw {
            None => 1.0 - 0.8 * (d / r),
            Some(yaw) => factor_claymore(cfg, yaw, dx, dz, d),
        };
        for i in 0..self.jugadores.len() {
            let t = &self.jugadores[i];
            if !t.en_juego() || t.cuerpo.state == player_state::PLANE {
                continue;
            }
            // Dentro de la cabina, la onda se la lleva el vehículo
            if self.va_protegido(t) {
                continue;
            }
            let [px, pz] = cuerpo_xz([t.cuerpo.x, t.cuerpo.z], t.acercado);
            let pecho = [px, t.cuerpo.y + 1.0, pz];
            let d = js::hypot(&resta(pecho, centro));
            if d > r {
                continue;
            }
            let k = cae(pecho[0] - x, pecho[2] - z, d);
            if k <= 0.0 || !self.se_ven(centro, pecho, 0.15) {
                continue;
            }
            let golpe = Dano {
                atacante: dueno.as_ref().filter(|a| a.id != t.id).cloned(),
                punto: Some(Punto::en(pecho)),
                desde: Some(Punto::en(centro)),
                ..Dano::de("explosion")
            };
            self.danar(i, js::max(1.0, js::round(cfg.damage * k)), golpe);
        }
        let quien = dueno.as_ref().map(|d| d.id.as_str());
        self.onda_en_vehiculos(en, cfg, quien, cae);
        self.oir_ruido([x, z], dueno.as_ref(), 2.0);
        for i in 0..self.fauna.len() {
            let a = &self.fauna[i];
            let [ax, ay, az] = a.punto();
            let d = js::hypot(&[ax - x, ay + 0.6 - centro[1], az - z]);
            if !a.vivo || d > r {
                continue;
            }
            let k = cae(ax - x, az - z, d);
            if k > 0.0 {
                let id = self.fauna.get_index(i).expect("fauna").0.clone();
                let dano = js::max(1.0, js::round(cfg.damage * k));
                self.danar_animal(&id, dano, dueno.as_ref(), [ax, ay + 0.6, az]);
            }
        }
        let mut caido = self.onda_en_puertas(en, cfg);
        // La Claymore, de metralla dirigida, les hace mucho menos a las estructuras
        let radio = if yaw.is_none() { r } else { r * 0.4 };
        caido.extend(self.onda_en_casas(en, radio, cfg.damage));
        self.onda_en_estructuras(en, radio, cfg.damage);
        self.onda_en_arboles(en, radio, cfg.damage);
        caido.extend(self.onda_en_puentes(en, radio, cfg.damage));
        caido.extend(self.onda_en_contenedores(en, radio, cfg.damage, dueno.as_ref()));
        self.onda_en_drones(en, cfg, dueno.as_ref().map(|d| d.id.as_str()), yaw);
        // Reacción en cadena: otros explosivos dentro del radio detonan también
        for otro in self.proyectiles.values_mut() {
            if js::hypot(&resta(otro.pos, en)) <= r * 0.6 {
                otro.estalla = js::min(otro.estalla, self.ahora + 120.0);
            }
        }
        if !caido.is_empty() {
            self.soltar_sin_apoyo(&caido);
        }
    }

    /// Las puertas y los vidrios que tumba una onda: la caja de cada uno.
    fn onda_en_puertas(&mut self, en: V3, cfg: &Explosivo) -> Vec<CajaCaida> {
        let [x, y, z] = en;
        let mut caido = Vec::new();
        let alcance = cfg.radius * entorno::DOOR_RADIUS_MULT;
        for i in 0..self.puertas.len() {
            let puerta = &self.plano.puertas[i];
            if self.puertas[i].destruida {
                continue;
            }
            let (d, col) = (distancia_a_puerta(puerta, en), puerta.collider);
            if d > alcance {
                continue;
            }
            let golpe = cfg.damage * entorno::DOOR_DAMAGE_MULT * (1.0 - 0.5 * (d / alcance));
            self.danar_puerta(i, js::round(golpe));
            if self.puertas[i].destruida {
                caido.extend(self.caja(col));
            }
        }
        for i in 0..self.vidrios_rotos.len() {
            let v = &self.plano.vidrios[i];
            let lejos = js::hypot(&[v.x - x, v.y + v.height * 0.5 - y, v.z - z]);
            let col = v.collider;
            if !self.vidrios_rotos[i] && lejos <= cfg.radius * 1.3 {
                self.estallar_vidrio(i);
                caido.extend(self.caja(col));
            }
        }
        caido
    }

    /// Los límites de un colisionador del mapa, si es una caja.
    pub(crate) fn caja(&self, col: usize) -> Option<CajaCaida> {
        let colisiones = self.campo.as_ref().expect("sin mapa").mapa.colisionadores();
        match colisiones.colisionador(col).forma {
            Forma::Caja {
                min_x,
                max_x,
                min_y,
                max_y,
                min_z,
                max_z,
            } => Some([min_x, min_y, min_z, max_x, max_y, max_z]),
            Forma::Cilindro { .. } => None,
        }
    }

    /// `applyStun(x, y, z, cfg, now)`. `stunnedUntil` solo lo miran los bots; a una persona le llega el aviso.
    fn aturdir(&mut self, [x, y, z]: V3, cfg: &Explosivo) {
        let centro = [x, y + 0.35, z];
        for i in 0..self.jugadores.len() {
            let t = &self.jugadores[i];
            if !t.en_juego() || t.cuerpo.state == player_state::PLANE {
                continue;
            }
            let ojos = [t.cuerpo.x, t.cuerpo.y + 1.6, t.cuerpo.z];
            let d = js::hypot(&resta(ojos, centro));
            if d > cfg.radius || !self.se_ven(centro, ojos, 0.15) {
                continue;
            }
            let ms = js::round(cfg.stun_ms.unwrap_or(0.0) * (1.0 - 0.5 * (d / cfg.radius)));
            let id = t.id.clone();
            self.jugadores[i].aturdido_hasta = self.ahora + ms;
            self.emitir_a(&id, "stunned", json!({ "ms": ms }));
        }
    }

    /// `addAreaEffect(kind, x, y, z, r, durationMs, now, owner, dps)`
    fn dejar_area(
        &mut self,
        tipo: &'static str,
        pos: V3,
        cfg: &Explosivo,
        dueno: Option<Atacante>,
    ) {
        let dura = cfg.duration_ms.unwrap_or(0.0);
        let a = Area {
            id: self.siguiente_area,
            tipo,
            pos,
            radio: cfg.radius,
            hasta: self.ahora + dura,
            dueno: dueno.map(|d| d.id),
            dps: cfg.dps.unwrap_or(0.0),
        };
        self.siguiente_area += 1.0;
        let [x, y, z] = pos.map(|v| cuantizar(v, 2));
        let datos = json!({
            "id": a.id, "kind": tipo, "x": x, "y": y, "z": z, "r": a.radio, "durationMs": dura,
        });
        self.areas.push(a);
        self.emitir("area_effect", datos);
    }

    /// `updateAreaEffects(dt, now)`
    fn avanzar_areas(&mut self) {
        for k in (0..self.areas.len()).rev() {
            if self.ahora >= self.areas[k].hasta {
                self.areas.remove(k);
            } else if self.areas[k].tipo == "fire" {
                let a = self.areas[k].clone();
                self.arder(&a);
            }
        }
        // Quien salió del fuego sigue ardiendo un rato
        for i in 0..self.jugadores.len() {
            let t = &mut self.jugadores[i];
            if t.fuego.hasta == 0.0 || self.ahora >= t.fuego.hasta {
                continue;
            }
            let en_juego = t.en_juego();
            if en_juego && t.fuego.dentro == Some(self.ahora) {
                continue; // ya quemó este tick dentro del área
            }
            if !en_juego || t.cuerpo.is_swimming {
                t.fuego.hasta = 0.0; // el agua lo apaga
                continue;
            }
            let de = t.fuego.de.clone();
            self.quemar(i, entorno::BURN_DPS * TICK_DT, de.as_deref(), false);
        }
    }

    /// Un tick de fuego en el suelo: quien está dentro y la madera de las puertas.
    fn arder(&mut self, a: &Area) {
        let [x, y, z] = a.pos;
        for i in 0..self.jugadores.len() {
            let t = &mut self.jugadores[i];
            let c = &t.cuerpo;
            if !t.en_juego() || !t.en_tierra() {
                continue;
            }
            let lejos = js::hypot(&[c.x - x, c.z - z]) > a.radio;
            if lejos || c.y < y - 1.2 || c.y > y + 2.2 {
                continue;
            }
            t.fuego.dentro = Some(self.ahora);
            t.fuego.de = a.dueno.clone();
            self.quemar(i, a.dps * TICK_DT, a.dueno.as_deref(), true);
        }
        for i in 0..self.puertas.len() {
            let puerta = &self.plano.puertas[i];
            let estado = &mut self.puertas[i];
            if estado.destruida || distancia_a_puerta(puerta, [x, y + 0.5, z]) > a.radio {
                continue;
            }
            estado.fuego += entorno::FIRE_DOOR_DPS * TICK_DT;
            if estado.fuego >= 10.0 {
                let n = js::floor(estado.fuego);
                estado.fuego -= n;
                self.danar_puerta(i, n);
            }
        }
    }

    /// `burnPlayer(t, amount, owner, now, refresh)`
    fn quemar(&mut self, i: usize, cuanto: f64, dueno: Option<&str>, renueva: bool) {
        let ahora = self.ahora;
        let t = &mut self.jugadores[i];
        if renueva {
            let ardia = t.fuego.hasta > ahora;
            t.fuego.hasta = ahora + entorno::BURN_MS;
            // Al empezar a arder y luego como mucho cada segundo
            if !ardia || ahora - t.fuego.avisado > 1000.0 {
                t.fuego.avisado = ahora;
                let datos = json!({ "playerId": t.id, "ms": entorno::BURN_MS + 300.0 });
                self.emitir("player_burning", datos);
            }
        }
        let t = &mut self.jugadores[i];
        t.fuego.acumulado += cuanto;
        let n = js::floor(t.fuego.acumulado);
        if n >= 1.0 {
            t.fuego.acumulado -= n;
            let suyo = dueno == Some(t.id.as_str());
            let quien = dueno.filter(|_| !suyo).and_then(|d| self.jugadores.get(d));
            let golpe = Dano {
                atacante: quien.map(Atacante::es),
                ..Dano::de("fire")
            };
            self.danar(i, n, golpe);
        }
    }
}
