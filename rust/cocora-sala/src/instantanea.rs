//! Lo que la sala le cuenta a la gente de sí misma (`serializePlayers`, `sendSelfStates` y `emitWorldTick` de
//! `server/gameRoom.js`; `lobbyState` y `serializeWorldState` de `server/room/lobby.js`).

use crate::avion::Avion;
use crate::aviso::Para;
use crate::codificador::{mismo_json, Fila, Lleno};
use crate::drones::Dron;
use crate::explosivos::Puesto;
use crate::jugador::{accesorios_json, armas_json, mapa_json, Jugador};
use crate::resurgimiento::cuantizar;
use crate::sala::Sala;
use crate::tormenta::EstadoTormenta;
use cocora_math::js;
use cocora_proto::columnas_datos::{CAMPOS_CALIENTES, CAMPOS_FRIOS, CAMPOS_PRIVADOS};
use cocora_proto::escribir::Celda;
use cocora_rules::colocados::{empacar_colocado, Colocado, Dato};
use cocora_rules::datos::RANURAS_ARMAS;
use cocora_rules::equipos::{son_aliados, Bando};
use cocora_rules::proteccion::SHIELD_MAX;
use cocora_sim::cobertura::empacar_cobertura;
use serde_json::{json, Map, Value};

/// Los campos de `serializePlayers`, en su orden. A los muñecos de la Práctica, `entero` les suma `isDummy`.
const CAMPOS_JUGADOR: [&str; 45] = [
    "id",
    "name",
    "isBot",
    "emote",
    "colorIdx",
    "seatIndex",
    "cabinProgress",
    "alive",
    "maxHp",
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

/// `NEAR_STATE_RADIUS`: hasta dónde (m) se conoce la vida y el cargador de un rival.
const DE_CERCA_M: f64 = 40.0;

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
            "maxHp" => json!(self.hp_max),
            // A toda la sala, solo si lleva: lo que le queda va en `near_state`
            "shield" => json!(if l.shield > 0.0 { SHIELD_MAX } else { 0.0 }),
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
            "seatIndex" => json!(self.cabina.asiento),
            "cabinProgress" => q(self.cabina.avance, 3),
            "reviving" => json!(self.reviviendo.as_ref().map(|r| &r.a)),
            "downed" => json!(self
                .abatido
                .as_ref()
                .map_or(0.0, |a| js::max(1.0, js::ceil((a.hasta - ahora) / 1000.0)))),
            "vehicleId" => json!(c.vehicle_id),
            "seat" => json!(if c.vehicle_id.is_some() { c.seat } else { -1.0 }),
            "drone" => json!(self.dron.is_some()),
            _ => Value::Null,
        }
    }

    /// El jugador entero, como va en `game_started` y `resumed`.
    fn entero(&self, ahora: f64) -> Value {
        let campos = CAMPOS_JUGADOR.into_iter().chain(["unlockedWeapons"]);
        let mut v: Map<String, Value> = campos
            .map(|k| (k.to_string(), self.campo(k, ahora)))
            .collect();
        if self.muneco {
            v.insert("isDummy".into(), json!(true));
        }
        Value::Object(v)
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
            "drinks" => json!(self.bebidas),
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

    /// `loadout` de `resurgence_respawn` y `gun_game_level`: el armamento, lo que empuña y sus curas.
    pub(crate) fn lleva_puesto(&self) -> Value {
        let mut v = self.armamento();
        v["equipped"] = json!(self.lleva.equipped);
        v["bandages"] = json!(self.lleva.bandages);
        v["medkits"] = json!(self.lleva.medkits);
        v
    }
}

