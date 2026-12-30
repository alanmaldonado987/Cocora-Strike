// tools/lib/plantillaPesos.mjs
// Ajustes de la plantilla de personaje (docs/PLANTILLA_PERSONAJE_BASE.md) sobre el cuerpo con esqueleto de Meshy, con
// @gltf-transform (sin Blender). Los usa tools/meshy_modular_fit.mjs ANTES de pasar los pesos del cuerpo a la ropa:
//  1. refineJointLoops: más anillos de vértices en las zonas que se doblan (codos, rodillas, hombros). El cuerpo de Meshy
//     sale triangulado y sin anillos: se parten por la mitad las aristas que cruzan la zona a lo largo del hueso hasta que
//     caben `minRings`. Las costuras de la textura se parten igual a los dos lados (la malla sigue cerrada).
//  2. smoothJointWeights: suaviza los pesos alrededor de cada articulación (Smooth Weights de Blender), con los vértices
//     gemelos de las costuras contados como uno.
//  3. addTwistBones: huesos de torsión <Lado>ArmTwist y <Lado>ForeArmTwist y su parte de los pesos del brazo y del
//     antebrazo. Los mueve en el juego client/js/player/twistBones.js.
// Todas trabajan con la primitiva del cuerpo (posiciones en flotante, sin cuantizar) y `toWorld`, la matriz que lleva
// sus vértices al mundo de la pose de enlace (la «bind shape»: hueso · inversa de enlace, igual en todos los huesos).
import * as THREE from 'three';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Vértices iguales por posición (las costuras de la textura repiten vértices): id soldado por vértice. */
export function weldIds(pos, eps) {
  const map = new Map();
  const id = new Int32Array(pos.length / 3);
  let n = 0;
  for (let i = 0; i < id.length; i++) {
    const k = `${Math.round(pos[i * 3] / eps)},${Math.round(pos[i * 3 + 1] / eps)},${Math.round(pos[i * 3 + 2] / eps)}`;
    let v = map.get(k);
    if (v === undefined) map.set(k, (v = n++));
    id[i] = v;
  }
  return { id, count: n };
}

const sizeEps = (pos) => {
  const b = new THREE.Box3().setFromArray(pos);
  return b.getSize(new THREE.Vector3()).length() * 2e-6;
};

/** Hasta 4 influencias que suman 1. @param {Map<number, number>} m */
function top4(m) {
  const e = [...m.entries()].filter(([, w]) => w > 1e-5).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const s = e.reduce((t, [, w]) => t + w, 0) || 1;
  while (e.length < 4) e.push([0, 0]);
  return e.map(([j, w]) => [j, w / s]);
}

/**
 * Zona que se dobla de una articulación: puntos a menos de `half` del centro a lo largo del hueso y a menos de
 * `radius` del eje. center y tip en el mundo de enlace (m del modelo).
 * @typedef {{ name: string, center: THREE.Vector3, tip: THREE.Vector3, half: number, radius: number }} JointZone
 */

/**
 * Parte aristas en las zonas que se doblan hasta tener `minRings` anillos (2·half / arista a lo largo del hueso).
 * @param {import('@gltf-transform/core').Primitive} prim
 * @param {JointZone[]} zones
 * @param {THREE.Matrix4} toWorld
 * @param {{ minRings?: number, maxPasses?: number }} [opts]
 */
