//! Reglas del Modo Zombie (`shared/zombieMode.js`): cuántos zombis trae una ronda, con cuánta vida y a qué paso, los
//! puntos, las extremidades y cuánto endurece la partida la cantidad de jugadores. Los ajustes están en `zombis_datos`.

use crate::arma::Zona;
use crate::zombis_datos as cfg;
use cocora_math::js;

/// `ZOMBIE_LIMBS`: las extremidades de un zombi, como bits de su máscara.
pub const BRAZO_IZQ: u8 = 1;
pub const BRAZO_DER: u8 = 2;
pub const PIERNA_IZQ: u8 = 4;
pub const PIERNA_DER: u8 = 8;

/// Lo que devuelve `zombieCrowdScale(players)`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Escala {
    pub count: f64,
    pub hp: f64,
    pub hit_damage: f64,
    pub speed: f64,
    pub pace_rounds: f64,
    pub max_alive: f64,
    pub spawn_rate: f64,
}

/// `zombieCrowdScale(players)`: con un jugador, todo vale 1 (y 0 rondas de adelanto).
pub fn escala_por_jugadores(jugadores: f64) -> Escala {
    let extra = js::max(0.0, js::floor(jugadores) - 1.0);
    Escala {
        count: 1.0 + extra * cfg::PER_PLAYER_COUNT,
        hp: 1.0 + extra * cfg::PER_PLAYER_HP,
        hit_damage: 1.0 + extra * cfg::PER_PLAYER_HIT_DAMAGE,
        speed: js::min(
            cfg::PER_PLAYER_SPEED_MAX,
            1.0 + extra * cfg::PER_PLAYER_SPEED,
        ),
        pace_rounds: extra * cfg::PER_PLAYER_PACE_ROUNDS,
        max_alive: js::min(
            cfg::PER_PLAYER_MAX_ALIVE_CAP,
            cfg::MAX_ALIVE + extra * cfg::PER_PLAYER_MAX_ALIVE,
        ),
        spawn_rate: 1.0 + extra * cfg::PER_PLAYER_SPAWN_RATE,
    }
}

/// `zombiesForRound(round, players)`
pub fn zombis_de_la_ronda(ronda: f64, jugadores: f64) -> f64 {
    let r = js::max(1.0, js::floor(ronda));
    let base = 8.0 + r * 3.5 + 0.4 * r * r;
    js::round(base * escala_por_jugadores(jugadores).count)
}

/// `zombiePackSize(round, roll)`: cuántos zombis trae una manada.
pub fn talla_de_la_manada(ronda: f64, suerte: f64) -> f64 {
    let r = js::max(1.0, js::floor(ronda));
    let sorteada = cfg::PACK_MIN + (cfg::PACK_MAX - cfg::PACK_MIN + 1.0) * suerte;
    js::min(
        cfg::PACK_MAX_SIZE,
        js::floor(sorteada + (r - 1.0) * cfg::PACK_PER_ROUND),
    )
}

/// Lo que devuelve `zombieBossForRound(round, players)`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Jefe {
    pub nombre: &'static str,
    pub personaje: &'static str,
    pub habilidad: &'static str,
    pub vida: f64,
    pub rapidez: f64,
    pub golpe: f64,
    /// `scale`: cuántas veces más grande que una persona.
    pub talla: f64,
}

/// `zombieBossForRound(round, players)`: el jefe de la ronda, por turnos y cada vuelta más duro.
pub fn jefe_de_la_ronda(ronda: f64, jugadores: f64) -> Jefe {
    let r = js::max(1.0, js::floor(ronda));
    let cual = ((r - 1.0) % cfg::BOSSES.len() as f64) as usize;
    let (nombre, personaje, habilidad, vida, rapidez, golpe, talla) = cfg::BOSSES[cual];
    let extra = js::max(0.0, js::floor(jugadores) - 1.0);
    Jefe {
        nombre,
        personaje,
        habilidad,
        talla,
        vida: js::round(
            vida * (1.0 + cfg::BOSS_HP_PER_ROUND * (r - 1.0))
                * (1.0 + extra * cfg::PER_PLAYER_BOSS_HP),
        ),
        golpe: golpe * (1.0 + cfg::BOSS_HIT_PER_ROUND * (r - 1.0)),
        rapidez: js::min(
            cfg::BOSS_SPEED_MAX,
            rapidez * (1.0 + cfg::BOSS_SPEED_PER_ROUND * (r - 1.0)),
        ),
    }
}

