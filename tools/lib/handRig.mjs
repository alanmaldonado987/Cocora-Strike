// tools/lib/handRig.mjs
// Dedos para el esqueleto de 24 huesos de Meshy (que termina en la muñeca: la mano entera era un solo hueso y no
// podía cerrarse sobre un arma). A cada mano se le añaden tres huesos hijos de `<Lado>Hand`:
//   <Lado>HandFingers1  nudillos de los cuatro dedos (van juntos: bastan para cerrar el puño)
//   <Lado>HandFingers2  mitad de los dedos (segunda falange)
//   <Lado>HandThumb1    pulgar
// y se reparten los pesos de la mano entre ellos. La malla, las UV y el resto del esqueleto no cambian; los clips
// existentes no tienen pistas para estos huesos, así que siguen a la mano hasta que el juego los dobla.
//
// Marco de cada hueso nuevo en reposo: +Y a lo largo del dedo y +Z hacia la palma, de modo que girar sobre su +X en
// sentido positivo cierra el dedo hacia la palma (ver client/js/player/handGrip.js).
//
// Cómo se mide la mano (sirve para cualquier pose de enlace: los soldados del Ejército están con los brazos abajo):
//   - eje u: de la muñeca a la punta de los dedos; t = avance a lo largo de u en fracciones del largo de la mano.
//   - eje lateral w: dirección de mayor dispersión de la zona de los dedos (los cuatro dedos van lado a lado).
//   - pulgar: el dedo más lateral, separado del índice por un hueco entre su base y los nudillos.
//   - lado de la palma: el pulgar sobresale hacia la palma; sin pulgar suelto, hacia donde se curvan las puntas.
import * as THREE from 'three';
import { readRig } from './characterRigFit.mjs';

export const FINGER_SUFFIXES = Object.freeze({ fingers1: 'HandFingers1', fingers2: 'HandFingers2', thumb: 'HandThumb1' });
const SIDES = ['Left', 'Right'];
/** Nudillos y segunda falange (fracción del largo de la mano, desde la muñeca). */
const KNUCKLE_T = 0.56;
const MID_FINGER_T = 0.77;

const v3 = () => new THREE.Vector3();
const smooth = (a, b, x) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

function readSkinWeights(prim, count) {
  const Jacc = prim.getAttribute('JOINTS_0');
  const Wacc = prim.getAttribute('WEIGHTS_0');
  const J = new Uint16Array(count * 4);
  const W = new Float32Array(count * 4);
  const j = [], w = [];
  for (let i = 0; i < count; i++) {
    Jacc.getElement(i, j);
    Wacc.getElement(i, w);
    let s = 0;
    for (let k = 0; k < 4; k++) s += w[k];
    for (let k = 0; k < 4; k++) {
      J[i * 4 + k] = j[k];
      W[i * 4 + k] = s > 0 ? w[k] / s : 0;
    }
  }
  return { J, W };
}

/** Vértices soldados por posición (cruzan costuras de UV) y vecinos de cada uno sobre la malla. */
function weldedTopology(prim, pos) {
  const count = pos.length / 3;
  const weld = new Map();
  const welded = new Uint32Array(count);
  for (let v = 0; v < count; v++) {
    const key = `${pos[v * 3].toFixed(4)},${pos[v * 3 + 1].toFixed(4)},${pos[v * 3 + 2].toFixed(4)}`;
    if (!weld.has(key)) weld.set(key, v);
    welded[v] = weld.get(key);
  }
  const nbrs = Array.from({ length: count }, () => []);
  const idx = prim.getIndices().getArray();
  const link = (a, b) => {
    if (!nbrs[a].includes(b)) nbrs[a].push(b);
  };
  for (let t = 0; t < idx.length; t += 3) {
    const a = welded[idx[t]], b = welded[idx[t + 1]], c = welded[idx[t + 2]];
    link(a, b); link(a, c); link(b, a); link(b, c); link(c, a); link(c, b);
  }
  return { welded, nbrs };
}

