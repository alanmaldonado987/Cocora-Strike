// client/js/player/healProps.js
// Objetos de curarse (tarea 20), procedurales (sin modelos de terceros) y a tamaño real en metros:
//  - La venda que se enrolla: una tira en espiral alrededor del antebrazo que sigue su superficie de verdad. El perfil
//    del antebrazo (radio a lo largo del hueso y alrededor de él) se mide una vez de los vértices de la malla con piel
//    que mueve ese hueso (limbPointsFromSkin + measureLimbProfile), así la tira va pegada a la manga de cada personaje
//    (la ropa de la tarea 15 solo cambia el color: la malla es la misma). Cada vuelta queda algo por encima de la
//    anterior (se ve el grosor que gana). La geometría se hace una vez (por brazo) y lo enrollado se muestra con el rango
//    de dibujo (setWrapAmount: sin tocar vértices por fotograma, compartible entre avatares).
//  - El rollo (se adelgaza al desenrollarse), el trozo suelto de venda entre el antebrazo y el rollo y el esparadrapo
//    del extremo.
//  - El botiquín: estuche rojo de tela con tapa en bisagra, cruz blanca, cremallera y su interior; y el autoinyector
//    (cuerpo, franja, punta, capuchón y aguja que sale al apretar).
// Materiales y geometrías se crean una vez y se comparten (healMaterials por tipo: 'fp' estándar, 'tp' el del mundo).

import * as THREE from 'three';

/** Venda (m): ancho de la tira, grosor de cada capa, holgura sobre la manga; rollo: radio lleno, vacío y largo. */
export const BANDAGE_DIMS = Object.freeze({ width: 0.064, thick: 0.0016, gap: 0.0014, rollR: 0.024, rollCore: 0.01, rollLen: 0.064 });
/** Estuche del botiquín (m): ancho, alto del cuerpo, fondo y alto de la tapa. */
export const KIT_DIMS = Object.freeze({ w: 0.135, h: 0.048, d: 0.092, lid: 0.016 });
/** Autoinyector (m): largo del cuerpo y radio. */
export const INJECTOR_DIMS = Object.freeze({ len: 0.118, r: 0.0092 });
/** Lo que se abre la tapa (rad) con lid = 1. */
const LID_OPEN_RAD = 1.95;
/** Lo que sale la aguja (m) con el émbolo apretado. */
const NEEDLE_OUT = 0.014;

// ---------------------------------------------------------------------------------------------------------------
// Perfil del antebrazo
// ---------------------------------------------------------------------------------------------------------------

/**
 * @typedef {{ axis: number[], u: number[], v: number[], t0: number, t1: number, nT: number, nA: number,
 *   radii: Float32Array }} LimbProfile
 * Ejes en el espacio del hueso (axis a lo largo, u y v perpendiculares); radii[i * nA + j] = radio exterior en la
 * franja i (de t0 a t1 a lo largo del eje) y el ángulo j (atan2(p·v, p·u), de −π a π).
 */

/**
 * Perfil exterior de un miembro a partir de sus puntos (espacio del hueso): radio máximo por franja y ángulo, con los
 * huecos rellenados y un suavizado leve. Una vez por malla.
 * @param {ArrayLike<number>} points x, y, z seguidos
 * @param {number[]} axis unitario, a lo largo del hueso
 * @param {number} t0 inicio de lo medido a lo largo del eje
 * @param {number} t1 final
 * @param {{ nT?: number, nA?: number, q?: number }} [opts] q: percentil del radio en cada celda (1 = el máximo)
 * @returns {LimbProfile}
 */
