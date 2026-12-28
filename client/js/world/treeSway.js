// client/js/world/treeSway.js
// Cómo mueve el viento cada árbol del Valle (unityNature.js). Antes el árbol entero se inclinaba como un bloque, con el
// tronco incluido, en proporción a la altura. Aquí cada vértice lleva dos pesos (atributo `aSway`):
//  - x, hoja (0..1): cuánto tiembla por su cuenta, con su propia fase. Las hojas, 1; el tronco y las ramas, 0.
//  - y, flexión (m): cuánto se dobla el árbol ahí con la racha, medido como la «altura» que antes multiplicaba al vaivén.
//    Crece con el cuadrado de la altura desde donde el tronco empieza a ceder: la base no se mueve.
// Cada especie dice qué es hoja (las tarjetas del atlas en los árboles de selva y de niebla; la copa y lo que se aleja del
// eje en las palmas) y cuánto cede su tronco: el de un árbol grueso, casi nada y solo arriba; el de una palma o una guadua,
// entero y desde abajo. Lógica pura (sin three): se prueba en Node. El sombreador está en materials.js.

/**
 * Por especie (claves de UNITY_NATURE):
 *  - atlas: las hojas son las tarjetas que usan la mitad de abajo de la textura (v > 0,5; tools/build_jungle_leaves.mjs).
 *  - crown: parte de la altura (0..1) donde empieza el follaje; trunkR: radio del tronco, en alturas del árbol (lo que
 *    está a menos de eso del eje es tronco; a tres veces, ya es hoja del todo).
 *  - leaf: peso de las hojas (1 = todo el temblor).
 *  - bendFrom: parte de la altura desde la que el tronco cede; bendKeep: en la punta, parte del vaivén de antes que queda.
 */
export const TREE_SWAY = Object.freeze({
  // Palma de cera: tronco muy fino hasta el 60 % y un penacho arriba. El tronco cimbrea entero
  waxPalms: Object.freeze({ crown: 0.6, trunkR: 0.04, leaf: 1, bendFrom: 0, bendKeep: 0.5 }),
  junglePalms: Object.freeze({ crown: 0.74, trunkR: 0.06, leaf: 1, bendFrom: 0.1, bendKeep: 0.5 }),
  // Árboles de tronco grueso: el tronco quieto; arriba la copa cede un poco
  cloudTrees: Object.freeze({ atlas: true, leaf: 1, bendFrom: 0.4, bendKeep: 0.22 }),
  jungleTrees: Object.freeze({ atlas: true, leaf: 1, bendFrom: 0.45, bendKeep: 0.22 }),
  // Guadua: las cañas se doblan enteras desde el pie y las hojas, que salen a todo lo alto, tiemblan
  guadua: Object.freeze({ crown: 0.3, trunkR: 0, leaf: 0.6, bendFrom: 0, bendKeep: 0.85 }),
  // Plátano: hojas grandes desde abajo alrededor de un tallo corto
  plantains: Object.freeze({ crown: 0.12, trunkR: 0.05, leaf: 1, bendFrom: 0.15, bendKeep: 0.45 })
});

const smoothstep = (a, b, x) => {
  if (b <= a) return x >= b ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Pesos del viento de un vértice.
 * @param {(typeof TREE_SWAY)[keyof typeof TREE_SWAY]} spec
 * @param {number} x posición en el marco del árbol (m; el eje del tronco en x = z = 0, la base en y = 0)
 * @param {number} y
 * @param {number} z
 * @param {number} v coordenada v de la textura
 * @param {number} height alto del árbol (m)
 * @param {[number, number]} out [hoja, flexión]
 */
export function swayWeights(spec, x, y, z, v, height, out) {
  const H = Math.max(height, 1e-6);
  const h = Math.min(1, Math.max(0, y / H));
  let leaf;
  if (spec.atlas) leaf = v > 0.5 ? 1 : 0;
  else {
    const r = Math.hypot(x, z) / H;
    const far = spec.trunkR > 0 ? smoothstep(spec.trunkR, spec.trunkR * 3, r) : 1;
    leaf = smoothstep(spec.crown - 0.06, spec.crown + 0.06, h) * far;
  }
  const t = Math.max(0, (h - spec.bendFrom) / Math.max(1e-6, 1 - spec.bendFrom));
  out[0] = leaf * spec.leaf;
  out[1] = spec.bendKeep * H * t * t;
  return out;
}

/**
 * Los pesos de todos los vértices, listos para el atributo `aSway` (2 valores por vértice).
 * @param {{ count: number, getX(i: number): number, getY(i: number): number, getZ(i: number): number }} position
 * @param {{ getY(i: number): number } | null | undefined} uv
 * @param {(typeof TREE_SWAY)[keyof typeof TREE_SWAY]} spec
 * @param {number} height alto del árbol entero (m): el de la versión lejana es el mismo
 * @returns {Float32Array}
 */
export function bakeSwayWeights(position, uv, spec, height) {
  const out = new Float32Array(position.count * 2);
  /** @type {[number, number]} */
  const w = [0, 0];
  for (let i = 0; i < position.count; i++) {
    swayWeights(spec, position.getX(i), position.getY(i), position.getZ(i), uv ? uv.getY(i) : 0, height, w);
    out[i * 2] = w[0];
    out[i * 2 + 1] = w[1];
  }
  return out;
}
