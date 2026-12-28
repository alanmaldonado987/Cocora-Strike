// shared/physics/vault.js
// Detección de obstáculos saltables (parkour W+Espacio): cercas, muros bajos, cajas y troncos etiquetados, las barandas
// del malecón, las rejas y cercas altas (se trepan) y los carros (por encima del capó, apoyando las manos).
// @ts-check

import { WORLD_HALF, WATER_LEVEL, PLAYER_RADIUS, PLAYER_HEIGHT, PLAYER_CROUCH_HEIGHT, SWIM_CONFIG } from '../config.js';
import { resolveSlidingHorizontal, isSwimmingAt } from './collision.js';
import { CLIMBABLE_ERA_KEYS } from '../map/eraStructures.js';
import { VEHICLE_TYPES } from '../vehicles.js';
import { dcos, dsin } from '../detMath.js';

const VAULTABLE_TAGS = new Set([
  'fence',
  'stone_wall',
  'boulder',
  'fallen_log',
  'logs',
  'sacks',
  'cart',
  'barrel',
  'ruin_wall',
  'rubble',
  'sill',
  'parapet',
  'balcony_rail',
  'heli_low',
  'railing', // barandas del malecón (~1,2 m sobre el andén): mano apoyada y piernas de lado
  'tall_fence' // rejas y cercas altas del malecón (~1,6-2,2 m): se trepan
]);

/**
 * Clase de salto (la animación del avatar y la duración dependen de ella; viaja en moveMode: MOVE_MODE.VAULT,
 * VAULT_CLIMB y VAULT_HOOD):
 * - 'vault': baranda u obstáculo bajo, una mano apoyada y las piernas de lado.
 * - 'climb': reja o cerca alta, manos arriba, una pierna por encima y bajada del otro lado (más lento).
 * - 'hood': carro, deslizándose de lado sobre el capó con las manos apoyadas.
 * - 'window': ventana cerrada (alféizar), el hombro por delante rompiendo el vidrio (MOVE_MODE.VAULT_WINDOW).
 */
export const VAULT_KIND = Object.freeze({ VAULT: 'vault', CLIMB: 'climb', HOOD: 'hood', WINDOW: 'window' });

/** Altura máxima (sobre los pies) que se salta de un brinco; por encima y hasta VAULT_CLIMB_MAX se trepa. */
export const VAULT_LOW_MAX = 1.38;
/** Altura máxima de una reja o cerca alta que se trepa (solo etiquetas de CLIMB_TAGS). */
export const VAULT_CLIMB_MAX = 2.25;
/**
 * Alféizar de una ventana más alto que un brinco: se trepa (kind CLIMB) y se entra rompiendo el vidrio. Es el caso de
 * una casa sin corredor en ese lado, donde el terreno queda bajo el piso: el borde del vano está a 1,5–1,7 m.
 */
export const SILL_CLIMB_MAX = 1.8;
/** Etiquetas que se pueden trepar cuando pasan de VAULT_LOW_MAX. */
const CLIMB_TAGS = new Set(['tall_fence']);
/** Duración (s) de cada clase de salto. */
export const VAULT_DURATION = Object.freeze({ vault: 0.5, climb: 1.15, hood: 0.62, window: 0.5 });
/** Altura máxima del capó o maletero (sobre los pies) que se pasa; el techo de la cabina, no. */
const HOOD_MAX = 1.3;
/** Vehículos más rápidos que esto (m/s) no se saltan. */
const HOOD_MAX_SPEED = 1.5;

/**
 * Contenedores (map.containers): se sube ENCIMA aunque pasen de VAULT_CLIMB_MAX, de a un piso (2,6 m): así se trepa por las
 * pilas de 1, 2 y 3. La caja se reconoce por meta.container; las hojas de las puertas, no.
 */
export const CONTAINER_CLIMB_MAX = 2.75;
const CONTAINER_CLIMB_DURATION = 1.15;
const isContainer = (c) => c.walkableTop && c.meta?.container !== undefined;

