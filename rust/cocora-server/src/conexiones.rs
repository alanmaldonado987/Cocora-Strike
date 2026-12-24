//! Quién es quién (`server/connections.js`): qué conexión es de qué jugador, qué pasa cuando se corta y a quién va cada
//! aviso de la sala. Corre entero en el hilo de la sala (`ritmo`).
//!
//! - Un jugador no es un socket. Su id es el del primer socket con el que entró y no cambia; al volver de un corte con
//!   otro, ese pasa a ser el suyo. Así la partida no se entera del cambio.
//! - Si la red se cae, el cuerpo sigue en la partida durante la gracia, y quien vuelve con su ficha lo recupera. Vale
//!   también si el servidor todavía no notó el corte: el socket viejo se cierra. Un cierre a propósito no se espera.
//! - Los avisos de la sala van solo a quien entró, no a cualquier conexión abierta.

use crate::envio::Sobre;
use crate::fichas::Fichas;
use crate::limpieza::{Destino, Mensaje};
use crate::mallas::{Malla, Mapa};
use crate::red::{Compuerta, Turno};
use cocora_sala::grabacion::Grabador;
use cocora_sala::sala::Fase;
use cocora_sala::{Aviso, Para, Sala};
use serde_json::{json, Value};
use socketioxide::extract::SocketRef;
use socketioxide::socket::Sid;
use std::collections::HashMap;
use std::net::IpAddr;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::sync::mpsc::Sender;
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::oneshot;

/// Cuánto se espera a que cierre la conexión un cliente que se echó.
const PLAZO_DE_CIERRE: Duration = Duration::from_secs(2);

/// Lo que el hilo de la sala recibe, en el orden en que llegó.
pub enum Orden {
    /// Se abrió una conexión.
    Llega(Box<Conexion>),
    /// Un mensaje ya limpio y dentro de su límite.
    Mensaje(Sid, &'static Mensaje, Value),
    /// Se cerró: `corte` si fue la red y no a propósito.
    Cierra {
        cual: Sid,
        corte: bool,
    },
    Malla(Malla),
    /// Es la hora de un tick.
    Hora,
    /// Cómo va la sala, para `/health` y `/api/next-seed`.
    Pregunta(oneshot::Sender<Value>),
    /// Cerrar la grabación y terminar. Contesta con su archivo.
    Parar(oneshot::Sender<Option<PathBuf>>),
}

/// Una conexión abierta, haya entrado o no.
pub struct Conexion {
    pub socket: SocketRef,
    pub compuerta: Compuerta,
    pub ip: Option<IpAddr>,
    /// `socket.data.playerId`
    jugador: Option<String>,
    /// `socket.data.unconfirmed`: volvió, y aún no se sabe si recibió la ficha nueva.
    sin_confirmar: bool,
}

impl Conexion {
    pub fn nueva(socket: SocketRef, compuerta: Compuerta, ip: Option<IpAddr>) -> Conexion {
        Conexion {
            socket,
            compuerta,
            ip,
            jugador: None,
            sin_confirmar: false,
        }
    }

    fn mandar(&self, nombre: &str, sobre: &Sobre) {
        // Falla si ya se cerró o si su cola está llena; en ese caso perdió algo y el diferencial no le sirve
        if self.socket.emit(nombre, sobre).is_err() {
            self.compuerta.pedir_clave();
        }
    }

