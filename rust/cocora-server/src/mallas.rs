//! Las mallas de los bots se construyen en otro hilo (`server/nav/navService.js`): tardan entre 0,2 y 1 s, y un tick
//! dura 50 ms. El mapa no hace falta: armarlo son menos de 5 ms y lo hace la sala al empezar.

use cocora_bots::Navegacion;
use cocora_map::escenarios::{Escenario, IdEscenario};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::thread;

/// El mapa de una partida: cuál y con qué semilla.
pub type Mapa = (&'static str, f64);

/// Una malla terminada (`None` si no se pudo) y de qué mapa es.
pub struct Malla {
    pub mapa: Mapa,
    pub navegacion: Option<Navegacion>,
}

/// Abre el hilo. Lo que se manda por el canal devuelto se construye y se entrega con `entregar`.
pub fn abrir_taller(entregar: impl Fn(Malla) + Send + 'static) -> Sender<Mapa> {
    let (pedir, pedidos) = channel();
    thread::Builder::new()
        .name("mallas".into())
        .spawn(move || construir(&pedidos, entregar))
        .expect("no se pudo abrir el hilo de las mallas");
    pedir
}

fn construir(pedidos: &Receiver<Mapa>, entregar: impl Fn(Malla)) {
    while let Ok(pedido) = pedidos.recv() {
        // Si mientras tanto se pidió otra, solo la última sirve
        let mapa = pedidos.try_iter().last().unwrap_or(pedido);
        let navegacion = IdEscenario::desde(mapa.0)
            .and_then(|id| Navegacion::construir(&Escenario::generar(id, mapa.1)));
        entregar(Malla { mapa, navegacion });
    }
}
