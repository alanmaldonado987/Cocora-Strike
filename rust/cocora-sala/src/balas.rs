//! Las balas en la sala (`server/room/bullets.js`): el primer tick de cada una se resuelve al disparar, con el
//! rebobinado de latencia; las que siguen volando avanzan en cada tick, y si caen en otro sitio del calculado al salir
//! se avisa. Los daños se anotan y se aplican juntos: los perdigones de un tiro son un solo golpe.

use crate::combate::{Atacante, Dano};
use crate::jugador::Punto;
use crate::puertas::puerta_de;
use crate::rebobinado::MAX_REWIND_MS;
use crate::sala::Sala;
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

/// Lo de una bala que no son números de su vuelo (`pool.refs[i]`).
#[derive(Clone, Debug)]
pub struct Tiro {
    pub quien: Atacante,
    pub arma: &'static Arma,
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

/// Lo que tocó el último tramo probado.
#[derive(Clone, Debug)]
enum Toque {
    Nada,
    /// El colisionador, o `None` si es el terreno.
    Mapa(Option<usize>),
    Persona(String, Zona),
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
        let rayos = campo.mundo.con(&campo.mapa.colisiones);
        let mundo = raycast_voxels(&rayos, None, o, d, len);
        let mut mejor = if mundo.hit { mundo.dist } else { len };
        self.toque = if mundo.hit {
            Toque::Mapa(mundo.colisionador)
        } else {
            Toque::Nada
        };
        let tiro = &bala.dato;
        let de_mas = if tiro.arma.id == "fists" {
            MELEE_REACH_M
        } else {
            0.0
        };
        for p in self.sala.jugadores.values() {
            if p.id == tiro.quien.id || !p.en_juego() || p.cuerpo.state == player_state::PLANE {
                continue;
            }
            if let Some(g) = p.donde_le_da(o, d, mejor, self.hora, de_mas) {
                if g.dist < mejor {
                    mejor = g.dist;
                    self.toque = Toque::Persona(p.id.clone(), g.zona);
                }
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
            Toque::Persona(id, zona) => {
                if self.aplicar {
                    let v = &bala.vuelo;
                    let dano = tiro.arma.damage
                        * tiro.fuerza
                        * dano_por_distancia(tiro.arma, f64::from(v.travelled))
                        * f64::from(v.dmg_scale);
                    self.sala.anotar_golpe(id, tiro, zona, p, dano);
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
        let colisiones = &self.sala.campo.as_ref().expect("sin mapa").mapa.colisiones;
        let fuerza = tiro.fuerza;
        let caja = col.map(|c| colisiones.colisionador(c));
        // Ninguna puerta de los escenarios pequeños es contraventana (`shutter`)
        let regla = regla_material(caja.map(|c| c.tag), false);
        let forma = caja.map(|c| c.forma);
        if self.aplicar {
            if let Some(c) = col {
                self.sala.bala_en_el_mapa(tiro.arma, fuerza, c);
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
        vista: Option<f64>,
    ) -> Llegada {
        let tiro = Tiro {
            quien: quien.clone(),
            arma,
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
                let datos = json!({
                    "shooterId": quien.id,
                    "weapon": arma.id,
                    "origin": v3_json(desde),
                    "point": v3_json(fin.en),
                    "hitPlayer": fin.en_alguien,
                });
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
        let d = Dano {
            atacante: Some(self.como_esta(g.quien)),
            causa: g.arma.id,
            a_la_cabeza: g.zona == Zona::Cabeza,
            punto: Some(Punto { x, y, z }),
            desde: None,
            zona: Some(g.zona),
        };
        self.danar(i, js::max(1.0, js::round(g.dano)), d);
    }

    /// `flushBulletHits(now)`
    pub(crate) fn aplicar_golpes(&mut self) {
        for (id, g) in std::mem::take(&mut self.golpes) {
            self.aplicar_golpe(&id, g);
        }
    }

    /// `bulletHitsWorld(ref, col, door, …)`: rompe el vidrio y daña la puerta.
    fn bala_en_el_mapa(&mut self, w: &Arma, fuerza: f64, col: usize) {
        let mapa = &self.campo.as_ref().expect("sin mapa").mapa;
        if let Some(d) = puerta_de(mapa, col) {
            let dano = js::max(8.0, js::round(w.damage * fuerza));
            self.danar_puerta(d, w.door_damage.unwrap_or(dano));
            return;
        }
        let meta = mapa.colisiones.colisionador(col).meta;
        if let Some(Meta::Ventana { window_id }) = meta.map(|m| mapa.colisiones.meta(m)) {
            if let Some(v) = mapa.vidrios.iter().position(|v| v.id == *window_id) {
                self.estallar_vidrio(v);
            }
        }
    }
}