export function measureLimbProfile(points, axis, t0, t1, opts = {}) {
  const nT = opts.nT ?? 12;
  const nA = opts.nA ?? 16;
  const ax = new THREE.Vector3().fromArray(axis).normalize();
  const u = new THREE.Vector3(1, 0, 0);
  if (Math.abs(u.dot(ax)) > 0.8) u.set(0, 0, 1);
  u.addScaledVector(ax, -u.dot(ax)).normalize();
  const v = new THREE.Vector3().crossVectors(ax, u);
  const radii = new Float32Array(nT * nA);
  const p = new THREE.Vector3();
  /** Radios de cada celda: se queda el percentil q (los pliegues sueltos de la manga no hinchan la venda). */
  const cells = Array.from({ length: nT * nA }, () => []);
  for (let k = 0; k + 2 < points.length; k += 3) {
    p.set(points[k], points[k + 1], points[k + 2]);
    const t = p.dot(ax);
    const fi = ((t - t0) / (t1 - t0)) * nT;
    if (!(fi >= -0.5 && fi <= nT - 0.5)) continue; // (también los puntos no válidos)
    const i = Math.min(nT - 1, Math.max(0, Math.round(fi - 0.5 + 1e-9)));
    const x = p.dot(u);
    const y = p.dot(v);
    const j = ((Math.round(((Math.atan2(y, x) + Math.PI) / (Math.PI * 2)) * nA) % nA) + nA) % nA;
    if (!(j >= 0 && j < nA)) continue;
    cells[i * nA + j].push(Math.hypot(x, y));
  }
  const q = opts.q ?? 0.85;
  for (let c = 0; c < cells.length; c++) {
    const list = cells[c];
    if (!list.length) continue;
    list.sort((a, b) => a - b);
    radii[c] = list[Math.min(list.length - 1, Math.floor(q * list.length))];
  }
  // Huecos (sin puntos): el radio de los vecinos con datos (primero alrededor, luego a lo largo)
  for (let pass = 0; pass < nA + nT; pass++) {
    let empty = 0;
    for (let i = 0; i < nT; i++) {
      for (let j = 0; j < nA; j++) {
        if (radii[i * nA + j] > 0) continue;
        let sum = 0;
        let n = 0;
        for (const [di, dj] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
          const ii = i + di;
          if (ii < 0 || ii >= nT) continue;
          const r = radii[ii * nA + ((j + dj + nA) % nA)];
          if (r > 0) {
            sum += r;
            n++;
          }
        }
        if (n) radii[i * nA + j] = -sum / n; // se marca (negativo) para no usarlo en esta pasada
        else empty++;
      }
    }
    for (let k = 0; k < radii.length; k++) if (radii[k] < 0) radii[k] = -radii[k];
    if (!empty) break;
  }
  // Suavizado: el máximo entre el valor y la media de sus vecinos (nunca menos que lo medido: sin atravesar la manga)
  const src = radii.slice();
  for (let i = 0; i < nT; i++) {
    for (let j = 0; j < nA; j++) {
      let sum = 0;
      let n = 0;
      for (let di = -1; di <= 1; di++) {
        const ii = i + di;
        if (ii < 0 || ii >= nT) continue;
        for (let dj = -1; dj <= 1; dj++) {
          sum += src[ii * nA + ((j + dj + nA) % nA)];
          n++;
        }
      }
      radii[i * nA + j] = Math.max(src[i * nA + j], sum / n);
    }
  }
  return { axis: ax.toArray(), u: u.toArray(), v: v.toArray(), t0, t1, nT, nA, radii };
}

/**
 * Radio exterior del perfil en t (a lo largo del eje) y el ángulo a (rad), interpolado.
 * @param {LimbProfile} pr
 * @param {number} t
 * @param {number} a
 */
export function profileRadius(pr, t, a) {
  const fi = Math.min(pr.nT - 1, Math.max(0, ((t - pr.t0) / (pr.t1 - pr.t0)) * pr.nT - 0.5));
  const i0 = Math.floor(fi);
  const i1 = Math.min(pr.nT - 1, i0 + 1);
  const ti = fi - i0;
  let fj = ((a + Math.PI) / (Math.PI * 2)) * pr.nA;
  fj = ((fj % pr.nA) + pr.nA) % pr.nA;
  const j0 = Math.floor(fj) % pr.nA;
  const j1 = (j0 + 1) % pr.nA;
  const tj = fj - Math.floor(fj);
  const r = pr.radii;
  const a0 = r[i0 * pr.nA + j0] * (1 - tj) + r[i0 * pr.nA + j1] * tj;
  const a1 = r[i1 * pr.nA + j0] * (1 - tj) + r[i1 * pr.nA + j1] * tj;
  return a0 * (1 - ti) + a1 * ti;
}

