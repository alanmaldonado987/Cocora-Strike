// client/js/player/weapons.js
// Armas del jugador local: materiales procedurales del arsenal, mallas 3D de armas, cambio/recarga, cadencia de
// disparo tras actualizar la cámara (raycast desde el centro de la vista) y mira telescópica.
// Los métodos se mezclan en LocalPlayerController.prototype.

import * as THREE from 'three';
import { createArmasV1WeaponMesh } from '/Modelos%203D/armasV1.js';
import { DEFAULT_WEAPON_SKINS, WEAPON_VARIANTS } from '/shared/weaponVariants.js';
import { createWeaponVariantMesh } from './weaponVariants.js';
import {
  WEAPONS,
  WEAPON_SLOTS,
  HEAVY_WEAPON_IDS,
  WEAPON_FEEL_CONFIG,
  PLAYER_EYE_HEIGHT,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_SLIDE_EYE_HEIGHT,
  PLAYER_PRONE_EYE_HEIGHT,
  stepFireAccumulator,
  raycastVoxels,
  hasLineOfSight,
  PLAYER_STATE,
  MOVE_MODE,
  DEPLOY_CONFIG
} from '/shared/mapData.js';
import { DeployAimPreview } from './deployAim.js';
import { createJavelinLock, findLockCandidate, stepJavelinLock } from '/shared/javelinLock.js';

const _fireCamDir = new THREE.Vector3();
const _fireAimDir = new THREE.Vector3();
const _fireCamOrigin = new THREE.Vector3();
const _fireShotOrigin = new THREE.Vector3();
const _fireEye = new THREE.Vector3();
const _fireTmp = new THREE.Vector3();
const _fxMuzzle = new THREE.Vector3();
const _fxRight = new THREE.Vector3();

const _shotPayloadPool = Array.from({ length: 8 }, () => ({
  origin: { x: 0, y: 0, z: 0 },
  dir: { x: 0, y: 0, z: 0 },
  weapon: 'fists',
  target: undefined
}));
const _deployMuzzle = new THREE.Vector3();
const _lockEye = new THREE.Vector3();
const _lockCam = new THREE.Vector3();
const _lockDir = new THREE.Vector3();
const _deployCamDir = new THREE.Vector3();
/** Aviso "mantén el clic derecho" como mucho cada tantos ms. */
const DEPLOY_HINT_MS = 2500;

let _shotPayloadCursor = 0;

// ==================== MATERIALES PBR / LOW-POLY ESTILIZADOS PARA EL ARSENAL ====================
let WEAPON_MATERIALS = null;

function createProceduralHDTexture(size, drawFn) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  return tex;
}

function getWeaponMaterials() {
  if (WEAPON_MATERIALS) return WEAPON_MATERIALS;

  let seed = 94821;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const gunmetalTex = createProceduralHDTexture(256, (ctx, S) => {
    const grad = ctx.createLinearGradient(0, 0, 0, S);
    grad.addColorStop(0, '#3a4659');
    grad.addColorStop(0.5, '#263142');
    grad.addColorStop(1, '#1a2230');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y, S, 1);
    }
  });

  const walnutTex = createProceduralHDTexture(256, (ctx, S) => {
    ctx.fillStyle = '#734222';
    ctx.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y++) {
      const wave = Math.sin(y * 0.09) * 10;
      for (let x = 0; x < S; x += 2) {
        const grain = Math.sin((x + wave) * 0.16 + rand() * 0.25);
        ctx.fillStyle = grain > 0 ? 'rgba(42, 20, 8, 0.16)' : 'rgba(190, 124, 72, 0.13)';
        ctx.fillRect(x, y, 2, 2);
      }
    }
  });

  WEAPON_MATERIALS = {
    gunmetal: new THREE.MeshStandardMaterial({ map: gunmetalTex, roughness: 0.35, metalness: 0.74 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.42, metalness: 0.80 }),
    steel: new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.25, metalness: 0.86 }),
    polymer: new THREE.MeshStandardMaterial({ color: '#1e2532', roughness: 0.75, metalness: 0.16 }),
    olivePolymer: new THREE.MeshStandardMaterial({ color: '#365314', roughness: 0.65, metalness: 0.2 }),
    walnut: new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.48, metalness: 0.08 }),
    brass: new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.28, metalness: 0.85 }),
    shellRed: new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.45, metalness: 0.2 }),
    cyanAccent: new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 0.35, roughness: 0.3 }),
    purpleAccent: new THREE.MeshStandardMaterial({ color: '#a855f7', emissive: '#7e22ce', emissiveIntensity: 0.28, roughness: 0.35 }),
    amberAccent: new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.38, metalness: 0.45 }),
    tritium: new THREE.MeshBasicMaterial({ color: '#4ade80' }),
    holoReticle: new THREE.MeshBasicMaterial({ color: '#fb7185' }),
    opticGlass: new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.26, depthWrite: false }),
    muzzleFlash: new THREE.MeshBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.94, depthWrite: false })
  };
  return WEAPON_MATERIALS;
}