/// `zombieHpForRound(round)`
pub fn vida_de_la_ronda(ronda: f64) -> f64 {
    let r = js::max(1.0, js::floor(ronda));
    let lineal = cfg::BASE_HP + cfg::HP_PER_ROUND * (js::min(r, cfg::HP_LINEAR_UNTIL) - 1.0);
    if r <= cfg::HP_LINEAR_UNTIL {
        lineal
    } else {
        js::round(lineal * js::pow(cfg::HP_GROWTH, r - cfg::HP_LINEAR_UNTIL))
    }
}

/// `zombieSpeedForRound(round, roll)`: en la primera ronda de cada paso, un tercio va todavía al anterior.
pub fn rapidez_de_la_ronda(ronda: f64, suerte: f64) -> f64 {
    if ronda < cfg::JOG_FROM_ROUND {
        return cfg::WALK_SPEED;
    }
    let primera = ronda == cfg::JOG_FROM_ROUND || ronda == cfg::SPRINT_FROM_ROUND;
    let lento = primera && suerte < 0.34;
    if ronda < cfg::SPRINT_FROM_ROUND {
        return if lento {
            cfg::WALK_SPEED
        } else {
            cfg::JOG_SPEED
        };
    }
    if lento {
        return cfg::JOG_SPEED;
    }
    js::min(
        cfg::SPRINT_SPEED_MAX,
        cfg::SPRINT_SPEED
            + cfg::SPRINT_SPEED_PER_ROUND * (js::floor(ronda) - cfg::SPRINT_FROM_ROUND),
    )
}

/// `zombieHitForRound(round)`: flojo al principio, completo desde la ronda 7.
pub fn golpe_de_la_ronda(ronda: f64) -> f64 {
    let r = js::max(1.0, js::floor(ronda));
    js::min(
        cfg::HIT_DAMAGE,
        cfg::HIT_DAMAGE_START + cfg::HIT_DAMAGE_PER_ROUND * (r - 1.0),
    )
}

/// `zombiesForWave(total, wave, waves)`: los de una oleada; cada una algo mayor, y entre todas suman `total`.
pub fn zombis_de_la_oleada(total: f64, oleada: f64, oleadas: f64) -> f64 {
    let w = js::max(1.0, js::min(oleadas, js::floor(oleada)));
    let suma = oleadas * oleadas + (oleadas * (oleadas + 1.0)) / 2.0;
    let hasta = |k: f64| k * oleadas + (k * (k + 1.0)) / 2.0;
    js::round((total * hasta(w)) / suma) - js::round((total * hasta(w - 1.0)) / suma)
}

/// `spawnIntervalForRound(round)`
pub fn intervalo_de_aparicion(ronda: f64) -> f64 {
    let baja = js::pow(cfg::SPAWN_INTERVAL_DECAY, js::max(1.0, ronda) - 1.0);
    js::max(
        cfg::SPAWN_INTERVAL_MIN_MS,
        js::round(cfg::SPAWN_INTERVAL_MS * baja),
    )
}

/// `killPoints({ melee, headshot })`
pub fn puntos_por_baja(cuerpo_a_cuerpo: bool, a_la_cabeza: bool) -> f64 {
    if cuerpo_a_cuerpo {
        cfg::POINTS_KILL_MELEE
    } else if a_la_cabeza {
        cfg::POINTS_KILL_HEAD
    } else {
        cfg::POINTS_KILL_BODY
    }
}

