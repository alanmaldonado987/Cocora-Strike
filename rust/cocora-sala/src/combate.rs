//! El combate (`server/room/combat.js`): el daño y las bajas.

use crate::aviso::Para;
use crate::balas::{v3_json, Sale};
use crate::equipos::Tipo;
use crate::explosivos::Blanco;
use crate::jugador::{Jugador, Punto};
use crate::rebobinado::hora_que_vio;
use crate::resurgimiento::a_centimetros;
use crate::sala::{Fase, Sala};
use cocora_math::js;
use cocora_rules::arma::{arma, Arma, Zona};
use cocora_rules::caja::contenido_de_caja;
use cocora_rules::disparo::{
    anotar_tiro, cadencia_ok, dispersion, gasto, perdigon, tiene_alterno, tiro_silenciado,
    triangulo, Postura,
};
use cocora_rules::equipos::{son_aliados, Bando};
use cocora_rules::impacto::{bajada_cobertura, postura, rayo_a_cuerpo, Cuerpo, GolpeCuerpo};
use cocora_rules::melee::{golpe, Golpe};
use cocora_rules::proteccion::{
    absorber_chaleco, absorber_escudo, escudo_cubre, escudo_para, escudo_tapa, gasto_escudo,
    postura_escudo, PosturaEscudo,
};
use cocora_rules::rayos::{hay_vision, V3};
use cocora_sim::cobertura::{alto_ojos, parte_asomada};
use cocora_sim::config_datos::{
    deploy_config, move_mode, player_state, PLAYER_CROUCH_EYE_HEIGHT, PLAYER_EYE_HEIGHT,
    PLAYER_PRONE_EYE_HEIGHT, PLAYER_SLIDE_EYE_HEIGHT, SEATED_EYE_HEIGHT,
};
use cocora_sim::config_datos::{movement_config, SIM_DT};
use serde_json::{json, Value};
use std::f64::consts::PI;

/// Quien hace el daño, como estaba en ese momento.
#[derive(Clone, Debug)]
pub struct Atacante {
    pub id: String,
    pub nombre: String,
    pub bando: Option<Bando>,
    pub x: f64,
    pub z: f64,
    /// Ya no está en la sala: queda como iba al salir, y otro que entre con su id no es él.
    pub salio: bool,
}

impl Atacante {
    pub fn es(p: &Jugador) -> Atacante {
        Atacante {
            id: p.id.clone(),
            nombre: p.nombre.clone(),
            bando: p.bando,
            x: p.cuerpo.x,
            z: p.cuerpo.z,
            salio: false,
        }
    }

    pub fn el_mismo(&self, otro: &Atacante) -> bool {
        self.id == otro.id && self.salio == otro.salio
    }

    pub fn ficha(&self) -> (&str, Option<Bando>) {
        (&self.id, self.bando)
    }
}

/// Un golpe: quién, con qué y dónde (los parámetros de `damagePlayer` después de la cantidad).
#[derive(Clone, Debug)]
pub struct Dano {
    pub atacante: Option<Atacante>,
    pub causa: &'static str,
    pub a_la_cabeza: bool,
    /// `hitPoint`
    pub punto: Option<Punto>,
    /// `sourcePos`: de dónde vino, si no fue de donde está el atacante.
    pub desde: Option<Punto>,
    pub zona: Option<Zona>,
}

impl Dano {
    /// Un daño sin atacante (una caída, el agua o abandonar).
    pub fn de(causa: &'static str) -> Dano {
        Dano {
            atacante: None,
            causa,
            a_la_cabeza: false,
            punto: None,
            desde: None,
            zona: None,
        }
    }
}

/// Lo que puede separarse el origen del disparo de donde la sala tiene a un jugador quieto (m).
const ORIGEN_BASE: f64 = 2.1;
/// Tiempo (s) de pasos que el cliente ya dio y aún no llegaron cuando sale el disparo.
const ORIGEN_RED_S: f64 = 0.12;
const ORIGEN_MAX: f64 = 8.0;

/// `shotOriginSlack(shooter, vehicleSpeed)`: el cliente va por delante del servidor (los pasos en cola y los que no ha
/// mandado), y corriendo eso son metros. Con un margen fijo la bala salía en paralelo desde la posición vieja.
fn holgura_origen(p: &Jugador, rapidez_vehiculo: f64) -> f64 {
    if p.es_bot {
        return ORIGEN_BASE;
    }
    let en_cola = p.pasos.cola.len() as f64 * SIM_DT;
    // Los pasos en cola pueden ser de arrancar a correr
    let arrancando = if en_cola > 0.0 {
        movement_config::SPRINT_SPEED
    } else {
        0.0
    };
    let c = &p.cuerpo;
    let rapidez = js::max(
        js::max(js::hypot(&[c.vx, c.vy, c.vz]), arrancando),
        js::abs(rapidez_vehiculo),
    );
    js::min(ORIGEN_MAX, ORIGEN_BASE + rapidez * (en_cola + ORIGEN_RED_S))
}

