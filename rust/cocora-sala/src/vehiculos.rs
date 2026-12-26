//! Los vehículos (`server/room/vehicles.js`): dónde aparecen, cómo se dañan y explotan, y sus choques. Quién
//! va adentro está en `ocupantes.rs`.

use crate::combate::{Atacante, Dano};
use crate::jugador::Punto;
use crate::rebobinado::{entre, vaiven, vuelta, Historial};
use crate::resurgimiento::redondear;
use crate::sala::{Sala, TICK_DT};
use cocora_map::espacial::Forma;
use cocora_map::valle_datos::SALENTO;
use cocora_math::js;
use cocora_proto::escribir::Celda;
use cocora_rules::arma::Explosivo;
use cocora_rules::equipos::son_aliados;
use cocora_rules::rayos::V3;
use cocora_sim::carroceria::{mundo_a_local, Pose};
use cocora_sim::colision::deslizar;
use cocora_sim::config_datos::{
    player_input_buttons as botones, player_state, APARICIONES_VALLE, PLAYER_HEIGHT, PLAYER_RADIUS,
    ROTOR_BYTE, SIM_DT,
};
use cocora_sim::estado::{Entrada, EstadoJugador};
use cocora_sim::mapa::{MapaFisico, MapaJugable};
use cocora_sim::vehiculo::{
    paso_vehiculo, tipo_vehiculo, Caja, Circulo, EstadoVehiculo, EventosVehiculo, TipoVehiculo,
};
use serde_json::json;
use std::f64::consts::PI;

/// `PRACTICE_EXTRA`: los que la Práctica suma junto a la plaza de Salento (tipo, corrimiento en x y en z, y rumbo).
const DE_LA_PRACTICA: [(&str, f64, f64, f64); 4] = [
    ("hummer", -6.0, 39.0, -PI / 2.0),
    ("moto", 2.0, 39.0, -PI / 2.0),
    ("bicycle", 7.0, 39.0, -PI / 2.0),
    ("helicopter", -34.0, -34.0, 0.0),
];
/// `VEHICLE_CARCASS_MS`: cuánto queda la carcasa de uno destruido.
const VEHICLE_CARCASS_MS: f64 = 20_000.0;
/// `VEHICLE_BLAST` y `HELI_BLAST`
const EXPLOTA: Explosivo = Explosivo::onda(6.0, 110.0);
const EXPLOTA_HELICOPTERO: Explosivo = Explosivo::onda(8.0, 130.0);
/// `CRASH_SAFE_SPEED` y `CRASH_DAMAGE_PER_MS`: desde qué velocidad perdida (m/s) duele un choque, y cuánto por m/s.
const CRASH_SAFE_SPEED: f64 = 6.0;
const CRASH_DAMAGE_PER_MS: f64 = 18.0;
/// `RUNOVER_SAFE_SPEED`, `RUNOVER_DAMAGE_PER_MS` y `RUNOVER_COOLDOWN_MS`: lo mismo de un atropello.
const RUNOVER_SAFE_SPEED: f64 = 4.0;
const RUNOVER_DAMAGE_PER_MS: f64 = 9.0;
const RUNOVER_COOLDOWN_MS: f64 = 500.0;
/// `DIRECT_HIT_M`: a menos de esto, un antitanque hace todo su daño.
const DIRECT_HIT_M: f64 = 1.2;

/// `AWAY_PILOT_INPUT`: el helicóptero de quien no responde baja despacio.
const AWAY_PILOT_INPUT: Entrada = Entrada {
    buttons: botones::CROUCH as f64,
    move_x: Some(0.0),
    move_z: Some(0.0),
    yaw: None,
    pitch: None,
    equipped: None,
};

/// `kind` de `damageVehicle`
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Golpe {
    Bala,
    Explosivo,
    /// El daño ya es contra vehículos (`vehicleDamage`).
    Antitanque,
    Choque,
}

/// Qué vehículo golpeó por última vez a alguien y hasta cuándo no lo vuelve a hacer (`_runoverBy`, `_runoverUntil`).
pub type Atropello = Option<(String, f64)>;

/// Un vehículo de la partida (`room.vehicles`).
#[derive(Clone, Debug)]
pub struct Vehiculo {
    /// `destroyed_at` siempre está: 0 mientras sirve, como en Node.
    pub cuerpo: EstadoVehiculo,
    pub tipo: &'static TipoVehiculo,
    /// `occupants`: quién va en cada asiento.
    pub ocupantes: Vec<Option<String>>,
    /// `lastDamagerId`: de quién es la baja si explota.
    ultimo: Option<String>,
    /// `flipBy` y `flipLastAt`: quién lo está enderezando y cuándo empujó por última vez.
    pub(crate) empuja: Option<(String, f64)>,
    /// `pendingBlast`: un helicóptero derribado que explota al tocar el suelo.
    pub(crate) por_explotar: bool,
    /// `posHistory`
    pub(crate) recorrido: Historial<Pose>,
}

