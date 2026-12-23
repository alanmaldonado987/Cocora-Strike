// tools/lib/skinSeams.mjs
// Costuras de la piel que se abren al animar (tools/close_skin_seams.mjs): vértices repetidos en el mismo punto cuyos
// pesos llevan a partes distintas del cuerpo (brazo y tronco, un muslo y el otro). Pura: recibe arrays planos.

/** La malla con piel de un documento de gltf-transform como arrays planos (pos en unidades de la malla). */
export function readSkinned(doc) {
  const node = doc.getRoot().listNodes().find((n) => n.getSkin() && n.getMesh());
  const names = node.getSkin().listJoints().map((j) => j.getName());
  const prim = node.getMesh().listPrimitives().find((p) => p.getAttribute('JOINTS_0'));
  const flat = (sem, k) => {
    const acc = prim.getAttribute(sem), n = acc.getCount(), out = new Float32Array(n * k), e = [];
    for (let i = 0; i < n; i++) {
      acc.getElement(i, e);
      for (let c = 0; c < k; c++) out[i * k + c] = e[c];
    }
    return out;
  };
  return { prim, names, pos: flat('POSITION', 3), J: flat('JOINTS_0', 4), W: flat('WEIGHTS_0', 4) };
}

/** Parte del cuerpo de un hueso: 1 brazo izq., 2 brazo der., 3 pierna izq., 4 pierna der., 5 tronco y cabeza. */
export function partOfBone(name) {
  if (/^Left(Arm|ForeArm|Hand)/.test(name)) return 1;
  if (/^Right(Arm|ForeArm|Hand)/.test(name)) return 2;
  if (/^Left(UpLeg|Leg|Foot|ToeBase)/.test(name)) return 3;
  if (/^Right(UpLeg|Leg|Foot|ToeBase)/.test(name)) return 4;
  return 5;
}

/** Diferencia de pesos que cuenta como costura abierta (suma de |a - b| por hueso: 0 iguales, 2 sin nada en común). */
export const SEAM_MIN_DIFF = 0.5;

/** Pesos de un vértice como mapa hueso -> peso (normalizado). */
function weightsOf(J, W, v) {
  const m = new Map();
  let sum = 0;
  for (let k = 0; k < 4; k++) sum += W[v * 4 + k];
  if (!(sum > 0)) return m;
  for (let k = 0; k < 4; k++) {
    const w = W[v * 4 + k] / sum;
    if (w > 0) m.set(J[v * 4 + k], (m.get(J[v * 4 + k]) || 0) + w);
  }
  return m;
}

function diff(a, b) {
  let d = 0;
  for (const k of new Set([...a.keys(), ...b.keys()])) d += Math.abs((a.get(k) || 0) - (b.get(k) || 0));
  return d;
}

/** Parte dominante de unos pesos. */
function mainPart(m, parts) {
  const sum = [0, 0, 0, 0, 0, 0];
  for (const [j, w] of m) sum[parts[j]] += w;
  let best = 1;
  for (let p = 2; p <= 5; p++) if (sum[p] > sum[best]) best = p;
  return best;
}

/**
 * Grupos de vértices repetidos con pesos muy distintos.
 * @param {{ pos: ArrayLike<number>, J: ArrayLike<number>, W: ArrayLike<number>, names: string[] }} body
 * @param {{ zones?: string[], minDiff?: number }} [o] zones: 'axilas' (brazo con tronco), 'entrepierna' (muslo con muslo)
 * @returns {Array<{ ids: number[], zone: string, diff: number }>}
 */
export function findTornSeams({ pos, J, W, names }, { zones = ['axilas', 'entrepierna'], minDiff = SEAM_MIN_DIFF } = {}) {
  const n = pos.length / 3;
  let lo = Infinity, hi = -Infinity;
  for (let i = 1; i < pos.length; i += 3) {
    lo = Math.min(lo, pos[i]);
    hi = Math.max(hi, pos[i]);
  }
  // Mismo punto: a menos de 1/5000 del alto del cuerpo (el ruido de la cuantización queda muy por debajo)
  const q = (hi - lo) * 2e-4;
  const groups = new Map();
  for (let v = 0; v < n; v++) {
    const key = `${Math.round(pos[v * 3] / q)},${Math.round(pos[v * 3 + 1] / q)},${Math.round(pos[v * 3 + 2] / q)}`;
    const g = groups.get(key);
    if (g) g.push(v);
    else groups.set(key, [v]);
  }
  const parts = names.map(partOfBone);
  const out = [];
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    const ms = ids.map((v) => weightsOf(J, W, v));
    let d = 0;
    for (let a = 0; a < ms.length; a++) for (let b = a + 1; b < ms.length; b++) d = Math.max(d, diff(ms[a], ms[b]));
    if (d <= minDiff) continue;
    const ps = new Set(ms.map((m) => mainPart(m, parts)));
    const zone = (ps.has(1) || ps.has(2)) && ps.has(5) ? 'axilas' : ps.has(3) && ps.has(4) ? 'entrepierna' : 'otras';
    if (zones.includes(zone)) out.push({ ids, zone, diff: d });
  }
  return out;
}

/**
 * Pesos con las costuras cerradas: cada grupo toma la media de sus copias (los 4 huesos que más pesan, normalizados).
 * No modifica los de entrada.
 * @returns {{ J: Float32Array, W: Float32Array }}
 */
export function blendSeams({ J, W }, seams) {
  const J2 = Float32Array.from(J);
  const W2 = Float32Array.from(W);
  for (const { ids } of seams) {
    const avg = new Map();
    for (const v of ids) for (const [j, w] of weightsOf(J, W, v)) avg.set(j, (avg.get(j) || 0) + w / ids.length);
    const top = [...avg].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, [, w]) => s + w, 0);
    for (const v of ids) {
      for (let k = 0; k < 4; k++) {
        J2[v * 4 + k] = top[k]?.[0] ?? 0;
        W2[v * 4 + k] = top[k] ? top[k][1] / sum : 0;
      }
    }
  }
  return { J: J2, W: W2 };
}

