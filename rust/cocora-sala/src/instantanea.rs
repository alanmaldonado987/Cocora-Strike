//! Lo que la sala le cuenta a la gente de sí misma (`serializePlayers`, `sendSelfStates` y `emitWorldTick` de
//! `server/gameRoom.js`; `lobbyState` y `serializeWorldState` de `server/room/lobby.js`).

use crate::aviso::Para;
use crate::codificador::{mismo_json, Fila, Lleno};
use crate::explosivos::Puesto;
use crate::jugador::{accesorios_json, armas_json, mapa_json, Jugador};
use crate::resurgimiento::cuantizar;
use crate::sala::Sala;
use cocora_map::escenarios::IdEscenario;
use cocora_math::js;
use cocora_proto::columnas_datos::{CAMPOS_CALIENTES, CAMPOS_FRIOS, CAMPOS_PRIVADOS};
use cocora_proto::escribir::Celda;
use cocora_rules::colocados::{empacar_colocado, Colocado, Dato};
use cocora_rules::datos::RANURAS_ARMAS;
use cocora_rules::equipos::Bando;
use cocora_sim::cobertura::empacar_cobertura;
use serde_json::{json, Map, Value};

/// Los campos de `serializePlayers`, en su orden. `isDummy` (los muñecos de la práctica) no se da aquí.
const CAMPOS_JUGADOR: [&str; 48] = [
    "id",
    "name",
    "isBot",
    "emote",
    "colorIdx",
    "seatIndex",
    "cabinProgress",
    "alive",
    "hp",
    "maxHp",
    "armor",
    "shield",
    "kills",
    "state",
    "x",
    "y",
    "z",
    "vx",
    "vz",
    "vy",
    "lastSeq",
    "yaw",
    "pitch",
    "onGround",
    "animWalk",
    "moveMode",
    "isSliding",
    "isCrouching",
    "jumpAltitude",
    "equipped",
    "mag",
    "isSwimming",
    "breath",
    "isHealing",
    "healingItem",
    "healEnd",
    "weaponSkins",
    "character",
    "team",
    "reviving",
    "downed",
    "parachute",
    "vehicleId",
    "seat",
    "drone",
    "reloading",
    "ads",
    "cover",
];

/// `packFields`: un sí o no viaja como 1 o 0.
fn como_numero(v: Value) -> Value {
    match v {
        Value::Bool(b) => json!(f64::from(u8::from(b))),
        v => v,
    }
}

fn celda(v: Value) -> Celda {
    match como_numero(v) {
        Value::Null => Celda::Nada,
        Value::String(s) => Celda::Texto(s.into()),
        v => Celda::Num(
            v.as_f64()
                .expect("un campo caliente que no es número ni texto"),
        ),
    }
}

impl Jugador {
    /// `isAimingForOthers(p, now)`
    fn se_le_ve_apuntando(&self, ahora: f64) -> bool {
        self.apunta
            && self.en_tierra()
            && !self.cuerpo.is_swimming
            && self.lleva.equipped != "fists"
            && self.recarga_hasta <= ahora
            && self.cura_hasta <= ahora
    }

    /// `p.emote`: el baile en curso y cuántos lleva (`salsa#3`), o vacío.
    fn baile(&self) -> String {
        self.gesto
            .activo
            .map_or(String::new(), |id| format!("{id}#{}", self.bailes))
    }

