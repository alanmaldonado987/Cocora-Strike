//! El puente de datos con JS: un objeto de JS aplanado en un `Registro` (tipos, números y textos) que se convierte a
//! `EstadoJugador`, `Entrada`, `Eventos` y `EstadoVehiculo`, y de vuelta. Lo usa `SimCliente` (fase 1f-1 de
//! docs/MIGRACION_RUST.md) para dar un paso de `stepPlayer` con el WASM a partir del estado del cliente.
//!
//! Los números van tal cual (con su −0 y su NaN) y nunca se redondean. Un valor que Rust no representa da `Err` con el
//! nombre del campo; JS entonces da ese paso con `stepPlayer`. El orden de los campos es el de las listas de
//! `tools/rust/huellaSim.mjs` (`CAMPOS_ESTADO`, `CAMPOS_EVENTOS` y `CAMPOS_VEHICULO`).

use crate::config_datos::{move_mode as mm, player_state as ps};
use crate::estado::{Entrada, EstadoJugador, Eventos};
use crate::rueda::Paseo;
use crate::vehiculo::{EstadoVehiculo, EventosVehiculo};
use cocora_map::huella::Valor;
use std::sync::OnceLock;

/// `typeof` de un campo: la clave no existe (`undefined`), `null`, número, booleano, texto u objeto.
pub const T_AUSENTE: u8 = 0;
pub const T_NULO: u8 = 1;
pub const T_NUM: u8 = 2;
pub const T_BOOL: u8 = 3;
pub const T_TEXTO: u8 = 4;
pub const T_OBJETO: u8 = 5;

/// Un objeto de JS aplanado: por campo, su tipo (`typeof`), su número (bits exactos; 0/1 los booleanos) y, si es
/// texto, el índice en `textos`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Registro {
    pub tipos: Vec<u8>,
    pub nums: Vec<f64>,
    pub textos: Vec<String>,
}

impl Registro {
    /// Vacía el registro sin soltar su memoria (se reutiliza entre pasos).
    pub fn limpiar(&mut self) {
        self.tipos.clear();
        self.nums.clear();
        self.textos.clear();
    }

    /// Vacía los tipos y los números y deja los textos (el llamador los reescribe): para registros que se llenan de fuera.
    pub fn limpiar_numeros(&mut self) {
        self.tipos.clear();
        self.nums.clear();
    }

    fn poner(&mut self, tipo: u8, num: f64) {
        self.tipos.push(tipo);
        self.nums.push(num);
    }

    fn ausente(&mut self) {
        self.poner(T_AUSENTE, 0.0);
    }

    fn nulo(&mut self) {
        self.poner(T_NULO, 0.0);
    }

    fn num(&mut self, v: f64) {
        self.poner(T_NUM, v);
    }

    fn bool(&mut self, v: bool) {
        self.poner(T_BOOL, if v { 1.0 } else { 0.0 });
    }

    fn texto(&mut self, s: &str) {
        let i = self.textos.len() as f64;
        self.textos.push(s.to_string());
        self.poner(T_TEXTO, i);
    }

    fn opt_num(&mut self, v: Option<f64>) {
        match v {
            Some(v) => self.num(v),
            None => self.ausente(),
        }
    }

    fn opt_bool(&mut self, v: Option<bool>) {
        match v {
            Some(v) => self.bool(v),
            None => self.ausente(),
        }
    }
}

/// Las claves de `createPlayerKinematicState()` (en su orden) y las que `stepPlayer` o el servidor ponen después,
/// hasta `ridingAttraction` (que sigue con las de `Paseo`).
const ESTADO: [&str; 64] = [
    "x",
    "y",
    "z",
    "vx",
    "vz",
    "vy",
    "yaw",
    "pitch",
    "onGround",
    "state",
    "moveMode",
    "vehicleId",
    "seat",
    "walkPhase",
    "isCrouching",
    "isProne",
    "isDiving",
    "proneLockTimer",
    "isSliding",
    "isSwimming",
    "isVaulting",
    "isHealing",
    "equipped",
    "deployTimer",
    "coyoteTimer",
    "jumpBufferTimer",
    "airJumpUsed",
    "prevJumpHeld",
    "prevCrouchHeld",
    "prevSlideHeld",
    "prevProneHeld",
    "coverMode",
    "coverNx",
    "coverNz",
    "coverTop",
    "coverSide",
    "coverPeek",
    "prevCoverHeld",
    "slideTimer",
    "slideCooldownTimer",
    "slideSpeed",
    "slideDirX",
    "slideDirZ",
    "vaultTimer",
    "vaultDuration",
    "vaultStartX",
    "vaultStartY",
    "vaultStartZ",
    "vaultEndX",
    "vaultEndY",
    "vaultEndZ",
    "vaultApexY",
    "vaultMode",
    "jumpStartAltitude",
    "currentDescentSpeed",
    "airMomentumX",
    "airMomentumZ",
    "airPeakY",
    "currentGroundClearance",
    "prevParachuteHeld",
    "parachuteToggleCooldown",
    "swimClimbT",
    "downed",
    "shield",
];

