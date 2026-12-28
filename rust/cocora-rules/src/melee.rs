//! Cuerpo a cuerpo (`shared/melee.js`): la cadena de tres golpes, los puños y el lanzamiento del arma blanca. La ranura
//! sigue siendo `fists`; lo que hay en la mano va en `weaponSkins.fists`: una variante (machete, cuchillos) o
//! `MELEE_HANDS`.

use crate::arma::{arma, Arma};
use crate::datos::{
    melee_throw as lanzar, MELEE_HANDS, PASOS_CADENA, PERFIL_HOJA, PERFIL_PUNOS, VENTANA_CADENA_MS,
};
use crate::rayos::V3;
use cocora_math::js;
use std::sync::LazyLock;

/// Un golpe de la cadena: daño sobre el base y espera (ms) hasta el siguiente.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Paso {
    pub mult: f64,
    pub recover_ms: f64,
}

/// `MeleeProfile`; `knockback` es la velocidad (m/s) con que el remate empuja.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Perfil {
    pub kind: &'static str,
    pub damage: f64,
    pub range: f64,
    pub headshot_mult: f64,
    pub knockback: f64,
    pub steps: [Paso; PASOS_CADENA],
}

/// `isUnarmed(skins)`: ¿va a puños?
pub fn a_punos(variante: Option<&str>) -> bool {
    variante == Some(MELEE_HANDS)
}

/// `meleeProfileOf(variant)`
pub fn perfil_de(variante: Option<&str>) -> &'static Perfil {
    if a_punos(variante) {
        &PERFIL_PUNOS
    } else {
        &PERFIL_HOJA
    }
}

/// El reloj de la cadena de quien golpea: `comboStep` y `comboAt`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Cadena {
    pub paso: Option<f64>,
    pub en: Option<f64>,
}

impl Cadena {
    /// El último paso y cuándo fue, si los dos valen (`Number.isInteger` y `Number.isFinite`).
    fn anterior(&self) -> Option<(f64, f64)> {
        let paso = self.paso.filter(|p| p.is_finite() && p.fract() == 0.0)?;
        Some((paso, self.en.filter(|t| t.is_finite())?))
    }

    /// `noteMeleeSwing(s, step, now)`: apunta el golpe dado.
    pub fn anotar(&mut self, paso: usize, ahora: f64) {
        self.paso = Some(paso as f64);
        self.en = Some(ahora);
    }
}

/// `nextComboStep(prevStep, prevAt, now)`: el paso del golpe que se da en `ahora`.
pub fn siguiente_paso(cadena: &Cadena, ahora: f64) -> usize {
    let Some((paso, en)) = cadena.anterior() else {
        return 0;
    };
    if paso < 0.0 || paso >= PASOS_CADENA as f64 - 1.0 || ahora - en > VENTANA_CADENA_MS {
        return 0;
    }
    paso as usize + 1
}

/// El golpe que toca (`meleeSwing`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Golpe {
    pub perfil: &'static Perfil,
    pub paso: usize,
    pub mult: f64,
    pub remate: bool,
    pub knockback: f64,
    pub recover_ms: f64,
    /// El arma con que se resuelve: alcance y daño del perfil, y de cadencia, la espera que dejó el golpe anterior.
    pub arma: &'static Arma,
}

/// `spec` de cada golpe, por perfil (hoja y puños) y por el paso anterior: son siempre los mismos seis.
static ARMAS_DEL_GOLPE: LazyLock<[[Arma; PASOS_CADENA]; 2]> = LazyLock::new(|| {
    let base = arma("fists").expect("WEAPONS.fists");
    [&PERFIL_HOJA, &PERFIL_PUNOS].map(|perfil| {
        perfil.steps.map(|anterior| Arma {
            damage: perfil.damage,
            range: perfil.range,
            headshot_mult: perfil.headshot_mult,
            fire_rate_ms: anterior.recover_ms,
            ..*base
        })
    })
});

/// `meleeSwing(variant, s, now)`
pub fn golpe(variante: Option<&str>, cadena: &Cadena, ahora: f64) -> Golpe {
    let perfil = perfil_de(variante);
    let paso = siguiente_paso(cadena, ahora);
    let previo = cadena.anterior().map_or(-1.0, |(p, _)| p);
    let espera = js::max(0.0, js::min(2.0, previo)) as usize;
    let remate = paso == PASOS_CADENA - 1;
    Golpe {
        perfil,
        paso,
        mult: perfil.steps[paso].mult,
        remate,
        knockback: if remate { perfil.knockback } else { 0.0 },
        recover_ms: perfil.steps[paso].recover_ms,
        arma: &ARMAS_DEL_GOLPE[usize::from(a_punos(variante))][espera],
    }
}

/// `thrownDamage(variant)`: el machete (`HEAVY_THROWN`) pesa más.
pub fn dano_lanzada(variante: Option<&str>) -> f64 {
    if variante == Some("cafetero") {
        lanzar::HEAVY_DAMAGE
    } else {
        lanzar::DAMAGE
    }
}

/// `thrownBladeVelocity(dir, pvx, pvz)`: velocidad de salida, más la mitad de la del que lanza.
pub fn velocidad_lanzada(dir: V3, pvx: f64, pvz: f64) -> V3 {
    let y = dir[1] + lanzar::LIFT;
    let largo = crate::o(js::hypot(&[dir[0], y, dir[2]]), 1.0);
    [
        (dir[0] / largo) * lanzar::SPEED + pvx * 0.5,
        (y / largo) * lanzar::SPEED,
        (dir[2] / largo) * lanzar::SPEED + pvz * 0.5,
    ]
}

/// `thrownBladeAt(b, t, out)`: dónde va el arma lanzada a los `t` segundos de salir.
pub fn lanzada_en(desde: V3, vel: V3, t: f64) -> V3 {
    [
        desde[0] + vel[0] * t,
        desde[1] + vel[1] * t - 0.5 * lanzar::GRAVITY * t * t,
        desde[2] + vel[2] * t,
    ]
}
