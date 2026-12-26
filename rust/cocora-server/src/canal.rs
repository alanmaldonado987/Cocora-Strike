//! El canal UDP: un canal de datos de WebRTC sin orden ni reenvíos con cada navegador, para lo que no puede esperar a que
//! TCP reponga un paquete perdido. Es WebRTC y no WebTransport porque el navegador solo da WebTransport en páginas seguras, y
//! en la LAN se entra por `http://` (docs/MIGRACION_RUST.md, «Fase 4»).
//!
//! Una sola tarea es dueña del puerto UDP y de todas las conexiones. La oferta y la respuesta viajan por Socket.IO. El único
//! candidato es la dirección por donde esa persona ya entró, así que no hace falta ningún servidor de STUN o TURN. Si el
//! canal no abre o se cae, el juego sigue por el WebSocket.

use bytes::Bytes;
use serde_json::json;
use socketioxide::extract::SocketRef;
use socketioxide::socket::Sid;
use std::collections::HashMap;
use std::io;
use std::net::{IpAddr, SocketAddr};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::Arc;
use std::time::{Duration, Instant};
use str0m::change::SdpOffer;
use str0m::channel::ChannelId;
use str0m::config::DtlsCert;
use str0m::crypto::{from_feature_flags, CryptoProvider};
use str0m::net::{Protocol, Receive};
use str0m::{Candidate, Event, IceConnectionState, Input, Output, Rtc};
use tokio::net::UdpSocket;
use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver, UnboundedSender};
use tokio::time::sleep_until;

/// Lo más grande que puede mandar un cliente. Lo suyo son pasos del jugador: unos cientos de bytes.
const MAX_BYTES_RECIBIDOS: u32 = 16 * 1024;
/// Un canal que no abrió en este tiempo ya no va a abrir: el cliente se cansa antes.
const PLAZO_PARA_ABRIR: Duration = Duration::from_secs(10);
/// Paquetes de un cliente por segundo. Manda unos 30; lo demás se tira sin molestar a la sala.
const MAX_POR_SEGUNDO: u32 = 90;
/// Un paquete UDP nunca pasa de lo que cabe en una trama de red (1.500 bytes).
const MAX_DATAGRAMA: usize = 2000;
/// Sin nada pendiente, cada cuánto se despierta la tarea.
const SIESTA: Duration = Duration::from_secs(1);

/// Lo que pasa en un canal, para quien lo pidió.
#[derive(Debug)]
pub enum Suceso {
    Abierto(Sid),
    Llega(Sid, Bytes),
    /// Se cerró después de abrir. No se avisa si lo cerró `Canal::cerrar`.
    Cerrado(Sid),
}

enum Pedido {
    Ofrecer {
        socket: SocketRef,
        aqui: IpAddr,
        oferta: SdpOffer,
    },
    Mandar(Sid, Bytes),
    Cerrar(Sid),
}

/// Por donde se le habla a la tarea del canal. Ninguna llamada espera.
#[derive(Clone)]
pub struct Canal(UnboundedSender<Pedido>);

impl Canal {
    /// Abre el puerto UDP. La tarea se lanza aparte, con `Tarea::correr`.
    pub async fn abrir(direccion: IpAddr, puerto: u16) -> io::Result<(Canal, Tarea)> {
        let udp = UdpSocket::bind((direccion, puerto)).await?;
        let cripto = Arc::new(from_feature_flags());
        let certificado = cripto.dtls_provider.generate_certificate();
        let certificado = certificado.ok_or_else(|| io::Error::other("no hay certificado DTLS"))?;
        let (pedir, pedidos) = unbounded_channel();
        let tarea = Tarea {
            puerto: udp.local_addr()?.port(),
            udp,
            cripto,
            certificado,
            pedidos,
            clientes: HashMap::new(),
        };
        Ok((Canal(pedir), tarea))
    }

    /// Contesta la oferta de un navegador, que entró por la dirección `aqui` de este equipo. Reemplaza su canal anterior.
    pub fn ofrecer(&self, socket: SocketRef, aqui: IpAddr, sdp: &str) {
        // Leerla aquí, en la tarea de esa conexión: una ilegible no llega a la de todos
        let leida = catch_unwind(AssertUnwindSafe(|| SdpOffer::from_sdp_string(sdp)));
        if let Ok(Ok(oferta)) = leida {
            let pedido = Pedido::Ofrecer {
                socket,
                aqui,
                oferta,
            };
            self.0.send(pedido).ok(); // (falla si el servidor se está cerrando)
        }
    }

    /// Manda un paquete. Si se pierde, se perdió.
    pub fn mandar(&self, a: Sid, paquete: Bytes) {
        self.0.send(Pedido::Mandar(a, paquete)).ok();
    }

    pub fn cerrar(&self, cual: Sid) {
        self.0.send(Pedido::Cerrar(cual)).ok();
    }
}

