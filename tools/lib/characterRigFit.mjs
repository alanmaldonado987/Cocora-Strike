// tools/lib/characterRigFit.mjs
// Ajuste del esqueleto del soldado (24 huesos de Meshy) a otro cuerpo en pose T y nuevos pesos de piel.
//
// Los personajes de CocoraStrikeUnity (paisa, guerrillero) recibían el esqueleto del soldado tal cual, solo escalado
// por la envergadura y la línea de los brazos. Sus cuerpos tienen otras proporciones: los huesos del brazo quedaban
// 7-13 cm por detrás del brazo, la muñeca dentro de la mano o del antebrazo, y rodillas y tobillos fuera de la pierna;
// al animar, cada giro doblaba la malla por el sitio equivocado. Aquí:
//   1. Se mide el cuerpo por secciones (centroides alrededor de cada articulación) y se colocan las articulaciones con
//      el mismo desfase anatómico que tienen en el soldado (el rig de Meshy sirve de referencia).
//   2. Cada hueso se reorienta de forma mínima (arco más corto) para que su +Y apunte a su hijo, así las rotaciones de
//      los clips siguen valiendo tal cual (el juego no necesita corregirlas) y solo cambian las longitudes.
//   3. Pesos nuevos: hueso más cercano por segmentos (con reglas para ropa suelta: poncho, chaquetón, bolso) y
//      suavizado sobre la malla para repartir los pliegues.
// La malla (posiciones, UV, normales, textura) no cambia: solo nodos del esqueleto, matrices de enlace y pesos.
import * as THREE from 'three';

/** Hijo que define la dirección de cada hueso (el resto de hijos solo se desplazan con él). */
const PRIMARY_CHILD = Object.freeze({
  Hips: 'Spine02', Spine02: 'Spine01', Spine01: 'Spine', Spine: 'neck', neck: 'Head', Head: 'head_end',
  LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand',
  RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand',
  LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase',
  RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase'
});
const SIDES = Object.freeze([
  { name: 'Left', sign: 1 },
  { name: 'Right', sign: -1 }
]);
/** Bandas de medida alrededor de cada articulación (en fracciones de L = altura de la cabeza sobre el suelo). */
const LEG_BANDS = Object.freeze({
  Leg: { d0: -0.16, d1: -0.06, r: 0.07 }, // media espinilla, por debajo del borde de ponchos y chaquetas
  Foot: { d0: 0.01, d1: 0.06, r: 0.06 } // caña de la bota
});
const HEAD_BAND = Object.freeze({ d0: 0.03, d1: 0.1, r: 0.09 }); // de la barbilla a la nariz (sin el ala del sombrero)
const ARM_BIN = 0.012;
const SMOOTH_ITERS = 4;
/** Ropa suelta: vértices a más de esta distancia radial del muslo (por encima de la rodilla) siguen a la cadera. */
const LOOSE_CLOTH_R = 0.075;

const v3 = () => new THREE.Vector3();

// ---------------------------------------------------------------------------------------------------------------
// Lectura del rig (espacio de la armadura: el nodo padre de Hips)
// ---------------------------------------------------------------------------------------------------------------

/**
 * @param {import('@gltf-transform/core').Document} doc
 */
export function readRig(doc) {
  const root = doc.getRoot();
  const skin = root.listSkins()[0];
  if (!skin) throw new Error('el modelo no tiene esqueleto');
  const joints = skin.listJoints();
  const byName = new Map(joints.map((j) => [j.getName(), j]));
  const hips = byName.get('Hips');
  const armature = root.listNodes().find((n) => n.listChildren().includes(hips)) || null;
  const A = armature ? new THREE.Matrix4().fromArray(armature.getWorldMatrix()) : new THREE.Matrix4();
  const Ainv = A.clone().invert();
  const world = (n) => Ainv.clone().multiply(new THREE.Matrix4().fromArray(n.getWorldMatrix()));
  const P = new Map();
  const Q = new Map();
  for (const j of joints) {
    const m = world(j);
    const p = v3(), q = new THREE.Quaternion(), s = v3();
    m.decompose(p, q, s);
    P.set(j.getName(), p);
    Q.set(j.getName(), q);
  }
  const parent = new Map();
  for (const j of joints) {
    const p = joints.find((c) => c.listChildren().includes(j));
    parent.set(j.getName(), p ? p.getName() : null);
  }
  // Atributo POSITION -> espacio de la armadura (igual para todas las articulaciones en la pose de enlace)
  const ibm = skin.getInverseBindMatrices();
  const bindToArm = world(joints[0]).multiply(new THREE.Matrix4().fromArray(ibm.getElement(0, [])));
  const prim = root.listMeshes().flatMap((m) => m.listPrimitives()).find((p) => p.getAttribute('JOINTS_0'));
  const attr = prim.getAttribute('POSITION');
  const pos = new Float32Array(attr.getCount() * 3);
  const tmp = [];
  const v = v3();
  let ymin = Infinity;
  for (let i = 0; i < attr.getCount(); i++) {
    attr.getElement(i, tmp);
    v.fromArray(tmp).applyMatrix4(bindToArm);
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    ymin = Math.min(ymin, v.y);
  }
  const L = P.get('Head').y - ymin;
  return { doc, skin, joints, byName, armature, A, P, Q, parent, prim, pos, ymin, L, bindToArm };
}

