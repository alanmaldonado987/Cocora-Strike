// client/js/player/parachuteBuilders.js
// Todos los paracaídas del juego, hechos por código (sin GLB ni descargas). Los de tela: campana militar oliva, ala
// táctica y campana de carga naranja y blanca. Los cómicos: bolsas de basura pegadas con cinta, una sombrilla, un
// racimo de globos y una bicicleta voladora. Se eligen en la sala (shared/loadout.js) y los arma parachuteModel.js la
// primera vez que alguien lleva uno.
//
// Contrato de cada modelo: un grupo con el origen (0, 0, 0) en el punto donde van las manos del personaje colgado
// (parachuteModel.PARACHUTE_HARNESS_MOUNT_Y sobre sus pies), +Y hacia arriba y +Z hacia delante. Cada
// paracaídas queda en una o dos mallas (piezas fundidas con el color por vértice): se dibuja en una o dos llamadas.
// La geometría y los materiales son compartidos entre todas las copias (markSharedCocoraResource): no se liberan al
// quitar un avatar.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { markSharedCocoraResource } from '../world/cocoraAssets.js';
import { PARACHUTE_CLOTH_STYLES, PARACHUTE_FUN_STYLES } from '/shared/map/openingStyles.js';

/** Dónde van las manos del personaje colgado, respecto al origen del paracaídas (m). La izquierda es +X. */
const HAND_X = 0.2;
const HAND_Y = 0.04;
/**
 * Mano derecha de los que se llevan con una sola mano (sombrilla, globos): algo por delante y por encima del hombro.
 * El avatar lleva ahí la mano y deja el otro brazo suelto (`userData.grip`, soldierAvatar.js).
 */
const ONE_HAND = Object.freeze([-0.24, 0.06, 0.16]);

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();

/** Ruido determinista 0..1 (las formas salen iguales en todos los equipos). */
function rnd(i) {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Añade a `list` una copia de `geo` colocada y pintada (color por vértice).
 * @param {THREE.BufferGeometry[]} list
 * @param {THREE.BufferGeometry} geo se consume (no reutilizar)
 * @param {number | string} color
 * @param {[number, number, number]} pos
 * @param {[number, number, number]} [rot] Euler XYZ
 * @param {[number, number, number] | number} [scale]
 */
function part(list, geo, color, pos, rot = [0, 0, 0], scale = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (geo.index) geo.dispose();
  _s.fromArray(typeof scale === 'number' ? [scale, scale, scale] : scale);
  _m.compose(_p.fromArray(pos), _q.setFromEuler(_e.set(rot[0], rot[1], rot[2])), _s);
  g.applyMatrix4(_m);
  paint(g, color);
  list.push(g);
  return g;
}

function paint(g, color) {
  _c.set(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = _c.r;
    arr[i * 3 + 1] = _c.g;
    arr[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

/** Tubo fino de `a` a `b` (cuerda, radio, varilla). */
function rod(list, a, b, radius, color, sides = 5) {
  _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _dir.length();
  if (len < 1e-5) return;
  const g = new THREE.CylinderGeometry(radius, radius, len, sides, 1, true).toNonIndexed();
  _q.setFromUnitVectors(_up, _dir.multiplyScalar(1 / len));
  _m.compose(_p.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q, _s.set(1, 1, 1));
  g.applyMatrix4(_m);
  paint(g, color);
  list.push(g);
}

/** Funde las piezas en una malla con el material dado (y marca su geometría como compartida). */
function meshOf(list, material, name) {
  const geo = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  geo.computeBoundingSphere();
  markSharedCocoraResource(geo);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  return mesh;
}

let _matte = null;
let _glossy = null;
function matte() {
  if (!_matte) {
    _matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04, side: THREE.DoubleSide });
    markSharedCocoraResource(_matte);
  }
  return _matte;
}
function glossy() {
  if (!_glossy) {
    _glossy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.05, side: THREE.DoubleSide });
    markSharedCocoraResource(_glossy);
  }
  return _glossy;
}

// ---------------------------------------------------------------------------------------------------------------
// Bolsas de basura: campana de retazos de bolsa negra, verde y azul pegados con cinta gris
// ---------------------------------------------------------------------------------------------------------------

