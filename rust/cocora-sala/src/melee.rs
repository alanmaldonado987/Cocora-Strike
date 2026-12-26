//! Cuerpo a cuerpo que no es el golpe suelto (`server/room/melee.js`): guardar el arma blanca para ir a puños, lanzarla
//! y su vuelo hasta que da en alguien o cae, y el empujón del remate. Los números están en `cocora_rules::melee`; la
//! cadena de tres golpes se aplica al disparar (`Sala::tirar`).

use crate::balas::v3_json;
use crate::combate::{rayo_a_cilindro, Atacante, Dano};
use crate::jugador::{Jugador, Punto};
use crate::sala::{Fase, Sala, TICK_DT};
use cocora_math::js;
use cocora_rules::arma::Zona;
use cocora_rules::datos::fall_damage_config::SAFE_FALL_HEIGHT;
use cocora_rules::datos::{melee_throw as lanzar, MELEE_HANDS, PERFIL_PUNOS};
use cocora_rules::equipos::son_aliados;
use cocora_rules::grupos::variante_de_fabrica;
use cocora_rules::melee::{a_punos, dano_lanzada, lanzada_en, velocidad_lanzada, Cadena};
use cocora_rules::rayos::{raycast_voxels, V3};
use cocora_sim::cobertura::parte_asomada;
use cocora_sim::colision::deslizar;
use cocora_sim::config_datos::{movement_config, player_state, PLAYER_HEIGHT, PLAYER_RADIUS};
use cocora_sim::mapa::MapaFisico;
use serde_json::{json, Value};

/// `SHEATHE_MS`: lo que tarda en estar listo el puño o la hoja al guardarla o sacarla.
const GUARDAR_MS: f64 = 260.0;
/// Lo que debe pasar desde el último golpe para poder lanzarla.
const TRAS_UN_GOLPE_MS: f64 = 200.0;
/// Cuánto busca un bot a quien le lanzó el arma.
const ALERTA_POR_GOLPE_MS: f64 = 6000.0;
/// Por debajo de esta rapidez (m/s), el empujado ya se detuvo.
const QUIETO_MS: f64 = 0.4;

/// Un arma blanca en el aire (una entrada de `room.thrownBlades`).
#[derive(Clone, Debug)]
pub struct Cuchilla {
    pub id: String,
    pub dueno: String,
    pub variante: &'static str,
    pub desde: V3,
    pub vel: V3,
    nacio: f64,
    /// `t`: segundos en el aire.
    pub t: f64,
    /// `px`, `py` y `pz`: dónde iba en el tick anterior. Empieza en los ojos, para no cruzar una pared pegada.
    antes: V3,
}

/// En qué dio (`hit` de `melee_landed`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DioEn {
    Cuerpo,
    Mundo,
}

fn filo_de_fabrica() -> &'static str {
    variante_de_fabrica("fists").expect("DEFAULT_WEAPON_SKINS.fists")
}

impl Jugador {
    /// `isUnarmed(p.weaponSkins)`
    pub(crate) fn a_punos(&self) -> bool {
        a_punos(self.lleva.weapon_skins.get("fists"))
    }

    /// `restoreMeleeBlade(p)`: partida o ronda nueva, quien iba a puños vuelve a tener su arma blanca.
    pub(crate) fn recuperar_el_filo(&mut self) {
        self.cadena.paso = None;
        if self.a_punos() {
            let elegida = { self.skins_elegidas.as_ref() }.and_then(|m| m.get("fists"));
            let filo = self.guardada.or(elegida).filter(|&f| !a_punos(Some(f)));
            let filo = filo.unwrap_or_else(filo_de_fabrica);
            self.lleva.weapon_skins.poner("fists", filo);
        }
        self.guardada = None;
    }
}

impl Sala {
    /// `handleMeleeHands(socketId, hands)`: guarda el arma blanca o la vuelve a sacar. `punos` es lo que pide el cliente,
    /// no un cambio: repetido no hace nada.
    pub(crate) fn ir_a_punos(&mut self, id: &str, punos: bool) {
        let (ahora, jugando) = (self.ahora, self.fase == Fase::Jugando);
        let Some(p) = self.jugadores.get_mut(id).filter(|p| p.vivo && jugando) else {
            return;
        };
        if punos == p.a_punos() {
            return;
        }
        let skins = &mut p.lleva.weapon_skins;
        if punos {
            p.guardada = Some(skins.get("fists").unwrap_or_else(filo_de_fabrica));
            skins.poner("fists", MELEE_HANDS);
        } else {
            let Some(filo) = p.guardada.take() else {
                return; // la lanzó: no hay qué sacar hasta recoger una
            };
            skins.poner("fists", filo);
        }
        p.cadena.paso = None;
        if p.lleva.equipped == "fists" {
            p.arma_lista = ahora + GUARDAR_MS;
        }
    }

