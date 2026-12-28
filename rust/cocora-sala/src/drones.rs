//! Los drones de Navidad (`server/room/drones.js`): los que guarda cada persona, los que están en el aire, cómo se manejan
//! y cómo caen.

use crate::balas::{v3_json, Sale};
use crate::combate::{o_uno, Atacante, Dano};
use crate::equipos::Tipo;
use crate::explosivos::Blanco;
use crate::jugador::{Jugador, Punto};
use crate::resurgimiento::cuantizar;
use crate::sala::{Sala, TICK_DT};
use crate::vehiculos::Vehiculo;
use cocora_math::js;
use cocora_rules::arma::{explosivo, Explosivo};
use cocora_rules::colocados::factor_claymore;
use cocora_rules::datos::{
    atlas, halcon, ARMAS_HALCON, BALAS_TORRETA, DRONE_KILL_BONUS_TEST, ESTALLIDO_ATLAS,
    TORRETA_HALCON,
};
use cocora_rules::dron::{choque_dron, orbita_halcon, paso_atlas, Mando, TipoDron, VueloDron};
use cocora_rules::equipos::son_aliados;
use cocora_rules::rayos::{raycast_voxels, V3};
use cocora_rules::revivir::cuerpo_xz;
use cocora_sim::colision::medio_ancho;
use cocora_sim::config_datos::player_state;
use cocora_sim::mapa::MapaFisico;
use serde_json::{json, Map, Value};
use std::f64::consts::PI;

/// `INPUT_STALE_MS`: el Atlas sigue el último mando este rato; luego se queda flotando.
const INPUT_STALE_MS: f64 = 400.0;
/// `PLAYER_HIT_RADIUS` y `PLAYER_HIT_HEIGHT`
const PLAYER_HIT_RADIUS: f64 = 0.75;
const PLAYER_HIT_HEIGHT: f64 = 1.9;

const BONO: &str = "BONO (modo TEST): ¡Halcón MQ-X desbloqueado! Estás listo para ver su potencia · pulsa K para activarlo";
const ATLAS_EN_EL_AIRE: &str = "Atlas X1 en el aire · W/A/S/D, Espacio sube, C baja · choca contra casas o enemigos para explotarlo · J vuelve a tu personaje";
const HALCON_EN_ORBITA: &str = "Halcón MQ-X en órbita · el ratón mueve la mira por el suelo, clic derecho la fija, clic dispara, 1/2/3/4 cambia de arma (4: torreta, mantén el clic), Shift vista cenital · K vuelve a tu personaje";
const HALCON_SE_RETIRA: &str = "El Halcón gastó todas sus armas y se retira";

/// `HALCON_CAMERA_DROP`: cuánto por debajo del centro del modelo va la cámara de la torreta.
const CAMARA_ABAJO: f64 = 1.6;
/// `HALCON_SALVO`: hasta cuántos impactos tiene una ráfaga, a qué distancia (m) uno del otro y cada cuánto salen.
const RAFAGA: usize = 3;
const RAFAGA_SEPARACION: f64 = 10.0;
const RAFAGA_CADA_MS: f64 = 350.0;
/// `HALCON_LOCK_RADIUS`: a menos de esto (m) del punto del láser, lo fijado se engancha a una persona, un vehículo o un
/// dron.
const FIJA_PERSONA: f64 = 6.0;
const FIJA_VEHICULO: f64 = 8.0;
const FIJA_DRON: f64 = 14.0;
/// Dónde va la munición de la torreta en `Orbita::municion`.
const TORRETA: usize = ARMAS_HALCON.len();

/// `lock`: el punto fijado y, si se enganchó a algo, a qué.
#[derive(Clone, Debug, Default)]
pub struct Fijado {
    pub en: V3,
    pub sigue: Option<String>,
    nombre: Option<String>,
}

impl From<Fijado> for Blanco {
    fn from(f: Fijado) -> Blanco {
        Blanco {
            en: f.en,
            sigue: f.sigue,
        }
    }
}

/// `salvo`: los impactos que faltan por lanzar.
#[derive(Clone, Debug)]
struct Rafaga {
    arma: usize,
    blancos: Vec<Fijado>,
    van: usize,
    proximo: f64,
}

/// Lo que solo tiene un Halcón.
#[derive(Clone, Debug)]
pub struct Orbita {
    /// `cx`, `cz`, `altY` y `ang`
    centro: [f64; 2],
    alto: f64,
    ang: f64,
    /// `aimX`, `aimZ` y `aimY`: el punto del suelo que sigue la torreta mientras el dron da la vuelta.
    apunta: [f64; 2],
    pub apunta_y: f64,
    /// `lock`
    pub fijado: Option<Fijado>,
    /// `aimYaw` y `aimPitch`: salen de lo anterior en cada tick.
    pub mira: [f64; 2],
    /// `ammo`, en el orden de `HALCON_WEAPONS`; la última, la torreta.
    pub municion: [f64; TORRETA + 1],
    /// `fired`: las piezas del modelo que ya no lleva.
    disparadas: Vec<&'static str>,
    /// `nextShotAt`
    proximo_tiro: f64,
    /// `salvo`
    rafaga: Option<Rafaga>,
    /// `trigger`, `triggerAt` y `nextGunAt`: el disparador de la torreta, cuándo llegó y cuándo toca otra bala.
    dispara: bool,
    dispara_en: f64,
    proxima_bala: f64,
    /// `leavingAt`: a qué hora desaparece; 0, sigue en órbita.
    pub se_va: f64,
}

