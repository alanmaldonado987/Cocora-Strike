// client/js/player/handModel.js
// Manos de cinco dedos (con guante o desnudas, del color de la mano del cuerpo) sobre los brazos de los soldados (sección 2.2 del prompt de armas).
//
// Los cuerpos de Meshy solo traen una "manopla": tres huesos por mano (nudillos de los cuatro dedos juntos, segunda
// falange y pulgar; tools/lib/handRig.mjs). Aquí se encogen esos huesos (la manopla desaparece en el nudillo) y se cuelga
// de cada hueso de mano un esqueleto propio con cinco dedos de tres falanges (el pulgar, dos), todo en UNA malla con piel
// por personaje (una sola llamada de dibujo para las dos manos). Las mismas manos sirven en primera y en tercera
// persona: handGrip.js las cierra con el mismo agarre en las dos vistas.
//
// Medidas: todo se escala con L = distancia de la muñeca a los nudillos (el hueso <Lado>HandFingers1), así encajan en
// cualquier cuerpo. Marco de los nudillos (el del hueso de la manopla en reposo): +Y hacia las puntas, +Z hacia la palma,
// +X de lado; cerrar un dedo = girar sobre su +X.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FINGER_BONE_SUFFIXES } from './handGrip.js';

/**
 * Dedos de índice a meñique: desvío lateral hacia el pulgar (·L), adelanto del nudillo (·L), largo de las tres
 * falanges (·L), grosor (·L), abertura (rad, hacia el pulgar) y cuánto cierra respecto al agarre (índice aparte).
 */
const FINGERS = [
  { name: 'index', side: 0.285, fwd: 0.0, len: [0.36, 0.21, 0.17], r: 0.08, splay: 0.06, k: 1 },
  { name: 'middle', side: 0.095, fwd: 0.025, len: [0.39, 0.24, 0.18], r: 0.083, splay: 0.0, k: 1 },
  { name: 'ring', side: -0.095, fwd: 0.0, len: [0.37, 0.23, 0.17], r: 0.078, splay: -0.05, k: 1.04 },
  { name: 'pinky', side: -0.27, fwd: -0.06, len: [0.29, 0.18, 0.15], r: 0.068, splay: -0.11, k: 1.08 }
];
/** Pulgar: dos falanges (·L) y grosor. */
const THUMB = { len: [0.28, 0.23], r: 0.088 };
/** Encogimiento de los huesos de la manopla (no 0: la matriz seguiría siendo invertible). */
const HIDE_SCALE = 1e-3;

/** Color de guante por defecto (si no se puede leer la textura del cuerpo). */
const DEFAULT_GLOVE = '#2b2c2e';
const _handColor = new WeakMap();

/**
 * Color medio de los dedos de la manopla en la textura del cuerpo: unos soldados llevan guantes y otros la mano
 * desnuda, y los dedos nuevos deben ser del mismo color que la palma. Una vez por geometría; null sin textura legible.
 * @param {THREE.SkinnedMesh} mesh
 * @param {Set<number>} fingerBones índices (en el esqueleto de la malla) de los huesos de los dedos
 */
function sampleHandColor(mesh, fingerBones) {
  const g = mesh.geometry;
  if (_handColor.has(g)) return _handColor.get(g);
  let color = null;
  try {
    const img = mesh.material?.map?.image;
    const uv = g.attributes.uv;
    const si = g.attributes.skinIndex;
    const sw = g.attributes.skinWeight;
    if (img && uv && si && sw && typeof document !== 'undefined') {
      const W = 128;
      const H = 128;
      const cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, W, H);
      const px = ctx.getImageData(0, 0, W, H).data;
      let r = 0, gg = 0, b = 0, n = 0;
      for (let i = 0; i < si.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (fingerBones.has(si.getComponent(i, k))) w += sw.getComponent(i, k);
        if (w < 0.6) continue;
        const u = ((uv.getX(i) % 1) + 1) % 1;
        const v = ((uv.getY(i) % 1) + 1) % 1;
        const o = (Math.min(H - 1, Math.floor(v * H)) * W + Math.min(W - 1, Math.floor(u * W))) * 4;
        r += px[o];
        gg += px[o + 1];
        b += px[o + 2];
        n++;
      }
      // Un poco más claro: la media incluye las sombras pintadas entre los dedos de la manopla
      const k = 1.15 / n / 255;
      if (n > 8) color = new THREE.Color().setRGB(Math.min(1, r * k), Math.min(1, gg * k), Math.min(1, b * k), THREE.SRGBColorSpace);
    }
  } catch {
    color = null;
  }
  _handColor.set(g, color);
  return color;
}

/** Material de los dedos (uno por personaje: la opacidad de cámara y el destello de daño son por avatar). */
function gloveMaterial(color) {
  const m = new THREE.MeshStandardMaterial({ color: DEFAULT_GLOVE, roughness: 0.82, metalness: 0.05 });
  if (color) m.color.copy(color);
  return m;
}

