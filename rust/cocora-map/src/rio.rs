//! Cauce del río Quindío y la laguna del sur: `getRiverCenterWorldX`, `getWaterChannelAt` y `getWaterProfileAt` de
//! `shared/math.js`, y `pinchRiverHalfWidth` de `shared/map/bridges.js`. Pruebas: `tests/rio_paridad.rs`.

use crate::valle_datos::{LAGUNA, RIVER_PINCHES};
use cocora_math::js;
use cocora_math::noise::smoothstep;

/// Corte del cauce a la altura `z` (`getWaterChannelAt`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Canal {
    pub center_x: f64,
    pub half_width: f64,
    pub lagoon_factor: f64,
    pub active: bool,
}

/// Perfil del agua en un punto (`getWaterProfileAt`). `dist_from_edge` es 999 donde no hay agua.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PerfilAgua {
    pub center_x: f64,
    pub half_width: f64,
    pub lagoon_factor: f64,
    pub active: bool,
    pub dist_center: f64,
    pub dist_from_edge: f64,
}

/// `getRiverCenterWorldX(wz)`: X del centro del cauce (meandros).
pub fn river_center_x(wz: f64) -> f64 {
    -48.0 + js::sin(wz * 0.012) * 38.0 + js::cos(wz * 0.006) * 18.0 + wz * 0.07
}

/// `pinchRiverHalfWidth(wz, halfWidth)`: semiancho con los angostamientos de los puentes.
pub fn pinch_river_half_width(wz: f64, half_width: f64) -> f64 {
    let mut hw = half_width;
    for p in &RIVER_PINCHES {
        let d = js::abs(wz - p.z);
        if d >= p.reach || p.half_width >= hw {
            continue;
        }
        let t = js::max(0.0, js::min(1.0, (d - 5.0) / (p.reach - 5.0)));
        let w = 1.0 - t * t * (3.0 - 2.0 * t);
        hw = hw + (p.half_width - hw) * w;
    }
    hw
}

/// `getWaterChannelAt(wz)`
pub fn water_channel_at(wz: f64) -> Canal {
    let center_x = river_center_x(wz);
    let base_half_w = 10.4 + js::sin(wz * 0.024) * 0.65;
    let l = LAGUNA;

    if wz <= l.mouth_start_z {
        return Canal {
            center_x,
            half_width: pinch_river_half_width(wz, base_half_w),
            lagoon_factor: 0.0,
            active: true,
        };
    }
    if wz >= l.end_z + 6.0 {
        return Canal {
            center_x,
            half_width: 0.0,
            lagoon_factor: 0.0,
            active: false,
        };
    }

    let open_t = if wz <= l.center_z {
        smoothstep((wz - l.mouth_start_z) / (l.center_z - l.mouth_start_z))
    } else {
        let u = js::max(
            0.0,
            js::min(1.0, (wz - l.center_z) / (l.end_z - l.center_z)),
        );
        js::sqrt(js::max(0.0, 1.0 - u * u)) * smoothstep(1.0 - js::max(0.0, (u - 0.82) / 0.18))
    };

    let organic_shore = 1.0 + 0.065 * js::sin(wz * 0.085 + 0.7) + 0.045 * js::cos(wz * 0.15 - 0.4);
    let lagoon_half_w = l.radius_x * organic_shore;

    let half_width = if wz <= l.center_z {
        base_half_w + (lagoon_half_w - base_half_w) * open_t
    } else {
        let close_tail = smoothstep(1.0 - js::max(0.0, (wz - (l.end_z - 8.0)) / 10.0));
        let mut hw = js::max(base_half_w * close_tail * 0.65, lagoon_half_w * open_t);
        if wz > l.end_z {
            hw *= smoothstep(1.0 - (wz - l.end_z) / 6.0);
        }
        hw
    };

    Canal {
        center_x,
        half_width,
        lagoon_factor: open_t,
        active: half_width > 0.25,
    }
}

/// `getWaterProfileAt(wx, wz)`
pub fn water_profile_at(wx: f64, wz: f64) -> PerfilAgua {
    let ch = water_channel_at(wz);
    let asym_offset = ch.lagoon_factor * (4.2 * js::sin((wz - 210.0) * 0.045));
    let eff_center_x = ch.center_x + asym_offset;
    let dist_center = js::abs(wx - eff_center_x);
    let dist_from_edge = if ch.active {
        dist_center - ch.half_width
    } else {
        999.0
    };
    PerfilAgua {
        center_x: eff_center_x,
        half_width: ch.half_width,
        lagoon_factor: ch.lagoon_factor,
        active: ch.active,
        dist_center,
        dist_from_edge,
    }
}