const VAULT_LAND_DISTS = [1.65, 2.05, 2.35];
const CLIMB_LAND_DISTS = [0.95, 1.25, 1.65, 2.05, 2.35];
const isVaultable = (c) => isContainer(c) || VAULTABLE_TAGS.has(c.tag) || (c.tag === 'era_structure' && CLIMBABLE_ERA_KEYS.has(c.meta?.key));
/** Altura máxima (sobre los pies) a la que se salta o trepa un colisionador saltable. */
const maxHeightFor = (c) =>
  isContainer(c) ? CONTAINER_CLIMB_MAX : c.tag === 'sill' ? SILL_CLIMB_MAX : CLIMB_TAGS.has(c.tag) ? VAULT_CLIMB_MAX : VAULT_LOW_MAX;

/**
 * ¿Hay sitio para quedar de pie en (x, landY, z)? Sin postes ni paredes a ras del suelo: el obstáculo saltado (un poste
 * ancho de la baranda) no puede quedar bajo los pies al aterrizar.
 */
function standClear(map, x, landY, z) {
  const slid = resolveSlidingHorizontal(map, x, landY + 0.06, z, PLAYER_RADIUS * 0.9, PLAYER_HEIGHT);
  return Math.hypot(slid.x - x, slid.z - z) < 0.06;
}

/** ¿Hay un techo encima (dentro de un contenedor) que impida subir hasta topY? */
function roofOverhead(map, x, y, z, topY) {
  for (const c of map.colliders.queryNear(x, z, 0.5)) {
    if (c.enabled === false || c.type !== 'box' || c.minY < y + 1 || c.minY > topY + PLAYER_HEIGHT) continue;
    if (x > c.minX - 0.1 && x < c.maxX + 0.1 && z > c.minZ - 0.1 && z < c.maxZ + 0.1) return true;
  }
  return false;
}

/** Altura de los pies al aterrizar en (x, z) tras pasar por encima de `topY`: el piso, o flotando si cae al río. */
function landingFloorY(map, x, z, topY) {
  const landY = map.getFloorBelowY(x, topY + 0.45, z);
  if (isSwimmingAt(map, x, landY, z)) {
    // (el Cocora no declara waterLevel: su río Quindío está a WATER_LEVEL, 12.4 m)
    const waterY = /** @type {any} */ (map).waterLevel ?? WATER_LEVEL;
    return { y: Math.max(landY, waterY - SWIM_CONFIG.floatDepth), water: true };
  }
  return { y: landY, water: false };
}

/**
 * Busca un obstáculo saltable justo delante (W+Espacio) y devuelve el punto de aterrizaje seguro.
 * @param {import('../mapGen.js').CocoraMap} map
 * @param {number} x
 * @param {number} y pies del jugador
 * @param {number} z
 * @param {number} yaw dirección de la vista
 * @param {Iterable<any> | Map<any, any> | null} [vehicles] vehículos del mundo ({ x, y, z, heading, type, vx?, vz? }): se
 *   salta por encima del capó (los mismos en el servidor y en la predicción del cliente)
 * @returns {object|null} datos del salto (inicio, ápice, aterrizaje, kind, duration) o null si no hay obstáculo válido
 */
export function findVaultableObstacle(map, x, y, z, yaw, vehicles = null) {
  if (!map || !map.colliders) return null;
  const overCar = vehicles ? findVaultableVehicle(map, x, y, z, yaw, vehicles) : null;
  const overStatic = findVaultableStatic(map, x, y, z, yaw);
  if (overCar && (!overStatic || overCar.dist < overStatic.dist)) return overCar;
  return overStatic;
}

/**
 * ¿Hay una hoja de contraventana cerrada delante de este alféizar? Las hojas son puertas del mapa: su colisión ('door')
 * está activa mientras siguen cerradas y enteras, y van a 20 cm del vidrio, por fuera.
 */
function shuttersClosed(map, sill) {
  const cx = (sill.minX + sill.maxX) / 2;
  const cz = (sill.minZ + sill.maxZ) / 2;
  const near = map.colliders.queryNear(cx, cz, 2);
  for (let i = 0; i < near.length; i++) {
    const c = near[i];
    if (c.tag !== 'door' || c.enabled === false || c.type !== 'box' || c.maxY <= sill.maxY + 0.2 || c.minY >= sill.maxY + 0.2) continue;
    if (c.maxX > sill.minX - 0.3 && c.minX < sill.maxX + 0.3 && c.maxZ > sill.minZ - 0.3 && c.minZ < sill.maxZ + 0.3) return true;
  }
  return false;
}

