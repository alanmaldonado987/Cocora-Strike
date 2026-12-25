//! Explosivos que se colocan (`server/room/placedExplosives.js`): la Claymore plantada, con su sensor, y el C4 pegado,
//! con su detonador. Una carga pegada a un vehículo va con él.

use crate::contenedores::CajaCaida;
use crate::explosivos::{Proyectil, Puesto, SobreVehiculo, LANZABLE};
use crate::jugador::Jugador;
use crate::sala::Sala;
use crate::vehiculos::{centro, rayo_a_vehiculo, Vehiculo};
use cocora_math::js;
use cocora_rayos::Campo;
use cocora_rules::arma::explosivo;
use cocora_rules::colocados::{
    altura_del_sensor, distancia2_segmentos, limite_plantados, linea_del_sensor, punto_de_plante,
    sensor_cruzado, Sensor, Sonda, DETONATOR_DELAY_MS, DETONATOR_MIN_EQUIP_MS,
    DETONATOR_STAGGER_MS, ORPHAN_C4_MS, SENSOR_BODY_RADIUS, SENSOR_MAX_SLOPE,
};
use cocora_rules::equipos::son_aliados;
use cocora_rules::rayos::{hay_vision, MapaConRayos, V3};
use cocora_sim::carroceria::{local_a_mundo, mundo_a_local, Pose};
use cocora_sim::colision::profundidad_agua;
use cocora_sim::mapa::MapaJugable;
use serde_json::json;

/// `SENSOR_SWEEP_MAX`: un salto mayor entre dos ticks es un teletransporte, y no barre el sensor.
const SENSOR_SWEEP_MAX: f64 = 3.0;
/// `SENSOR_SWEEP_MAX_VEH`: lo mismo de un vehículo.
const SENSOR_SWEEP_MAX_VEH: f64 = 7.0;
/// Cuánto tarda un C4 en poder pegarse al vehículo desde el que se lanzó.
const OWN_VEHICLE_GRACE_MS: f64 = 300.0;
/// `STICK_OFFSET`: el C4 queda separado de la superficie lo justo para no hundirse en ella.
const STICK_OFFSET: f64 = 0.03;
/// `SUPPORT_MARGIN`: una carga a menos de esto de algo que cayó pudo estar apoyada en ello.
const SUPPORT_MARGIN: f64 = 0.6;

/// `x || y` con números.
fn o(x: f64, y: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        y
    } else {
        x
    }
}

/// Una superficie donde se pega una carga (`stickRay`).
struct Superficie {
    en: V3,
    normal: V3,
    /// El vehículo, si no es del mapa.
    vehiculo: Option<String>,
}

/// Una dirección de los ejes del vehículo, en el mundo: como la halla JavaScript, restando su sitio.
fn normal_al_mundo(pose: &Pose, [x, y, z]: V3) -> V3 {
    let (wx, wy, wz) = local_a_mundo(pose, x, y, z);
    [wx - pose.x, wy - pose.y, wz - pose.z]
}

/// `nearGone(gone, x, y, z)`
fn junto_a_lo_caido(caido: &[CajaCaida], [x, y, z]: V3) -> bool {
    caido.iter().any(|b| {
        let fuera = |min: f64, v: f64, max: f64| js::max(js::max(min - v, 0.0), v - max);
        let d = js::hypot(&[
            fuera(b[0], x, b[3]),
            fuera(b[1], y, b[4]),
            fuera(b[2], z, b[5]),
        ]);
        d <= SUPPORT_MARGIN
    })
}

/// Lo que `plantSpot` pregunta del mapa.
struct SondaMapa<'a>(&'a mut Campo<MapaJugable>);

impl Sonda for SondaMapa<'_> {
    fn piso(&mut self, x: f64, desde_y: f64, z: f64) -> f64 {
        MapaConRayos::mapa(self.0).piso_bajo(x, desde_y, z)
    }
    fn agua(&mut self, x: f64, z: f64) -> bool {
        profundidad_agua(MapaConRayos::mapa(self.0), x, z) > 0.05
    }
    fn libre(&mut self, a: V3, b: V3) -> bool {
        hay_vision(&self.0.vista(), a, b, 0.05)
    }
}

