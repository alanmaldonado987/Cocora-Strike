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
import {
  INTERACT_SPECS, createInteractState, createInteractSample, startInteract, releaseInteract, cancelInteract, stepInteractState,
  interactDuration
} from './interactTimeline.js';
import { createDroneController, disposeDroneController, CONTROLLER_GRIPS } from './interactProps.js';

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
  door: Object.freeze({ sx: -0.35, sy: -0.1, x: Object.freeze([-0.8, 0.25]), y: Object.freeze([-0.75, 0.35]), depth: Object.freeze([0.42, 0.6]) }),
  loot: Object.freeze({ sx: -0.1, sy: -0.75, x: Object.freeze([-0.6, 0.4]), y: Object.freeze([-0.85, -0.25]), depth: Object.freeze([0.42, 0.58]) }),
  gift: Object.freeze({ sx: 0, sy: -0.6, x: Object.freeze([-0.35, 0.35]), y: Object.freeze([-0.8, -0.2]), depth: Object.freeze([0.42, 0.56]) }),
  crate: Object.freeze({ sx: 0, sy: -0.55, x: Object.freeze([-0.35, 0.35]), y: Object.freeze([-0.8, -0.2]), depth: Object.freeze([0.42, 0.56]) })
});
/** Empujar una puerta: la palma en la hoja a esta altura sobre la manija (m), a la altura del pecho. */
const DOOR_PUSH_UP = 0.3;
/** Recoger: adonde se lleva lo cogido (al chaleco, abajo a la izquierda). */
const POCKET = Object.freeze([-0.14, -0.46, -0.3]);
/** Ventana: el antebrazo izquierdo cruzado delante de la cara, el codo adelante (rompe el vidrio al saltar). */
const WINDOW_AT = Object.freeze([0.04, -0.16, -0.34]);
const WINDOW_POLE = Object.freeze([-0.5, -0.35, -0.9]);
/** Enderezar: las dos palmas al vehículo a la altura del pecho (cámara, m) y cuánto empuja cada golpe. */
const FLIP_AT = Object.freeze([0.15, -0.17, -0.47]);
const FLIP_SHOVE = 0.07;
/** Dron: las manos juntas con las palmas arriba (el dron encima), el impulso hacia arriba y el mando. */
const CUP_AT = Object.freeze([0.075, -0.3, -0.42]);
const TOSS_AT = Object.freeze([0.1, -0.05, -0.52]);
const PROP_HOLD = Object.freeze({ pos: Object.freeze([0, -0.15, -0.36]), rx: 0.85 });
const PROP_LOW = Object.freeze({ pos: Object.freeze([0.02, -0.62, -0.3]), rx: 0.45 });
/** Manos en el mando (su marco): el centro de la palma un poco bajo la empuñadura, dedos adelante y palma arriba-dentro. */
const CTRL_PALM_OFF = Object.freeze([0, -0.012, 0.006]);
const CTRL_DIR = Object.freeze([Object.freeze([0.3, 0.05, -0.95]), Object.freeze([-0.3, 0.05, -0.95])]);
const CTRL_PALM = Object.freeze([Object.freeze([0.55, 0.8, 0.1]), Object.freeze([-0.55, 0.8, 0.1])]);
/** Agarres de los brazos del soldado (respaldo: handGrip.GRIP_POSES) para los de fpGripPoses que no tienen. */
const LEGACY_GRIP = Object.freeze({ open: 'relaxed', release: 'relaxed', grip: 'fist', fist: 'fist', relaxed: 'relaxed' });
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
/** Postura de cada mano en este fotograma (cámara): punto (centro de la palma), dedos, palma y polo del codo. */
const _pos = [new THREE.Vector3(), new THREE.Vector3()];
const _dir = [new THREE.Vector3(), new THREE.Vector3()];
const _palm = [new THREE.Vector3(), new THREE.Vector3()];
const _pole = [new THREE.Vector3(), new THREE.Vector3()];
const _grip = ['relaxed', 'relaxed'];
/** Hombros de reposo medidos de cada rig de brazos (measureDriveRest). */
const _rests = new WeakMap();