/// `damageSourceXZ(src)`
fn origen_xz(x: f64, z: f64) -> Value {
    if !x.is_finite() || !z.is_finite() {
        return Value::Null;
    }
    json!({ "x": a_centimetros(x), "z": a_centimetros(z) })
}

/// `shieldPoseOfPlayer(p, now)`
fn postura_de(p: &Jugador, ahora: f64) -> PosturaEscudo {
    let c = &p.cuerpo;
    let ocupado = c.is_prone
        || c.move_mode == move_mode::DIVE
        || c.is_swimming
        || p.cura_hasta > ahora
        || p.reviviendo.is_some()
        || p.gesto.activo.is_some()
        || p.dron.is_some();
    postura_escudo(p.lleva.equipped, Some(c.state), ocupado)
}

/// `killerLabel` de `eliminatePlayer`
fn culpable(d: &Dano, en_malecon: bool) -> &str {
    match (d.causa, &d.atacante) {
        ("bear", _) => "Oso de Anteojos",
        ("jaguar", _) => "Jaguar Colombiano",
        ("tapir", _) => "Danta de Páramo",
        ("fall", _) => "Caída de Altura",
        ("drown", _) if en_malecon => "El Río Magdalena",
        ("drown", _) => "El Río Quindío",
        ("quit", _) => "Abandonó la partida",
        (_, Some(a)) => &a.nombre,
        ("explosion", None) => "Una explosión",
        ("fire", None) => "El fuego",
        ("vehicle", None) => "Un vehículo",
        (_, None) => "La Tormenta",
    }
}