export function refineJointLoops(prim, zones, toWorld, { minRings = 3.3, maxPasses = 5 } = {}) {
  const sems = prim.listSemantics();
  const acc = Object.fromEntries(sems.map((s) => [s, prim.getAttribute(s)]));
  if (acc.POSITION.getNormalized() || !(acc.POSITION.getArray() instanceof Float32Array)) throw new Error('refineJointLoops: posiciones cuantizadas');
  const data = Object.fromEntries(sems.map((s) => [s, Array.from(acc[s].getArray())]));
  const size = Object.fromEntries(sems.map((s) => [s, acc[s].getElementSize()]));
  let index = Array.from(prim.getIndices().getArray());
  const startTris = index.length / 3;
  const axes = zones.map((z) => ({ ...z, axis: z.tip.clone().sub(z.center).normalize() }));
  const world = new THREE.Vector3();
  const zoneOf = (i) => {
    world.fromArray(data.POSITION, i * 3).applyMatrix4(toWorld);
    for (let k = 0; k < axes.length; k++) {
      const z = axes[k];
      const d = world.clone().sub(z.center);
      const s = d.dot(z.axis);
      if (Math.abs(s) <= z.half && d.addScaledVector(z.axis, -s).length() <= z.radius) return k;
    }
    return -1;
  };
  const axial = (a, b, z) => Math.abs(new THREE.Vector3().fromArray(data.POSITION, a * 3).applyMatrix4(toWorld)
    .sub(new THREE.Vector3().fromArray(data.POSITION, b * 3).applyMatrix4(toWorld)).dot(axes[z].axis));
  const added = { vertices: 0, passes: 0 };
  for (let pass = 0; pass < maxPasses; pass++) {
    const { id } = weldIds(data.POSITION, sizeEps(data.POSITION));
    const n = data.POSITION.length / 3;
    const zone = new Int16Array(n);
    for (let i = 0; i < n; i++) zone[i] = zoneOf(i);
    // Aristas soldadas -> triángulos que las usan
    const edgeTris = new Map();
    const key = (a, b) => (id[a] < id[b] ? `${id[a]}_${id[b]}` : `${id[b]}_${id[a]}`);
    for (let t = 0; t < index.length / 3; t++) {
      for (let e = 0; e < 3; e++) {
        const k = key(index[t * 3 + e], index[t * 3 + ((e + 1) % 3)]);
        (edgeTris.get(k) ?? edgeTris.set(k, []).get(k)).push(t);
      }
    }
    const cand = [];
    for (const [k, tris] of edgeTris) {
      const t = tris[0];
      let a = -1, b = -1;
      for (let e = 0; e < 3; e++) {
        const x = index[t * 3 + e], y = index[t * 3 + ((e + 1) % 3)];
        if (key(x, y) === k) { a = x; b = y; }
      }
      const z = zone[a];
      if (z < 0 || zone[b] !== z) continue;
      const ax = axial(a, b, z);
      if (ax > (2 * axes[z].half) / minRings) cand.push([ax, k]);
    }
    if (!cand.length) break;
    cand.sort((x, y) => y[0] - x[0]);
    const used = new Uint8Array(index.length / 3);
    const mid = new Map();
    const newTris = [];
    const midpoint = (a, b) => {
      const mk = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (mid.has(mk)) return mid.get(mk);
      const m = data.POSITION.length / 3;
      for (const s of sems) {
        if (s === 'JOINTS_0' || s === 'WEIGHTS_0') continue;
        const sz = size[s];
        for (let c = 0; c < sz; c++) data[s].push((data[s][a * sz + c] + data[s][b * sz + c]) / 2);
        if (s === 'NORMAL') {
          const v = new THREE.Vector3().fromArray(data[s], m * 3).normalize();
          v.toArray(data[s], m * 3);
        }
      }
      if (data.JOINTS_0) {
        const w = new Map();
        for (const v of [a, b]) for (let k = 0; k < 4; k++) {
          const ww = data.WEIGHTS_0[v * 4 + k] / 2;
          if (ww > 0) w.set(data.JOINTS_0[v * 4 + k], (w.get(data.JOINTS_0[v * 4 + k]) ?? 0) + ww);
        }
        for (const [j, ww] of top4(w)) { data.JOINTS_0.push(j); data.WEIGHTS_0.push(ww); }
      }
      mid.set(mk, m);
      added.vertices++;
      return m;
    };
    for (const [, k] of cand) {
      const tris = edgeTris.get(k);
      if (tris.some((t) => used[t])) continue;
      for (const t of tris) {
        used[t] = 1;
        const v = index.slice(t * 3, t * 3 + 3);
        for (let e = 0; e < 3; e++) {
          const a = v[e], b = v[(e + 1) % 3], c = v[(e + 2) % 3];
          if (key(a, b) !== k) continue;
          const m = midpoint(a, b);
          // (a, b, c) -> (a, m, c) y (m, b, c): mismo sentido de giro
          index[t * 3] = a; index[t * 3 + 1] = m; index[t * 3 + 2] = c;
          newTris.push(m, b, c);
          break;
        }
      }
    }
    index = index.concat(newTris);
    added.passes++;
  }
  for (const s of sems) {
    const Ctor = acc[s].getArray().constructor;
    acc[s].setArray(new Ctor(data[s]));
  }
  const count = data.POSITION.length / 3;
  prim.getIndices().setArray(count > 65535 ? new Uint32Array(index) : new (prim.getIndices().getArray().constructor)(index));
  return { trianglesBefore: startTris, trianglesAfter: index.length / 3, ...added };
}

