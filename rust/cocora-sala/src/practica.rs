//! La Práctica o partida libre: los muñecos de tiro (`server/room/dummies.js`) y la consola, `carro` e `ir`
//! (`handleDevSpawnVehicle` y `handleDevTeleport` de `server/room/vehicles.js`). La partida es la de `royale.rs` sin bots,
//! sin zona y sin gastar munición, curas ni explosivos: cada sitio pregunta por `Sala::practica`.

use crate::jugador::Jugador;
use crate::sala::Sala;
use crate::vehiculos::suelo_de_salida;
use crate::vestibulo::base36;
use cocora_math::js;
use cocora_sim::colision::{nadando_en, o_cero};
use cocora_sim::config_datos::{move_mode, player_state};
use cocora_sim::mapa::MapaFisico;
use cocora_sim::vehiculo::tipo_vehiculo;

/// `PRACTICE_RESERVE_AMMO` y `PRACTICE_OWN_RESERVE`: la munición común y la propia (lanzacohetes, morteros).
pub(crate) const RESERVA_DE_PRACTICA: f64 = 999.0;
pub(crate) const RESERVA_PROPIA_DE_PRACTICA: f64 = 99.0;
/// `DUMMY_ROWS`: a cuántos metros va cada fila de muñecos y cuántos tiene.
const FILAS: [(f64, usize); 7] = [
    (8.0, 3),
    (15.0, 4),
    (25.0, 4),
    (40.0, 5),
    (60.0, 5),
    (90.0, 4),
    (130.0, 3),
];
/// `DUMMY_COUNT`
const CUANTOS: usize = 28;
/// `DUMMY_SPACING`: separación (m) entre los de una fila.
const SEPARACION: f64 = 3.2;
/// `DEV_VEHICLE_MAX`: cuántos vehículos de la consola puede haber a la vez.
const TOPE_DE_CARROS: usize = 10;

/// `dummyLayout(anchor)`: filas atravesadas frente a la mirada.
fn en_filas(ancla: [f64; 2], yaw: f64) -> Vec<[f64; 2]> {
    let (fx, fz) = (js::sin(yaw), js::cos(yaw));
    let (rx, rz) = (fz, -fx);
    let mut out = Vec::with_capacity(CUANTOS);
    for (lejos, n) in FILAS {
        let paso = SEPARACION + lejos * 0.04;
        for i in 0..n {
            let lado = (i as f64 - (n as f64 - 1.0) / 2.0) * paso;
            out.push([
                ancla[0] + fx * lejos + rx * lado,
                ancla[1] + fz * lejos + rz * lado,
            ]);
        }
    }
    out
}

impl Sala {
    /// `scenarioDummySpots(map, anchor)`: en un escenario pequeño, las salidas más cercanas.
    fn en_las_salidas(&self, ancla: [f64; 2]) -> Vec<[f64; 2]> {
        let lejos = |p: &[f64; 2]| js::hypot(&[p[0] - ancla[0], p[1] - ancla[1]]);
        let salidas = self.plano.salidas.iter().map(|s| [s.x, s.z]);
        let mut sitios: Vec<_> = salidas.filter(|p| lejos(p) > 5.0).collect();
        sitios.sort_by(|a, b| lejos(a).total_cmp(&lejos(b)));
        sitios.truncate(CUANTOS);
        sitios
    }

    /// `placePracticeDummies(anchor)`: los crea, o mueve los que ya hay, frente a quien los pide y mirándolo.
    pub(crate) fn poner_munecos(&mut self, ancla: [f64; 2], yaw: f64) {
        let sitios = if self.plano.salidas.is_empty() {
            en_filas(ancla, yaw)
        } else {
            self.en_las_salidas(ancla)
        };
        let hay = self.jugadores.values().enumerate();
        let hay: Vec<usize> = hay.filter(|(_, p)| p.muneco).map(|(k, _)| k).collect();
        for (n, [mut x, mut z]) in sitios.into_iter().enumerate() {
            let k = match hay.get(n) {
                Some(&k) => k,
                None => self.crear_muneco(n),
            };
            let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
            let mut y = mapa.suelo(x, z, None);
            // En el río no: se acerca hasta pisar tierra
            for _ in 0..6 {
                if !nadando_en(mapa, x, y, z) {
                    break;
                }
                (x, z) = ((x + ancla[0]) / 2.0, (z + ancla[1]) / 2.0);
                y = mapa.suelo(x, z, None);
            }
            self.jugadores[k].plantar(x, y, z, js::atan2(ancla[0] - x, ancla[1] - z));
        }
        self.munecos_puestos = true;
    }

    /// `placePracticeDummies(p)`
    pub(crate) fn poner_munecos_ante(&mut self, i: usize) {
        let c = &self.jugadores[i].cuerpo;
        self.poner_munecos([c.x, c.z], o_cero(c.yaw));
    }