    /// `kicked` y a la calle.
    fn echar(&mut self, motivo: Value) {
        self.jugador = None;
        self.mandar("kicked", &Sobre::suelto(motivo));
        // Cerrar ya la conexión tiraría lo que aún espera en su cola, y con eso el motivo. El cliente cierra al recibir
        // la despedida; si no lo hace, se le cierra
        let socket = self.socket.clone();
        if socket.clone().disconnect().is_err() {
            socket.close_connection(); // cola llena: el motivo tampoco cupo
            return;
        }
        tokio::spawn(async move {
            tokio::time::sleep(PLAZO_DE_CIERRE).await;
            socket.close_connection();
        });
    }
}

/// Las opciones de `attachConnections`.
pub struct Reglas {
    /// `maxHumans`
    pub personas: usize,
    /// `graceMs` y `graceLobbyMs`: cuánto se espera a quien perdió la red, en la partida y en la sala.
    pub gracia: Duration,
    pub gracia_sala: Duration,
    /// `tokenOverlapMs`
    pub relevo_ficha: Duration,
    /// `networkInfo()`
    pub red: Value,
    /// `LOG_CONNECTIONS`: escribir en la consola quién entra y quién sale.
    pub anotar: bool,
}

pub struct Conexiones {
    sala: Sala,
    reglas: Reglas,
    abiertas: HashMap<Sid, Conexion>,
    /// `socketOf`: la conexión de ahora de cada jugador.
    de_jugador: HashMap<String, Sid>,
    /// `away`: a quién se espera y hasta cuándo.
    ausentes: HashMap<String, Instant>,
    fichas: Fichas,
    /// La ficha que va en el próximo `lobby_joined`. La sala no la conoce, y así tampoco queda en la grabación.
    ficha_nueva: Option<String>,
    taller: Sender<Mapa>,
    /// La malla que se está construyendo y la que espera a su partida.
    pedida: Option<Mapa>,
    malla: Option<Malla>,
    grabador: Option<Grabador>,
    /// Cuántas veces se contestó que ese modo no se juega: hace único el id del mensaje.
    negativas: u32,
}

/// `Date.now()`
pub fn reloj() -> f64 {
    let desde = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
    desde.map_or(0.0, |d| d.as_millis() as f64)
}

impl Conexiones {
    pub fn nuevas(
        sala: Sala,
        reglas: Reglas,
        taller: Sender<Mapa>,
        grabador: Option<Grabador>,
    ) -> Conexiones {
        let mut c = Conexiones {
            sala,
            fichas: Fichas::nuevas(reglas.relevo_ficha),
            reglas,
            abiertas: HashMap::new(),
            de_jugador: HashMap::new(),
            ausentes: HashMap::new(),
            ficha_nueva: None,
            taller,
            pedida: None,
            malla: None,
            grabador,
            negativas: 0,
        };
        c.pedir_malla();
        c
    }

    pub fn atender(&mut self, orden: Orden) {
        match orden {
            Orden::Llega(c) => self.llegar(*c),
            Orden::Mensaje(de, que, datos) => self.mensaje(de, que, &datos),
            Orden::Cierra { cual, corte } => self.cerrarse(cual, corte),
            Orden::Malla(malla) => {
                if self.pedida == Some(malla.mapa) {
                    self.pedida = None;
                }
                self.malla = Some(malla);
            }
            Orden::Hora | Orden::Pregunta(_) | Orden::Parar(_) => {} // de `ritmo`
        }
    }

    /// `io.on('connection')`
    fn llegar(&mut self, c: Conexion) {
        c.mandar("network_info", &Sobre::suelto(self.reglas.red.clone()));
        // Solo a quien se conecta: los demás ya lo tienen
        c.mandar("lobby_state", &Sobre::suelto(self.sala.estado_de_sala()));
        self.abiertas.insert(c.socket.id, c);
    }

    fn mensaje(&mut self, de: Sid, que: &'static Mensaje, datos: &Value) {
        if que.ev == "join_lobby" {
            self.entrar(de, datos);
            return;
        }
        let Some(c) = self.abiertas.get_mut(&de) else {
            return;
        };
        let Some(id) = c.jugador.clone() else {
            return;
        };
        if std::mem::take(&mut c.sin_confirmar) {
            // El cliente no manda nada de juego hasta recibir su ficha: la recibió
            self.fichas.confirmar(&id);
        }
        match que.destino {
            Destino::Conexion => self.expulsar(&id, datos["targetId"].as_str().unwrap_or("")),
            Destino::Anfitrion if que.ev == "start_game" && self.no_se_juega(&id, datos) => {
                self.negar_modo(de);
            }
            Destino::Juego | Destino::Anfitrion => self.aplicar(que.ev, &id, datos),
        }
    }