/// Dónde da un rayo en la carrocería (`rayHitsVehicle`).
#[derive(Clone, Copy, Debug)]
pub(crate) struct EnCarroceria {
    pub dist: f64,
    pub punto: V3,
    /// La normal de la cara por la que entra, en los ejes del vehículo (`face` y `faceSign`).
    pub cara: V3,
    /// `window`: el asiento de la ventana (o el puesto, sin cabina) que atraviesa.
    pub ventana: Option<usize>,
}

/// `crashDamage(type, speed)`
fn dano_de_choque(t: &TipoVehiculo, rapidez: f64) -> f64 {
    let por_ms = if t.flight.is_some() {
        25.0
    } else {
        CRASH_DAMAGE_PER_MS
    };
    let fragil = if t.id == "moto" { 1.5 } else { 1.0 };
    js::max(0.0, rapidez - CRASH_SAFE_SPEED) * por_ms * fragil
}

/// `landingDamage(type, vy)`: solo el helicóptero.
fn dano_al_posarse(t: &TipoVehiculo, vy: f64) -> f64 {
    if t.flight.is_some() {
        js::max(0.0, vy - 4.0) * 40.0
    } else {
        0.0
    }
}

/// `windowSeat(type, face, lx, lz, box)`: el asiento de la ventana que da a ese punto. Con cabina, solo cuentan los de ella.
fn asiento_de_la_ventana(
    t: &TipoVehiculo,
    cara: usize,
    lx: f64,
    lz: f64,
    caja: &Caja,
) -> Option<usize> {
    let hay_cabina = t.seats.iter().any(|s| s.cabin);
    let adentro = || t.seats.iter().filter(|s| !hay_cabina || s.cabin);
    let fila = if lz > (caja.z[0] + caja.z[1]) / 2.0 {
        adentro().fold(f64::NEG_INFINITY, |z, s| js::max(z, s.z))
    } else {
        adentro().fold(f64::INFINITY, |z, s| js::min(z, s.z))
    };
    let mut mejor = (f64::INFINITY, None);
    for (i, s) in t.seats.iter().enumerate() {
        if (hay_cabina && !s.cabin) || js::sign(s.x) != js::sign(lx) {
            continue;
        }
        let d = js::abs(s.z - if cara == 0 { lz } else { fila });
        if d < mejor.0 {
            mejor = (d, Some(i));
        }
    }
    mejor.1
}

/// `rayHitsVehicle(veh, origin, dir, maxDist)`
pub(crate) fn rayo_a_vehiculo(
    t: &TipoVehiculo,
    pose: &Pose,
    de: V3,
    dir: V3,
    max: f64,
) -> Option<EnCarroceria> {
    let o = <[f64; 3]>::from(mundo_a_local(pose, de[0], de[1], de[2], false));
    let d = <[f64; 3]>::from(mundo_a_local(pose, dir[0], dir[1], dir[2], true));
    let mut mejor: Option<EnCarroceria> = None;
    'cajas: for caja in t.hull {
        let (mut tmin, mut tmax) = (0.0, max);
        let mut cara = None;
        for (i, eje) in [caja.x, caja.y, caja.z].into_iter().enumerate() {
            if js::abs(d[i]) < 1e-9 {
                if o[i] < eje[0] || o[i] > eje[1] {
                    continue 'cajas;
                }
                continue;
            }
            let (mut t1, mut t2) = ((eje[0] - o[i]) / d[i], (eje[1] - o[i]) / d[i]);
            if t1 > t2 {
                (t1, t2) = (t2, t1);
            }
            if t1 > tmin {
                tmin = t1;
                cara = Some(i);
            }
            tmax = js::min(tmax, t2);
            if tmin > tmax {
                continue 'cajas;
            }
        }
        // Desde dentro no cuenta: quien va adentro dispara hacia fuera
        let Some(i) = cara.filter(|_| !mejor.is_some_and(|m| tmin >= m.dist)) else {
            continue;
        };
        let mut normal = [0.0; 3];
        normal[i] = if d[i] > 0.0 { -1.0 } else { 1.0 };
        mejor = Some(EnCarroceria {
            dist: tmin,
            punto: std::array::from_fn(|e| de[e] + dir[e] * tmin),
            cara: normal,
            ventana: if caja.glass && i != 1 {
                asiento_de_la_ventana(t, i, o[0] + d[0] * tmin, o[2] + d[2] * tmin, caja)
            } else {
                caja.to_rider.then_some(0)
            },
        });
    }
    mejor
}

