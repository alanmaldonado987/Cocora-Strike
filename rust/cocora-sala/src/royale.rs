//! Battle Royale (`startGame` de `server/room/lobby.js` y `checkWinCondition` y `finishMatch` de `combat.js`): todos
//! contra todos hasta que queda uno. En los escenarios pequeños se empieza en tierra; en el Valle y el Gran Malecón, en el avión.

use crate::avion::Cabina;
use crate::combate::Dano;
use crate::jugador::{Jugador, MUNICION_INICIAL};
use crate::paquetes::Paquetes;
use crate::sala::{Fase, NoEntra, Sala};
use crate::tormenta::Tormenta;
use crate::vestibulo::{limpiar_mapa, MAX_BOTS};
use cocora_map::escenarios::base::Salida;
use cocora_map::escenarios::IdEscenario;
use cocora_math::{js, Mulberry32};
use cocora_rules::grupos::{Inventario, Mapa};
use cocora_sim::config_datos::{move_mode, player_state, swim_config};
use cocora_sim::mapa::MapaFisico;
use serde_json::{json, Value};
use std::cmp::Ordering;

/// Cuántos bots rellenan con `autoFillBots` si la sala no pidió ninguno.
const BOTS_DE_RELLENO: f64 = 6.0;

/// `shuffled(list, rng)`
fn barajadas(lista: &[Salida], azar: &mut Mulberry32) -> Vec<Salida> {
    let mut out = lista.to_vec();
    for i in (1..out.len()).rev() {
        out.swap(i, js::floor(azar.next_f64() * (i + 1) as f64) as usize);
    }
    out
}

