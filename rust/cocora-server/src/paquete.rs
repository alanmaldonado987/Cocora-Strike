//! Los paquetes del canal UDP: el estado del mundo que sale y los pasos del jugador que entran. Del otro lado está
//! `client/js/net/channelPackets.js`, que explica el formato; si cambia algo aquí, cambia allá y sube `VERSION`.
//! `tools/rust/vectoresCanal.mjs` escribe lo que deben dar los dos.

use crate::envio::Sobre;
use bytes::{BufMut, Bytes, BytesMut};
use serde_json::{json, Value};

/// `PACKET_VERSION`
const VERSION: u8 = 1;
/// `TABLE_KEYS`
const TABLAS: [&str; 4] = ["pb", "wb", "vb", "db"];
/// `MAX_STEPS`
const MAX_PASOS: u8 = 12;

/// Con qué mide el cliente su ping: el último paquete suyo que llegó y cuánto lleva aquí esperando la respuesta.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Eco {
    pub numero: u32,
    pub espera_ms: u16,
}

/// Lo que manda un cliente.
#[derive(Debug, PartialEq)]
pub struct Entrada {
    pub numero: u32,
    /// El `matchId` de la partida que cree estar jugando.
    pub partida: u32,
    /// El último tick que aplicó; -1 si ninguno.
    pub confirmado: i32,
    /// Lo de `player_input`, sin limpiar. Sin él, el paquete solo confirma.
    pub datos: Option<Value>,
}

/// Un `world_tick`, para meterlo en los paquetes de varios.
pub fn cuerpo(sobre: &Sobre) -> Bytes {
    let json = serde_json::to_vec(&sobre.sin_tablas()).expect("un aviso siempre se puede escribir");
    let mut b = BytesMut::with_capacity(json.len() + 1024);
    b.put_u32_le(json.len() as u32);
    b.put_slice(&json);
    for (clave, tabla) in sobre.tablas() {
        let cual = TABLAS.iter().position(|t| t == clave);
        b.put_u8(cual.expect("una tabla nueva va en TABLAS y en TABLE_KEYS") as u8);
        b.put_u32_le(tabla.len() as u32);
        b.put_slice(tabla);
    }
    b.freeze()
}

/// El paquete de estado con esos ticks: `(número, cuerpo)`.
pub fn estado(partida: u32, eco: Eco, ticks: &[(u32, Bytes)]) -> Bytes {
    let largo: usize = ticks.iter().map(|(_, c)| c.len() + 8).sum();
    let mut b = BytesMut::with_capacity(12 + largo);
    b.put_u8(VERSION);
    b.put_u32_le(partida);
    b.put_u32_le(eco.numero);
    b.put_u16_le(eco.espera_ms);
    b.put_u8(ticks.len() as u8);
    for (n, cuerpo) in ticks {
        b.put_u32_le(*n);
        b.put_u32_le(cuerpo.len() as u32);
        b.put_slice(cuerpo);
    }
    b.freeze()
}

/// Lo que falta por leer de un paquete.
struct Lector<'a>(&'a [u8]);

impl Lector<'_> {
    fn tomar<const N: usize>(&mut self) -> Option<[u8; N]> {
        let (suyos, resto) = self.0.split_first_chunk()?;
        self.0 = resto;
        Some(*suyos)
    }

    fn u8(&mut self) -> Option<u8> {
        self.tomar().map(u8::from_le_bytes)
    }

    fn u32(&mut self) -> Option<u32> {
        self.tomar().map(u32::from_le_bytes)
    }

    /// Un número que `player_input` podría traer: por JSON no llega ni NaN ni infinito.
    fn f64(&mut self) -> Option<f64> {
        self.tomar()
            .map(f64::from_le_bytes)
            .filter(|x| x.is_finite())
    }

    fn paso(&mut self) -> Option<Value> {
        Some(json!({
            "seq": self.u32()?, "moveX": self.f64()?, "moveZ": self.f64()?,
            "yaw": self.f64()?, "pitch": self.f64()?, "buttons": self.u8()?,
        }))
    }

    fn datos(&mut self) -> Option<Value> {
        let mut datos = json!({ "yaw": self.f64()?, "pitch": self.f64()? });
        let cuantos = self.u8().filter(|n| *n <= MAX_PASOS)?;
        if cuantos > 0 {
            let pasos: Option<Vec<Value>> = (0..cuantos).map(|_| self.paso()).collect();
            datos["steps"] = Value::Array(pasos?);
        }
        Some(datos)
    }
}

