// client/js/player/fpInteract.js
// Manos en primera persona para lo que se hace con la tecla E y con los drones (métodos mezclados en
// FirstPersonWeaponRig de viewmodel.js, como fpHeal.js y fpDrive.js). La historia de cada gesto es de
// interactTimeline.js; el mando del dron, de interactProps.js.
//
// - playInteract(kind, target): lo llaman main.js (E: puerta, recoger, regalo, caja militar, enderezar un vehículo),
//   controller.js (saltar por una ventana la rompe) y droneControl.js (lanzar el dron, coger el mando y soltarlo).
//   target = punto del mundo que se toca (la manija de la puerta con push = empujar o tirar, el objeto, el regalo...).
//   Devuelve cuánto dura (o, en los del dron, cuándo pasa la vista al dron); 0 si no se ve (tercera persona, muerto,
//   conduciendo, curándose, con un explosivo preparado).
// - stepInteract (al empezar cada update): interactLower baja el arma, interactHide = se ven las manos y no el arma.
//   Disparar, apuntar, recargar o curarse lo cortan: las manos se quitan y el arma sube rápido (interruptInteract);
//   morir, subir a un vehículo, la M2, cambiar de arma o una partida nueva, en el acto (resetInteract).
// - solveInteractView: los brazos del pack (fpArms.js, con la ropa del personaje) colgados de la cámara como al
//   curarse; cada mano por IK de dos huesos hacia lo que toca, con su giro de muñeca y sus dedos (fpGripPoses). Si
//   arms.glb no cargó, los brazos del soldado (respaldo). El punto del mundo se lleva a la vista del arma con la misma
//   posición en pantalla (corrigiendo el campo de visión) y a la distancia a la que llega el brazo.
// Sin asignaciones por fotograma: temporales del módulo; el mando se crea una vez y se libera con disposeInteract.

import * as THREE from 'three';
import { PLAYER_STATE } from '/shared/mapData.js';
import { solveTwoBoneIK, swingElbowToPole, extendReach } from './boneIK.js';
import { measureDriveRest } from './fpDrive.js';
import { GRIP_POSES } from './fpGripPoses.js';
import { applyFirstPersonMaterials } from './fpWeaponMaterial.js';
import {
  INTERACT_SPECS, createInteractState, createInteractSample, startInteract, releaseInteract, cancelInteract, stepInteractState,
  interactDuration, forEachInteractCue, INTERACT_FAST_RAISE_S
} from './interactTimeline.js';
import { createDroneController, disposeDroneController, createAtlasMini, disposeAtlasMini, CONTROLLER_STICKS } from './interactProps.js';

/** Hombros (cámara, m: x del derecho, alto y atrás), como al curarse: el cuerpo algo encogido. */
const SHOULDER = Object.freeze([0.18, -0.27, 0.06]);
/** De dónde suben y adonde bajan las manos (cámara, m): fuera de la vista, abajo. */
const LOW = Object.freeze([Object.freeze([-0.22, -0.46, -0.3]), Object.freeze([0.22, -0.46, -0.3])]);
/** Polos de los codos (cámara): abajo y fuera. */
const POLE = Object.freeze([Object.freeze([-0.75, -0.45, -0.1]), Object.freeze([0.75, -0.45, -0.1])]);
/** Lo que puede adelantarse un hombro si la mano no llega (m). */
const MAX_REACH = 0.22;
/**
 * Hacia dónde va la mano en cada gesto con un punto del mundo: posición en pantalla por defecto (sin punto; -1..1 como
 * NDC), sus límites (la mano se queda a la vista y al alcance) y a qué distancia de los ojos (m): la del punto, entre esos
 * límites (de cerca la mano lo toca; de lejos se estira hacia él).
 */
const AIM = Object.freeze({
  door: Object.freeze({ sx: -0.35, sy: -0.1, x: Object.freeze([-0.8, 0.25]), y: Object.freeze([-0.75, 0.35]), depth: Object.freeze([0.42, 0.8]) }),
  loot: Object.freeze({ sx: -0.1, sy: -0.75, x: Object.freeze([-0.6, 0.4]), y: Object.freeze([-0.85, -0.25]), depth: Object.freeze([0.42, 0.58]) }),
  gift: Object.freeze({ sx: 0, sy: -0.6, x: Object.freeze([-0.35, 0.35]), y: Object.freeze([-0.8, -0.2]), depth: Object.freeze([0.42, 0.56]) }),
  crate: Object.freeze({ sx: 0, sy: -0.55, x: Object.freeze([-0.35, 0.35]), y: Object.freeze([-0.8, -0.2]), depth: Object.freeze([0.42, 0.56]) })
});
/** Empujar una puerta: la palma en la hoja a esta altura sobre la manija (m), a la altura del pecho. */
const DOOR_PUSH_UP = 0.3;
/**
 * Hasta dónde llega la mano a la hoja (m desde los ojos): con los hombros adelantados (DOOR_LEAN, el cuerpo se inclina
 * hacia la puerta) y el hombro que se estira (MAX_REACH). Más lejos, un empujón corto en el aire hacia ella, sin estirar
 * el brazo del todo (el servidor abre igual).
 */