/** Retazos de bolsa con arrugas y cinta, en un lienzo (sin desenfoques: solo rectángulos y trazos). */
function trashBagTexture() {
  if (typeof document === 'undefined') return null;
  let ctx = null;
  let canvas = null;
  try {
    canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.beginPath !== 'function') return null;
  const W = canvas.width;
  const H = canvas.height;
  const bags = ['#16181b', '#1d2126', '#101214', '#1f3b2c', '#243247', '#2a2d31', '#17191c', '#0f2a1f'];
  const cols = 8;
  const rows = 4;
  const cw = W / cols;
  const ch = H / rows;
  let k = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      const y = r * ch;
      ctx.fillStyle = bags[Math.floor(rnd(k++) * bags.length)];
      ctx.fillRect(x, y, cw + 1, ch + 1);
      // Arrugas: trazos claros y oscuros que cruzan el retazo
      for (let i = 0; i < 9; i++) {
        const light = rnd(k++) > 0.45;
        ctx.strokeStyle = light ? `rgba(255,255,255,${0.05 + rnd(k++) * 0.13})` : `rgba(0,0,0,${0.2 + rnd(k++) * 0.25})`;
        ctx.lineWidth = 1 + rnd(k++) * 2.2;
        ctx.beginPath();
        const x0 = x + rnd(k++) * cw;
        const y0 = y + rnd(k++) * ch;
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + (rnd(k++) - 0.5) * cw * 0.9, y0 + (rnd(k++) - 0.5) * ch * 0.9);
        ctx.stroke();
      }
      // Brillo del plástico: una franja clara
      ctx.fillStyle = `rgba(255,255,255,${0.04 + rnd(k++) * 0.06})`;
      ctx.fillRect(x + rnd(k++) * cw * 0.6, y, cw * 0.12, ch);
    }
  }
  // Cinta gris en las costuras, con trozos cruzados
  ctx.fillStyle = '#9aa0a6';
  for (let c = 0; c <= cols; c++) ctx.fillRect(c * cw - 4, 0, 8, H);
  for (let r = 1; r < rows; r++) ctx.fillRect(0, r * ch - 4, W, 8);
  ctx.fillStyle = '#b8bdc2';
  for (let i = 0; i < 26; i++) {
    const c = Math.floor(rnd(k++) * cols);
    const r = 1 + Math.floor(rnd(k++) * (rows - 1));
    ctx.fillRect(c * cw - 14, r * ch - 3 + (rnd(k++) - 0.5) * 30, 28, 6);
  }
  // Un par de bolsas amarillas de las de la tienda, de parche
  ctx.fillStyle = '#d9b21f';
  ctx.fillRect(cw * 2.2, ch * 1.3, cw * 0.55, ch * 0.5);
  ctx.fillRect(cw * 5.6, ch * 2.4, cw * 0.5, ch * 0.45);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  markSharedCocoraResource(tex);
  return tex;
}

function buildTrashBags() {
  const root = new THREE.Group();
  const R = 1.72;
  const rimY = 1.95;
  const dome = new THREE.SphereGeometry(R, 24, 9, 0, Math.PI * 2, 0, Math.PI * 0.5);
  // Campana arrugada y con gajos: el borde ondula entre cuerdas y la lona tiene bultos
  const pos = dome.attributes.position;
  const GORES = 8;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const low = 1 - y / R; // 0 arriba, 1 en el borde
    const gore = 1 + 0.07 * low * Math.cos(ang * GORES);
    const bump = 1 + (rnd(i * 3.7) - 0.5) * 0.07;
    pos.setXYZ(i, x * gore * bump, y * 0.66 * (1 + (rnd(i * 1.3) - 0.5) * 0.05) + rimY - low * low * 0.1 * (1 + Math.cos(ang * GORES)), z * gore * bump);
  }
  dome.computeVertexNormals();
  markSharedCocoraResource(dome);
  const tex = trashBagTexture();
  const mat = new THREE.MeshStandardMaterial({
    color: tex ? 0xffffff : 0x1a1d21,
    map: tex,
    roughness: 0.34,
    metalness: 0.12,
    side: THREE.DoubleSide
  });
  markSharedCocoraResource(mat);
  const canopy = new THREE.Mesh(dome, mat);
  canopy.name = 'funTrashCanopy';
  canopy.castShadow = true;
  root.add(canopy);

  // Cuerdas de pita desde el borde (en los valles de los gajos) a cada mano, y nudos de bolsa arriba
  const bits = [];
  for (let i = 0; i < GORES; i++) {
    const a = ((i + 0.5) / GORES) * Math.PI * 2;
    const x = Math.cos(a) * R * 0.95;
    const z = Math.sin(a) * R * 0.95;
    rod(bits, [x < 0 ? -HAND_X : HAND_X, HAND_Y, 0], [x, rimY - 0.04, z], 0.009, '#c9b48a', 4);
  }
  for (let i = 0; i < 5; i++) {
    const a = rnd(i + 40) * Math.PI * 2;
    const r = rnd(i + 50) * 0.7;
    part(bits, new THREE.ConeGeometry(0.07, 0.22, 5), i % 2 ? '#1f3b2c' : '#16181b', [Math.cos(a) * r, rimY + R * 0.66 - r * r * 0.18 + 0.06, Math.sin(a) * r], [0.3 * (rnd(i) - 0.5), 0, 0.5 * (rnd(i + 9) - 0.5)]);
  }
  root.add(meshOf(bits, matte(), 'funTrashLines'));
  root.userData.harnessRisers = true; // con las bandas del arnés de siempre
  return root;
}

