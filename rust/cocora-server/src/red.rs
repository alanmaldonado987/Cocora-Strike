//! La conexión con los navegadores: Socket.IO sobre HTTP con las opciones de `server/index.js`, y a quién no se le manda
//! el `world_tick` porque su red no da abasto (`server/room/sendGate.js`). Lo que llega se limpia y se cuenta en la tarea
//! que lee cada conexión, y pasa al hilo de la sala (`ritmo`) en el mismo orden.

use std::future::ready;
use std::io;
use std::net::{IpAddr, SocketAddr};
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, Once, PoisonError};
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use axum::extract::connect_info::{ConnectInfo, Connected};
use axum::http::HeaderMap;
use axum::serve::{IncomingStream, Listener};
use axum::Router;
use serde_json::Value;
use socketioxide::extract::{AckSender, SocketRef, TryData};
use socketioxide::handler::ConnectHandler;
use socketioxide::layer::SocketIoLayer;
use socketioxide::socket::DisconnectReason;
use socketioxide::{SocketIo, TransportType};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::net::{TcpListener, TcpStream};

use crate::canal::Canal;
use crate::conexiones::{Conexion, Orden};
use crate::informe::{self, es_de_la_red};
use crate::limpieza::{limpiar, Limitador, MAX_BYTES_MENSAJE, MENSAJES};

/// `SPARE_CONNECTIONS`: conexiones abiertas de más sobre los jugadores (páginas cargando, reconexiones).
const DE_SOBRA: usize = 16;
/// `pingInterval` y `pingTimeout` de `server/index.js`.
const CADA_LATIDO: Duration = Duration::from_secs(10);
const ESPERA_LATIDO: Duration = Duration::from_secs(20);
/// Mensajes en cola por conexión. La librería corta a quien la tiene llena cuando le toca el latido, así que debe caber
/// todo lo que se emite en los 30 s que una conexión muerta tarda en notarse (600 ticks y los avisos de la partida).
const MAX_COLA: usize = 4096;
/// La oferta de un navegador para un solo canal de datos ocupa menos de 1.000 caracteres.
const MAX_OFERTA: usize = 8000;
/// Un poco menos de un segundo: el cliente puede volver a ofrecer al segundo justo.
const ENTRE_OFERTAS: Duration = Duration::from_millis(950);

/// Socket.IO como lo configura `server/index.js`: WebSocket o sondeo, y sin comprimir.
pub fn socket_io() -> (SocketIoLayer, SocketIo) {
    SocketIo::builder()
        .transports([TransportType::Websocket, TransportType::Polling])
        .ping_interval(CADA_LATIDO)
        .ping_timeout(ESPERA_LATIDO)
        .max_payload(MAX_BYTES_MENSAJE as u64)
        .ws_max_message_size(MAX_BYTES_MENSAJE)
        .ws_max_frame_size(MAX_BYTES_MENSAJE)
        .max_buffer_size(MAX_COLA)
        .build_layer()
}

/// `attachConnections(io, room)`: todo lo que llega va al hilo de la sala.
pub fn abrir_sala(
    io: &SocketIo,
    espacio: String,
    sala: Sender<Orden>,
    personas: usize,
    proxy: Proxy,
    canal: Option<Canal>,
) {
    // El navegador puede mandar en cuanto lee que entró, y eso sale antes de `conectar`: un mensaje sin manejador se
    // pierde sin aviso. Por eso se registran aquí, antes de aceptar
    let suyo = espacio.clone();
    let aceptar = move |socket: SocketRef, io: SocketIo| {
        let conectados = io.of(suyo.as_str()).map_or(0, |n| n.sockets().len());
        if conectados >= personas + DE_SOBRA {
            return ready(Err("lleno"));
        }
        let puerta = Puerta {
            sala: sala.clone(),
            presentada: Arc::new(Once::new()),
            proxy,
        };
        atender_mensajes(&socket, &puerta);
        if let Some(canal) = &canal {
            atender_ofertas(&socket, canal);
        }
        socket.extensions.insert(puerta);
        ready(Ok(()))
    };
    let conectar = |socket: SocketRef| {
        if let Some(puerta) = socket.extensions.get::<Puerta>() {
            puerta.presentar(&socket);
        }
        ready(())
    };
    io.ns(espacio, conectar.with(aceptar));
}