/// `zombiePerkCost(perk, players)`: `None` si esa ventaja no existe.
pub fn costo_de_ventaja(ventaja: &str, jugadores: usize) -> Option<f64> {
    match ventaja {
        "health" => Some(cfg::PERK_HEALTH_COST),
        "damage" => Some(cfg::PERK_DAMAGE_COST),
        "revive" if jugadores <= 1 => Some(cfg::PERK_REVIVE_SOLO_COST),
        "revive" => Some(cfg::PERK_REVIVE_COST),
        _ => None,
    }
}

// ---------------------------------------------------------------- Distribución por mapa (`ZOMBIE_LAYOUTS`)

/// `axis` de una barrera: `X` es un muro norte-sur en x = `en`; `Z`, uno este-oeste en z = `en`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Eje {
    X,
    Z,
}

/// Una barrera (`layout.barriers[i]`): corta el área de lado a lado en `en` sobre `eje` y se compra por `costo`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Barrera {
    pub id: &'static str,
    pub nombre: &'static str,
    pub eje: Eje,
    pub en: f64,
    pub costo: f64,
}

/// Un puesto de arma de pared (`layout.wallWeapons[i]`): el arma por `costo` o, si ya se tiene, su munición.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ArmaDePared {
    pub id: &'static str,
    pub arma: &'static str,
    pub sitio: [f64; 2],
    pub costo: f64,
    pub costo_municion: f64,
}

/// Un puesto de ventaja (`layout.perkStations[i]`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Puesto {
    pub id: &'static str,
    pub ventaja: &'static str,
    pub sitio: [f64; 2],
}

/// La distribución del modo en un mapa (`ZOMBIE_LAYOUTS[mapId]`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Distribucion {
    pub map_id: &'static str,
    /// `area`: `[minX, maxX, minZ, maxZ]` donde se juega; `None` es el `playBounds` del escenario.
    pub area: Option<[f64; 4]>,
    /// `fence`: una cerca de tablas rodea el área (en los mapas grandes).
    pub cerca: bool,
    /// `home`: el punto de la franja del centro desde donde se mira si se llega a un sitio.
    pub centro: [f64; 2],
    pub barreras: &'static [Barrera],
    pub armas: &'static [ArmaDePared],
    /// `mysteryBox`, `upgradeStation`, `grenadeStation` y `reviveStation`
    pub caja: [f64; 2],
    pub ventajas: &'static [Puesto],
    pub mejora: [f64; 2],
    pub granadas: [f64; 2],
    pub revivir: [f64; 2],
    /// `startSpots`
    pub salidas: &'static [[f64; 2]],
}

/// `ZOMBIE_LAYOUTS[mapId]`: la distribución del mapa, o `None` si ese mapa no se juega en este modo.
pub fn distribucion_de(map_id: &str) -> Option<&'static Distribucion> {
    cfg::DISTRIBUCIONES.iter().find(|d| d.map_id == map_id)
}

/// `zombieLayoutFor(mapId)` cuando el mapa no tiene la suya: la del Pueblo atómico.
pub fn distribucion_del_pueblo() -> &'static Distribucion {
    &cfg::DISTRIBUCIONES[0]
}

/// `zombieReachable(x, z, opened, layout)`: ¿se llega a (x, z) desde la franja del centro con las barreras compradas?
/// Cada barrera cerrada tapa el lado del área que queda del otro lado de su muro.
pub fn se_llega(d: &Distribucion, x: f64, z: f64, abierta: impl Fn(&str) -> bool) -> bool {
    !d.barreras.iter().any(|b| {
        if abierta(b.id) {
            return false;
        }
        let (c, h) = match b.eje {
            Eje::X => (x, d.centro[0]),
            Eje::Z => (z, d.centro[1]),
        };
        (b.en > h && c >= b.en) || (b.en < h && c <= b.en)
    })
}