/** Obstáculo fijo del mapa (cerca, baranda, muro bajo, reja...). */
function findVaultableStatic(map, x, y, z, yaw) {
  const fx = dsin(yaw);
  const fz = dcos(yaw);
  const nearby = map.colliders.queryNear(x + fx * 0.95, z + fz * 0.95, 1.6);

  let bestObstacle = null;
  let bestDist = Infinity;

  for (const probeD of [0.58, 0.88, 1.18]) {
    const px = x + fx * probeD;
    const pz = z + fz * probeD;
    for (let i = 0; i < nearby.length; i++) {
      const c = nearby[i];
      if (c.enabled === false || !isVaultable(c)) continue;
      const obsH = c.maxY - y;
      if (obsH < 0.42 || obsH > maxHeightFor(c)) continue;
      // Contenedor: se trepa por una pared, no por el hueco de las puertas abiertas (ahí solo está el techo)
      if (isContainer(c) && c.minY > y + 0.6) continue;

      let hit = false;
      if (c.type === 'cylinder') {
        hit = Math.hypot(px - c.x, pz - c.z) <= c.r + PLAYER_RADIUS * 0.85;
      } else {
        const cx = Math.max(c.minX, Math.min(c.maxX, px));
        const cz = Math.max(c.minZ, Math.min(c.maxZ, pz));
        hit = Math.hypot(px - cx, pz - cz) <= PLAYER_RADIUS * 0.85;
      }
      // (a igual distancia, el más alto: la reja manda sobre su zócalo)
      if (hit && (probeD < bestDist || (probeD === bestDist && bestObstacle && c.maxY > bestObstacle.maxY))) {
        bestDist = probeD;
        bestObstacle = c;
      }
    }
  }

  if (!bestObstacle) return null;
  const container = isContainer(bestObstacle);
  if (container && roofOverhead(map, x, y, z, bestObstacle.maxY)) return null;

  // Si es un alféizar de ventana ('sill'), permitir romper/saltar la ventana asociada
  const breakWindowId = bestObstacle.tag === 'sill' ? bestObstacle.meta?.windowId || null : null;
  // Contraventanas cerradas delante del vidrio: no se cruza (se abren con E o se rompen a tiros)
  if (breakWindowId && shuttersClosed(map, bestObstacle)) return null;
  let tempWindowCol = null;
  if (breakWindowId && map.windows) {
    const winObj = map.windows.find((w) => w.id === breakWindowId);
    if (winObj && winObj.collider && winObj.collider.enabled !== false) {
      tempWindowCol = winObj.collider;
      tempWindowCol.enabled = false;
    }
  }

  let landing = null;
  const kind = bestObstacle.maxY - y > VAULT_LOW_MAX ? VAULT_KIND.CLIMB : breakWindowId ? VAULT_KIND.WINDOW : VAULT_KIND.VAULT;
  // Barriles y refugios: primero se intenta quedar ENCIMA (trepar); si no hay sitio, se pasa por encima como siempre
  const climb = container || bestObstacle.tag === 'era_structure';
  const landDists = climb ? CLIMB_LAND_DISTS : VAULT_LAND_DISTS;
  for (const landD of landDists) {
    const lx = x + fx * landD;
    const lz = z + fz * landD;
    const half = /** @type {any} */ (map).worldHalf ?? WORLD_HALF;
    if (Math.abs(lx) > half - 2.5 || Math.abs(lz) > half - 2.5) continue;
    const clearanceCheckY = bestObstacle.maxY + 0.08;
    const slid = resolveSlidingHorizontal(map, lx, clearanceCheckY, lz, PLAYER_RADIUS * 0.88, PLAYER_CROUCH_HEIGHT);
    if (Math.hypot(slid.x - lx, slid.z - lz) < 0.24) {
      const floor = landingFloorY(map, slid.x, slid.z, bestObstacle.maxY);
      const landY = floor.y;
      // Barandas y rejas: de pie y fuera de los postes al aterrizar (el resto, como siempre)
      const needStand = bestObstacle.tag === 'railing' || bestObstacle.tag === 'tall_fence';
      if (
        bestObstacle.maxY - landY <= 4.4 &&
        (container ? Math.abs(landY - bestObstacle.maxY) < 0.1 : landY - y <= 1.35) &&
        (!needStand || floor.water || standClear(map, slid.x, landY, slid.z))
      ) {
        landing = {
          endX: slid.x,
          endY: landY,
          endZ: slid.z,
          apexY: Math.max(y, landY) + (container ? 0.2 : Math.max(0.75, bestObstacle.maxY - Math.max(y, landY) + 0.24)),
          obstacleTag: bestObstacle.tag,
          obstacleTopY: bestObstacle.maxY,
          kind,
          duration: container ? CONTAINER_CLIMB_DURATION : VAULT_DURATION[kind],
          dist: bestDist,
          breakWindowId
        };
        break;
      }
    }
  }

  if (tempWindowCol) {
    tempWindowCol.enabled = true;
  }

  return landing;
}

