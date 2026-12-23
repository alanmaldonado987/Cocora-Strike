// client/js/player/opticMount.js
// Dónde apoya cada mira en cada arma de primera persona (asiento) y las monturas de las armas que no traen riel.
//
// Espacio del montaje (el ancla fp_pack_mount de fpPackRig.js, o el punto de montaje medido de nuestro modelo en
// viewmodel.js): metros, origen en el punto de montaje medido (centro del riel, o el de PACK_VIEW.mount sobre el cajón),
// +Z hacia la boca, +Y arriba del arma y +X a la IZQUIERDA del tirador (arriba × adelante, como las anclas del pack).
//
// Asiento (OPTIC_SEATS, por pack o por variante de nuestro modelo):
//  - lift: altura de la base de la mira sobre el punto de montaje: el lomo del riel de la montura (con riel propio, 0:
//    el punto medido ya está en su lomo). test/fpPackOptics.test.js lo comprueba con rayos contra la malla del pack.
//  - back: hasta dónde puede sobresalir la mira hacia atrás (m desde el centro): las largas (nocturna, 4x) se adelantan
//    lo justo. En el M4 del pack la cámara está a 15 cm del alza y la nocturna, centrada, dejaba el ocular a 12 cm del
//    ojo: tapaba media pantalla en cadera. at: adelanto mínimo de todas las miras (negativo = detrás del punto de
//    montaje: la escopeta, sobre el cajón y no sobre la banda del cañón).
//  - rail: tramo del riel propio [z0, z1] y su lomo (top = lift) donde cabe la abrazadera; con montura, el de la montura.
//  - mount: montura que se pone con una mira (OPTIC_MOUNTS) o null si el arma ya trae riel.
//  - node: nodo del pack del que cuelga la mira (la pistola: la corredera, que retrocede al disparar).
//  - foldIron: el arma pliega (oculta) su alza fija con una óptica (M4 del pack: el alza va fundida en su malla).
//  - base: altura de la montura sobre el punto de montaje medido (nuestros modelos, IRON_LINES.rail: donde el lomo real
//    del arma bajo la abrazadera queda por encima del riel medido; seatBase). La mira sube lo mismo (opticSeat.lift).
//
// Monturas (OPTIC_MOUNTS): geometría por código, una malla por montura (una draw call), pocas decenas de cajas y un riel
// Picatinny real (ironSights.railGeometry), con el lomo del riel a la altura del asiento y la base metida unos
// milímetros en el arma (sin hueco aunque el lomo del arma sea curvo o inclinado). Medidas tomadas con el arnés
// (rayos contra la malla del pack en reposo, en el espacio del montaje): `surface` = lo más bajo del arma bajo la
// montura que la base debe alcanzar.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { railGeometry } from './ironSights.js';

/** Media abrazadera más larga de las miras (la 4x y la nocturna: 7-7.5 cm): lo que tiene que caber en el riel. */
export const MOUNT_CLAMP_HALF = 0.035;

/**
 * Monturas por código (espacio del montaje). Cajas [cx, cy, cz, ancho, alto, largo] y cilindros [cx, cy, cz, radio,
 * largo, eje 'x' | 'z'].
 */
