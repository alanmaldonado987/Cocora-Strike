// client/js/player/camera.js
// Cámara del jugador local: 1ra/3ra persona, vistas del avión, resorte crítico, sacudidas, head-bob, caída al
// aterrizar y anti-clipping en 3ra persona (raycast + bigotes). Métodos mezclados en LocalPlayerController.prototype.

import * as THREE from 'three';
import {
  WEAPONS,
  MOVEMENT_CONFIG,
  CAMERA_FEEL_CONFIG,
  PLAYER_EYE_HEIGHT,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_PRONE_EYE_HEIGHT,
  PLAYER_SLIDE_EYE_HEIGHT,
  stepCriticallyDampedSpring,
  stepCriticallyDampedSpring3D,
  raycastVoxels,
  PLAYER_STATE,
  MOVE_MODE,
  WATER_LEVEL,
  SWIM_CONFIG,
  getWaterDepthAt,
  damp
} from '/shared/mapData.js';
import { getSettings, updateSettings, thirdPersonFov } from '../core/settings.js';
import { vehicleCameraFor, SEATED_EYE_HEIGHT, seatedEyeDrop } from './vehicleDriving.js';
import { isMobileMode } from '../core/mobile.js';
import { driveKindFor, driverEyeOffset } from '../world/vehicleControls.js';
import { SEATED_FEET_BELOW_SEAT } from '/shared/vehicles.js';
import { M2_MOUNT, clampMountPitch } from './m2Mount.js';
import { coverCameraOffset } from './coverPose.js';
import {
  createShake, addTrauma, legacyShakeToTrauma, stepShake, addFireTrauma, fireShakeTrauma, hitPunch, strafeTiltTarget, STRAFE_TILT,
  TP_CAMERA, coverPeekSide, tpCameraPosition, TP_ADS_FIRST_WEAPONS
} from './gameFeel.js';

const _eyeOff = { back: 0, down: 0 };
/** Desplazamientos de la sacudida de este fotograma (gameFeel.stepShake) */
const _shakeOut = { x: 0, y: 0, roll: 0, pitch: 0, yaw: 0 };
/** Resorte del alabeo del golpe recibido (rad/s) */
const PUNCH_ROLL_OMEGA = 11;

const _camLookDir = new THREE.Vector3();
const _camRightVec = new THREE.Vector3();
const _camBackDir = new THREE.Vector3();
const _camPivot = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _mountSight = new THREE.Vector3();
const _vehUp = new THREE.Vector3();
const _camPos = new THREE.Vector3();
/** Tercera persona pegada: la mirada con la parte de la sacudida que va en el cabeceo (centro de la pantalla) */
const _camShookDir = new THREE.Vector3();
export const _planeAnchor = new THREE.Vector3();

// Margen de seguridad (0.3 unidades) y estructuras reutilizables para anti-clipping de cámara en 3ra persona
export const CAMERA_COLLISION_OFFSET = 0.30;
const _camRaycaster = new THREE.Raycaster();
const _camRayHits = [];
const _camNearbyMeshes = [];
const _camWhiskerOrigin = new THREE.Vector3();
const _camHead = new THREE.Vector3();
const _camProbeDir = new THREE.Vector3();
const _camToSmooth = new THREE.Vector3();

// Espacios cerrados (interiores, pasillos, entre muros): la cámara de 3ra persona se acerca al personaje para que
// el resorte de seguimiento y los giros rápidos no la metan en las paredes. Se mide cada ENCLOSURE_PROBE_SEC con
// rayos desde la cabeza: techo encima y paredes detrás y a los lados.
const ENCLOSURE_PROBE_SEC = 0.12;
/** Radio máximo (m) de un cilindro de colisión que la cámara atraviesa: troncos de árboles y palmas, postes. */
const CAMERA_PASS_TRUNK_R = 0.8;
const _camThroughOrigin = new THREE.Vector3();
const ENCLOSURE_CEILING_M = 3.4;
const ENCLOSURE_WALL_M = 3.2;
const _camPrevRight = new THREE.Vector3();
const _camPrevBack = new THREE.Vector3();
/**
 * Lleva la cámara suavizada `pos` alrededor del jugador lo que giró la vista desde el fotograma anterior (hombro a la
 * derecha y distancia hacia atrás), para que el resorte de seguimiento no retrase el giro.
 */
export function followTurn(pos, prevRight, prevBack, right, back, shoulder, dist) {
  pos.x += (right.x - prevRight.x) * shoulder + (back.x - prevBack.x) * dist;
  pos.y += (right.y - prevRight.y) * shoulder + (back.y - prevBack.y) * dist;
  pos.z += (right.z - prevRight.z) * shoulder + (back.z - prevBack.z) * dist;
}

/**
 * Cambio entre primera y tercera persona (tecla V, o clic derecho por la mira en tercera): la cámara viaja de una vista a
 * la otra en vez de saltar. Más corto al apuntar, que no retrase la mira.
 */
export const VIEW_BLEND = Object.freeze({ switchSec: 0.26, adsSec: 0.13, maxJumpM: 12 });
const _blendFrom = new THREE.Vector3();

/** Suavizado (0..1) de la mezcla entre vistas: arranca y llega sin tirones. */
export function viewBlendEase(u) {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
}

/** Direcciones de las paredes medidas (ángulo respecto a la espalda de la cámara): atrás, diagonales y lados. */
const ENCLOSURE_WALL_ANGLES = [0, 0.7, -0.7, Math.PI / 2, -Math.PI / 2];
/**
 * Ojos sobre el agua al nadar en primera persona (m). Antes se usaba la altura de ojos de estar de pie (0,40 m sobre el
 * agua), 25 cm por encima de la cabeza del cuerpo que ven los demás (medida en el soldado: 0,13 a 0,16 m a crol y de 0,14 a
 * 0,29 m flotando de pie). No se baja del todo hasta ahí: los parches de espuma del río flotan 9 cm sobre el agua y, con
 * los ojos a 15 cm y el vaivén de la vista (5,5 cm), quedaban a ras de la cámara como una losa clara (probado en partida).
 */
export const SWIM_EYE_ABOVE_WATER = Object.freeze({ crawl: 0.25, float: 0.25 });
/** Altura de los ojos sobre los pies al nadar (los pies flotan a SWIM_CONFIG.floatDepth bajo el agua). */
export function swimEyeHeight(moveMode) {
  const crawl = moveMode === MOVE_MODE.SWIM || moveMode === MOVE_MODE.SWIM_FAST;
  return SWIM_CONFIG.floatDepth + (crawl ? SWIM_EYE_ABOVE_WATER.crawl : SWIM_EYE_ABOVE_WATER.float);
}

