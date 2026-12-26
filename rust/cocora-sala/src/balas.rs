//! Las balas en la sala (`server/room/bullets.js`): el primer tick de cada una se resuelve al disparar, con el
//! rebobinado de latencia; las que siguen volando avanzan en cada tick, y si caen en otro sitio del calculado al salir
//! se avisa. Los daños se anotan y se aplican juntos: los perdigones de un tiro son un solo golpe.

use crate::combate::{rayo_a_cilindro, Atacante, Dano};
use crate::jugador::Punto;
use crate::puertas::puerta_de;
use crate::rebobinado::MAX_REWIND_MS;
use crate::sala::Sala;
use crate::vehiculos::{rayo_a_vehiculo, Golpe};
use cocora_map::espacial::Meta;
use cocora_math::js;
use cocora_rules::arma::{Arma, Zona};
use cocora_rules::bala::{
    avanzar, regla_material, salida_de_caja, Bala, Balas, EstadoBala, Trazador, BULLET_STEP_S,
    MAX_ACTIVE_BULLETS,
};
use cocora_rules::balistica::dano_por_distancia;
use cocora_rules::equipos::son_aliados;
use cocora_rules::impacto::dano_zona;
use cocora_rules::rayos::{raycast_voxels, V3};
use cocora_sim::config_datos::player_state;
use cocora_sim::mapa::MapaFisico;
use indexmap::IndexMap;
use serde_json::{json, Value};

/// `MELEE_REACH_M`: alcance extra del machete contra el cuerpo.
const MELEE_REACH_M: f64 = 0.22;
/// `IMPACT_CORRECTION_M`
const IMPACT_CORRECTION_M: f64 = 0.75;
/// Cuánto busca un bot a quien le acaba de dar.
const ALERTA_POR_GOLPE_MS: f64 = 6000.0;
/// `MAX_PREDICT_STEPS`: ticks que se mira hacia delante para la trazadora.
const MAX_PREDICT_STEPS: usize = 40;

/// De dónde sale una bala.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Sale {
    /// De un arma: `rewindTime`, el momento que veía quien disparó.
    DeArma(Option<f64>),
    /// De la torreta de un dron.
    DeDron,
}

/// Lo de una bala que no son números de su vuelo (`pool.refs[i]`).
#[derive(Clone, Debug)]
pub struct Tiro {
    pub quien: Atacante,
    pub arma: &'static Arma,
    /// `droneId` de quien la disparó o `throughBounds`: sale de la torreta de un Halcón y pasa el techo invisible de los
    /// escenarios.
    de_dron: bool,
    /// `damageMult`: por cuánto se multiplica su daño (los bots, según su nivel).
    fuerza: f64,
    /// `evalOffsetMs`: cuánto atrás se miran los blancos (el ping del tirador).
    atraso: f64,
    /// `shotOx`, `shotOy` y `shotOz`
    desde: V3,
    /// `predX`…, `predEntity`: dónde se calculó que daría.
    prevista: Llegada,
}

/// Dónde termina una bala y si es en alguien (`endAt`).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Llegada {
    pub en: V3,
    pub en_alguien: bool,
}

/// El daño anotado a una persona (`_bulletHits.players`).
#[derive(Clone, Debug)]
pub struct Golpeado {
    quien: Atacante,
    arma: &'static Arma,
    dano: f64,
    /// La zona que se anuncia es la del perdigón que más hizo.
    mayor: f64,
    zona: Zona,
    en: V3,
}

/// Los golpes por aplicar, en el orden en que cayó cada quien.
pub type Golpes = IndexMap<String, Golpeado>;

/// El daño anotado a un animal (`_bulletHits.animals`): quién le dio, cuánto y dónde.
pub type GolpesAAnimales = IndexMap<String, (Atacante, f64, V3)>;

/// El daño anotado a un vehículo o a un dron: quién le dio y cuánto.
pub type GolpesAMaquinas = IndexMap<String, (String, f64)>;

/// Lo que tocó el último tramo probado.
#[derive(Clone, Debug)]
enum Toque {
    Nada,
    /// El colisionador, o `None` si es el terreno.
    Mapa(Option<usize>),
    Persona(String, Zona),
    Animal(String),
    Vehiculo(String),
    Dron(String),
}

/// `TRACER` y su `_ctx`.
struct Tramo<'a> {
    sala: &'a mut Sala,
    /// `apply`: `false` al calcular dónde caerá.
    aplicar: bool,
    /// `evalTime`
    hora: Option<f64>,
    toque: Toque,
    fin: Option<Llegada>,
}

