// client/js/world/fern.js
// Helecho gigante del Cocora: hojas curvas en dos coronas (las de afuera caen, las del centro van más paradas), cada una
// con su tallo y sus hojitas a los lados. Es solo dibujo: no choca ni esconde. Se ve por ambas caras (windMatLeaf).
import * as THREE from 'three';

const DARK = '#164019';
const MID = '#2c7024';
const TIP = '#93c545';
const STEM = '#5b5a26';

/**
 * @param {{ outer?: number, inner?: number, pairs?: number, stemSeg?: number, simple?: boolean }} [o]
 *   simple: versión lejana, las mismas hojas con una de cada tres hojitas, más ancha, y sin tallo: con la mira de lejos se
 *   ve la misma planta
 */
export function createFernGeo({ outer = 8, inner = 5, pairs = 17, stemSeg = 6, simple = false } = {}) {
  const pos = [];
  const nor = [];
  const col = [];
  const uv = [];
  let s = 7919;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const cDark = new THREE.Color(DARK), cMid = new THREE.Color(MID), cTip = new THREE.Color(TIP), cStem = new THREE.Color(STEM);
  const up = new THREE.Vector3(0, 1, 0);
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  const tri = (a, b, c, n, ca, cb, cc) => {
    ab.subVectors(b, a); ac.subVectors(c, a);
    if (ab.cross(ac).dot(n) < 0) { [b, c] = [c, b]; [cb, cc] = [cc, cb]; }
    for (const p of [a, b, c]) { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(p.x, p.z); }
    for (const k of [ca, cb, cc]) col.push(k.r, k.g, k.b);
  };
  const total = outer + inner;
  for (let f = 0; f < total; f++) {
    const isIn = f >= outer;
    const n = isIn ? inner : outer;
    const ang = ((isIn ? f - outer + 0.5 : f) / n) * Math.PI * 2 + (rnd() - 0.5) * 0.42;
    const L = (isIn ? 1.0 : 1.38) * (0.9 + rnd() * 0.22);
    const e0 = isIn ? 1.42 : 1.12 + rnd() * 0.14;
    const e1 = isIn ? 0.25 + rnd() * 0.25 : -0.62 - rnd() * 0.25;
    const bend = (rnd() - 0.5) * 0.5; // la fronda se va un poco de lado
    const wide = (isIn ? 0.22 : 0.3) * (0.92 + rnd() * 0.16);
    const light = (isIn ? 0.22 : 0) + (rnd() - 0.5) * 0.12;
    // Eje de la fronda
    const N = 24, axis = [];
    const p = new THREE.Vector3(Math.sin(ang) * 0.05, 0, Math.cos(ang) * 0.05);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const el = e0 + (e1 - e0) * Math.pow(t, 1.15);
      const az = ang + bend * t * t;
      const T = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      const S = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
      axis.push({ p: p.clone(), T, S, U: new THREE.Vector3().crossVectors(T, S).normalize() });
      p.addScaledVector(T, L / N);
    }
    const at = (t) => {
      const x = Math.min(N - 1e-4, t * N), i = Math.floor(x), k = x - i, a = axis[i], b = axis[i + 1];
      return { p: a.p.clone().lerp(b.p, k), T: a.T.clone().lerp(b.T, k).normalize(), S: a.S.clone().lerp(b.S, k).normalize(), U: a.U.clone().lerp(b.U, k).normalize() };
    };
    const half = (t) => wide * Math.min(1, (t - 0.08) / 0.24) ** 0.7 * Math.pow(Math.max(0, 1 - t), 0.62) * 1.25;
    const shade = (t, edge) => {
      const c = cDark.clone().lerp(cMid, Math.min(1, t * 1.5 + 0.12 + light));
      return c.lerp(cTip, Math.min(0.85, Math.max(0, t - 0.35) * 0.75 + edge * 0.24 + Math.max(0, light)));
    };
    const soft = (v) => v.clone().lerp(up, 0.35).normalize();

    // Tallo: cinta angosta que se afina
    for (let i = 0; i < (simple ? 0 : stemSeg); i++) {
      const t0 = i / stemSeg, t1 = (i + 1) / stemSeg, A = at(t0), B = at(t1);
      const w0 = 0.014 * (1 - t0 * 0.8), w1 = 0.014 * (1 - t1 * 0.8);
      const c0 = cStem.clone().lerp(shade(t0, 0), t0), c1 = cStem.clone().lerp(shade(t1, 0), t1), n2 = soft(A.U);
      const a0 = A.p.clone().addScaledVector(A.S, -w0), a1 = A.p.clone().addScaledVector(A.S, w0);
      const b0 = B.p.clone().addScaledVector(B.S, -w1), b1 = B.p.clone().addScaledVector(B.S, w1);
      tri(a0, a1, b0, n2, c0, c0, c1); tri(a1, b1, b0, n2, c0, c1, c1);
    }
    // Hojitas: rombos alargados, dos triángulos doblados por el nervio
    const count = isIn ? pairs - 3 : pairs;
    const step = (0.985 - 0.13) / count;
    for (let i = 0; i < count; i++) {
      for (const side of [-1, 1]) {
        const t = 0.13 + step * (i + (side > 0 ? 0.35 : 0));
        const A = at(t);
        const len = half(t) * (0.92 + rnd() * 0.16);
        if (len < 0.012) continue;
        const lean = 0.32 + t * 0.55; // más inclinadas hacia la punta
        const dir = A.S.clone().multiplyScalar(side * Math.cos(lean)).addScaledVector(A.T, Math.sin(lean)).addScaledVector(A.U, -0.2 - rnd() * 0.22).normalize();
        const across = new THREE.Vector3().crossVectors(A.U, dir).normalize();
        const w = simple ? Math.min(step * L * 1.15, len * 0.42) : Math.min(step * L * 0.41, len * 0.3);
        const tip = A.p.clone().addScaledVector(dir, len).addScaledVector(A.U, -len * 0.12);
        const mid = A.p.clone().addScaledVector(dir, len * 0.36);
        const l = mid.clone().addScaledVector(across, w).addScaledVector(A.U, -w * 0.3);
        const r = mid.clone().addScaledVector(across, -w).addScaledVector(A.U, -w * 0.3);
        const j = (rnd() - 0.5) * 0.12;
        if (simple && i % 3 !== 1) continue; // después de los sorteos: las dos versiones salen iguales
        const c0 = shade(t, 0).multiplyScalar(0.8 + j), cm = shade(t, 0.45).multiplyScalar(1 + j), ct = shade(t, 1).multiplyScalar(1.05 + j);
        tri(A.p, l, tip, soft(A.U.clone().addScaledVector(across, 0.35)), c0, cm, ct);
        tri(A.p, r, tip, soft(A.U.clone().addScaledVector(across, -0.35)), c0, cm, ct);
      }
    }
  }
  // Más oscuro abajo y hacia el centro
  for (let i = 0; i < pos.length; i += 3) {
    const k = 0.62 + 0.38 * Math.min(1, pos[i + 1] / 0.5 + Math.hypot(pos[i], pos[i + 2]) * 0.55);
    for (let c = 0; c < 3; c++) col[i + c] = Math.min(1, col[i + c] * k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Tonos por planta: multiplican el verde de la hoja. */
const TINTS = ['#ffffff', '#e4f2d2', '#fff6c8', '#cfe6cf', '#f1ffd9'];

/** Copia de la lista de helechos con un tono por planta, siempre el mismo en el mismo sitio. */
export function tintFerns(list) {
  return (list || []).map((f) => ({ ...f, colorHex: TINTS[Math.abs(Math.floor(f.x * 7.3 + f.z * 13.7)) % TINTS.length] }));
}