    /// `room.input(ev, id, data, …)`: se graba, se aplica y salen sus avisos.
    fn aplicar(&mut self, ev: &str, id: &str, datos: &Value) {
        let ahora = reloj();
        if let Some(g) = &self.grabador {
            g.entrada(ev, id, datos, ahora);
        }
        let sala = &mut self.sala;
        proteger(ev, || {
            if let Err(e) = sala.entrada(ev, Some(id), datos, ahora) {
                panic!("[{ev}] la sala de Rust no cubre {e}");
            }
        });
        self.repartir();
        self.pedir_malla();
    }

    /// `C2S.JOIN_LOBBY`
    fn entrar(&mut self, de: Sid, datos: &Value) {
        let Some(c) = self.abiertas.get(&de) else {
            return;
        };
        let con_nombre = json!({ "name": datos["name"] });
        if let Some(id) = c.jugador.clone() {
            if self.sala.jugadores.contains_key(&id) {
                self.aplicar("op:join", &id, &con_nombre); // apodo nuevo: el mismo jugador
                return;
            }
        }
        if let Some(ficha) = datos["resume"].as_str() {
            if self.volver(de, ficha) {
                return;
            }
        }
        let personas = self.sala.jugadores.values().filter(|p| !p.es_bot).count();
        if personas >= self.reglas.personas {
            let motivo = json!({ "reason": "full", "max": self.reglas.personas });
            self.echar(de, motivo);
            return;
        }
        let id = de.to_string();
        self.atar(de, &id);
        self.ficha_nueva = Some(self.fichas.emitir(&id, None, Instant::now()));
        self.aplicar("op:join", &id, &con_nombre);
        self.anotar("entra", &id, self.ip(de));
    }

    /// `resume(socket, token)`: vuelve a su jugador con la ficha.
    fn volver(&mut self, de: Sid, ficha: &str) -> bool {
        let ahora = Instant::now();
        let Some(id) = self.fichas.jugador_de(ficha, ahora).map(str::to_string) else {
            return false;
        };
        if !self.sala.jugadores.contains_key(&id) {
            return false;
        }
        self.ausentes.remove(&id);
        let vieja = self.de_jugador.get(&id).copied();
        self.atar(de, &id);
        if let Some(vieja) = vieja.filter(|v| *v != de) {
            // Aún no se había notado el corte, o es otra pestaña: manda la nueva
            self.echar(vieja, json!({ "reason": "replaced" }));
        }
        if let Some(c) = self.abiertas.get_mut(&de) {
            c.sin_confirmar = true;
        }
        self.ficha_nueva = Some(self.fichas.emitir(&id, Some(ficha), ahora));
        self.aplicar("op:resume", &id, &json!({}));
        self.anotar("vuelve", &id, self.ip(de));
        true
    }

    /// `bind(socket, playerId)`
    fn atar(&mut self, de: Sid, id: &str) {
        if let Some(c) = self.abiertas.get_mut(&de) {
            c.jugador = Some(id.to_string());
        }
        self.de_jugador.insert(id.to_string(), de);
    }

    fn echar(&mut self, cual: Sid, motivo: Value) {
        if let Some(c) = self.abiertas.get_mut(&cual) {
            c.echar(motivo);
        }
    }