/** Cámara en espacios cerrados: distancia y hombro (normal / apuntando). */
const INDOOR_CAM = Object.freeze({ dist: 1.85, distAds: 1.45, shoulder: 0.4, shoulderAds: 0.55 });

/** Caja delgada que la cámara atraviesa (postes cuadrados, señales, columnas de reja): ancho máximo en planta (m). */
const CAMERA_PASS_BOX_W = 0.55;
/** Baranda baja que la cámara atraviesa: su parte alta queda al menos esto por debajo del origen del rayo (m). */
const CAMERA_PASS_RAIL_DROP = 0.45;

/**
 * ¿La cámara atraviesa este impacto? Troncos (árbol, palma, poste delgado), cajas delgadas en planta (postes, señales)
 * y barandas por debajo del hombro: chocar con ellos hacía saltar la cámara contra la espalda por un objeto pequeño.
 * El follaje se desvanece cerca de ella (world/foliageFade.js) y un bosque no es un interior.
 * @param {any} hit
 * @param {number} [originY] altura del origen del rayo (para las barandas)
 */
function isThinTrunk(hit, originY = Infinity) {
  const c = hit?.collider;
  if (!c) return false;
  if (c.type === 'cylinder') return c.r <= CAMERA_PASS_TRUNK_R;
  if (c.type !== 'box') return false;
  if (Math.max(c.maxX - c.minX, c.maxZ - c.minZ) <= CAMERA_PASS_BOX_W) return true;
  return c.tag === 'railing' && c.maxY <= originY - CAMERA_PASS_RAIL_DROP;
}

/** Distancia (desde `o`, por `d`) a la que el rayo sale de la caja `c`. */
function boxExitDist(o, d, c) {
  let tMax = Infinity;
  for (const [p, v, lo, hi] of [[o.x, d.x, c.minX, c.maxX], [o.y, d.y, c.minY, c.maxY], [o.z, d.z, c.minZ, c.maxZ]]) {
    if (Math.abs(v) < 1e-9) continue;
    tMax = Math.min(tMax, Math.max((lo - p) / v, (hi - p) / v));
  }
  return Number.isFinite(tMax) ? Math.max(0, tMax) : 0;
}

/**
 * Rayo de la cámara que atraviesa troncos delgados: devuelve el primer impacto que no es un tronco ({ hit, dist }).
 * @param {any} mapData
 * @param {THREE.Vector3} origin
 * @param {THREE.Vector3} dir normalizada
 * @param {number} maxDist
 * @param {boolean} [stopInside] con true, un tronco que el rayo no alcanza a cruzar entero cuenta como impacto: la
 *   cámara (que va al final del rayo) quedaba DENTRO del tronco y se veía su interior
 */
export function cameraRaycast(mapData, origin, dir, maxDist, stopInside = false) {
  let traveled = 0;
  for (let k = 0; k < 4; k++) {
    _camThroughOrigin.copy(origin).addScaledVector(dir, traveled);
    const hit = raycastVoxels(mapData, _camThroughOrigin, dir, maxDist - traveled);
    if (!hit.hit) return { hit: false, dist: maxDist };
    if (!isThinTrunk(hit, origin.y)) return { hit: true, dist: traveled + hit.dist };
    const enter = traveled + hit.dist;
    const c = hit.collider;
    traveled = c.type === 'cylinder' ? enter + c.r * 2 + 0.05 : Math.max(enter + 0.05, boxExitDist(origin, dir, c) + 0.05);
    if (traveled >= maxDist) return stopInside ? { hit: true, dist: enter } : { hit: false, dist: maxDist };
  }
  return { hit: false, dist: maxDist };
}

/**
 * Cuán cerrado está el sitio (0 = campo abierto, 1 = interior): techo encima y paredes cerca de la cámara.
 * @param {any} mapData
 * @param {THREE.Vector3} head
 * @param {number} viewYaw
 */
export function measureEnclosure(mapData, head, viewYaw) {
  _camProbeDir.set(0, 1, 0);
  const ceiling = cameraRaycast(mapData, head, _camProbeDir, ENCLOSURE_CEILING_M).hit ? 1 : 0;
  let walls = 0;
  for (const a of ENCLOSURE_WALL_ANGLES) {
    const yaw = viewYaw + Math.PI + a; // espalda de la cámara ± a
    _camProbeDir.set(Math.sin(yaw), 0, Math.cos(yaw));
    if (cameraRaycast(mapData, head, _camProbeDir, ENCLOSURE_WALL_M).hit) walls++;
  }
  return Math.min(1, ceiling * 0.55 + (walls / ENCLOSURE_WALL_ANGLES.length) * 0.75);
}