/**
 * Suaviza los pesos alrededor de las articulaciones (cada vuelta, cada vértice va `factor` hacia la media de sus vecinos).
 * @param {import('@gltf-transform/core').Primitive} prim
 * @param {{ center: THREE.Vector3, radius: number }[]} zones en el mundo de enlace
 * @param {THREE.Matrix4} toWorld
 * @param {{ rounds?: number, factor?: number }} [opts]
 */
export function smoothJointWeights(prim, zones, toWorld, { rounds = 3, factor = 0.5 } = {}) {
  const pos = prim.getAttribute('POSITION').getArray();
  const J = prim.getAttribute('JOINTS_0');
  const W = prim.getAttribute('WEIGHTS_0');
  const ja = J.getArray(), wa = W.getArray();
  const index = prim.getIndices().getArray();
  const { id, count } = weldIds(pos, sizeEps(pos));
  const nbr = Array.from({ length: count }, () => new Set());
  for (let f = 0; f < index.length; f += 3) {
    for (let e = 0; e < 3; e++) {
      const a = id[index[f + e]], b = id[index[f + ((e + 1) % 3)]];
      nbr[a].add(b); nbr[b].add(a);
    }
  }
  // Pesos por vértice soldado (los gemelos se promedian: después reciben el mismo)
  let cur = Array.from({ length: count }, () => new Map());
  const twins = new Int32Array(count);
  for (let i = 0; i < id.length; i++) {
    twins[id[i]]++;
    for (let k = 0; k < 4; k++) if (wa[i * 4 + k] > 0) cur[id[i]].set(ja[i * 4 + k], (cur[id[i]].get(ja[i * 4 + k]) ?? 0) + wa[i * 4 + k]);
  }
  cur = cur.map((m, w) => new Map([...m].map(([j, x]) => [j, x / twins[w]])));
  const inZone = new Uint8Array(count);
  const v = new THREE.Vector3();
  for (let i = 0; i < id.length; i++) {
    v.fromArray(pos, i * 3).applyMatrix4(toWorld);
    if (zones.some((z) => v.distanceTo(z.center) <= z.radius)) inZone[id[i]] = 1;
  }
  let touched = 0;
  for (let r = 0; r < rounds; r++) {
    cur = cur.map((m, w) => {
      if (!inZone[w] || !nbr[w].size) return m;
      const avg = new Map();
      for (const n of nbr[w]) for (const [j, x] of cur[n]) avg.set(j, (avg.get(j) ?? 0) + x / nbr[w].size);
      const out = new Map();
      for (const [j, x] of m) out.set(j, x * (1 - factor));
      for (const [j, x] of avg) out.set(j, (out.get(j) ?? 0) + x * factor);
      return out;
    });
  }
  for (let i = 0; i < id.length; i++) {
    if (!inZone[id[i]]) continue;
    touched++;
    top4(cur[id[i]]).forEach(([j, x], k) => { ja[i * 4 + k] = j; wa[i * 4 + k] = x; });
  }
  J.setArray(ja);
  W.setArray(wa);
  return { vertices: touched };
}

