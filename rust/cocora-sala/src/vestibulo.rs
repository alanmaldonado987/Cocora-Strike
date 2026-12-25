//! La sala de espera (`server/room/lobby.js` y `mapLoad.js`): quién entra y sale, el anfitrión, los bots de relleno, el
//! mapa elegido y la vuelta de la partida.

use crate::bots::Memoria;
use crate::equipos::Tipo;
use crate::jugador::{cortar, Gesto, Jugador};
use crate::plano::Plano;
use crate::sala::{sortear_semilla, EsperaMapa, Fase, NoEntra, Sala};
use cocora_map::escenarios::IdEscenario;
use cocora_math::js;
use cocora_rayos::Campo;
use cocora_rules::datos::{
    AVIONES, NIVELES_BOT, PARACAIDAS, PERSONAJES, PERSONAJES_DE_BOTS, VARIANTES,
};
use cocora_rules::equipos::son_aliados;
use cocora_rules::grupos::Mapa;
use cocora_sim::config_datos::player_state;
use cocora_sim::mapa::MapaJugable;
use indexmap::IndexSet;
use serde_json::{json, Value};

/// `BOT_NAMES`
const BOT_NAMES: [&str; 8] = [
    "Don Juancho",
    "Arriero_Quindio",
    "ChapoleraPro",
    "CaciqueCalarca",
    "Yipao_Turbo",
    "SalentoSniper",
    "PalmaDeCera",
    "CafeteroRex",
];
pub(crate) const MAX_BOTS: usize = 8;
/// `LOBBY_CHAT_KEEP`
const LOBBY_CHAT_KEEP: usize = 40;
/// `MAP_LOAD_WAIT_MS`
const MAP_LOAD_WAIT_MS: f64 = 60_000.0;

/// `sanitizeMapId(id)`
pub fn limpiar_mapa(id: &str) -> &'static str {
    match id {
        "malecon_rio" => "malecon_rio",
        "malecon_sur" => "malecon_sur",
        "malecon_central" | "malecon" => "malecon_central",
        "malecon_norte" => "malecon_norte",
        "pueblo_atomico" => "pueblo_atomico",
        "carguero" => "carguero",
        _ => "cocora",
    }
}

/// ¿Este mapa se juega aquí? El Valle, el Gran Malecón y los escenarios pequeños; los sectores sueltos del Malecón, no.
fn se_arma(mapa: &str) -> bool {
    matches!(mapa, "cocora" | "malecon_rio") || IdEscenario::desde(mapa).is_some()
}

impl Sala {
    /// `isHost(socketId)`
    pub fn es_anfitrion(&self, id: &str) -> bool {
        !id.is_empty() && self.anfitrion.as_deref() == Some(id)
    }

    /// `addHumanPlayer(socket, nickname)`
    pub(crate) fn entrar(&mut self, id: &str, nombre: &str) {
        if let Some(p) = self.jugadores.get_mut(id) {
            let nuevo = cortar(nombre.trim(), 16);
            if !nuevo.is_empty() {
                p.nombre = nuevo;
            }
            self.dar_la_bienvenida(id, false);
            self.avisar_sala();
            return;
        }
        let mut p = self.participante(id, nombre, false);
        if !self
            .anfitrion
            .as_ref()
            .is_some_and(|h| self.jugadores.contains_key(h))
        {
            self.anfitrion = Some(id.to_string());
        }
        if self.fase == Fase::Jugando {
            p.vivo = false;
            p.mirando = true;
            p.cuerpo.state = player_state::SPECTATING;
            (p.cuerpo.x, p.cuerpo.y, p.cuerpo.z) = (56.0, 58.0, 4.0);
            self.jugadores.insert(id.to_string(), p);
            self.pedir_clave(id);
            self.contar_a_quien_mira(id);
        } else {
            self.jugadores.insert(id.to_string(), p);
            self.cubrir_anfitrion();
            self.ajustar_bots(self.bots_deseados);
        }
        self.dar_la_bienvenida(id, false);
        self.contar_la_charla(id);
        self.avisar_sala();
    }

