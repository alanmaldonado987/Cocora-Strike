//! Lo que arrojan los jefes del Modo Zombie (`boss.throw*` de `shared/zombieMode.js`): cada rato, si su presa está ni
//! muy cerca ni muy lejos, el jefe se para, levanta una piedra, un terrón o un trozo de una casa caída y lo arroja en
//! arco hacia donde va a estar. Vuela con gravedad: hiere a quien toque y, al caer, a los que estén cerca.
//!
//! Avisos: `zombie_throw` al levantarlo (con dónde sale, su velocidad, la gravedad y cuándo lo suelta, para que el
//! cliente lo dibuje con la misma cuenta) y `zombie_throw_hit` al caer o si el jefe muere antes de soltarlo.

use crate::combate::{Atacante, Dano};
use crate::resurgimiento::cuantizar;
use crate::sala::{Sala, TICK_DT};
use cocora_math::js;
use cocora_rules::rayos::V3;
use cocora_rules::zombis_datos as cfg;
use cocora_sim::mapa::MapaFisico;
use serde_json::json;

/// Lo arrojado: en la mano del jefe hasta `sale_en`, y después en el aire.
#[derive(Clone, Debug)]
pub struct Lanzado {
    id: u32,
    /// `"rock"`, `"dirt"` o `"debris"` (un trozo de casa caída).
    que: &'static str,
    /// El jefe que lo arrojó y cómo estaba al levantarlo (si muere, lo arrojado sigue hiriendo en su nombre).
    jefe: String,
    atacante: Atacante,
    pos: V3,
    vel: V3,
    sale_en: f64,
    vence_en: f64,
}

/// A qué altura sobre sus pies lo suelta el jefe, por cada vez que es más grande que una persona (m): por encima de la
/// cabeza, con los brazos arriba.
const ALTO_DE_LA_MANO: f64 = 1.95;
/// Lo corre hacia delante, también por su talla (m).
const DELANTE_DE_LA_MANO: f64 = 0.35;
/// Altura del pecho de una persona sobre sus pies (m): ahí apunta y ahí se mide si la toca.
const PECHO: f64 = 1.1;
/// Cuánto adelanta la puntería con la velocidad de su presa (1: donde estaría si sigue igual todo el vuelo).
const ADELANTO: f64 = 0.6;
/// Lo que vive en el aire como mucho (ms): si no cayó (se fue del mapa), se quita.
const VIDA_MS: f64 = 5000.0;
/// Pasos por tick al moverlo: a 25 m/s avanza 1,25 m por tick, más que el radio con que toca.
const PASOS: usize = 3;