function principalAxis(vectors, ortho) {
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const m = v3();
  for (const p of vectors) m.add(p);
  m.divideScalar(vectors.length || 1);
  for (const p of vectors) {
    const a = [p.x - m.x, p.y - m.y, p.z - m.z];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r * 3 + c] += a[r] * a[c];
  }
  const v = new THREE.Vector3(0.3, 0.8, 0.5).addScaledVector(ortho, -0.5);
  for (let it = 0; it < 60; it++) {
    const a = v.toArray();
    v.set(C[0] * a[0] + C[1] * a[1] + C[2] * a[2], C[3] * a[0] + C[4] * a[1] + C[5] * a[2], C[6] * a[0] + C[7] * a[1] + C[8] * a[2]);
    v.addScaledVector(ortho, -v.dot(ortho)).normalize();
  }
  return v;
}

/** Cuaternión de un marco con +Y = y y +Z lo más cerca posible de z. */
function frameQuat(y, z) {
  const Y = y.clone().normalize();
  const X = new THREE.Vector3().crossVectors(Y, z).normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
}

/**
 * Mide una mano y decide los huesos nuevos y el reparto de pesos.
 * @returns {{ bones: Array<{ name: string, parent: string, P: THREE.Vector3, Q: THREE.Quaternion }>, assign: Map<number, Array<[string, number]>>, info: object }}
 */
