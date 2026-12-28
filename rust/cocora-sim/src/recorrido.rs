//! Recorrido con semilla del movimiento del jugador: `recorridoSim` de `tools/rust/recorridoSim.mjs`, con las mismas
//! llamadas al generador en el mismo orden. 40 corridas de 250 pasos desde inicios distintos, con entradas al azar, y
//! la huella del estado y los eventos tras cada paso. Si cambias uno, cambia el otro.

use crate::colision::{altura_flote, es_malecon, medio_ancho, profundidad_agua};
use crate::config_datos::{player_input_buttons as bt, player_state as ps, SIM_DT};
use crate::estado::{Entrada, EstadoJugador, Eventos, Opciones};
use crate::jugador::paso_jugador;
use crate::mapa::MapaFisico;
use crate::salto::{es_contenedor, obstaculo_saltable};
use cocora_map::espacial::{Colisionador, Forma};
use cocora_map::huella::{huella, sha_lineas};
use cocora_math::{js, Mulberry32};
use std::f64::consts::PI;

/// Semilla del recorrido (`SEMILLA_RECORRIDO` de `tools/rust/vectoresSim.mjs`).
pub const SEMILLA_RECORRIDO: u32 = 20261302;
/// `ARMAS_RECORRIDO`: arma de cada corrida (`r % 10`); `sin_arma` no está en WEAPONS.
pub const ARMAS_RECORRIDO: [&str; 10] = [
    "fists",
    "pistol",
    "smg",
    "rifle",
    "lmg_m60",
    "hmg_m2",
    "mortar_60mm",
    "tatuco",
    "throwable",
    "sin_arma",
];
/// `PROB`: probabilidad de mantener cada botón en una intención, en este orden.
const PROB: [(u32, f64); 9] = [
    (bt::JUMP, 0.12),
    (bt::SPRINT, 0.45),
    (bt::CROUCH, 0.12),
    (bt::SLIDE, 0.08),
    (bt::ADS, 0.2),
    (bt::PARACHUTE, 0.05),
    (bt::PRONE, 0.06),
    (bt::COVER, 0.25),
    (bt::FIRE_HOLD, 0.15),
];
const PASOS_X: [f64; 5] = [-1.0, -0.5, 0.0, 0.5, 1.0];
pub const CORRIDAS: usize = 40;
pub const PASOS: usize = 250;

/// Dónde empieza una corrida (`inicioRecorrido`).
struct Inicio {
    x: f64,
    y: f64,
    z: f64,
    yaw: Option<f64>,
    dir: Option<[f64; 2]>,
    caida: bool,
}

impl Inicio {
    fn en(x: f64, y: f64, z: f64) -> Inicio {
        Inicio {
            x,
            y,
            z,
            yaw: None,
            dir: None,
            caida: false,
        }
    }
}

/// `areaSim(map)`: `[minX, maxX, minZ, maxZ]`.
pub(crate) fn area(m: &dyn MapaFisico) -> [f64; 4] {
    m.limites_juego().unwrap_or_else(|| {
        let h = 0.9 * medio_ancho(m);
        [-h, h, -h, h]
    })
}

/// `centro(c)`
fn centro(c: &Colisionador) -> (f64, f64) {
    match c.forma {
        Forma::Cilindro { x, z, .. } => (x, z),
        Forma::Caja {
            min_x,
            max_x,
            min_z,
            max_z,
            ..
        } => ((min_x + max_x) / 2.0, (min_z + max_z) / 2.0),
    }
}

/// El generador del recorrido con las ayudas de JS (`u`, `lado`, un índice al azar).
pub(crate) struct Azar(pub(crate) Mulberry32);

impl Azar {
    pub(crate) fn f(&mut self) -> f64 {
        self.0.next_f64()
    }
    /// `u(rng, a, b)`
    pub(crate) fn u(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.f()
    }
    /// `lado(rng)`
    fn lado(&mut self) -> f64 {
        let s = if self.f() < 0.5 { -1.0 } else { 1.0 };
        s * self.u(0.6, 2.0)
    }
    /// `Math.floor(rng() * n)`
    pub(crate) fn indice(&mut self, n: usize) -> usize {
        js::floor(self.f() * n as f64) as usize
    }
}