/// `SPAWN_SPOT_STEP` y `SPAWN_SPOT_INSET`: cada cuánto va un sitio de reserva por el borde del área, y a cuánto del borde.
const PASO_DE_RESERVA: f64 = 12.0;
const ADENTRO_DE_RESERVA: f64 = 2.0;

/// `zombieSpawnSpots(area)`: `[x, z]` de reserva por los cuatro bordes del área, en el mismo orden que JS.
pub fn sitios_de_aparicion(area: [f64; 4]) -> Vec<[f64; 2]> {
    let [x0, x1, z0, z1] = [
        area[0] + ADENTRO_DE_RESERVA,
        area[1] - ADENTRO_DE_RESERVA,
        area[2] + ADENTRO_DE_RESERVA,
        area[3] - ADENTRO_DE_RESERVA,
    ];
    let mut out = Vec::new();
    let mut x = x0;
    while x <= x1 {
        out.push([x, z0]);
        out.push([x, z1]);
        x += PASO_DE_RESERVA;
    }
    let mut z = z0 + PASO_DE_RESERVA;
    while z <= z1 - PASO_DE_RESERVA {
        out.push([x0, z]);
        out.push([x1, z]);
        z += PASO_DE_RESERVA;
    }
    out
}

/// `zombieWallBoxes(map, axis, at, from, to)`: las cajas `[minX, maxX, minY, maxY, minZ, maxZ]` de los tramos de un muro
/// recto de `desde` a `hasta` sobre `eje` en `en`: tramos de `LAYOUT_SEGMENT` m, cada uno desde un metro bajo el terreno
/// más bajo de su tramo hasta `LAYOUT_BARRIER_HEIGHT + LAYOUT_BLOCK_HEIGHT` m sobre el suelo más alto (lo que se ve y la
/// pared invisible de encima, que nadie salta desde un techo). `alturas(x, z)` da (terreno, suelo).
pub fn cajas_de_muro(
    alturas: &mut dyn FnMut(f64, f64) -> (f64, f64),
    eje: Eje,
    en: f64,
    desde: f64,
    hasta: f64,
) -> Vec<[f64; 6]> {
    let medio = cfg::LAYOUT_BARRIER_THICKNESS / 2.0;
    let cuenta = js::max(1.0, js::ceil((hasta - desde) / cfg::LAYOUT_SEGMENT));
    let paso = (hasta - desde) / cuenta;
    let n = cuenta as usize;
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let a = desde + paso * i as f64;
        let b = if i == n - 1 {
            hasta
        } else {
            desde + paso * (i + 1) as f64
        };
        let (mut bajo, mut alto) = (f64::INFINITY, f64::NEG_INFINITY);
        for c in [a, (a + b) / 2.0, b] {
            let (x, z) = match eje {
                Eje::X => (en, c),
                Eje::Z => (c, en),
            };
            let (terreno, suelo) = alturas(x, z);
            bajo = js::min(bajo, terreno);
            alto = js::max(alto, suelo);
        }
        let min_y = bajo - 1.0;
        let max_y = alto + cfg::LAYOUT_BARRIER_HEIGHT + cfg::LAYOUT_BLOCK_HEIGHT;
        out.push(match eje {
            Eje::X => [en - medio, en + medio, min_y, max_y, a, b],
            Eje::Z => [a, b, min_y, max_y, en - medio, en + medio],
        });
    }
    out
}

/// Id del muro que rodea el área en los mapas grandes (`zombieWalls`).
pub const CERCA: &str = "cerca";

