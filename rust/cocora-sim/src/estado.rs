//! Estado del jugador, entrada y eventos de un paso (`createPlayerKinematicState`, la entrada de `stepPlayer` y
//! `createStepEvents` de `shared/physics/playerController.js`).

use crate::config_datos::{move_mode, parachute_config, player_state};
use crate::rueda::Paseo;
use crate::vehiculo::{EstadoVehiculo, EventosVehiculo};
use cocora_map::huella::Valor;

/// `createPlayerKinematicState()`: el estado cinemático del jugador. Los campos que JS crea a medio camino o que pone
/// el servidor van como `Option`: `None` es una clave que el objeto de JS no tiene (`undefined`).
#[derive(Clone, Debug, PartialEq)]
pub struct EstadoJugador {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vz: f64,
    pub vy: f64,
    pub yaw: f64,
    pub pitch: f64,
    pub on_ground: bool,
    /// `PLAYER_STATE`
    pub state: &'static str,
    /// `MOVE_MODE`
    pub move_mode: &'static str,
    /// `vehicleId` (`null` a pie)
    pub vehicle_id: Option<String>,
    pub seat: f64,
    pub walk_phase: f64,
    pub is_crouching: bool,
    pub is_prone: bool,
    pub is_diving: bool,
    pub prone_lock_timer: f64,
    pub is_sliding: bool,
    pub is_swimming: bool,
    pub is_vaulting: bool,
    pub is_healing: bool,
    pub equipped: String,
    pub deploy_timer: f64,
    pub coyote_timer: f64,
    pub jump_buffer_timer: f64,
    /// `airJumpUsed`: ya gastó el segundo salto de este vuelo
    pub air_jump_used: bool,
    pub prev_jump_held: bool,
    pub prev_crouch_held: bool,
    pub prev_slide_held: bool,
    pub prev_prone_held: bool,
    pub cover_mode: f64,
    pub cover_nx: f64,
    pub cover_nz: f64,
    pub cover_top: f64,
    pub cover_side: f64,
    pub cover_peek: f64,
    pub prev_cover_held: bool,
    pub slide_timer: f64,
    pub slide_cooldown_timer: f64,
    pub slide_speed: f64,
    pub slide_dir_x: f64,
    pub slide_dir_z: f64,
    pub vault_timer: f64,
    pub vault_duration: f64,
    pub vault_start_x: f64,
    pub vault_start_y: f64,
    pub vault_start_z: f64,
    pub vault_end_x: f64,
    pub vault_end_y: f64,
    pub vault_end_z: f64,
    pub vault_apex_y: f64,
    /// `MOVE_MODE` de la clase del salto en curso
    pub vault_mode: &'static str,
    pub jump_start_altitude: f64,
    pub current_descent_speed: f64,
    pub air_momentum_x: f64,
    pub air_momentum_z: f64,
    pub air_peak_y: f64,
    pub current_ground_clearance: f64,
    // Creados por stepPlayer la primera vez que los necesita
    pub prev_parachute_held: Option<bool>,
    pub parachute_toggle_cooldown: Option<f64>,
    pub swim_climb_t: Option<f64>,
    // Puestos por el servidor
    pub downed: Option<bool>,
    pub shield: Option<f64>,
    /// `ridingAttraction`: el paseo en la Luna del Río (lo pone el servidor; `None` a pie)
    pub riding_attraction: Option<Paseo>,
}