struct Cliente {
    rtc: Rtc,
    /// Su candidato: la dirección de este equipo con la que habla.
    aqui: SocketAddr,
    canal: Option<ChannelId>,
    desde: Instant,
    /// Cuándo quiere que se le dé la hora.
    despierta: Instant,
    vive: bool,
    /// Paquetes recibidos en el segundo que empezó en `.0`.
    ritmo: (Instant, u32),
}

impl Cliente {
    /// Saca lo que tenga para la red y avisa lo que pasó, hasta que no quede nada.
    fn vaciar(
        &mut self,
        sid: Sid,
        salida: &mut Vec<(SocketAddr, Vec<u8>)>,
        avisar: &impl Fn(Suceso),
    ) {
        while self.vive && self.rtc.is_alive() {
            match self.rtc.poll_output() {
                Ok(Output::Timeout(cuando)) => {
                    self.despierta = cuando;
                    return;
                }
                Ok(Output::Transmit(t)) => salida.push((t.destination, t.contents.to_vec())),
                Ok(Output::Event(evento)) => self.atender(sid, evento, avisar),
                Err(_) => break,
            }
        }
        self.vive = false;
    }

    fn atender(&mut self, sid: Sid, evento: Event, avisar: &impl Fn(Suceso)) {
        match evento {
            Event::ChannelOpen(cual, _) if self.canal.is_none() => {
                self.canal = Some(cual);
                avisar(Suceso::Abierto(sid));
            }
            // El cliente abre uno: más es otra cosa
            Event::ChannelOpen(..) => self.vive = false,
            Event::ChannelData(datos) if self.a_tiempo() => {
                avisar(Suceso::Llega(sid, datos.data.into()));
            }
            Event::ChannelClose(_) => self.vive = false,
            Event::IceConnectionStateChange(IceConnectionState::Disconnected) => self.vive = false,
            _ => {}
        }
    }

    /// Si este paquete cabe en su límite por segundo.
    fn a_tiempo(&mut self) -> bool {
        let ahora = Instant::now();
        if ahora - self.ritmo.0 >= Duration::from_secs(1) {
            self.ritmo = (ahora, 0);
        }
        self.ritmo.1 += 1;
        self.ritmo.1 <= MAX_POR_SEGUNDO
    }
}

/// La dueña del puerto UDP y de todas las conexiones.
pub struct Tarea {
    udp: UdpSocket,
    puerto: u16,
    cripto: Arc<CryptoProvider>,
    /// Uno por arranque: el navegador lo conoce por la huella que va en la respuesta.
    certificado: DtlsCert,
    pedidos: UnboundedReceiver<Pedido>,
    clientes: HashMap<Sid, Cliente>,
}

impl Tarea {
    /// Atiende hasta que nadie tenga por dónde hablarle.
    pub async fn correr(mut self, avisar: impl Fn(Suceso)) {
        let mut datagrama = vec![0; MAX_DATAGRAMA];
        let mut salida = Vec::new();
        loop {
            let despierta = self.clientes.values().map(|c| c.despierta).min();
            let despierta = despierta.unwrap_or_else(|| Instant::now() + SIESTA);
            tokio::select! {
                pedido = self.pedidos.recv() => {
                    let Some(pedido) = pedido else { return };
                    self.pedido(pedido, &mut salida, &avisar);
                }
                llega = self.udp.recv_from(&mut datagrama) => match llega {
                    Ok((largo, de)) => self.recibir(&datagrama[..largo], de, &mut salida, &avisar),
                    // Windows avisa así que a alguien ya no le llega lo que se le mandó: es cosa suya
                    Err(e) if e.kind() == io::ErrorKind::ConnectionReset => {}
                    Err(_) => tokio::time::sleep(Duration::from_millis(10)).await,
                },
                () = sleep_until(despierta.into()) => {}
            }
            self.dar_la_hora(&mut salida, &avisar);
            for (a, contenido) in salida.drain(..) {
                self.udp.send_to(&contenido, a).await.ok(); // (perderlo es parte del trato)
            }
        }
    }

    fn pedido(
        &mut self,
        pedido: Pedido,
        salida: &mut Vec<(SocketAddr, Vec<u8>)>,
        avisar: &impl Fn(Suceso),
    ) {
        match pedido {
            Pedido::Ofrecer {
                socket,
                aqui,
                oferta,
            } => {
                let sid = socket.id;
                self.quitar(sid, salida, avisar);
                let aqui = SocketAddr::new(aqui, self.puerto);
                let creado = catch_unwind(AssertUnwindSafe(|| self.contestar(aqui, oferta)));
                if let Ok(Some((cliente, sdp))) = creado {
                    self.clientes.insert(sid, cliente);
                    socket.emit("channel_answer", &json!({ "sdp": sdp })).ok(); // (falla si ya se fue)
                }
            }
            Pedido::Mandar(sid, paquete) => self.con(sid, salida, avisar, |c| {
                if let Some(mut canal) = c.canal.and_then(|cual| c.rtc.channel(cual)) {
                    canal.write(true, &paquete).ok(); // `false`: su cola está llena, y es como perderlo
                }
            }),
            Pedido::Cerrar(sid) => {
                self.quitar(sid, salida, &|_| {});
            }
        }
    }