/// `zombieWalls(map, layout)`: los muros del modo, en orden: las cajas de cada barrera (de lado a lado del área) y, si
/// la distribución lleva cerca, las de sus cuatro lados con id `CERCA`.
pub fn muros(
    d: &Distribucion,
    area: [f64; 4],
    alturas: &mut dyn FnMut(f64, f64) -> (f64, f64),
) -> Vec<(&'static str, Vec<[f64; 6]>)> {
    let [min_x, max_x, min_z, max_z] = area;
    let mut out = Vec::new();
    for b in d.barreras {
        let (desde, hasta) = match b.eje {
            Eje::X => (min_z, max_z),
            Eje::Z => (min_x, max_x),
        };
        out.push((b.id, cajas_de_muro(alturas, b.eje, b.en, desde, hasta)));
    }
    if d.cerca {
        let t = cfg::LAYOUT_BARRIER_THICKNESS / 2.0;
        let mut cajas = cajas_de_muro(alturas, Eje::X, min_x - t, min_z - 2.0 * t, max_z + 2.0 * t);
        cajas.extend(cajas_de_muro(
            alturas,
            Eje::X,
            max_x + t,
            min_z - 2.0 * t,
            max_z + 2.0 * t,
        ));
        cajas.extend(cajas_de_muro(alturas, Eje::Z, min_z - t, min_x, max_x));
        cajas.extend(cajas_de_muro(alturas, Eje::Z, max_z + t, min_x, max_x));
        out.push((CERCA, cajas));
    }
    out
}

/// `zombieLimbHit(zone, localX, lost)`: la extremidad del lado del golpe o, si ya no está, la otra.
pub fn extremidad_golpeada(zona: Option<Zona>, x_local: f64, perdidas: u8) -> Option<u8> {
    let (izq, der) = match zona? {
        Zona::Brazo => (BRAZO_IZQ, BRAZO_DER),
        Zona::Pierna => (PIERNA_IZQ, PIERNA_DER),
        _ => return None,
    };
    let lados = if x_local >= 0.0 {
        [izq, der]
    } else {
        [der, izq]
    };
    lados.into_iter().find(|b| perdidas & b == 0)
}

/// `zombieLegsLost(mask)`
pub fn piernas_perdidas(mascara: u8) -> u32 {
    (mascara & (PIERNA_IZQ | PIERNA_DER)).count_ones()
}

/// `zombieArmsLost(mask)`
pub fn brazos_perdidos(mascara: u8) -> u32 {
    (mascara & (BRAZO_IZQ | BRAZO_DER)).count_ones()
}

#[cfg(test)]
mod pruebas {
    use super::*;