impl Sala {
    /// El jefe `i` levanta algo para arrojárselo a su presa `presa`, a `d` m. `false` si no le toca todavía o la presa
    /// está demasiado cerca o lejos.
    pub(crate) fn lanzar_del_jefe(&mut self, i: usize, presa: usize, d: f64) -> bool {
        let ahora = self.ahora;
        let p = &self.jugadores[i];
        let Some(z) = p.zombi.as_deref() else {
            return false;
        };
        if !z.es_jefe()
            || ahora < z.lanza_en
            || !(cfg::BOSS_THROW_MIN..=cfg::BOSS_THROW_MAX).contains(&d)
        {
            return false;
        }
        let talla = z.talla();
        let (pies, atacante, jefe) = (p.pies(), Atacante::es(p), p.id.clone());
        let q = &self.jugadores[presa];
        let (destino, q_vx, q_vz) = (q.pies(), q.cuerpo.vx, q.cuerpo.vz);

        // Sale de encima de su cabeza, un poco hacia su presa
        let hacia = js::atan2(destino[0] - pies[0], destino[2] - pies[2]);
        let delante = DELANTE_DE_LA_MANO * talla;
        let sale = [
            pies[0] + js::sin(hacia) * delante,
            pies[1] + ALTO_DE_LA_MANO * talla,
            pies[2] + js::cos(hacia) * delante,
        ];
        // Vuela más cuanto más lejos, y apunta a donde estará su presa al llegar
        let vuelo = js::min(
            cfg::BOSS_THROW_FLIGHT_MAX_S,
            cfg::BOSS_THROW_FLIGHT_BASE_S + cfg::BOSS_THROW_FLIGHT_PER_M * d,
        );
        let adelanto = (cfg::BOSS_THROW_WINDUP_MS / 1000.0 + vuelo) * ADELANTO;
        let llega = [
            destino[0] + q_vx * adelanto,
            destino[1] + PECHO,
            destino[2] + q_vz * adelanto,
        ];
        let g = cfg::BOSS_THROW_GRAVITY;
        let vel = [
            (llega[0] - sale[0]) / vuelo,
            (llega[1] - sale[1] + 0.5 * g * vuelo * vuelo) / vuelo,
            (llega[2] - sale[2]) / vuelo,
        ];

        // Un trozo de casa si tumbó una cerca; si no, piedra o terrón
        let cerca = |c: &[f64; 4]| {
            let (cx, cz) = ((c[0] + c[1]) / 2.0, (c[2] + c[3]) / 2.0);
            js::hypot(&[cx - pies[0], cz - pies[2]]) < cfg::BOSS_THROW_DEBRIS_NEAR
        };
        let Some(zm) = self.zm() else {
            return false;
        };
        let que = if zm.casas_caidas.iter().any(cerca) {
            "debris"
        } else if zm.pedir() < 0.5 {
            "rock"
        } else {
            "dirt"
        };
        zm.serie_lanzados += 1;
        let id = zm.serie_lanzados;
        let sale_en = ahora + cfg::BOSS_THROW_WINDUP_MS;
        zm.lanzados.push(Lanzado {
            id,
            que,
            jefe: jefe.clone(),
            atacante,
            pos: sale,
            vel,
            sale_en,
            vence_en: sale_en + VIDA_MS,
        });
        let z = { self.jugadores[i].zombi.as_deref_mut() }.expect("es un zombi");
        z.lanza_en = ahora + cfg::BOSS_THROW_EVERY_MS;
        // Quieto mientras lo levanta y un instante después de soltarlo
        z.lanza_hasta = sale_en + 250.0;
        let datos = json!({
            "id": id,
            "bossId": jefe,
            "kind": que,
            "x": sale[0],
            "y": sale[1],
            "z": sale[2],
            "vx": vel[0],
            "vy": vel[1],
            "vz": vel[2],
            "g": g,
            "releaseInMs": cfg::BOSS_THROW_WINDUP_MS,
        });
        self.emitir("zombie_throw", datos);
        true
    }

    /// Mueve lo arrojado: lo que toca a una persona o llega al suelo cae ahí.
    pub(crate) fn avanzar_lanzados(&mut self) {
        let ahora = self.ahora;
        let Some(zm) = self.zm() else {
            return;
        };
        if zm.lanzados.is_empty() {
            return;
        }
        let lanzados = std::mem::take(&mut zm.lanzados);
        let mut siguen = Vec::with_capacity(lanzados.len());
        for mut l in lanzados {
            if ahora < l.sale_en {
                // Todavía en la mano: si el jefe cayó, se le cae con él
                let vivo = self.jugadores.get(&l.jefe).is_some_and(|p| p.vivo);
                if vivo {
                    siguen.push(l);
                } else {
                    self.emitir("zombie_throw_hit", json!({ "id": l.id, "dropped": true }));
                }
                continue;
            }
            if ahora >= l.vence_en {
                self.emitir("zombie_throw_hit", json!({ "id": l.id, "dropped": true }));
                continue;
            }
            match self.volar_lanzado(&mut l) {
                Some(tocada) => self.caer_lanzado(&l, tocada),
                None => siguen.push(l),
            }
        }
        if let Some(zm) = self.zm() {
            // Lo que se levantó en este tick va después de lo que ya volaba
            let nuevos = std::mem::replace(&mut zm.lanzados, siguen);
            zm.lanzados.extend(nuevos);
        }
    }