    /// La conexión de una oferta y el SDP con que se contesta.
    fn contestar(&self, aqui: SocketAddr, oferta: SdpOffer) -> Option<(Cliente, String)> {
        let ahora = Instant::now();
        let mut rtc = Rtc::builder()
            .set_crypto_provider(self.cripto.clone())
            .set_dtls_cert(self.certificado.clone())
            .set_ice_lite(true)
            .clear_codecs()
            .set_sctp_max_message_size(MAX_BYTES_RECIBIDOS)
            .build(ahora);
        rtc.add_local_candidate(Candidate::host(aqui, "udp").ok()?)?;
        let respuesta = rtc.sdp_api().accept_offer(oferta).ok()?;
        let cliente = Cliente {
            rtc,
            aqui,
            canal: None,
            desde: ahora,
            despierta: ahora,
            vive: true,
            ritmo: (ahora, 0),
        };
        Some((cliente, respuesta.to_sdp_string()))
    }

    fn recibir(
        &mut self,
        bytes: &[u8],
        de: SocketAddr,
        salida: &mut Vec<(SocketAddr, Vec<u8>)>,
        avisar: &impl Fn(Suceso),
    ) {
        let entrada = |aqui: SocketAddr| {
            let recibido = Receive {
                proto: Protocol::Udp,
                source: de,
                destination: aqui,
                contents: bytes.try_into().ok()?,
            };
            Some(Input::Receive(Instant::now(), recibido))
        };
        let suyo = |c: &Cliente| entrada(c.aqui).is_some_and(|e| c.rtc.accepts(&e));
        // Lo que no es de nadie se tira
        let Some(sid) = self
            .clientes
            .iter()
            .find(|(_, c)| suyo(c))
            .map(|(sid, _)| *sid)
        else {
            return;
        };
        self.con(sid, salida, avisar, |c| {
            if let Some(entrada) = entrada(c.aqui) {
                // Un error puede ser de un paquete inventado por otro: quien de verdad quede mal deja de contestar y se nota
                c.rtc.handle_input(entrada).ok();
            }
        });
    }

    /// A quien ya le toca, la hora. Y fuera quien no abrió a tiempo.
    fn dar_la_hora(&mut self, salida: &mut Vec<(SocketAddr, Vec<u8>)>, avisar: &impl Fn(Suceso)) {
        let ahora = Instant::now();
        let toca = |c: &Cliente| c.despierta <= ahora;
        let les_toca: Vec<Sid> = { self.clientes.iter() }
            .filter(|(_, c)| toca(c))
            .map(|(sid, _)| *sid)
            .collect();
        for sid in les_toca {
            self.con(sid, salida, avisar, |c| {
                c.vive &= c.canal.is_some() || ahora - c.desde < PLAZO_PARA_ABRIR;
                c.rtc.handle_input(Input::Timeout(ahora)).ok();
            });
        }
    }

    /// Le hace algo a una conexión y saca lo que resulte. Si con eso se rompe, solo se pierde esa.
    fn con(
        &mut self,
        sid: Sid,
        salida: &mut Vec<(SocketAddr, Vec<u8>)>,
        avisar: &impl Fn(Suceso),
        hacer: impl FnOnce(&mut Cliente),
    ) {
        let Some(cliente) = self.clientes.get_mut(&sid) else {
            return;
        };
        let bien = catch_unwind(AssertUnwindSafe(|| {
            hacer(cliente);
            cliente.vaciar(sid, salida, avisar);
        }));
        if bien.is_err() || !cliente.vive {
            self.quitar(sid, salida, avisar);
        }
    }

    /// Se despide del navegador, que así lo sabe ya, y la olvida.
    fn quitar(
        &mut self,
        sid: Sid,
        salida: &mut Vec<(SocketAddr, Vec<u8>)>,
        avisar: &impl Fn(Suceso),
    ) {
        let Some(mut cliente) = self.clientes.remove(&sid) else {
            return;
        };
        let despedida = catch_unwind(AssertUnwindSafe(|| {
            cliente.rtc.close().ok();
            while let Ok(Output::Transmit(t)) = cliente.rtc.poll_output() {
                salida.push((t.destination, t.contents.to_vec()));
            }
        }));
        drop(despedida);
        if cliente.canal.is_some() {
            avisar(Suceso::Cerrado(sid));
        }
    }
}
