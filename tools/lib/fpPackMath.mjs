// tools/lib/fpPackMath.mjs
// Matemática de tools/import_fp_pack.mjs (sin dependencias): pistas de animación (muestrear, recortar, tramo activo),
// matrices 4x4 en columnas (como glTF-Transform), cuaterniones y ejes principales de una nube de puntos.

/** Interpolación esférica de dos cuaterniones [x, y, z, w] (camino corto). */
export function slerp(a, b, t) {
  let [bx, by, bz, bw] = b;
  let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let k0 = 1 - t, k1 = t;
  if (cos < 0.9995) {
    const ang = Math.acos(cos), sin = Math.sin(ang);
    k0 = Math.sin((1 - t) * ang) / sin;
    k1 = Math.sin(t * ang) / sin;
  }
  const q = [a[0] * k0 + bx * k1, a[1] * k0 + by * k1, a[2] * k0 + bz * k1, a[3] * k0 + bw * k1];
  const n = Math.hypot(...q) || 1;
  return q.map((x) => x / n);
}

/**
 * Valor de una pista LINEAR (tiempos, valores planos de `size` componentes) en el instante `t`; fuera del rango se
 * queda en el primer o el último fotograma. `quat`: interpolación esférica (rotaciones).
 */
export function sampleTrack(times, values, size, t, quat = false) {
  const n = times.length;
  const at = (i) => Array.from(values.slice(i * size, i * size + size));
  if (t <= times[0]) return at(0);
  if (t >= times[n - 1]) return at(n - 1);
  let i = 1;
  while (times[i] < t) i++;
  const u = (t - times[i - 1]) / (times[i] - times[i - 1] || 1);
  const a = at(i - 1), b = at(i);
  return quat ? slerp(a, b, u) : a.map((x, k) => x + (b[k] - x) * u);
}

/**
 * Tramo [start, end] de una pista, con el tiempo desplazado para que empiece en 0: los fotogramas de dentro más el
 * valor interpolado en cada borde (así el recorte no salta aunque no caiga en un fotograma).
 */
export function sliceTrack(times, values, size, start, end, quat = false) {
  const outT = [0];
  const outV = [...sampleTrack(times, values, size, start, quat)];
  for (let i = 0; i < times.length; i++) {
    if (times[i] > start + 1e-6 && times[i] < end - 1e-6) {
      outT.push(times[i] - start);
      outV.push(...values.slice(i * size, i * size + size));
    }
  }
  outT.push(end - start);
  outV.push(...sampleTrack(times, values, size, end, quat));
  return { times: Float32Array.from(outT), values: Float32Array.from(outV) };
}

/**
 * Tramo en que la pista se mueve: [tiempo del último fotograma quieto antes del primer cambio, tiempo del último
 * cambio], o null si es constante. `eps`: cambio mínimo por componente entre fotogramas seguidos.
 */
export function activeSpan(times, values, size, eps = 1e-5) {
  let lo = -1, hi = -1;
  for (let i = 1; i < times.length; i++) {
    let d = 0;
    for (let k = 0; k < size; k++) d = Math.max(d, Math.abs(values[i * size + k] - values[(i - 1) * size + k]));
    if (d > eps) {
      if (lo < 0) lo = i - 1;
      hi = i;
    }
  }
  return lo < 0 ? null : [times[lo], times[hi]];
}

// --- Matrices 4x4 en columnas (m[12..14] = traslación) ---

export function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

