//! El mapa de la partida que viene y la malla de sus bots se arman en otro hilo (`server/nav/navService.js`): el Valle tarda
//! una décima de segundo y su malla más de dos segundos, y un tick dura 50 ms. Primero se entrega el mapa y después la malla.

use cocora_bots::Navegacion;
use cocora_rayos::Campo;
use cocora_sim::mapa::MapaJugable;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::thread;

/// El mapa de una partida: cuál y con qué semilla.
pub type Mapa = (&'static str, f64);

/// Una malla terminada (`None` si no se pudo) y de qué mapa es.
pub struct Malla {
    pub mapa: Mapa,
    pub navegacion: Option<Navegacion>,
}

/// Lo que sale del taller para un pedido, en este orden.
pub enum Listo {
    /// El mapa con su mundo de rayos.
    Campo(Mapa, Box<Campo<MapaJugable>>),
    Malla(Malla),
}

/// Abre el hilo. Lo que se manda por el canal devuelto se arma y se entrega con `entregar`.
pub fn abrir_taller(entregar: impl Fn(Listo) + Send + 'static) -> Sender<Mapa> {
    let (pedir, pedidos) = channel();
    thread::Builder::new()
        .name("mapas".into())
        .spawn(move || construir(&pedidos, entregar))
        .expect("no se pudo abrir el hilo de los mapas");
    pedir
}

fn construir(pedidos: &Receiver<Mapa>, entregar: impl Fn(Listo)) {
    while let Ok(pedido) = pedidos.recv() {
        // Si mientras tanto se pidió otra, solo la última sirve
        let mapa = pedidos.try_iter().last().unwrap_or(pedido);
        let generar = || MapaJugable::generar(mapa.0, mapa.1);
        if let Some(campo) = generar().map(Campo::de_mapa) {
            entregar(Listo::Campo(mapa, Box::new(campo)));
        }
        // El primero ya es de la sala, que lo cambia al jugar: la malla sale de otro igual
        let navegacion = generar().and_then(|mut m| Navegacion::construir(&mut m));
        entregar(Listo::Malla(Malla { mapa, navegacion }));
    }
}
