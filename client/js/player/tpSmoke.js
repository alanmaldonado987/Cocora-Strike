// client/js/player/tpSmoke.js
// Gesto «Echarse un porro» en tercera persona: el porro entre los dedos de la derecha, la mano que lo lleva a los labios en
// cada calada y se aparta al botar el humo, la brasa y el humo (smokeFx.js). Los tiempos son los del clip (shared/emotes.js:
// propFrom, litFrom, drags, exhales).

import * as THREE from 'three';
import { solveTwoBoneIK, swingElbowToPole } from './boneIK.js';
import { createSmokeFx } from './smokeFx.js';

/** Medidas (m), algo mayores que las de verdad para que se lea desde la cámara de tercera persona. */
const LENGTH = 0.115;
/** De la boquilla al punto por el que lo cogen los dedos. */
const GRIP_AT = 0.055;
/** Segundos que tarda la mano en llegar a la boca (o en apartarse). */
const EASE_S = 0.35;
/** Altura de la boca sobre el hueso de la cabeza (m), y la de los cuerpos con el hueso más abajo (por archivo). */
const MOUTH_UP = 0.03;
const MOUTH_UP_BY_FILE = Object.freeze({ 'characters/character_garra.glb': 0.115, 'characters/character_paisa.glb': 0.045, 'characters/character_drifter.glb': 0.05 });

/** Porro: boquilla de cartón, papel, anillo de ceniza y brasa. Origen donde lo cogen los dedos; +Z hacia la brasa. */
export function createCigarProp() {
  const g = new THREE.Group();
  g.name = 'cigarProp';
  const part = (r0, r1, from, to, mat) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, to - from, 10), mat);
    m.rotation.x = Math.PI / 2;
    m.position.z = (from + to) / 2 - GRIP_AT;
    g.add(m);
    return m;
  };
  part(0.0045, 0.0052, 0, 0.026, new THREE.MeshStandardMaterial({ color: 0xc79a5b, roughness: 0.9 }));
  part(0.0052, 0.0078, 0.026, LENGTH - 0.008, new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.9 }));
  part(0.0078, 0.0074, LENGTH - 0.008, LENGTH, new THREE.MeshStandardMaterial({ color: 0x6b655d, roughness: 1 }));
  const ember = new THREE.Mesh(
    new THREE.SphereGeometry(0.0085, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xff5a1f, emissive: 0xff3300, emissiveIntensity: 2.2 })
  );
  ember.name = 'ember';
  ember.position.z = LENGTH - GRIP_AT;
  g.add(ember);
  g.userData.ember = ember;
  return g;
}

const _v = new THREE.Vector3();

/**
 * Boca de un cuerpo en su pose de enlace: el punto más adelantado de la cara a la altura de los labios, en el espacio del
 * hueso de la cabeza (cada malla tiene la cara a otra distancia del hueso), y hacia dónde mira la cara.
 * @param {THREE.Object3D} scene plantilla en reposo
 * @param {number} scale unidades de la plantilla -> metros
 * @param {string} [file] modelo del cuerpo (characterModels.js)
 * @returns {{ pos: THREE.Vector3, dir: THREE.Vector3 } | null}
 */
export function measureMouth(scene, scale, file = '') {
  const up = MOUTH_UP_BY_FILE[file] ?? MOUTH_UP;
  let head = null;
  scene.traverse((o) => { if (o.isBone && o.name === 'Head') head = o; });
  if (!head) return null;
  scene.updateMatrixWorld(true);
  const fwd = new THREE.Vector3(0, 0, 1).transformDirection(scene.matrixWorld);
  const side = new THREE.Vector3(1, 0, 0).transformDirection(scene.matrixWorld);
  const at = head.getWorldPosition(new THREE.Vector3());
  let best = -Infinity;
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const { position } = o.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      _v.fromBufferAttribute(position, i);
      o.applyBoneTransform(i, _v);
      o.localToWorld(_v).sub(at).multiplyScalar(scale);
      if (Math.abs(_v.y - up) > 0.014 || Math.abs(_v.dot(side)) > 0.022) continue;
      best = Math.max(best, _v.dot(fwd));
    }
  });
  if (!(best > 0.02 && best < 0.32)) best = 0.11;
  const world = at.clone().addScaledVector(fwd, best / scale);
  world.y += up / scale;
  const inv = head.getWorldQuaternion(new THREE.Quaternion()).invert();
  return { pos: head.worldToLocal(world), dir: fwd.applyQuaternion(inv) };
}

/** 0..1 dentro de los tramos (con entrada y salida suaves de EASE_S, fuera del tramo). */
export function spanWeight(spans, t) {
  let w = 0;
  for (const [from, to] of spans || []) {
    const k = Math.min(1, Math.max(0, Math.min((t - from) / EASE_S + 1, (to - t) / EASE_S + 1)));
    w = Math.max(w, k * k * (3 - 2 * k));
  }
  return w;
}

const _mouth = new THREE.Vector3();
const _face = new THREE.Vector3();
const _right = new THREE.Vector3();
const _out = new THREE.Vector3();
const _grip = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _want = new THREE.Vector3();
const _ember = new THREE.Vector3();
const _smokeDir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qh = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _z = new THREE.Vector3(0, 0, 1);