// ---------------------------------------------------------------------------------------------------------------
// Sombrilla: negra, de mango curvo, sostenida por delante y por encima de la cabeza
// ---------------------------------------------------------------------------------------------------------------

function buildUmbrella() {
  const root = new THREE.Group();
  const cloth = [];
  const hard = [];
  const X = ONE_HAND[0]; // en la mano derecha, algo por delante
  const Z = ONE_HAND[2];
  const R = 1.08;
  const topY = 1.32;
  const RIBS = 8;
  // Tela: casquete con el borde en picos (uno por varilla)
  const capIdx = new THREE.SphereGeometry(R, RIBS * 3, 7, 0, Math.PI * 2, 0, Math.PI * 0.42);
  const pos = capIdx.attributes.position;
  const capH = R - R * Math.cos(Math.PI * 0.42);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const low = (R - y) / capH; // 0 en la punta, 1 en el borde
    // Entre varilla y varilla la tela se recoge hacia arriba y hacia dentro
    const sag = low * low * (0.5 - 0.5 * Math.cos(ang * RIBS));
    pos.setXYZ(i, x * (1 - 0.06 * sag) + X, (y - R) * 0.78 + topY + 0.12 * sag, z * (1 - 0.06 * sag) + Z);
  }
  capIdx.computeVertexNormals();
  const cap = capIdx.toNonIndexed();
  capIdx.dispose();
  paint(cap, '#15161a');
  cloth.push(cap);
  // Varillas, palo, contera y mango curvo de madera
  const rimY = topY - capH * 0.78;
  for (let i = 0; i < RIBS; i++) {
    const a = (i / RIBS) * Math.PI * 2;
    const rx = Math.cos(a) * R * Math.sin(Math.PI * 0.42);
    const rz = Math.sin(a) * R * Math.sin(Math.PI * 0.42);
    rod(hard, [X, topY - 0.02, Z], [X + rx * 0.55, topY - capH * 0.3, rz * 0.55 + Z], 0.008, '#b9bec4', 4);
    rod(hard, [X + rx * 0.55, topY - capH * 0.3, rz * 0.55 + Z], [X + rx, rimY, rz + Z], 0.008, '#b9bec4', 4);
    rod(hard, [X, rimY + 0.16, Z], [X + rx * 0.5, topY - capH * 0.34, rz * 0.5 + Z], 0.006, '#8d9299', 4);
    part(hard, new THREE.SphereGeometry(0.018, 6, 4), '#d7dbe0', [X + rx, rimY, rz + Z]);
  }
  // El palo baja hasta el mango en J, que queda bajo el puño
  const hookY = ONE_HAND[1] - 0.13;
  rod(hard, [X, hookY, Z], [X, topY + 0.02, Z], 0.016, '#2a2c31', 6);
  part(hard, new THREE.ConeGeometry(0.022, 0.16, 6), '#c9a227', [X, topY + 0.1, Z]);
  const hook = new THREE.TorusGeometry(0.075, 0.021, 6, 10, Math.PI);
  part(hard, hook, '#7a4a21', [X, hookY, Z - 0.075], [Math.PI, Math.PI / 2, 0]);
  part(hard, new THREE.SphereGeometry(0.026, 6, 5), '#7a4a21', [X, hookY, Z - 0.15]);
  root.add(meshOf(cloth, matte(), 'funUmbrellaCloth'));
  root.add(meshOf(hard, glossy(), 'funUmbrellaFrame'));
  // (`poppins`: se baja derecho, con los talones juntos y el bolso en la otra mano)
  root.userData.grip = { right: [...ONE_HAND], poppins: true };
  return root;
}

let _carpetBag = null;

/**
 * El bolso que va en la otra mano con la sombrilla: de tela estampada y boca de cuero. Origen en el asa (donde va el
 * puño), largo hacia +Z. Geometría y material compartidos entre copias.
 * @returns {THREE.Mesh}
 */
export function createCarpetBag() {
  if (!_carpetBag) {
    const bits = [];
    // Asa en arco, boca de cuero con broche, cuerpo de alfombra (más ancho abajo) y sus franjas
    part(bits, new THREE.TorusGeometry(0.085, 0.014, 6, 12, Math.PI), '#4a2c14', [0, -0.085, 0], [0, Math.PI / 2, 0]);
    part(bits, new THREE.BoxGeometry(0.11, 0.035, 0.3), '#4a2c14', [0, -0.095, 0]);
    part(bits, new THREE.SphereGeometry(0.018, 6, 5), '#c9a227', [0.052, -0.095, 0]);
    part(bits, new THREE.CylinderGeometry(0.62, 0.8, 1, 4, 1), '#7a2230', [0, -0.22, 0], [0, Math.PI / 4, 0], [0.13, 0.22, 0.32]);
    for (const [y, color] of [[-0.17, '#c9a227'], [-0.225, '#2f5d50'], [-0.28, '#c9a227']]) {
      const k = 0.65 + ((-0.11 - y) / 0.22) * 0.17;
      part(bits, new THREE.BoxGeometry(0.13 * k * 1.45, 0.02, 0.32 * k * 1.45), color, [0, y, 0]);
    }
    part(bits, new THREE.BoxGeometry(0.15, 0.025, 0.365), '#4a2c14', [0, -0.335, 0]);
    _carpetBag = meshOf(bits, matte(), 'funCarpetBag');
  }
  const bag = _carpetBag.clone();
  bag.visible = false;
  return bag;
}