/**
 * Puntos (espacio del hueso) de los vértices de una malla con piel que mueve sobre todo ese hueso (peso >= minWeight),
 * en la pose de unión. Una vez por malla.
 * @param {THREE.SkinnedMesh} mesh
 * @param {THREE.Bone} bone
 * @param {number} [minWeight]
 * @returns {Float32Array}
 */
export function limbPointsFromSkin(mesh, bone, minWeight = 0.5) {
  const bi = mesh.skeleton.bones.indexOf(bone);
  const g = mesh.geometry;
  const pos = g.attributes.position;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  if (bi < 0 || !pos || !si || !sw) return new Float32Array(0);
  const toBone = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[bi], mesh.bindMatrix);
  const out = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
    if (w < minWeight) continue;
    v.fromBufferAttribute(pos, i).applyMatrix4(toBone);
    out.push(v.x, v.y, v.z);
  }
  return new Float32Array(out);
}

// ---------------------------------------------------------------------------------------------------------------
// La venda enrollada
// ---------------------------------------------------------------------------------------------------------------

const _wa = new THREE.Vector3();
const _wb = new THREE.Vector3();
const _wc = new THREE.Vector3();
const _m4 = new THREE.Matrix4();

/**
 * Tira de venda en espiral sobre el perfil (espacio del hueso; medidas en unidades del hueso: `scale` = unidades por
 * metro). Empieza en tStart (junto a la muñeca) con media vuelta recta de anclaje y avanza hacia tEnd. userData:
 * segments (tramos), samples, lead(s, out) = centro de la tira en la fracción s (para la mano y el trozo suelto), end
 * (posición, tangente y normal del extremo: el esparadrapo).
 * @param {LimbProfile} pr
 * @param {{ tStart: number, tEnd: number, turns: number, scale: number, segPerTurn?: number }} o
 */
