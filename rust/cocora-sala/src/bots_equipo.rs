//! Los bots con su bando (`server/room/teams.js`: `botTeamGoal`, `reviveSpotFor`, `reviveStepSwims`; `updateDownedBot` de
//! `server/room/bots.js`): a qué compañero levantan y desde dónde, cuándo lo dejan, a quién buscan y cómo se arrastran.

use crate::abatidos::REVIVE_RANGE;
use crate::bots::largo_o_uno;
use crate::equipos::Tipo;
use crate::jugador::Punto;
use crate::sala::{Sala, TICK_DT};
use cocora_math::js;
use cocora_rules::equipos::son_aliados;
use cocora_sim::colision::{nadando_en, paso_fisico_personaje};
use cocora_sim::config_datos::{move_mode, DOWNED_CRAWL_SPEED, PLAYER_RADIUS};
use cocora_sim::mapa::MapaFisico;
use std::f64::consts::PI;

/// Hasta dónde (m) busca a un compañero caído.
const BUSCA_CAIDO_M: f64 = 70.0;
/// A cuánto (m) del cuerpo ya está cerca: con holgura dentro de lo que se alcanza a reanimar.
const CERCA_M: f64 = REVIVE_RANGE * 0.75;
/// `BOT_REVIVE_START_M` y `BOT_REVIVE_SPOT_M`: a cuánto del cuerpo, o de su punto de la orilla, empieza.
const BOT_REVIVE_START_M: f64 = 0.9;
const BOT_REVIVE_SPOT_M: f64 = 0.4;
/// `BOT_REVIVE_RUN_SPEED`, y a menos de `BOT_REVIVE_SLOW_M`, `BOT_REVIVE_ARRIVE_SPEED`.
const BOT_REVIVE_RUN_SPEED: f64 = 7.2;
const BOT_REVIVE_SLOW_M: f64 = 2.5;
const BOT_REVIVE_ARRIVE_SPEED: f64 = 2.4;
/// `BOT_REVIVE_STUCK_MS`: cerca y sin acercarse más, empieza igual.
const BOT_REVIVE_STUCK_MS: f64 = 1500.0;
/// `BOT_REVIVE_GIVE_UP_MS` y `BOT_REVIVE_SKIP_MS`: quieto sin poder levantarlo, cuándo lo deja y por cuánto.
const BOT_REVIVE_GIVE_UP_MS: f64 = 1000.0;
const BOT_REVIVE_SKIP_MS: f64 = 8000.0;
/// A qué velocidad busca al otro bando.
const BUSCA_RIVAL: f64 = 6.6;
/// Un abatido no se le acerca más a quien puede levantarlo.
const JUNTO_AL_COMPANERO_M: f64 = 1.4;

/// Lo que recuerda de los caídos de su bando (`ai.revive*`).
#[derive(Clone, Debug, Default)]
pub struct Rescate {
    /// `reviveNearId`, `reviveNearSince` y `reviveNearBest`: a cuál tiene cerca y desde cuándo no se le acerca más.
    pub cerca: Option<String>,
    pub cerca_desde: f64,
    pub mejor: f64,
    /// `reviveHoldId` y `reviveHoldSince` (0: no espera)
    pub espera: Option<String>,
    pub espera_desde: f64,
    /// `reviveSkipId` y `reviveSkipUntil`
    pub deja: Option<String>,
    pub deja_hasta: f64,
}

impl Rescate {
    /// Lo que `resetForTeamRound` borra. A quién dejó sigue contando en la ronda que empieza, como en Node.
    pub fn empezar_ronda(&mut self) {
        self.cerca = None;
        self.cerca_desde = 0.0;
        self.espera = None;
        self.espera_desde = 0.0;
    }
}

/// Desde dónde se levanta a un caído sin nadar.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Puesto {
    pub en: [f64; 2],
    /// `wet`: el cuerpo está en agua de nadar, y este es el punto seco más cercano.
    pub orilla: bool,
}

/// `botTeamGoal(bot)`
#[derive(Clone, Copy, Debug)]
pub(crate) enum MetaDeEquipo {
    /// `kind: 'revive'`. `frena`: al llegar, a esa velocidad. `quieto`: ya lo levanta, o espera.
    Levantar {
        meta: [f64; 2],
        rapidez: f64,
        llega: Option<Llegada>,
    },
    /// `kind: 'hunt'`
    Buscar { meta: [f64; 2], rapidez: f64 },
}

/// `arrive`: va hacia un cuerpo.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Llegada {
    dist: f64,
}

impl Llegada {
    /// En el último tramo y ya casi encima, despacio: no se pasa del cuerpo en un tick.
    pub fn frenar(self, rapidez: f64) -> f64 {
        if self.dist <= BOT_REVIVE_SLOW_M {
            js::min(rapidez, BOT_REVIVE_ARRIVE_SPEED)
        } else {
            rapidez
        }
    }
}