    /// Un campo de `serializePlayers`. Los que ya no viajan con los demás (`reserveAmmo`…) son `null`.
    fn campo(&self, campo: &str, ahora: f64) -> Value {
        let (c, l) = (&self.cuerpo, &self.lleva);
        let q = |v: f64, n: u32| json!(cuantizar(v, n));
        match campo {
            "id" => json!(self.id),
            "name" => json!(self.nombre),
            "isBot" => json!(self.es_bot),
            "emote" => json!(self.baile()),
            "colorIdx" => json!(self.color),
            "alive" => json!(self.vivo),
            "hp" => json!(self.hp),
            "maxHp" => json!(self.hp_max),
            "armor" => json!(self.blindaje),
            "shield" => json!(l.shield),
            "kills" => json!(self.bajas),
            "state" => json!(c.state),
            "x" => q(c.x, 3),
            "y" => q(c.y, 3),
            "z" => q(c.z, 3),
            "vx" => q(c.vx, 3),
            "vy" => q(c.vy, 3),
            "vz" => q(c.vz, 3),
            "lastSeq" => json!(self.pasos.ultimo),
            "yaw" => q(c.yaw, 3),
            "pitch" => q(c.pitch, 3),
            "onGround" => json!(c.on_ground),
            "animWalk" => q(self.andar, 2),
            "moveMode" => json!(c.move_mode),
            "isSliding" => json!(c.is_sliding),
            "isCrouching" => json!(c.is_crouching),
            "isSwimming" => json!(c.is_swimming),
            "jumpAltitude" => q(self.altura_de_salto, 1),
            "equipped" => json!(l.equipped),
            "mag" => json!(l.armas.get(l.equipped).map_or(0.0, |r| r.mag)),
            "breath" => json!(js::round(self.aliento)),
            "isHealing" => json!(self.cura_hasta > ahora),
            "healingItem" => json!(self.cura.filter(|_| self.cura_hasta > ahora)),
            "healEnd" => json!(self
                .fin_de_cura
                .map_or(String::new(), |r| format!("{r}#{}", self.curas))),
            "weaponSkins" => mapa_json(&l.weapon_skins),
            "character" => json!(self.personaje),
            "parachute" => json!(self.paracaidas),
            "team" => json!(self.bando.map(Bando::id)),
            "reloading" => json!(self.recarga_hasta > ahora),
            "ads" => json!(self.se_le_ve_apuntando(ahora)),
            "cover" => json!(empacar_cobertura(c)),
            "unlockedWeapons" => Value::Object(
                RANURAS_ARMAS
                    .iter()
                    .map(|&id| (id.to_string(), json!(l.armas.tiene(id))))
                    .collect(),
            ),
            // El avión, los vehículos, los drones y los abatidos son de otros modos
            "seatIndex" | "cabinProgress" | "downed" => json!(0.0),
            "seat" => json!(-1.0),
            "drone" => json!(false),
            _ => Value::Null,
        }
    }

    /// El jugador entero, como va en `game_started` y `resumed`.
    fn entero(&self, ahora: f64) -> Value {
        let campos = CAMPOS_JUGADOR.into_iter().chain(["unlockedWeapons"]);
        Value::Object(
            campos
                .map(|k| (k.to_string(), self.campo(k, ahora)))
                .collect(),
        )
    }

    fn fila(&self, ahora: f64) -> Fila {
        Fila {
            id: self.id.clone(),
            caliente: CAMPOS_CALIENTES.map(|k| celda(self.campo(k, ahora))).into(),
            fria: CAMPOS_FRIOS
                .map(|k| como_numero(self.campo(k, ahora)))
                .into(),
        }
    }

    /// `selfStateOf(p)`, con las principales ya en su tecla.
    fn lo_privado(&self) -> Value {
        let l = &self.lleva;
        let campo = |k: &str| match k {
            "reserveAmmo" => json!(l.reserve_ammo),
            "medkits" => json!(l.medkits),
            "bandages" => json!(l.bandages),
            "throwables" => mapa_json(&l.throwables),
            "attachments" => accesorios_json(&self.accesorios),
            "primaries" => json!(l.primaries),
            _ => unreachable!("PLAYER_PRIVATE_FIELDS tiene «{k}»"),
        };
        Value::Object(
            CAMPOS_PRIVADOS
                .iter()
                .map(|&k| (k.to_string(), campo(k)))
                .collect(),
        )
    }

    /// Con qué aparece una persona: sus armas con sus cargadores y su reserva.
    fn armamento(&self) -> Value {
        json!({ "weapons": armas_json(&self.lleva.armas), "reserveAmmo": self.lleva.reserve_ammo })
    }
}

impl Sala {
    /// `sendSelfStates({ force })`: a cada persona, lo que solo le importa a ella, si cambió.
    pub(crate) fn mandar_lo_privado(&mut self, a_todos: bool) {
        self.sincronizar_principales();
        let mut salen = Vec::new();
        for p in self.jugadores.values_mut() {
            if p.es_bot || p.mirando {
                continue;
            }
            let ahora = p.lo_privado();
            let igual = p.privado.as_ref().is_some_and(|v| mismo_json(v, &ahora));
            if a_todos || !igual {
                p.privado = Some(ahora.clone());
                salen.push((p.id.clone(), ahora));
            }
        }
        for (id, datos) in salen {
            self.emitir_a(&id, "self_state", datos);
        }
    }

    /// `serializePlayers()`
    fn todos_los_jugadores(&self) -> Value {
        let gente = self.jugadores.values().filter(|p| !p.mirando);
        Value::Object(
            gente
                .map(|p| (p.id.clone(), p.entero(self.ahora)))
                .collect(),
        )
    }

