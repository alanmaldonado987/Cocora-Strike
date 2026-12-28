// shared/fruitTrees.js
// Árboles con fruta del Gran Malecón: los de uva de playa (Coccoloba uvifera, el árbol de la orilla del Caribe) que hay
// entre los manglares del río (variante 2 de maleconTrees). Cada uno da hasta FRUIT_TREE.maxFruits racimos que se
// agarran con la tecla de interactuar y curan FRUIT_TREE.heal de vida; vuelven a crecer cada regrowSec. Como los demás
// árboles del malecón, se derriba con el machete, el cuchillo, balas o explosivos, y derribado ya no da fruta.
// Lo mismo en el servidor (quién come y cuándo vuelve a crecer) y en el cliente (dónde se dibujan los racimos).
// @ts-check

import { dcos, dsin } from './detMath.js';

export const FRUIT_TREE = Object.freeze({
  /** Racimos por árbol */
  maxFruits: 3,
  /** Segundos para que vuelva a crecer un racimo */
  regrowSec: 45,
  /** Vida que cura cada racimo */
  heal: 15,
  /** Alcance (m) desde el borde del tronco hasta quien lo agarra */
  reach: 2.4
});

/** ¿Este árbol del malecón da fruta? (los de uva de playa: manglar, variante 2) */
export function isFruitTree(tree) {
  return Boolean(tree) && tree.kind === 'mangrove' && tree.variant === 2;
}

/** Escala del árbol como se dibuja (la del modelo, acotada como en el cliente). */
function drawnScale(tree) {
  return Math.max(0.75, Math.min(1.55, tree.scale || 1));
}

/**
 * Dónde cuelga cada racimo respecto a la base del árbol (m, mundo): alrededor del tronco, en las ramas bajas de la copa
 * (al alcance de la mano), cada árbol girado distinto.
 * @param {{ id: number, scale?: number }} tree
 * @returns {Array<{ dx: number, dy: number, dz: number }>}
 */
export function fruitClusterOffsets(tree) {
  const s = drawnScale(tree);
  const out = [];
  for (let k = 0; k < FRUIT_TREE.maxFruits; k++) {
    const a = tree.id * 2.399 + k * ((Math.PI * 2) / FRUIT_TREE.maxFruits);
    const r = 0.75 * s + 0.15 * k;
    out.push({ dx: dcos(a) * r, dy: 1.7 + 0.25 * k + 0.2 * (s - 1), dz: dsin(a) * r });
  }
  return out;
}

/** ¿Alcanza (px, py, pz) a agarrar fruta de este árbol? */
export function fruitReachable(tree, px, py, pz) {
  const s = drawnScale(tree);
  const d = Math.hypot(px - tree.x, pz - tree.z);
  return d <= FRUIT_TREE.reach + 0.75 * s + 0.3 && Math.abs(py - (tree.y ?? py)) < 2.6;
}
