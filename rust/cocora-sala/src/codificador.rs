//! El `world_tick` compacto (`WorldTickEncoder` de `shared/snapshotCodec.js`): recuerda lo último que mandó y arma solo lo
//! que cambió, con las filas calientes en binario (`cocora_proto::escribir`).

use crate::avion::Avion;
use cocora_math::js;
use cocora_proto::columnas_datos::{
    DRONES_CALIENTES, DRONES_FRIOS, KEYFRAME_TICKS, STORM_EVERY_TICKS, WILDLIFE_EVERY_TICKS,
};
use cocora_proto::escribir::{Celda, Diferencia, Escritor};
use cocora_proto::Tabla;
use serde_json::{json, Map, Value};
use std::collections::HashMap;

/// Una fila por jugador: su id, lo que cambia casi en cada tick (`PLAYER_HOT_FIELDS`) y lo que cambia rara vez
/// (`PLAYER_COLD_FIELDS`), en el orden de esas listas.
#[derive(Clone, Debug, PartialEq)]
pub struct Fila {
    pub id: String,
    pub caliente: Vec<Celda>,
    pub fria: Vec<Value>,
}

/// El estado completo de un tick (`full` de `encode`).
#[derive(Clone, Debug, PartialEq)]
pub struct Lleno {
    pub t: f64,
    /// `aliveCount`
    pub vivos: f64,
    pub jugadores: Vec<Fila>,
    /// `storm`
    pub tormenta: Value,
    /// `projectiles`: `[id, tipo, x, y, z]`
    pub proyectiles: Vec<Value>,
    /// `placed`: las filas de `packPlaced`
    pub colocados: Vec<Value>,
    /// `drones`: los objetos de `serializeDrones`
    pub drones: Vec<Map<String, Value>>,
    pub avion: Option<Avion>,
    /// Las filas de `serializeWildlife` y `serializeVehicles`, en el orden de `WILDLIFE_FIELDS` y `VEHICLE_FIELDS`.
    pub fauna: Vec<Vec<Celda>>,
    pub vehiculos: Vec<Vec<Celda>>,
    /// `interest`: dónde está cada persona; vacío, todo el mapa.
    pub interes: Vec<[f64; 2]>,
}

/// `WILDLIFE_INTEREST_RADIUS` y `VEHICLE_INTEREST_RADIUS`: hasta dónde (m) se le cuentan a una persona.
const FAUNA_A_LA_VISTA: f64 = 140.0;
const VEHICULOS_A_LA_VISTA: f64 = 180.0;

fn numero(fila: &[Celda], columna: usize) -> f64 {
    match fila[columna] {
        Celda::Num(n) => n,
        _ => 0.0,
    }
}

/// ¿Hay alguien a menos de `radio` m de esta fila de fauna o de vehículos? (`x` y `z` van en las mismas columnas)
fn a_la_vista(fila: &[Celda], interes: &[[f64; 2]], radio: f64) -> bool {
    let (x, z) = (numero(fila, 2), numero(fila, 4));
    let cerca = |&[px, pz]: &[f64; 2]| {
        let (dx, dz) = (x - px, z - pz);
        dx * dx + dz * dz <= radio * radio
    };
    interes.is_empty() || interes.iter().any(cerca)
}

/// `veh.occupants !== ''`
fn va_ocupado(fila: &[Celda]) -> bool {
    matches!(&fila[14], Celda::Texto(t) if !t.is_empty())
}

/// `vehicleIsLive(veh)`: en marcha, en el aire u ocupado; va en cada tick.
fn en_marcha(fila: &[Celda]) -> bool {
    let n = |c| numero(fila, c);
    va_ocupado(fila)
        || js::abs(n(11)) > 0.01
        || js::abs(n(8)) + js::abs(n(10)) + js::abs(n(9)) > 0.01
        || js::to_uint32(n(15)) & 8 == 0
        || n(16) > 0.0
}