/// `vehicleCrossesSensor(veh, s)`: los círculos de la carrocería, desde donde estaba en el tick anterior.
fn carroceria_cruza(s: &Sensor, v: &Vehiculo, antes: Option<[f64; 2]>) -> bool {
    let (c, t) = (&v.cuerpo, v.tipo);
    let y = altura_del_sensor(s, [c.x, c.z]);
    if y < c.y - 0.3 || y > c.y + t.height {
        return false;
    }
    let antes = antes.filter(|a| js::hypot(&[a[0] - c.x, a[1] - c.z]) <= SENSOR_SWEEP_MAX_VEH);
    let (fx, fz) = (js::sin(c.heading), js::cos(c.heading));
    t.body_circles.iter().any(|circulo| {
        let a = centro(c, circulo);
        let de = antes.map_or(a, |[x, z]| [x + fx * circulo.z, z + fz * circulo.z]);
        let r = circulo.r + SENSOR_BODY_RADIUS * 0.5;
        distancia2_segmentos(de, a, [s.a[0], s.a[2]], [s.b[0], s.b[2]]) <= r * r
    })
}

impl Sala {
    /// `remoteChargesOf(ownerId, type)`: cargas pegadas o aún en vuelo; mientras quede alguna, su detonador sirve.
    pub(crate) fn cargas_de(&self, dueno: &str, tipo: &str) -> usize {
        let suya = |p: &&Proyectil| {
            p.dueno == dueno
                && p.tipo == tipo
                && (p.pegajoso || matches!(p.puesto, Some(Puesto::Carga { .. })))
        };
        self.proyectiles.values().filter(suya).count()
    }

    /// `enforcePlantedLimit(ownerId, type)`: al pasarse del tope se retiran los más viejos, sin explotar.
    fn retirar_sobrantes(&mut self, dueno: &str, tipo: &str) {
        let suyos = self.proyectiles.iter();
        let suyos = suyos.filter(|(_, p)| p.puesto.is_some() && p.dueno == dueno && p.tipo == tipo);
        let suyos: Vec<u64> = suyos.map(|(&id, _)| id).collect();
        let Some(cfg) = explosivo(tipo) else {
            return;
        };
        let tope = limite_plantados(cfg, self.practica) as usize;
        for id in &suyos[..suyos.len().saturating_sub(tope)] {
            self.proyectiles.shift_remove(id);
        }
    }

    /// `plantClaymore(p, dir, now, type)`: si no puede, `false`.
    pub(crate) fn plantar_claymore(&mut self, i: usize, dir: V3, tipo: &'static str) -> bool {
        let p = &self.jugadores[i];
        let c = &p.cuerpo;
        if !p.en_tierra() || c.is_swimming {
            return false;
        }
        let h = js::hypot(&[dir[0], dir[2]]);
        let yaw = if h > 0.1 {
            js::atan2(dir[0], dir[2])
        } else {
            o(c.yaw, 0.0)
        };
        let pies = [c.x, c.y, c.z];
        let campo = self.campo.as_mut().expect("sin mapa");
        let sitio = punto_de_plante(pies, yaw, &mut SondaMapa(campo));
        let id = self.crear_proyectil(tipo, i, sitio.pos, [0.0; 3], None);
        let (largo, pendiente) = self.largo_del_sensor(sitio.pos, yaw, tipo);
        let armada = self.ahora
            + o(
                explosivo(tipo).and_then(|e| e.arm_ms).unwrap_or(0.0),
                1500.0,
            );
        let pr = &mut self.proyectiles[&id];
        pr.puesto = Some(Puesto::Mina {
            armada,
            largo,
            pendiente,
        });
        pr.quieto = true;
        pr.yaw = yaw;
        pr.normal = [0.0, 1.0, 0.0];
        pr.estalla = f64::INFINITY;
        let dueno = pr.dueno.clone();
        self.retirar_sobrantes(&dueno, tipo);
        true
    }