export function buildWrapGeometry(pr, o) {
  const K = o.segPerTurn ?? 28;
  const segments = Math.round(o.turns * K);
  const M = segments + 1;
  const width = BANDAGE_DIMS.width * o.scale;
  const thick = BANDAGE_DIMS.thick * o.scale;
  const gap = BANDAGE_DIMS.gap * o.scale;
  const ax = new THREE.Vector3().fromArray(pr.axis);
  const u = new THREE.Vector3().fromArray(pr.u);
  const v = new THREE.Vector3().fromArray(pr.v);
  const anchor = 0.5 / o.turns;
  const dir = Math.sign(o.tEnd - o.tStart) || 1;
  /** Centro a lo largo del eje, ángulo y capa de la fracción s. */
  const center = (s) => o.tStart + (o.tEnd - o.tStart) * Math.min(1, Math.max(0, (s - anchor) / (1 - anchor)));
  const angle = (s) => s * o.turns * Math.PI * 2;
  const lift = (s) => gap + thick * (0.6 + 0.8 * s * o.turns);
  const pos = new Float32Array(M * 2 * 3);
  const nor = new Float32Array(M * 2 * 3);
  const uv = new Float32Array(M * 2 * 2);
  let arc = 0;
  const prev = new THREE.Vector3();
  for (let i = 0; i < M; i++) {
    const s = i / segments;
    const a = angle(s);
    const c = center(s);
    _wc.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a)); // radial
    for (let e = 0; e < 2; e++) {
      const t = c + dir * (e === 0 ? -width / 2 : width / 2);
      // El borde descansa sobre lo más alto del perfil en toda la anchura de la tira (no se hunde en la manga)
      const r = Math.max(profileRadius(pr, t, a), profileRadius(pr, c, a)) + lift(s);
      _wa.copy(ax).multiplyScalar(t).addScaledVector(_wc, r);
      pos.set([_wa.x, _wa.y, _wa.z], (i * 2 + e) * 3);
      nor.set([_wc.x, _wc.y, _wc.z], (i * 2 + e) * 3);
    }
    _wa.fromArray(pos, i * 6).add(_wb.fromArray(pos, i * 6 + 3)).multiplyScalar(0.5);
    if (i > 0) arc += _wa.distanceTo(prev);
    prev.copy(_wa);
    uv.set([arc / width, 0, arc / width, 1], i * 4);
  }
  const idx = [];
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  // Caras hacia fuera: si el primer triángulo mira hacia dentro, se dan la vuelta todos
  _wa.fromArray(pos, idx[0] * 3);
  _wb.fromArray(pos, idx[1] * 3).sub(_wa);
  _wc.fromArray(pos, idx[2] * 3).sub(_wa);
  if (_wb.cross(_wc).dot(_wa.set(nor[0], nor[1], nor[2])) < 0) {
    for (let k = 0; k < idx.length; k += 3) {
      const t = idx[k + 1];
      idx[k + 1] = idx[k + 2];
      idx[k + 2] = t;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  /** Centro de la tira en la fracción s (espacio del hueso), algo por fuera (el trozo suelto sale de ahí). */
  const lead = (s, out) => {
    const a = angle(s);
    const c = center(s);
    _wc.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
    return out.copy(ax).multiplyScalar(c).addScaledVector(_wc, profileRadius(pr, c, a) + lift(s) + thick);
  };
  const endS = 1;
  const end = {
    pos: lead(endS, new THREE.Vector3()),
    normal: new THREE.Vector3().copy(u).multiplyScalar(Math.cos(angle(endS))).addScaledVector(v, Math.sin(angle(endS))),
    tangent: new THREE.Vector3().copy(u).multiplyScalar(-Math.sin(angle(endS))).addScaledVector(v, Math.cos(angle(endS)))
  };
  g.userData = { segments, samples: M, lead, end, width, thick, axis: ax.clone(), scale: o.scale };
  return g;
}

/** Índices a dibujar para lo enrollado (0..1). */
export const wrapIndexCount = (geo, amount) => Math.max(0, Math.min(geo.userData.segments, Math.floor(amount * geo.userData.segments + 1e-6))) * 6;

/**
 * Malla de la venda: lo enrollado (userData.amount 0..1) se aplica justo antes de dibujarla (la geometría puede ser de
 * varios avatares a la vez).
 * @param {THREE.BufferGeometry} geo
 * @param {THREE.Material} mat
 */
export function createWrapMesh(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.name = 'heal_wrap';
  m.userData.amount = 0;
  m.frustumCulled = false;
  m.castShadow = false;
  m.receiveShadow = false;
  m.onBeforeRender = () => {
    geo.setDrawRange(0, wrapIndexCount(geo, m.userData.amount));
  };
  return m;
}

/** Lo enrollado de una malla de venda (0..1); con 0 no se dibuja. */
export function setWrapAmount(mesh, amount) {
  const a = amount < 0 ? 0 : amount > 1 ? 1 : amount;
  mesh.userData.amount = a;
  mesh.visible = wrapIndexCount(mesh.geometry, a) > 0;
}

// ---------------------------------------------------------------------------------------------------------------
// Materiales y texturas
// ---------------------------------------------------------------------------------------------------------------

/** Trama de la gasa (blanco roto con hilos) en una textura pequeña de datos (sin DOM). */
function gauzeTexture() {
  const N = 16;
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const thread = x % 4 === 0 || y % 4 === 0;
      const n = ((x * 7 + y * 13) % 5) * 3;
      // y = a lo ancho de la tira: el borde (doblado) algo más oscuro, así se lee cada vuelta
      const edge = y === 0 || y === N - 1 ? 34 : y === 1 || y === N - 2 ? 14 : 0;
      const c = (thread ? 216 : 242) - n - edge;
      d.set([c, c - 2, c - 8, 255], (y * N + x) * 4);
    }
  }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Anillos de la venda enrollada vistos en la tapa del rollo. */
function rollEndTexture() {
  const N = 32;
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const r = Math.hypot(x - N / 2 + 0.5, y - N / 2 + 0.5) / (N / 2);
      const ring = Math.floor(r * 9) % 2 === 0;
      const c = r < 0.42 ? 120 : ring ? 236 : 210;
      d.set([c, c - 3, c - 10, 255], (y * N + x) * 4);
    }
  }
  const t = new THREE.DataTexture(d, N, N);
  t.needsUpdate = true;
  return t;
}