// Modelos 3D completos de "Armas v1" en escala métrica real (con geometrías y materiales PBR compartidos en caché)
/**
 * Arma con la apariencia por defecto de su ranura (ver shared/weaponVariants.js). Se mantiene por compatibilidad;
 * para la elección de cada jugador usar createWeaponVariantMesh(slot, variantId).
 */
export function createEraWeaponMesh(weaponId) {
  return createWeaponVariantMesh(weaponId, DEFAULT_WEAPON_SKINS[weaponId]);
}

export function createDetailedWeaponMesh(weaponId, scale = 1.0) {
  if (weaponId === 'fists') {
    const M = getWeaponMaterials();
    const root = new THREE.Group();
    root.scale.setScalar(scale);

    const muzzleTip = new THREE.Object3D();
    root.add(muzzleTip);
    root.userData.muzzleTip = muzzleTip;

    // Machete Cafetero Estilizado (~0.52m)
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.14, 8), M.walnut);
    grip.rotation.x = Math.PI / 2;
    grip.position.set(0, -0.01, 0.02);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.09, 0.016), M.brass);
    guard.position.set(0, 0, 0.095);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.048, 0.38), M.steel);
    blade.position.set(0, 0.004, 0.29);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.09, 4), M.steel);
    tip.rotation.x = Math.PI / 2;
    tip.rotation.z = Math.PI / 4;
    tip.position.set(0, 0.006, 0.50);
    root.add(grip, guard, blade, tip);
    muzzleTip.position.set(0, 0, 0.54);
    return root;
  }

  return createArmasV1WeaponMesh(weaponId, scale);
}