/// `spawnGroundY(x, z)`: el terreno o lo que haya a ras, no un techo.
pub(crate) fn suelo_de_salida(mapa: &mut dyn MapaFisico, x: f64, z: f64) -> f64 {
    let ras = mapa.terreno(x, z) + 0.6;
    mapa.suelo(x, z, Some(ras))
}

/// `rotorClear(x, z, y, radius)`: nada de más de 1 m de alto bajo el disco del rotor.
fn rotor_libre(mapa: &mut dyn MapaFisico, [x, y, z]: V3, radio: f64) -> bool {
    let cerca = mapa.colisiones().cerca(x, z, radio + 2.0, radio + 2.0);
    let todos = mapa.colisionadores();
    cerca.iter().all(|&id| {
        let c = todos.colisionador(id);
        let (max_y, cx, cz, r) = match c.forma {
            Forma::Caja {
                min_x,
                max_x,
                max_y,
                min_z,
                max_z,
                ..
            } => (
                max_y,
                (min_x + max_x) / 2.0,
                (min_z + max_z) / 2.0,
                js::hypot(&[(max_x - min_x) / 2.0, (max_z - min_z) / 2.0]),
            ),
            Forma::Cilindro { x, z, r, max_y, .. } => (max_y, x, z, r),
        };
        !c.enabled || max_y <= y + 1.0 || js::hypot(&[cx - x, cz - z]) - r >= radio
    })
}

/// `free(px, pz)` de `findVehicleSpot`
fn cabe(mapa: &mut MapaJugable, t: &TipoVehiculo, x: f64, z: f64, rumbo: f64) -> bool {
    let (fx, fz) = (js::sin(rumbo), js::cos(rumbo));
    let y = suelo_de_salida(mapa, x, z);
    for c in t.body_circles {
        let (cx, cz) = (x + fx * c.z, z + fz * c.z);
        let (rx, rz) = deslizar(mapa, cx, y + 0.07, cz, c.r + 0.3, t.height);
        if js::hypot(&[rx - cx, rz - cz]) > 0.01 {
            return false;
        }
    }
    let rotor = t.flight.map_or(0.0, |f| f.rotor_radius);
    if rotor > 0.0 && !rotor_libre(mapa, [x, y, z], rotor + 2.4) {
        return false;
    }
    mapa.pendiente(x, z) < 0.35
}

/// `findVehicleSpot(type, x, z, heading)`: el hueco libre más cercano, en anillos de 2 m hasta 14.
fn hueco(mapa: &mut MapaJugable, t: &TipoVehiculo, x: f64, z: f64, rumbo: f64) -> [f64; 2] {
    if cabe(mapa, t, x, z, rumbo) {
        return [x, z];
    }
    for anillo in 1..=7 {
        let radio = f64::from(anillo) * 2.0;
        for k in 0..12 {
            let a = (f64::from(k) / 12.0) * PI * 2.0;
            let (px, pz) = (x + js::cos(a) * radio, z + js::sin(a) * radio);
            if cabe(mapa, t, px, pz, rumbo) {
                return [px, pz];
            }
        }
    }
    [x, z]
}

/// `circleCenter(veh, c)`
pub(crate) fn centro(v: &EstadoVehiculo, c: &Circulo) -> [f64; 2] {
    [
        v.x + js::sin(v.heading) * c.z,
        v.z + js::cos(v.heading) * c.z,
    ]
}

