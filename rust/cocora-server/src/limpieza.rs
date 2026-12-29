//! Qué mensajes del cliente pasan a la sala, con qué datos y cada cuánto (`server/validation.js` y los saneadores de
//! `shared/` que usa).
//!
//! `limpiar` devuelve los datos con la misma forma que en Node: son los que recibe la sala y los que se graban. Un texto
//! cortado por la mitad de un emoji lleva `U+FFFD`, que es lo que también queda en Node al pasar por la red.

use crate::cuentas;
use cocora_math::js;
use cocora_rules::bandera::limpiar_config_bandera;
use cocora_rules::carrera::limpiar_config_carrera;
use cocora_rules::datos::{
    ARMAS, AVIONES, BANDERA_DE_FABRICA, CARRERA_DE_FABRICA, DIFICULTADES_BOT, EQUIPOS_DE_FABRICA,
    EXPLOSIVOS, PARACAIDAS, PERSONAJES, RESURGIMIENTO_DE_FABRICA, VARIANTES,
};
use cocora_rules::equipos::limpiar_config_equipos;
use cocora_rules::resurgimiento::limpiar_config_resurgimiento;
use serde_json::{json, Map, Value};
use std::collections::HashMap;

/// `MAX_CLIENT_MESSAGE_BYTES`
pub const MAX_BYTES_MENSAJE: usize = 64 * 1024;
const MAX_LARGO_ID: usize = 64;
const MAX_COORD: f64 = 10_000.0;
/// `CHAT_MAX_LENGTH`
const MAX_CHAT: usize = 160;
/// `PING_LABEL_MAX`
const MAX_ETIQUETA: usize = 40;
/// `MAP_CATALOG`: sus ids
const MAPAS: [&str; 8] = [
    "cocora",
    "malecon_rio",
    "malecon_sur",
    "malecon_central",
    "malecon_norte",
    "pueblo_atomico",
    "carguero",
    "castillo_san_felipe",
];
const HORAS: [&str; 2] = ["day", "night"];
const NUBOSIDADES: [&str; 4] = ["auto", "clear", "partly", "cloudy"];
/// `INPUT_STATES`
const ESTADOS: [&str; 6] = [
    "ground",
    "vehicle",
    "skydiving",
    "parachuting",
    "plane",
    "swimming",
];
/// `TEST_FIELD_COMMANDS`
const COMANDOS_CAMPO: [&str; 16] = [
    "vehiculo",
    "bot",
    "dificultad",
    "animal",
    "botin",
    "caja",
    "airdrop",
    "explosion",
    "munecos",
    "dios",
    "vida",
    "dar",
    "tp",
    "tormenta",
    "quitar",
    "reiniciar",
];

/// Quién atiende un mensaje.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Destino {
    /// La sala, de cualquiera que haya entrado (`PLAY_EVENTS`).
    Juego,
    /// La sala, solo del anfitrión: ella lo comprueba (`HOST_EVENTS`).
    Anfitrion,
    /// La conexión: entrar, expulsar y el latido.
    Conexion,
    /// La cuenta de quien ya entró (`cuentas`): la sala no se entera, y así tampoco queda en la grabación.
    Cuenta,
}

/// Un mensaje del cliente (`C2S`).
#[derive(Debug)]
pub struct Mensaje {
    pub ev: &'static str,
    pub destino: Destino,
    /// `RATE_LIMITS`: cuántos por segundo.
    limite: f64,
    /// `BLOCKED_WHILE_DOWNED`: quien está abatido no puede.
    pub de_pie: bool,
}

const fn m(ev: &'static str, limite: f64) -> Mensaje {
    Mensaje {
        ev,
        destino: Destino::Juego,
        limite,
        de_pie: false,
    }
}
const fn de_pie(ev: &'static str, limite: f64) -> Mensaje {
    Mensaje {
        de_pie: true,
        ..m(ev, limite)
    }
}
const fn anfitrion(ev: &'static str, limite: f64) -> Mensaje {
    Mensaje {
        destino: Destino::Anfitrion,
        ..m(ev, limite)
    }
}
const fn conexion(ev: &'static str, limite: f64) -> Mensaje {
    Mensaje {
        destino: Destino::Conexion,
        ..m(ev, limite)
    }
}

const fn cuenta(ev: &'static str, limite: f64) -> Mensaje {
    Mensaje {
        destino: Destino::Cuenta,
        ..m(ev, limite)
    }
}

/// Así están en Node: sin fila en `RATE_LIMITS`.
const SIN_LIMITE: f64 = 0.0;

