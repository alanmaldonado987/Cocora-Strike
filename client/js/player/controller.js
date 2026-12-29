// client/js/player/controller.js
// Controlador del jugador local: estado, avión/cabina, caída libre, paracaídas, curación, sincronía con el servidor
// y bucle de actualización. Avanza la física compartida en pasos fijos de SIM_DT (predicción del cliente).
// Repartido en mixins: ../net/prediction.js, ../core/input.js, ./weapons.js, ./viewmodel.js, ./camera.js.

import { syncShieldProp, shieldPoseFor } from './shieldProp.js';
import * as THREE from 'three';
import {
  healDurationMs,
  PARACHUTE_CONFIG,
  CABIN_DISEMBARK_MS,
  SIM_DT,
  CAMERA_FEEL_CONFIG,
  WEAPON_FEEL_CONFIG,
  PLAYER_INPUT_BUTTONS,
  PLAYER_RADIUS,
  PLAYER_EYE_HEIGHT,
  SWIM_CONFIG,
  stepRecoilSpring,
  applyEntitySeparation,
  createStepEvents,
  stepPlayer,
  MOVE_MODE,
  PLAYER_STATE,
  WEAPONS,
  DEPLOY_CONFIG
} from '/shared/mapData.js';
import { createWeaponInventory } from '/shared/weapons.js';
import { drinkToTake, nextDrink } from '/shared/drinks.js';
import { classifyFootstepSurface } from '/shared/footstepSurface.js';
import { capturePredictionCarry } from '/shared/physics/reconcile.js';
import { getSettings } from '../core/settings.js';
import { inputMethods } from '../core/input.js';
import { addSimTime } from '../core/loop.js';
import { spectatorMethods } from './spectator.js';
import { mixMethods } from '../core/mixin.js';
import { predictionMethods } from '../net/prediction.js';
import { AVATAR_COLORS, createVoxelAvatar } from './avatar.js';
import {
  createParachuteRig,
  disposeParachuteRig,
  PARACHUTE_HARNESS_MOUNT_Y,
  PARACHUTE_HARNESS_MOUNT_Z
} from './parachuteModel.js';
import { _planeAnchor, cameraMethods } from './camera.js';
import { FirstPersonWeaponRig, viewmodelMethods } from './viewmodel.js';
import { setArmsOutfit } from './fpArmsOutfit.js';
import { soldierCharacterId } from './soldierAvatar.js';
import { weaponMethods } from './weapons.js';
import { grenadeThrowMethods } from './grenadeThrow.js';
import { vehicleDrivingMethods, vehicleInputFromKeys, seatFacing } from './vehicleDriving.js';
import { createMountState, stepMount, mountWanted, clampMountPitch, M2_MOUNT } from './m2Mount.js';
import { emoteMethods } from './emotes.js';
import { HIT_STOP_TIME_SCALE, createShake, BODY_FADE, tpAimsThroughSight } from './gameFeel.js';
import { suspendAvatar } from '../net/remoteAvatarState.js';

/** Armas que en tercera persona pasan a la vista por la mira al apuntar (las de mano con mira o alza). */

/** Velocidad de la cámara que gira sobre el mapa en la sala (antes 0.00012: una vuelta cada 52 s). */
export const LOBBY_ORBIT_RAD_PER_MS = 0.00003;

/** Eventos que stepPlayer crea a medio camino y que resetStepEvents no borra (con eventsOut quedan en true). */
const STICKY_STEP_EVENTS = Object.freeze(['climbedOutOfWater', 'diveStarted', 'diveLanded']);

/**
 * Pone en false los eventos pegados antes de un paso, para que digan lo que pasó en ese paso y no en uno viejo. Se
 * hace aquí y no en resetStepEvents: el puerto de Rust (rust/cocora-sim) copia ese reinicio bit a bit.
 * @param {Record<string, unknown>} ev
 */
export function clearStickyStepEvents(ev) {
  for (const k of STICKY_STEP_EVENTS) ev[k] = false;
}

// ==================== CONTROLADOR PRINCIPAL EN ESCALA MÉTRICA REAL (1.80M) ====================
export class LocalPlayerController {
  /**
   * ¿Va en tercera persona fija? En lo que se hace fuera del cuerpo: avión, caída libre, paracaídas, vehículos,
   * atracciones sentado y gestos (emotes). Ahí la tecla de cámara no cambia la vista a pie.
   */
  isForcedThirdView() {
    const s = this.state;
    if (s === PLAYER_STATE.PLANE || s === PLAYER_STATE.SKYDIVING || s === PLAYER_STATE.PARACHUTING || s === PLAYER_STATE.VEHICLE) return true;
    return Boolean(this.emoteId || this.ridingAttraction?.seated);
  }

  /**
   * Vista: la elegida a pie (primera por defecto, la V la cambia) o tercera fija en lo de isForcedThirdView.
   * @returns {'first' | 'third'}
   */
  get cameraMode() {
    if (this.isForcedThirdView()) return 'third';
    return this._chosenView === 'third' ? 'third' : 'first';
  }

  /** Guarda la vista elegida a pie (la que vuelve al acabar el avión, el vehículo o el gesto). */
  set cameraMode(v) {
    this._chosenView = v === 'third' ? 'third' : 'first';
  }

  /**
   * Vista con la que se dibuja este fotograma: la elegida (1ra/3ra). La M2 emplazada se juega en primera persona por su
   * alza (tarea 18, m2Mount.js).
   * @returns {'first' | 'third'}
   */
  get viewMode() {
    if (this.emoteId) return 'third'; // bailando se ve el cuerpo (la cámara orbita alrededor)
    if (this.cameraMode === 'third' && this.isTpAimThroughSight()) return 'first';
    return this.cameraMode;
  }

  /**
   * Tercera persona + clic derecho con un arma de fuego de mano: se apunta POR LA MIRA (como en los battle royale
   * modernos) y al soltar se vuelve detrás del hombro. Con el modo «zoom» (Ajustes tpAimMode, clic de la rueda) no:
   * la cámara se acerca al hombro. Sin esto el punto rojo, la holográfica y la mira de hierro solo
   * acercaban la cámara del hombro y la mira montada ni se veía.
   */
  isTpAimThroughSight() {
    if (!this.aimingZoom || !this.alive || this.state !== PLAYER_STATE.GROUND || this.isSwimming) return false;
    if (!tpAimsThroughSight(this.equipped, getSettings().tpAimMode)) return false; // modo «zoom»: detrás del hombro
    return !(this.moveMode === MOVE_MODE.DEPLOYED && WEAPONS[this.equipped]?.deploy);
  }

  /** ¿Mirando por el alza de la M2 emplazada (entrando, montada o saliendo)? */
  isMountFp() {
    return Boolean(this.m2Mount && this.m2Mount.phase !== 'off');
  }