/// Lo que `inicioRecorrido` calcula una vez por mapa.
struct Blancos {
    area: [f64; 4],
    /// `bajos`: colisionadores de 0,45 a 2,2 m de alto
    bajos: Vec<usize>,
    /// `etiquetas`: las de `bajos`, en el orden en que aparecen
    etiquetas: Vec<&'static str>,
}

fn blancos(m: &mut dyn MapaFisico) -> Blancos {
    let area = area(m);
    let todos = m.colisiones().todos();
    let bajos: Vec<usize> = (0..todos.len())
        .filter(|&i| {
            let h = todos[i].max_y() - todos[i].min_y();
            (0.45..=2.2).contains(&h)
        })
        .collect();
    let mut etiquetas = Vec::new();
    for &i in &bajos {
        if !etiquetas.contains(&todos[i].tag) {
            etiquetas.push(todos[i].tag);
        }
    }
    Blancos {
        area,
        bajos,
        etiquetas,
    }
}

/// `punto()`: x, z uniformes en el área.
fn punto(rng: &mut Azar, a: &[f64; 4]) -> (f64, f64) {
    let x = rng.u(a[0], a[1]);
    let z = rng.u(a[2], a[3]);
    (x, z)
}

/// `juntoUno()`: junto a un obstáculo bajo de una etiqueta al azar, mirándolo.
fn junto_uno(m: &mut dyn MapaFisico, rng: &mut Azar, b: &Blancos) -> Inicio {
    let id = {
        let todos = m.colisiones().todos();
        if b.etiquetas.is_empty() {
            rng.indice(todos.len())
        } else {
            let tag = b.etiquetas[rng.indice(b.etiquetas.len())];
            let lista: Vec<usize> = b
                .bajos
                .iter()
                .copied()
                .filter(|&i| todos[i].tag == tag)
                .collect();
            lista[rng.indice(lista.len())]
        }
    };
    let c = m.colisiones().colisionador(id);
    let (cx, cz) = centro(c);
    let max_y = c.max_y();
    let x = cx + rng.lado();
    let z = cz + rng.lado();
    let l = js::hypot(&[cx - x, cz - z]);
    let dir = [(cx - x) / l, (cz - z) / l];
    Inicio {
        yaw: Some(js::atan2(dir[0], dir[1])),
        dir: Some(dir),
        ..Inicio::en(x, m.suelo(x, z, Some(max_y + 0.5)), z)
    }
}

/// ¿Se puede saltar algo desde este inicio?
fn saltable(m: &mut dyn MapaFisico, p: &Inicio) -> bool {
    obstaculo_saltable(m, p.x, p.y, p.z, p.yaw.unwrap_or(0.0), None).is_some()
}

/// `junto()`: hasta 20 intentos de quedar frente a algo que se pueda saltar (si no, el último).
fn junto(m: &mut dyn MapaFisico, rng: &mut Azar, b: &Blancos) -> Inicio {
    let mut p = junto_uno(m, rng, b);
    let mut k = 1;
    while k < 20 && !saltable(m, &p) {
        p = junto_uno(m, rng, b);
        k += 1;
    }
    p
}

/// `frente()` del Carguero: a 1 m de un costado de una ventana o un contenedor, mirándolo.
fn frente(m: &mut dyn MapaFisico, rng: &mut Azar, lista: &[usize]) -> Inicio {
    let c = m.colisiones().colisionador(lista[rng.indice(lista.len())]);
    let (cx, cz) = centro(c);
    let [min_x, max_x, min_z, max_z] = c.xz();
    let min_y = c.min_y();
    let s = rng.indice(4);
    let dir = [[1.0, 0.0], [-1.0, 0.0], [0.0, 1.0], [0.0, -1.0]][s];
    let x = match s {
        0 => min_x - 1.0,
        1 => max_x + 1.0,
        _ => cx,
    };
    let z = match s {
        2 => min_z - 1.0,
        3 => max_z + 1.0,
        _ => cz,
    };
    Inicio {
        yaw: Some(js::atan2(dir[0], dir[1])),
        dir: Some(dir),
        ..Inicio::en(x, m.piso_bajo(x, min_y + 0.5, z), z)
    }
}

