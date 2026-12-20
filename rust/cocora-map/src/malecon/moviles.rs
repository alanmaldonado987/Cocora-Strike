//! Piezas que se mueven con el reloj de atracciones (`createMovingColliders` de
//! `shared/map/maleconMovingColliders.js`): en el Norte, las cabinas de la Luna del Río y los caballos y barras del
//! carrusel. Cada una se registra en el índice con su envolvente y `update` le cambia la forma sin moverla de celda,
//! como JS. El tablero levantado del puente (`leaf`) es de la Zona Sur.

use super::atracciones::pose_cabina;
use super::corredor::{a_mundo, perfil_cz};
use super::datos::{Carrusel, Ferris};
use super::sur::datos::constantes_sur;
use super::sur::parque::{angulo_barco, hoja, movimiento, parque, pose_carro_choque, pose_silla};
use crate::espacial::{Forma, IndiceColisiones, Meta};
use crate::huella::Valor;
use cocora_math::js;
use std::f64::consts::PI;

/// `CAROUSEL_HORSES`.
const HORSES_COUNT: usize = 8;
const HORSES_RING_R: f64 = 2.85;
const HORSE_R: f64 = 0.5;
const HORSE_Y0: f64 = 0.95;
const HORSE_Y1: f64 = 2.25;
const POLE_R: f64 = 0.1;
const POLE_TOP: f64 = 3.85;

/// Cómo se pone una pieza en el reloj `t` (la clausura `pose` de JS).
#[derive(Debug, Clone)]
enum Pieza {
    /// Cabina `i` (1..24) de la rueda: radio `r` y alto `alto`.
    Cabina { i: usize, r: f64, alto: f64 },
    /// Caballo o barra del carrusel: gira `(lx, lz)` alrededor de `(cx, cz)` a `w` rad/s.
    Giro {
        cx: f64,
        cz: f64,
        lx: f64,
        lz: f64,
        w: f64,
        r: f64,
        min_y: f64,
        max_y: f64,
    },
    /// Carro chocón `k` del parque de la Zona Sur.
    Choque { k: usize },
    /// Silla voladora `i`.
    Silla { i: usize },
    /// Trozo del casco del barco en `(u, w)`, a `v` bajo el eje; `base` es `rCz + ship.off`.
    Barco {
        u: f64,
        v: f64,
        w: f64,
        cx: f64,
        base: f64,
        top: f64,
    },
}

/// Una caja del tablero levantado: a `d` de la bisagra y en `cz` del corredor.
#[derive(Debug, Clone, Copy)]
struct Hoja {
    hinge_cx: f64,
    d: f64,
    cz: f64,
}

/// `createMovingColliders(colliders)` y lo que le agregan `addSouthParkMovers`, `addBasculeLeafMovers`,
/// `addFerrisCabinMovers` y `addCarouselMovers`.
#[derive(Debug, Clone)]
pub struct Moviles {
    perfil: Vec<[f64; 2]>,
    ferris: Option<Ferris>,
    every: Vec<(usize, Pieza)>,
    leaf: Vec<(usize, Hoja)>,
    /// `leafAngle`: NaN hasta la primera vez.
    angulo_hoja: f64,
}

impl Default for Moviles {
    fn default() -> Self {
        Moviles {
            perfil: Vec::new(),
            ferris: None,
            every: Vec::new(),
            leaf: Vec::new(),
            angulo_hoja: f64::NAN,
        }
    }
}

/// `{ moving: { env: { x, z, r } }, ride, index }`.
fn meta(idx: &mut IndiceColisiones, ex: f64, ez: f64, er: f64, ride: &str, index: usize) -> usize {
    let env = Valor::objeto([
        ("x", Valor::Num(ex)),
        ("z", Valor::Num(ez)),
        ("r", Valor::Num(er)),
    ]);
    idx.nuevo_meta(Meta::Objeto(Valor::objeto([
        ("moving", Valor::objeto([("env", env)])),
        ("ride", Valor::Texto(ride.into())),
        ("index", Valor::Num(index as f64)),
    ])))
}

impl Moviles {
    /// `movers.addCylinder(ex, ez, er, tag, pose, extra)`.
    fn cilindro(
        &mut self,
        idx: &mut IndiceColisiones,
        env: (f64, f64, f64),
        ride: &str,
        index: usize,
        pieza: Pieza,
    ) {
        let (ex, ez, er) = env;
        let m = meta(idx, ex, ez, er, ride, index);
        let id = idx.agregar_cilindro(ex, ez, er, 0.0, 1.0, "malecon_moving", Some(m));
        self.every.push((id, pieza));
    }