/// Un mensaje con sus tablas binarias aparte: en la red son adjuntos de Socket.IO.
#[derive(Clone, Debug, PartialEq)]
pub struct Mensaje {
    pub datos: Value,
    pub binarios: Vec<(&'static str, Vec<u8>)>,
}

/// `WorldTickEncoder`: uno por sala.
#[derive(Clone, Debug, Default)]
pub struct Codificador {
    /// `pidSig`: la última tabla de ids que se mandó.
    ids: Vec<String>,
    /// `lastRows`: la última fila caliente de cada jugador.
    calientes: HashMap<String, Vec<Celda>>,
    /// `coldSig`: lo frío que ya tiene la gente de cada jugador.
    frias: HashMap<String, Vec<Value>>,
    /// `tickCount`
    ticks: u32,
    /// `dronesSent`
    drones_avisados: bool,
    /// `droneSig`: lo frío que ya tiene la gente de cada dron.
    drones_frios: HashMap<String, Vec<Value>>,
    /// `placedSig`
    colocados: Option<Vec<Value>>,
    /// `planeRef` y `planeActive`: si el avión que ya conocen volaba. Uno nuevo solo llega tras `reiniciar`.
    avion: Option<bool>,
    /// `vehSig`: la última fila de cada vehículo.
    vehiculos: HashMap<String, Vec<Celda>>,
}

/// ¿Dan el mismo texto en `JSON.stringify`? En un objeto también cuenta el orden de las claves.
pub(crate) fn mismo_json(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Object(a), Value::Object(b)) => {
            let pares = a.iter().zip(b);
            a.len() == b.len() && { pares }.all(|((k, v), (q, w))| k == q && mismo_json(v, w))
        }
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(v, w)| mismo_json(v, w))
        }
        _ => a == b,
    }
}

/// Los `DRONE_HOT_FIELDS` de un dron.
fn fila_de_dron(d: &Map<String, Value>) -> Vec<Celda> {
    let celda = |c: &&str| match d.get(*c) {
        Some(Value::String(t)) => Celda::Texto(t.clone().into()),
        Some(v) => v.as_f64().map_or(Celda::Nada, Celda::Num),
        None => Celda::Nada,
    };
    DRONES_CALIENTES.iter().map(celda).collect()
}

fn valor_de(c: &Celda) -> Value {
    match c {
        Celda::Nada => Value::Null,
        Celda::Num(n) => json!(n),
        Celda::Texto(t) => json!(t),
    }
}

impl Codificador {
    /// `reset()`: el próximo tick va completo.
    pub fn reiniciar(&mut self) {
        self.ids.clear();
        self.calientes.clear();
        self.frias.clear();
        self.drones_frios.clear();
        self.vehiculos.clear();
        self.avion = None;
        self.ticks = 0;
    }

    /// `encodeKeyframe(full)`: el mismo tick que el último `codificar`, completo y para una sola persona, sin tocar lo que
    /// se da por mandado a las demás.
    pub fn clave(&self, lleno: &Lleno) -> Mensaje {
        let mut uno = Codificador {
            drones_avisados: true, // sin drones también lo dice: pudo quedarse con alguno que ya no está
            ..Codificador::default()
        };
        let mut msg = uno.codificar(&Lleno {
            interes: Vec::new(),
            ..lleno.clone()
        });
        msg.datos["n"] = json!(f64::from(self.ticks) - 1.0);
        msg
    }