impl Sala {
    /// `damagePlayer(victim, amount, attacker, sourceName, isHeadshot, hitPoint, sourcePos, zone)`
    pub(crate) fn danar(&mut self, victima: usize, mut cantidad: f64, d: Dano) {
        let v = &mut self.jugadores[victima];
        if !v.vivo || self.fase != Fase::Jugando || cantidad <= 0.0 {
            return;
        }
        if d.causa != "quit" && v.en_gracia(self.ahora) {
            return;
        }
        if v.dios && d.causa != "quit" {
            return;
        }
        if !self.dano_permitido_en_zombis(victima, &d) {
            return;
        }
        cantidad = self.dano_a_zombi(victima, &d, cantidad);
        // Bebida de quien lo recibe: la zona no le quita, o todo le quita menos
        cantidad = crate::bebidas::dano_con_bebida(
            &self.jugadores[victima],
            self.ahora,
            cantidad,
            d.causa,
        );
        if cantidad <= 0.0 {
            return;
        }
        let v = &mut self.jugadores[victima];
        v.cortar_gesto(); // un golpe corta el baile (y el pedido)
        let de_otro = d.atacante.as_ref().filter(|a| a.id != v.id);
        if let Some(partida) = &self.partida {
            if !partida.peleando() {
                return; // entre rondas nadie recibe daño
            }
            let aliado = de_otro.is_some_and(|a| son_aliados(a.ficha(), v.ficha()));
            if aliado && !partida.config.friendly_fire {
                return;
            }
        }
        self.dejar_de_reanimar(victima);
        let v = &mut self.jugadores[victima];
        let de_otro = d.atacante.as_ref().filter(|a| a.id != v.id);

        let c = &v.cuerpo;
        let postura = if v.lleva.shield > 0.0 {
            postura_de(v, self.ahora)
        } else {
            PosturaEscudo::Guardado
        };
        let cubre_desde = |x: f64, z: f64| escudo_cubre([c.x, c.z], c.yaw, [x, z], postura);
        let cubierto = de_otro.is_some_and(|a| {
            escudo_para(Some(d.causa))
                && escudo_tapa(postura, d.zona, c.is_crouching || c.is_sliding)
                && cubre_desde(a.x, a.z)
        });
        let mut escudo = absorber_escudo(
            v.lleva.shield,
            cantidad,
            cubierto,
            gasto_escudo(Some(d.causa)),
        );
        if d.causa == "explosion" && d.desde.is_some_and(|o| cubre_desde(o.x, o.z)) {
            // La onda pasa, pero gasta el escudo que la recibe
            escudo.queda = js::max(0.0, escudo.queda - cantidad);
            escudo.broke = escudo.queda <= 0.0;
        }
        v.lleva.shield = escudo.queda;
        let en_escudo = js::round(escudo.absorbed);
        let a_la_cabeza = d.a_la_cabeza && en_escudo <= 0.0;
        let chaleco = absorber_chaleco(
            v.blindaje,
            escudo.damage,
            Some(d.causa),
            a_la_cabeza,
            d.zona,
        );
        v.blindaje = chaleco.queda;
        let hp_antes = v.hp;
        v.hp = js::max(0.0, v.hp - chaleco.damage);
        v.golpes += 1; // llegó, aunque lo parara el escudo
        self.tras_el_golpe_en_zombis(victima, &d, a_la_cabeza);
        let v = &mut self.jugadores[victima];

        let punto = d.punto.unwrap_or(Punto {
            x: v.cuerpo.x,
            y: v.cuerpo.y + 1.1,
            z: v.cuerpo.z,
        });
        let origen = d.desde.map(|o| (o.x, o.z));
        let origen = origen.or(d.atacante.as_ref().map(|a| (a.x, a.z)));
        let mut datos = json!({
            "targetId": v.id,
            "targetName": v.nombre,
            "attackerId": d.atacante.as_ref().map(|a| &a.id),
            "damage": chaleco.damage,
            "armorDamage": chaleco.absorbed,
            "armor": v.blindaje,
            "shield": v.lleva.shield,
            "hp": v.hp,
            "hpBefore": hp_antes,
            "maxHp": v.hp_max,
            "isHeadshot": a_la_cabeza,
            "source": d.causa,
            "hitPoint": { "x": punto.x, "y": punto.y, "z": punto.z },
            "from": origen.map_or(Value::Null, |(x, z)| origen_xz(x, z)),
        });
        if en_escudo != 0.0 {
            datos["shieldDamage"] = json!(en_escudo);
        }
        if escudo.broke {
            datos["shieldBroken"] = json!(true);
        }
        if let Some(z) = d.zona {
            datos["zone"] = json!(z.id());
        }
        let cayo = v.hp <= 0.0 && !v.muneco;
        if v.muneco {
            v.hp = v.hp_max; // el aviso dice con cuánta quedaba; nunca cae
        }
        // La vida, solo a quien puede verla de cerca y a quien pegó
        let quien = d.atacante.as_ref().filter(|a| !a.salio);
        self.emitir_sin_la_vida("player_damaged", datos, victima, quien.map(|a| &*a.id));
        if cayo && !self.tumbar(victima, &d) {
            self.eliminar(victima, &d);
            self.revisar_ganador();
        }
    }