export const weaponMethods = {
  setEquippedWeaponVisual(weaponId, instant = false) {
    this.avatar?.setWeapon(weaponId);
    this.fpRig.setWeapon(weaponId, instant);
  },

  cycleWeapon(delta) {
    const order = ['fists', ...WEAPON_SLOTS].filter((w) => this.weapons[w]?.unlocked);
    if (order.length <= 1) return;
    const idx = Math.max(0, order.indexOf(this.equipped));
    const next = order[(idx + delta + order.length) % order.length];
    this.trySwitchWeapon(next);
  },

  /** Tecla 8: pasa a la siguiente arma pesada que se tenga (ametralladoras, lanzacohetes, morteros). */
  cycleHeavyWeapon() {
    const owned = HEAVY_WEAPON_IDS.filter((w) => this.weapons[w]?.unlocked);
    if (owned.length === 0) return;
    const idx = owned.indexOf(this.equipped);
    this.trySwitchWeapon(owned[(idx + 1) % owned.length]);
  },

  /** Tecla 9: saca el explosivo en mano o, si ya está en mano, pasa al siguiente tipo que se tenga. */
  selectOrCycleThrowable() {
    const owned = WEAPON_VARIANTS.throwable.map((v) => v.id).filter((t) => (this.throwables?.[t] || 0) > 0);
    if (owned.length === 0) return;
    const current = this.weaponSkins?.throwable;
    if (this.equipped === 'throwable' || !owned.includes(current)) {
      const next = this.equipped === 'throwable' ? owned[(owned.indexOf(current) + 1) % owned.length] : owned[0];
      if (next !== current) {
        this.setWeaponSkins({ ...this.weaponSkins, throwable: next });
        this.onSelectThrowableRequest?.(next);
        this.audio?.playSelect?.();
      }
    }
    this.trySwitchWeapon('throwable');
  },

  trySwitchWeapon(weaponId) {
    if (!this.weapons[weaponId]?.unlocked || this.equipped === weaponId) return;
    this.equipped = weaponId;
    this.audio?.playSelect?.();
    this.reloading = false;
    this.fireCadenceState.burstActive = false;
    this.fireCadenceState.cooldownSec = Math.max(this.fireCadenceState.cooldownSec, 0.08);
    this.setEquippedWeaponVisual(weaponId, false);
    this.onSwitchWeaponRequest?.(weaponId);
  },

  tryReload() {
    const wSpec = WEAPONS[this.equipped];
    const wState = this.weapons[this.equipped];
    if (!wSpec || wSpec.magSize === 0 || this.reloading) return;
    // Lanzacohetes y morteros recargan de su propia munición
    const reserve = wSpec.ownReserve ? wState.reserve || 0 : this.reserveAmmo;
    if (wState.mag >= wSpec.magSize || reserve <= 0) return;

    this.reloading = true;
    this.fireCadenceState.burstActive = false;
    this.reloadStart = performance.now();
    this.reloadDuration = wSpec.reloadMs;
    this.audio.playReload(this.equipped);
    this.onReloadRequest?.();
  },

  processWeaponFireAfterCamera(dt, mapData = this.currentMap) {
    const wSpec = WEAPONS[this.equipped];
    const wState = this.weapons[this.equipped];
    const canShootNow =
      this.alive &&
      this.state === PLAYER_STATE.GROUND &&
      !this.reloading &&
      !this.isSwimming &&
      Boolean(mapData) &&
      Boolean(wSpec && wState?.unlocked);

    const pressed = this.pendingShotPress;
    this.pendingShotPress = false;

    // Mortero y tatuco: se emplazan (clic derecho), se apunta a un punto del terreno y se carga por la boca
    if (wSpec?.deploy === 'mortar') {
      this.updateDeployAim(mapData, wSpec, wState, canShootNow);
      if (canShootNow) this.processDeployedFire(wSpec, wState, pressed);
      else this.deployDrop = null;
      return;
    }
    this.deployAim?.hide();
    this.deployDrop = null;

    // Javelin: hay que fijar el blanco con la mira antes de disparar
    if (wSpec?.lockOn) {
      if (!this.updateJavelinLock(dt, mapData, wSpec, canShootNow)) {
        if (pressed && canShootNow) {
          this.audio?.playLockTone?.('denied');
          if (performance.now() - (this.lastDeployHintAt || 0) > DEPLOY_HINT_MS) {
            this.lastDeployHintAt = performance.now();
            this.onDeployHint?.(
              this.aimingZoom ? 'Mantén el blanco en el centro hasta que quede fijado' : 'Apunta con clic derecho y mantén el blanco en el centro para fijarlo'
            );
          }
        }
        stepFireAccumulator(this.fireCadenceState, dt, false, false, (wSpec.fireRateMs || 200) / 1000, false);
        return;
      }
    } else if (this.javelinLock) {
      this.javelinLock = null;
      this.onJavelinLock?.(null);
    }

    if (!canShootNow) {
      stepFireAccumulator(this.fireCadenceState, dt, false, false, (wSpec?.fireRateMs || 200) / 1000, false);
      return;
    }

    // M2 sobre su trípode: solo dispara emplazada (clic derecho mantenido); mientras tanto, recordar cómo
    if (wSpec.deploy === 'tripod' && !this.isDeployReady()) {
      if (pressed && performance.now() - (this.lastDeployHintAt || 0) > DEPLOY_HINT_MS) {
        this.lastDeployHintAt = performance.now();
        this.onDeployHint?.(`Mantén el clic derecho para emplazar la ${wSpec.name || 'ametralladora'} en su trípode`);
      }
      stepFireAccumulator(this.fireCadenceState, dt, false, false, (wSpec.fireRateMs || 200) / 1000, false);
      return;
    }

    // Explosivo en mano: mantener el clic cocina (si tiene mecha) y soltarlo lanza (ver grenadeThrow.js)
    if (wSpec.throwable) {
      this.processThrowableMouse(pressed);
      return;
    }

    const fireIntervalSec = Math.max(0.03, (wSpec.fireRateMs || 200) / 1000);
    const shots = stepFireAccumulator(
      this.fireCadenceState,
      dt,
      this.mouseDownLeft,
      pressed,
      fireIntervalSec,
      Boolean(wSpec.auto)
    );

    for (let s = 0; s < shots; s++) {
      if (!this.executeSinglePostCameraShot(mapData, wSpec, wState)) {
        this.fireCadenceState.burstActive = false;
        break;
      }
    }
  },

  executeSinglePostCameraShot(mapData, wSpec, wState) {
    if (this.isHealing) {
      this.cancelClientHeal(true);
    }

    if (wSpec.throwable) {
      // Explosivo lanzable: gasta uno del tipo en mano (el servidor lo confirma en el snapshot)
      const type = this.weaponSkins?.throwable;
      const left = this.throwables?.[type] || 0;
      if (left <= 0) return false;
      this.throwables = { ...this.throwables, [type]: left - 1 };
      this.audio?.playThrow?.({ pin: !(this.grenadeCookFuseMs > 0) }); // el seguro ya sonó al cocinar
    } else if (wSpec.magSize > 0) {
      if (wState.mag <= 0) {
        this.tryReload();
        return false;
      }
      wState.mag -= 1;
    }

    // Orientación exacta del fotograma actual (calculada justo después de updateCamera)
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(_fireCamDir);

    const camX = this.x + (this.reconcileOffsetX || 0);
    const camY = this.y + (this.reconcileOffsetY || 0);
    const camZ = this.z + (this.reconcileOffsetZ || 0);
    const eyeH = this.isSliding
      ? PLAYER_SLIDE_EYE_HEIGHT
      : this.isProne
      ? PLAYER_PRONE_EYE_HEIGHT
      : this.isCrouching
      ? PLAYER_CROUCH_EYE_HEIGHT
      : PLAYER_EYE_HEIGHT;
    _fireShotOrigin.set(camX, camY + eyeH, camZ);
    _fireAimDir.copy(_fireCamDir);

    const sniperAds = this.aimingZoom && this.equipped === 'sniper';
    if (this.viewMode === 'third' && !sniperAds) {
      _fireCamOrigin.set(
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z
      );
      const camHit = raycastVoxels(mapData, _fireCamOrigin, _fireCamDir, wSpec.range + 20);
      _fireEye.copy(_fireShotOrigin);
      if (this.avatar && this.equipped !== 'fists' && this.equipped !== 'throwable') {
        this.avatar.getMuzzleWorldPosition(_fireShotOrigin, _fireShotOrigin);
        // Pegado a una pared la boca del arma queda dentro o al otro lado de ella: entonces el punto apuntado queda
        // DETRÁS de la boca y la bala salía hacia atrás ("rebotaba"). En ese caso se dispara desde los ojos.
        _fireTmp.set(camHit.point.x, camHit.point.y, camHit.point.z).sub(_fireShotOrigin);
        if (_fireTmp.dot(_fireCamDir) < 0.25 || !hasLineOfSight(mapData, _fireEye, _fireShotOrigin, 0.04)) {
          _fireShotOrigin.copy(_fireEye);
        }
      }
      _fireAimDir.set(
        camHit.point.x - _fireShotOrigin.x,
        camHit.point.y - _fireShotOrigin.y,
        camHit.point.z - _fireShotOrigin.z
      );
      // Si aun así el blanco queda detrás (o encima) del origen, se dispara recto hacia donde mira la cámara
      if (_fireAimDir.dot(_fireCamDir) < 0.05) _fireAimDir.copy(_fireCamDir);
      _fireAimDir.normalize();
    }

    if ((wSpec.pellets || 1) === 1) {
      const baseSpread = wSpec.spread || 0;
      const spread = this.aimingZoom ? baseSpread * (this.equipped === 'sniper' ? 0.08 : 0.35) : baseSpread;
      _fireAimDir.x += (Math.random() - 0.5) * spread;
      _fireAimDir.y += (Math.random() - 0.5) * spread;
      _fireAimDir.z += (Math.random() - 0.5) * spread;
      _fireAimDir.normalize();
    }

    // Retroceso visual impulsado por resorte con retorno suave (tras emitir el rayo actual)
    const kickBase = (wSpec.recoil || 0.016) * WEAPON_FEEL_CONFIG.recoilVisualMult * (this.aimingZoom ? 0.78 : 1.0);
    this.recoilState.targetPitch = Math.min(0.28, this.recoilState.targetPitch + kickBase);
    const yawJitter = (Math.random() - 0.5) * 2 * kickBase * WEAPON_FEEL_CONFIG.recoilHorizontalJitter;
    this.recoilState.targetYaw = Math.max(-0.10, Math.min(0.10, this.recoilState.targetYaw + yawJitter));

    this.avatar?.triggerFireEffect();
    this.fpRig.triggerFire(this.equipped);
    if (this.onShotFx && this.equipped !== 'fists' && !wSpec.throwable) {
      if (this.viewMode === 'first') {
        // El arma de primera persona está abajo a la derecha de la vista: la boca, ~0.8 m por delante
        _fxRight.crossVectors(_fireCamDir, this.camera.up).normalize();
        this.camera.getWorldPosition(_fxMuzzle);
        _fxMuzzle.addScaledVector(_fireCamDir, 0.8).addScaledVector(_fxRight, 0.13);
        _fxMuzzle.y -= 0.13;
      } else if (this.avatar?.getMuzzleWorldPosition) {
        this.avatar.getMuzzleWorldPosition(_fireShotOrigin, _fxMuzzle);
      } else {
        _fxMuzzle.copy(_fireShotOrigin);
      }
      this.onShotFx({ weapon: this.equipped, muzzle: _fxMuzzle, forward: _fireCamDir });
    }

    const slot = _shotPayloadPool[_shotPayloadCursor];
    _shotPayloadCursor = (_shotPayloadCursor + 1) & 7;
    slot.origin.x = _fireShotOrigin.x;
    slot.origin.y = _fireShotOrigin.y;
    slot.origin.z = _fireShotOrigin.z;
    slot.dir.x = _fireAimDir.x;
    slot.dir.y = _fireAimDir.y;
    slot.dir.z = _fireAimDir.z;
    slot.weapon = this.equipped;
    slot.cookMs = wSpec.throwable ? this.pendingCookMs || 0 : 0;
    const lock = wSpec.lockOn ? this.javelinLock : null;
    if (lock?.locked && lock.target) {
      slot.target = { x: lock.target.x, y: lock.target.y, z: lock.target.z };
      slot.lockId = lock.lockId;
      // Tras el disparo hay que volver a fijar
      lock.progress = 0;
      lock.locked = false;
    }
    this.onShootRequest?.(slot);
    slot.target = undefined;
    slot.lockId = undefined;
    return true;
  },

  /**
   * Fijado del Javelin (shared/javelinLock.js): avanza mientras se apunta con la mira a un jugador o a un punto a la
   * vista y dentro del alcance; pita mientras fija y con tono continuo al fijar. Devuelve true si está fijado.
   */
  updateJavelinLock(dt, mapData, wSpec, canShootNow) {
    if (!this.javelinLock) this.javelinLock = createJavelinLock();
    const st = this.javelinLock;
    const aiming = Boolean(canShootNow && this.aimingZoom);
    let candidate = null;
    if (aiming) {
      this.camera.updateMatrixWorld();
      this.camera.getWorldPosition(_lockCam);
      this.camera.getWorldDirection(_lockDir);
      const eyeH = this.isProne ? PLAYER_PRONE_EYE_HEIGHT : this.isCrouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
      _lockEye.set(this.x, this.y + eyeH, this.z);
      candidate = findLockCandidate(mapData, _lockCam, _lockDir, this.getLockCandidates?.() || [], wSpec.range, wSpec.minRange || 0);
      // El servidor valida desde los ojos: si desde ahí no se ve, no se puede fijar
      if (candidate) {
        const dx = candidate.x - _lockEye.x;
        const dy = candidate.y - _lockEye.y;
        const dz = candidate.z - _lockEye.z;
        const d = Math.hypot(dx, dy, dz);
        const back = Math.max(0, d - 0.6) / d;
        const near = { x: _lockEye.x + dx * back, y: _lockEye.y + dy * back, z: _lockEye.z + dz * back };
        if (d < (wSpec.minRange || 0) || !hasLineOfSight(mapData, _lockEye, near, 0.05)) candidate = null;
      }
    }
    const wasLocked = st.locked;
    stepJavelinLock(st, dt, aiming, candidate);
    const now = performance.now();
    if (aiming && st.target && this.audio?.playLockTone) {
      const every = st.locked ? 90 : 260 - 150 * st.progress;
      if (now - (this.lastLockToneAt || 0) > every || st.locked !== wasLocked) {
        this.lastLockToneAt = now;
        this.audio.playLockTone(st.locked ? 'locked' : 'seek');
      }
    }
    this.onJavelinLock?.({ aiming, progress: st.progress, locked: st.locked, lockId: st.lockId, hasTarget: Boolean(st.target) });
    return st.locked && Boolean(st.target);
  },

  /** Emplazado y con el montaje terminado (el servidor exige lo mismo para disparar). */
  isDeployReady() {
    return this.moveMode === MOVE_MODE.DEPLOYED && (this.deployTimer || 0) >= DEPLOY_CONFIG.setupSec - 1e-3;
  },

  /** Trayectoria del mortero mientras está emplazado (deployAim.js). */
  updateDeployAim(mapData, wSpec, wState, canShootNow) {
    if (!this.deployAim && this.scene) this.deployAim = new DeployAimPreview(this.scene);
    const aim = this.deployAim;
    if (!aim) return;
    if (!canShootNow || this.moveMode !== MOVE_MODE.DEPLOYED) {
      aim.hide();
      return;
    }
    if (!this.isDeployReady() || !this.avatar?.getDeployMuzzleWorldPosition?.(_deployMuzzle)) {
      aim.showLabel(`Emplazando ${wSpec.name || 'mortero'}…`);
      return;
    }
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(_deployCamDir);
    aim.update({
      from: _deployMuzzle,
      camOrigin: this.camera.position,
      camDir: _deployCamDir,
      map: mapData,
      wSpec,
      ammo: (wState?.mag || 0) + (wState?.reserve || 0)
    });
  },

  /**
   * Clic con el mortero en mano: si está emplazado suelta la granada en la boca (la mano tarda DEPLOY_CONFIG.dropSec
   * y entonces sale el disparo hacia el punto marcado); si no, recuerda cómo emplazarlo.
   */
  processDeployedFire(wSpec, wState, pressed) {
    const now = performance.now();
    const ready = this.isDeployReady();
    if (this.deployDrop) {
      if (!ready) {
        this.deployDrop = null; // lo recogió antes de soltar la granada: no sale
        return;
      }
      if (now >= this.deployDrop.at) {
        this.executeDeployedShot(wSpec, wState, this.deployDrop.target);
        this.deployDrop = null;
      }
      return;
    }
    if (!pressed) return;
    if (!ready) {
      if (now - (this.lastDeployHintAt || 0) > DEPLOY_HINT_MS) {
        this.lastDeployHintAt = now;
        this.onDeployHint?.(`Mantén el clic derecho para emplazar el ${(wSpec.name || 'mortero').toLowerCase()}`);
      }
      return;
    }
    if (this.reloading || now < (this.deployNextShotAt || 0)) return;
    if (wState.mag <= 0) {
      this.tryReload();
      return;
    }
    if (!this.deployAim?.valid) return;
    this.deployDrop = { at: now + DEPLOY_CONFIG.dropSec * 1000, target: this.deployAim.target.clone() };
    this.deployNextShotAt = now + Math.max(wSpec.fireRateMs || 0, DEPLOY_CONFIG.dropSec * 1000 + 200);
    if (this.isHealing) this.cancelClientHeal(true);
    this.avatar?.triggerFireEffect(); // la mano suelta la granada en la boca del tubo
  },

  /** Sale la granada: desde la boca del tubo hacia el punto marcado; después se saca la siguiente. */
  executeDeployedShot(wSpec, wState, target) {
    if (wState.mag <= 0) return;
    if (!this.avatar?.getDeployMuzzleWorldPosition?.(_fireShotOrigin)) return;
    wState.mag -= 1;
    _fireAimDir.set(target.x - _fireShotOrigin.x, target.y - _fireShotOrigin.y, target.z - _fireShotOrigin.z).normalize();
    const kick = (wSpec.recoil || 0.05) * WEAPON_FEEL_CONFIG.recoilVisualMult * 0.6;
    this.recoilState.targetPitch = Math.min(0.28, this.recoilState.targetPitch + kick);
    const slot = _shotPayloadPool[_shotPayloadCursor];
    _shotPayloadCursor = (_shotPayloadCursor + 1) & 7;
    slot.origin.x = _fireShotOrigin.x;
    slot.origin.y = _fireShotOrigin.y;
    slot.origin.z = _fireShotOrigin.z;
    slot.dir.x = _fireAimDir.x;
    slot.dir.y = _fireAimDir.y;
    slot.dir.z = _fireAimDir.z;
    slot.weapon = this.equipped;
    slot.cookMs = 0;
    slot.target = { x: target.x, y: target.y, z: target.z };
    this.onShootRequest?.(slot);
    slot.target = undefined;
    // Siguiente granada a la boca (recarga de su munición propia)
    if ((wState.reserve || 0) > 0) this.tryReload();
  },

  isSniperScoped() {
    return this.alive && this.state === PLAYER_STATE.GROUND && this.equipped === 'sniper' && this.aimingZoom && !this.reloading;
  }
};
