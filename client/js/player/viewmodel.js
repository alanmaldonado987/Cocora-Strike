// client/js/player/viewmodel.js
// Arma y brazos en primera persona (viewmodel) con escena y cámara propias: balanceo, retroceso, ADS y fogonazo.
// renderViewmodel se mezcla en LocalPlayerController.prototype.

import * as THREE from 'three';
import { damp, PLAYER_STATE } from '/shared/mapData.js';
import { applyActiveWeaponVisibility } from './avatarPerf.js';
import { isSharedArmasV1Geometry } from '/Modelos%203D/armasV1.js';
import { DEFAULT_WEAPON_SKINS } from '/shared/weaponVariants.js';
import { WEAPON_IDS } from '/shared/weapons.js';
import { createWeaponVariantMesh, disposeWeaponMesh } from './weaponVariants.js';
import { createFirstPersonArms } from './soldierAvatar.js';
import { solveTwoBoneIK } from './boneIK.js';
import { sampleReloadMotion, createReloadSample } from './reloadMotion.js';

// Vectores temporales reutilizables a nivel de módulo (CERO new THREE.Vector3 en animate / updateCamera / disparos)
const _fpHipPos = new THREE.Vector3();
const _fpAdsPos = new THREE.Vector3();
const _fpPos = new THREE.Vector3();
const _fpTarget = new THREE.Vector3();
const _fpQuat = new THREE.Quaternion();
const _fpZero = new THREE.Vector3(0, -0.05, 0.3);

// Armas de época (GLB) en primera persona: cuánto se adelanta el arma (m), altura del alza sobre el eje del cañón y
// distancia de la mira a la cámara en ADS
const FP_FORWARD = { pistol: 0.02, revolver: 0.02, smg: 0.1, shotgun: 0.18, assault_rifle: 0.16, rifle: 0.2, sniper: 0.22, lmg_m60: 0.2, hmg_m2: 0.3, rocket_launcher: 0.12, mortar_60mm: 0.1, tatuco: 0.12 };
const FP_SIGHT_ABOVE_BORE = { pistol: 0.055, revolver: 0.055 }; // armas largas: alza más alta (culata baja)
const FP_SIGHT_ABOVE_BORE_LONG = 0.09;
const FP_ADS_Z = { pistol: -0.32, revolver: -0.32, smg: -0.3, shotgun: -0.34, assault_rifle: -0.34, rifle: -0.36, sniper: -0.34 };