// ---------------------------------------------------------------------------------------------------------------
// Globos: un racimo de colores con sus hilos a las dos manos
// ---------------------------------------------------------------------------------------------------------------

const BALLOON_COLORS = ['#ef4444', '#f59e0b', '#fde047', '#22c55e', '#38bdf8', '#6366f1', '#ec4899', '#f97316', '#ffffff'];

/** Grupos en que se parte el racimo de globos: cada uno se mece por su cuenta sobre el puño (soldierAvatar.js). */
const BALLOON_GROUPS = 3;

function buildBalloons() {
  const root = new THREE.Group();
  // El nudo, en el puño: de ahí salen los hilos y sobre él giran los grupos al mecerse
  const KNOT = [ONE_HAND[0], ONE_HAND[1] + 0.04, ONE_HAND[2]];
  const groups = Array.from({ length: BALLOON_GROUPS }, () => []);
  const lines = [];
  const N = 17;
  for (let i = 0; i < N; i++) {
    // Racimo: los de fuera, más bajos; el del centro, arriba
    const ring = i === 0 ? 0 : i < 7 ? 1 : 2;
    const a = ring === 0 ? 0 : ((i + rnd(i) * 0.6) / (ring === 1 ? 6 : 10)) * Math.PI * 2;
    const rad = ring === 0 ? 0 : ring === 1 ? 0.42 + rnd(i + 7) * 0.08 : 0.86 + rnd(i + 7) * 0.12;
    // (el racimo queda sobre la mano que lo lleva, un poco hacia el centro)
    const x = Math.cos(a) * rad + ONE_HAND[0] * 0.5;
    const z = Math.sin(a) * rad + ONE_HAND[2] * 0.5;
    const y = 2.55 - ring * 0.42 + (rnd(i + 21) - 0.5) * 0.22;
    const r = 0.27 + rnd(i + 31) * 0.05;
    const color = BALLOON_COLORS[i % BALLOON_COLORS.length];
    // Ladeado hacia fuera, como los empuja el racimo
    const tilt = [(z - ONE_HAND[2] * 0.5) * 0.28, 0, -(x - ONE_HAND[0] * 0.5) * 0.28];
    // Vecinos en grupos distintos: al mecerse a destiempo parece que cada globo va por su lado. El hilo va con su globo
    const shiny = groups[i % BALLOON_GROUPS];
    part(shiny, new THREE.SphereGeometry(1, 12, 9), color, [x, y, z], tilt, [r, r * 1.24, r]);
    part(shiny, new THREE.ConeGeometry(0.035, 0.07, 6), color, [x, y - r * 1.26, z], [Math.PI + tilt[0], 0, tilt[2]]);
    rod(shiny, KNOT, [x, y - r * 1.3, z], 0.005, '#e5e7eb', 3);
  }
  // Todos los hilos en un puño: el nudo y el cabo que cuelga (fijos)
  part(lines, new THREE.SphereGeometry(0.03, 6, 5), '#e5e7eb', KNOT);
  rod(lines, KNOT, [ONE_HAND[0] + 0.02, ONE_HAND[1] - 0.2, ONE_HAND[2] - 0.02], 0.006, '#e5e7eb', 3);
  root.add(meshOf(lines, matte(), 'funBalloonKnot'));
  const sway = [];
  groups.forEach((list, g) => {
    const group = new THREE.Group();
    group.name = `balloonSway${g}`;
    group.position.fromArray(KNOT);
    const mesh = meshOf(list, glossy(), `funBalloons${g}`);
    mesh.position.set(-KNOT[0], -KNOT[1], -KNOT[2]); // (armado en el espacio del racimo: se corre al del nudo)
    group.add(mesh);
    root.add(group);
    sway.push(group.name);
  });
  root.userData.grip = { right: [...ONE_HAND] };
  // Grupos que el avatar mece sobre su origen (el nudo)
  root.userData.sway = sway;
  return root;
}

// ---------------------------------------------------------------------------------------------------------------
// Bicicleta voladora: una BMX roja con su canasta delante; el personaje cae montado en ella
// ---------------------------------------------------------------------------------------------------------------