impl EstadoJugador {
    /// `createPlayerKinematicState()` sin cambios.
    pub fn nuevo() -> Self {
        Self {
            x: 0.0,
            y: 20.0,
            z: 0.0,
            vx: 0.0,
            vz: 0.0,
            vy: 0.0,
            yaw: 0.0,
            pitch: 0.0,
            on_ground: false,
            state: player_state::GROUND,
            move_mode: move_mode::IDLE,
            vehicle_id: None,
            seat: -1.0,
            walk_phase: 0.0,
            is_crouching: false,
            is_prone: false,
            is_diving: false,
            prone_lock_timer: 0.0,
            is_sliding: false,
            is_swimming: false,
            is_vaulting: false,
            is_healing: false,
            equipped: "fists".to_string(),
            deploy_timer: 0.0,
            coyote_timer: 0.0,
            jump_buffer_timer: 0.0,
            air_jump_used: false,
            prev_jump_held: false,
            prev_crouch_held: false,
            prev_slide_held: false,
            prev_prone_held: false,
            cover_mode: 0.0,
            cover_nx: 0.0,
            cover_nz: 0.0,
            cover_top: 0.0,
            cover_side: 0.0,
            cover_peek: 0.0,
            prev_cover_held: false,
            slide_timer: 0.0,
            slide_cooldown_timer: 0.0,
            slide_speed: 0.0,
            slide_dir_x: 0.0,
            slide_dir_z: 1.0,
            vault_timer: 0.0,
            vault_duration: 0.42,
            vault_start_x: 0.0,
            vault_start_y: 0.0,
            vault_start_z: 0.0,
            vault_end_x: 0.0,
            vault_end_y: 0.0,
            vault_end_z: 0.0,
            vault_apex_y: 0.0,
            vault_mode: move_mode::VAULT,
            jump_start_altitude: parachute_config::PLANE_HEIGHT_ABOVE_VALLEY,
            current_descent_speed: 0.0,
            air_momentum_x: 0.0,
            air_momentum_z: 0.0,
            air_peak_y: 20.0,
            current_ground_clearance: 0.0,
            prev_parachute_held: None,
            parachute_toggle_cooldown: None,
            swim_climb_t: None,
            downed: None,
            shield: None,
            riding_attraction: None,
        }
    }