    /// `C2S.KICK_PLAYER`, con `canKick(byId, targetId)`.
    fn expulsar(&mut self, por: &str, a_quien: &str) {
        let es_persona = self
            .sala
            .jugadores
            .get(a_quien)
            .is_some_and(|p| !p.es_bot && a_quien != por);
        if !es_persona || !self.sala.es_anfitrion(por) {
            return;
        }
        let nombre = self.sala.jugadores.get(por).map(|p| p.nombre.clone());
        let nombre = nombre.filter(|n| !n.is_empty());
        let conexion = self.de_jugador.get(a_quien).copied();
        self.quitar(a_quien);
        if let Some(cual) = conexion {
            self.echar(
                cual,
                json!({ "by": nombre.as_deref().unwrap_or("El anfitrión") }),
            );
        }
    }

    /// `removePlayer(playerId)`
    fn quitar(&mut self, id: &str) {
        self.ausentes.remove(id);
        self.de_jugador.remove(id);
        self.fichas.revocar(id);
        self.aplicar("op:remove", id, &Value::Null);
    }

    /// `socket.on('disconnect')`
    fn cerrarse(&mut self, cual: Sid, corte: bool) {
        let Some(c) = self.abiertas.remove(&cual) else {
            return;
        };
        let Some(id) = c.jugador else {
            return; // no llegó a entrar, o se la echó y su jugador ya no es suyo
        };
        if !corte || !self.sala.jugadores.contains_key(&id) {
            self.anotar("sale", &id, c.ip);
            self.quitar(&id);
            return;
        }
        self.anotar("se cortó", &id, c.ip);
        // Su jugador se queda (y si era el anfitrión en la sala, manda otro mientras tanto)
        self.de_jugador.remove(&id);
        self.aplicar("op:away", &id, &Value::Null);
        let gracia = if self.sala.fase == Fase::Sala {
            self.reglas.gracia_sala
        } else {
            self.reglas.gracia
        };
        self.ausentes.insert(id, Instant::now() + gracia);
    }

    /// Un tick: antes, quien no volvió a tiempo sale, la malla llega y se mira a quién no se le manda.
    pub fn tick(&mut self, hora: f64, manda: bool) {
        let ahora = Instant::now();
        let vencidos = self.ausentes.iter().filter(|(_, hasta)| ahora >= **hasta);
        let vencidos: Vec<String> = vencidos.map(|(id, _)| id.clone()).collect();
        for id in vencidos {
            self.quitar(&id);
        }
        self.entregar_malla();
        if manda && self.sala.fase == Fase::Jugando {
            self.mirar_compuertas();
        }
        let sala = &mut self.sala;
        proteger("tick", || sala.tick(reloj(), Some(hora), manda));
        if let Some(g) = &mut self.grabador {
            g.tick(&self.sala, hora, manda);
        }
        self.repartir();
        self.pedir_malla();
    }

    /// `sendGate.split(…)`
    fn mirar_compuertas(&mut self) {
        for (id, cual) in &self.de_jugador {
            match self.abiertas.get(cual).map(|c| c.compuerta.turno()) {
                Some(Turno::Saltar) => {
                    self.sala.sin_tick.insert(id.clone());
                }
                Some(Turno::FotogramaClave) => self.sala.pedir_clave(id),
                Some(Turno::Diferencial) | None => {}
            }
        }
    }

    /// `navService.request(seed, mapId)`: la malla de la partida que viene se construye desde que se conoce su mapa.
    fn pedir_malla(&mut self) {
        let mapa = match self.sala.fase {
            Fase::Sala => self.sala.escenario_siguiente(),
            Fase::Jugando if self.sala.navegacion.is_none() => (self.sala.map_id, self.sala.seed),
            Fase::Jugando | Fase::Terminada => return,
        };
        let lista = self.malla.as_ref().is_some_and(|m| m.mapa == mapa);
        if !lista && self.pedida != Some(mapa) {
            self.pedida = Some(mapa);
            self.taller.send(mapa).ok(); // sin taller los bots esquivan como mientras se construye
        }
    }