impl Sala {
    /// `lobbyChosenMapId()`: el mapa elegido para los modos que no son Resurgimiento.
    pub fn mapa_elegido(&self) -> &'static str {
        if IdEscenario::desde(self.mapa_siguiente).is_some() {
            self.mapa_de_sala
        } else {
            self.mapa_siguiente
        }
    }

    /// El mapa de un `start_game` que no es de Resurgimiento: el que pide o, si no viene, el elegido en la sala.
    pub(crate) fn mapa_pedido(&self, opciones: &Value) -> &'static str {
        let pedido = opciones["mapId"].as_str().filter(|s| !s.is_empty());
        pedido.map_or(self.mapa_elegido(), limpiar_mapa)
    }

    /// `startGame(opts)` desde que ya se sabe que es un Battle Royale y en qué mapa.
    pub(crate) fn empezar_royale(&mut self, opciones: &Value) -> Result<(), NoEntra> {
        self.borrar_partida();
        self.practica = opciones["practice"] == true;
        self.quitar_munecos();
        self.elegir_nivel_bots(&opciones["botDifficulty"]);
        self.elegir_avion(&opciones["aircraftType"]);
        if self.practica {
            self.pedir_bots(0.0);
        } else if let Some(n) = opciones["botCount"].as_f64() {
            self.pedir_bots(n);
        } else if opciones["autoFillBots"] == true {
            let deseados = self.bots_deseados;
            let deseados = if deseados == 0.0 {
                BOTS_DE_RELLENO
            } else {
                deseados
            };
            self.ajustar_bots(js::max(1.0, deseados));
        }
        if self.jugadores.len() < 2 && !self.practica {
            self.crear_bot(MAX_BOTS);
        }

        self.armar_mapa()?;
        self.paquetes = Paquetes::de(self.practica);
        // El mismo generador sigue toda la partida: baraja los sitios y elige el centro de cada fase de la zona
        self.azar_partida = Mulberry32::new(js::to_uint32(self.seed + 77.0));
        if self.plano.salidas.is_empty() {
            self.empezar_en_avion();
            self.avisar_inicio();
            return Ok(());
        }
        let sitios = barajadas(&self.plano.salidas, &mut self.azar_partida);
        let azar = &mut self.azar_partida;
        self.tormenta = Tormenta::inicial(&self.plano.zona, || azar.next_f64());
        self.sin_explosivos();
        self.sin_drones();
        self.sacar_vehiculos();
        self.botin_inicial();
        for i in 0..self.jugadores.len() {
            self.poner_en_tierra(i, sitios[i % sitios.len()]);
            self.jugadores[i].empezar_royale(self.practica);
        }
        self.avisar_inicio();
        Ok(())
    }

    /// La parte de `startGame` de un mapa con avión: todos salen sentados en él.
    fn empezar_en_avion(&mut self) {
        let mut azar = self.azar_partida.clone();
        let avion = self.crear_avion(&mut azar, None);
        self.tormenta = Tormenta::inicial(&self.plano.zona, || azar.next_f64());
        self.sin_explosivos();
        self.sin_drones();
        self.reponer_puentes();
        self.sacar_vehiculos();
        self.botin_inicial();
        self.poblar_fauna(&mut azar);
        for (i, p) in self.jugadores.values_mut().enumerate() {
            p.abordar(&avion, i as f64);
            p.empezar_royale(self.practica);
            if let Some(ia) = &mut p.ia {
                ia.salta_en = 1.6 + azar.next_f64() * (avion.dura * 0.75);
            }
        }
        self.azar_partida = azar;
        self.avion = Some(avion);
    }

    /// `placeOnGround(p, spot)`
    fn poner_en_tierra(&mut self, i: usize, sitio: Salida) {
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let y = mapa.suelo(sitio.x, sitio.z, None);
        let p = &mut self.jugadores[i];
        p.pasos.callado = None;
        p.pasos.resincronia = 0.0;
        let c = &mut p.cuerpo;
        (c.x, c.y, c.z) = (sitio.x, y, sitio.z);
        (c.vx, c.vy, c.vz) = (0.0, 0.0, 0.0);
        (c.yaw, c.pitch) = (sitio.yaw, 0.0);
        c.state = player_state::GROUND;
        c.on_ground = true;
        c.is_sliding = false;
        c.is_crouching = false;
        c.is_prone = false;
        c.is_vaulting = false;
        c.move_mode = move_mode::IDLE;
        c.air_peak_y = y;
        p.pico_caida = y;
        p.cabina = Cabina::default();
    }

    /// `updateStorm(dt)`: cierra la zona y, cada segundo, daña a quien quedó afuera.
    pub(crate) fn avanzar_tormenta(&mut self, dt: f64) {
        if self.practica && !self.tormenta_de_campo {
            return; // la zona ni se cierra ni daña
        }
        if self.tormenta.ya_cayeron != Some(true) {
            // El reloj no corre hasta que todos aterrizan
            let en_el_aire = |p: &Jugador| {
                let estado = p.cuerpo.state;
                p.vivo
                    && (estado == player_state::PLANE
                        || estado == player_state::SKYDIVING
                        || estado == player_state::PARACHUTING)
            };
            let abajo = !self.jugadores.values().any(en_el_aire);
            self.tormenta.ya_cayeron = Some(abajo);
            if !abajo {
                return;
            }
        }
        let zona = &self.plano.zona;
        let azar = &mut self.azar_partida;
        self.tormenta.avanzar(dt, azar, zona);

        self.dano_tormenta += dt;
        while self.dano_tormenta >= 1.0 {
            self.dano_tormenta -= 1.0;
            let t = self.tormenta;
            let dano = js::max(1.0, js::round(t.dps));
            for i in 0..self.jugadores.len() {
                let p = &self.jugadores[i];
                if !p.en_juego() || p.cuerpo.state == player_state::PLANE {
                    continue;
                }
                let lejos = js::hypot(&[p.cuerpo.x - t.centro[0], p.cuerpo.z - t.centro[1]]);
                if lejos > t.radio {
                    self.danar(i, dano, Dano::de("storm"));
                }
            }
        }
    }

    /// `checkWinCondition()`: queda uno, o ya no queda ninguna persona.
    pub(crate) fn revisar_ganador(&mut self) {
        if self.fase != Fase::Jugando {
            return;
        }
        if self.en_zombis() {
            self.revisar_derrota();
            return;
        }
        if self.partida.is_some() {
            self.revisar_ronda();
            return;
        }
        if self.campo_de_pruebas {
            return; // no se acaba: quien cae reaparece
        }
        let mut vivos = (0..self.jugadores.len()).filter(|&i| self.jugadores[i].sigue_vivo());
        let primero = vivos.next();
        // En la Práctica se acaba cuando no queda nadie
        let acabo = if self.practica {
            primero.is_none()
        } else {
            vivos.next().is_none()
        };
        if acabo {
            self.terminar_royale(primero);
        } else {
            self.terminar_sin_personas();
        }
    }

    /// Lo que hace `endMatchIfNoHumans` en Battle Royale: sin personas en pie gana el bot vivo con más bajas.
    pub(crate) fn terminar_si_solo_hay_bots(&mut self) {
        if self.personas_en_partida().any(|p| p.vivo) {
            return;
        }
        let mut gana: Option<usize> = None;
        for (i, p) in self.jugadores.values().enumerate() {
            if p.sigue_vivo() && gana.is_none_or(|g| p.bajas > self.jugadores[g].bajas) {
                gana = Some(i);
            }
        }
        self.terminar_royale(gana);
    }

    /// `finishMatch(winner)`
    fn terminar_royale(&mut self, gana: Option<usize>) {
        if let Some(g) = gana {
            self.jugadores[g].puesto = 1.0;
        }
        let puesto = |i: usize, p: &Jugador| match p.puesto {
            _ if Some(i) == gana => 1.0,
            _ if p.vivo => 2.0,
            0.0 => 99.0,
            n => n,
        };
        let jugaron = self.jugadores.values().enumerate();
        let mut filas: Vec<(f64, &Jugador)> = jugaron
            .filter(|(_, p)| !p.mirando && !p.muneco)
            .map(|(i, p)| (puesto(i, p), p))
            .collect();
        filas.sort_by(|(pa, a), (pb, b)| {
            let orden = (pa, -a.bajas).partial_cmp(&(pb, -b.bajas));
            orden.unwrap_or(Ordering::Equal)
        });
        let filas: Vec<Value> = filas
            .into_iter()
            .map(|(puesto, p)| {
                json!({
                    "id": p.id,
                    "name": p.nombre,
                    "isBot": p.es_bot,
                    "kills": p.bajas,
                    "placement": puesto,
                })
            })
            .collect();
        let g = gana.map(|g| &self.jugadores[g]);
        self.anunciar_final(json!({
            "winnerId": g.map(|p| &p.id),
            "winnerName": g.map_or("Nadie", |p| &p.nombre),
            "winnerKills": g.map_or(0.0, |p| p.bajas),
            "ranking": filas,
        }));
    }
}