impl Sala {
    /// `sendSelfStates({ force })`: a cada persona, lo que solo le importa a ella y la vida de quien ve de cerca, si
    /// cambió.
    pub(crate) fn mandar_lo_privado(&mut self, a_todos: bool) {
        self.sincronizar_principales();
        for i in 0..self.jugadores.len() {
            if self.jugadores[i].es_bot {
                continue;
            }
            let cerca = self.a_quien_ve_de_cerca(i);
            let p = &mut self.jugadores[i];
            let id = p.id.clone();
            let cambio = |antes: &mut Option<Value>, ahora: Value| {
                let igual = antes.as_ref().is_some_and(|v| mismo_json(v, &ahora));
                (a_todos || !igual).then(|| antes.insert(ahora).clone())
            };
            let suyo = (!p.mirando).then(|| p.lo_privado());
            let suyo = suyo.and_then(|v| cambio(&mut p.privado, v));
            let cerca = cambio(&mut p.cerca, cerca);
            if let Some(datos) = suyo {
                self.emitir_a(&id, "self_state", datos);
            }
            if let Some(datos) = cerca {
                self.emitir_a(&id, "near_state", datos);
            }
        }
    }

    /// `seesVitals(viewer, target)`: ¿conoce la vida y el cargador de `otro`? De sí mismo, de su bando y de quien tiene
    /// cerca (de su cuerpo o del dron que maneja); muerto u observando, de todos.
    fn conoce_la_vida(&self, quien: &Jugador, otro: &Jugador) -> bool {
        if quien.id == otro.id || !quien.en_juego() || son_aliados(quien.ficha(), otro.ficha()) {
            return true;
        }
        let c = &otro.cuerpo;
        let cerca = |[x, y, z]: [f64; 3]| {
            let (dx, dy, dz) = (x - c.x, y - c.y, z - c.z);
            dx * dx + dy * dy + dz * dz <= DE_CERCA_M * DE_CERCA_M
        };
        let dron = { quien.dron.as_ref() }.and_then(|d| self.drones.get(d));
        cerca([quien.cuerpo.x, quien.cuerpo.y, quien.cuerpo.z])
            || dron.is_some_and(|d| cerca(d.vuelo.pos))
    }

    /// `nearStateOf(viewer)`: `{ id: [hp, mag, armor, shield] }`
    fn a_quien_ve_de_cerca(&self, i: usize) -> Value {
        let quien = &self.jugadores[i];
        let se_cuenta = |p: &&Jugador| {
            !p.mirando && (p.vivo || p.id == quien.id) && self.conoce_la_vida(quien, p)
        };
        let fila = |p: &Jugador| {
            let l = &p.lleva;
            let mag = l.armas.get(l.equipped).map_or(0.0, |r| r.mag);
            (p.id.clone(), json!([p.hp, mag, p.blindaje, l.shield]))
        };
        let gente = self.jugadores.values().filter(se_cuenta);
        Value::Object(gente.map(fila).collect())
    }