function analyzeHand(rig, side, skin, topo) {
  const { pos, P, L } = rig;
  const names = rig.joints.map((j) => j.getName());
  const hi = names.indexOf(`${side}Hand`);
  const H = P.get(`${side}Hand`);
  const fdir = H.clone().sub(P.get(`${side}ForeArm`)).normalize();
  const count = pos.length / 3;
  const p = v3();
  const at = (i) => p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);

  // Vértices de la mano: dominados por el hueso de la mano (sólo los soldados de la soldadura)
  const hand = [];
  for (let i = 0; i < count; i++) {
    if (topo.welded[i] !== i) continue;
    let wh = 0;
    for (let k = 0; k < 4; k++) if (skin.J[i * 4 + k] === hi) wh += skin.W[i * 4 + k];
    if (wh >= 0.5 && at(i).distanceTo(H) < 0.2 * L) hand.push(i);
  }
  if (hand.length < 12) throw new Error(`${side}: mano sin vértices suficientes (${hand.length})`);
  // Eje de la mano: de la muñeca a las puntas (8 % más lejano según el antebrazo)
  const byFore = hand.map((i) => [at(i).clone().sub(H).dot(fdir), i]).sort((a, b) => b[0] - a[0]);
  const tip = v3();
  const nTip = Math.max(3, Math.round(byFore.length * 0.08));
  for (let k = 0; k < nTip; k++) tip.add(at(byFore[k][1]));
  tip.divideScalar(nTip);
  const u = tip.clone().sub(H).normalize();
  let len = 0;
  for (const i of hand) len = Math.max(len, at(i).clone().sub(H).dot(u));
  const tOf = new Map(hand.map((i) => [i, at(i).clone().sub(H).dot(u) / len]));

  // Lateral (los dedos lado a lado) y normal de la palma (signo aún por decidir)
  const fingerZone = hand.filter((i) => tOf.get(i) > 0.6 && tOf.get(i) < 0.95).map((i) => {
    const d = at(i).clone().sub(H);
    return d.addScaledVector(u, -d.dot(u));
  });
  const w = principalAxis(fingerZone, u);
  const n = new THREE.Vector3().crossVectors(u, w).normalize();

  // Puntas de los dedos: máximos locales de la distancia desde detrás de la muñeca.
  // El pulgar es la más corta de las dos puntas extremas en lo lateral (la otra es el meñique).
  const sOf = (i) => at(i).clone().sub(H).dot(w);
  // Distancia a un punto detrás de la muñeca: las puntas (también la del pulgar, que se abre de lado) son máximos
  // locales. Euclídea y no geodésica: varias mallas traen la mano en piezas sueltas.
  const O = H.clone().addScaledVector(u, -0.25 * len);
  const geo = new Map(hand.map((i) => [i, at(i).distanceTo(O)]));
  const gmax = Math.max(...geo.values());
  const ring2 = (v) => {
    const out = new Set(topo.nbrs[v]);
    for (const a of topo.nbrs[v]) for (const b of topo.nbrs[a]) out.add(b);
    return out;
  };
  let tips = hand.filter((v) => geo.has(v) && geo.get(v) > 0.45 * gmax && [...ring2(v)].every((nb) => !geo.has(nb) || geo.get(nb) <= geo.get(v)));
  const rawTips = tips.length;
  // Una punta por dedo
  tips.sort((a, b) => geo.get(b) - geo.get(a));
  const merged = [];
  for (const v of tips) if (merged.every((m) => at(m).clone().distanceTo(at(v)) > 0.06 * len)) merged.push(v);
  tips = merged.sort((a, b) => sOf(a) - sOf(b));
  let thumbTip = null;
  if (tips.length >= 2) {
    // En cada extremo, la punta más corta de las que están casi a la misma altura lateral: en manos delgadas el
    // pulgar puede quedar pegado al índice y no ser el extremo exacto.
    const shortestNear = (edge) => tips
      .filter((v) => Math.abs(sOf(v) - sOf(edge)) < 0.05 * len)
      .reduce((m, v) => (tOf.get(v) < tOf.get(m) ? v : m), edge);
    const a = shortestNear(tips[0]), b = shortestNear(tips[tips.length - 1]);
    thumbTip = tOf.get(a) < tOf.get(b) ? a : b;
    // Debe ser claramente más corto que el dedo más largo
    if (tOf.get(thumbTip) > 0.86) thumbTip = null;
  }
  // Huesos de la mano como segmentos (pulgar, cada dedo y la palma hacia cada dedo): cada vértice va con el más
  // cercano. El pulgar nace en el borde de la palma de su lado, cerca de la muñeca.
  let thumb = null;
  let thumbSeg = null;
  const segD = (q, a, b) => {
    const ab = b.clone().sub(a);
    const k = Math.max(0, Math.min(1, q.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)));
    return { d: q.distanceTo(a.clone().addScaledVector(ab, k)), k };
  };
  if (thumbTip !== null) {
    const T = at(thumbTip).clone();
    const B = H.clone().addScaledVector(u, 0.25 * len).addScaledVector(w, 0.5 * sOf(thumbTip));
    thumbSeg = { a: B, b: T };
    const others = tips.filter((v) => v !== thumbTip).map((v) => at(v).clone());
    const segs = [];
    for (const F of others) {
      const K = H.clone().addScaledVector(u, 0.5 * len).addScaledVector(w, 0.8 * F.clone().sub(H).dot(w));
      segs.push({ a: K, b: F }, { a: H.clone(), b: K });
    }
    segs.push({ a: H.clone().addScaledVector(u, -0.3 * len), b: H.clone() });
    const thumbK = new Map();
    thumb = hand.filter((i) => {
      const q = at(i).clone();
      const th = segD(q, B, T);
      if (th.k < 0.08 || segs.some((sg) => segD(q, sg.a, sg.b).d < th.d)) return false;
      thumbK.set(i, th.k);
      return true;
    });
    thumbSeg.k = thumbK;
    if (thumb.length < 6) thumb = null;
  }
  const tSide = thumbTip !== null ? Math.sign(sOf(thumbTip)) : 0;
  const thumbSet = new Set(thumb || []);
  const main = hand.filter((i) => !thumbSet.has(i));
  const centroid = (list) => list.reduce((acc, i) => acc.add(at(i)), v3()).divideScalar(list.length || 1);
  const comps = { thumbSide: tSide, tips: tips.map((v) => [+tOf.get(v).toFixed(2), +(sOf(v) / len).toFixed(2), +(geo.get(v) / gmax).toFixed(2)]), raw: rawTips };

  // Lado de la palma
  const mainBase = main.filter((i) => tOf.get(i) > 0.3 && tOf.get(i) < 0.62);
  let palmSign = 0;
  if (thumb?.length) palmSign = Math.sign(centroid(thumb).sub(centroid(mainBase)).dot(n));
  if (!palmSign) {
    const tips = main.filter((i) => tOf.get(i) > 0.88);
    const roots = main.filter((i) => tOf.get(i) > 0.55 && tOf.get(i) < 0.65);
    palmSign = Math.sign(centroid(tips).sub(centroid(roots)).dot(n)) || 1;
  }
  const pn = n.clone().multiplyScalar(palmSign);

  // Huesos nuevos
  const ring = (list, t0, t1) => {
    const sel = list.filter((i) => tOf.get(i) >= t0 && tOf.get(i) <= t1);
    return sel.length ? centroid(sel) : null;
  };
  const K = ring(main, KNUCKLE_T - 0.04, KNUCKLE_T + 0.04) || H.clone().addScaledVector(u, KNUCKLE_T * len);
  const M = ring(main, MID_FINGER_T - 0.04, MID_FINGER_T + 0.04) || H.clone().addScaledVector(u, MID_FINGER_T * len);
  const qFingers = frameQuat(u, pn);
  const bones = [
    { name: `${side}${FINGER_SUFFIXES.fingers1}`, parent: `${side}Hand`, P: K, Q: qFingers },
    { name: `${side}${FINGER_SUFFIXES.fingers2}`, parent: `${side}${FINGER_SUFFIXES.fingers1}`, P: M, Q: qFingers.clone() }
  ];
  let thumbInfo = null;
  if (thumb?.length) {
    const { a: B, b: T } = thumbSeg;
    const d = T.clone().sub(B).normalize();
    const base = B.clone().lerp(T, 0.22);
    // Se cierra hacia la palma y cruza hacia los dedos
    const across = centroid(main).sub(base);
    across.addScaledVector(d, -across.dot(d)).normalize();
    const toward = pn.clone().addScaledVector(across, 0.5).normalize();
    bones.push({ name: `${side}${FINGER_SUFFIXES.thumb}`, parent: `${side}Hand`, P: base, Q: frameQuat(d, toward) });
    thumbInfo = { verts: thumb.length };
  }

  // Reparto de pesos: fracción de la parte de la mano que pasa a cada hueso nuevo
  const assign = new Map();
  for (const i of hand) {
    const t = tOf.get(i);
    if (!thumbSet.has(i)) {
      const a = smooth(KNUCKLE_T - 0.1, KNUCKLE_T + 0.02, t);
      if (a <= 0) continue;
      const b = smooth(MID_FINGER_T - 0.06, MID_FINGER_T + 0.05, t);
      assign.set(i, [[`${side}Hand`, 1 - a], [`${side}${FINGER_SUFFIXES.fingers1}`, a * (1 - b)], [`${side}${FINGER_SUFFIXES.fingers2}`, a * b]]);
    } else if (thumbInfo) {
      const a = smooth(0.12, 0.34, thumbSeg.k.get(i));
      if (a > 0) assign.set(i, [[`${side}Hand`, 1 - a], [`${side}${FINGER_SUFFIXES.thumb}`, a]]);
    }
  }
  return {
    bones,
    assign,
    info: { verts: hand.length, len: +(len / L).toFixed(3), pieces: comps, thumb: thumbInfo, palmSign, u: u.toArray(), w: w.toArray(), pn: pn.toArray() }
  };
}