/// Por donde una conexión le habla a la sala, que la conoce antes que a su primer mensaje.
#[derive(Clone)]
struct Puerta {
    sala: Sender<Orden>,
    presentada: Arc<Once>,
    proxy: Proxy,
}

impl Puerta {
    fn ip(&self, socket: &SocketRef) -> Option<IpAddr> {
        let cabeceras = &socket.req_parts().headers;
        cable(socket).map(|c| self.proxy.ip(c.ip, cabeceras))
    }

    fn presentar(&self, socket: &SocketRef) {
        self.presentada.call_once(|| {
            let ip = self.ip(socket);
            let nueva = Conexion::nueva(socket.clone(), Compuerta::de(socket), ip);
            self.sala.send(Orden::Llega(Box::new(nueva))).ok(); // (falla si el servidor se está cerrando)
        });
    }

    fn mandar(&self, socket: &SocketRef, orden: Orden) {
        self.presentar(socket);
        self.sala.send(orden).ok();
    }
}

/// Sin `async` en ningún manejador: la librería lanza una tarea por mensaje y la 8 puede ganarle a la 7. Lo que va antes de
/// `ready` corre en la tarea que lee la conexión, en orden.
fn atender_mensajes(socket: &SocketRef, puerta: &Puerta) {
    let desde = Instant::now();
    let limitador = Arc::new(Mutex::new(Limitador::default()));
    for que in &MENSAJES {
        let deja = {
            let limitador = limitador.clone();
            move || {
                let ahora = desde.elapsed().as_secs_f64() * 1000.0;
                let mut limitador = limitador.lock().unwrap_or_else(PoisonError::into_inner);
                limitador.deja(que, ahora)
            }
        };
        if que.ev == "alive" {
            // ¿Sigue viva la conexión? (el teléfono al volver de la pantalla bloqueada): solo contesta
            socket.on(que.ev, move |contestar: AckSender| {
                if deja() {
                    contestar.send(&()).ok(); // (falla si ya se fue)
                }
                ready(())
            });
            continue;
        }
        let puerta = puerta.clone();
        socket.on(
            que.ev,
            move |socket: SocketRef, TryData(datos): TryData<Value>| {
                // Un JSON que `serde_json` no lee llega como si no trajera datos
                let limpios = deja().then(|| limpiar(que.ev, &datos.unwrap_or_default()));
                if let Some(limpios) = limpios.flatten() {
                    puerta.mandar(&socket, Orden::Mensaje(socket.id, que, limpios));
                }
                ready(())
            },
        );
    }
    if let Some(ip) = puerta.ip(socket).filter(|ip| es_de_la_red(*ip)) {
        atender_informes(socket, puerta, ip);
    }
    let puerta = puerta.clone();
    socket.on_disconnect(move |socket: SocketRef, motivo: DisconnectReason| {
        let corte = es_corte(motivo);
        let cual = socket.id;
        puerta.mandar(&socket, Orden::Cierra { cual, corte });
        ready(())
    });
}

/// `attachPerfReports(io, …)`: los números de un cliente abierto con `?perf`.
fn atender_informes(socket: &SocketRef, puerta: &Puerta, ip: IpAddr) {
    let espera = Arc::new(Mutex::new(informe::Espera::default()));
    let puerta = puerta.clone();
    socket.on(
        "perf_report",
        move |socket: SocketRef, TryData(datos): TryData<Value>| {
            let mut espera = espera.lock().unwrap_or_else(PoisonError::into_inner);
            if espera.deja(Instant::now()) {
                if let Some(informe) = informe::leer(&datos.unwrap_or_default()) {
                    puerta.mandar(&socket, Orden::Informe(socket.id, ip, informe));
                }
            }
            ready(())
        },
    );
}

/// `NETWORK_DROPS`: los cierres que son de la red y no a propósito. Al cerrar la pestaña el navegador se despide del espacio
/// de nombres (`ClientNSDisconnect`); un transporte que se cierra sin eso es un corte, aunque se cierre bien.
fn es_corte(motivo: DisconnectReason) -> bool {
    use DisconnectReason::{HeartbeatTimeout, TransportClose, TransportError};
    matches!(motivo, TransportClose | TransportError | HeartbeatTimeout)
}

