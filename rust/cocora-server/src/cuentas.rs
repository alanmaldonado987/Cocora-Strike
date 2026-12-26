//! Las cuentas de los jugadores, en SQLite (`datos/cuentas.db`; `DATA_DIR` para otra carpeta).
//!
//! - No hay usuario ni contraseña: el navegador guarda un código al azar (`client/js/net/account.js`) y lo presenta al entrar.
//!   Aquí solo queda su huella (SHA-256), que es la llave de la cuenta: con la base de datos en la mano no se puede entrar
//!   como otra persona. La IP queda anotada como dato; no identifica a nadie.
//! - Los datos van en una columna JSON: `{ nombre, stats: { games, wins, kills }, loadout, skins, novedades }`.
//! - La primera vez el navegador sube lo que tenía guardado (`importar`); desde ahí manda el servidor.
//! - Recuperación: un código de 16 caracteres que el jugador anota. Al escribirlo en otro navegador, ese queda enlazado a la
//!   cuenta (tabla `accesos`). De ese código también se guarda solo la huella, y generar otro anula el anterior.
//!
//! El formato es el del servidor de Node (`server/accounts.js`): abre las bases que él creó.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::Path;

/// Letras y números del código de recuperación: sin los que se confunden al copiar a mano (I, L, O, U, 0, 1).
const ALFABETO: &[u8; 30] = b"ABCDEFGHJKMNPQRSTVWXYZ23456789";
const LARGO_CODIGO: usize = 16;
/// Eliminaciones que se le aceptan a una sola partida.
const MAX_ELIMINACIONES: u64 = 10_000;

type Resultado<T> = Result<T, Box<dyn std::error::Error>>;

fn huella(texto: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(texto))
}

/// `accountKey(token)`: la llave de la cuenta de ese navegador.
pub fn llave_de(codigo_de_cuenta: &str) -> String {
    huella(codigo_de_cuenta)
}

fn huella_de_recuperacion(codigo: &str) -> String {
    huella(&format!("recupera:{codigo}"))
}

/// `normalizeRecoveryCode(text)`: lo que escribió el jugador, sin guiones ni espacios y en mayúsculas, si tiene forma de código.
pub fn normalizar_codigo(texto: &str) -> Option<String> {
    if texto.encode_utf16().count() > 64 {
        return None;
    }
    let codigo: String = { texto.to_uppercase().chars() }
        .filter(char::is_ascii_alphanumeric)
        .collect();
    let vale = codigo.len() == LARGO_CODIGO && codigo.bytes().all(|b| ALFABETO.contains(&b));
    vale.then_some(codigo)
}

/// Un código al azar, sin preferir ninguna letra.
fn codigo_nuevo() -> Resultado<String> {
    let mut codigo = String::new();
    while codigo.len() < LARGO_CODIGO {
        let mut azar = [0_u8; 32];
        getrandom::fill(&mut azar).map_err(|e| format!("sin números al azar: {e}"))?;
        // 240 es el mayor múltiplo de 30 que cabe en un byte
        let letras = azar.iter().filter(|b| **b < 240);
        let letras = letras.map(|b| char::from(ALFABETO[usize::from(*b) % ALFABETO.len()]));
        codigo.extend(letras.take(LARGO_CODIGO - codigo.len()));
    }
    Ok(codigo)
}

/// `wonMatch(over, row)`: en Equipos y Resurgimiento gana el bando; en Battle Royale y Carrera de armas, una persona.
pub fn gano(final_: &Value, fila: &Value) -> bool {
    let equipos = &final_["teams"];
    if equipos.is_object() && equipos["kind"] != "gungame" {
        return equipos["winner"].is_string() && fila["team"] == equipos["winner"];
    }
    fila["id"].is_string() && final_["winnerId"] == fila["id"]
}

fn datos_vacios() -> Value {
    json!({
        "nombre": "", "stats": { "games": 0, "wins": 0, "kills": 0 }, "loadout": null, "skins": null, "novedades": 0,
    })
}

