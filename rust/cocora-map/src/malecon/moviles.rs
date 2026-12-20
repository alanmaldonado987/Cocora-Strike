//! Piezas que se mueven con el reloj de atracciones (`createMovingColliders` de
//! `shared/map/maleconMovingColliders.js`): en el Norte, las cabinas de la Luna del Río y los caballos y barras del
//! carrusel. Cada una se registra en el índice con su envolvente y `update` le cambia la forma sin moverla de celda,
//! como JS. El tablero levantado del puente (`leaf`) es de la Zona Sur.

use super::atracciones::pose_cabina;
use super::datos::{Carrusel, Ferris};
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
}

/// `createMovingColliders(colliders)` y lo que le agregan `addFerrisCabinMovers` y `addCarouselMovers`.
#[derive(Debug, Clone, Default)]
pub struct Moviles {
    ferris: Option<Ferris>,
    every: Vec<(usize, Pieza)>,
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

    /// `update(t, angle)`: pone cada pieza en el reloj `t` (sin tablero levantado, que es de la Zona Sur).
    pub fn update(&self, idx: &mut IndiceColisiones, t: f64) {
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
            };
            idx.colisionador_mut(*id).forma = Forma::Cilindro {
                x,
                z,
                r,
                min_y,
                max_y,
            };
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
            ("leaf", Valor::Arreglo(Vec::new())),
        ])
    }
}