/// `ramBody(veh, t, e, radius, height, now)`: saca a un cuerpo de la carrocería y, si el vehículo se le echa encima, lo
/// lanza a un lado. Devuelve el daño del atropello.
fn embestir(
    v: &Vehiculo,
    e: &mut EstadoJugador,
    antes: &mut Atropello,
    (radio, alto): (f64, f64),
    ahora: f64,
) -> f64 {
    let (t, v) = (v.tipo, &v.cuerpo);
    if e.y > v.y + t.height || e.y + alto < v.y + 0.1 {
        return 0.0;
    }
    if js::abs(e.x - v.x) > t.length && js::abs(e.z - v.z) > t.length {
        return 0.0;
    }
    // El círculo de la carrocería en el que está más metido
    let mut mejor = None;
    let mut metido = 0.0;
    for c in t.body_circles {
        let [x, z] = centro(v, c);
        let d = js::hypot(&[e.x - x, e.z - z]);
        let pen = c.r + radio - d;
        if pen > metido {
            metido = pen;
            mejor = Some((x, z, c.r, d));
        }
    }
    let Some((x, z, r, d)) = mejor else {
        return 0.0;
    };
    let (lx, lz) = (js::cos(v.heading), -js::sin(v.heading));
    let (nx, nz) = if d > 1e-4 {
        ((e.x - x) / d, (e.z - z) / d)
    } else {
        (lx, lz)
    };
    e.x = x + nx * (r + radio + 0.02);
    e.z = z + nz * (r + radio + 0.02);
    // Lo que el vehículo se le echa encima, no lo que corre él contra el vehículo
    if js::hypot(&[v.vx, v.vz]) <= RUNOVER_SAFE_SPEED {
        return 0.0;
    }
    let choca = js::max(0.0, (v.vx - e.vx) * nx + (v.vz - e.vz) * nz);
    if choca <= RUNOVER_SAFE_SPEED {
        return 0.0;
    }
    let id = v.id.as_deref().unwrap_or_default();
    if antes
        .as_ref()
        .is_some_and(|(de, hasta)| de == id && ahora < *hasta)
    {
        return 0.0;
    }
    *antes = Some((id.to_string(), ahora + RUNOVER_COOLDOWN_MS));
    // Hacia el lado en que estaba (la izquierda si iba justo en el centro): así no lo arrastra delante
    let lado = if (e.x - v.x) * lx + (e.z - v.z) * lz < -1e-3 {
        -1.0
    } else {
        1.0
    };
    e.x = x + lado * lx * (r + radio + 0.05);
    e.z = z + lado * lz * (r + radio + 0.05);
    let empuje = js::max(3.0, 0.6 * choca);
    e.vx = lado * lx * empuje + 0.3 * v.vx;
    e.vz = lado * lz * empuje + 0.3 * v.vz;
    e.vy = js::min(4.0, choca * 0.2);
    e.on_ground = false;
    js::round((choca - RUNOVER_SAFE_SPEED) * RUNOVER_DAMAGE_PER_MS)
}

impl Vehiculo {
    /// `spawnVehicleAt(type, x, z, heading)`: en el hueco libre más cercano, asentado en el suelo y quieto.
    fn aparecer(mapa: &mut MapaJugable, id: &str, t: &'static TipoVehiculo, en: V3) -> Vehiculo {
        let [x, z, rumbo] = en;
        let [x, z] = hueco(mapa, t, x, z, rumbo);
        let y = suelo_de_salida(mapa, x, z);
        let mut v = EstadoVehiculo::nuevo(t.id, x, y, z, rumbo);
        let mut ev = EventosVehiculo::default();
        for _ in 0..30 {
            paso_vehiculo(&mut v, None, SIM_DT, mapa, &mut ev);
        }
        (v.vx, v.vz, v.vy, v.speed) = (0.0, 0.0, 0.0, 0.0);
        v.id = Some(id.to_string());
        v.destroyed_at = Some(0.0);
        Vehiculo {
            cuerpo: v,
            tipo: t,
            ocupantes: vec![None; t.seats.len()],
            ultimo: None,
            empuja: None,
            por_explotar: false,
            recorrido: Historial::new(),
        }
    }

    /// `!destroyedAt`
    pub fn sirve(&self) -> bool {
        self.cuerpo.destroyed_at.unwrap_or(0.0) == 0.0
    }

    /// `vehiclePoseAt(veh, t)`; sin hora, como está.
    pub(crate) fn estaba(&self, hora: Option<f64>) -> Pose {
        let Some((a, b, k)) = hora.and_then(|t| entre(&self.recorrido, t)) else {
            return self.cuerpo.pose();
        };
        Pose {
            x: vaiven(a.x, b.x, k),
            y: vaiven(a.y, b.y, k),
            z: vaiven(a.z, b.z, k),
            heading: a.heading + vuelta(b.heading - a.heading) * k,
            pitch: vaiven(a.pitch, b.pitch, k),
            roll: vaiven(a.roll, b.roll, k),
        }
    }