  /**
   * M2 emplazada en primera persona (m2Mount.js): avanza la entrada y salida de la vista por el alza y acota la
   * elevación a los topes de la cuna mientras se está en ella.
   */
  updateM2Mount(dt) {
    this.m2Mount ??= createMountState();
    // Objeto reutilizado: sin asignaciones por fotograma
    const q = (this._mountQuery ??= { alive: false, cameraMode: '', moveMode: '', deploy: undefined, deployTimer: 0, setupSec: DEPLOY_CONFIG.setupSec });
    q.alive = this.alive;
    q.cameraMode = this.cameraMode;
    q.moveMode = this.moveMode;
    q.deploy = WEAPONS[this.equipped]?.deploy;
    q.deployTimer = this.deployTimer || 0;
    const wanted = mountWanted(q) && this.state === PLAYER_STATE.GROUND;
    stepMount(this.m2Mount, dt, wanted);
    if (wanted) this.pitch = clampMountPitch(this.pitch);
    if (this.m2MountShake > 0) this.m2MountShake = Math.max(0, this.m2MountShake - dt * M2_MOUNT.shakeDecay);
  }

  /** Datos de la vista por el alza para los brazos (fpMount.js): objeto reutilizado, o null. */
  mountInfo() {
    const m = (this._mountInfo ??= { prop: null, blend: 0, reloading: false });
    const prop = this.isMountFp() ? this.avatar?.getTripodProp?.() : null;
    if (!prop) return null;
    m.prop = prop;
    m.blend = this.m2Mount.eased;
    m.reloading = this.reloading;
    return m;
  }

  /** Fuera de la vista por el alza de golpe (muerto, espectando): sin brazos ni cuerpo oculto que queden. */
  resetM2Mount() {
    if (!this.m2Mount || this.m2Mount.phase === 'off') return;
    this.m2Mount.phase = 'off';
    this.m2Mount.blend = 0;
    this.m2Mount.eased = 0;
    this.m2MountShake = 0;
    this.avatar?.setMountView?.(false);
  }

  constructor(scene, camera, domElement, audio) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;
    this.audio = audio;

    this.camera.near = 0.06;
    this.camera.fov = 72;
    this.camera.updateProjectionMatrix();

    this.cameraMode = 'first';
    this.planeViewMode = 'cabin_third';
    this.avatar = null;
    this.seatIndex = 0;
    this.isCabinDisembarking = false;
    this.cabinDisembarkTimer = 0;
    this.cabinDisembarkDuration = CABIN_DISEMBARK_MS / 1000;

    this.fpCanopy = createParachuteRig(0);
    this.scene.add(this.fpCanopy);
    this.fpRig = new FirstPersonWeaponRig();
    // Apariencia de armas elegida en la armería del lobby (main.js la carga del navegador y la sincroniza)
    this.weaponSkins = null;

    this.active = false;
    this.alive = true;
    this.downed = 0; // abatido (modo Equipos): segundos que le quedan
    this.state = PLAYER_STATE.LOBBY;

    this.x = 0;
    this.y = 30;
    this.z = 0;
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;
    this.yaw = 0;
    this.pitch = -0.1;
    this.onGround = false;
    this.walkPhase = 0;
    this.stepAccum = 0;
    this.moveMode = MOVE_MODE.IDLE;

    this.simAccum = 0;
    this.inputSeq = 0;
    this.queuedButtonsMask = 0;
    this.pendingNetSteps = [];
    this.unackedSteps = [];
    this.reconcileOffsetX = 0;
    this.reconcileOffsetY = 0;
    this.reconcileOffsetZ = 0;
    // Posición antes del último paso fijo (interpolación de render) y desplazamiento visual del fotograma
    this._simPrevX = undefined;
    this._simPrevY = 0;
    this._simPrevZ = 0;
    this.renderOffsetX = 0;
    this.renderOffsetY = 0;
    this.renderOffsetZ = 0;
    this._stepEvents = createStepEvents();
    this._reconcileEvents = createStepEvents();
    this._reconcileProbe = {};
    // Predicción con el WASM (?simwasm, net/wasmSim.js; lo crea y lo suelta main.js con el mapa) y correcciones de la
    // reconciliación (net/prediction.js), para medir con ?debug
    this.wasmSim = null;
    this.predStats = { corrections: 0 };
    // Vehículo (rust/cocora-sala/src/vehiculos.rs): cuál, asiento (0 = conductor) y, conduciendo, su copia predicha
    this.vehicleId = null;
    this.seat = -1;
    this.vehiclePred = null;
    this.vehicleView = null; // world/vehicles.js (lo pone main.js)
    this.vehicleRenderTime = null; // () => hora de servidor que se dibuja (lo pone main.js)
    this.vehicleRenderHeading = null;
    this._vehInput = { moveX: 0, moveZ: 0, buttons: 0 };
    this._airControl = { vy: 0, moveFwd: 0, moveSide: 0 };

    this.airMomentumX = 0;
    this.airMomentumZ = 0;

    this.isCrouching = false;
    this.isProne = false;
    this.proneLockTimer = 0; // undefined <= 0 es falso: sin esto no se podía echar hasta la primera corrección del servidor
    this.isSliding = false;
    this.isSwimming = false;
    this.swimStrokeAccum = 0;
    this.breath = SWIM_CONFIG.maxBreath; // lo fija el servidor (autoritativo)
    this.isVaulting = false;
    this.vaultTimer = 0;
    this.vaultDuration = 0.42;
    this.vaultStartX = 0;
    this.vaultStartY = 0;
    this.vaultStartZ = 0;
    this.vaultEndX = 0;
    this.vaultEndY = 0;
    this.vaultEndZ = 0;
    this.vaultApexY = 0;
    this.slideTimer = 0;
    this.slideCooldownUntil = 0;
    this.slideSpeed = 0;
    this.slideDirX = 0;
    this.slideDirZ = 0;
    this.slideDustAccum = 0;

    this.jumpStartAltitude = PARACHUTE_CONFIG.planeHeightAboveValley;
    this.currentDescentSpeed = 0;
    this.currentGroundClearance = 0;
    this.airPeakY = 0;

    this.smoothEyeHeight = PLAYER_EYE_HEIGHT;
    this.smoothCamDist = 3.35;
    this.smoothCamPos = new THREE.Vector3(0, 40, -30);
    this.smoothCamVel = new THREE.Vector3(0, 0, 0);
    this.eyeHeightSpring = { value: PLAYER_EYE_HEIGHT, vel: 0 };
    this.camDistSpring = { value: 3.35, vel: 0 };
    this.fovSpring = { value: CAMERA_FEEL_CONFIG.baseThirdFov, vel: 0 };
    this.landingSpring = { value: 0, vel: 0 };
    this.headBobEnabled = CAMERA_FEEL_CONFIG.headBobEnabled;
    this.cameraInitializedOnFoot = false;
    this.cameraLandingOffset = 0;

