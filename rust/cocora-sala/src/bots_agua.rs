//! Los bots y el agua del Gran Malecón (`server/room/bots.js` y `riverLedgeExit` de `shared/map/maleconRiverWall.js`): el
//! río y los caños ahogan, así que no se tiran salvo persiguiendo a quien nada. Un destino en el agua se corre a tierra
//! firme y, si caen, nadan a la orilla que se pueda trepar.

use crate::sala::Sala;
use cocora_map::espacial::{Forma, Meta};
use cocora_map::huella::Valor;
use cocora_map::malecon::muro::RIVER_WALL_LEDGE;
use cocora_map::malecon::unido::mapa::MapaUnido;
use cocora_math::js;
use cocora_sim::colision::{
    cabe_capsula, deslizar, nadando_en, paso_fisico_personaje, profundidad_agua,
};
use cocora_sim::config_datos::{swim_config, PLAYER_HEIGHT, PLAYER_RADIUS};
use cocora_sim::estado::EstadoJugador;
use std::collections::HashSet;
use std::f64::consts::{FRAC_1_SQRT_2, PI};

/// `SWIM_CLIMB_MAX`, `SWIM_CLIMB_REACH` y `SWIM_CLIMB_OVER_MAX`: hasta dónde trepa quien sale nadando, y la baranda más
/// alta que pasa.
const SWIM_CLIMB_MAX: f64 = 2.4;
const SWIM_CLIMB_REACH: [f64; 4] = [0.8, 1.3, 1.9, 2.5];
const SWIM_CLIMB_OVER_MAX: f64 = 1.35;
const DRY_GOAL_CACHE_MS: f64 = 1500.0;
const WATER_EXIT_MAX_R: u32 = 40;
const WATER_EXIT_CACHE_MS: f64 = 700.0;
const RING_DIRS: u32 = 16;
/// `BRIDGE_RIM_REACH` y `BRIDGE_RIM_WATER_M`: del borde de un puente al tablero, y hasta dónde se busca el agua.
const BRIDGE_RIM_REACH: [f64; 4] = [1.6, 2.0, 2.4, 2.8];
const BRIDGE_RIM_WATER_M: f64 = 1.2;
/// `CHASE_SWIMMER_MIN_HP`: con menos vida no se mete al agua por nadie.
const CHASE_SWIMMER_MIN_HP: f64 = 60.0;
/// `ENCLOSED_*`: la búsqueda que dice si un sitio está encerrado.
const ENCLOSED_REACH_M: f64 = 30.0;
const ENCLOSED_SPEED: f64 = 6.0;
const ENCLOSED_CELL_M: f64 = 1.2;
const ENCLOSED_STEP_TICKS: u32 = 5;
const ENCLOSED_DIRS: u32 = 8;
const ENCLOSED_MAX_CELLS: usize = 150;

/// `ai.dryGoal`: el destino que caía en el agua (`fromX`, `fromZ`), a dónde se corrió (`pt`) y hasta cuándo vale.
#[derive(Clone, Copy, Debug)]
pub struct MetaSeca {
    pub de: [f64; 2],
    pub a: [f64; 2],
    pub hasta: f64,
}

/// `(dsin(a), dcos(a))` del rumbo `k` de `n`.
fn rumbo(k: u32, n: u32) -> (f64, f64) {
    let a = (f64::from(k) / f64::from(n)) * PI * 2.0;
    (js::sin(a), js::cos(a))
}

/// `isWetSpot(map, x, z)`: agua donde se nada, sin tablero ni otra cosa pisable encima.
pub(crate) fn mojado(m: &mut MapaUnido, x: f64, z: f64) -> bool {
    profundidad_agua(m, x, z) > swim_config::SWIM_DEPTH
        && m.cima_solida(x, z) <= m.nivel_agua() + 0.3
}