    /// `encode(full)`
    pub fn codificar(&mut self, lleno: &Lleno) -> Mensaje {
        let clave = self.ticks.is_multiple_of(KEYFRAME_TICKS);
        let mut msg = json!({ "t": lleno.t, "a": lleno.vivos, "n": self.ticks });
        if clave {
            msg["k"] = json!(1);
        }
        let frios = self.lo_frio_que_cambio(&lleno.jugadores, clave);
        if !frios.is_empty() {
            msg["pc"] = Value::Object(frios);
        }
        self.contar_avion(&mut msg, lleno.avion.as_ref(), clave);
        if clave || self.ticks.is_multiple_of(STORM_EVERY_TICKS) {
            msg["s"] = lleno.tormenta.clone();
        }
        if !lleno.proyectiles.is_empty() {
            msg["x"] = json!(lleno.proyectiles);
        }
        let nuevos = |antes: &Vec<Value>| {
            antes.len() != lleno.colocados.len()
                || !antes
                    .iter()
                    .zip(&lleno.colocados)
                    .all(|(a, b)| mismo_json(a, b))
        };
        if clave || self.colocados.as_ref().is_none_or(nuevos) {
            msg["xp"] = json!(lleno.colocados);
            self.colocados = Some(lleno.colocados.clone());
        }

        // packBinary(msg, keyframe)
        let mut escritor = Escritor::default();
        let ids = || lleno.jugadores.iter().map(|f| &f.id);
        if clave || !ids().eq(&self.ids) {
            self.ids = ids().cloned().collect();
            msg["pid"] = json!(self.ids);
        }
        let filas: Vec<Diferencia> = lleno
            .jugadores
            .iter()
            .enumerate()
            .map(|(i, f)| Diferencia {
                id: i as u16,
                fila: &f.caliente,
                base: { self.calientes.get(&f.id) }
                    .filter(|_| !clave)
                    .map(Vec::as_slice),
            })
            .collect();
        let mut binarios = vec![("pb", escritor.diferencial(Tabla::Jugadores, &filas))];
        if clave {
            self.calientes.clear();
        }
        for f in &lleno.jugadores {
            self.calientes.insert(f.id.clone(), f.caliente.clone());
        }
        if clave || self.ticks.is_multiple_of(WILDLIFE_EVERY_TICKS) {
            let cerca = |f: &&Vec<Celda>| a_la_vista(f, &lleno.interes, FAUNA_A_LA_VISTA);
            let filas: Vec<_> = lleno.fauna.iter().filter(cerca).cloned().collect();
            binarios.push(("wb", escritor.filas(Tabla::Fauna, &filas)));
        }
        let filas = self.vehiculos_que_cambiaron(lleno, clave);
        if !filas.is_empty() {
            binarios.push(("vb", escritor.filas(Tabla::Vehiculos, &filas)));
        }
        // Y una vez más al quedarse sin ninguno, para que el cliente quite el último
        if self.drones_avisados || !lleno.drones.is_empty() {
            let frios = self.drones_que_cambiaron(&lleno.drones, clave);
            if !frios.is_empty() {
                msg["dc"] = Value::Object(frios);
            }
            let filas: Vec<Vec<Celda>> = lleno.drones.iter().map(fila_de_dron).collect();
            binarios.push(("db", escritor.filas(Tabla::Drones, &filas)));
            self.drones_avisados = !lleno.drones.is_empty();
        }
        msg["st"] = escritor.textos.iter().map(valor_de).collect();
        if !escritor.escapes.is_empty() {
            let escapes = escritor.escapes.iter();
            msg["bx"] = escapes
                .map(|e| json!([e.tabla as u8, e.fila, e.columna, valor_de(&e.valor)]))
                .collect();
        }
        self.ticks += 1;
        Mensaje {
            datos: msg,
            binarios,
        }
    }

    /// `msg.pl` y `msg.plc`: dónde va el avión y, si es nuevo o cambió de estado, entero.
    fn contar_avion(&mut self, msg: &mut Value, avion: Option<&Avion>, clave: bool) {
        let Some(a) = avion else {
            msg["pl"] = Value::Null;
            self.avion = None;
            return;
        };
        if !a.activo && !clave && self.avion == Some(false) {
            return; // ya se fue y lo saben
        }
        msg["pl"] = a.fila();
        if clave || self.avion != Some(a.activo) {
            msg["plc"] = a.json();
            self.avion = Some(a.activo);
        }
    }

    /// `msg.v`: los ocupados o cerca de alguien; los parados, solo si cambiaron.
    fn vehiculos_que_cambiaron(&mut self, lleno: &Lleno, clave: bool) -> Vec<Vec<Celda>> {
        let mut salen = Vec::new();
        for fila in &lleno.vehiculos {
            let cerca = va_ocupado(fila) || a_la_vista(fila, &lleno.interes, VEHICULOS_A_LA_VISTA);
            let Celda::Texto(id) = &fila[0] else { continue };
            let ya_lo_tienen = self.vehiculos.get(&**id) == Some(fila);
            if !cerca || (!clave && !en_marcha(fila) && ya_lo_tienen) {
                continue;
            }
            self.vehiculos.insert(id.to_string(), fila.clone());
            salen.push(fila.clone());
        }
        salen
    }