    /// `claymoreSensorLength(pr, cfg)`: el largo del sensor y su pendiente. Sigue la cuesta y se corta en la primera
    /// pared o bulto del suelo.
    fn largo_del_sensor(&mut self, en: V3, yaw: f64, tipo: &str) -> (f64, f64) {
        let campo = self.campo.as_mut().expect("sin mapa");
        let cfg = explosivo(tipo).expect("explosivo");
        let max = o(cfg.sensor_len.unwrap_or(0.0), 3.5);
        let alto = o(cfg.sensor_height.unwrap_or(0.0), 0.3);
        let (fx, fz) = (js::sin(yaw), js::cos(yaw));
        let mut piso = |x: f64, y: f64, z: f64| MapaConRayos::mapa(campo).piso_bajo(x, y, z);
        let [x, y, z] = en;
        let al_final = piso(
            x + fx * (max + 0.1),
            y + max * SENSOR_MAX_SLOPE + 1.0,
            z + fz * (max + 0.1),
        );
        let sube = if al_final.is_finite() {
            al_final - y
        } else {
            0.0
        };
        let pendiente = js::max(-SENSOR_MAX_SLOPE, js::min(SENSOR_MAX_SLOPE, sube / max));
        let s = linea_del_sensor(en, yaw, pendiente, max, alto);
        let k = js::hypot(&[1.0, pendiente]);
        let mut largo = max;
        let campo = self.campo.as_mut().expect("sin mapa");
        if let Some(g) = campo.rayo_con_normal(s.a, [fx / k, pendiente / k, fz / k], max * k) {
            largo = js::max(0.0, g.t / k - 0.05);
        }
        // Los bultos del suelo por delante también lo cortan (a pasos de 25 cm)
        let mut d = 0.25;
        while d <= largo {
            let y = s.a[1] + pendiente * d;
            let suelo =
                MapaConRayos::mapa(campo).piso_bajo(s.a[0] + fx * d, y + 0.5, s.a[2] + fz * d);
            if suelo > y - 0.04 {
                largo = js::max(0.0, d - 0.25);
                break;
            }
            d += 0.25;
        }
        (largo, pendiente)
    }

    /// `placeOrThrowCharge(p, origin, dir, now, type, target, velocity)`: ¿quedó pegada? La de un bot (`a_mano: false`) se
    /// lanza siempre, y lleva su propia mecha.
    pub(crate) fn poner_o_lanzar_carga(
        &mut self,
        i: usize,
        de: V3,
        dir: V3,
        tipo: &'static str,
        vel: V3,
        a_mano: bool,
    ) -> bool {
        let cfg = explosivo(tipo).expect("explosivo");
        let yaw = o(self.jugadores[i].cuerpo.yaw, js::atan2(dir[0], dir[2]));
        let l = o(js::hypot(&dir), 1.0);
        let d = dir.map(|v| v / l);
        let alcance = o(cfg.place_reach.unwrap_or(0.0), 2.0);
        let suyo = self.jugadores[i].cuerpo.vehicle_id.clone();
        let pega = { a_mano.then(|| self.donde_pega(de, d, alcance, suyo.as_ref())) }.flatten();
        if let Some(donde) = pega {
            let id = self.crear_proyectil(tipo, i, donde.en, [0.0; 3], None);
            self.proyectiles[&id].yaw = yaw;
            self.pegar_carga(id, donde);
            return true;
        }
        let sale = [
            de[0] + dir[0] * 0.45,
            de[1] + dir[1] * 0.45 - 0.1,
            de[2] + dir[2] * 0.45,
        ];
        let id = self.crear_proyectil(tipo, i, sale, vel, None);
        let pr = &mut self.proyectiles[&id];
        pr.pegajoso = true;
        pr.yaw = yaw;
        if !a_mano {
            pr.detona_bot = Some(self.ahora + o(cfg.bot_fuse_ms.unwrap_or(0.0), 2500.0));
        }
        false
    }

    /// `stickRay(from, dir, maxDist, skipVehId)`: la primera superficie, del mapa o de un vehículo que no sea `salvo`.
    fn donde_pega(
        &mut self,
        de: V3,
        d: V3,
        max: f64,
        salvo: Option<&String>,
    ) -> Option<Superficie> {
        let campo = self.campo.as_mut().expect("sin mapa");
        let g = campo.rayo_con_normal(de, d, max);
        let mut lejos = g.as_ref().map_or(max, |g| g.t);
        let mut mejor = g.map(|g| Superficie {
            en: std::array::from_fn(|e| de[e] + d[e] * g.t),
            normal: g.normal,
            vehiculo: None,
        });
        let otros = self.vehiculos.iter();
        for (id, v) in otros.filter(|(id, v)| v.sirve() && Some(*id) != salvo) {
            let pose = v.cuerpo.pose();
            let Some(g) = rayo_a_vehiculo(v.tipo, &pose, de, d, lejos) else {
                continue;
            };
            if mejor.is_some() && g.dist >= lejos {
                continue;
            }
            lejos = g.dist;
            mejor = Some(Superficie {
                en: g.punto,
                normal: normal_al_mundo(&pose, g.cara),
                vehiculo: Some(id.clone()),
            });
        }
        mejor
    }