export function invert(m) {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) throw new Error('matriz no invertible');
  const d = 1 / det;
  return [
    (a11 * b11 - a12 * b10 + a13 * b09) * d, (a02 * b10 - a01 * b11 - a03 * b09) * d,
    (a31 * b05 - a32 * b04 + a33 * b03) * d, (a22 * b04 - a21 * b05 - a23 * b03) * d,
    (a12 * b08 - a10 * b11 - a13 * b07) * d, (a00 * b11 - a02 * b08 + a03 * b07) * d,
    (a32 * b02 - a30 * b05 - a33 * b01) * d, (a20 * b05 - a22 * b02 + a23 * b01) * d,
    (a10 * b10 - a11 * b08 + a13 * b06) * d, (a01 * b08 - a00 * b10 - a03 * b06) * d,
    (a30 * b04 - a31 * b02 + a33 * b00) * d, (a21 * b02 - a20 * b04 - a23 * b00) * d,
    (a11 * b07 - a10 * b09 - a12 * b06) * d, (a00 * b09 - a01 * b07 + a02 * b06) * d,
    (a31 * b01 - a30 * b03 - a32 * b00) * d, (a20 * b03 - a21 * b01 + a22 * b00) * d,
  ];
}

/** Punto por matriz. */
export function apply(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

/** Matriz de giro (3x3 dentro de una 4x4) de un cuaternión [x, y, z, w]. */
export function quatToMat(q) {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
    0, 0, 0, 1,
  ];
}

/** Cuaternión de una matriz de giro pura (columnas ortonormales). */
export function matToQuat(m) {
  const [m00, m10, m20, , m01, m11, m21, , m02, m12, m22] = m;
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  const n = Math.hypot(...q);
  return q.map((x) => x / n);
}

/** Producto de cuaterniones a·b. */
export function quatMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

/**
 * Traslación, giro y escala UNIFORME de una matriz afín (la del rig: giros y escalas uniformes encadenados).
 * Falla si la escala no es uniforme o hay reflexión: el nodo raíz del rig no podría representarla.
 */
export function decomposeUniform(m) {
  const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
  if (Math.abs(sx - sy) > 1e-4 * sx || Math.abs(sx - sz) > 1e-4 * sx) throw new Error(`escala no uniforme ${sx} ${sy} ${sz}`);
  const r = [m[0] / sx, m[1] / sx, m[2] / sx, 0, m[4] / sy, m[5] / sy, m[6] / sy, 0, m[8] / sz, m[9] / sz, m[10] / sz, 0, 0, 0, 0, 1];
  const det = r[0] * (r[5] * r[10] - r[6] * r[9]) - r[4] * (r[1] * r[10] - r[2] * r[9]) + r[8] * (r[1] * r[6] - r[2] * r[5]);
  if (det < 0) throw new Error('la matriz raíz tiene reflexión');
  return { t: [m[12], m[13], m[14]], q: matToQuat(r), s: sx };
}

/** Matriz de traslación t, giro q y escala uniforme s. */
export function compose(t, q, s) {
  const m = quatToMat(q);
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) m[i * 4 + k] *= s;
  m[12] = t[0]; m[13] = t[1]; m[14] = t[2];
  return m;
}

/** Ejes principales (de mayor a menor varianza) de una nube de puntos [[x,y,z]...], por Jacobi. */
export function principalAxes(points) {
  const c = [0, 0, 0];
  for (const p of points) for (let k = 0; k < 3; k++) c[k] += p[k] / points.length;
  const a = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of points) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) a[i][j] += (p[i] - c[i]) * (p[j] - c[j]);
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let p = 0; p < 2; p++) for (let q = p + 1; q < 3; q++) off += a[p][q] ** 2;
    if (off < 1e-20) break;
    for (let p = 0; p < 2; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(a[p][q]) < 1e-30) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
      for (let k = 0; k < 3; k++) { // A = Jᵀ A J
        const akp = a[k][p], akq = a[k][q];
        a[k][p] = cs * akp - sn * akq; a[k][q] = sn * akp + cs * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k], aqk = a[q][k];
        a[p][k] = cs * apk - sn * aqk; a[q][k] = sn * apk + cs * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p], vkq = v[k][q];
        v[k][p] = cs * vkp - sn * vkq; v[k][q] = sn * vkp + cs * vkq;
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[j][j] - a[i][i]);
  return { center: c, axes: order.map((i) => [v[0][i], v[1][i], v[2][i]]), variances: order.map((i) => a[i][i]) };
}

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const n = Math.hypot(...a) || 1; return a.map((x) => x / n); };