    /// `msg.dc`: por dron, sus `DRONE_COLD_FIELDS` si alguno cambió.
    fn drones_que_cambiaron(
        &mut self,
        drones: &[Map<String, Value>],
        clave: bool,
    ) -> Map<String, Value> {
        let mut cambios = Map::new();
        for d in drones {
            let id = d["id"].as_str().unwrap_or_default();
            let campo = |c: &&str| d.get(*c).cloned().unwrap_or(Value::Null);
            let fria: Vec<Value> = DRONES_FRIOS.iter().map(campo).collect();
            let ya_lo_tienen = |antes: &Vec<Value>| {
                let mut pares = antes.iter().zip(&fria);
                pares.all(|(a, b)| mismo_json(a, b))
            };
            if !clave && self.drones_frios.get(id).is_some_and(ya_lo_tienen) {
                continue;
            }
            self.drones_frios.insert(id.to_string(), fria.clone());
            cambios.insert(id.to_string(), Value::Array(fria));
        }
        if drones.is_empty() {
            self.drones_frios.clear();
        }
        cambios
    }

    /// `msg.pc`: por jugador, la máscara de los campos fríos que cambiaron y sus valores.
    fn lo_frio_que_cambio(&mut self, jugadores: &[Fila], clave: bool) -> Map<String, Value> {
        let mut cambios = Map::new();
        for f in jugadores {
            let todos = (1u32 << f.fria.len()) - 1;
            let mut mascara = 0u32;
            let mut valores = Vec::new();
            match self.frias.get_mut(&f.id).filter(|_| !clave) {
                None => {
                    mascara = todos;
                    valores.extend(f.fria.iter().cloned());
                    self.frias.insert(f.id.clone(), f.fria.clone());
                }
                Some(antes) => {
                    for (i, (a, v)) in antes.iter_mut().zip(&f.fria).enumerate() {
                        if !mismo_json(a, v) {
                            a.clone_from(v);
                            mascara |= 1 << i;
                            valores.push(v.clone());
                        }
                    }
                }
            }
            if mascara != 0 {
                valores.insert(0, json!(mascara));
                cambios.insert(f.id.clone(), Value::Array(valores));
            }
        }
        // Quien se fue: si vuelve con el mismo id, se manda completo
        if self.frias.len() > jugadores.len() {
            self.frias
                .retain(|id, _| jugadores.iter().any(|f| f.id == *id));
        }
        cambios
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tick(ids: &[&str]) -> Lleno {
        let fila = |id: &&str| Fila {
            id: id.to_string(),
            caliente: vec![Celda::Num(0.0); Tabla::Jugadores.columnas().len()],
            fria: vec![json!("rifle"), json!(3)],
        };
        Lleno {
            t: 0.0,
            vivos: 1.0,
            jugadores: ids.iter().map(fila).collect(),
            tormenta: json!({}),
            proyectiles: Vec::new(),
            colocados: Vec::new(),
            drones: Vec::new(),
            avion: None,
            fauna: Vec::new(),
            vehiculos: Vec::new(),
            interes: Vec::new(),
        }
    }

    /// En el Resurgimiento nadie vuelve a la misma partida con su id, así que ninguna partida grabada pasa por aquí.
    #[test]
    fn quien_se_va_y_vuelve_se_manda_completo_y_quien_sigue_no() {
        let mut c = Codificador::default();
        let mut frios = |ids| c.codificar(&tick(ids)).datos.get("pc").cloned();
        assert!(frios(&["a", "b"]).is_some());
        assert_eq!(frios(&["a", "b"]), None);
        assert_eq!(frios(&["a"]), None);
        assert_eq!(frios(&["a", "b"]), Some(json!({ "b": [3, "rifle", 3] })));
    }
}