    /// `serializeWorldState()`: el botín, las puertas, los vidrios y los contenedores. Lo demás es de otros mapas.
    fn estado_del_mundo(&self) -> Map<String, Value> {
        let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
        let puertas = mapa.puertas.iter().zip(&self.puertas).map(|(d, e)| {
            json!({ "id": d.id, "isOpen": e.abierta, "hp": e.hp, "destroyed": e.destruida })
        });
        let vidrios = mapa.vidrios.iter().zip(&self.vidrios_rotos);
        let rotos = vidrios.filter(|(_, &roto)| roto).map(|(v, _)| json!(v.id));
        let contenedores = mapa.contenedores.iter().filter(|c| c.destroyed);
        let partes = [
            ("loot", self.botin.values().map(|o| o.json()).collect()),
            ("doors", puertas.collect()),
            ("brokenWindows", rotos.collect()),
            ("houseDamage", json!([])),
            ("bridgeDamage", json!([])),
            (
                "containers",
                contenedores.map(|c| json!(c.id)).collect::<Value>(),
            ),
            ("maleconDestroyed", json!([])),
            ("attractionState", Value::Null),
            ("maleconFruits", json!([])),
            ("wildlife", json!([])),
        ];
        partes
            .map(|(k, v)| (k.to_string(), v))
            .into_iter()
            .collect()
    }

    /// `this.storm`: en Resurgimiento no se cierra.
    fn tormenta_json(&self) -> Value {
        let t = self.tormenta;
        json!({
            "centerX": t.x,
            "centerZ": t.z,
            "radius": t.radio,
            "startRadius": t.radio,
            "targetRadius": t.radio,
            "phaseIndex": 0,
            "state": "waiting",
            "timer": t.timer,
            "dps": 0,
        })
    }

    /// Lo que llevan igual `game_started`, `joined_midgame` y `resumed`: la partida, el mapa y el mundo como está.
    fn partida_en_curso(&self) -> Map<String, Value> {
        let mut v = self.estado_del_mundo();
        for (k, dato) in [
            ("matchId", json!(self.numero_partida)),
            ("seed", json!(self.seed)),
            ("mapId", json!(self.map_id)),
            ("timeOfDay", json!(self.hora())),
            ("cloudiness", json!(self.nubosidad)),
            ("plane", Value::Null),
            ("storm", self.tormenta_json()),
            ("botDifficulty", json!(self.nivel_bots.id)),
            ("teams", self.marcador()),
        ] {
            v.insert(k.to_string(), dato);
        }
        v
    }

    /// `emitTeamGameStarted()`
    pub(crate) fn avisar_inicio(&mut self) {
        self.codificador.reiniciar();
        self.mandar_lo_privado(true);
        self.ultimo_final = None;
        self.numero_partida += 1.0;
        let personas = self.jugadores.values().filter(|p| !p.es_bot);
        let armas: Map<_, _> = personas.map(|p| (p.id.clone(), p.armamento())).collect();
        let mut datos = self.partida_en_curso();
        datos.insert("players".into(), self.todos_los_jugadores());
        datos.insert("practice".into(), json!(false));
        datos.insert("practiceLoadouts".into(), Value::Object(armas));
        self.emitir("game_started", Value::Object(datos));
    }

    /// `joined_midgame`: a quien entra con la partida en curso, para mirarla.
    pub(crate) fn contar_a_quien_mira(&mut self, id: &str) {
        let mut datos = self.partida_en_curso();
        datos.insert("selfId".into(), json!(id));
        self.emitir_a(id, "joined_midgame", Value::Object(datos));
    }

    /// `resumed`: a quien vuelve de un corte con la partida en curso.
    pub(crate) fn contar_a_quien_vuelve(&mut self, id: &str) {
        let p = &self.jugadores[id];
        let mut datos = self.partida_en_curso();
        datos.insert("selfId".into(), json!(id));
        datos.insert("alive".into(), json!(p.en_juego()));
        datos.insert("players".into(), self.todos_los_jugadores());
        datos.insert("practice".into(), json!(false));
        if p.en_juego() {
            datos.insert("practiceLoadouts".into(), json!({ id: p.armamento() }));
        }
        self.emitir_a(id, "resumed", Value::Object(datos));
    }

    /// `requestKeyframe(playerId)`
    pub fn pedir_clave(&mut self, id: &str) {
        self.piden_clave.insert(id.to_string());
    }

    /// `emitWorldTick(full)`: a todos, lo que cambió; a quien pidió fotograma clave, el tick completo.
    pub(crate) fn mandar_instantanea(&mut self, t: f64) {
        let lleno = self.tick_completo(t);
        let msg = self.codificador.codificar(&lleno);
        let sin_tick = std::mem::take(&mut self.sin_tick);
        let mut piden = std::mem::take(&mut self.piden_clave);
        piden.retain(|id| !sin_tick.contains(id));
        if piden.is_empty() && sin_tick.is_empty() {
            self.emitir_mensaje(Para::Todos, "world_tick", msg);
            return;
        }
        let completo = (!piden.is_empty()).then(|| {
            if msg.datos.get("k").is_some() {
                msg.clone()
            } else {
                self.codificador.clave(&lleno)
            }
        });
        let menos = piden.iter().cloned().chain(sin_tick).collect();
        self.emitir_mensaje(Para::Menos(menos), "world_tick", msg);
        if let Some(completo) = completo {
            self.emitir_mensaje(
                Para::Estos(piden.into_iter().collect()),
                "world_tick",
                completo,
            );
        }
    }