const DOOR_REACH_M = 0.85;
const DOOR_LEAN = 0.14;
const DOOR_SHORT_DEPTH = 0.46;
/** Al cortar un gesto, la vista que bajó y el arma que se iba vuelven en este tiempo (s), no de golpe. */
const EASE_BACK_S = 0.1;
/** Lo más que espera el gesto del dron con el mando en las manos a que la vista pase (s). */
const INTERACT_HOLD_MAX_S = 2;
/** Recoger sin estar agachado: cuánto baja la vista (m). */
export const LOOT_DIP_M = 0.06;
/** Recoger: adonde se lleva lo cogido (al chaleco, abajo a la izquierda). */
const POCKET = Object.freeze([-0.14, -0.46, -0.3]);
/** Ventana: el antebrazo izquierdo cruzado delante de la cara, el codo adelante (rompe el vidrio al saltar). */
const WINDOW_AT = Object.freeze([0.04, -0.16, -0.34]);
const WINDOW_POLE = Object.freeze([-0.5, -0.35, -0.9]);
/**
 * Salto de obstáculos (cámara, m; x de la mano derecha): la izquierda abajo en el borde de la baranda; en la reja, las
 * manos arriba agarradas, luego tirando junto al pecho y al final empujando abajo; en el capó, las dos palmas abajo.
 */
const VAULT_HAND = Object.freeze([0.14, -0.1, -0.5]);
const CLIMB_HIGH = Object.freeze([0.16, 0.1, -0.46]);
const CLIMB_PULL = Object.freeze([0.17, -0.05, -0.45]);
const CLIMB_PUSH = Object.freeze([0.19, -0.15, -0.38]);
const HOOD_HAND = Object.freeze([0.2, -0.11, -0.5]);
/** Enderezar: las dos palmas al vehículo a la altura del pecho (cámara, m) y cuánto empuja cada golpe. */
const FLIP_AT = Object.freeze([0.15, -0.17, -0.47]);
const FLIP_SHOVE = 0.07;
/** Dron: las manos juntas con las palmas arriba (el dron encima), el impulso hacia arriba y el mando. */
const CUP_AT = Object.freeze([0.075, -0.3, -0.42]);
const TOSS_AT = Object.freeze([0.1, -0.05, -0.52]);
const PROP_HOLD = Object.freeze({ pos: Object.freeze([0, -0.15, -0.36]), rx: 0.85 });
const PROP_LOW = Object.freeze({ pos: Object.freeze([0.02, -0.62, -0.3]), rx: 0.45 });
/**
 * Manos en el mando (su marco): la yema del pulgar sobre el capuchón de su palanca (agarre 'thumbs': los demás dedos
 * rodean la empuñadura por debajo), los dedos hacia delante y abajo y la palma hacia dentro y arriba.
 */
const CTRL_THUMB_UP = 0.007;
const CTRL_DIR = Object.freeze([Object.freeze([0.35, -0.45, -0.82]), Object.freeze([-0.35, -0.45, -0.82])]);
const CTRL_PALM = Object.freeze([Object.freeze([0.85, 0.45, 0.2]), Object.freeze([-0.85, 0.45, 0.2])]);
/** Atlas pequeño en las manos: encima de las palmas (m), y al soltarlo sube y se aleja (m/s, m/s²) hasta perderse. */
const ATLAS_ABOVE = 0.06;
const ATLAS_VEL = Object.freeze([0, 1.1, -0.9]);
const ATLAS_ACC = Object.freeze([0, 3.5, -1.5]);
const ATLAS_FLY_S = 0.5;
/** Agarres de los brazos del soldado (respaldo: handGrip.GRIP_POSES) para los de fpGripPoses que no tienen. */
const LEGACY_GRIP = Object.freeze({ open: 'relaxed', release: 'relaxed', grip: 'fist', fist: 'fist', relaxed: 'relaxed', thumbs: 'fist' });
const SIDE = Object.freeze(['Left', 'Right']);
/** Qué manos usa cada gesto ([izquierda, derecha]). */
const USED_L = Object.freeze([true, false]);
const USED_LR = Object.freeze([true, true]);
const SIDE_P = Object.freeze(['L', 'R']);

const _camQ = new THREE.Quaternion();
const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _t = new THREE.Vector3();
const _w = new THREE.Vector3();
const _p = new THREE.Vector3();
const _euler = new THREE.Euler();
const _q2 = new THREE.Quaternion();
const _qId = new THREE.Quaternion();
const _sc = new THREE.Vector3();
const _off = new THREE.Vector3();
/** Punto de la puerta de este fotograma (doorLean lo calcula una vez; la postura lo reutiliza). */
const _doorAim = new THREE.Vector3();
/** Postura de cada mano en este fotograma (cámara): punto (centro de la palma), dedos, palma y polo del codo. */
const _pos = [new THREE.Vector3(), new THREE.Vector3()];
const _dir = [new THREE.Vector3(), new THREE.Vector3()];
const _palm = [new THREE.Vector3(), new THREE.Vector3()];
const _pole = [new THREE.Vector3(), new THREE.Vector3()];
const _grip = ['relaxed', 'relaxed'];
/** Hombros de reposo medidos de cada rig de brazos (measureDriveRest). */
const _rests = new WeakMap();
/** Yema del pulgar con el agarre 'thumbs' en el espacio del hueso de cada mano (por rig de brazos). */
const _thumbs = new WeakMap();

