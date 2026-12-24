//! El barco del Carguero: `shared/map/scenarios/ship.js`. Sus choques, puertas, vidrios y escaleras salen del modelo
//! horneado (`datos.rs`); y = 0 es el mar y la proa va hacia −Z.

use super::datos::{
    SHIP_BOXES, SHIP_CYLINDERS, SHIP_DECK, SHIP_DOORS, SHIP_HATCHES, SHIP_PROFILE, SHIP_STAIRS,
    SHIP_WINDOWS,
};
use crate::espacial::{IndiceColisiones, Meta};
use crate::huella::Valor;
use cocora_math::js;

/// Vida de una puerta de acero.
pub const SHIP_DOOR_HP: f64 = 140.0;
/// Grueso (m) de la losa de la cubierta.
const DECK_THICK: f64 = 0.2;
/// Largo (m) de las franjas con que se arma la cubierta donde el casco se afila.
const STRIP: f64 = 1.0;

fn proa() -> f64 {
    SHIP_PROFILE[0][0]
}

fn popa() -> f64 {
    SHIP_PROFILE[SHIP_PROFILE.len() - 1][0]
}

/// `shipHalfWidthAt(z)`: medio ancho de la cubierta (0 fuera de la eslora).
pub fn medio_ancho(z: f64) -> f64 {
    if z < proa() || z > popa() {
        return 0.0;
    }
    for i in 1..SHIP_PROFILE.len() {
        let [z1, w1] = SHIP_PROFILE[i];
        if z > z1 {
            continue;
        }
        let [z0, w0] = SHIP_PROFILE[i - 1];
        // `(z1 - z0 || 1)`: 0 y NaN pasan a 1
        let dz = z1 - z0;
        let dz = if dz == 0.0 || dz.is_nan() { 1.0 } else { dz };
        return w0 + ((w1 - w0) * (z - z0)) / dz;
    }
    0.0
}

/// `inHatch(x, z)`: ¿cae en el hueco de una escotilla?
pub fn en_escotilla(x: f64, z: f64) -> bool {
    SHIP_HATCHES
        .iter()
        .any(|&[x0, z0, x1, z1]| x > x0 && x < x1 && z > z0 && z < z1)
}

/// `shipGround(terrainAt, seaY)(x, z, refY)`: sin `refY`, la cubierta (si cae en ella); con él, el terreno de abajo.
pub fn suelo_barco(
    terreno: impl Fn(f64, f64) -> f64,
    sea_y: f64,
    x: f64,
    z: f64,
    ref_y: Option<f64>,
) -> f64 {
    if ref_y.is_none() && js::abs(x) <= medio_ancho(z) + 1e-6 {
        sea_y + SHIP_DECK
    } else {
        terreno(x, z)
    }
}

/// `addDeck`: la losa de la cubierta, entera de costado a costado, partida alrededor de las escotillas y en franjas
/// en la proa.
fn cubierta(col: &mut IndiceColisiones, deck_y: f64) {
    let mut losa = |x0: f64, x1: f64, z0: f64, z1: f64| {
        col.agregar_caja(
            x0,
            x1,
            deck_y - DECK_THICK,
            deck_y,
            z0,
            z1,
            true,
            "ship_floor",
            None,
            false,
        );
    };
    let full_from = -38.0;
    let mut z = proa();
    while z < full_from {
        let w = js::max(medio_ancho(z), medio_ancho(js::min(full_from, z + STRIP)));
        match SHIP_HATCHES.iter().find(|h| z < h[3] && z + STRIP > h[1]) {
            None => losa(-w, w, z, z + STRIP),
            Some(h) => {
                losa(-w, h[0], z, z + STRIP);
                losa(h[2], w, z, z + STRIP);
                if z < h[1] {
                    losa(h[0], h[2], z, h[1]);
                }
            }
        }
        z += STRIP;
    }
    let w = medio_ancho(0.0);
    let mut z = full_from;
    for &[x0, z0, x1, z1] in &SHIP_HATCHES {
        if z1 <= full_from {
            continue;
        }
        if z0 > z {
            losa(-w, w, z, z0);
        }
        let desde = js::max(z, z0);
        losa(-w, x0, desde, z1);
        losa(x1, w, desde, z1);
        z = z1;
    }
    losa(-w, w, z, popa());
}