const _local = { x: 0, z: 0 };
/** (x, z) del mundo en ejes del vehículo (solo el rumbo: parado va casi plano). */
function toVehicleLocal(veh, wx, wz, out) {
  const dx = wx - veh.x;
  const dz = wz - veh.z;
  const ch = dcos(veh.heading || 0);
  const sh = dsin(veh.heading || 0);
  out.x = dx * ch - dz * sh;
  out.z = dx * sh + dz * ch;
  return out;
}

/** Techo (sobre la base del vehículo) de la carrocería en el punto local (lx, lz) con margen `pad`, o -1 si no hay. */
function hullTopAt(hull, lx, lz, pad) {
  let top = -1;
  for (let i = 0; i < hull.length; i++) {
    const b = hull[i];
    if (lx < b.x[0] - pad || lx > b.x[1] + pad || lz < b.z[0] - pad || lz > b.z[1] + pad) continue;
    if (b.y[1] > top) top = b.y[1];
  }
  return top;
}

/**
 * Carro (o moto) justo delante: se pasa de lado por encima del capó o del maletero, deslizándose con las manos apoyadas.
 * Sigue la línea de la vista a través de la carrocería: si en algún punto la cruza el techo (más de HOOD_MAX sobre los
 * pies) no vale; aterriza pasado el otro costado, en un sitio libre.
 */
function findVaultableVehicle(map, x, y, z, yaw, vehicles) {
  const fx = dsin(yaw);
  const fz = dcos(yaw);
  const any = /** @type {any} */ (vehicles);
  const list = !Array.isArray(any) && typeof any.values === 'function' ? any.values() : any;
  let best = null;
  for (const veh of /** @type {Iterable<any>} */ (list)) {
    if (!veh || veh.destroyedAt || veh.burnt) continue;
    const t = VEHICLE_TYPES[veh.type];
    if (!t || t.flight || !t.hull?.length) continue;
    if (Math.hypot(veh.vx || 0, veh.vz || 0) > HOOD_MAX_SPEED) continue;
    if (Math.hypot(veh.x - x, veh.z - z) > t.length * 0.5 + 2) continue;
    const baseY = Number.isFinite(veh.y) ? veh.y : y;
    if (Math.abs(baseY - y) > 0.6) continue;
    // Recorrido por la línea de la vista: entrada (a menos de 1,25 m) y salida de la carrocería
    let enter = -1;
    let exit = -1;
    let topY = -Infinity;
    for (let d = 0.2; d <= 4.6; d += 0.1) {
      toVehicleLocal(veh, x + fx * d, z + fz * d, _local);
      const top = hullTopAt(t.hull, _local.x, _local.z, PLAYER_RADIUS * 0.85);
      if (top >= 0) {
        if (enter < 0) enter = d;
        topY = Math.max(topY, baseY + top);
      } else if (enter >= 0) {
        exit = d;
        break;
      }
    }
    if (enter < 0 || exit < 0 || enter > 1.25) continue;
    const obsH = topY - y;
    if (obsH < 0.42 || obsH > HOOD_MAX || exit - enter > 2.9) continue;
    if (best && enter >= best.dist) continue;
    // Aterrizaje: pasado el costado, de pie y sin nada sobre el capó en el camino
    for (const extra of [0.15, 0.45, 0.8]) {
      const landD = exit + extra;
      const lx = x + fx * landD;
      const lz = z + fz * landD;
      const half = /** @type {any} */ (map).worldHalf ?? WORLD_HALF;
      if (Math.abs(lx) > half - 2.5 || Math.abs(lz) > half - 2.5) continue;
      const over = resolveSlidingHorizontal(map, lx, topY + 0.08, lz, PLAYER_RADIUS * 0.88, PLAYER_CROUCH_HEIGHT);
      if (Math.hypot(over.x - lx, over.z - lz) > 0.06) continue;
      const floor = landingFloorY(map, lx, lz, topY);
      if (floor.water || Math.abs(floor.y - y) > 0.8 || !standClear(map, lx, floor.y, lz)) continue;
      best = {
        endX: lx,
        endY: floor.y,
        endZ: lz,
        apexY: Math.max(y, floor.y) + Math.max(0.6, topY - Math.max(y, floor.y) + 0.12),
        obstacleTag: 'vehicle',
        obstacleTopY: topY,
        vehicleId: veh.id ?? null,
        kind: VAULT_KIND.HOOD,
        duration: VAULT_DURATION.hood,
        dist: enter,
        breakWindowId: null
      };
      break;
    }
  }
  return best;
}