/// `{ ...datos, ...campos }`
fn mezclar(datos: &mut Value, campos: &Value) {
    for (k, v) in campos.as_object().into_iter().flatten() {
        datos[k] = v.clone();
    }
}

/// Una cuenta como está guardada.
#[derive(Debug, PartialEq)]
pub struct Cuenta {
    /// Ya subió lo que tenía su navegador.
    pub migrada: bool,
    pub datos: Value,
}

/// `AccountStore`
pub struct Cuentas {
    base: Connection,
    reloj: fn() -> f64,
}

impl Cuentas {
    /// `openAccountStore({ file })`
    pub fn abrir(archivo: &Path, reloj: fn() -> f64) -> Resultado<Cuentas> {
        if let Some(carpeta) = archivo.parent() {
            std::fs::create_dir_all(carpeta)?;
        }
        Cuentas::con(Connection::open(archivo)?, reloj)
    }

    #[cfg(test)]
    pub fn en_memoria() -> Cuentas {
        Cuentas::con(Connection::open_in_memory().unwrap(), || 1000.0).unwrap()
    }

    fn con(base: Connection, reloj: fn() -> f64) -> Resultado<Cuentas> {
        // NORMAL: con WAL la base no se daña en un apagón (se pierde lo último) y un guardado no espera al disco, que
        // detendría la partida
        base.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             CREATE TABLE IF NOT EXISTS cuentas (
               llave   TEXT PRIMARY KEY,
               creada  INTEGER NOT NULL,
               vista   INTEGER NOT NULL,
               ip      TEXT NOT NULL DEFAULT '',
               migrada INTEGER NOT NULL DEFAULT 0,
               datos   TEXT NOT NULL
             ) WITHOUT ROWID;
             CREATE TABLE IF NOT EXISTS accesos (
               llave  TEXT PRIMARY KEY,
               cuenta TEXT NOT NULL
             ) WITHOUT ROWID;",
        )?;
        // Las bases creadas antes del código de recuperación no traen su columna
        let tiene = "SELECT count(*) FROM pragma_table_info('cuentas') WHERE name = 'recupera'";
        if base.query_row(tiene, [], |f| f.get::<_, i64>(0))? == 0 {
            base.execute_batch("ALTER TABLE cuentas ADD COLUMN recupera TEXT")?;
        }
        base.execute_batch(
            "CREATE UNIQUE INDEX IF NOT EXISTS cuentas_recupera ON cuentas (recupera) WHERE recupera IS NOT NULL",
        )?;
        Ok(Cuentas { base, reloj })
    }

    fn texto(&self, consulta: &str, con: &str) -> Resultado<Option<String>> {
        let hallado = self.base.query_row(consulta, [con], |f| f.get(0));
        Ok(hallado.optional()?)
    }

    /// `resolve(key)`: a qué cuenta lleva la llave de un navegador, la suya o la que recuperó con un código.
    pub fn resolver(&self, llave: &str) -> Resultado<String> {
        let enlazada = self.texto("SELECT cuenta FROM accesos WHERE llave = ?", llave)?;
        Ok(enlazada.unwrap_or_else(|| llave.to_string()))
    }

    /// `newRecoveryCode(key)`: con guiones cada cuatro, para anotarlo. El anterior deja de servir.
    pub fn codigo_de_recuperacion(&self, llave: &str) -> Resultado<Option<String>> {
        let codigo = codigo_nuevo()?;
        let cambia = "UPDATE cuentas SET recupera = ? WHERE llave = ?";
        let filas = self
            .base
            .execute(cambia, [&huella_de_recuperacion(&codigo), llave])?;
        let partes = [&codigo[..4], &codigo[4..8], &codigo[8..12], &codigo[12..]];
        Ok((filas == 1).then(|| partes.join("-")))
    }

    /// `recover(text, browserKey)`: desde ahora la llave de ese navegador lleva a la cuenta del código. Devuelve cuál es.
    pub fn recuperar(&self, codigo: &str, navegador: &str) -> Resultado<Option<String>> {
        let Some(codigo) = normalizar_codigo(codigo) else {
            return Ok(None);
        };
        let busca = "SELECT llave FROM cuentas WHERE recupera = ?";
        let Some(cuenta) = self.texto(busca, &huella_de_recuperacion(&codigo))? else {
            return Ok(None);
        };
        if cuenta == navegador {
            // Es la suya de siempre: vuelve a ella
            self.base
                .execute("DELETE FROM accesos WHERE llave = ?", [navegador])?;
        } else {
            self.base.execute(
                "INSERT INTO accesos (llave, cuenta) VALUES (?, ?)
                 ON CONFLICT (llave) DO UPDATE SET cuenta = excluded.cuenta",
                [navegador, &cuenta],
            )?;
        }
        Ok(Some(cuenta))
    }

    /// `get(key)`
    pub fn leer(&self, llave: &str) -> Resultado<Option<Cuenta>> {
        let consulta = "SELECT migrada, datos FROM cuentas WHERE llave = ?";
        let fila = self.base.query_row(consulta, [llave], |f| {
            Ok((f.get::<_, i64>(0)?, f.get::<_, String>(1)?))
        });
        let Some((migrada, guardados)) = fila.optional()? else {
            return Ok(None);
        };
        let mut datos = datos_vacios();
        mezclar(&mut datos, &serde_json::from_str(&guardados)?);
        Ok(Some(Cuenta {
            migrada: migrada == 1,
            datos,
        }))
    }

    /// `touch(key, { ip, name })`: se presenta. La cuenta se crea si no existe, y se anota cuándo y desde dónde entró.
    pub fn presentar(&self, llave: &str, ip: &str, nombre: &str) -> Resultado<Option<Cuenta>> {
        let ahora = (self.reloj)() as i64;
        self.base.execute(
            "INSERT INTO cuentas (llave, creada, vista, ip, datos) VALUES (?1, ?2, ?2, ?3, ?4)
             ON CONFLICT (llave) DO UPDATE SET vista = excluded.vista, ip = excluded.ip",
            params![llave, ahora, ip, datos_vacios().to_string()],
        )?;
        if nombre.is_empty() {
            return self.leer(llave);
        }
        self.cambiar(llave, &json!({ "nombre": nombre }))
    }

    /// `patch(key, fields)`
    pub fn cambiar(&self, llave: &str, campos: &Value) -> Resultado<Option<Cuenta>> {
        let Some(mut cuenta) = self.leer(llave)? else {
            return Ok(None);
        };
        mezclar(&mut cuenta.datos, campos);
        let datos = cuenta.datos.to_string();
        self.base.execute(
            "UPDATE cuentas SET datos = ? WHERE llave = ?",
            [&datos, llave],
        )?;
        Ok(Some(cuenta))
    }

    /// `importOnce(key, payload)`, con lo que subió el navegador ya limpio. Solo vale la primera vez; devuelve si valió.
    pub fn importar(&self, llave: &str, subido: &Value) -> Resultado<bool> {
        let Some(mut cuenta) = self.leer(llave)?.filter(|c| !c.migrada) else {
            return Ok(false);
        };
        mezclar(&mut cuenta.datos, subido);
        let cambia = "UPDATE cuentas SET datos = ?, migrada = 1 WHERE llave = ? AND migrada = 0";
        let filas = self
            .base
            .execute(cambia, [&cuenta.datos.to_string(), llave])?;
        Ok(filas == 1)
    }

    /// `addMatch(key, { kills, won })`: suma una partida terminada.
    pub fn sumar_partida(
        &self,
        llave: &str,
        eliminaciones: u64,
        gano: bool,
    ) -> Resultado<Option<Cuenta>> {
        let Some(cuenta) = self.leer(llave)? else {
            return Ok(None);
        };
        let van = |k: &str| cuenta.datos["stats"][k].as_u64().unwrap_or(0);
        let stats = json!({
            "games": van("games") + 1,
            "wins": van("wins") + u64::from(gano),
            "kills": van("kills") + eliminaciones.min(MAX_ELIMINACIONES),
        });
        self.cambiar(llave, &json!({ "stats": stats }))
    }

    /// `count()`
    pub fn cuantas(&self) -> Resultado<i64> {
        let consulta = "SELECT count(*) FROM cuentas";
        Ok(self.base.query_row(consulta, [], |f| f.get(0))?)
    }
}