    /// La fila de `serializeVehicle`, en el orden de `VEHICLE_FIELDS`.
    pub(crate) fn celdas(&self, id: &str) -> Vec<Celda> {
        let v = &self.cuerpo;
        let texto = |t: String| Celda::Texto(t.into());
        let q3 = |n: f64| Celda::Num(redondear(n, 1000.0));
        let suben: Vec<&str> = { self.ocupantes.iter() }
            .map(|o| o.as_deref().unwrap_or(""))
            .collect();
        let gente = if self.ocupantes.iter().any(Option::is_some) {
            suben.join(",")
        } else {
            String::new()
        };
        let banderas = u8::from(v.engine)
            | u8::from(v.flipped) << 1
            | u8::from(!self.sirve()) << 2
            | u8::from(v.on_ground) << 3;
        vec![
            texto(id.to_string()),
            texto(self.tipo.id.to_string()),
            q3(v.x),
            q3(v.y),
            q3(v.z),
            q3(v.heading),
            q3(v.pitch),
            q3(v.roll),
            q3(v.vx),
            q3(v.vy),
            q3(v.vz),
            q3(v.speed),
            q3(v.steer),
            Celda::Num(js::round(v.hp)),
            texto(gente),
            Celda::Num(f64::from(banderas)),
            Celda::Num(js::round(js::min(1.0, js::max(0.0, v.rotor)) * ROTOR_BYTE)),
        ]
    }

    /// `distanceToBody(veh, x, z)`
    pub(crate) fn lejos_de(&self, x: f64, z: f64) -> f64 {
        let a = |c: &Circulo| {
            let [cx, cz] = centro(&self.cuerpo, c);
            js::hypot(&[x - cx, z - cz]) - c.r
        };
        { self.tipo.body_circles.iter() }.fold(f64::INFINITY, |d, c| js::min(d, a(c)))
    }
}

impl Sala {
    /// `resetVehicles()`
    pub(crate) fn sacar_vehiculos(&mut self) {
        for p in self.jugadores.values_mut() {
            if p.sentado() {
                p.cuerpo.state = player_state::GROUND;
            }
            p.cuerpo.vehicle_id = None;
            p.cuerpo.seat = -1.0;
        }
        self.vehiculos.clear();
        self.siguiente_vehiculo = 1;
        let de_la_practica = self.practica.then_some(DE_LA_PRACTICA);
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let puestos: Vec<(String, [f64; 3])> = match mapa {
            _ if self.campo_de_pruebas => Sala::plazas_del_hangar()
                .map(|(tipo, en)| (tipo.to_string(), en))
                .collect(),
            MapaJugable::Valle(_) => { APARICIONES_VALLE.iter() }
                .map(|&(tipo, x, z, rumbo)| (tipo.to_string(), [x, z, rumbo]))
                .chain(
                    { de_la_practica.into_iter().flatten() }.map(|(tipo, dx, dz, rumbo)| {
                        (tipo.to_string(), [SALENTO.x + dx, SALENTO.z + dz, rumbo])
                    }),
                )
                .collect(),
            MapaJugable::Escenario(_) => return,
            MapaJugable::Malecon(m) => { m.puestos_de_vehiculos() }
                .map(|(tipo, en)| (tipo.to_string(), en))
                .collect(),
        };
        for (tipo, en) in puestos {
            self.sacar_vehiculo(tipo_vehiculo(&tipo).expect("un tipo de VEHICLE_TYPES"), en);
        }
    }

    /// `spawnVehicleAt(type, x, z, heading)`. Devuelve su puesto en la lista.
    pub(crate) fn sacar_vehiculo(&mut self, t: &'static TipoVehiculo, en: V3) -> usize {
        let id = format!("veh_{}", self.siguiente_vehiculo);
        self.siguiente_vehiculo += 1;
        let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
        let v = Vehiculo::aparecer(mapa, &id, t, en);
        self.vehiculos.insert_full(id, v).0
    }

    /// Los que se pueden saltar desde aquí (`vaultVehicles`): `findVaultableVehicle` no mira más lejos.
    pub(crate) fn vehiculos_junto_a(&self, x: f64, z: f64) -> Vec<EstadoVehiculo> {
        let cerca = |v: &&Vehiculo| {
            js::hypot(&[v.cuerpo.x - x, v.cuerpo.z - z]) <= v.tipo.length * 0.5 + 4.0
        };
        let cerca = self.vehiculos.values().filter(cerca);
        cerca.map(|v| v.cuerpo.clone()).collect()
    }

    /// `damageVehicle(veh, amount, attackerId, kind)`
    pub(crate) fn danar_vehiculo(&mut self, i: usize, cuanto: f64, de: Option<&str>, como: Golpe) {
        let v = &mut self.vehiculos[i];
        if v.tipo.max_hp.is_none() || !v.sirve() || cuanto.is_nan() || cuanto <= 0.0 {
            return;
        }
        let blindaje = match como {
            Golpe::Bala => v.tipo.bullet_mult,
            Golpe::Explosivo => v.tipo.explosive_mult,
            Golpe::Antitanque | Golpe::Choque => 1.0,
        };
        v.cuerpo.hp = js::max(0.0, v.cuerpo.hp - cuanto * blindaje);
        if let Some(de) = de {
            v.ultimo = Some(de.to_string());
        }
        if v.cuerpo.hp <= 0.0 {
            self.destruir_vehiculo(i);
        }
    }