/// Lee un paquete de un cliente. `None` si no se entiende entero.
pub fn leer_entrada(bytes: &[u8]) -> Option<Entrada> {
    let mut l = Lector(bytes);
    if l.u8()? != VERSION {
        return None;
    }
    let partida = l.u32()?;
    let numero = l.u32()?;
    let confirmado = l.tomar().map(i32::from_le_bytes)?;
    let datos = match l.u8()? {
        0 => None,
        1 => Some(l.datos()?),
        _ => return None,
    };
    l.0.is_empty().then_some(Entrada {
        numero,
        partida,
        confirmado,
        datos,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::limpieza::limpiar;
    use cocora_sala::{Aviso, Para};

    fn vectores(cuales: &str) -> Vec<Value> {
        let ruta = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/data/canal.jsonl");
        let archivo = std::fs::read_to_string(ruta).unwrap();
        let lineas = archivo.lines().map(|l| serde_json::from_str(l).unwrap());
        let suyos: Vec<Value> = lineas.filter(|v: &Value| v[0] == cuales).collect();
        assert_eq!(suyos.len(), 200);
        suyos
    }

    fn bytes(hexadecimal: &Value) -> Vec<u8> {
        let texto = hexadecimal.as_str().unwrap().as_bytes();
        let par = |p: &[u8]| u8::from_str_radix(std::str::from_utf8(p).unwrap(), 16).unwrap();
        texto.chunks(2).map(par).collect()
    }

    #[test]
    fn la_entrada_es_la_que_llega_por_socket_io() {
        for v in vectores("entrada") {
            let e = leer_entrada(&bytes(&v[1])).unwrap();
            let p = &v[2];
            assert_eq!(u64::from(e.numero), p["number"]);
            assert_eq!(u64::from(e.partida), p["matchId"]);
            assert_eq!(i64::from(e.confirmado), p["ack"]);
            // Lo que recibe la sala, comparado como texto: distingue el último bit y el signo del cero
            let limpia = |datos: &Value| limpiar("player_input", datos).unwrap().to_string();
            let por_socket = (!p["input"].is_null()).then(|| limpia(&p["input"]));
            assert_eq!(e.datos.as_ref().map(limpia), por_socket);
        }
    }

    /// Lee un cuerpo como el navegador y lo vuelve a escribir.
    #[test]
    fn el_cuerpo_es_el_que_espera_el_navegador() {
        for v in vectores("cuerpo") {
            let original = bytes(&v[1]);
            let largo = |de: &[u8]| u32::from_le_bytes(de[..4].try_into().unwrap()) as usize;
            let (json, mut resto) = original[4..].split_at(largo(&original));
            let mut binarios = Vec::new();
            while let Some((cual, cola)) = resto.split_first() {
                let (tabla, cola) = cola[4..].split_at(largo(cola));
                binarios.push((TABLAS[*cual as usize], tabla.to_vec()));
                resto = cola;
            }
            assert!(!binarios.is_empty());
            let sobre = Sobre::de(Aviso {
                para: Para::Todos,
                nombre: "world_tick",
                datos: serde_json::from_slice(json).unwrap(),
                binarios,
            });
            assert_eq!(cuerpo(&sobre), original);
        }
    }

    #[test]
    fn el_estado_lleva_la_partida_el_eco_y_los_ticks() {
        let eco = Eco {
            numero: 0x0a0b_0c0d,
            espera_ms: 0x0102,
        };
        let ticks = [
            (5, Bytes::from_static(b"ab")),
            (6, Bytes::from_static(b"c")),
        ];
        #[rustfmt::skip]
        let espera = [
            1, 7, 0, 0, 0, 0x0d, 0x0c, 0x0b, 0x0a, 2, 1, 2,
            5, 0, 0, 0, 2, 0, 0, 0, b'a', b'b',
            6, 0, 0, 0, 1, 0, 0, 0, b'c',
        ];
        assert_eq!(estado(7, eco, &ticks)[..], espera);
    }

    #[test]
    fn un_paquete_malo_no_se_lee() {
        let vectores = vectores("entrada");
        let lleno = vectores.iter().max_by_key(|v| v[1].as_str().unwrap().len());
        let bueno = bytes(&lleno.unwrap()[1]);
        assert_eq!(bueno.len(), 14 + 17 + 37 * 12);
        assert!(leer_entrada(&bueno).is_some());
        for corte in 0..bueno.len() {
            assert_eq!(leer_entrada(&bueno[..corte]), None, "cortado en {corte}");
        }
        let con = |donde: usize, que: &[u8]| {
            let mut b = bueno.clone();
            b[donde..donde + que.len()].copy_from_slice(que);
            leer_entrada(&b)
        };
        assert_eq!(con(0, &[2]), None, "versión 2");
        assert_eq!(con(13, &[2]), None, "ni con entrada ni sin ella");
        assert_eq!(con(14, &f64::NAN.to_le_bytes()), None, "giro NaN");
        assert_eq!(con(35, &f64::INFINITY.to_le_bytes()), None, "moveX");
        assert_eq!(con(30, &[11]), None, "sobran bytes");
        let mut trece = bueno.clone();
        trece[30] = 13;
        trece.extend_from_within(bueno.len() - 37..);
        assert_eq!(leer_entrada(&trece), None, "13 pasos");
    }
}