    /// `emitHidingVitals(event, payload, target, fields, also)`: a quien no conoce la vida de `de` le llega sin ella.
    /// `tambien`: quien le pegó sí la recibe.
    pub(crate) fn emitir_sin_la_vida(
        &mut self,
        nombre: &'static str,
        datos: Value,
        de: usize,
        tambien: Option<&str>,
    ) {
        let otro = &self.jugadores[de];
        let gente = self.jugadores.values();
        let ciegos = gente.filter(|p| {
            !p.es_bot && Some(p.id.as_str()) != tambien && !self.conoce_la_vida(p, otro)
        });
        let ciegos: Vec<String> = ciegos.map(|p| p.id.clone()).collect();
        if ciegos.is_empty() {
            self.emitir(nombre, datos);
            return;
        }
        let mut sin = datos.clone();
        if let Value::Object(m) = &mut sin {
            for k in ["hp", "hpBefore", "armor", "shield"] {
                m.remove(k);
            }
        }
        self.emitir_para(Para::Menos(ciegos.clone()), nombre, datos);
        self.emitir_para(Para::Estos(ciegos), nombre, sin);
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
        let plano = &self.plano;
        let puertas = plano.puertas.iter().zip(&self.puertas).map(|(d, e)| {
            json!({ "id": d.id, "isOpen": e.abierta, "hp": e.hp, "destroyed": e.destruida })
        });
        let vidrios = plano.vidrios.iter().zip(&self.vidrios_rotos);
        let rotos = vidrios.filter(|(_, &roto)| roto).map(|(v, _)| json!(v.id));
        let contenedores = plano.contenedores.iter().filter(|c| c.destroyed);
        let partes = [
            ("loot", self.botin.values().map(|o| o.json()).collect()),
            ("doors", puertas.collect()),
            ("brokenWindows", rotos.collect()),
            ("houseDamage", json!(self.casas_rotas())),
            ("bridgeDamage", json!(self.puentes_rotos())),
            (
                "containers",
                contenedores.map(|c| json!(c.id)).collect::<Value>(),
            ),
            ("maleconDestroyed", json!(self.estructuras_caidas())),
            ("attractionState", self.atracciones_json()),
            ("maleconFruits", json!(self.fruta_que_falta())),
            ("wildlife", self.fauna_json()),
        ];
        partes
            .map(|(k, v)| (k.to_string(), v))
            .into_iter()
            .collect()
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
            (
                "plane",
                { self.avion.as_ref() }.map_or(Value::Null, Avion::json),
            ),
            ("storm", self.tormenta.json()),
            ("botDifficulty", json!(self.nivel_bots.id)),
            ("teams", self.marcador()),
        ] {
            v.insert(k.to_string(), dato);
        }
        if let Some(zombis) = self.estado_de_zombis() {
            v.insert("zombies".into(), zombis);
        }
        v
    }

    /// `emitTeamGameStarted()`, y el `game_started` de `startGame` en Battle Royale.
    pub(crate) fn avisar_inicio(&mut self) {
        self.codificador.reiniciar();
        self.mandar_lo_privado(true);
        self.ultimo_final = None;
        self.numero_partida += 1.0;
        let mut datos = self.partida_en_curso();
        datos.insert("players".into(), self.todos_los_jugadores());
        datos.insert("practice".into(), json!(self.practica));
        if self.partida.is_some() || self.practica {
            let personas = self.jugadores.values().filter(|p| !p.es_bot);
            let armas = personas.map(|p| (p.id.clone(), p.armamento())).collect();
            datos.insert("practiceLoadouts".into(), Value::Object(armas));
        }
        if self.partida.is_none() || self.en_zombis() {
            datos.remove("teams");
        }
        if self.campo_de_pruebas {
            datos.insert("testField".into(), json!(true));
        }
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
        datos.insert("practice".into(), json!(self.practica));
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
        let fases = self.plano.zona.fases.len();
        let mut tormenta = json!({
            "centerX": cuantizar(s.centro[0], 1),
            "centerZ": cuantizar(s.centro[1], 1),
            "radius": cuantizar(s.radio, 2),
            "targetRadius": s.radio_meta,
            "state": s.estado.id(),
            "timer": js::ceil(s.timer),
            "phaseIndex": fases.min(s.fase + 1),
            "dps": s.dps,
        });
        if s.estado == EstadoTormenta::Cerrandose && !s.centro_fijo {
            tormenta["targetCenterX"] = json!(cuantizar(s.meta[0], 1));
            tormenta["targetCenterZ"] = json!(cuantizar(s.meta[1], 1));
        }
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
                    vehiculo: { p.sobre.as_ref() }.map(|s| (&*s.id, s.en, s.normal)),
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
            vivos: gente().filter(|p| p.sigue_vivo()).count() as f64,
            jugadores: gente().map(|p| p.fila(self.ahora)).collect(),
            tormenta,
            proyectiles,
            colocados,
            drones: self.drones.values().map(Dron::fila).collect(),
            avion: self.avion.clone(),
            fauna: { self.fauna.iter() }
                .filter(|(_, a)| a.vivo)
                .map(|(id, a)| a.celdas(id))
                .collect(),
            vehiculos: self.filas_de_vehiculos(),
            interes: { self.jugadores.values() }
                .filter(|p| !p.es_bot)
                .map(|p| [p.cuerpo.x, p.cuerpo.z])
                .collect(),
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
            "aircraftType": self.avion_elegido,
            "mapId": self.mapa_elegido(),
            "timeOfDay": self.hora(),
            "cloudiness": self.nubosidad,
            "hostId": self.anfitrion,
            "nextSeed": self.semilla_siguiente,
            "nextMapId": self.mapa_siguiente,
            "resurgenceConfig": self.config_resurgimiento.json(),
            "gunGameConfig": self.config_carrera.json(),
            "ctfConfig": self.config_bandera.json(),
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