/// La búsqueda de `reviveSpotFor`: junto al cuerpo o, si está en agua de nadar, el punto seco más cercano a él.
pub fn puesto_para_levantar(mapa: &mut dyn MapaFisico, en: Punto) -> Option<Puesto> {
    if !nadando_en(mapa, en.x, en.y, en.z) {
        return Some(Puesto {
            en: [en.x, en.z],
            orilla: false,
        });
    }
    let mut r = 0.5;
    while r <= CERCA_M + 1e-6 {
        for k in 0..24 {
            let a = (f64::from(k) / 24.0) * PI * 2.0;
            let (x, z) = (en.x + js::sin(a) * r, en.z + js::cos(a) * r);
            let y = mapa.piso_bajo(x, en.y + 2.5, z);
            if y.is_finite() && js::abs(y - en.y) <= 2.5 && !nadando_en(mapa, x, y, z) {
                return Some(Puesto {
                    en: [x, z],
                    orilla: true,
                });
            }
        }
        r += 0.25;
    }
    None
}

/// `reviveStepSwims(bot, to, speed)`: ¿el próximo paso hacia allá es en agua de nadar?
pub fn nadaria_al_acercarse(
    mapa: &mut dyn MapaFisico,
    [x, y, z]: [f64; 3],
    a: [f64; 2],
    rapidez: f64,
) -> bool {
    let (dx, dz) = (a[0] - x, a[1] - z);
    let d = largo_o_uno(js::hypot(&[dx, dz]));
    let paso = js::min(d, rapidez * TICK_DT);
    let (nx, nz) = (x + (dx / d) * paso, z + (dz / d) * paso);
    let piso = mapa.piso_bajo(nx, y, nz);
    nadando_en(mapa, nx, piso, nz)
}

impl Sala {
    /// `botTeamGoal(bot)`: sin enemigos a la vista, levantar a un compañero caído o ir por el rival vivo más cercano.
    pub(crate) fn meta_de_equipo(&mut self, i: usize) -> Option<MetaDeEquipo> {
        let partida = self.partida.as_ref().filter(|p| p.peleando())?;
        if partida.config.revive {
            if self.jugadores[i].reviviendo.is_some() {
                return Some(self.quieto(i));
            }
            if let Some(caido) = self.caido_mas_cerca(i) {
                if let Some(meta) = self.ir_a_levantar(i, caido) {
                    return Some(meta);
                }
            }
        }
        // En Captura la bandera, primero la bandera
        let meta = match self.meta_de_bandera(i) {
            Some(meta) => meta,
            None => self.buscar_al_otro_bando(i)?,
        };
        Some(MetaDeEquipo::Buscar {
            meta: self.por_el_rio(i, meta),
            rapidez: BUSCA_RIVAL,
        })
    }

    fn quieto(&self, i: usize) -> MetaDeEquipo {
        let c = &self.jugadores[i].cuerpo;
        MetaDeEquipo::Levantar {
            meta: [c.x, c.z],
            rapidez: 0.0,
            llega: None,
        }
    }

    /// El compañero caído más cercano al que nadie levanta ya y al que se llega sin nadar.
    fn caido_mas_cerca(&mut self, i: usize) -> Option<(usize, Puesto, f64)> {
        let ahora = self.ahora;
        let c = &self.jugadores[i].cuerpo;
        let (x, z) = (c.x, c.z);
        let mut mejor = None;
        let mut dist = BUSCA_CAIDO_M;
        for k in 0..self.jugadores.len() {
            let (bot, p) = (&self.jugadores[i], &self.jugadores[k]);
            let Some(tendido) = p.abatido.as_ref().filter(|_| p.vivo && !p.se_fue) else {
                continue;
            };
            let r = &bot.ia().rescate;
            let lo_deja = r.deja.as_ref() == Some(&p.id) && ahora < r.deja_hasta;
            if !son_aliados(bot.ficha(), p.ficha()) || lo_deja || self.lo_reaniman(&p.id) {
                continue;
            }
            let d = js::hypot(&[tendido.en.x - x, tendido.en.z - z]);
            if d >= dist {
                continue;
            }
            if let Some(puesto) = self.puesto_del_caido(k) {
                dist = d;
                mejor = Some((k, puesto, d));
            }
        }
        mejor
    }

    /// `reviveSpotFor(body)`: se busca una vez por sitio.
    fn puesto_del_caido(&mut self, k: usize) -> Option<Puesto> {
        let p = &mut self.jugadores[k];
        let en = p.abatido.as_ref().expect("está tendido").en;
        if let Some((donde, puesto)) = p.puesto_visto {
            if donde == [en.x, en.z] {
                return puesto;
            }
        }
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let puesto = puesto_para_levantar(mapa, en);
        p.puesto_visto = Some(([en.x, en.z], puesto));
        puesto
    }