/**
 * Añade los huesos de los dedos al documento (si no los tiene) y reparte los pesos de cada mano.
 * @param {import('@gltf-transform/core').Document} doc
 */
export function addFingerBones(doc) {
  const rig = readRig(doc);
  if (rig.byName.has(`Left${FINGER_SUFFIXES.fingers1}`)) return { skipped: true };
  const count = rig.pos.length / 3;
  const skinW = readSkinWeights(rig.prim, count);
  const topo = weldedTopology(rig.prim, rig.pos);
  const result = {};
  const added = [];
  const assignAll = new Map();
  for (const side of SIDES) {
    const r = analyzeHand(rig, side, skinW, topo);
    result[side] = r.info;
    added.push(...r.bones);
    for (const [i, list] of r.assign) assignAll.set(i, list);
  }

  // Nodos y articulaciones nuevas (al final de la lista: los índices existentes no cambian)
  const Pw = new Map(rig.P);
  const Qw = new Map(rig.Q);
  const nodes = new Map(rig.joints.map((j) => [j.getName(), j]));
  for (const b of added) {
    const parentQ = Qw.get(b.parent);
    const qpInv = parentQ.clone().invert();
    const t = b.P.clone().sub(Pw.get(b.parent)).applyQuaternion(qpInv);
    const q = qpInv.multiply(b.Q);
    const node = doc.createNode(b.name).setTranslation(t.toArray()).setRotation(q.toArray()).setScale([1, 1, 1]);
    nodes.get(b.parent).addChild(node);
    rig.skin.addJoint(node);
    nodes.set(b.name, node);
    Pw.set(b.name, b.P);
    Qw.set(b.name, b.Q);
  }
  const joints = rig.skin.listJoints();
  const index = new Map(joints.map((j, i) => [j.getName(), i]));
  const ibm = rig.skin.getInverseBindMatrices();
  const old = ibm.getArray();
  const out = new Float32Array(joints.length * 16);
  out.set(old.subarray(0, rig.joints.length * 16));
  joints.forEach((j, i) => {
    if (i < rig.joints.length) return;
    const Wj = rig.A.clone().multiply(new THREE.Matrix4().compose(Pw.get(j.getName()), Qw.get(j.getName()), new THREE.Vector3(1, 1, 1)));
    out.set(Wj.invert().multiply(rig.A).multiply(rig.bindToArm).elements, i * 16);
  });
  ibm.setArray(out);

  // Pesos: la parte de la mano de cada vértice se reparte; el resto (antebrazo) se conserva. 4 mayores, normalizados
  const J = new Uint16Array(count * 4);
  const W = new Float32Array(count * 4);
  for (let v = 0; v < count; v++) {
    const list = assignAll.get(topo.welded[v]);
    const row = new Map();
    for (let k = 0; k < 4; k++) {
      const j = skinW.J[v * 4 + k], w = skinW.W[v * 4 + k];
      if (w <= 0) continue;
      const name = joints[j].getName();
      if (list && name === list[0][0]) {
        for (const [bone, f] of list) row.set(index.get(bone), (row.get(index.get(bone)) || 0) + w * f);
      } else {
        row.set(j, (row.get(j) || 0) + w);
      }
    }
    const top = [...row].filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, [, w]) => s + w, 0) || 1;
    top.forEach(([j, w], k) => {
      J[v * 4 + k] = j;
      W[v * 4 + k] = w / sum;
    });
  }
  rig.prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(J));
  rig.prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(W));
  return { skipped: false, ...result };
}