    /// `addSouthParkMovers(movers, profile)`: carros chocones, sillas voladoras y barco del parque de la Zona Sur.
    pub fn agregar_parque(&mut self, idx: &mut IndiceColisiones, perfil: &[[f64; 2]]) {
        use movimiento::*;
        self.perfil = perfil.to_vec();
        let pk = parque();
        {
            let [cx0, cx1, off0, off1] = pk.bumper;
            let ccx = (cx0 + cx1) / 2.0;
            let coff = (off0 + off1) / 2.0;
            let (ex, ez) = a_mundo(ccx, perfil_cz(perfil, ccx) + coff);
            for k in 0..BUMPER_CARS {
                let r = 3.0 + (k % 3) as f64 * 1.8;
                let er = js::hypot(&[r * 1.6, r]) + BUMPER_CAR_RADIUS + 0.2;
                self.cilindro(idx, (ex, ez, er), "bumper_car", k, Pieza::Choque { k });
            }
        }
        {
            let [scx, soff, _] = pk.swings;
            let (ex, ez) = a_mundo(scx, perfil_cz(perfil, scx) + soff);
            let r = SWING_ARM + SWING_CHAIN * js::sin(SWING_TILT);
            for i in 0..SWING_SEATS {
                self.cilindro(idx, (ex, ez, r + 0.7), "swing_seat", i, Pieza::Silla { i });
            }
        }
        {
            let [scx, soff, len, sw, top] = pk.ship;
            let r_cz = perfil_cz(perfil, scx);
            let (ex, ez) = a_mundo(scx, r_cz + soff);
            let l2 = len / 2.0;
            let v = -top + 3.5;
            let mut n = 0;
            let mut u = -l2;
            while u <= l2 + 1e-6 {
                for w in [-sw / 4.0, sw / 4.0] {
                    let er = js::hypot(&[js::abs(u), v]) + 1.6;
                    let pieza = Pieza::Barco {
                        u,
                        v,
                        w,
                        cx: scx,
                        base: r_cz + soff,
                        top,
                    };
                    self.cilindro(idx, (ex, ez, er), "ship", n, pieza);
                    n += 1;
                }
                u += len / 6.0;
            }
        }
    }

    /// `addBasculeLeafMovers(movers, profile)`: cajas del tablero del levadizo que suben con el ángulo (apagadas abajo).
    pub fn agregar_hojas_levadizo(&mut self, idx: &mut IndiceColisiones, perfil: &[[f64; 2]]) {
        let s = constantes_sur();
        let Some(c) = s.canos.iter().find(|k| k.bascule) else {
            return;
        };
        let leaf_half = c.deck_half - c.frame;
        let hinge_cx = c.cx + leaf_half;
        let len = 2.0 * leaf_half;
        let max_a = s.ciclo.max_angle;
        let h = hoja::HALF;
        let st = hoja::STEP;
        let mut d = st / 2.0;
        while d <= len {
            let cx0 = hinge_cx - d;
            let r_cz = perfil_cz(perfil, cx0);
            let mut off = s.puente.parapet_outer + hoja::STEP_OFF / 2.0;
            while off <= s.bandas.west_walk_outer {
                let cz = r_cz + off;
                let (ax, az) = a_mundo(cx0, cz);
                let (bx, bz) = a_mundo(hinge_cx - d * js::cos(max_a), cz);
                let env = [
                    js::min(ax, bx) - h,
                    js::max(ax, bx) + h,
                    js::min(az, bz) - h,
                    js::max(az, bz) + h,
                ];
                let m = idx.nuevo_meta(Meta::Objeto(Valor::objeto([(
                    "moving",
                    Valor::objeto([(
                        "env",
                        Valor::objeto([
                            ("minX", Valor::Num(env[0])),
                            ("maxX", Valor::Num(env[1])),
                            ("minZ", Valor::Num(env[2])),
                            ("maxZ", Valor::Num(env[3])),
                        ]),
                    )]),
                )])));
                let id = idx.agregar_caja(
                    env[0],
                    env[1],
                    0.0,
                    1.0,
                    env[2],
                    env[3],
                    true,
                    "bascule_leaf",
                    Some(m),
                    false,
                );
                idx.colisionador_mut(id).enabled = false;
                self.leaf.push((id, Hoja { hinge_cx, d, cz }));
                off += hoja::STEP_OFF;
            }
            d += st;
        }
    }

    /// `addFerrisCabinMovers(movers, ferris, getFerrisCabinPose)` (con la rueda ya levantada).
    pub fn agregar_rueda(&mut self, idx: &mut IndiceColisiones, ferris: &Ferris) {
        if ferris.cabins.is_empty() {
            return;
        }
        let r = js::min(
            ferris.cabin_half_width.unwrap_or(0.9),
            ferris.cabin_half_depth.unwrap_or(0.72),
        ) + 0.1;
        let env = ferris.radius + r + 0.2;
        let alto = ferris.cabin_height.unwrap_or(2.2);
        let [px, _, pz] = ferris.pivot_world;
        for i in 1..=ferris.cabins.len() {
            self.cilindro(
                idx,
                (px, pz, env),
                "ferris_cabin",
                i,
                Pieza::Cabina { i, r, alto },
            );
        }
        self.ferris = Some(ferris.clone());
    }