const _mats = new Map();
/**
 * Materiales de curarse (una vez por tipo): 'fp' = estándar (escena del arma), 'tp' = los del mundo (makeMat convierte
 * uno estándar; markShared marca lo compartido para que no lo libere ningún avatar).
 * @param {'fp' | 'tp'} kind
 * @param {(m: THREE.MeshStandardMaterial) => THREE.Material} [makeMat]
 * @param {(x: any) => any} [markShared]
 */
export function healMaterials(kind, makeMat = (m) => m, markShared = (x) => x) {
  let m = _mats.get(kind);
  if (m) return m;
  const gauzeMap = gauzeTexture();
  gauzeMap.repeat.set(1, 1);
  const mk = (o) => markShared(makeMat(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o })));
  m = Object.freeze({
    gauze: mk({ color: '#f4f2ec', map: gauzeMap, roughness: 0.95, emissive: '#2e2d2a' }),
    rollEnd: mk({ color: '#ffffff', map: rollEndTexture(), roughness: 0.95 }),
    tape: mk({ color: '#e8dfc8', roughness: 0.7 }),
    kit: mk({ color: '#a51d1a', roughness: 0.9 }),
    kitDark: mk({ color: '#5e0f0d', roughness: 0.9 }),
    zip: mk({ color: '#1b1b1b', roughness: 0.5, metalness: 0.3 }),
    cross: mk({ color: '#f5f5f2', roughness: 0.6 }),
    interior: mk({ color: '#d8d2c4', roughness: 0.9 }),
    injBody: mk({ color: '#5d6b3c', roughness: 0.55 }),
    injBand: mk({ color: '#e9c531', roughness: 0.5 }),
    injTip: mk({ color: '#e0662a', roughness: 0.5 }),
    injCap: mk({ color: '#2f5fd0', roughness: 0.45 }),
    metal: mk({ color: '#c9ced4', roughness: 0.25, metalness: 0.9 })
  });
  _mats.set(kind, m);
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Geometrías compartidas (una vez)
// ---------------------------------------------------------------------------------------------------------------

let _geo = null;
function geos() {
  if (_geo) return _geo;
  const B = BANDAGE_DIMS;
  const K = KIT_DIMS;
  const I = INJECTOR_DIMS;
  const roundBox = (w, h, d, r) => {
    // Caja con cantos redondeados (sin addons): una caja con muchas divisiones cuyos vértices se acercan a la forma
    const g = new THREE.BoxGeometry(w, h, d, 4, 2, 3);
    const p = g.attributes.position;
    const hx = w / 2 - r;
    const hy = h / 2 - r;
    const hz = d / 2 - r;
    const q = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      q.fromBufferAttribute(p, i);
      const cx = Math.max(-hx, Math.min(hx, q.x));
      const cy = Math.max(-hy, Math.min(hy, q.y));
      const cz = Math.max(-hz, Math.min(hz, q.z));
      const dx = q.x - cx;
      const dy = q.y - cy;
      const dz = q.z - cz;
      const l = Math.hypot(dx, dy, dz) || 1;
      p.setXYZ(i, cx + (dx / l) * r, cy + (dy / l) * r, cz + (dz / l) * r);
    }
    g.computeVertexNormals();
    return g;
  };
  _geo = {
    // Rollo: eje +Y, centrado
    roll: new THREE.CylinderGeometry(B.rollR, B.rollR, B.rollLen, 22, 1),
    box: new THREE.BoxGeometry(1, 1, 1),
    kitBody: roundBox(K.w, K.h, K.d, 0.011),
    kitLid: roundBox(K.w + 0.003, K.lid, K.d + 0.003, 0.006),
    // Autoinyector: eje +Y, la punta (la aguja) hacia +Y
    injBody: new THREE.CylinderGeometry(I.r, I.r, I.len, 16, 1),
    injBand: new THREE.CylinderGeometry(I.r * 1.04, I.r * 1.04, 0.022, 16, 1, true),
    injTip: new THREE.CylinderGeometry(I.r * 0.82, I.r * 0.95, 0.02, 16, 1),
    injCap: new THREE.CylinderGeometry(I.r * 0.9, I.r * 0.9, 0.016, 16, 1),
    needle: new THREE.CylinderGeometry(0.0006, 0.0006, NEEDLE_OUT, 6, 1).translate(0, NEEDLE_OUT / 2, 0)
  };
  return _geo;
}