export const OPTIC_MOUNTS = Object.freeze({
  // AKM (pack): montura lateral como las de los AK reales (el AK trae un riel lateral remachado en el costado izquierdo
  // del cajón, sobre el cargador). Placa vertical por fuera del costado izquierdo (a 1 mm de él: el cajón mide ±2 cm a
  // 3-5 cm bajo la tapa) con su palanca de apriete, brazo por encima del costado y riel Picatinny sobre la tapa del
  // cajón (la tapa queda a 1.1-1.2 cm bajo la base de la mira; el riel se queda a 1 mm de ella y no la toca, así la tapa
  // se puede quitar como en uno real). El riel cubre la mira centrada y la nocturna adelantada.
  ak_side: Object.freeze({
    rail: Object.freeze({ z0: -0.055, z1: 0.095, top: 0 }),
    surface: -0.048,
    boxes: Object.freeze([
      // Cubierta bajo el riel (más ancha que él)
      [0, -0.0099, 0.02, 0.026, 0.0012, 0.15],
      // Brazo sobre el costado izquierdo (por encima de la curva de la tapa)
      [0.0205, -0.0128, -0.005, 0.021, 0.0068, 0.05],
      // Placa lateral hasta el riel lateral del cajón
      [0.0255, -0.0306, -0.005, 0.008, 0.0428, 0.085],
      // Riel lateral del cajón (asoma por delante y por detrás de la placa)
      [0.0205, -0.042, -0.005, 0.0025, 0.012, 0.105],
      // Palanca de apriete tumbada a lo largo de la placa
      [0.0318, -0.041, -0.012, 0.0045, 0.009, 0.05]
    ]),
    cyls: Object.freeze([
      // Eje de la palanca y dos tornillos de la placa
      [0.0335, -0.041, 0.016, 0.006, 0.007, 'x'],
      [0.0297, -0.022, -0.034, 0.0028, 0.0018, 'x'],
      [0.0297, -0.022, 0.024, 0.0028, 0.0018, 'x']
    ])
  }),
  // Escopeta (pack): riel atornillado sobre el lomo del cajón, por detrás del punto de montaje (el frente del cajón,
  // donde empieza la banda del cañón: el lomo del cajón queda 2.5-3.5 mm por debajo), sobre una base más ancha que el
  // riel metida en el lomo
  shotgun_rail: Object.freeze({
    rail: Object.freeze({ z0: -0.1, z1: 0, top: 0.0068 }),
    surface: -0.006,
    boxes: Object.freeze([[0, -0.0039, -0.05, 0.024, 0.0046, 0.1]]),
    cyls: Object.freeze([
      [0.0122, -0.0039, -0.082, 0.0022, 0.0015, 'x'],
      [0.0122, -0.0039, -0.018, 0.0022, 0.0015, 'x']
    ])
  }),
  // Subfusil (pack): riel corto atornillado sobre el lomo plano del cajón (en el centro del montaje asoma un tornillo de
  // 4 mm donde la abrazadera se hundía; el lomo baja 3 mm de atrás hacia delante): base metida en el lomo
  smg_rail: Object.freeze({
    rail: Object.freeze({ z0: -0.06, z1: 0.06, top: 0.0085 }),
    surface: -0.0035,
    boxes: Object.freeze([[0, -0.002, 0, 0.024, 0.003, 0.12]]),
    cyls: Object.freeze([
      [0.0122, -0.002, -0.045, 0.0022, 0.0015, 'x'],
      [0.0122, -0.002, 0.045, 0.0022, 0.0015, 'x']
    ])
  }),
  // Revólver (pack): base de riel sobre la banda del cañón (lomo de la banda 6-8 mm bajo el punto de montaje)
  revolver_rail: Object.freeze({
    rail: Object.freeze({ z0: -0.04, z1: 0.04, top: 0.0035 }),
    surface: -0.0095,
    boxes: Object.freeze([[0, -0.0075, 0, 0.014, 0.0045, 0.08]]),
    cyls: Object.freeze([])
  }),
  // Pistola (pack): placa de adaptación con riel corto sobre la corredera (la corredera queda 0-5 mm bajo la mira);
  // cuelga de la corredera y retrocede con ella al disparar
  slide_plate: Object.freeze({
    rail: Object.freeze({ z0: -0.035, z1: 0.035, top: 0.0025 }),
    surface: -0.0045,
    boxes: Object.freeze([[0, -0.0045, 0, 0.018, 0.004, 0.07]]),
    cyls: Object.freeze([])
  }),
  // M249 (nuestro modelo, glb:m249): riel de la tapa de alimentación (la tapa baja 2.3 cm de atrás hacia delante bajo
  // la abrazadera: la mira quedaba hundida detrás y flotando delante)
  feed_rail: Object.freeze({
    rail: Object.freeze({ z0: -0.07, z1: 0.07, top: 0.0135 }),
    surface: -0.016,
    boxes: Object.freeze([[0, -0.0035, 0, 0.02, 0.025, 0.14]]),
    cyls: Object.freeze([])
  })
});

