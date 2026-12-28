// client/js/player/fpArms.js
// Brazos del pack sin arma (client/assets/models/fp/arms.glb: los del subfusil de DJMaesen, CC BY 4.0, ver
// client/assets/models/CREDITOS.md) para las armas sin pack propio: ametralladoras, lanzacohetes, Javelin, mortero y
// tatuco cargados, explosivos lanzables y curarse. Así todas las armas se ven con las mismas manos (guantes negros y
// dedos completos) que las de los packs.
//
// Se cargan una vez (en la precarga del lobby, viewmodel.preloadPacks, o la primera vez que hacen falta) y se manejan
// por código desde viewmodel.js:
//  - Pose de reposo = el quieto del subfusil del pack (mano derecha en la empuñadura, izquierda en el cargador), en el
//    espacio del rig (metros, la cámara del animador en el origen mirando a -Z). packs.json "arms.weapon" trae el marco
//    del arma quitada: de ahí sale cómo agarra cada mano (giro de la muñeca respecto al arma y centro del puño).
//  - Arma nuestra en la mano derecha: el viewmodel cuelga los brazos de su cámara de forma que, con el arma en cadera,
//    el centro del puño derecho caiga en la empuñadura medida del arma (PACK_ARMS_VIEW.grip) con el arma orientada como
//    la del pack: el brazo derecho queda en la pose del animador (sin muñecas torcidas). Los brazos se trasladan con el
//    arma (también al apuntar) y las manos la siguen por IK de dos huesos en lo demás (balanceo, retroceso, recargas,
//    lanzar), con el giro de cada muñeca del pack respecto al arma.
//  - Mano izquierda por IK al punto de apoyo (guardamanos, empuñadura delantera...) o a donde la lleve el clip por
//    código (fpArmsClips.js); los dedos, con las poses de fpGripPoses.js (suavizadas al cambiar).
// La misma interfaz que los brazos del soldado (soldierAvatar.createFirstPersonArms) en lo que usa viewmodel.js:
// bones ('RightArm', 'RightForeArm', 'RightHand', 'RightShoulder' y los de la izquierda), rightHand, leftHand,
// palmR/palmL (centro del puño en el espacio del hueso de la mano), rightHandRel, handAxes, setGrip, resetPose,
// setHandWorldQuat, setTint.

import * as THREE from 'three';
import { FINGER_BONES, GRIP_POSES, gripPoseName, stepPose } from './fpGripPoses.js';
import { armMaterial, loadMeta, loadFpGltf } from './fpPackRig.js';

/**
 * Armas nuestras con los brazos del pack (medidas en el espacio del arma: +Z hacia la boca, +Y arriba, m):
 *  - grip: centro de la empuñadura donde cierra la mano derecha (vista lateral del modelo, fp_task4/modelos).
 *  - support: donde apoya la mano izquierda (centro de su puño) y `left` su agarre; `leftTurn` = giro extra de esa
 *    muñeca [x, y, z] (rad, ejes del arma) sobre el del pack (la izquierda del pack sostiene el cargador del subfusil).
 *  - right: agarre de la derecha y `rightTurn` el giro extra de su muñeca (mortero y tatuco: tubo cruzado). weaponRot: giro del arma en la mano [x, y, z] (rad) respecto a la del pack.
 *  - hip: ajuste del encuadre en cadera [x, y, z] (m, espacio de la cámara) sobre el del pack; hipRot [cabeceo,
 *    guiñada, alabeo] (se deshace al apuntar).
 */