// ==================== RIG VIEWMODEL EN 1RA PERSONA CON SOPORTE PARA LAS 5 ARMAS ====================
export class FirstPersonWeaponRig {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.04, 10);

    this.scene.add(new THREE.HemisphereLight('#eef8ff', '#3a5a40', 1.05));
    const keyLight = new THREE.DirectionalLight('#fff5db', 1.45);
    keyLight.position.set(2.2, 3.8, 2.5);
    this.scene.add(keyLight);

    this.flashLight = new THREE.PointLight('#ffb366', 0, 3.2);
    this.flashLight.position.set(0.2, -0.1, -0.8);
    this.scene.add(this.flashLight);

    this.pivot = new THREE.Group();
    this.scene.add(this.camera);
    this.camera.add(this.pivot);

    this.skins = { ...DEFAULT_WEAPON_SKINS };
    this.models = {};
    for (const id of WEAPON_IDS) {
      this.models[id] = this.buildArmedRig(id, this.skins[id]);
    }
    // Brazos y manos del soldado (los mismos de la tercera persona), colocados sobre el arma por IK
    this.arms = createFirstPersonArms();
    if (this.arms) this.camera.add(this.arms.root);
    this.reloadSample = createReloadSample();
    this.modelKeys = Object.keys(this.models);
    for (let i = 0; i < this.modelKeys.length; i++) {
      const k = this.modelKeys[i];
      const m = this.models[k];
      m.visible = k === 'fists';
      this.pivot.add(m);
    }

    this.currentWeapon = 'fists';
    this.adsBlend = 0;
    this.sprintBlend = 0;
    this.slideBlend = 0;
    this.equipBlend = 1;
    this.swayX = 0;
    this.swayY = 0;
    this.bobTime = 0;
    this.recoilZ = 0;
    this.recoilPitch = 0;
    this.meleeProgress = 0;
    this.flashTimer = 0;
    this.setWeapon('fists', true);
  }

  buildArmedRig(weaponId, variantId) {
    const holder = new THREE.Group();
    // Arma con la apariencia elegida por el jugador (la misma que ven los demás en tercera persona)
    const weapon = createWeaponVariantMesh(weaponId, variantId);
    weapon.rotation.y = Math.PI;
    holder.add(weapon);
    const normalized = Boolean(weapon.userData.isNormalizedModel);
    if (!normalized) weapon.scale.setScalar(1.15); // armas procedurales v1: escala histórica de primera persona
    if (normalized && weaponId === 'fists' && weapon.userData.muzzleTip) {
      // Armas blancas: hoja un poco hacia arriba para que se vea entera en la esquina inferior derecha
      // (orden XYZ: tras el giro de 180° la inclinación positiva levanta la punta)
      weapon.rotation.set(0.95, Math.PI - 0.35, 0);
      holder.userData.hipPos = new THREE.Vector3(0.2, -0.2, -0.36);
    }
    if (normalized && weaponId === 'throwable') {
      // Explosivo en la mano derecha, abajo a la derecha (sin mira: se lanza en arco)
      weapon.rotation.set(0.4, Math.PI - 0.5, 0);
      holder.userData.hipPos = new THREE.Vector3(0.2, -0.17, -0.36);
    } else if (normalized && weaponId !== 'fists') {
      // El origen está en la empuñadura: se adelanta el arma para que la culata no invada la cámara y en ADS la
      // línea de mira (eje del cañón + alza) queda exactamente en el centro de la pantalla
      const fwd = FP_FORWARD[weaponId] ?? 0.12;
      weapon.position.z = -fwd;
      const sightY = weapon.userData.muzzleTip.position.y + (FP_SIGHT_ABOVE_BORE[weaponId] ?? FP_SIGHT_ABOVE_BORE_LONG);
      holder.userData.adsPos = new THREE.Vector3(0, -sightY, FP_ADS_Z[weaponId] ?? -0.24);
    }
    holder.userData.weaponMesh = weapon;
    return holder;
  }

  /** Cambia la apariencia de las armas de primera persona (solo reconstruye las ranuras que cambiaron). */
  setWeaponSkins(skins) {
    for (const k of this.modelKeys) {
      if (this.skins[k] === skins?.[k]) continue;
      const old = this.models[k];
      disposeWeaponMesh(old.userData.weaponMesh, isSharedArmasV1Geometry);
      old.removeFromParent();
      const fresh = this.buildArmedRig(k, skins?.[k]);
      fresh.visible = k === this.currentWeapon;
      this.models[k] = fresh;
      this.pivot.add(fresh);
    }
    this.skins = { ...DEFAULT_WEAPON_SKINS, ...(skins || {}) };
  }

  setShirtColor(hex) {
    this.arms?.setTint(hex);
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setWeapon(weaponId, instant = false) {
    const key = this.models[weaponId] ? weaponId : 'fists';
    if (this.currentWeapon === key) return;
    if (!instant) this.equipBlend = 0;
    this.currentWeapon = applyActiveWeaponVisibility(this.models, this.modelKeys, this.currentWeapon, key);
  }

  addMouseSway(dx, dy) {
    this.swayX = Math.max(-0.04, Math.min(0.04, this.swayX - dx * 0.00014));
    this.swayY = Math.max(-0.035, Math.min(0.035, this.swayY + dy * 0.00014));
  }

  triggerFire(weaponId) {
    if (weaponId === 'fists' || weaponId === 'throwable') {
      // Puñal o lanzamiento: el mismo gesto de brazo hacia delante
      this.meleeProgress = 0.001;
      return;
    }
    const recoilScale =
      weaponId === 'shotgun' || weaponId === 'sniper'
        ? 0.085
        : weaponId === 'revolver'
        ? 0.068
        : weaponId === 'smg'
        ? 0.032
        : weaponId === 'assault_rifle'
        ? 0.042
        : 0.05;
    this.recoilZ = Math.min(0.12, this.recoilZ + recoilScale);
    this.recoilPitch = Math.min(0.22, this.recoilPitch + recoilScale * 1.1);
    this.flashTimer = 0.035; // uno o dos fotogramas, como un fogonazo real
    this.flashJitter = 0.75 + Math.random() * 0.5;
  }

  update(dt, info) {
    // Ocultar modelo 3D cuando está en mira telescópica completa de francotirador
    const sniperScoped = this.currentWeapon === 'sniper' && info.aimingZoom && !info.reloading;
    this.pivot.visible = info.visible && info.state === PLAYER_STATE.GROUND && !sniperScoped;
    if (!this.pivot.visible) {
      this.flashLight.intensity = 0;
      return;
    }

    this.equipBlend = Math.min(1, this.equipBlend + dt * 4.5);
    const canAds = info.aimingZoom && this.currentWeapon !== 'fists' && this.currentWeapon !== 'throwable' && !info.reloading;
    const canSprint = info.sprinting && info.moving && info.onGround && !info.isSliding && !canAds && !info.reloading;

    this.adsBlend = damp(this.adsBlend, canAds ? 1 : 0, 15, dt);
    this.sprintBlend = damp(this.sprintBlend, canSprint ? 1 : 0, 11, dt);
    this.slideBlend = damp(this.slideBlend, info.isSliding ? 1 : 0, 14, dt);

    const freq = info.moving && info.onGround && !info.isSliding ? (info.sprinting ? 12.5 : 8.5) : 1.9;
    this.bobTime += dt * freq;
    const bobAmp = info.moving && info.onGround && !info.isSliding ? (info.sprinting ? 1 : 0.55) : 0.08;
    const bobX = Math.cos(this.bobTime * 0.5) * 0.014 * bobAmp * (1 - this.adsBlend * 0.8);
    const bobY = Math.abs(Math.sin(this.bobTime * 0.5)) * -0.013 * bobAmp * (1 - this.adsBlend * 0.8);

    this.swayX *= Math.exp(-12 * dt);
    this.swayY *= Math.exp(-12 * dt);
    this.recoilZ *= Math.exp(-16 * dt);
    this.recoilPitch *= Math.exp(-14 * dt);

    // Posición ADS despejada sin asignaciones new THREE.Vector3 por fotograma
    _fpHipPos.set(0.24, -0.21, -0.44);
    _fpAdsPos.set(0.095, -0.172, -0.35);
    if (this.currentWeapon === 'fists') {
      _fpHipPos.set(0.28, -0.22, -0.42);
      _fpAdsPos.copy(_fpHipPos);
    } else if (this.currentWeapon === 'pistol' || this.currentWeapon === 'revolver') {
      _fpHipPos.set(0.21, -0.18, -0.38);
      _fpAdsPos.set(0.075, -0.152, -0.32);
    } else if (this.currentWeapon === 'assault_rifle') {
      _fpHipPos.set(0.23, -0.205, -0.43);
      _fpAdsPos.set(0.085, -0.178, -0.34);
    }

    const customHip = this.models[this.currentWeapon]?.userData.hipPos;
    if (customHip) _fpHipPos.copy(customHip);
    const eraAds = this.models[this.currentWeapon]?.userData.adsPos;
    if (eraAds) _fpAdsPos.copy(eraAds);
    _fpPos.copy(_fpHipPos).lerp(_fpAdsPos, this.adsBlend);
    _fpPos.x += bobX + this.swayX - this.sprintBlend * 0.07;
    _fpPos.y += bobY + this.swayY - this.sprintBlend * 0.04 - (1 - this.equipBlend) * 0.22 - (info.isHealing ? 0.18 : 0);
    _fpPos.z += this.recoilZ + this.sprintBlend * 0.05;

    let rotX = this.recoilPitch + this.swayY * 1.4 - (info.isHealing ? 0.35 : 0);
    let rotY = -0.035 * (1 - this.adsBlend) + this.sprintBlend * 0.45 + this.swayX * 1.5;
    let rotZ = -this.slideBlend * 0.25 * (1 - this.adsBlend * 0.6) + this.sprintBlend * 0.22 - this.swayX * 1.6;

    if (this.meleeProgress > 0) {
      this.meleeProgress += dt * 3.8;
      if (this.meleeProgress >= 1) this.meleeProgress = 0;
      else {
        const arc = Math.sin(this.meleeProgress * Math.PI);
        _fpPos.x -= arc * 0.22;
        _fpPos.z -= arc * 0.15;
        rotX -= arc * 0.85;
        rotY += arc * 0.72;
      }
    }

    const wMesh = this.models[this.currentWeapon]?.userData.weaponMesh;
    let reloadHand = null;
    if (wMesh) {
      const slide = wMesh.userData.slideGroup;
      const mag = wMesh.userData.magGroup;
      const flash = wMesh.userData.muzzleFlash;
      const fg = wMesh.userData.forendGripPos;
      if (info.reloading && this.currentWeapon !== 'fists') {
        // Recarga por fases (reloadMotion.js), sincronizada con el tiempo real de recarga del arma
        const p = Math.min(1, Math.max(0, info.reloadProgress));
        const rs = sampleReloadMotion(this.currentWeapon, p, fg || _fpZero, wMesh.userData.muzzleTip?.position, this.reloadSample);
        rotZ += rs.tiltZ;
        rotX += rs.tiltX;
        _fpPos.y += -rs.drop + rs.jolt;
        reloadHand = rs.hand;
        // Armas procedurales v1 con cargador separado: además se mueve la pieza
        if (mag) {
          const out = p > 0.3 && p < 0.62 ? Math.sin(((p - 0.3) / 0.32) * Math.PI) : 0;
          if (wMesh.userData.isRevolver) mag.position.x = out * 0.036;
          else mag.position.y = -out * 0.14;
        }
      } else {
        if (mag) {
          mag.position.x = 0;
          mag.position.y = 0;
        }
        if (slide && !wMesh.userData.isRevolver) slide.position.z = -this.recoilZ * 1.1;
      }

      if (this.flashTimer > 0) {
        this.flashTimer -= dt;
        if (flash) {
          if (!flash.visible) {
            flash.userData.baseScale ??= flash.scale.x;
            flash.scale.setScalar(flash.userData.baseScale * (this.flashJitter || 1));
            flash.rotation.z = Math.random() * Math.PI * 2;
          }
          flash.visible = true;
        }
        this.flashLight.intensity = 2.2;
      } else {
        if (flash) flash.visible = false;
        this.flashLight.intensity = 0;
      }
    }

    this.pivot.position.copy(_fpPos);
    this.pivot.rotation.set(rotX, rotY, rotZ);
    this.solveArms(wMesh, reloadHand, info);
  }

  // Manos del soldado sobre el arma: derecha en la empuñadura; izquierda en el guardamanos o siguiendo la recarga
  solveArms(wMesh, reloadHand, info) {
    const arms = this.arms;
    if (!arms) return;
    arms.root.visible = this.pivot.visible && !info.isHealing;
    if (!arms.root.visible || !wMesh) return;
    this.camera.updateMatrixWorld(true);
    arms.resetPose();
    const b = arms.bones;
    // La muñeca queda un poco detrás y debajo del punto de agarre (la palma envuelve la empuñadura)
    _fpTarget.set(0, -0.02, -0.075);
    wMesh.localToWorld(_fpTarget);
    solveTwoBoneIK(b.get('RightArm'), b.get('RightForeArm'), arms.rightHand, _fpTarget, 1);
    const fg = wMesh.userData.forendGripPos;
    if (this.currentWeapon === 'fists' || !fg) {
      // Mano libre: abajo a la izquierda, fuera del encuadre
      _fpTarget.set(-0.3, -0.5, -0.2);
      this.camera.localToWorld(_fpTarget);
    } else {
      const h = reloadHand || fg;
      _fpTarget.set(h.x - 0.02, h.y - 0.035, h.z - 0.05);
      wMesh.localToWorld(_fpTarget);
    }
    solveTwoBoneIK(b.get('LeftArm'), b.get('LeftForeArm'), arms.leftHand, _fpTarget, 1);
    // Palmas orientadas como en la guardia de apuntado respecto al arma (no con los dedos hacia arriba)
    arms.alignHands(wMesh.getWorldQuaternion(_fpQuat), this.currentWeapon !== 'fists' && !reloadHand);
    arms.setGrip?.(this.currentWeapon === 'fists' ? 'fist' : this.currentWeapon === 'throwable' ? 'cup' : 'handle', fg && this.currentWeapon !== 'fists' && !reloadHand ? 'forend' : 'relaxed');
  }

  render(renderer) {
    if (!this.pivot.visible) return;
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = prevAutoClear;
  }
}

export const viewmodelMethods = {
  renderViewmodel(renderer) {
    // Nadando el arma va guardada: no se dibuja en primera persona
    if (this.cameraMode === 'first' && this.state !== PLAYER_STATE.PLANE && !this.isSwimming) {
      this.fpRig.render(renderer);
    }
  }
};
