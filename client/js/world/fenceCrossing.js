// client/js/world/fenceCrossing.js
// Por dónde entra y por dónde sale una bala de la cerca DIBUJADA. La colisión de una cerca es una fila de cajas rectas
// que la envuelven (shared/map/orientedBox.js), más ancha que las tablas y sin sus huecos: una marca pegada a la caja
// quedaría flotando. Aquí se cruza el tiro con los triángulos del modelo, cerca por cerca, y se devuelven la cara de
// entrada y la de salida con sus normales. Si el tiro pasa entre dos tablas, no hay cruce.
// Las cercas son instancias de un bloque de vegetación (foliage.js): sus matrices de origen están en el InstanceCuller
// del bloque (el buffer de la malla va compactado por el recorte y no sirve para esto).

import * as THREE from 'three';

/** Los pilares de piedra de las puntas (|x| local mayor que esto) no son madera: sin marca. */
const STONE_END_X = 1.45;

const _mat = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _pv = new THREE.Vector3();
const _tv = new THREE.Vector3();
const _qv = new THREE.Vector3();
const _nIn = new THREE.Vector3();
const _nOut = new THREE.Vector3();

/**
 * @typedef {{ entry: THREE.Vector3, entryNormal: THREE.Vector3, exit: THREE.Vector3, exitNormal: THREE.Vector3,
 *   hasExit: boolean }} FenceCrossing
 */

/** @returns {FenceCrossing} */
export function createFenceCrossing() {
  return {
    entry: new THREE.Vector3(),
    entryNormal: new THREE.Vector3(),
    exit: new THREE.Vector3(),
    exitNormal: new THREE.Vector3(),
    hasExit: false
  };
}

/** ¿El rayo pasa a menos de `r` del punto (x, y, z) entre las distancias near y far? */
function rayNearPoint(origin, dir, near, far, x, y, z, r) {
  const px = x - origin.x;
  const py = y - origin.y;
  const pz = z - origin.z;
  const t = px * dir.x + py * dir.y + pz * dir.z;
  if (t < near - r || t > far + r) return false;
  const d2 = px * px + py * py + pz * pz - t * t;
  return d2 <= r * r;
}

/**
 * Cruce del tiro con una malla, en su espacio local. Deja en _nIn/_nOut las normales de la primera cara que mira al
 * tirador y de la última que le da la espalda.
 * @returns {{ tIn: number, tOut: number }} distancias (Infinity / -Infinity si no hay)
 */
function crossGeometry(geo, near, far, range) {
  const pos = geo.attributes.position;
  const index = geo.index;
  const n = index ? index.count : pos.count;
  range.tIn = Infinity;
  range.tOut = -Infinity;
  for (let i = 0; i < n; i += 3) {
    _a.fromBufferAttribute(pos, index ? index.getX(i) : i);
    _b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1);
    _c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2);
    // Möller–Trumbore, por las dos caras
    _e1.subVectors(_b, _a);
    _e2.subVectors(_c, _a);
    _pv.crossVectors(_d, _e2);
    const det = _e1.dot(_pv);
    if (det > -1e-10 && det < 1e-10) continue;
    const inv = 1 / det;
    _tv.subVectors(_o, _a);
    const u = _tv.dot(_pv) * inv;
    if (u < 0 || u > 1) continue;
    _qv.crossVectors(_tv, _e1);
    const v = _d.dot(_qv) * inv;
    if (v < 0 || u + v > 1) continue;
    const t = _e2.dot(_qv) * inv;
    if (t < near || t > far) continue;
    // det > 0: la cara mira hacia donde viene la bala (entrada); det < 0: la bala sale por ella
    if (det > 0) {
      if (t < range.tIn) {
        range.tIn = t;
        _nIn.crossVectors(_e1, _e2);
      }
    } else if (t > range.tOut) {
      range.tOut = t;
      _nOut.crossVectors(_e1, _e2);
    }
  }
  return range;
}

const _range = { tIn: Infinity, tOut: -Infinity };

/**
 * Primera cerca dibujada que el tiro cruza entre `near` y `far` metros.
 * @param {Array<{ hi: any }> | null | undefined} tiles bloques de vegetación (world.foliageTiles)
 * @param {THREE.BufferGeometry | null | undefined} fenceGeo modelo de la cerca (world.prototypes.fences)
 * @param {{ x: number, y: number, z: number }} origin
 * @param {{ x: number, y: number, z: number }} dir normalizada
 * @param {number} near
 * @param {number} far
 * @param {FenceCrossing} out
 * @returns {boolean} hay cara de entrada (out.hasExit dice si también de salida antes de `far`)
 */
export function findFenceCrossing(tiles, fenceGeo, origin, dir, near, far, out) {
  if (!tiles || !fenceGeo || far <= near) return false;
  let best = Infinity;
  for (let k = 0; k < tiles.length; k++) {
    const mesh = tiles[k].hi;
    if (!mesh || mesh.geometry !== fenceGeo) continue;
    const culler = mesh.userData?.culler;
    if (!culler) continue;
    const spheres = culler.spheres;
    for (let i = 0; i < culler.total; i++) {
      const s = i * 4;
      if (!rayNearPoint(origin, dir, near, far, spheres[s], spheres[s + 1], spheres[s + 2], spheres[s + 3])) continue;
      _mat.fromArray(culler.srcMatrices, i * 16).premultiply(mesh.matrixWorld);
      _inv.copy(_mat).invert();
      // Sin renormalizar la dirección: así la distancia local es la misma que la del mundo
      _o.set(origin.x, origin.y, origin.z).applyMatrix4(_inv);
      _d.set(dir.x, dir.y, dir.z).transformDirection(_inv).multiplyScalar(1 / (_mat.getMaxScaleOnAxis() || 1));
      crossGeometry(fenceGeo, near, far, _range);
      if (_range.tIn >= best) continue;
      if (Math.abs(_o.x + _d.x * _range.tIn) > STONE_END_X) continue;
      best = _range.tIn;
      out.entry.set(origin.x + dir.x * best, origin.y + dir.y * best, origin.z + dir.z * best);
      out.entryNormal.copy(_nIn).transformDirection(_mat);
      out.hasExit = _range.tOut > best;
      if (out.hasExit) {
        const t = _range.tOut;
        out.exit.set(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t);
        // (la normal de la cara mira hacia afuera de la tabla: por donde sale la bala)
        out.exitNormal.copy(_nOut).transformDirection(_mat);
      }
    }
  }
  return best < Infinity;
}
