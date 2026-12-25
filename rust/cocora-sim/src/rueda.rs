//! El pasajero de la Luna del Río (`shared/map/ferrisRide.js`): su paseo (`startFerrisEnter`), que el servidor guarda
//! en `state.ridingAttraction`, y su paso dentro de la cabina (`stepFerrisRider`).

use crate::config_datos::ferris_ride;
use cocora_map::huella::Valor;
use cocora_map::malecon::atracciones::pose_cabina;
use cocora_map::malecon::datos::Ferris;
use cocora_math::js;

/// `clamp` de `ferrisRide.js`
fn acotar(v: f64, a: f64, b: f64) -> f64 {
    if v < a {
        a
    } else if v > b {
        b
    } else {
        v
    }
}

/// `slotSide(slot)`: de qué lado de la cabina va el puesto (`slot ? 1 : -1`).
pub(crate) fn lado_puesto(slot: f64) -> f64 {
    // `slot` es verdadero salvo 0, −0 y NaN
    if slot != 0.0 && !slot.is_nan() {
        1.0
    } else {
        -1.0
    }
}

/// El paseo de un pasajero de la rueda (`type: 'ferris'`), con las claves de `startFerrisEnter`.
#[derive(Clone, Debug, PartialEq)]
pub struct Paseo {
    pub cabin_index: f64,
    pub slot: f64,
    /// `'enter'`, `'in'` o `'exit'`
    pub phase: &'static str,
    pub since: f64,
    pub walk: f64,
    pub wx: f64,
    pub wy: f64,
    pub wz: f64,
    pub gy: f64,
    pub lx: f64,
    pub lz: f64,
    pub seated: bool,
}

impl Paseo {
    /// `startFerrisEnter(cabinIndex, slot, from, frontY, clock, frontDist)`; `from` es `(x, y, z)`.
    pub fn entrar(
        cabin_index: f64,
        slot: f64,
        from: (f64, f64, f64),
        front_y: f64,
        clock: f64,
        front_dist: f64,
    ) -> Self {
        Self {
            cabin_index,
            slot,
            phase: "enter",
            since: clock,
            walk: acotar(front_dist / 3.0, 0.3, 1.1),
            wx: from.0,
            wy: from.1,
            wz: from.2,
            gy: front_y,
            lx: lado_puesto(slot) * 0.28,
            lz: 0.1,
            seated: false,
        }
    }

    /// El paseo como objeto de JS.
    pub fn valor(&self) -> Valor {
        let n = Valor::Num;
        Valor::objeto([
            ("type", Valor::Texto("ferris".to_string())),
            ("cabinIndex", n(self.cabin_index)),
            ("slot", n(self.slot)),
            ("phase", Valor::Texto(self.phase.to_string())),
            ("since", n(self.since)),
            ("walk", n(self.walk)),
            ("wx", n(self.wx)),
            ("wy", n(self.wy)),
            ("wz", n(self.wz)),
            ("gy", n(self.gy)),
            ("lx", n(self.lx)),
            ("lz", n(self.lz)),
            ("seated", Valor::Bool(self.seated)),
        ])
    }
}

/// `stepFerrisRider(ride, wishX, wishZ, toggleSeat, dt, rotY)`: un paso dentro de la cabina (andar entre sus paredes,
/// sentarse o levantarse). Mueve solo `lx` y `lz`; devuelve la velocidad respecto a la cabina en el mundo
/// `(vx, vz, speed)`.
pub fn paso_pasajero_rueda(
    p: &mut Paseo,
    wish_x: f64,
    wish_z: f64,
    sentarse: bool,
    dt: f64,
    rot_y: f64,
) -> (f64, f64, f64) {
    if sentarse {
        p.seated = !p.seated;
    }
    let c = js::cos(rot_y);
    let s = js::sin(rot_y);
    let x0 = p.lx;
    let z0 = p.lz;
    if p.seated {
        let dx = lado_puesto(p.slot) * ferris_ride::SEAT_X - x0;
        let dz = ferris_ride::SEAT_Z - z0;
        let d = js::hypot(&[dx, dz]);
        let k = if d > 1e-6 {
            js::min(1.0, (ferris_ride::SIT_SPEED * dt) / d)
        } else {
            0.0
        };
        p.lx += dx * k;
        p.lz += dz * k;
        return (0.0, 0.0, 0.0);
    }
    let m = ferris_ride::WALK_SPEED * dt;
    p.lx = acotar(
        x0 + (wish_x * c - wish_z * s) * m,
        -ferris_ride::LIM_X,
        ferris_ride::LIM_X,
    );
    let z = z0 + (wish_x * s + wish_z * c) * m;
    // Recién levantado de la banca: sale de ella hacia el centro
    p.lz = if z0 < ferris_ride::MIN_Z {
        js::min(ferris_ride::MIN_Z, js::max(z, z0 + m))
    } else {
        acotar(z, ferris_ride::MIN_Z, ferris_ride::MAX_Z)
    };
    let dx = (p.lx - x0) / dt;
    let dz = (p.lz - z0) / dt;
    (dx * c + dz * s, -dx * s + dz * c, js::hypot(&[dx, dz]))
}

/// `FERRIS_BOARD_RISE`: cuánto puede estar el piso de una cabina sobre su punto más bajo para subirse o bajarse.
const FERRIS_BOARD_RISE: f64 = 0.3;