/// Los casos de `test/cuentas.test.js` del servidor de Node.
#[cfg(test)]
mod tests {
    use super::*;

    fn llaves() -> [String; 2] {
        ["A", "B"].map(|c| llave_de(&c.repeat(32)))
    }

    fn stats(c: &Cuentas, llave: &str) -> [u64; 3] {
        let datos = c.leer(llave).unwrap().unwrap().datos;
        ["games", "wins", "kills"].map(|k| datos["stats"][k].as_u64().unwrap())
    }

    fn con_stats(juegos: u64, victorias: u64, eliminaciones: u64) -> Value {
        json!({ "stats": { "games": juegos, "wins": victorias, "kills": eliminaciones } })
    }

    /// Todo lo escrito en la tabla de cuentas.
    fn escrito(c: &Cuentas) -> String {
        let consulta =
            "SELECT group_concat(llave || ip || datos || coalesce(recupera, '')) FROM cuentas";
        c.base.query_row(consulta, [], |f| f.get(0)).unwrap()
    }

    #[test]
    fn la_llave_es_la_de_node() {
        // Con otra, nadie encontraría la cuenta que ya tenía
        assert_eq!(llaves()[0], "IqSAUVlMGUne7XBAhQwfD4dkU39Rkb5Wcy0WpUwdgVM");
    }