// ---------------------------------------------------------------------------------------------------------------
// Medidas
// ---------------------------------------------------------------------------------------------------------------

/**
 * Centroide (x, z) de la sección horizontal alrededor de `c` (banda en y relativa a c.y, radio en el plano xz).
 * Empieza con un radio amplio (la conjetura inicial puede caer fuera de la pierna) y lo va cerrando; `side` (±1)
 * limita la búsqueda a un lado del eje del cuerpo para no tomar la otra pierna.
 */
function sectionXZ(rig, c, band, side = 0, axisX = 0) {
  const { pos, L } = rig;
  let cx = c.x, cz = c.z;
  let n = 0;
  for (const k of [2, 1.5, 1, 1, 1]) {
    let sx = 0, sz = 0;
    n = 0;
    for (let i = 0; i < pos.length; i += 3) {
      const dy = pos[i + 1] - c.y;
      if (dy < band.d0 * L || dy > band.d1 * L) continue;
      if (side && side * (pos[i] - axisX) < 0) continue;
      if (Math.hypot(pos[i] - cx, pos[i + 2] - cz) > k * band.r * L) continue;
      sx += pos[i]; sz += pos[i + 2]; n++;
    }
    if (!n) return null;
    cx = sx / n; cz = sz / n;
  }
  return n >= 4 ? { x: cx, z: cz } : null;
}

/**
 * Brazo en pose T: punta de los dedos, muñeca (donde la sección deja de ser una palma plana), borde del torso y
 * recta de los centroides de las secciones del brazo libre (y, z en función de x).
 */
function measureArm(rig, side) {
  const { pos, L, P } = rig;
  const s = side.sign;
  const hand = P.get(`${side.name}Hand`), fore = P.get(`${side.name}ForeArm`), arm = P.get(`${side.name}Arm`);
  let tip = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    if (Math.abs(pos[i + 1] - hand.y) > 0.12 * L || s * pos[i] < s * fore.x) continue;
    tip = Math.max(tip, s * pos[i]);
  }
  if (!Number.isFinite(tip)) return null;
  const w = ARM_BIN * L;
  const bins = [];
  for (let d = 0; tip - d > s * arm.x; d += w) {
    let n = 0, ylo = Infinity, yhi = -Infinity, zlo = Infinity, zhi = -Infinity, sy = 0, sz = 0;
    for (let i = 0; i < pos.length; i += 3) {
      const ax = tip - s * pos[i];
      if (ax < d || ax >= d + w || Math.abs(pos[i + 1] - hand.y) > 0.1 * L) continue;
      n++;
      ylo = Math.min(ylo, pos[i + 1]); yhi = Math.max(yhi, pos[i + 1]);
      zlo = Math.min(zlo, pos[i + 2]); zhi = Math.max(zhi, pos[i + 2]);
      sy += pos[i + 1]; sz += pos[i + 2];
    }
    bins.push({ d: d + w / 2, n, h: n ? yhi - ylo : 0, wz: n ? zhi - zlo : 0, cy: n ? sy / n : 0, cz: n ? sz / n : 0 });
  }
  // Borde del torso: la sección crece de golpe respecto al antebrazo
  const fore0 = bins.filter((b) => b.n >= 3 && b.d > 0.1 * L && b.d < 0.2 * L);
  const foreH = fore0.length ? Math.max(...fore0.map((b) => b.h)) : 0.06 * L;
  let edge = bins.length;
  for (let k = 0; k < bins.length; k++) {
    if (bins[k].d > 0.12 * L && bins[k].n >= 3 && bins[k].h > 1.6 * foreH) { edge = k; break; }
  }
  // Muñeca: la palma es plana (ancha en z, fina en y); el antebrazo es redondo
  let wrist = null;
  for (let k = 1; k < edge - 1; k++) {
    if (bins[k].d < 0.05 * L) continue;
    if (bins[k].d > 0.2 * L) break;
    const win = [bins[k - 1], bins[k], bins[k + 1]].filter((b) => b.n >= 2 && b.h > 1e-6);
    if (!win.length) continue;
    const ratio = win.reduce((a, b) => a + b.wz / b.h, 0) / win.length;
    if (ratio < 1.35) { wrist = bins[k].d; break; }
  }
  // Recta de los centroides del brazo libre (mínimos cuadrados ponderados por vértices)
  const pts = bins.slice(0, edge).filter((b) => b.n >= 2 && b.d > 0.03 * L);
  const fit = (key) => {
    let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const b of pts) { const x = b.d; sw += b.n; sx += b.n * x; sy += b.n * b[key]; sxx += b.n * x * x; sxy += b.n * x * b[key]; }
    const den = sw * sxx - sx * sx;
    const m = Math.abs(den) > 1e-12 ? (sw * sxy - sx * sy) / den : 0;
    return { m, b: (sy - m * sx) / (sw || 1) };
  };
  const ly = fit('cy'), lz = fit('cz');
  return {
    tip, wrist, edge: edge < bins.length ? bins[edge].d : null,
    /** punto de la recta del brazo a `d` de la punta de los dedos */
    at: (d) => new THREE.Vector3(s * (tip - d), ly.m * d + ly.b, lz.m * d + lz.b)
  };
}

