// shared/map/containers.js
// Contenedores apilados y destructibles (map.containers, escenario «Carguero»). Cada uno ocupa un piso de su pila; al
// destruirse uno, los de arriba bajan un piso. Las cajas de colisión se mueven en el acto (igual en el servidor y en el
// cliente); la caída que se ve la anima client/js/world/containers.js. Con la lista de destruidos basta para saber cómo
// quedó todo: el orden en que cayeron no cambia el resultado.
// @ts-check

import { quarterTurnRect } from '../physics/collisionProxy.js';

/** Vida de un contenedor: un C4 pegado o dos cohetes (rust/cocora-sala/src/contenedores.rs). */
export const CONTAINER_HP = 240;

/**
 * @typedef {object} Container
 * @property {number} id índice en map.containers
 * @property {string} model
 * @property {number} x
 * @property {number} z
 * @property {number} yaw giro (las puertas miran hacia (sen yaw, cos yaw))
 * @property {boolean} open con las puertas abiertas: se puede entrar
 * @property {number} stack pila a la que pertenece
 * @property {number} tier piso en el que empezó
 * @property {number} y altura actual de su base
 * @property {number} hp
 * @property {boolean} destroyed
 * @property {{ col: any, y0: number, y1: number }[]} parts cajas de colisión, con su alto respecto a la base
 * @property {{ minX: number, maxX: number, minZ: number, maxZ: number }} foot huella del cuerpo (sin las hojas)
 */

/**
 * Crea los contenedores de las pilas y sus cajas de colisión.
 * @param {{ colliders: any, exclusion: any }} idx
 * @param {{ x: number, z: number, models: { model: string, yaw: number, open: boolean }[] }[]} stacks de abajo hacia arriba
 * @param {Record<string, { dims: number[], boxes: any[][] }>} models
 * @param {number} baseY altura de la cubierta
 * @returns {Container[]}
 */
export function createContainers(idx, stacks, models, baseY) {
  /** @type {Container[]} */
  const out = [];
  stacks.forEach((s, stack) => {
    s.models.forEach(({ model, yaw, open }, tier) => {
      const m = models[model];
      if (!m) throw new Error(`Carguero: falta el modelo ${model} (npm run contenedores)`);
      const id = out.length;
      const y = baseY + tier * m.dims[1];
      const parts = m.boxes.map(([x0, y0, z0, x1, y1, z1, part]) => {
        const [minX, maxX, minZ, maxZ] = quarterTurnRect(yaw, x0, x1, z0, z1);
        // Las hojas son delgadas: ni se pisan ni se trepan
        const leaf = part === 'hoja';
        const col = idx.colliders.addBox(s.x + minX, s.x + maxX, y + y0, y + y1, s.z + minZ, s.z + maxZ, !leaf, leaf ? 'scenario_prop' : 'scenario_house', { model, container: id, part });
        return { col, y0, y1 };
      });
      const [minX, maxX, minZ, maxZ] = quarterTurnRect(yaw, -m.dims[0] / 2, m.dims[0] / 2, -m.dims[2] / 2, m.dims[2] / 2);
      out.push({
        id, model, x: s.x, z: s.z, yaw, open, stack, tier, y, hp: CONTAINER_HP, destroyed: false, parts,
        foot: { minX: s.x + minX, maxX: s.x + maxX, minZ: s.z + minZ, maxZ: s.z + maxZ }
      });
    });
    const d = models[s.models[0].model].dims;
    idx.exclusion.register(s.x, s.z, Math.max(d[0], d[2]) * 0.5);
  });
  return out;
}

/** Alto de un piso (m). @param {Container} c */
function heightOf(c) {
  let top = 0;
  for (const p of c.parts) top = Math.max(top, p.y1);
  return top;
}

/** Pone un contenedor a una altura (o lo quita) y lleva ahí sus cajas, también las del mundo Rapier. */
function place(map, c, y, destroyed) {
  c.y = y;
  c.destroyed = destroyed;
  for (const { col, y0, y1 } of c.parts) {
    col.enabled = !destroyed;
    col.minY = y + y0;
    col.maxY = y + y1;
    map.physics?.moveBox?.(col);
  }
}

/**
 * Destruye contenedores y baja los que tenían encima.
 * @param {any} map
 * @param {number[]} ids
 * @returns {{ destroyed: Container[], fallen: { c: Container, fromY: number, toY: number }[] }}
 */
export function destroyContainers(map, ids) {
  const list = /** @type {Container[]} */ (map.containers || []);
  const destroyed = [];
  const stacks = new Set();
  for (const id of ids) {
    const c = list[id];
    if (!c || c.destroyed) continue;
    place(map, c, c.y, true);
    destroyed.push(c);
    stacks.add(c.stack);
  }
  const fallen = [];
  for (const stack of stacks) {
    let y = map.containerBaseY;
    for (const c of list) {
      if (c.stack !== stack || c.destroyed) continue; // (la lista va de abajo hacia arriba dentro de cada pila)
      if (Math.abs(c.y - y) > 0.01) {
        fallen.push({ c, fromY: c.y, toY: y });
        place(map, c, y, false);
      }
      y += heightOf(c);
    }
  }
  if (destroyed.length) map.physics?.refresh?.();
  return { destroyed, fallen };
}

/** Todos enteros y en su sitio (al empezar una partida o una ronda). @param {any} map */
export function resetContainers(map) {
  const list = /** @type {Container[]} */ (map?.containers || []);
  let moved = false;
  for (const c of list) {
    c.hp = CONTAINER_HP;
    const home = map.containerBaseY + c.tier * heightOf(c);
    if (!c.destroyed && Math.abs(c.y - home) < 0.01) continue;
    place(map, c, home, false);
    moved = true;
  }
  if (moved) map.physics?.refresh?.();
}

/** Ids de los destruidos (para quien entra a la partida). @param {any} map @returns {number[]} */
export function destroyedContainerIds(map) {
  return (map?.containers || []).filter((c) => c.destroyed).map((c) => c.id);
}

/** Distancia (m) de un punto al cuerpo de un contenedor. @param {Container} c */
export function distanceToContainer(c, x, y, z) {
  const dx = Math.max(c.foot.minX - x, 0, x - c.foot.maxX);
  const dy = Math.max(c.y - y, 0, y - (c.y + heightOf(c)));
  const dz = Math.max(c.foot.minZ - z, 0, z - c.foot.maxZ);
  return Math.hypot(dx, dy, dz);
}
