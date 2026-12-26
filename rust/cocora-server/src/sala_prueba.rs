//! Sala de prueba de la conexión (`--eco`, `test/rustSocket.test.js`): repite el mensaje `eco` a quien
//! lo manda, por el WebSocket o por el canal, y emite 20 `world_tick` binarios por segundo, como los de una partida. La de verdad está en `conexiones.rs`.

use std::future::ready;
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use serde::Serialize;
use socketioxide::extract::{Data, SocketRef};
use socketioxide::SocketIo;
use tokio::time::{interval, MissedTickBehavior};

use crate::canal::{Canal, Suceso, Tarea};
use crate::red::{atender_ofertas, Compuerta, Turno};

/// Lo que ocupa un `world_tick` de una partida normal (16 KB/s a 20 por segundo).
pub const BYTES_TICK: usize = 800;
/// `TICK_MS` de `shared/config.js`.
const CADA_TICK: Duration = Duration::from_millis(50);

/// Con la forma de los de verdad: número de tick, si es fotograma clave y las tablas binarias.
#[derive(Serialize)]
struct WorldTick {
    n: u64,
    k: bool,
    b: Bytes,
}

/// Abre la sala: atiende a quien entre y empieza a emitir.
pub fn abrir(io: SocketIo, bytes_tick: usize, canal: Option<(Canal, Tarea)>) {
    let (canal, tarea) = canal.unzip();
    if let (Some(canal), Some(tarea)) = (canal.clone(), tarea) {
        tokio::spawn(tarea.correr(move |suceso| {
            if let Suceso::Llega(de, datos) = suceso {
                canal.mandar(de, datos);
            }
        }));
    }
    let conectar = move |socket: SocketRef| {
        if let Some(canal) = &canal {
            atender_ofertas(&socket, canal);
            socket.emit("channel_ready", &()).ok();
            let canal = canal.clone();
            socket.on_disconnect(move |socket: SocketRef| {
                canal.cerrar(socket.id);
                ready(())
            });
        }
        socket.extensions.insert(Arc::new(Compuerta::de(&socket)));
        // Sin `async`: la librería lanza una tarea por mensaje y la 8 puede ganarle a la 7. Lo que va antes de `ready` corre
        // en la tarea que lee la conexión, en orden.
        socket.on(
            "eco",
            |socket: SocketRef, Data(mensaje): Data<serde_json::Value>| {
                // (falla si ya se fue)
                socket.emit("eco", &mensaje).ok();
                ready(())
            },
        );
        ready(())
    };
    io.ns("/", conectar);
    tokio::spawn(emitir_ticks(io, bytes_tick));
}

async fn emitir_ticks(io: SocketIo, bytes_tick: usize) {
    let mut reloj = interval(CADA_TICK);
    reloj.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let mut n: u64 = 0;
    loop {
        reloj.tick().await;
        let b: Bytes = (0..bytes_tick)
            .map(|i| (n as usize).wrapping_add(i) as u8)
            .collect();
        for socket in io.sockets() {
            // (sin compuerta: aún no termina de entrar)
            let Some(compuerta) = socket.extensions.get::<Arc<Compuerta>>() else {
                continue;
            };
            let k = match compuerta.turno() {
                Turno::Saltar => continue,
                Turno::FotogramaClave => true,
                Turno::Diferencial => false,
            };
            if socket
                .emit("world_tick", &WorldTick { n, k, b: b.clone() })
                .is_err()
            {
                compuerta.pedir_clave();
            }
        }
        n += 1;
    }
}