impl Orbita {
    /// Lo que decide sus próximos disparos: la mira, el punto fijado (NaN: ninguno), la ráfaga y la torreta.
    pub(crate) fn para_el_resumen(&self) -> [f64; 9] {
        let [x, y, z] = self.fijado.as_ref().map_or([f64::NAN; 3], |f| f.en);
        let faltan = |r: &Rafaga| (r.blancos.len() - r.van) as f64;
        let rafaga = self.rafaga.as_ref().map_or(0.0, faltan);
        let dispara = f64::from(u8::from(self.dispara));
        let [ax, az] = self.apunta;
        [
            ax,
            az,
            x,
            y,
            z,
            rafaga,
            self.proximo_tiro,
            dispara,
            self.proxima_bala,
        ]
    }
}

/// Un dron en el aire (una entrada de `room.drones`).
#[derive(Clone, Debug)]
pub struct Dron {
    pub id: String,
    pub dueno: String,
    pub vuelo: VueloDron,
    pub hp: f64,
    /// `input` e `inputAt`, del Atlas.
    mando: Option<(Mando, f64)>,
    /// `None` en un Atlas.
    pub orbita: Option<Orbita>,
}

impl Dron {
    pub fn tipo(&self) -> TipoDron {
        match self.orbita {
            None => TipoDron::Atlas,
            Some(_) => TipoDron::Halcon,
        }
    }

    /// Una fila de `serializeDrones()`.
    pub(crate) fn fila(&self) -> Map<String, Value> {
        let [x, y, z] = self.vuelo.pos.map(|v| cuantizar(v, 2));
        let pitch = self.orbita.as_ref().map_or(self.vuelo.pitch, |o| o.mira[1]);
        let mut fila = json!({
            "id": self.id,
            "type": self.tipo().id(),
            "owner": self.dueno,
            "x": x,
            "y": y,
            "z": z,
            "yaw": cuantizar(self.vuelo.yaw, 3),
            "pitch": cuantizar(pitch, 3),
            "hp": js::max(0.0, js::round(self.hp)),
            "maxHp": self.tipo().hp(),
        });
        if let Some(o) = &self.orbita {
            let armas = ARMAS_HALCON.iter().map(|w| w.id).chain(["gun"]);
            let municion = armas.zip(o.municion);
            let municion: Map<_, _> = municion.map(|(w, n)| (w.into(), json!(n))).collect();
            fila["aimYaw"] = json!(cuantizar(o.mira[0], 3));
            fila["aimY"] = json!(cuantizar(o.apunta_y, 2));
            fila["ammo"] = Value::Object(municion);
            fila["fired"] = json!(o.disparadas);
            fila["leaving"] = json!(o.se_va != 0.0);
            // Punto y nombre de lo que sigue
            fila["lock"] = o.fijado.as_ref().map_or(Value::Null, |f| {
                let [x, y, z] = f.en.map(|v| cuantizar(v, 2));
                let nombre = f.sigue.as_ref();
                let nombre = nombre.map(|_| f.nombre.as_deref().unwrap_or_default());
                json!([x, y, z, nombre])
            });
        }
        match fila {
            Value::Object(m) => m,
            _ => unreachable!("se armó como objeto"),
        }
    }
}

/// Por qué se pierde un dron (`reason` de `destroyDrone`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Final {
    Derribado,
    Estrellado,
    SinDueno,
    SeFue,
}

impl Final {
    fn id(self) -> &'static str {
        match self {
            Final::Derribado => "shot",
            Final::Estrellado => "crash",
            Final::SinDueno => "owner",
            Final::SeFue => "left",
        }
    }
}

/// A dónde se apunta para darle a un vehículo.
fn medio_del_vehiculo(v: &Vehiculo) -> V3 {
    [v.cuerpo.x, v.cuerpo.y + 1.2, v.cuerpo.z]
}

/// Un número de un mensaje ya saneado.
fn n(v: &Value) -> f64 {
    v.as_f64().unwrap_or(0.0)
}

impl Sala {
    /// `resetDrones()`
    pub(crate) fn sin_drones(&mut self) {
        self.drones.clear();
        self.siguiente_dron = 1;
        for p in self.jugadores.values_mut() {
            p.drones = Some([0.0; 2]);
            p.dron = None;
            p.dron_dicho = true;
        }
    }

    /// `sendDroneItems(p, message)`
    pub(crate) fn contar_drones(&mut self, i: usize, mensaje: Option<&str>) {
        let p = &self.jugadores[i];
        if p.es_bot {
            return;
        }
        let id = p.id.clone();
        let suyos = self.drones.values().filter(|d| d.dueno == id);
        let activos: Map<_, _> = suyos.map(|d| (d.tipo().id().into(), json!(d.id))).collect();
        let mut datos = json!({ "items": {}, "active": activos, "message": mensaje });
        // Quien entra a mitad no tiene `droneItems` ni `droneControl`, hasta que gana o usa uno
        if let Some([atlas, halcon]) = p.drones {
            datos["items"] = json!({ "atlas": atlas, "halcon": halcon });
        }
        if p.dron_dicho {
            datos["control"] = json!(p.dron);
        }
        self.emitir_a(&id, "drone_items", datos);
    }

    /// `dronesAllowed()`: en Carrera de armas y en el Modo Zombie no hay drones ni su bono.
    fn hay_drones(&self) -> bool {
        let tipo = self.partida.as_ref().map(|p| &p.tipo);
        !matches!(tipo, Some(Tipo::Carrera(_) | Tipo::Zombis(_)))
    }

    /// `handleDevGrantDrone(socketId, type)`: la consola de la Práctica, `dron atlas` o `dron halcon`.
    pub(crate) fn pedir_dron(&mut self, id: &str, tipo: &str) {
        let (Some(tipo), Some(i)) = (TipoDron::desde(tipo), self.jugadores.get_index_of(id)) else {
            return;
        };
        if !self.practica || !self.jugadores[i].vivo {
            return;
        }
        let tecla = match tipo {
            TipoDron::Atlas => "J",
            TipoDron::Halcon => "K",
        };
        let nombre = tipo.nombre();
        let listo = format!("{nombre} listo · pulsa {tecla} para activarlo");
        if !self.dar_dron(i, tipo, Some(&listo)) {
            let ya = format!("Ya tienes un {nombre} guardado · pulsa {tecla}");
            self.contar_drones(i, Some(&ya));
        }
    }