/// Todos los de `C2S`, menos `perf_report` y `channel_offer`: de esos se encargan `informe` y `canal`.
pub const MENSAJES: [Mensaje; 63] = [
    m("player_input", 40.0),
    m("world_resync", 2.0),
    m("map_loading", 2.0),
    m("map_ready", 2.0),
    conexion("alive", 2.0),
    de_pie("player_shoot", 30.0),
    de_pie("player_slide", 6.0),
    m("set_weapon_skins", 4.0),
    m("set_loadout", 6.0),
    de_pie("player_select_throwable", 10.0),
    de_pie("player_detonate", 4.0),
    de_pie("player_jump", 6.0),
    de_pie("player_reload", 6.0),
    de_pie("player_switch_weapon", 12.0),
    de_pie("player_drink", 4.0),
    de_pie("player_heal", 6.0),
    m("player_cancel_heal", 6.0),
    de_pie("player_pickup", 15.0),
    de_pie("crate_take", 15.0),
    de_pie("vehicle_enter", 4.0),
    de_pie("vehicle_exit", 4.0),
    de_pie("vehicle_seat", 4.0),
    de_pie("vehicle_flip", 6.0),
    de_pie("player_drop_weapon", 4.0),
    de_pie("player_melee_hands", 6.0),
    de_pie("player_throw_melee", 4.0),
    m("lobby_chat", 2.0),
    de_pie("player_interact_door", 8.0),
    de_pie("player_break_window", 10.0),
    de_pie("drone_use", 6.0),
    de_pie("drone_input", 40.0),
    de_pie("drone_fire", 8.0),
    conexion("join_lobby", 3.0),
    cuenta("account_import", 1.0),
    cuenta("account_news_seen", 2.0),
    cuenta("account_recovery_new", 1.0),
    cuenta("account_recover", 1.0),
    anfitrion("configure_bots", 6.0),
    anfitrion("add_bot", 6.0),
    anfitrion("clear_bots", 4.0),
    anfitrion("start_game", 2.0),
    anfitrion("reset_lobby", 2.0),
    m("player_forfeit", 2.0),
    conexion("kick_player", 3.0),
    m("transfer_host", 3.0),
    m("practice_dummies_here", 2.0),
    m("dev_spawn_vehicle", 2.0),
    m("dev_teleport", 2.0),
    m("dev_grant_drone", 2.0),
    de_pie("pick_fruit", 4.0),
    de_pie("player_emote", 4.0),
    m("player_ping", 3.0),
    m("set_team", 6.0),
    m("move_team", 8.0),
    anfitrion("set_team_config", 8.0),
    anfitrion("set_resurgence_config", 8.0),
    anfitrion("set_gun_game_config", 8.0),
    anfitrion("set_ctf_config", 8.0),
    de_pie("team_revive", 8.0),
    de_pie("zombie_buy", 8.0),
    m("test_field_cmd", 8.0),
    de_pie("player_interact_attraction", SIN_LIMITE),
    m("set_time_of_day", SIN_LIMITE),
];

/// El mensaje con ese nombre, si se atiende.
pub fn mensaje(ev: &str) -> Option<&'static Mensaje> {
    MENSAJES.iter().find(|m| m.ev == ev)
}

fn numero(v: &Value) -> Option<f64> {
    v.as_f64()
}

/// `Number.isInteger(v)`
fn entero(v: &Value) -> Option<f64> {
    numero(v).filter(|n| js::floor(*n) == *n)
}

fn acotar(v: f64, min: f64, max: f64) -> f64 {
    js::max(min, js::min(max, v))
}

/// `finite(v) ? clamp(v, min, max) : 0`
fn acotado(v: &Value, min: f64, max: f64) -> f64 {
    numero(v).map_or(0.0, |n| acotar(n, min, max))
}

/// `optionalFinite(v)`
fn coordenada(v: &Value) -> Option<f64> {
    numero(v).filter(|n| js::abs(*n) <= MAX_COORD)
}

fn punto(v: &Value, valen: impl Fn(f64, f64, f64) -> bool) -> Option<Value> {
    let (x, y, z) = (numero(&v["x"])?, numero(&v["y"])?, numero(&v["z"])?);
    valen(x, y, z).then(|| json!({ "x": x, "y": y, "z": z }))
}

/// `vec3(v)`
fn vec3(v: &Value) -> Option<Value> {
    punto(v, |x, y, z| {
        [x, y, z].iter().all(|n| js::abs(*n) <= MAX_COORD)
    })
}

/// `s.length` de JS: en unidades UTF-16.
fn largo(s: &str) -> usize {
    s.encode_utf16().count()
}

/// `s.slice(0, n)` de JS.
pub fn recortar(s: &str, n: usize) -> String {
    let unidades: Vec<u16> = s.encode_utf16().take(n).collect();
    String::from_utf16_lossy(&unidades)
}

