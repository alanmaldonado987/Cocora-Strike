// client/js/player/tpHeal.js
// Curarse en tercera persona (tarea 20): lo que ven los demás (y uno mismo en tercera persona) es la misma historia que en
// primera persona (healTimeline.js). soldierAvatar.js crea uno por avatar y lo llama en animate (step) y en sus capas
// procedurales (apply, tras el clip y antes de los dedos):
//  - El arma se guarda (la mano derecha baja a la cadera y el arma se oculta), la derecha saca el rollo o la izquierda
//    sube el estuche, y las dos manos van por IK de dos huesos a puntos de un marco del pecho (entre los hombros, con el
//    giro del avatar y la vertical del mundo): de pie, agachado y cuerpo a tierra (más adelante y más bajo).
//  - Venda: la tira (healProps.buildWrapGeometry, medida en la malla con piel de cada personaje y compartida por todos
//    los avatares del mismo cuerpo) en el antebrazo izquierdo, el rollo en los dedos de la derecha dando las vueltas,
//    el trozo suelto entre los dos; al terminar la venda queda puesta (BANDAGE_KEEP_S o hasta morir).
//  - Botiquín: estuche en la palma izquierda, tapa que se abre, el inyector sale y se clava en el antebrazo izquierdo.
// La red no necesita nada nuevo: isHealing y healingItem del snapshot (el reloj empieza al ver isHealing). Al cortarse
// manda el servidor (setServerDone: network.js mira si subió la vida o se gastó el objeto; el jugador local, el aviso
// PLAYER_HEALED): curada, la venda queda puesta; cortada sin gastar el objeto, es una cancelación. Sin aviso, solo si
// el último fotograma visto curándose pasó HEAL_COMPLETE_AT.
// Sin asignaciones por fotograma (temporales del módulo); objetos creados al primer uso y reutilizados.

import * as THREE from 'three';
import { solveTwoBoneIK, swingElbowToPole } from './boneIK.js';
import {
  BANDAGE_TURNS, HEAL_PHASES, HEAL_EXIT_S, BANDAGE_KEEP_S, createHealState, stepHealState, createHealSample, sampleHeal
} from './healTimeline.js';
import {
  BANDAGE_DIMS, KIT_DIMS, INJECTOR_DIMS, measureLimbProfile, limbPointsFromSkin, buildWrapGeometry, createWrapMesh, setWrapAmount,
  healMaterials, createRollModel, setRollAmount, createStripPiece, createMedkitModel, setMedkitState, createInjectorModel,
  setInjectorState, placeStrip, twistToForearm, profileRadius, medkitTabPoint
} from './healProps.js';

/**
 * Puntos del marco del pecho (m): [a la derecha del avatar, arriba, adelante] desde el punto medio de los hombros.
 * Muñeca izquierda (venda / botiquín), su codo (polo) y el bolsillo de la cadera derecha. Cuerpo a tierra: más
 * adelante y menos abajo (los antebrazos sobre el suelo delante de la cara).
 */
const TP_POSE = Object.freeze({
  stand: Object.freeze({ left: { bandage: [0.06, -0.2, 0.36], medkit: [-0.02, -0.27, 0.32] }, poleL: [-0.55, -0.5, 0.05], pocket: [0.2, -0.5, 0.08], lowL: [-0.26, -0.42, 0.24], poleR: [0.55, -0.5, -0.1] }),
  prone: Object.freeze({ left: { bandage: [0.04, -0.06, 0.42], medkit: [-0.02, -0.1, 0.4] }, poleL: [-0.6, -0.2, 0.1], pocket: [0.22, -0.1, 0.1], lowL: [-0.26, -0.06, 0.3], poleR: [0.6, -0.2, -0.05] })
});
/** Tramo de la venda en el antebrazo (fracción desde el codo) y cuánto va el rollo por delante (rad). */
const WRAP_SPAN = Object.freeze([0.82, 0.42]);
const ROLL_LEAD = 0.85;
/** Rollo en los dedos de la derecha (m, delante de la palma). */
const ROLL_PALM = 0.022;
/** Dónde se clava el inyector (fracción del antebrazo desde el codo). */
const INJECT_AT = 0.62;
/** Al guardar (stow): fracción de la fase en que la derecha llega a la cadera y el arma reaparece; luego sube con ella. */
const STOW_DOWN = 0.8;
/** Arco por delante del cuerpo de la mano derecha entre la cadera y lo que hace (m, en medio del camino). */
const POCKET_ARC = 0.2;