    /// `eliminatePlayer(victim, attacker, sourceName)`
    pub(crate) fn eliminar(&mut self, victima: usize, d: &Dano) {
        let del_abatido = self.culpa_del_abatido(victima, d);
        let d = del_abatido.as_ref().unwrap_or(d);
        let vivos = self.jugadores.values().filter(|p| p.sigue_vivo()).count();
        let v = &mut self.jugadores[victima];
        let en_avion = v.cuerpo.state == player_state::PLANE;
        v.hp = 0.0;
        if v.sentado() {
            self.bajar(victima, true); // el cuerpo cae junto al vehículo
        }
        self.quitar_efecto(victima); // la bebida no sigue tras morir
        let v = &mut self.jugadores[victima];
        v.vivo = false;
        v.bajar_de_atraccion();
        v.cuerpo.is_sliding = false;
        v.cuerpo.is_crouching = false;
        v.cuerpo.is_prone = false;
        v.cuerpo.state = player_state::DEAD;
        if v.cura_hasta > 0.0 {
            v.acabo_la_cura("cancel");
        }
        v.cura_hasta = 0.0;
        v.cura = None;
        v.puesto = vivos as f64;
        let (id, nombre, bando) = (v.id.clone(), v.nombre.clone(), v.bando);

        let ficha = (id.as_str(), bando);
        if let Some(a) = d.atacante.as_ref().filter(|a| a.id != id) {
            if !son_aliados(a.ficha(), ficha) {
                let quien = self.jugadores.get_index_of(&a.id);
                if let Some(i) = quien.filter(|_| !a.salio) {
                    self.jugadores[i].bajas += 1.0;
                    self.bono_por_baja(i);
                }
            }
        }
        match self.partida.as_ref().map(|p| &p.tipo) {
            Some(Tipo::Resurgimiento | Tipo::Bandera(_)) => {
                self.muerte_en_resurgimiento(victima, d.atacante.as_ref(), d.causa);
            }
            Some(Tipo::Carrera(_)) => {
                self.muerte_en_la_carrera(victima, d.atacante.as_ref(), d.causa);
            }
            // Sin caja: vuelve en la ronda que sigue
            Some(Tipo::Equipos(_)) => self.soltar_al_muerto(victima),
            // Sin caja: las armas se compran, y quien cae vuelve en la ronda que sigue
            Some(Tipo::Zombis(_)) => self.muerte_en_zombis(victima, d.atacante.as_ref()),
            // En el campo de pruebas se reaparece con todo
            None if self.campo_de_pruebas => {}
            // Quien abandona desde el avión no deja nada
            None if en_avion && d.causa == "quit" => {}
            None => {
                let v = &self.jugadores[victima];
                let (dentro, sitio) = (contenido_de_caja(&v.lleva), v.punto());
                self.soltar_caja(dentro, sitio, Some(nombre.clone()));
            }
        }

        let mut datos = json!({
            "victimId": id,
            "victimName": nombre,
            "killerId": d.atacante.as_ref().map(|a| &a.id),
            "killerName": culpable(d, self.malecon.is_some()),
            "reason": d.causa,
        });
        if self.partida.is_none() {
            datos["placement"] = json!(vivos);
            let jugaron = self.jugadores.values();
            let jugaron = jugaron.filter(|p| !p.mirando && !p.muneco).count();
            datos["total"] = json!(jugaron);
        } else if let Some(a) = &d.atacante {
            datos["teamKill"] = json!(son_aliados(a.ficha(), ficha));
        }
        // La vida que le quedó a quien lo eliminó, solo al caído
        let otro = d.atacante.as_ref().filter(|a| !a.salio && a.id != id);
        let asesino = otro.and_then(|a| self.jugadores.get(&a.id));
        let le_queda = asesino.filter(|a| a.vivo).map(|a| a.hp);
        let Some(hp) = le_queda.filter(|_| !self.jugadores[victima].es_bot) else {
            self.emitir("player_eliminated", datos);
            return;
        };
        let al_caido = vec![id];
        self.emitir_para(
            Para::Menos(al_caido.clone()),
            "player_eliminated",
            datos.clone(),
        );
        datos["killerHp"] = json!(hp);
        self.emitir_para(Para::Estos(al_caido), "player_eliminated", datos);
    }
}

/// `DRAW_NET_MARGIN_MS`: el vaivén de la red entre el cambio de arma y el tiro.
const DRAW_NET_MARGIN_MS: f64 = 80.0;

/// `intersectRayCylinder(origin, dir, cx, cy, cz, hitRadius, height, maxDist)`: a qué distancia entra el rayo.
pub(crate) fn rayo_a_cilindro(
    o: V3,
    d: V3,
    pie: V3,
    radio: f64,
    alto: f64,
    max: f64,
) -> Option<f64> {
    let (ox, oz) = (o[0] - pie[0], o[2] - pie[2]);
    let a = d[0] * d[0] + d[2] * d[2];
    let (mut entra, mut sale) = (0.1, max);
    if a < 1e-8 {
        if ox * ox + oz * oz > radio * radio {
            return None;
        }
    } else {
        let b = 2.0 * (ox * d[0] + oz * d[2]);
        let c = ox * ox + oz * oz - radio * radio;
        let disc = b * b - 4.0 * a * c;
        if disc < 0.0 {
            return None;
        }
        let raiz = js::sqrt(disc);
        let t1 = (-b - raiz) / (2.0 * a);
        let t2 = (-b + raiz) / (2.0 * a);
        if t2 < 0.1 || t1 > max {
            return None;
        }
        entra = js::max(0.1, t1);
        sale = js::min(max, t2);
    }
    let (piso, techo) = (pie[1] - 0.08, pie[1] + alto + 0.08);
    if js::abs(d[1]) < 1e-8 {
        if o[1] < piso || o[1] > techo {
            return None;
        }
    } else {
        let (mut y1, mut y2) = ((piso - o[1]) / d[1], (techo - o[1]) / d[1]);
        if y1 > y2 {
            std::mem::swap(&mut y1, &mut y2);
        }
        entra = js::max(entra, y1);
        sale = js::min(sale, y2);
        if entra > sale {
            return None;
        }
    }
    (0.1..=max).contains(&entra).then_some(entra)
}