/// `stripInvisible(s)`: sin caracteres de control ni de los que cambian cómo se pinta el resto.
fn sin_invisibles(s: &str) -> String {
    let se_ve = |c: &char| !matches!(c, '\0'..='\u{1f}' | '\u{7f}'..='\u{9f}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}');
    s.chars().filter(se_ve).collect()
}

/// `\s` de una expresión regular de JS.
fn es_espacio(c: char) -> bool {
    c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}')
}

/// `s.trim()` de JS.
pub fn sin_espacios_al_borde(s: &str) -> &str {
    s.trim_matches(es_espacio)
}

/// `sanitizeName(v)`
fn limpiar_nombre(v: &Value) -> String {
    let nombre = v.as_str().unwrap_or("");
    { sin_invisibles(&recortar(nombre, 256)).chars() }
        .take(32)
        .collect()
}

/// `sanitizeChatText(v)`: sin invisibles, con los espacios colapsados y recortado. Vacío: no se envía.
fn limpiar_charla(v: &Value) -> String {
    let texto = sin_invisibles(&recortar(v.as_str().unwrap_or(""), MAX_CHAT * 4));
    let palabras: Vec<&str> = { texto.split(es_espacio) }
        .filter(|p| !p.is_empty())
        .collect();
    palabras.join(" ").chars().take(MAX_CHAT).collect()
}

/// `id(v)`: un número entero o un texto corto.
fn id(v: &Value) -> Option<Value> {
    let vale = match v {
        Value::String(s) => (1..=MAX_LARGO_ID).contains(&largo(s)),
        _ => entero(v).is_some(),
    };
    vale.then(|| v.clone())
}

/// `{ [k]: id(p[k]) }`
fn solo_id(p: &Value, k: &str) -> Option<Value> {
    Some(json!({ k: id(&p[k])? }))
}

/// `targetIdOf(p)`
fn otro_jugador(p: &Value) -> Option<&str> {
    { p["targetId"].as_str() }.filter(|s| (1..=MAX_LARGO_ID).contains(&largo(s)))
}

/// `teamOrNull(v)`: `None` si no vale. Aquí un campo que falta no es lo mismo que `null`.
fn bando(p: &Value) -> Option<Value> {
    { p.get("team") }
        .filter(|v| v.is_null() || matches!(v.as_str(), Some("A" | "B")))
        .cloned()
}

fn es_si(v: &Value) -> bool {
    *v == Value::Bool(true)
}

/// Uno de la lista, tal como llegó.
fn uno_de<'a>(v: &'a Value, lista: &[&str]) -> Option<&'a str> {
    v.as_str().filter(|s| lista.contains(s))
}

/// `/^[…]{1,max}$/`, con los caracteres que `vale` acepta.
fn es_palabra(s: &str, max: usize, vale: impl Fn(u8) -> bool) -> bool {
    (1..=max).contains(&s.len()) && s.bytes().all(vale)
}

/// `botConfig(p)`
fn config_bots(p: &Value) -> Map<String, Value> {
    let mut out = Map::new();
    let mut elegido = |k: &str, lista: &[&str]| {
        if let Some(v) = uno_de(&p[k], lista) {
            out.insert(k.into(), json!(v));
        }
    };
    elegido("botDifficulty", &DIFICULTADES_BOT);
    elegido("aircraftType", &AVIONES);
    elegido("mapId", &MAPAS);
    elegido("timeOfDay", &HORAS);
    elegido("cloudiness", &NUBOSIDADES);
    if let Some(n) = numero(&p["botCount"]) {
        out.insert("botCount".into(), json!(acotar(js::round(n), 0.0, 8.0)));
    }
    out
}

/// `sanitizers[JOIN_LOBBY]`: la ficha o el código de cuenta que no lo parece se ignora, y entra como alguien nuevo.
fn limpiar_entrada(p: &Value) -> Value {
    let mut out = json!({ "name": limpiar_nombre(&p["name"]) });
    for k in ["resume", "account"] {
        let letra = |b: u8| b.is_ascii_alphanumeric() || b == b'_' || b == b'-';
        let codigo = { p[k].as_str() }.filter(|s| s.len() == 32 && s.bytes().all(letra));
        if let Some(codigo) = codigo {
            out[k] = json!(codigo);
        }
    }
    out
}