    /// La malla entra entre dos ticks, y solo si es de la partida que se juega.
    fn entregar_malla(&mut self) {
        let s = &mut self.sala;
        if s.fase == Fase::Jugando && s.navegacion.is_none() {
            let suya = |m: &mut Malla| m.mapa == (s.map_id, s.seed);
            if let Some(malla) = self.malla.take_if(suya) {
                s.navegacion = malla.navegacion;
            }
        }
    }

    /// Los avisos de la sala, a la red.
    fn repartir(&mut self) {
        for mut aviso in self.sala.sacar_avisos() {
            if aviso.nombre == "lobby_joined" {
                if let Some(ficha) = self.ficha_nueva.take() {
                    aviso.datos["resumeToken"] = json!(ficha);
                }
            }
            self.mandar(aviso);
        }
    }

    fn mandar(&self, aviso: Aviso) {
        let nombre = aviso.nombre;
        let para = aviso.para.clone();
        let sobre = Sobre::de(aviso);
        let a = |cual: &Sid| {
            if let Some(c) = self.abiertas.get(cual) {
                c.mandar(nombre, &sobre);
            }
        };
        match para {
            Para::Todos => self.de_jugador.values().for_each(a),
            Para::Uno(id) => self.de_jugador.get(&id).into_iter().for_each(a),
            Para::Estos(ids) => {
                let suyas = ids.iter().filter_map(|id| self.de_jugador.get(id));
                suyas.for_each(a);
            }
            Para::Menos(ids) => {
                let otros = self.de_jugador.iter().filter(|(id, _)| !ids.contains(id));
                otros.map(|(_, cual)| cual).for_each(a);
            }
        }
    }

    /// ¿Pide empezar un modo que este servidor no tiene? Se mira antes de tocar la sala.
    fn no_se_juega(&self, id: &str, opciones: &Value) -> bool {
        self.sala.fase != Fase::Jugando
            && self.sala.es_anfitrion(id)
            && (opciones["resurgence"] != true || opciones["testField"] == true)
    }

    fn negar_modo(&mut self, a: Sid) {
        self.negativas += 1;
        if let Some(c) = self.abiertas.get(&a) {
            let aviso = json!({
                "id": format!("srv{}", self.negativas),
                "from": null,
                "name": "Servidor",
                "team": null,
                "text": "Este servidor de prueba (Rust) solo juega Resurgimiento. Elige ese modo para empezar.",
                "t": reloj(),
            });
            c.mandar("lobby_chat_message", &Sobre::suelto(aviso));
        }
    }

    /// Lo que se ve por HTTP.
    pub fn estado(&self) -> Value {
        let s = self.sala.estado_de_sala();
        json!({
            "phase": s["phase"], "players": self.sala.jugadores.len(), "botDifficulty": s["botDifficulty"],
            "seed": s["nextSeed"], "mapId": s["nextMapId"], "timeOfDay": s["timeOfDay"], "cloudiness": s["cloudiness"],
        })
    }

    pub fn cerrar(self) -> Option<PathBuf> {
        self.grabador.and_then(Grabador::cerrar)
    }

    fn ip(&self, cual: Sid) -> Option<IpAddr> {
        self.abiertas.get(&cual).and_then(|c| c.ip)
    }

    /// `onJoin` y `onLeave` de `server/index.js`.
    fn anotar(&self, que: &str, id: &str, ip: Option<IpAddr>) {
        if self.reglas.anotar {
            let nombre = self.sala.jugadores.get(id).map_or(id, |p| &p.nombre);
            let ip = ip.map(|ip| format!(" ({ip})")).unwrap_or_default();
            println!("[sala] {que} {nombre}{ip}");
        }
    }
}

/// Como en Node (`guardedHandler`, `logTickError`), un error en un mensaje o en un tick se registra y la partida sigue. El
/// detalle lo escribe el propio pánico.
fn proteger(que: &str, hacer: impl FnOnce()) {
    if catch_unwind(AssertUnwindSafe(hacer)).is_err() {
        eprintln!("[{que}] error en la sala (la partida continúa)");
    }
}