const setArr = (v, a) => v.set(a[0], a[1], a[2]);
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
    if (this.currentWeapon === 'throwable' && (this.cooking || this.throwPlan)) return 0;
    const s = (this._intSt ??= createInteractState());
    const smp = (this._intSmp ??= createInteractSample());
    // Enderezar ya en marcha: sigue (los avisos de E llegan cada 0,25 s)
    if (spec.hold && s.mode === 'active' && s.kind === kind) return 0;
    const lowered = s.mode === 'idle' ? 0 : smp.lower;
    startInteract(s, kind);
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
    return spec.switchAt || interactDuration(kind);
  },

  /** Se soltó E (o el vehículo ya está derecho): las manos se apartan y el arma vuelve. */
  releaseInteractHold(kind) {
    const s = this._intSt;
    if (s && s.kind === kind) releaseInteract(s);
  },

  /** Disparar (o lanzar): el gesto se corta y el arma sube rápido (en el próximo update). */
  interruptInteract() {
    if (this._intSt && this._intSt.mode === 'active') this._intInterrupt = true;
  },

  /** Cambio de arma, partida nueva: nada a medias. dispose: además se libera el mando del dron. */
  resetInteract(dispose = false) {
    if (this._intSt) cancelInteract(this._intSt, false);
    this._intInterrupt = false;
    this.interactLower = 0;
    this.interactHide = false;
    this.hideInteractProps();
    if (dispose) this.disposeInteract();
  },

  /** ¿Hay un gesto en marcha (o el arma aún subiendo tras él)? */
  interactBusy() {
    return Boolean(this._intSt && this._intSt.mode !== 'idle');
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
    if (!s || s.mode === 'idle') {
      this.interactLower = 0;
      this.interactHide = false;
      this._intInterrupt = false;
      if (this._intShown) this.hideInteractProps();
      return;
    }
    const smp = this._intSmp;
    if (hard) cancelInteract(s, false);
    else if (s.mode === 'active' && (info.isHealing || info.reloading || info.aimingZoom || this.cooking || this._intInterrupt)) {
      cancelInteract(s, true, smp.lower);
    }
    this._intInterrupt = false;
    stepInteractState(s, dt, smp);
    this.interactLower = smp.lower;
    this.interactHide = smp.hide;
    if (!smp.hide && this._intShown) this.hideInteractProps();
  },

  /** Oculta el mando (los brazos los ocultan o reusan los demás caminos de solveArms). */
  hideInteractProps() {
    if (this._intProp) this._intProp.visible = false;
    if (this._intShown && this.packArms && !this._driveArmsShown && !this.healHide) this.packArms.root.visible = false;
    this._intShown = false;
  },

  /** Libera el mando del dron (se vuelve a crear al usarlo). */
  disposeInteract() {
    disposeDroneController(this._intProp);
    this._intProp = null;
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
    this.placeInteractShoulders(arms, bx, by);
    // Postura de cada mano según el gesto
    for (let i = 0; i < 2; i++) {
      setArr(_pole[i], POLE[i]);
      _grip[i] = 'relaxed';
    }
    const used = this.interactPose(kind, smp, info);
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
  },

  /** Brazos del pack colgados de la cámara con los hombros del cuerpo (como al curarse); los del soldado, en reposo. */
  placeInteractShoulders(arms, bx, by) {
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
    _a.set(bx, SHOULDER[1] + by, SHOULDER[2]);
    arms.root.position.copy(rest.mid).applyQuaternion(rest.align).negate().add(_a);
    arms.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const sh = arms.bones.get(SIDE[i] + 'Shoulder');
      this.camera.localToWorld(_a.set((i === 0 ? -1 : 1) * SHOULDER[0] + bx, SHOULDER[1] + by, SHOULDER[2]));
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
    let depth = a.depth[1];
    const tg = this._intTarget;
    const cam = info.driveCamera;
    if (tg?.has && cam?.isPerspectiveCamera) {
      cam.updateMatrixWorld();
      _p.set(tg.x, tg.y + up, tg.z).applyMatrix4(cam.matrixWorldInverse);
      depth = clampTo(_p.length(), a.depth);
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
  interactPose(kind, smp, info) {
    const act = smp.act;
    const act2 = smp.act2;
    switch (kind) {
      case 'door': {
        // La izquierda a la manija: empujar con la palma abierta (se acerca y empuja) o agarrarla y tirar hacia el cuerpo
        const push = this._intTarget?.push !== false;
        this.interactAim('door', info, _c, push ? DOOR_PUSH_UP : 0);
        _n.copy(_c).normalize();
        if (push) {
          _pos[0].copy(_c).addScaledVector(_n, -0.04 + 0.1 * act);
          _dir[0].set(0.12, 0.85, -0.5);
          _palm[0].set(0.08, 0.05, -1);
          _grip[0] = 'open';
        } else {
          _pos[0].copy(_c).addScaledVector(_n, -0.12 * act);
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
          _grip[i] = act < 0.55 ? 'open' : act2 < 0.5 ? 'release' : 'grip';
          if (act2 > 0) {
            this.controllerHand(i, _b, _w, _n);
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
          this.controllerHand(i, _pos[i], _dir[i], _palm[i]);
          _grip[i] = 'grip';
        }
        return USED_LR;
      }
    }
  },

  /** Mando del dron en la vista: de abajo a las manos (k = 1 sostenido delante del pecho). */
  placeController(k) {
    let g = this._intProp;
    if (!g) {
      g = this._intProp = createDroneController();
      this.camera.add(g);
    }
    if (g.parent !== this.camera) this.camera.add(g);
    g.visible = k > 1e-3;
    if (!g.visible) return;
    setArr(g.position, PROP_LOW.pos).lerp(setArr(_a, PROP_HOLD.pos), k);
    g.quaternion.setFromEuler(_euler.set(PROP_LOW.rx + (PROP_HOLD.rx - PROP_LOW.rx) * k, 0, 0));
    g.updateMatrix();
  },

  /** Postura de la mano i en el mando: centro de la palma, dedos y palma (cámara). */
  controllerHand(i, outPos, outDir, outPalm) {
    const g = this._intProp;
    const grip = CONTROLLER_GRIPS[SIDE_P[i]];
    if (!g) {
      setArr(outPos, PROP_HOLD.pos);
      outPos.x += grip[0];
    } else {
      _pq.copy(g.quaternion);
      outPos.set(grip[0] + CTRL_PALM_OFF[0], grip[1] + CTRL_PALM_OFF[1], grip[2] + CTRL_PALM_OFF[2]).applyQuaternion(_pq).add(g.position);
    }
    if (g) {
      setArr(outDir, CTRL_DIR[i]).applyQuaternion(_pq);
      setArr(outPalm, CTRL_PALM[i]).applyQuaternion(_pq);
    } else {
      setArr(outDir, CTRL_DIR[i]);
      setArr(outPalm, CTRL_PALM[i]);
    }
    return outPos;
  }
};