/// `C2S.CHANNEL_OFFER`: el navegador quiere abrir su canal UDP. Una por segundo; lo que no se entiende no se contesta.
pub fn atender_ofertas(socket: &SocketRef, canal: &Canal) {
    let ultima: Arc<Mutex<Option<Instant>>> = Arc::default();
    let canal = canal.clone();
    socket.on(
        "channel_offer",
        move |socket: SocketRef, TryData(datos): TryData<Value>| {
            let ahora = Instant::now();
            let mut ultima = ultima.lock().unwrap_or_else(PoisonError::into_inner);
            let sirve = socket.extensions.get::<SinCanal>().is_none();
            if sirve && ultima.is_none_or(|u| ahora - u >= ENTRE_OFERTAS) {
                *ultima = Some(ahora);
                let aqui = cable(&socket).map(|c| c.aqui);
                let datos = datos.unwrap_or_default();
                let sdp = datos["sdp"].as_str().filter(|s| s.len() <= MAX_OFERTA);
                if let (Some(aqui), Some(sdp)) = (aqui, sdp) {
                    canal.ofrecer(socket, aqui, sdp);
                }
            }
            ready(())
        },
    );
}

/// Marca de una conexión a la que el canal no le sirvió: sus ofertas ya no se contestan.
#[derive(Clone)]
pub struct SinCanal;

/// Atiende hasta que se cierre el proceso.
pub async fn servir(escucha: TcpListener, rutas: Router) -> io::Result<()> {
    let rutas = rutas.into_make_service_with_connect_info::<Cable>();
    axum::serve(Escucha(escucha), rutas).await
}

/// Lo que se sabe de la conexión TCP de una petición.
#[derive(Clone)]
pub struct Cable {
    salida: Salida,
    pub ip: IpAddr,
    /// La dirección de este equipo por donde entró.
    aqui: IpAddr,
}

fn cable(socket: &SocketRef) -> Option<&Cable> {
    let puesto = socket.req_parts().extensions.get::<ConnectInfo<Cable>>();
    puesto.map(|ConnectInfo(cable)| cable)
}

/// `TRUST_PROXY`: si delante hay un proxy de confianza, que dice quién pide de verdad. Sin él esas cabeceras las escribe
/// cualquiera y no se miran.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Proxy(bool);

impl Proxy {
    pub fn nuevo(confia: bool) -> Self {
        Self(confia)
    }

    pub fn confia(self) -> bool {
        self.0
    }

    fn dice<'a>(self, cabeceras: &'a HeaderMap, cual: &str) -> Option<&'a str> {
        let valor = cabeceras.get(cual).filter(|_| self.0)?.to_str().ok()?;
        valor.split(',').next().map(str::trim)
    }

    /// `clientIp(socket)`: la primera de `X-Forwarded-For`, o la de la conexión.
    pub fn ip(self, cable: IpAddr, cabeceras: &HeaderMap) -> IpAddr {
        let dicha = self.dice(cabeceras, "x-forwarded-for");
        let dicha = dicha.and_then(|ip| ip.parse::<IpAddr>().ok());
        dicha.map_or(cable, |ip| ip.to_canonical())
    }

    /// `req.secure`: este servidor no atiende HTTPS, solo un proxy.
    pub fn es_https(self, cabeceras: &HeaderMap) -> bool {
        self.dice(cabeceras, "x-forwarded-proto") == Some("https")
    }
}

/// Si el sistema dejó de aceptar bytes de una conexión TCP: su búfer está lleno, o sea que el otro lado lleva segundos
/// sin recibir (a 16 KB/s, los 64 KB de siempre son 4 s).
#[derive(Clone, Default)]
pub struct Salida(Arc<AtomicBool>);

impl Connected<IncomingStream<'_, Escucha>> for Cable {
    fn connect_info(conexion: IncomingStream<'_, Escucha>) -> Self {
        let ip = conexion.remote_addr().ip().to_canonical();
        let aqui = conexion.io().tcp.local_addr();
        Cable {
            salida: conexion.io().salida.clone(),
            ip,
            aqui: aqui.map_or(ip, |a| a.ip().to_canonical()), // (falla si ya se cerró)
        }
    }
}

/// `TcpListener` que entrega conexiones vigiladas.
pub struct Escucha(TcpListener);

