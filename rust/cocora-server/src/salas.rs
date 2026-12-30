//! Varias salas en un mismo servidor (`server/rooms.js` de la rama de Node). Cada sala es una partida entera e
//! independiente: su hilo, sus conexiones y su espacio de Socket.IO. La 1 es la de siempre, en «/»; las demás van en
//! «/s2», «/s3»… y se abren cuando alguien las pide (`POST /api/rooms`), hasta `MAX_ROOMS`. Una sala abierta se queda:
//! así su número no cambia para quien vuelve a ella.
//!
//! Solo la 1 tiene canal UDP, grabación y panel de administración: las demás juegan por el WebSocket.

use crate::conexiones::Orden;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::mpsc::Sender;
use std::sync::{Mutex, PoisonError};

/// Salas como mucho sin `MAX_ROOMS`. Cada partida en marcha con bots ocupa procesador.
pub const POR_DEFECTO: usize = 4;
/// Tope duro, se pida lo que se pida.
pub const TOPE: usize = 12;

/// `roomNamespace(n)`; el cliente lo calcula igual (`client/js/net/roomChoice.js`).
pub fn espacio(n: u32) -> String {
    if n <= 1 {
        "/".to_string()
    } else {
        format!("/s{n}")
    }
}

/// `parseRoomNumber(value)`: el número pedido en la dirección, si vale.
pub fn numero_pedido(consulta: &str) -> Option<u32> {
    let valor = consulta.split('&').find_map(|p| p.strip_prefix("sala="))?;
    if valor.len() > 3 || !valor.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    valor.parse().ok().filter(|n| *n >= 1)
}

/// `roomSummary`: lo que se cuenta de una sala a quien elige, sin nombres ni ids de nadie. `estado` es el de
/// `Conexiones::estado`.
pub fn resumen(n: u32, estado: &Value, personas_max: usize) -> Value {
    let personas = estado["humans"].as_array().map_or(0, Vec::len);
    json!({
        "id": n,
        "phase": estado["phase"],
        "waiting": estado["phase"] == "lobby",
        "humans": personas,
        "bots": estado["bots"],
        "maxHumans": personas_max,
        "full": personas >= personas_max,
        "mapId": estado["roomMapId"],
    })
}

/// Arma la sala `n` y devuelve por dónde hablarle.
pub type Abrir = Box<dyn Fn(u32) -> Result<Sender<Orden>, String> + Send + Sync>;

pub struct Salas {
    abiertas: Mutex<BTreeMap<u32, Sender<Orden>>>,
    pub maximo: usize,
    /// `MAX_PLAYERS`, por sala.
    pub personas: usize,
    abrir: Abrir,
}

impl Salas {
    pub fn nuevas(primera: Sender<Orden>, maximo: usize, personas: usize, abrir: Abrir) -> Salas {
        Salas {
            abiertas: Mutex::new(BTreeMap::from([(1, primera)])),
            maximo: maximo.clamp(1, TOPE),
            personas,
            abrir,
        }
    }

    /// La sala `n`, si está abierta.
    pub fn una(&self, n: u32) -> Option<Sender<Orden>> {
        self.bloquear().get(&n).cloned()
    }

    /// Las abiertas, por número.
    pub fn todas(&self) -> Vec<(u32, Sender<Orden>)> {
        let abiertas = self.bloquear();
        abiertas.iter().map(|(n, s)| (*n, s.clone())).collect()
    }

    /// Abre una sala en el primer número libre; `None` si ya no caben.
    pub fn crear(&self) -> Result<Option<u32>, String> {
        let mut abiertas = self.bloquear();
        if abiertas.len() >= self.maximo {
            return Ok(None);
        }
        let mut n = 1;
        while abiertas.contains_key(&n) {
            n += 1;
        }
        let sala = (self.abrir)(n)?;
        abiertas.insert(n, sala);
        Ok(Some(n))
    }

    fn bloquear(&self) -> std::sync::MutexGuard<'_, BTreeMap<u32, Sender<Orden>>> {
        self.abiertas.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use std::sync::mpsc::channel;

    #[test]
    fn abre_en_el_primer_numero_libre_hasta_el_maximo() {
        let abrir: Abrir = Box::new(|_| Ok(channel().0));
        let salas = Salas::nuevas(channel().0, 3, 24, abrir);
        assert_eq!(salas.crear().unwrap(), Some(2));
        assert_eq!(salas.crear().unwrap(), Some(3));
        assert_eq!(salas.crear().unwrap(), None);
        assert_eq!(salas.todas().len(), 3);
        assert!(salas.una(3).is_some() && salas.una(4).is_none());
    }

    #[test]
    fn el_espacio_y_el_numero_pedido() {
        assert_eq!((espacio(1), espacio(3)), ("/".into(), "/s3".into()));
        assert_eq!(numero_pedido("debug&sala=3"), Some(3));
        for mala in ["", "sala=0", "sala=x", "sala=1000", "otra=2"] {
            assert_eq!(numero_pedido(mala), None, "{mala}");
        }
    }

    #[test]
    fn el_resumen_no_cuenta_nombres() {
        let estado = json!({ "phase": "lobby", "humans": [{ "name": "a" }], "bots": 2, "roomMapId": "cocora" });
        let r = resumen(2, &estado, 1);
        assert_eq!(
            (r["humans"].clone(), r["full"].clone()),
            (json!(1), json!(true))
        );
        assert!(!r.to_string().contains("name"));
    }
}