    /// `grantDroneItem(p, type, message)`: `false` si ya lo tenía.
    pub(crate) fn dar_dron(&mut self, i: usize, tipo: TipoDron, mensaje: Option<&str>) -> bool {
        if self.jugadores[i].es_bot || !self.hay_drones() {
            return false;
        }
        let guardados = &mut self.jugadores[i].drones.get_or_insert([0.0; 2])[tipo as usize];
        if *guardados >= 1.0 {
            return false;
        }
        *guardados = 1.0;
        self.contar_drones(i, mensaje);
        true
    }

    /// `onDroneKillBonus(killer)`: cada baja da el Halcón, si no lo tiene guardado ni en el aire.
    pub(crate) fn bono_por_baja(&mut self, i: usize) {
        if DRONE_KILL_BONUS_TEST && self.dron_de(i, TipoDron::Halcon).is_none() {
            self.dar_dron(i, TipoDron::Halcon, Some(BONO));
        }
    }

    /// `activeDroneOf(p, type)`: su id.
    fn dron_de(&self, i: usize, tipo: TipoDron) -> Option<String> {
        let id = &self.jugadores[i].id;
        let mut todos = self.drones.values();
        let suyo = todos.find(|d| d.dueno == *id && d.tipo() == tipo);
        suyo.map(|d| d.id.clone())
    }

    /// `handleDroneUse(socketId, type)`: lo lanza, o entra o sale de su cámara. No mira la fase, como en Node.
    pub(crate) fn usar_dron(&mut self, id: &str, tipo: &str) {
        let Some(tipo) = TipoDron::desde(tipo).filter(|_| self.hay_drones()) else {
            return;
        };
        let vivo = |i: &usize| self.jugadores[*i].vivo;
        let Some(i) = self.jugadores.get_index_of(id).filter(vivo) else {
            return;
        };
        if let Some(suyo) = self.dron_de(i, tipo) {
            let p = &mut self.jugadores[i];
            p.dron = Some(suyo).filter(|d| p.dron.as_ref() != Some(d));
            self.contar_drones(i, None);
            return;
        }
        let p = &mut self.jugadores[i];
        let en_tierra = p.en_tierra();
        let guardados = p.drones.as_mut().map(|d| &mut d[tipo as usize]);
        let Some(guardados) = guardados.filter(|g| en_tierra && **g >= 1.0) else {
            return;
        };
        *guardados = 0.0;
        let (vuelo, orbita) = match tipo {
            TipoDron::Atlas => (self.jugadores[i].suelta_atlas(), None),
            TipoDron::Halcon => {
                let (vuelo, orbita) = self.pone_en_orbita(i);
                (vuelo, Some(orbita))
            }
        };
        let id_dron = format!("drone_{}", self.siguiente_dron);
        self.siguiente_dron += 1;
        let d = Dron {
            id: id_dron.clone(),
            dueno: id.to_string(),
            vuelo,
            hp: tipo.hp(),
            mando: None,
            orbita,
        };
        self.drones.insert(id_dron.clone(), d);
        self.apuntar_el_halcon(&id_dron);
        let p = &mut self.jugadores[i];
        p.dron = Some(id_dron);
        p.dron_dicho = true;
        p.cortar_gesto(); // manejar el dron corta el baile (y el pedido)
        let mensaje = match tipo {
            TipoDron::Atlas => ATLAS_EN_EL_AIRE,
            TipoDron::Halcon => HALCON_EN_ORBITA,
        };
        self.contar_drones(i, Some(mensaje));
    }

    /// `spawnHalcon(p)`: la órbita, sobre lo más alto que haya debajo del círculo.
    fn pone_en_orbita(&mut self, i: usize) -> (VueloDron, Orbita) {
        let c = &self.jugadores[i].cuerpo;
        let (px, py, pz) = (c.x, c.y, c.z);
        let yaw0 = if c.yaw.is_nan() { 0.0 } else { c.yaw };
        let mut tope = c.y;
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let mut a = 0.0;
        while a < PI * 2.0 {
            for r in [0.0, halcon::ORBIT_RADIUS * 0.5, halcon::ORBIT_RADIUS] {
                tope = js::max(tope, mapa.terreno(px + js::cos(a) * r, pz + js::sin(a) * r));
            }
            a += PI / 8.0;
        }
        let ang = self.azar.pedir() * PI * 2.0;
        let orbita = Orbita {
            centro: [px, pz],
            alto: tope + halcon::ALTITUDE,
            ang,
            apunta: [px + js::sin(yaw0) * 25.0, pz + js::cos(yaw0) * 25.0],
            apunta_y: py,
            fijado: None,
            mira: [0.0, -0.9],
            municion: std::array::from_fn(|k| {
                ARMAS_HALCON
                    .get(k)
                    .map_or(BALAS_TORRETA, |w| w.parts.len() as f64)
            }),
            disparadas: Vec::new(),
            proximo_tiro: 0.0,
            rafaga: None,
            dispara: false,
            dispara_en: 0.0,
            proxima_bala: 0.0,
            se_va: 0.0,
        };
        let (pos, yaw) = orbita_halcon(px, pz, orbita.alto, ang);
        let vuelo = VueloDron {
            pos,
            vel: [0.0; 3],
            yaw,
            pitch: -0.9,
        };
        (vuelo, orbita)
    }