/** Rueda en su propio grupo (gira sobre su eje X): llanta, aro, buje y radios. */
function bikeWheel(name, r) {
  const parts = [];
  part(parts, new THREE.TorusGeometry(r, 0.032, 7, 20), '#141414', [0, 0, 0], [0, Math.PI / 2, 0]);
  part(parts, new THREE.TorusGeometry(r - 0.04, 0.012, 5, 20), '#c4c8cc', [0, 0, 0], [0, Math.PI / 2, 0]);
  part(parts, new THREE.CylinderGeometry(0.03, 0.03, 0.09, 8), '#8d9299', [0, 0, 0], [0, 0, Math.PI / 2]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    rod(parts, [0, 0, 0], [0, Math.sin(a) * (r - 0.04), Math.cos(a) * (r - 0.04)], 0.004, '#d7dbe0', 3);
  }
  // Una válvula amarilla: sin ella no se nota que la rueda gira
  part(parts, new THREE.BoxGeometry(0.02, 0.05, 0.02), '#fde047', [0, r - 0.07, 0]);
  const g = new THREE.Group();
  g.name = name;
  g.add(meshOf(parts, glossy(), `${name}Mesh`));
  return g;
}

/**
 * La bicicleta se mueve: el avatar (soldierAvatar.js) gira los pedales (`bikeCrank`, con `bikePedalL` y `bikePedalR`
 * siempre planos), las ruedas (`bikeWheelF`, `bikeWheelR`) y la dirección (`bikeSteer`: horquilla, manillar, canasta y
 * rueda delantera, alrededor del eje `userData.bike.axis`), y pone los pies en los pedales y las manos en los puños
 * (`userData.bike.grips`, en el espacio de `bikeSteer`).
 */
