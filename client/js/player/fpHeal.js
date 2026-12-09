// client/js/player/fpHeal.js
// Curarse en primera persona (tarea 20) con los brazos del pack (fpArms.js, la ropa de cada personaje) y métodos mezclados
// en FirstPersonWeaponRig de viewmodel.js. La historia y sus tiempos son de healTimeline.js; los objetos, de healProps.js.
//
// - stepHeal (al empezar cada update): estado de la curación desde lo que dice el controlador (isHealing, healProgress,
//   healItem). healLower baja el arma en la fase holster; healHide = ya no se ve el arma sino las manos de curarse. Al
//   terminar (o tras la salida corta de una cancelación) el arma se vuelve a sacar como al equiparla (clip de sacar del
//   pack o el resorte desde abajo). Conduciendo o sin vista, se corta en el acto.
// - solveHealView: brazos colgados de la cámara, cada mano por IK de dos huesos con su giro de muñeca y el giro repartido
//   en el antebrazo (twistToForearm: la muñeca no se retuerce como un caramelo). Los objetos se colocan desde la mano ya
//   resuelta (el rollo, el estuche y el inyector siempre en el puño o en la palma, aunque el brazo no llegue).
//   Venda: la tira (healProps.buildWrapGeometry) es hija del hueso del antebrazo izquierdo y sigue su superficie medida;
//   la mano derecha lleva el rollo por delante del extremo enrollado, alrededor del antebrazo, con el trozo suelto
//   tenso entre los dos; se corta, se aprieta el extremo (esparadrapo) y queda puesta (BANDAGE_KEEP_S o hasta morir).
//   Botiquín: estuche en la palma izquierda, la derecha pinza la lengüeta de la tapa y la abre, saca el autoinyector
//   de su goma, lo clava en la cara interna del antebrazo y aprieta, lo devuelve y cierra la tapa.
// - Sonidos: onHealCue(cue, item) si alguien lo asigna (cada aviso de healTimeline una vez, al pasar su momento).
// Sin asignaciones por fotograma: temporales del módulo, objetos creados una vez por rig de brazos.

import * as THREE from 'three';
import { solveTwoBoneIK, swingElbowToPole, extendReach } from './boneIK.js';
import { healDurationMs } from '/shared/config.js';
import {
  BANDAGE_TURNS, HEAL_PHASES, BANDAGE_KEEP_S, createHealState, stepHealState, createHealSample, sampleHeal, cuesBetween
} from './healTimeline.js';
import {
  BANDAGE_DIMS, KIT_DIMS, INJECTOR_DIMS, measureLimbProfile, profileRadius, limbPointsFromSkin, buildWrapGeometry, createWrapMesh,
  setWrapAmount, healMaterials, createRollModel, setRollAmount, createStripPiece, createMedkitModel, setMedkitState,
  createInjectorModel, setInjectorState, placeStrip, twistToForearm, medkitTabPoint
} from './healProps.js';

/**
 * Hombros (cámara, m: x del derecho, alto y atrás) donde estarían los del cuerpo algo encogido, como al conducir
 * (fpDrive.js): los brazos del pack traen el hombro derecho detrás de la cámara, en el centro, y el antebrazo derecho
 * taparía la vista al llevar la mano delante.
 */
const HEAL_SHOULDER = Object.freeze([0.18, -0.27, 0.06]);
/** Muñeca izquierda (cámara, m): fuera de la vista abajo a la izquierda y donde se cura. */
const LEFT_LOW = Object.freeze({ bandage: [-0.2, -0.62, -0.28], medkit: [-0.15, -0.36, -0.42] });
const LEFT_AT = Object.freeze({ bandage: [0.1, -0.13, -0.44], medkit: [-0.17, -0.08, -0.46] });
/** Polos de los codos (cámara): el izquierdo fuera y abajo (el antebrazo cruza la vista), el derecho abajo a la derecha. */
const POLE_L = Object.freeze({ bandage: [-0.75, -0.25, -0.2], medkit: [-0.75, -0.4, -0.15] });
const POLE_R = Object.freeze([0.5, -0.65, -0.1]);
/** Bolsillo del chaleco (cámara, m): de donde sale y adonde vuelve la mano derecha, fuera de la vista. */
const POCKET = Object.freeze({ bandage: [0.17, -0.38, -0.34], medkit: [0.24, -0.34, -0.34] });
/**
 * Antebrazo izquierdo: dedos hacia la derecha y adelante; palma abajo (al subir) y luego girada hacia arriba y hacia la
 * cámara (cara interna a la vista) con twist. Botiquín: palma arriba con el estuche.
 */
const LEFT_DIR = Object.freeze({ bandage: [1, 0.15, -0.35], medkit: [0.5, 0.05, -1] });
const LEFT_PALM_DOWN = Object.freeze([0, -1, 0.1]);
const LEFT_PALM_UP = Object.freeze({ bandage: [0, 0.65, 0.75], medkit: [0.12, 1, 0.12] });
/** Tramo de la venda en el antebrazo (fracción de su largo desde el codo): de junto a la muñeca hacia el codo. */
const WRAP_SPAN = Object.freeze([0.84, 0.44]);
/** Dónde va el rollo en la mano derecha (m): delante de la palma y hacia las puntas (en los dedos, no dentro del puño). */
const ROLL_IN_HAND = Object.freeze({ palm: 0.024, along: 0.018 });
/** Cuánto va el rollo por delante del extremo enrollado (rad alrededor del antebrazo) y su holgura sobre la venda (m). */
const ROLL_LEAD = 0.85;
const ROLL_CLEAR = 0.006;
/** Dónde se clava el inyector (fracción del antebrazo desde el codo: cerca del estuche, a la vista). */
const INJECT_AT = 0.66;
/** Reparto del giro de la muñeca en el antebrazo (0..1). */
const TWIST_K = Object.freeze({ Left: 0.8, Right: 0.6 });
/** Bajada de los brazos al cancelar (m). */
const EXIT_DROP = 0.34;
/** Salida (s) si el servidor curó antes de que aquí se guardara: los brazos bajan con calma con lo que lleven. */
const EARLY_DONE_EXIT_S = 0.26;
/** Nombres de los huesos de cada lado (sin cadenas nuevas por fotograma). */
const SHOULDER_BONES = Object.freeze(['LeftShoulder', 'RightShoulder']);
const ARM_BONES = Object.freeze(['LeftArm', 'RightArm']);
/** Avisos de sonido (reutilizado). */
const _cues = [];