export const PACK_ARMS_VIEW = Object.freeze({
  // M249: empuñadura de pistola y guardamanos bajo el cañón, delante de la caja de cinta
  lmg_m60: Object.freeze({ grip: [0, -0.035, 0.005], support: [0, 0.05, 0.4], right: 'rifle', left: 'handguard', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [0, -0.01, -0.04], hipRot: [0, 0, 0] }),
  // M2 .50 cargada (solo dispara emplazada, en tercera persona): llevada baja delante del pecho y girada hacia el centro
  // (tarea 18: más arriba el hombro derecho estirado entraba en la vista como una mancha negra)
  hmg_m2: Object.freeze({ grip: [0, -0.1, 0.09], support: [0, -0.02, 0.5], right: 'rifle', left: 'handguard', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [0.08, -0.04, 0.0], hipRot: [-0.41, 0.24, -0.15] }),
  // RPG-7: empuñadura trasera y delantera vertical; al hombro
  rocket_launcher: Object.freeze({ grip: [0, -0.055, 0.0], support: [0, -0.06, 0.18], right: 'rifle', left: 'tube', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [-0.03, 0.07, 0.0], hipRot: [0, 0, 0] }),
  // Javelin: asa bajo el tubo y la izquierda bajo el tubo delante
  javelin: Object.freeze({ grip: [0, -0.12, -0.04], support: [0, -0.075, 0.32], right: 'rifle', left: 'handguard', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [-0.04, -0.04, -0.3], hipRot: [0, 0, 0] }),
  // Armas nuevas (Meshy, diciembre de 2026; medidas sobre su vista lateral con rejilla). Recortada: puño en la
  // empuñadura curva y la izquierda en la madera bajo los cañones. Pistolas: la izquierda envuelve a la derecha por
  // debajo (la de ráfagas, en su empuñadura delantera plegable). Fusiles y escopeta de tambor: guardamanos
  sawed_off: Object.freeze({ grip: [0, -0.053, 0], support: [0, 0.024, 0.312], right: 'pistol', left: 'handguard', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [-0.02, 0.03, 0.12], hipRot: [0, 0, 0] }),
  burst_pistol: Object.freeze({ grip: [0, 0.05, -0.0045], support: [0, 0.0195, 0.238], right: 'pistol', left: 'rifle', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [-0.02, 0.03, 0.12], hipRot: [0, 0, 0] }),
  rapid_pistol: Object.freeze({ grip: [0, 0.024, 0.0085], support: [0.026, -0.0025, 0.015], right: 'pistol', left: 'pistol', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [-0.02, 0.05, 0.12], hipRot: [0, 0, 0] }),
  burst_rifle: Object.freeze({ grip: [0, -0.028, -0.003], support: [0, 0.04, 0.21], right: 'rifle', left: 'handguard', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [-0.01, 0.015, 0.04], hipRot: [0, -0.08, 0] }),
  battle_rifle: Object.freeze({ grip: [0, -0.005, -0.01], support: [0, 0.04, 0.36], right: 'rifle', left: 'handguard', leftTurn: [0, 0, 0], rightTurn: [0.6, 0, 0], weaponRot: [0, 0, 0], hip: [0.03, 0.02, 0.14], hipRot: [0, -0.06, 0] }),
  drum_shotgun: Object.freeze({ grip: [0, -0.039, 0.033], support: [0, 0.025, 0.4], right: 'rifle', left: 'handguard', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [0, 0, 0], hipRot: [0, 0, 0] }),
  heavy_sniper: Object.freeze({ grip: [0, -0.05, -0.01], support: [0, -0.015, 0.26], right: 'rifle', left: 'handguard', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [0, 0, 0], hipRot: [0, 0, 0] }),
  // (el tubo va a lo largo del eje X del modelo, cruzado delante: una mano en cada extremo, lejos del soporte del
  // centro, rodeándolo por debajo; centros del tubo medidos con rayos, armas-cc0-analisis/fp_task4/fix1/modelos)
  // Explosivos: en el puño derecho por su centro
  throwable: Object.freeze({ grip: [0, 0.05, 0], support: null, right: 'grenade', left: 'relaxed', leftTurn: [0, 0, 0], rightTurn: [0, 0, 0], weaponRot: [0, 0, 0], hip: [0, 0, 0], hipRot: [0, 0, 0] })
});

/**
 * Cómo se sostiene cada explosivo (tarea 17), sobre PACK_ARMS_VIEW.throwable: según su forma, tamaño y peso. Medidas en
 * el espacio del modelo (+Y arriba, +Z hacia delante, origen abajo; weaponVariants: frag 10 cm, aturdidora 13, humo
 * 15, tubo 25 con la mecha, molotov 24, C4 22 × 7 × 11 tumbado, Claymore 22 de ancho):
 *  - grip / right / rightTurn / weaponRot / hip: como en PACK_ARMS_VIEW (la derecha cierra su puño en grip). Ojo: en el
 *    marco del arma del pack el +X del modelo queda a la IZQUIERDA de la cámara (el +Z, la cara, hacia delante).
 *  - support: dónde va el puño izquierdo al sostenerlo con las dos manos (null: la izquierda abajo o en la anilla);
 *    left: su agarre; leftDir / leftPalm: hacia dónde apuntan sus dedos y su palma (espacio de la cámara).
 *  - weight (kg aprox.): inercia del balanceo (más pesado, más lento en seguir la mirada y en asentarse).
 *  - twoHanded: también en reposo con las dos manos (la Claymore va siempre delante, cogida por los bordes).
 * Granada: palma envolviéndola con la cuchara bajo los dedos (la anilla queda para la izquierda); aturdidora y humo:
 * cilindro en el puño; tubo: en el puño con la mecha arriba; molotov: por el cuello, el trapo encendido a la vista; C4:
 * el bloque plano en la palma con los dedos por los lados; Claymore: por los bordes con las dos manos, la cara convexa
 * («FRONT TOWARD ENEMY») hacia fuera.
 */
