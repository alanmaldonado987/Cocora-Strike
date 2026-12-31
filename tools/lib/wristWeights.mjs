// tools/lib/wristWeights.mjs
// Pesos de la piel en la muñeca de los cuerpos (GLB de gltf-transform). Lo que se busca es lo del pintado de pesos de
// Blender: el peso de la mano empieza en la muñeca, en una franja corta. Si sube por el antebrazo, al doblar la mano se
// dobla con ella medio antebrazo, como de goma (le pasaba al brazo izquierdo del guerrillero, el del reloj, y a la
// ejecutiva por dentro de la manga). Ojo: fix_skin_weights.mjs difunde los pesos para que la piel no se estire en
// láminas; una franja más corta que la de fixWrist vuelve a estirarla al doblar mucho la mano (cuerpo a tierra, curarse).
//
// Marco de cada brazo: t = avance del codo (0) a la muñeca (1) por el eje del antebrazo, en la pose de enlace (la de las
// matrices inversas de la piel); r = distancia a ese eje. Medidas en cm, con el cuerpo a 1,744 m hasta head_end.
// Lo usan tools/medir_munecas.mjs, tools/fix_munecas.mjs y test/munecas.test.js.
import * as THREE from 'three';

export const SIDES = Object.freeze(['Left', 'Right']);

/** Límites (cm antes de la muñeca): el peso de la mano no pasa del 10 % a más de handUp10 ni del 50 % a más de handUp50. */
export const WRIST_LIMITS = Object.freeze({ handUp10: 5, handUp50: 1.5 });

/**
 * Cuerpos que no se corrigen, con la razón. La novia: el antebrazo va dentro de la manga acampanada, que está unida a la
 * mano; quitarle a la manga el peso de la mano la estiraba en láminas al curarse y al correr (de 123 a más de 240 en
 * test/skinStretch.test.js), y el antebrazo de goma no se ve.
 */
export const WRIST_EXCEPTIONS = Object.freeze({
  novia: 'manga acampanada unida a la mano: el antebrazo no se ve y cortar el peso estira la manga',
  // Pendientes: entraron sin medir y se pasan por poco. Se corrigen con node tools/fix_munecas.mjs juan andres
  juan: 'pendiente: la mano izquierda llega a 5,9 cm antes de la muñeca',
  andres: 'pendiente: la mano derecha llega a 5,1 cm antes de la muñeca'
});

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Nodo con piel del documento (los cuerpos tienen uno). */
export function skinnedNode(doc) {
  const node = doc.getRoot().listNodes().find((n) => n.getSkin() && n.getMesh());
  if (!node) throw new Error('el GLB no tiene malla con piel');
  return node;
}

/** Huesos, posición de cada uno en la pose de enlace y cm por unidad de la malla. */
export function bodyFrame(doc) {
  const node = skinnedNode(doc);
  const skin = node.getSkin();
  const names = skin.listJoints().map((j) => j.getName());
  const ibm = skin.getInverseBindMatrices().getArray();
  const at = (n) => {
    const i = names.indexOf(n);
    return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(ibm, i * 16).invert());
  };
  const prims = node.getMesh().listPrimitives().filter((p) => p.getAttribute('JOINTS_0') && p.getAttribute('WEIGHTS_0'));
  let ymin = Infinity, ymax = -Infinity;
  const e = [];
  for (const p of prims) {
    const pos = p.getAttribute('POSITION');
    for (let v = 0; v < pos.getCount(); v++) {
      const y = pos.getElement(v, e)[1];
      ymin = Math.min(ymin, y);
      ymax = Math.max(ymax, y);
    }
  }
  // Hasta head_end mide 1,744 m; sin ese hueso, la malla entera 1,78 m (como fix_skin_weights.mjs)
  const head = at('head_end');
  return { node, names, at, prims, cm: head ? 174.4 / (head.y - ymin) : 178 / (ymax - ymin) };
}