const _camQ = new THREE.Quaternion();
const _invCamQ = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _qc = new THREE.Quaternion();
const _qd = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _t = new THREE.Vector3();
const _w = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _rad = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _Y = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _p2 = new THREE.Vector3();
const _kx = new THREE.Vector3();
const _ky = new THREE.Vector3();
const _kz = new THREE.Vector3();
const _ft = new THREE.Vector3();
const _ft2 = new THREE.Vector3();
const _ft3 = new THREE.Vector3();
const _qPinch = new THREE.Quaternion();
const _qSlot = new THREE.Quaternion();
const _qLift = new THREE.Quaternion();
const _ip0 = new THREE.Vector3();
const _ip1 = new THREE.Vector3();
const _ipA = new THREE.Vector3();
const _ipW = new THREE.Vector3();

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const setArr = (v, a) => v.set(a[0], a[1], a[2]);

/** Antebrazo izquierdo (la articulación del codo) y su mano en los rigs de los packs (cada autor los nombra a su modo). */
const FORE_RE = /^(L_elbow|LeftForeArm|L_Forearm)/;
const HAND_RE = /^(L_wrist|LeftHand|L_Hand)/;
/** Huesos que mueven la manga del antebrazo (el rifle reparte el antebrazo en huesos de giro). */
const SLEEVE_RE = /^(L_elbow|LeftForeArm|L_Forearm|L_Foretwist)/;
/** Venda puesta de cada rig de pack (null: sin antebrazo usable). */
const _rigWraps = new WeakMap();
/** Rigs aún sin pose para medir su venda: cuándo volver a probar (performance.now, ms). */
const _rigRetryAt = new WeakMap();
const RIG_BANDAGE_RETRY_MS = 500;

/**
 * La venda puesta en el antebrazo izquierdo de un rig con su propio brazo (los packs de cada arma): el hueso de la manga
 * con más vértices (en el rifle, el de giro junto a la muñeca), la recta codo → muñeca en su espacio, el perfil medido y
 * la misma tira que en los brazos del pack, terminada y con su esparadrapo. null si no hay antebrazo usable; undefined si
 * aún no se puede medir (el rig sin pose).
 * @param {THREE.Object3D} root raíz del rig (en la escena del arma)
 * @param {THREE.Camera} camera
 */
export function buildRigBandage(root, camera) {
  let elbow = null;
  root.traverse((o) => {
    if (!elbow && o.isBone && FORE_RE.test(o.name)) elbow = o;
  });
  const hand = elbow?.children.find((c) => c.isBone && HAND_RE.test(c.name));
  if (!elbow || !hand) return null;
  // El hueso de la manga con más vértices y su malla
  let bone = null;
  let skin = null;
  let pts = null;
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    for (const b of o.skeleton.bones) {
      if (!SLEEVE_RE.test(b.name)) continue;
      const p = limbPointsFromSkin(o, b, 0.5);
      if (!pts || p.length > pts.length) {
        pts = p;
        bone = b;
        skin = o;
      }
    }
  });
  if (!bone || !skin || pts.length / 3 < 60) return null;
  // Con el rig aún sin pose (matrices nulas o no válidas: recién cargado o guardado) no se mide: se reintenta luego
  root.updateWorldMatrix(true, true);
  if (!(Math.abs(bone.matrixWorld.determinant()) > 1e-12)) return undefined;
  const o0 = bone.worldToLocal(elbow.getWorldPosition(new THREE.Vector3()));
  const w0 = bone.worldToLocal(hand.getWorldPosition(new THREE.Vector3()));
  const len = o0.distanceTo(w0);
  if (!Number.isFinite(len)) return undefined;
  if (len < 1e-6) return null;
  const axis = w0.clone().sub(o0).normalize();
  for (let i = 0; i < pts.length; i += 3) {
    pts[i] -= o0.x;
    pts[i + 1] -= o0.y;
    pts[i + 2] -= o0.z;
  }
  const unitsPerM = camera.getWorldScale(new THREE.Vector3()).x / bone.getWorldScale(new THREE.Vector3()).x;
  const profile = measureLimbProfile(pts, axis.toArray(), 0, len, { q: 0.95 });
  const geo = buildWrapGeometry(profile, { tStart: len * WRAP_SPAN[0], tEnd: len * WRAP_SPAN[1], turns: BANDAGE_TURNS, scale: unitsPerM });
  // Materiales propios (se liberan con la geometría al descargarse el rig: releasePackBandage)
  const mats = healMaterials('fp');
  const group = new THREE.Group();
  group.name = 'heal_wrap_group';
  group.position.copy(o0);
  const wrap = createWrapMesh(geo, mats.gauze.clone());
  setWrapAmount(wrap, 0);
  const tapeEnd = createStripPiece(mats, 'heal_tape_end', true);
  tapeEnd.material = mats.tape.clone();
  const end = geo.userData.end;
  _a.copy(end.pos).addScaledVector(end.tangent, -0.012 * unitsPerM);
  _b.copy(end.pos).addScaledVector(end.tangent, 0.026 * unitsPerM);
  placeStrip(tapeEnd, _a, _b, geo.userData.axis, 0.028 * unitsPerM, 0.0012 * unitsPerM);
  tapeEnd.position.addScaledVector(end.normal, 0.0012 * unitsPerM);
  tapeEnd.visible = false;
  group.add(wrap, tapeEnd);
  bone.add(group);
  // El extremo hacia arriba y hacia la cámara en la pose de ahora
  camera.getWorldQuaternion(_qa);
  _b.set(0, 1, 0.5).applyQuaternion(_qa).applyQuaternion(bone.getWorldQuaternion(_qd).invert());
  _b.addScaledVector(axis, -_b.dot(axis));
  group.quaternion.setFromAxisAngle(axis, Math.atan2(_b.dot(_c.fromArray(profile.v)), _b.dot(_d.fromArray(profile.u))));
  return { bone, group, wrap, tapeEnd, on: false };
}

