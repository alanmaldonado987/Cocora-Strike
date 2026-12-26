//! La fauna del Valle (`server/room/wildlife.js`): de dónde sale, cómo se porta y qué deja al morir.

use crate::bots::{normalizar_angulo, rodear_sin_memoria};
use crate::combate::{Atacante, Dano};
use crate::jugador::{Jugador, Punto};
use crate::rebobinado::{entre, vaiven, Historial};
use crate::resurgimiento::cuantizar;
use crate::sala::{Fase, Sala, TICK_DT};
use crate::vehiculos::Atropello;
use cocora_map::rio::river_center_x;
use cocora_map::valle_datos::{BRIDGE_Z_COORDS, FORD_Z_COORDS, WATER_LEVEL};
use cocora_math::{js, Mulberry32};
use cocora_proto::escribir::Celda;
use cocora_rules::fauna::{especie, Conducta, Especie};
use cocora_rules::rayos::V3;
use cocora_sim::colision::paso_fisico_personaje;
use cocora_sim::config_datos::PLAYER_RADIUS;
use cocora_sim::estado::EstadoJugador;
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use serde_json::{json, Map, Value};
use std::f64::consts::PI;

/// Gravedad (m/s²) y salto (m/s) de los animales.
const GRAVEDAD: f64 = 22.0;
const SALTO: f64 = 7.4;
/// Cuánto persigue un animal a su presa si su especie no dice otra cosa, y cuánto huye un chigüiro herido o que oyó un tiro.
const RENCOR_MS: f64 = 18_000.0;
/// Cuánto huye de quien se le acercó, y cuánto queda en alerta por un ruido o por alguien a la vista.
const HUYE_DE_ALGUIEN_MS: f64 = 6000.0;
const ALERTA_POR_RUIDO_MS: f64 = 3500.0;
const ALERTA_POR_ALGUIEN_MS: f64 = 700.0;
/// Cada cuánto mira a su alrededor.
const MIRA_CADA_MS: f64 = 300.0;
/// Hasta dónde (m, por fuerza del ruido) abre su vuelo el cóndor, y su vuelta más amplia.
const CONDOR_OYE_M: f64 = 90.0;
const VUELTA_MAXIMA: f64 = 165.0;
const HUYE_HERIDO_MS: f64 = 8000.0;
const HUYE_DEL_RUIDO_MS: f64 = 7000.0;
/// Hasta dónde (m) espanta un disparo a un chigüiro.
const RUIDO_M: f64 = 16.0;
/// Donde cae cada cosa que deja (`offsets` de `spawnDroppedLootList`).
const REPARTO: [[f64; 2]; 4] = [[0.6, 0.0], [-0.6, 0.35], [0.0, -0.65], [0.55, 0.55]];

/// `WILDLIFE_STATE`
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Animo {
    Tranquilo,
    Hostil,
    Huye,
}

impl Animo {
    pub fn id(self) -> &'static str {
        match self {
            Animo::Tranquilo => "peaceful",
            Animo::Hostil => "hostile",
            Animo::Huye => "fleeing",
        }
    }
}

/// Un animal (`room.wildlife`). Los muertos se quedan en la lista.
#[derive(Clone, Debug)]
pub struct Animal {
    pub especie: &'static Especie,
    pub vivo: bool,
    pub hp: f64,
    /// `x`, `y`, `z`, `vy`, `onGround` y `yaw`: se mueve con la misma física que un jugador.
    pub cuerpo: EstadoJugador,
    pub animo: Animo,
    pub pose: &'static str,
    /// `animPhase`
    pub fase: f64,
    /// `homeX` y `homeZ`
    casa: [f64; 2],
    /// `orbitAngle`, `orbitRadius` y `baseAlt`: la vuelta del cóndor.
    angulo: f64,
    radio: f64,
    altura: f64,
    /// `nextStateAt`
    decide_en: f64,
    /// `targetId` y `hostileUntil`
    pub blanco: Option<String>,
    hostil_hasta: f64,
    /// `fleeFromX`, `fleeFromZ` y `fleeUntil`
    huye_de: [f64; 2],
    huye_hasta: f64,
    /// `lastAttackAt`
    ataco_en: f64,
    /// `nextSenseAt`, `alertSince` y `alertUntil`: cuándo vuelve a mirar, y desde y hasta cuándo está en alerta (0: no).
    pub(crate) mira_en: f64,
    pub(crate) alerta_desde: f64,
    pub(crate) alerta_hasta: f64,
    /// `stuckRefX`, `stuckRefZ` y `stuckTimer`
    atasco_ref: [f64; 2],
    atasco: f64,
    /// `posHistory`
    pub(crate) recorrido: Historial<V3>,
    pub(crate) atropello: Atropello,
}