/**
 * Añade <Lado>ArmTwist y <Lado>ForeArmTwist al esqueleto y les pasa su parte de los pesos.
 * @param {import('@gltf-transform/core').Document} doc
 * @param {import('@gltf-transform/core').Skin} skin
 * @param {import('@gltf-transform/core').Primitive[]} prims mallas a repesar (el cuerpo)
 * @param {THREE.Matrix4} toWorld bind shape
 * @param {(name: string) => string} realName nombre canónico (LeftArm) -> nombre en el .glb (mixamorig:LeftArm)
 */
export function addTwistBones(doc, skin, prims, toWorld, realName = (n) => n) {
  const joints = skin.listJoints();
  const find = (n) => joints.find((j) => j.getName() === realName(n));
  const ibmAcc = skin.getInverseBindMatrices();
  const ibm = Array.from(ibmAcc.getArray());
  const pos = (node) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(node.getWorldMatrix()));
  const created = [];
  const specs = [];
  for (const side of ['Left', 'Right']) {
    const arm = find(`${side}Arm`), fore = find(`${side}ForeArm`), hand = find(`${side}Hand`);
    if (!arm || !fore || !hand) continue;
    // Cerca del hombro (un cuarto del brazo) y a media altura del antebrazo, con los ejes del padre
    // share(t, r): parte del peso del padre que pasa al hueso de torsión; t a lo largo del hueso (0 articulación, 1 hijo),
    // r distancia al eje (m). La del hombro empieza en la articulación y no toca el tronco: con la piel del costado y del
    // pecho que pesa algo al brazo, el contragiro la cizallaba (más láminas en el tronco alto al apuntar y trepar).
    for (const [name, parent, child, at, share] of [
      [`${side}ArmTwist`, arm, fore, 0.25, (t, r) => smooth(-0.02, 0.12, t) * (1 - smooth(0.15, 0.75, t)) * (1 - smooth(0.07, 0.11, r))],
      [`${side}ForeArmTwist`, fore, hand, 0.5, (t) => smooth(0.2, 0.9, t)]
    ]) {
      const node = doc.createNode(realName(name)).setTranslation(child.getTranslation().map((v) => v * at)).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
      parent.addChild(node);
      skin.addJoint(node);
      const inv = new THREE.Matrix4().fromArray(node.getWorldMatrix()).invert().multiply(toWorld);
      ibm.push(...inv.elements);
      created.push(node);
      specs.push({ from: joints.indexOf(parent), to: skin.listJoints().indexOf(node), a: pos(parent), b: pos(child), share });
    }
  }
  ibmAcc.setArray(new Float32Array(ibm));
  const v = new THREE.Vector3();
  let moved = 0;
  for (const prim of prims) {
    const P = prim.getAttribute('POSITION').getArray();
    const J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
    let ja = J.getArray();
    if (ja instanceof Uint8Array && skin.listJoints().length > 255) ja = new Uint16Array(ja);
    const wa = W.getArray();
    for (let i = 0; i < P.length / 3; i++) {
      v.fromArray(P, i * 3).applyMatrix4(toWorld);
      const m = new Map();
      for (let k = 0; k < 4; k++) if (wa[i * 4 + k] > 0) m.set(ja[i * 4 + k], (m.get(ja[i * 4 + k]) ?? 0) + wa[i * 4 + k]);
      let changed = false;
      for (const s of specs) {
        const w = m.get(s.from);
        if (!w) continue;
        const seg = s.b.clone().sub(s.a);
        const t = v.clone().sub(s.a).dot(seg) / seg.lengthSq();
        const r = v.clone().sub(s.a).addScaledVector(seg, -t).length();
        const part = w * s.share(Math.min(1, t), r);
        if (part < 1e-4) continue;
        m.set(s.from, w - part);
        m.set(s.to, (m.get(s.to) ?? 0) + part);
        changed = true;
      }
      if (!changed) continue;
      moved++;
      top4(m).forEach(([j, x], k) => { ja[i * 4 + k] = j; wa[i * 4 + k] = x; });
    }
    J.setArray(ja);
    W.setArray(wa);
  }
  return { bones: created.map((n) => n.getName()), vertices: moved };
}