/// Una puerta del barco (`map.doors`).
#[derive(Clone, Debug, PartialEq)]
pub struct PuertaBarco {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub axis: &'static str,
    pub width: f64,
    pub height: f64,
    pub outward_sign: f64,
    pub hinge_max: bool,
    pub swing_sign: f64,
    pub style: &'static str,
    /// Índice de su caja en el índice de colisiones.
    pub collider: usize,
}

impl PuertaBarco {
    pub fn valor(&self, col: &IndiceColisiones) -> Valor {
        Valor::objeto([
            ("id", Valor::Texto(self.id.clone())),
            ("x", Valor::Num(self.x)),
            ("y", Valor::Num(self.y)),
            ("z", Valor::Num(self.z)),
            ("axis", Valor::Texto(self.axis.to_string())),
            ("width", Valor::Num(self.width)),
            ("height", Valor::Num(self.height)),
            ("depth", Valor::Num(0.22)),
            ("outwardSign", Valor::Num(self.outward_sign)),
            ("hingeMax", Valor::Bool(self.hinge_max)),
            ("swingSign", Valor::Num(self.swing_sign)),
            ("exactHinge", Valor::Bool(true)),
            ("style", Valor::Texto(self.style.to_string())),
            ("isBalcony", Valor::Bool(false)),
            ("isOpen", Valor::Bool(false)),
            ("hp", Valor::Num(SHIP_DOOR_HP)),
            ("maxHp", Valor::Num(SHIP_DOOR_HP)),
            ("destroyed", Valor::Bool(false)),
            ("collider", col.valor_colisionador(self.collider)),
        ])
    }
}

/// Un vidrio del barco (`map.windows`).
#[derive(Clone, Debug, PartialEq)]
pub struct VentanaBarco {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub axis: &'static str,
    pub width: f64,
    pub height: f64,
    pub collider: usize,
}

impl VentanaBarco {
    pub fn valor(&self, col: &IndiceColisiones) -> Valor {
        Valor::objeto([
            ("id", Valor::Texto(self.id.clone())),
            ("x", Valor::Num(self.x)),
            ("y", Valor::Num(self.y)),
            ("z", Valor::Num(self.z)),
            ("axis", Valor::Texto(self.axis.to_string())),
            ("width", Valor::Num(self.width)),
            ("height", Valor::Num(self.height)),
            ("depth", Valor::Num(0.04)),
            ("style", Valor::Texto("barco_vidrio".to_string())),
            ("broken", Valor::Bool(false)),
            ("collider", col.valor_colisionador(self.collider)),
        ])
    }
}