/// Las claves de `Paseo` (`startFerrisEnter`), bajo `ridingAttraction.`.
const PASEO: [&str; 13] = [
    "ridingAttraction.type",
    "ridingAttraction.cabinIndex",
    "ridingAttraction.slot",
    "ridingAttraction.phase",
    "ridingAttraction.since",
    "ridingAttraction.walk",
    "ridingAttraction.wx",
    "ridingAttraction.wy",
    "ridingAttraction.wz",
    "ridingAttraction.gy",
    "ridingAttraction.lx",
    "ridingAttraction.lz",
    "ridingAttraction.seated",
];

/// Las claves de `createStepEvents()` sin `vehicle`, más las que `stepPlayer` crea a medio camino.
const EVENTOS: [&str; 24] = [
    "jumped",
    "airJumped",
    "landed",
    "fromParachute",
    "landingImpactSpeed",
    "fallDistance",
    "wasUnprotectedSkydive",
    "landedInDeepWater",
    "waterDepth",
    "enteredWater",
    "exitedWater",
    "vaultStarted",
    "vaultBreakWindowId",
    "slideStarted",
    "slideEnded",
    "slideEndedToCrouch",
    "parachuteOpened",
    "parachuteClosed",
    "cancelHeal",
    "stepUpDeltaY",
    "movedHorizDist",
    "diveStarted",
    "diveLanded",
    "climbedOutOfWater",
];

/// `CAMPOS_VEHICULO`: las claves de `createVehicleState` más las del servidor.
const VEHICULO: [&str; 25] = [
    "type",
    "x",
    "y",
    "z",
    "heading",
    "vx",
    "vy",
    "vz",
    "speed",
    "yawRate",
    "pitch",
    "roll",
    "onGround",
    "steer",
    "boostT",
    "boostCd",
    "flipped",
    "flipT",
    "engine",
    "hp",
    "wheelSpin",
    "rotor",
    "id",
    "destroyedAt",
    "burnt",
];

/// Las claves de la entrada de `stepPlayer`.
const ENTRADA: [&str; 6] = ["moveX", "moveZ", "yaw", "pitch", "buttons", "equipped"];

/// Las claves de `vehicle` bajo `vehicle.` en los eventos.
const EVENTOS_VEHICULO: [&str; 5] = [
    "vehicle.crashSpeed",
    "vehicle.landedSpeed",
    "vehicle.drowned",
    "vehicle.flippedNow",
    "vehicle.rotorStrike",
];

/// Lo que lee `findVaultableVehicle` de un vehículo del mundo.
const SALTABLE: [&str; 10] = [
    "type",
    "x",
    "y",
    "z",
    "heading",
    "vx",
    "vz",
    "id",
    "destroyedAt",
    "burnt",
];

/// Los campos del estado, armados una sola vez: los lectores los usan en cada paso.
fn lista_estado() -> &'static [&'static str] {
    static LISTA: OnceLock<Vec<&'static str>> = OnceLock::new();
    LISTA.get_or_init(|| {
        let mut v: Vec<&'static str> = ESTADO.to_vec();
        v.push("ridingAttraction");
        v.extend(PASEO);
        v
    })
}

/// Los campos de los eventos, armados una sola vez.
fn lista_eventos() -> &'static [&'static str] {
    static LISTA: OnceLock<Vec<&'static str>> = OnceLock::new();
    LISTA.get_or_init(|| {
        let mut v: Vec<&'static str> = EVENTOS.to_vec();
        v.extend(EVENTOS_VEHICULO);
        v
    })
}

/// `CAMPOS_ESTADO`, con `ridingAttraction` seguido de `ridingAttraction.<clave de Paseo>`.
pub fn campos_estado() -> Vec<&'static str> {
    lista_estado().to_vec()
}

/// La entrada de `stepPlayer`.
pub fn campos_entrada() -> Vec<&'static str> {
    ENTRADA.to_vec()
}