    /// `createFreshParticipant(id, name, isBot)`: con el color que sigue.
    fn participante(&mut self, id: &str, nombre: &str, es_bot: bool) -> Jugador {
        let mut p = Jugador::nuevo(id, nombre, es_bot);
        p.color = self.siguiente_color % 8.0;
        self.siguiente_color += 1.0;
        p
    }

    /// `lobby_joined`: su id y en qué va la sala. La ficha para volver (`resumeToken`) la pone la red.
    fn dar_la_bienvenida(&mut self, id: &str, volvio: bool) {
        let mut datos = json!({ "selfId": id, "phase": self.fase.id() });
        if volvio {
            datos["resumed"] = json!(true);
        }
        self.emitir_a(id, "lobby_joined", datos);
    }

    /// `lobby_chat_history`
    fn contar_la_charla(&mut self, id: &str) {
        if !self.charla.is_empty() {
            let datos = json!({ "messages": self.charla });
            self.emitir_a(id, "lobby_chat_history", datos);
        }
    }

    /// `resumeHumanPlayer(socket, playerId)`: volvió la red.
    pub(crate) fn volver(&mut self, id: &str) {
        if !self.jugadores.contains_key(id) {
            return;
        }
        self.ausentar(id, false);
        self.dar_la_bienvenida(id, true);
        if self.fase == Fase::Jugando {
            self.volver_a_la_partida(id);
        } else if let Some(fin) = self
            .ultimo_final
            .clone()
            .filter(|_| self.fase == Fase::Terminada)
        {
            self.emitir_a(id, "game_over", fin);
        }
        self.contar_la_charla(id);
        self.avisar_sala();
    }

    fn volver_a_la_partida(&mut self, id: &str) {
        let Some(p) = self.jugadores.get_mut(id) else {
            return;
        };
        p.privado = None; // lo privado, otra vez
        p.pasos.cola.clear();
        p.pasos.ultimo = 0.0;
        p.pasos.callado = Some(0.0);
        p.pasos.resincronia = 0.0;
        let juega = p.en_juego();
        self.pedir_clave(id);
        if juega {
            self.mandar_lo_privado(false);
        }
        self.contar_a_quien_vuelve(id);
        if let Some(i) = self.jugadores.get_index_of(id) {
            self.contar_drones(i, None);
        }
    }

    /// `setPlayerAway(playerId, isAway)`
    pub(crate) fn ausentar(&mut self, id: &str, ausente: bool) {
        let Some(p) = self.jugadores.get_mut(id) else {
            return;
        };
        p.ausente = ausente;
        p.pasos.cola.clear(); // desde aquí lo mueven los pasos neutros
        if !ausente && self.anfitrion_ausente.as_deref() == Some(id) {
            self.anfitrion = self.anfitrion_ausente.take();
        } else if self.fase != Fase::Jugando && self.cubrir_anfitrion() && ausente {
            self.avisar_sala();
        }
    }

    /// `coverAwayHost()`: si el anfitrión no está, manda otra persona hasta que vuelva. ¿Cambió?
    pub(crate) fn cubrir_anfitrion(&mut self) -> bool {
        let falta = self
            .anfitrion
            .as_ref()
            .and_then(|h| self.jugadores.get(h))
            .is_some_and(|p| p.ausente);
        if !falta {
            return false;
        }
        let Some(presente) = self.jugadores.values().find(|p| !p.es_bot && !p.ausente) else {
            return false;
        };
        let nuevo = Some(presente.id.clone());
        let anterior = std::mem::replace(&mut self.anfitrion, nuevo);
        if self.anfitrion_ausente.is_none() {
            self.anfitrion_ausente = anterior;
        }
        true
    }

    /// `reassignHost()`
    fn otro_anfitrion(&mut self) {
        let personas = || self.jugadores.values().filter(|p| !p.es_bot);
        self.anfitrion = personas()
            .find(|p| !p.ausente)
            .or_else(|| personas().next())
            .map(|p| p.id.clone());
    }