/** Desde qué fracción se guarda (stow) cada objeto. */
const STOW_FROM = Object.freeze({ bandage: HEAL_PHASES.bandage.at(-1).from, medkit: HEAL_PHASES.medkit.at(-1).from });

const _geoCache = new WeakMap();
const _o = new THREE.Vector3();
const _rx = new THREE.Vector3();
const _ry = new THREE.Vector3();
const _rz = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _t = new THREE.Vector3();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _ax = new THREE.Vector3();
const _rad = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _pk = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _sc = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qL = new THREE.Quaternion();
const _qR = new THREE.Quaternion();
const _qT = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _mInv = new THREE.Matrix4();
const _kx = new THREE.Vector3();
const _ky = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);
const _qYZ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1));
const _qYnZ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1));

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

/**
 * Venda medida en el cuerpo con piel (una vez por geometría de cuerpo: compartida por los avatares del mismo personaje).
 * @param {THREE.SkinnedMesh} skin
 * @param {THREE.Bone} fore
 * @param {THREE.Bone} hand
 */
function wrapFor(skin, fore, hand, rootScale) {
  let e = _geoCache.get(skin.geometry);
  if (e) return e;
  const len = hand.position.length();
  const axis = hand.position.clone().normalize();
  // Respecto a la raíz del avatar (los de muestra de avatarWarmUp.js cuelgan de un grupo diminuto)
  const unitsPerM = rootScale / fore.getWorldScale(new THREE.Vector3()).x;
  const pts = limbPointsFromSkin(skin, fore, 0.5);
  const profile = measureLimbProfile(pts.length ? pts : new Float32Array([0.045 * unitsPerM, 0, 0]), axis.toArray(), 0, len, { q: 0.95 });
  const geo = buildWrapGeometry(profile, { tStart: len * WRAP_SPAN[0], tEnd: len * WRAP_SPAN[1], turns: BANDAGE_TURNS, scale: unitsPerM, segPerTurn: 18 });
  e = { geo, profile, len, axis, unitsPerM };
  _geoCache.set(skin.geometry, e);
  return e;
}

/**
 * @param {{ root: THREE.Object3D, body: THREE.Object3D, bones: Map<string, THREE.Bone>, fistR: any, fistL: any,
 *   makeMat?: (m: THREE.MeshStandardMaterial) => THREE.Material, markShared?: (x: any) => any }} o
 */