/// `inicioRecorrido(map, rng, inicio)`
fn inicio_recorrido(m: &mut dyn MapaFisico, rng: &mut Azar, b: &Blancos, inicio: usize) -> Inicio {
    let a = b.area;
    match inicio {
        0 => {
            let (x, z) = punto(rng, &a);
            return Inicio::en(x, m.suelo(x, z, None), z);
        }
        1 => return junto(m, rng, b),
        2 => {
            let (mut x, mut z) = (0.0, 0.0);
            for _ in 0..60 {
                (x, z) = punto(rng, &a);
                if profundidad_agua(m, x, z) > 1.2 {
                    return Inicio::en(x, altura_flote(m, x, z), z);
                }
            }
            return Inicio::en(x, m.suelo(x, z, None), z);
        }
        3 => {
            let (x, z) = punto(rng, &a);
            let y = m.terreno(x, z) + 300.0 + rng.f() * 300.0;
            return Inicio {
                caida: true,
                ..Inicio::en(x, y, z)
            };
        }
        4 => {
            let n = m.colisiones().todos().len();
            let c = m.colisiones().colisionador(rng.indice(n));
            let (x, z) = centro(c);
            return Inicio::en(x, c.max_y(), z);
        }
        _ => {}
    }
    // 5: dirigido
    if m.map_id() == "carguero" {
        let mut lista = m.colisionadores_ventana();
        let idx = m.colisiones();
        lista.extend((0..idx.todos().len()).filter(|&i| es_contenedor(idx, idx.colisionador(i))));
        let mut p = frente(m, rng, &lista);
        let mut k = 1;
        while k < 20 && !saltable(m, &p) {
            p = frente(m, rng, &lista);
            k += 1;
        }
        return p;
    }
    if es_malecon(m.map_id()) {
        // En el río, a 3 m de la orilla y mirándola
        for _ in 0..200 {
            let (x, z) = punto(rng, &a);
            if profundidad_agua(m, x, z) <= 1.2 {
                continue;
            }
            let ang = rng.f() * 2.0 * PI;
            let dx = js::sin(ang);
            let dz = js::cos(ang);
            for d in 1..=60 {
                let d = d as f64;
                if profundidad_agua(m, x + dx * d, z + dz * d) != 0.0 {
                    continue;
                }
                let sx = x + dx * (d - 3.0);
                let sz = z + dz * (d - 3.0);
                if profundidad_agua(m, sx, sz) > 1.2 {
                    return Inicio {
                        yaw: Some(ang),
                        dir: Some([dx, dz]),
                        ..Inicio::en(sx, altura_flote(m, sx, sz), sz)
                    };
                }
                break;
            }
        }
    }
    junto(m, rng, b)
}

/// Las hojas de la huella de un paso: el estado bajo `e` y los eventos bajo `v` (`hojasPaso`).
pub fn hojas_paso(e: &EstadoJugador, ev: &Eventos) -> Vec<String> {
    let mut h = huella(&e.valor(), "e");
    h.extend(huella(&ev.valor(), "v"));
    h
}

