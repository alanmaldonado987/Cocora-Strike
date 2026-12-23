// client/js/player/secondaryBones.js
// Huesos secundarios de ropa y pelo (faldas, capas, colas): colgantes añadidos al esqueleto base (tools/add_skirt_bones.mjs
// los mete en el .glb con el nombre «Skirt_0», «Skirt_1»...). Los clips no los conocen (clipRetarget los ignora), así que
// aquí los mueve un resorte: la punta de cada hueso cuelga de su padre, queda atrás cuando el cuerpo se mueve y vuelve a su
// sitio; el giro del hueso (no la posición) es lo que mueve la malla. Módulo puro (solo three): se prueba en Node.
// Un personaje sin estos huesos no paga nada: createSpringBones devuelve null.

import * as THREE from 'three';

/** Nombre de los huesos colgantes: Skirt_0, Skirt_1... (la falda se divide en sectores alrededor de la cadera). */
export const SPRING_BONE_RE = /^Skirt_\d+$/;
export const SPRING_DEFAULTS = Object.freeze({
  /** Cuánto tira el reposo de la punta (1/s²) */
  stiffness: 90,
  /** Freno de la velocidad (1/s) */
  damping: 7,
  /** Caída hacia el suelo (m/s²): la falda no vuela cuando el cuerpo salta */
  gravity: 1.5,
  /** Giro máximo respecto al reposo (grados): con más, la tela cruzaría las piernas */
  maxDeg: 14,
  /** Largo (m) de la punta que se simula */
  length: 0.7,
  /** Pasos máximos de dt (s): por encima se subdivide para que el resorte no se dispare */
  maxStep: 1 / 40
});

const _p = new THREE.Vector3();
const _rest = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _pq = new THREE.Quaternion();
const _pqi = new THREE.Quaternion();
const _loc = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * @param {Map<string, THREE.Object3D>} bones huesos del cuerpo por nombre
 * @param {Partial<typeof SPRING_DEFAULTS>} [opts]
 * @returns {{ step(dt: number): void, reset(): void, count: number } | null} null sin huesos colgantes
 */
export function createSpringBones(bones, opts = {}) {
  const cfg = { ...SPRING_DEFAULTS, ...opts };
  const list = [];
  for (const [name, bone] of bones) {
    if (!SPRING_BONE_RE.test(name) || !bone.parent) continue;
    bone.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(_pq);
    // Reposo: colgando hacia abajo (−Y del mundo en la pose de enlace), en el espacio del padre
    const restLocal = new THREE.Vector3(0, -1, 0).applyQuaternion(_pq.clone().invert()).normalize();
    list.push({
      bone,
      restLocal,
      restQuat: bone.quaternion.clone(),
      tip: new THREE.Vector3(),
      prev: new THREE.Vector3(),
      ready: false
    });
  }
  if (!list.length) return null;
  const maxRad = (cfg.maxDeg * Math.PI) / 180;

  const sub = (s, dt) => {
    s.bone.getWorldPosition(_p);
    s.bone.parent.getWorldQuaternion(_pq);
    _rest.copy(s.restLocal).applyQuaternion(_pq).multiplyScalar(cfg.length).add(_p); // punta en reposo
    if (!s.ready) {
      s.tip.copy(_rest);
      s.prev.copy(_rest);
      s.ready = true;
    }
    // Verlet: velocidad con freno + tirón al reposo + gravedad
    const damp = Math.max(0, 1 - cfg.damping * dt);
    _dir.copy(s.tip).sub(s.prev).multiplyScalar(damp);
    s.prev.copy(s.tip);
    s.tip.add(_dir);
    s.tip.addScaledVector(_loc.copy(_rest).sub(s.tip), Math.min(1, cfg.stiffness * dt * dt));
    s.tip.y -= cfg.gravity * dt * dt;
    // Largo fijo
    _dir.copy(s.tip).sub(_p);
    const len = _dir.length();
    if (len < 1e-6) _dir.copy(_rest).sub(_p);
    _dir.normalize();
    s.tip.copy(_p).addScaledVector(_dir, cfg.length);
    // Al espacio del padre, con tope de giro
    _pqi.copy(_pq).invert();
    _loc.copy(_dir).applyQuaternion(_pqi).normalize();
    const ang = s.restLocal.angleTo(_loc);
    if (ang > maxRad) {
      _loc.lerpVectors(s.restLocal, _loc, maxRad / ang).normalize();
      _dir.copy(_loc).applyQuaternion(_pq);
      s.tip.copy(_p).addScaledVector(_dir, cfg.length);
    }
    _q.setFromUnitVectors(s.restLocal, _loc);
    s.bone.quaternion.copy(_q).multiply(s.restQuat);
  };

  return {
    count: list.length,
    step(dt) {
      if (!(dt > 0)) return;
      const n = Math.max(1, Math.ceil(dt / cfg.maxStep));
      const h = Math.min(dt, 0.25) / n;
      for (let i = 0; i < n; i++) for (const s of list) sub(s, h);
    },
    /** Tras un teletransporte o un cambio de personaje: la punta vuelve al reposo sin recorrer la distancia. */
    reset() {
      for (const s of list) s.ready = false;
    }
  };
}
