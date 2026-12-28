//! Recorrido con semilla de los vehículos y la Luna del Río: `recorridoVehiculos` de
//! `tools/rust/recorridoVehiculos.mjs`, con las mismas llamadas al generador en el mismo orden. Conducción: una corrida
//! de `PASOS_CONDUCCION` pasos de `stepVehicle` por cada tipo de `VEHICLE_TYPES`, con y sin conductor. Jugador:
//! `CORRIDAS_JUGADOR` corridas de `PASOS_JUGADOR` pasos de `stepPlayer` al volante, de pasajero, a pie junto a carros
//! parados y en la rueda. Cada paso da `<cabeza> <i> <sha16>` de su huella y cada corrida una línea con el SHA de las de
//! sus pasos; la traza va paso a paso. Si cambias uno, cambia el otro.

use crate::colision::profundidad_agua;
use crate::config_datos::{player_input_buttons as bt, player_state as ps, SIM_DT, TIPOS_VEHICULO};
use crate::estado::{Entrada, EstadoJugador, Eventos, Opciones};
use crate::jugador::paso_jugador;
use crate::mapa::MapaFisico;
use crate::recorrido::{area, hojas_paso, Azar};
use crate::rueda::Paseo;
use crate::salto::obstaculo_saltable;
use crate::vehiculo::{paso_vehiculo, EstadoVehiculo, EventosVehiculo, TipoVehiculo};
use cocora_map::huella::{huella, sha_lineas};
use cocora_math::{js, Mulberry32};
use std::f64::consts::PI;

/// `SEMILLA_VEHICULOS`: semilla de los vectores, de `cargo test` y de `sim_vehiculos_huella` del WASM.
pub const SEMILLA_VEHICULOS: u32 = 20261308;
/// `PASOS_CONDUCCION`
pub const PASOS_CONDUCCION: usize = 200;
/// `CORRIDAS_JUGADOR` y `PASOS_JUGADOR`
pub const CORRIDAS_JUGADOR: usize = 40;
pub const PASOS_JUGADOR: usize = 250;
/// `fases`: la fase del paseo en la rueda (en el Malecón)
const FASES: [&str; 10] = [
    "in", "in", "in", "in", "in", "in", "in", "enter", "exit", "exit",
];

/// `hojasVehiculo(veh, ev)`: el vehículo bajo `c` y sus eventos bajo `w`.
pub fn hojas_vehiculo(v: &EstadoVehiculo, ev: &EventosVehiculo) -> Vec<String> {
    let mut h = huella(&v.valor(), "c");
    h.extend(huella(&ev.valor(), "w"));
    h
}

/// Las líneas (o la traza) que va escribiendo el recorrido.
struct Salida {
    lineas: Vec<String>,
    trazas: Vec<String>,
    traza: bool,
    /// Las líneas de los pasos de la corrida en curso
    pasos: Vec<String>,
}

impl Salida {
    /// El paso `<cabeza> <sha16>` de la corrida y, con traza, `<cabeza>` y las hojas.
    fn paso(&mut self, cabeza: String, hojas: Vec<String>) {
        self.pasos
            .push(format!("{cabeza} {}", &sha_lineas(&hojas)[..16]));
        if self.traza {
            self.trazas.push(cabeza);
            self.trazas.extend(hojas);
        }
    }

    /// Cierra la corrida: la línea `<cabeza> <sha16>` con el SHA de las líneas de sus pasos.
    fn corrida(&mut self, cabeza: String) {
        let sha = sha_lineas(&self.pasos);
        self.lineas.push(format!("{cabeza} {}", &sha[..16]));
        self.pasos.clear();
    }
}