/// `CAMPOS_EVENTOS` sin `vehicle`, y luego `vehicle.<clave>`.
pub fn campos_eventos() -> Vec<&'static str> {
    lista_eventos().to_vec()
}

/// `CAMPOS_VEHICULO`.
pub fn campos_vehiculo() -> Vec<&'static str> {
    VEHICULO.to_vec()
}

/// Lo que lee `findVaultableVehicle` de un vehículo del mundo.
pub fn campos_saltable() -> Vec<&'static str> {
    SALTABLE.to_vec()
}

/// Lee los campos de `campos` en orden desde `desde`, con el nombre del campo en cada error.
struct Lector<'a> {
    r: &'a Registro,
    campos: &'static [&'static str],
    desde: usize,
    pos: usize,
}

impl<'a> Lector<'a> {
    fn nuevo(
        r: &'a Registro,
        desde: usize,
        campos: &'static [&'static str],
    ) -> Result<Self, String> {
        let fin = desde + campos.len();
        if r.tipos.len() < fin || r.nums.len() < fin {
            return Err(format!(
                "registro corto: hay {} campos y se piden hasta el {fin}",
                r.tipos.len().min(r.nums.len())
            ));
        }
        Ok(Self {
            r,
            campos,
            desde,
            pos: 0,
        })
    }

    /// El siguiente campo: su nombre, su tipo y su número. `nombre` es el que el lector espera en esa posición.
    fn sig(&mut self, nombre: &str) -> (&'static str, u8, f64) {
        let c = self.campos[self.pos];
        debug_assert_eq!(c, nombre, "el lector se salió del orden de los campos");
        let i = self.desde + self.pos;
        self.pos += 1;
        (c, self.r.tipos[i], self.r.nums[i])
    }

    fn texto_de(&self, c: &str, n: f64) -> Result<&'a str, String> {
        self.r
            .textos
            .get(n as usize)
            .map(String::as_str)
            .ok_or_else(|| format!("{c}: texto fuera del registro"))
    }

    fn num(&mut self, nombre: &str) -> Result<f64, String> {
        match self.sig(nombre) {
            (_, T_NUM, n) => Ok(n),
            (c, t, _) => Err(format!("{c}: se esperaba un número y vino el tipo {t}")),
        }
    }

    fn bool(&mut self, nombre: &str) -> Result<bool, String> {
        match self.sig(nombre) {
            (_, T_BOOL, n) => Ok(n != 0.0),
            (c, t, _) => Err(format!("{c}: se esperaba un booleano y vino el tipo {t}")),
        }
    }

    fn texto(&mut self, nombre: &str) -> Result<&'a str, String> {
        match self.sig(nombre) {
            (c, T_TEXTO, n) => self.texto_de(c, n),
            (c, t, _) => Err(format!("{c}: se esperaba un texto y vino el tipo {t}")),
        }
    }

    /// Un texto que debe ser uno de `lista` (devuelve el de la lista, que es estático).
    fn texto_de_lista(
        &mut self,
        nombre: &str,
        lista: &[&'static str],
    ) -> Result<&'static str, String> {
        let s = self.texto(nombre)?;
        lista
            .iter()
            .copied()
            .find(|e| *e == s)
            .ok_or_else(|| format!("{nombre}: valor desconocido {s:?}"))
    }

    /// Un número que puede faltar (`undefined`).
    fn opt_num(&mut self, nombre: &str) -> Result<Option<f64>, String> {
        match self.sig(nombre) {
            (_, T_AUSENTE, _) => Ok(None),
            (_, T_NUM, n) => Ok(Some(n)),
            (c, t, _) => Err(format!(
                "{c}: se esperaba un número o nada y vino el tipo {t}"
            )),
        }
    }

    /// Un booleano que puede faltar (`undefined`).
    fn opt_bool(&mut self, nombre: &str) -> Result<Option<bool>, String> {
        match self.sig(nombre) {
            (_, T_AUSENTE, _) => Ok(None),
            (_, T_BOOL, n) => Ok(Some(n != 0.0)),
            (c, t, _) => Err(format!(
                "{c}: se esperaba un booleano o nada y vino el tipo {t}"
            )),
        }
    }

    /// Un texto que puede faltar (`undefined`).
    fn opt_texto(&mut self, nombre: &str) -> Result<Option<&'a str>, String> {
        match self.sig(nombre) {
            (_, T_AUSENTE, _) => Ok(None),
            (c, T_TEXTO, n) => self.texto_de(c, n).map(Some),
            (c, t, _) => Err(format!(
                "{c}: se esperaba un texto o nada y vino el tipo {t}"
            )),
        }
    }

    /// La veracidad de JS de un campo que puede faltar: `None` si falta; `null` y los falsos son `false`.
    fn veracidad(&mut self, nombre: &str) -> Result<Option<bool>, String> {
        match self.sig(nombre) {
            (_, T_AUSENTE, _) => Ok(None),
            (_, T_NULO, _) => Ok(Some(false)),
            (_, T_BOOL, n) => Ok(Some(n != 0.0)),
            (_, T_NUM, n) => Ok(Some(n != 0.0 && !n.is_nan())),
            (c, T_TEXTO, n) => Ok(Some(!self.texto_de(c, n)?.is_empty())),
            (_, _, _) => Ok(Some(true)),
        }
    }
}