impl Animal {
    pub fn punto(&self) -> V3 {
        [self.cuerpo.x, self.cuerpo.y, self.cuerpo.z]
    }

    /// `positionAt(animal, t)`; sin hora, donde está.
    pub(crate) fn estaba(&self, hora: Option<f64>) -> V3 {
        match hora.and_then(|t| entre(&self.recorrido, t)) {
            Some((a, b, k)) => std::array::from_fn(|e| vaiven(a[e], b[e], k)),
            None => self.punto(),
        }
    }

    /// La fila de `serializeWildlife`, en el orden de `WILDLIFE_FIELDS`.
    pub(crate) fn celdas(&self, id: &str) -> Vec<Celda> {
        let c = &self.cuerpo;
        let texto = |t: &str| Celda::Texto(t.to_string().into());
        vec![
            texto(id),
            texto(self.especie.id),
            Celda::Num(cuantizar(c.x, 2)),
            Celda::Num(cuantizar(c.y, 2)),
            Celda::Num(cuantizar(c.z, 2)),
            Celda::Num(cuantizar(c.yaw, 3)),
            Celda::Num(self.hp),
            Celda::Num(self.especie.max_hp),
            texto(self.animo.id()),
            texto(self.pose),
            Celda::Num(cuantizar(self.fase, 2)),
        ]
    }

    /// El objeto de `serializeWildlife`.
    pub(crate) fn json(&self, id: &str) -> Value {
        let c = &self.cuerpo;
        json!({
            "id": id,
            "species": self.especie.id,
            "x": cuantizar(c.x, 2),
            "y": cuantizar(c.y, 2),
            "z": cuantizar(c.z, 2),
            "yaw": cuantizar(c.yaw, 3),
            "hp": self.hp,
            "maxHp": self.especie.max_hp,
            "aiState": self.animo.id(),
            "pose": self.pose,
            "animPhase": cuantizar(self.fase, 2),
        })
    }

    fn calmar(&mut self) {
        self.animo = Animo::Tranquilo;
        self.pose = "wander";
    }

    fn huir(&mut self, de: [f64; 2], hasta: f64) {
        self.animo = Animo::Huye;
        self.pose = "run";
        self.huye_de = de;
        self.huye_hasta = hasta;
        self.alerta_desde = 0.0;
    }

    /// `alertWildlife(animal, x, z, now, ms)`: quieto, mirando hacia allá.
    fn alertar(&mut self, [x, z]: [f64; 2], hasta: f64) {
        self.pose = "alert";
        self.cuerpo.yaw = js::atan2(x - self.cuerpo.x, z - self.cuerpo.z);
        self.alerta_hasta = hasta;
        self.decide_en = js::max(self.decide_en, hasta);
    }

    /// Abre la vuelta del cóndor.
    fn abrir_la_vuelta(&mut self, m: f64) {
        self.radio = js::min(VUELTA_MAXIMA, self.radio + m);
    }

    fn brincar(&mut self) {
        self.cuerpo.vy = SALTO;
        self.cuerpo.on_ground = false;
    }

    /// El cóndor: vueltas sobre su sitio, siempre a más de 28 m del suelo.
    fn volar(&mut self, mapa: &mut dyn MapaFisico) {
        self.angulo += (self.especie.walk_speed / self.radio) * TICK_DT;
        let x = self.casa[0] + js::cos(self.angulo) * self.radio;
        let z = self.casa[1] + js::sin(self.angulo * 0.85) * self.radio;
        let c = &mut self.cuerpo;
        c.yaw = js::atan2(x - c.x, z - c.z);
        (c.x, c.z) = (x, z);
        let minima = mapa.suelo(x, z, None) + 28.0;
        c.y = js::max(minima, self.altura + js::sin(self.angulo * 2.0) * 3.5);
        self.fase += TICK_DT * 3.2;
    }