/// Hasta dónde (m) oye un bot un disparo, y cuánto busca a quien lo hizo.
const SE_OYE_A_M: f64 = 42.0;
const ALERTA_POR_RUIDO_MS: f64 = 4500.0;

/// Un disparo: con qué arma, de dónde y hacia dónde.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Salida {
    pub arma: &'static Arma,
    pub desde: V3,
    pub dir: V3,
    /// `damageMult`
    pub fuerza: f64,
    /// El disparo alterno (tres balas en triángulo).
    pub alterno: bool,
    pub perdigones: f64,
    /// A qué hora se rebobina.
    pub vista: Option<f64>,
}

/// `vec3(v)` de un mensaje ya saneado.
fn leer_v3(v: &Value) -> Option<V3> {
    Some([v["x"].as_f64()?, v["y"].as_f64()?, v["z"].as_f64()?])
}

impl Jugador {
    /// `intersectRayPlayer(origin, dir, p, maxDist, pos, inflate)`: `hora`, a la que se mira; `None`, ahora mismo.
    pub(crate) fn donde_le_da(
        &self,
        o: V3,
        d: V3,
        max: f64,
        hora: Option<f64>,
        de_mas: f64,
    ) -> Option<GolpeCuerpo> {
        let en = self.estaba(hora.unwrap_or(f64::INFINITY));
        let c = &self.cuerpo;
        let mut cuerpo = Cuerpo {
            pies: [en.x + en.acercado[0], en.y, en.z + en.acercado[1]],
            yaw: en.yaw,
            pitch: en.pitch,
            postura: en.postura,
        };
        // Cubierto tras algo bajo: el cuerpo baja hasta quedar a ras de él
        let cubierto = c.cover_mode > 0.0 && self.abatido.is_none();
        if cubierto {
            cuerpo.postura = postura(c, self.reviviendo.is_some());
            cuerpo.pies[1] -= bajada_cobertura(c, self.reviviendo.is_some());
        }
        // El jefe del Modo Zombie es más grande: el rayo se lleva a su medida, desde sus pies
        let talla = self.zombi.as_deref().map_or(1.0, |z| z.talla());
        let golpe = if talla == 1.0 {
            rayo_a_cuerpo(o, d, &cuerpo, max, de_mas)
        } else {
            let pies = cuerpo.pies;
            let cerca = [0, 1, 2].map(|k| pies[k] + (o[k] - pies[k]) / talla);
            let golpe = rayo_a_cuerpo(cerca, d, &cuerpo, max / talla, de_mas / talla);
            golpe.map(|g| GolpeCuerpo {
                dist: g.dist * talla,
                ..g
            })
        };
        // Asomado por una esquina: la cabeza y el hombro salen del borde
        let asomo = parte_asomada(c).filter(|_| cubierto).and_then(|p| {
            let pie = [en.x + p.dx, en.y + p.min_y, en.z + p.dz];
            let dist = rayo_a_cilindro(o, d, pie, p.r + de_mas, p.max_y - p.min_y, max)?;
            let en_la_cabeza = o[1] + d[1] * dist >= en.y + p.max_y - 0.3;
            let zona = if en_la_cabeza {
                Zona::Cabeza
            } else {
                Zona::Pecho
            };
            Some(GolpeCuerpo { dist, zona })
        });
        match (golpe, asomo) {
            (Some(g), Some(a)) if a.dist < g.dist => Some(a),
            (None, a) => a,
            (g, _) => g,
        }
    }

    /// `getParticipantEyeHeight(p)`
    pub(crate) fn ojos(&self) -> f64 {
        let c = &self.cuerpo;
        if self.sentado() {
            return SEATED_EYE_HEIGHT;
        }
        if c.is_prone || c.is_diving {
            return PLAYER_PRONE_EYE_HEIGHT;
        }
        if c.is_sliding {
            return PLAYER_SLIDE_EYE_HEIGHT;
        }
        let cubierto = if c.cover_mode > 0.0 {
            alto_ojos(c)
        } else {
            None
        };
        cubierto.unwrap_or(if c.is_crouching {
            PLAYER_CROUCH_EYE_HEIGHT
        } else {
            PLAYER_EYE_HEIGHT
        })
    }
}

impl Sala {
    /// El atacante como está ahora: quien ya salió queda como iba.
    pub(crate) fn como_esta(&self, a: Atacante) -> Atacante {
        let sigue = self.jugadores.get(&a.id).filter(|_| !a.salio);
        sigue.map_or(a, Atacante::es)
    }