/// `addShip({ colliders }, seaY)`: la cubierta, las cajas y cilindros del modelo, las puertas y los vidrios.
pub fn poner_barco(
    col: &mut IndiceColisiones,
    sea_y: f64,
) -> (Vec<PuertaBarco>, Vec<VentanaBarco>) {
    let deck_y = sea_y + SHIP_DECK;
    cubierta(col, deck_y);
    for &([x0, y0, z0, x1, y1, z1], clase) in SHIP_BOXES.iter() {
        let piso = clase == 0;
        let muro = clase == 1;
        let baranda = clase == 2;
        let ancho = js::min(x1 - x0, z1 - z0);
        let top = piso || (!muro && !baranda && ancho >= 0.3);
        let minimapa = muro && y0 < SHIP_DECK + 0.1 && y1 > SHIP_DECK + 1.0;
        let sin_nav = (baranda && y1 - y0 > 0.15) || (piso && y1 - y0 < 0.06 && ancho < 0.45);
        let meta = if minimapa {
            Some(Valor::objeto([("minimap", Valor::Bool(true))]))
        } else if sin_nav {
            Some(Valor::objeto([("noNav", Valor::Bool(true))]))
        } else {
            None
        };
        let meta = meta.map(|v| col.nuevo_meta(Meta::Objeto(v)));
        let tag = if piso {
            "ship_floor"
        } else if muro {
            "ship_wall"
        } else if baranda {
            "railing"
        } else {
            "ship_prop"
        };
        col.agregar_caja(
            x0,
            x1,
            y0 + sea_y,
            y1 + sea_y,
            z0,
            z1,
            top,
            tag,
            meta,
            !piso,
        );
    }
    for &[x, z, r, y0, y1] in SHIP_CYLINDERS.iter() {
        col.agregar_cilindro(x, z, r, y0 + sea_y, y1 + sea_y, "ship_prop", None);
    }

    let mut puertas = Vec::new();
    for (i, p) in SHIP_DOORS.iter().enumerate() {
        let id = format!("door_{}", i + 1);
        let en_z = p.eje == "z";
        let cx = if en_z {
            p.x + (p.dir * p.width) / 2.0
        } else {
            p.x
        };
        let cz = if p.eje == "x" {
            p.z + (p.dir * p.width) / 2.0
        } else {
            p.z
        };
        let span = p.width / 2.0 - 0.02;
        let thin = 0.06;
        let (hx, hz) = if en_z { (span, thin) } else { (thin, span) };
        let py = p.y + sea_y;
        let meta = col.nuevo_meta(Meta::Puerta {
            door_id: id.clone(),
        });
        let collider = col.agregar_caja(
            cx - hx,
            cx + hx,
            py,
            py + p.height,
            cz - hz,
            cz + hz,
            false,
            "door",
            Some(meta),
            false,
        );
        // `Math.sign(x) || 1`: 0, −0 y NaN pasan a 1
        let out = if p.eje == "x" {
            let s = js::sign(p.x);
            if s == 0.0 || s.is_nan() {
                1.0
            } else {
                s
            }
        } else {
            1.0
        };
        puertas.push(PuertaBarco {
            id,
            x: cx,
            y: py,
            z: cz,
            axis: p.eje,
            width: p.width,
            height: p.height,
            outward_sign: out,
            hinge_max: p.dir < 0.0,
            swing_sign: if p.eje == "x" {
                p.dir * out
            } else {
                -p.dir * out
            },
            style: match p.tipo {
                "casco" => "barco_casco",
                "torre" => "barco_torre",
                otro => panic!("tipo de puerta desconocido: {otro}"),
            },
            collider,
        });
    }

    let mut ventanas = Vec::new();
    for (i, &[x0, y0, z0, x1, y1, z1]) in SHIP_WINDOWS.iter().enumerate() {
        let id = format!("win_{}", i + 1);
        let axis = if x1 - x0 > z1 - z0 { "z" } else { "x" };
        let t = 0.03;
        let (tx, tz) = if axis == "x" { (t, 0.0) } else { (0.0, t) };
        let meta = col.nuevo_meta(Meta::Ventana {
            window_id: id.clone(),
        });
        let collider = col.agregar_caja(
            x0 - tx,
            x1 + tx,
            y0 + sea_y,
            y1 + sea_y,
            z0 - tz,
            z1 + tz,
            false,
            "window",
            Some(meta),
            false,
        );
        ventanas.push(VentanaBarco {
            id,
            x: (x0 + x1) / 2.0,
            y: y0 + sea_y,
            z: (z0 + z1) / 2.0,
            axis,
            width: js::max(x1 - x0, z1 - z0),
            height: y1 - y0,
            collider,
        });
    }
    (puertas, ventanas)
}

/// `shipNavRamps(seaY)`: cada escalera como una rampa de cuatro esquinas, para la malla de los bots.
pub fn rampas(sea_y: f64) -> Vec<[[f64; 3]; 4]> {
    SHIP_STAIRS
        .iter()
        .map(|&[x0, z0, y0, x1, z1, y1, half]| {
            let len = js::hypot(&[x1 - x0, z1 - z0]);
            let ux = (x1 - x0) / len;
            let uz = (z1 - z0) / len;
            let rise = (y1 - y0) / len;
            let ext = 0.35;
            let w = half + 0.12;
            let fin = |x: f64, z: f64, y: f64, s: f64| {
                let sube = if s < 0.0 { 1.0 } else { 0.0 };
                [-1.0, 1.0].map(|k: f64| {
                    [
                        x + ux * ext * s - uz * w * k,
                        sea_y + y + rise * ext * s * sube,
                        z + uz * ext * s + ux * w * k,
                    ]
                })
            };
            let [a, b] = fin(x0, z0, y0, -1.0);
            let [c, d] = fin(x1, z1, y1, 1.0);
            [a, b, d, c]
        })
        .collect()
}