/**
 * Asientos por pack (ranura) o variante de nuestro modelo. Sin entrada: en el centro del riel medido, como siempre.
 * @type {Readonly<Record<string, Readonly<{ lift: number, base?: number, back: number, at?: number, mount: string | null, rail?: { z0: number, z1: number, top: number }, node?: string, foldIron?: { mesh: string, box: readonly number[], margin: number } }>>>}
 */
export const OPTIC_SEATS = Object.freeze({
  // M4 (pack): riel del cajón superior (12 cm, packs.json rail; delante el guardamanos es 1.5 cm más alto). Su lomo tiene
  // un canal central 2 mm más bajo: la abrazadera apoya en los bordes, a la altura medida. El alza fija (en la malla) se
  // oculta con una óptica
  // foldIron: malla, caja del alza en el espacio del rig en reposo [x0, y0, z0, x1, y1, z1] (el alza asoma en z
  // -0.168..-0.112 por encima del lomo del riel, y -0.0386, entre x 0.039 y 0.084) y margen: sus piezas (9 componentes
  // de la malla, con las mordazas hasta y -0.045) caben en la caja ampliada; el cajón y el riel, no (foldedIndex)
  assault_rifle: Object.freeze({
    lift: 0,
    back: 0.059,
    mount: null,
    rail: Object.freeze({ z0: -0.059, z1: 0.059, top: 0 }),
    foldIron: Object.freeze({ mesh: 'Main_M4_D_0', box: Object.freeze([0.035, -0.0375, -0.172, 0.09, 0.05, -0.108]), margin: 0.01 })
  }),
  // AKM (pack): sin riel; montura lateral (la base de la mira donde estaba: el apuntado no cambia)
  rifle: Object.freeze({ lift: OPTIC_MOUNTS.ak_side.rail.top, back: 0.07, mount: 'ak_side' }),
  // Subfusil (pack): lomo plano del cajón con un tornillo en el centro: riel corto atornillado encima
  smg: Object.freeze({ lift: OPTIC_MOUNTS.smg_rail.rail.top, back: 0.06, mount: 'smg_rail' }),
  // Escopeta (pack): el punto de montaje es el frente del lomo del cajón; la mira, 5 cm por detrás (sobre el cajón)
  shotgun: Object.freeze({ lift: OPTIC_MOUNTS.shotgun_rail.rail.top, back: 0.2, at: -0.05, mount: 'shotgun_rail' }),
  revolver: Object.freeze({ lift: OPTIC_MOUNTS.revolver_rail.rail.top, back: 0.04, mount: 'revolver_rail' }),
  pistol: Object.freeze({ lift: OPTIC_MOUNTS.slide_plate.rail.top, back: 0.04, mount: 'slide_plate', node: 'slide' }),
  // M249 (nuestro modelo): el alza (aro y base) se oculta con óptica (IRON_LINES.hideWithOptic)
  'glb:m249': Object.freeze({ lift: OPTIC_MOUNTS.feed_rail.rail.top, back: 0.07, mount: 'feed_rail' }),
  // Nuestros modelos en el suelo (loot.js) y en mano si el pack no cargó (tarea 7; medidos con rayos en el arnés):
  // AK-47: la tapa del cajón sube hasta 1 cm por encima del riel medido (0.112) bajo la abrazadera (la mira se hundía
  // detrás y flotaba delante): la montura lateral del AKM, con su riel 1.05 cm más arriba; su placa queda a 1.5 mm del
  // costado izquierdo del cajón (±2 cm, como el del pack)
  'glb:ak47': Object.freeze({ lift: OPTIC_MOUNTS.ak_side.rail.top, base: 0.0105, back: 0.07, mount: 'ak_side' }),
  // Escopeta 870: el lomo del cajón está 4.7 mm sobre el riel medido (0.105: la mira se hundía); riel atornillado como
  // la del pack, con la mira 5 cm por detrás del punto de montaje (sobre el cajón)
  'glb:shotgun_870': Object.freeze({ lift: OPTIC_MOUNTS.shotgun_rail.rail.top, base: 0.0047, back: 0.2, at: -0.05, mount: 'shotgun_rail' })
});