export const cameraMethods = {
  onResize(aspect) {
    this.fpRig.setAspect(aspect);
  },

  /** Sacudida (explosión, caída...): se suma a la que haya como trauma (gameFeel.js), no la reemplaza. */
  triggerCameraShake(intensity = 0.24, durationSec = 0.36) {
    this.cameraShake ??= createShake(Math.random() * 100);
    addTrauma(this.cameraShake, legacyShakeToTrauma(intensity, durationSec));
  },

  /** Sacudida pequeña de cada disparo propio, según el arma (gameFeel.js FIRE_SHAKE). */
  addFireShake(weaponId, ads = false) {
    this.cameraShake ??= createShake(Math.random() * 100);
    addFireTrauma(this.cameraShake, weaponId, ads);
    // Tercera persona: empujón de la cámara hacia atrás (solo en profundidad, la mira no se mueve), según el arma
    this.tpKickSpring ??= { value: 0, vel: 0 };
    const k = Math.min(1.4, fireShakeTrauma(weaponId, ads) / 0.2) * (getSettings().shakeIntensity ?? 1);
    this.tpKickSpring.vel += TP_CAMERA.fireKickM * TP_CAMERA.fireKickOmega * 2.7 * k;
  },

  /** Tecla de cambiar de hombro (O por defecto): la cámara de tercera persona pasa al otro lado (se guarda en Ajustes). */
  /**
   * Clic de la rueda: apuntar en tercera persona por la mira (primera persona) o con zoom de cámara (detrás del
   * hombro). Solo en tercera persona a pie; avisa con onTpAimModeChange para el texto en pantalla.
   */
  toggleTpAimMode() {
    if (this.cameraMode !== 'third' || this.state !== PLAYER_STATE.GROUND) return false;
    const mode = getSettings().tpAimMode === 'zoom' ? 'sight' : 'zoom';
    updateSettings({ tpAimMode: mode });
    this.onTpAimModeChange?.(mode);
    return true;
  },

  toggleShoulder() {
    updateSettings({ shoulderLeft: !getSettings().shoulderLeft });
  },

  /** Trauma directo (0..1): pulso de la recarga, golpe recibido. */
  addCameraTrauma(amount) {
    this.cameraShake ??= createShake(Math.random() * 100);
    addTrauma(this.cameraShake, amount);
  },

  /**
   * Bala recibida: la vista se ladea hacia el lado contrario al tirador y tiembla (solo alabeo: no mueve la puntería).
   * @param {number} damage
   * @param {{x:number,z:number}|null} from de dónde vino
   */
  applyHitPunch(damage, from = null) {
    let side = 0;
    if (from && Number.isFinite(from.x) && Number.isFinite(from.z)) {
      const dx = from.x - this.x;
      const dz = from.z - this.z;
      const len = Math.hypot(dx, dz) || 1;
      // Derecha de la vista: (-cos yaw, sin yaw) (como _camRightVec)
      side = (dx * -Math.cos(this.yaw) + dz * Math.sin(this.yaw)) / len;
    }
    const p = hitPunch(damage, side);
    // Tirador a la derecha: la cabeza se va hacia la izquierda (rotateZ positivo)
    this.punchRollSpring ??= { value: 0, vel: 0 };
    this.punchRollSpring.vel += p.roll * PUNCH_ROLL_OMEGA * 2.2 * (getSettings().shakeIntensity ?? 1);
    this.addCameraTrauma(p.trauma);
  },

  setHeadBobEnabled(enabled) {
    this.headBobEnabled = Boolean(enabled);
  },

  applyLandingCameraDip(impactSpeedMps) {
    if (!(impactSpeedMps > 1.8)) return;
    const dip = Math.min(CAMERA_FEEL_CONFIG.landingMaxDip, impactSpeedMps * CAMERA_FEEL_CONFIG.landingDipPerMps);
    this.landingSpring.value = Math.max(-CAMERA_FEEL_CONFIG.landingMaxDip, this.landingSpring.value - dip * 0.65);
    this.landingSpring.vel -= dip * CAMERA_FEEL_CONFIG.landingSpringOmega * 1.4;
    this.cameraLandingOffset = this.landingSpring.value;
  },

  /**
   * Arranca la mezcla si la vista dibujada cambió desde el fotograma anterior. Se guarda dónde estaba la cámara respecto
   * al jugador (no en el mundo: en un vehículo rápido el punto de partida se quedaría atrás).
   * @param {'first' | 'third' | 'plane'} kind
   */
  beginViewBlend(kind) {
    const prev = this._viewKind;
    // Apuntar (o soltar el clic derecho): este fotograma o el anterior con zoom
    const aimSwitch = Boolean(this.aimingZoom || this._blendLastAim);
    this._blendLastAim = Boolean(this.aimingZoom);
    // Muerto (cámara de la muerte, repetición) no se mezcla nada, ni al reaparecer
    this._viewKind = this.alive ? kind : null;
    if (!prev || !this.alive || prev === kind || prev === 'plane' || kind === 'plane' || !this._camRel) return;
    if (this._camRel.lengthSq() > VIEW_BLEND.maxJumpM * VIEW_BLEND.maxJumpM) return;
    this._viewBlendFrom ??= new THREE.Vector3();
    // Si ya iba a medias (soltar y volver a apuntar), parte de donde estaba: sin saltos
    this._viewBlendFrom.copy(this._camRel);
    this._viewBlendT = 0;
    this._viewBlendDur = aimSwitch ? VIEW_BLEND.adsSec : VIEW_BLEND.switchSec;
    // La tercera persona empieza ya en su sitio (sin el resorte de seguimiento): la mezcla la lleva hasta allí
    if (kind === 'third') this.cameraInitializedOnFoot = false;
  },

  /**
   * Aplica la mezcla en curso a camera.position (ya colocada en la vista nueva) y recuerda la posición relativa.
   * @param {number} dt
   * @param {number} ox
   * @param {number} oy
   * @param {number} oz posición de render del jugador
   */
  applyViewBlend(dt, ox, oy, oz) {
    if (this._viewBlendT != null) {
      this._viewBlendT += dt;
      const u = this._viewBlendT / Math.max(0.01, this._viewBlendDur);
      if (u >= 1) {
        this._viewBlendT = null;
      } else {
        _blendFrom.set(ox + this._viewBlendFrom.x, oy + this._viewBlendFrom.y, oz + this._viewBlendFrom.z);
        this.camera.position.lerpVectors(_blendFrom, this.camera.position, viewBlendEase(u));
      }
    }
    (this._camRel ??= new THREE.Vector3()).set(this.camera.position.x - ox, this.camera.position.y - oy, this.camera.position.z - oz);
  },

  toggleCameraMode() {
    // En el avión V alterna la cabina y la vista exterior (las dos en tercera)
    if (this.state === PLAYER_STATE.PLANE) {
      this.planeViewMode = this.planeViewMode === 'plane_exterior' ? 'cabin_third' : 'plane_exterior';
      this.onCameraModeChanged?.(this.planeViewMode);
      return;
    }
    // Tercera fija (caída, paracaídas, vehículo, gesto): no cambia nada (controller.isForcedThirdView)
    if (this.isForcedThirdView?.()) return;
    // A pie: primera (por defecto) o tercera persona
    this.cameraMode = this.cameraMode === 'third' ? 'first' : 'third';
    this.onCameraModeChanged?.(this.cameraMode);
  },

  updateCamera(dt, mapData, planeState, worldInstance, movingHoriz, sprinting, sniperAds) {
    this.cameraLandingOffset = stepCriticallyDampedSpring(
      this.landingSpring,
      0,
      CAMERA_FEEL_CONFIG.landingSpringOmega,
      dt
    );

    // Sacudida por trauma (gameFeel.js): suave, se suma y respeta el ajuste «Sacudida de cámara»
    this.cameraShake ??= createShake(Math.random() * 100);
    const feel = getSettings();
    const sh = stepShake(this.cameraShake, dt, feel.shakeIntensity ?? 1, _shakeOut);
    // Golpe recibido (alabeo con resorte) e inclinación al moverse de lado
    this.punchRollSpring ??= { value: 0, vel: 0 };
    this.tiltSpring ??= { value: 0, vel: 0 };
    const punchRoll = stepCriticallyDampedSpring(this.punchRollSpring, 0, PUNCH_ROLL_OMEGA, dt);

    const viewYaw = this.yaw + (this.recoilState?.yaw || 0) + sh.yaw;
    // Por el alza de la M2 la vista (y con ella el disparo) no pasa de los topes de la cuna, ni con el retroceso
    const rawPitch = this.pitch + (this.recoilState?.pitch || 0) + sh.pitch;
    const viewPitch = this.m2Mount?.phase === 'mounted' ? clampMountPitch(rawPitch) : Math.max(-1.42, Math.min(1.32, rawPitch));
    const cosP = Math.cos(viewPitch);
    _camLookDir.set(Math.sin(viewYaw) * cosP, Math.sin(viewPitch), Math.cos(viewYaw) * cosP).normalize();
    _camRightVec.set(-Math.cos(viewYaw), 0, Math.sin(viewYaw));
    const shakeX = _camRightVec.x * sh.x;
    const shakeZ = _camRightVec.z * sh.x;
    const shakeY = sh.y;

    if (this.alive && this.state === PLAYER_STATE.PLANE && planeState && worldInstance) {
      this.beginViewBlend('plane');
      this._viewBlendT = null;
      const rig = worldInstance.getActiveAircraftRig?.();
      const targetPlaneFov = this.planeViewMode === 'plane_exterior' ? 74 : 76;
      const newPlaneFov = stepCriticallyDampedSpring(this.fovSpring, targetPlaneFov, CAMERA_FEEL_CONFIG.fovSpringOmega, dt);
      if (Math.abs(newPlaneFov - this.camera.fov) > 0.005) {
        this.camera.fov = newPlaneFov;
        this.camera.updateProjectionMatrix();
      }

      if (this.planeViewMode === 'cabin_first') {
        const eyeLift = this.isCabinDisembarking ? 1.56 : 1.18;
        this.camera.position.set(this.x, this.y + eyeLift, this.z);
        _camTarget.copy(this.camera.position).addScaledVector(_camLookDir, 30);
        this.camera.lookAt(_camTarget);
      } else if (this.planeViewMode === 'plane_exterior') {
        const extDist = rig?.cameraExteriorDistance || 24.5;
        worldInstance.getPlaneSmoothAnchor(0, 1.2, 0, _planeAnchor);
        _camPos.copy(_planeAnchor).addScaledVector(_camLookDir, -extDist);
        _camPos.y = Math.max(_planeAnchor.y - 6, _camPos.y);
        this.camera.position.copy(_camPos);
        this.camera.lookAt(_planeAnchor);
      } else {
        const camLocal = rig?.cameraInteriorAnchor;
        worldInstance.getPlaneSmoothAnchor(
          camLocal ? camLocal.x : 0,
          camLocal ? camLocal.y : 0.48,
          camLocal ? camLocal.z : 1.85,
          _planeAnchor
        );
        this.camera.position.copy(_planeAnchor);
        _camTarget.copy(_planeAnchor).addScaledVector(_camLookDir, 30);
        this.camera.lookAt(_camTarget);
      }

      this.smoothCamPos.copy(this.camera.position);
      this.smoothCamVel.set(0, 0, 0);
      return;
    }

    const wSpec = WEAPONS[this.equipped] || WEAPONS.fists;
    // Posición de render: interpolada entre pasos fijos + suavizado de reconciliación (controller.js)
    const camX = this.x + (this.renderOffsetX || 0);
    const camY = this.y + (this.renderOffsetY || 0);
    const camZ = this.z + (this.renderOffsetZ || 0);
    const firstView = (this.viewMode === 'first' || sniperAds) && this.alive;
    this.beginViewBlend(firstView ? 'first' : 'third');

    // Apertura progresiva de FOV (+3° a +5°) proporcional a la velocidad real alcanzada al esprintar/deslizarse
    const horizSpeed = Math.hypot(this.vx || 0, this.vz || 0);
    const speedOverWalk = Math.max(
      0,
      Math.min(1, (horizSpeed - MOVEMENT_CONFIG.walkSpeed * 0.85) / Math.max(0.5, MOVEMENT_CONFIG.sprintSpeed - MOVEMENT_CONFIG.walkSpeed * 0.85))
    );
    const sprintFovFactor = this.isSliding ? 1.0 : sprinting ? speedOverWalk : 0;
    const sprintFovDelta = CAMERA_FEEL_CONFIG.sprintFovBoostDeg * sprintFovFactor;

    const canApplyBob =
      this.headBobEnabled &&
      this.state === PLAYER_STATE.GROUND &&
      movingHoriz &&
      this.onGround &&
      !this.isSliding &&
      !this.isSwimming;
    const bobSpeedWeight = Math.min(1.0, horizSpeed / Math.max(1, MOVEMENT_CONFIG.walkSpeed));
    const bobSprintScale = sprinting ? CAMERA_FEEL_CONFIG.headBobSprintMult : 1.0;
    const adsBobAtten = this.aimingZoom ? 0.22 : 1.0;

    if (firstView) {
      const hipFov = CAMERA_FEEL_CONFIG.baseFirstFov + getSettings().fov;
      let targetFov = hipFov + sprintFovDelta;
      if (this.state === PLAYER_STATE.SKYDIVING) targetFov = 86 + Math.min(8, this.currentDescentSpeed * 0.18);
      // M2: por el alza (y mientras se monta: el clic derecho la planta, no hace zoom en la mano)
      else if (this.isMountFp?.() || (this.aimingZoom && wSpec.deploy === 'tripod')) targetFov = M2_MOUNT.fov;
      else if (this.aimingZoom && this.equipped !== 'fists') {
        // Apuntar nunca abre la vista (con un campo de visión estrecho, el de la pistola era más ancho)
        targetFov = Math.min(hipFov, this.getAdsFov(wSpec));
      }
      const newFirstFov = stepCriticallyDampedSpring(this.fovSpring, targetFov, CAMERA_FEEL_CONFIG.fovSpringOmega, dt);
      if (Math.abs(newFirstFov - this.camera.fov) > 0.005) {
        this.camera.fov = newFirstFov;
        this.camera.updateProjectionMatrix();
      }

      // Cobertura (coverPose.js): agachado tras el obstáculo, por encima o asomado por la esquina
      const coverCam = coverCameraOffset(this, dt);
      const targetEye = this.state === PLAYER_STATE.VEHICLE
        ? SEATED_EYE_HEIGHT - seatedEyeDrop(this.vehicleView?.get(this.vehicleId)?.type, this.seat)
        :this.isProne || this.isDiving
        ? PLAYER_PRONE_EYE_HEIGHT
        : this.isSliding
        ? PLAYER_SLIDE_EYE_HEIGHT
        : coverCam.eye !== null
        ? coverCam.eye
        : this.isCrouching
        ? PLAYER_CROUCH_EYE_HEIGHT
        : this.isSwimming && firstView
        ? swimEyeHeight(this.moveMode)
        : PLAYER_EYE_HEIGHT;
      this.smoothEyeHeight = stepCriticallyDampedSpring(
        this.eyeHeightSpring,
        targetEye,
        CAMERA_FEEL_CONFIG.pivotSpringOmega,
        dt
      );

      let bobX = 0;
      let bobY = 0;
      if (canApplyBob) {
        const ampScale = bobSpeedWeight * bobSprintScale * adsBobAtten;
        const phase = this.renderWalkPhase ?? this.walkPhase;
        bobX = Math.cos(phase) * CAMERA_FEEL_CONFIG.headBobFirstAmpX * ampScale;
        bobY = Math.sin(phase * 2) * CAMERA_FEEL_CONFIG.headBobFirstAmpY * ampScale;
      }
      // Nadando: la vista se mece suave con el agua (dos olas lentas; fpSwim.js mece las manos al mismo ritmo)
      if (this.isSwimming) {
        const t = performance.now() * 0.001;
        bobY += Math.sin(t * 1.7) * 0.035 + Math.sin(t * 0.83 + 1.3) * 0.02;
        bobX += Math.sin(t * 0.9) * 0.025;
      }

      // Conductor de moto o bici: inclinado sobre el manubrio (vehicleControls.driverEyeOffset), solo la vista
      driverEyeOffset(this.isDriving?.() ? driveKindFor(this.vehicleView?.get(this.vehicleId)?.type, 0) : null, _eyeOff);
      const eyeH = this.vehicleRenderHeading ?? 0;
      this.camera.position.set(
        camX + _camRightVec.x * bobX + shakeX - Math.sin(eyeH) * _eyeOff.back + coverCam.dx,
        // (recoger: la vista baja unos centímetros mientras la mano coge el objeto, fpInteract.js interactDip)
        camY + this.smoothEyeHeight + bobY + this.cameraLandingOffset + shakeY - _eyeOff.down - (this.fpRig?.interactDip || 0),
        camZ + _camRightVec.z * bobX + shakeZ - Math.cos(eyeH) * _eyeOff.back + coverCam.dz
      );
      // En un vehículo inclinado (una cuesta, el helicóptero ladeado) los ojos van sobre el asiento en los ejes del
      // vehículo: en vertical, la vista se salía de la cabina por el costado
      const seatVeh = this.state === PLAYER_STATE.VEHICLE ? this.vehicleView?.get(this.vehicleId)?.root : null;
      if (seatVeh) {
        _vehUp.set(0, 1, 0).applyQuaternion(seatVeh.quaternion);
        const above = this.smoothEyeHeight - SEATED_FEET_BELOW_SEAT - _eyeOff.down;
        this.camera.position.x += _vehUp.x * above;
        this.camera.position.z += _vehUp.z * above;
        this.camera.position.y += (_vehUp.y - 1) * above;
      }
      // M2 emplazada (tarea 18, m2Mount.js): el ojo va del de siempre al de detrás del alza (lo mueve la cuna al apuntar)
      // y cada disparo sacude un poco la cámara; al salir vuelve desde el último punto del alza, sin saltos
      if (this.isMountFp?.()) {
        this._mountEye ??= new THREE.Vector3();
        if (this.avatar?.getMountSight?.(_mountSight)) this._mountEye.copy(_mountSight);
        else if (!this._mountEyeSet) this._mountEye.copy(this.camera.position);
        this._mountEyeSet = true;
        const sk = (this.m2MountShake || 0) * M2_MOUNT.shakeM;
        _mountSight.copy(this._mountEye);
        if (sk > 0) _mountSight.set(_mountSight.x + (Math.random() - 0.5) * 2 * sk, _mountSight.y + (Math.random() - 0.5) * 2 * sk, _mountSight.z + (Math.random() - 0.5) * 2 * sk);
        this.camera.position.lerp(_mountSight, this.m2Mount.eased);
      } else {
        this._mountEyeSet = false;
      }
      // Interior o exterior también en primera persona (el eco del disparo propio lo usa: audio.setEnclosure)
      if (this.alive && this.state === PLAYER_STATE.GROUND && mapData) {
        this.enclosureProbeTimer = (this.enclosureProbeTimer || 0) - dt;
        if (this.enclosureProbeTimer <= 0) {
          this.enclosureProbeTimer = ENCLOSURE_PROBE_SEC;
          _camHead.set(camX, camY + Math.min(1.5, this.smoothEyeHeight), camZ);
          this.enclosureTarget = measureEnclosure(mapData, _camHead, viewYaw);
        }
      } else {
        this.enclosureTarget = 0;
      }
      const encT = this.enclosureTarget || 0;
      this.enclosure = damp(this.enclosure || 0, encT, encT > (this.enclosure || 0) ? 9 : 2.5, dt);
      // Viniendo de la tercera persona, la cámara llega a los ojos en un instante; la orientación es la de la mirada
      // desde el primer fotograma (el disparo sale por el centro de la pantalla)
      this.applyViewBlend(dt, camX, camY, camZ);
      this.camBodyDist = 0;
      _camTarget.copy(this.camera.position).addScaledVector(_camLookDir, 35);
      this.camera.lookAt(_camTarget);
      // Alabeo (no cambia hacia dónde mira el centro de la pantalla): sacudida, golpe recibido y moverse de lado
      const lateral = (this.vx || 0) * _camRightVec.x + (this.vz || 0) * _camRightVec.z;
      const tiltOn = feel.cameraTilt !== false && this.state === PLAYER_STATE.GROUND && !this.isMountFp?.() && !this.isSwimming;
      const tilt = stepCriticallyDampedSpring(
        this.tiltSpring,
        tiltOn ? strafeTiltTarget(lateral, MOVEMENT_CONFIG.walkSpeed) * (this.aimingZoom ? 0.35 : 1) : 0,
        STRAFE_TILT.omega,
        dt
      );
      const roll = sh.roll + punchRoll + tilt;
      if (Math.abs(roll) > 1e-5) this.camera.rotateZ(roll);
      this.smoothCamPos.copy(this.camera.position);
      this.smoothCamVel.set(0, 0, 0);
      return;
    }

    // A pie la cámara va pegada al hombro (gameFeel.js TP_CAMERA): la sacudida no la mueve de sitio ni de rumbo; queda
    // el alabeo y parte del cabeceo, así el personaje no baila en pantalla y la mira no se va de lado
    const pinned = this.alive && this.state === PLAYER_STATE.GROUND;
    let shX = shakeX;
    let shY = shakeY;
    let shZ = shakeZ;
    if (pinned) {
      shX = shY = shZ = 0;
      const pinYaw = this.yaw + (this.recoilState?.yaw || 0);
      // La posición sale de la mirada sin sacudida (no orbita con ella); el centro de la pantalla, con su parte
      const clampP = (v) => (this.m2Mount?.phase === 'mounted' ? clampMountPitch(v) : Math.max(-1.42, Math.min(1.32, v)));
      const baseP = this.pitch + (this.recoilState?.pitch || 0);
      const pinPitch = clampP(baseP);
      const shookPitch = clampP(baseP + sh.pitch * TP_CAMERA.shakePitchShare);
      const cp = Math.cos(pinPitch);
      _camLookDir.set(Math.sin(pinYaw) * cp, Math.sin(pinPitch), Math.cos(pinYaw) * cp).normalize();
      const cs = Math.cos(shookPitch);
      _camShookDir.set(Math.sin(pinYaw) * cs, Math.sin(shookPitch), Math.cos(pinYaw) * cs).normalize();
      _camRightVec.set(-Math.cos(pinYaw), 0, Math.sin(pinYaw));
    }
    const zoomAim = this.aimingZoom;
    const hipFov = thirdPersonFov(getSettings().fov); // solo una parte del ajuste (core/settings.js THIRD_FOV_SHARE)
    // Modo «zoom» con un arma de mano: la cámara se acerca al hombro y el campo de visión se cierra como el del arma,
    // sin los aumentos de la mira (esos son para mirar por ella)
    const tpZoomOnly = getSettings().tpAimMode === 'zoom' && TP_ADS_FIRST_WEAPONS.has(this.equipped);
    const adsFov = tpZoomOnly ? wSpec.adsFov || 56 : this.getAdsFov(wSpec);
    let targetFov = zoomAim ? Math.min(hipFov, adsFov) : hipFov + sprintFovDelta;
    if (this.state === PLAYER_STATE.SKYDIVING) targetFov = 76 + Math.min(8, this.currentDescentSpeed * 0.2);
    const newThirdFov = stepCriticallyDampedSpring(this.fovSpring, targetFov, CAMERA_FEEL_CONFIG.fovSpringOmega, dt);
    if (Math.abs(newThirdFov - this.camera.fov) > 0.005) {
      this.camera.fov = newThirdFov;
      this.camera.updateProjectionMatrix();
    }

    let desiredDist = this.aimingZoom ? TP_CAMERA.distAds : TP_CAMERA.dist;
    let shoulderOffset = this.aimingZoom ? TP_CAMERA.shoulderAds : TP_CAMERA.shoulder;
    let targetPivotH = this.isSliding ? 1.05 : this.isProne ? 0.7 : this.isCrouching ? 1.30 : this.aimingZoom ? 1.74 : 1.66;

    if (this.state === PLAYER_STATE.VEHICLE && !zoomAim) {
      // En un vehículo: detrás y por encima, centrada (vehicleDriving.js alinea el rumbo si no se mueve el ratón)
      const vc = vehicleCameraFor(this.vehicleView?.get(this.vehicleId)?.type);
      desiredDist = vc.dist;
      shoulderOffset = 0;
      targetPivotH = vc.pivotH;
    } else if (this.state === PLAYER_STATE.SKYDIVING || this.state === PLAYER_STATE.PARACHUTING) {
      const diveCamT = this.state === PLAYER_STATE.SKYDIVING ? Math.max(0, Math.min(1, (-this.pitch - 0.18) / 0.85)) : 0;
      desiredDist = 5.8 + diveCamT * 0.45;
      shoulderOffset = 0.18 * (1 - diveCamT * 0.6);
      targetPivotH = this.state === PLAYER_STATE.SKYDIVING ? 1.32 - diveCamT * 0.22 : 1.72;
    } else if (!this.alive) {
      desiredDist = 10;
      shoulderOffset = 0;
      targetPivotH = 4.5;
    }

    // Espacios cerrados: la cámara se acerca (y el hombro se recoge) en interiores y entre muros
    const onFoot = this.alive && this.state === PLAYER_STATE.GROUND;
    if (onFoot && mapData) {
      this.enclosureProbeTimer = (this.enclosureProbeTimer || 0) - dt;
      if (this.enclosureProbeTimer <= 0) {
        this.enclosureProbeTimer = ENCLOSURE_PROBE_SEC;
        _camHead.set(camX, camY + Math.min(1.5, targetPivotH), camZ);
        this.enclosureTarget = measureEnclosure(mapData, _camHead, viewYaw);
      }
    } else {
      this.enclosureTarget = 0;
    }
    // Entra rápido (antes de que la cámara toque la pared) y sale despacio (sin vaivenes al cruzar una puerta)
    const enclosureTarget = this.enclosureTarget || 0;
    this.enclosure = damp(this.enclosure || 0, enclosureTarget, enclosureTarget > (this.enclosure || 0) ? 9 : 2.5, dt);
    if (onFoot && this.enclosure > 0.001) {
      const k = this.enclosure;
      desiredDist += ((this.aimingZoom ? Math.min(INDOOR_CAM.distAds, TP_CAMERA.distAds) : INDOOR_CAM.dist) - desiredDist) * k;
      shoulderOffset += ((this.aimingZoom ? INDOOR_CAM.shoulderAds : INDOOR_CAM.shoulder) - shoulderOffset) * k;
    }
    // Apuntar y entrar a un interior cambian el encuadre con un resorte corto (antes saltaba de golpe); fuera de a pie
    // (vehículo, caída, muerte) los resortes se quedan en el valor del momento, para volver sin saltos
    this.tpDistSpring ??= { value: desiredDist, vel: 0 };
    this.tpShoulderSpring ??= { value: shoulderOffset, vel: 0 };
    this.tpSideSpring ??= { value: 1, vel: 0 };
    if (onFoot) {
      desiredDist = stepCriticallyDampedSpring(this.tpDistSpring, desiredDist, TP_CAMERA.frameOmega, dt);
      shoulderOffset = stepCriticallyDampedSpring(this.tpShoulderSpring, shoulderOffset, TP_CAMERA.frameOmega, dt);
    } else {
      this.tpDistSpring.value = desiredDist;
      this.tpShoulderSpring.value = shoulderOffset;
      this.tpDistSpring.vel = this.tpShoulderSpring.vel = 0;
    }

    this.smoothEyeHeight = stepCriticallyDampedSpring(
      this.eyeHeightSpring,
      targetPivotH,
      CAMERA_FEEL_CONFIG.pivotSpringOmega,
      dt
    );

    // Sin balanceo al caminar en tercera persona: la cámara va pegada al hombro (TP_CAMERA)
    const thirdBobY = 0;

    // El hombro no puede quedar dentro de una pared (pegado a un muro a la derecha): desde ahí los rayos hacia
    // atrás no la ven y la cámara la atraviesa. Se recoge hasta el borde con un margen.
    // Escalones y bordillos: un salto brusco de la altura (no una cuesta: esa se sigue pegada) se absorbe en un
    // desplazamiento que vuelve a 0 con un resorte corto, y la vista no tiembla al subir una escalera. En el aire, al
    // nadar o tras un salto grande (teletransporte, reaparecer) no hay nada que absorber
    const dyFrame = this._tpLastCamY == null ? 0 : camY - this._tpLastCamY;
    const stepJump = dyFrame - (this._tpLastDy || 0);
    this.tpStepOff ??= { value: 0, vel: 0 };
    if (pinned && this.onGround && !this.isSwimming && Math.abs(stepJump) > TP_CAMERA.stepJumpM && Math.abs(dyFrame) < 1.2) {
      this.tpStepOff.value -= stepJump;
    } else if (!pinned || !this.onGround || this.isSwimming) {
      this.tpStepOff.value = 0;
      this.tpStepOff.vel = 0;
    }
    stepCriticallyDampedSpring(this.tpStepOff, 0, TP_CAMERA.stepYOmega, dt);
    this._tpLastDy = Math.abs(stepJump) > TP_CAMERA.stepJumpM ? 0 : dyFrame;
    this._tpLastCamY = camY;
    const pivotY = camY + this.tpStepOff.value + this.smoothEyeHeight + thirdBobY + this.cameraLandingOffset;
    // Asomado por una esquina (coverPose.js, ya suavizado): la cabeza, y con ella la cámara, sale hacia ese lado. Se
    // recorta antes de una pared para que el pivote no quede dentro de ella
    let headX = camX;
    let headZ = camZ;
    const cover = onFoot ? coverCameraOffset(this, dt) : null;
    const leanLen = cover ? Math.hypot(cover.dx, cover.dz) : 0;
    if (leanLen > 0.01) {
      let lean = leanLen;
      if (mapData) {
        _camHead.set(camX, pivotY, camZ);
        _camProbeDir.set(cover.dx / leanLen, 0, cover.dz / leanLen);
        const leanHit = raycastVoxels(mapData, _camHead, _camProbeDir, leanLen + CAMERA_COLLISION_OFFSET * 0.6);
        if (leanHit.hit) lean = Math.max(0, Math.min(leanLen, leanHit.dist - CAMERA_COLLISION_OFFSET * 0.6));
      }
      headX += (cover.dx / leanLen) * lean;
      headZ += (cover.dz / leanLen) * lean;
    }
    // Hombro: el elegido con la tecla B; asomado por una esquina, el del lado por el que se asoma (vuelve al salir)
    const chosenSide = feel.shoulderLeft ? -1 : 1;
    const peek = cover ? coverPeekSide(cover.dx, cover.dz, _camRightVec.x, _camRightVec.z) : 0;
    const sideTarget = onFoot && peek !== 0 ? peek : chosenSide;
    const side = stepCriticallyDampedSpring(this.tpSideSpring, sideTarget, TP_CAMERA.shoulderOmega, dt);
    const sideSign = side < 0 ? -1 : 1;
    if (mapData && shoulderOffset > 0.01 && this.alive) {
      _camHead.set(headX, pivotY, headZ);
      _camProbeDir.copy(_camRightVec).multiplyScalar(sideSign);
      const sideHit = raycastVoxels(mapData, _camHead, _camProbeDir, shoulderOffset + CAMERA_COLLISION_OFFSET * 0.6);
      if (sideHit.hit) shoulderOffset = Math.max(0, Math.min(shoulderOffset, sideHit.dist - CAMERA_COLLISION_OFFSET * 0.6));
    }
    // Al cruzar de un hombro al otro la cámara pasa por detrás de la cabeza (side va de 1 a -1)
    const signedShoulder = shoulderOffset * Math.abs(side) * sideSign;
    _camPivot.set(
      headX + _camRightVec.x * signedShoulder,
      pivotY,
      headZ + _camRightVec.z * signedShoulder
    );

    _camBackDir.copy(_camLookDir).negate();
    let unobstructedDist = desiredDist;
    const maxRayCheckDist = desiredDist + CAMERA_COLLISION_OFFSET + 0.05;
    let closestHitDist = Infinity;

    // 1. Raycaster 3D exacto de Three.js desde el pivote de cabeza/hombro contra muros, techos, puentes y terreno
    if (worldInstance && worldInstance.collectCameraOccludersNear) {
      const occluders = worldInstance.collectCameraOccludersNear(
        _camPivot.x,
        _camPivot.z,
        maxRayCheckDist + 16,
        _camNearbyMeshes
      );
      if (occluders.length > 0) {
        _camRaycaster.set(_camPivot, _camBackDir);
        _camRaycaster.near = 0.05;
        _camRaycaster.far = maxRayCheckDist;
        _camRaycaster.firstHitOnly = true; // three-mesh-bvh: basta el impacto más cercano de cada malla
        _camRayHits.length = 0;
        _camRaycaster.intersectObjects(occluders, false, _camRayHits);
        if (_camRayHits.length > 0 && _camRayHits[0].distance < closestHitDist) {
          closestHitDist = _camRayHits[0].distance;
        }
      }
    }

    // 2. Respaldo analítico contra volúmenes de colisión y sondas laterales (tipo esfera) para evitar roce en esquinas
    if (mapData) {
      const centerHit = cameraRaycast(mapData, _camPivot, _camBackDir, maxRayCheckDist, true);
      if (centerHit.hit && centerHit.dist < closestHitDist) {
        closestHitDist = centerHit.dist;
      }
      for (const sideSign of [-1, 1]) {
        _camWhiskerOrigin.copy(_camPivot).addScaledVector(_camRightVec, sideSign * 0.16);
        const sideHit = cameraRaycast(mapData, _camWhiskerOrigin, _camBackDir, maxRayCheckDist, true);
        if (sideHit.hit && sideHit.dist < closestHitDist) {
          closestHitDist = sideHit.dist;
        }
      }
    }

    if (closestHitDist < Infinity) {
      unobstructedDist = Math.max(0.42, closestHitDist - CAMERA_COLLISION_OFFSET);
    }

    const distOmega =
      unobstructedDist < this.camDistSpring.value
        ? CAMERA_FEEL_CONFIG.distPullInOmega
        : CAMERA_FEEL_CONFIG.distRecoverOmega;
    this.smoothCamDist = stepCriticallyDampedSpring(this.camDistSpring, unobstructedDist, distOmega, dt);

    tpCameraPosition(_camPivot, _camBackDir, this.smoothCamDist, _camPos);
    // Empujón del disparo propio (addFireShake), hacia atrás por la línea de la mira
    this.tpKickSpring ??= { value: 0, vel: 0 };
    const kick = stepCriticallyDampedSpring(this.tpKickSpring, 0, TP_CAMERA.fireKickOmega, dt);
    if (pinned && kick > 1e-4) _camPos.addScaledVector(_camBackDir, kick);
    if (mapData) {
      const minGroundCamY = mapData.getGroundHeightAt(_camPos.x, _camPos.z, _camPivot.y) + CAMERA_COLLISION_OFFSET;
      if (_camPos.y < minGroundCamY) _camPos.y = minGroundCamY;
    }

    if (!this.cameraInitializedOnFoot || (pinned && TP_CAMERA.followOnFoot <= 0)) {
      // A pie: pegada al hombro, sin resorte (gira y sigue al personaje en el mismo fotograma)
      this.smoothCamPos.copy(_camPos);
      this.smoothCamVel.set(0, 0, 0);
      this.cameraInitializedOnFoot = true;
    } else {
      // Táctil: al girar la vista la cámara da la vuelta en el acto; el resorte suaviza solo el desplazamiento. Con el
      // ratón se queda como estaba (la cámara llega al sitio un poco después que la mirada)
      if (isMobileMode()) followTurn(this.smoothCamPos, _camPrevRight, _camPrevBack, _camRightVec, _camBackDir, shoulderOffset, this.smoothCamDist);
      stepCriticallyDampedSpring3D(
        this.smoothCamPos,
        this.smoothCamVel,
        _camPos,
        CAMERA_FEEL_CONFIG.followSpringOmega,
        dt
      );
    }

    _camPrevRight.copy(_camRightVec);
    _camPrevBack.copy(_camBackDir);

    // El resorte de seguimiento va algo por detrás de la posición deseada: al girar rápido o al pegarse a una pared
    // podía dejar la cámara al otro lado del muro. Si entre el pivote y la cámara hay algo, se trae delante de ello.
    if (mapData && this.alive) {
      _camToSmooth.copy(this.smoothCamPos).sub(_camPivot);
      const len = _camToSmooth.length();
      if (len > 0.05) {
        _camToSmooth.divideScalar(len);
        // Los troncos se atraviesan como en el rayo principal (si no, un árbol detrás traía la cámara a la espalda)
        const hit = cameraRaycast(mapData, _camPivot, _camToSmooth, len + CAMERA_COLLISION_OFFSET, true);
        if (hit.hit && hit.dist - CAMERA_COLLISION_OFFSET < len) {
          this.smoothCamPos.copy(_camPivot).addScaledVector(_camToSmooth, Math.max(0.2, hit.dist - CAMERA_COLLISION_OFFSET));
          this.smoothCamVel.set(0, 0, 0);
        }
      }
    }

    // Buceando, la cámara de tercera persona se queda sobre el agua: se ve al personaje bajo la superficie
    if (this.isSwimming && mapData && getWaterDepthAt(mapData, this.smoothCamPos.x, this.smoothCamPos.z) > 0) {
      // (el agua del mapa: la del Gran Malecón está a −1,38 m, no en WATER_LEVEL del Cocora)
      const minWaterY = (/** @type {any} */ (mapData).waterLevel ?? WATER_LEVEL) + 0.3;
      if (this.smoothCamPos.y < minWaterY) {
        this.smoothCamPos.y = minWaterY;
        if (this.smoothCamVel.y < 0) this.smoothCamVel.y = 0;
      }
    }

    this.camera.position.set(
      this.smoothCamPos.x + shX,
      this.smoothCamPos.y + shY,
      this.smoothCamPos.z + shZ
    );
    // Viniendo de la primera persona, la cámara sale de los ojos hacia atrás (y el cuerpo aparece según se aleja)
    this.applyViewBlend(dt, camX, camY, camZ);
    this.camBodyDist = this.camera.position.distanceTo(_camPivot);
    // Lo que mira la cámara (el centro del personaje o del vehículo): el follaje entre ambos se desvanece (foliageFade.js)
    (this.cameraFocus ??= new THREE.Vector3()).set(camX, pivotY - 0.3, camZ);
    _camTarget.copy(_camPivot).addScaledVector(pinned ? _camShookDir : _camLookDir, 35);
    this.camera.lookAt(_camTarget);
    // Pegada: la sacudida y el golpe recibido van en el alabeo (no cambian adónde apunta el centro de la pantalla)
    if (pinned) {
      const roll = sh.roll + punchRoll;
      if (Math.abs(roll) > 1e-5) this.camera.rotateZ(roll);
    }
  }
};