const HOLD_BASE = Object.freeze({ support: null, left: 'relaxed', leftDir: null, leftPalm: null, weight: 0.4, twoHanded: false });
export const THROWABLE_HOLDS = Object.freeze({
  'v2:granada-fragmentacion': Object.freeze({ grip: [0, 0.045, -0.004], right: 'grenade', weight: 0.4 }),
  'v2:granada-aturdidora': Object.freeze({ grip: [0, 0.058, 0], right: 'grenade', weight: 0.45 }),
  'v2:granada-humo': Object.freeze({ grip: [0, 0.066, 0], right: 'grenade', weight: 0.55 }),
  'v2:bomba-tubo': Object.freeze({ grip: [0, 0.085, 0], right: 'fist', weight: 0.9 }),
  'v2:molotov': Object.freeze({ grip: [0, 0.148, 0], right: 'fist', weaponRot: [0.12, 0, 0], hip: [0, 0.03, 0], weight: 0.8 }),
  'v2:bomba-mochila': Object.freeze({
    grip: [0.05, 0.03, -0.055], right: 'boxside', rightTurn: [0, 0, 0.2], hip: [-0.02, 0.02, 0],
    support: [-0.048, 0.02, 0.0], left: 'boxside', leftDir: [0.35, 0.1, -1], leftPalm: [1, 0.2, 0], weight: 0.6
  }),
  'glb:landmine': Object.freeze({
    grip: [-0.118, 0.11, -0.004], right: 'boxside', rightTurn: [0, 0, 0.25], hip: [0, -0.02, 0],
    support: [0.118, 0.11, -0.004], left: 'boxside', leftDir: [0.15, 0.25, -1], leftPalm: [1, 0, 0.1], weight: 1.6, twoHanded: true
  })
});
const _holdViews = new Map();
/**
 * Vista de los brazos del pack para el explosivo en mano: PACK_ARMS_VIEW.throwable con lo de THROWABLE_HOLDS (una vez
 * por tipo).
 * @param {string} skin
 */
export function throwableView(skin) {
  let v = _holdViews.get(skin);
  if (!v) {
    v = Object.freeze({ ...PACK_ARMS_VIEW.throwable, ...HOLD_BASE, ...(THROWABLE_HOLDS[skin] || {}) });
    _holdViews.set(skin, v);
  }
  return v;
}

/** ¿La ranura usa los brazos del pack con nuestra arma? */
export const usesPackArms = (slot) => Object.prototype.hasOwnProperty.call(PACK_ARMS_VIEW, slot);

let _loading = null;
/** Brazos del pack (una sola vez; si falla, el siguiente intento los vuelve a pedir; bytes de la caché de fpPackRig.js). */
export function loadFpArms() {
  _loading ??= (async () => {
    const meta = (await loadMeta()).arms;
    if (!meta) throw new Error('packs.json sin brazos (arms)');
    return new FpArms(meta, await loadFpGltf(meta.file));
  })().catch((err) => {
    _loading = null;
    throw err;
  });
  return _loading;
}

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
const _qId = new THREE.Quaternion();
const _gx = new THREE.Vector3();
const _gy = new THREE.Vector3();
const SIDES = Object.freeze({ Right: 'R', Left: 'L' });
/** Dedos que rodean lo que sostiene cada mano en el quieto del pack (centro del puño: entre nudillos y puntas). */
const WRAP = Object.freeze({ R: ['middle', 'ring', 'pink'], L: ['point', 'middle', 'ring'] });