    /// `stickCharge(pr, point, n, veh, now)`
    fn pegar_carga(&mut self, id: u64, donde: Superficie) {
        let (en, n) = (donde.en, donde.normal);
        let l = o(js::hypot(&n), 1.0);
        let pr = &mut self.proyectiles[&id];
        pr.normal = n.map(|v| v / l);
        pr.pos = std::array::from_fn(|e| en[e] + pr.normal[e] * STICK_OFFSET);
        pr.vel = [0.0; 3];
        pr.quieto = true;
        pr.pegajoso = false;
        pr.puesto = Some(Puesto::Carga { huerfana: None });
        let carro = { donde.vehiculo.as_ref() }.and_then(|v| self.vehiculos.get(v));
        pr.sobre = carro.map(|v| {
            let (pose, en, n) = (v.cuerpo.pose(), pr.pos, pr.normal);
            SobreVehiculo {
                id: donde.vehiculo.unwrap_or_default(),
                en: mundo_a_local(&pose, en[0], en[1], en[2], false).into(),
                normal: mundo_a_local(&pose, n[0], n[1], n[2], true).into(),
            }
        });
        let (dueno, tipo) = (pr.dueno.clone(), pr.tipo);
        self.retirar_sobrantes(&dueno, tipo);
        // Si la ranura se llegó a cerrar, con una carga pegada vuelve a abrirse con el C4
        let Some(p) = self.jugadores.get_mut(&dueno).filter(|p| p.vivo) else {
            return;
        };
        if let Some(r) = p.lleva.armas.get_mut(LANZABLE).filter(|r| !r.unlocked) {
            r.unlocked = true;
            p.lleva.weapon_skins.poner(LANZABLE, tipo);
        }
    }

    /// `stepStickyCharge(pr, dt, now)`: el C4 en vuelo se pega a lo primero que toca.
    pub(crate) fn volar_carga(&mut self, id: u64, dt: f64) {
        let pr = &mut self.proyectiles[&id];
        let mueve = [
            pr.vel[0] * dt,
            pr.vel[1] * dt - 0.5 * pr.gravedad * dt * dt,
            pr.vel[2] * dt,
        ];
        pr.vel[1] -= pr.gravedad * dt;
        let largo = js::hypot(&mueve);
        if largo < 1e-6 {
            return;
        }
        let (de, d) = (pr.pos, mueve.map(|v| v / largo));
        let recien = self.ahora - pr.nacio < OWN_VEHICLE_GRACE_MS;
        let suyo = { self.jugadores.get(&pr.dueno).filter(|_| recien) }
            .and_then(|p| p.cuerpo.vehicle_id.clone());
        if let Some(donde) = self.donde_pega(de, d, largo + 0.05, suyo.as_ref()) {
            self.pegar_carga(id, donde);
            return;
        }
        let en: V3 = std::array::from_fn(|e| de[e] + mueve[e]);
        self.proyectiles[&id].pos = en;
        let piso = self.piso_bajo(en[0], en[1] + 0.3, en[2]);
        if en[1] <= piso {
            let suelo = Superficie {
                en: [en[0], piso, en[2]],
                normal: [0.0, 1.0, 0.0],
                vehiculo: None,
            };
            self.pegar_carga(id, suelo);
        } else if en[1] < -40.0 {
            self.proyectiles.shift_remove(&id);
        }
    }

    /// `updatePlaced(pr, now)`: la Claymore armada que alguien cruza, y el C4 cuyo dueño murió o se fue.
    pub(crate) fn avanzar_colocado(&mut self, id: u64) {
        let ahora = self.ahora;
        self.llevar_en_el_vehiculo(id);
        let pr = &self.proyectiles[&id];
        match pr.puesto {
            Some(Puesto::Mina { armada, .. }) => {
                if ahora >= armada && self.cruzan_la_mina(pr) {
                    self.detonar(id);
                }
            }
            Some(Puesto::Carga { huerfana }) if pr.estalla == f64::INFINITY => {
                let dueno = self.jugadores.get(&pr.dueno);
                if pr.detona_bot.is_some_and(|t| ahora >= t) && dueno.is_some_and(|p| p.vivo) {
                    let dueno = pr.dueno.clone();
                    self.detonar_cargas_de(&dueno);
                    return;
                }
                let vive = self.jugadores.get(&pr.dueno).map(|p| p.vivo);
                let desde = match vive {
                    None => {
                        self.proyectiles.shift_remove(&id); // salió de la partida: nadie la puede detonar ya
                        return;
                    }
                    Some(true) => None,
                    Some(false) => Some(huerfana.unwrap_or(ahora)),
                };
                if desde.is_some_and(|t| ahora - t >= ORPHAN_C4_MS) {
                    self.proyectiles.shift_remove(&id);
                } else {
                    self.proyectiles[&id].puesto = Some(Puesto::Carga { huerfana: desde });
                }
            }
            _ => {}
        }
    }