    /// Se acerca al cuerpo, empieza a levantarlo o espera. `None`: lo deja por un rato.
    fn ir_a_levantar(
        &mut self,
        i: usize,
        (k, puesto, dist): (usize, Puesto, f64),
    ) -> Option<MetaDeEquipo> {
        let ahora = self.ahora;
        let caido = self.jugadores[k].id.clone();
        let pies = self.jugadores[i].pies();
        let cerca = dist <= CERCA_M;
        let r = &mut self.jugadores[i].ia_mut().rescate;
        if !cerca || r.cerca.as_ref() != Some(&caido) {
            r.cerca = cerca.then(|| caido.clone());
            r.cerca_desde = ahora;
            r.mejor = dist;
        } else if dist < r.mejor - 0.05 {
            r.mejor = dist;
            r.cerca_desde = ahora;
        }
        let atascado = cerca && ahora - r.cerca_desde >= BOT_REVIVE_STUCK_MS;
        let al_puesto = js::hypot(&[puesto.en[0] - pies[0], puesto.en[1] - pies[2]]);
        let llego = if puesto.orilla {
            al_puesto <= BOT_REVIVE_SPOT_M
        } else {
            dist <= BOT_REVIVE_START_M
        };
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        // Cerca, y con el cuerpo o el próximo paso en agua de nadar: desde donde está
        let agua = cerca
            && !llego
            && (puesto.orilla
                || nadaria_al_acercarse(mapa, pies, puesto.en, BOT_REVIVE_ARRIVE_SPEED));
        if (llego || atascado || agua) && self.empezar_a_reanimar(i, k) {
            let r = &mut self.jugadores[i].ia_mut().rescate;
            r.cerca = None;
            r.espera_desde = 0.0;
            return Some(self.quieto(i));
        }
        let r = &mut self.jugadores[i].ia_mut().rescate;
        if !agua && !llego {
            r.espera_desde = 0.0;
            return Some(MetaDeEquipo::Levantar {
                meta: self.por_el_rio(i, puesto.en),
                rapidez: BOT_REVIVE_RUN_SPEED,
                llega: Some(Llegada {
                    dist: if puesto.orilla { al_puesto } else { dist },
                }),
            });
        }
        // La espera es por cuerpo: la de otro no cuenta
        if r.espera.as_ref() != Some(&caido) {
            r.espera = Some(caido.clone());
            r.espera_desde = 0.0;
        }
        if r.espera_desde == 0.0 {
            r.espera_desde = ahora;
        }
        if ahora - r.espera_desde < BOT_REVIVE_GIVE_UP_MS {
            return Some(self.quieto(i));
        }
        r.deja = Some(caido);
        r.deja_hasta = ahora + BOT_REVIVE_SKIP_MS;
        r.espera_desde = 0.0;
        r.cerca = None;
        None
    }

    /// Hacia el rival vivo más cercano, abriéndose un poco a un lado: no avanzan en fila india.
    fn buscar_al_otro_bando(&mut self, i: usize) -> Option<[f64; 2]> {
        let p = &self.jugadores[i];
        let (x, z) = (p.cuerpo.x, p.cuerpo.z);
        let mut cerca: Option<(f64, f64, f64)> = None;
        // En la Carrera de armas nadie tiene bando: son rivales todos
        let partida = self.partida.as_ref();
        let sin_bandos = partida.is_some_and(|p| matches!(p.tipo, Tipo::Carrera(_)));
        for o in self.jugadores.values() {
            let rival = if sin_bandos {
                o.id != p.id
            } else {
                o.bando.is_some() && o.bando != p.bando
            };
            if !o.en_juego() || !rival {
                continue;
            }
            let d = js::hypot(&[o.cuerpo.x - x, o.cuerpo.z - z]);
            if d < cerca.map_or(f64::INFINITY, |c| c.2) {
                cerca = Some((o.cuerpo.x, o.cuerpo.z, d));
            }
        }
        let (ex, ez, dist) = cerca?;
        let ia = self.jugadores[i].ia_mut();
        let flanco = match ia.flanco {
            Some(f) => f,
            None => *ia.flanco.insert((self.azar.pedir() - 0.5) * 18.0),
        };
        let (dx, dz) = (ex - x, ez - z);
        let len = largo_o_uno(js::hypot(&[dx, dz]));
        let k = js::min(1.0, dist / 40.0);
        Some([ex + (-dz / len) * flanco * k, ez + (dx / len) * flanco * k])
    }

    /// Un enemigo a la vista interrumpe el rescate: al volver, la espera empieza de cero.
    pub(crate) fn dejar_el_rescate(&mut self, i: usize) {
        self.dejar_de_reanimar(i);
        let r = &mut self.jugadores[i].ia_mut().rescate;
        if r.cerca.take().is_some() {
            r.cerca_desde = 0.0;
        }
    }