    /// Quien sale con algo suyo en el aire sigue siendo su dueño (en JavaScript, la bala guarda su objeto).
    pub(crate) fn recordar_atacante(&mut self, p: &Jugador) {
        let quedo = Atacante {
            salio: true,
            ..Atacante::es(p)
        };
        for b in self.balas.vivas_mut() {
            if b.dato.quien.id == p.id && !b.dato.quien.salio {
                b.dato.quien = quedo.clone();
            }
        }
    }

    /// `handleShoot(socketId, payload)`
    pub(crate) fn disparar(&mut self, id: &str, datos: &Value) {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        let p = &mut self.jugadores[i];
        if self.fase != Fase::Jugando || !p.vivo || p.cuerpo.is_swimming {
            return;
        }
        p.cortar_gesto(); // disparar corta el baile (y el pedido)
        let (Some(origen), Some(dir)) = (leer_v3(&datos["origin"]), leer_v3(&datos["dir"])) else {
            return;
        };
        let sentado = p.sentado();
        let Some(w) = arma(p.lleva.equipped).filter(|_| sentado || p.en_tierra()) else {
            return;
        };
        if sentado && (w.deploy.is_some() || !self.puede_disparar_sentado(i, dir)) {
            return;
        }
        // Sin blanco fijado, el Javelin no sale
        let fijado = leer_v3(&datos["target"]).filter(|_| w.lock_on);
        let blanco = fijado.and_then(|en| self.blanco_fijado(i, w, en, datos["lockId"].as_str()));
        if w.lock_on && blanco.is_none() {
            return;
        }
        let p = &self.jugadores[i];
        // Un arma emplazada (la M2), solo con el montaje hecho
        let montada = p.cuerpo.move_mode == move_mode::DEPLOYED
            && p.cuerpo.deploy_timer
                >= deploy_config::SETUP_SEC * deploy_config::SERVER_SETUP_FRACTION;
        if w.deploy.is_some() && !montada {
            return;
        }
        if p.cura_hasta > 0.0 {
            self.cancelar_cura(i);
        }
        self.dejar_de_reanimar(i); // disparar suelta al aliado que se revivía
        let p = &mut self.jugadores[i];
        p.silenciador_puesto = datos["sup"] == true;
        p.tiro_con_mira = datos["ads"] == true;
        let alterno = datos["alt"] == true && tiene_alterno(w);
        let vista = hora_que_vio(datos["viewTime"].as_f64(), self.ahora);
        let salida = Salida {
            arma: w,
            desde: origen,
            dir,
            fuerza: 1.0,
            alterno,
            perdigones: 0.0,
            vista,
        };
        let cocina = datos["cookMs"].as_f64().unwrap_or(0.0);
        self.tirar(i, salida, blanco, cocina);
    }

    /// `executeAuthoritativeShot(shooter, rawOrigin, rawDir, weaponId, damageMult, viewTime, aimTarget, cookMs, alt)`
    pub(crate) fn tirar(&mut self, i: usize, s: Salida, blanco: Option<Blanco>, cocina: f64) {
        let (mut w, alterno) = (s.arma, s.alterno);
        let ahora = self.ahora;
        let p = &self.jugadores[i];
        if p.es_bot && p.aturdido_hasta > ahora {
            return;
        }
        if !p.lleva.armas.tiene(w.id) {
            return;
        }
        // Cuerpo a cuerpo: el golpe que toca de la cadena, con el daño y el alcance de la hoja o de los puños y, de
        // cadencia, la espera que dejó el golpe anterior
        let variante = p.lleva.weapon_skins.get("fists");
        let golpe = (w.id == "fists").then(|| golpe(variante, &p.cadena, ahora));
        if let Some(g) = &golpe {
            w = g.arma;
        }
        // Escopeta cargando cartucho a cartucho: disparar la interrumpe si ya hay alguno dentro
        if p.recarga_hasta > ahora && !self.cortar_cartuchos(i, w.id) {
            return;
        }
        let p = &mut self.jugadores[i];
        // El margen cubre el vaivén de la red
        let sacando = !p.es_bot && ahora < p.arma_lista - DRAW_NET_MARGIN_MS;
        if !cadencia_ok(w, &p.reloj, ahora, alterno) || sacando {
            return;
        }
        let Some(r) = p.lleva.armas.get_mut(w.id) else {
            return;
        };
        let gasta = gasto(w, alterno, r.mag);
        if w.mag_size > 0.0 {
            if r.mag <= 0.0 {
                p.empezar_recarga(ahora);
                return;
            }
            r.mag -= gasta.rounds;
        }
        anotar_tiro(w, &mut p.reloj, ahora, alterno);
        if let Some(g) = &golpe {
            p.cadena.anotar(g.paso, ahora);
        }
        let desde = self.boca(i, s.desde);
        let dir = self.jugadores[i].hacia_el_frente(s.dir);
        // Los explosivos no son disparos instantáneos
        if w.throwable {
            self.lanzar_explosivo(i, desde, dir, None, cocina);
            return;
        }
        if w.projectile.is_some() {
            self.lanzar_pesado(i, desde, dir, w, blanco);
            let p = &self.jugadores[i];
            let datos = json!({
                "shooterId": p.id,
                "weapon": w.id,
                "origin": v3_json(desde),
                "endPoint": v3_json(desde),
                "extraEnds": [],
                "hitPlayer": false,
                "mag": p.lleva.armas.get(w.id).map_or(0.0, |r| r.mag),
                "reserveAmmo": p.lleva.reserve_ammo,
            });
            self.emitir("shot_fired", datos);
            return;
        }
        let salida = Salida {
            arma: w,
            desde,
            dir,
            fuerza: golpe.map_or(s.fuerza, |g| s.fuerza * g.mult),
            perdigones: gasta.pellets,
            ..s
        };
        if w.id != "fists" {
            let c = &self.jugadores[i].cuerpo;
            self.espantar_chiguiros([c.x, c.z]);
            self.alertar_bots_cerca(i);
        }
        self.soltar_balas(i, &salida, golpe);
    }