    /// La carga pegada a un vehículo lo sigue, y cae al suelo si ya no está (`updatePlaced`).
    fn llevar_en_el_vehiculo(&mut self, id: u64) {
        let pr = &self.proyectiles[&id];
        let Some(s) = &pr.sobre else {
            return;
        };
        if let Some(v) = self.vehiculos.get(&s.id).filter(|v| v.sirve()) {
            let pose = v.cuerpo.pose();
            let (en, normal) = (
                local_a_mundo(&pose, s.en[0], s.en[1], s.en[2]).into(),
                normal_al_mundo(&pose, s.normal),
            );
            let pr = &mut self.proyectiles[&id];
            (pr.pos, pr.normal) = (en, normal);
            return;
        }
        let [x, y, z] = pr.pos;
        let piso = self.piso_bajo(x, y + 0.3, z);
        let pr = &mut self.proyectiles[&id];
        pr.sobre = None;
        pr.pos[1] = if piso.is_finite() { piso } else { y } + STICK_OFFSET;
        pr.normal = [0.0, 1.0, 0.0];
    }

    /// `claymoreTriggered(pr)`: ¿un enemigo del dueño cruzó el sensor desde el tick anterior?
    fn cruzan_la_mina(&self, pr: &Proyectil) -> bool {
        let Some(Puesto::Mina {
            largo, pendiente, ..
        }) = pr.puesto
        else {
            return false;
        };
        let alto = o(pr.cfg.sensor_height.unwrap_or(0.0), 0.3);
        let s = linea_del_sensor(pr.pos, pr.yaw, pendiente, largo, alto);
        let dueno = self.jugadores.get(&pr.dueno);
        let cruza = |t: &&Jugador| {
            if !t.en_juego() || !t.en_tierra() || t.id == pr.dueno {
                return false;
            }
            if dueno.is_some_and(|d| son_aliados(d.ficha(), t.ficha())) {
                return false;
            }
            let c = &t.cuerpo;
            let (mut antes, mut y0) = ([c.x, c.z], c.y);
            let previa = self.antes_del_sensor.as_ref().and_then(|m| m.get(&t.id));
            if let Some(l) =
                previa.filter(|l| js::hypot(&[l[0] - c.x, l[2] - c.z]) <= SENSOR_SWEEP_MAX)
            {
                antes = [l[0], l[2]];
                y0 = js::min(l[1], c.y);
            }
            sensor_cruzado(&s, antes, [c.x, c.z], js::min(y0, c.y), t.alto())
        };
        // Un vehículo cuenta si lleva a algún enemigo
        let con_enemigo = |v: &Vehiculo| {
            let mut gente = v.ocupantes.iter().flatten().filter(|id| **id != pr.dueno);
            gente.any(|id| {
                self.jugadores.get(id).is_some_and(|t| {
                    t.vivo && !dueno.is_some_and(|d| son_aliados(d.ficha(), t.ficha()))
                })
            })
        };
        self.jugadores.values().any(|t| cruza(&t))
            || self.vehiculos.iter().any(|(id, v)| {
                let antes = self.vehiculos_antes_del_sensor.get(id).copied();
                v.sirve() && con_enemigo(v) && carroceria_cruza(&s, v, antes)
            })
    }

    /// `rememberSensorPositions()`: el próximo tick barre el sensor desde aquí. Solo con alguna Claymore plantada.
    pub(crate) fn recordar_para_el_sensor(&mut self) {
        let previas = self.antes_del_sensor.get_or_insert_default();
        for t in self.jugadores.values() {
            previas.insert(t.id.clone(), [t.cuerpo.x, t.cuerpo.y, t.cuerpo.z]);
        }
        if previas.len() > self.jugadores.len() {
            previas.retain(|id, _| self.jugadores.contains_key(id));
        }
        let previas = &mut self.vehiculos_antes_del_sensor;
        for (id, v) in &self.vehiculos {
            previas.insert(id.clone(), [v.cuerpo.x, v.cuerpo.z]);
        }
        if previas.len() > self.vehiculos.len() {
            previas.retain(|id, _| self.vehiculos.contains_key(id));
        }
    }