    /// Un tick de vuelo. `Some(persona tocada, si la hay)` si cayó.
    fn volar_lanzado(&mut self, l: &mut Lanzado) -> Option<Option<usize>> {
        let dt = TICK_DT / PASOS as f64;
        let g = cfg::BOSS_THROW_GRAVITY;
        for _ in 0..PASOS {
            let antes = l.pos;
            l.vel[1] -= g * dt;
            l.pos = [
                l.pos[0] + l.vel[0] * dt,
                l.pos[1] + l.vel[1] * dt,
                l.pos[2] + l.vel[2] * dt,
            ];
            if let Some(k) = self.tocada_por_lanzado(antes, l.pos) {
                return Some(Some(k));
            }
            let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
            let piso = mapa.piso_bajo(l.pos[0], antes[1], l.pos[2]);
            if l.pos[1] <= piso {
                l.pos[1] = piso;
                return Some(None);
            }
        }
        None
    }

    /// La persona en pie más cercana al tramo `a`–`b` a menos de `throwHitRadius` de su pecho.
    fn tocada_por_lanzado(&self, a: V3, b: V3) -> Option<usize> {
        let mut mejor: Option<(usize, f64)> = None;
        for (k, q) in self.jugadores.values().enumerate() {
            if q.zombi.is_some() || !q.vivo || !q.en_tierra() || q.mirando {
                continue;
            }
            let pies = q.pies();
            let d = distancia_al_tramo([pies[0], pies[1] + PECHO, pies[2]], a, b);
            if d < cfg::BOSS_THROW_HIT_RADIUS && mejor.is_none_or(|(_, m)| d < m) {
                mejor = Some((k, d));
            }
        }
        mejor.map(|(k, _)| k)
    }

    /// Cae: el golpe a quien tocó y la onda a los que estén cerca (menos cuanto más lejos).
    fn caer_lanzado(&mut self, l: &Lanzado, tocada: Option<usize>) {
        let golpe = |s: &Sala| Dano {
            atacante: Some(s.quien_lanzo(l)),
            ..Dano::de("zombie")
        };
        if let Some(k) = tocada {
            let d = golpe(self);
            self.danar(k, cfg::BOSS_THROW_DAMAGE, d);
        }
        let cerca: Vec<(usize, f64)> = { self.jugadores.values().enumerate() }
            .filter(|&(k, q)| {
                Some(k) != tocada && q.zombi.is_none() && q.vivo && q.en_tierra() && !q.mirando
            })
            .filter_map(|(k, q)| {
                let p = q.pies();
                let lejos = js::hypot(&[p[0] - l.pos[0], p[2] - l.pos[2]]);
                let alto = js::abs(p[1] + PECHO * 0.5 - l.pos[1]);
                (lejos < cfg::BOSS_THROW_SPLASH_RADIUS && alto < 2.5).then_some((k, lejos))
            })
            .collect();
        for (k, lejos) in cerca {
            let cae = 1.0 - 0.6 * (lejos / cfg::BOSS_THROW_SPLASH_RADIUS);
            let d = golpe(self);
            self.danar(k, cfg::BOSS_THROW_SPLASH_DAMAGE * cae, d);
        }
        let quien = tocada.map(|k| self.jugadores[k].id.clone());
        let datos = json!({
            "id": l.id,
            "kind": l.que,
            "x": cuantizar(l.pos[0], 2),
            "y": cuantizar(l.pos[1], 2),
            "z": cuantizar(l.pos[2], 2),
            "targetId": quien,
        });
        self.emitir("zombie_throw_hit", datos);
    }

    /// El jefe como atacante: como está ahora si sigue en la sala, o como estaba al levantarlo.
    fn quien_lanzo(&self, l: &Lanzado) -> Atacante {
        self.jugadores
            .get(&l.jefe)
            .map_or_else(|| l.atacante.clone(), Atacante::es)
    }
}

/// Distancia del punto `p` al tramo `a`–`b`.
fn distancia_al_tramo(p: V3, a: V3, b: V3) -> f64 {
    let ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    let largo = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
    let t = if largo > 0.0 {
        js::max(
            0.0,
            js::min(1.0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / largo),
        )
    } else {
        0.0
    };
    let c = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
    js::hypot(&[p[0] - c[0], p[1] - c[1], p[2] - c[2]])
}