/// `nearestDrySpot(map, x, z, fromX, fromZ)`: el punto seco más cercano o, si no hay, el primero camino a `desde`.
fn sitio_seco(m: &mut MapaUnido, [x, z]: [f64; 2], desde: [f64; 2]) -> Option<[f64; 2]> {
    for r in (4..=60).step_by(4).map(f64::from) {
        for k in 0..RING_DIRS {
            let (s, c) = rumbo(k, RING_DIRS);
            let p = [x + s * r, z + c * r];
            if !mojado(m, p[0], p[1]) {
                return Some(p);
            }
        }
    }
    let (dx, dz) = (desde[0] - x, desde[1] - z);
    let largo = js::hypot(&[dx, dz]);
    let mut d = 3.0;
    while d < largo {
        let p = [x + (dx / largo) * d, z + (dz / largo) * d];
        if !mojado(m, p[0], p[1]) {
            return Some(p);
        }
        d += 3.0;
    }
    None
}

/// `climbObstacleTop(map, x0, z0, x1, z1, minY, maxY)`: lo más alto de lo sólido que hay que pasar trepando entre los dos
/// puntos (`-Infinity`: nada).
fn tope_del_estorbo(
    m: &mut MapaUnido,
    [x0, z0]: [f64; 2],
    [x1, z1]: [f64; 2],
    min_y: f64,
    max_y: f64,
) -> f64 {
    let largo = js::hypot(&[x1 - x0, z1 - z0]);
    let n = js::max(2.0, js::ceil(largo / 0.2));
    let radio = largo / 2.0 + PLAYER_RADIUS + 0.5;
    let idx = m.colisiones_mut();
    let cerca = idx.cerca((x0 + x1) / 2.0, (z0 + z1) / 2.0, radio, radio);
    let r = PLAYER_RADIUS * 0.6;
    let mut tope = f64::NEG_INFINITY;
    for i in 1..=n as u32 {
        let px = x0 + ((x1 - x0) * f64::from(i)) / n;
        let pz = z0 + ((z1 - z0) * f64::from(i)) / n;
        for &id in &cerca {
            let c = idx.colisionador(id);
            if !c.enabled || c.walkable_top || c.max_y() <= min_y || c.min_y() >= max_y {
                continue;
            }
            let toca = match c.forma {
                Forma::Cilindro { x, z, r: rc, .. } => js::hypot(&[px - x, pz - z]) <= rc + r,
                Forma::Caja {
                    min_x,
                    max_x,
                    min_z,
                    max_z,
                    ..
                } => px >= min_x - r && px <= max_x + r && pz >= min_z - r && pz <= max_z + r,
            };
            if toca && c.max_y() > tope {
                tope = c.max_y();
            }
        }
    }
    tope
}

/// `findSwimClimbOut(map, x, z, yaw)`: a dónde llega quien nada hacia `yaw` si ahí puede salir trepando.
fn salida_trepando(m: &mut MapaUnido, [x, z]: [f64; 2], yaw: f64) -> Option<[f64; 3]> {
    let agua = m.nivel_agua();
    let (dx, dz) = (js::sin(yaw), js::cos(yaw));
    SWIM_CLIMB_REACH.into_iter().find_map(|alcance| {
        let (ax, az) = (x + dx * alcance, z + dz * alcance);
        let y = m.suelo(ax, az, Some(agua + SWIM_CLIMB_MAX + 0.2));
        let sube = y - agua;
        let sirve = (0.25..=SWIM_CLIMB_MAX).contains(&sube)
            && !nadando_en(m, ax, y, az)
            && cabe_capsula(m, ax, y, az, PLAYER_RADIUS, PLAYER_HEIGHT)
            && tope_del_estorbo(m, [x, z], [ax, az], agua, y + 2.2) - y <= SWIM_CLIMB_OVER_MAX;
        sirve.then_some([ax, y, az])
    })
}

/// `findWaterExit(map, x, z)`: el punto seco y trepable más cercano.
fn orilla(m: &mut MapaUnido, [x, z]: [f64; 2]) -> Option<[f64; 2]> {
    let agua = m.nivel_agua();
    for r in (2..=WATER_EXIT_MAX_R).step_by(2).map(f64::from) {
        for k in 0..RING_DIRS {
            let (s, c) = rumbo(k, RING_DIRS);
            let (px, pz) = (x + s * r, z + c * r);
            if !mojado(m, px, pz)
                && m.suelo(px, pz, Some(agua + SWIM_CLIMB_MAX + 0.2)) - agua <= SWIM_CLIMB_MAX
            {
                return Some([px, pz]);
            }
        }
    }
    None
}