/** La malla con piel del cuerpo que mueve el hueso `bone` (para leer el color de la mano). */
function skinOf(container, bone) {
  let found = null;
  container.traverse((o) => {
    if (!found && o.isSkinnedMesh && o.skeleton?.bones.includes(bone)) found = o;
  });
  return found;
}

/**
 * Geometrías de manos ya armadas, por firma (medidas de cada pieza y su matriz respecto al cuerpo en la pose de enlace):
 * los avatares del mismo personaje dan la misma firma y comparten la geometría (28 muñecos de práctica a la vez armaban
 * ~30 cápsulas cada uno: ~1 s en la Iris Xe). Acotada: un puñado de personajes x primera/tercera persona.
 * @type {Map<string, THREE.BufferGeometry>}
 */
const _handGeoCache = new Map();
export const HAND_GEO_CACHE_MAX = 48;

/**
 * Una geometría de la caché deja de usarla un avatar (releaseFingerHands) o sale de la caché: se libera (en todos los
 * contextos WebGL a la vez, por su evento dispose) cuando ya está fuera de la caché y ningún avatar la usa.
 * @param {THREE.BufferGeometry} geo
 */
function maybeDisposeHandGeo(geo) {
  const ud = geo.userData;
  if (ud.handEvicted && !(ud.handUsers > 0) && !ud.handDisposed) {
    ud.handDisposed = true;
    geo.dispose();
  }
}

/**
 * El avatar que llevaba estas manos se libera (soldierAvatar.dispose): la geometría compartida se suelta y, si ya salió
 * de la caché y nadie más la usa, se libera.
 * @param {{ mesh: THREE.SkinnedMesh, shared?: boolean } | null | undefined} hands resultado de attachFingerHands
 */
export function releaseFingerHands(hands) {
  const geo = hands?.shared ? hands.mesh?.geometry : null;
  if (!geo || hands._released) return;
  hands._released = true;
  geo.userData.handUsers = Math.max(0, (geo.userData.handUsers || 0) - 1);
  maybeDisposeHandGeo(geo);
}

/** Falange: cápsula de radio r a lo largo de +Y, de 0 a len (las tapas cubren la articulación). */
function phalanx(r, len) {
  const g = new THREE.CapsuleGeometry(r, Math.max(1e-4, len - r * 0.6), 2, 7);
  g.translate(0, len / 2, 0);
  // Algo más plano por la uña y la palma, como un dedo
  g.scale(1, 1, 0.86);
  return g;
}

/**
 * Cuelga manos de cinco dedos de los huesos de mano y oculta la manopla original.
 * @param {Map<string, THREE.Bone>} bones huesos del cuerpo (pose de enlace: recién clonado)
 * @param {THREE.Object3D} container nodo del cuerpo del que cuelga la malla (sus matrices deben estar al día)
 * @returns {{ mesh: THREE.SkinnedMesh, material: THREE.Material, Right: FingerHand | null, Left: FingerHand | null,
 *   shared?: boolean } | null} shared: la geometría es de la caché (compartida entre avatares; no liberarla)
 */