    /// El dron que maneja, si es suyo y sigue en el aire.
    fn dron_en_mano(&self, id: &str) -> Option<String> {
        let suyo = self.jugadores.get(id)?.dron.as_ref()?;
        let d = self.drones.get(suyo).filter(|d| d.dueno == id)?;
        Some(d.id.clone())
    }

    /// `handleDroneInput(socketId, data)`: el mando del Atlas, o la mira en el suelo del Halcón, si la fija y el disparador
    /// de la torreta. La mira no pasa del alcance del láser ni del mapa.
    pub(crate) fn mover_dron(&mut self, id: &str, datos: &Value) {
        let Some(suyo) = self.dron_en_mano(id) else {
            return;
        };
        let (yaw, pitch) = (n(&datos["yaw"]), n(&datos["pitch"]));
        let ahora = self.ahora;
        let d = &mut self.drones[&suyo];
        if let Some(o) = &mut d.orbita {
            if let (Some(ax), Some(az)) = (datos["ax"].as_f64(), datos["az"].as_f64()) {
                let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
                let medio = medio_ancho(mapa) - 1.0;
                let dentro = |v: f64| js::max(-medio, js::min(medio, v));
                let [mut ax, mut az] = [dentro(ax), dentro(az)];
                let [x, _, z] = d.vuelo.pos;
                let (dx, dz) = (ax - x, az - z);
                let lejos = js::hypot(&[dx, dz]);
                if lejos > halcon::LASER_RANGE {
                    ax = x + (dx / lejos) * halcon::LASER_RANGE;
                    az = z + (dz / lejos) * halcon::LASER_RANGE;
                }
                o.apunta = [ax, az];
            }
            o.dispara = datos["trigger"] == true;
            o.dispara_en = ahora;
            let (fija, ya) = (datos["lock"] == true, o.fijado.is_some());
            if !fija {
                o.fijado = None;
            } else if !ya {
                let en = o.apunta;
                let en = self.punto_del_laser(&suyo, en);
                let fijado = self.que_se_fija(&suyo, id, en);
                self.orbita(&suyo).fijado = Some(fijado);
            }
            self.apuntar_el_halcon(&suyo);
            return;
        }
        let mando = Mando {
            mx: n(&datos["mx"]),
            mz: n(&datos["mz"]),
            up: n(&datos["up"]),
            yaw,
            pitch,
        };
        d.mando = Some((mando, self.ahora));
    }

    /// La órbita de un Halcón que sigue en el aire.
    fn orbita(&mut self, id: &str) -> &mut Orbita {
        self.drones[id].orbita.as_mut().expect("un Halcón")
    }

    /// `halconGroundY(x, z)`
    fn suelo_del_halcon(&mut self, [x, z]: [f64; 2]) -> f64 {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        mapa.cima_solida(x, z)
    }

    /// `halconLaserPoint(d, ax, az)`: de la cámara de la torreta a la mira en el suelo; si algo se cruza, ahí. Pasa el
    /// techo invisible de los escenarios pequeños.
    fn punto_del_laser(&mut self, id: &str, a: [f64; 2]) -> V3 {
        let [x, y, z] = self.drones[id].vuelo.pos;
        let camara = [x, y - CAMARA_ABAJO, z];
        let piso = self.suelo_del_halcon(a);
        // Siempre hacia abajo: el láser marca el suelo, no el cielo
        let hacia = [
            a[0] - camara[0],
            js::min(-0.5, piso - camara[1]),
            a[1] - camara[2],
        ];
        let largo = o_uno(js::hypot(&hacia));
        let alcance = js::min(halcon::LASER_RANGE, largo + 2.0);
        let rayos = self.campo.as_ref().expect("sin mapa").vista();
        let rayos = rayos.sin_limites();
        let toca = raycast_voxels(&rayos, camara, hacia.map(|v| v / largo), alcance);
        if toca.hit {
            toca.punto
        } else {
            [a[0], piso, a[1]]
        }
    }

    /// `halconLockTarget(d, owner, pt)`: la persona del otro bando, el vehículo con alguien o el dron ajeno más cerca del
    /// punto del láser; si no hay, el punto.
    fn que_se_fija(&self, dron: &str, dueno: &str, en: V3) -> Fijado {
        let yo = &self.jugadores[dueno];
        let aliado = |p: &Jugador| son_aliados(yo.ficha(), p.ficha());
        let mut mejor: Option<Fijado> = None;
        let mut menos = f64::INFINITY;
        let mut mirar = |id: &str, p: V3, radio: f64, nombre: &str| {
            let lejos = js::hypot(&[p[0] - en[0], p[2] - en[2]]);
            if lejos < radio && lejos < menos {
                menos = lejos;
                mejor = Some(Fijado {
                    en: p,
                    sigue: Some(id.to_string()),
                    nombre: Some(nombre.to_string()),
                });
            }
        };
        for t in self.jugadores.values() {
            // (quien va en un vehículo no: se fija el vehículo)
            let c = &t.cuerpo;
            let aparte = matches!(c.state, player_state::PLANE | player_state::VEHICLE);
            if t.id != dueno && t.en_juego() && !aparte && !aliado(t) {
                mirar(&t.id, [c.x, c.y + 0.9, c.z], FIJA_PERSONA, &t.nombre);
            }
        }
        for (id, v) in self.vehiculos.iter().filter(|(_, v)| v.sirve()) {
            // Solo con alguien dentro: un carro parqueado junto al punto no roba lo fijado
            let quien = v.ocupantes.iter().flatten().next();
            let quien = quien.and_then(|q| self.jugadores.get(q));
            let suyo = yo.cuerpo.vehicle_id.as_ref() == Some(id);
            if let Some(q) = quien.filter(|q| !suyo && !aliado(q)) {
                mirar(id, medio_del_vehiculo(v), FIJA_VEHICULO, &q.nombre);
            }
        }
        for o in self.drones.values() {
            let de_aliado = self.jugadores.get(&o.dueno).is_some_and(aliado);
            if o.dueno != dueno && o.id != dron && !de_aliado {
                mirar(&o.id, o.vuelo.pos, FIJA_DRON, o.tipo().nombre());
            }
        }
        mejor.unwrap_or(Fijado {
            en,
            ..Fijado::default()
        })
    }