const NO_SEAT = Object.freeze({ lift: 0, back: Infinity, mount: null });

/**
 * Escala de la mira según el arma que la lleva. Las miras se modelan a tamaño real, pero en primera persona, a medio
 * brazo de la cara, una de 6 cm sobre la corredera de una pistola se veía más grande que el arma. Por arma (ranura) y,
 * para las ópticas largas, un retoque por mira. El ojo al apuntar sale de las medidas ya escaladas (below, rear,
 * piggyY): la distancia del ojo (relief) no cambia.
 */
export const OPTIC_SCALE = Object.freeze({
  pistol: 0.55,
  revolver: 0.58,
  smg: 0.82,
  shotgun: 0.82,
  assault_rifle: 0.9,
  rifle: 0.9,
  lmg_m60: 0.9,
  burst_rifle: 0.9,
  battle_rifle: 0.9,
  drum_shotgun: 0.85
});
/** Retoque por mira (las de carcasa grande); se multiplica por el del arma. */
export const OPTIC_SIGHT_SCALE = Object.freeze({ holo: 0.92, x3: 0.92, x4: 0.86, night: 0.92 });

/** Escala de una mira en un arma (1 si no hay entrada). */
export function opticScale(weaponId, sightId) {
  return (OPTIC_SCALE[weaponId] ?? 1) * (OPTIC_SIGHT_SCALE[sightId] ?? 1);
}

/**
 * Achica una mira ya creada para el arma que la lleva: su escala y sus medidas (userData.below/rear/front/piggyY, que
 * usan el asiento y el apuntado). Devuelve el factor.
 * @param {{ scale: { multiplyScalar(k: number): unknown }, userData: Record<string, any> }} obj
 */
export function scaleOpticForWeapon(obj, weaponId, sightId) {
  const f = opticScale(weaponId, sightId);
  if (f === 1 || !obj) return 1;
  obj.scale.multiplyScalar(f);
  const ud = obj.userData;
  for (const k of ['below', 'rear', 'front', 'piggyY']) if (typeof ud[k] === 'number') ud[k] *= f;
  ud.opticScale = f;
  return f;
}

/**
 * Altura de la montura (y de todo el asiento) sobre el punto de montaje medido (OPTIC_SEATS.base; 0 si no hay).
 * @param {string} key ranura del pack o variante de nuestro modelo
 */
export function seatBase(key) {
  return OPTIC_SEATS[key]?.base ?? 0;
}

/**
 * Asiento de una mira: adelanto (along, m hacia la boca desde el punto de montaje), altura de su base (lift, con la
 * base del asiento) y montura.
 * @param {string} key ranura del pack o variante de nuestro modelo
 * @param {number} rear cuánto sobresale la mira hacia atrás desde su centro (userData.rear de opticModels.js)
 * @returns {{ along: number, lift: number, mount: string | null }}
 */
export function opticSeat(key, rear) {
  const s = OPTIC_SEATS[key] || NO_SEAT;
  return { along: Math.max(s.at ?? 0, rear - s.back), lift: s.lift + (s.base ?? 0), mount: s.mount };
}

// ---------- geometría (una vez por montura, compartida) ----------
const _geo = new Map();
let _mat = null;
/** Acero pavonado negro mate (como el de las monturas de verdad); en mano pasa a material de primera persona. */
function mountMaterial() {
  _mat ??= new THREE.MeshStandardMaterial({ color: '#2a2c2f', roughness: 0.5, metalness: 0.6, name: 'optic_mount' });
  return _mat;
}