    /// `stepCharacterPhysics` hacia donde mira, a `rapidez` m/s.
    fn andar(&mut self, mapa: &mut dyn MapaFisico, rapidez: f64) {
        let yaw = self.cuerpo.yaw;
        let (vx, vz) = (js::sin(yaw) * rapidez, js::cos(yaw) * rapidez);
        self.empujar(mapa, vx, vz);
    }

    fn empujar(&mut self, mapa: &mut dyn MapaFisico, vx: f64, vz: f64) {
        let e = self.especie;
        let c = &mut self.cuerpo;
        paso_fisico_personaje(mapa, c, vx, vz, TICK_DT, GRAVEDAD, e.radius, e.height);
    }

    /// `steerWithWhiskers(animal, desiredYaw, lookDist, animal.radius)`: hacia dónde seguir y si toca saltar.
    fn rodear(&self, mapa: &mut dyn MapaFisico, yaw: f64, mira: f64) -> (f64, bool) {
        rodear_sin_memoria(mapa, self.punto(), yaw, mira, self.especie.radius)
    }

    /// No se hunde en el suelo.
    fn asentar(&mut self, mapa: &mut dyn MapaFisico) {
        let c = &mut self.cuerpo;
        let piso = mapa.suelo(c.x, c.z, Some(c.y));
        if c.y < piso {
            c.y = piso;
        }
    }

    /// Corre hacia su presa: cruza el río por los puentes y vados, y si se atasca salta y gira.
    fn perseguir(&mut self, mapa: &mut dyn MapaFisico, presa: [f64; 2]) {
        let c = &self.cuerpo;
        let por = cruce_del_rio(mapa, [c.x, c.z], presa);
        let hacia = js::atan2(por[0] - c.x, por[1] - c.z);
        let (yaw, salta) = self.rodear(mapa, hacia, 3.2);
        self.cuerpo.yaw = yaw;
        self.pose = "run";
        if salta && self.cuerpo.on_ground {
            self.brincar();
        }
        self.andar(mapa, self.especie.run_speed);
        self.fase += TICK_DT * 14.0;
        self.atasco += TICK_DT;
        if self.atasco >= 1.2 {
            let c = &self.cuerpo;
            let movido = js::hypot(&[c.x - self.atasco_ref[0], c.z - self.atasco_ref[1]]);
            if movido < 0.45 && c.on_ground {
                self.brincar();
                self.cuerpo.yaw += PI * 0.65;
            }
            self.atasco_ref = [self.cuerpo.x, self.cuerpo.z];
            self.atasco = 0.0;
        }
    }
}

/// `resolveRiverCrossingWaypoint(x, z, goalX, goalZ)`: si la meta está al otro lado del río, el paso que más conviene.
pub(crate) fn cruce_del_rio(mapa: &dyn MapaFisico, [x, z]: [f64; 2], meta: [f64; 2]) -> [f64; 2] {
    if !mapa.hay_cruces() {
        return meta;
    }
    let lado = x - river_center_x(z);
    let lado_meta = meta[0] - river_center_x(meta[1]);
    let cruces = BRIDGE_Z_COORDS.iter().chain(&FORD_Z_COORDS);
    let cruces: Vec<[f64; 2]> = cruces.map(|&cz| [river_center_x(cz), cz]).collect();
    let ya_cruza =
        |c: &[f64; 2]| js::hypot(&[x - c[0], z - c[1]]) < 27.0 && js::abs(z - c[1]) < 4.5;
    if cruces.iter().any(ya_cruza) || !(lado * lado_meta < 0.0 && js::abs(lado) > 6.0) {
        return meta;
    }
    let mut mejor = meta;
    let mut menos = f64::INFINITY;
    for [cx, cz] in cruces {
        let largo = js::hypot(&[cx - x, cz - z]) + js::hypot(&[meta[0] - cx, meta[1] - cz]) * 0.6;
        if largo < menos {
            menos = largo;
            mejor = [cx + if lado < 0.0 { 26.0 } else { -26.0 }, cz];
        }
    }
    mejor
}