    /// `followHalconLock(d)`: lo fijado sigue a su blanco; si ya no está, se queda donde lo vio por última vez.
    fn seguir_lo_fijado(&self, f: &mut Fijado) {
        let Some(id) = f.sigue.clone() else {
            return;
        };
        let en = if let Some(t) = self.jugadores.get(&id) {
            let c = &t.cuerpo;
            let carro = c.vehicle_id.as_ref().filter(|_| t.sentado());
            let carro = carro.and_then(|v| self.vehiculos.get_key_value(v));
            if !t.en_juego() {
                None
            } else if let Some((id, v)) = carro {
                f.sigue = Some(id.clone()); // se subió: ahora se sigue el vehículo
                Some(medio_del_vehiculo(v))
            } else {
                Some([c.x, c.y + 0.9, c.z])
            }
        } else if let Some(v) = self.vehiculos.get(&id) {
            v.sirve().then(|| medio_del_vehiculo(v))
        } else {
            self.drones.get(&id).map(|o| o.vuelo.pos)
        };
        match en {
            Some(en) => f.en = en,
            None => f.sigue = None,
        }
    }

    /// `updateHalconAim(d)`: los ángulos de la torreta hacia lo fijado o, sin nada, hacia la mira en el suelo.
    fn apuntar_el_halcon(&mut self, id: &str) {
        let d = &self.drones[id];
        let Some(o) = &d.orbita else {
            return;
        };
        let (apunta, [x, y, z]) = (o.apunta, d.vuelo.pos);
        let mut fijado = o.fijado.clone();
        let en = match &mut fijado {
            Some(f) => {
                self.seguir_lo_fijado(f);
                f.en
            }
            None => [apunta[0], self.suelo_del_halcon(apunta), apunta[1]],
        };
        let (dx, dz) = (en[0] - x, en[2] - z);
        let pitch = js::atan2(en[1] - (y - CAMARA_ABAJO), js::hypot(&[dx, dz]));
        let o = self.orbita(id);
        o.fijado = fijado;
        o.apunta_y = en[1];
        o.mira = [js::atan2(dx, dz), js::max(-1.55, js::min(0.2, pitch))];
    }

    /// A dónde va lo que dispara ahora: lo fijado o, sin nada, donde marca el láser.
    fn a_donde_dispara(&mut self, id: &str) -> Fijado {
        let o = self.orbita(id);
        if let Some(f) = &o.fijado {
            return f.clone();
        }
        let apunta = o.apunta;
        Fijado {
            en: self.punto_del_laser(id, apunta),
            ..Fijado::default()
        }
    }

    /// `handleDroneFire(socketId, data)`: el arma elegida hacia lo fijado o el láser. Con `salvo` y algo fijado, una ráfaga
    /// en línea recta desde ahí, hacia donde marca la mira. La torreta no va por aquí (`disparar_la_torreta`).
    pub(crate) fn disparar_dron(&mut self, id: &str, datos: &Value) {
        let Some(suyo) = self.dron_en_mano(id) else {
            return;
        };
        let ahora = self.ahora;
        let d = &self.drones[&suyo];
        let Some(o) = d.orbita.as_ref().filter(|o| o.se_va == 0.0) else {
            return;
        };
        let cual = ARMAS_HALCON.iter().position(|w| datos["weapon"] == w.id);
        let lista =
            |&k: &usize| o.municion[k] > 0.0 && ahora >= o.proximo_tiro && o.rafaga.is_none();
        let Some(k) = cual.filter(lista) else {
            return;
        };
        if datos["salvo"] != true {
            let blanco = self.a_donde_dispara(&suyo);
            self.lanzar_del_halcon(&suyo, k, blanco);
            return;
        }
        let Some(fijado) = o.fijado.clone() else {
            return;
        };
        // Hacia donde manda el cliente (de lo fijado a la mira) o, si no vale, del dron a lo fijado
        let (mut dx, mut dz) = (n(&datos["dx"]), n(&datos["dz"]));
        let mut largo = js::hypot(&[dx, dz]);
        if largo < 1e-3 {
            (dx, dz) = (fijado.en[0] - d.vuelo.pos[0], fijado.en[2] - d.vuelo.pos[2]);
            largo = o_uno(js::hypot(&[dx, dz]));
        }
        dx /= largo;
        dz /= largo;
        let cuantos = RAFAGA.min(o.municion[k] as usize);
        let [x, _, z] = fijado.en;
        let mut blancos = vec![fijado];
        for paso in 1..cuantos {
            let m = |d: f64| d * RAFAGA_SEPARACION * paso as f64;
            let en = self.punto_del_laser(&suyo, [x + m(dx), z + m(dz)]);
            blancos.push(Fijado {
                en,
                ..Fijado::default()
            });
        }
        self.orbita(&suyo).rafaga = Some(Rafaga {
            arma: k,
            blancos,
            van: 0,
            proximo: ahora,
        });
        self.seguir_la_rafaga(&suyo);
    }