/// `sanitizeImport(p)`: lo que el navegador sube una vez a su cuenta, por los mismos filtros que en la sala. Viene del
/// cliente y se puede falsear: por eso los topes (`IMPORT_LIMITS`).
fn limpiar_importacion(p: &Value) -> Value {
    let cuenta = |v: &Value, max: f64| acotar(js::floor(numero(v).unwrap_or(0.0)), 0.0, max) as u64;
    let s = &p["stats"];
    let jugadas = cuenta(&s["games"], 20_000.0);
    json!({
        "stats": {
            "games": jugadas,
            "wins": cuenta(&s["wins"], 20_000.0).min(jugadas),
            "kills": cuenta(&s["kills"], 400_000.0),
        },
        "loadout": equipo_del_catalogo(&p["loadout"]),
        "skins": limpiar_apariencias(&p["skins"]),
        "novedades": cuenta(&p["novedades"], 1_000_000.0),
    })
}

/// `sanitizers[START_GAME]`
fn limpiar_inicio(p: &Value) -> Value {
    if !p.is_object() {
        return json!({ "autoFillBots": false });
    }
    let modos = [
        "autoFillBots",
        "practice",
        "teams",
        "resurgence",
        "gunGame",
        "ctf",
        "zombies",
        "testField",
    ];
    let modos = modos.map(|k| (k.to_string(), json!(es_si(&p[k]))));
    Value::Object(modos.into_iter().chain(config_bots(p)).collect())
}

/// `sanitizers[PLAYER_EMOTE]`
fn limpiar_gesto(p: &Value) -> Option<Value> {
    let id = p.get("id")?;
    if id.is_null() {
        return Some(json!({ "id": null }));
    }
    let id = id.as_str().filter(|s| (1..=24).contains(&largo(s)))?;
    // Number.isSafeInteger
    let seq = entero(&p["seq"]).filter(|n| (0.0..=9_007_199_254_740_991.0).contains(n));
    let mut out = json!({ "id": id });
    if let Some(seq) = seq {
        out["seq"] = json!(seq);
    }
    Some(out)
}

/// `sanitizePing(p)`
fn limpiar_marca(p: &Value) -> Option<Value> {
    let tipo = uno_de(&p["kind"], &["go", "enemy", "clear"])?;
    if tipo == "clear" {
        return Some(json!({ "kind": tipo, "x": 0, "y": 0, "z": 0 }));
    }
    let mut out = vec3(p)?;
    out["kind"] = json!(tipo);
    if let Some(e) = p["label"].as_str().filter(|e| !e.is_empty()) {
        out["label"] = json!(recortar(&sin_invisibles(e), MAX_ETIQUETA));
    }
    Some(out)
}

/// `String(n)` de JS, para un número finito.
pub fn numero_a_texto(n: f64) -> String {
    if n == 0.0 {
        "0".into() // también −0
    } else if js::abs(n) < 1e-6 {
        format!("{n:e}")
    } else if js::abs(n) >= 1e21 {
        format!("{n:e}").replacen('e', "e+", 1)
    } else {
        n.to_string()
    }
}

/// `sanitizeTestFieldCmd(p)`
fn limpiar_campo(p: &Value) -> Option<Value> {
    let cmd = uno_de(&p["cmd"], &COMANDOS_CAMPO)?;
    let vacio = Vec::new();
    let crudos = p["args"].as_array().unwrap_or(&vacio);
    if crudos.len() > 4 {
        return None;
    }
    let argumento = |a: &Value| {
        let s = match a {
            Value::String(s) => s.to_lowercase(),
            _ => numero_a_texto(numero(a)?),
        };
        let vale = |b: u8| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'_' | b':' | b'.' | b'-')
        };
        es_palabra(&s, 40, vale).then_some(s)
    };
    let args = { crudos.iter().map(argumento) }.collect::<Option<Vec<String>>>()?;
    let mut out = json!({ "cmd": cmd, "args": args });
    if !p["at"].is_null() {
        out["at"] = punto(&p["at"], |x, y, z| {
            js::abs(x) <= 400.0 && js::abs(z) <= 400.0 && js::abs(y) <= 1000.0
        })?;
    }
    Some(out)
}

/// Un paso de `player_input`.
fn limpiar_paso(s: &Value) -> Option<Value> {
    let seq = entero(&s["seq"]).filter(|n| *n > 0.0)?;
    Some(json!({
        "seq": seq,
        "moveX": acotado(&s["moveX"], -1.5, 1.5),
        "moveZ": acotado(&s["moveZ"], -1.5, 1.5),
        "yaw": coordenada(&s["yaw"]).unwrap_or(0.0),
        "pitch": acotado(&s["pitch"], -1.45, 1.45),
        "buttons": js::to_uint32(numero(&s["buttons"]).unwrap_or(0.0)) & 0x1ff,
    }))
}