/**
 * Quita los huesos de los dedos (sus pesos vuelven a la mano). Para regenerarlos o para usar un cuerpo con dedos
 * como plantilla de otro (tools/build_character_variants.mjs).
 * @param {import('@gltf-transform/core').Document} doc
 */
export function removeFingerBones(doc) {
  const skin = doc.getRoot().listSkins()[0];
  const joints = skin.listJoints();
  const isFinger = (j) => Object.values(FINGER_SUFFIXES).some((s) => j.getName().endsWith(s));
  if (!joints.some(isFinger)) return false;
  const keep = joints.filter((j) => !isFinger(j));
  const newIndex = new Map(keep.map((j, i) => [j, i]));
  const handOf = (j) => {
    let p = j;
    while (p && isFinger(p)) p = joints.find((c) => c.listChildren().includes(p));
    return p;
  };
  const remap = joints.map((j) => newIndex.get(isFinger(j) ? handOf(j) : j));
  const ibm = skin.getInverseBindMatrices();
  const old = ibm.getArray();
  const out = new Float32Array(keep.length * 16);
  keep.forEach((j, i) => out.set(old.subarray(joints.indexOf(j) * 16, joints.indexOf(j) * 16 + 16), i * 16));
  for (const prim of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
    const Jacc = prim.getAttribute('JOINTS_0');
    const Wacc = prim.getAttribute('WEIGHTS_0');
    if (!Jacc) continue;
    const n = Jacc.getCount();
    const J = new Uint16Array(n * 4);
    const W = new Float32Array(n * 4);
    const j = [], w = [];
    for (let i = 0; i < n; i++) {
      Jacc.getElement(i, j);
      Wacc.getElement(i, w);
      const row = new Map();
      for (let k = 0; k < 4; k++) if (w[k] > 0) row.set(remap[j[k]], (row.get(remap[j[k]]) || 0) + w[k]);
      const top = [...row].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = top.reduce((s, [, x]) => s + x, 0) || 1;
      top.forEach(([jj, ww], k) => {
        J[i * 4 + k] = jj;
        W[i * 4 + k] = ww / sum;
      });
    }
    prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(J));
    prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(W));
  }
  for (const j of joints.filter(isFinger)) {
    skin.removeJoint(j);
    j.dispose();
  }
  ibm.setArray(out);
  return true;
}