    /// `stepSalvo(d, p, now)`: los impactos que ya toquen.
    fn seguir_la_rafaga(&mut self, id: &str) {
        let ahora = self.ahora;
        while let Some(r) = self
            .orbita(id)
            .rafaga
            .clone()
            .filter(|r| ahora >= r.proximo)
        {
            let o = self.orbita(id);
            let blanco = r.blancos.get(r.van).cloned();
            let puede = o.municion[r.arma] > 0.0 && o.se_va == 0.0;
            let Some(blanco) = blanco.filter(|_| puede) else {
                o.rafaga = None;
                return;
            };
            self.lanzar_del_halcon(id, r.arma, blanco);
            let van = r.van + 1;
            let sigue = van < r.blancos.len() && self.orbita(id).se_va == 0.0;
            self.orbita(id).rafaga = sigue.then_some(Rafaga {
                van,
                proximo: ahora + RAFAGA_CADA_MS,
                ..r
            });
        }
    }

    /// `launchHalconWeapon(d, p, weaponId, aim, now)`: un misil o una bomba, desde debajo del ala.
    fn lanzar_del_halcon(&mut self, id: &str, k: usize, blanco: Fijado) {
        let (w, ahora) = (&ARMAS_HALCON[k], self.ahora);
        let d = &self.drones[id];
        let ([x, y, z], yaw) = (d.vuelo.pos, d.vuelo.yaw);
        let origen = [x, y - 1.2, z];
        let i = self.jugadores.get_index_of(&d.dueno).expect("lo maneja");
        let o = self.orbita(id);
        o.disparadas
            .push(w.parts[w.parts.len() - o.municion[k] as usize]);
        o.municion[k] -= 1.0;
        o.proximo_tiro = ahora + w.cooldown_ms;
        // Las bombas caen primero; el misil sale disparado hacia el punto
        let misil = w.id == "missile";
        let cfg = explosivo(w.projectile).expect("un explosivo de EXPLOSIVES");
        let s = if misil {
            cfg.speed.unwrap_or(0.0) * 0.6
        } else {
            12.0
        };
        let vel = [
            js::sin(yaw) * s,
            if misil { -4.0 } else { -10.0 },
            js::cos(yaw) * s,
        ];
        let [x, y, z] = blanco.en.map(|v| cuantizar(v, 1));
        self.lanzar_desde_dron(w.projectile, i, origen, vel, blanco.into());
        let aviso = json!({ "droneId": id, "weapon": w.id, "x": x, "y": y, "z": z });
        self.emitir("drone_fired", aviso);
        self.retirar_si_no_le_queda(id, i);
    }

    /// `retireEmptyHalcon(d, p, now)`: sin misiles, bombas ni balas, se despide.
    fn retirar_si_no_le_queda(&mut self, id: &str, dueno: usize) {
        let ahora = self.ahora;
        let o = self.orbita(id);
        if o.se_va != 0.0 || o.municion.iter().sum::<f64>() > 0.0 {
            return;
        }
        o.se_va = ahora + halcon::LEAVE_SEC * 1000.0;
        o.rafaga = None;
        self.contar_drones(dueno, Some(HALCON_SE_RETIRA));
    }

    /// `stepHalconGun(d, p, now)`: con el disparador apretado y su cámara puesta. La cadencia se acumula: contando desde
    /// la última bala, el vaivén del tick la haría más lenta.
    fn disparar_la_torreta(&mut self, id: &str, dueno: usize) {
        let ahora = self.ahora;
        let lo_maneja = self.jugadores[dueno].dron.as_deref() == Some(id);
        let o = self.orbita(id);
        let apretado = o.dispara && ahora - o.dispara_en <= INPUT_STALE_MS;
        if !apretado || !lo_maneja || o.municion[TORRETA] <= 0.0 {
            return;
        }
        let cada = TORRETA_HALCON.fire_rate_ms;
        if ahora - o.proxima_bala > cada {
            o.proxima_bala = ahora;
        }
        // Una bala puede tumbar a quien lo maneja o al propio dron (de rebote, por lo que explota)
        while let Some(d) = self.drones.get_mut(id) {
            let o = d.orbita.as_mut().expect("un Halcón");
            if ahora < o.proxima_bala || o.municion[TORRETA] <= 0.0 {
                break;
            }
            o.proxima_bala += cada;
            self.bala_de_la_torreta(id, dueno);
        }
        if self.drones.contains_key(id) {
            self.retirar_si_no_le_queda(id, dueno);
        }
    }

    /// `fireHalconRound(d, p, now)`: una bala con vuelo y dispersión, de la cámara a donde marca la mira.
    fn bala_de_la_torreta(&mut self, id: &str, dueno: usize) {
        let blanco = self.a_donde_dispara(id).en;
        let [x, y, z] = self.drones[id].vuelo.pos;
        let origen = [x, y - CAMARA_ABAJO, z];
        let hacia: V3 = std::array::from_fn(|e| blanco[e] - origen[e]);
        let largo = o_uno(js::hypot(&hacia));
        // Un punto al azar de un disco perpendicular al tiro
        let h = o_uno(js::hypot(&[hacia[0], hacia[2]]));
        let r = js::sqrt(self.azar.pedir()) * TORRETA_HALCON.spread;
        let a = self.azar.pedir() * PI * 2.0;
        let (u, v) = (js::cos(a) * r, js::sin(a) * r);
        let (rx, rz) = (-hacia[2] / h, hacia[0] / h);
        let [x, y, z] = hacia.map(|v| v / largo);
        let dir = [
            x + rx * u - rz * y * v,
            y + (rz * x - rx * z) * v,
            z + rz * u + rx * y * v,
        ];
        let largo = o_uno(js::hypot(&dir));
        let dir = dir.map(|v| v / largo);
        self.orbita(id).municion[TORRETA] -= 1.0;
        let quien = Atacante::es(&self.jugadores[dueno]);
        let fin = self.lanzar_bala(&quien, &TORRETA_HALCON, 1.0, origen, dir, Sale::DeDron);
        let datos = json!({
            "shooterId": quien.id,
            "droneId": id,
            "weapon": TORRETA_HALCON.id,
            "origin": v3_json(origen),
            "endPoint": v3_json(fin.en),
            "extraEnds": [],
            "hitPlayer": fin.en_alguien,
        });
        self.emitir("shot_fired", datos);
        self.aplicar_golpes();
    }