/// `recorridoSim(map, semilla, traza)`: una línea `paso <r> <i> <sha16>` por paso. Con traza devuelve en cambio la
/// traza: por cada paso, la línea `paso <r> <i>` y sus hojas (como `tests/data/trazas/sim_<mapId>.txt`).
pub fn recorrido(m: &mut dyn MapaFisico, semilla: u32, traza: bool) -> Vec<String> {
    let mut rng = Azar(Mulberry32::new(semilla));
    let b = blancos(m);
    let mut lineas = Vec::new();
    let mut trazas = Vec::new();
    for r in 0..CORRIDAS {
        let ini = inicio_recorrido(m, &mut rng, &b, r % 6);
        let yaw0 = rng.u(-PI, PI);
        let mut e = EstadoJugador::nuevo();
        e.x = ini.x;
        e.y = ini.y;
        e.z = ini.z;
        e.yaw = ini.yaw.unwrap_or(yaw0);
        e.equipped = ARMAS_RECORRIDO[r % 10].to_string();
        e.downed = Some(r % 9 == 8);
        e.shield = Some(if r % 3 == 0 { 50.0 } else { 0.0 });
        if ini.caida {
            e.state = ps::SKYDIVING;
            e.jump_start_altitude = ini.y;
        } else {
            e.on_ground = true;
        }
        let mut ev = Eventos::nuevos();
        let mut reloading = false;
        let mut held = 0u32;
        let (mut lx, mut lz) = (0.0, 0.0);
        let mut dir_mundo: Option<[f64; 2]> = None;
        let mut giro = 0.0;
        let mut pitch = 0.0;
        let mut restante = 0;
        let mut yaw = e.yaw;
        for i in 0..PASOS {
            if restante == 0 {
                restante = 5 + js::floor(rng.f() * 36.0) as i32;
                lx = PASOS_X[rng.indice(5)];
                lz = PASOS_X[rng.indice(5)];
                dir_mundo = None;
                held = 0;
                for (boton, p) in PROB {
                    if rng.f() < p {
                        held |= boton;
                    }
                }
                giro = (rng.f() - 0.5) * 0.12;
                pitch = (rng.f() - 0.5) * 2.4;
                if rng.f() < 0.08 {
                    e.is_healing = !e.is_healing;
                }
                if rng.f() < 0.05 {
                    reloading = !reloading;
                }
                if i == 0 && ini.dir.is_some() {
                    dir_mundo = ini.dir;
                    held |= bt::JUMP;
                }
            }
            let mut buttons = held;
            if rng.f() < 0.02 {
                buttons ^= bt::JUMP;
            }
            if rng.f() < 0.03 {
                buttons ^= bt::COVER;
            }
            if rng.f() < 0.01 {
                buttons ^= bt::PRONE;
            }
            if rng.f() < 0.05 {
                buttons ^= bt::CROUCH;
            }
            yaw += giro;
            let yaw_in = if rng.f() < 0.01 { f64::NAN } else { yaw };
            // adelante = (sen, cos) de la vista; derecha = (−cos, sen)
            let (move_x, move_z) = match dir_mundo {
                Some([dx, dz]) => (dx, dz),
                None => (
                    lz * js::sin(yaw) - lx * js::cos(yaw),
                    lz * js::cos(yaw) + lx * js::sin(yaw),
                ),
            };
            let entrada = Entrada {
                buttons: buttons as f64,
                move_x: Some(move_x),
                move_z: Some(move_z),
                yaw: Some(yaw_in),
                pitch: Some(pitch),
                equipped: Some(e.equipped.clone()),
            };
            paso_jugador(
                &mut e,
                &entrada,
                SIM_DT,
                m,
                &mut Opciones {
                    reloading,
                    ..Opciones::default()
                },
                &mut ev,
            );
            restante -= 1;
            assert!(
                ![ps::VEHICLE, ps::PLANE, ps::LOBBY, ps::DEAD].contains(&e.state),
                "recorrido: estado {} en {r} {i}",
                e.state
            );
            let hojas = hojas_paso(&e, &ev);
            lineas.push(format!("paso {r} {i} {}", &sha_lineas(&hojas)[..16]));
            if traza {
                trazas.push(format!("paso {r} {i}"));
                trazas.extend(hojas);
            }
        }
    }
    if traza {
        trazas
    } else {
        lineas
    }
}