pub fn v3_json(v: V3) -> Value {
    json!({ "x": v[0], "y": v[1], "z": v[2] })
}

/// `new Pool`: el de la sala.
pub fn balas_nuevas() -> Balas<Tiro> {
    Balas::nuevo(MAX_ACTIVE_BULLETS)
}

impl Trazador<Tiro> for Tramo<'_> {
    fn lanzar(&mut self, bala: &Bala<Tiro>, o: V3, d: V3, len: f64) -> f64 {
        let campo = self.sala.campo.as_ref().expect("sin mapa");
        let mut rayos = campo.vista();
        if bala.dato.de_dron {
            rayos = rayos.sin_limites();
        }
        let mundo = raycast_voxels(&rayos, o, d, len);
        let mut mejor = if mundo.hit { mundo.dist } else { len };
        self.toque = if mundo.hit {
            Toque::Mapa(mundo.colisionador)
        } else {
            Toque::Nada
        };
        let tiro = &bala.dato;
        let mut ventana = None;
        let suyo =
            { self.sala.jugadores.get(&tiro.quien.id) }.and_then(|p| p.cuerpo.vehicle_id.as_ref());
        let ajenos = self.sala.vehiculos.iter();
        for (id, v) in ajenos.filter(|(id, v)| v.sirve() && Some(*id) != suyo) {
            let g = rayo_a_vehiculo(v.tipo, &v.estaba(self.hora), o, d, mejor);
            if let Some(g) = g.filter(|g| g.dist < mejor) {
                mejor = g.dist;
                self.toque = Toque::Vehiculo(id.clone());
                ventana = g.ventana.and_then(|s| v.ocupantes[s].as_ref());
            }
        }
        if let Some((dron, dist)) = self.sala.rayo_a_dron(o, d, mejor, &tiro.quien.id) {
            mejor = dist;
            self.toque = Toque::Dron(dron.id.clone());
        }
        let de_mas = if tiro.arma.id == "fists" {
            MELEE_REACH_M
        } else {
            0.0
        };
        for p in self.sala.jugadores.values() {
            if p.id == tiro.quien.id || !p.en_juego() || p.cuerpo.state == player_state::PLANE {
                continue;
            }
            // Dentro de una cabina solo se le alcanza por su ventana (abajo)
            if self.sala.va_protegido(p) {
                continue;
            }
            if let Some(g) = p.donde_le_da(o, d, mejor, self.hora, de_mas) {
                if g.dist < mejor {
                    mejor = g.dist;
                    self.toque = Toque::Persona(p.id.clone(), g.zona);
                }
            }
        }
        for (id, a) in self.sala.fauna.iter().filter(|(_, a)| a.vivo) {
            let (en, e) = (a.estaba(self.hora), a.especie);
            let dist = rayo_a_cilindro(o, d, en, e.radius + 0.14, e.height + 0.12, mejor);
            if let Some(dist) = dist.filter(|&dist| dist < mejor) {
                mejor = dist;
                self.toque = Toque::Animal(id.clone());
            }
        }
        // Por una ventana, el tiro es para quien va en ese asiento, si está expuesto
        if matches!(self.toque, Toque::Vehiculo(_)) {
            let expuesto = ventana.and_then(|id| self.sala.jugadores.get(id));
            if let Some(p) = expuesto.filter(|p| p.vivo && !self.sala.va_protegido(p)) {
                let en_la_cabeza = o[1] + d[1] * mejor > p.cuerpo.y + 1.05;
                let zona = if en_la_cabeza {
                    Zona::Cabeza
                } else {
                    Zona::Pecho
                };
                self.toque = Toque::Persona(p.id.clone(), zona);
            }
        }
        if matches!(self.toque, Toque::Nada) {
            -1.0
        } else {
            mejor
        }
    }

    fn golpe(&mut self, bala: &mut Bala<Tiro>, p: V3, d: V3) -> f64 {
        let tiro = &bala.dato;
        let poder = tiro.arma.pen_power.unwrap_or(0.0);
        let col = match std::mem::replace(&mut self.toque, Toque::Nada) {
            toque @ (Toque::Persona(..)
            | Toque::Animal(_)
            | Toque::Vehiculo(_)
            | Toque::Dron(_)) => {
                if self.aplicar {
                    let v = &bala.vuelo;
                    let dano = tiro.arma.damage
                        * tiro.fuerza
                        * dano_por_distancia(tiro.arma, f64::from(v.travelled))
                        * f64::from(v.dmg_scale);
                    match toque {
                        Toque::Persona(id, zona) => self.sala.anotar_golpe(id, tiro, zona, p, dano),
                        Toque::Animal(id) => self.sala.anotar_golpe_a_animal(id, tiro, p, dano),
                        Toque::Vehiculo(id) => {
                            self.sala.anotar_golpe_a_vehiculo(id, &tiro.quien.id, dano)
                        }
                        Toque::Dron(id) => self.sala.anotar_golpe_a_dron(id, &tiro.quien.id, dano),
                        _ => {}
                    }
                }
                self.fin = Some(Llegada {
                    en: p,
                    en_alguien: true,
                });
                return -1.0;
            }
            Toque::Mapa(col) => col,
            Toque::Nada => None,
        };
        let campo = self.sala.campo.as_ref().expect("sin mapa");
        let colisiones = campo.mapa.colisionadores();
        let fuerza = tiro.fuerza;
        let caja = col.map(|c| colisiones.colisionador(c));
        let puertas = &self.sala.plano.puertas;
        let puerta = col.and_then(|c| puerta_de(colisiones, puertas, c));
        let persiana = puerta.is_some_and(|d| puertas[d].contraventana);
        let regla = regla_material(caja.map(|c| c.tag), persiana);
        let forma = caja.map(|c| c.forma);
        if self.aplicar {
            if let Some(c) = col {
                self.sala.bala_en_el_mapa(tiro.arma, fuerza, c, p, d);
            }
        }
        match regla.filter(|r| bala.vuelo.puede_atravesar(Some(r), poder)) {
            Some(r) => {
                bala.vuelo.atravesar(&r, poder);
                salida_de_caja(forma.as_ref(), p, d)
            }
            None => {
                self.fin = Some(Llegada {
                    en: p,
                    en_alguien: false,
                });
                -1.0
            }
        }
    }
}