    /// `updateDrones(dt, now)`
    pub(crate) fn avanzar_drones(&mut self) {
        let todos: Vec<Dron> = self.drones.values().cloned().collect();
        for antes in todos {
            // Uno que cayó en este tick por el choque de otro se mueve una última vez, como el objeto de JavaScript
            let d = self.drones.get(&antes.id).cloned().unwrap_or(antes);
            let dueno = self.jugadores.get_index_of(&d.dueno);
            let Some(i) =
                dueno.filter(|&i| self.jugadores[i].vivo && self.jugadores[i].abatido.is_none())
            else {
                self.quitar_dron(&d, None, Final::SinDueno);
                continue;
            };
            match d.tipo() {
                TipoDron::Atlas => self.volar_atlas(d, i),
                TipoDron::Halcon => self.volar_halcon(d, i),
            }
        }
    }

    /// Guarda cómo quedó un dron, si sigue en el aire.
    fn guardar_dron(&mut self, d: &Dron) {
        if let Some(en_el_aire) = self.drones.get_mut(&d.id) {
            en_el_aire.clone_from(d);
        }
    }

    /// `stepAtlas(d, owner, dt, now)`
    fn volar_atlas(&mut self, mut d: Dron, dueno: usize) {
        let p = &self.jugadores[dueno];
        let lo_maneja = p.dron.as_ref() == Some(&d.id);
        let fresco = |m: &&(Mando, f64)| lo_maneja && self.ahora - m.1 < INPUT_STALE_MS;
        let mando = d.mando.as_ref().filter(fresco).map(|m| m.0);
        let antes = d.vuelo.pos;
        let v = &mut d.vuelo;
        paso_atlas(v, mando.as_ref(), TICK_DT);
        // No se aleja más de `maxRange` de quien lo maneja ni sube más de `maxAltitude`
        let (dx, dz) = (v.pos[0] - p.cuerpo.x, v.pos[2] - p.cuerpo.z);
        let lejos = js::hypot(&[dx, dz]);
        if lejos > atlas::MAX_RANGE {
            v.pos[0] = p.cuerpo.x + (dx / lejos) * atlas::MAX_RANGE;
            v.pos[2] = p.cuerpo.z + (dz / lejos) * atlas::MAX_RANGE;
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let techo = mapa.terreno(v.pos[0], v.pos[2]) + atlas::MAX_ALTITUDE;
        if v.pos[1] > techo {
            v.pos[1] = techo;
            v.vel[1] = js::min(0.0, v.vel[1]);
        }
        let rapidez = js::hypot(&v.vel);
        let pos = v.pos;
        // Contra un personaje que no sea su dueño: lo golpea y explota
        if rapidez >= atlas::CRASH_SPEED * 0.6 {
            if let Some(t) = self.a_quien_golpea(&d) {
                self.guardar_dron(&d);
                let golpe = Dano {
                    atacante: Some(Atacante::es(&self.jugadores[dueno])),
                    punto: Some(Punto::en(pos)),
                    ..Dano::de("drone")
                };
                self.danar(t, atlas::CRASH_PLAYER_DAMAGE, golpe);
                self.estrellar(&d, dueno);
                return;
            }
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let choque = choque_dron(mapa, pos, atlas::RADIUS);
        let Some(choque) = choque else {
            self.guardar_dron(&d);
            return;
        };
        if rapidez >= atlas::CRASH_SPEED {
            self.guardar_dron(&d);
            self.estrellar(&d, dueno);
            return;
        }
        // Choque suave: apoyado en el suelo, o donde estaba
        let v = &mut d.vuelo;
        if choque.colisionador.is_none() {
            v.pos[1] = choque.piso + atlas::RADIUS;
            v.vel[1] = js::max(0.0, v.vel[1]);
        } else {
            v.pos = antes;
            v.vel = [0.0; 3];
        }
        self.guardar_dron(&d);
    }

    fn a_quien_golpea(&self, d: &Dron) -> Option<usize> {
        let [x, y, z] = d.vuelo.pos;
        self.jugadores.values().position(|t| {
            let c = &t.cuerpo;
            let [cx, cz] = cuerpo_xz([c.x, c.z], t.acercado);
            t.id != d.dueno
                && t.en_juego()
                && c.state != player_state::PLANE
                && js::hypot(&[cx - x, cz - z]) <= PLAYER_HIT_RADIUS + atlas::RADIUS
                && y >= c.y - atlas::RADIUS
                && y <= c.y + PLAYER_HIT_HEIGHT + atlas::RADIUS
        })
    }

    /// `crashDrone(d, owner, now)`
    fn estrellar(&mut self, d: &Dron, dueno: usize) {
        let [x, y, z] = d.vuelo.pos.map(|v| cuantizar(v, 2));
        let datos = json!({
            "id": format!("drone_{}", d.id),
            "type": "drone",
            "kind": ESTALLIDO_ATLAS.kind,
            "x": x,
            "y": y,
            "z": z,
            "r": ESTALLIDO_ATLAS.radius,
        });
        self.emitir("explosion", datos);
        let quien = Atacante::es(&self.jugadores[dueno]);
        self.onda(d.vuelo.pos, &ESTALLIDO_ATLAS, Some(quien), None);
        self.quitar_dron(d, None, Final::Estrellado);
    }

    /// `stepHalcon(d, owner, dt)`
    fn volar_halcon(&mut self, mut d: Dron, dueno: usize) {
        let Some(o) = &mut d.orbita else {
            return;
        };
        let v = &mut d.vuelo;
        if o.se_va != 0.0 {
            // Se va en línea recta y desaparece
            v.pos[0] += js::sin(v.yaw) * halcon::SPEED * 1.4 * TICK_DT;
            v.pos[2] += js::cos(v.yaw) * halcon::SPEED * 1.4 * TICK_DT;
            v.pos[1] += 4.0 * TICK_DT;
            let desaparece = self.ahora >= o.se_va;
            self.guardar_dron(&d);
            if desaparece {
                self.quitar_dron(&d, None, Final::SeFue);
            }
            return;
        }
        o.ang += (halcon::SPEED / halcon::ORBIT_RADIUS) * TICK_DT;
        let (pos, yaw) = orbita_halcon(o.centro[0], o.centro[1], o.alto, o.ang);
        // La velocidad la usa el Javelin para adelantarse
        v.vel = [
            (pos[0] - v.pos[0]) / TICK_DT,
            0.0,
            (pos[2] - v.pos[2]) / TICK_DT,
        ];
        (v.pos, v.yaw) = (pos, yaw);
        self.guardar_dron(&d);
        if !self.drones.contains_key(&d.id) {
            return;
        }
        // La torreta sigue el punto del suelo mientras el dron da la vuelta
        self.apuntar_el_halcon(&d.id);
        self.seguir_la_rafaga(&d.id);
        self.disparar_la_torreta(&d.id, dueno);
    }

    /// `damageDrone(d, dmg, attackerId)`
    pub(crate) fn danar_dron(&mut self, id: &str, dano: f64, quien: Option<&str>) {
        let Some(d) = self.drones.get_mut(id).filter(|_| dano > 0.0) else {
            return;
        };
        d.hp -= dano;
        if d.hp <= 0.0 {
            let d = d.clone();
            self.quitar_dron(&d, quien, Final::Derribado);
        }
    }

    /// `destroyDrone(d, attackerId, reason)`
    fn quitar_dron(&mut self, d: &Dron, quien: Option<&str>, por: Final) {
        if self.drones.shift_remove(&d.id).is_none() {
            return;
        }
        let dueno = self.jugadores.get_index_of(&d.dueno);
        if let Some(i) = dueno {
            let p = &mut self.jugadores[i];
            p.dron = p.dron.take().filter(|suyo| *suyo != d.id);
        }
        let [x, y, z] = d.vuelo.pos.map(|v| cuantizar(v, 2));
        let datos = json!({
            "droneId": d.id, "type": d.tipo().id(), "reason": por.id(), "x": x, "y": y, "z": z,
        });
        self.emitir("drone_destroyed", datos);
        let nombre = d.tipo().nombre();
        let atacante = quien.and_then(|q| self.jugadores.get(q));
        let mensaje = match (por, atacante) {
            (Final::Derribado, Some(a)) => Some(format!("{} derribó tu {nombre}", a.nombre)),
            (Final::Derribado, None) => Some(format!("Derribaron tu {nombre}")),
            (Final::Estrellado, _) => Some(format!("Tu {nombre} se estrelló")),
            _ => None,
        };
        if let Some(i) = dueno {
            self.contar_drones(i, mensaje.as_deref());
        }
    }

    /// `blastDrones(x, y, z, cfg, owner, yaw)`
    pub(crate) fn onda_en_drones(
        &mut self,
        [x, y, z]: V3,
        cfg: &Explosivo,
        dueno: Option<&str>,
        yaw: Option<f64>,
    ) {
        let ids: Vec<String> = self.drones.keys().cloned().collect();
        for id in ids {
            let Some(d) = self.drones.get(&id) else {
                continue;
            };
            let de_lejos: V3 = [d.vuelo.pos[0] - x, d.vuelo.pos[1] - y, d.vuelo.pos[2] - z];
            let lejos = js::max(0.0, js::hypot(&de_lejos) - d.tipo().radio());
            if lejos > cfg.radius {
                continue;
            }
            let k = match yaw {
                None => 1.0 - 0.8 * (lejos / cfg.radius),
                Some(yaw) => factor_claymore(cfg, yaw, de_lejos[0], de_lejos[2], lejos),
            };
            if k > 0.0 {
                self.danar_dron(&id, cfg.damage * k, dueno);
            }
        }
    }

    /// `rayHitsDrone(origin, dir, maxDist, shooterId)`: cuál, y a qué distancia.
    pub(crate) fn rayo_a_dron(&self, o: V3, d: V3, max: f64, quien: &str) -> Option<(&Dron, f64)> {
        let mut mejor: Option<(&Dron, f64)> = None;
        for dron in self.drones.values().filter(|x| x.dueno != quien) {
            let r = dron.tipo().radio();
            let [ox, oy, oz]: V3 = std::array::from_fn(|e| o[e] - dron.vuelo.pos[e]);
            let b = ox * d[0] + oy * d[1] + oz * d[2];
            let c = ox * ox + oy * oy + oz * oz - r * r;
            let disc = b * b - c;
            if disc < 0.0 {
                continue;
            }
            let t = -b - js::sqrt(disc);
            if t < 0.0 || t > max || mejor.is_some_and(|(_, m)| t >= m) {
                continue;
            }
            mejor = Some((dron, t));
        }
        mejor
    }
}

impl Jugador {
    /// `spawnAtlas(p)`: delante de quien lo lanza.
    fn suelta_atlas(&self) -> VueloDron {
        let c = &self.cuerpo;
        let yaw = if c.yaw.is_nan() { 0.0 } else { c.yaw };
        VueloDron {
            pos: [
                c.x + js::sin(yaw) * 1.2,
                c.y + 1.8,
                c.z + js::cos(yaw) * 1.2,
            ],
            vel: [0.0; 3],
            yaw,
            pitch: -0.2,
        }
    }
}