/// `bridgeRimExit(map, x, y, z)`: el punto del tablero al que pasa quien quedó por fuera de la baranda de un puente.
fn salida_del_borde(m: &mut MapaUnido, [x, y, z]: [f64; 3]) -> Option<[f64; 2]> {
    if profundidad_agua(m, x, z) <= swim_config::SWIM_DEPTH {
        return None; // en tierra: no es un puente
    }
    for alcance in BRIDGE_RIM_REACH {
        for k in 0..RING_DIRS {
            let (dx, dz) = rumbo(k, RING_DIRS);
            if !mojado(m, x - dx * BRIDGE_RIM_WATER_M, z - dz * BRIDGE_RIM_WATER_M) {
                continue;
            }
            let (px, pz) = (x + dx * alcance, z + dz * alcance);
            let piso = m.piso_bajo(px, y + 1.0, pz);
            if js::abs(piso - y) > 0.6 || mojado(m, px, pz) {
                continue;
            }
            // Sin baranda baja en medio se llega andando
            let baranda = tope_del_estorbo(m, [x, z], [px, pz], y + 0.4, y + 2.2) - y;
            if baranda > 0.0
                && baranda <= SWIM_CLIMB_OVER_MAX
                && cabe_capsula(m, px, piso, pz, PLAYER_RADIUS, PLAYER_HEIGHT)
            {
                return Some([px, pz]);
            }
        }
    }
    None
}

/// `riverLedgeExit(map, x, z)`: del andén entre el muro de la orilla y la baranda, al paseo.
fn salida_del_anden(m: &mut MapaUnido, [x, z]: [f64; 2]) -> Option<[f64; 2]> {
    let cx = (x + z) * FRAC_1_SQRT_2;
    let cz = (-x + z) * FRAC_1_SQRT_2;
    let d = cz - m.borde_rio(cx);
    if !(0.0..=8.0).contains(&d) {
        return None;
    }
    let idx = m.colisiones_mut();
    let mut muro = f64::INFINITY;
    let mut baranda = None;
    let mut lejos = f64::INFINITY;
    for id in idx.cerca(x, z, 3.0, 3.0) {
        let c = idx.colisionador(id);
        if !c.enabled {
            continue;
        }
        let (px, pz) = match c.forma {
            Forma::Cilindro { x, z, .. } => (x, z),
            Forma::Caja {
                min_x,
                max_x,
                min_z,
                max_z,
                ..
            } => ((min_x + max_x) / 2.0, (min_z + max_z) / 2.0),
        };
        let dist = js::hypot(&[px - x, pz - z]);
        let es_muro = matches!(
            c.meta.map(|k| idx.meta(k)),
            Some(Meta::Objeto(v)) if v.campo("riverWall") == Some(&Valor::Bool(true))
        );
        if es_muro {
            muro = js::min(muro, dist);
        } else if c.tag == "railing" && dist < lejos {
            lejos = dist;
            baranda = Some([px, pz]);
        }
    }
    let [bx, bz] = baranda?;
    if muro > RIVER_WALL_LEDGE - 0.25 || lejos > RIVER_WALL_LEDGE + 0.2 {
        return None;
    }
    let largo = if lejos == 0.0 { 1.0 } else { lejos };
    let (ux, uz) = ((bx - x) / largo, (bz - z) / largo);
    let (px, pz) = deslizar(
        m,
        bx + ux * 0.8,
        0.24,
        bz + uz * 0.8,
        PLAYER_RADIUS,
        PLAYER_HEIGHT,
    );
    Some([px, pz])
}