/// Los textos de `PLAYER_STATE` y de `MOVE_MODE` (`config_datos`).
const ESTADOS: [&str; 9] = [
    ps::LOBBY,
    ps::PLANE,
    ps::SKYDIVING,
    ps::PARACHUTING,
    ps::GROUND,
    ps::VEHICLE,
    ps::SWIMMING,
    ps::DEAD,
    ps::SPECTATING,
];
const MODOS: [&str; 26] = [
    mm::IDLE,
    mm::STAND,
    mm::WALK,
    mm::CROUCH_IDLE,
    mm::CROUCH_WALK,
    mm::SPRINT,
    mm::SLIDE,
    mm::VAULT,
    mm::VAULT_CLIMB,
    mm::VAULT_HOOD,
    mm::VAULT_WINDOW,
    mm::JUMP,
    mm::FALL,
    mm::SWIM,
    mm::SWIM_FAST,
    mm::SWIM_IDLE,
    mm::SWIMMING,
    mm::SEATED,
    mm::WALK_CABIN,
    mm::RAMP_JUMP,
    mm::DEPLOYED,
    mm::REVIVING,
    mm::PRONE_IDLE,
    mm::PRONE_CRAWL,
    mm::VEHICLE,
    mm::DIVE,
];
/// Las fases de `Paseo`.
const FASES: [&str; 3] = ["enter", "in", "exit"];