    /// `destroyVehicle(veh)`: mueren los de adentro, y la baja es de quien lo dañó por última vez.
    fn destruir_vehiculo(&mut self, i: usize) {
        let v = &mut self.vehiculos[i];
        v.cuerpo.destroyed_at = Some(self.ahora);
        v.cuerpo.hp = 0.0;
        v.cuerpo.engine = false;
        let c = &v.cuerpo;
        let golpe = Dano {
            atacante: { v.ultimo.as_ref() }
                .and_then(|id| self.jugadores.get(id))
                .map(Atacante::es),
            desde: Some(Punto::en([c.x, c.y, c.z])),
            ..Dano::de("vehicle")
        };
        for id in v.ocupantes.clone().iter().flatten() {
            if let Some(j) = self.jugadores.get_index_of(id) {
                if self.jugadores[j].vivo {
                    self.danar(j, 9999.0, golpe.clone());
                } else {
                    self.bajar(j, true);
                }
            }
        }
        let v = &mut self.vehiculos[i];
        // Un helicóptero derribado en el aire cae ardiendo y explota al tocar el suelo
        if v.tipo.flight.is_some() && !v.cuerpo.on_ground {
            v.por_explotar = true;
            return;
        }
        self.explotar_vehiculo(i);
    }

    /// `explodeVehicle(veh, now)`
    pub(crate) fn explotar_vehiculo(&mut self, i: usize) {
        let v = &mut self.vehiculos[i];
        v.por_explotar = false;
        let onda = if v.tipo.flight.is_some() {
            &EXPLOTA_HELICOPTERO
        } else {
            &EXPLOTA
        };
        let c = &mut v.cuerpo;
        // El chasis salta y se inclina
        c.vy = js::max(c.vy, 5.4);
        c.on_ground = false;
        c.pitch += 0.22;
        c.roll += if (c.x + c.z) % 2.0 >= 0.0 {
            0.34
        } else {
            -0.34
        };
        let en = [c.x, c.y + 0.8, c.z];
        let datos = json!({
            "id": c.id,
            "type": v.tipo.id,
            "x": en[0],
            "y": en[1],
            "z": en[2],
            "r": onda.radius,
        });
        let quien = v.ultimo.as_ref().and_then(|id| self.jugadores.get(id));
        let quien = quien.map(Atacante::es);
        self.emitir("vehicle_destroyed", datos);
        self.onda(en, onda, quien, None);
    }

    /// Los vehículos que alcanza una onda (`applyBlast`): a la distancia de su centro menos media eslora. `cae` dice
    /// cuánto queda del daño.
    pub(crate) fn onda_en_vehiculos(
        &mut self,
        [x, y, z]: V3,
        cfg: &Explosivo,
        de: Option<&str>,
        cae: impl Fn(f64, f64, f64) -> f64,
    ) {
        for i in 0..self.vehiculos.len() {
            let v = &self.vehiculos[i];
            let c = &v.cuerpo;
            let largo = js::hypot(&[c.x - x, c.y + 0.8 - (y + 0.35), c.z - z]);
            let d = js::max(0.0, largo - v.tipo.length / 2.0);
            if !v.sirve() || d > cfg.radius {
                continue;
            }
            let k = cae(c.x - x, c.z - z, d);
            if k <= 0.0 {
                continue;
            }
            match cfg.vehicle_damage.filter(|&n| n != 0.0) {
                Some(n) => {
                    let n = n * if d < DIRECT_HIT_M { 1.0 } else { k };
                    self.danar_vehiculo(i, n, de, Golpe::Antitanque);
                }
                None => self.danar_vehiculo(i, cfg.damage * k, de, Golpe::Explosivo),
            }
        }
    }

    /// `onVehicleStepEvents(veh, ev)`
    pub(crate) fn tras_el_paso(&mut self, i: usize, ev: &EventosVehiculo) {
        let t = self.vehiculos[i].tipo;
        if ev.crash_speed > 0.0 {
            self.danar_vehiculo(i, dano_de_choque(t, ev.crash_speed), None, Golpe::Choque);
        }
        if ev.rotor_strike > 0.0 {
            let dano = js::max(dano_de_choque(t, ev.rotor_strike), 40.0) * 2.0;
            self.danar_vehiculo(i, dano, None, Golpe::Choque);
        }
        if ev.landed_speed > 0.0 {
            self.danar_vehiculo(i, dano_al_posarse(t, ev.landed_speed), None, Golpe::Choque);
        }
    }

