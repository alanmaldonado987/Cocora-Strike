// shared/map/scenarios/puebloProps.js
// Objetos del Pueblo atómico que no vienen del kit de casas: patios, aceras, vehículos quietos y torres de vigilancia. Aquí van su
// sitio y sus cajas de choque (servidor y cliente); el dibujo se hace en código en client/js/world/puebloModels.js.
// La distribución es fija, como la del pueblo. Giran solo en pasos de 90° (las cajas siguen alineadas).
// @ts-check

import { placeBoxes } from './scenarioBase.js';

/** Cajas de choque [x0, y0, z0, x1, y1, z1] de cada objeto (m, base en y = 0, centrado). Lo que falta no choca. */
export const PUEBLO_PROP_BOXES = Object.freeze({
  // Mesa de picnic: cobertura agachado
  picnic: [[-0.95, 0, -0.8, 0.95, 0.78, 0.8]],
  // Cajas de madera: una de 1 m y dos apiladas de 0,8 m
  crates: [[-1.05, 0, -0.5, -0.05, 1, 0.5], [0.05, 0, -0.4, 0.85, 1.6, 0.4]],
  // Tendedero: solo los dos postes (la ropa no para balas ni gente)
  clothesline: [[-2.08, 0, -0.07, -1.94, 2.1, 0.07], [1.94, 0, -0.07, 2.08, 2.1, 0.07]],
  lamp: [[-0.12, 0, -0.12, 0.12, 5.4, 0.12]],
  hydrant: [[-0.2, 0, -0.2, 0.2, 0.85, 0.2]],
  mailbox: [[-0.14, 0, -0.26, 0.14, 1.2, 0.26]],
  // Autobús escolar (largo en X, trompa hacia +X) y sedán
  bus: [[-5.1, 0, -1.25, 3.5, 3, 1.25], [3.5, 0, -1.1, 5.1, 1.75, 1.1]],
  sedan: [[-2.65, 0, -0.95, 2.65, 0.98, 0.95], [-1.35, 0.98, -0.8, 0.95, 1.55, 0.8]],
  // Torre de vigilancia: las cuatro patas y la caseta (queda fuera de la reja: solo para las balas)
  tower: [
    [-1.75, 0, -1.75, -1.4, 6.4, -1.4], [1.4, 0, -1.75, 1.75, 6.4, -1.4], [-1.75, 0, 1.4, -1.4, 6.4, 1.75], [1.4, 0, 1.4, 1.75, 6.4, 1.75],
    [-1.8, 6.4, -1.8, 1.8, 7.5, 1.8]
  ]
});

/** Distancia del centro de una torre al centro del mapa: justo por fuera de la reja (80 m). */
export const TOWER_AT = 82.6;

/**
 * @param {{ patios: { x: number, z: number, front: number }[], houses: { x: number, z: number, front: number }[], streetZ: number, walkOut: number }} town
 *   front: hacia qué lado (±Z) queda la calle; walkOut: del centro de la calle a la orilla de fuera de la acera
 * @returns {{ kind: string, x: number, z: number, yaw: number, v: number }[]} v: variante del dibujo
 */
export function puebloProps({ patios, houses, streetZ, walkOut }) {
  /** @type {{ kind: string, x: number, z: number, yaw: number, v: number }[]} */
  const out = [];
  const add = (kind, x, z, yaw = 0, v = 0) => out.push({ kind, x, z, yaw, v });
  // Patios: mesa o cajas dentro de la cerca, lejos del árbol y la matera, y el tendedero en el jardín de atrás
  patios.forEach(({ x, z, front }, i) => {
    if (i % 3 === 2) add('crates', x - 2.6, z + front * 1.9, front > 0 ? 0 : Math.PI, i);
    else add('picnic', x - 2.6, z + front * 1.7, i % 2 ? Math.PI / 2 : 0, i);
    add('clothesline', x + 1.5, z - front * 6.6, 0, i);
  });
  // Aceras: postes de luz entre los lotes, hidrantes rojos y un buzón junto al camino de una casa de cada dos
  for (const s of [-1, 1]) {
    for (const x of [-66, -18, 30, 72]) add('lamp', x, s * (streetZ + walkOut - 0.5), s > 0 ? Math.PI : 0);
    for (const x of [-42, 6, 54]) add('lamp', x, s * (streetZ - walkOut + 0.5), s > 0 ? 0 : Math.PI);
    add('hydrant', -50.5 * s, s * (streetZ + walkOut - 0.45));
    add('hydrant', 45.5 * s, s * (streetZ - walkOut + 0.45));
  }
  houses.forEach(({ x, z, front }, i) => {
    if (i % 2 === 0) add('mailbox', x - 1.9, z + front * (Math.abs(Math.abs(z) - streetZ) - walkOut + 0.35), front > 0 ? 0 : Math.PI, i);
  });
  // Uno por lado, a la misma distancia de cada base
  add('bus', -43, -58.5);
  add('sedan', 43, 58.5, Math.PI);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add('tower', sx * TOWER_AT, sz * TOWER_AT);
  return out;
}

/** Cajas de un objeto en su sitio, sobre el suelo `y`. */
export const propBoxes = (p, y = 0) =>
  placeBoxes(PUEBLO_PROP_BOXES[p.kind] ?? [], p.x, p.z, p.yaw).map(([x0, y0, z0, x1, y1, z1]) => [x0, y + y0, z0, x1, y + y1, z1]);

/** Agrega los choques de los objetos al índice del mapa. */
export function addPropColliders({ colliders, exclusion }, props, y) {
  for (const p of props) {
    for (const [x0, y0, z0, x1, y1, z1] of propBoxes(p, y)) {
      colliders.addBox(x0, x1, y0, y1, z0, z1, true, 'scenario_prop', { model: p.kind, ...(p.kind === 'bus' || p.kind === 'sedan' ? { minimap: true } : {}) }, true);
    }
    if (p.kind === 'bus' || p.kind === 'sedan') exclusion.register(p.x, p.z, 5.2);
  }
}
