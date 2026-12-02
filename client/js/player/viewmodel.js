// client/js/player/viewmodel.js
// Arma y brazos en primera persona (viewmodel) con escena y cámara propias: balanceo, retroceso, ADS y fogonazo.
// renderViewmodel se mezcla en LocalPlayerController.prototype.

import * as THREE from 'three';
import { stepCriticallyDampedSpring, PLAYER_STATE } from '/shared/mapData.js';
import { SIGHTS } from '/shared/sights.js';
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
const _fpBox = new THREE.Box3();
const _fpHandTmp = { x: 0, y: 0, z: 0 };

// Espacio libre mínimo (m) entre la cámara del viewmodel y el punto más cercano del arma (culata): evita que el arma
// atraviese el plano cercano o tape la vista, en cadera y al apuntar
const FP_MIN_CLEARANCE_HIP = 0.1;
const FP_MIN_CLEARANCE_ADS = 0.16;
// Frecuencias (rad/s) de los resortes críticamente amortiguados de las transiciones (sin rebote ni saltos de velocidad)
const FP_OMEGA = { ads: 17, sprint: 12, slide: 14, equip: 13, reload: 14 };

// Armas de época (GLB) en primera persona: cuánto se adelanta el arma (m), altura del alza sobre el eje del cañón y
// distancia de la mira a la cámara en ADS
const FP_FORWARD = { pistol: 0.02, revolver: 0.02, smg: 0.1, shotgun: 0.18, assault_rifle: 0.16, rifle: 0.2, sniper: 0.22, lmg_m60: 0.2, hmg_m2: 0.3, rocket_launcher: 0.12, mortar_60mm: 0.1, tatuco: 0.12 };
const FP_SIGHT_ABOVE_BORE = { pistol: 0.055, revolver: 0.055 }; // armas largas: alza más alta (culata baja)
const FP_SIGHT_ABOVE_BORE_LONG = 0.09;
const FP_ADS_Z = { pistol: -0.32, revolver: -0.32, smg: -0.3, shotgun: -0.34, assault_rifle: -0.34, rifle: -0.36, sniper: -0.34 };

const smoothStep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Geometría y materiales COMPARTIDOS de la utilería (cargador de recarga) y de las miras montadas en el arma
const _propGeo = {
  mag: new THREE.BoxGeometry(0.034, 0.14, 0.07),
  tip: new THREE.BoxGeometry(0.03, 0.02, 0.064)
};
const _propMat = {
  mag: new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.5, metalness: 0.7 }),
  tip: new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.3, metalness: 0.85 })
};
const _opticGeo = {
  box: new THREE.BoxGeometry(1, 1, 1),
  tube: new THREE.CylinderGeometry(1, 1, 1, 14)
};
const _opticMat = {
  body: new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.4, metalness: 0.8 }),
  glassRed: new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.1, depthWrite: false }),
  glassBlue: new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.1, depthWrite: false }),
  lensGreen: new THREE.MeshBasicMaterial({ color: '#4ade80' })
};

/**
 * Modelo de la mira, con el origen en el centro de su ventana (la línea de mira) y mirando hacia -Z del arma
 * (el eje del cañón es +Z). Las de punto rojo/holográficas son un marco abierto (se mira A TRAVÉS de ella); las
 * ópticas son un tubo (al apuntar, el overlay de la óptica oculta el arma).
 */
function buildOptic(sight) {
  const g = new THREE.Group();
  const add = (geo, mat, sx, sy, sz, px, py, pz) => {
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(px, py, pz);
    g.add(m);
    return m;
  };
  if (sight.scope) {
    const r = sight.nightVision ? 0.026 : 0.021;
    const len = sight.nightVision ? 0.17 : 0.07 + sight.magnification * 0.035;
    const tube = add(_opticGeo.tube, _opticMat.body, r, len, r, 0, 0, 0);
    tube.rotation.x = Math.PI / 2;
    const bell = add(_opticGeo.tube, _opticMat.body, r * 1.4, 0.03, r * 1.4, 0, 0, len / 2);
    bell.rotation.x = Math.PI / 2;
    add(_opticGeo.box, _opticMat.body, 0.014, 0.05, 0.05, 0, -r - 0.012, 0);
    add(_opticGeo.box, sight.nightVision ? _opticMat.lensGreen : _opticMat.glassBlue, r * 1.5, r * 1.5, 0.004, 0, 0, len / 2 + 0.016);
  } else {
    const holo = sight.id === 'holo';
    const w = holo ? 0.05 : 0.036;
    const h = holo ? 0.04 : 0.032;
    const d = holo ? 0.07 : 0.045;
    // Marco abierto: arriba, abajo, izquierda y derecha, y base
    add(_opticGeo.box, _opticMat.body, w, 0.006, d, 0, h / 2, 0);
    add(_opticGeo.box, _opticMat.body, w, 0.006, d, 0, -h / 2, 0);
    add(_opticGeo.box, _opticMat.body, 0.006, h, d, -w / 2, 0, 0);
    add(_opticGeo.box, _opticMat.body, 0.006, h, d, w / 2, 0, 0);
    add(_opticGeo.box, _opticMat.body, 0.028, h * 0.7, 0.04, 0, -h / 2 - h * 0.35, 0);
    add(_opticGeo.box, _opticMat.glassRed, w - 0.006, h - 0.006, 0.002, 0, 0, d * 0.4);
  }
  return g;
}

