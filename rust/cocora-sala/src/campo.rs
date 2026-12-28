//! El campo de pruebas (`server/room/testField.js`): el mapa plano que solo abre quien es anfitrión y está a solas. Es una
//! Práctica en tierra, sin avión, que no se acaba: quien cae reaparece, y la consola hace aparecer cosas.

use crate::avion::Cabina;
use crate::explosivos::LANZABLE;
use crate::jugador::{armas_json, mapa_json, Gesto, Punto};
use crate::paquetes::Paquetes;
use crate::sala::{Fase, NoEntra, Sala};
use crate::tormenta::Tormenta;
use cocora_map::plano::{
    buscar_piso, piso_en, pisos, plaza_de_vehiculo, Sitio, APARICION, POLIGONO, SEMILLA_PLANO,
};
use cocora_math::{js, Mulberry32};
use cocora_rules::arma::tipo_botin;
use cocora_rules::caja::contenido_del_paquete;
use cocora_rules::datos::{ESPECIES, EXPLOSIVOS};
use cocora_rules::dron::TipoDron;
use cocora_rules::fauna::especie;
use cocora_rules::proteccion::{ARMOR_MAX, SHIELD_MAX};
use cocora_rules::rayos::V3;
use cocora_sim::colision::o_cero;
use cocora_sim::config_datos::{move_mode, player_state, swim_config, TIPOS_VEHICULO, WORLD_HALF};
use cocora_sim::mapa::MapaFisico;
use cocora_sim::vehiculo::tipo_vehiculo;
use serde_json::{json, Value};
use std::f64::consts::PI;

/// `DEAD_BOT_REMOVE_MS`: da tiempo a ver la caída.
const RETIRAR_BOT_MS: f64 = 5000.0;
/// `TEST_FIELD_RESPAWN_MS`
const REAPARECER_MS: f64 = 3000.0;
/// `TEST_FIELD_MAX_BOTS`, sin contar los muñecos.
const TOPE_DE_BOTS: usize = 16;
/// `TEST_FIELD_MAX_REACH`: hasta dónde (m) se puede hacer aparecer algo.
const ALCANCE: f64 = 200.0;
/// Lo que se lanza y lo que estalla si no se dice cuál.
const FRAGMENTACION: &str = "v2:granada-fragmentacion";

/// Lo que contesta un comando: el texto, o por qué no se pudo (`TestFieldError`).
type Respuesta = Result<String, String>;

/// `clampWorld(v)`
fn en_el_mapa(v: f64) -> f64 {
    let limite = WORLD_HALF - 4.0;
    js::max(-limite, js::min(limite, v))
}

/// `v.toFixed(0)`
fn redondo(v: f64) -> String {
    js::to_fixed(v, 0).to_string()
}

/// `Number(palabra)` de un argumento ya saneado (`TEST_FIELD_ARG_RE`: minúsculas, cifras y `_:.-`).
fn numero(palabra: &str) -> f64 {
    let base = match palabra.get(..2) {
        Some("0x") => 16,
        Some("0o") => 8,
        Some("0b") => 2,
        _ if palabra.bytes().all(|b| b"0123456789.-e".contains(&b)) => {
            return palabra.parse().unwrap_or(f64::NAN);
        }
        _ => return f64::NAN,
    };
    let cifras = palabra[2..].chars().map(|c| c.to_digit(base));
    let suma = |v: f64, c: Option<u32>| c.map(|c| v * f64::from(base) + f64::from(c));
    let valor = cifras.into_iter().try_fold(0.0, suma);
    valor.filter(|_| palabra.len() > 2).unwrap_or(f64::NAN)
}

/// `Object.keys(tabla).join(', ')`
fn opciones(ids: impl Iterator<Item = &'static str>) -> String {
    ids.collect::<Vec<_>>().join(", ")
}