impl Sala {
    /// `spawnInitialWildlife(rng)`
    pub(crate) fn poblar_fauna(&mut self, azar: &mut Mulberry32) {
        self.sin_fauna();
        let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
        let MapaJugable::Valle(valle) = mapa else {
            return;
        };
        // Uno de cada tres sitios de chigüiro es de una danta (aquí y no en el generador: el mapa y su semilla no cambian)
        let mut chiguiros = 0;
        for sitio in valle.ctx.fauna.clone() {
            let mut cual = sitio.species;
            if cual == "capybara" {
                chiguiros += 1;
                if chiguiros % 3 == 0 {
                    cual = "tapir";
                }
            }
            if let Some(e) = especie(cual) {
                let azar = [(); 5].map(|()| azar.next_f64());
                self.crear_animal(e, [sitio.x, sitio.y, sitio.z], azar);
            }
        }
    }

    pub(crate) fn sin_fauna(&mut self) {
        self.fauna.clear();
        self.siguiente_animal = 1;
    }

    /// `spawnAnimal(species, x, y, z, rng)`: `azar`, lo que pide el literal de JavaScript, en su orden.
    pub(crate) fn crear_animal(
        &mut self,
        e: &'static Especie,
        [x, y, z]: V3,
        [giro, fase, angulo, radio, decide]: [f64; 5],
    ) {
        let vuela = e.id == "condor";
        let mut cuerpo = EstadoJugador::nuevo();
        (cuerpo.x, cuerpo.y, cuerpo.z) = (x, y, z);
        cuerpo.vy = 0.0;
        cuerpo.on_ground = !vuela;
        cuerpo.yaw = giro * PI * 2.0;
        #[allow(clippy::approx_constant)] // es el literal de JavaScript, no TAU
        let fase = fase * 6.28;
        let angulo = angulo * PI * 2.0;
        let radio = 55.0 + radio * 45.0;
        let decide_en = self.ahora + 1500.0 + decide * 3000.0;
        let animal = Animal {
            especie: e,
            vivo: true,
            hp: e.max_hp,
            cuerpo,
            animo: Animo::Tranquilo,
            pose: if vuela { "soar" } else { "wander" },
            fase,
            casa: [x, z],
            angulo,
            radio,
            altura: y,
            decide_en,
            blanco: None,
            hostil_hasta: 0.0,
            huye_de: [0.0; 2],
            huye_hasta: 0.0,
            ataco_en: 0.0,
            mira_en: 0.0,
            alerta_desde: 0.0,
            alerta_hasta: 0.0,
            atasco_ref: [x, z],
            atasco: 0.0,
            recorrido: Historial::new(),
            atropello: None,
        };
        self.fauna
            .insert(format!("animal_{}", self.siguiente_animal), animal);
        self.siguiente_animal += 1;
    }

    /// `serializeWildlife()`, como objetos: solo los vivos.
    pub(crate) fn fauna_json(&self) -> Value {
        let vivos = self.fauna.iter().filter(|(_, a)| a.vivo);
        vivos.map(|(id, a)| a.json(id)).collect()
    }

    /// `damageWildlife(animal, amount, attacker, hitPoint)`
    pub(crate) fn danar_animal(
        &mut self,
        id: &str,
        dano: f64,
        quien: Option<&Atacante>,
        punto: V3,
    ) {
        let ahora = self.ahora;
        let Some(a) = self.fauna.get_mut(id) else {
            return;
        };
        if !a.vivo || self.fase != Fase::Jugando {
            return;
        }
        let e = a.especie;
        a.hp = js::max(0.0, a.hp - dano);
        let (hp, en) = (a.hp, a.punto());
        let de_quien = quien.map(|q| q.id.as_str());
        // Lo que llevan todos sus avisos
        let aviso = |mas: Value| {
            let mut v: Map<String, Value> = Map::new();
            v.insert("animalId".into(), json!(id));
            v.insert("species".into(), json!(e.id));
            v.insert("speciesName".into(), json!(e.name));
            if let Value::Object(mas) = mas {
                v.extend(mas);
            }
            Value::Object(v)
        };
        let [x, y, z] = punto;
        let herido = aviso(json!({
            "attackerId": de_quien,
            "damage": dano,
            "hp": hp,
            "maxHp": e.max_hp,
            "hitPoint": { "x": x, "y": y, "z": z },
        }));
        self.emitir("wildlife_hit", herido);
        if hp <= 0.0 {
            self.fauna[id].vivo = false;
            self.soltar_lista(e.loot_drop, en);
            let muerto = aviso(json!({
                "killerId": de_quien,
                "killerName": quien.map_or("Desconocido", |q| q.nombre.as_str()),
            }));
            self.emitir("wildlife_killed", muerto);
            return;
        }
        let i = self.fauna.get_index_of(id).expect("fauna");
        let a = &mut self.fauna[i];
        match (e.behavior, quien) {
            (Conducta::Depredador | Conducta::Defensivo, Some(q)) => self.enfurecer(i, &q.id),
            (Conducta::Timido, Some(q)) => a.huir([q.x, q.z], ahora + HUYE_HERIDO_MS),
            (Conducta::Volador, _) => a.abrir_la_vuelta(20.0),
            _ => {}
        }
    }