    /// `transferHost(byId, targetId)`
    pub(crate) fn pasar_anfitrion(&mut self, de: &str, a: &str) {
        let sirve = self
            .jugadores
            .get(a)
            .is_some_and(|p| !p.es_bot && !p.ausente);
        if self.es_anfitrion(de) && sirve && a != de {
            self.anfitrion = Some(a.to_string());
            self.anfitrion_ausente = None;
            self.avisar_sala();
        }
    }

    fn ids_de_bots(&self) -> Vec<String> {
        let bots = self.jugadores.values().filter(|p| p.es_bot);
        bots.map(|p| p.id.clone()).collect()
    }

    /// `syncLobbyBotsCount(targetBots)`
    pub(crate) fn ajustar_bots(&mut self, cuantos: f64) {
        if self.fase != Fase::Sala {
            return;
        }
        let cuantos = js::max(0.0, js::min(MAX_BOTS as f64, cuantos)) as usize;
        let hay = self.ids_de_bots();
        for _ in hay.len()..cuantos {
            self.crear_bot(MAX_BOTS);
        }
        for id in hay.iter().skip(cuantos) {
            self.jugadores.shift_remove(id);
        }
    }

    /// `_spawnOneBot()`: un bot, si no hay ya `tope`. Devuelve su puesto en la sala.
    pub(crate) fn crear_bot(&mut self, tope: usize) -> Option<usize> {
        if self.ids_de_bots().len() >= tope {
            return None;
        }
        let libres: Vec<&str> = BOT_NAMES
            .into_iter()
            .filter(|n| !self.jugadores.values().any(|p| p.nombre == *n))
            .collect();
        let nombre = if libres.is_empty() {
            format!("Bot_{}", js::floor(10.0 + self.azar.pedir() * 89.0))
        } else {
            libres[self.azar.indice(libres.len())].to_string()
        };
        let sufijo: String = base36(self.azar.pedir()).chars().skip(2).take(5).collect();
        let id = format!("bot_{}_{sufijo}", self.ahora);
        let p = self.participante_bot(&id, &nombre);
        Some(self.jugadores.insert_full(id, p).0)
    }

    /// `createFreshParticipant(id, name, true)`: su apariencia y su memoria, al azar.
    pub(crate) fn participante_bot(&mut self, id: &str, nombre: &str) -> Jugador {
        let mut p = self.participante(id, nombre, true);
        for (ranura, variantes) in VARIANTES {
            let v = variantes[self.azar.indice(variantes.len())];
            p.lleva.weapon_skins.poner(ranura, v);
        }
        p.personaje = PERSONAJES_DE_BOTS[self.azar.indice(PERSONAJES_DE_BOTS.len())];
        let elegibles = &PARACAIDAS[1..]; // sin `auto`
        p.paracaidas = elegibles[self.azar.indice(elegibles.len())];
        self.azar.pedir(); // jumpDelay: a pie no se salta de ningún avión
        p.ia = Some(Box::new(Memoria::nueva(
            &mut self.azar,
            self.siguiente_desfase,
        )));
        self.siguiente_desfase += 1;
        p
    }

    /// `addBot()`
    pub(crate) fn agregar_bot(&mut self) {
        if self.fase == Fase::Sala {
            self.crear_bot(MAX_BOTS);
            self.bots_deseados = self.ids_de_bots().len() as f64;
            self.avisar_sala();
        }
    }

    /// `clearBots()`
    pub(crate) fn quitar_bots(&mut self) {
        if self.fase == Fase::Sala {
            self.jugadores.retain(|_, p| !p.es_bot);
            self.bots_deseados = 0.0;
            self.avisar_sala();
        }
    }

    /// `botDifficulty = id`, si ese nivel existe.
    pub(crate) fn elegir_nivel_bots(&mut self, id: &Value) {
        let id = id.as_str().unwrap_or("");
        if let Some((_, nivel)) = NIVELES_BOT.iter().find(|(k, _)| *k == id) {
            self.nivel_bots = nivel;
        }
    }

    /// `desiredBotCount = n`, y los que falten o sobren en la sala.
    pub(crate) fn pedir_bots(&mut self, n: f64) {
        self.bots_deseados = js::max(0.0, js::min(MAX_BOTS as f64, js::round(n)));
        self.ajustar_bots(self.bots_deseados);
    }