/** Distancias (m) a las que se busca el borde: las del salto y, por si no sale nada, más cerca (quien ya lo empezó). */
const LEDGE_PROBES = Object.freeze([Object.freeze([0.58, 0.88, 1.18]), Object.freeze([0.34, 0.12])]);

/**
 * El borde de arriba del obstáculo que se salta o se trepa desde (x, y, z) mirando hacia yaw: el que elige el salto
 * (findVaultableStatic), sin exigir sitio para caer. Solo para dibujar: el avatar de tercera persona lleva ahí las manos
 * (client/js/player/tpVault.js). No lo usa la simulación, así que no tiene puerto en Rust. No ve los vehículos.
 * @returns {{ topY: number, minX: number, maxX: number, minZ: number, maxZ: number } | null} la huella del choque y su alto
 */
export function findVaultLedge(map, x, y, z, yaw) {
  if (!map || !map.colliders) return null;
  const fx = dsin(yaw);
  const fz = dcos(yaw);
  const nearby = map.colliders.queryNear(x + fx * 0.95, z + fz * 0.95, 1.6);
  for (const probes of LEDGE_PROBES) {
    let best = null;
    let bestDist = Infinity;
    for (const probeD of probes) {
      const px = x + fx * probeD;
      const pz = z + fz * probeD;
      for (let i = 0; i < nearby.length; i++) {
        const c = nearby[i];
        if (c.enabled === false || !isVaultable(c)) continue;
        const obsH = c.maxY - y;
        if (obsH < 0.42 || obsH > maxHeightFor(c)) continue;
        if (isContainer(c) && c.minY > y + 0.6) continue;
        let hit = false;
        if (c.type === 'cylinder') {
          hit = Math.hypot(px - c.x, pz - c.z) <= c.r + PLAYER_RADIUS * 0.85;
        } else {
          const cx = Math.max(c.minX, Math.min(c.maxX, px));
          const cz = Math.max(c.minZ, Math.min(c.maxZ, pz));
          hit = Math.hypot(px - cx, pz - cz) <= PLAYER_RADIUS * 0.85;
        }
        if (hit && (probeD < bestDist || (probeD === bestDist && best && c.maxY > best.maxY))) {
          bestDist = probeD;
          best = c;
        }
      }
    }
    if (best) {
      if (best.type === 'cylinder') return { topY: best.maxY, minX: best.x - best.r, maxX: best.x + best.r, minZ: best.z - best.r, maxZ: best.z + best.r };
      return { topY: best.maxY, minX: best.minX, maxX: best.maxX, minZ: best.minZ, maxZ: best.maxZ };
    }
  }
  return null;
}
