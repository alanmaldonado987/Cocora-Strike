// client/js/world/treeLod.js
// Árboles por cientos con nivel de detalle: cerca del jugador el modelo completo de «arboles 3d» (texturas de corteza y
// hojas recortadas, ~2.8k caras); lejos, una versión liviana del mismo árbol (mismos colores promedio, ~1/6 de caras).
// Cada TreeLodSet reparte sus instancias entre los dos InstancedMesh unas veces por segundo según la distancia.
// Con enableCulling() (maleconCulling.js) además solo se suben las instancias dentro de la cámara (cull, antes de
// cada dibujo): antes se dibujaban todos los árboles del mapa, también los de detrás.
import * as THREE from 'three';

const _cm = new THREE.Matrix4();
const _cs = new THREE.Sphere();

/** Distancia (m, contando la altura del jugador) hasta la que se dibuja el modelo completo. */
export const TREE_LOD_NEAR = 70;
/** Cada cuánto se reparte (s). */
const TREE_LOD_EVERY = 0.25;

export class TreeLodSet {
  /**
   * @param {THREE.Object3D} parent
   * @param {{ geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], rootR?: number }} hi
   * @param {{ geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[] } | null} lo
   * @param {Float32Array} matrices 16 por instancia (mundo del padre)
   * @param {string} name
   */
  constructor(parent, hi, lo, matrices, name) {
    const n = matrices.length / 16;
    this.matrices = matrices;
    this.n = n;
    this.xs = new Float32Array(n);
    this.zs = new Float32Array(n);
    this.parentRef = parent;
    this.worldReady = false;
    this.hi = new THREE.InstancedMesh(hi.geo, hi.mat, n);
    this.lo = lo ? new THREE.InstancedMesh(lo.geo, lo.mat, n) : null;
    // Reparto cerca/lejos (índices de instancia) y, con recorte, lo último subido de cada malla
    this.hiIdx = new Int32Array(n);
    this.loIdx = new Int32Array(n);
    this.hiN = 0;
    this.loN = 0;
    this.culling = false;
    /** El reparto cambió desde el último recorte */
    this.partitionDirty = true;
    for (const [m, tag] of [[this.hi, 'hi'], [this.lo, 'lo']]) {
      if (!m) continue;
      m.userData.treeLod = this;
      m.name = `${name}_${tag}`;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.castShadow = false;
      m.receiveShadow = true;
      m.count = 0;
      parent.add(m);
    }
    // Raíces fundidas con el suelo (mancha de tierra difuminada al pie de cada árbol)
    if (hi.rootR) this.blend = buildRootBlend(parent, matrices, hi.rootR, `${name}_raices`);
    this.t = TREE_LOD_EVERY; // primer reparto en el primer cuadro
    // Sin jugador todavía: todo lejos (liviano), o todo completo si no hay versión liviana
    this.assign(Infinity, Infinity);
  }