    // Las mismas de `test/zombieMode.test.js`
    #[test]
    fn cantidad_vida_paso_y_puntos_por_ronda() {
        assert_eq!(zombis_de_la_ronda(1.0, 1.0), 12.0);
        assert_eq!(zombis_de_la_ronda(5.0, 1.0), 36.0);
        assert_eq!(zombis_de_la_ronda(10.0, 1.0), 83.0);
        for r in 2..=30 {
            let r = f64::from(r);
            assert!(zombis_de_la_ronda(r, 1.0) > zombis_de_la_ronda(r - 1.0, 1.0));
        }
        assert!(zombis_de_la_ronda(5.0, 4.0) > zombis_de_la_ronda(5.0, 1.0));
        assert_eq!(vida_de_la_ronda(1.0), 160.0);
        assert_eq!(vida_de_la_ronda(2.0), 285.0);
        assert_eq!(vida_de_la_ronda(9.0), 1160.0);
        assert_eq!(vida_de_la_ronda(10.0), js::round(1160.0 * 1.12));
        // Caminan en la primera, trotan desde la 2 y corren desde la 5 (en la primera de cada paso, un tercio va al
        // anterior); corriendo, cada ronda algo más rápido hasta el tope
        assert_eq!(rapidez_de_la_ronda(1.0, 0.9), cfg::WALK_SPEED);
        assert_eq!(rapidez_de_la_ronda(2.0, 0.9), cfg::JOG_SPEED);
        assert_eq!(rapidez_de_la_ronda(2.0, 0.0), cfg::WALK_SPEED);
        assert_eq!(rapidez_de_la_ronda(5.0, 0.0), cfg::JOG_SPEED);
        assert_eq!(rapidez_de_la_ronda(5.0, 0.9), cfg::SPRINT_SPEED);
        assert!(rapidez_de_la_ronda(9.0, 0.0) > cfg::SPRINT_SPEED);
        assert_eq!(rapidez_de_la_ronda(60.0, 0.0), cfg::SPRINT_SPEED_MAX);
        // Golpe: 20 en la primera, 6 más por ronda, y 50 desde la 6
        let golpes: Vec<f64> = [1.0, 2.0, 4.0, 6.0, 20.0].map(golpe_de_la_ronda).to_vec();
        assert_eq!(golpes, [20.0, 26.0, 38.0, 50.0, 50.0]);
        // Tres oleadas por ronda, que suman lo de la ronda
        let oleadas =
            |t: f64| [1.0, 2.0, 3.0].map(|w| zombis_de_la_oleada(t, w, cfg::WAVES_PER_ROUND));
        assert_eq!(oleadas(12.0), [3.0, 4.0, 5.0]);
        assert_eq!(oleadas(71.0), [19.0, 24.0, 28.0]);
        for t in 1..=200 {
            assert_eq!(oleadas(t as f64).iter().sum::<f64>(), t as f64);
        }
        // Manadas: de 4 a 7 en la ronda 1, más grandes con las rondas, hasta el tope
        assert_eq!(talla_de_la_manada(1.0, 0.0), 4.0);
        assert_eq!(talla_de_la_manada(1.0, 0.99), 7.0);
        assert_eq!(talla_de_la_manada(5.0, 0.0), 6.0);
        assert_eq!(talla_de_la_manada(60.0, 0.5), cfg::PACK_MAX_SIZE);
        // Jefes: uno distinto por ronda, por turnos, y cada vuelta más duro
        let nombres: Vec<&str> = (1..=6)
            .map(|r| jefe_de_la_ronda(f64::from(r), 1.0).nombre)
            .collect();
        let mut distintos = nombres.clone();
        distintos.dedup();
        assert_eq!(distintos.len(), 6);
        let (primero, vuelta) = (jefe_de_la_ronda(1.0, 1.0), jefe_de_la_ronda(7.0, 1.0));
        assert_eq!(primero.nombre, vuelta.nombre);
        assert_eq!(primero.vida, 2400.0);
        assert_eq!(vuelta.vida, js::round(2400.0 * (1.0 + 0.4 * 6.0)));
        assert!(vuelta.golpe > primero.golpe && vuelta.rapidez > primero.rapidez);
        assert!(jefe_de_la_ronda(40.0, 1.0).rapidez <= cfg::BOSS_SPEED_MAX);
        assert!(jefe_de_la_ronda(1.0, 3.0).vida > primero.vida * 2.0);
        assert!(intervalo_de_aparicion(20.0) < intervalo_de_aparicion(1.0));
        assert!(intervalo_de_aparicion(200.0) >= cfg::SPAWN_INTERVAL_MIN_MS);
        assert_eq!(puntos_por_baja(false, false), 60.0);
        assert_eq!(puntos_por_baja(false, true), 100.0);
        assert_eq!(puntos_por_baja(true, true), 130.0);
    }

    #[test]
    fn se_pierde_la_extremidad_del_lado_del_golpe() {
        let pierna = Some(Zona::Pierna);
        let brazo = Some(Zona::Brazo);
        assert_eq!(extremidad_golpeada(pierna, 0.1, 0), Some(PIERNA_IZQ));
        assert_eq!(extremidad_golpeada(pierna, -0.1, 0), Some(PIERNA_DER));
        assert_eq!(extremidad_golpeada(brazo, 0.1, BRAZO_IZQ), Some(BRAZO_DER));
        assert_eq!(extremidad_golpeada(brazo, 0.1, BRAZO_IZQ | BRAZO_DER), None);
        assert_eq!(extremidad_golpeada(Some(Zona::Pecho), 0.1, 0), None);
        assert_eq!(piernas_perdidas(PIERNA_IZQ | BRAZO_DER), 1);
        assert_eq!(brazos_perdidos(BRAZO_IZQ | BRAZO_DER), 2);
    }