    /// `aircraftPreference = id`, si ese avión existe.
    pub(crate) fn elegir_avion(&mut self, id: &Value) {
        let id = id.as_str();
        if let Some(avion) = AVIONES.into_iter().find(|a| Some(*a) == id) {
            self.avion_elegido = avion;
        }
    }

    /// `configureBots(cfg)`
    pub(crate) fn configurar_bots(&mut self, cfg: &Value) {
        if self.fase != Fase::Sala {
            return;
        }
        if let Some(n) = cfg["botCount"].as_f64() {
            self.pedir_bots(n);
        }
        self.elegir_nivel_bots(&cfg["botDifficulty"]);
        self.elegir_avion(&cfg["aircraftType"]);
        if let Some(id) = cfg["mapId"].as_str().filter(|s| !s.is_empty()) {
            let id = limpiar_mapa(id);
            self.mapa_de_sala = id;
            if IdEscenario::desde(id).is_some() {
                self.config_resurgimiento.map_id = id;
                self.config_carrera.map_id = id;
            }
            self.mapa_siguiente = id;
        }
        self.elegir_cielo(cfg);
        self.avisar_sala();
    }

    /// `timeOfDay` y `cloudiness` de `configureBots` y `startGame`, si vienen.
    fn elegir_cielo(&mut self, opciones: &Value) {
        let pide = |k: &str| opciones[k].as_str().filter(|s| !s.is_empty());
        if let Some(t) = pide("timeOfDay") {
            self.de_noche = t == "night";
        }
        if let Some(c) = pide("cloudiness") {
            self.nubosidad = match c {
                "clear" => "clear",
                "partly" => "partly",
                "cloudy" => "cloudy",
                _ => "auto",
            };
        }
    }

    /// `setTimeOfDay(mode)`: solo el anfitrión, o cualquiera en Práctica.
    pub(crate) fn poner_la_hora(&mut self, id: &str, modo: Option<&str>) {
        if self.es_anfitrion(id) || self.practica {
            self.de_noche = modo == Some("night");
            let datos = json!({ "timeOfDay": self.hora() });
            self.emitir("time_of_day_changed", datos);
            if self.fase == Fase::Sala {
                self.avisar_sala();
            }
        }
    }

    /// `setWeaponSkins(socketId, skins)`
    pub(crate) fn elegir_skins(&mut self, id: &str, skins: &Value) {
        let Some(p) = self.jugadores.get_mut(id).filter(|p| !p.es_bot) else {
            return;
        };
        let mut m = Mapa::default();
        for (arma, variante) in skins.as_object().into_iter().flatten() {
            let fila = VARIANTES.iter().find(|(k, _)| k == arma);
            let hallada = fila.and_then(|&(k, vs)| {
                let v = vs.iter().find(|v| variante.as_str() == Some(v))?;
                Some((k, *v))
            });
            if let Some((k, v)) = hallada {
                m.poner(k, v);
            }
        }
        p.lleva.weapon_skins = m.clone();
        // En la Práctica se prueban modelos: no cambia lo elegido en la armería
        if !(self.practica && self.fase == Fase::Jugando) {
            p.skins_elegidas = Some(m);
        }
        if self.fase == Fase::Sala {
            self.avisar_sala();
        }
    }

    /// `setLoadout(socketId, loadout, level)`: el personaje y el paracaídas, ya del catálogo.
    pub(crate) fn elegir_equipo(&mut self, id: &str, equipo: &Value, nivel: Option<f64>) {
        let Some(p) = self.jugadores.get_mut(id).filter(|p| !p.es_bot) else {
            return;
        };
        if !equipo.is_object() {
            return;
        }
        let del_catalogo = |catalogo: &[&'static str], v: &Value| {
            let hallado = catalogo.iter().find(|id| v.as_str() == Some(id));
            hallado.copied().unwrap_or("auto")
        };
        p.personaje = del_catalogo(&PERSONAJES, &equipo["character"]);
        p.paracaidas = del_catalogo(&PARACAIDAS, &equipo["parachute"]);
        if let Some(n) = nivel {
            p.nivel = if n == 0.0 { 1.0 } else { n };
        }
        if self.fase == Fase::Sala {
            self.avisar_sala();
        }
    }