export class FpArms {
  /**
   * @param {any} meta packs.json "arms"
   * @param {{ scene: THREE.Group }} gltf
   */
  constructor(meta, gltf) {
    this.meta = meta;
    this.isPack = true;
    this.root = new THREE.Group();
    this.root.name = 'fp_pack_arms';
    this.root.visible = false;
    this.scene = gltf.scene;
    this.root.add(this.scene);
    this.gloves = null;
    this.fistR = null;
    this.hasFists = false;

    const mats = new Map();
    this.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; // la caja de la piel es la del reposo
      o.castShadow = false;
      o.receiveShadow = false;
      const src = o.material;
      if (!src || Array.isArray(src)) return;
      let m = mats.get(src);
      if (!m) {
        m = armMaterial(src, 'arms');
        m.side = THREE.FrontSide;
        mats.set(src, m);
      }
      o.material = m;
    });
    this.materials = [...mats.values()];

    const get = (n) => {
      const b = this.scene.getObjectByName(n);
      if (!b) throw new Error(`arms.glb sin hueso ${n}`);
      return b;
    };
    // Hombros: un grupo entre el padre común y cada brazo (extendReach de viewmodel.js lo adelanta sin mover el otro)
    this.bones = new Map();
    for (const [side, p] of Object.entries(SIDES)) {
      const arm = get(`${p}_arm`);
      const sh = new THREE.Group();
      sh.name = `${side}Shoulder`;
      arm.parent.add(sh);
      sh.add(arm);
      this.bones.set(`${side}Shoulder`, sh);
      this.bones.set(`${side}Arm`, arm);
      this.bones.set(`${side}ForeArm`, get(`${p}_elbow`));
      this.bones.set(`${side}Hand`, get(`${p}_wrist`));
    }
    this.rightHand = this.bones.get('RightHand');
    this.leftHand = this.bones.get('LeftHand');
    /** Dedos de cada mano en el orden de FINGER_BONES. */
    this.fingers = { R: FINGER_BONES.map((b) => get(`R_${b}`)), L: FINGER_BONES.map((b) => get(`L_${b}`)) };

    // Reposo (giro de todos los huesos y posición de los hombros), restaurado antes de cada IK
    this.rest = [];
    this.scene.traverse((o) => {
      if (o.isBone) this.rest.push([o, o.quaternion.clone()]);
    });
    this.restShoulders = ['Left', 'Right'].map((s) => [this.bones.get(`${s}Shoulder`), this.bones.get(`${s}Shoulder`).position.clone()]);

    // ---- Medidas en reposo, espacio del rig ----
    this.scene.updateMatrixWorld(true);
    const wq = new THREE.Quaternion().fromArray(meta.weapon.quaternion);
    /** Marco del arma del pack en el rig (+Z hacia la boca, +Y arriba). */
    this.weaponQuat = wq;
    this.weaponPos = new THREE.Vector3().fromArray(meta.weapon.position);
    const wqInv = wq.clone().invert();
    /** Giro de cada muñeca respecto al arma (mano en el mundo = arma en el mundo · rel). */
    this.rightHandRel = wqInv.clone().multiply(this.rightHand.getWorldQuaternion(new THREE.Quaternion()));
    this.leftHandRel = wqInv.clone().multiply(this.leftHand.getWorldQuaternion(new THREE.Quaternion()));
    /** Centro del puño de cada mano en el rig (reposo) y en el espacio de su hueso (unidades del hueso). */
    this.gripRig = this.wrapCenter('R', new THREE.Vector3());
    this.holdRig = this.wrapCenter('L', new THREE.Vector3());
    this.palmR = this.rightHand.worldToLocal(this.gripRig.clone());
    this.palmL = this.leftHand.worldToLocal(this.holdRig.clone());
    /** Centro del puño derecho en el espacio del arma del pack (m): para colgar nuestra arma igual. */
    this.gripInWeapon = this.gripRig.clone().sub(this.weaponPos).applyQuaternion(wqInv);
    this._axes = { Right: this.measureAxes('R'), Left: this.measureAxes('L') };
    this._invBasis = {};
    /** Lado del pulgar respecto a nudillos × palma (+1 / −1) en cada mano: para los marcos de agarre de los vehículos. */
    this.thumbSign = {};
    for (const [side, p] of Object.entries(SIDES)) {
      const hand = p === 'R' ? this.rightHand : this.leftHand;
      const a = this._axes[side];
      const t = hand.worldToLocal(get(`${p}_thumb1`).getWorldPosition(new THREE.Vector3()));
      this.thumbSign[side] = t.dot(new THREE.Vector3().crossVectors(a.along, a.palm)) >= 0 ? 1 : -1;
    }

    // Pinza de la izquierda (anilla del seguro, mechero): entre las puntas del índice y el pulgar con el agarre 'pin',
    // en el espacio del hueso de la mano
    this.pose = { R: new Float32Array(64), L: new Float32Array(64) };
    this.pose.L.set(GRIP_POSES.pin.L);
    this.applyFingers('L');
    this.scene.updateMatrixWorld(true);
    const tip = (n) => {
      const b = get(n);
      return (b.children.find((c) => c.isBone) || b).getWorldPosition(new THREE.Vector3());
    };
    this.pinchL = this.leftHand.worldToLocal(tip('L_point3').add(tip('L_thumb3')).multiplyScalar(0.5));

    // Manga: el corte deshilachado sobre el codo se cierra y se alarga hasta el hombro (al conducir el brazo se ve
    // entero; con las armas queda fuera de la vista como siempre)
    this.sleeves = extendSleeves(this.scene, get);

    // Dedos: agarre actual (suavizado) y objetivo
    this.pose.R.set(GRIP_POSES.rifle.R);
    this.pose.L.set(GRIP_POSES.rifle.L);
    this.applyFingers('R');
    this.applyFingers('L');
  }

  /** Centro del puño de una mano en reposo (mundo = rig): medio entre nudillos y puntas de los dedos que rodean. */
  wrapCenter(p, out) {
    out.set(0, 0, 0);
    let n = 0;
    for (const f of WRAP[p]) {
      for (const k of [1, 3]) {
        this.scene.getObjectByName(`${p}_${f}${k}`).getWorldPosition(_v);
        out.add(_v);
        n++;
      }
    }
    return out.multiplyScalar(1 / n);
  }

  /** Ejes de una mano en el espacio de su hueso: hacia los nudillos y hacia la palma (lo que cierran los dedos). */
  measureAxes(p) {
    const hand = p === 'R' ? this.rightHand : this.leftHand;
    const m1 = this.scene.getObjectByName(`${p}_middle1`);
    const along = m1.position.clone().normalize();
    // Punta del dedo medio (cerrado) en el espacio de la muñeca: su componente perpendicular va hacia la palma
    const tip = hand.worldToLocal(this.scene.getObjectByName(`${p}_middle3`).getWorldPosition(new THREE.Vector3()));
    const palm = tip.sub(m1.position);
    palm.addScaledVector(along, -palm.dot(along)).normalize();
    return { along, palm };
  }

  /** Hacia dónde mira la palma de una mano en el mundo (unitario). @param {'Left' | 'Right'} side */
  palmDir(side, out) {
    const hand = side === 'Right' ? this.rightHand : this.leftHand;
    return out.copy(this._axes[side].palm).applyQuaternion(hand.getWorldQuaternion(_q)).normalize();
  }

  /** Ejes de una mano (copias). @param {'Left' | 'Right'} side */
  handAxes(side) {
    const a = this._axes[side];
    return { along: a.along.clone(), palm: a.palm.clone() };
  }

  /**
   * Giro de la mano en el mundo con los dedos hacia `dir` y la palma hacia `palm` (ambos en el marco `frameQuat`).
   * @param {'Left' | 'Right'} side
   */
  orientHand(side, dir, palm, frameQuat, out) {
    let inv = this._invBasis[side];
    if (!inv) {
      const a = this._axes[side];
      _v3.crossVectors(a.along, a.palm);
      inv = this._invBasis[side] = new THREE.Matrix4().makeBasis(a.along, a.palm, _v3).invert();
    }
    _v.copy(dir).normalize();
    _v2.copy(palm).addScaledVector(_v, -palm.dot(_v)).normalize();
    _v3.crossVectors(_v, _v2);
    _m.makeBasis(_v, _v2, _v3).multiply(inv);
    return out.setFromRotationMatrix(_m).premultiply(frameQuat);
  }

  /**
   * Giro de la mano sobre un marco de agarre de un vehículo (world/vehicleModels.js gripFrame: +Z = eje de lo agarrado
   * hacia el pulgar, +Y = hacia donde apuntan los nudillos), los dos en el mismo espacio.
   * @param {'Left' | 'Right'} side
   * @param {THREE.Quaternion} gripQuat
   * @param {THREE.Quaternion} out
   */
  handFromGrip(side, gripQuat, out) {
    _gy.set(0, 1, 0).applyQuaternion(gripQuat);
    // Nudillos × palma apunta al pulgar (thumbSign): la palma es −thumbSign·X del marco
    _gx.set(-this.thumbSign[side], 0, 0).applyQuaternion(gripQuat);
    return this.orientHand(side, _gy, _gx, _qId, out);
  }

  /** Vuelve todos los huesos (y los hombros) al reposo. */
  resetPose() {
    for (const [b, q] of this.rest) b.quaternion.copy(q);
    for (const [sh, p] of this.restShoulders) sh.position.copy(p);
  }

  /**
   * Agarre de cada mano (nombres de fpGripPoses: los propios o los de handGrip.js). Con dt > 0 se acerca suavemente.
   * @param {string} right
   * @param {string} left
   * @param {number} [dt]
   */
  setGrip(right, left, dt = 0) {
    const k = dt > 0 ? 1 - Math.exp(-dt * 14) : 1;
    stepPose(this.pose.R, GRIP_POSES[gripPoseName(right, 'R')].R, k);
    stepPose(this.pose.L, GRIP_POSES[gripPoseName(left, 'L')].L, k);
    this.applyFingers('R');
    this.applyFingers('L');
  }

  /** @param {'R' | 'L'} p */
  applyFingers(p) {
    const bones = this.fingers[p];
    const q = this.pose[p];
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
  }

  /** Orienta la mano en el mundo (después del IK). Acepta el lado ('Left' / 'Right') o el hueso. */
  setHandWorldQuat(side, worldQuat) {
    const hand = typeof side === 'string' ? this.bones.get(`${side}Hand`) : side;
    if (!hand?.parent) return;
    hand.parent.getWorldQuaternion(_q).invert();
    hand.quaternion.copy(_q.multiply(worldQuat));
  }

  /** Los guantes del pack no cambian con el color de la camiseta. */
  setTint() {}

  /**
   * Muñeca de una mano sobre un punto del arma: el centro de su puño (o `local`, espacio del hueso de la mano) en
   * `anchorWorld` con la mano girada `handQuat`.
   * @param {'R' | 'L'} p
   * @param {THREE.Vector3} anchorWorld
   * @param {THREE.Quaternion} handQuat
   * @param {THREE.Vector3} out
   */
  wristFor(p, anchorWorld, handQuat, out, local = p === 'R' ? this.palmR : this.palmL) {
    const hand = p === 'R' ? this.rightHand : this.leftHand;
    const sc = hand.getWorldScale(_v).x;
    return out.copy(anchorWorld).sub(_v2.copy(local).multiplyScalar(sc).applyQuaternion(handQuat));
  }

}