// ==================== RIG VIEWMODEL EN 1RA PERSONA CON SOPORTE PARA LAS 5 ARMAS ====================
export class FirstPersonWeaponRig {
  constructor() {
    this.scene = new THREE.Scene();
    // Cámara propia del arma con plano cercano mínimo (1 cm) y lejano corto: el arma nunca se recorta al acercarse a la vista
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.01, 6);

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
    // Un resorte críticamente amortiguado por transición (value + vel)
    this._adsS = { value: 0, vel: 0 };
    this._sprintS = { value: 0, vel: 0 };
    this._slideS = { value: 0, vel: 0 };
    this._equipS = { value: 1, vel: 0 };
    this._reloadS = { value: 0, vel: 0 };
    this.reloadBlend = 0;
    this.scopeOverlay = false; // lo pone el controlador de armas cuando hay una óptica con máscara
    this.cooking = false; // explosivo con el seguro quitado
    this.throwT = 0; // progreso 0..1 del gesto de lanzar (0 = sin lanzar)
    this.sightMount = {};
    this.propMag = null;
    this.propVel = 0;
    this.propY = 0;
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
      this.setSight(k, 'iron'); // la mira es compartida: se quita antes de liberar el arma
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
    if (!instant) {
      this.equipBlend = 0;
      this._equipS.value = 0;
      this._equipS.vel = 0;
    }
    this.throwT = 0;
    this.reloadBlend = 0;
    this._reloadS.value = 0;
    this._reloadS.vel = 0;
    if (this.propMag) this.propMag.visible = false;
    this.currentWeapon = applyActiveWeaponVisibility(this.models, this.modelKeys, this.currentWeapon, key);
  }

  addMouseSway(dx, dy) {
    this.swayX = Math.max(-0.04, Math.min(0.04, this.swayX - dx * 0.00014));
    this.swayY = Math.max(-0.035, Math.min(0.035, this.swayY + dy * 0.00014));
  }

  triggerFire(weaponId) {
    if (weaponId === 'throwable') {
      this.throwT = 0.0001; // gesto de lanzar propio (ver update): por la derecha, nunca tapa el centro
      return;
    }
    if (weaponId === 'fists') {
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

  /**
   * Distancia libre entre la cámara y la culata en cadera y al apuntar. Se calcula UNA vez por modelo, la primera vez
   * que se muestra (así el modelo ya está cargado) a partir de su caja envolvente, y desplaza el arma hacia delante
   * lo justo para que ninguna variante atraviese el plano cercano ni tape el centro de la vista.
   */
  solveClearance(holder) {
    const ud = holder.userData;
    if (ud.clearanceDone) return;
    ud.clearanceDone = true;
    ud.zShiftHip = 0;
    ud.zShiftAds = 0;
    const mesh = ud.weaponMesh;
    if (!mesh || this.models.fists === holder || this.models.throwable === holder) return;
    holder.updateMatrixWorld(true);
    _fpBox.setFromObject(holder);
    if (!Number.isFinite(_fpBox.max.z)) return;
    const rear = _fpBox.max.z; // punto del arma más cercano a la cámara (en el espacio del pivote del arma)
    const hip = ud.hipPos ? ud.hipPos.z : -0.44;
    const ads = ud.adsPos ? ud.adsPos.z : -0.35;
    ud.zShiftHip = Math.max(0, hip + rear - -FP_MIN_CLEARANCE_HIP);
    ud.zShiftAds = Math.max(0, ads + rear - -FP_MIN_CLEARANCE_ADS);
  }

  /** Monta (o quita) el modelo de la mira en el arma indicada: solo cambia al cambiar de mira. */
  setSight(weaponId, sightId) {
    const cur = this.sightMount[weaponId];
    if ((cur?.id ?? 'iron') === sightId) return;
    const holder = this.models[weaponId];
    const mesh = holder?.userData.weaponMesh;
    if (cur) {
      cur.obj.removeFromParent();
      delete this.sightMount[weaponId];
    }
    if (!mesh || sightId === 'iron' || !holder.userData.adsPos) return;
    const obj = buildOptic(SIGHTS[sightId]);
    // La óptica se centra en la línea de mira (la misma altura a la que se alinea el arma al apuntar)
    const sc = mesh.scale.x || 1;
    obj.scale.setScalar(1 / sc);
    obj.position.set(0, -holder.userData.adsPos.y / sc, 0.02 / sc);
    mesh.add(obj);
    this.sightMount[weaponId] = { id: sightId, obj };
  }

  /** Cargador de utilería que sale del arma en la recarga (se crea al primer uso y se reutiliza). */
  getPropMag() {
    if (!this.propMag) {
      this.propMag = new THREE.Group();
      const body = new THREE.Mesh(_propGeo.mag, _propMat.mag);
      const tip = new THREE.Mesh(_propGeo.tip, _propMat.tip);
      tip.position.y = 0.07;
      this.propMag.add(body, tip);
      this.propMag.visible = false;
    }
    return this.propMag;
  }

  update(dt, info) {
    // Tras la máscara de una óptica el arma no se dibuja (el overlay ya la tapa); punto rojo/holográfica/hierro la muestran
    this.pivot.visible = info.visible && info.state === PLAYER_STATE.GROUND && !this.scopeOverlay;
    if (!this.pivot.visible) {
      this.flashLight.intensity = 0;
      return;
    }

    const holder = this.models[this.currentWeapon];
    if (holder) this.solveClearance(holder);

    const isThrowable = this.currentWeapon === 'throwable';
    const canAds = info.aimingZoom && this.currentWeapon !== 'fists' && !isThrowable && !info.reloading;
    const canSprint = info.sprinting && info.moving && info.onGround && !info.isSliding && !canAds && !info.reloading;

    // Transiciones con resortes críticamente amortiguados: cambian de velocidad con suavidad, sin saltos ni rebote
    this.adsBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._adsS, canAds ? 1 : 0, FP_OMEGA.ads, dt)));
    this.sprintBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._sprintS, canSprint ? 1 : 0, FP_OMEGA.sprint, dt)));
    this.slideBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._slideS, info.isSliding ? 1 : 0, FP_OMEGA.slide, dt)));
    this.equipBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._equipS, 1, FP_OMEGA.equip, dt)));
    this.reloadBlend = Math.min(1, Math.max(0, stepCriticallyDampedSpring(this._reloadS, info.reloading && this.currentWeapon !== 'fists' ? 1 : 0, FP_OMEGA.reload, dt)));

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

    const customHip = holder?.userData.hipPos;
    if (customHip) _fpHipPos.copy(customHip);
    const eraAds = holder?.userData.adsPos;
    if (eraAds) _fpAdsPos.copy(eraAds);
    // Despeje de la culata respecto a la cámara (ver solveClearance)
    _fpHipPos.z -= holder?.userData.zShiftHip || 0;
    _fpAdsPos.z -= holder?.userData.zShiftAds || 0;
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
        // El machete corta hacia dentro pero sin cruzar el centro de la pantalla
        const arc = Math.sin(this.meleeProgress * Math.PI);
        _fpPos.x -= arc * 0.12;
        _fpPos.z -= arc * 0.15;
        rotX -= arc * 0.85;
        rotY += arc * 0.5;
      }
    }

    // Explosivo: con el seguro quitado se sostiene arriba a la derecha; al lanzar el brazo se echa atrás y avanza HACIA
    // LA DERECHA y arriba (nunca por el centro), la granada sale de la mano y el brazo baja antes de volver a subir
    let grenadeHidden = false;
    if (isThrowable) {
      if (this.cooking && this.throwT === 0) {
        _fpPos.y += 0.03;
        _fpPos.z += 0.04;
        _fpPos.x += Math.sin(this.bobTime * 3.1) * 0.002; // pulso leve de la mano
      }
      if (this.throwT > 0) {
        this.throwT += dt * 2.4; // ~0.42 s en total
        const t = this.throwT;
        if (t >= 1) {
          this.throwT = 0;
          this._equipS.value = 0; // la siguiente granada sube desde abajo
          this._equipS.vel = 0;
        } else {
          const wind = smoothStep(0, 0.3, t); // brazo atrás y abajo
          const fling = smoothStep(0.3, 0.55, t); // lanzamiento
          const drop = smoothStep(0.55, 0.9, t); // brazo baja fuera de la vista
          _fpPos.x += wind * 0.05 + fling * 0.04;
          _fpPos.y += wind * -0.04 + fling * 0.1 - drop * 0.3;
          _fpPos.z += wind * 0.09 - fling * 0.22;
          rotX += wind * 0.5 - fling * 1.1;
          rotY += wind * 0.1 + fling * 0.15;
          grenadeHidden = t > 0.5; // la granada ya salió de la mano
        }
      }
    }

    const wMesh = holder?.userData.weaponMesh;
    let reloadHand = null;
    const prop = this.reloadBlend > 0.001 && wMesh ? this.getPropMag() : this.propMag;
    if (wMesh) {
      wMesh.visible = !grenadeHidden;
      const slide = wMesh.userData.slideGroup;
      const mag = wMesh.userData.magGroup;
      const flash = wMesh.userData.muzzleFlash;
      const fg = wMesh.userData.forendGripPos;
      const blend = this.reloadBlend;
      if (this.currentWeapon !== 'fists' && blend > 0.001) {
        // Recarga por fases (reloadMotion.js), sincronizada con el tiempo real de recarga del arma. Al empezar y al
        // acabar (o al cancelar cambiando de arma) todo se mezcla con `blend` para que no haya saltos
        const p = info.reloading ? Math.min(1, Math.max(0, info.reloadProgress)) : this.lastReloadP || 0;
        this.lastReloadP = p;
        const rs = sampleReloadMotion(this.currentWeapon, p, fg || _fpZero, wMesh.userData.muzzleTip?.position, this.reloadSample);
        rotZ += rs.tiltZ * blend;
        rotX += rs.tiltX * blend;
        _fpPos.y += (-rs.drop + rs.jolt) * blend;
        if (fg) {
          _fpHandTmp.x = fg.x + (rs.hand.x - fg.x) * blend;
          _fpHandTmp.y = fg.y + (rs.hand.y - fg.y) * blend;
          _fpHandTmp.z = fg.z + (rs.hand.z - fg.z) * blend;
          reloadHand = _fpHandTmp;
        } else {
          reloadHand = rs.hand;
        }
        // Armas procedurales v1 con cargador separado: además se mueve la pieza
        if (mag) {
          const out = p > 0.3 && p < 0.62 ? Math.sin(((p - 0.3) / 0.32) * Math.PI) : 0;
          if (wMesh.userData.isRevolver) mag.position.x = out * 0.036;
          else mag.position.y = -out * 0.14;
        }
        this.updateReloadProp(prop, wMesh, rs, p, dt, Boolean(mag));
      } else {
        if (prop) prop.visible = false;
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
    this.solveArms(wMesh, reloadHand, info, grenadeHidden);
  }

  /**
   * Cargador de utilería en la mano durante la recarga (sirve para todos los modelos, tengan o no cargador propio):
   * 0.30-0.44 el cargador viejo sale con la mano y baja; 0.44-0.52 cae (se suelta); 0.50-0.62 el nuevo sube con la
   * mano hasta el arma; después desaparece (ya está dentro). En la escopeta es una cartuchera que sube en cada ciclo.
   */
  updateReloadProp(prop, wMesh, rs, p, dt, hasOwnMag) {
    if (!prop) return;
    const shotgun = this.currentWeapon === 'shotgun';
    let show = false;
    if (shotgun) {
      show = rs.shellInHand;
    } else if (!hasOwnMag) {
      show = (p >= 0.3 && p < 0.44) || (p >= 0.5 && p < 0.64);
    }
    // Cargador viejo soltado: cae por gravedad un instante
    const falling = !shotgun && !hasOwnMag && p >= 0.44 && p < 0.5;
    if (!show && !falling) {
      prop.visible = false;
      this.propVel = 0;
      this.propY = 0;
      return;
    }
    if (prop.parent !== wMesh) wMesh.add(prop);
    prop.visible = true;
    if (falling) {
      this.propVel += 9.8 * dt;
      this.propY -= this.propVel * dt;
    } else {
      this.propVel = 0;
      this.propY = 0;
    }
    const h = rs.hand;
    prop.position.set(h.x, h.y - 0.05 + this.propY, h.z + (shotgun ? -0.01 : 0));
    prop.rotation.set(shotgun ? Math.PI / 2 : 0, 0, 0);
    const sc = shotgun ? 0.55 : 1;
    prop.scale.set(sc, sc * (shotgun ? 0.6 : 1), sc);
  }

  // Manos del soldado sobre el arma: derecha en la empuñadura; izquierda en el guardamanos o siguiendo la recarga
  solveArms(wMesh, reloadHand, info, grenadeHidden = false) {
    const arms = this.arms;
    if (!arms) return;
    arms.root.visible = this.pivot.visible && !info.isHealing && !grenadeHidden;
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