impl Sala {
    /// `runBullet(room, pool, i, apply, evalTime, steps)`
    fn correr_bala(
        &mut self,
        bala: &mut Bala<Tiro>,
        aplicar: bool,
        hora: Option<f64>,
        pasos: usize,
    ) -> (EstadoBala, Llegada) {
        let mut tramo = Tramo {
            sala: self,
            aplicar,
            hora,
            toque: Toque::Nada,
            fin: None,
        };
        let mut estado = EstadoBala::Volando;
        for _ in 0..pasos {
            estado = avanzar(bala, BULLET_STEP_S, &mut tramo);
            if estado != EstadoBala::Volando {
                break;
            }
        }
        let fin = tramo.fin.unwrap_or_else(|| Llegada {
            en: bala.vuelo.punto(f64::from(bala.vuelo.t)),
            en_alguien: false,
        });
        (estado, fin)
    }

    /// `fireBullet(shooter, weaponId, spec, damageMult, origin, dir, rewindTime, now)`: dónde da, o se calcula que dará.
    pub(crate) fn lanzar_bala(
        &mut self,
        quien: &Atacante,
        arma: &'static Arma,
        fuerza: f64,
        desde: V3,
        dir: V3,
        sale: Sale,
    ) -> Llegada {
        let (vista, de_dron) = match sale {
            Sale::DeArma(vista) => (vista, false),
            Sale::DeDron => (None, true),
        };
        let tiro = Tiro {
            quien: quien.clone(),
            arma,
            de_dron,
            fuerza,
            atraso: vista.map_or(0.0, |t| {
                js::min(MAX_REWIND_MS, js::max(0.0, self.ahora - t))
            }),
            desde,
            prevista: Llegada::default(),
        };
        // Una sola a la vez en un pool aparte: la de la sala solo guarda las que siguen volando
        let lleno = self.balas.vivas().len() >= MAX_ACTIVE_BULLETS;
        let mut una = Balas::nuevo(1);
        una.lanzar(desde, dir, arma, arma.range, tiro);
        let mut bala = una.soltar(0);
        let pasos = if lleno { MAX_PREDICT_STEPS } else { 1 };
        let (estado, fin) = self.correr_bala(&mut bala, true, vista, pasos);
        if estado != EstadoBala::Volando || lleno {
            return fin;
        }
        let mut ensayo = bala.clone();
        let (_, prevista) = self.correr_bala(&mut ensayo, false, vista, MAX_PREDICT_STEPS);
        bala.dato.prevista = prevista;
        self.balas.agregar(bala);
        prevista
    }