    /// `updateVehicles(dt, now)`: los que nadie maneja se mueven solos, y todos llevan a su gente en el asiento.
    pub(crate) fn avanzar_vehiculos(&mut self) {
        let ahora = self.ahora;
        self.vehiculos.retain(|_, v| {
            let en = v.cuerpo.destroyed_at.unwrap_or(0.0);
            en == 0.0 || ahora - en <= VEHICLE_CARCASS_MS
        });
        let pasos = js::max(1.0, js::round(TICK_DT / SIM_DT));
        for i in 0..self.vehiculos.len() {
            let v = &mut self.vehiculos[i];
            let piloto = v.conductor().and_then(|id| self.jugadores.get(id));
            if piloto.is_some_and(|p| !p.desatendido()) {
                continue; // lo mueve con sus pasos
            }
            let baja_solo = piloto.is_some() && v.tipo.flight.is_some();
            let c = &mut v.cuerpo;
            let se_mueve = js::abs(c.speed) > 0.01
                || !c.on_ground
                || js::hypot(&[c.vx, c.vz]) > 0.01
                || c.rotor > 0.0;
            if !se_mueve {
                // Sin restos de la suspensión (si no, viajaba en cada world_tick)
                c.vy = 0.0;
                continue;
            }
            for _ in 0..pasos as usize {
                let mapa = &mut self.campo.as_mut().expect("sin mapa").mapa;
                let mut ev = EventosVehiculo::default();
                let v = &mut self.vehiculos[i];
                let baja = baja_solo && !v.cuerpo.on_ground && v.sirve();
                let entrada = baja.then_some(&AWAY_PILOT_INPUT);
                paso_vehiculo(&mut v.cuerpo, entrada, TICK_DT / pasos, mapa, &mut ev);
                self.tras_el_paso(i, &ev);
            }
            let v = &self.vehiculos[i];
            if v.por_explotar && v.cuerpo.on_ground {
                self.explotar_vehiculo(i);
            }
        }
        self.chocar_vehiculos();
        for v in 0..self.vehiculos.len() {
            for asiento in 0..self.vehiculos[v].ocupantes.len() {
                let quien = self.vehiculos[v].ocupantes[asiento].as_ref();
                if let Some(i) = quien.and_then(|id| self.jugadores.get_index_of(id)) {
                    self.poner_en_asiento(i, v, asiento);
                }
            }
        }
    }

    /// `vehicleCollisions(now)`: con quien va a pie, con los animales y entre ellos.
    fn chocar_vehiculos(&mut self) {
        let ahora = self.ahora;
        let sirven: Vec<usize> = (0..self.vehiculos.len())
            .filter(|&i| self.vehiculos[i].sirve())
            .collect();
        for &i in &sirven {
            let conductor = self.vehiculos[i].conductor();
            let conductor = conductor.and_then(|id| self.jugadores.get(id));
            let conductor = conductor.map(Atacante::es);
            for j in 0..self.jugadores.len() {
                let (v, p) = (&self.vehiculos[i], &mut self.jugadores[j]);
                let a_pie =
                    p.en_juego() && (p.en_tierra() || p.cuerpo.state == player_state::SWIMMING);
                // Saltando por encima del capó: el arco pasa sobre la carrocería
                let quieto = js::hypot(&[v.cuerpo.vx, v.cuerpo.vz]) <= RUNOVER_SAFE_SPEED;
                if !a_pie || (p.cuerpo.is_vaulting && quieto) {
                    continue;
                }
                let medidas = (PLAYER_RADIUS, PLAYER_HEIGHT);
                let dano = embestir(v, &mut p.cuerpo, &mut p.atropello, medidas, ahora);
                // A un compañero lo aparta, pero no lo atropella ni con fuego amigo
                let quien = conductor.as_ref().filter(|_| self.partida.is_some());
                let companero = quien.is_some_and(|a| son_aliados(a.ficha(), p.ficha()));
                if dano > 0.0 && !companero {
                    let c = &v.cuerpo;
                    let golpe = Dano {
                        atacante: { conductor.clone() }.filter(|a| a.id != self.jugadores[j].id),
                        desde: Some(Punto::en([c.x, c.y, c.z])),
                        ..Dano::de("runover")
                    };
                    self.danar(j, dano, golpe);
                }
            }
            for j in 0..self.fauna.len() {
                let (v, a) = (&self.vehiculos[i], &mut self.fauna[j]);
                if !a.vivo {
                    continue;
                }
                let medidas = (a.especie.radius, a.especie.height);
                let dano = embestir(v, &mut a.cuerpo, &mut a.atropello, medidas, ahora);
                if dano > 0.0 {
                    let [x, y, z] = a.punto();
                    let en = [x, y + a.especie.height * 0.5, z];
                    let id = self.fauna.get_index(j).expect("fauna").0.clone();
                    self.danar_animal(&id, dano, conductor.as_ref(), en);
                }
            }
        }
        for (n, &i) in sirven.iter().enumerate() {
            for &j in &sirven[n + 1..] {
                self.chocar_entre_si(i, j);
            }
        }
    }