/// `isEnclosed(map, x, z)`: ¿no se sale de ahí andando? Explora en profundidad con la física de los bots.
pub(crate) fn encerrado(m: &mut MapaUnido, [x, z]: [f64; 2]) -> bool {
    let casilla = |e: &EstadoJugador| {
        [e.x, e.z].map(|v| js::round(v / ENCLOSED_CELL_M) as i64) // `-0` y `0` son la misma
    };
    let alto = m.terreno(x, z) + 1.0;
    let primero = EstadoJugador {
        x,
        y: m.piso_bajo(x, alto, z),
        z,
        vy: 0.0,
        on_ground: true,
        ..EstadoJugador::nuevo()
    };
    // Metido en un muro: el choque lo puede sacar hacia el lado cerrado
    if !cabe_capsula(m, x, primero.y, z, PLAYER_RADIUS, PLAYER_HEIGHT) {
        return true;
    }
    let mut vistas = HashSet::from([casilla(&primero)]);
    let mut pendientes = vec![primero];
    while vistas.len() < ENCLOSED_MAX_CELLS {
        let Some(desde) = pendientes.pop() else {
            break;
        };
        for k in 0..ENCLOSED_DIRS {
            let (s, c) = rumbo(k, ENCLOSED_DIRS);
            let mut e = desde.clone();
            for _ in 0..ENCLOSED_STEP_TICKS {
                paso_fisico_personaje(
                    m,
                    &mut e,
                    s * ENCLOSED_SPEED,
                    c * ENCLOSED_SPEED,
                    0.05,
                    22.0,
                    PLAYER_RADIUS,
                    PLAYER_HEIGHT,
                );
            }
            if js::hypot(&[e.x - x, e.z - z]) > ENCLOSED_REACH_M {
                return false;
            }
            if vistas.insert(casilla(&e)) {
                pendientes.push(e);
            }
        }
    }
    true
}

impl Sala {
    /// `malecon && !chaseSwimmer`: ¿se cuida del agua? En el Malecón siempre, salvo persiguiendo con vida a quien nada.
    pub(crate) fn evita_el_agua(&mut self, i: usize, enemigo: Option<usize>) -> bool {
        let nada = enemigo.is_some_and(|k| self.jugadores[k].cuerpo.is_swimming);
        let persigue = nada && self.jugadores[i].hp > CHASE_SWIMMER_MIN_HP;
        !persigue && self.mapa_malecon().is_some()
    }

    /// `maleconDryGoal(bot, goal, now)`: la meta, corrida a tierra firme si cae en el agua.
    pub(crate) fn meta_seca(&mut self, i: usize, meta: [f64; 2]) -> [f64; 2] {
        let ahora = self.ahora;
        let c = &self.jugadores[i].cuerpo;
        let aqui = [c.x, c.z];
        let guardada = self.jugadores[i].ia().meta_seca;
        let m = self.mapa_malecon().expect("fuera del Malecón");
        if !mojado(m, meta[0], meta[1]) {
            return meta;
        }
        if let Some(g) = guardada {
            if ahora < g.hasta && js::hypot(&[g.de[0] - meta[0], g.de[1] - meta[1]]) < 6.0 {
                return g.a;
            }
        }
        let a = sitio_seco(m, meta, aqui).unwrap_or(aqui);
        self.jugadores[i].ia_mut().meta_seca = Some(MetaSeca {
            de: meta,
            a,
            hasta: ahora + DRY_GOAL_CACHE_MS,
        });
        a
    }

    /// `maleconWaterExit(bot, now)`: la orilla a la que nada, buscada de nuevo cada 0,7 s.
    fn orilla_cercana(&mut self, i: usize) -> Option<[f64; 2]> {
        let ahora = self.ahora;
        let p = &self.jugadores[i];
        let (ia, aqui) = (p.ia(), [p.cuerpo.x, p.cuerpo.z]);
        if ia.orilla.is_some() && ahora < ia.orilla_hasta {
            return ia.orilla;
        }
        let en = orilla(self.mapa_malecon().expect("fuera del Malecón"), aqui);
        let ia = self.jugadores[i].ia_mut();
        ia.orilla = en;
        ia.orilla_hasta = ahora + WATER_EXIT_CACHE_MS;
        en
    }

    /// Nadando sin perseguir a nadie: trepa si ya puede (`None`) o devuelve la orilla a la que va. Sin orilla cerca, también
    /// `None`, y sigue hacia su meta.
    pub(crate) fn salir_del_agua(&mut self, i: usize, meta: [f64; 2]) -> Option<[f64; 2]> {
        let orilla = self.orilla_cercana(i);
        let c = &self.jugadores[i].cuerpo;
        let aqui = [c.x, c.z];
        let hacia = orilla.unwrap_or(meta);
        let yaw = js::atan2(hacia[0] - aqui[0], hacia[1] - aqui[1]);
        let m = self.mapa_malecon().expect("fuera del Malecón");
        let Some([x, y, z]) = salida_trepando(m, aqui, yaw) else {
            return orilla;
        };
        // `tryBotClimbOut(bot, yaw)`
        let p = &mut self.jugadores[i];
        let c = &mut p.cuerpo;
        (c.x, c.y, c.z) = (x, y, z);
        (c.vx, c.vy, c.vz) = (0.0, 0.0, 0.0);
        c.is_swimming = false;
        c.on_ground = true;
        p.pico_caida = y;
        p.ia_mut().orilla = None;
        None
    }