    /// `updateBullets(now)`
    pub(crate) fn avanzar_balas(&mut self) {
        if self.balas.vivas().is_empty() {
            return;
        }
        // Hacia atrás: al soltar una, la última (ya movida en este tick) ocupa su hueco
        for i in (0..self.balas.vivas().len()).rev() {
            let mut bala = self.balas.vivas()[i].clone();
            let atraso = bala.dato.atraso;
            let hora = (atraso > 0.0).then_some(self.ahora - atraso);
            let (estado, fin) = self.correr_bala(&mut bala, true, hora, 1);
            if estado == EstadoBala::Volando {
                self.balas.cambiar(i, bala);
                continue;
            }
            let Tiro {
                quien,
                arma,
                de_dron,
                desde,
                prevista,
                ..
            } = self.balas.soltar(i).dato;
            let lejos = js::hypot(&[
                fin.en[0] - prevista.en[0],
                fin.en[1] - prevista.en[1],
                fin.en[2] - prevista.en[2],
            ]);
            if fin.en_alguien != prevista.en_alguien || lejos > IMPACT_CORRECTION_M {
                let mut datos = json!({
                    "shooterId": quien.id,
                    "weapon": arma.id,
                    "origin": v3_json(desde),
                    "point": v3_json(fin.en),
                    "hitPlayer": fin.en_alguien,
                });
                if de_dron {
                    datos["fromDrone"] = json!(true);
                }
                self.emitir("bullet_impact", datos);
            }
        }
        self.aplicar_golpes();
    }

    /// `recordBulletHit(ref, HIT_PLAYER, target, zone, x, y, z, dmg)`
    fn anotar_golpe(&mut self, id: String, tiro: &Tiro, zona: Zona, en: V3, dano: f64) {
        let dano = dano * dano_zona(zona, tiro.arma);
        let de_otro_tiro =
            |g: &Golpeado| !g.quien.el_mismo(&tiro.quien) || g.arma.id != tiro.arma.id;
        let anterior = self.golpes.get(&id).filter(|g| de_otro_tiro(g)).cloned();
        let nuevo = Golpeado {
            quien: tiro.quien.clone(),
            arma: tiro.arma,
            dano: 0.0,
            mayor: 0.0,
            zona,
            en,
        };
        if let Some(g) = anterior {
            self.aplicar_golpe(&id, g);
            self.golpes.insert(id.clone(), nuevo.clone()); // conserva su puesto, como en un Map
        }
        let g = self.golpes.entry(id).or_insert(nuevo);
        g.dano += dano;
        if dano > g.mayor {
            g.mayor = dano;
            g.zona = zona;
        }
        g.en = en;
    }

    /// `recordBulletHit(ref, HIT_ANIMAL, target, …, dmg)`
    fn anotar_golpe_a_animal(&mut self, id: String, tiro: &Tiro, en: V3, dano: f64) {
        let nuevo = (tiro.quien.clone(), dano, en);
        match self.golpes_a_animales.get_mut(&id) {
            Some((antes, suma, punto)) if antes.el_mismo(&tiro.quien) => {
                *suma += dano;
                *punto = en;
            }
            Some(de_otro) => {
                let golpe = std::mem::replace(de_otro, nuevo);
                self.aplicar_golpe_a_animal(&id, golpe);
            }
            None => {
                self.golpes_a_animales.insert(id, nuevo);
            }
        }
    }

    fn aplicar_golpe_a_animal(&mut self, id: &str, (quien, dano, en): (Atacante, f64, V3)) {
        let quien = self.como_esta(quien);
        self.danar_animal(id, js::max(1.0, js::round(dano)), Some(&quien), en);
    }

    /// `recordBulletHit(ref, HIT_VEHICLE, target, …, dmg)`
    fn anotar_golpe_a_vehiculo(&mut self, id: String, quien: &str, dano: f64) {
        let nuevo = (quien.to_string(), dano);
        match self.golpes_a_vehiculos.get_mut(&id) {
            Some((antes, suma)) if antes == quien => *suma += dano,
            Some(de_otro) => {
                let golpe = std::mem::replace(de_otro, nuevo);
                self.aplicar_golpe_a_vehiculo(&id, golpe);
            }
            None => {
                self.golpes_a_vehiculos.insert(id, nuevo);
            }
        }
    }

