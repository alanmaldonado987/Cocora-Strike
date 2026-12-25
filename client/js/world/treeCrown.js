// client/js/world/treeCrown.js
// Versión lejana de los árboles con hojas de tarjeta (selva y niebla, tools/build_jungle_leaves.mjs). El simplificador
// (thinGeometry) borra las tarjetas porque son piezas sueltas y el árbol quedaba pelado: aquí solo se simplifica la madera
// y de la copa se deja una de cada `every` tarjetas, agrandadas para que siga tupida.
import * as THREE from 'three';
import { markSharedCocoraResource } from './cocoraAssets.js';
import { thinGeometry } from '../player/avatarLod.js';

/** Índices de una tarjeta: dos triángulos por cada cara, sobre 4 vértices propios. */
const CARD = 12;
/** @type {WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>} */
const _far = new WeakMap();

/** ¿El triángulo que empieza en `t` es de hoja? Las hojas usan la mitad de abajo del atlas (v > 0,5). */
const isLeaf = (uv, ix, t) => uv.getY(ix[t]) > 0.5 && uv.getY(ix[t + 1]) > 0.5 && uv.getY(ix[t + 2]) > 0.5;

/** Parte los triángulos en madera y hojas. @param {THREE.BufferGeometry} geo */
export function splitCrown(geo) {
  const ix = geo.index?.array;
  const uv = geo.attributes.uv;
  const wood = [];
  const leaves = [];
  if (ix && uv) for (let t = 0; t < ix.length; t += 3) (isLeaf(uv, ix, t) ? leaves : wood).push(ix[t], ix[t + 1], ix[t + 2]);
  return { wood, leaves };
}

/**
 * @param {THREE.BufferGeometry} geo árbol entero
 * @param {{ wood: number, every: number, error?: number }} o wood: parte de los triángulos de madera que queda
 * @returns {THREE.BufferGeometry | null} null si el modelo no tiene hojas de tarjeta
 */
export function farTree(geo, { wood, every, error = 0.12 }) {
  const key = `${wood}/${every}/${error}`;
  let made = _far.get(geo);
  if (!made) _far.set(geo, (made = new Map()));
  if (made.has(key)) return made.get(key);
  const parts = splitCrown(geo);
  if (parts.leaves.length < CARD || parts.leaves.length % CARD) return null;

  const trunk = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geo.attributes)) trunk.setAttribute(name, a);
  trunk.setIndex(parts.wood);
  const woodIndex = (thinGeometry(trunk, wood, 'uv', error) ?? trunk).index.array;

  const src = Object.entries(geo.attributes);
  const out = src.map(() => []);
  const index = [];
  const moved = new Map();
  const add = (i) => {
    src.forEach(([, a], k) => { for (let c = 0; c < a.itemSize; c++) out[k].push(a.getComponent(i, c)); });
    return out[0].length / src[0][1].itemSize - 1;
  };
  for (const i of woodIndex) {
    if (!moved.has(i)) moved.set(i, add(i));
    index.push(moved.get(i));
  }
  const P = src.findIndex(([name]) => name === 'position');
  // (con la raíz cuadrada cubriría lo mismo, pero la copa salía más ancha que la de cerca y se notaba el cambio)
  const grow = every ** 0.35;
  for (let c = 0; c * CARD < parts.leaves.length; c++) {
    if (c % every) continue;
    const card = parts.leaves.slice(c * CARD, (c + 1) * CARD);
    const ids = [...new Set(card)];
    const at = new Map(ids.map((i) => [i, add(i)]));
    // agrandada desde su centro
    const p = out[P];
    for (let k = 0; k < 3; k++) {
      const mid = ids.reduce((s, i) => s + p[at.get(i) * 3 + k], 0) / ids.length;
      for (const i of ids) p[at.get(i) * 3 + k] = mid + (p[at.get(i) * 3 + k] - mid) * grow;
    }
    for (const i of card) index.push(at.get(i));
  }
  const g = new THREE.BufferGeometry();
  src.forEach(([name, a], k) => g.setAttribute(name, new THREE.Float32BufferAttribute(out[k], a.itemSize)));
  g.setIndex(index);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.name = `${geo.name || 'arbol'}_lejos`;
  markSharedCocoraResource(g); // como el modelo entero: no se libera con un mapa
  made.set(key, g);
  return g;
}