    this.hp = 100;
    this.armor = 0; // blindaje (shared/armor.js), lo manda el servidor
    this.shield = 0; // escudo antidisturbios (shared/shield.js), lo manda el servidor
    this.kills = 0;
    this.equipped = 'fists';
    this.weapons = createWeaponInventory();
    this.reserveAmmo = 24;
    this.medkits = 0;
    this.bandages = 1;
    // Lanzables con G / clic (grenadeThrow.js): inicio del cocinado, su mecha y el arma a la que se vuelve
    this.grenadeCookStart = null;
    this.grenadeCookSource = null;
    this.grenadeCookFuseMs = 0;
    this.grenadeReturnWeapon = null;
    this.pendingCookMs = 0;
    this.onGrenadePin = null;
    this.isHealing = false;
    this.healStart = 0;
    this.healDuration = healDurationMs(null);
    this.healItemType = 'medkit';
    this.healParticleAccum = 0;
    // Sacudida por trauma, alabeo del golpe recibido e inclinación al moverse de lado (camera.js, gameFeel.js)
    this.cameraShake = createShake(Math.random() * 100);
    this.punchRollSpring = { value: 0, vel: 0 };
    this.tiltSpring = { value: 0, vel: 0 };
    this.reloading = false;
    this.reloadStart = 0;
    this.reloadDuration = 1500;
    this.fireCadenceState = { cooldownSec: 0, burstActive: false };
    /** Hasta cuándo (performance.now) el arma en primera persona va casi congelada tras acertar un golpe (triggerHitStop) */
    this.hitStopUntil = 0;
    /** Clic guardado de las semiautomáticas (triggerBuffer.js) */
    this.triggerBuffer = { until: 0 };
    this.recoilState = { targetPitch: 0, targetYaw: 0, pitch: 0, pitchVel: 0, yaw: 0, yawVel: 0 };

    this.keys = {};
    // Joystick táctil (core/touchControls.js): dirección analógica, x + derecha, y + adelante (las teclas W/A/S/D
    // equivalentes también se pulsan para lo que solo lee teclas)
    this.touchAxes = { active: false, x: 0, y: 0 };
    // Gestos (./emotes.js): el que se baila (id y valor "id#n" para el avatar) y su menú
    this.emoteId = null;
    this.emoteValue = '';
    this.emoteMenuOpen = false;
    this.emoteQueued = null; // gesto pedido mientras aún frena: { id, until } (./emotes.js)
    this.onEmoteRequest = null;
    this.onEmoteMenuChange = null;
    this.mouseDownLeft = false;
    this.pendingShotPress = false;
    this.aimingZoom = false;
    this.pointerLocked = false;

    this.onJumpRequest = null;
    this.onShootRequest = null;
    /** Hasta cuándo (performance.now) no se esprinta por haber disparado (MOVEMENT_CONFIG.sprintFireHoldSec; weapons.js). */
    this.sprintFireUntil = 0;
    this.onReloadRequest = null;
    this.onSwitchWeaponRequest = null;
    this.onHealRequest = null;
    this.onDrinkRequest = null;
    // Bebidas que lleva (una de cada una), la elegida para tomar (tecla 6), la que le hace efecto y cuándo se acaba
    // (performance.now(); shared/drinks.js)
    /** @type {string[]} */
    this.drinks = [];
    this.drinkSel = '';
    this.onDrinkSelected = null;
    this.drinkEffect = '';
    this.drinkEffectEnd = 0;
    this.onCancelHealRequest = null;
    this.onHealCancelledLocal = null;
    this.onSpawnHealParticles = null;
    this.onSlideChange = null;
    this.onSpawnSlideDust = null;
    this.onSpawnAirJumpPuff = null;
    this.onCameraModeChanged = null;
    this.onInteractRequest = null;
    this.onBreakWindowRequest = null;

