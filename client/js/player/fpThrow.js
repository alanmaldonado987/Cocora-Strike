// client/js/player/fpThrow.js
// Lanzamiento de explosivos en primera persona sobre el viewmodel (métodos mezclados en FirstPersonWeaponRig de
// viewmodel.js). La pose sale de throwMotion.js; aquí se aplica al pivote del explosivo, al cuerpo (giro y bajada de los
// brazos del pack), a la mano izquierda (delante apuntando, recogida al lanzar, sosteniendo al colocar), la cuchara que
// sale volando al soltar y el punto del mundo de donde sale el proyectil (también el cohete del RPG-7).
// El reloj del gesto lo pone el controlador (grenadeThrow.syncThrowRig → this.throwClock) y el envío al servidor
// coincide con el fotograma de soltar: releaseThrowNow oculta el explosivo en ese mismo fotograma.
// Sin asignaciones por fotograma: temporales del módulo y la cuchara creada una vez.

import * as THREE from 'three';
import { EXPLOSIVES } from '/shared/config.js';
import { throwTraits, sampleThrowMotion, createThrowPose } from './throwMotion.js';
import { projectViewmodelPoint } from './muzzleProject.js';
import { throwableView } from './fpArms.js';
import { createDetonatorModel, setDetonatorState } from '../world/explosiveModels.js';
import { applyFirstPersonMaterials } from './fpWeaponMaterial.js';

/**
 * Mano izquierda con el explosivo (espacio de la cámara, m): preparada delante abajo (anilla, mechero), delante
 * apuntando con el brazo atrás (como en los shooters modernos) y recogida al pecho al lanzar; al colocar, a la
 * izquierda del explosivo (SUPPORT_OFF desde su centro). CHEST: eje del giro del cuerpo.
 */
const LEFT_READY = new THREE.Vector3(-0.1, -0.27, -0.36);
const LEFT_AIM = new THREE.Vector3(-0.15, -0.13, -0.47);
const LEFT_TUCK = new THREE.Vector3(-0.09, -0.36, -0.24);
const SUPPORT_OFF = new THREE.Vector3(-0.085, -0.03, 0.015);
const CHEST = new THREE.Vector3(0.04, -0.22, -0.02);
/** Orientación de la izquierda apuntando (dedos, palma) y sosteniendo (espacio de la cámara). */
const AIM_DIR = new THREE.Vector3(0.05, 0.25, -1);
const AIM_PALM = new THREE.Vector3(0.75, -0.65, 0);
const SUPPORT_DIR = new THREE.Vector3(0.35, 0.15, -1);
const SUPPORT_PALM = new THREE.Vector3(0.85, 0.45, 0);
const _Y = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _box = new THREE.Box3();
// Cuchara (palanca) de las granadas: sale volando al soltar
const _spoonGeo = new THREE.BoxGeometry(0.009, 0.062, 0.016);
const _spoonMat = new THREE.MeshStandardMaterial({ color: '#8b8f86', roughness: 0.45, metalness: 0.7 });
const SPOON_LIFE_S = 0.8;
const _sv = new THREE.Vector3();
/**
 * Detonador (tarea 17): subir o bajar (s, el C4 baja y sube el detonador a mitad), el pulgar quita el seguro (s) y la
 * palanca: apretar, sostener y soltar (s). Dónde va en el puño, en el espacio del C4 en la mano (su empuñadura medida,
 * fpArms.THROWABLE_HOLDS), y su giro.
 */
const DET_SWAP_S = 0.3;
const DET_SAFETY_S = 0.18;
const DET_PRESS = Object.freeze({ downS: 0.06, holdS: 0.16, upS: 0.3 });
const DET_AT = new THREE.Vector3(0.05, 0.065, -0.055);
const DET_ROT = new THREE.Euler(-1.1, 0, 0.15);
const _detOut = { shown: false, dip: 0, up: 0 };