/**
 * @param {{ root: THREE.Object3D, bones: Map<string, THREE.Bone>, handScale: number,
 *   grip: { pos: THREE.Vector3, quat: THREE.Quaternion } | null, mouth: { pos: THREE.Vector3, dir: THREE.Vector3 } | null }} o
 *   grip: marco del puño derecho (handGrip.measureFistGrip); mouth: measureMouth del cuerpo
 */
export function createTpSmoke({ root, bones, handScale, grip, mouth }) {
  const hand = bones.get('RightHand');
  const upper = bones.get('RightArm');
  const fore = bones.get('RightForeArm');
  const head = bones.get('Head');
  const prop = createCigarProp();
  const ember = prop.userData.ember;
  prop.scale.setScalar(1 / handScale);
  prop.visible = false;
  const restQuat = grip ? grip.quat.clone() : new THREE.Quaternion();
  if (grip) {
    // Entre las yemas del índice y el pulgar: del centro del puño hacia el lado del pulgar y las puntas
    prop.position.copy(grip.pos).add(_v.set(0, 0.03, 0.038).divideScalar(handScale).applyQuaternion(grip.quat));
  }
  prop.quaternion.copy(restQuat);
  (hand || root).add(prop);
  let fx = null;

  /** Boca y frente de la cara en el mundo. */
  function readMouth() {
    if (!head || !mouth) return false;
    head.updateWorldMatrix(true, false);
    head.localToWorld(_mouth.copy(mouth.pos));
    _face.copy(mouth.dir).applyQuaternion(head.getWorldQuaternion(_q)).normalize();
    return true;
  }

  return {
    prop,
    /**
     * Tras posar los brazos: aparece el porro y la mano lo lleva a la boca o lo aparta. def = gesto en curso (o null).
     * @param {any} def
     * @param {number} t segundos del clip
     * @param {number} blend peso del gesto (0..1)
     */
    pose(def, t, blend) {
      prop.visible = Boolean(def) && t >= (def.propFrom ?? 0);
      ember.visible = prop.visible && t >= (def.litFrom ?? 0);
      if (!prop.visible) {
        prop.quaternion.copy(restQuat);
        return;
      }
      const drag = spanWeight(def.drags, t) * blend;
      ember.material.emissiveIntensity = 2 + 5 * drag; // la brasa se aviva al aspirar
      const away = spanWeight(def.exhales, t) * blend * (1 - drag);
      if (!hand || !upper || !fore || drag + away < 0.001 || !readMouth()) return;
      _right.crossVectors(_face, _up).normalize();
      _out.copy(_face).addScaledVector(_right, 0.25).addScaledVector(_up, -0.12).normalize();
      // Dos pasadas: al mover el brazo la mano gira un poco y los dedos se corren
      for (let i = 0; i < 2; i++) {
        hand.updateWorldMatrix(true, false);
        hand.localToWorld(_grip.copy(prop.position));
        hand.getWorldPosition(_hand);
        if (drag > 0) _want.copy(_mouth).addScaledVector(_out, GRIP_AT - 0.006).sub(_grip).multiplyScalar(drag);
        else _want.set(0, 0, 0);
        if (away > 0) {
          // Delante del hombro, con el codo abajo: el humo sale de la boca sin la mano delante
          root.getWorldDirection(_smokeDir);
          _right.crossVectors(_smokeDir, _up).normalize();
          upper.getWorldPosition(_v).addScaledVector(_right, 0.02).addScaledVector(_smokeDir, 0.3).addScaledVector(_up, 0.02).sub(_grip);
          _want.addScaledVector(_v, away);
        }
        solveTwoBoneIK(upper, fore, hand, _hand.add(_want), 1);
        if (away > 0) {
          _v.set(0, -1, 0).addScaledVector(_right, 0.35);
          swingElbowToPole(upper, fore, hand, _v, away);
        }
        if (drag + away < 0.999) break; // a medio camino basta una pasada (dos se pasarían del peso pedido)
      }
      if (drag > 0) {
        _right.crossVectors(_face, _up).normalize();
        _out.copy(_face).addScaledVector(_right, 0.25).addScaledVector(_up, -0.12).normalize();
        hand.getWorldQuaternion(_qh).invert().multiply(_q.setFromUnitVectors(_z, _out));
        prop.quaternion.slerp(_qh, drag);
      }
    },
    /** Humo de la brasa y de la boca (después de posar todo el cuerpo). */
    smoke(def, t, dt) {
      if (!def && !fx?.puffs) return;
      fx ??= createSmokeFx();
      root.updateMatrixWorld(true);
      const lit = Boolean(def) && ember.visible;
      if (lit) ember.getWorldPosition(_ember);
      const hasMouth = readMouth();
      let exhale = 0;
      for (const [from, to] of def?.exhales || []) {
        if (t >= from && t <= to) exhale = Math.min(1, (to - t) / (to - from) + 0.3);
      }
      // Hacia donde mira la cara y un poco hacia arriba
      _smokeDir.copy(_face).addScaledVector(_up, 0.25).normalize();
      if (hasMouth) _mouth.addScaledVector(_face, 0.015);
      fx.update(dt, { parent: root.parent, lit, exhale, ember: lit ? _ember : null, mouth: hasMouth ? _mouth : null, dir: _smokeDir });
    },
    clear() {
      fx?.clear();
      prop.visible = ember.visible = false;
    },
    dispose() {
      prop.traverse((o) => {
        /** @type {any} */ (o).geometry?.dispose();
        /** @type {any} */ (o).material?.dispose();
      });
      fx?.dispose();
    }
  };
}