    /// Los bots del otro bando oyen un disparo cercano y buscan a quien disparó.
    fn alertar_bots_cerca(&mut self, i: usize) {
        let quien = &self.jugadores[i];
        let (id, bando, x, z) = (
            quien.id.clone(),
            quien.bando,
            quien.cuerpo.x,
            quien.cuerpo.z,
        );
        for o in self.jugadores.values_mut() {
            if !o.es_bot || !o.en_tierra() || o.id == id || son_aliados(o.ficha(), (&id, bando)) {
                continue;
            }
            if js::hypot(&[o.cuerpo.x - x, o.cuerpo.z - z]) < SE_OYE_A_M {
                o.alertado_por = Some(id.clone());
                o.alertado_hasta = self.ahora + ALERTA_POR_RUIDO_MS;
            }
        }
    }

    /// De dónde sale el tiro: el origen que mandó el cliente si está junto a sus ojos y a la vista; si no, los ojos.
    fn boca(&self, i: usize, origen: V3) -> V3 {
        let p = &self.jugadores[i];
        let c = &p.cuerpo;
        let mut ojos = [c.x, c.y + p.ojos(), c.z];
        if let Some(asoma) = parte_asomada(c) {
            ojos[0] += asoma.dx;
            ojos[2] += asoma.dz;
        }
        let lejos = js::hypot(&[
            origen[0] - ojos[0],
            origen[1] - ojos[1],
            origen[2] - ojos[2],
        ]);
        let campo = self.campo.as_ref().expect("sin mapa");
        let rayos = campo.vista();
        let rapidez_vehiculo = self.vehiculo_de(i).map_or(0.0, |v| {
            let c = &self.vehiculos[v].cuerpo;
            js::hypot(&[c.vx, c.vy, c.vz])
        });
        if lejos <= holgura_origen(p, rapidez_vehiculo) && hay_vision(&rayos, ojos, origen, 0.04) {
            origen
        } else {
            ojos
        }
    }