/// El estado del jugador desde `desde`. `downed` y `shield` se leen como los lee `stepPlayer` (veracidad y `> 0`); la
/// atracción solo se modela si es la rueda (`type: 'ferris'`), cualquier otra se lee como sin paseo.
pub fn leer_estado(r: &Registro, desde: usize) -> Result<EstadoJugador, String> {
    let mut l = Lector::nuevo(r, desde, lista_estado())?;
    let l = &mut l;
    let mut e = EstadoJugador::nuevo();
    e.x = l.num("x")?;
    e.y = l.num("y")?;
    e.z = l.num("z")?;
    e.vx = l.num("vx")?;
    e.vz = l.num("vz")?;
    e.vy = l.num("vy")?;
    e.yaw = l.num("yaw")?;
    e.pitch = l.num("pitch")?;
    e.on_ground = l.bool("onGround")?;
    e.state = l.texto_de_lista("state", &ESTADOS)?;
    e.move_mode = l.texto_de_lista("moveMode", &MODOS)?;
    e.vehicle_id = match l.sig("vehicleId") {
        (_, T_NULO, _) => None,
        (c, T_TEXTO, n) => Some(l.texto_de(c, n)?.to_string()),
        (c, t, _) => {
            return Err(format!(
                "{c}: se esperaba un texto o null y vino el tipo {t}"
            ))
        }
    };
    e.seat = l.num("seat")?;
    e.walk_phase = l.num("walkPhase")?;
    e.is_crouching = l.bool("isCrouching")?;
    e.is_prone = l.bool("isProne")?;
    e.is_diving = l.bool("isDiving")?;
    e.prone_lock_timer = l.num("proneLockTimer")?;
    e.is_sliding = l.bool("isSliding")?;
    e.is_swimming = l.bool("isSwimming")?;
    e.is_vaulting = l.bool("isVaulting")?;
    e.is_healing = l.bool("isHealing")?;
    e.equipped = l.texto("equipped")?.to_string();
    e.deploy_timer = l.num("deployTimer")?;
    e.coyote_timer = l.num("coyoteTimer")?;
    e.jump_buffer_timer = l.num("jumpBufferTimer")?;
    e.air_jump_used = l.bool("airJumpUsed")?;
    e.prev_jump_held = l.bool("prevJumpHeld")?;
    e.prev_crouch_held = l.bool("prevCrouchHeld")?;
    e.prev_slide_held = l.bool("prevSlideHeld")?;
    e.prev_prone_held = l.bool("prevProneHeld")?;
    e.cover_mode = l.num("coverMode")?;
    e.cover_nx = l.num("coverNx")?;
    e.cover_nz = l.num("coverNz")?;
    e.cover_top = l.num("coverTop")?;
    e.cover_side = l.num("coverSide")?;
    e.cover_peek = l.num("coverPeek")?;
    e.prev_cover_held = l.bool("prevCoverHeld")?;
    e.slide_timer = l.num("slideTimer")?;
    e.slide_cooldown_timer = l.num("slideCooldownTimer")?;
    e.slide_speed = l.num("slideSpeed")?;
    e.slide_dir_x = l.num("slideDirX")?;
    e.slide_dir_z = l.num("slideDirZ")?;
    e.vault_timer = l.num("vaultTimer")?;
    e.vault_duration = l.num("vaultDuration")?;
    e.vault_start_x = l.num("vaultStartX")?;
    e.vault_start_y = l.num("vaultStartY")?;
    e.vault_start_z = l.num("vaultStartZ")?;
    e.vault_end_x = l.num("vaultEndX")?;
    e.vault_end_y = l.num("vaultEndY")?;
    e.vault_end_z = l.num("vaultEndZ")?;
    e.vault_apex_y = l.num("vaultApexY")?;
    e.vault_mode = l.texto_de_lista("vaultMode", &MODOS)?;
    e.jump_start_altitude = l.num("jumpStartAltitude")?;
    e.current_descent_speed = l.num("currentDescentSpeed")?;
    e.air_momentum_x = l.num("airMomentumX")?;
    e.air_momentum_z = l.num("airMomentumZ")?;
    e.air_peak_y = l.num("airPeakY")?;
    e.current_ground_clearance = l.num("currentGroundClearance")?;
    e.prev_parachute_held = l.opt_bool("prevParachuteHeld")?;
    e.parachute_toggle_cooldown = l.opt_num("parachuteToggleCooldown")?;
    e.swim_climb_t = l.opt_num("swimClimbT")?;
    e.downed = l.veracidad("downed")?;
    // `state.shield > 0`: un número, y un booleano como 1 o 0 (`true > 0`)
    e.shield = match l.sig("shield") {
        (_, T_AUSENTE, _) => None,
        (_, T_NULO, _) => Some(0.0),
        (_, T_NUM | T_BOOL, n) => Some(n),
        (c, t, _) => return Err(format!("{c}: se esperaba un número y vino el tipo {t}")),
    };
    e.riding_attraction = leer_paseo(l)?;
    Ok(e)
}

/// `ridingAttraction` y sus claves: solo la rueda se modela; otra atracción, o ninguna, es `None`.
fn leer_paseo(l: &mut Lector) -> Result<Option<Paseo>, String> {
    let (_, t, _) = l.sig("ridingAttraction");
    let es_objeto = t == T_OBJETO;
    // `type` decide si es la rueda; el resto de las claves se leen solo entonces
    let tipo = l.opt_texto("ridingAttraction.type");
    let es_rueda = es_objeto && matches!(tipo, Ok(Some("ferris")));
    if !es_rueda {
        l.pos += PASEO.len() - 1;
        return Ok(None);
    }
    let cabin_index = l.num("ridingAttraction.cabinIndex")?;
    let slot = l.num("ridingAttraction.slot")?;
    let phase = l.texto_de_lista("ridingAttraction.phase", &FASES)?;
    Ok(Some(Paseo {
        cabin_index,
        slot,
        phase,
        since: l.num("ridingAttraction.since")?,
        walk: l.num("ridingAttraction.walk")?,
        wx: l.num("ridingAttraction.wx")?,
        wy: l.num("ridingAttraction.wy")?,
        wz: l.num("ridingAttraction.wz")?,
        gy: l.num("ridingAttraction.gy")?,
        lx: l.num("ridingAttraction.lx")?,
        lz: l.num("ridingAttraction.lz")?,
        seated: l.bool("ridingAttraction.seated")?,
    }))
}

