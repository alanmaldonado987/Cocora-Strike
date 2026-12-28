//! Qué cuenta tiene cada jugador de la sala, y lo que se le contesta (`accountOf` y vecinos de `server/connections.js`).
//! `conexiones` le pasa lo que llega y manda lo que devuelve; los datos los guarda `cuentas`.
//!
//! Un fallo de la base de datos no saca a nadie de la partida: se avisa y se sigue.

use crate::consola::CONSOLA;
use crate::cuentas::{self, Cuenta, Cuentas};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::time::{Duration, Instant};

/// `RECOVER_MAX_FAILS` y `RECOVER_LOCK_MS`: códigos de recuperación fallados que se le aceptan a una dirección antes de
/// hacerla esperar, y cuánto.
const MAX_FALLOS: u32 = 8;
const ESPERA_POR_FALLAR: Duration = Duration::from_secs(10 * 60);

/// Un aviso para un solo jugador.
pub type Respuesta = Option<(&'static str, Value)>;

struct Suya {
    /// La llave propia de su navegador: la que se enlaza al recuperar otra cuenta.
    navegador: String,
    /// La de la cuenta que usa.
    cuenta: String,
}

pub struct ConCuenta {
    base: Cuentas,
    de_jugador: HashMap<String, Suya>,
    /// Los fallos de cada dirección y hasta cuándo cuentan.
    fallos: HashMap<Option<IpAddr>, (u32, Instant)>,
}

fn texto_ip(ip: Option<IpAddr>) -> String {
    ip.map(|ip| ip.to_string()).unwrap_or_default()
}

/// `sendAccount(playerId, acc, extra)`
fn aviso(cuenta: &Cuenta) -> Value {
    let d = &cuenta.datos;
    json!({
        "needsImport": !cuenta.migrada,
        "data": {
            "nombre": d["nombre"], "stats": d["stats"], "loadout": d["loadout"], "skins": d["skins"],
            "novedades": d["novedades"],
        },
    })
}

fn o_avisar<T>(id: &str, resultado: Result<T, Box<dyn std::error::Error>>) -> Option<T> {
    let avisar = |e| CONSOLA.avisar(&format!("[cuentas] error con la cuenta de {id}: {e}"));
    resultado.map_err(avisar).ok()
}

impl ConCuenta {
    pub fn nueva(base: Cuentas) -> ConCuenta {
        ConCuenta {
            base,
            de_jugador: HashMap::new(),
            fallos: HashMap::new(),
        }
    }

    pub fn tiene(&self, id: &str) -> bool {
        self.de_jugador.contains_key(id)
    }

    /// `openAccount(socket, playerId, token, name)`: se presenta con su código. La cuenta se crea si no existe.
    pub fn abrir(&mut self, id: &str, codigo: &str, nombre: &str, ip: Option<IpAddr>) -> Respuesta {
        let navegador = cuentas::llave_de(codigo);
        let cuenta = o_avisar(id, self.base.resolver(&navegador))?;
        let leida = self.base.presentar(&cuenta, &texto_ip(ip), nombre);
        self.de_jugador
            .insert(id.to_string(), Suya { navegador, cuenta });
        Some(("account", aviso(&o_avisar(id, leida)??)))
    }

    /// Cambia algo de su cuenta, si tiene.
    pub fn guardar(&self, id: &str, campos: &Value) {
        if let Some(suya) = self.de_jugador.get(id) {
            o_avisar(id, self.base.cambiar(&suya.cuenta, campos));
        }
    }

    /// Un mensaje de su cuenta (`Destino::Cuenta`), ya limpio.
    pub fn mensaje(
        &mut self,
        ev: &str,
        id: &str,
        datos: &Value,
        ip: Option<IpAddr>,
        ahora: Instant,
    ) -> Respuesta {
        let cuenta = self.de_jugador.get(id)?.cuenta.clone();
        match ev {
            "account_import" => {
                o_avisar(id, self.base.importar(&cuenta, datos))?;
                let leida = o_avisar(id, self.base.leer(&cuenta))??;
                Some(("account", aviso(&leida)))
            }
            "account_news_seen" => {
                let leida = o_avisar(id, self.base.leer(&cuenta))??;
                let vista = datos["id"].as_f64()?;
                if vista > leida.datos["novedades"].as_f64().unwrap_or(0.0) {
                    self.guardar(id, &json!({ "novedades": vista as u64 }));
                }
                None
            }
            "account_recovery_new" => {
                let codigo = o_avisar(id, self.base.codigo_de_recuperacion(&cuenta))??;
                Some(("account_recovery", json!({ "code": codigo })))
            }
            "account_recover" => self.recuperar(id, datos["code"].as_str(), ip, ahora),
            _ => None,
        }
    }

    /// `C2S.ACCOUNT_RECOVER`
    fn recuperar(
        &mut self,
        id: &str,
        codigo: Option<&str>,
        ip: Option<IpAddr>,
        ahora: Instant,
    ) -> Respuesta {
        self.fallos.retain(|_, (_, hasta)| ahora < *hasta);
        if { self.fallos.get(&ip) }.is_some_and(|(n, _)| *n >= MAX_FALLOS) {
            return Some(("account_recovery", json!({ "error": "wait" })));
        }
        let suya = self.de_jugador.get_mut(id)?;
        let hallada = codigo.map_or(Ok(None), |c| self.base.recuperar(c, &suya.navegador));
        let Some(cuenta) = o_avisar(id, hallada)? else {
            // Probar códigos al azar no lleva a ninguna parte, pero tampoco se deja insistir sin freno
            let (n, hasta) = self.fallos.entry(ip).or_insert((0, ahora));
            (*n, *hasta) = (*n + 1, ahora + ESPERA_POR_FALLAR);
            return Some(("account_recovery", json!({ "error": "invalid" })));
        };
        self.fallos.remove(&ip);
        suya.cuenta.clone_from(&cuenta);
        let leida = self.base.presentar(&cuenta, &texto_ip(ip), "");
        let mut datos = aviso(&o_avisar(id, leida)??);
        datos["recovered"] = json!(true);
        Some(("account", datos))
    }

    /// `room.onGameOver`: cada persona del `ranking` suma su partida, una vez por cuenta aunque tenga dos pestañas. Devuelve
    /// el total de cada una.
    pub fn sumar_partida(&self, final_: &Value) -> Vec<(String, Value)> {
        let mut hechas = HashSet::new();
        let filas = final_["ranking"].as_array().into_iter().flatten();
        let suma = |fila: &Value| {
            let id = fila["id"].as_str().filter(|_| fila["isBot"] != true)?;
            let cuenta = &self.de_jugador.get(id)?.cuenta;
            if !hechas.insert(cuenta) {
                return None;
            }
            let eliminaciones = fila["kills"].as_f64().unwrap_or(0.0) as u64;
            let gano = cuentas::gano(final_, fila);
            let leida = self.base.sumar_partida(cuenta, eliminaciones, gano);
            Some((id.to_string(), aviso(&o_avisar(id, leida)??)))
        };
        filas.filter_map(suma).collect()
    }

    /// Salió de la sala.
    pub fn soltar(&mut self, id: &str) {
        self.de_jugador.remove(id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const IP: Option<IpAddr> = Some(IpAddr::V4(std::net::Ipv4Addr::LOCALHOST));

    fn sala() -> ConCuenta {
        ConCuenta::nueva(Cuentas::en_memoria())
    }

    fn entrar(c: &mut ConCuenta, id: &str, codigo: &str) -> Value {
        let (nombre, datos) = c.abrir(id, &codigo.repeat(32), id, IP).unwrap();
        assert_eq!(nombre, "account");
        datos
    }

    #[test]
    fn al_terminar_suma_una_vez_por_cuenta_y_los_bots_no() {
        let mut c = sala();
        entrar(&mut c, "ana", "A");
        entrar(&mut c, "ana2", "A");
        entrar(&mut c, "beto", "B");
        let fila =
            |id: &str, bot: bool, kills: u32| json!({ "id": id, "isBot": bot, "kills": kills });
        let final_ = json!({
            "winnerId": "ana",
            "ranking": [fila("ana", false, 5), fila("ana2", false, 1), fila("beto", false, 2),
                fila("bot_1", true, 9), fila("sin_cuenta", false, 3)],
        });
        let suman = c.sumar_partida(&final_);
        let vistos: Vec<_> = { suman.iter() }
            .map(|(id, d)| (id.as_str(), d["data"]["stats"].clone()))
            .collect();
        assert_eq!(
            vistos,
            [
                ("ana", json!({ "games": 1, "wins": 1, "kills": 5 })),
                ("beto", json!({ "games": 1, "wins": 0, "kills": 2 })),
            ]
        );
    }

    #[test]
    fn la_ultima_novedad_vista_no_retrocede() {
        let mut c = sala();
        entrar(&mut c, "ana", "A");
        let ahora = Instant::now();
        for (vista, queda) in [(3, 3), (1, 3), (4, 4)] {
            let datos = json!({ "id": vista });
            assert_eq!(
                c.mensaje("account_news_seen", "ana", &datos, IP, ahora),
                None
            );
            let datos = entrar(&mut c, "ana", "A");
            assert_eq!(datos["data"]["novedades"], queda);
        }
    }

    #[test]
    fn quien_falla_muchos_codigos_espera() {
        let mut c = sala();
        entrar(&mut c, "ana", "A");
        entrar(&mut c, "beto", "B");
        let ahora = Instant::now();
        let nuevo = c.mensaje("account_recovery_new", "ana", &json!({}), IP, ahora);
        let codigo = nuevo.unwrap().1["code"].clone();
        let mut probar = |codigo: Value, ip, cuando| {
            let datos = json!({ "code": codigo });
            c.mensaje("account_recover", "beto", &datos, ip, cuando)
                .unwrap()
                .1
        };
        for _ in 0..MAX_FALLOS {
            assert_eq!(probar(Value::Null, IP, ahora)["error"], "invalid");
        }
        assert_eq!(
            probar(codigo.clone(), IP, ahora)["error"],
            "wait",
            "ni con el bueno"
        );
        assert_eq!(probar(Value::Null, None, ahora)["error"], "invalid", "otra");
        let despues = ahora + ESPERA_POR_FALLAR;
        let bien = probar(codigo, IP, despues);
        assert_eq!(
            (&bien["recovered"], &bien["data"]["nombre"]),
            (&json!(true), &json!("ana"))
        );
    }

    #[test]
    fn quien_salio_o_no_trae_codigo_no_tiene_cuenta() {
        let mut c = sala();
        entrar(&mut c, "ana", "A");
        assert!(c.tiene("ana") && !c.tiene("beto"));
        c.soltar("ana");
        assert!(!c.tiene("ana"));
        let ahora = Instant::now();
        assert_eq!(
            c.mensaje("account_recovery_new", "ana", &json!({}), IP, ahora),
            None
        );
    }
}