/**
 * Yema del pulgar de una mano (espacio de su hueso) con el agarre del mando: se pone la pose, se mide y se deja la que
 * había (sin tirón). Una vez por rig y mano.
 * @param {import('./fpArms.js').FpArms} arms
 * @param {'L' | 'R'} p
 */
function thumbTipLocal(arms, p) {
  let m = _thumbs.get(arms);
  if (!m) _thumbs.set(arms, (m = {}));
  if (m[p]) return m[p];
  const keep = Float32Array.from(arms.pose[p]);
  arms.pose[p].set(GRIP_POSES.thumbs[p]);
  arms.applyFingers(p);
  const hand = p === 'R' ? arms.rightHand : arms.leftHand;
  const t3 = arms.scene.getObjectByName(`${p}_thumb3`);
  const tip = t3 ? (t3.children.find((c) => c.isBone) || t3) : hand;
  arms.scene.updateMatrixWorld(true);
  m[p] = hand.worldToLocal(tip.getWorldPosition(new THREE.Vector3()));
  arms.pose[p].set(keep);
  arms.applyFingers(p);
  return m[p];
}

const setArr = (v, a) => v.set(a[0], a[1], a[2]);
const ZERO_ONE = Object.freeze([0, 1]);
/** Distancia de la mano sin punto del mundo (m). */
const AIM_DEFAULT_DEPTH = 0.5;
const clampTo = (x, r) => (x < r[0] ? r[0] : x > r[1] ? r[1] : x);