    /// Entre el muro de la orilla y la baranda no hay salida para quien no salta barandas: pasa al paseo.
    pub(crate) fn dejar_el_anden(&mut self, i: usize) {
        let c = &self.jugadores[i].cuerpo;
        let aqui = [c.x, c.z];
        let m = self.mapa_malecon().expect("fuera del Malecón");
        if let Some([x, z]) = salida_del_anden(m, aqui) {
            let c = &mut self.jugadores[i].cuerpo;
            (c.x, c.z) = (x, z);
        }
    }

    /// El paso lo tiraba al agua: elige otro rumbo y, si está por fuera de la baranda de un puente, vuelve al tablero.
    pub(crate) fn no_tirarse(&mut self, i: usize) {
        let p = &mut self.jugadores[i];
        p.ia_mut().decide_en = 0.0;
        if !p.cuerpo.on_ground {
            return;
        }
        let pies = p.pies();
        let m = self.mapa_malecon().expect("fuera del Malecón");
        if let Some([x, z]) = salida_del_borde(m, pies) {
            let c = &mut self.jugadores[i].cuerpo;
            (c.x, c.z) = (x, z);
        }
    }
}

// Los bots casi nunca quedan entre el muro y la baranda, ni por fuera de la de un puente: ninguna partida grabada pasa
// por ahí. Los valores salen de Node en esos mismos puntos, con la semilla 7
#[cfg(test)]
mod pruebas {
    use super::*;
    use cocora_rayos::Campo;
    use cocora_sim::mapa::MapaJugable;

    #[test]
    fn del_anden_al_paseo() {
        let mut m = MapaUnido::generar(7.0);
        for (en, sale) in [
            (
                [-165.31, -267.75],
                Some([-165.24629077249068, -266.2676990229432]),
            ),
            (
                [-13.23, -116.16],
                Some([-15.178314177610108, -114.7473633565833]),
            ),
            ([-39.35, -145.0], None),
        ] {
            assert_eq!(salida_del_anden(&mut m, en), sale, "{en:?}");
        }
    }

    #[test]
    fn del_borde_del_puente_al_tablero() {
        let mut m = MapaUnido::generar(7.0);
        for (en, sale) in [
            (
                [321.52, 0.32, 256.7],
                Some([320.3886291501015, 257.83137084989846]),
            ),
            (
                [496.85, 0.32, 430.09],
                Some([495.00224093497746, 430.8553668647302]),
            ),
            ([-39.35, 0.24, -145.0], None),
        ] {
            assert_eq!(salida_del_borde(&mut m, en), sale, "{en:?}");
        }
    }

    // En las partidas grabadas, a quien persigue a un nadador nunca le queda tan poca vida
    #[test]
    fn herido_no_se_tira_por_nadie() {
        let mut sala = Sala::nueva(1, 0.0);
        let mapa = MapaJugable::Malecon(Box::new(MapaUnido::generar(7.0)));
        sala.campo = Some(Campo::de_mapa(mapa));
        let [bot, otro] = [1, 2].map(|n| sala.crear_bot(n).expect("cabe un bot"));
        for (hp, nada, evita) in [
            (61.0, true, false),
            (60.0, true, true),
            (100.0, false, true),
        ] {
            sala.jugadores[bot].hp = hp;
            sala.jugadores[otro].cuerpo.is_swimming = nada;
            assert_eq!(sala.evita_el_agua(bot, Some(otro)), evita, "{hp}, {nada}");
        }
        assert!(sala.evita_el_agua(bot, None));
    }

    #[test]
    fn de_un_recinto_cerrado_no_se_sale() {
        let mut m = MapaUnido::generar(7.0);
        for (en, cerrado) in [([-70.46, -179.14], true), ([-125.93, -227.66], false)] {
            assert_eq!(encerrado(&mut m, en), cerrado, "{en:?}");
        }
    }
}