impl Sala {
    /// `startTestField()`: lo abre, o lo rehace con `reiniciar`. Solo con una persona en la sala.
    pub fn abrir_campo(&mut self) -> Result<bool, NoEntra> {
        if self.fase == Fase::Jugando && !self.campo_de_pruebas {
            return Ok(false);
        }
        if self.jugadores.values().filter(|p| !p.es_bot).count() != 1 {
            return Ok(false);
        }
        self.jugadores.retain(|_, p| !p.es_bot);
        self.jugadores[0].gesto.activo = None;
        self.borrar_partida();
        self.quitar_munecos();
        self.practica = true;
        self.campo_de_pruebas = true;
        self.tormenta_de_campo = false;

        self.semilla_siguiente = SEMILLA_PLANO;
        // El mapa plano sale de la semilla reservada, con el generador del Valle
        self.armar_este_mapa("cocora")?;
        self.empezar_tormenta(self.seed + 77.0);
        self.sin_explosivos();
        self.sin_drones();
        self.reponer_puentes();
        self.paquetes = Paquetes::solo_pedidos();
        self.sacar_vehiculos();
        self.botin.clear();
        self.sin_fauna();

        self.jugadores[0].empezar_royale(true);
        self.poner_en_campo(0, APARICION);
        self.poner_munecos([POLIGONO.x, POLIGONO.z], POLIGONO.yaw);
        self.avisar_inicio();
        Ok(true)
    }

    /// `this.storm = this.createInitialStorm(createRNG(semilla))`
    fn empezar_tormenta(&mut self, semilla: f64) {
        self.azar_partida = Mulberry32::new(js::to_uint32(semilla));
        let azar = &mut self.azar_partida;
        self.tormenta = Tormenta::inicial(&self.plano.zona, || azar.next_f64());
    }

    /// `endTestField()`
    pub(crate) fn cerrar_campo(&mut self) {
        self.campo_de_pruebas = false;
        self.tormenta_de_campo = false;
        for p in self.jugadores.values_mut() {
            p.dios = false;
            p.caido_en = 0.0;
        }
    }

    /// `testFieldVehicleSpots()`: uno de cada tipo, en las plazas del hangar.
    pub(crate) fn plazas_del_hangar() -> impl Iterator<Item = (&'static str, V3)> {
        TIPOS_VEHICULO.iter().enumerate().map(|(i, t)| {
            let s = plaza_de_vehiculo(i);
            (t.id, [s.x, s.z, s.yaw])
        })
    }