/// `conduccion(map, rng, …)`: una corrida por tipo. Según `r % 5`, empieza en un punto al azar, en agua honda si la
/// hay (1) o en reversa con rumbo ±π (2); los helicópteros, con el rotor en marcha, y el que cae en `r % 5 == 3` en la
/// esquina del área y a 2 m del techo de vuelo.
// (`!(… > 1.2)` a propósito: con NaN debe seguir buscando, como en JS)
#[allow(clippy::neg_cmp_op_on_partial_ord)]
fn conduccion(m: &mut dyn MapaFisico, rng: &mut Azar, s: &mut Salida) {
    let a = area(m);
    let mut ev = EventosVehiculo::default();
    for (r, t) in TIPOS_VEHICULO.iter().enumerate() {
        let vuela = t.flight.is_some();
        let mut x = rng.u(a[0], a[1]);
        let mut z = rng.u(a[2], a[3]);
        if r % 5 == 1 {
            let mut k = 0;
            while k < 60 && !(profundidad_agua(m, x, z) > 1.2) {
                x = rng.u(a[0], a[1]);
                z = rng.u(a[2], a[3]);
                k += 1;
            }
        }
        let alto = vuela && r % 5 == 3;
        if alto {
            x = a[1];
            z = a[3];
        }
        let reversa = r % 5 == 2;
        let heading = if reversa {
            if rng.f() < 0.5 {
                PI
            } else {
                -PI
            }
        } else {
            rng.u(-PI, PI)
        };
        let suelo = m.suelo(x, z, None);
        let mut v = EstadoVehiculo::nuevo(t.id, x, suelo, z, heading);
        if reversa {
            v.vx = -js::sin(heading) * 8.0;
            v.vz = -js::cos(heading) * 8.0;
            v.speed = -8.0;
        }
        if vuela {
            v.rotor = 1.0;
        }
        if let (true, Some(f)) = (alto, &t.flight) {
            v.y = m.terreno(x, z) + f.ceiling - 2.0;
        }
        let mut restante = 0;
        let mut conductor = true;
        let (mut mx, mut mz) = (0.0, 0.0);
        let mut held = 0u32;
        for i in 0..PASOS_CONDUCCION {
            if restante == 0 {
                restante = 5 + js::floor(rng.f() * 36.0) as i32;
                conductor = rng.f() >= 0.2;
                mx = rng.u(-1.0, 1.0);
                mz = if reversa && i == 0 {
                    -1.0
                } else {
                    rng.u(-1.0, 1.0)
                };
                held = 0;
                if rng.f() < if vuela { 0.5 } else { 0.15 } {
                    held |= bt::JUMP;
                }
                if rng.f() < 0.3 {
                    held |= bt::SPRINT;
                }
                if vuela && rng.f() < 0.3 {
                    held |= bt::CROUCH;
                }
            }
            let entrada = conductor.then(|| {
                let mut e = Entrada {
                    buttons: held as f64,
                    move_x: Some(mx),
                    move_z: Some(mz),
                    ..Entrada::default()
                };
                // `delete input[...]`: un `buttons` ausente se lee como 0 (`?? 0`)
                if rng.f() < 0.02 {
                    match rng.indice(3) {
                        0 => e.move_x = None,
                        1 => e.move_z = None,
                        _ => e.buttons = 0.0,
                    }
                }
                e
            });
            paso_vehiculo(&mut v, entrada.as_ref(), SIM_DT, m, &mut ev);
            restante -= 1;
            s.paso(format!("conduce {} {i}", t.id), hojas_vehiculo(&v, &ev));
        }
        s.corrida(format!("conduce {}", t.id));
    }
}

/// `TIERRA`: los tipos sin `flight`, en su orden.
fn tierra() -> Vec<&'static TipoVehiculo> {
    TIPOS_VEHICULO
        .iter()
        .filter(|t| t.flight.is_none())
        .collect()
}

/// `carroAlLado(map, rng, a)`: un carro parado al lado del jugador, que lo mira de costado a través de la carrocería.
struct CarroAlLado {
    veh: EstadoVehiculo,
    x: f64,
    z: f64,
    dir: [f64; 2],
}

fn carro_al_lado(m: &mut dyn MapaFisico, rng: &mut Azar, a: &[f64; 4]) -> CarroAlLado {
    let tipos = tierra();
    let t = tipos[rng.indice(tipos.len())];
    let cx = rng.u(a[0], a[1]);
    let cz = rng.u(a[2], a[3]);
    let h = rng.u(-PI, PI);
    let suelo = m.suelo(cx, cz, None);
    let veh = EstadoVehiculo::nuevo(t.id, cx, suelo, cz, h);
    // Costado del carro: izquierda (cos h, −sin h) o derecha, a lo largo del eje ±30 % del largo
    let lado = if rng.f() < 0.5 { 1.0 } else { -1.0 };
    let sx = js::cos(h) * lado;
    let sz = -js::sin(h) * lado;
    let sep = t.width / 2.0 + rng.u(0.45, 1.05);
    let along = rng.u(-0.3, 0.3) * t.length;
    CarroAlLado {
        veh,
        x: cx + sx * sep + js::sin(h) * along,
        z: cz + sz * sep + js::cos(h) * along,
        dir: [-sx, -sz],
    }
}

