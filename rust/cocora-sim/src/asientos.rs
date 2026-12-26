//! Los asientos de un vehículo (`shared/vehicles.js`): dónde queda quien se baja y desde cuáles se dispara.

use crate::carroceria::{asiento_de, local_a_mundo, Pose};
use crate::colision::deslizar;
use crate::config_datos::{seat_fire_arc, PLAYER_HEIGHT, PLAYER_RADIUS};
use crate::mapa::MapaFisico;
use crate::vehiculo::{EstadoVehiculo, TipoVehiculo};
use cocora_math::js;

/// `seatCanShoot(type, seat, heading, yaw, pitch)`: el conductor nunca; un pasajero, dentro del arco de su ventana.
pub fn asiento_dispara(t: &TipoVehiculo, asiento: f64, rumbo: f64, yaw: f64, pitch: f64) -> bool {
    let Some(s) = asiento_de(t, asiento).filter(|s| !s.driver && s.can_shoot) else {
        return false;
    };
    let (min, max) = (
        s.pitch_min.unwrap_or(seat_fire_arc::PITCH_MIN),
        s.pitch_max.unwrap_or(seat_fire_arc::PITCH_MAX),
    );
    if pitch < min || pitch > max {
        return false;
    }
    let ventana = js::atan2(js::cos(rumbo) * s.exit_side, -js::sin(rumbo) * s.exit_side);
    let d = js::atan2(js::sin(yaw - ventana), js::cos(yaw - ventana));
    js::abs(d) <= seat_fire_arc::YAW
}

/// `exitCandidates(veh, type, seat, out)`: su lado, el lado contrario, delante y detrás; y por arriba.
fn salidas(v: &EstadoVehiculo, t: &TipoVehiculo, asiento: f64) -> ([[f64; 3]; 4], [f64; 3]) {
    let s = asiento_de(t, asiento).unwrap_or(&t.seats[0]);
    let lado = t.width / 2.0 + 0.7;
    let plano = Pose {
        pitch: 0.0,
        roll: 0.0,
        ..v.pose()
    };
    let en = |x: f64, y: f64, z: f64| local_a_mundo(&plano, x, y, z).into();
    let alto = en(s.x, t.height + 0.3, s.z);
    let suelo = [
        en(s.exit_side * lado, 0.0, s.z),
        en(-s.exit_side * lado, 0.0, s.z),
        en(0.0, 0.0, t.length / 2.0 + 0.8),
        en(0.0, 0.0, -(t.length / 2.0 + 0.8)),
    ];
    (suelo, alto)
}

/// `findExitPosition(map, veh, type, seat, out)`: los pies de quien se baja, en la primera salida con suelo cerca y
/// libre; si ninguna, sobre el techo (`false`).
pub fn salida_libre(
    m: &mut dyn MapaFisico,
    v: &EstadoVehiculo,
    t: &TipoVehiculo,
    asiento: f64,
) -> ([f64; 3], bool) {
    let (suelo, alto) = salidas(v, t, asiento);
    for [x, _, z] in suelo {
        let g = m.suelo(x, z, Some(v.y + 2.0));
        let cerca = js::abs(g - v.y) <= 1.5;
        if !cerca {
            continue; // también si el suelo es NaN
        }
        let (rx, rz) = deslizar(m, x, g, z, PLAYER_RADIUS, PLAYER_HEIGHT);
        if js::hypot(&[rx - x, rz - z]) > 0.05 {
            continue;
        }
        return ([x, g, z], true);
    }
    let y = js::max(alto[1], v.y + t.height + 0.05);
    ([alto[0], y, alto[2]], false)
}