export const fpThrowMethods = {
  /** Rasgos del explosivo en mano (throwMotion.throwTraits), recalculados solo al cambiar de tipo. */
  throwTraitsNow() {
    const skin = this.skins.throwable;
    if (this._throwTraitsSkin !== skin || !this._throwTraits) {
      this._throwTraitsSkin = skin;
      this._throwTraits = throwTraits(skin, EXPLOSIVES[skin]);
    }
    return this._throwTraits;
  },

  /** El controlador soltó el botón: empieza el gesto (plan de throwMotion.planThrow). */
  beginThrow(plan) {
    this.throwPlan = plan;
    this._throwReleased = false;
    // Clic rápido sin haber llegado a mantener: la anilla se quita igual (comprimida)
    if (this.throwTraitsNow().prep === 'pin' && !plan.burnt && !this.pinFall && !(this.pinT > 0)) this._pinStartPending = true;
  },

  /** Fotograma del envío al servidor: el explosivo deja la mano ya en este fotograma (y la cuchara sale volando). */
  releaseThrowNow() {
    this._throwReleased = true;
    const wm = this.models.throwable?.userData.weaponMesh;
    if (wm) {
      if (this.throwTraitsNow().spoon && wm.visible) this.launchSpoon(wm);
      wm.visible = false;
    }
    if (this.flameProps) this.flameProps.rag.visible = false;
  },

  /** Cancelado antes de soltar (muerto, fuera del suelo): vuelve a la pose de reposo con su pasador. */
  cancelThrow() {
    this.throwPlan = null;
    this._throwReleased = false;
    this._pinStartPending = false;
    this.restorePin();
  },

  /** Cambio de arma: nada a medias. */
  resetThrow() {
    this.throwPlan = null;
    this._throwReleased = false;
    this._pinStartPending = false;
    this.holdT = 0;
    this.throwLeftReady = 0;
    if (this.spoon) this.spoon.mesh.visible = false;
  },

  /** El controlador dio el gesto por acabado (fin, o se prepara el siguiente mientras el brazo aún baja). */
  endThrow() {
    if (this.throwPlan) this.finishThrow();
  },

  /**
   * Acabó el gesto: el pasador a la siguiente, que sube desde abajo (sin ninguno, this.throwNone: la mano queda vacía
   * hasta que el servidor cambia de arma).
   */
  finishThrow() {
    this.throwPlan = null;
    this._throwReleased = false;
    this.restorePin();
    if (!this.throwNone) {
      this._equipS.value = 0;
      this._equipS.vel = 0;
    }
  },

  /**
   * Cada fotograma con un explosivo en mano: pose en this.throwPose. Devuelve si el explosivo no se dibuja en la mano.
   * @param {number} dt
   */
  stepThrow(dt) {
    this.throwPose ??= createThrowPose();
    const tr = this.throwTraitsNow();
    let plan = this.throwPlan;
    // El controlador acabó el gesto (o empezó a preparar otro): se cierra aquí también
    if (plan && !(this.throwClock >= 0)) {
      this.finishThrow();
      plan = null;
    }
    if (!plan) this.holdT = this.cooking ? (this.holdT || 0) + dt : 0;
    let pose = sampleThrowMotion(tr, plan ? plan.heldS : this.holdT, plan ? this.throwClock : -1, plan, this.throwPose);
    if (plan && pose.done) {
      this.finishThrow();
      pose = sampleThrowMotion(tr, 0, -1, null, this.throwPose);
    }
    // Izquierda preparada delante mientras se mantiene o hasta soltar (por encima del hombro)
    const want = tr.style === 'overhand' && (this.cooking || (this.throwPlan && !this._throwReleased && !pose.released)) ? 1 : 0;
    this.throwLeftReady = (this.throwLeftReady || 0) + (want - (this.throwLeftReady || 0)) * (1 - Math.exp(-dt * 12));
    this.updateSpoon(dt);
    return pose.hidden || (this._throwReleased && Boolean(this.throwPlan)) || (!this.throwPlan && Boolean(this.throwNone));
  },

  /**
   * Cuerpo: los brazos del pack (colgados de la cámara) giran alrededor del pecho con el brazo y bajan al agacharse.
   * @param {THREE.Vector3} root posición de los brazos (espacio de la cámara)
   * @param {THREE.Quaternion} rootQ su giro
   */
  applyThrowBody(root, rootQ) {
    const p = this.throwPose;
    if (!p || (!p.twist && !p.dip)) return;
    _q.setFromAxisAngle(_Y, p.twist);
    root.sub(CHEST).applyQuaternion(_q).add(CHEST);
    root.y += p.dip;
    rootQ.premultiply(_q);
  },

  /**
   * Mano izquierda (brazos del pack): objetivo en el mundo (out) entre el reposo `rest` (cámara), preparada, apuntando,
   * recogida o sosteniendo; deja en this._throwLeftQ su giro (mundo) y devuelve cuánto pesa ese giro (0..1).
   * @param {THREE.Vector3} out
   * @param {THREE.Vector3} rest
   * @param {THREE.Object3D} wMesh explosivo en mano
   * @param {import('./fpArms.js').FpArms} arms
   * @param {THREE.Quaternion} camQuat giro de la cámara (mundo)
   */
  throwLeftTarget(out, rest, wMesh, arms, camQuat) {
    const p = this.throwPose;
    this._throwLeftQ ??= new THREE.Quaternion();
    out.copy(rest);
    if (!p) {
      this.camera.localToWorld(out);
      return 0;
    }
    let w = 0;
    if (this.throwTraitsNow().style !== 'overhand') {
      // Con las dos manos: el puño izquierdo en su sitio del explosivo (fpArms.THROWABLE_HOLDS.support) o, sin él, a la
      // izquierda de su centro; con el detonador en la derecha, la izquierda baja
      const hv = throwableView(this.skins.throwable);
      wMesh.updateWorldMatrix(true, false);
      if (hv.support) wMesh.localToWorld(_v.fromArray(hv.support));
      else wMesh.getWorldPosition(_v);
      this.camera.worldToLocal(_v);
      if (!hv.support) _v.add(SUPPORT_OFF);
      const sup = p.support * (1 - (this._det?.up || 0));
      out.lerp(_v, sup);
      w = sup;
      if (w > 0.01) {
        arms.orientHand('Left', hv.leftDir ? _sv.fromArray(hv.leftDir) : SUPPORT_DIR, hv.leftPalm ? _w.fromArray(hv.leftPalm) : SUPPORT_PALM, camQuat, this._throwLeftQ);
      }
    } else {
      out.lerp(LEFT_READY, this.throwLeftReady || 0);
      out.lerp(LEFT_AIM, p.aim);
      out.lerp(LEFT_TUCK, p.tuck);
      w = p.aim;
      if (w > 0.01) arms.orientHand('Left', AIM_DIR, AIM_PALM, camQuat, this._throwLeftQ);
    }
    this.camera.localToWorld(out);
    return w;
  },

  /** Gira la mano izquierda hacia this._throwLeftQ con peso w (tras el IK). */
  orientThrowLeft(arms, w) {
    if (!(w > 0.01) || !this._throwLeftQ) return;
    arms.leftHand.getWorldQuaternion(_q).slerp(this._throwLeftQ, Math.min(1, w));
    arms.setHandWorldQuat(arms.leftHand, _q);
  },

  /**
   * Centro de un objeto del viewmodel proyectado al mundo (mismo punto de la pantalla a su profundidad, como la boca:
   * muzzleProject.projectViewmodelPoint) en out ({x, y, z}). El centro local se mide una vez por objeto.
   */
  viewmodelCenterWorld(obj, out, worldCam) {
    const ud = obj.userData;
    obj.updateWorldMatrix(true, true);
    if (!ud.fpCenter) {
      _box.setFromObject(obj).getCenter(_v);
      ud.fpCenter = obj.worldToLocal(_v).clone();
    }
    obj.localToWorld(_v.copy(ud.fpCenter));
    this.camera.updateMatrixWorld();
    this.camera.worldToLocal(_v);
    if (!projectViewmodelPoint(_v, this.camera, worldCam, Math.max(0.3, -_v.z), _w)) return null;
    out.x = _w.x;
    out.y = _w.y;
    out.z = _w.z;
    return out;
  },

  /** Dónde está el explosivo en la mano, en el mundo (de ahí sale el proyectil propio); null si no se ve. */
  getThrowReleaseWorld(out, worldCam) {
    const wm = this.models.throwable?.userData.weaponMesh;
    if (this.currentWeapon !== 'throwable' || !wm || !this.pivot.visible || this._fpView === 'wait') return null;
    return this.viewmodelCenterWorld(wm, out, worldCam);
  },

  /** Dónde está el cohete montado en la boca del RPG-7, en el mundo (sale de ahí al disparar); null si no hay. */
  getRocketWorld(out, worldCam) {
    if (this.currentWeapon !== 'rocket_launcher' || !this.pivot.visible || this._fpView === 'wait') return null;
    const wm = this.models.rocket_launcher?.userData.weaponMesh;
    const rk = wm ? this.rocketParts(wm) : null;
    if (!rk?.part) return null;
    return this.viewmodelCenterWorld(rk.part, out, worldCam);
  },

  /**
   * Detonador del C4 en la mano derecha (el controlador pone this.detonatorWanted: grenadeThrow.detonatorUp). Baja el C4 y
   * sube el detonador en su lugar (a mitad del gesto), el pulgar abate el seguro y la palanca se aprieta al pulsar
   * (pressDetonator). Devuelve { shown, dip (0..1, cuánto baja la mano en el cambio), up (0..1, detonador arriba) }.
   * @param {number} dt
   * @param {THREE.Object3D | null} wMesh C4 en la mano
   */
  stepDetonator(dt, wMesh) {
    const d = (this._det ??= { t: 0, safety: 0, press: -1, model: null, hidden: false });
    const want = Boolean(this.detonatorWanted) && this.currentWeapon === 'throwable' && Boolean(wMesh);
    d.t = Math.min(1, Math.max(0, d.t + (want ? dt : -dt) / DET_SWAP_S));
    const shown = d.t > 0.5 && Boolean(wMesh);
    d.safety = want && d.t >= 1 ? Math.min(1, d.safety + dt / DET_SAFETY_S) : Math.max(0, d.safety - dt / 0.12);
    let press = 0;
    if (d.press >= 0) {
      d.press += dt;
      const P = DET_PRESS;
      if (d.press < P.downS) press = d.press / P.downS;
      else if (d.press < P.downS + P.holdS) press = 1;
      else if (d.press < P.downS + P.holdS + P.upS) press = 1 - (d.press - P.downS - P.holdS) / P.upS;
      else d.press = -1;
    }
    if (shown || d.model) this.placeDetonator(d, shown ? wMesh : null, d.safety, press);
    const k = Math.min(1, Math.abs(2 * d.t - 1));
    _detOut.shown = shown;
    _detOut.dip = d.t > 0 && d.t < 1 ? 1 - k * k : 0;
    _detOut.up = shown ? d.t : 0;
    this._detShown = shown;
    return _detOut;
  },

  /** Cuelga el detonador del C4 en la mano (o lo quita) y oculta o devuelve las piezas del C4. */
  placeDetonator(d, wMesh, safety, press) {
    if (!d.model) {
      d.model = createDetonatorModel();
      applyFirstPersonMaterials(d.model);
      d.model.position.copy(DET_AT);
      d.model.rotation.copy(DET_ROT);
    }
    const m = d.model;
    if (!wMesh) {
      if (d.hidden && m.parent) for (const c of m.parent.children) if (c !== m) c.visible = true;
      d.hidden = false;
      m.visible = false;
      return;
    }
    if (m.parent !== wMesh) {
      if (d.hidden && m.parent) for (const c of m.parent.children) if (c !== m) c.visible = true;
      wMesh.add(m);
      d.hidden = false;
    }
    if (!d.hidden) {
      for (const c of wMesh.children) if (c !== m) c.visible = false;
      d.hidden = true;
    }
    m.visible = true;
    setDetonatorState(m, safety, press);
  },

  /** ¿El seguro ya está quitado? (el controlador aprieta entonces: grenadeThrow.updateGrenadeCook) */
  detonatorArmed() {
    return Boolean(this._det && this._det.t >= 1 && this._det.safety >= 0.95);
  },

  /** Aprieta la palanca (gesto; el envío lo hace el controlador). */
  pressDetonator() {
    if (this._det) this._det.press = 0;
  },

  /** La cuchara sale de lo alto de la granada hacia arriba a la derecha, girando, y cae. */
  launchSpoon(wm) {
    if (!this.spoon) {
      const mesh = new THREE.Mesh(_spoonGeo, _spoonMat);
      mesh.visible = false;
      this.camera.add(mesh);
      this.spoon = { mesh, vel: new THREE.Vector3(), t: 0 };
    }
    const s = this.spoon;
    wm.updateWorldMatrix(true, true);
    _box.setFromObject(wm);
    _v.set((_box.min.x + _box.max.x) / 2, _box.max.y, (_box.min.z + _box.max.z) / 2);
    this.camera.updateMatrixWorld();
    s.mesh.position.copy(this.camera.worldToLocal(_v));
    s.mesh.rotation.set(0.3, 0, -0.4);
    s.vel.set(0.55 + Math.random() * 0.2, 1.3 + Math.random() * 0.3, 0.25);
    s.t = 0;
    s.mesh.visible = true;
  },

  updateSpoon(dt) {
    const s = this.spoon;
    if (!s?.mesh.visible) return;
    s.t += dt;
    s.vel.y -= 9.8 * dt;
    s.mesh.position.addScaledVector(s.vel, dt);
    s.mesh.rotation.x += dt * 14;
    s.mesh.rotation.z -= dt * 9;
    if (s.t > SPOON_LIFE_S) s.mesh.visible = false;
  }
};