    #[test]
    fn se_crea_al_presentarse_y_guarda_la_huella_y_no_el_codigo() {
        let c = Cuentas::en_memoria();
        let [a, _] = llaves();
        assert_eq!(c.leer(&a).unwrap(), None);
        let cuenta = c.presentar(&a, "10.0.0.5", "Luis").unwrap().unwrap();
        assert!(!cuenta.migrada);
        assert_eq!(cuenta.datos["nombre"], "Luis");
        assert_eq!(stats(&c, &a), [0, 0, 0]);
        assert_eq!(c.cuantas().unwrap(), 1);
        assert!(escrito(&c).contains("10.0.0.5"));
        assert!(!escrito(&c).contains(&"A".repeat(32)));
    }

    #[test]
    fn lo_del_navegador_entra_una_sola_vez() {
        let c = Cuentas::en_memoria();
        let [a, _] = llaves();
        c.presentar(&a, "", "").unwrap();
        assert!(c.importar(&a, &con_stats(12, 3, 40)).unwrap());
        assert!(!c.importar(&a, &con_stats(999, 999, 999)).unwrap());
        assert!(c.leer(&a).unwrap().unwrap().migrada);
        assert_eq!(stats(&c, &a), [12, 3, 40]);
    }

    /// Una carpeta propia, que se borra al soltarla.
    struct Carpeta(std::path::PathBuf);

    impl Carpeta {
        fn nueva(nombre: &str) -> Carpeta {
            let nombre = format!("cocora-cuentas-{nombre}-{}", std::process::id());
            Carpeta(std::env::temp_dir().join(nombre))
        }
    }

    impl Drop for Carpeta {
        fn drop(&mut self) {
            std::fs::remove_dir_all(&self.0).ok();
        }
    }

    #[test]
    fn cada_partida_suma_y_todo_sigue_tras_cerrar_y_abrir() {
        let carpeta = Carpeta::nueva("suma");
        let archivo = carpeta.0.join("sub").join("cuentas.db");
        let [a, _] = llaves();
        let c = Cuentas::abrir(&archivo, || 1.0).unwrap();
        c.presentar(&a, "", "").unwrap();
        c.importar(&a, &con_stats(5, 1, 9)).unwrap();
        c.sumar_partida(&a, 4, true).unwrap();
        c.sumar_partida(&a, 0, false).unwrap();
        let equipo = json!({ "loadout": { "character": "novia" } });
        c.cambiar(&a, &equipo).unwrap();
        drop(c);
        let c = Cuentas::abrir(&archivo, || 2.0).unwrap();
        assert_eq!(stats(&c, &a), [7, 2, 13]);
        let cuenta = c.leer(&a).unwrap().unwrap();
        assert_eq!(cuenta.datos["loadout"]["character"], "novia");
        assert!(cuenta.migrada);
    }