    /// Dos vehículos: se separan según su masa, pierden la velocidad con que se acercaban y los dos se dañan.
    fn chocar_entre_si(&mut self, i: usize, j: usize) {
        let [(_, a), (_, b)] = self
            .vehiculos
            .get_disjoint_indices_mut([i, j])
            .expect("dos distintos");
        let (ta, tb) = (a.tipo, b.tipo);
        let (a, b) = (&mut a.cuerpo, &mut b.cuerpo);
        let lejos = js::hypot(&[a.x - b.x, a.z - b.z]) > (ta.length + tb.length) / 2.0 + 0.5;
        if lejos || js::abs(a.y - b.y) > js::max(ta.height, tb.height) {
            return;
        }
        // El par de círculos más metido
        let (mut pen, mut nx, mut nz) = (0.0, 0.0, 0.0);
        for ca in ta.body_circles {
            let [ax, az] = centro(a, ca);
            for cb in tb.body_circles {
                let [bx, bz] = centro(b, cb);
                let d = js::hypot(&[bx - ax, bz - az]);
                let p = ca.r + cb.r - d;
                if p > pen {
                    pen = p;
                    (nx, nz) = if d > 1e-4 {
                        ((bx - ax) / d, (bz - az) / d)
                    } else {
                        (js::sin(a.heading), js::cos(a.heading))
                    };
                }
            }
        }
        if pen <= 0.0 {
            return;
        }
        let (ia, ib) = (1.0 / ta.mass, 1.0 / tb.mass);
        let (wa, wb) = (ia / (ia + ib), ib / (ia + ib));
        a.x -= nx * pen * wa;
        a.z -= nz * pen * wa;
        b.x += nx * pen * wb;
        b.z += nz * pen * wb;
        let vn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if vn >= 0.0 {
            return;
        }
        let acerca = -vn;
        let empuje = (1.1 * acerca) / (ia + ib);
        a.vx -= nx * empuje * ia;
        a.vz -= nz * empuje * ia;
        b.vx += nx * empuje * ib;
        b.vz += nz * empuje * ib;
        for v in [a, b] {
            v.speed = v.vx * js::sin(v.heading) + v.vz * js::cos(v.heading);
        }
        // De cada daño responde quien maneja el otro
        let al_volante = |i: usize| self.vehiculos[i].conductor().map(str::to_string);
        let (de_a, de_b) = (al_volante(i), al_volante(j));
        self.danar_vehiculo(
            i,
            dano_de_choque(ta, acerca),
            de_b.as_deref(),
            Golpe::Choque,
        );
        self.danar_vehiculo(
            j,
            dano_de_choque(tb, acerca),
            de_a.as_deref(),
            Golpe::Choque,
        );
    }

    /// Las filas de `serializeVehicles()`.
    pub(crate) fn filas_de_vehiculos(&self) -> Vec<Vec<Celda>> {
        self.vehiculos.iter().map(|(id, v)| v.celdas(id)).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Ningún guion toca dos veces a la misma persona en medio segundo: haría falta una pared que la devuelva.
    #[test]
    fn un_vehiculo_no_golpea_dos_veces_en_medio_segundo() {
        let tipo = tipo_vehiculo("hummer").expect("tipo");
        let mut cuerpo = EstadoVehiculo::nuevo("hummer", 0.0, 0.0, 0.0, 0.0);
        cuerpo.id = Some("veh_1".into());
        cuerpo.vz = 14.0;
        let carro = Vehiculo {
            cuerpo,
            tipo,
            ocupantes: vec![None; tipo.seats.len()],
            ultimo: None,
            empuja: None,
            por_explotar: false,
            recorrido: Historial::new(),
        };
        let mut antes = None;
        let mut golpe = |ahora: f64| {
            let mut e = EstadoJugador::nuevo();
            (e.x, e.y, e.z) = (0.0, 0.0, 2.7);
            embestir(&carro, &mut e, &mut antes, (0.4, 1.8), ahora)
        };
        assert_eq!([0.0, 499.0, 500.0].map(&mut golpe), [90.0, 0.0, 90.0]);
    }
}