impl Listener for Escucha {
    type Io = Vigilada;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Vigilada, SocketAddr) {
        let (tcp, direccion) = Listener::accept(&mut self.0).await;
        // Como Node: sin esperar a juntar paquetes (Nagle), que retrasaría los ticks
        tcp.set_nodelay(true).ok();
        let salida = Salida::default();
        (Vigilada { tcp, salida }, direccion)
    }

    fn local_addr(&self) -> io::Result<SocketAddr> {
        self.0.local_addr()
    }
}

/// Conexión TCP que anota en `salida` si su última escritura quedó esperando.
pub struct Vigilada {
    tcp: TcpStream,
    salida: Salida,
}

impl Vigilada {
    fn anotar<T>(&self, escritura: Poll<T>) -> Poll<T> {
        self.salida
            .0
            .store(escritura.is_pending(), Ordering::Relaxed);
        escritura
    }
}

impl AsyncRead for Vigilada {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        datos: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        Pin::new(&mut self.tcp).poll_read(cx, datos)
    }
}

impl AsyncWrite for Vigilada {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        datos: &[u8],
    ) -> Poll<io::Result<usize>> {
        let escritura = Pin::new(&mut self.tcp).poll_write(cx, datos);
        self.anotar(escritura)
    }

    fn poll_write_vectored(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        partes: &[io::IoSlice<'_>],
    ) -> Poll<io::Result<usize>> {
        let escritura = Pin::new(&mut self.tcp).poll_write_vectored(cx, partes);
        self.anotar(escritura)
    }

    fn is_write_vectored(&self) -> bool {
        self.tcp.is_write_vectored()
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.tcp).poll_flush(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.tcp).poll_shutdown(cx)
    }
}

/// Qué `world_tick` le toca a una conexión.
#[derive(Debug, PartialEq, Eq)]
pub enum Turno {
    /// Su red no da abasto: mandarle más solo alarga la cola.
    Saltar,
    /// Acaba de entrar o se perdió alguno: el diferencial no le sirve.
    FotogramaClave,
    Diferencial,
}

/// Compuerta de los `world_tick` de una conexión (`SendGate` de `server/room/sendGate.js`).
pub struct Compuerta {
    salida: Salida,
    debe_clave: AtomicBool,
}

impl Compuerta {
    /// La de un socket recién conectado. Si entró por sondeo HTTP no hay una sola conexión TCP que mirar y nunca se salta:
    /// a quien deje de pedir lo corta el latido en 30 s, y lo que se junta hasta entonces cabe en `MAX_COLA`.
    pub fn de(socket: &SocketRef) -> Self {
        let salida = match socket.transport_type() {
            TransportType::Websocket => cable(socket).map(|c| c.salida.clone()),
            TransportType::Polling => None,
        };
        Self::nueva(salida.unwrap_or_default())
    }

    fn nueva(salida: Salida) -> Self {
        Self {
            salida,
            debe_clave: AtomicBool::new(true),
        }
    }

    /// Lo que le toca en este tick. Se llama una vez por tick.
    pub fn turno(&self) -> Turno {
        if self.salida.0.load(Ordering::Relaxed) {
            self.pedir_clave();
            Turno::Saltar
        } else {
            self.turno_del_canal()
        }
    }

    /// Lo que le toca en este tick si recibe el mundo por el canal UDP: ahí no hay cola que se atasque.
    pub fn turno_del_canal(&self) -> Turno {
        if self.debe_clave.swap(false, Ordering::Relaxed) {
            Turno::FotogramaClave
        } else {
            Turno::Diferencial
        }
    }

    /// El próximo tick que reciba será un fotograma clave.
    pub fn pedir_clave(&self) {
        self.debe_clave.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn al_atascarse_salta_ticks_y_al_volver_recibe_uno_clave() {
        let salida = Salida::default();
        let compuerta = Compuerta::nueva(salida.clone());
        assert_eq!(compuerta.turno(), Turno::FotogramaClave, "el primero");
        assert_eq!(compuerta.turno(), Turno::Diferencial);
        salida.0.store(true, Ordering::Relaxed);
        assert_eq!(compuerta.turno(), Turno::Saltar);
        assert_eq!(compuerta.turno(), Turno::Saltar);
        salida.0.store(false, Ordering::Relaxed);
        assert_eq!(compuerta.turno(), Turno::FotogramaClave);
        assert_eq!(compuerta.turno(), Turno::Diferencial);
    }
}