/** Geometrías compartidas (para marcarlas como tales donde haga falta). */
export const healGeometries = () => Object.values(geos());

// ---------------------------------------------------------------------------------------------------------------
// Modelos
// ---------------------------------------------------------------------------------------------------------------

const mesh = (geo, mat, name) => {
  const m = new THREE.Mesh(geo, mat);
  if (name) m.name = name;
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
};

/**
 * Rollo de venda (eje +Y, centrado; se agarra por el centro). setRollAmount lo adelgaza al desenrollarse.
 * @param {ReturnType<typeof healMaterials>} mats
 */
export function createRollModel(mats) {
  const g = new THREE.Group();
  g.name = 'heal_roll';
  const body = mesh(geos().roll, [mats.gauze, mats.rollEnd, mats.rollEnd], 'roll_body');
  g.add(body);
  g.userData.body = body;
  return g;
}

/** Rollo desenrollado una parte (0 lleno .. 1 casi en el cartón). */
export function setRollAmount(roll, used) {
  const B = BANDAGE_DIMS;
  const r = (B.rollR - (B.rollR - B.rollCore) * Math.min(1, Math.max(0, used)) * 0.8) / B.rollR;
  roll.userData.body.scale.set(r, 1, r);
}

/** Esparadrapo del extremo de la venda y trozo suelto entre la venda y el rollo (cajas de tamaño 1, se escalan). */
export function createStripPiece(mats, name, tape = false) {
  return mesh(geos().box, tape ? mats.tape : mats.gauze, name);
}

/**
 * Botiquín (estuche de tela): cuerpo, tapa en bisagra (el canto izquierdo, −X), cruz, cremallera, interior y un inyector
 * dentro (a lo largo, la aguja hacia −Z). Origen en el centro de la base; +Y arriba, +Z hacia delante. La tapa se abre
 * hacia la izquierda tirando de su lengüeta del canto derecho: la mano derecha la abre desde su lado sin tapar el estuche.
 * @param {ReturnType<typeof healMaterials>} mats
 */
export function createMedkitModel(mats) {
  const K = KIT_DIMS;
  const G = geos();
  const g = new THREE.Group();
  g.name = 'heal_medkit';
  const body = mesh(G.kitBody, mats.kit, 'kit_body');
  body.position.y = K.h / 2;
  // Interior (bandeja clara) a ras del borde: se ve al abrir
  const inner = mesh(G.box, mats.interior, 'kit_inner');
  inner.scale.set(K.w - 0.014, 0.002, K.d - 0.014);
  inner.position.y = K.h - 0.004;
  // Cremallera alrededor del borde (cuatro tiras: dentro se ve el interior)
  const zip = new THREE.Group();
  zip.name = 'kit_zip';
  for (const [w, d, x, z] of [[K.w + 0.002, 0.004, 0, K.d / 2], [K.w + 0.002, 0.004, 0, -K.d / 2], [0.004, K.d, K.w / 2, 0], [0.004, K.d, -K.w / 2, 0]]) {
    const t = mesh(G.box, mats.zip, 'kit_zip_side');
    t.scale.set(w, 0.003, d);
    t.position.set(x, 0, z);
    zip.add(t);
  }
  zip.position.y = K.h - 0.001;
  // Lengüeta de tela en el canto derecho
  const tab = mesh(G.box, mats.kitDark, 'kit_tab');
  tab.scale.set(0.006, 0.012, 0.03);
  tab.position.set(K.w / 2 + 0.003, K.h - 0.006, 0);
  // Tapa: bisagra en el canto izquierdo de arriba
  const hinge = new THREE.Group();
  hinge.name = 'kit_hinge';
  hinge.position.set(-K.w / 2, K.h, 0);
  const lid = mesh(G.kitLid, mats.kit, 'kit_lid');
  lid.position.set(K.w / 2, K.lid / 2, 0);
  const crossA = mesh(G.box, mats.cross, 'kit_cross');
  crossA.scale.set(0.044, 0.002, 0.014);
  crossA.position.set(K.w / 2, K.lid + 0.0005, 0);
  const crossB = mesh(G.box, mats.cross, 'kit_cross');
  crossB.scale.set(0.014, 0.002, 0.044);
  crossB.position.copy(crossA.position);
  // Por dentro de la tapa (se ve abierta): forro oscuro con una goma
  const liner = mesh(G.box, mats.kitDark, 'kit_liner');
  liner.scale.set(K.w - 0.012, 0.002, K.d - 0.012);
  liner.position.set(K.w / 2, -0.0005, 0);
  hinge.add(lid, crossA, crossB, liner);
  // Inyector en su goma dentro del estuche (se ve con la tapa abierta mientras no está en la mano)
  const slot = createInjectorModel(mats);
  slot.name = 'kit_slot_injector';
  slot.rotation.x = -Math.PI / 2; // a lo largo, la aguja hacia el fondo
  slot.position.set(-0.012, K.h - 0.004, 0);
  g.add(body, inner, zip, tab, hinge, slot);
  g.userData.parts = { hinge, slot, inner };
  return g;
}