/** Percentil `f` (0..1) de una lista ya ordenada. */
const pct = (sorted, f) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(f * (sorted.length - 1))))];

/**
 * arms.glb (el subfusil de DJMaesen) acaba sobre el codo en un borde deshilachado: picos de manga hasta 2 cm más anchos
 * entre 8 y 12 cm bajo el hombro. Al conducir el brazo entero entra en la vista, así que:
 *  1) los vértices de ese borde (solo los del hueso del brazo) se llevan al anillo limpio del percentil 10 a lo largo del
 *     brazo y al radio de la manga (en el espacio del hueso: no depende de la pose);
 *  2) un tubo acabado en cúpula (hijo del hueso del brazo, con el material de los brazos: la ropa de cada personaje) sigue la manga
 *     desde ese anillo hasta pasado el hombro. Sus UV son las de la manga reflejada en el anillo (tela continua).
 * Una vez por rig; devuelve los tubos.
 * @param {THREE.Object3D} scene
 * @param {(name: string) => THREE.Object3D} get
 */
function extendSleeves(scene, get) {
  /** @type {any} */
  let mesh = null;
  scene.traverse((o) => {
    if (o.isSkinnedMesh && !mesh) mesh = o;
  });
  if (!mesh) return [];
  const g = mesh.geometry;
  const pos = g.attributes.position;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const uv = g.attributes.uv;
  const bones = mesh.skeleton.bones;
  const out = [];
  const v = new THREE.Vector3();
  for (const p of ['R', 'L']) {
    const arm = get(`${p}_arm`);
    const ai = bones.indexOf(arm);
    if (ai < 0 || !uv) continue;
    const axis = get(`${p}_elbow`).position.clone().normalize();
    // Base perpendicular al brazo (para el ángulo alrededor de él)
    const u = new THREE.Vector3(1, 0, 0);
    if (Math.abs(u.dot(axis)) > 0.9) u.set(0, 1, 0);
    u.addScaledVector(axis, -u.dot(axis)).normalize();
    const w = new THREE.Vector3().crossVectors(axis, u);
    const toArm = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[ai], mesh.bindMatrix);
    const fromArm = toArm.clone().invert();
    const list = [];
    for (let i = 0; i < pos.count; i++) {
      let wa = 0;
      for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === ai) wa += sw.getComponent(i, k);
      if (wa < 0.99) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(toArm);
      const t = v.dot(axis);
      const x = v.dot(u);
      const y = v.dot(w);
      list.push({ i, t, r: Math.hypot(x, y), a: Math.atan2(y, x) });
    }
    if (list.length < 30) continue;
    const ts = list.map((e) => e.t).sort((a, b) => a - b);
    const tCut = pct(ts, 0.1);
    const band = list.filter((e) => e.t >= tCut && e.t <= tCut + 6).map((e) => e.r).sort((a, b) => a - b);
    const rMed = pct(band, 0.5);
    // 1) Borde limpio: lo que asoma antes del anillo, al anillo; los picos anchos cerca de él, al radio de la manga
    for (const e of list) {
      if (e.t >= tCut + 4) continue;
      const t = Math.max(e.t, tCut);
      const r = Math.min(e.r, rMed * (e.t < tCut ? 1 : 1.06));
      if (t === e.t && r === e.r) continue;
      v.copy(axis).multiplyScalar(t).addScaledVector(u, Math.cos(e.a) * r).addScaledVector(w, Math.sin(e.a) * r).applyMatrix4(fromArm);
      pos.setXYZ(e.i, v.x, v.y, v.z);
      e.t = t;
      e.r = r;
    }
    pos.needsUpdate = true;
    // 2) Tubo desde el anillo (algo dentro de la manga) hasta el hombro, un poco más fino hacia él, y acabado en una
    //    cúpula (el hombro redondeado: se ve así al mirar muy a un lado, no un corte ni una tapa plana)
    const t1 = tCut + 2;
    const r0 = rMed * 0.9;
    const profile = [];
    const DOME = 6;
    for (let k = DOME; k >= 1; k--) {
      const f = (k / DOME) * (Math.PI / 2);
      profile.push(new THREE.Vector2(Math.max(0.01, r0 * Math.cos(f)), -r0 * 0.8 * Math.sin(f)));
    }
    profile.push(new THREE.Vector2(r0, 0), new THREE.Vector2((r0 + rMed * 0.98) / 2, t1 / 2), new THREE.Vector2(rMed * 0.98, t1));
    const tube = new THREE.LatheGeometry(profile, 18);
    tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis));
    const tp = tube.attributes.position;
    const tuv = tube.attributes.uv;
    for (let j = 0; j < tp.count; j++) {
      v.fromBufferAttribute(tp, j);
      const a = Math.atan2(v.dot(w), v.dot(u));
      // Reflejo en el anillo: la tela de la manga justo debajo del corte
      const tm = Math.min(ts[ts.length - 1], 2 * tCut - Math.min(v.dot(axis), tCut));
      let best = list[0];
      let bd = Infinity;
      for (const e of list) {
        let da = Math.abs(e.a - a);
        if (da > Math.PI) da = 2 * Math.PI - da;
        const d = (da * rMed) ** 2 + (e.t - tm) ** 2;
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      tuv.setXY(j, uv.getX(best.i), uv.getY(best.i));
    }
    const sleeve = new THREE.Mesh(tube, mesh.material);
    sleeve.name = `${p}_sleeve_ext`;
    sleeve.castShadow = false;
    sleeve.receiveShadow = false;
    arm.add(sleeve);
    out.push(sleeve);
  }
  return out;
}

/**
 * Giro de muñeca de una mano para un arma: el del pack con el giro extra `turn` [x, y, z] (ejes del arma).
 * @param {'R' | 'L'} side
 */
export function handRelFor(arms, side, turn, out) {
  out.copy(side === 'R' ? arms.rightHandRel : arms.leftHandRel);
  if (turn && (turn[0] || turn[1] || turn[2])) out.premultiply(_q2.setFromEuler(_e.set(turn[0], turn[1], turn[2])));
  return out;
}