    fn aplicar_golpe_a_vehiculo(&mut self, id: &str, (quien, dano): (String, f64)) {
        if let Some(i) = self.vehiculos.get_index_of(id) {
            self.danar_vehiculo(i, dano, Some(&quien), Golpe::Bala);
        }
    }

    /// `recordBulletHit(ref, HIT_DRONE, target, …, dmg)`
    fn anotar_golpe_a_dron(&mut self, id: String, quien: &str, dano: f64) {
        let nuevo = (quien.to_string(), dano);
        match self.golpes_a_drones.get_mut(&id) {
            Some((antes, suma)) if antes == quien => *suma += dano,
            Some(de_otro) => {
                let (antes, suma) = std::mem::replace(de_otro, nuevo);
                self.danar_dron(&id, suma, Some(&antes));
            }
            None => {
                self.golpes_a_drones.insert(id, nuevo);
            }
        }
    }

    /// `applyBulletPlayerHit(target, e, now)`
    fn aplicar_golpe(&mut self, id: &str, g: Golpeado) {
        let Some(i) = self.jugadores.get_index_of(id) else {
            return;
        };
        let t = &mut self.jugadores[i];
        if t.es_bot && !son_aliados(t.ficha(), g.quien.ficha()) {
            t.alertado_por = Some(g.quien.id.clone());
            t.alertado_hasta = self.ahora + ALERTA_POR_GOLPE_MS;
        }
        let [x, y, z] = g.en;
        let de = self.como_esta(g.quien);
        let d = Dano {
            atacante: Some(de.clone()),
            causa: g.arma.id,
            a_la_cabeza: g.zona == Zona::Cabeza,
            punto: Some(Punto { x, y, z }),
            desde: None,
            zona: Some(g.zona),
        };
        // Remate cuerpo a cuerpo: si el golpe llegó (no entre rondas ni a un aliado), además lo empuja
        let remate = self.remate.clone();
        let remate = remate.filter(|(quien, _)| g.arma.id == "fists" && quien.el_mismo(&de));
        let antes = self.jugadores[i].golpes;
        self.danar(i, js::max(1.0, js::round(g.dano)), d);
        if let Some((quien, rapidez)) = remate {
            if self.jugadores[i].golpes != antes {
                self.empujar(i, &quien, rapidez);
            }
        }
    }

    /// `flushBulletHits(now)`
    pub(crate) fn aplicar_golpes(&mut self) {
        for (id, g) in std::mem::take(&mut self.golpes) {
            self.aplicar_golpe(&id, g);
        }
        for (id, golpe) in std::mem::take(&mut self.golpes_a_animales) {
            self.aplicar_golpe_a_animal(&id, golpe);
        }
        for (id, golpe) in std::mem::take(&mut self.golpes_a_vehiculos) {
            self.aplicar_golpe_a_vehiculo(&id, golpe);
        }
        for (id, (quien, dano)) in std::mem::take(&mut self.golpes_a_drones) {
            self.danar_dron(&id, dano, Some(&quien));
        }
    }

    /// `bulletHitsWorld(ref, col, door, …)`: rompe el vidrio, daña la puerta y, la M2, el muro de una casa.
    fn bala_en_el_mapa(&mut self, w: &Arma, fuerza: f64, col: usize, en: V3, d: V3) {
        let campo = self.campo.as_ref().expect("sin mapa");
        let colisiones = campo.mapa.colisionadores();
        if let Some(d) = puerta_de(colisiones, &self.plano.puertas, col) {
            let dano = js::max(8.0, js::round(w.damage * fuerza));
            self.danar_puerta(d, w.door_damage.unwrap_or(dano));
            return;
        }
        let caja = colisiones.colisionador(col);
        let meta = caja.meta;
        if caja.tag == "malecon_tree" {
            if let Some(m) = meta.map(|m| colisiones.meta(m).clone()) {
                self.bala_en_arbol(w, fuerza, &m, en, d);
            }
            return;
        }
        match meta.map(|m| colisiones.meta(m)) {
            Some(Meta::Ventana { window_id }) => {
                if let Some(v) = self.plano.vidrios.iter().position(|v| v.id == *window_id) {
                    self.estallar_vidrio(v);
                }
            }
            Some(&Meta::Casa { house, cell }) => {
                if let Some(dano) = w.house_chunk_damage.filter(|&d| d != 0.0) {
                    self.erosionar_fragmento(house as usize, cell as usize, dano, en);
                }
            }
            _ => {}
        }
    }
}