    /// `handleLobbyChat(socketId, text)`
    pub(crate) fn hablar(&mut self, id: &str, texto: &str) {
        let Some(p) = self.jugadores.get(id).filter(|p| !p.es_bot) else {
            return;
        };
        if texto.is_empty() {
            return;
        }
        self.mensajes += 1.0;
        let mut msg = json!({
            "id": format!("m{}", self.mensajes),
            "from": p.id,
            "name": p.nombre,
            "team": p.bando.map(|b| b.id()),
            "text": texto,
            "t": self.ahora,
        });
        let en_equipo = self.fase == Fase::Jugando
            && self.partida.is_some()
            && p.bando.is_some()
            && !p.mirando
            && !p.se_fue;
        if en_equipo {
            msg["scope"] = json!("team");
            let quienes: Vec<String> = self
                .jugadores
                .values()
                .filter(|o| !o.es_bot && (o.id == p.id || son_aliados(p.ficha(), o.ficha())))
                .map(|o| o.id.clone())
                .collect();
            for quien in quienes {
                self.emitir_a(&quien, "lobby_chat_message", msg.clone());
            }
            return;
        }
        self.charla.push(msg.clone());
        if self.charla.len() > LOBBY_CHAT_KEEP {
            self.charla.remove(0);
        }
        self.emitir("lobby_chat_message", msg);
    }