/**
 * Quita los objetos de curarse de unos brazos que ya no se usan: el rollo, el trozo suelto, el estuche y el inyector
 * (cuelgan de la cámara; mallas y materiales compartidos de healProps.js) y la venda de su antebrazo (su geometría,
 * medida en ese brazo, se libera).
 */
function disposeHealProps(hp) {
  for (const o of [hp.roll, hp.tail, hp.kit, hp.injector, hp.wrapGroup]) o.removeFromParent();
  hp.geo.dispose();
}

/** Medidas de la venda, el estuche y el inyector sobre un rig de brazos del pack (una vez por rig). */
function buildHealProps(arms, camera) {
  const mats = healMaterials('fp');
  const fore = arms.bones.get('LeftForeArm');
  const wrist = arms.leftHand;
  let skin = null;
  arms.scene.traverse((o) => {
    if (!skin && o.isSkinnedMesh && o.skeleton.bones.includes(fore)) skin = o;
  });
  const len = wrist.position.length();
  const axisLocal = wrist.position.clone().normalize();
  arms.resetPose();
  arms.root.updateMatrixWorld(true);
  // Unidades del hueso por metro (la cámara y la raíz de los brazos sin escala)
  const unitsPerM = 1 / fore.getWorldScale(new THREE.Vector3()).x;
  const pts = skin ? limbPointsFromSkin(skin, fore, 0.5) : new Float32Array(0);
  const profile = measureLimbProfile(pts.length ? pts : new Float32Array([0.04 * unitsPerM, 0, 0]), axisLocal.toArray(), 0, len, { q: 0.95 });
  const geo = buildWrapGeometry(profile, { tStart: len * WRAP_SPAN[0], tEnd: len * WRAP_SPAN[1], turns: BANDAGE_TURNS, scale: unitsPerM });
  const wrap = createWrapMesh(geo, mats.gauze);
  wrap.renderOrder = 1;
  // La venda y su esparadrapo en un grupo del antebrazo que gira alrededor de su eje: el principio y el final de la
  // venda quedan en la cara que mira a la cámara (wrapAngle)
  const wrapGroup = new THREE.Group();
  wrapGroup.name = 'heal_wrap_group';
  fore.add(wrapGroup);
  wrapGroup.add(wrap);
  setWrapAmount(wrap, 0);
  // Esparadrapo del extremo (en el antebrazo, sobre el final de la tira)
  const tapeEnd = createStripPiece(mats, 'heal_tape_end', true);
  const end = geo.userData.end;
  _a.copy(end.pos).addScaledVector(end.tangent, -0.012 * unitsPerM);
  _b.copy(end.pos).addScaledVector(end.tangent, 0.026 * unitsPerM);
  placeStrip(tapeEnd, _a, _b, geo.userData.axis, 0.028 * unitsPerM, 0.0012 * unitsPerM);
  tapeEnd.position.addScaledVector(end.normal, 0.0012 * unitsPerM);
  tapeEnd.visible = false;
  wrapGroup.add(tapeEnd);
  const roll = createRollModel(mats);
  const tail = createStripPiece(mats, 'heal_tail');
  const kit = createMedkitModel(mats);
  const injector = createInjectorModel(mats);
  for (const o of [roll, tail, kit, injector]) {
    o.visible = false;
    camera.add(o);
  }
  // Giro de reposo de cada mano respecto a su antebrazo y eje del antebrazo (para twistToForearm)
  const rest = new Map(arms.rest);
  const restQ = { Left: rest.get(arms.leftHand).clone(), Right: rest.get(arms.rightHand).clone() };
  const foreAxis = { Left: axisLocal.clone(), Right: arms.rightHand.position.clone().normalize() };
  // Punto del rollo en el espacio del hueso de la mano derecha
  const hs = arms.rightHand.getWorldScale(new THREE.Vector3()).x;
  const ax = arms._axes.Right;
  const rollLocal = arms.palmR.clone().addScaledVector(ax.palm, ROLL_IN_HAND.palm / hs).addScaledVector(ax.along, ROLL_IN_HAND.along / hs);
  // Línea de hombros de reposo (espacio del rig): el giro que la lleva a +X y su punto medio
  arms.resetPose();
  arms.root.position.set(0, 0, 0);
  arms.root.quaternion.identity();
  arms.root.updateMatrixWorld(true);
  const sr = arms.root.worldToLocal(arms.bones.get('RightArm').getWorldPosition(new THREE.Vector3()));
  const sl = arms.root.worldToLocal(arms.bones.get('LeftArm').getWorldPosition(new THREE.Vector3()));
  const shoulderRest = { align: new THREE.Quaternion().setFromUnitVectors(sr.clone().sub(sl).normalize(), new THREE.Vector3(1, 0, 0)), mid: sr.add(sl).multiplyScalar(0.5) };
  return { arms, fore, len, unitsPerM, profile, geo, wrapGroup, wrap, tapeEnd, roll, tail, kit, injector, restQ, foreAxis, rollLocal, shoulderRest, keepLeft: 0 };
}