    fn crear_muneco(&mut self, n: usize) -> usize {
        let sufijo: String = base36(self.azar.pedir()).chars().skip(2).take(5).collect();
        let id = format!("dummy_{n}_{sufijo}");
        let mut p = self.participante_bot(&id, &format!("Muñeco {}", n + 1));
        p.muneco = true;
        p.ia = None;
        self.jugadores.insert_full(id, p).0
    }

    /// `maybeSpawnPracticeDummies(p)`: aparecen cuando la primera persona pisa tierra.
    pub(crate) fn estrenar_munecos(&mut self, i: usize) {
        let p = &self.jugadores[i];
        if self.practica && !self.munecos_puestos && p.cuerpo.state == player_state::GROUND {
            self.poner_munecos_ante(i);
        }
    }

    /// `handlePracticeDummiesHere(socketId)`
    pub(crate) fn traer_munecos(&mut self, id: &str) {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        let p = &self.jugadores[i];
        if self.practica && !p.es_bot && p.en_tierra() {
            self.poner_munecos_ante(i);
        }
    }

    /// `removePracticeDummies()`
    pub(crate) fn quitar_munecos(&mut self) {
        self.jugadores.retain(|_, p| !p.muneco);
        self.munecos_puestos = false;
    }

    /// `this.practice = false` y `removePracticeDummies()`, al pasar a otro modo o a la sala.
    pub(crate) fn dejar_la_practica(&mut self) {
        self.practica = false;
        self.cerrar_campo();
        self.quitar_munecos();
    }

    /// `handleDevSpawnVehicle(socketId, type, ride)`: uno delante de quien lo pide. Al pasar del tope se va el más viejo
    /// que esté vacío. Como en Node, la lista sigue de una partida a la otra.
    pub(crate) fn pedir_carro(&mut self, id: &str, tipo: &str, montado: bool) {
        let (Some(t), Some(i)) = (tipo_vehiculo(tipo), self.jugadores.get_index_of(id)) else {
            return;
        };
        let p = &self.jugadores[i];
        if !self.practica || p.es_bot || !p.vivo || p.sentado() {
            return;
        }
        let (c, yaw) = (&p.cuerpo, o_cero(p.cuerpo.yaw));
        let lejos = if tipo == "helicopter" { 14.0 } else { 7.0 };
        let en = [c.x + js::sin(yaw) * lejos, c.z + js::cos(yaw) * lejos, yaw];
        while self.carros_pedidos.len() >= TOPE_DE_CARROS {
            let viejo = self.carros_pedidos.remove(0);
            let ocupado = |id: &String| {
                let v = self.vehiculos.get(id);
                v.is_some_and(|v| v.ocupantes.iter().any(Option::is_some))
            };
            if ocupado(&viejo) {
                self.carros_pedidos.push(viejo);
                if self.carros_pedidos.iter().all(ocupado) {
                    return;
                }
                continue;
            }
            self.vehiculos.shift_remove(&viejo);
        }
        let v = self.sacar_vehiculo(t, en);
        let carro = self.vehiculos.get_index(v).expect("recién puesto").0;
        self.carros_pedidos.push(carro.clone());
        let c = &self.jugadores[i].cuerpo;
        if montado && c.state == player_state::GROUND && !c.is_swimming {
            self.sentar(i, v, 0);
        }
    }

    /// `handleDevTeleport(socketId, x, z)`: aparece ahí, sobre el suelo y quieto.
    pub(crate) fn teletransportar(&mut self, id: &str, x: Option<f64>, z: Option<f64>) {
        let (Some(x), Some(z)) = (x, z) else {
            return;
        };
        let p = self.jugadores.get_mut(id);
        let Some(p) = p.filter(|p| self.practica && !p.es_bot && p.en_tierra()) else {
            return;
        };
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let borde = mapa.medio_ancho().unwrap_or(300.0) - 4.0;
        let dentro = |v: f64| js::max(-borde, js::min(borde, v));
        let c = &mut p.cuerpo;
        (c.x, c.z) = (dentro(x), dentro(z));
        c.y = suelo_de_salida(mapa, c.x, c.z) + 0.05;
        (c.vx, c.vy, c.vz) = (0.0, 0.0, 0.0);
        c.is_swimming = false;
        c.is_sliding = false;
    }

    /// `keepItems` y compañía: a esta persona no se le gasta nada.
    pub(crate) fn no_gasta(&self, i: usize) -> bool {
        self.practica && !self.jugadores[i].es_bot
    }
}

impl Jugador {
    /// Lo que `placePracticeDummies` le pone a un muñeco: de pie, quieto y con la vida completa.
    fn plantar(&mut self, x: f64, y: f64, z: f64, yaw: f64) {
        let c = &mut self.cuerpo;
        (c.x, c.y, c.z) = (x, y, z);
        (c.vx, c.vy, c.vz) = (0.0, 0.0, 0.0);
        (c.yaw, c.pitch) = (yaw, 0.0);
        c.state = player_state::GROUND;
        c.on_ground = true;
        c.move_mode = move_mode::IDLE;
        c.is_swimming = false;
        self.pico_caida = y;
        self.vivo = true;
        self.mirando = false;
        self.hp = self.hp_max;
    }
}