/// `smooth(u)`
fn suave(u: f64) -> f64 {
    let t = acotar(u, 0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// `mix(a, b, u)`
fn mezclar(a: f64, b: f64, u: f64) -> f64 {
    a + (b - a) * u
}

/// `ferrisCabinBoardable(ferris, cabinIndex, elapsedSec)`: la cabina está abajo, sobre la losa.
pub fn cabina_abajo(f: &Ferris, cabina: usize, reloj: f64) -> bool {
    let pose = pose_cabina(f, cabina, reloj);
    let mas_bajo = f.pivot_world[1] - f.radius + f.cabin_floor_offset_y;
    pose.floor_y - mas_bajo <= FERRIS_BOARD_RISE
}

/// `ferrisLocalToWorld(ferris, pose, lx, lz)`; `centro` es el `(x, z)` de la pose.
pub fn de_cabina_a_mundo(f: &Ferris, centro: (f64, f64), lx: f64, lz: f64) -> (f64, f64) {
    let c = js::cos(f.corridor_rot_y);
    let s = js::sin(f.corridor_rot_y);
    (centro.0 + lx * c + lz * s, centro.1 - lx * s + lz * c)
}

/// `ferrisWorldToLocal(ferris, pose, x, z)`: `(lx, lz)`.
pub fn de_mundo_a_cabina(f: &Ferris, centro: (f64, f64), x: f64, z: f64) -> (f64, f64) {
    let c = js::cos(f.corridor_rot_y);
    let s = js::sin(f.corridor_rot_y);
    let dx = x - centro.0;
    let dz = z - centro.1;
    (dx * c - dz * s, dx * s + dz * c)
}

/// `ferrisDoorInReach(ferris, pose, x, z)`: del lado de la puerta y a su alcance.
pub fn puerta_al_alcance(f: &Ferris, centro: (f64, f64), x: f64, z: f64) -> bool {
    let (lx, lz) = de_mundo_a_cabina(f, centro, x, z);
    lz > 0.6
        && lz < ferris_ride::RAIL_Z
        && js::hypot(&[lx, lz - ferris_ride::HAND_Z]) <= ferris_ride::REACH
}

impl Paseo {
    /// `startFerrisExit(ride, clock, to)`: empieza a bajar hacia `(x, y, z)`, en la losa.
    pub fn salir(&mut self, reloj: f64, (x, y, z): (f64, f64, f64)) {
        self.phase = "exit";
        self.since = reloj;
        self.wx = x;
        self.wz = z;
        self.gy = y;
        self.seated = false;
    }

    /// `ferrisPhaseSec(ride)`: cuánto dura el tramo de subir o de bajar.
    fn duracion(&self) -> f64 {
        match self.phase {
            "enter" => {
                self.walk + ferris_ride::OPEN_SEC + ferris_ride::IN_SEC + ferris_ride::CLOSE_SEC
            }
            "exit" => ferris_ride::EXIT_OPEN_SEC + ferris_ride::EXIT_OUT_SEC,
            _ => f64::INFINITY,
        }
    }

    /// `ferrisRiderWorld(ferris, ride, clock)`: dónde va el pasajero y si ya terminó de bajar. Con la subida terminada
    /// pasa a `'in'`.
    pub fn en_el_mundo(&mut self, f: &Ferris, reloj: f64) -> ([f64; 3], bool) {
        use ferris_ride::{BACK_Z, EXIT_OPEN_SEC, EXIT_OUT_SEC, HAND_Z, IN_SEC, OPEN_SEC};
        let pose = pose_cabina(f, self.cabin_index as usize, reloj);
        let centro = (pose.x, pose.z);
        let t = reloj - self.since;
        if self.phase == "enter" && t >= self.duracion() {
            self.phase = "in";
        }
        match self.phase {
            "enter" => {
                if t < self.walk {
                    let u = suave(t / self.walk);
                    let (x, z) = de_cabina_a_mundo(f, centro, 0.0, HAND_Z);
                    let en = [
                        mezclar(self.wx, x, u),
                        mezclar(self.wy, self.gy, u),
                        mezclar(self.wz, z, u),
                    ];
                    return (en, false);
                }
                let atras = suave((t - self.walk) / (OPEN_SEC * 0.8));
                let entra = suave((t - self.walk - OPEN_SEC) / IN_SEC);
                let lz = mezclar(mezclar(HAND_Z, BACK_Z, atras), self.lz, entra);
                let lx = self.lx * suave((entra - 0.6) / 0.4);
                let (x, z) = de_cabina_a_mundo(f, centro, lx, lz);
                // El escalón del piso de la cabina, justo en el umbral
                let y = mezclar(self.gy, pose.rider_y, suave((1.0 - lz) / 0.4));
                ([x, y, z], false)
            }
            "exit" => {
                let al_centro = suave(t / EXIT_OPEN_SEC);
                let sale = suave((t - EXIT_OPEN_SEC) / EXIT_OUT_SEC);
                let (lx, lz) = (
                    self.lx * (1.0 - al_centro),
                    mezclar(self.lz, 0.1, al_centro),
                );
                let (x, z) = de_cabina_a_mundo(f, centro, lx, lz);
                let en = [
                    mezclar(x, self.wx, sale),
                    mezclar(pose.rider_y, self.gy, suave((sale - 0.3) / 0.4)),
                    mezclar(z, self.wz, sale),
                ];
                (en, t >= EXIT_OPEN_SEC + EXIT_OUT_SEC)
            }
            _ => {
                let (x, z) = de_cabina_a_mundo(f, centro, self.lx, self.lz);
                ([x, pose.rider_y, z], false)
            }
        }
    }
}