    /// `aggroWildlife(animal, target, now)`: va por él, y se avisa la primera vez.
    fn enfurecer(&mut self, i: usize, presa: &str) {
        let (id, a) = self.fauna.get_index_mut(i).expect("fauna");
        let (e, ya) = (a.especie, a.animo == Animo::Hostil);
        a.animo = Animo::Hostil;
        a.pose = "run";
        a.blanco = Some(presa.to_string());
        a.hostil_hasta = self.ahora + e.hostile_ms.unwrap_or(RENCOR_MS);
        a.alerta_desde = 0.0;
        if ya {
            return;
        }
        let datos = json!({
            "animalId": id,
            "species": e.id,
            "speciesName": e.name,
            "targetId": presa,
            "x": a.cuerpo.x, "y": a.cuerpo.y, "z": a.cuerpo.z,
        });
        self.emitir("wildlife_aggro", datos);
    }

    /// `wildlifeHearNoise(x, z, source, loudness, now)`: un disparo sin silenciador (1) o una explosión (2). Los
    /// depredadores van por quien lo hizo si fue cerca y, si no, se ponen en alerta; los demás huyen. El que ya persigue a
    /// alguien no cambia de presa.
    pub(crate) fn oir_ruido(&mut self, de: [f64; 2], quien: Option<&Atacante>, fuerza: f64) {
        if self.fase != Fase::Jugando {
            return;
        }
        let ahora = self.ahora;
        let a_pie = quien.filter(|q| !q.salio);
        let a_pie = a_pie.filter(|q| self.jugadores.get(&q.id).is_some_and(Jugador::en_tierra));
        for i in 0..self.fauna.len() {
            let a = &mut self.fauna[i];
            if !a.vivo || a.animo == Animo::Hostil {
                continue;
            }
            let (e, d) = (
                a.especie,
                js::hypot(&[a.cuerpo.x - de[0], a.cuerpo.z - de[1]]),
            );
            let Some(oye) = e.hear_range else {
                if e.behavior == Conducta::Volador && d < CONDOR_OYE_M * fuerza {
                    a.abrir_la_vuelta(6.0);
                }
                continue;
            };
            if d > oye * fuerza {
                continue;
            }
            if e.behavior != Conducta::Depredador {
                a.huir(de, ahora + HUYE_DEL_RUIDO_MS);
                continue;
            }
            let cerca = e.noise_aggro_range.is_some_and(|m| d <= m * fuerza);
            match a_pie.filter(|_| cerca) {
                Some(q) => self.enfurecer(i, &q.id),
                None if a.animo == Animo::Tranquilo => a.alertar(de, ahora + ALERTA_POR_RUIDO_MS),
                None => {}
            }
        }
    }