/**
 * Eje del antebrazo de un lado y los huesos de la mano (dedos incluidos). `fore`: los huesos del antebrazo; `foreTo`: el
 * que recibe lo que se le quita a la mano (el de giro, `ForeArmTwist`, si el cuerpo lo tiene: es el que mueve la piel junto
 * a la muñeca; ver docs/PLANTILLA_PERSONAJE_BASE.md).
 */
export function armFrame(frame, side) {
  const { names, at } = frame;
  const elbow = at(`${side}ForeArm`), wrist = at(`${side}Hand`);
  if (!elbow || !wrist) return null;
  const axis = wrist.clone().sub(elbow);
  const L = axis.length();
  axis.normalize();
  const hand = names.map((n, i) => (n.startsWith(`${side}Hand`) ? i : -1)).filter((i) => i >= 0);
  const chain = names.map((n, i) => (new RegExp(`^${side}(Arm|ForeArm|Hand)`).test(n) ? i : -1)).filter((i) => i >= 0);
  const fore = [`${side}ForeArm`, `${side}ForeArmTwist`].map((n) => names.indexOf(n)).filter((i) => i >= 0);
  return { elbow, wrist, axis, L, hand, chain, fore, foreTo: fore[fore.length - 1], palm: names.indexOf(`${side}Hand`) };
}

/** Recorre los vértices de un brazo: fn(prim, v, { t, r, hand, chain, fore, total }, j, w). r en cm. */
function eachArmVertex(frame, arm, fn) {
  const p = [], j = [], w = [];
  const d = new THREE.Vector3();
  for (const prim of frame.prims) {
    const pos = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
    for (let v = 0; v < pos.getCount(); v++) {
      J.getElement(v, j);
      W.getElement(v, w);
      let hand = 0, chain = 0, fore = 0, total = 0;
      for (let k = 0; k < 4; k++) {
        total += w[k];
        if (arm.hand.includes(j[k])) hand += w[k];
        if (arm.chain.includes(j[k])) chain += w[k];
        if (arm.fore.includes(j[k])) fore += w[k];
      }
      if (total <= 0) continue;
      d.fromArray(pos.getElement(v, p)).sub(arm.elbow);
      const t = d.dot(arm.axis) / arm.L;
      const r = d.addScaledVector(arm.axis, -t * arm.L).length() * frame.cm;
      fn(prim, v, { t, r, hand: hand / total, chain: chain / total, fore: fore / total, total }, j, w);
    }
  }
}

/**
 * Medidas de la muñeca de un lado (cm): handUp10 / handUp50 = cuánto antes de la muñeca hay vértices con el 10 % / 50 %
 * de peso de la mano; foreIn10 = cuánto pasada la muñeca el antebrazo aún mueve el 10 %; forearm = largo del antebrazo.
 * Cuenta la piel y la ropa del brazo: vértices a menos de 0,45 antebrazos del eje y con el 90 % de su peso en el brazo.
 */
export function measureWrist(frame, side) {
  const arm = armFrame(frame, side);
  if (!arm) return null;
  let up10 = 0, up50 = 0, in10 = 0;
  const Lcm = arm.L * frame.cm;
  eachArmVertex(frame, arm, (prim, v, a) => {
    if (a.chain < 0.9 || a.t < 0.05 || a.t > 1.6 || a.r > Lcm * 0.45) return;
    if (a.t < 1) {
      if (a.hand >= 0.1) up10 = Math.max(up10, (1 - a.t) * Lcm);
      if (a.hand >= 0.5) up50 = Math.max(up50, (1 - a.t) * Lcm);
    } else if (a.fore >= 0.1) in10 = Math.max(in10, (a.t - 1) * Lcm);
  });
  const r1 = (x) => Math.round(x * 10) / 10;
  return { handUp10: r1(up10), handUp50: r1(up50), foreIn10: r1(in10), forearm: r1(Lcm) };
}

/** Medidas de los dos lados y si pasan los límites. */
export function measureWrists(doc) {
  const frame = bodyFrame(doc);
  const out = {};
  for (const side of SIDES) {
    const m = measureWrist(frame, side);
    if (m) out[side] = { ...m, ok: m.handUp10 <= WRIST_LIMITS.handUp10 && m.handUp50 <= WRIST_LIMITS.handUp50 };
  }
  return out;
}