export function attachFingerHands(bones, container) {
  container.updateMatrixWorld(true);
  // Color de la mano (guante o piel) antes de encoger la manopla
  let handColor = null;
  const anyF1 = bones.get(`Right${FINGER_BONE_SUFFIXES.f1}`) || bones.get(`Left${FINGER_BONE_SUFFIXES.f1}`);
  const body = anyF1 ? skinOf(container, anyF1) : null;
  if (body) {
    const idx = new Set();
    for (const side of ['Right', 'Left']) {
      for (const suf of Object.values(FINGER_BONE_SUFFIXES)) {
        const i = body.skeleton.bones.indexOf(bones.get(`${side}${suf}`));
        if (i >= 0) idx.add(i);
      }
    }
    handColor = sampleHandColor(body, idx);
  }
  const skinBones = [];
  const parts = [];
  const out = { mesh: null, material: null, Right: null, Left: null };
  for (const side of /** @type {const} */ (['Right', 'Left'])) {
    const hand = bones.get(`${side}Hand`);
    const f1 = bones.get(`${side}${FINGER_BONE_SUFFIXES.f1}`);
    if (!hand || !f1) continue;
    const thumbBone = bones.get(`${side}${FINGER_BONE_SUFFIXES.thumb}`) || null;
    const L = f1.position.length();
    const frameQ = f1.quaternion.clone();
    const lateral = new THREE.Vector3(1, 0, 0).applyQuaternion(frameQ);
    const along = new THREE.Vector3(0, 1, 0).applyQuaternion(frameQ);
    // El índice va del lado del pulgar
    const s = thumbBone && thumbBone.position.clone().sub(f1.position).dot(lateral) < 0 ? -1 : 1;
    /** @type {FingerHand} */
    const rig = { fingers: [], thumb: null };
    const addSeg = (bone, r, len) => {
      parts.push({ bone, r, len, knuckle: false });
    };
    for (const f of FINGERS) {
      const b0 = new THREE.Bone();
      b0.name = `${side}Glove_${f.name}1`;
      b0.position.copy(f1.position).addScaledVector(lateral, s * f.side * L).addScaledVector(along, f.fwd * L);
      // Abertura: giro sobre el eje de la palma (+Z del marco), hacia el pulgar
      b0.quaternion.copy(frameQ).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -s * f.splay));
      hand.add(b0);
      const b1 = new THREE.Bone();
      b1.name = `${side}Glove_${f.name}2`;
      b1.position.set(0, f.len[0] * L, 0);
      b0.add(b1);
      const b2 = new THREE.Bone();
      b2.name = `${side}Glove_${f.name}3`;
      b2.position.set(0, f.len[1] * L, 0);
      b1.add(b2);
      addSeg(b0, f.r * L, f.len[0] * L);
      addSeg(b1, f.r * 0.92 * L, f.len[1] * L);
      addSeg(b2, f.r * 0.84 * L, f.len[2] * L);
      rig.fingers.push({ bones: [b0, b1, b2], rest: b0.quaternion.clone(), k: f.k, index: f.name === 'index' });
    }
    // Nudillos: una barra a lo ancho que tapa el borde de la manopla encogida
    const knuckle = new THREE.Bone();
    knuckle.name = `${side}Glove_knuckles`;
    knuckle.position.copy(f1.position).addScaledVector(along, -0.04 * L);
    knuckle.quaternion.copy(frameQ).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
    hand.add(knuckle);
    parts.push({ bone: knuckle, r: 0.095 * L, len: 0.5 * L, knuckle: true });
    if (thumbBone) {
      const t0 = new THREE.Bone();
      t0.name = `${side}Glove_thumb1`;
      t0.position.copy(thumbBone.position);
      t0.quaternion.copy(thumbBone.quaternion);
      hand.add(t0);
      const t1 = new THREE.Bone();
      t1.name = `${side}Glove_thumb2`;
      t1.position.set(0, THUMB.len[0] * L, 0);
      t0.add(t1);
      addSeg(t0, THUMB.r * L, THUMB.len[0] * L);
      addSeg(t1, THUMB.r * 0.88 * L, THUMB.len[1] * L);
      rig.thumb = { bones: [t0, t1], rest: t0.quaternion.clone() };
    }
    // La manopla se encoge en el nudillo y en la base del pulgar
    f1.scale.setScalar(HIDE_SCALE);
    if (thumbBone) thumbBone.scale.setScalar(HIDE_SCALE);
    out[side] = rig;
  }
  if (!parts.length) return null;
  container.updateMatrixWorld(true);
  // Geometría en el espacio del contenedor (la pose de ahora es la de enlace), cada falange pegada a su hueso
  const toLocal = new THREE.Matrix4().copy(container.matrixWorld).invert();
  const m = new THREE.Matrix4();
  /** @type {number[]} */
  const boneOf = [];
  let sig = '';
  for (const p of parts) {
    let bi = skinBones.indexOf(p.bone);
    if (bi < 0) bi = skinBones.push(p.bone) - 1;
    boneOf.push(bi);
    p.m = new THREE.Matrix4().multiplyMatrices(toLocal, p.bone.matrixWorld);
    sig += `${p.knuckle ? 'k' : 'f'}${bi}:${p.r.toFixed(5)},${p.len.toFixed(5)}`;
    for (const e of p.m.elements) sig += `,${e.toFixed(5)}`;
    sig += ';';
  }
  let geo = _handGeoCache.get(sig);
  if (!geo) {
    const geos = [];
    parts.forEach((p, k) => {
      let g;
      if (p.knuckle) {
        g = new THREE.CapsuleGeometry(p.r, p.len, 2, 8);
        g.scale(1, 1, 0.8);
      } else {
        g = phalanx(p.r, p.len);
      }
      if (g.index) g = g.toNonIndexed();
      g.deleteAttribute('uv');
      g.applyMatrix4(m.copy(p.m));
      const n = g.attributes.position.count;
      const si = new Uint16Array(n * 4);
      const sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        si[i * 4] = boneOf[k];
        sw[i * 4] = 1;
      }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      geos.push(g);
    });
    geo = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    if (_handGeoCache.size >= HAND_GEO_CACHE_MAX) {
      const oldKey = _handGeoCache.keys().next().value;
      const old = _handGeoCache.get(oldKey);
      _handGeoCache.delete(oldKey);
      old.userData.handEvicted = true;
      maybeDisposeHandGeo(old);
    }
    _handGeoCache.set(sig, geo);
  }
  geo.userData.handUsers = (geo.userData.handUsers || 0) + 1;
  const material = gloveMaterial(handColor);
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = 'gloveHands';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  container.add(mesh);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(skinBones), mesh.matrixWorld);
  out.mesh = mesh;
  out.material = material;
  out.shared = true; // geometría compartida (caché por firma): quien libere el avatar no debe liberarla
  return out;
}

/**
 * @typedef {{ fingers: { bones: THREE.Bone[], rest: THREE.Quaternion, k: number, index: boolean }[],
 *   thumb: { bones: THREE.Bone[], rest: THREE.Quaternion } | null }} FingerHand
 */