    /// `removePlayer(socketId)`
    pub(crate) fn quitar(&mut self, id: &str) -> Result<(), NoEntra> {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return Ok(());
        };
        let jugaba = self.fase == Fase::Jugando && self.jugadores[i].en_juego();
        if self.jugadores[i].sentado() {
            self.bajar(i, true);
        }
        let (_, p) = self.jugadores.shift_remove_index(i).expect("estaba");
        self.recordar_atacante(&p);
        if self.anfitrion_ausente.as_deref() == Some(id) {
            self.anfitrion_ausente = None;
        }
        if self.anfitrion.as_deref() == Some(id) {
            self.otro_anfitrion();
        }
        if jugaba {
            self.emitir(
                "player_eliminated",
                json!({
                    "victimId": p.id,
                    "victimName": p.nombre,
                    "killerName": "Desconexión",
                    "reason": "disconnect",
                }),
            );
            self.revisar_ganador();
        }
        if self.jugadores.values().any(|p| !p.es_bot) {
            self.terminar_sin_personas();
            self.volver_si_nadie_mira();
            self.avisar_sala();
        } else {
            self.a_la_sala(true);
        }
        Ok(())
    }

    /// `matchHumans()`: las personas que juegan la partida, vivas o no.
    pub(crate) fn personas_en_partida(&self) -> impl Iterator<Item = &Jugador> {
        self.jugadores.values().filter(|p| !p.es_bot && !p.mirando)
    }

    /// `endMatchIfNoHumans()`
    pub(crate) fn terminar_sin_personas(&mut self) {
        if self.fase != Fase::Jugando {
            return;
        }
        let Some(partida) = &self.partida else {
            self.terminar_si_solo_hay_bots();
            return;
        };
        if self.personas_en_partida().any(|p| !p.se_fue) {
            return;
        }
        match partida.tipo {
            Tipo::Equipos(_) => self.terminar_equipos(),
            Tipo::Resurgimiento => self.terminar_resurgimiento(),
            Tipo::Carrera(_) => self.terminar_carrera(None),
        }
    }

    /// `returnToLobbyIfUnwatched()`
    pub(crate) fn volver_si_nadie_mira(&mut self) {
        if self.fase == Fase::Terminada && self.personas_en_partida().all(|p| p.se_fue) {
            self.a_la_sala(false);
        }
    }

    /// `setNextMapId(mapId)`
    pub(crate) fn poner_mapa_siguiente(&mut self, id: &'static str) {
        if id == self.mapa_siguiente {
            return;
        }
        let es_escenario = |id: &str| IdEscenario::desde(id).is_some();
        if es_escenario(id) && !es_escenario(self.mapa_siguiente) {
            self.mapa_de_sala = self.mapa_siguiente;
        }
        self.mapa_siguiente = id;
        if self.fase == Fase::Sala {
            self.avisar_sala();
        }
    }

    /// El mapa y la semilla de la próxima partida, para que la red los arme antes, con su malla: el elegido en la sala o,
    /// si ese no se juega aquí, el de Resurgimiento.
    pub fn proximo_mapa(&self) -> (&'static str, f64) {
        let elegido = self.mapa_elegido();
        let juega = if se_arma(elegido) {
            elegido
        } else {
            self.config_resurgimiento.map_id
        };
        (juega, self.semilla_siguiente)
    }

    /// ¿Esta sala sabe jugar lo que se pide en `start_game`? todo menos el campo de pruebas, que sigue
    /// en Node.
    pub fn se_juega(&self, opciones: &Value) -> bool {
        let pide = |k: &str| opciones[k] == true;
        if pide("testField") {
            return false;
        }
        if pide("resurgence") || pide("gunGame") {
            return true;
        }
        se_arma(self.mapa_pedido(opciones))
    }

    /// `startGame(opts)`
    pub(crate) fn empezar(&mut self, opciones: &Value) -> Result<(), NoEntra> {
        if self.fase == Fase::Jugando {
            return Ok(());
        }
        if !self.se_juega(opciones) {
            let motivo = "el campo de pruebas o ese mapa";
            return Err(NoEntra(motivo.into()));
        }
        self.elegir_cielo(opciones);
        for p in self.jugadores.values_mut() {
            p.gesto = Gesto::default(); // los bailes de la sala no siguen en la partida
        }
        if opciones["resurgence"] == true {
            self.borrar_partida();
            return self.empezar_resurgimiento();
        }
        if opciones["gunGame"] == true {
            self.borrar_partida();
            return self.empezar_carrera();
        }
        let mapa = self.mapa_pedido(opciones);
        if opciones["mapId"].as_str().is_some_and(|s| !s.is_empty()) {
            self.mapa_de_sala = mapa;
        }
        self.poner_mapa_siguiente(mapa);
        if opciones["teams"] == true {
            return self.empezar_equipos();
        }
        self.empezar_royale(opciones)
    }

    /// `beginMatchMap()`
    pub(crate) fn armar_mapa(&mut self) -> Result<(), NoEntra> {
        self.fase = Fase::Jugando;
        self.dano_tormenta = 0.0;
        self.seed = self.semilla_siguiente;
        self.map_id = self.mapa_siguiente;
        let mapa = (self.map_id, self.seed);
        let listo = self.campo_listo.take().filter(|(de, _)| *de == mapa);
        let campo = match listo {
            Some((_, campo)) => Some(campo),
            None => MapaJugable::generar(mapa.0, mapa.1).map(Campo::de_mapa),
        };
        let campo = campo.ok_or_else(|| NoEntra(format!("el mapa {}", self.map_id)))?;
        self.plano = Plano::de(&campo.mapa);
        self.campo = Some(campo);
        self.navegacion = None;
        self.multitud = None;
        self.avion = None;
        self.fauna.clear();
        self.vehiculos.clear();
        self.siguiente_vehiculo = 1;
        self.reponer_puertas();
        self.preparar_malecon();
        self.espera_mapa = Some(EsperaMapa {
            esperando: IndexSet::new(),
            hasta: self.ahora + MAP_LOAD_WAIT_MS,
        });
        Ok(())
    }

    /// `handleMapLoading(socketId)`
    pub(crate) fn armando_mapa(&mut self, id: &str) {
        let juega = self
            .jugadores
            .get(id)
            .is_some_and(|p| !p.es_bot && !p.mirando);
        if let Some(e) = &mut self.espera_mapa {
            if juega && self.ahora <= e.hasta {
                e.esperando.insert(id.to_string());
            }
        }
    }

    /// `handleMapReady(socketId)`
    pub(crate) fn mapa_listo(&mut self, id: &str) {
        if let Some(e) = &mut self.espera_mapa {
            e.esperando.shift_remove(id);
        }
    }

    /// `mapLoadHolding(now)`: la partida espera a quien arma el mapa.
    pub(crate) fn esperando_mapa(&mut self) -> bool {
        let Some(e) = &mut self.espera_mapa else {
            return false;
        };
        if self.ahora > e.hasta {
            self.espera_mapa = None;
            return false;
        }
        e.esperando.retain(|id| self.jugadores.contains_key(id));
        !e.esperando.is_empty()
    }

    /// `announceGameOver(result)`
    pub(crate) fn anunciar_final(&mut self, mut resultado: Value) {
        self.fase = Fase::Terminada;
        self.terminada_en = self.ahora;
        resultado["matchId"] = json!(self.numero_partida);
        resultado["endedAt"] = json!(self.ahora);
        self.ultimo_final = Some(resultado.clone());
        if self.cubrir_anfitrion() {
            self.avisar_sala();
        }
        self.emitir("game_over", resultado);
    }

    /// `resetToLobby(removeBots)`
    pub(crate) fn a_la_sala(&mut self, sin_bots: bool) {
        self.fase = Fase::Sala;
        self.espera_mapa = None;
        self.borrar_partida();
        self.dejar_la_practica();
        self.semilla_siguiente = sortear_semilla(&mut self.azar);
        self.botin.clear();
        self.avion = None;
        self.fauna.clear();
        self.vehiculos.clear();
        if sin_bots {
            self.jugadores.retain(|_, p| !p.es_bot);
        }
        for p in self.jugadores.values_mut() {
            p.gesto = Gesto::default(); // un baile de la partida no sigue en la sala
            p.vivo = true;
            p.mirando = false;
            p.se_fue = false;
            p.hp = 100.0;
            p.hp_max = 100.0;
            p.blindaje = 0.0;
            p.lleva.shield = 0.0;
            p.bajas = 0.0;
            p.cuerpo.is_sliding = false;
            p.cuerpo.is_crouching = false;
            p.cuerpo.is_prone = false;
            p.cuerpo.state = player_state::LOBBY;
        }
        if !sin_bots {
            self.ajustar_bots(self.bots_deseados);
        }
        self.cubrir_anfitrion();
        self.avisar_sala();
        self.emitir("returned_to_lobby", Value::Null);
    }
}

