//! Los drones de Navidad (`server/room/drones.js`): los que guarda cada persona, los que están en el aire, cómo se manejan
//! y cómo caen.

use crate::combate::{Atacante, Dano};
use crate::equipos::Tipo;
use crate::jugador::{Jugador, Punto};
use crate::resurgimiento::cuantizar;
use crate::sala::{Sala, TICK_DT};
use cocora_math::js;
use cocora_rules::arma::{explosivo, Explosivo};
use cocora_rules::colocados::factor_claymore;
use cocora_rules::datos::{atlas, halcon, ARMAS_HALCON, DRONE_KILL_BONUS_TEST, ESTALLIDO_ATLAS};
use cocora_rules::dron::{choque_dron, orbita_halcon, paso_atlas, Mando, TipoDron, VueloDron};
use cocora_rules::rayos::{raycast_voxels, V3};
use cocora_rules::revivir::cuerpo_xz;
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
const HALCON_EN_ORBITA: &str = "Halcón MQ-X en órbita · apunta con el láser, clic dispara, 1/2/3 cambia de arma · K vuelve a tu personaje";
const HALCON_SE_RETIRA: &str = "El Halcón gastó todas sus armas y se retira";

/// Lo que solo tiene un Halcón.
#[derive(Clone, Debug)]
pub struct Orbita {
    /// `cx`, `cz`, `altY` y `ang`
    centro: [f64; 2],
    alto: f64,
    ang: f64,
    /// `aimYaw` y `aimPitch`
    mira: [f64; 2],
    /// `ammo`, en el orden de `HALCON_WEAPONS`.
    pub municion: [f64; 3],
    /// `fired`: las piezas del modelo que ya no lleva.
    disparadas: Vec<&'static str>,
    /// `nextShotAt`
    proximo_tiro: f64,
    /// `leavingAt`: a qué hora desaparece; 0, sigue en órbita.
    pub se_va: f64,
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
            let municion = ARMAS_HALCON.iter().zip(o.municion);
            let municion: Map<_, _> = municion.map(|(w, n)| (w.id.into(), json!(n))).collect();
            fila["aimYaw"] = json!(cuantizar(o.mira[0], 3));
            fila["ammo"] = Value::Object(municion);
            fila["fired"] = json!(o.disparadas);
            fila["leaving"] = json!(o.se_va != 0.0);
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

    /// `dronesAllowed()`: en Resurgimiento y en Carrera de armas no hay drones ni su bono.
    fn hay_drones(&self) -> bool {
        let tipo = self.partida.as_ref().map(|p| &p.tipo);
        !matches!(tipo, Some(Tipo::Resurgimiento | Tipo::Carrera(_)))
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
        let (px, pz) = (c.x, c.z);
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
            mira: [0.0, -0.9],
            municion: ARMAS_HALCON.map(|w| w.parts.len() as f64),
            disparadas: Vec::new(),
            proximo_tiro: 0.0,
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

    /// `handleDroneInput(socketId, data)`: el mando del Atlas, o a dónde mira el láser del Halcón.
    pub(crate) fn mover_dron(&mut self, id: &str, datos: &Value) {
        let Some(suyo) = self.dron_en_mano(id) else {
            return;
        };
        let (yaw, pitch) = (n(&datos["yaw"]), n(&datos["pitch"]));
        let d = &mut self.drones[&suyo];
        if let Some(o) = &mut d.orbita {
            o.mira = [yaw, js::max(-1.55, js::min(0.2, pitch))];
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

    /// `handleDroneFire(socketId, data)`: el Halcón lanza el arma elegida hacia donde apunta el láser.
    pub(crate) fn disparar_dron(&mut self, id: &str, datos: &Value) {
        let Some(suyo) = self.dron_en_mano(id) else {
            return;
        };
        let d = &self.drones[&suyo];
        let Some(o) = d.orbita.as_ref().filter(|o| o.se_va == 0.0) else {
            return;
        };
        let cual = ARMAS_HALCON.iter().position(|w| datos["weapon"] == w.id);
        let lista = |&k: &usize| o.municion[k] > 0.0 && self.ahora >= o.proximo_tiro;
        let Some(k) = cual.filter(lista) else {
            return;
        };
        let w = &ARMAS_HALCON[k];
        let dir = &datos["dir"];
        let dir = [n(&dir["x"]), n(&dir["y"]), n(&dir["z"])];
        let largo = js::hypot(&dir);
        let largo = if largo == 0.0 { 1.0 } else { largo };
        let dir = dir.map(|v| v / largo);
        if dir[1] > -0.05 {
            return; // el láser marca el suelo, no el cielo
        }
        let [x, y, z] = d.vuelo.pos;
        let (yaw, origen) = (d.vuelo.yaw, [x, y - 1.2, z]);
        let campo = self.campo.as_ref().expect("sin mapa");
        let rayos = campo.vista();
        let toca = raycast_voxels(&rayos, origen, dir, halcon::LASER_RANGE);
        let blanco = if toca.hit {
            toca.punto
        } else {
            std::array::from_fn(|e| origen[e] + dir[e] * halcon::LASER_RANGE)
        };

        let o = { &mut self.drones[&suyo].orbita }
            .as_mut()
            .expect("un Halcón");
        o.disparadas
            .push(w.parts[w.parts.len() - o.municion[k] as usize]);
        o.municion[k] -= 1.0;
        o.proximo_tiro = self.ahora + w.cooldown_ms;
        let sin_armas = o.municion.iter().sum::<f64>() == 0.0;
        if sin_armas {
            o.se_va = self.ahora + halcon::LEAVE_SEC * 1000.0;
        }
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
        let i = self.jugadores.get_index_of(id).expect("lo maneja");
        self.lanzar_desde_dron(w.projectile, i, origen, vel, blanco);
        let [x, y, z] = blanco.map(|v| cuantizar(v, 1));
        let aviso = json!({ "droneId": suyo, "weapon": w.id, "x": x, "y": y, "z": z });
        self.emitir("drone_fired", aviso);
        if sin_armas {
            self.contar_drones(i, Some(HALCON_SE_RETIRA));
        }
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
                TipoDron::Halcon => self.volar_halcon(d),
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
    fn volar_halcon(&mut self, mut d: Dron) {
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