/// `jugador(map, rng, …)`: las corridas de `stepPlayer`, según `r % 4`: 0 al volante; 1 al volante con un pasajero en
/// el asiento 1; 2 a pie junto a 1–3 carros parados, saltando hacia el primero; 3 en la Luna del Río.
fn jugador(m: &mut dyn MapaFisico, rng: &mut Azar, s: &mut Salida) {
    let a = area(m);
    let con_rueda = m.giro_corredor_rueda().is_some();
    for r in 0..CORRIDAS_JUGADOR {
        let clase = r % 4;
        let mut x = rng.u(a[0], a[1]);
        let mut z = rng.u(a[2], a[3]);
        let yaw0 = rng.u(-PI, PI);
        let mut e = EstadoJugador::nuevo();
        e.x = x;
        e.y = m.suelo(x, z, None);
        e.z = z;
        e.yaw = yaw0;
        e.on_ground = true;
        let mut ev = Eventos::nuevos();
        let mut veh: Option<EstadoVehiculo> = None;
        let mut pas: Option<EstadoJugador> = None;
        let mut ev_pas = Eventos::nuevos();
        let mut parados: Vec<EstadoVehiculo> = Vec::new();
        let mut dir: Option<[f64; 2]> = None;
        if clase == 0 || clase == 1 {
            let tipos = tierra();
            let t = tipos[rng.indice(tipos.len())];
            let mut v = EstadoVehiculo::nuevo(t.id, x, e.y, z, yaw0);
            v.id = Some(format!("v{r}"));
            e.state = ps::VEHICLE;
            e.vehicle_id = v.id.clone();
            e.seat = 0.0;
            if clase == 1 {
                let mut p = EstadoJugador::nuevo();
                (p.x, p.y, p.z, p.yaw) = (x, e.y, z, yaw0);
                p.state = ps::VEHICLE;
                p.vehicle_id = v.id.clone();
                p.seat = 1.0;
                pas = Some(p);
            }
            veh = Some(v);
        } else if clase == 2 {
            // Hasta 10 intentos de quedar frente a un capó que se pueda saltar (si no, el último)
            let mut c = carro_al_lado(m, rng, &a);
            let n = 1 + rng.indice(3);
            for _ in 1..n {
                let mut otro = carro_al_lado(m, rng, &a).veh;
                otro.x = c.veh.x + rng.u(-6.0, 6.0);
                otro.z = c.veh.z + rng.u(-6.0, 6.0);
                parados.push(otro);
            }
            let mut k = 1;
            while k < 10 && !frente_a_capo(m, &c, &parados) {
                c = carro_al_lado(m, rng, &a);
                k += 1;
            }
            parados.insert(0, c.veh);
            for (k, v) in parados.iter_mut().enumerate() {
                v.id = Some(format!("c{r}_{k}"));
                if rng.f() < 0.2 {
                    if rng.f() < 0.5 {
                        v.burnt = Some(true);
                    } else {
                        v.destroyed_at = Some(1.0);
                    }
                }
            }
            // Uno de cada tres va rodando justo en el límite para saltarlo (`HOOD_MAX_SPEED`, 1,5 m/s)
            if rng.f() < 1.0 / 3.0 {
                let s = rng.u(1.49, 1.51);
                let h = parados[0].heading;
                parados[0].vx = js::sin(h) * s;
                parados[0].vz = js::cos(h) * s;
            }
            x = c.x;
            z = c.z;
            e.x = x;
            e.y = m.suelo(x, z, None);
            e.z = z;
            dir = Some(c.dir);
            e.yaw = js::atan2(c.dir[0], c.dir[1]);
        } else {
            let cabina = rng.indice(16) as f64;
            let slot = if rng.f() < 0.5 { 0.0 } else { 1.0 };
            let mut ride = Paseo::entrar(cabina, slot, (x, e.y, z), e.y, 0.0, rng.u(0.0, 4.0));
            ride.phase = if con_rueda {
                FASES[rng.indice(FASES.len())]
            } else {
                "in"
            };
            ride.seated = rng.f() < 0.3;
            ride.lx = rng.u(-0.6, 0.6);
            ride.lz = rng.u(-0.4, 0.4);
            e.riding_attraction = Some(ride);
            e.vx = rng.u(-2.0, 2.0);
            e.vz = rng.u(-2.0, 2.0);
        }
        let mut restante = 0;
        let (mut mx, mut mz) = (0.0, 0.0);
        let mut held = 0u32;
        let (mut giro, mut pitch) = (0.0, 0.0);
        let mut yaw = e.yaw;
        for i in 0..PASOS_JUGADOR {
            if restante == 0 {
                restante = 5 + js::floor(rng.f() * 36.0) as i32;
                mx = rng.u(-1.5, 1.5);
                mz = rng.u(-1.5, 1.5);
                held = 0;
                for (boton, p) in [
                    (bt::JUMP, 0.15),
                    (bt::SPRINT, 0.3),
                    (bt::CROUCH, 0.15),
                    (bt::COVER, 0.2),
                    (bt::ADS, 0.2),
                ] {
                    if rng.f() < p {
                        held |= boton;
                    }
                }
                giro = (rng.f() - 0.5) * 0.12;
                pitch = (rng.f() - 0.5) * 2.4;
                // Junto a los carros arranca saltando hacia el primero
                if i == 0 && dir.is_some() {
                    held |= bt::JUMP;
                }
            }
            let mut buttons = held;
            if rng.f() < 0.05 {
                buttons ^= bt::JUMP;
            }
            yaw += giro;
            let (move_x, move_z) = match dir {
                Some(d) if i == 0 => (d[0], d[1]),
                _ => (if rng.f() < 0.03 { f64::NAN } else { mx }, mz),
            };
            let entrada = Entrada {
                buttons: buttons as f64,
                move_x: Some(move_x),
                move_z: Some(move_z),
                yaw: Some(yaw),
                pitch: Some(pitch),
                equipped: Some(e.equipped.clone()),
            };
            paso_jugador(
                &mut e,
                &entrada,
                SIM_DT,
                m,
                &mut Opciones {
                    reloading: false,
                    vehiculo: veh.as_mut(),
                    vehiculos_saltables: (clase == 2).then_some(parados.as_slice()),
                },
                &mut ev,
            );
            let mut hojas = hojas_paso(&e, &ev);
            if let Some(p) = pas.as_mut() {
                let entrada_pas = Entrada {
                    buttons: (held ^ bt::JUMP) as f64,
                    move_x: Some(-mx),
                    move_z: Some(-mz),
                    yaw: Some(-yaw),
                    pitch: Some(pitch),
                    equipped: Some(p.equipped.clone()),
                };
                paso_jugador(
                    p,
                    &entrada_pas,
                    SIM_DT,
                    m,
                    &mut Opciones {
                        vehiculo: veh.as_mut(),
                        ..Opciones::default()
                    },
                    &mut ev_pas,
                );
                hojas.extend(huella(&p.valor(), "p"));
                hojas.extend(huella(&ev_pas.valor(), "q"));
            }
            if let Some(v) = &veh {
                hojas.extend(huella(&v.valor(), "c"));
            }
            restante -= 1;
            s.paso(format!("jugador {r} {i}"), hojas);
        }
        s.corrida(format!("jugador {r}"));
    }
}