    /// El estado como objeto de JS, con las claves de `CAMPOS_ESTADO` (`tools/rust/huellaSim.mjs`); un `None` no se
    /// escribe.
    pub fn valor(&self) -> Valor {
        let n = Valor::Num;
        let b = Valor::Bool;
        let t = |s: &str| Valor::Texto(s.to_string());
        let mut o: Vec<(&str, Valor)> = vec![
            ("x", n(self.x)),
            ("y", n(self.y)),
            ("z", n(self.z)),
            ("vx", n(self.vx)),
            ("vz", n(self.vz)),
            ("vy", n(self.vy)),
            ("yaw", n(self.yaw)),
            ("pitch", n(self.pitch)),
            ("onGround", b(self.on_ground)),
            ("state", t(self.state)),
            ("moveMode", t(self.move_mode)),
            (
                "vehicleId",
                self.vehicle_id.as_deref().map_or(Valor::Nulo, t),
            ),
            ("seat", n(self.seat)),
            ("walkPhase", n(self.walk_phase)),
            ("isCrouching", b(self.is_crouching)),
            ("isProne", b(self.is_prone)),
            ("isDiving", b(self.is_diving)),
            ("proneLockTimer", n(self.prone_lock_timer)),
            ("isSliding", b(self.is_sliding)),
            ("isSwimming", b(self.is_swimming)),
            ("isVaulting", b(self.is_vaulting)),
            ("isHealing", b(self.is_healing)),
            ("equipped", t(&self.equipped)),
            ("deployTimer", n(self.deploy_timer)),
            ("coyoteTimer", n(self.coyote_timer)),
            ("jumpBufferTimer", n(self.jump_buffer_timer)),
            ("airJumpUsed", b(self.air_jump_used)),
            ("prevJumpHeld", b(self.prev_jump_held)),
            ("prevCrouchHeld", b(self.prev_crouch_held)),
            ("prevSlideHeld", b(self.prev_slide_held)),
            ("prevProneHeld", b(self.prev_prone_held)),
            ("coverMode", n(self.cover_mode)),
            ("coverNx", n(self.cover_nx)),
            ("coverNz", n(self.cover_nz)),
            ("coverTop", n(self.cover_top)),
            ("coverSide", n(self.cover_side)),
            ("coverPeek", n(self.cover_peek)),
            ("prevCoverHeld", b(self.prev_cover_held)),
            ("slideTimer", n(self.slide_timer)),
            ("slideCooldownTimer", n(self.slide_cooldown_timer)),
            ("slideSpeed", n(self.slide_speed)),
            ("slideDirX", n(self.slide_dir_x)),
            ("slideDirZ", n(self.slide_dir_z)),
            ("vaultTimer", n(self.vault_timer)),
            ("vaultDuration", n(self.vault_duration)),
            ("vaultStartX", n(self.vault_start_x)),
            ("vaultStartY", n(self.vault_start_y)),
            ("vaultStartZ", n(self.vault_start_z)),
            ("vaultEndX", n(self.vault_end_x)),
            ("vaultEndY", n(self.vault_end_y)),
            ("vaultEndZ", n(self.vault_end_z)),
            ("vaultApexY", n(self.vault_apex_y)),
            ("vaultMode", t(self.vault_mode)),
            ("jumpStartAltitude", n(self.jump_start_altitude)),
            ("currentDescentSpeed", n(self.current_descent_speed)),
            ("airMomentumX", n(self.air_momentum_x)),
            ("airMomentumZ", n(self.air_momentum_z)),
            ("airPeakY", n(self.air_peak_y)),
            ("currentGroundClearance", n(self.current_ground_clearance)),
        ];
        let opcionales = [
            ("prevParachuteHeld", self.prev_parachute_held.map(b)),
            (
                "parachuteToggleCooldown",
                self.parachute_toggle_cooldown.map(n),
            ),
            ("swimClimbT", self.swim_climb_t.map(n)),
            ("downed", self.downed.map(b)),
            ("shield", self.shield.map(n)),
        ];
        o.extend(
            opcionales
                .into_iter()
                .filter_map(|(k, v)| v.map(|v| (k, v))),
        );
        if let Some(p) = &self.riding_attraction {
            o.push(("ridingAttraction", p.valor()));
        }
        Valor::Objeto(o.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
    }
}

/// La entrada de un paso (`{ seq, buttons, moveX, moveZ, yaw, pitch, equipped }`). `None` es una clave ausente.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Entrada {
    /// `buttons` tal como llega (se lee con `>>> 0`)
    pub buttons: f64,
    pub move_x: Option<f64>,
    pub move_z: Option<f64>,
    pub yaw: Option<f64>,
    pub pitch: Option<f64>,
    pub equipped: Option<String>,
}

/// Las opciones de `stepPlayer`.
#[derive(Debug, Default)]
pub struct Opciones<'a> {
    /// `options.reloading`
    pub reloading: bool,
    /// `options.vehicle`: el vehículo en que va (estado `VEHICLE`); el conductor lo mueve en su paso
    pub vehiculo: Option<&'a mut EstadoVehiculo>,
    /// `options.vaultVehicles`: los vehículos del mundo, que se saltan por encima del capó
    pub vehiculos_saltables: Option<&'a [EstadoVehiculo]>,
}

/// `createStepEvents()`
#[derive(Clone, Debug, PartialEq)]
pub struct Eventos {
    pub jumped: bool,
    /// `airJumped`: segundo salto, en el aire
    pub air_jumped: bool,
    pub landed: bool,
    pub from_parachute: bool,
    pub landing_impact_speed: f64,
    pub fall_distance: f64,
    pub was_unprotected_skydive: bool,
    pub landed_in_deep_water: bool,
    pub water_depth: f64,
    pub entered_water: bool,
    pub exited_water: bool,
    pub vault_started: bool,
    /// `vaultBreakWindowId`: `null` o el id de la ventana que se rompe al saltar
    pub vault_break_window_id: Valor,
    pub slide_started: bool,
    pub slide_ended: bool,
    pub slide_ended_to_crouch: bool,
    pub parachute_opened: bool,
    pub parachute_closed: bool,
    pub cancel_heal: bool,
    pub step_up_delta_y: f64,
    pub moved_horiz_dist: f64,
    /// `vehicle`: los eventos del vehículo que conduce
    pub vehicle: EventosVehiculo,
    /// `diveStarted`, `diveLanded` y `climbedOutOfWater`: stepPlayer los crea a medio camino y resetStepEvents no los
    /// borra (una vez puestos quedan en true). `None` es la clave ausente.
    pub dive_started: Option<bool>,
    pub dive_landed: Option<bool>,
    pub climbed_out_of_water: Option<bool>,
}