    #[test]
    fn gana_una_persona_o_su_bando() {
        let fila = |id: &str, bando: Value| json!({ "id": id, "team": bando });
        let solo = json!({ "winnerId": "a", "teams": null });
        assert!(gano(&solo, &fila("a", Value::Null)));
        assert!(!gano(&solo, &fila("b", Value::Null)));
        let equipos = json!({ "winnerId": "a", "teams": { "winner": "A" } });
        assert!(gano(&equipos, &fila("b", json!("A"))));
        assert!(!gano(&equipos, &fila("b", json!("B"))));
        let empate = json!({ "winnerId": "a", "teams": { "winner": null } });
        assert!(!gano(&empate, &fila("a", json!("A"))));
        assert!(!gano(&empate, &fila("a", Value::Null)));
        let carrera = json!({ "winnerId": "a", "teams": { "kind": "gungame", "winner": null } });
        assert!(gano(&carrera, &fila("a", Value::Null)));
    }

    #[test]
    fn el_codigo_lleva_otro_navegador_a_la_cuenta_y_otro_nuevo_lo_anula() {
        let c = Cuentas::en_memoria();
        let [a, b] = llaves();
        assert_eq!(c.codigo_de_recuperacion(&a).unwrap(), None, "sin cuenta");
        c.presentar(&a, "", "").unwrap();
        c.importar(&a, &con_stats(8, 2, 20)).unwrap();
        c.presentar(&b, "", "").unwrap();
        let codigo = c.codigo_de_recuperacion(&a).unwrap().unwrap();
        assert_eq!((codigo.len(), codigo.matches('-').count()), (19, 3));
        assert!(!escrito(&c).contains(&codigo.replace('-', "")));

        assert_eq!(c.recuperar("AAAA-BBBB-CCCC-DDDD", &b).unwrap(), None);
        assert_eq!(c.resolver(&b).unwrap(), b);
        // Como lo escriba: en minúsculas, con espacios, sin guiones
        let escrito_a_mano = format!(" {} ", codigo.to_lowercase().replace('-', " "));
        assert_eq!(c.recuperar(&escrito_a_mano, &b).unwrap().as_ref(), Some(&a));
        assert_eq!(c.resolver(&b).unwrap(), a);
        assert_eq!(c.resolver(&a).unwrap(), a);
        c.sumar_partida(&c.resolver(&b).unwrap(), 1, false).unwrap();
        assert_eq!(stats(&c, &a), [9, 2, 21]);

        let otro = c.codigo_de_recuperacion(&a).unwrap().unwrap();
        assert_ne!(otro, codigo);
        assert_eq!(c.recuperar(&codigo, "otra").unwrap(), None, "el anterior");
        assert_eq!(c.recuperar(&otro, &a).unwrap().as_ref(), Some(&a));
    }

    #[test]
    fn una_base_de_antes_del_codigo_se_actualiza_sola() {
        let base = Connection::open_in_memory().unwrap();
        base.execute_batch(
            "CREATE TABLE cuentas (llave TEXT PRIMARY KEY, creada INTEGER NOT NULL, vista INTEGER NOT NULL,
               ip TEXT NOT NULL DEFAULT '', migrada INTEGER NOT NULL DEFAULT 0, datos TEXT NOT NULL) WITHOUT ROWID",
        )
        .unwrap();
        let [a, _] = llaves();
        let nueva = "INSERT INTO cuentas (llave, creada, vista, datos) VALUES (?, 1, 1, ?)";
        base.execute(nueva, [&a, &con_stats(3, 1, 4).to_string()])
            .unwrap();
        let c = Cuentas::con(base, || 1.0).unwrap();
        assert_eq!(stats(&c, &a), [3, 1, 4]);
        assert!(c.codigo_de_recuperacion(&a).unwrap().is_some());
    }
}