    /// `handleDetonate(socketId)`: solo el dueño, vivo y con el C4 en la mano desde hace un momento.
    pub(crate) fn apretar_detonador(&mut self, id: &str) {
        let Some(p) = self.jugadores.get_mut(id).filter(|p| p.en_juego()) else {
            return;
        };
        let en_mano = p.lleva.weapon_skins.get(LANZABLE).and_then(explosivo);
        if p.lleva.equipped != LANZABLE || !en_mano.is_some_and(|e| e.remote) {
            return;
        }
        if self.ahora - p.empunada_en < DETONATOR_MIN_EQUIP_MS {
            return;
        }
        p.cortar_gesto();
        self.detonar_cargas_de(id);
    }

    /// `detonateChargesOf(p, now)`
    fn detonar_cargas_de(&mut self, id: &str) {
        let mut n = 0.0;
        for pr in self.proyectiles.values_mut() {
            let carga = matches!(pr.puesto, Some(Puesto::Carga { .. }));
            if carga && pr.dueno == id && pr.estalla == f64::INFINITY {
                pr.estalla = self.ahora + DETONATOR_DELAY_MS + n * DETONATOR_STAGGER_MS;
                pr.detona_bot = None;
                n += 1.0;
            }
        }
        if n > 0.0 {
            self.emitir("explosive_detonator", json!({ "playerId": id }));
        }
    }

    /// `dropUnsupportedCharges(gone)`: el C4 o la Claymore apoyados en algo que ya no está bajan al piso.
    pub(crate) fn soltar_sin_apoyo(&mut self, caido: &[CajaCaida]) {
        let ids: Vec<u64> = self.proyectiles.keys().copied().collect();
        for id in ids {
            let Some(pr) = self.proyectiles.get(&id) else {
                continue;
            };
            let Some(puesto) = pr.puesto else {
                continue;
            };
            if pr.sobre.is_some() || pr.estalla != f64::INFINITY || !junto_a_lo_caido(caido, pr.pos)
            {
                continue;
            }
            // ¿Sigue habiendo superficie detrás? Rayo corto desde la carga hacia donde estaba apoyada
            let (en, n) = (pr.pos, pr.normal);
            let sube = 0.05;
            let alcance = sube + STICK_OFFSET + 0.15;
            let de: V3 = std::array::from_fn(|e| en[e] + n[e] * sube);
            let campo = self.campo.as_mut().expect("sin mapa");
            if campo.rayo_con_normal(de, n.map(|v| -v), alcance).is_some() {
                continue;
            }
            let piso = self.piso_bajo(en[0], en[1] + 0.1, en[2]);
            let mina = matches!(puesto, Puesto::Mina { .. });
            if !piso.is_finite() || piso < -40.0 {
                let pr = self.proyectiles.shift_remove(&id);
                if let Some(pr) = pr.filter(|_| !mina) {
                    self.tras_estallar_carga(&pr.dueno);
                }
                continue;
            }
            let pr = &mut self.proyectiles[&id];
            pr.pos[1] = piso + if mina { 0.0 } else { STICK_OFFSET };
            pr.normal = [0.0, 1.0, 0.0];
            if let Puesto::Mina { armada, .. } = puesto {
                let (en, yaw, tipo) = (pr.pos, pr.yaw, pr.tipo);
                let (largo, pendiente) = self.largo_del_sensor(en, yaw, tipo);
                self.proyectiles[&id].puesto = Some(Puesto::Mina {
                    armada,
                    largo,
                    pendiente,
                });
            }
        }
    }

    /// `afterChargeGone(ownerId)`: sin más C4 puestos ni en la mochila, la ranura pasa al siguiente lanzable.
    pub(crate) fn tras_estallar_carga(&mut self, dueno: &str) {
        let Some(p) = self.jugadores.get(dueno) else {
            return;
        };
        let Some(tipo) = p.lleva.weapon_skins.get(LANZABLE) else {
            return;
        };
        let quedan = p.lleva.throwables.get(tipo).unwrap_or(0.0) > 0.0;
        if !explosivo(tipo).is_some_and(|e| e.remote) || quedan || self.cargas_de(dueno, tipo) > 0 {
            return;
        }
        if let Some(p) = self.jugadores.get_mut(dueno) {
            p.siguiente_lanzable();
        }
    }
}