    /// `senseWildlifeThreat(animal, spec, now)`: lo que nota a su alrededor, en calma: a quien esté a pie más cerca.
    /// Agachado se le puede acercar a la mitad de la distancia.
    pub(crate) fn notar_a_alguien(&mut self, i: usize, alerta: f64) {
        let ahora = self.ahora;
        let a = &self.fauna[i];
        let (e, [x, y, z]) = (a.especie, a.punto());
        let mut cerca: Option<(&Jugador, f64)> = None;
        for p in self.jugadores.values() {
            let c = &p.cuerpo;
            if !p.en_tierra() || js::abs(c.y - y) > 12.0 {
                continue;
            }
            let d = js::hypot(&[c.x - x, c.z - z]) / if c.is_crouching { 0.5 } else { 1.0 };
            if cerca.is_none_or(|(_, m)| d < m) {
                cerca = Some((p, d));
            }
        }
        let Some((p, d)) = cerca else {
            self.fauna[i].alerta_desde = 0.0;
            return;
        };
        let (id, en) = (p.id.clone(), [p.cuerpo.x, p.cuerpo.z]);
        let pelea = matches!(e.behavior, Conducta::Depredador | Conducta::Defensivo);
        let a = &mut self.fauna[i];
        if pelea && e.charge_range.is_some_and(|m| d <= m) {
            self.enfurecer(i, &id);
        } else if e.flee_range.is_some_and(|m| m != 0.0 && d <= m) {
            a.huir(en, ahora + HUYE_DE_ALGUIEN_MS);
        } else if d <= alerta {
            if a.alerta_desde == 0.0 {
                a.alerta_desde = ahora;
            }
            let paciencia = e.alert_patience_ms.unwrap_or(f64::NAN);
            if pelea && ahora - a.alerta_desde >= paciencia {
                self.enfurecer(i, &id);
            } else {
                a.alertar(en, ahora + ALERTA_POR_ALGUIEN_MS);
            }
        } else {
            a.alerta_desde = 0.0;
        }
    }