function buildBicycle() {
  const root = new THREE.Group();
  // El origen del paracaídas está en las manos; el sillín queda bajo la cadera del personaje
  const seatY = -0.78;
  const axleY = -1.26;
  const wheelR = 0.31;
  const front = 0.56;
  const rear = -0.5;
  const RED = '#c81e1e';
  const bb = [0, axleY + 0.03, -0.06];
  const seatTop = [0, seatY - 0.06, -0.2];
  const head = [0, seatY + 0.04, 0.36];
  const headLow = [0, seatY - 0.22, 0.42];
  const headTop = [0, seatY + 0.12, 0.34];
  const barY = seatY + 0.3;

  // Cuadro y sillín: fijos
  const frame = [];
  const seat = [];
  rod(frame, bb, seatTop, 0.022, RED, 6);
  rod(frame, seatTop, head, 0.022, RED, 6);
  rod(frame, bb, headLow, 0.026, RED, 6);
  rod(frame, headLow, headTop, 0.028, RED, 6);
  for (const side of [-1, 1]) {
    rod(frame, bb, [side * 0.05, axleY, rear], 0.014, RED, 5);
    rod(frame, seatTop, [side * 0.05, axleY, rear], 0.012, RED, 5);
  }
  rod(frame, seatTop, [0, seatY - 0.01, -0.2], 0.014, '#c4c8cc', 5);
  part(seat, new THREE.BoxGeometry(0.15, 0.05, 0.27), '#1c1c1c', [0, seatY + 0.01, -0.2], [0.06, 0, 0]);
  root.add(meshOf(frame, glossy(), 'funBikeFrame'));
  root.add(meshOf(seat, matte(), 'funBikeSeat'));

  const rearWheel = bikeWheel('bikeWheelR', wheelR);
  rearWheel.position.set(0, axleY, rear);
  root.add(rearWheel);

  // Dirección: gira entera alrededor del tubo de dirección (pivote en su base)
  const steer = new THREE.Group();
  steer.name = 'bikeSteer';
  steer.position.fromArray(headLow);
  const metal = [];
  const soft = [];
  for (const side of [-1, 1]) {
    rod(metal, headLow, [side * 0.05, axleY, front], 0.016, '#c4c8cc', 5);
    rod(metal, [side * 0.12, barY - 0.08, 0.3], [side * 0.2, barY, 0.28], 0.014, '#c4c8cc', 5);
    rod(soft, [side * 0.2, barY, 0.28], [side * 0.3, barY, 0.28], 0.02, '#141414', 6);
  }
  rod(metal, headTop, [0, barY - 0.08, 0.3], 0.016, '#c4c8cc', 5);
  rod(metal, [-0.26, barY, 0.28], [0.26, barY, 0.28], 0.014, '#c4c8cc', 5);
  rod(metal, [-0.12, barY - 0.08, 0.3], [0.12, barY - 0.08, 0.3], 0.012, '#c4c8cc', 5);
  // Canasta de alambre blanco delante del manillar, con un bulto envuelto en una sábana
  const by = barY - 0.1;
  const bz = 0.52;
  const bw = 0.19;
  const bd = 0.13;
  const bh = 0.2;
  for (const y of [by, by + bh]) {
    rod(metal, [-bw, y, bz - bd], [bw, y, bz - bd], 0.007, '#f1f5f9', 4);
    rod(metal, [-bw, y, bz + bd], [bw, y, bz + bd], 0.007, '#f1f5f9', 4);
    rod(metal, [-bw, y, bz - bd], [-bw, y, bz + bd], 0.007, '#f1f5f9', 4);
    rod(metal, [bw, y, bz - bd], [bw, y, bz + bd], 0.007, '#f1f5f9', 4);
  }
  for (let i = 0; i <= 4; i++) {
    const x = -bw + (i / 4) * bw * 2;
    rod(metal, [x, by, bz - bd], [x, by + bh, bz - bd], 0.005, '#f1f5f9', 3);
    rod(metal, [x, by, bz + bd], [x, by + bh, bz + bd], 0.005, '#f1f5f9', 3);
    rod(metal, [x, by, bz - bd], [x, by, bz + bd], 0.005, '#f1f5f9', 3);
  }
  for (const x of [-bw, bw]) rod(metal, [x, by, bz], [x, by + bh, bz], 0.005, '#f1f5f9', 3);
  part(soft, new THREE.SphereGeometry(0.13, 10, 8), '#f8fafc', [0, by + bh + 0.02, bz], [0, 0, 0], [1.05, 1.15, 0.9]);
  part(soft, new THREE.SphereGeometry(0.1, 8, 6), '#f8fafc', [0, by + 0.08, bz], [0, 0, 0], [1.6, 0.9, 1.1]);
  part(soft, new THREE.BoxGeometry(0.3, 0.06, 0.2), '#b91c1c', [0, by + 0.05, bz + 0.02], [0.2, 0, 0]);
  // (las piezas se armaron en el espacio de la bicicleta: se corren al del pivote)
  for (const m of [meshOf(metal, glossy(), 'funBikeSteerMetal'), meshOf(soft, matte(), 'funBikeSteerSoft')]) {
    m.position.set(-headLow[0], -headLow[1], -headLow[2]);
    steer.add(m);
  }
  const frontWheel = bikeWheel('bikeWheelF', wheelR);
  frontWheel.position.set(0, axleY - headLow[1], front - headLow[2]);
  steer.add(frontWheel);
  root.add(steer);

  // Bielas y pedales: giran en la caja de pedales; cada pedal, en su grupo, se mantiene plano
  const CRANK = 0.17;
  const crank = new THREE.Group();
  crank.name = 'bikeCrank';
  crank.position.fromArray(bb);
  const arms = [];
  rod(arms, [-0.11, 0, 0], [0.11, 0, 0], 0.014, '#8d9299', 5);
  rod(arms, [0.11, 0, 0], [0.11, CRANK, 0], 0.013, '#8d9299', 5);
  rod(arms, [-0.11, 0, 0], [-0.11, -CRANK, 0], 0.013, '#8d9299', 5);
  part(arms, new THREE.TorusGeometry(0.08, 0.008, 4, 12), '#c4c8cc', [0.05, 0, 0], [0, Math.PI / 2, 0]);
  crank.add(meshOf(arms, glossy(), 'funBikeCrank'));
  for (const side of [1, -1]) {
    const pedal = new THREE.Group();
    pedal.name = side > 0 ? 'bikePedalL' : 'bikePedalR';
    pedal.position.set(side * 0.17, side * CRANK, 0);
    const box = [];
    part(box, new THREE.BoxGeometry(0.1, 0.022, 0.08), '#141414', [0, 0, 0]);
    pedal.add(meshOf(box, matte(), `${pedal.name}Mesh`));
    crank.add(pedal);
  }
  root.add(crank);

  const axis = new THREE.Vector3(headTop[0] - headLow[0], headTop[1] - headLow[1], headTop[2] - headLow[2]).normalize();
  root.userData.bike = {
    axis: [axis.x, axis.y, axis.z],
    // Puños del manillar en el espacio de bikeSteer (izquierda, +X; derecha, -X)
    grips: { left: [0.25 - headLow[0], barY - headLow[1], 0.28 - headLow[2]], right: [-0.25 - headLow[0], barY - headLow[1], 0.28 - headLow[2]] }
  };
  return root;
}

// ---------------------------------------------------------------------------------------------------------------
// De tela: campanas redondas de gajos (militar y de carga) y ala de celdas (táctica)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Campana redonda de gajos: cada gajo se abomba entre sus dos costuras y el borde ondula de costura a costura. Añade a
 * `cloth` la tela (un color por gajo, con banda en el borde) y a `lines` las cintas de las costuras y las cuerdas.
 * @param {THREE.BufferGeometry[]} cloth
 * @param {THREE.BufferGeometry[]} lines
 * @param {{ R: number, H: number, rimY: number, gores: number, gore: (g: number) => string, band: string, tape: string,
 *   line: string, vent?: number }} o R radio, H alto de la campana, rimY altura del borde sobre las manos
 */