    /// `testFieldPlace(p, x, z, yaw)`: de pie ahí, quieto y sin nada a medias.
    fn poner_en_campo(&mut self, i: usize, en: Sitio) {
        if self.jugadores[i].sentado() {
            self.bajar(i, true);
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let y = mapa.suelo(en.x, en.z, None);
        let p = &mut self.jugadores[i];
        if p.cura_hasta > 0.0 {
            p.acabo_la_cura("cancel");
        }
        let c = &mut p.cuerpo;
        (c.x, c.y, c.z) = (en.x, y, en.z);
        (c.vx, c.vy, c.vz) = (0.0, 0.0, 0.0);
        (c.yaw, c.pitch) = (en.yaw, 0.0);
        c.state = player_state::GROUND;
        c.on_ground = true;
        c.move_mode = move_mode::IDLE;
        c.is_sliding = false;
        c.is_crouching = false;
        c.is_prone = false;
        c.is_vaulting = false;
        c.is_swimming = false;
        c.air_peak_y = y;
        p.pico_caida = y;
        p.vivo = true;
        p.mirando = false;
        p.cabina = Cabina::default();
        p.aliento = swim_config::MAX_BREATH;
        p.aturdido_hasta = 0.0;
        p.fuego.hasta = 0.0;
        p.cura_hasta = 0.0;
        p.cura = None;
        p.recarga_hasta = 0.0;
        p.recarga_arma = None;
        p.caido_en = 0.0;
        p.gesto = Gesto::default();
        p.pasos.callado = None;
        p.pasos.resincronia = 0.0;
    }

    /// `updateTestField(now)`: quien cayó reaparece y los bots caídos se retiran.
    pub(crate) fn avanzar_campo(&mut self) {
        if !self.campo_de_pruebas {
            return;
        }
        let ahora = self.ahora;
        let mut i = 0;
        while i < self.jugadores.len() {
            let p = &mut self.jugadores[i];
            if !p.vivo && !p.muneco {
                if p.caido_en == 0.0 {
                    p.caido_en = ahora;
                }
                let lleva = ahora - p.caido_en;
                if p.es_bot && lleva > RETIRAR_BOT_MS {
                    self.jugadores.shift_remove_index(i);
                    continue;
                }
                if !p.es_bot && !p.ausente && lleva > REAPARECER_MS {
                    self.reaparecer_en_campo(i);
                }
            }
            i += 1;
        }
    }

    /// `respawnTestFieldPlayer(p)`: en el ascensor del piso donde cayó, o en la plaza.
    fn reaparecer_en_campo(&mut self, i: usize) {
        let p = &mut self.jugadores[i];
        let clave = piso_en(p.cuerpo.x, p.cuerpo.z).unwrap_or("entrada");
        let piso = buscar_piso(clave).expect("un piso de la torre");
        p.empezar_royale(true);
        self.poner_en_campo(i, piso.llegada);
        let p = &self.jugadores[i];
        let (c, l) = (&p.cuerpo, &p.lleva);
        let lugar = if clave == "entrada" {
            piso.nombre.to_string()
        } else {
            format!("{} · {}", piso.letrero(), piso.nombre)
        };
        let datos = json!({
            "x": c.x,
            "y": c.y,
            "z": c.z,
            "yaw": c.yaw,
            "hp": p.hp,
            "maxHp": p.hp_max,
            "armor": p.blindaje,
            "shield": l.shield,
            "medkits": l.medkits,
            "bandages": l.bandages,
            "equipped": l.equipped,
            "weapons": armas_json(&l.armas),
            "reserveAmmo": l.reserve_ammo,
            "throwables": mapa_json(&l.throwables),
            "place": lugar,
        });
        let id = p.id.clone();
        self.emitir_a(&id, "test_field_respawn", datos);
    }

    /// `handleTestFieldCmd(socketId, { cmd, args, at })`: siempre contesta con `test_field_reply`.
    pub fn orden_de_campo(&mut self, id: &str, orden: &Value) -> Result<(), NoEntra> {
        let respuesta =
            if !self.campo_de_pruebas || self.fase != Fase::Jugando || !self.es_anfitrion(id) {
                Err("No estás en el campo de pruebas.".to_string())
            } else {
                let Some(i) = self.jugadores.get_index_of(id) else {
                    return Ok(());
                };
                let cmd = orden["cmd"].as_str().unwrap_or("");
                let args = orden["args"].as_array().into_iter().flatten();
                let args: Vec<&str> = args.filter_map(Value::as_str).collect();
                let at = &orden["at"];
                let at = (|| Some([at["x"].as_f64()?, at["y"].as_f64()?, at["z"].as_f64()?]))();
                if cmd == "reiniciar" {
                    self.abrir_campo()?;
                    Ok("Campo de pruebas rehecho.".to_string())
                } else {
                    self.obedecer(i, cmd, &args, at)
                }
            };
        let ok = respuesta.is_ok();
        let (Ok(texto) | Err(texto)) = respuesta;
        self.emitir_a(id, "test_field_reply", json!({ "text": texto, "ok": ok }));
        Ok(())
    }

    /// `testFieldTarget(p, at, ahead)`: a donde apunta, si está a su alcance; si no, a `delante` m de él.
    fn punto_de_campo(&mut self, i: usize, at: Option<V3>, delante: f64) -> V3 {
        let c = &self.jugadores[i].cuerpo;
        let at = at.filter(|a| js::hypot(&[a[0] - c.x, a[2] - c.z]) <= ALCANCE);
        let yaw = o_cero(c.yaw);
        let (x, z) = at.map_or(
            (
                en_el_mapa(c.x + js::sin(yaw) * delante),
                en_el_mapa(c.z + js::cos(yaw) * delante),
            ),
            |a| (en_el_mapa(a[0]), en_el_mapa(a[2])),
        );
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        [x, mapa.suelo(x, z, at.map(|a| a[1] + 0.5)), z]
    }

    /// `runTestFieldCmd(p, cmd, args, at)`, menos `reiniciar`.
    fn obedecer(&mut self, i: usize, cmd: &str, args: &[&str], at: Option<V3>) -> Respuesta {
        let primera = args.first().copied().unwrap_or("");
        match cmd {
            "vehiculo" => self.campo_vehiculo(i, args, at),
            "bot" => self.campo_bots(i, args, at),
            "dificultad" => {
                let nivel = match primera {
                    "facil" | "easy" => "easy",
                    "normal" => "normal",
                    "dificil" | "hard" => "hard",
                    _ => return Err("Dificultad no válida: facil, normal o dificil.".into()),
                };
                self.elegir_nivel_bots(&json!(nivel));
                Ok(format!("Bots en dificultad {nivel}."))
            }
            "animal" => {
                let Some(e) = especie(primera) else {
                    let todas = opciones(ESPECIES.iter().map(|(id, _)| *id));
                    return Err(format!("Especie no válida. Opciones: {todas}."));
                };
                let [x, y, z] = self.punto_de_campo(i, at, 15.0);
                let y = if e.id == "condor" { y + 40.0 } else { y };
                let azar = [(); 5].map(|()| self.azar.pedir());
                self.crear_animal(e, [x, y, z], azar);
                Ok(format!("{} en ({}, {}).", e.name, redondo(x), redondo(z)))
            }
            "botin" => self.campo_botin(i, args, at),
            "caja" => {
                let [x, y, z] = self.punto_de_campo(i, at, 4.0);
                let dentro = contenido_del_paquete(|| self.azar.pedir());
                self.soltar_caja(dentro, Punto { x, y: y + 0.5, z }, None);
                Ok("Caja de suministros en el suelo.".into())
            }
            "airdrop" => {
                let [x, y, z] = self.punto_de_campo(i, at, 25.0);
                self.lanzar_paquete(Punto { x, y, z });
                let (x, z) = (redondo(x), redondo(z));
                Ok(format!("Avión de suministros hacia ({x}, {z})."))
            }
            "explosion" => {
                let cual = if primera.is_empty() {
                    FRAGMENTACION
                } else {
                    primera
                };
                let Some((tipo, _)) = EXPLOSIVOS.iter().find(|(id, _)| *id == cual) else {
                    let todos = opciones(EXPLOSIVOS.iter().map(|(id, _)| *id));
                    return Err(format!("Explosivo no válido. Opciones: {todos}."));
                };
                let [x, y, z] = self.punto_de_campo(i, at, 12.0);
                let pr = self.crear_proyectil(tipo, i, [x, y + 0.3, z], [0.0; 3], None);
                self.detonar(pr);
                let (x, z) = (redondo(x), redondo(z));
                Ok(format!("Explosión «{tipo}» en ({x}, {z})."))
            }
            "munecos" => {
                if primera == "tiro" {
                    self.poner_munecos([POLIGONO.x, POLIGONO.z], POLIGONO.yaw);
                    return Ok("Muñecos de vuelta en el polígono de tiro.".into());
                }
                if !self.jugadores[i].en_tierra() {
                    return Err("Tienes que estar de pie en el suelo.".into());
                }
                self.poner_munecos_ante(i);
                Ok("Muñecos delante de ti.".into())
            }
            "dios" => {
                let p = &mut self.jugadores[i];
                p.dios = match primera {
                    "on" => true,
                    "off" => false,
                    _ => !p.dios,
                };
                let como = if p.dios { "activado" } else { "desactivado" };
                Ok(format!("Modo dios {como}."))
            }
            "vida" => {
                let n = js::round(args.first().map_or(f64::NAN, |a| numero(a)));
                if !(1.0..=1000.0).contains(&n) {
                    return Err("Uso: vida <1-1000>".into());
                }
                let p = &mut self.jugadores[i];
                if !p.vivo {
                    return Err("Estás caído: espera a reaparecer.".into());
                }
                p.hp_max = js::max(100.0, n);
                p.hp = n;
                Ok(format!("Vida: {n}/{}.", p.hp_max))
            }
            "dar" => self.campo_dar(i, primera),
            "tp" => self.campo_ir(i, args),
            "tormenta" => {
                self.tormenta_de_campo = match primera {
                    "on" => true,
                    "off" => false,
                    _ => return Err("Uso: tormenta on|off".into()),
                };
                let semilla = js::floor(self.azar.pedir() * 1e9);
                self.empezar_tormenta(semilla);
                self.dano_tormenta = 0.0;
                Ok(if self.tormenta_de_campo {
                    "Tormenta en marcha: se cierra por fases como en una partida.".into()
                } else {
                    "Tormenta apagada.".into()
                })
            }
            "quitar" => self.vaciar_campo(if primera.is_empty() { "todo" } else { primera }),
            _ => Err(format!("Comando desconocido: «{cmd}».")),
        }
    }

    fn campo_vehiculo(&mut self, i: usize, args: &[&str], at: Option<V3>) -> Respuesta {
        let Some(t) = args.first().and_then(|a| tipo_vehiculo(a)) else {
            let todos = opciones(TIPOS_VEHICULO.iter().map(|t| t.id));
            return Err(format!("Vehículo no válido. Opciones: {todos}."));
        };
        let [x, _, z] = self.punto_de_campo(i, at, 10.0);
        let c = &self.jugadores[i].cuerpo;
        let (dx, dz) = (x - c.x, z - c.z);
        let grados = args.get(1).map_or(f64::NAN, |a| numero(a));
        // Sin rumbo, de espaldas a quien lo pide
        let rumbo = if grados.is_finite() {
            (grados * PI) / 180.0
        } else if js::hypot(&[dx, dz]) > 1.0 {
            js::atan2(dx, dz)
        } else {
            o_cero(c.yaw)
        };
        let v = self.sacar_vehiculo(t, [x, z, rumbo]);
        let c = &self.vehiculos[v].cuerpo;
        Ok(format!(
            "{} en ({}, {}).",
            t.name,
            redondo(c.x),
            redondo(c.z)
        ))
    }

    fn campo_bots(&mut self, i: usize, args: &[&str], at: Option<V3>) -> Respuesta {
        let quietos = args.iter().any(|a| matches!(*a, "pasivo" | "quieto"));
        let cifras = |a: &&&str| a.bytes().all(|b| b.is_ascii_digit());
        let piden = args.iter().find(cifras).map_or(1.0, |a| numero(a));
        let piden = js::max(1.0, js::min(8.0, js::round(piden))) as usize;
        let hay = { self.jugadores.values() }.filter(|p| p.es_bot && !p.muneco);
        let caben = TOPE_DE_BOTS.saturating_sub(hay.count());
        if caben == 0 {
            return Err(format!("Ya hay {TOPE_DE_BOTS} bots. Usa «quitar bots»."));
        }
        let [x, _, z] = self.punto_de_campo(i, at, 14.0);
        let c = &self.jugadores[i].cuerpo;
        let yaw = js::atan2(c.x - x, c.z - z);
        let n = piden.min(caben);
        for k in 0..n {
            let b = self.crear_bot(usize::MAX).expect("sin tope");
            let bot = &mut self.jugadores[b];
            bot.empezar_royale(false);
            bot.dar_arsenal();
            bot.lleva.equipped = "assault_rifle";
            bot.quieto = quietos;
            let a = (k as f64 / n as f64) * PI * 2.0;
            let r = if n > 1 { 3.0 } else { 0.0 };
            let en = Sitio {
                x: en_el_mapa(x + js::cos(a) * r),
                z: en_el_mapa(z + js::sin(a) * r),
                yaw,
            };
            self.poner_en_campo(b, en);
        }
        let s = if n == 1 { "" } else { "s" };
        let como = if quietos {
            format!(" quieto{s}")
        } else {
            String::new()
        };
        let nivel = self.nivel_bots.id;
        Ok(format!("{n} bot{s}{como} (dificultad {nivel})."))
    }

    fn campo_botin(&mut self, i: usize, args: &[&str], at: Option<V3>) -> Respuesta {
        let tipo = args.first().and_then(|a| tipo_botin(a));
        let Some(tipo) = tipo.filter(|t| !matches!(t.id, "crate" | "gift")) else {
            return Err("Tipo de botín no válido. Escribe «ayuda botin».".into());
        };
        let mut variante = None;
        if tipo.id == LANZABLE {
            let cual = args.get(1).copied().filter(|v| !v.is_empty());
            let cual = cual.unwrap_or(FRAGMENTACION);
            let mut se_lanzan = EXPLOSIVOS.iter().filter(|(_, e)| e.max_carry.is_some());
            let Some((id, _)) = se_lanzan.find(|(id, _)| *id == cual) else {
                return Err("Explosivo no válido para lanzar.".into());
            };
            variante = Some(*id);
        }
        let [x, y, z] = self.punto_de_campo(i, at, 3.0);
        let (sitio, plano) = self.sitio_seguro(x, y + 0.5, z);
        let datos = self.crear_objeto(tipo.id, sitio, plano, variante).json();
        self.emitir("loot_spawned", json!({ "items": [datos] }));
        Ok(format!("{} en el suelo.", tipo.label))
    }

    fn campo_dar(&mut self, i: usize, que: &str) -> Respuesta {
        let pide = |cosa: &str| que == "todo" || que == cosa;
        let mut dado = Vec::new();
        let p = &mut self.jugadores[i];
        if pide("chaleco") {
            p.blindaje = ARMOR_MAX;
            dado.push("chaleco");
        }
        if pide("escudo") {
            p.lleva.shield = SHIELD_MAX;
            dado.push("escudo");
        }
        if pide("curas") {
            p.lleva.medkits = js::max(p.lleva.medkits, 3.0);
            p.lleva.bandages = js::max(p.lleva.bandages, 5.0);
            dado.push("curas");
        }
        for (id, dron) in [("atlas", TipoDron::Atlas), ("halcon", TipoDron::Halcon)] {
            if pide(id) {
                self.dar_dron(i, dron, None);
                dado.push(id);
            }
        }
        if dado.is_empty() {
            return Err("Uso: dar <chaleco|escudo|curas|atlas|halcon|todo>".into());
        }
        Ok(format!("Recibido: {}.", dado.join(", ")))
    }

    fn campo_ir(&mut self, i: usize, args: &[&str]) -> Respuesta {
        let coordenadas = match args {
            [x, z, ..] => Some([numero(x), numero(z)]).filter(|c| c.iter().all(|v| v.is_finite())),
            _ => None,
        };
        let piso = match coordenadas {
            Some(_) => None,
            None => args.first().and_then(|a| buscar_piso(a)),
        };
        let en = match (&piso, coordenadas) {
            (Some(p), _) => p.llegada,
            (None, Some([x, z])) => Sitio {
                x: en_el_mapa(x),
                z: en_el_mapa(z),
                yaw: self.jugadores[i].cuerpo.yaw,
            },
            (None, None) => {
                let todos = opciones(pisos().iter().map(|p| p.clave));
                return Err(format!("Uso: tp <x> <z> o tp <piso> ({todos})."));
            }
        };
        if !self.jugadores[i].vivo {
            return Err("Estás caído: espera a reaparecer.".into());
        }
        self.poner_en_campo(i, en);
        Ok(match piso {
            Some(p) if p.clave == "entrada" => format!("{}.", p.nombre),
            Some(p) => format!("{} · {}.", p.letrero(), p.nombre),
            None => format!("Teletransportado a ({}, {}).", redondo(en.x), redondo(en.z)),
        })
    }

    /// `clearTestField(what)`: retira lo que se hizo aparecer, o todo.
    fn vaciar_campo(&mut self, que: &str) -> Respuesta {
        let pide = |cosa: &str| que == "todo" || que == cosa;
        let mut quitado = Vec::new();
        let mut aviso = json!({});
        if pide("vehiculos") {
            let ocupantes = self.vehiculos.values().flat_map(|v| &v.ocupantes);
            let ocupantes: Vec<String> = ocupantes.flatten().cloned().collect();
            for id in ocupantes {
                if let Some(i) = self.jugadores.get_index_of(&id) {
                    self.bajar(i, true);
                }
            }
            aviso["vehicles"] = json!(self.vehiculos.keys().collect::<Vec<_>>());
            self.vehiculos.clear();
            quitado.push("vehículos");
        }
        if pide("bots") {
            self.jugadores.retain(|_, p| !p.es_bot || p.muneco);
            quitado.push("bots");
        }
        if pide("fauna") {
            self.fauna.clear();
            quitado.push("fauna");
        }
        if pide("botin") {
            aviso["loot"] = json!(self.botin.keys().collect::<Vec<_>>());
            self.botin.clear();
            quitado.push("botín");
        }
        if pide("explosivos") {
            self.sin_explosivos();
            quitado.push("explosivos");
        }
        if quitado.is_empty() {
            return Err("Uso: quitar <vehiculos|bots|fauna|botin|explosivos|todo>".into());
        }
        if aviso != json!({}) {
            self.emitir("test_field_cleared", aviso);
        }
        Ok(format!("Retirado: {}.", quitado.join(", ")))
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    /// Lo que da `Number(palabra)` en Node.
    #[test]
    fn numeros_como_node() {
        for (palabra, valor) in [
            ("12", 12.0),
            ("-45", -45.0),
            ("5.", 5.0),
            ("-.5", -0.5),
            ("1e2", 100.0),
            ("1e-2", 0.01),
            ("0x1f", 31.0),
            ("0b101", 5.0),
            ("0o17", 15.0),
            ("1e999", f64::INFINITY),
        ] {
            assert_eq!(numero(palabra), valor, "{palabra}");
        }
        for palabra in [
            ".", "-", "1_0", "1e", "e5", "--1", "0x", "0xg", "-0x1", "0b2", "infinity", "nan",
            "inf", "1:2", "moto",
        ] {
            assert!(numero(palabra).is_nan(), "{palabra}");
        }
    }
}