/**
 * Tapa abierta (0..1) y si el inyector está dentro.
 * @param {THREE.Object3D} kit
 * @param {number} lid
 * @param {boolean} injectorInside
 */
export function setMedkitState(kit, lid, injectorInside) {
  const p = kit.userData.parts;
  const l = lid < 0 ? 0 : lid > 1 ? 1 : lid;
  p.hinge.rotation.z = LID_OPEN_RAD * l;
  // Dentro solo se ve con la tapa algo abierta (cerrada no se dibuja: menos piezas)
  p.slot.visible = injectorInside && l > 0.05;
  p.inner.visible = l > 0.05;
}

const _Z = new THREE.Vector3(0, 0, 1);
/**
 * Lengüeta de la tapa (su canto derecho) con `matrix` del estuche (la de la cámara o la del mundo): sigue a la tapa.
 * @param {THREE.Object3D} kit
 * @param {THREE.Matrix4} matrix
 * @param {THREE.Vector3} out
 * @param {number} [lid] tapa abierta (0..1) para la que se quiere el punto; sin dar, la de ahora
 */
export function medkitTabPoint(kit, matrix, out, lid) {
  const h = kit.userData.parts.hinge;
  const a = lid === undefined ? h.rotation.z : LID_OPEN_RAD * lid;
  return out.set(KIT_DIMS.w + 0.006, KIT_DIMS.lid + 0.006, 0).applyAxisAngle(_Z, a).add(h.position).applyMatrix4(matrix);
}

/**
 * Autoinyector: eje +Y, la aguja sale por +Y; origen en el centro del cuerpo. setInjectorState aprieta el capuchón de
 * atrás (−Y) y saca la aguja.
 * @param {ReturnType<typeof healMaterials>} mats
 */
export function createInjectorModel(mats) {
  const I = INJECTOR_DIMS;
  const G = geos();
  const g = new THREE.Group();
  g.name = 'heal_injector';
  const body = mesh(G.injBody, mats.injBody, 'inj_body');
  const band = mesh(G.injBand, mats.injBand, 'inj_band');
  band.position.y = -I.len * 0.12;
  const tip = mesh(G.injTip, mats.injTip, 'inj_tip');
  tip.position.y = I.len / 2 + 0.01;
  const cap = mesh(G.injCap, mats.injCap, 'inj_cap');
  cap.position.y = -I.len / 2 - 0.008;
  const needle = mesh(G.needle, mats.metal, 'inj_needle');
  needle.position.y = I.len / 2 + 0.02;
  needle.visible = false;
  g.add(body, band, tip, cap, needle);
  g.userData.parts = { cap, needle };
  return g;
}