/// Escribe el estado con todos los campos de `campos_estado`. `downed` y `shield` no se escriben (`T_AUSENTE`): Rust
/// no los cambia. Un `ridingAttraction` en `None` tampoco (`T_AUSENTE`: JS deja el suyo).
pub fn escribir_estado(e: &EstadoJugador, r: &mut Registro) {
    r.num(e.x);
    r.num(e.y);
    r.num(e.z);
    r.num(e.vx);
    r.num(e.vz);
    r.num(e.vy);
    r.num(e.yaw);
    r.num(e.pitch);
    r.bool(e.on_ground);
    r.texto(e.state);
    r.texto(e.move_mode);
    match &e.vehicle_id {
        Some(id) => r.texto(id),
        None => r.nulo(),
    }
    r.num(e.seat);
    r.num(e.walk_phase);
    r.bool(e.is_crouching);
    r.bool(e.is_prone);
    r.bool(e.is_diving);
    r.num(e.prone_lock_timer);
    r.bool(e.is_sliding);
    r.bool(e.is_swimming);
    r.bool(e.is_vaulting);
    r.bool(e.is_healing);
    r.texto(&e.equipped);
    r.num(e.deploy_timer);
    r.num(e.coyote_timer);
    r.num(e.jump_buffer_timer);
    r.bool(e.air_jump_used);
    r.bool(e.prev_jump_held);
    r.bool(e.prev_crouch_held);
    r.bool(e.prev_slide_held);
    r.bool(e.prev_prone_held);
    r.num(e.cover_mode);
    r.num(e.cover_nx);
    r.num(e.cover_nz);
    r.num(e.cover_top);
    r.num(e.cover_side);
    r.num(e.cover_peek);
    r.bool(e.prev_cover_held);
    r.num(e.slide_timer);
    r.num(e.slide_cooldown_timer);
    r.num(e.slide_speed);
    r.num(e.slide_dir_x);
    r.num(e.slide_dir_z);
    r.num(e.vault_timer);
    r.num(e.vault_duration);
    r.num(e.vault_start_x);
    r.num(e.vault_start_y);
    r.num(e.vault_start_z);
    r.num(e.vault_end_x);
    r.num(e.vault_end_y);
    r.num(e.vault_end_z);
    r.num(e.vault_apex_y);
    r.texto(e.vault_mode);
    r.num(e.jump_start_altitude);
    r.num(e.current_descent_speed);
    r.num(e.air_momentum_x);
    r.num(e.air_momentum_z);
    r.num(e.air_peak_y);
    r.num(e.current_ground_clearance);
    r.opt_bool(e.prev_parachute_held);
    r.opt_num(e.parachute_toggle_cooldown);
    r.opt_num(e.swim_climb_t);
    // `downed` y `shield`: Rust no los cambia
    r.ausente();
    r.ausente();
    match &e.riding_attraction {
        Some(p) => {
            r.poner(T_OBJETO, 0.0);
            r.texto("ferris");
            r.num(p.cabin_index);
            r.num(p.slot);
            r.texto(p.phase);
            r.num(p.since);
            r.num(p.walk);
            r.num(p.wx);
            r.num(p.wy);
            r.num(p.wz);
            r.num(p.gy);
            r.num(p.lx);
            r.num(p.lz);
            r.bool(p.seated);
        }
        None => {
            for _ in 0..=PASEO.len() {
                r.ausente();
            }
        }
    }
}

/// La entrada de `stepPlayer` desde `desde`: `buttons` ausente es 0 (`undefined >>> 0`) y las demás claves pueden faltar.
pub fn leer_entrada(r: &Registro, desde: usize) -> Result<Entrada, String> {
    let mut l = Lector::nuevo(r, desde, &ENTRADA)?;
    let l = &mut l;
    let move_x = l.opt_num("moveX")?;
    let move_z = l.opt_num("moveZ")?;
    let yaw = l.opt_num("yaw")?;
    let pitch = l.opt_num("pitch")?;
    let buttons = l.opt_num("buttons")?.unwrap_or(0.0);
    let equipped = l.opt_texto("equipped")?.map(str::to_string);
    Ok(Entrada {
        buttons,
        move_x,
        move_z,
        yaw,
        pitch,
        equipped,
    })
}