    /// `addCarouselMovers(movers, carousel)`.
    pub fn agregar_carrusel(&mut self, idx: &mut IndiceColisiones, car: &Carrusel) {
        let [cx, _, cz] = car.center_world;
        let deck_y = car.deck_y.unwrap_or(0.56);
        let w = car.angular_speed;
        for k in 0..HORSES_COUNT {
            let a0 = (k as f64 / HORSES_COUNT as f64) * (PI * 2.0);
            let lx = js::cos(a0) * HORSES_RING_R;
            let lz = js::sin(a0) * HORSES_RING_R;
            let giro = |r, min_y, max_y| Pieza::Giro {
                cx,
                cz,
                lx,
                lz,
                w,
                r,
                min_y,
                max_y,
            };
            let env = HORSES_RING_R + HORSE_R + 0.1;
            self.cilindro(
                idx,
                (cx, cz, env),
                "carousel_horse",
                k,
                giro(HORSE_R, HORSE_Y0, HORSE_Y1),
            );
            let env = HORSES_RING_R + POLE_R + 0.1;
            self.cilindro(
                idx,
                (cx, cz, env),
                "carousel_pole",
                k,
                giro(POLE_R, deck_y, POLE_TOP),
            );
        }
    }

    /// `update(t, angle)`: pone cada pieza en el reloj `t`, y el tablero levantado solo cuando cambia su ángulo (rad).
    // (`!(… <= …)` a propósito: con NaN debe dar verdadero, como en JS)
    #[allow(clippy::neg_cmp_op_on_partial_ord)]
    pub fn update(&mut self, idx: &mut IndiceColisiones, t: f64, angulo: f64) {
        for (id, pieza) in &self.every {
            let (x, z, r, min_y, max_y) = match *pieza {
                Pieza::Cabina { i, r, alto } => {
                    let ferris = self.ferris.as_ref().expect("cabinas sin rueda");
                    let p = pose_cabina(ferris, i, t);
                    (p.x, p.z, r, p.floor_y, p.floor_y + alto)
                }
                Pieza::Giro {
                    cx,
                    cz,
                    lx,
                    lz,
                    w,
                    r,
                    min_y,
                    max_y,
                } => {
                    let th = t * w;
                    let c = js::cos(th);
                    let s = js::sin(th);
                    // rotation.y de three: (x, z) → (x·cos + z·sen, −x·sen + z·cos)
                    (cx + lx * c + lz * s, cz - lx * s + lz * c, r, min_y, max_y)
                }
                Pieza::Choque { k } => {
                    let p = pose_carro_choque(&self.perfil, k, t);
                    let r = movimiento::BUMPER_CAR_RADIUS;
                    (p.x, p.z, r, p.y - 0.05, p.y + movimiento::BUMPER_CAR_TOP)
                }
                Pieza::Silla { i } => {
                    let p = pose_silla(&self.perfil, i, t);
                    (p.x, p.z, 0.45, p.y - 0.75, p.y + 0.35)
                }
                Pieza::Barco {
                    u,
                    v,
                    w,
                    cx,
                    base,
                    top,
                } => {
                    let phi = angulo_barco(t);
                    let c = js::cos(phi);
                    let s = js::sin(phi);
                    let gx = u * c - v * s;
                    let gy = top + u * s + v * c;
                    let (x, z) = a_mundo(cx + gx, base + w);
                    (x, z, 1.4, gy - 1.5, gy + 1.5)
                }
            };
            idx.colisionador_mut(*id).forma = Forma::Cilindro {
                x,
                z,
                r,
                min_y,
                max_y,
            };
        }
        // (angulo_hoja NaN = sin colocar: la comparación con NaN da falso, de ahí el !(… <= …))
        if !self.leaf.is_empty() && !(js::abs(angulo - self.angulo_hoja) <= 1e-5) {
            self.angulo_hoja = angulo;
            let raised = angulo >= 0.02;
            let sin = js::sin(angulo);
            for (id, hj) in &self.leaf {
                let (x, z) = a_mundo(hj.hinge_cx - hj.d * js::cos(angulo), hj.cz);
                let top = hoja::HINGE_Y + hj.d * sin;
                let h = hoja::HALF;
                let col = idx.colisionador_mut(*id);
                col.enabled = raised;
                col.forma = Forma::Caja {
                    min_x: x - h,
                    max_x: x + h,
                    min_y: top - hoja::SLAB - hoja::STEP * sin,
                    max_y: top + 0.05,
                    min_z: z - h,
                    max_z: z + h,
                };
                col.walkable_top = angulo < hoja::WALKABLE_MAX;
            }
        }
    }

    /// La sección `movingColliders`: `{ every, leaf }` con el colisionador de cada pieza.
    pub fn valor(&self, idx: &IndiceColisiones) -> Valor {
        Valor::objeto([
            (
                "every",
                Valor::Arreglo(
                    self.every
                        .iter()
                        .map(|(id, _)| idx.valor_colisionador(*id))
                        .collect(),
                ),
            ),
            (
                "leaf",
                Valor::Arreglo(
                    self.leaf
                        .iter()
                        .map(|(id, _)| idx.valor_colisionador(*id))
                        .collect(),
                ),
            ),
        ])
    }
}