    this.bindInputs();
  }

  ensureAvatarInWorldScene() {
    if (this.avatar && this.avatar.root.parent !== this.scene) {
      this.scene.add(this.avatar.root);
    }
  }

  spawnAvatar(name, colorIdx = 0, seatIndex = 0, character = 'auto', parachute = 'auto') {
    this.seatIndex = seatIndex;
    this.isCabinDisembarking = false;
    this.cabinDisembarkTimer = 0;
    if (this.avatar) {
      this.avatar.root.removeFromParent();
      this.avatar.dispose?.();
    }
    if (this.fpCanopy) {
      this.fpCanopy.removeFromParent();
      disposeParachuteRig(this.fpCanopy);
    }
    this.fpCanopy = createParachuteRig(parachute, colorIdx);
    this.scene.add(this.fpCanopy);
    this.avatar = createVoxelAvatar(name, colorIdx, true, this.weaponSkins, character, parachute);
    this.scene.add(this.avatar.root);
    // Para crear su doble en la repetición al morir (killcam.js)
    this.avatarInfo = { name, colorIdx, character, parachute };

    const hex = AVATAR_COLORS[colorIdx % AVATAR_COLORS.length];
    this.fpRig.setShirtColor(hex);
    // Brazos de primera persona con la ropa y la piel del personaje que lleva su cuerpo (fpArmsOutfit.js)
    setArmsOutfit(soldierCharacterId(colorIdx, character), colorIdx);
    this.setEquippedWeaponVisual(this.equipped, true);
    this.cameraInitializedOnFoot = false;
  }

  /** Aplica la apariencia de armas elegida al avatar propio y a la primera persona. */
  setWeaponSkins(skins) {
    this.weaponSkins = { ...skins };
    this.avatar?.setWeaponSkins?.(this.weaponSkins);
    this.fpRig.setWeaponSkins(this.weaponSkins);
    this.setEquippedWeaponVisual(this.equipped, true);
  }

  tryRequestHeal(preferredType = 'medkit') {
    if (!this.alive || this.downed || this.state !== PLAYER_STATE.GROUND || !this.onGround || this.hp >= (this.maxHp || 100) || this.isHealing) return;
    if (this.isSwimming) return; // no se puede vendar nadando
    if (this.medkits <= 0 && this.bandages <= 0) return;
    this.interruptEmote?.(); // curarse corta el baile (player/emotes.js; el servidor también)
    this.endSlide();
    this.reloading = false;
    this.audio?.cancelReload?.();
    this.onHealRequest?.(preferredType);
  }

  /** La bebida que tomaría ahora: la elegida si aún la lleva; si no, la primera ('' sin ninguna). */
  selectedDrink() {
    return drinkToTake(this.drinks, this.drinkSel);
  }

  /** Toma la bebida elegida (shared/drinks.js): el servidor decide; aquí solo se pide. */
  tryDrink() {
    const id = this.selectedDrink();
    if (!this.alive || this.downed || this.state !== PLAYER_STATE.GROUND || !id) return;
    this.onDrinkRequest?.(id);
  }

  /** Elige la bebida siguiente de las que lleva (tecla 6). Solo cambia cuál toma la L: el servidor no se entera. */
  cycleDrink() {
    const next = nextDrink(this.drinks, this.selectedDrink());
    if (!next || next === this.selectedDrink()) return;
    this.drinkSel = next;
    this.audio?.playSelect?.();
    this.onDrinkSelected?.(next);
  }

  beginClientHeal(itemType = 'medkit', durationMs = healDurationMs(itemType)) {
    this.isHealing = true;
    this.healItemType = itemType;
    this.healStart = performance.now();
    this.healDuration = durationMs;
    this.healParticleAccum = 0;
  }

  cancelClientHeal(notifyServer = false) {
    if (!this.isHealing) return;
    this.isHealing = false;
    this.audio.stopBandaging?.();
    if (notifyServer) {
      this.onCancelHealRequest?.();
      this.onHealCancelledLocal?.();
    }
  }

  /**
   * Desplazamiento visual (render − simulación) de este fotograma: interpolación entre los dos últimos pasos
   * fijos más el suavizado de la reconciliación. Cámara, avatar y origen del disparo usan el mismo valor.
   */
  updateRenderInterpolation() {
    let ix = 0;
    let iy = 0;
    let iz = 0;
    if (this.state !== PLAYER_STATE.PLANE && this._simPrevX !== undefined) {
      const dx = this._simPrevX - this.x;
      const dy = this._simPrevY - this.y;
      const dz = this._simPrevZ - this.z;
      // Más de 4 m en un paso = teletransporte (reaparición, salida del avión, corrección grande): sin interpolar
      if (dx * dx + dy * dy + dz * dz < 16) {
        const back = 1 - Math.min(1, Math.max(0, this.simAccum / SIM_DT));
        ix = dx * back;
        iy = dy * back;
        iz = dz * back;
      }
    }
    this.renderOffsetX = ix + (this.reconcileOffsetX || 0);
    this.renderOffsetY = iy + (this.reconcileOffsetY || 0);
    this.renderOffsetZ = iz + (this.reconcileOffsetZ || 0);
    // Fase de pasos (balanceo de cámara y ciclo de piernas) interpolada igual: si no, se repetía en los
    // fotogramas sin paso y el balanceo "tartamudeaba" en monitores de más de 60 Hz
    const pw = this._simPrevWalk;
    const dw = pw === undefined ? 0 : this.walkPhase - pw;
    this.renderWalkPhase = dw > 0 && dw < 1
      ? this.walkPhase - dw * (1 - Math.min(1, Math.max(0, this.simAccum / SIM_DT)))
      : this.walkPhase;
  }

  endSlide() {
    if (!this.isSliding) return;
    this.isSliding = false;
    this.slideTimer = 0;
    this.onSlideChange?.(false);
  }

  startCabinDisembarkSequence() {
    if (this.state !== PLAYER_STATE.PLANE || this.isCabinDisembarking) return;
    this.isCabinDisembarking = true;
    this.cabinDisembarkTimer = 0;
    this.onJumpRequest?.();
  }

  completeLocalRampJump(planeState, worldInstance) {
    this.ensureAvatarInWorldScene();
    if (worldInstance && worldInstance.planeMesh) {
      const exitLocal = worldInstance.sampleCabinDisembarkLocalPose(this.seatIndex, 1.0);
      const bay = worldInstance.getActiveCabinBayGroup();
      _planeAnchor.set(exitLocal.x, exitLocal.y, exitLocal.z);
      bay.updateMatrixWorld(true);
      bay.localToWorld(_planeAnchor);
      this.x = _planeAnchor.x;
      this.y = _planeAnchor.y;
      this.z = _planeAnchor.z;
      this.smoothCamPos.set(_planeAnchor.x, _planeAnchor.y + 2.6, _planeAnchor.z);
    }
    if (planeState) {
      // Ligera inercia hacia adelante al saltar, quedando visiblemente atrás mientras el avión sigue a 38 m/s
      this.airMomentumX = (planeState.vx || 0) * 0.42;
      this.airMomentumZ = (planeState.vz || 0) * 0.42;
    }
    const groundY = this.currentMap ? this.currentMap.getFloorBelowY(this.x, this.y, this.z) : 8;
    this.jumpStartAltitude = Math.max(15, this.y - groundY);
    this.currentDescentSpeed = PARACHUTE_CONFIG.freefallInitialSpeed;
    this.isCabinDisembarking = false;
    this.cabinDisembarkTimer = 0;
    this.state = PLAYER_STATE.SKYDIVING;
    this.moveMode = MOVE_MODE.FALL;
    this.onGround = false;
    this.cameraInitializedOnFoot = true;
  }

  forceSyncExitFromServer(meSnapshot) {
    this.ensureAvatarInWorldScene();
    this.isCabinDisembarking = false;
    this.cabinDisembarkTimer = 0;
    this.state = meSnapshot.state;
    this.x = meSnapshot.x;
    this.y = meSnapshot.y;
    this.z = meSnapshot.z;
    if (this.lastPlaneState) {
      this.airMomentumX = (this.lastPlaneState.vx || 0) * 0.42;
      this.airMomentumZ = (this.lastPlaneState.vz || 0) * 0.42;
    }
    this.jumpStartAltitude = meSnapshot.jumpAltitude || PARACHUTE_CONFIG.planeHeightAboveValley;
    this.currentDescentSpeed = PARACHUTE_CONFIG.freefallInitialSpeed;
    this.cameraInitializedOnFoot = true;
  }

  /**
   * El avatar local deja de animarse (fuera de la partida o muerto): lo que quedaba de su gesto (humo en el mundo,
   * porro, peso del clip) se quita ya (soldierAvatar.suspend). Al volver a animarse, setEmote vuelve a dar el gesto.
   */
  suspendAvatarFx() {
    suspendAvatar(this);
  }

  /**
   * @param {number} dt fotograma acotado (efectos, animación, cámara)
   * @param {number} [simDt] tiempo real del fotograma para la simulación local (loop.js frameDeltas); por defecto dt
   */
  update(dt, mapData, planeState, worldInstance = null, remoteEntities = [], simDt = dt) {
    this.currentMap = mapData;
    this.lastPlaneState = planeState;
    this.lastWorldInstance = worldInstance;

    if (!this.active) {
      if (this.avatar) this.avatar.root.visible = false;
      this.suspendAvatarFx();
      this.fpCanopy.visible = false;
      this.fpRig.update(dt, { visible: false, state: PLAYER_STATE.LOBBY });
      // Vuelta lenta de fondo para la sala (una vuelta cada ~3,5 min): con poco movimiento basta dibujar pocos fotogramas
      const t = performance.now() * LOBBY_ORBIT_RAD_PER_MS;
      this.camera.position.set(Math.cos(t) * 145 + 35, 58, Math.sin(t) * 145);
      this.camera.lookAt(45, 10, 6);
      return;
    }

    // Gesto (baile): termina solo o se corta al moverse, disparar o dejar de poder hacerlo (ver ./emotes.js)
    this.updateEmote();

    // Eliminado o espectando: la cámara sigue a otro jugador o vuela libre (ver ./spectator.js)
    if (!this.alive && this.state !== PLAYER_STATE.PLANE) {
      this.fpCanopy.visible = false;
      this.resetM2Mount();
      // Las manos (las del jugador espectado desde sus ojos, o ninguna) las pone updateSpectator
      this.updateSpectator(dt, mapData);
      return;
    }
    // Vivo otra vez: el cuerpo que se ocultaba en la vista del jugador espectado vuelve a verse
    this.releaseSpectatorPov();

    stepRecoilSpring(this.recoilState, dt, WEAPON_FEEL_CONFIG);
    this.updateM2Mount(dt);

    let movingHoriz = false;
    let sprinting =
      Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']) &&
      !this.aimingZoom &&
      !this.reloading &&
      !this.isSliding &&
      performance.now() >= this.sprintFireUntil; // disparando se trota con el arma arriba

    if (sprinting && this.isProne) sprinting = false; // la simulación decide si se levanta (playerController.js)
    if (sprinting && this.isCrouching) {
      this.isCrouching = false;
    }

    if (this.alive && mapData) {
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      const rightX = -Math.cos(this.yaw);
      const rightZ = Math.sin(this.yaw);

      let wishX = 0;
      let wishZ = 0;
      if (this.keys['KeyW'] || this.keys['ArrowUp']) { wishX += fwdX; wishZ += fwdZ; }
      if (this.keys['KeyS'] || this.keys['ArrowDown']) { wishX -= fwdX; wishZ -= fwdZ; }
      if (this.keys['KeyD'] || this.keys['ArrowRight']) { wishX += rightX; wishZ += rightZ; }
      if (this.keys['KeyA'] || this.keys['ArrowLeft']) { wishX -= rightX; wishZ -= rightZ; }
      if (this.touchAxes.active) {
        wishX = fwdX * this.touchAxes.y + rightX * this.touchAxes.x;
        wishZ = fwdZ * this.touchAxes.y + rightZ * this.touchAxes.x;
      }
      const wLen = Math.hypot(wishX, wishZ);
      if (wLen > 0) { wishX /= wLen; wishZ /= wLen; }

      if (this.state === PLAYER_STATE.PLANE && planeState && worldInstance) {
        if (this.isCabinDisembarking) {
          // Tiempo real (simDt): el salto desde la rampa lo cronometra también el servidor
          this.cabinDisembarkTimer += simDt;
          if (this.cabinDisembarkTimer >= this.cabinDisembarkDuration) {
            this.completeLocalRampJump(planeState, worldInstance);
          }
        }

        if (this.state === PLAYER_STATE.PLANE) {
          const normProg = this.isCabinDisembarking
            ? Math.min(1, this.cabinDisembarkTimer / Math.max(0.1, this.cabinDisembarkDuration))
            : 0;
          const bayGroup = worldInstance.getActiveCabinBayGroup();
          const localPose = worldInstance.sampleCabinDisembarkLocalPose(this.seatIndex, normProg);

          // Anclar el avatar directamente como hijo del THREE.Group local de la bodega (hereda movimiento y balanceo)
          if (this.avatar) {
            if (bayGroup && this.avatar.root.parent !== bayGroup) {
              bayGroup.add(this.avatar.root);
            }
            this.avatar.root.visible = this.planeViewMode !== 'cabin_first';
            this.avatar.root.position.set(localPose.x, localPose.y, localPose.z);
            this.avatar.root.rotation.set(0, localPose.yaw, 0);
            this.avatar.setOpacity(1.0, false);
            this.avatar.setWeapon(this.equipped);
          }

          bayGroup.updateWorldMatrix(true, false); // solo la bodega: dentro van todos los soldados con sus huesos
          _planeAnchor.set(localPose.x, localPose.y, localPose.z);
          bayGroup.localToWorld(_planeAnchor);
          this.x = _planeAnchor.x;
          this.y = _planeAnchor.y;
          this.z = _planeAnchor.z;

          const groundBelow = mapData.getFloorBelowY(this.x, this.y, this.z);
          this.currentGroundClearance = Math.max(0, this.y - groundBelow);
          this.jumpStartAltitude = Math.max(15, this.currentGroundClearance);
          this.moveMode = localPose.phase === 'sit' ? MOVE_MODE.SEATED : localPose.phase;
          this.walkPhase = localPose.walkCycle;

          if (this.avatar) {
            const seatWorldYaw = (planeState.yaw || 0) + (localPose.yaw || 0);
            const relCabinYaw = Math.atan2(Math.sin(this.yaw - seatWorldYaw), Math.cos(this.yaw - seatWorldYaw));
            this.avatar.setLookYawOffset?.(localPose.phase === 'sit' ? relCabinYaw : 0);
            this.avatar.animate(localPose.walkCycle, 'plane', this.equipped, this.pitch, this.moveMode, dt, false, false);
          }
        }
      } else {
        this.ensureAvatarInWorldScene();
        // Tiempo real del fotograma (simDt, hasta 0.25 s): por debajo de 20 FPS el jugador no va en cámara lenta (loop.js)
        this.simAccum = addSimTime(this.simAccum, simDt, SIM_DT);
        // En un vehículo W/S/A/D son acelerador y dirección (vehicleDriving.js), no una dirección del mundo
        const inVehicle = this.state === PLAYER_STATE.VEHICLE;
        if (inVehicle) this.updateVehicleCameraAlign(dt);
        // Con ?simwasm: el paso del WASM y, una vez por cuadro, los cambios del mapa (net/wasmSim.js)
        let step = stepPlayer;
        if (this.wasmSim) {
          this.wasmSim.syncMap(mapData, this.x, this.z);
          step = this.wasmStep() ?? stepPlayer;
        }

        while (this.simAccum >= SIM_DT) {
          this.simAccum -= SIM_DT;
          // Estado anterior al paso: el render interpola entre este y el resultado del paso (updateRenderInterpolation)
          this._simPrevX = this.x;
          this._simPrevY = this.y;
          this._simPrevZ = this.z;
          this._simPrevWalk = this.walkPhase;

          let buttons = this.queuedButtonsMask;
          this.queuedButtonsMask = 0;
          if (this.keys['Space']) buttons |= PLAYER_INPUT_BUTTONS.JUMP;
          if (this.keys['KeyF']) buttons |= PLAYER_INPUT_BUTTONS.PARACHUTE;
          if (this.keys['ShiftLeft'] || this.keys['ShiftRight']) buttons |= PLAYER_INPUT_BUTTONS.SPRINT;
          if (this.keys['KeyC']) buttons |= PLAYER_INPUT_BUTTONS.CROUCH;
          if (this.keys['KeyZ']) buttons |= PLAYER_INPUT_BUTTONS.PRONE;
          if (this.keys['ControlLeft'] || this.keys['ControlRight']) buttons |= PLAYER_INPUT_BUTTONS.SLIDE | PLAYER_INPUT_BUTTONS.CROUCH;
          if (this.aimingZoom) buttons |= PLAYER_INPUT_BUTTONS.ADS;
          if (performance.now() < this.sprintFireUntil) buttons |= PLAYER_INPUT_BUTTONS.FIRE_HOLD;

          // Valores redondeados al crear el paso: el cliente predice con exactamente lo que recibe el servidor
          // y el JSON de subida no arrastra 17 decimales por campo (presupuesto de red)
          const vin = inVehicle ? vehicleInputFromKeys(this.keys, this._vehInput) : null;
          // Joystick táctil: acelerador y dirección analógicos
          if (vin && this.touchAxes.active) {
            vin.moveX = Math.round(this.touchAxes.x * 1000) / 1000;
            vin.moveZ = Math.round(this.touchAxes.y * 1000) / 1000;
          }
          const cmd = {
            seq: ++this.inputSeq,
            moveX: vin ? vin.moveX : Math.round(wishX * 1000) / 1000,
            moveZ: vin ? vin.moveZ : Math.round(wishZ * 1000) / 1000,
            yaw: Math.round(this.yaw * 10000) / 10000,
            pitch: Math.round(this.pitch * 10000) / 10000,
            buttons: vin ? vin.buttons : buttons,
            equipped: this.equipped
          };

          clearStickyStepEvents(this._stepEvents);
          if (inVehicle && this.vehiclePred) this._vehPrevHeading = this.vehiclePred.heading;
          const ev = step(
            this,
            cmd,
            SIM_DT,
            mapData,
            (inVehicle && this.vehicleStepOptions()) || {
              reloading: this.reloading,
              eventsOut: this._stepEvents,
              // Vehículos para saltar por encima del capó (los mismos que usa el servidor: shared/physics/vault.js)
              vaultVehicles: this.vehicleView?.vaultBodies?.((this._vaultVehicles ??= [])) ?? null
            }
          );

          if (this.state === PLAYER_STATE.GROUND && !this.isVaulting && remoteEntities.length > 0 && this.ridingAttraction?.type !== 'ferris') {
            applyEntitySeparation(this, remoteEntities, PLAYER_RADIUS, SIM_DT, mapData);
          }

          // Estado interno tras este paso: la reconciliación lo retoma en lastSeq (ver shared/physics/reconcile.js)
          cmd.carry = capturePredictionCarry(this, inVehicle && this.seat === 0 ? this.vehiclePred : null);

          this.pendingNetSteps.push(cmd);
          if (this.pendingNetSteps.length > 24) this.pendingNetSteps.shift();
          this.unackedSteps.push(cmd);
          if (this.unackedSteps.length > 120) this.unackedSteps.shift();

          if (ev.cancelHeal && this.isHealing) {
            this.cancelClientHeal(true);
          }
          if (ev.jumped) {
            this.audio.playJump?.(sprinting);
          }
          // Segundo salto, en el aire: el golpe de aire bajo los pies y el sonido del impulso (el gesto del cuerpo lo
          // arranca el avatar solo, airBoost.js)
          if (ev.airJumped) {
            this.audio.playJump?.(true);
            this.onSpawnAirJumpPuff?.(this.x, this.y, this.z);
          }
          if (ev.parachuteOpened) {
            this.audio.playParachuteOpen();
            this.onJumpRequest?.();
          }
          if (ev.parachuteClosed) {
            this.audio.playParachuteClose?.();
          }
          if (ev.slideStarted) {
            this.slideDustAccum = 0;
            this.audio.playSlide(0);
            this.onSlideChange?.(true);
          }
          if (ev.slideEnded) {
            this.onSlideChange?.(false);
          }
          if (ev.vaultStarted) {
            this.audio.playVault?.();
            if (ev.vaultBreakWindowId) {
              // Saltar por la ventana la rompe: el antebrazo por delante de la cara (primera persona, fpInteract.js)
              this.playInteractGesture('window');
              this.onBreakWindowRequest?.(ev.vaultBreakWindowId);
            } else if (this.alive && this.viewMode === 'first' && !ev.climbedOutOfWater) {
              // Primera persona: las manos bajan a apoyarse en el borde (baranda, reja o capó; fpInteract.js, el gesto
              // se llama como el moveMode del salto); la vista sigue el arco de la simulación
              this.fpRig.playInteract(this.moveMode);
            }
          }
          if (ev.enteredWater) {
            this.audio.playSplash?.(Math.min(1.4, 0.5 + ev.landingImpactSpeed / 12));
            this.onSpawnWaterRipples?.(this.x, this.z, true, 1.2);
          } else if (ev.exitedWater) {
            this.onSpawnWaterRipples?.(this.x, this.z, false, 0.65);
          }

          if (ev.landed && !ev.landedInDeepWater) {
            if (ev.landingImpactSpeed > 1.8) {
              this.applyLandingCameraDip(ev.landingImpactSpeed);
              if (ev.landingImpactSpeed > 4.2) {
                // Aterrizaje: pisada fuerte sobre el material del suelo
                this.audio.playFootstep(classifyFootstepSurface(mapData, this.x, this.y, this.z), true);
              }
            }
          }

          if (this.isSwimming) {
            if (ev.movedHorizDist > 0.004) {
              this.swimStrokeAccum += ev.movedHorizDist;
              if (this.swimStrokeAccum >= 1.6) {
                this.swimStrokeAccum = 0;
                this.audio.playSwimStroke?.();
              }
            }
            this.swimRippleAccum = (this.swimRippleAccum || 0) + SIM_DT;
            const swimMoving = this.moveMode === MOVE_MODE.SWIM || this.moveMode === MOVE_MODE.SWIM_FAST;
            if (this.swimRippleAccum >= (swimMoving ? 0.13 : 0.32)) {
              this.swimRippleAccum = 0;
              this.onSpawnWaterRipples?.(this.x, this.z, swimMoving, sprinting ? 1.15 : 0.85);
            }
          } else if (this.isSliding) {
            this.slideDustAccum += SIM_DT;
            if (this.slideDustAccum >= 0.065) {
              this.slideDustAccum = 0;
              this.onSpawnSlideDust?.(this.x, this.y, this.z, Math.atan2(this.slideDirX, this.slideDirZ));
            }
          } else if (this.onGround && ev.movedHorizDist > 0.003) {
            // Huellas: un pie cada ~0.7 m (más largo corriendo); solo quedan en la arena
            this.footprintAccum = (this.footprintAccum || 0) + ev.movedHorizDist;
            if (this.footprintAccum >= (sprinting ? 0.95 : 0.7)) {
              this.footprintAccum = 0;
              this.footprintLeft = !this.footprintLeft;
              const heading = Math.atan2(this.vx || Math.sin(this.yaw), this.vz || Math.cos(this.yaw));
              this.onFootprint?.(this.x, this.z, heading, this.footprintLeft);
            }
            this.stepAccum += ev.movedHorizDist;
            if (this.stepAccum >= (sprinting ? 2.6 : 2.2)) {
              this.stepAccum = 0;
              this.audio.playFootstep(classifyFootstepSurface(mapData, this.x, this.y, this.z), sprinting);
            }
          }

          if (this.isHealing && this.state === PLAYER_STATE.GROUND) {
            this.healParticleAccum += SIM_DT;
            if (this.healParticleAccum >= 0.085) {
              this.healParticleAccum = 0;
              this.onSpawnHealParticles?.(this.x, this.y, this.z);
            }
          }
        }

        movingHoriz = Math.hypot(this.vx, this.vz) > 0.25 || this.isSliding || this.isVaulting;
      }

      // Con el tiempo real: a pocos FPS la corrección de la reconciliación se desvanece al mismo ritmo que la física
      const reconDecay = Math.exp(-20 * simDt);
      this.reconcileOffsetX *= reconDecay;
      this.reconcileOffsetY *= reconDecay;
      this.reconcileOffsetZ *= reconDecay;
    }

    // Interpolación de render ("Fix Your Timestep"): la física avanza en pasos fijos de 1/60 s, pero el monitor
    // puede ir a 75/120/144 Hz o con fotogramas irregulares. Dibujar siempre el último paso hacía que el jugador
    // avanzara a saltos (cero o dos pasos por fotograma = "cuadro por cuadro"). Se dibuja el punto entre el paso
    // anterior y el actual según el tiempo sobrante del acumulador: movimiento continuo a cualquier tasa de refresco.
    this.updateRenderInterpolation();
    this.updateVehicleRender();
    const renderX = this.x + this.renderOffsetX;
    const renderY = this.y + this.renderOffsetY;
    const renderZ = this.z + this.renderOffsetZ;

    const sniperAds = this.isSniperScoped();
    if (this.avatar && this.state !== PLAYER_STATE.PLANE) {
      this.ensureAvatarInWorldScene();
      // Por la distancia real de la cámara a la cabeza (camera.js camBodyDist): al pasar de primera a tercera persona la
      // cámara sale de los ojos y el cuerpo aparece según se aleja, sin verse por dentro de la cabeza
      const camCloseFade =
        this.viewMode === 'third'
          ? Math.max(0, Math.min(1, (Math.min(this.smoothCamDist, this.camBodyDist ?? Infinity) - BODY_FADE.nearM) / BODY_FADE.spanM))
          : 0;
      const adsAlpha = this.aimingZoom ? Math.min(camCloseFade, 0.85) : camCloseFade;
      const showLocalBody = this.alive && this.viewMode === 'third' && !sniperAds && adsAlpha > 0.08;
      // M2 emplazada en primera persona: se ve el arma en su trípode, no el cuerpo
      const mountShown = !showLocalBody && this.isMountFp();
      this.avatar.setMountView?.(mountShown);
      this.avatar.root.visible = showLocalBody || mountShown;
      // Muerto, el avatar deja de animarse: lo que quedaba del gesto (humo, porro) se quita ya
      if (!this.alive) this.suspendAvatarFx();
      else this.avatarSuspended = false;
      if (this.alive) {
        // Actualizar siempre posición, rotación, IK y fase de animación aunque esté en 1ra persona o mira telescópica
        if (showLocalBody) {
          this.avatar.setOpacity(adsAlpha, this.aimingZoom && this.smoothCamDist < 1.65);
        }
        // Secuencia fluida de entrada/salida de vehículos (0.6 s) sin teletransporte instantáneo
        let avX = renderX;
        let avY = renderY;
        let avZ = renderZ;
        if (this._vehMountAnim?.active) {
          const u = Math.min(1, (performance.now() - this._vehMountAnim.startAt) / this._vehMountAnim.durMs);
          const ease = u * u * (3 - 2 * u); // smoothstep suave
          avX = this._vehMountAnim.fromX + (renderX - this._vehMountAnim.fromX) * ease;
          avY = this._vehMountAnim.fromY + (renderY - this._vehMountAnim.fromY) * ease + Math.sin(u * Math.PI) * 0.14;
          avZ = this._vehMountAnim.fromZ + (renderZ - this._vehMountAnim.fromZ) * ease;
          if (u >= 1) this._vehMountAnim.active = false;
        }
        this.avatar.root.position.set(avX, avY, avZ);
        // Sentado en un vehículo el cuerpo mira hacia el morro y la cabeza sigue a la cámara (como en el avión)
        const seatedHeading =
          this.state === PLAYER_STATE.VEHICLE && this.vehicleRenderHeading != null
            ? this.vehicleRenderHeading + seatFacing(this.vehicleView?.get(this.vehicleId)?.type, this.seat)
            : this.moveMode === MOVE_MODE.SEATED && this.ridingAttraction?.seated
            ? mapData?.attractions?.ferris?.corridorRotY ?? null // banca de la Luna del Río: hacia la puerta
            : null;
        const seatVeh = this.state === PLAYER_STATE.VEHICLE ? this.vehicleView?.get(this.vehicleId) : null;
        this.avatar.root.rotation.set(0, seatedHeading ?? this.netYaw, 0);
        // Sentado: el cuerpo toma toda la orientación del vehículo (cabeceo y la inclinación de las motos en las curvas)
        if (seatedHeading != null && seatVeh) this.vehicleView.orientSeated?.(seatVeh, seatFacing(seatVeh?.type, this.seat), this.avatar.root);
        this.avatar.setEmote?.(this.emoteValue || '');
        this.avatar.setDowned?.(this.downed > 0);
        if (seatedHeading != null) {
          const look = Math.atan2(Math.sin(this.yaw - seatedHeading), Math.cos(this.yaw - seatedHeading));
          // En la banca de la Luna del Río el torso no gira hasta la espalda
          this.avatar.setLookYawOffset?.(seatVeh ? look : Math.max(-1.4, Math.min(1.4, look)));
        }
        // Conduciendo, las manos van a los mandos del vehículo tal como se dibuja (tarea 16)
        this.avatar.setVehicleSeat?.(seatVeh?.root ?? null, seatVeh?.type, this.seat);
        this.avatar.setWeapon(this.equipped);
        this.avatar.setDeployLoaded?.((this.weapons[this.equipped]?.mag || 0) > 0);
        this.avatar.setReloadPlan?.(this.reloading ? this.reloadPlan : null);
        this._airControl.vy =
          this.state === PLAYER_STATE.SKYDIVING || this.state === PLAYER_STATE.PARACHUTING
            ? -(this.currentDescentSpeed || Math.abs(this.vy || 0))
            : (this.vy || 0);
        this._airControl.moveFwd =
          (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) -
          (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0);
        this._airControl.moveSide =
          (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) -
          (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0);
        // Modo Equipos: reviviendo a un aliado (lo confirma el servidor) se ve de rodillas con el botiquín
        const revivingPose = Boolean(this.isReviving && this.state === PLAYER_STATE.GROUND);
        if (this.isHealing) this.avatar.setHealItem?.(this.healItemType); // venda o botiquín (tpHeal.js)
        // Manejando un dron el cuerpo sostiene el mando (tpInteract.js; lo ven los demás por el snapshot)
        this.avatar.setDroneControl?.(Boolean(this.droneControl?.isControlling?.()));
        // Apuntando (clic derecho) en tercera persona: el arma sube a la cara con la rapidez de su peso (tpCarry.js)
        this.avatar.setAds?.(Boolean(this.aimingZoom) && this.state === PLAYER_STATE.GROUND);
        // Cubierto / recostado en la pared y asomándose (shared/physics/cover.js, coverPose.js)
        this.avatar.setCover?.(this);
        // Las armas que lleva y no tiene en la mano, guardadas en el cuerpo (tpHolster.js; solo recoloca si cambian)
        this.avatar.setStowedWeapons?.(this.weapons);
        // El servidor curó (PLAYER_HEALED): también en tercera persona la curación cuenta como terminada
        if (this.healDoneFrame) this.avatar.setHealDone?.(true);
        this.avatar.animate(
          this.renderWalkPhase ?? this.walkPhase,
          this.state,
          this.equipped,
          // Por el alza de la M2 el arma sube con el retroceso de la vista (la cuna lo sigue)
          this.isMountFp() ? clampMountPitch(this.pitch + (this.recoilState?.pitch || 0)) : this.pitch,
          revivingPose ? MOVE_MODE.REVIVING : this.moveMode,
          dt,
          this.isSliding,
          this.isCrouching,
          this.isHealing || revivingPose,
          Math.hypot(this.vx || 0, this.vz || 0),
          // Recarga visible también en tercera persona (mismo progreso que la primera persona)
          this.reloading ? Math.min(1, (performance.now() - this.reloadStart) / Math.max(1, this.reloadDuration)) : -1,
          this._airControl
        );
        // Lo dibujado, para la repetición al morir (replayRecorder.js)
        this.drawnMode = revivingPose ? MOVE_MODE.REVIVING : this.moveMode;
      }
    }

    // Escudo antidisturbios: en el cuerpo (tercera persona; en primera, fpShield.js con el dato `shield` de fpRig.update)
    const sh = this._shieldInfo ??= { hp: 0, equipped: '', state: '', alive: false, healing: false, moveMode: '', emote: null, drone: false };
    sh.hp = this.shield;
    sh.equipped = this.equipped;
    sh.state = this.state;
    sh.alive = this.alive;
    sh.healing = this.isHealing;
    sh.moveMode = this.moveMode;
    sh.emote = this.emoteId;
    sh.drone = Boolean(this.droneControl?.isControlling?.());
    if (this.avatar) syncShieldProp(this.avatar, sh);

    this.fpCanopy.visible = this.alive && this.cameraMode === 'first' && this.state === PLAYER_STATE.PARACHUTING;
    if (this.fpCanopy.visible) {
      const fwdX = -Math.sin(this.yaw) * PARACHUTE_HARNESS_MOUNT_Z;
      const fwdZ = -Math.cos(this.yaw) * PARACHUTE_HARNESS_MOUNT_Z;
      this.fpCanopy.position.set(renderX + fwdX, renderY + PARACHUTE_HARNESS_MOUNT_Y, renderZ + fwdZ);
      this.fpCanopy.rotation.y = this.yaw;
      const targetCanopyRoll = -(this._airControl.moveSide || 0) * 0.14;
      this.fpCanopy.rotation.z += (targetCanopyRoll - this.fpCanopy.rotation.z) * (1 - Math.exp(-10 * dt));
    }

    const reloadProgress = this.reloading
      ? Math.min(1, (performance.now() - this.reloadStart) / Math.max(1, this.reloadDuration))
      : 0;

    // Primero orientar y posicionar la cámara del fotograma actual, y DESPUÉS resolver el disparo
    this.updateCamera(dt, mapData, planeState, worldInstance, movingHoriz, sprinting, sniperAds);
    this.processWeaponFireAfterCamera(dt, mapData);
    this.probeAimBlocked(dt, mapData); // tercera persona: ¿la bala choca antes de la cruz? (tpAim.js, aviso en hud.js)

    // Hit-stop: un golpe cuerpo a cuerpo que acierta congela el arma un instante (solo lo que se ve, no la simulación)
    const fpDt = performance.now() < (this.hitStopUntil || 0) ? dt * HIT_STOP_TIME_SCALE : dt;
    this.fpRig.update(fpDt, {
      visible: this.alive && !this.downed && this.viewMode === 'first',
      state: this.state,
      // Conduciendo: sin arma, manos en los mandos del vehículo (fpDrive.js: vehicle = su entrada en world/vehicles.js)
      driving: this.isDriving() ? (this.vehicleView?.get(this.vehicleId)?.type ?? null) : null,
      vehicle: this.isDriving() ? this.vehicleView?.get(this.vehicleId) ?? null : null,
      steer: this.vehiclePred?.steer ?? 0,
      driveGrips: this.isDriving() ? this.vehicleView?.get(this.vehicleId)?.root.userData.parts?.grips ?? null : null,
      driveCamera: this.camera,
      // M2 emplazada en primera persona: los brazos en las empuñaduras del arma del mundo (fpMount.js)
      mount: this.mountInfo(),
      seatedArmed: this.seatIsArmed(),
      // Vigilante de la primera persona (viewmodel.watchView): con la vista en el dron o nadando no se dibuja a propósito
      drone: Boolean(this.droneControl?.viewOnDrone?.()),
      swimming: this.isSwimming,
      // Brazada (SWIM / SWIM_FAST) o flotando (SWIM_IDLE), y la trepada al salir del agua (vault tras nadar): fpSwim.js
      moveMode: this.moveMode,
      vaulting: Boolean(this.isVaulting),
      aimingZoom: this.aimingZoom,
      // Escudo levantado (su aguante) o 0 (shared/shield.js shieldPoseOf): fpShield.js
      shield: this.shield > 0 && shieldPoseFor(sh) === 'front' ? this.shield : 0,
      sprinting,
      isSliding: this.isSliding,
      // Agachado o cuerpo a tierra: recoger no baja más la vista (fpInteract.js)
      crouching: Boolean(this.isCrouching || this.isProne),
      isHealing: this.isHealing,
      healProgress: this.isHealing ? (performance.now() - this.healStart) / Math.max(1, this.healDuration) : 0,
      healItem: this.healItemType,
      healDurationMs: this.healDuration,
      // El servidor curó (PLAYER_HEALED): terminada aunque el reloj de aquí empezara tarde (fpHeal.js)
      healDone: this.healDoneFrame === true,
      alive: this.alive,
      moving: movingHoriz,
      onGround: this.onGround,
      // Arma que se queda atrás (viewmodel.js): moverse de lado (m/s a la derecha de la vista), subir o caer y aterrizar
      strafeSpeed: getSettings().cameraTilt === false ? 0 : (this.vx || 0) * -Math.cos(this.yaw) + (this.vz || 0) * Math.sin(this.yaw),
      vy: this.onGround ? 0 : this.vy || 0,
      landingOffset: this.cameraLandingOffset || 0,
      reloading: this.reloading,
      reloadProgress,
      reloadPlan: this.reloading ? this.reloadPlan : null,
      // Balas en el cargador del arma en mano (el cohete del RPG-7 se ve montado solo si queda uno)
      magAmmo: this.weapons?.[this.equipped]?.mag ?? null
    });
    this.healDoneFrame = false;
  }
}

mixMethods(
  LocalPlayerController,
  predictionMethods,
  inputMethods,
  spectatorMethods,
  weaponMethods,
  viewmodelMethods,
  cameraMethods,
  grenadeThrowMethods,
  vehicleDrivingMethods,
  emoteMethods
);