/// `sanitizers[PLAYER_INPUT]`
fn limpiar_pasos(p: &Value) -> Option<Value> {
    if !p.is_object() {
        return None;
    }
    let mut out = Map::new();
    // La posición solo cuenta si llega completa
    if let [Some(x), Some(y), Some(z)] = ["x", "y", "z"].map(|k| coordenada(&p[k])) {
        out.extend([("x", x), ("y", y), ("z", z)].map(|(k, v)| (k.into(), json!(v))));
    }
    for k in ["yaw", "pitch", "animWalk"] {
        if let Some(v) = coordenada(&p[k]) {
            out.insert(k.into(), json!(v));
        }
    }
    for k in [
        "onGround",
        "isSliding",
        "isCrouching",
        "isVaulting",
        "isSwimming",
    ] {
        if p[k].is_boolean() {
            out.insert(k.into(), p[k].clone());
        }
    }
    let modo = |s: &&str| es_palabra(s, 16, |b| b.is_ascii_lowercase() || b == b'_');
    if let Some(v) = p["moveMode"].as_str().filter(modo) {
        out.insert("moveMode".into(), json!(v));
    }
    if let Some(v) = uno_de(&p["state"], &ESTADOS) {
        out.insert("state".into(), json!(v));
    }
    let crudos = p["steps"].as_array().filter(|s| s.len() <= 12);
    let pasos: Vec<Value> = { crudos.into_iter().flatten() }
        .filter_map(limpiar_paso)
        .collect();
    if !pasos.is_empty() {
        out.insert("steps".into(), json!(pasos));
    }
    Some(Value::Object(out))
}

/// `sanitizers[PLAYER_SHOOT]`
fn limpiar_disparo(p: &Value) -> Option<Value> {
    let (origen, dir) = (vec3(&p["origin"])?, direccion(&p["dir"])?);
    let fijado = p["lockId"].as_str();
    Some(json!({
        "origin": origen,
        "dir": dir,
        "viewTime": numero(&p["viewTime"]),
        "cookMs": acotado(&p["cookMs"], 0.0, 20_000.0),
        "target": vec3(&p["target"]),
        "lockId": fijado.filter(|s| (1..=MAX_LARGO_ID).contains(&largo(s))),
        "sup": es_si(&p["sup"]),
        "alt": es_si(&p["alt"]),
        "ads": es_si(&p["ads"]),
    }))
}

/// `sanitizeWeaponSkins(input)`: una apariencia por ranura, la de fábrica si lo pedido no existe.
fn limpiar_apariencias(pedidas: &Value) -> Value {
    let elegida = |(ranura, variantes): &(&str, &[&str])| {
        let v = uno_de(&pedidas[*ranura], variantes).unwrap_or(variantes[0]);
        (ranura.to_string(), json!(v))
    };
    Value::Object(VARIANTES.iter().map(elegida).collect())
}

/// `sanitizeLoadout(input)`: siempre se aparece con el machete.
fn equipo_del_catalogo(p: &Value) -> Value {
    json!({
        "character": uno_de(&p["character"], &PERSONAJES).unwrap_or("auto"),
        "weapon": "fists",
        "parachute": uno_de(&p["parachute"], &PARACAIDAS).unwrap_or("auto"),
    })
}

/// `sanitizers[SET_LOADOUT]`
fn limpiar_equipo(p: &Value) -> Value {
    json!({
        "loadout": equipo_del_catalogo(p),
        "level": numero(&p["level"]).map_or(1.0, |n| acotar(js::round(n), 1.0, 999.0)),
    })
}

/// `sanitizers[PLAYER_INTERACT_ATTRACTION]`
fn limpiar_atraccion(p: &Value) -> Option<Value> {
    let atraccion = uno_de(&p["attraction"], &["ferris", "carousel", "bascule"])?;
    let acciones = match atraccion {
        "bascule" => ["raise", "lower", "toggle"],
        _ => ["toggle_door", "enter", "exit"],
    };
    let accion = uno_de(&p["action"], &acciones)?;
    let cabina = entero(&p["cabinIndex"]).map_or(1.0, |n| acotar(n, 1.0, 24.0));
    Some(json!({ "attraction": atraccion, "action": accion, "cabinIndex": cabina }))
}