function roundCanopy(cloth, lines, o) {
  const RINGS = 8;
  const SUB = 3;
  const vent = o.vent ?? 0.14;
  const t0 = Math.asin(vent / o.R);
  const t1 = (Math.PI / 2) * 1.1; // pasa un poco de la vertical: el borde se recoge hacia dentro
  const at = (g, i, j) => {
    const t = t0 + ((t1 - t0) * i) / RINGS;
    const f = j / SUB;
    const a = ((g + f) / o.gores) * Math.PI * 2;
    const low = i / RINGS;
    const r = o.R * Math.sin(t) * (1 + 0.075 * Math.sin(Math.PI * f) * low);
    const y = o.rimY + o.H * Math.cos(t) + 0.1 * Math.sin(Math.PI * f) * low * low * low;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  const dark = new THREE.Color();
  for (let g = 0; g < o.gores; g++) {
    const pos = [];
    const col = [];
    const idx = [];
    for (let i = 0; i <= RINGS; i++) {
      // Banda del borde en el último anillo; arriba, el color del gajo algo más oscuro hacia la chimenea
      _c.set(i === RINGS ? o.band : o.gore(g));
      if (i < RINGS) _c.lerp(dark.set('#000000'), 0.1 * (1 - i / RINGS));
      for (let j = 0; j <= SUB; j++) {
        pos.push(...at(g, i, j));
        col.push(_c.r, _c.g, _c.b);
      }
    }
    const W = SUB + 1;
    for (let i = 0; i < RINGS; i++) {
      for (let j = 0; j < SUB; j++) {
        const a = i * W + j;
        // (cara hacia fuera: el ángulo crece de +X a +Z)
        idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    cloth.push(geo.toNonIndexed());
    geo.dispose();
    // Cinta de la costura (sigue la campana) y su cuerda, a la mano de su lado
    for (let i = 0; i < RINGS; i++) rod(lines, at(g, i, 0), at(g, i + 1, 0), 0.011, o.tape, 4);
    const end = at(g, RINGS, 0);
    rod(lines, [end[0] < 0 ? -HAND_X : HAND_X, HAND_Y + 0.3, 0], end, 0.007, o.line, 4);
  }
  // Las cuerdas se juntan en dos bandas sobre las manos
  for (const side of [-1, 1]) rod(lines, [side * HAND_X, HAND_Y, 0], [side * HAND_X, HAND_Y + 0.3, 0], 0.014, o.tape, 5);
}

function buildMilitary() {
  const root = new THREE.Group();
  const cloth = [];
  const lines = [];
  roundCanopy(cloth, lines, {
    R: 1.74, H: 1.12, rimY: 2.0, gores: 16,
    gore: (g) => (g % 2 ? '#56622f' : '#49552a'),
    band: '#353e1f', tape: '#2f371b', line: '#d6cfb4'
  });
  root.add(meshOf(cloth, matte(), 'chuteMilitaryCloth'));
  root.add(meshOf(lines, matte(), 'chuteMilitaryLines'));
  root.userData.harnessRisers = true;
  return root;
}

function buildAirdrop() {
  const root = new THREE.Group();
  const cloth = [];
  const lines = [];
  // Campana de carga: gajos naranja y blanco, más alta y con la chimenea grande
  roundCanopy(cloth, lines, {
    R: 1.7, H: 1.3, rimY: 1.95, gores: 12, vent: 0.24,
    gore: (g) => (g % 2 ? '#ee6412' : '#f4efe4'),
    band: '#c2410c', tape: '#7c7f84', line: '#f1f5f9'
  });
  root.add(meshOf(cloth, matte(), 'chuteAirdropCloth'));
  root.add(meshOf(lines, matte(), 'chuteAirdropLines'));
  root.userData.harnessRisers = true;
  return root;
}

/** Perfil del ala (z hacia delante, y sobre la cuerda del ala): extradós e intradós, de la boca a la cola. */
const WING_TOP = [[0.7, -0.05], [0.56, 0.07], [0.3, 0.13], [0, 0.12], [-0.4, 0.06], [-0.76, -0.02]];
const WING_BOTTOM = [[0.63, -0.17], [0.5, -0.16], [0.3, -0.14], [0, -0.11], [-0.4, -0.07], [-0.76, -0.04]];

function buildTactical() {
  const root = new THREE.Group();
  const cloth = [];
  const lines = [];
  const CELLS = 9;
  const SPAN = 3.3;
  const TOP = 3.12;
  // Costilla k: su x y cuánto baja por el arco del ala
  const ribX = (k) => (k / CELLS - 0.5) * SPAN;
  const ribY = (k) => TOP - 0.42 * (2 * (k / CELLS) - 1) ** 2;
  const pos = [];
  const col = [];
  const tri = (a, b, c, color) => {
    _c.set(color);
    for (const p of [a, b, c]) {
      pos.push(p[0], p[1], p[2]);
      col.push(_c.r, _c.g, _c.b);
    }
  };
  const quad = (a, b, c, d, color) => {
    tri(a, b, c, color);
    tri(a, c, d, color);
  };
  for (let k = 0; k < CELLS; k++) {
    const x0 = ribX(k);
    const x1 = ribX(k + 1);
    const xm = (x0 + x1) / 2;
    const y0 = ribY(k);
    const y1 = ribY(k + 1);
    const ym = (y0 + y1) / 2;
    const mid = Math.abs(k - (CELLS - 1) / 2) <= 1;
    const color = mid ? '#6b7240' : k % 2 ? '#1c1e22' : '#26292e';
    for (let i = 0; i < WING_TOP.length - 1; i++) {
      const [za, da] = WING_TOP[i];
      const [zb, db] = WING_TOP[i + 1];
      // Extradós: la celda se abomba entre costillas (columna del medio más alta)
      const puff = 0.05 * Math.sin(Math.PI * (i + 0.5) / WING_TOP.length + 0.3);
      quad([x0, y0 + da, za], [xm, ym + da + puff, za], [xm, ym + db + puff, zb], [x0, y0 + db, zb], color);
      quad([xm, ym + da + puff, za], [x1, y1 + da, za], [x1, y1 + db, zb], [xm, ym + db + puff, zb], color);
      // Intradós, algo más oscuro
      const [zc, dc] = WING_BOTTOM[i];
      const [zd, dd] = WING_BOTTOM[i + 1];
      quad([x0, y0 + dc, zc], [x0, y0 + dd, zd], [x1, y1 + dd, zd], [x1, y1 + dc, zc], mid ? '#565c33' : '#16181b');
    }
  }
  // Costillas (se ven por la boca abierta de las celdas) y estabilizadores en las puntas
  for (let k = 0; k <= CELLS; k++) {
    const x = ribX(k);
    const y = ribY(k);
    for (let i = 0; i < WING_TOP.length - 1; i++) {
      quad([x, y + WING_TOP[i][1], WING_TOP[i][0]], [x, y + WING_TOP[i + 1][1], WING_TOP[i + 1][0]], [x, y + WING_BOTTOM[i + 1][1], WING_BOTTOM[i + 1][0]], [x, y + WING_BOTTOM[i][1], WING_BOTTOM[i][0]], '#0e0f11');
    }
    // Cuerdas: una fila delante y otra detrás, a la banda de su lado
    const hand = [x < 0 ? -HAND_X : HAND_X, HAND_Y + 0.3, 0];
    rod(lines, hand, [x, y + WING_BOTTOM[2][1], WING_BOTTOM[2][0]], 0.006, '#3a3d42', 4);
    rod(lines, hand, [x, y + WING_BOTTOM[4][1], WING_BOTTOM[4][0]], 0.006, '#3a3d42', 4);
  }
  for (const k of [0, CELLS]) {
    const x = ribX(k);
    const y = ribY(k);
    const out = k === 0 ? -0.1 : 0.1;
    tri([x, y - 0.15, 0.5], [x, y - 0.06, -0.6], [x + out, y - 0.62, 0.05], '#6b7240');
  }
  for (const side of [-1, 1]) rod(lines, [side * HAND_X, HAND_Y, 0], [side * HAND_X, HAND_Y + 0.3, 0], 0.014, '#1c1e22', 5);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.computeVertexNormals();
  cloth.push(geo);
  root.add(meshOf(cloth, matte(), 'chuteTacticalCloth'));
  root.add(meshOf(lines, matte(), 'chuteTacticalLines'));
  root.userData.harnessRisers = true;
  return root;
}

const BUILDERS = Object.freeze({
  parachute_military: buildMilitary,
  parachute_tactical: buildTactical,
  parachute_airdrop: buildAirdrop,
  parachute_trash: buildTrashBags,
  parachute_umbrella: buildUmbrella,
  parachute_balloons: buildBalloons,
  parachute_bicycle: buildBicycle
});

/** ¿Es uno de los paracaídas cómicos hechos por código? @param {unknown} id */
export function isFunParachute(id) {
  return typeof id === 'string' && PARACHUTE_FUN_STYLES.includes(id);
}

/** ¿Tiene modelo este id? (uno de tela o uno cómico) @param {unknown} id */
export function isParachuteStyle(id) {
  return typeof id === 'string' && (PARACHUTE_CLOTH_STYLES.includes(id) || PARACHUTE_FUN_STYLES.includes(id));
}

/**
 * Plantilla de un paracaídas (se clona por avatar; geometría y materiales compartidos). `userData.harnessRisers` dice
 * si lleva además las bandas del arnés (los de tela y el de bolsas).
 * @param {string} id
 * @returns {THREE.Group | null}
 */
export function buildParachuteTemplate(id) {
  const build = BUILDERS[id];
  if (!build) return null;
  const tpl = build();
  tpl.name = `${id}_template`;
  tpl.updateMatrixWorld(true);
  return tpl;
}