    #[test]
    fn mas_jugadores_endurecen_la_partida() {
        let uno = escala_por_jugadores(1.0);
        let igual = Escala {
            count: 1.0,
            hp: 1.0,
            hit_damage: 1.0,
            speed: 1.0,
            pace_rounds: 0.0,
            max_alive: cfg::MAX_ALIVE,
            spawn_rate: 1.0,
        };
        assert_eq!(uno, igual);
        let cuatro = escala_por_jugadores(4.0);
        assert!(cuatro.count > 3.0 && cuatro.hp > 1.7 && cuatro.hit_damage > 1.2);
        assert!(cuatro.speed > 1.1 && cuatro.spawn_rate > 2.0);
        assert!(escala_por_jugadores(40.0).max_alive <= cfg::PER_PLAYER_MAX_ALIVE_CAP);
        assert!(escala_por_jugadores(40.0).speed <= cfg::PER_PLAYER_SPEED_MAX);
    }

    #[test]
    fn las_barreras_cierran_las_franjas_de_afuera() {
        let nada = |_: &str| false;
        // El Pueblo: barreras en x = ±24 y ±48, el centro en (0, 0)
        let d = distribucion_de("pueblo_atomico").expect("hay Pueblo");
        assert!(se_llega(d, 0.0, 0.0, nada));
        assert!(se_llega(d, 0.0, 30.0, nada), "en z no hay barreras");
        assert!(!se_llega(d, 30.0, 0.0, nada));
        assert!(!se_llega(d, -60.0, 0.0, nada));
        assert!(se_llega(d, 30.0, 0.0, |id| id == "este"));
        assert!(!se_llega(d, 54.0, 0.0, |id| id == "este"));
        // El barco: barreras en z, el centro en (0, 4)
        let b = distribucion_de("carguero").expect("hay Carguero");
        assert!(se_llega(b, 10.0, 0.0, nada));
        assert!(!se_llega(b, 0.0, -30.0, nada));
        assert!(se_llega(b, 0.0, -30.0, |id| id == "proa"));
        assert!(distribucion_de("malecon_sur").is_none());
        // Los sitios de reserva recorren los cuatro bordes del área, 2 m hacia adentro
        let sitios = sitios_de_aparicion([-10.0, 10.0, -20.0, 20.0]);
        assert!(sitios.contains(&[-8.0, -18.0]) && sitios.contains(&[-8.0, 18.0]));
        assert!(sitios.contains(&[-8.0, -6.0]) && sitios.contains(&[8.0, 6.0]));
        assert!(sitios
            .iter()
            .all(|s| s[0].abs() <= 8.0 && s[1].abs() <= 18.0));
        // Un muro recto va por tramos que siguen el suelo: un metro bajo el terreno y, sobre el suelo, lo que se ve más la
        // pared invisible
        let mut alturas = |x: f64, _z: f64| (x, x + 1.0);
        let cajas = cajas_de_muro(&mut alturas, Eje::Z, 5.0, 0.0, 15.0);
        assert_eq!(cajas.len(), 3);
        assert_eq!(cajas[0][..2], [0.0, 5.0]);
        assert_eq!(cajas[2][..2], [10.0, 15.0]);
        assert_eq!(cajas[1][4..], [5.0 - 0.25, 5.0 + 0.25]);
        assert_eq!(cajas[1][2], 5.0 - 1.0);
        assert_eq!(
            cajas[1][3],
            11.0 + cfg::LAYOUT_BARRIER_HEIGHT + cfg::LAYOUT_BLOCK_HEIGHT
        );
        assert_eq!(
            costo_de_ventaja("revive", 1),
            Some(cfg::PERK_REVIVE_SOLO_COST)
        );
        assert_eq!(costo_de_ventaja("revive", 2), Some(cfg::PERK_REVIVE_COST));
        assert_eq!(costo_de_ventaja("nada", 2), None);
    }
}