    /// Las balas de un tiro, su `shot_fired` y el daño de las que dieron ya.
    fn soltar_balas(&mut self, i: usize, s: &Salida, golpe: Option<Golpe>) {
        let w = s.arma;
        let p = &self.jugadores[i];
        let (c, quien) = (&p.cuerpo, Atacante::es(p));
        let puntas = w.alt_fire.filter(|_| s.alterno);
        let puntas = puntas.map(|a| triangulo(s.dir, a.spread_rad));
        let varios = s.perdigones > 1.0;
        let cono = if varios && puntas.is_none() {
            let como = Postura {
                speed: js::hypot(&[c.vx, c.vz]),
                airborne: p.en_tierra() && !c.on_ground,
                sliding: c.is_sliding,
                crouching: c.is_crouching,
                prone: c.is_prone,
                ads: !p.es_bot && p.tiro_con_mira,
                ..Postura::default()
            };
            dispersion(w, &como)
        } else {
            w.spread
        };
        let giro = self.azar.pedir() * PI * 2.0;
        let b = s.dir;
        let h = js::hypot(&[b[0], b[2]]);
        let derecha = if h > 1e-4 {
            [-b[2] / h, 0.0, b[0] / h]
        } else {
            [1.0, 0.0, 0.0]
        };
        let arriba = [
            derecha[1] * b[2] - derecha[2] * b[1],
            derecha[2] * b[0] - derecha[0] * b[2],
            derecha[0] * b[1] - derecha[1] * b[0],
        ];
        let mut puntos = Vec::new();
        let mut en_alguien = false;
        for k in 0..s.perdigones as usize {
            let dir = match &puntas {
                Some(t) => t[k],
                None if varios => {
                    let j_a = self.azar.pedir() * 2.0 - 1.0;
                    let j_r = self.azar.pedir() * 2.0 - 1.0;
                    let [u, v] = perdigon(k as f64, s.perdigones, cono, giro, j_a, j_r);
                    let q: V3 = std::array::from_fn(|e| b[e] + derecha[e] * u + arriba[e] * v);
                    let largo = o_uno(js::hypot(&q));
                    q.map(|x| x / largo)
                }
                None => b,
            };
            let fin = self.lanzar_bala(&quien, w, s.fuerza, s.desde, dir, Sale::DeArma(s.vista));
            en_alguien |= fin.en_alguien;
            if k < 5 {
                puntos.push(v3_json(fin.en));
            }
        }

        let p = &self.jugadores[i];
        let silenciado = !p.es_bot
            && tiro_silenciado(
                p.accesorios.contains(&"suppressor"),
                w.id,
                p.silenciador_puesto,
            );
        let mag = p.lleva.armas.get(w.id).map_or(0.0, |r| r.mag);
        let mut datos = json!({
            "shooterId": p.id,
            "weapon": w.id,
            "origin": v3_json(s.desde),
            "endPoint": puntos.first().cloned().unwrap_or(v3_json(s.desde)),
            "extraEnds": puntos.get(1..).unwrap_or_default(),
            "hitPlayer": en_alguien,
            "suppressed": silenciado,
            "mag": mag,
            "reserveAmmo": p.lleva.reserve_ammo,
        });
        if let Some(g) = golpe {
            datos["combo"] = json!(g.paso);
        }
        if !silenciado {
            self.oir_ruido([s.desde[0], s.desde[2]], Some(&quien), 1.0);
        }
        self.emitir("shot_fired", datos);
        // El remate empuja a quien dé, solo durante este golpe
        self.remate = { golpe.filter(|g| g.knockback > 0.0) }.map(|g| (quien, g.knockback));
        self.aplicar_golpes();
        self.remate = None;
        let p = &mut self.jugadores[i];
        if w.mag_size > 0.0 && mag == 0.0 && p.lleva.reserve_ammo > 0.0 {
            p.empezar_recarga(self.ahora);
        }
    }
}

/// `x || 1`
pub(crate) fn o_uno(x: f64) -> f64 {
    if x == 0.0 || x.is_nan() {
        1.0
    } else {
        x
    }
}

impl Jugador {
    /// La dirección del tiro, normalizada; el de una persona nunca sale a sus espaldas.
    pub(crate) fn hacia_el_frente(&self, dir: V3) -> V3 {
        let largo = o_uno(js::hypot(&dir));
        let mut d = dir.map(|x| x / largo);
        if self.es_bot {
            return d;
        }
        let yaw = self.cuerpo.yaw;
        let (fx, fz) = (js::sin(yaw), js::cos(yaw));
        let h = js::hypot(&[d[0], d[2]]);
        if h > 0.2 && (d[0] * fx + d[2] * fz) / h < -0.2 {
            d[0] = fx * h;
            d[2] = fz * h;
        }
        d
    }
}

#[cfg(test)]
mod pruebas_del_origen {
    use super::*;

    #[test]
    fn el_margen_del_origen_crece_con_los_pasos_en_cola_y_la_rapidez() {
        let mut p = Jugador::nuevo("a", "A", false);
        assert!((holgura_origen(&p, 0.0) - ORIGEN_BASE).abs() < 1e-9);
        p.cuerpo.vx = movement_config::SPRINT_SPEED;
        assert!(holgura_origen(&p, 0.0) > ORIGEN_BASE);
        p.cuerpo.vx = 500.0;
        assert_eq!(holgura_origen(&p, 0.0), ORIGEN_MAX);
        let bot = Jugador::nuevo("b", "B", true);
        assert_eq!(holgura_origen(&bot, 30.0), ORIGEN_BASE);
    }
}