/// Los eventos desde `desde`. Los tres que `stepPlayer` crea a medio camino (`diveStarted`, `diveLanded` y
/// `climbedOutOfWater`) cuentan: ausentes son `None`.
pub fn leer_eventos(r: &Registro, desde: usize) -> Result<Eventos, String> {
    let mut l = Lector::nuevo(r, desde, lista_eventos())?;
    let l = &mut l;
    let mut ev = Eventos::nuevos();
    ev.jumped = l.bool("jumped")?;
    ev.air_jumped = l.bool("airJumped")?;
    ev.landed = l.bool("landed")?;
    ev.from_parachute = l.bool("fromParachute")?;
    ev.landing_impact_speed = l.num("landingImpactSpeed")?;
    ev.fall_distance = l.num("fallDistance")?;
    ev.was_unprotected_skydive = l.bool("wasUnprotectedSkydive")?;
    ev.landed_in_deep_water = l.bool("landedInDeepWater")?;
    ev.water_depth = l.num("waterDepth")?;
    ev.entered_water = l.bool("enteredWater")?;
    ev.exited_water = l.bool("exitedWater")?;
    ev.vault_started = l.bool("vaultStarted")?;
    ev.vault_break_window_id = match l.sig("vaultBreakWindowId") {
        (_, T_NULO, _) => Valor::Nulo,
        (_, T_NUM, n) => Valor::Num(n),
        (_, T_BOOL, n) => Valor::Bool(n != 0.0),
        (c, T_TEXTO, n) => Valor::Texto(l.texto_de(c, n)?.to_string()),
        (c, t, _) => return Err(format!("{c}: tipo {t} sin representación")),
    };
    ev.slide_started = l.bool("slideStarted")?;
    ev.slide_ended = l.bool("slideEnded")?;
    ev.slide_ended_to_crouch = l.bool("slideEndedToCrouch")?;
    ev.parachute_opened = l.bool("parachuteOpened")?;
    ev.parachute_closed = l.bool("parachuteClosed")?;
    ev.cancel_heal = l.bool("cancelHeal")?;
    ev.step_up_delta_y = l.num("stepUpDeltaY")?;
    ev.moved_horiz_dist = l.num("movedHorizDist")?;
    ev.dive_started = l.opt_bool("diveStarted")?;
    ev.dive_landed = l.opt_bool("diveLanded")?;
    ev.climbed_out_of_water = l.opt_bool("climbedOutOfWater")?;
    ev.vehicle = EventosVehiculo {
        crash_speed: l.num("vehicle.crashSpeed")?,
        landed_speed: l.num("vehicle.landedSpeed")?,
        drowned: l.bool("vehicle.drowned")?,
        flipped_now: l.bool("vehicle.flippedNow")?,
        rotor_strike: l.num("vehicle.rotorStrike")?,
    };
    Ok(ev)
}

/// Escribe los eventos con todos los campos de `campos_eventos`; los tres de medio camino ausentes van `T_AUSENTE`.
pub fn escribir_eventos(ev: &Eventos, r: &mut Registro) {
    r.bool(ev.jumped);
    r.bool(ev.air_jumped);
    r.bool(ev.landed);
    r.bool(ev.from_parachute);
    r.num(ev.landing_impact_speed);
    r.num(ev.fall_distance);
    r.bool(ev.was_unprotected_skydive);
    r.bool(ev.landed_in_deep_water);
    r.num(ev.water_depth);
    r.bool(ev.entered_water);
    r.bool(ev.exited_water);
    r.bool(ev.vault_started);
    match &ev.vault_break_window_id {
        Valor::Num(n) => r.num(*n),
        Valor::Bool(b) => r.bool(*b),
        Valor::Texto(s) => r.texto(s),
        _ => r.nulo(),
    }
    r.bool(ev.slide_started);
    r.bool(ev.slide_ended);
    r.bool(ev.slide_ended_to_crouch);
    r.bool(ev.parachute_opened);
    r.bool(ev.parachute_closed);
    r.bool(ev.cancel_heal);
    r.num(ev.step_up_delta_y);
    r.num(ev.moved_horiz_dist);
    r.opt_bool(ev.dive_started);
    r.opt_bool(ev.dive_landed);
    r.opt_bool(ev.climbed_out_of_water);
    r.num(ev.vehicle.crash_speed);
    r.num(ev.vehicle.landed_speed);
    r.bool(ev.vehicle.drowned);
    r.bool(ev.vehicle.flipped_now);
    r.num(ev.vehicle.rotor_strike);
}

/// Los textos de `id`: el del servidor es texto; `null` y ausente son sin id.
fn leer_id(l: &mut Lector) -> Result<Option<String>, String> {
    match l.sig("id") {
        (_, T_AUSENTE | T_NULO, _) => Ok(None),
        (c, T_TEXTO, n) => Ok(Some(l.texto_de(c, n)?.to_string())),
        (c, t, _) => Err(format!("{c}: se esperaba un texto y vino el tipo {t}")),
    }
}