/**
 * Corrige un lado: el peso de la mano no pasa de una rampa suave que va de 0, `before` cm antes de la muñeca, a 1, `after`
 * cm después; lo que sobra va al antebrazo, primero del hueso de la mano y luego de los dedos sin bajarlos de
 * `fingerFloor` (la base del pulgar está junto a la muñeca: debajo de la mitad deja de ser del pulgar, test/handRig).
 * Solo toca vértices que ya pesaban a la mano. La rampa por defecto deja el 10 % a unos 4 cm y el 50 % en la muñeca: con
 * 3 y 1 cm la ejecutiva pasaba de 29 a 48 láminas en skinStretch, y con 6,5 y 6 queda en 32.
 * Dos vértices iguales (costuras de la UV) dan lo mismo: depende solo de la posición y los pesos.
 * @returns {number} vértices cambiados
 */
export function fixWrist(frame, side, { before = 6.5, after = 6, fingerFloor = 0.53 } = {}) {
  const arm = armFrame(frame, side);
  if (!arm) return 0;
  const Lcm = arm.L * frame.cm;
  const t0 = 1 - before / Lcm, t1 = 1 + after / Lcm;
  const edits = new Map();
  eachArmVertex(frame, arm, (prim, v, a, j, w) => {
    if (a.hand < 1e-3 || a.t < -0.1 || a.r > Lcm * 0.8) return;
    const cap = smooth(t0, t1, a.t);
    // (con margen: al comprimir, los pesos se redondean y un vértice ya corregido quedaría un pelo por encima)
    if (a.hand <= cap + 0.02) return;
    // Pesos densos del vértice; lo que sobra de la mano va al antebrazo y luego se quedan los 4 mayores
    const dense = new Map();
    for (let k = 0; k < 4; k++) if (w[k] > 0) dense.set(j[k], (dense.get(j[k]) ?? 0) + w[k] / a.total);
    let excess = Math.min(a.hand - cap, dense.get(arm.palm) ?? 0);
    dense.set(arm.palm, (dense.get(arm.palm) ?? 0) - excess);
    // Si con la palma no basta, también los dedos, sin bajar de fingerFloor
    for (const b of arm.hand) {
      if (b === arm.palm || !dense.has(b) || a.hand - excess <= cap) continue;
      const take = Math.max(0, Math.min(a.hand - excess - cap, dense.get(b) - fingerFloor));
      dense.set(b, dense.get(b) - take);
      excess += take;
    }
    if (excess <= 0.02) return;
    dense.set(arm.foreTo, (dense.get(arm.foreTo) ?? 0) + excess);
    const top = [...dense.entries()].filter(([, x]) => x > 1e-4).sort((x, y) => y[1] - x[1]).slice(0, 4);
    const sum = top.reduce((s, [, x]) => s + x, 0);
    const J = [0, 0, 0, 0], W = [0, 0, 0, 0];
    top.forEach(([b, x], k) => { J[k] = b; W[k] = x / sum; });
    let list = edits.get(prim);
    if (!list) edits.set(prim, (list = []));
    list.push([v, J, W]);
  });
  let changed = 0;
  for (const [prim, list] of edits) {
    const Ja = prim.getAttribute('JOINTS_0'), Wa = prim.getAttribute('WEIGHTS_0');
    const n = Ja.getCount();
    // A enteros de 16 bits y flotantes de 32 (meshopt los vuelve a comprimir al escribir)
    const J2 = new Uint16Array(n * 4), W2 = new Float32Array(n * 4);
    const e = [];
    for (let v = 0; v < n; v++) {
      J2.set(Ja.getElement(v, e), v * 4);
      W2.set(Wa.getElement(v, e), v * 4);
    }
    for (const [v, J, W] of list) {
      J2.set(J, v * 4);
      W2.set(W, v * 4);
    }
    Ja.setArray(J2).setNormalized(false);
    Wa.setArray(W2).setNormalized(false);
    changed += list.length;
  }
  return changed;
}