/**
 * Medidas del cuerpo alrededor de las articulaciones dadas (o las actuales). En el soldado sirven para conocer el
 * desfase anatómico articulación-centroide; en el cuerpo nuevo, para colocar sus articulaciones.
 */
function measureBody(rig, P = rig.P) {
  const m = { legs: {}, arms: {}, head: null };
  for (const side of SIDES) {
    for (const [bone, band] of Object.entries(LEG_BANDS)) {
      m.legs[side.name + bone] = sectionXZ(rig, P.get(side.name + bone), band, side.sign, P.get('Hips').x);
    }
    m.arms[side.name] = measureArm({ ...rig, P }, side);
  }
  m.head = sectionXZ(rig, P.get('Head'), HEAD_BAND);
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Ajuste de articulaciones
// ---------------------------------------------------------------------------------------------------------------

/** Desfases de referencia del soldado (en fracciones de su L). */
export function referenceOffsets(refRig) {
  const { P, L } = refRig;
  const m = measureBody(refRig);
  const off = { legs: {}, arms: {}, head: null, elbowRatio: {}, wristFromTip: {} };
  for (const [k, c] of Object.entries(m.legs)) off.legs[k] = c ? { x: (P.get(k).x - c.x) / L, z: (P.get(k).z - c.z) / L } : { x: 0, z: 0 };
  off.head = m.head ? { x: (P.get('Head').x - m.head.x) / L, z: (P.get('Head').z - m.head.z) / L } : { x: 0, z: 0 };
  for (const side of SIDES) {
    const a = m.arms[side.name];
    const s = side.sign;
    const dOf = (bone) => a.tip - s * P.get(side.name + bone).x;
    const lineOff = (bone) => P.get(side.name + bone).clone().sub(a.at(dOf(bone))).divideScalar(L);
    off.arms[side.name] = { Hand: lineOff('Hand'), ForeArm: lineOff('ForeArm'), Arm: lineOff('Arm') };
    off.elbowRatio[side.name] = (dOf('ForeArm') - dOf('Hand')) / (dOf('Arm') - dOf('Hand'));
    off.wristFromTip[side.name] = dOf('Hand') / L;
    off.wristDetectBias = off.wristDetectBias || {};
    off.wristDetectBias[side.name] = a.wrist != null ? (dOf('Hand') - a.wrist) / L : 0;
  }
  return off;
}

/** Nuevas posiciones de las articulaciones del cuerpo (espacio de la armadura). */
export function fitJoints(rig, ref) {
  const { L } = rig;
  const P = new Map([...rig.P].map(([k, p]) => [k, p.clone()]));
  const delta = (name) => P.get(name).clone().sub(rig.P.get(name));
  for (let pass = 0; pass < 2; pass++) {
    const m = measureBody(rig, P);
    // Piernas: rodilla y tobillo en la pierna; la cadera (dentro de ponchos y chaquetas) sigue a la rodilla
    for (const side of SIDES) {
      for (const bone of ['Leg', 'Foot']) {
        const c = m.legs[side.name + bone];
        const o = ref.legs[side.name + bone];
        if (!c) continue;
        const p = P.get(side.name + bone);
        p.x = c.x + o.x * L;
        p.z = c.z + o.z * L;
      }
      const dKnee = P.get(side.name + 'Leg').clone().sub(rig.P.get(side.name + 'Leg'));
      P.get(side.name + 'UpLeg').copy(rig.P.get(side.name + 'UpLeg')).add(new THREE.Vector3(dKnee.x, 0, dKnee.z));
      const dAnkle = P.get(side.name + 'Foot').clone().sub(rig.P.get(side.name + 'Foot'));
      P.get(side.name + 'ToeBase').copy(rig.P.get(side.name + 'ToeBase')).add(new THREE.Vector3(dAnkle.x, 0, dAnkle.z));
    }
    // Cadera: entre las dos articulaciones de los muslos, como en el soldado
    const dL = delta('LeftUpLeg'), dR = delta('RightUpLeg');
    const dHips = new THREE.Vector3((dL.x + dR.x) / 2, 0, (dL.z + dR.z) / 2);
    P.get('Hips').copy(rig.P.get('Hips')).add(dHips);
    // Cabeza y cuello por la cara; la columna interpola entre cadera y cuello
    let dHead = dHips.clone();
    if (m.head) dHead = new THREE.Vector3(m.head.x + ref.head.x * L, 0, m.head.z + ref.head.z * L).sub(new THREE.Vector3(rig.P.get('Head').x, 0, rig.P.get('Head').z));
    for (const b of ['neck', 'Head', 'head_end', 'headfront']) P.get(b).copy(rig.P.get(b)).add(dHead);
    const y0 = rig.P.get('Hips').y, y1 = rig.P.get('neck').y;
    for (const b of ['Spine02', 'Spine01', 'Spine']) {
      const t = Math.min(1, Math.max(0, (rig.P.get(b).y - y0) / (y1 - y0 || 1)));
      P.get(b).copy(rig.P.get(b)).add(dHips.clone().lerp(dHead, t));
    }
    // Brazos: muñeca medida en la malla, codo en la proporción del soldado, hombro donde estaba (alineado por la
    // envergadura); los tres sobre la recta del brazo con el desfase del soldado
    const dSpine = delta('Spine');
    for (const side of SIDES) {
      const a = m.arms[side.name];
      if (!a) continue;
      const s = side.sign;
      const o = ref.arms[side.name];
      const dArm = a.tip - s * (rig.P.get(side.name + 'Arm').x + dSpine.x);
      const wristD = a.wrist != null ? a.wrist + ref.wristDetectBias[side.name] * L : ref.wristFromTip[side.name] * L;
      const elbowD = wristD + ref.elbowRatio[side.name] * (dArm - wristD);
      P.get(side.name + 'Hand').copy(a.at(wristD)).addScaledVector(o.Hand, L);
      P.get(side.name + 'ForeArm').copy(a.at(elbowD)).addScaledVector(o.ForeArm, L);
      P.get(side.name + 'Arm').copy(a.at(dArm)).addScaledVector(o.Arm, L);
      // Clavícula: a la altura del brazo, desde la columna
      const sh = P.get(side.name + 'Shoulder');
      sh.copy(rig.P.get(side.name + 'Shoulder')).add(dSpine);
      sh.y = P.get(side.name + 'Arm').y;
      sh.z = P.get(side.name + 'Arm').z;
      rig.fingertip = rig.fingertip || {};
      rig.fingertip[side.name] = a.at(0);
    }
  }
  return P;
}

// ---------------------------------------------------------------------------------------------------------------
// Escritura del esqueleto
// ---------------------------------------------------------------------------------------------------------------

/**
 * Orientaciones de reposo: arco mínimo para que +Y de cada hueso apunte a su hijo principal (las hojas giran como
 * su padre). Así las rotaciones locales de los clips del soldado producen el mismo gesto en el mundo.
 */
function restQuats(rig, P) {
  const Q = new Map();
  const corr = new Map();
  const order = orderedJoints(rig);
  const Y = new THREE.Vector3(0, 1, 0);
  for (const name of order) {
    const q0 = rig.Q.get(name);
    const child = PRIMARY_CHILD[name];
    let c;
    if (child && P.has(child)) {
      const from = Y.clone().applyQuaternion(q0);
      const to = P.get(child).clone().sub(P.get(name)).normalize();
      c = new THREE.Quaternion().setFromUnitVectors(from, to);
    } else if (/Hand$/.test(name) && rig.fingertip?.[name.replace('Hand', '')]) {
      const from = Y.clone().applyQuaternion(q0);
      const to = rig.fingertip[name.replace('Hand', '')].clone().sub(P.get(name)).normalize();
      c = new THREE.Quaternion().setFromUnitVectors(from, to);
    } else {
      const p = rig.parent.get(name);
      c = p ? corr.get(p).clone() : new THREE.Quaternion();
    }
    corr.set(name, c);
    Q.set(name, c.clone().multiply(q0));
  }
  return Q;
}

function orderedJoints(rig) {
  const out = [];
  const visit = (name) => {
    out.push(name);
    for (const [k, p] of rig.parent) if (p === name) visit(k);
  };
  for (const [k, p] of rig.parent) if (p === null) visit(k);
  return out;
}

function writeSkeleton(rig, P, Q) {
  const { byName, A } = rig;
  for (const name of orderedJoints(rig)) {
    const node = byName.get(name);
    const parent = rig.parent.get(name);
    let t, q;
    if (parent) {
      const qpInv = Q.get(parent).clone().invert();
      t = P.get(name).clone().sub(P.get(parent)).applyQuaternion(qpInv);
      q = qpInv.multiply(Q.get(name));
    } else {
      // Raíz del esqueleto: su padre es la armadura (o la escena): espacio de la armadura tal cual
      t = P.get(name).clone();
      q = Q.get(name).clone();
    }
    node.setTranslation(t.toArray()).setRotation(q.toArray()).setScale([1, 1, 1]);
  }
  // Matrices de enlace: los vértices quedan donde estaban en la pose de reposo
  const ibm = rig.skin.getInverseBindMatrices();
  const out = new Float32Array(rig.joints.length * 16);
  rig.joints.forEach((j, i) => {
    const Wj = A.clone().multiply(new THREE.Matrix4().compose(P.get(j.getName()), Q.get(j.getName()), new THREE.Vector3(1, 1, 1)));
    const m = Wj.invert().multiply(A).multiply(rig.bindToArm);
    out.set(m.elements, i * 16);
  });
  ibm.setArray(out);
}

// ---------------------------------------------------------------------------------------------------------------
// Pesos
// ---------------------------------------------------------------------------------------------------------------

function boneSegments(rig, P) {
  const segs = [];
  const add = (bone, a, b) => segs.push({ bone, a, b });
  add('Hips', P.get('Hips'), P.get('Spine02'));
  add('Hips', P.get('Hips'), P.get('LeftUpLeg'));
  add('Hips', P.get('Hips'), P.get('RightUpLeg'));
  for (const [a, b] of [['Spine02', 'Spine01'], ['Spine01', 'Spine'], ['Spine', 'neck'], ['neck', 'Head'], ['Head', 'head_end']]) add(a, P.get(a), P.get(b));
  for (const side of SIDES) {
    const n = side.name;
    add(`${n}Shoulder`, P.get(`${n}Shoulder`), P.get(`${n}Arm`));
    add(`${n}Arm`, P.get(`${n}Arm`), P.get(`${n}ForeArm`));
    add(`${n}ForeArm`, P.get(`${n}ForeArm`), P.get(`${n}Hand`));
    add(`${n}Hand`, P.get(`${n}Hand`), rig.fingertip?.[n] || P.get(`${n}Hand`).clone().multiplyScalar(1.15));
    add(`${n}UpLeg`, P.get(`${n}UpLeg`), P.get(`${n}Leg`));
    add(`${n}Leg`, P.get(`${n}Leg`), P.get(`${n}Foot`));
    add(`${n}Foot`, P.get(`${n}Foot`), P.get(`${n}ToeBase`));
    const toe = P.get(`${n}ToeBase`), foot = P.get(`${n}Foot`);
    const fwd = toe.clone().sub(foot);
    fwd.y = 0;
    add(`${n}ToeBase`, toe, toe.clone().addScaledVector(fwd, 0.6));
  }
  return segs;
}

function segDist(p, s) {
  const ab = s.b.clone().sub(s.a);
  const t = Math.max(0, Math.min(1, p.clone().sub(s.a).dot(ab) / (ab.lengthSq() || 1)));
  return p.distanceTo(s.a.clone().addScaledVector(ab, t));
}

/** Pesos nuevos (hueso más cercano + reglas de ropa suelta + suavizado sobre la malla). */
function computeWeights(rig, P) {
  const { pos, L, joints, prim } = rig;
  const index = new Map(joints.map((j, i) => [j.getName(), i]));
  const nJ = joints.length;
  const count = pos.length / 3;
  const segs = boneSegments(rig, P);
  const dense = new Float32Array(count * nJ);
  const p = v3();
  for (let v = 0; v < count; v++) {
    p.set(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
    let best = Infinity, bone = 'Hips';
    for (const s of segs) {
      const d = segDist(p, s);
      if (d < best) { best = d; bone = s.bone; }
    }
    // Ropa suelta sobre los muslos (poncho, faldón, bolso): sigue a la cadera, no a la pierna; el borde que cuelga
    // a la altura de la rodilla sigue al muslo (con la espinilla se rasgaba al agacharse)
    if (/UpLeg$/.test(bone) && best > LOOSE_CLOTH_R * L) bone = 'Hips';
    else if (/Leg$/.test(bone) && !/UpLeg$/.test(bone) && best > LOOSE_CLOTH_R * L && p.y > P.get(bone).y - 0.05 * L) bone = bone.replace('Leg', 'UpLeg');
    dense[v * nJ + index.get(bone)] = 1;
  }
  // Suavizado sobre la malla (vértices soldados por posición para cruzar costuras de UV)
  const idx = prim.getIndices().getArray();
  const weld = new Map();
  const welded = new Uint32Array(count);
  for (let v = 0; v < count; v++) {
    const key = `${pos[v * 3].toFixed(4)},${pos[v * 3 + 1].toFixed(4)},${pos[v * 3 + 2].toFixed(4)}`;
    if (!weld.has(key)) weld.set(key, v);
    welded[v] = weld.get(key);
  }
  const nbrs = Array.from({ length: count }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) {
    const a = welded[idx[t]], b = welded[idx[t + 1]], c = welded[idx[t + 2]];
    nbrs[a].add(b).add(c); nbrs[b].add(a).add(c); nbrs[c].add(a).add(b);
  }
  for (let it = 0; it < SMOOTH_ITERS; it++) {
    const next = new Float32Array(dense.length);
    for (let v = 0; v < count; v++) {
      if (welded[v] !== v) continue;
      const list = [...nbrs[v]];
      for (let j = 0; j < nJ; j++) {
        let s = 0;
        for (const n of list) s += dense[n * nJ + j];
        next[v * nJ + j] = 0.5 * dense[v * nJ + j] + 0.5 * (list.length ? s / list.length : dense[v * nJ + j]);
      }
    }
    for (let v = 0; v < count; v++) for (let j = 0; j < nJ; j++) dense[v * nJ + j] = next[welded[v] * nJ + j];
  }
  // 4 mayores, normalizados
  const J = new Uint16Array(count * 4);
  const W = new Float32Array(count * 4);
  for (let v = 0; v < count; v++) {
    const row = [];
    for (let j = 0; j < nJ; j++) if (dense[v * nJ + j] > 1e-3) row.push([dense[v * nJ + j], j]);
    row.sort((a, b) => b[0] - a[0]);
    const top = row.slice(0, 4);
    const sum = top.reduce((s, t) => s + t[0], 0) || 1;
    top.forEach(([w, j], k) => { J[v * 4 + k] = j; W[v * 4 + k] = w / sum; });
  }
  const doc = rig.doc;
  prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(J));
  prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(W));
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * Ajusta el esqueleto del documento a su malla y recalcula los pesos.
 * @param {import('@gltf-transform/core').Document} doc cuerpo con el esqueleto del soldado (pose T)
 * @param {import('@gltf-transform/core').Document} refDoc soldier.glb (referencia anatómica)
 */
export function refitCharacterRig(doc, refDoc) {
  const ref = referenceOffsets(readRig(refDoc));
  const rig = readRig(doc);
  const P = fitJoints(rig, ref);
  const Q = restQuats(rig, P);
  writeSkeleton(rig, P, Q);
  computeWeights(rig, P);
  // Las animaciones propias del archivo (si las hay) eran del esqueleto anterior
  for (const anim of doc.getRoot().listAnimations()) anim.dispose();
  const moved = {};
  for (const [k, p] of P) moved[k] = +(p.distanceTo(rig.P.get(k)) / rig.L).toFixed(3);
  return { L: rig.L, moved };
}