/// `destroyedAt` solo se lee por su veracidad (`veh.destroyedAt || veh.burnt`): `null` es como ausente.
fn leer_destruido(l: &mut Lector) -> Result<Option<f64>, String> {
    match l.sig("destroyedAt") {
        (_, T_AUSENTE | T_NULO, _) => Ok(None),
        (_, T_NUM, n) => Ok(Some(n)),
        (_, T_BOOL, n) => Ok(Some(n)),
        (c, t, _) => Err(format!("{c}: se esperaba un número y vino el tipo {t}")),
    }
}

/// Un vehículo completo (`CAMPOS_VEHICULO`) desde `desde`. El tipo puede ser cualquier texto: uno desconocido lo
/// resuelve `tipo_vehiculo` al usarlo.
pub fn leer_vehiculo(r: &Registro, desde: usize) -> Result<EstadoVehiculo, String> {
    let mut l = Lector::nuevo(r, desde, &VEHICULO)?;
    let l = &mut l;
    let tipo = l.texto("type")?.to_string();
    let mut v = EstadoVehiculo::nuevo(&tipo, 0.0, 0.0, 0.0, 0.0);
    v.x = l.num("x")?;
    v.y = l.num("y")?;
    v.z = l.num("z")?;
    v.heading = l.num("heading")?;
    v.vx = l.num("vx")?;
    v.vy = l.num("vy")?;
    v.vz = l.num("vz")?;
    v.speed = l.num("speed")?;
    v.yaw_rate = l.num("yawRate")?;
    v.pitch = l.num("pitch")?;
    v.roll = l.num("roll")?;
    v.on_ground = l.bool("onGround")?;
    v.steer = l.num("steer")?;
    v.boost_t = l.num("boostT")?;
    v.boost_cd = l.num("boostCd")?;
    v.flipped = l.bool("flipped")?;
    v.flip_t = l.num("flipT")?;
    v.engine = l.bool("engine")?;
    v.hp = l.num("hp")?;
    v.wheel_spin = l.num("wheelSpin")?;
    v.rotor = l.num("rotor")?;
    v.id = leer_id(l)?;
    v.destroyed_at = leer_destruido(l)?;
    v.burnt = l.veracidad("burnt")?;
    Ok(v)
}

/// Escribe el vehículo con todos los campos de `campos_vehiculo`; los que faltan (`id`, `destroyedAt`, `burnt`) van
/// `T_AUSENTE`.
pub fn escribir_vehiculo(v: &EstadoVehiculo, r: &mut Registro) {
    r.texto(&v.tipo);
    r.num(v.x);
    r.num(v.y);
    r.num(v.z);
    r.num(v.heading);
    r.num(v.vx);
    r.num(v.vy);
    r.num(v.vz);
    r.num(v.speed);
    r.num(v.yaw_rate);
    r.num(v.pitch);
    r.num(v.roll);
    r.bool(v.on_ground);
    r.num(v.steer);
    r.num(v.boost_t);
    r.num(v.boost_cd);
    r.bool(v.flipped);
    r.num(v.flip_t);
    r.bool(v.engine);
    r.num(v.hp);
    r.num(v.wheel_spin);
    r.num(v.rotor);
    match &v.id {
        Some(id) => r.texto(id),
        None => r.ausente(),
    }
    r.opt_num(v.destroyed_at);
    r.opt_bool(v.burnt);
}

/// Un vehículo del mundo con lo que lee `findVaultableVehicle` (`campos_saltable`); lo demás queda como en
/// `createVehicleState`.
pub fn leer_saltable(r: &Registro, desde: usize) -> Result<EstadoVehiculo, String> {
    let mut l = Lector::nuevo(r, desde, &SALTABLE)?;
    let l = &mut l;
    let tipo = l.texto("type")?.to_string();
    let mut v = EstadoVehiculo::nuevo(&tipo, 0.0, 0.0, 0.0, 0.0);
    v.x = l.num("x")?;
    v.y = l.num("y")?;
    v.z = l.num("z")?;
    v.heading = l.num("heading")?;
    v.vx = l.num("vx")?;
    v.vz = l.num("vz")?;
    v.id = leer_id(l)?;
    v.destroyed_at = leer_destruido(l)?;
    v.burnt = l.veracidad("burnt")?;
    Ok(v)
}