/** Émbolo apretado (0..1): el capuchón entra y la aguja sale. */
export function setInjectorState(inj, plunger) {
  const p = inj.userData.parts;
  const k = plunger < 0 ? 0 : plunger > 1 ? 1 : plunger;
  p.cap.position.y = -INJECTOR_DIMS.len / 2 - 0.008 + 0.006 * k;
  p.needle.visible = k > 0.02;
  p.needle.scale.y = Math.max(0.02, k);
}

/** Posición del extremo de la aguja respecto al centro del inyector (m, eje +Y), con el émbolo apretado. */
export const INJECTOR_TIP_Y = INJECTOR_DIMS.len / 2 + 0.02 + NEEDLE_OUT;

/**
 * Coloca una caja de tamaño 1 como tira entre dos puntos (mismo espacio que su padre): largo a lo largo de a→b, ancho
 * a lo largo de `across` (unitario) y grosor. Sin asignaciones.
 * @param {THREE.Object3D} piece
 * @param {THREE.Vector3} a
 * @param {THREE.Vector3} b
 * @param {THREE.Vector3} across
 * @param {number} width
 * @param {number} thick
 */
export function placeStrip(piece, a, b, across, width, thick) {
  _wa.subVectors(b, a);
  const len = _wa.length();
  if (len < 1e-6) {
    piece.visible = false;
    return;
  }
  _wa.multiplyScalar(1 / len); // a lo largo (z de la caja)
  _wb.copy(across).addScaledVector(_wa, -across.dot(_wa)).normalize(); // ancho (x)
  _wc.crossVectors(_wa, _wb); // grosor (y)
  _m4.makeBasis(_wb, _wc, _wa);
  piece.quaternion.setFromRotationMatrix(_m4);
  piece.position.addVectors(a, b).multiplyScalar(0.5);
  piece.scale.set(width, thick, len);
  piece.visible = true;
}

// ---------------------------------------------------------------------------------------------------------------
// Giro de la muñeca repartido en el antebrazo (primera y tercera persona)
// ---------------------------------------------------------------------------------------------------------------

const _tq1 = new THREE.Quaternion();
const _tq2 = new THREE.Quaternion();
const smoothClamp = (x) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};

/**
 * Reparte en el antebrazo parte del giro que necesita la muñeca alrededor del eje del antebrazo (como el radio sobre el
 * cúbito al girar la mano): con `k` del giro en el hueso del antebrazo, la muñeca solo gira lo que falta. Cerca de media
 * vuelta el reparto se anula (sin saltos de una vuelta a otra). Después hay que poner la mano con setHandWorldQuat.
 * @param {THREE.Object3D} fore hueso del antebrazo (padre de la mano)
 * @param {THREE.Quaternion} restLocal giro de reposo de la mano respecto al antebrazo
 * @param {THREE.Vector3} axisLocal eje del antebrazo en su espacio (hacia la muñeca, unitario)
 * @param {THREE.Quaternion} handWorld giro de la mano que se quiere en el mundo
 * @param {number} k
 * @returns {number} ángulo aplicado al antebrazo (rad)
 */
export function twistToForearm(fore, restLocal, axisLocal, handWorld, k) {
  fore.getWorldQuaternion(_tq1).invert().multiply(handWorld); // la mano en el espacio del antebrazo
  _tq1.multiply(_tq2.copy(restLocal).invert()); // giro sobre el de reposo
  const dot = _tq1.x * axisLocal.x + _tq1.y * axisLocal.y + _tq1.z * axisLocal.z;
  let tw = 2 * Math.atan2(dot, _tq1.w);
  if (tw > Math.PI) tw -= Math.PI * 2;
  if (tw < -Math.PI) tw += Math.PI * 2;
  const abs = Math.abs(tw);
  const kk = k * (1 - smoothClamp((abs - 0.6 * Math.PI) / (0.3 * Math.PI)));
  if (kk <= 0) return 0;
  fore.quaternion.multiply(_tq2.setFromAxisAngle(axisLocal, kk * tw));
  fore.updateMatrixWorld(true);
  return kk * tw;
}