const CIFRAS: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";

/// `x.toString(36)` de un número de [0, 1): `DoubleToRadixCString` de V8.
pub(crate) fn base36(x: f64) -> String {
    let mut fraccion = x;
    let siguiente = f64::from_bits(x.to_bits() + 1);
    let mut delta = f64::max(0.5 * (siguiente - x), f64::from_bits(1));
    let mut cifras: Vec<usize> = Vec::new();
    let mut entero = '0';
    if fraccion >= delta {
        loop {
            fraccion *= 36.0;
            delta *= 36.0;
            let cifra = fraccion as usize;
            cifras.push(cifra);
            fraccion -= cifra as f64;
            let sube = fraccion > 0.5 || (fraccion == 0.5 && cifra & 1 == 1);
            if sube && fraccion + delta > 1.0 {
                // Redondea hacia arriba y arrastra la que llevamos
                loop {
                    match cifras.pop() {
                        None => {
                            entero = '1';
                            break;
                        }
                        Some(c) if c + 1 < 36 => {
                            cifras.push(c + 1);
                            break;
                        }
                        Some(_) => {}
                    }
                }
                break;
            }
            if fraccion < delta {
                break;
            }
        }
    }
    let mut s = String::from(entero);
    if !cifras.is_empty() {
        s.push('.');
        s.extend(cifras.into_iter().map(|c| char::from(CIFRAS[c])));
    }
    s
}

#[cfg(test)]
mod pruebas {
    use super::base36;

    #[test]
    fn base36_como_node() {
        for (x, texto) in [
            (0.123456789, "0.4fzzzxjylrx"),
            (0.5, "0.i"),
            (0.9999999999, "0.zzzzzzs5w"),
            (0.0001, "0.004nym8equapq"),
            (0.7315068493150685, "0.qc16lw92nv9"),
            (0.03, "0.12voha2vohac"),
            (0.0, "0"),
        ] {
            assert_eq!(base36(x), texto);
        }
    }
}