impl Eventos {
    /// `createStepEvents()`
    pub fn nuevos() -> Self {
        Self {
            jumped: false,
            air_jumped: false,
            landed: false,
            from_parachute: false,
            landing_impact_speed: 0.0,
            fall_distance: 0.0,
            was_unprotected_skydive: false,
            landed_in_deep_water: false,
            water_depth: 0.0,
            entered_water: false,
            exited_water: false,
            vault_started: false,
            vault_break_window_id: Valor::Nulo,
            slide_started: false,
            slide_ended: false,
            slide_ended_to_crouch: false,
            parachute_opened: false,
            parachute_closed: false,
            cancel_heal: false,
            step_up_delta_y: 0.0,
            moved_horiz_dist: 0.0,
            vehicle: EventosVehiculo::default(),
            dive_started: None,
            dive_landed: None,
            climbed_out_of_water: None,
        }
    }

    /// `resetStepEvents(ev)`, que también reinicia `ev.vehicle` (las claves creadas a medio camino se quedan)
    pub fn reiniciar(&mut self) {
        let (a, b, c) = (
            self.dive_started,
            self.dive_landed,
            self.climbed_out_of_water,
        );
        *self = Self::nuevos();
        (
            self.dive_started,
            self.dive_landed,
            self.climbed_out_of_water,
        ) = (a, b, c);
    }

    /// Los eventos como objeto de JS, con las claves de `CAMPOS_EVENTOS`.
    pub fn valor(&self) -> Valor {
        let n = Valor::Num;
        let b = Valor::Bool;
        let mut o = Valor::objeto([
            ("jumped", b(self.jumped)),
            ("airJumped", b(self.air_jumped)),
            ("landed", b(self.landed)),
            ("fromParachute", b(self.from_parachute)),
            ("landingImpactSpeed", n(self.landing_impact_speed)),
            ("fallDistance", n(self.fall_distance)),
            ("wasUnprotectedSkydive", b(self.was_unprotected_skydive)),
            ("landedInDeepWater", b(self.landed_in_deep_water)),
            ("waterDepth", n(self.water_depth)),
            ("enteredWater", b(self.entered_water)),
            ("exitedWater", b(self.exited_water)),
            ("vaultStarted", b(self.vault_started)),
            ("vaultBreakWindowId", self.vault_break_window_id.clone()),
            ("slideStarted", b(self.slide_started)),
            ("slideEnded", b(self.slide_ended)),
            ("slideEndedToCrouch", b(self.slide_ended_to_crouch)),
            ("parachuteOpened", b(self.parachute_opened)),
            ("parachuteClosed", b(self.parachute_closed)),
            ("cancelHeal", b(self.cancel_heal)),
            ("stepUpDeltaY", n(self.step_up_delta_y)),
            ("movedHorizDist", n(self.moved_horiz_dist)),
            ("vehicle", self.vehicle.valor()),
        ]);
        let medio_camino = [
            ("diveStarted", self.dive_started),
            ("diveLanded", self.dive_landed),
            ("climbedOutOfWater", self.climbed_out_of_water),
        ];
        for (k, v) in medio_camino {
            if let Some(v) = v {
                o.poner(k, b(v));
            }
        }
        o
    }
}