    /// `handleThrowMelee(socketId, payload)`: quien la lanza queda a puños hasta recoger esa u otra.
    pub(crate) fn lanzar_el_filo(&mut self, id: &str, datos: &Value) {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        let (p, ahora) = (&self.jugadores[i], self.ahora);
        if self.fase != Fase::Jugando || !p.en_tierra() || p.abatido.is_some() {
            return;
        }
        if p.cuerpo.is_swimming || p.lleva.equipped != "fists" || p.a_punos() {
            return;
        }
        let dir = &datos["dir"];
        let ejes = [&dir["x"], &dir["y"], &dir["z"]].map(Value::as_f64);
        let [Some(x), Some(y), Some(z)] = ejes else {
            return;
        };
        if ahora < p.arma_lista || ahora - p.reloj.last_shot_at < TRAS_UN_GOLPE_MS {
            return;
        }
        self.jugadores[i].cortar_gesto();
        self.cancelar_cura(i);
        self.dejar_de_reanimar(i);

        let p = &mut self.jugadores[i];
        let dir = p.hacia_el_frente([x, y, z]);
        let c = &p.cuerpo;
        let mut ojos = [c.x, c.y + p.ojos(), c.z];
        if let Some(asoma) = parte_asomada(c) {
            ojos[0] += asoma.dx;
            ojos[2] += asoma.dz;
        }
        let variante = p.lleva.weapon_skins.get("fists");
        let variante = variante.unwrap_or_else(filo_de_fabrica);
        let vel = velocidad_lanzada(dir, c.vx, c.vz);
        let desde = [
            ojos[0] + dir[0] * 0.4,
            ojos[1] + dir[1] * 0.4 - 0.08,
            ojos[2] + dir[2] * 0.4,
        ];
        p.lleva.weapon_skins.poner("fists", MELEE_HANDS);
        p.guardada = None;
        p.cadena = Cadena::default();
        // Los puños esperan lo que tarda el gesto de lanzar
        p.reloj.last_shot_at = ahora + lanzar::RECOVER_MS - PERFIL_PUNOS.steps[0].recover_ms;

        self.siguiente_filo += 1;
        let id_filo = format!("blade_{}", self.siguiente_filo);
        let aviso = json!({
            "id": id_filo,
            "playerId": id,
            "variant": variante,
            "x": desde[0], "y": desde[1], "z": desde[2],
            "vx": vel[0], "vy": vel[1], "vz": vel[2],
        });
        let filo = Cuchilla {
            id: id_filo.clone(),
            dueno: id.to_string(),
            variante,
            desde,
            vel,
            nacio: ahora,
            t: 0.0,
            antes: ojos,
        };
        self.filos.insert(id_filo, filo);
        self.emitir("melee_thrown", aviso);
    }

    /// `knockBack(target, from, speed)`: aleja a `i` de quien le dio. A una persona se le suma a su velocidad, y la física
    /// la desplaza y la frena; a los bots y muñecos los mueve `avanzar_empujados`.
    pub(crate) fn empujar(&mut self, i: usize, de: &Atacante, rapidez: f64) {
        let yaw = { self.jugadores.get(&de.id) }.map_or(0.0, |p| p.cuerpo.yaw);
        let t = &mut self.jugadores[i];
        let c = &t.cuerpo;
        let suelto = t.en_tierra() && t.abatido.is_none();
        let subido = c.riding_attraction.is_some() || t.en_carrusel;
        if !suelto || c.is_swimming || c.is_prone || c.is_vaulting || subido {
            return;
        }
        let (mut nx, mut nz) = (c.x - de.x, c.z - de.z);
        let mut d = js::hypot(&[nx, nz]);
        if d < 0.05 {
            (nx, nz, d) = (js::sin(yaw), js::cos(yaw), 1.0);
        }
        nx /= d;
        nz /= d;
        if t.es_bot {
            let id = t.id.clone();
            self.empujados.insert(id, [nx * rapidez, nz * rapidez]);
        } else {
            t.cuerpo.vx += nx * rapidez;
            t.cuerpo.vz += nz * rapidez;
        }
    }

    /// `updateKnockbacks(dt)`: se deslizan frenando como una persona, sin cruzar paredes ni caer por un borde.
    pub(crate) fn avanzar_empujados(&mut self) {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let jugadores = &mut self.jugadores;
        self.empujados.retain(|id, vel| {
            let rapidez = js::hypot(&*vel);
            let sigue = |t: &&mut Jugador| t.en_tierra() && t.abatido.is_none();
            let Some(t) = jugadores.get_mut(id).filter(sigue) else {
                return false;
            };
            if rapidez < QUIETO_MS {
                return false;
            }
            let c = &mut t.cuerpo;
            let (x, z) = (c.x + vel[0] * TICK_DT, c.z + vel[1] * TICK_DT);
            if c.y - mapa.piso_bajo(x, c.y + 0.5, z) > SAFE_FALL_HEIGHT {
                return false;
            }
            (c.x, c.z) = deslizar(mapa, x, c.y, z, PLAYER_RADIUS, PLAYER_HEIGHT);
            // La misma fricción que frena a una persona
            let frena = js::max(rapidez, movement_config::STOP_SPEED)
                * movement_config::GROUND_FRICTION
                * TICK_DT;
            let queda = js::max(0.0, rapidez - frena) / rapidez;
            *vel = vel.map(|v| v * queda);
            true
        });
    }