    fn tick_completo(&self, t: f64) -> Lleno {
        let gente = || self.jugadores.values().filter(|p| !p.mirando);
        let s = self.tormenta;
        let mut proyectiles = Vec::new();
        let mut colocados = Vec::new();
        for (id, p) in &self.proyectiles {
            let [x, y, z] = p.pos;
            let Some(puesto) = &p.puesto else {
                let q = |v: f64| cuantizar(v, 2);
                proyectiles.push(json!([id, p.tipo, q(x), q(y), q(z)]));
                continue;
            };
            let (armada_en, sensor_len, sensor_slope) = match *puesto {
                Puesto::Mina {
                    armada,
                    largo,
                    pendiente,
                } => (Some(armada), largo, pendiente),
                Puesto::Carga { .. } => (None, 0.0, 0.0),
            };
            let fila = empacar_colocado(
                &Colocado {
                    id: "",
                    tipo: p.tipo,
                    pos: p.pos,
                    normal: Some(p.normal),
                    yaw: p.yaw,
                    armada_en,
                    sensor_len,
                    sensor_slope,
                    dueno: Some(&p.dueno),
                    vehiculo: None,
                },
                self.ahora,
            );
            let fila = fila.into_iter().map(|d| match d {
                Dato::Texto(t) => json!(t),
                Dato::Num(n) => json!(n),
            });
            let mut fila: Vec<Value> = fila.collect();
            fila[0] = json!(id); // en Node el id es un número
            colocados.push(json!(fila));
        }
        Lleno {
            t,
            vivos: gente().filter(|p| p.vivo).count() as f64,
            jugadores: gente().map(|p| p.fila(self.ahora)).collect(),
            tormenta: json!({
                "centerX": cuantizar(s.x, 1),
                "centerZ": cuantizar(s.z, 1),
                "radius": cuantizar(s.radio, 2),
                "targetRadius": s.radio,
                "state": "waiting",
                "timer": js::ceil(s.timer),
                "phaseIndex": 1,
                "dps": 0,
            }),
            proyectiles,
            colocados,
        }
    }

    /// `this.timeOfDay`
    pub(crate) fn hora(&self) -> &'static str {
        if self.de_noche {
            "night"
        } else {
            "day"
        }
    }

    /// `lobbyChosenMapId()`: el mapa elegido para los demás modos.
    fn mapa_elegido(&self) -> &'static str {
        if IdEscenario::desde(self.mapa_siguiente).is_some() {
            self.mapa_de_sala
        } else {
            self.mapa_siguiente
        }
    }

    /// `lobbyState()`
    pub fn estado_de_sala(&self) -> Value {
        let ficha = |p: &Jugador| {
            let mut v = json!({
                "id": p.id,
                "name": p.nombre,
                "isBot": p.es_bot,
                "colorIdx": p.color,
                "character": p.personaje,
                "parachute": p.paracaidas,
                "spectating": p.mirando,
                "team": p.bando_elegido.map(Bando::id),
            });
            if !p.es_bot {
                v["weaponSkins"] = p.skins_elegidas.as_ref().map_or(Value::Null, mapa_json);
                v["level"] = json!(p.nivel);
                v["emote"] = json!(p.baile());
            }
            v
        };
        json!({
            "phase": self.fase.id(),
            "players": self.jugadores.values().map(ficha).collect::<Vec<_>>(),
            "botCount": self.jugadores.values().filter(|p| p.es_bot).count(),
            "botDifficulty": self.nivel_bots.id,
            "aircraftType": self.avion,
            "mapId": self.mapa_elegido(),
            "timeOfDay": self.hora(),
            "cloudiness": self.nubosidad,
            "hostId": self.anfitrion,
            "nextSeed": self.semilla_siguiente,
            "nextMapId": self.mapa_siguiente,
            "resurgenceConfig": self.config_resurgimiento.json(),
            "gunGameConfig": self.config_carrera.json(),
            "teamConfig": self.config_equipos.json(),
            "countdown": null,
        })
    }

    /// `broadcastLobbyState()`
    pub(crate) fn avisar_sala(&mut self) {
        let datos = self.estado_de_sala();
        self.emitir("lobby_state", datos);
    }
}