export const fpInteractMethods = {
  /**
   * Empieza un gesto (interactTimeline.INTERACT_SPECS). Devuelve cuánto dura o, si acaba en el dron, cuándo pasa la vista
   * (s); 0 si no se juega (no se ve la primera persona o las manos están ocupadas).
   * @param {string} kind
   * @param {{ x: number, y: number, z: number, push?: boolean } | null} [target] punto del mundo que se toca
   */
  playInteract(kind, target = null) {
    const spec = INTERACT_SPECS[kind];
    if (!spec || !this._interactOk) return 0;
    // Con un explosivo preparado o el detonador del C4 en la mano, las manos están ocupadas (el detonador cuelga del arma)
    if (this.currentWeapon === 'throwable' && (this.cooking || this.throwPlan || this._detShown || this.detonatorWanted)) return 0;
    const s = (this._intSt ??= createInteractState());
    const smp = (this._intSmp ??= createInteractSample());
    // Volver del dron antes de que el mando llegara a las manos: sin mando (no aparece un fotograma), el arma sube ya
    if (kind === 'drone_return' && s.mode === 'active' && (s.kind === 'drone_launch' || s.kind === 'drone_link') && smp.prop < 0.05) {
      this._intHold = false;
      cancelInteract(s, true, smp.lower);
      return 0;
    }
    // Enderezar ya en marcha: sigue (los avisos de E llegan cada 0,25 s)
    if (spec.hold && s.mode === 'active' && s.kind === kind) return 0;
    const lowered = s.mode === 'idle' ? 0 : smp.lower;
    startInteract(s, kind);
    // Lo que se coge del suelo puede hacer que el servidor cambie el arma en la mano: el gesto sigue (weaponChangedInteract)
    s.keepOnEquip = kind === 'loot' || kind === 'gift' || kind === 'crate';
    this._intHoldS = 0;
    // Encadenado (otra E con el arma aún abajo): sigue abajo y las manos vuelven a subir, sin que el arma asome
    if (lowered > 0 && spec.lower) s.t = spec.lower[0] + (spec.lower[1] - spec.lower[0]) * Math.min(1, lowered);
    const tg = (this._intTarget ??= { x: 0, y: 0, z: 0, has: false, push: true });
    tg.has = Boolean(target) && Number.isFinite(target.x) && Number.isFinite(target.y) && Number.isFinite(target.z);
    if (tg.has) {
      tg.x = target.x;
      tg.y = target.y;
      tg.z = target.z;
    }
    tg.push = target?.push !== false;
    if (!this.packArms && this.armsStatus() !== 'failed') this.ensurePackArms();
    // El Atlas de respaldo (el modelo aún no había cargado en la precarga): el de verdad si ya está
    if (kind === 'drone_launch' && this._intAtlas?.userData.ownGeometry) this.refreshAtlasMini();
    return spec.switchAt || interactDuration(kind);
  },

  /** Se soltó E (o el vehículo ya está derecho): las manos se apartan y el arma vuelve. */
  releaseInteractHold(kind) {
    const s = this._intSt;
    if (s && s.kind === kind) releaseInteract(s);
  },

  /**
   * Mientras la vista no pase al dron (droneControl.js) el gesto se queda con el mando en las manos (en switchAt) en vez de
   * seguir con la vuelta; como mucho INTERACT_HOLD_MAX_S.
   */
  setInteractHold(on) {
    this._intHold = Boolean(on);
    this._intHoldS = 0;
  },

  /**
   * El arma en la mano cambió (viewmodel.setWeapon): un gesto de coger algo sigue (el servidor la cambió por lo recogido:
   * el arma nueva sube al acabar); los demás se cortan.
   */
  weaponChangedInteract() {
    const s = this._intSt;
    if (s && s.mode === 'active' && s.keepOnEquip) return;
    this.resetInteract();
  },

  /** Disparar (o lanzar): el gesto se corta y el arma sube rápido (en el próximo update). */
  interruptInteract() {
    if (this._intSt && this._intSt.mode === 'active') this._intInterrupt = true;
  },

  /** Cambio de arma, partida nueva: nada a medias. dispose: además se libera el mando del dron. */
  resetInteract(dispose = false) {
    if (this._intSt) cancelInteract(this._intSt, false);
    this._intInterrupt = false;
    this._intHandover = 0;
    this._intHold = false;
    this.interactLower = 0;
    this.interactHide = false;
    this.interactFling = 0;
    this.interactDip = 0;
    this.hideInteractProps();
    if (dispose) this.disposeInteract();
  },

  /** ¿Hay un gesto en marcha (o el arma aún subiendo tras él)? */
  interactBusy() {
    return Boolean(this._intSt && this._intSt.mode !== 'idle');
  },

  /** ¿Sigue en marcha (sin cortar) el gesto `kind`? (soltar el arma: el aviso al servidor solo si sigue) */
  interactActive(kind) {
    const s = this._intSt;
    return Boolean(s && s.mode === 'active' && s.kind === kind);
  },

  /**
   * La vista ya está en el dron (droneControl.js): el gesto se acaba sin más (sin volver solo ni sus sonidos mientras se
   * vuela); al salir del dron, drone_return empieza con el mando en las manos.
   */
  parkInteract() {
    this._intHold = false;
    this.resetInteract();
  },

  /**
   * Al empezar cada update: estado del gesto, bajada del arma (interactLower) y si se ven las manos (interactHide).
   * @param {number} dt
   * @param {Record<string, any>} info del controlador
   */
  stepInteract(dt, info) {
    const hard = !info.visible || Boolean(info.driving) || Boolean(info.mount) || info.alive === false || info.state !== PLAYER_STATE.GROUND;
    this._interactOk = !hard && !info.isHealing && !info.reloading && !info.aimingZoom;
    const s = this._intSt;
    // Curarse en mitad de un gesto: el arma ya bajada la sigue bajando la curación (sin subir y volver a bajar)
    if (this._intHandover > 0) {
      if (!info.isHealing) this._intHandover = Math.max(0, this._intHandover - dt / INTERACT_FAST_RAISE_S);
      else if (this.healLower >= this._intHandover) this._intHandover = 0;
    }
    if (!s || s.mode === 'idle') {
      this.interactLower = this._intHandover || 0;
      this.interactHide = false;
      this.easeInteractBack(dt, 0, 0);
      this._intInterrupt = false;
      if (this._intShown) this.hideInteractProps();
      return;
    }
    const smp = this._intSmp;
    if (hard) cancelInteract(s, false);
    else if (s.mode !== 'idle' && info.isHealing) {
      this._intHandover = smp.lower;
      cancelInteract(s, false);
    } else if (s.mode === 'active' && (info.reloading || info.aimingZoom || this.cooking || this._intInterrupt)) {
      cancelInteract(s, true, smp.lower);
    }
    this._intInterrupt = false;
    const prevT = s.mode === 'active' ? s.t : -1;
    const kind = s.kind;
    // Con la vista aún en el personaje el gesto del dron espera en switchAt con el mando en las manos
    let step = dt;
    const sw = s.mode === 'active' ? INTERACT_SPECS[kind]?.switchAt : 0;
    if (sw && this._intHold && s.t + dt > sw) {
      this._intHoldS = (this._intHoldS || 0) + dt;
      if (this._intHoldS < INTERACT_HOLD_MAX_S) step = Math.max(0, sw - s.t);
      else this._intHold = false;
    }
    stepInteractState(s, step, smp);
    // Sonidos del gesto al pasar su momento (onInteractCue: main.js → audio)
    if (prevT >= 0 && s.kind === kind && this.onInteractCue) {
      this._intCueFn ??= (name) => this.onInteractCue?.(name);
      forEachInteractCue(kind, this._intTarget?.push !== false, prevT, s.t, s.releaseT, this._intCueFn);
    }
    this.interactLower = Math.max(smp.lower, this._intHandover || 0);
    this.interactHide = smp.hide;
    // Soltar el arma: se va abajo y afuera; recoger: la vista baja (sin estar ya agachado: camera.js). Al cortar, vuelven
    // en EASE_BACK_S
    this.easeInteractBack(dt, smp.fling, info.crouching ? 0 : smp.dip * LOOT_DIP_M);
    if (!smp.hide && this._intShown) this.hideInteractProps();
  },

  /** La vista y el arma siguen al gesto; si este baja de golpe (cortado), vuelven en EASE_BACK_S. */
  easeInteractBack(dt, fling, dip) {
    const f = this.interactFling || 0;
    const d = this.interactDip || 0;
    this.interactFling = fling >= f ? fling : Math.max(fling, f - dt / EASE_BACK_S);
    this.interactDip = dip >= d ? dip : Math.max(dip, d - (dt / EASE_BACK_S) * LOOT_DIP_M);
  },

  /** Oculta el mando (los brazos los ocultan o reusan los demás caminos de solveArms). */
  hideInteractProps() {
    if (this._intProp) this._intProp.visible = false;
    if (this._intAtlas) this._intAtlas.visible = false;
    if (this._intShown && this.packArms && !this._driveArmsShown && !this.healHide) this.packArms.root.visible = false;
    this._intShown = false;
  },

  /**
   * Crea ya el mando y el Atlas pequeño (ocultos, colgados de la cámara) con los materiales de primera persona: la
   * precarga (viewmodel.warmHolders) los compila y dibuja una vez, sin tirón al lanzar el dron. Devuelve los dos.
   */
  prepareInteractProps() {
    if (!this._intProp) {
      this._intProp = applyFirstPersonMaterials(createDroneController());
      this.camera.add(this._intProp);
    }
    if (!this._intAtlas) {
      this._intAtlas = applyFirstPersonMaterials(createAtlasMini());
      this._intAtlas.userData.from = new THREE.Vector3();
      this.camera.add(this._intAtlas);
    }
    return [this._intProp, this._intAtlas];
  },

  /** Cambia el cuadricóptero de respaldo por el Atlas del mundo en cuanto este ha cargado. */
  refreshAtlasMini() {
    const fresh = createAtlasMini();
    if (fresh.userData.ownGeometry) {
      disposeAtlasMini(fresh);
      return false;
    }
    disposeAtlasMini(this._intAtlas);
    this._intAtlas = applyFirstPersonMaterials(fresh);
    this._intAtlas.userData.from = new THREE.Vector3();
    this.camera.add(this._intAtlas);
    return true;
  },

  /** Libera el mando del dron (se vuelve a crear al usarlo). */
  disposeInteract() {
    disposeDroneController(this._intProp);
    this._intProp = null;
    disposeAtlasMini(this._intAtlas);
    this._intAtlas = null;
  },

  /**
   * Las manos del gesto (interactHide): los brazos del pack; si arms.glb falló, los del soldado; mientras cargan, solo
   * el mando (si lo hay).
   * @param {Record<string, any>} info
   */
  solveInteractView(info) {
    const s = this._intSt;
    const smp = this._intSmp;
    const kind = s?.kind;
    if (!kind) return;
    this.hideHealProps?.();
    const failed = this.armsStatus() === 'failed';
    const arms = this.packArms || (failed ? this.arms : null);
    if (this.arms && arms !== this.arms) this.arms.root.visible = false;
    this.camera.updateMatrixWorld(true);
    this.camera.getWorldQuaternion(_camQ);
    const drone = kind === 'drone_launch' || kind === 'drone_link' || kind === 'drone_return';
    if (drone) this.placeController(smp.prop);
    else if (this._intProp) this._intProp.visible = false;
    this._intShown = true;
    if (!arms) return;
    if (smp.present <= 1e-3) {
      arms.root.visible = false;
      return;
    }
    if (arms.root.parent !== this.camera) this.camera.add(arms.root);
    arms.root.visible = true;
    const walk = info.moving && info.onGround ? 1 : 0.15;
    const bx = Math.cos(this.bobTime * 0.5) * 0.008 * walk;
    const by = Math.abs(Math.sin(this.bobTime * 0.5)) * -0.009 * walk;
    // Puerta al alcance: el cuerpo se inclina hacia ella (los hombros se adelantan) mientras la mano llega
    const lean = kind === 'door' ? this.doorLean(info) * smp.present : 0;
    this.placeInteractShoulders(arms, bx, by, lean);
    // Postura de cada mano según el gesto
    for (let i = 0; i < 2; i++) {
      setArr(_pole[i], POLE[i]);
      _grip[i] = 'relaxed';
    }
    const used = this.interactPose(kind, smp, info, arms);
    for (let i = 0; i < 2; i++) {
      // La mano que no se usa se queda abajo, fuera de la vista; la otra sube desde ahí y vuelve
      const k = used[i] ? smp.present : 0;
      if (k < 1) _pos[i].lerpVectors(setArr(_a, LOW[i]), _pos[i], k);
      if (!used[i]) {
        _dir[i].set(i ? -0.2 : 0.2, 0.3, -1);
        _palm[i].set(i ? -1 : 1, 0, 0);
      }
      this.placeInteractHand(arms, i, _pos[i], _dir[i], _palm[i], _pole[i]);
    }
    if (arms.isPack) arms.setGrip(_grip[1], _grip[0], this._dt || 1 / 60);
    else arms.setGrip?.(LEGACY_GRIP[_grip[1]] || 'relaxed', LEGACY_GRIP[_grip[0]] || 'relaxed');
    if (kind === 'drone_launch') this.placeLaunchDrone(s, smp);
    else if (this._intAtlas) this._intAtlas.visible = false;
  },

  /**
   * Cuánto se inclina el cuerpo hacia la puerta (m que se adelantan los hombros): nada de cerca, DOOR_LEAN cuando la hoja
   * queda a ~0.8 m y poco si está fuera del alcance (empujón corto).
   */
  doorLean(info) {
    this.interactAim('door', info, _doorAim, this._intTarget?.push !== false ? DOOR_PUSH_UP : 0);
    const d = this._intAimDist;
    if (!(d < Infinity)) return 0;
    if (d > DOOR_REACH_M) return DOOR_LEAN * 0.35;
    const k = clampTo((d - 0.5) / 0.3, ZERO_ONE);
    return DOOR_LEAN * k * k * (3 - 2 * k);
  },

  /**
   * Atlas pequeño en las manos al lanzarlo: encima de las palmas mientras se sostiene; en lo alto del impulso sale de
   * las manos, sube y se aleja acelerando hasta perderse (después sube el mando).
   */
  placeLaunchDrone(s, smp) {
    let d = this._intAtlas;
    if (!d) d = this.prepareInteractProps()[1];
    if (d.parent !== this.camera) this.camera.add(d);
    if (smp.held) {
      d.position.addVectors(_pos[0], _pos[1]).multiplyScalar(0.5);
      d.position.y += ATLAS_ABOVE;
      d.userData.from.copy(d.position);
      d.visible = smp.present > 0.05;
      d.rotation.set(0.12 * smp.act, Math.PI, 0);
      return;
    }
    const f = s.t - INTERACT_SPECS.drone_launch.releaseAt;
    d.visible = f >= 0 && f < ATLAS_FLY_S;
    if (!d.visible) return;
    d.position.copy(d.userData.from);
    d.position.x += ATLAS_VEL[0] * f + 0.5 * ATLAS_ACC[0] * f * f;
    d.position.y += ATLAS_VEL[1] * f + 0.5 * ATLAS_ACC[1] * f * f;
    d.position.z += ATLAS_VEL[2] * f + 0.5 * ATLAS_ACC[2] * f * f;
    d.rotation.set(0.12 + 0.25 * f, Math.PI, 0);
  },

  /** Brazos del pack colgados de la cámara con los hombros del cuerpo (como al curarse); los del soldado, en reposo. */
  placeInteractShoulders(arms, bx, by, lean = 0) {
    arms.resetPose();
    if (!arms.isPack) {
      if (this._shoulderBase) for (const [bn, p] of this._shoulderBase) bn.position.copy(p);
      arms.root.updateMatrixWorld(true);
      return;
    }
    let rest = _rests.get(arms);
    if (!rest) {
      rest = measureDriveRest(arms);
      _rests.set(arms, rest);
    }
    arms.root.quaternion.copy(rest.align);
    _a.set(bx, SHOULDER[1] + by, SHOULDER[2] - lean);
    arms.root.position.copy(rest.mid).applyQuaternion(rest.align).negate().add(_a);
    arms.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const sh = arms.bones.get(SIDE[i] + 'Shoulder');
      this.camera.localToWorld(_a.set((i === 0 ? -1 : 1) * SHOULDER[0] + bx, SHOULDER[1] + by, SHOULDER[2] - lean));
      arms.bones.get(SIDE[i] + 'Arm').getWorldPosition(_b);
      sh.parent.worldToLocal(_a);
      sh.parent.worldToLocal(_b);
      sh.position.add(_a.sub(_b));
    }
    arms.root.updateMatrixWorld(true);
  },

  /**
   * Una mano: el centro de la palma en `posCam` con los dedos hacia `dirCam` y la palma hacia `palmCam` (cámara), codo
   * hacia `poleCam`.
   */
  placeInteractHand(arms, i, posCam, dirCam, palmCam, poleCam) {
    const side = SIDE[i];
    const hand = i ? arms.rightHand : arms.leftHand;
    const b = arms.bones;
    this.camera.localToWorld(_t.copy(posCam));
    if (arms.isPack) {
      arms.orientHand(side, dirCam, palmCam, _camQ, _q);
      arms.wristFor(SIDE_P[i], _t, _q, _w);
    } else {
      this.orientHandCam(side, dirCam.x, dirCam.y, dirCam.z, palmCam.x, palmCam.y, palmCam.z, _camQ, _q);
      _w.copy(_t);
    }
    extendReach(b, side, hand, _w, MAX_REACH);
    solveTwoBoneIK(b.get(side + 'Arm'), b.get(side + 'ForeArm'), hand, _w, 1);
    this.camera.localToWorld(_p.copy(poleCam));
    swingElbowToPole(b.get(side + 'Arm'), b.get(side + 'ForeArm'), hand, _p, 1);
    arms.setHandWorldQuat(hand, _q);
    arms.root.updateMatrixWorld(true);
  },

  /**
   * Punto (cámara del arma, out) adonde va la mano hacia lo que se toca: la misma posición en pantalla que el punto del
   * mundo (corregido el campo de visión), dentro de los límites del gesto y a su distancia. Sin punto, el de por defecto.
   */
  interactAim(kind, info, out, up = 0) {
    const a = AIM[kind];
    let sx = a.sx;
    let sy = a.sy;
    let depth = AIM_DEFAULT_DEPTH;
    this._intAimDist = Infinity;
    const tg = this._intTarget;
    const cam = info.driveCamera;
    if (tg?.has && cam?.isPerspectiveCamera) {
      cam.updateMatrixWorld();
      _p.set(tg.x, tg.y + up, tg.z).applyMatrix4(cam.matrixWorldInverse);
      this._intAimDist = _p.length();
      depth = clampTo(this._intAimDist, a.depth);
      // Puerta fuera del alcance: el empujón corto, a media distancia
      if (kind === 'door' && this._intAimDist > DOOR_REACH_M) depth = DOOR_SHORT_DEPTH;
      if (_p.z < -0.15) {
        // Su posición en pantalla (NDC de la cámara del juego)
        const tanG = Math.tan((cam.fov * Math.PI) / 360);
        sx = _p.x / -_p.z / (tanG * cam.aspect);
        sy = _p.y / -_p.z / tanG;
      } else {
        // Detrás o a los pies: lo más abajo que se puede, hacia su lado
        sx = _p.x >= 0 ? a.x[1] : a.x[0];
        sy = a.y[0];
      }
    }
    // La misma posición en la pantalla de la cámara del arma (su campo de visión es otro)
    const tv = Math.tan((this.camera.fov * Math.PI) / 360);
    return out.set(clampTo(sx, a.x) * tv * this.camera.aspect, clampTo(sy, a.y) * tv, -1).normalize().multiplyScalar(depth);
  },

  /**
   * Postura de las manos de cada gesto en _pos/_dir/_palm/_pole/_grip. Devuelve qué manos se usan ([izquierda, derecha]).
   */
  interactPose(kind, smp, info, arms = this.packArms) {
    const act = smp.act;
    const act2 = smp.act2;
    switch (kind) {
      case 'door': {
        // La izquierda a la manija: empujar con la palma abierta (se acerca y empuja) o agarrarla y tirar hacia el cuerpo
        // (el punto ya calculado este fotograma en doorLean)
        const push = this._intTarget?.push !== false;
        _c.copy(_doorAim);
        _n.copy(_c).normalize();
        // (fuera del alcance, un empujón corto en el aire hacia ella; al alcance la palma toca la hoja y la empuja)
        const short = this._intAimDist > DOOR_REACH_M;
        if (push) {
          _pos[0].copy(_c).addScaledVector(_n, short ? -0.03 + 0.06 * act : -0.05 + 0.08 * act);
          _dir[0].set(0.12, 0.85, -0.5);
          _palm[0].set(0.08, 0.05, -1);
          _grip[0] = 'open';
        } else {
          _pos[0].copy(_c).addScaledVector(_n, (short ? -0.07 : -0.12) * act);
          _pos[0].x -= 0.03 * act;
          _dir[0].set(0.3, -0.2, -0.93);
          _palm[0].set(0.2, -1, 0.1);
          _grip[0] = smp.inL > 0.85 ? 'grip' : 'open';
        }
        return USED_L;
      }
      case 'loot': {
        // La izquierda baja al objeto, lo agarra y lo lleva al chaleco
        this.interactAim('loot', info, _c);
        _pos[0].copy(_c).lerp(setArr(_a, POCKET), act2);
        _dir[0].set(0.1, -0.65, -0.75).lerp(_a.set(0.55, -0.1, -0.8), act2);
        _palm[0].set(0.05, -0.95, 0.25).lerp(_a.set(0.6, -0.5, 0.6), act2);
        _grip[0] = act > 0.5 ? 'fist' : 'open';
        return USED_L;
      }
      case 'gift':
      case 'crate': {
        // Las dos manos a los lados del regalo (lo agarran y abren la caja tirando hacia arriba y afuera) o al borde de
        // la tapa de la caja militar (la levantan)
        this.interactAim(kind, info, _c);
        const gift = kind === 'gift';
        for (let i = 0; i < 2; i++) {
          const sg = i ? 1 : -1;
          if (gift) {
            _pos[i].copy(_c).add(_a.set(sg * (0.11 + 0.06 * act2), 0.035 + 0.1 * act2, 0.02 * act2));
            _dir[i].set(-sg * 0.3, -0.55, -0.78);
            _palm[i].set(-sg, -0.2, 0.05);
          } else {
            _pos[i].copy(_c).add(_a.set(sg * 0.13, 0.02 + 0.12 * act2, 0.02 - 0.03 * act2));
            _dir[i].set(-sg * 0.12, -0.3, -0.95);
            _palm[i].set(-sg * 0.1, -1, 0.15);
          }
          _grip[i] = act > 0.5 && act2 < 0.9 ? 'grip' : 'open';
        }
        return USED_LR;
      }
      case 'flip': {
        // Las dos palmas contra el vehículo a la altura del pecho, empujando a golpes
        const sh = smp.shove;
        for (let i = 0; i < 2; i++) {
          const sg = i ? 1 : -1;
          _pos[i].set(sg * FLIP_AT[0], FLIP_AT[1] + 0.012 * sh, FLIP_AT[2] - FLIP_SHOVE * sh + 0.06 * (1 - act));
          _dir[i].set(-sg * 0.15, 0.9, -0.35);
          _palm[i].set(0, 0.1, -1);
          _grip[i] = 'open';
        }
        return USED_LR;
      }
      case 'vault': {
        // Baranda: la izquierda baja al borde (palma abajo) y se queda atrás mientras el cuerpo pasa por encima
        _pos[0].set(-VAULT_HAND[0], VAULT_HAND[1] - 0.05 * act, VAULT_HAND[2] + 0.1 * act);
        _dir[0].set(0.2, -0.2, -0.96);
        _palm[0].set(0.05, -1, 0.1);
        _grip[0] = 'open';
        return USED_L;
      }
      case 'vault_climb': {
        // Reja alta: las dos manos agarradas arriba del borde, tiran (bajan hacia el pecho al subir el cuerpo) y empujan
        // al pasar por encima (bajan del todo, abiertas)
        for (let i = 0; i < 2; i++) {
          const sg = i ? 1 : -1;
          _pos[i].set(sg * CLIMB_HIGH[0], CLIMB_HIGH[1], CLIMB_HIGH[2]).lerp(_a.set(sg * CLIMB_PULL[0], CLIMB_PULL[1], CLIMB_PULL[2]), act);
          _pos[i].lerp(_a.set(sg * CLIMB_PUSH[0], CLIMB_PUSH[1], CLIMB_PUSH[2]), act2);
          _dir[i].set(-sg * 0.1, 0.55 - 0.9 * act, -0.85);
          _palm[i].set(0, -0.35 - 0.6 * act, -0.9 + 0.8 * act);
          _grip[i] = act2 < 0.5 ? 'grip' : 'open';
        }
        return USED_LR;
      }
      case 'vault_hood': {
        // Capó: las dos palmas abajo sobre la lámina (la derecha más atrás) y se quedan mientras se desliza por encima
        for (let i = 0; i < 2; i++) {
          const sg = i ? 1 : -1;
          _pos[i].set(sg * HOOD_HAND[0], HOOD_HAND[1] - 0.04 * act, HOOD_HAND[2] + (0.1 + 0.03 * sg) * act + (i ? 0.04 : 0));
          _dir[i].set(-sg * 0.2, -0.2, -0.96);
          _palm[i].set(0, -1, 0.1);
          _grip[i] = 'open';
        }
        return USED_LR;
      }
      case 'window': {
        // Antebrazo izquierdo cruzado delante de la cara, codo adelante: golpe al vidrio al saltar
        setArr(_pos[0], WINDOW_AT).add(_a.set(0, 0.015 * act, -0.11 * act));
        _dir[0].set(1, 0.12, 0.1);
        _palm[0].set(0, -0.15, 1);
        setArr(_pole[0], WINDOW_POLE);
        _grip[0] = 'fist';
        return USED_L;
      }
      case 'drone_launch': {
        // Palmas arriba bajo el dron, impulso hacia arriba soltándolo y las manos bajan al mando, que sube
        for (let i = 0; i < 2; i++) {
          const sg = i ? 1 : -1;
          _pos[i].set(sg * CUP_AT[0], CUP_AT[1], CUP_AT[2]).lerp(_a.set(sg * TOSS_AT[0], TOSS_AT[1], TOSS_AT[2]), act);
          _dir[i].set(-sg * 0.1, 0.15 + 0.5 * act, -1);
          _palm[i].set(-sg * 0.1, 1, 0.05 + 0.3 * act);
          _grip[i] = act < 0.55 ? 'open' : act2 < 0.5 ? 'release' : 'thumbs';
          if (act2 > 0) {
            this.controllerHand(i, _b, _w, _n, arms);
            _pos[i].lerp(_b, act2);
            _dir[i].lerp(_w, act2);
            _palm[i].lerp(_n, act2);
          }
        }
        return USED_LR;
      }
      default: {
        // Coger el mando y soltarlo: las dos manos en sus empuñaduras, los pulgares en las palancas
        for (let i = 0; i < 2; i++) {
          this.controllerHand(i, _pos[i], _dir[i], _palm[i], arms);
          _grip[i] = 'thumbs';
        }
        return USED_LR;
      }
    }
  },

  /** Mando del dron en la vista: de abajo a las manos (k = 1 sostenido delante del pecho). */
  placeController(k) {
    let g = this._intProp;
    if (!g) g = this.prepareInteractProps()[0];
    if (g.parent !== this.camera) this.camera.add(g);
    g.visible = k > 1e-3;
    if (!g.visible) return;
    setArr(g.position, PROP_LOW.pos).lerp(setArr(_a, PROP_HOLD.pos), k);
    g.quaternion.setFromEuler(_euler.set(PROP_LOW.rx + (PROP_HOLD.rx - PROP_LOW.rx) * k, 0, 0));
    g.updateMatrix();
  },

  /**
   * Postura de la mano i en el mando (cámara): dedos y palma del marco del mando, y el centro de la palma donde queda la
   * yema del pulgar (agarre 'thumbs') sobre el capuchón de su palanca; los demás dedos rodean la empuñadura por debajo.
   */
  controllerHand(i, outPos, outDir, outPalm, arms = null) {
    const g = this._intProp;
    const stick = CONTROLLER_STICKS[SIDE_P[i]];
    if (g) _pq.copy(g.quaternion);
    else _pq.setFromEuler(_euler.set(PROP_HOLD.rx, 0, 0));
    setArr(outPos, stick).setY(stick[1] + CTRL_THUMB_UP).applyQuaternion(_pq);
    if (g) outPos.add(g.position);
    else outPos.add(setArr(_a, PROP_HOLD.pos));
    setArr(outDir, CTRL_DIR[i]).applyQuaternion(_pq);
    setArr(outPalm, CTRL_PALM[i]).applyQuaternion(_pq);
    if (arms?.isPack) {
      // Del pulgar al centro de la palma con la mano ya girada (en la cámara)
      const p = SIDE_P[i];
      const hand = i ? arms.rightHand : arms.leftHand;
      arms.orientHand(SIDE[i], outDir, outPalm, _qId, _q2);
      const k = hand.getWorldScale(_sc).x;
      _off.copy(i ? arms.palmR : arms.palmL).sub(thumbTipLocal(arms, p)).multiplyScalar(k).applyQuaternion(_q2);
      outPos.add(_off);
    }
    return outPos;
  }
};