/// `frente(c)?.kind === 'hood'`: ¿desde donde queda el jugador se salta el capó de algún carro de la lista
/// (`[c.veh, ...parados]`)?
fn frente_a_capo(m: &mut dyn MapaFisico, c: &CarroAlLado, parados: &[EstadoVehiculo]) -> bool {
    let lista: Vec<EstadoVehiculo> = std::iter::once(c.veh.clone())
        .chain(parados.iter().cloned())
        .collect();
    let y = m.suelo(c.x, c.z, None);
    let yaw = js::atan2(c.dir[0], c.dir[1]);
    obstaculo_saltable(m, c.x, y, c.z, yaw, Some(&lista)).is_some_and(|v| v.kind == "hood")
}

/// `recorridoVehiculos(map, semilla, traza)`: una línea por paso; con traza devuelve en cambio la traza (como
/// `tests/data/trazas/sim_veh_<mapId>.txt`).
pub fn recorrido_vehiculos(m: &mut dyn MapaFisico, semilla: u32, traza: bool) -> Vec<String> {
    let mut rng = Azar(Mulberry32::new(semilla));
    let mut s = Salida {
        lineas: Vec::new(),
        trazas: Vec::new(),
        traza,
        pasos: Vec::new(),
    };
    conduccion(m, &mut rng, &mut s);
    jugador(m, &mut rng, &mut s);
    if traza {
        s.trazas
    } else {
        s.lineas
    }
}