  /** Posiciones en el mundo (el padre puede ir corrido o reflejado: sectores del mapa unido). */
  computeWorld() {
    const parent = this.parentRef;
    parent.updateWorldMatrix(true, false);
    const e = parent.matrixWorld.elements;
    const mt = this.matrices;
    for (let i = 0; i < this.n; i++) {
      const x = mt[i * 16 + 12];
      const y = mt[i * 16 + 13];
      const z = mt[i * 16 + 14];
      this.xs[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
      this.zs[i] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    this.worldReady = true;
  }

  /**
   * Reparte según la distancia a (vx, vz) y la altura vy: desde el avión los árboles de debajo están lejos (el modelo
   * completo, con hojas más chicas que un píxel, titilaba y costaba seis veces más).
   */
  assign(vx, vz, vy = 0) {
    if (!this.worldReady && Number.isFinite(vx)) this.computeWorld();
    const up = Math.max(0, vy || 0);
    const near2 = TREE_LOD_NEAR * TREE_LOD_NEAR - up * up;
    const hasLo = Boolean(this.lo);
    const hiIdx = this.hiIdx;
    const loIdx = this.loIdx;
    let h = 0;
    let l = 0;
    for (let i = 0; i < this.n; i++) {
      const dx = this.xs[i] - vx;
      const dz = this.zs[i] - vz;
      if (!hasLo || dx * dx + dz * dz < near2) hiIdx[h++] = i;
      else loIdx[l++] = i;
    }
    let changed = h !== this.hiN;
    for (let k = 0; !changed && k < h; k++) changed = hiIdx[k] !== this._prevHi?.[k];
    this.hiN = h;
    this.loN = l;
    if (this.culling) {
      // El recorte (cull) sube lo visible antes del próximo dibujo; si el reparto no cambió, no hay nada que hacer
      if (changed || !this._prevHi) this.partitionDirty = true;
    } else {
      this.writeAll(this.hi, hiIdx, h);
      if (this.lo) this.writeAll(this.lo, loIdx, l);
    }
    (this._prevHi ??= new Int32Array(this.n)).set(hiIdx.subarray(0, h));
  }

  /** Sube todas las instancias de la lista (sin recorte). */
  writeAll(mesh, idx, n) {
    const arr = mesh.instanceMatrix.array;
    const mt = this.matrices;
    for (let k = 0; k < n; k++) {
      const s = idx[k] * 16;
      const d = k * 16;
      for (let e = 0; e < 16; e++) arr[d + e] = mt[s + e];
    }
    mesh.count = n;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Recorte por cámara (maleconCulling.js): desde aquí cada malla solo lleva las instancias de su reparto que tocan el
   * frustum. Esferas de cada instancia en el mundo, con la geometría de cada nivel.
   */
  enableCulling() {
    if (this.culling) return;
    if (!this.worldReady) this.computeWorld();
    const parent = this.parentRef;
    parent.updateWorldMatrix(true, false);
    const sph = (mesh) => {
      const geo = mesh.geometry;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      const out = new Float32Array(this.n * 4);
      for (let i = 0; i < this.n; i++) {
        _cm.fromArray(this.matrices, i * 16).premultiply(parent.matrixWorld);
        _cs.copy(geo.boundingSphere).applyMatrix4(_cm);
        out[i * 4] = _cs.center.x;
        out[i * 4 + 1] = _cs.center.y;
        out[i * 4 + 2] = _cs.center.z;
        out[i * 4 + 3] = _cs.radius;
      }
      return out;
    };
    this.cullState = [
      { mesh: this.hi, sph: sph(this.hi), last: new Int32Array(this.n), lastN: -1, scratch: new Int32Array(this.n) },
      this.lo ? { mesh: this.lo, sph: sph(this.lo), last: new Int32Array(this.n), lastN: -1, scratch: new Int32Array(this.n) } : null
    ];
    this.culling = true;
    this.partitionDirty = true;
  }

  /**
   * Sube a cada malla solo lo de su reparto dentro del frustum (mismo criterio que InstanceCuller: esfera + 1 m + margen
   * proporcional a la distancia, y lo que proyecta sombra a menos de keepDistance siempre).
   * @param {THREE.Frustum} frustum
   * @param {{ x: number, y: number, z: number }} eye
   * @param {number} keepDistance
   * @param {number} margin
   */
  cull(frustum, eye, keepDistance, margin) {
    if (!this.culling) return;
    this.partitionDirty = false;
    const planes = frustum.planes;
    for (let s = 0; s < 2; s++) {
      const st = this.cullState[s];
      if (!st) continue;
      const idx = s === 0 ? this.hiIdx : this.loIdx;
      const n = s === 0 ? this.hiN : this.loN;
      const { sph, scratch: vis, mesh } = st;
      const keep2 = mesh.castShadow ? keepDistance * keepDistance : 0;
      let v = 0;
      for (let k = 0; k < n; k++) {
        const i = idx[k];
        const o = i * 4;
        const x = sph[o];
        const y = sph[o + 1];
        const z = sph[o + 2];
        const dx = x - eye.x;
        const dy = y - eye.y;
        const dz = z - eye.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        let inside = d2 < keep2;
        if (!inside) {
          const r = sph[o + 3] + 1 + margin * Math.sqrt(d2);
          inside = true;
          for (let p = 0; p < 6; p++) {
            const pl = planes[p];
            if (pl.normal.x * x + pl.normal.y * y + pl.normal.z * z + pl.constant < -r) {
              inside = false;
              break;
            }
          }
        }
        if (inside) vis[v++] = i;
      }
      let same = v === st.lastN;
      for (let k = 0; same && k < v; k++) same = vis[k] === st.last[k];
      if (same) continue;
      this.writeAll(mesh, vis, v);
      mesh.instanceMatrix.addUpdateRange(0, v * 16);
      st.last.set(vis.subarray(0, v));
      st.lastN = v;
    }
  }

  /** @param {number} dt @param {number} vx @param {number} vz @param {number} [vy] */
  update(dt, vx, vz, vy = 0) {
    this.t += dt;
    if (this.t < TREE_LOD_EVERY) return;
    this.t = 0;
    this.assign(vx, vz, vy);
  }
}

/**
 * Matrices de instancias (posición, giro en Y y escala) para un TreeLodSet.
 * @param {Array<{ x: number, y?: number, z: number, s: number, sy?: number, rot: number }>} items
 */
export function treeMatrices(items) {
  const out = new Float32Array(items.length * 16);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  items.forEach((t, i) => {
    q.setFromAxisAngle(up, t.rot);
    p.set(t.x, t.y ?? 0.04, t.z);
    s.set(t.s, t.sy ?? t.s, t.s);
    m.compose(p, q, s);
    m.toArray(out, i * 16);
  });
  return out;
}

let _rootBlendMat = null;
let _rootBlendGeo = null;
/** Mancha de tierra y musgo que se desvanece hacia el pasto (textura radial; centro oscuro, borde transparente). */
function rootBlendResources() {
  if (_rootBlendMat) return { geo: _rootBlendGeo, mat: _rootBlendMat };
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(58, 46, 30, 0.92)');
  grad.addColorStop(0.35, 'rgba(66, 58, 34, 0.78)');
  grad.addColorStop(0.62, 'rgba(70, 76, 40, 0.45)');
  grad.addColorStop(0.85, 'rgba(78, 96, 48, 0.14)');
  grad.addColorStop(1, 'rgba(80, 100, 50, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  // Grumos de tierra y hojarasca (sin borde redondo perfecto)
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * S * 0.46;
    const x = S / 2 + Math.cos(a) * r;
    const y = S / 2 + Math.sin(a) * r;
    const k = 1 - r / (S * 0.46);
    g.fillStyle = rnd() < 0.5 ? `rgba(40, 32, 20, ${0.35 * k})` : `rgba(92, 104, 52, ${0.3 * k})`;
    g.beginPath();
    g.arc(x, y, 1 + rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _rootBlendMat = new THREE.MeshLambertMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  _rootBlendGeo = new THREE.PlaneGeometry(2, 2);
  _rootBlendGeo.rotateX(-Math.PI / 2);
  return { geo: _rootBlendGeo, mat: _rootBlendMat };
}

/**
 * Las raíces se funden con el suelo: al pie de cada árbol una mancha de tierra que se difumina hacia el pasto, del
 * tamaño de sus raíces (rootR a escala 1, × la escala del árbol). Dos triángulos por árbol, siempre a la vista.
 * @param {THREE.Object3D} parent
 * @param {Float32Array | THREE.InstancedMesh} source matrices (16 por árbol) o un InstancedMesh ya armado
 * @param {number} rootR
 * @param {string} name
 */
export function buildRootBlend(parent, source, rootR, name) {
  if (typeof document === 'undefined' || !(rootR > 0)) return null;
  const n = source.isInstancedMesh ? source.count : source.length / 16;
  if (!n) return null;
  const { geo, mat } = rootBlendResources();
  // Copia propia del material (los del sector reciben después sus planos de recorte); la textura es la misma
  const inst = new THREE.InstancedMesh(geo, mat.clone(), n);
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const out = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    if (source.isInstancedMesh) source.getMatrixAt(i, m);
    else m.fromArray(source, i * 16);
    // Árbol escondido (escala 0 en algún eje): tampoco queda su mancha de tierra
    if (Math.abs(m.determinant()) < 1e-9) {
      inst.setMatrixAt(i, out.makeScale(0, 0, 0));
      continue;
    }
    m.decompose(p, q, s);
    const r = rootR * 1.45 * s.x;
    // Cada mancha girada distinto (los grumos no se repiten) y apenas sobre el suelo
    q.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2));
    p.y += 0.035 + s.y * 0.03 * rootR;
    out.compose(p, q, s.set(r, 1, r));
    inst.setMatrixAt(i, out);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.name = name;
  inst.frustumCulled = false;
  inst.matrixAutoUpdate = false;
  inst.castShadow = false;
  inst.receiveShadow = true;
  inst.renderOrder = -1;
  parent.add(inst);
  return inst;
}