    /// `updateThrownBlades(dt, now)`: avanzan por su parábola y se prueba el tramo recorrido.
    pub(crate) fn avanzar_filos(&mut self) {
        let ids: Vec<String> = self.filos.keys().cloned().collect();
        for id in ids {
            let b = &mut self.filos[&id];
            b.t += TICK_DT;
            let en = lanzada_en(b.desde, b.vel, b.t);
            let tramo: V3 = std::array::from_fn(|e| en[e] - b.antes[e]);
            let largo = js::hypot(&tramo);
            let dir = tramo.map(|v| v / largo);
            let b = b.clone();
            if largo > 1e-6 && self.probar_tramo(&b, dir, largo) {
                self.filos.shift_remove(&id);
                continue;
            }
            self.filos[&id].antes = en;
            if self.ahora - b.nacio > lanzar::MAX_LIFE_MS {
                self.dejar_el_filo(&b, en, dir, DioEn::Mundo);
                self.filos.shift_remove(&id);
            }
        }
    }

    /// `sweepThrownBlade(b, o, d, len, now)`: contra el mapa, la gente y la fauna. Si da en algo, lo hiere y el arma queda
    /// en el suelo.
    fn probar_tramo(&mut self, b: &Cuchilla, d: V3, largo: f64) -> bool {
        let o = b.antes;
        let mundo = raycast_voxels(&self.campo.as_ref().expect("sin mapa").vista(), o, d, largo);
        let mut mejor = if mundo.hit { mundo.dist } else { largo };
        let mut persona = None;
        for (i, p) in self.jugadores.values().enumerate() {
            let en_avion = p.cuerpo.state == player_state::PLANE;
            if p.id == b.dueno || !p.en_juego() || en_avion || self.va_protegido(p) {
                continue;
            }
            let da = p.donde_le_da(o, d, mejor, None, lanzar::REACH);
            if let Some(g) = da.filter(|g| g.dist < mejor) {
                mejor = g.dist;
                persona = Some((i, g.zona));
            }
        }
        let mut animal = None;
        for (id, a) in self.fauna.iter().filter(|(_, a)| a.vivo) {
            let e = a.especie;
            let (radio, alto) = (e.radius + lanzar::REACH, e.height + 0.12);
            let da = rayo_a_cilindro(o, d, a.punto(), radio, alto, mejor);
            if let Some(dist) = da.filter(|&dist| dist < mejor) {
                mejor = dist;
                persona = None;
                animal = Some(id.clone());
            }
        }
        let en_alguien = persona.is_some() || animal.is_some();
        if !en_alguien && !mundo.hit {
            return false;
        }
        let en: V3 = std::array::from_fn(|e| o[e] + d[e] * mejor);
        let dano = dano_lanzada(Some(b.variante));
        let quien = self.jugadores.get(&b.dueno).map(Atacante::es);
        if let Some((i, zona)) = persona {
            let cabeza = zona == Zona::Cabeza;
            let t = &mut self.jugadores[i];
            if let Some(q) =
                { quien.as_ref() }.filter(|q| t.es_bot && !son_aliados(t.ficha(), q.ficha()))
            {
                t.alertado_por = Some(q.id.clone());
                t.alertado_hasta = self.ahora + ALERTA_POR_GOLPE_MS;
            }
            let golpe = Dano {
                atacante: quien,
                a_la_cabeza: cabeza,
                punto: Some(Punto::en(en)),
                zona: Some(zona),
                ..Dano::de("fists")
            };
            let mult = if cabeza { lanzar::HEADSHOT_MULT } else { 1.0 };
            self.danar(i, js::round(dano * mult), golpe);
        } else if let Some(id) = animal {
            self.danar_animal(&id, dano, quien.as_ref(), en);
        }
        let dio = if en_alguien {
            DioEn::Cuerpo
        } else {
            DioEn::Mundo
        };
        self.dejar_el_filo(b, en, d, dio);
        true
    }

    /// `landThrownBlade(b, x, y, z, d, hit)`: queda en el suelo como botín, para quien la recoja.
    fn dejar_el_filo(&mut self, b: &Cuchilla, en: V3, d: V3, dio: DioEn) {
        // Un paso atrás del impacto: que no quede dentro de la pared ni del cuerpo
        let (x, z) = (en[0] - d[0] * 0.35, en[2] - d[2] * 0.35);
        let (sitio, plano) = self.sitio_seguro(x, en[1], z);
        let objeto = self.crear_objeto("melee", sitio, plano, Some(b.variante));
        objeto.lanzada_por = Some(b.dueno.clone());
        let (botin, objeto) = (objeto.id.clone(), objeto.json());
        let mut datos = v3_json(en);
        datos["id"] = json!(b.id);
        (datos["dx"], datos["dy"], datos["dz"]) = (json!(d[0]), json!(d[1]), json!(d[2]));
        datos["hit"] = json!(if dio == DioEn::Cuerpo {
            "body"
        } else {
            "world"
        });
        datos["lootId"] = json!(botin);
        self.emitir("melee_landed", datos);
        self.emitir("loot_spawned", json!({ "items": [objeto] }));
    }
}