impl Jugador {
    /// `resetForMatch(p)`, y lo que `startGame` le borra a un bot. `fullArsenal` no se toca: en Node tampoco, así que
    /// quien viene de un Resurgimiento con «Arsenal completo» sigue sin tope de armas.
    pub(crate) fn empezar_royale(&mut self, practica: bool) {
        self.vivo = true;
        self.mirando = false;
        self.se_fue = false;
        self.hp = 100.0;
        self.hp_max = 100.0;
        self.blindaje = 0.0;
        self.bajas = 0.0;
        self.puesto = 0.0;
        self.alertado_por = None;
        self.alertado_hasta = 0.0;
        self.aliento = swim_config::MAX_BREATH;
        self.cuerpo.is_swimming = false;
        self.ahogo = 0.0;
        self.aturdido_hasta = 0.0;
        self.fuego.acumulado = 0.0;
        self.fuego.hasta = 0.0;
        self.accesorios.clear();
        self.bebidas.clear();
        self.efecto = None;
        let l = &mut self.lleva;
        l.equipped = "fists";
        l.armas = Inventario::default();
        l.throwables = Mapa::default();
        l.shield = 0.0;
        l.reserve_ammo = MUNICION_INICIAL;
        l.medkits = 0.0;
        l.bandages = 1.0;
        if let Some(skins) = self.skins_elegidas.as_ref().filter(|_| !self.es_bot) {
            l.weapon_skins = skins.clone();
        }
        self.recuperar_el_filo();
        if practica {
            self.dar_arsenal();
        }
        self.cura_hasta = 0.0;
        self.cura = None;
        self.fin_de_cura = None;
        self.recarga_hasta = 0.0;
        self.recarga_arma = None;
        if let Some(ia) = &mut self.ia {
            ia.empezar_royale();
        }
    }
}