export const fpHealMethods = {
  /**
   * Estado de la curación (al principio de cada update del arma): healLower (0..1, el arma baja) y healHide (las manos de
   * curarse en lugar del arma).
   * @param {number} dt
   * @param {Record<string, any>} info del controlador: isHealing, healProgress, healItem, healDurationMs, driving, alive
   */
  stepHeal(dt, info) {
    const s = (this._healSt ??= createHealState());
    this._healSmp ??= createHealSample();
    const dur = Math.max(0.2, (info.healDurationMs || healDurationMs(info.healItem)) / 1000);
    // Conduciendo o sin vista (muerto, tercera persona): se corta en el acto, sin salida
    const blocked = Boolean(info.driving) || Boolean(info.mount) || !info.visible;
    const healing = Boolean(info.isHealing) && !blocked;
    const prevT = s.mode === 'active' ? s.t : 0;
    const ev = stepHealState(s, healing, info.healItem, healing ? info.healProgress ?? -1 : 0, dur, dt, info.healDone ? true : null);
    // Una venda nueva sustituye a la que hubiera (se ve enrollarse desde cero)
    if (s.mode === 'active' && s.item === 'bandage' && this._healProps?.keepLeft > 0) {
      const hp0 = this._healProps;
      hp0.keepLeft = 0;
      setWrapAmount(hp0.wrap, 0);
      hp0.tapeEnd.visible = false;
    }
    if (s.mode === 'active') {
      _cues.length = 0;
      if (ev !== 'start' && this.onHealCue) {
        cuesBetween(s.item, prevT, s.t, s.dur, _cues);
        for (let i = 0; i < _cues.length; i++) this.onHealCue(_cues[i], s.item);
      }
      sampleHeal(s.item, s.t, s.dur, this._healSmp);
      this.healLower = this._healSmp.lower;
      this.healHide = this.healLower >= 0.999;
    } else if (s.mode === 'exit' && (blocked || (s.completed && s.lastF >= HEAL_PHASES[s.item].at(-1).from))) {
      // Curada con los brazos ya bajando (stow) o cortada sin vista: el arma sale ya
      s.mode = 'idle';
      this.endHeal(s.completed && s.item === 'bandage', !blocked);
    } else if (s.mode === 'exit') {
      // Cancelada, o curada antes de guardar (el servidor se adelantó al reloj de aquí): los brazos bajan con lo que
      // lleven y salen de la vista; en el segundo caso, sin prisa (EARLY_DONE_EXIT_S) y la venda queda puesta al final
      // (si el «curó» llega con la salida de una cancelación ya en marcha, esa sigue igual)
      if (ev === 'complete' && s.exitT === 0) s.exitS = EARLY_DONE_EXIT_S;
      this.healLower = 1;
      this.healHide = true;
    } else if (ev === 'end') {
      this.endHeal(s.completed && s.item === 'bandage', true);
    }
    // La venda puesta: hasta BANDAGE_KEEP_S o hasta morir
    const hp = this._healProps;
    if (hp && hp.keepLeft > 0 && s.mode === 'idle') {
      hp.keepLeft -= dt;
      if (hp.keepLeft <= 0 || info.alive === false) {
        hp.keepLeft = 0;
        setWrapAmount(hp.wrap, 0);
        hp.tapeEnd.visible = false;
      }
    }
    // Venda que se está poniendo: la del arma que se sacará después, preparada ya (el pack está guardado)
    if (ev === 'start' && s.item === 'bandage') this.packBandageFor(this.activePack);
    this.syncPackBandage();
  },

  /**
   * Venda puesta del rig de un pack (creada la primera vez; null si su brazo no sirve). Si aún no se puede medir (el
   * rig sin pose) se vuelve a probar pasado RIG_BANDAGE_RETRY_MS, no en cada fotograma.
   */
  packBandageFor(rig) {
    if (!rig?.root || _rigWraps.has(rig)) return (rig && _rigWraps.get(rig)) || null;
    const now = performance.now();
    if (now < (_rigRetryAt.get(rig) ?? 0)) return null;
    const w = buildRigBandage(rig.root, this.camera);
    if (w === undefined) {
      _rigRetryAt.set(rig, now + RIG_BANDAGE_RETRY_MS);
      return null;
    }
    _rigRetryAt.delete(rig);
    _rigWraps.set(rig, w);
    if (w) (this._packWraps ??= []).push(w);
    return w;
  },

  /**
   * El rig de un pack se descarga (viewmodel.releasePack, antes de rig.dispose): fuera su venda (la geometría medida en
   * su brazo y sus dos materiales clonados; la tira del esparadrapo es compartida) y su entrada.
   */
  releasePackBandage(rig) {
    _rigRetryAt.delete(rig);
    const w = _rigWraps.get(rig);
    _rigWraps.delete(rig);
    if (!w) return;
    w.group.removeFromParent();
    w.wrap.geometry.dispose();
    w.wrap.material.dispose();
    w.tapeEnd.material.dispose();
    const list = this._packWraps;
    const i = list ? list.indexOf(w) : -1;
    if (i >= 0) list.splice(i, 1);
  },

  /**
   * La venda puesta también en el brazo del pack del arma en la mano (los packs traen su propio brazo): mientras dure,
   * en el que se vea; al quitarse, en todos.
   */
  syncPackBandage() {
    const on = (this._healProps?.keepLeft ?? 0) > 0;
    if (on) this.packBandageFor(this.activePack);
    const list = this._packWraps;
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (w.on === on) continue;
      w.on = on;
      setWrapAmount(w.wrap, on ? 1 : 0);
      w.tapeEnd.visible = on;
    }
  },

  /**
   * Fin de la curación: fuera los objetos de las manos (la venda sigue puesta si se terminó de poner) y el arma vuelve a
   * sacarse.
   * @param {boolean} keepBandage
   * @param {boolean} draw
   */
  endHeal(keepBandage, draw) {
    this.healLower = 0;
    this.healHide = false;
    const hp = this._healProps;
    this.hideHealProps();
    if (hp) {
      if (keepBandage) {
        setWrapAmount(hp.wrap, 1);
        hp.tapeEnd.visible = true;
        hp.keepLeft = BANDAGE_KEEP_S;
      } else if (hp.keepLeft <= 0) {
        setWrapAmount(hp.wrap, 0);
        hp.tapeEnd.visible = false;
      }
    }
    if (this.packArms && !this._driveArmsShown) this.packArms.root.visible = false;
    if (!draw) return;
    this.equipBlend = 0;
    this._equipS.value = 0;
    this._equipS.vel = 0;
    this.activePack?.equip();
  },

  /** Oculta los objetos en las manos (rollo, trozo suelto, estuche, inyector); la venda puesta no. */
  hideHealProps() {
    if (this._healFallback) this._healFallback.visible = false;
    const hp = this._healProps;
    if (!hp) return;
    hp.roll.visible = false;
    hp.tail.visible = false;
    hp.kit.visible = false;
    hp.injector.visible = false;
    if (hp.keepLeft <= 0 && this._healSt?.mode !== 'active' && this._healSt?.mode !== 'exit') {
      setWrapAmount(hp.wrap, 0);
      hp.tapeEnd.visible = false;
    }
  },

  /** Crea ya la venda y los objetos sobre los brazos del pack (en la precarga: sin tirón en la primera curación). */
  prepareHeal() {
    if (this.packArms && !this._healProps) this._healProps = buildHealProps(this.packArms, this.camera);
  },

  /** Quita la venda puesta (partida nueva, muerte, reaparecer). */
  clearBandage() {
    const hp = this._healProps;
    if (!hp) return;
    hp.keepLeft = 0;
    setWrapAmount(hp.wrap, 0);
    hp.tapeEnd.visible = false;
    this.syncPackBandage();
  },

  /** Compatibilidad (viewmodel y fpDrive lo llaman al conducir): oculta los objetos de curarse. */
  hideMedkit() {
    this.hideHealProps();
  },

  /** Las manos de curarse (healHide): brazos del pack; mientras cargan o si fallaron, nada (el arma ya está guardada). */
  solveHealView(info) {
    const arms = this.packArms;
    if (this.arms) this.arms.root.visible = false;
    if (!arms || this.armsStatus() === 'failed') {
      if (arms) arms.root.visible = false;
      this.hideHealProps();
      // Sin brazos del pack (arms.glb no cargó): al menos el objeto, que sube, se usa y baja
      if (this.armsStatus() === 'failed') this.solveHealFallback();
      return;
    }
    // Con los brazos del pack el respaldo ya no hace falta (sus mallas y materiales son los compartidos de healProps)
    if (this._healFallback) {
      this._healFallback.removeFromParent();
      this._healFallback = null;
    }
    if (!this._healProps || this._healProps.arms !== arms) {
      // Otros brazos (recargados): fuera los objetos de los de antes; la venda puesta sigue en los nuevos
      const old = this._healProps;
      this._healProps = buildHealProps(arms, this.camera);
      if (old) {
        disposeHealProps(old);
        if (old.keepLeft > 0) {
          this._healProps.keepLeft = old.keepLeft;
          setWrapAmount(this._healProps.wrap, 1);
          this._healProps.tapeEnd.visible = true;
        }
      }
    }
    const hp = this._healProps;
    const st = this._healSt;
    const smp = this._healSmp;
    const item = st.item;
    const exitK = st.mode === 'exit' ? smooth(st.exitT / st.exitS) : 0;
    arms.root.visible = true;
    if (arms.root.parent !== this.camera) this.camera.add(arms.root);
    // Balanceo al andar (más suave que con el arma)
    const walk = info.moving && info.onGround ? 1 : 0.15;
    const bx = Math.cos(this.bobTime * 0.5) * 0.008 * walk;
    const by = Math.abs(Math.sin(this.bobTime * 0.5)) * -0.009 * walk - EXIT_DROP * exitK;
    arms.resetPose();
    // El rig se gira y se traslada para que su línea de hombros de reposo quede en la del cuerpo; luego cada hombro, lo
    // que falta (unos centímetros)
    const rest = hp.shoulderRest;
    arms.root.quaternion.copy(rest.align);
    _a.set(bx, HEAL_SHOULDER[1] + by, HEAL_SHOULDER[2]);
    arms.root.position.copy(rest.mid).applyQuaternion(rest.align).negate().add(_a);
    this.camera.updateMatrixWorld(true);
    arms.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const sh = arms.bones.get(SHOULDER_BONES[i]);
      this.camera.localToWorld(_a.set((i === 0 ? -1 : 1) * HEAL_SHOULDER[0] + bx, HEAL_SHOULDER[1] + by, HEAL_SHOULDER[2]));
      arms.bones.get(ARM_BONES[i]).getWorldPosition(_b);
      sh.parent.worldToLocal(_a);
      sh.parent.worldToLocal(_b);
      sh.position.add(_a.sub(_b));
    }
    arms.root.updateMatrixWorld(true);
    this.camera.getWorldQuaternion(_camQ);
    _invCamQ.copy(_camQ).invert();
    this.solveHealLeft(arms, hp, item, smp);
    if (item === 'bandage') this.solveBandage(arms, hp, smp);
    else this.solveMedkit(arms, hp, smp);
  },

  /** Respaldo sin brazos: el rollo (gira y adelgaza) o el estuche (se abre y se cierra) delante, abajo. */
  solveHealFallback() {
    let g = this._healFallback;
    if (!g) {
      const mats = healMaterials('fp');
      g = this._healFallback = new THREE.Group();
      g.name = 'heal_fallback';
      g.userData.roll = createRollModel(mats);
      g.userData.kit = createMedkitModel(mats);
      g.add(g.userData.roll, g.userData.kit);
      this.camera.add(g);
    }
    const st = this._healSt;
    const smp = this._healSmp;
    const out = st.mode === 'exit' ? smooth(st.exitT / st.exitS) : 0;
    g.visible = true;
    g.position.set(0.02, -0.42 + 0.24 * smp.armsIn - 0.3 * out, -0.42);
    const band = st.item === 'bandage';
    g.userData.roll.visible = band;
    g.userData.kit.visible = !band;
    if (band) {
      g.userData.roll.rotation.set(0, 0, Math.PI / 2 + smp.angle);
      setRollAmount(g.userData.roll, smp.wound);
    } else {
      g.userData.kit.rotation.set(0.5, 0, 0);
      setMedkitState(g.userData.kit, smp.lid, smp.injector <= 0);
    }
  },

  /** Brazo izquierdo: sube desde abajo y gira la cara interna del antebrazo hacia la cámara. */
  solveHealLeft(arms, hp, item, smp) {
    const b = arms.bones;
    setArr(_a, LEFT_LOW[item]).lerp(setArr(_b, LEFT_AT[item]), smp.armsIn);
    this.camera.localToWorld(_a);
    extendReach(b, 'Left', arms.leftHand, _a, 0.25);
    solveTwoBoneIK(b.get('LeftArm'), b.get('LeftForeArm'), arms.leftHand, _a, 1);
    this.camera.localToWorld(setArr(_b, POLE_L[item]));
    swingElbowToPole(b.get('LeftArm'), b.get('LeftForeArm'), arms.leftHand, _b, 1);
    arms.root.updateMatrixWorld(true);
    // Venda: dedos siguiendo el antebrazo (muñeca recta); botiquín: hacia delante con el estuche. La palma pasa de
    // abajo a arriba (giro del antebrazo) mientras sube
    if (item === 'bandage') {
      this.camera.worldToLocal(_c.setFromMatrixPosition(hp.fore.matrixWorld));
      this.camera.worldToLocal(arms.leftHand.getWorldPosition(_dir));
      _dir.sub(_c).normalize().addScaledVector(setArr(_d, LEFT_DIR.bandage), 0.25);
    } else setArr(_dir, LEFT_DIR[item]);
    arms.orientHand('Left', _dir, setArr(_palm, LEFT_PALM_DOWN), _camQ, _qc);
    arms.orientHand('Left', _dir, setArr(_palm, LEFT_PALM_UP[item]), _camQ, _qd);
    _qc.slerp(_qd, item === 'medkit' ? Math.max(smp.twist, 0.6) : smp.twist);
    twistToForearm(hp.fore, hp.restQ.Left, hp.foreAxis.Left, _qc, TWIST_K.Left);
    arms.setHandWorldQuat(arms.leftHand, _qc);
    arms.root.updateMatrixWorld(true);
  },

  /**
   * Mano derecha a `posCam` (centro del puño, cámara) con el giro `handQ` (mundo), codo abajo a la derecha y el giro
   * repartido en el antebrazo.
   */
  placeRight(arms, hp, posCam, handQ, local = arms.palmR) {
    const b = arms.bones;
    this.camera.localToWorld(_t.copy(posCam));
    arms.wristFor('R', _t, handQ, _w, local);
    extendReach(b, 'Right', arms.rightHand, _w, 0.25);
    solveTwoBoneIK(b.get('RightArm'), b.get('RightForeArm'), arms.rightHand, _w, 1);
    this.camera.localToWorld(setArr(_t, POLE_R));
    swingElbowToPole(b.get('RightArm'), b.get('RightForeArm'), arms.rightHand, _t, 1);
    arms.root.updateMatrixWorld(true);
    twistToForearm(b.get('RightForeArm'), hp.restQ.Right, hp.foreAxis.Right, handQ, TWIST_K.Right);
    arms.setHandWorldQuat(arms.rightHand, handQ);
    arms.root.updateMatrixWorld(true);
  },

  /**
   * Giro de la mano derecha (mundo) que sostiene algo con el eje del puño (hacia el pulgar) en `thumbCam` y la palma
   * mirando a `palmCam` (cámara; se corrige para que sea perpendicular).
   */
  fistQuat(arms, thumbCam, palmCam, out) {
    const s = arms.thumbSign.Right;
    _palm.copy(palmCam).addScaledVector(thumbCam, -palmCam.dot(thumbCam)).normalize();
    // dedos = palma × (pulgar · signo): nudillos × palma apunta al pulgar
    _dir.crossVectors(_palm, _ft.copy(thumbCam).multiplyScalar(s));
    return arms.orientHand('Right', _dir, _palm, _camQ, out);
  },

  /** Centro del puño derecho (cámara) y su eje hacia el pulgar (cámara) tras el IK. */
  rightFist(arms, outPos, outThumb, local = arms.palmR) {
    arms.rightHand.localToWorld(outPos.copy(local));
    this.camera.worldToLocal(outPos);
    arms.rightHand.getWorldQuaternion(_qa).premultiply(_invCamQ);
    const ax = arms._axes.Right;
    _d.copy(ax.along).applyQuaternion(_qa);
    _e.copy(ax.palm).applyQuaternion(_qa);
    return outThumb.crossVectors(_d, _e).multiplyScalar(arms.thumbSign.Right).normalize();
  },

  /** Venda: la derecha saca el rollo, da las vueltas, corta y aprieta; la tira crece en el antebrazo. */
  solveBandage(arms, hp, smp) {
    const geo = hp.geo;
    const ud = geo.userData;
    hp.kit.visible = false;
    hp.injector.visible = false;
    const fw = hp.fore.matrixWorld;
    // Eje del antebrazo en la cámara (hacia la muñeca)
    _axis.copy(ud.axis).transformDirection(fw).applyQuaternion(_invCamQ).normalize();
    // Antes de empezar a enrollar, la venda se gira para que su principio y su final den a la cámara (luego se queda)
    if (smp.phase === 'take' || smp.phase === 'holster') this.wrapAngle(hp);
    // Rollo por delante del extremo enrollado: dirección radial y distancia al eje en esa vuelta
    const ds = ROLL_LEAD / (BANDAGE_TURNS * Math.PI * 2);
    const sRoll = smp.wound + ds;
    this.wrapPointCam(ud, hp, sRoll, _p0, _p1); // _p0 = punto de la venda, _p1 = punto del eje
    _rad.subVectors(_p0, _p1);
    const r = _rad.length();
    _rad.multiplyScalar(1 / Math.max(1e-6, r));
    const rollR = BANDAGE_DIMS.rollR * (1 - 0.45 * smp.wound);
    _hand.copy(_p1).addScaledVector(_rad, r + rollR + ROLL_CLEAR);
    // El puño: eje (pulgar) a lo largo del antebrazo hacia el codo, palma hacia el antebrazo
    this.fistQuat(arms, _e.copy(_axis).negate(), _c.copy(_rad).negate(), _qc);
    // Sacar el rollo del bolsillo (take) y volver a él (stow); cortar: se aparta; apretar el extremo
    if (smp.phase === 'take' || smp.phase === 'holster' || smp.phase === 'stow') {
      setArr(_a, POCKET.bandage);
      _hand.lerpVectors(_a, _hand, smp.armsIn);
      this.fistQuat(arms, _e.copy(_axis).negate(), _d.set(-0.6, 0.2, -0.4).normalize(), _qd);
      _qc.slerp(_qd, 1 - smp.armsIn);
      // Con la mano baja (stow) se gira hacia el bolsillo
    } else if (smp.phase === 'tape') {
      // Cortar: el rollo se aparta del antebrazo (y algo hacia la cámara); apretar: el puño vuelve sobre el extremo
      _hand.addScaledVector(_rad, 0.06 * smp.tear * (1 - smp.press)).add(_a.set(0.03, -0.01, 0.03).multiplyScalar(smp.tear));
      this.wrapPointCam(ud, hp, 1, _p0, _p1);
      _b.subVectors(_p0, _p1).normalize();
      _a.copy(_p0).addScaledVector(_b, rollR + 0.014 - 0.01 * smp.press);
      _hand.lerp(_a, smp.press);
    }
    this.placeRight(arms, hp, _hand, _qc, hp.rollLocal);
    // Objetos desde la mano resuelta
    const roll = hp.roll;
    roll.visible = smp.roll > 0;
    this.rightFist(arms, roll.position, _t, hp.rollLocal);
    roll.quaternion.setFromUnitVectors(_Y, _t).multiply(_qa.setFromAxisAngle(_Y, -smp.wound * 30));
    setRollAmount(roll, smp.wound);
    // Lo enrollado y el trozo suelto (hasta que se corta)
    const wound = smp.phase === 'wrap' || smp.phase === 'tape' || smp.phase === 'stow' ? smp.wound : 0;
    setWrapAmount(hp.wrap, Math.max(wound, hp.keepLeft > 0 ? 1 : 0));
    hp.tapeEnd.visible = smp.tear > 0.95 || hp.keepLeft > 0;
    const tailOn = (smp.phase === 'wrap' && smp.wound > 0.01) || (smp.phase === 'tape' && smp.tear < 0.6);
    hp.tail.visible = tailOn;
    if (tailOn) {
      this.wrapPointCam(ud, hp, smp.wound, _p0, _p1);
      // Del extremo enrollado al lado del rollo que mira al antebrazo
      _b.subVectors(_p1, roll.position).normalize();
      _a.copy(roll.position).addScaledVector(_b, BANDAGE_DIMS.rollR * (1 - 0.45 * smp.wound));
      placeStrip(hp.tail, _p0, _a, _axis, BANDAGE_DIMS.width * 0.92, 0.0012);
    }
    arms.setGrip(smp.phase === 'tape' && smp.press > 0.3 ? 'grip' : 'roll', 'open', this._dt);
  },

  /** Gira la venda alrededor del antebrazo para que su ángulo 0 mire a la cámara (desde el centro de la venda). */
  wrapAngle(hp) {
    const ax = hp.foreAxis.Left;
    // Arriba y algo hacia la cámara (la cara del antebrazo que se ve desde los ojos), al espacio del hueso
    _b.set(0, 1, 0.5).applyQuaternion(_camQ).applyQuaternion(hp.fore.getWorldQuaternion(_qa).invert());
    _b.addScaledVector(ax, -_b.dot(ax));
    const pr = hp.profile;
    const a = Math.atan2(_b.dot(_c.fromArray(pr.v)), _b.dot(_d.fromArray(pr.u)));
    hp.wrapGroup.quaternion.setFromAxisAngle(ax, a);
  },

  /**
   * Punto de la venda en la fracción s (centro de la tira, cámara) en outSurf y el del eje del antebrazo a la misma altura
   * en outAxis.
   */
  wrapPointCam(ud, hp, s, outSurf, outAxis) {
    ud.lead(s, outSurf).applyQuaternion(hp.wrapGroup.quaternion).applyMatrix4(hp.fore.matrixWorld);
    this.camera.worldToLocal(outSurf);
    // Punto del eje: proyección sobre la recta del antebrazo
    _w.copy(outSurf);
    this.camera.worldToLocal(_e.setFromMatrixPosition(hp.fore.matrixWorld));
    _d.copy(ud.axis).transformDirection(hp.fore.matrixWorld).applyQuaternion(_invCamQ).normalize();
    return outAxis.copy(_e).addScaledVector(_d, _w.sub(_e).dot(_d));
  },

  /** Botiquín: estuche en la palma izquierda; la derecha abre la tapa, saca el inyector, lo clava, lo devuelve y cierra. */
  solveMedkit(arms, hp, smp) {
    hp.roll.visible = false;
    hp.tail.visible = false;
    setWrapAmount(hp.wrap, hp.keepLeft > 0 ? 1 : 0);
    hp.tapeEnd.visible = hp.keepLeft > 0;
    const kit = hp.kit;
    // El estuche sobre la palma izquierda: +Y = palma, +Z (la lengüeta) hacia la cámara, la bisagra al fondo
    arms.leftHand.localToWorld(kit.position.copy(arms.palmL));
    arms.palmDir('Left', _ky);
    kit.position.addScaledVector(_ky, 0.012);
    this.camera.worldToLocal(kit.position);
    _ky.applyQuaternion(_invCamQ);
    _kz.set(0.25, 0, 1);
    _kz.addScaledVector(_ky, -_kz.dot(_ky)).normalize();
    _kx.crossVectors(_ky, _kz);
    _m.makeBasis(_kx, _ky, _kz);
    kit.quaternion.setFromRotationMatrix(_m);
    kit.visible = smp.kit > 0;
    const inHand = smp.injector > 0;
    setMedkitState(kit, smp.lid, !inHand);
    kit.updateMatrix();
    const K = KIT_DIMS;
    // La derecha trabaja siempre por el lado derecho del estuche (la tapa se abre hacia la izquierda): llegar, la
    // lengüeta (la sigue hasta media apertura y la suelta), el inyector en su goma (a lo largo, la aguja al fondo) y
    // levantado a la derecha
    _p0.set(K.w / 2 + 0.07, K.h + 0.025, 0.01).applyMatrix4(kit.matrix);
    _p1.set(-0.012, K.h + 0.004, 0).applyMatrix4(kit.matrix);
    _p2.set(K.w / 2 + 0.03, K.h + 0.09, 0.01).applyMatrix4(kit.matrix);
    // Giros: la mano llega de lado por la derecha, los dedos hacia la izquierda, la palma abajo y el pulgar hacia la
    // cámara (el antebrazo queda a la derecha y abajo, no encima del estuche; la aguja hacia el meñique, al fondo); al
    // clavarlo, el pulgar hacia fuera del antebrazo
    this.fistQuat(arms, _ft2.copy(_kz), _ft3.copy(_ky).multiplyScalar(-1).addScaledVector(_kx, -0.25), _qPinch);
    this.fistQuat(arms, _ft2.copy(_kz), _ft3.copy(_ky).negate(), _qSlot);
    // Levantado: el inyector se inclina (pulgar arriba y hacia la cámara, la palma de frente): se ve de lado, no de punta
    this.fistQuat(arms, _ft2.copy(_ky).multiplyScalar(0.8).addScaledVector(_kz, 0.6), _ft3.set(0.25, -0.1, 1), _qLift);
    const ph = smp.phase;
    const u = smp.phaseT;
    let grip = 'pinch';
    if (ph === 'holster' || ph === 'take') {
      _hand.lerpVectors(setArr(_a, POCKET.medkit), _p0, smp.armsIn);
      _qc.copy(_qPinch);
      grip = 'relaxed';
    } else if (ph === 'open') {
      _hand.lerpVectors(_p0, medkitTabPoint(kit, kit.matrix, _a, Math.min(smp.lid, 0.55)), smooth(u / 0.3));
      _qc.copy(_qPinch);
      if (smp.lid > 0.6) grip = 'open';
    } else if (ph === 'grab') {
      _hand.lerpVectors(medkitTabPoint(kit, kit.matrix, _a, 0.55), _p1, smooth(u / 0.45)).lerp(_p2, smooth((u - 0.45) / 0.55));
      _qc.copy(_qPinch).slerp(_qSlot, smooth(u / 0.45)).slerp(_qLift, smooth((u - 0.45) / 0.55));
      grip = u < 0.3 ? 'open' : 'fist';
    } else if (ph === 'inject') {
      this.injectPoint(arms, hp, _a, _b);
      _hand.lerpVectors(_p2, _a, smp.inject);
      this.fistQuat(arms, _b, _ft3.set(0.25, -0.1, 1), _qd); // la palma hacia la cámara: los dedos a la izquierda, la muñeca a la derecha
      _qc.copy(_qLift).slerp(_qd, smp.inject);
      grip = 'fist';
    } else if (ph === 'close' && u < 0.5) {
      _hand.lerpVectors(_p2, _p1, smooth(u / 0.45));
      _qc.copy(_qLift).slerp(_qSlot, smooth(u / 0.45));
      grip = 'fist';
    } else {
      // Cerrar: espera la tapa por su lengüeta a media apertura y la baja; luego abajo al bolsillo
      medkitTabPoint(kit, kit.matrix, _a, Math.min(smp.lid, 0.55)).addScaledVector(_ky, 0.01);
      _hand.lerpVectors(_p1, _a, ph === 'close' ? smooth((u - 0.5) / 0.2) : 1);
      if (ph === 'stow') _hand.lerp(setArr(_b, POCKET.medkit), 1 - smp.armsIn);
      _qc.copy(_qPinch);
      grip = 'open';
    }
    this.placeRight(arms, hp, _hand, _qc);
    // El inyector en el puño (la aguja hacia el meñique)
    const inj = hp.injector;
    inj.visible = inHand;
    if (inHand) {
      this.rightFist(arms, inj.position, _t);
      inj.quaternion.setFromUnitVectors(_Y, _t.negate());
      setInjectorState(inj, smp.plunger);
    }
    arms.setGrip(grip, 'boxside', this._dt);
  },

  /**
   * Dónde se clava el inyector (cámara): centro del puño en outCenter (el inyector apoyado en la cara interna del
   * antebrazo, a medio camino) y la normal de esa cara en outNormal (hacia fuera: el pulgar).
   */
  injectPoint(arms, hp, outCenter, outNormal) {
    this.camera.worldToLocal(_ip0.setFromMatrixPosition(hp.fore.matrixWorld)); // codo
    this.camera.worldToLocal(arms.leftHand.getWorldPosition(_ip1)); // muñeca
    _ipA.subVectors(_ip1, _ip0);
    const len = _ipA.length();
    _ipA.multiplyScalar(1 / Math.max(1e-6, len));
    // Cara interna: arriba y hacia la cámara, perpendicular al antebrazo
    outNormal.set(0, 0.8, 0.6);
    outNormal.addScaledVector(_ipA, -outNormal.dot(_ipA)).normalize();
    // Radio del antebrazo en esa cara (perfil medido, espacio del hueso)
    const pr = hp.profile;
    _ipW.copy(outNormal).applyQuaternion(_camQ).applyQuaternion(hp.fore.getWorldQuaternion(_qa).invert());
    const ang = Math.atan2(_ipW.dot(_ip1.fromArray(pr.v)), _ipW.dot(_ip1.fromArray(pr.u)));
    const r = profileRadius(pr, hp.len * INJECT_AT, ang) / hp.unitsPerM;
    return outCenter.copy(_ip0).addScaledVector(_ipA, len * INJECT_AT).addScaledVector(outNormal, r + INJECTOR_DIMS.len / 2 + 0.02);
  }
};