/// `Boolean(v)`
fn es_verdad(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(_) => numero(v) != Some(0.0),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// `sanitizers[DRONE_INPUT]`: el Atlas usa los ejes; el Halcón, la mira en el suelo (`ax`, `az`), si está fijada y el
/// disparador de la torreta.
fn limpiar_mandos_dron(p: &Value) -> Value {
    let eje = |k: &str, tope: f64| acotado(&p[k], -tope, tope);
    let mut out = json!({
        "mx": eje("mx", 1.0),
        "mz": eje("mz", 1.0),
        "up": eje("up", 1.0),
        "yaw": eje("yaw", 1000.0),
        "pitch": eje("pitch", 2.0),
        "lock": es_verdad(&p["lock"]),
        "trigger": es_verdad(&p["trigger"]),
    });
    if p["ax"].is_number() && p["az"].is_number() {
        out["ax"] = json!(eje("ax", 2000.0));
        out["az"] = json!(eje("az", 2000.0));
    }
    out
}

/// `sanitizers[DRONE_FIRE]`: el blanco ya lo tiene la sala. `salvo` es una ráfaga en línea desde el punto fijado, en esa
/// dirección del suelo.
fn limpiar_disparo_dron(p: &Value) -> Option<Value> {
    let arma = uno_de(&p["weapon"], &["missile", "gbu", "bt500"])?;
    let mut out = json!({ "weapon": arma, "salvo": es_verdad(&p["salvo"]) });
    if es_verdad(&p["salvo"]) {
        for k in ["dx", "dz"] {
            out[k] = json!(acotado(&p[k], -1.0, 1.0));
        }
    }
    Some(out)
}

/// Una dirección de largo 1.
fn direccion(v: &Value) -> Option<Value> {
    let dir = vec3(v)?;
    let [x, y, z] = ["x", "y", "z"].map(|k| dir[k].as_f64().unwrap_or(0.0));
    let largo = js::hypot(&[x, y, z]);
    (largo >= 1e-6).then(|| json!({ "x": x / largo, "y": y / largo, "z": z / largo }))
}

/// Los datos limpios de un mensaje, o `None` si se descarta (`sanitizers[ev]`). Los que no llevan datos dan `null`, digan
/// lo que digan. Quien no manda nada (`undefined` en Node) llega aquí como `null`: ningún saneador los distingue.
pub fn limpiar(ev: &str, p: &Value) -> Option<Value> {
    let objeto = p.is_object();
    match ev {
        "join_lobby" => Some(limpiar_entrada(p)),
        "configure_bots" => objeto.then(|| Value::Object(config_bots(p))),
        "kick_player" | "transfer_host" => Some(json!({ "targetId": otro_jugador(p)? })),
        "player_emote" => limpiar_gesto(p),
        "player_ping" => limpiar_marca(p),
        "test_field_cmd" => limpiar_campo(p),
        "dev_spawn_vehicle" => {
            let vale = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_';
            let tipo = p["type"].as_str().filter(|s| es_palabra(s, 24, vale))?;
            Some(json!({ "type": tipo, "ride": es_si(&p["ride"]) }))
        }
        "dev_teleport" => {
            let cerca = |k: &str| numero(&p[k]).filter(|n| js::abs(*n) < 5000.0);
            Some(json!({ "x": cerca("x")?, "z": cerca("z")? }))
        }
        "start_game" => Some(limpiar_inicio(p)),
        "set_team" => Some(json!({ "team": bando(p)? })),
        "move_team" => Some(json!({ "targetId": otro_jugador(p)?, "team": bando(p)? })),
        "set_team_config" | "set_resurgence_config" | "set_gun_game_config" | "set_ctf_config" => {
            let cruda = Some(&p["config"]).filter(|c| c.is_object())?;
            let config = match ev {
                "set_team_config" => limpiar_config_equipos(cruda, &EQUIPOS_DE_FABRICA).json(),
                "set_resurgence_config" => {
                    limpiar_config_resurgimiento(cruda, &RESURGIMIENTO_DE_FABRICA).json()
                }
                "set_ctf_config" => limpiar_config_bandera(cruda, &BANDERA_DE_FABRICA).json(),
                _ => limpiar_config_carrera(cruda, &CARRERA_DE_FABRICA).json(),
            };
            Some(json!({ "config": config }))
        }
        "team_revive" => {
            Some(json!({ "targetId": otro_jugador(p)?, "active": es_si(&p["active"]) }))
        }
        "player_input" => limpiar_pasos(p),
        "player_slide" => Some(json!({ "active": es_si(&p["active"]) })),
        "set_weapon_skins" => objeto.then(|| json!({ "skins": limpiar_apariencias(&p["skins"]) })),
        "set_loadout" => objeto.then(|| limpiar_equipo(p)),
        "player_detonate" => Some(json!({})),
        "player_select_throwable" => {
            let tipo = p["type"].as_str()?;
            let existe = EXPLOSIVOS.iter().any(|(k, _)| *k == tipo);
            existe.then(|| json!({ "type": tipo }))
        }
        "player_shoot" => limpiar_disparo(p),
        "player_switch_weapon" => {
            let arma = p["weapon"].as_str()?;
            let existe = arma == "fists" || ARMAS.iter().any(|a| a.id == arma);
            existe.then(|| json!({ "weapon": arma }))
        }
        // Cuál de las bebidas que lleva; la sala comprueba que la lleve
        "player_drink" => {
            let cual = p["drink"]
                .as_str()
                .filter(|d| d.encode_utf16().count() <= 24);
            Some(json!({ "drink": cual.unwrap_or("") }))
        }
        "player_heal" => {
            let cual = uno_de(&p["itemType"], &["bandage"]).unwrap_or("medkit");
            Some(json!({ "itemType": cual }))
        }
        "lobby_chat" => {
            let texto = limpiar_charla(&p["text"]);
            (!texto.is_empty()).then(|| json!({ "text": texto }))
        }
        "player_pickup" => solo_id(p, "lootId"),
        // Modo Zombie: una barrera, un arma de pared, la caja de armas, la mejora, una ventaja o granadas
        "zombie_buy" => {
            let clases = [
                "barrier", "weapon", "box", "perk", "upgrade", "grenade", "revive",
            ];
            let cual = id(&p["id"])?;
            Some(json!({ "kind": uno_de(&p["kind"], &clases)?, "id": cual }))
        }
        "vehicle_enter" | "vehicle_flip" => solo_id(p, "vehicleId"),
        "player_interact_door" => solo_id(p, "doorId"),
        "player_break_window" => solo_id(p, "windowId"),
        "crate_take" => {
            let cual = &p["index"];
            let vale = cual == "all" || entero(cual).is_some_and(|n| (0.0..256.0).contains(&n));
            vale.then_some(())?;
            Some(json!({ "lootId": id(&p["lootId"])?, "index": cual }))
        }
        "player_interact_attraction" => limpiar_atraccion(p),
        "pick_fruit" => {
            let arbol = entero(&p["treeId"]).filter(|n| (0.0..100_000.0).contains(n))?;
            Some(json!({ "treeId": arbol }))
        }
        "set_time_of_day" => {
            let hora = uno_de(&p["timeOfDay"], &["night"]).unwrap_or("day");
            objeto.then(|| json!({ "timeOfDay": hora }))
        }
        "drone_use" | "dev_grant_drone" => {
            Some(json!({ "type": uno_de(&p["type"], &["atlas", "halcon"])? }))
        }
        "drone_input" => objeto.then(|| limpiar_mandos_dron(p)),
        "drone_fire" => limpiar_disparo_dron(p),
        "player_melee_hands" => Some(json!({ "hands": es_si(&p["hands"]) })),
        "player_throw_melee" => Some(json!({ "dir": direccion(&p["dir"])? })),
        "account_import" => objeto.then(|| limpiar_importacion(p)),
        "account_news_seen" => {
            let id = acotar(js::floor(numero(&p["id"])?), 0.0, 1_000_000.0);
            Some(json!({ "id": id }))
        }
        "account_recovery_new" => Some(json!({})),
        // `null` si no tiene forma de código: se contesta que no vale, sin buscarlo
        "account_recover" => {
            let codigo = p["code"].as_str().and_then(cuentas::normalizar_codigo);
            Some(json!({ "code": codigo }))
        }
        _ => Some(Value::Null),
    }
}

/// `burstSeconds`: cuántos segundos de mensajes se pueden juntar.
const RAFAGA_SEG: f64 = 1.5;

/// `RateLimiter`: uno por conexión.
#[derive(Default)]
pub struct Limitador {
    /// Por mensaje: cuántos le quedan y cuándo fue el último (ms).
    cubos: HashMap<&'static str, (f64, f64)>,
}

impl Limitador {
    /// `allow(event)`, con el reloj por fuera.
    pub fn deja(&mut self, m: &Mensaje, ahora: f64) -> bool {
        if m.limite == SIN_LIMITE {
            return true;
        }
        let caben = m.limite * RAFAGA_SEG;
        let (quedan, ultimo) = self.cubos.entry(m.ev).or_insert((caben, ahora));
        *quedan = js::min(caben, *quedan + ((ahora - *ultimo) / 1000.0) * m.limite);
        *ultimo = ahora;
        if *quedan < 1.0 {
            return false;
        }
        *quedan -= 1.0;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn leer(archivo: &str) -> String {
        let ruta = format!("{}/tests/data/{archivo}", env!("CARGO_MANIFEST_DIR"));
        std::fs::read_to_string(&ruta).unwrap_or_else(|e| panic!("{ruta}: {e}"))
    }

    /// ¿El mismo JSON, con los números bit a bit? El orden de las claves no cuenta.
    fn iguales(a: &Value, b: &Value) -> bool {
        match (a, b) {
            (Value::Object(a), Value::Object(b)) => {
                a.len() == b.len() && { a.iter() }
                    .all(|(k, v)| b.get(k).is_some_and(|w| iguales(v, w)))
            }
            (Value::Array(a), Value::Array(b)) => {
                a.len() == b.len() && { a.iter().zip(b) }.all(|(v, w)| iguales(v, w))
            }
            (Value::Number(a), Value::Number(b)) => {
                a.as_f64().map(f64::to_bits) == b.as_f64().map(f64::to_bits)
            }
            _ => a == b,
        }
    }

    /// FIRE_HOLD (bit 8, `PLAYER_INPUT_BUTTONS`) pasa; lo que no es un botón se recorta. Node ya no puede responder
    /// este caso (se borró antes de existir el botón): la máscara de `server/validation.js` era `0x1ff`.
    #[test]
    fn el_paso_deja_pasar_fire_hold_y_recorta_lo_demas() {
        let paso = json!({ "seq": 1, "moveX": 0, "moveZ": 1, "yaw": 0, "pitch": 0, "buttons": 2 | 256 | 4096 });
        assert_eq!(limpiar_paso(&paso).unwrap()["buttons"], json!(2 | 256));
    }

    #[test]
    fn cada_mensaje_se_limpia_o_se_descarta_como_en_node() {
        let archivo = leer("limpieza.jsonl");
        let mut fallas = Vec::new();
        for linea in archivo.lines().skip(1) {
            let v: Value = serde_json::from_str(linea).unwrap();
            let ev = v[0].as_str().unwrap();
            let llego = v[1].as_str().map_or(Value::Null, |t| {
                serde_json::from_str(t).unwrap_or_else(|e| panic!("{ev} {t}: {e}"))
            });
            let sale = limpiar(ev, &llego);
            let bien = match (&sale, v.get(2)) {
                (Some(a), Some(b)) => iguales(a, b),
                (a, b) => a.is_none() && b.is_none(),
            };
            if !bien {
                fallas.push(format!(
                    "{ev} {llego}\n  Node: {:?}\n  Rust: {sale:?}",
                    v.get(2)
                ));
            }
        }
        let n = fallas.len();
        fallas.truncate(8);
        assert!(n == 0, "{n} cargas distintas:\n{}", fallas.join("\n"));
    }

    #[test]
    fn todo_mensaje_se_atiende_con_su_limite_su_destino_y_su_limpieza() {
        let archivo = leer("limpieza.jsonl");
        let v: Value = serde_json::from_str(archivo.lines().next().unwrap()).unwrap();
        let lista = |k: &str| -> Vec<&str> {
            { v[k].as_array().unwrap().iter() }
                .map(|x| x.as_str().unwrap())
                .collect()
        };
        for ev in lista("todos") {
            let Some(m) = mensaje(ev) else {
                let aparte = ["perf_report", "channel_offer"];
                assert!(aparte.contains(&ev), "nadie atiende «{ev}»");
                continue;
            };
            let destino = match ev {
                _ if lista("juego").contains(&ev) => Destino::Juego,
                _ if lista("anfitrion").contains(&ev) => Destino::Anfitrion,
                _ if lista("cuenta").contains(&ev) => Destino::Cuenta,
                _ => Destino::Conexion,
            };
            assert_eq!(m.destino, destino, "{ev}");
            assert_eq!(m.de_pie, lista("bloqueados").contains(&ev), "{ev}");
            assert_eq!(
                m.limite,
                v["limites"][ev].as_f64().unwrap_or(SIN_LIMITE),
                "{ev}"
            );
            // Uno con saneador nunca pasa como `null`
            let con_saneador = lista("conSaneador").contains(&ev);
            let pasa_tal_cual = limpiar(ev, &Value::Null) == Some(Value::Null);
            assert_eq!(pasa_tal_cual, !con_saneador, "{ev}");
        }
        assert_eq!(MENSAJES.len() + 2, lista("todos").len());
        assert_eq!(v["maxBytes"], MAX_BYTES_MENSAJE);
    }

    #[test]
    fn el_limite_deja_pasar_las_mismas_llamadas_que_en_node() {
        let v: Value = serde_json::from_str(&leer("ritmo.json")).unwrap();
        let mut limitador = Limitador::default();
        let mut ahora = v["empieza"].as_f64().unwrap();
        let mut pasan = String::new();
        for llamada in v["llamadas"].as_array().unwrap() {
            ahora += llamada[0].as_f64().unwrap();
            let ev = v["eventos"][llamada[1].as_u64().unwrap() as usize].as_str();
            // Lo que no se atiende tampoco tiene límite en Node
            let pasa = mensaje(ev.unwrap()).is_none_or(|m| limitador.deja(m, ahora));
            pasan.push(if pasa { '1' } else { '0' });
        }
        assert_eq!(pasan, v["pasan"].as_str().unwrap());
    }
}