export function createTpHeal(o) {
  const { root, bones, fistR, fistL } = o;
  const handR = bones.get('RightHand');
  const handL = bones.get('LeftHand');
  const foreL = bones.get('LeftForeArm');
  const foreR = bones.get('RightForeArm');
  const armL = bones.get('LeftArm');
  const armR = bones.get('RightArm');
  const ok = Boolean(handR && handL && foreL && foreR && armL && armR && fistR && fistL);
  /** Cuerpo sin dedos (sin puños medidos): sin IK, el objeto en la mano izquierda (como antes) y el arma guardada. */
  const simple = !ok && Boolean(handL);
  let simpleProp = null;
  const st = createHealState();
  const smp = createHealSample();
  let item = 'medkit';
  let keepLeft = 0;
  let wrapAngleSet = false;
  /** Reanimando: el estuche cerrado en la mano (en los cuerpos sin dedos, apply no lo oculta). */
  let reviveOn = false;
  /** Lo que dijo el servidor al cortarse la curación (true curó, false la cortó sin gastar el objeto, null no se sabe). */
  let serverDone = null;
  /** @type {any} */
  let p = null;
  /** Peso del IK al empezar la salida (la salida lo baja desde ahí). */
  let wLast = 0;
  // Giro de reposo de cada mano respecto a su antebrazo: el de la pose de unión (no el del clip de este fotograma)
  const restOf = (b) => (o.bindPose?.find((e) => e[0] === b)?.[1] || b?.quaternion || new THREE.Quaternion()).clone();
  const restQL = restOf(handL);
  const restQR = restOf(handR);
  const axisL = handL ? handL.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
  const axisR = handR ? handR.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
  // Palma de cada mano en el marco del puño (handGrip.measureFistGrip: +Y a las puntas, +Z el eje hacia el pulgar)
  const palmInFist = (side, fist) => {
    const f1 = bones.get(`${side}HandFingers1`);
    const v = new THREE.Vector3(0, 0, 1);
    if (f1) v.applyQuaternion(f1.quaternion);
    return v.applyQuaternion(fist.quat.clone().invert()).x >= 0 ? 1 : -1;
  };
  const palmSign = ok ? { Left: palmInFist('Left', fistL), Right: palmInFist('Right', fistR) } : { Left: 1, Right: 1 };

  /** Objetos al primer uso: venda en el antebrazo, rollo e inyector en la derecha, estuche en la izquierda. */
  function build() {
    // La malla con piel con más vértices del antebrazo (el cuerpo, no los guantes ni el equipo)
    let skin = null;
    let best = 0;
    o.body.traverse((m) => {
      if (!m.isSkinnedMesh || !m.skeleton.bones.includes(foreL)) return;
      const n = limbPointsFromSkin(m, foreL, 0.5).length;
      if (n > best) {
        best = n;
        skin = m;
      }
    });
    if (!skin) return null;
    root.updateMatrixWorld(true);
    const rs = root.getWorldScale(_sc).x;
    const w = wrapFor(skin, foreL, handL, rs);
    const mats = healMaterials('tp', o.makeMat, o.markShared);
    const group = new THREE.Group();
    group.name = 'heal_wrap_group';
    foreL.add(group);
    const wrap = createWrapMesh(w.geo, mats.gauze);
    group.add(wrap);
    setWrapAmount(wrap, 0);
    const tapeEnd = createStripPiece(mats, 'heal_tape_end', true);
    const end = w.geo.userData.end;
    _a.copy(end.pos).addScaledVector(end.tangent, -0.012 * w.unitsPerM);
    _b.copy(end.pos).addScaledVector(end.tangent, 0.026 * w.unitsPerM);
    placeStrip(tapeEnd, _a, _b, w.geo.userData.axis, 0.028 * w.unitsPerM, 0.0015 * w.unitsPerM);
    tapeEnd.position.addScaledVector(end.normal, 0.0015 * w.unitsPerM);
    tapeEnd.visible = false;
    group.add(tapeEnd);
    // En las manos (con la escala del hueso compensada para medir sus metros)
    const sR = rs / handR.getWorldScale(_sc).x;
    const sL = rs / handL.getWorldScale(_sc).x;
    const roll = createRollModel(mats);
    roll.scale.setScalar(sR);
    roll.position.copy(fistR.pos).add(_a.set(palmSign.Right * ROLL_PALM * sR, 0, 0).applyQuaternion(fistR.quat));
    roll.quaternion.copy(fistR.quat).multiply(_qYZ); // eje del rollo = eje del puño
    handR.add(roll);
    const injector = createInjectorModel(mats);
    injector.scale.setScalar(sR);
    injector.position.copy(fistR.pos);
    injector.quaternion.copy(fistR.quat).multiply(_qYnZ); // la aguja hacia el meñique
    handR.add(injector);
    const kit = createMedkitModel(mats);
    kit.scale.setScalar(sL);
    // El estuche sobre la palma izquierda: su +Y hacia la palma, su +Z hacia las puntas de los dedos
    _x.set(palmSign.Left, 0, 0);
    _y.set(0, 1, 0);
    _z.crossVectors(_x, _y);
    _m.makeBasis(_z, _x, _y);
    kit.quaternion.copy(fistL.quat).multiply(_q.setFromRotationMatrix(_m));
    kit.position.copy(fistL.pos).add(_a.set(palmSign.Left * 0.02 * sL, 0, 0).applyQuaternion(fistL.quat));
    handL.add(kit);
    const tail = createStripPiece(mats, 'heal_tail');
    root.add(tail);
    for (const x of [roll, injector, kit, tail]) x.visible = false;
    return { ...w, group, wrap, tapeEnd, roll, injector, kit, tail, mats };
  }

  function hideProps() {
    if (!p) return;
    p.roll.visible = false;
    p.injector.visible = false;
    p.kit.visible = false;
    p.tail.visible = false;
  }

  function setBandage(on) {
    if (!p) return;
    setWrapAmount(p.wrap, on ? 1 : 0);
    p.tapeEnd.visible = on;
  }

  /** Giro de la mano en el mundo para un marco del puño con las puntas hacia `fingers` y la palma hacia `palm`. */
  function handQuat(side, fingers, palm, out) {
    const fist = side === 'Left' ? fistL : fistR;
    _y.copy(fingers).normalize();
    _x.copy(palm).addScaledVector(_y, -palm.dot(_y)).normalize().multiplyScalar(palmSign[side]);
    _z.crossVectors(_x, _y);
    _m.makeBasis(_x, _y, _z);
    return out.setFromRotationMatrix(_m).multiply(_q2.copy(fist.quat).invert());
  }

  /** Mano a un punto (`local`: punto del espacio del hueso de la mano; por defecto el centro del puño) con su giro. */
  function placeHand(side, target, q, w, pole, local) {
    const hand = side === 'Left' ? handL : handR;
    const fist = side === 'Left' ? fistL : fistR;
    _t.copy(local || fist.pos).multiplyScalar(hand.getWorldScale(_sc).x).applyQuaternion(q);
    _t.subVectors(target, _t);
    const arm = side === 'Left' ? armL : armR;
    const fore = side === 'Left' ? foreL : foreR;
    solveTwoBoneIK(arm, fore, hand, _t, w);
    swingElbowToPole(arm, fore, hand, pole, w);
    root.updateMatrixWorld(true);
    if (w > 0.01) twistToForearm(fore, side === 'Left' ? restQL : restQR, side === 'Left' ? axisL : axisR, q, 0.6 * w);
    hand.parent.getWorldQuaternion(_q2).invert().multiply(q);
    hand.quaternion.slerp(_q2, w);
    hand.updateMatrixWorld(true);
  }

  /**
   * Mano derecha y el arma (cada paso, tras la muestra): baja a la cadera y ahí, en el punto más bajo, el arma se guarda
   * (holster); al terminar vuelve a la cadera, el arma reaparece ahí y la mano sube con ella a la pose del clip (stow).
   * Al cortarse con el arma guardada, lo mismo en la salida (a la cadera en la primera mitad, sube en la segunda).
   * Sin asignaciones.
   */
  const R = { pk: 0, w: 0, gun: true, pk0: 0, w0: 0, gun0: true, lift0: -1 };
  function stepRight() {
    if (st.mode === 'active') {
      R.lift0 = -1;
      if (smp.phase === 'holster') {
        R.pk = 1;
        R.w = smooth(smp.lower);
        R.gun = true;
      } else if (smp.phase === 'stow') {
        // Subir con el arma: el final de stow y la salida (un solo tramo, sin cambio de velocidad entre los dos)
        const u = smp.phaseT;
        const stowS = (1 - STOW_FROM[st.item]) * st.dur;
        const liftS = (1 - STOW_DOWN) * stowS + HEAL_EXIT_S;
        R.pk = smooth(u / STOW_DOWN);
        R.gun = u >= STOW_DOWN;
        if (R.gun) R.lift0 = ((u - STOW_DOWN) * stowS) / liftS;
        R.w = R.gun ? 1 - smooth(R.lift0) : 1;
      } else {
        R.pk = smp.phase === 'take' ? 1 - smp.armsIn : 0;
        R.w = 1;
        R.gun = false;
      }
      R.pk0 = R.pk;
      R.w0 = R.w;
      R.gun0 = R.gun;
    } else if (st.mode === 'exit') {
      const a = clamp01(st.exitT / HEAL_EXIT_S);
      if (R.lift0 >= 0) {
        // Subiendo con el arma desde la cadera: sigue el mismo tramo
        R.pk = R.pk0;
        R.w = 1 - smooth(R.lift0 + (1 - R.lift0) * a);
        R.gun = true;
      } else if (R.gun0) {
        // Aún no la había guardado (cortada mientras bajaba): vuelve a la pose del clip
        R.pk = R.pk0;
        R.w = R.w0 * (1 - smooth(a));
        R.gun = true;
      } else {
        // Con el arma guardada: a la cadera en la primera mitad, la saca ahí y sube con ella en la segunda
        R.pk = R.pk0 + (1 - R.pk0) * smooth(a / 0.5);
        R.w = R.w0 * (1 - smooth((a - 0.5) / 0.5));
        R.gun = a >= 0.5;
      }
    } else {
      R.pk = 0;
      R.w = 0;
      R.gun = true;
      R.lift0 = -1;
    }
  }


  /**
   * La mano derecha hacia la cadera (R.pk): el punto y su giro (dedos abajo, palma hacia el cuerpo). Por fuera del
   * cuerpo: primero de lado (llega antes), en arco por delante (más al salir de las manos: ahí van pegadas al pecho), y lo
   * último hacia atrás (llega con pk²).
   */
  function towardPocket(pose) {
    const k = R.pk;
    if (k <= 0) return;
    chest(pose.pocket, _pk);
    _pk.sub(_hand);
    const side = _pk.dot(_rx);
    const back = _pk.dot(_rz);
    // Lo que le falte a la mano para ir por delante del cuerpo (con el botiquín ya va lejos: camino recto)
    const near = Math.min(1, Math.max(0, POCKET_ARC + back) / POCKET_ARC);
    _hand.addScaledVector(_pk, k);
    _hand.addScaledVector(_rx, side * near * (1 - (1 - k) * (1 - k) - k));
    _hand.addScaledVector(_rz, near * (back * (k * k - k) + POCKET_ARC * 6.75 * k * (1 - k) * (1 - k)));
    _a.copy(_ry).negate().addScaledVector(_rz, 0.3);
    _b.copy(_rx).negate();
    handQuat('Right', _a, _b, _qT);
    _qR.slerp(_qT, R.pk);
  }

  /** Punto del marco del pecho (out, mundo). */
  const chest = (v, out) => out.copy(_o).addScaledVector(_rx, v[0]).addScaledVector(_ry, v[1]).addScaledVector(_rz, v[2]);

  /** Punto de la venda en s (mundo) y el del eje del antebrazo a esa altura. */
  function wrapPoint(s, outSurf, outAxis) {
    p.geo.userData.lead(s, outSurf).applyQuaternion(p.group.quaternion).applyMatrix4(foreL.matrixWorld);
    _c.setFromMatrixPosition(foreL.matrixWorld);
    _d.copy(axisL).transformDirection(foreL.matrixWorld);
    return outAxis.copy(_c).addScaledVector(_d, _a.subVectors(outSurf, _c).dot(_d));
  }

  return {
    /** Objeto con el que se cura (campo healingItem del snapshot o el del jugador local). */
    setItem(it) {
      if (it === 'bandage' || it === 'medkit') item = it;
    },
    /** El objeto de ahora (el avatar pide su duración: shared/config.js healDurationMs). */
    item() {
      return item;
    },
    /**
     * Avanza la curación (cada fotograma).
     * @param {number} dt
     * @param {boolean} healing
     * @param {boolean} dead
     * @param {number} durS
     */
    step(dt, healing, dead, durS) {
      // (el aviso se usa en el primer paso sin curarse; si vuelve a curarse antes, era de la anterior)
      const done = serverDone;
      if (!healing || st.mode === 'idle') serverDone = null;
      const ev = stepHealState(st, healing && (ok || simple), item, -1, durS, dt, healing ? null : done);
      if (ev === 'start') wrapAngleSet = false;
      if (st.mode === 'active') sampleHeal(st.item, st.t, st.dur, smp);
      stepRight();
      // Una venda nueva sustituye a la que hubiera
      if (st.mode === 'active' && st.item === 'bandage' && keepLeft > 0) {
        keepLeft = 0;
        setBandage(false);
      }
      if (ev === 'complete' && st.item === 'bandage') {
        keepLeft = BANDAGE_KEEP_S;
        setBandage(true);
      }
      if (ev === 'end') {
        hideProps();
        if (keepLeft <= 0) setBandage(false); // la venda a medias de una cancelación no se queda
      }
      if (st.mode === 'idle' && keepLeft > 0) {
        keepLeft -= dt;
        if (keepLeft <= 0 || dead) {
          keepLeft = 0;
          setBandage(false);
        }
      }
    },
    /**
     * El servidor dio por cortada la curación (con el primer fotograma sin curarse o durante la salida): true = curó
     * (subió la vida o se gastó el objeto), false = la cortó sin gastarlo (cancelación aunque fuera al final).
     * @param {boolean} done
     */
    setServerDone(done) {
      serverDone = Boolean(done);
    },
    /**
     * El arma está guardada: con dedos, desde que la mano derecha llega a la cadera hasta que vuelve a ella y empieza a
     * subir; sin dedos, pasada la mitad de bajarla y hasta acabar la salida.
     */
    hidesWeapon() {
      if (!ok) return (st.mode === 'active' && smp.lower > 0.6) || st.mode === 'exit';
      return st.mode !== 'idle' && !R.gun;
    },
    /** Mano derecha: { pk: hacia la cadera (0..1), w: peso de su IK, gun: el arma en la mano } (pruebas). */
    right() {
      return R;
    },
    /** Muestra actual de la historia (pruebas y arnés). */
    sample() {
      return smp;
    },
    /** Curándose (sin pose de apuntar). */
    busy() {
      return st.mode !== 'idle';
    },
    /** Crea ya los objetos (calentamiento de los avatares de muestra: sin tirones en la primera curación). */
    prepare() {
      if (ok) p ??= build();
    },
    /** Reanimando a un compañero (de rodillas): el estuche cerrado en la mano izquierda (el de curarse). */
    setRevive(on) {
      reviveOn = on;
      if (!ok) {
        if (!simple || (!on && !simpleProp)) return;
        const g = ensureSimple();
        g.visible = on;
        g.userData.kit.visible = true;
        g.userData.roll.visible = false;
        setMedkitState(g.userData.kit, 0, false);
        return;
      }
      if (!on && !p) return;
      p ??= build();
      if (!p || st.mode !== 'idle') return;
      p.kit.visible = on;
      if (on) setMedkitState(p.kit, 0, false);
    },
    /** Quita la venda (muerte, reaparecer). */
    clearBandage() {
      keepLeft = 0;
      setBandage(false);
    },
    /**
     * Capas de curarse sobre la pose (dentro de las capas procedurales del avatar). Devuelve los agarres de los dedos
     * ({ right, left } de handGrip.GRIP_POSES) o null si no se cura.
     * @param {boolean} prone
     * @param {{ right: string, left: string }} grips
     */
    apply(prone, grips) {
      if (st.mode === 'idle') {
        if (simpleProp && !reviveOn) simpleProp.visible = false;
        return null;
      }
      if (!ok) {
        if (simple) applySimple();
        return null;
      }
      p ??= build();
      if (!p) return null;
      const exitK = st.mode === 'exit' ? smooth(st.exitT / HEAL_EXIT_S) : 0;
      // Peso del IK: entra mientras se guarda el arma; al terminar o cancelar sale desde donde estaba (sin saltos)
      if (st.mode === 'active') wLast = smooth(smp.lower);
      const w = st.mode === 'active' ? wLast : wLast * (1 - exitK);
      // La izquierda sube desde la pose del clip y vuelve a ella (nunca pasa por la cadera); la derecha va y vuelve por la
      // cadera, donde guarda y saca el arma (stepRight)
      const wL = w * (1 - (1 - smp.armsIn) ** 2);
      const wR = R.w;
      const pose = prone ? TP_POSE.prone : TP_POSE.stand;
      // Marco del pecho: hombros, el lado derecho del avatar, la vertical del mundo y el frente
      armL.getWorldPosition(_a);
      armR.getWorldPosition(_b);
      _o.addVectors(_a, _b).multiplyScalar(0.5);
      _rx.subVectors(_b, _a);
      _rx.addScaledVector(_UP, -_rx.dot(_UP)).normalize();
      _ry.copy(_UP);
      _rz.crossVectors(_ry, _rx).negate(); // adelante
      if (_rz.dot(_c.set(0, 0, 1).applyQuaternion(root.getWorldQuaternion(_q))) < 0) _rz.negate();
      // Izquierda: sube a su sitio con la cara interna del antebrazo hacia arriba
      // (sube por delante y por fuera de la cadera, no a través de ella)
      chest(pose.lowL, _p1);
      chest(pose.left[st.item], _hand);
      _hand.lerpVectors(_p1, _hand, smooth(smp.armsIn));
      // Dedos de la izquierda: hacia la derecha y adelante (venda) o adelante (botiquín); palma de abajo a arriba
      _a.copy(_rz).multiplyScalar(st.item === 'bandage' ? 0.6 : 1).addScaledVector(_rx, st.item === 'bandage' ? 0.8 : 0.35);
      _b.copy(_ry).negate();
      handQuat('Left', _a, _b, _qL);
      _b.copy(_ry).addScaledVector(_rz, -0.2);
      handQuat('Left', _a, _b, _qT);
      _qL.slerp(_qT, st.item === 'medkit' ? Math.max(0.6, smp.twist) : smp.twist);
      chest(pose.poleL, _p2);
      placeHand('Left', _hand, _qL, wL, _p2, null);
      chest(pose.poleR, _p2);
      grips.left = st.item === 'medkit' ? 'cup' : 'relaxed';
      grips.right = 'cup';
      if (st.item === 'bandage') bandageRight(pose, wR, _p2);
      else medkitRight(pose, wR, wL, _p2, grips);
      return grips;
    },
    dispose() {
      simpleProp?.removeFromParent();
      if (!p) return;
      p.group.removeFromParent();
      p.tail.removeFromParent();
      p.roll.removeFromParent();
      p.injector.removeFromParent();
      p.kit.removeFromParent();
    }
  };

  /** Sin dedos: el rollo o el estuche (abriéndose) en la mano izquierda mientras dura, sin IK. */
  function ensureSimple() {
    if (!simpleProp) {
      const mats = healMaterials('tp', o.makeMat, o.markShared);
      simpleProp = new THREE.Group();
      simpleProp.name = 'heal_simple';
      const sL = root.getWorldScale(_sc).x / handL.getWorldScale(_sc).x;
      simpleProp.scale.setScalar(sL);
      simpleProp.userData.kit = createMedkitModel(mats);
      simpleProp.userData.roll = createRollModel(mats);
      simpleProp.add(simpleProp.userData.kit, simpleProp.userData.roll);
      handL.add(simpleProp);
    }
    return simpleProp;
  }
  function applySimple() {
    ensureSimple();
    simpleProp.visible = st.mode === 'active' && smp.lower > 0.6 && smp.armsIn > 0.1;
    simpleProp.userData.kit.visible = st.item === 'medkit';
    simpleProp.userData.roll.visible = st.item === 'bandage';
    if (st.item === 'medkit') setMedkitState(simpleProp.userData.kit, smp.lid, smp.injector <= 0);
    else setRollAmount(simpleProp.userData.roll, smp.wound);
  }

  /** Venda: la derecha da las vueltas con el rollo; la tira crece; se corta y se aprieta. */
  function bandageRight(pose, w, pole) {
    p.kit.visible = false;
    p.injector.visible = false;
    // Antes de enrollar: la venda empieza y acaba en la cara de arriba del antebrazo (luego se queda así)
    // (arriba y algo adelante: con el brazo aún colgando «arriba» caería a lo largo del antebrazo)
    if (!wrapAngleSet || smp.phase === 'take' || smp.phase === 'holster') {
      _b.copy(_UP).addScaledVector(_rz, 0.6).applyQuaternion(foreL.getWorldQuaternion(_q).invert());
      _b.addScaledVector(axisL, -_b.dot(axisL));
      const pr = p.profile;
      p.group.quaternion.setFromAxisAngle(axisL, Math.atan2(_b.dot(_c.fromArray(pr.v)), _b.dot(_d.fromArray(pr.u))));
      wrapAngleSet = true;
    }
    _ax.copy(axisL).transformDirection(foreL.matrixWorld);
    const ds = ROLL_LEAD / (BANDAGE_TURNS * Math.PI * 2);
    wrapPoint(smp.wound + ds, _p0, _p1);
    _rad.subVectors(_p0, _p1);
    const r = _rad.length();
    _rad.multiplyScalar(1 / Math.max(1e-6, r));
    const rollR = BANDAGE_DIMS.rollR * (1 - 0.45 * smp.wound);
    // Centro del rollo y el del puño (el rollo va en los dedos, delante de la palma)
    _hand.copy(_p1).addScaledVector(_rad, r + rollR + 0.006);
    // Puño: el eje (pulgar) hacia el codo, la palma hacia el antebrazo
    _b.copy(_rad).negate();
    _a.crossVectors(_b, _c.copy(_ax).negate()); // puntas = palma × pulgar
    handQuat('Right', _a, _b, _qR);
    if (smp.phase === 'tape' || smp.phase === 'stow') {
      // Cortar: el rollo se aparta; apretar el extremo; al guardar sigue apartado (sin saltos al cambiar de fase)
      _hand.addScaledVector(_rad, 0.06 * smp.tear * (1 - smp.press));
      wrapPoint(1, _p0, _p1);
      _b.subVectors(_p0, _p1).normalize();
      _a.copy(_p0).addScaledVector(_b, rollR + 0.014 - 0.01 * smp.press);
      _hand.lerp(_a, smp.press);
    }
    // El puño queda ROLL_PALM detrás del rollo (hacia la palma)
    _hand.addScaledVector(_rad, ROLL_PALM);
    // En la cadera, los dedos abajo y la palma hacia el cuerpo (al sacar el rollo y al guardarlo)
    towardPocket(pose);
    placeHand('Right', _hand, _qR, w, pole, null);
    const holding = w > 0.25 && !R.gun;
    p.roll.visible = smp.roll > 0 && holding;
    setRollAmount(p.roll, smp.wound);
    const wound = smp.phase === 'wrap' || smp.phase === 'tape' || smp.phase === 'stow' ? smp.wound : 0;
    setWrapAmount(p.wrap, Math.max(wound, keepLeft > 0 ? 1 : 0));
    p.tapeEnd.visible = smp.tear > 0.95 || keepLeft > 0;
    const tailOn = (smp.phase === 'wrap' && smp.wound > 0.01) || (smp.phase === 'tape' && smp.tear < 0.6);
    p.tail.visible = tailOn && holding;
    if (p.tail.visible) {
      wrapPoint(smp.wound, _p0, _p1);
      p.roll.getWorldPosition(_a);
      _b.subVectors(_p1, _a).normalize();
      _a.addScaledVector(_b, rollR);
      root.worldToLocal(_p0);
      root.worldToLocal(_a);
      _c.copy(_ax).transformDirection(_mInv.copy(root.matrixWorld).invert());
      placeStrip(p.tail, _p0, _a, _c, BANDAGE_DIMS.width * 0.92, 0.0015);
    }
  }

  /** Botiquín: la derecha abre la tapa, saca el inyector, lo clava en el antebrazo, lo devuelve y cierra. */
  function medkitRight(pose, w, wL, pole, grips) {
    p.roll.visible = false;
    p.tail.visible = false;
    setWrapAmount(p.wrap, keepLeft > 0 ? 1 : 0);
    p.tapeEnd.visible = keepLeft > 0;
    const kit = p.kit;
    kit.visible = smp.kit > 0 && wL > 0.3;
    const inHand = smp.injector > 0;
    setMedkitState(kit, smp.lid, !inHand);
    kit.updateMatrixWorld(true);
    const K = KIT_DIMS;
    // Por el lado derecho del estuche (la tapa se abre hacia la izquierda), como en primera persona
    _p0.set(K.w / 2 + 0.07, K.h + 0.025, 0.01).applyMatrix4(kit.matrixWorld); // llegar
    _p1.set(-0.012, K.h + 0.004, 0).applyMatrix4(kit.matrixWorld); // en la goma
    _p2.set(K.w / 2 + 0.03, K.h + 0.09, 0.01).applyMatrix4(kit.matrixWorld); // levantado
    // Ejes del estuche en el mundo
    _kx.set(1, 0, 0).transformDirection(kit.matrixWorld);
    _ky.set(0, 1, 0).transformDirection(kit.matrixWorld);
    // Puño sobre el inyector (palma abajo, pulgar a lo largo del estuche)
    _a.copy(_ky).negate();
    _b.crossVectors(_a, _c.set(0, 0, 1).transformDirection(kit.matrixWorld)); // pulgar a lo largo del inyector (+Z)
    handQuat('Right', _b, _a, _qR);
    const ph = smp.phase;
    const u = smp.phaseT;
    if (ph === 'holster' || ph === 'take') {
      _hand.copy(_p0); // (desde la cadera: towardPocket)
    } else if (ph === 'open') {
      _hand.lerpVectors(_p0, medkitTabPoint(kit, kit.matrixWorld, _a, Math.min(smp.lid, 0.55)), smooth(u / 0.3));
    } else if (ph === 'grab') {
      _hand.lerpVectors(medkitTabPoint(kit, kit.matrixWorld, _a, 0.55), _p1, smooth(u / 0.45)).lerp(_p2, smooth((u - 0.45) / 0.55));
    } else if (ph === 'inject') {
      // En la cara de arriba del antebrazo izquierdo, el pulgar hacia fuera
      foreL.getWorldPosition(_a);
      handL.getWorldPosition(_b);
      _d.subVectors(_b, _a);
      const len = _d.length();
      _d.multiplyScalar(1 / Math.max(1e-6, len));
      _c.copy(_UP).addScaledVector(_d, -_UP.dot(_d)).normalize(); // normal hacia arriba
      _t.copy(_c).applyQuaternion(foreL.getWorldQuaternion(_q).invert());
      const pr = p.profile;
      const rr = profileRadius(pr, p.len * INJECT_AT, Math.atan2(_t.dot(_rad.fromArray(pr.v)), _t.dot(_ax.fromArray(pr.u)))) / p.unitsPerM;
      _t.copy(_a).addScaledVector(_d, len * INJECT_AT).addScaledVector(_c, rr + INJECTOR_DIMS.len / 2 + 0.02);
      _hand.lerpVectors(_p2, _t, smp.inject);
      _a.copy(_rz).addScaledVector(_rx, -0.4); // palma hacia delante y a la izquierda
      _b.crossVectors(_a, _c);
      handQuat('Right', _b, _a, _qT);
      _qR.slerp(_qT, smp.inject);
    } else if (ph === 'close' && u < 0.5) {
      _hand.lerpVectors(_p2, _p1, smooth(u / 0.45));
    } else {
      medkitTabPoint(kit, kit.matrixWorld, _a, Math.min(smp.lid, 0.55)).addScaledVector(_ky, 0.012);
      _hand.lerpVectors(_p1, _a, ph === 'close' ? smooth((u - 0.5) / 0.2) : 1);
    }
    towardPocket(pose);
    placeHand('Right', _hand, _qR, w, pole, null);
    grips.right = inHand ? 'fist' : ph === 'grab' && u < 0.3 ? 'relaxed' : 'cup';
    p.injector.visible = inHand && w > 0.25 && !R.gun;
    if (inHand) setInjectorState(p.injector, smp.plunger);
  }
}