    /// `spawnDroppedLootList(types, cx, cy, cz)`
    fn soltar_lista(&mut self, tipos: &[&'static str], [x, y, z]: V3) {
        let mut cosas = Vec::new();
        for (k, &tipo) in tipos.iter().enumerate() {
            let [ox, oz] = REPARTO[k % REPARTO.len()];
            let (sitio, plano) = self.sitio_seguro(x + ox, y, z + oz);
            cosas.push(self.crear_objeto(tipo, sitio, plano, None).json());
        }
        if !cosas.is_empty() {
            self.emitir("loot_spawned", json!({ "items": cosas }));
        }
    }

    /// Los chigüiros huyen de un disparo cercano (`executeAuthoritativeShot`).
    pub(crate) fn espantar_chiguiros(&mut self, de: [f64; 2]) {
        let hasta = self.ahora + HUYE_DEL_RUIDO_MS;
        for a in self.fauna.values_mut() {
            let c = &a.cuerpo;
            let cerca = js::hypot(&[c.x - de[0], c.z - de[1]]) < RUIDO_M;
            if a.vivo && a.especie.id == "capybara" && cerca {
                a.huir(de, hasta);
            }
        }
    }

    /// `updateWildlife(dt, now)`
    pub(crate) fn avanzar_fauna(&mut self) {
        for i in 0..self.fauna.len() {
            let a = &mut self.fauna[i];
            if !a.vivo {
                continue;
            }
            let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
            if a.especie.behavior == Conducta::Volador {
                a.volar(mapa);
                continue;
            }
            if a.animo == Animo::Hostil && self.acosar(i) {
                continue;
            }
            let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
            let a = &mut self.fauna[i];
            if a.animo == Animo::Huye {
                if self.ahora > a.huye_hasta {
                    a.calmar();
                } else {
                    let c = &a.cuerpo;
                    let lejos = js::atan2(c.x - a.huye_de[0], c.z - a.huye_de[1]);
                    a.cuerpo.yaw = a.rodear(mapa, lejos, 3.0).0;
                    a.pose = "run";
                    a.andar(mapa, a.especie.run_speed);
                    a.fase += TICK_DT * 15.0;
                    a.asentar(mapa);
                    continue;
                }
            }
            // Con la partida terminada ya no se fija en nadie
            let mira = self.fase == Fase::Jugando && self.ahora >= a.mira_en;
            if let Some(alerta) = a.especie.alert_range.filter(|_| mira) {
                self.fauna[i].mira_en = self.ahora + MIRA_CADA_MS;
                self.notar_a_alguien(i, alerta);
                if self.fauna[i].animo != Animo::Tranquilo {
                    continue; // embiste o huye desde el siguiente tick
                }
            }
            // Fin de la alerta: vuelve a lo suyo
            let a = &mut self.fauna[i];
            if a.pose == "alert" && self.ahora >= a.alerta_hasta {
                a.decide_en = self.ahora;
            }
            self.dejar_pasear(i);
        }
    }

    /// Un depredador con su presa: la ataca si la alcanza y si no, corre tras ella. `false`: la perdió.
    fn acosar(&mut self, i: usize) -> bool {
        let ahora = self.ahora;
        let a = &self.fauna[i];
        let e = a.especie;
        let presa = a
            .blanco
            .as_ref()
            .and_then(|t| self.jugadores.get_index_of(t));
        let presa = presa.filter(|&t| {
            let t = &self.jugadores[t];
            t.vivo && t.en_tierra() && ahora <= a.hostil_hasta
        });
        let Some(t) = presa else {
            let a = &mut self.fauna[i];
            a.calmar();
            a.blanco = None;
            return false;
        };
        let c = &self.jugadores[t].cuerpo;
        let (tx, ty, tz) = (c.x, c.y, c.z);
        let [x, y, z] = a.punto();
        let (dx, dz) = (tx - x, tz - z);
        let hocico = [x, y + e.height * 0.65, z];
        let alcanza = js::hypot(&[dx, dz]) <= e.attack_range + PLAYER_RADIUS
            && js::abs(ty - y) <= 1.8
            && self.se_ven(hocico, [tx, ty + 0.9, tz], 0.08);
        if alcanza {
            let a = &mut self.fauna[i];
            a.cuerpo.yaw = js::atan2(dx, dz);
            a.pose = "attack";
            if ahora - a.ataco_en >= e.attack_cooldown_ms {
                a.ataco_en = ahora;
                let datos = json!({
                    "animalId": self.fauna.get_index(i).expect("fauna").0,
                    "species": e.id,
                    "targetId": self.jugadores[t].id,
                    "x": x, "y": y, "z": z,
                });
                self.emitir("wildlife_attack", datos);
                let zarpazo = Dano {
                    desde: Some(Punto { x, y, z }),
                    ..Dano::de(e.id)
                };
                self.danar(t, e.attack_damage, zarpazo);
            }
        } else {
            let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
            self.fauna[i].perseguir(mapa, [tx, tz]);
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        self.fauna[i].asentar(mapa);
        true
    }

    /// Un animal tranquilo: pasea, pasta o descansa, y cada tanto cambia.
    fn dejar_pasear(&mut self, i: usize) {
        let ahora = self.ahora;
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let (a, azar) = (&mut self.fauna[i], &mut self.azar);
        if ahora >= a.decide_en {
            let suerte = azar.pedir();
            if suerte < 0.48 {
                a.pose = "wander";
                let c = &mut a.cuerpo;
                let (hx, hz) = (a.casa[0], a.casa[1]);
                c.yaw = if js::hypot(&[c.x - hx, c.z - hz]) > 38.0 {
                    js::atan2(hx - c.x, hz - c.z) + (azar.pedir() - 0.5) * 0.8
                } else {
                    normalizar_angulo(c.yaw + (azar.pedir() - 0.5) * 2.2)
                };
                a.decide_en = ahora + 2600.0 + azar.pedir() * 2800.0;
            } else if suerte < 0.8 {
                a.pose = "graze";
                a.decide_en = ahora + 2200.0 + azar.pedir() * 2600.0;
            } else {
                a.pose = "rest";
                a.decide_en = ahora + 2500.0 + azar.pedir() * 3000.0;
            }
        }
        if a.pose == "wander" {
            let c = &mut a.cuerpo;
            let (x, z) = (c.x + js::sin(c.yaw) * 3.0, c.z + js::cos(c.yaw) * 3.0);
            if mapa.suelo(x, z, None) < WATER_LEVEL - 0.2 {
                c.yaw = normalizar_angulo(c.yaw + PI * 0.75);
            }
            a.cuerpo.yaw = a.rodear(mapa, a.cuerpo.yaw, 2.8).0;
            a.andar(mapa, a.especie.walk_speed);
            a.fase += TICK_DT * 5.5;
        } else {
            a.empujar(mapa, 0.0, 0.0);
            a.fase += TICK_DT * 1.8;
        }
        a.asentar(mapa);
    }
}