    /// `updateDownedBot(bot, dt, allParticipants)`: se arrastra hacia el compañero en pie más cercano.
    pub(crate) fn arrastrar_bot(&mut self, i: usize) {
        let bot = &self.jugadores[i];
        let (x, z) = (bot.cuerpo.x, bot.cuerpo.z);
        let mut cerca: Option<([f64; 2], f64)> = None;
        for (k, p) in self.jugadores.values().enumerate() {
            if k == i || !p.en_pie() || !son_aliados(bot.ficha(), p.ficha()) {
                continue;
            }
            let d = js::hypot(&[p.cuerpo.x - x, p.cuerpo.z - z]);
            if d < cerca.map_or(f64::INFINITY, |c| c.1) {
                cerca = Some(([p.cuerpo.x, p.cuerpo.z], d));
            }
        }
        let hacia = cerca.filter(|&(_, d)| d > JUNTO_AL_COMPANERO_M);
        let hacia = hacia.filter(|_| !self.lo_reaniman(&bot.id));
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let p = &mut self.jugadores[i];
        let alto = p.alto();
        let c = &mut p.cuerpo;
        let rapidez = match hacia {
            Some(([ax, az], _)) => {
                c.yaw = js::atan2(ax - x, az - z);
                DOWNED_CRAWL_SPEED
            }
            None => 0.0,
        };
        paso_fisico_personaje(
            mapa,
            c,
            js::sin(c.yaw) * rapidez,
            js::cos(c.yaw) * rapidez,
            TICK_DT,
            22.0,
            PLAYER_RADIUS,
            alto,
        );
        c.is_swimming = nadando_en(mapa, c.x, c.y, c.z);
        p.apunta = false;
        let camino = js::hypot(&[c.x - x, c.z - z]) > 0.005;
        if camino {
            p.andar += TICK_DT * 6.0;
        }
        p.cuerpo.move_mode = if camino {
            move_mode::PRONE_CRAWL
        } else {
            move_mode::PRONE_IDLE
        };
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use cocora_sim::mapa::MapaJugable;

    fn numero(bits: &str) -> f64 {
        f64::from_bits(u64::from_str_radix(bits, 16).expect("los bits de un número"))
    }

    /// En las partidas grabadas nadie cae donde un bot tendría que nadar: los vectores que dio Node.
    const VECTORES: &str = include_str!("../tests/data/orillas.txt");

    /// Cada línea de los vectores de un mapa, con la que da hoy.
    fn lineas(id: &str) -> Vec<(&'static str, String)> {
        let mut mapa = MapaJugable::generar(id, 7.0).expect("un mapa que se arma");
        let del_mapa = { VECTORES.lines() }.filter(|l| l.split(' ').next() == Some(id));
        del_mapa
            .map(|linea| {
                let partes: Vec<&str> = linea.split(' ').collect();
                let n: Vec<f64> = partes[1..7].iter().map(|b| numero(b)).collect();
                let en = Punto {
                    x: n[0],
                    y: n[1],
                    z: n[2],
                };
                let bot = [n[3], n[4], n[5]];
                let puesto = match puesto_para_levantar(&mut mapa, en) {
                    None => "no".to_string(),
                    Some(p) if !p.orilla => "seco".to_string(),
                    Some(p) => {
                        let [x, z] = p.en.map(f64::to_bits);
                        format!("orilla {x:016x} {z:016x}")
                    }
                };
                let nada =
                    nadaria_al_acercarse(&mut mapa, bot, [en.x, en.z], BOT_REVIVE_ARRIVE_SPEED);
                let da = format!("{} {puesto} {}", partes[..7].join(" "), u8::from(nada));
                (linea, da)
            })
            .collect()
    }

    #[test]
    fn junto_al_agua_como_en_node() {
        // En el Malecón, los muros no dejan orilla al alcance de quien flota
        for (id, cuantas) in [("cocora", 200), ("malecon_rio", 59)] {
            let lineas = lineas(id);
            assert_eq!(lineas.len(), cuantas, "{id}");
            for (linea, da) in lineas {
                assert_eq!(da, linea);
            }
        }
    }

    /// Si un mapa o la regla cambian a propósito: `cargo test --release -p cocora-sala rehacer -- --ignored`.
    #[test]
    #[ignore = "reescribe los vectores"]
    fn rehacer_las_orillas() {
        let nuevas = ["cocora", "malecon_rio"].map(|id| {
            lineas(id)
                .into_iter()
                .map(|(_, da)| da + "\n")
                .collect::<String>()
        });
        std::fs::write("tests/data/orillas.txt", nuevas.concat()).unwrap();
    }
}