function mountGeometry(kind) {
  if (_geo.has(kind)) return _geo.get(kind);
  const spec = OPTIC_MOUNTS[kind];
  if (!spec) return null;
  const parts = [];
  const { z0, z1, top } = spec.rail;
  const rail = railGeometry(z1 - z0).clone();
  rail.translate(0, top, (z0 + z1) / 2);
  parts.push(rail);
  for (const [cx, cy, cz, sx, sy, sz] of spec.boxes) {
    parts.push(new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz).toNonIndexed());
  }
  for (const [cx, cy, cz, r, len, axis] of spec.cyls) {
    const c = new THREE.CylinderGeometry(r, r, len, 10);
    if (axis === 'x') c.rotateZ(Math.PI / 2);
    else if (axis === 'z') c.rotateX(Math.PI / 2);
    parts.push(c.translate(cx, cy, cz).toNonIndexed());
  }
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  _geo.set(kind, g);
  return g;
}

/**
 * Montura lista para colgar del punto de montaje (origen del espacio del montaje). Geometría y material compartidos
 * (no se liberan con el arma). null si no existe.
 * @param {string} kind clave de OPTIC_MOUNTS
 * @returns {THREE.Mesh | null}
 */
export function createOpticMount(kind) {
  const g = mountGeometry(kind);
  if (!g) return null;
  const m = new THREE.Mesh(g, mountMaterial());
  m.name = `optic_mount_${kind}`;
  m.castShadow = false;
  m.receiveShadow = false;
  // Las miras (isOptic) pasan a material de primera persona como accesorio, con el entorno del arma en mano
  m.userData.isOptic = true;
  m.userData.isOpticMount = true;
  return m;
}

/**
 * Índice de una malla sin las piezas de una caja (el alza fija que se pliega con una óptica, OPTIC_SEATS.foldIron).
 * Pieza = componente conexa de la malla (triángulos unidos por vértices, soldados por posición a 0.1 mm: las costuras
 * del UV parten los vértices). Se quita una pieza si cabe entera en la caja ampliada `margin`, su centro (x, z) cae en la
 * caja y asoma por encima de su suelo (y0) o le falta como mucho 1.5 mm: así se van el alza, sus mordazas y su tornillo
 * enteros (sin astillas) y nunca un triángulo del cajón o del riel, que son piezas más grandes que la caja.
 * @param {ArrayLike<number>} P posiciones [x, y, z, ...] en el espacio de la caja (el del rig en reposo)
 * @param {ArrayLike<number>} index índice de triángulos
 * @param {readonly number[]} box [x0, y0, z0, x1, y1, z1]
 * @param {number} margin m
 * @returns {number[]} el índice que se queda
 */
export function foldedIndex(P, index, box, margin) {
  const n = P.length / 3;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const join = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[a] = b;
  };
  const weld = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P[i * 3] * 1e4)},${Math.round(P[i * 3 + 1] * 1e4)},${Math.round(P[i * 3 + 2] * 1e4)}`;
    const j = weld.get(k);
    if (j === undefined) weld.set(k, i);
    else join(i, j);
  }
  for (let t = 0; t < index.length; t += 3) {
    join(index[t], index[t + 1]);
    join(index[t], index[t + 2]);
  }
  // Caja de cada pieza
  const lo = new Map();
  const hi = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    let a = lo.get(r);
    let b = hi.get(r);
    if (!a) {
      a = [Infinity, Infinity, Infinity];
      b = [-Infinity, -Infinity, -Infinity];
      lo.set(r, a);
      hi.set(r, b);
    }
    for (let k = 0; k < 3; k++) {
      a[k] = Math.min(a[k], P[i * 3 + k]);
      b[k] = Math.max(b[k], P[i * 3 + k]);
    }
  }
  const gone = new Set();
  for (const [r, a] of lo) {
    const b = hi.get(r);
    const inside = a[0] > box[0] - margin && a[1] > box[1] - margin && a[2] > box[2] - margin && b[0] < box[3] + margin && b[1] < box[4] + margin && b[2] < box[5] + margin;
    const cx = (a[0] + b[0]) / 2;
    const cz = (a[2] + b[2]) / 2;
    if (inside && cx > box[0] && cx < box[3] && cz > box[2] && cz < box[5] && b[1] > box[1] - 0.0015) gone.add(r);
  }
  const keep = [];
  for (let t = 0; t < index.length; t += 3) if (!gone.has(find(index[t]))) keep.push(index[t], index[t + 1], index[t + 2]);
  return keep;
}
