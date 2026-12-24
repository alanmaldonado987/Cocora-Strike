// shared/map/flatMap.js
// Campo de pruebas: mapa plano de 640 x 640 m (misma malla que el Valle del Cocora) con la Torre de pruebas: una plaza,
// la recepción y un piso por zona (armas, movimiento, bots y fauna, casas destructibles, estructuras, vitrinas y vehículos). Lo generan igual el servidor, el cliente
// y el trabajador de la navmesh a partir de FLAT_TEST_MAP_SEED (shared/mapGen.js elige este generador por la semilla).
// Las cajas y postes del circuito son colisionadores normales (Rapier y la navmesh los ven solos); el cliente los dibuja
// con client/js/world/testField.js leyendo la misma lista de testFieldLayout().
// @ts-check

import { GRID_SIZE, SURFACE } from '../config.js';
import { dcos, dsin } from '../detMath.js';
import { SpatialCollisionIndex, SpatialExclusionGrid } from '../spatial.js';
import { ERA_STRUCTURE_MODELS, eraStructureSize, placeEraStructures } from './eraStructures.js';
import { placeDestructibleHouses } from './destructibleHouses.js';
import { CASAS_3D } from './casas3d.data.js';
import { VEHICLE_TYPES } from '../vehicles.js';
import { EVENTOS_3D } from './eventos3d.data.js';

/** Altura del suelo (m): por encima del nivel del agua (WATER_LEVEL 12,4), que la fauna, el pasto y el botín comparan. */
export const FLAT_GROUND_Y = 20;
const G = FLAT_GROUND_Y;

// ---------------------------------------------------------------------------------------------------------------
// Torre de pruebas: el jugador aparece fuera, en la plaza, y entra por la recepción. Cada zona es un piso. Los pisos
// son salas cerradas (muros y techo con colisión) repartidas por el mapa plano, todas a ras de suelo, para que los
// vehículos, la navmesh de los bots, la fauna y el botín funcionen igual que en el Valle. El ascensor (una consola
// junto a sus puertas) lleva de un piso a otro con `tp <piso>`; la otra consola del piso tiene sus ajustes.
// ---------------------------------------------------------------------------------------------------------------

/** Alto de los muros (y del techo) de cada piso (m). Las estructuras más altas del pasillo miden 12,2 m. */
export const FLOOR_HEIGHT = 14;
const WALL_T = 1;

/** Vestíbulo de la torre (planta baja) y la torre que se ve encima. La entrada está en el muro de +z. */
export const TOWER = Object.freeze({ x: 0, z: 0, halfW: 22, halfD: 16, lobbyH: 7, height: 78, doorHalf: 4 });
/** Plaza delante de la torre, cerrada por un muro (tapa las otras salas). */
export const PLAZA = Object.freeze({ minX: -46, maxX: 46, minZ: -34, maxZ: 76, wallH: 12 });
/** Donde se aparece al entrar al campo: en la plaza, mirando a la entrada de la torre (-z). */
export const TEST_FIELD_SPAWN = Object.freeze({ x: 0, z: 58, yaw: Math.PI });

/** Polígono de tiro: línea de tiro y hacia dónde se mira (yaw = atan2(dx, dz): π mira a -z). */
export const RANGE_ANCHOR = Object.freeze({ x: -270, z: 100, yaw: Math.PI });
/** Marcas de distancia del polígono (m desde la línea de tiro). */
export const RANGE_DISTANCES = Object.freeze([10, 25, 50, 75, 100, 150, 200]);
/**
 * Plazas del hangar: uno de cada tipo, en filas de `perRow` desde (x0, z) cada `step` m hacia +x; cada fila nueva,
 * `rowStep` m hacia +z. Miran a -z (dentro del circuito).
 */
export const VEHICLE_ROW = Object.freeze({ x0: 108, z: 214, step: 16, perRow: 6, rowStep: 18, heading: Math.PI });
/**
 * Centro y rumbo de la plaza `i` del hangar (servidor, pintura, letreros y pruebas usan esta).
 * @param {number} i
 */
export function vehicleBaySpot(i) {
  const R = VEHICLE_ROW;
  return { x: R.x0 + (i % R.perRow) * R.step, z: R.z + Math.floor(i / R.perRow) * R.rowStep, heading: R.heading };
}
/**
 * Hangar de vehículos (piso 7). Al salir del ascensor (en medio del muro sur) quedan cerca la zona terrestre (a la
 * izquierda) y el helipuerto (a la derecha), donde aparece lo que se pide en el garaje. Más allá, un circuito ovalado
 * pintado (dos rectas y dos curvas: `half` es media recta, `r` el radio de la línea central y `w` el ancho) con las
 * plazas de los vehículos y un slalom de conos dentro. Solo pintura: sin colisión.
 */
export const HANGAR = Object.freeze({
  elevatorX: 148,
  track: Object.freeze({ cx: 148, cz: 195, half: 70, r: 62, w: 14 }),
  ground: Object.freeze({ x: 118, z: 285, w: 34, d: 16 }),
  helipads: Object.freeze([Object.freeze({ x: 180, z: 285 }), Object.freeze({ x: 206, z: 285 })]),
  helipadR: 10,
  bay: Object.freeze({ w: 12, d: 15 }),
  slalomZ: 165
});
/** Vitrinas: cuántos pedestales hay (client/js/world/showcase.js decide qué muestra cada uno). */
export const SHOWCASE_COUNT = 12;

const SIDES = {
  // Muro donde está el ascensor: hacia dónde se entra a la sala (in) y a lo largo del muro (along)
  north: { in: [0, 1], along: [1, 0], yaw: 0 },
  south: { in: [0, -1], along: [1, 0], yaw: Math.PI },
  west: { in: [1, 0], along: [0, 1], yaw: Math.PI / 2 },
  east: { in: [-1, 0], along: [0, 1], yaw: -Math.PI / 2 }
};

/**
 * Un piso: sala (rectángulo interior), lado del ascensor y punto del muro donde están sus puertas.
 * @param {string} name
 * @param {number} floor 0 = planta baja
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} hall
 * @param {'north'|'south'|'east'|'west'} side
 * @param {number} at coordenada a lo largo del muro (x en north/south, z en west/east)
 * @param {boolean} roof
 */
function floorZone(name, floor, hall, side, at, roof = true) {
  const s = SIDES[side];
  const wallX = side === 'west' ? hall.minX : side === 'east' ? hall.maxX : at;
  const wallZ = side === 'north' ? hall.minZ : side === 'south' ? hall.maxZ : at;
  return Object.freeze({
    name,
    floor,
    x: (hall.minX + hall.maxX) / 2,
    z: (hall.minZ + hall.maxZ) / 2,
    radius: Math.min(hall.maxX - hall.minX, hall.maxZ - hall.minZ) / 2,
    hall: Object.freeze(hall),
    roof,
    side,
    elevator: Object.freeze({ x: wallX, z: wallZ }),
    arrive: Object.freeze({ x: wallX + s.in[0] * 5, z: wallZ + s.in[1] * 5, yaw: s.yaw })
  });
}

const T = TOWER;
const R = RANGE_ANCHOR;
const RANGE_FAR = RANGE_DISTANCES[RANGE_DISTANCES.length - 1];
const O = Object.freeze({ x: 140, z: -255 }); // circuito de obstáculos
const A = Object.freeze({ x: 260, z: 10 }); // arena
const B = Object.freeze({ x: 245, z: -150 }); // barrio
const E = Object.freeze({ x: -88, z: -240 }); // pasillo de estructuras
const V = Object.freeze({ x: 30, z: -260 }); // vitrinas

/**
 * Pisos de la torre (y la plaza de fuera). Las claves son lo que se escribe en la consola (`tp <piso>`) y lo que usa
 * el ascensor. `arrive` es donde se sale del ascensor; `hall`, la sala (sin muros).
 */
export const TEST_FIELD_ZONES = Object.freeze({
  entrada: Object.freeze({
    name: 'Entrada (plaza)',
    floor: -1,
    x: TEST_FIELD_SPAWN.x,
    z: TEST_FIELD_SPAWN.z,
    radius: 20,
    hall: null,
    roof: false,
    side: null,
    elevator: null,
    arrive: TEST_FIELD_SPAWN
  }),
  recepcion: floorZone('Recepción', 0, { minX: T.x - T.halfW, maxX: T.x + T.halfW, minZ: T.z - T.halfD, maxZ: T.z + T.halfD }, 'north', T.x),
  tiro: floorZone('Polígono de tiro', 1, { minX: R.x - 30, maxX: R.x + 30, minZ: R.z - RANGE_FAR - 16, maxZ: R.z + 12 }, 'south', R.x),
  obstaculos: floorZone('Circuito de obstáculos', 2, { minX: O.x - 40, maxX: O.x + 34, minZ: O.z - 36, maxZ: O.z + 32 }, 'south', O.x - 22),
  arena: floorZone('Arena de bots y fauna', 3, { minX: A.x - 36, maxX: A.x + 36, minZ: A.z - 36, maxZ: A.z + 36 }, 'south', A.x, false),
  barrio: floorZone('Barrio destructible', 4, { minX: B.x - 45, maxX: B.x + 55, minZ: B.z - 60, maxZ: B.z + 58 }, 'west', B.z),
  estructuras: floorZone('Pasillo de estructuras', 5, { minX: E.x - 112, maxX: E.x + 64, minZ: E.z - 56, maxZ: E.z + 34 }, 'south', E.x - 24),
  vitrinas: floorZone('Vitrinas', 6, { minX: V.x - 34, maxX: V.x + 34, minZ: V.z - 26, maxZ: V.z + 30 }, 'south', V.x),
  pista: floorZone('Hangar de vehículos', 7, { minX: -10, maxX: 306, minZ: 110, maxZ: 306 }, 'south', HANGAR.elevatorX, false)
});

/** Pisos en orden (planta baja primero), sin la plaza: los botones del ascensor. */
export const TEST_FIELD_FLOORS = Object.freeze(
  Object.entries(TEST_FIELD_ZONES)
    .filter(([, z]) => z.floor >= 0)
    .sort((a, b) => a[1].floor - b[1].floor)
    .map(([key]) => key)
);

/** Texto corto del piso: «PB», «Piso 3» o «Plaza». */
export function floorLabel(key) {
  const z = TEST_FIELD_ZONES[key];
  if (!z) return '';
  return z.floor < 0 ? 'Plaza' : z.floor === 0 ? 'PB' : `Piso ${z.floor}`;
}

/** Otros nombres de los pisos para `tp` (además de sus claves). */
const ZONE_ALIASES = Object.freeze({ base: 'entrada', plaza: 'entrada', fuera: 'entrada', pb: 'recepcion', hangar: 'pista', vehiculos: 'pista' });

/**
 * Piso por su clave, un alias o su número («3» = piso 3, «0» = planta baja).
 * @param {unknown} word
 * @returns {string | null}
 */
export function findTestFieldZone(word) {
  const w = String(word ?? '').toLowerCase();
  const key = ZONE_ALIASES[w] || w;
  if (Object.hasOwn(TEST_FIELD_ZONES, key)) return key;
  if (/^\d+$/.test(w)) return Object.keys(TEST_FIELD_ZONES).find((k) => TEST_FIELD_ZONES[k].floor === Number(w)) || null;
  return null;
}

/** Piso (clave) en el que está el punto (x, z): la sala que lo contiene, la plaza o null. */
export function testFieldZoneAt(x, z) {
  for (const [key, zone] of Object.entries(TEST_FIELD_ZONES)) {
    const h = zone.hall;
    if (h && x >= h.minX && x <= h.maxX && z >= h.minZ && z <= h.maxZ) return key;
  }
  if (x >= PLAZA.minX && x <= PLAZA.maxX && z >= PLAZA.minZ && z <= PLAZA.maxZ) return 'entrada';
  return null;
}

/**
 * Consolas de los pisos: el ascensor (junto a sus puertas) y la consola del piso con sus ajustes. `yaw` es hacia
 * dónde mira la pantalla. Las usa el cliente
 * con [E] (client/js/world/loot.js findBestInteractable) y el panel (client/js/ui/testFieldPanel.js).
 * El hangar tiene además el garaje (`garage`): elegir un vehículo con su vista previa y hacerlo aparecer.
 * @typedef {{ id: string, zone: string, kind: 'elevator'|'console'|'garage', x: number, z: number, yaw: number, label: string }} FieldTerminal
 * @type {readonly FieldTerminal[]}
 */
export const TEST_FIELD_TERMINALS = Object.freeze(
  TEST_FIELD_FLOORS.flatMap((key) => {
    const zone = TEST_FIELD_ZONES[key];
    const s = SIDES[zone.side];
    const at = (along, inward) => ({ x: zone.elevator.x + s.along[0] * along + s.in[0] * inward, z: zone.elevator.z + s.along[1] * along + s.in[1] * inward });
    const lift = { id: `ascensor_${key}`, zone: key, kind: /** @type {const} */ ('elevator'), ...at(2.6, 0.35), yaw: s.yaw, label: 'Ascensor' };
    // La consola de la recepción está en el mostrador; las demás, a un lado del ascensor
    const console = key === 'recepcion'
      ? { id: 'consola_recepcion', zone: key, kind: /** @type {const} */ ('console'), x: T.x, z: T.z + 2.75, yaw: 0, label: 'Recepción' }
      : { id: `consola_${key}`, zone: key, kind: /** @type {const} */ ('console'), ...at(-5.5, 0.35), yaw: s.yaw, label: 'Consola del piso' };
    /** @type {FieldTerminal[]} */
    const out = [Object.freeze(lift), Object.freeze(console)];
    if (key === 'pista') out.push(Object.freeze({ id: 'garaje_pista', zone: key, kind: /** @type {const} */ ('garage'), ...at(8.5, 0.35), yaw: s.yaw, label: 'Garaje' }));
    return out;
  })
);

/**
 * Dónde aparece lo que se pide desde la consola de un piso (la consola está contra el muro: lo que apunta el jugador
 * sería el muro). Cada petición usa el siguiente sitio de la fila: (x + i·dx, z + i·dz), i = 0..count-1.
 */
export const TEST_FIELD_PADS = Object.freeze({
  tiro: Object.freeze({ zone: 'tiro', x: R.x - 8, z: R.z + 4, dx: 4, dz: 0, count: 5 }),
  arena: Object.freeze({ zone: 'arena', x: A.x - 6, z: A.z - 2, dx: 6, dz: 0, count: 3 }),
  barrio: Object.freeze({ zone: 'barrio', x: B.x + 8, z: B.z - 10, dx: 0, dz: 0, count: 1 }),
  /** Garaje: vehículos de tierra en la zona terrestre, aéreos en las H del helipuerto. */
  terrestre: Object.freeze({ zone: 'pista', x: HANGAR.ground.x - 10, z: HANGAR.ground.z, dx: 10, dz: 0, count: 3 }),
  helipuerto: Object.freeze({ zone: 'pista', x: HANGAR.helipads[0].x, z: HANGAR.helipads[0].z, dx: HANGAR.helipads[1].x - HANGAR.helipads[0].x, dz: 0, count: 2 }),
  /** Caja de suministros: junto a la salida del ascensor. */
  pista: Object.freeze({ zone: 'pista', x: HANGAR.elevatorX - 14, z: 298, dx: -4, dz: 0, count: 3 }),
  /** Destino del avión de suministros del hangar (dentro del circuito). */
  airdrop: Object.freeze({ zone: 'pista', x: HANGAR.track.cx, z: HANGAR.track.cz - 10, dx: 0, dz: 0, count: 1 })
});

/**
 * @typedef {{ minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number, walkable: boolean, kind: string }} FieldBox
 * @typedef {{ x: number, z: number, r: number, minY: number, maxY: number, kind: string }} FieldCylinder
 * @typedef {{ text: string, x: number, y: number, z: number, size?: number, sign?: boolean }} FieldLabel
 * @typedef {{ key: string, minX: number, maxX: number, minZ: number, maxZ: number, y: number }} FieldFloorTint
 */

/** Caja centrada en (x, z) de w x d m que va del suelo (+ base) a `h` m de alto. */
function box(x, z, w, d, h, kind, walkable = true, base = 0) {
  return {
    minX: x - w / 2,
    maxX: x + w / 2,
    minY: G + base,
    maxY: G + base + h,
    minZ: z - d / 2,
    maxZ: z + d / 2,
    walkable,
    kind
  };
}

/** Caja por sus bordes (x0..x1, z0..z1), de y0 a y1 sobre el suelo. */
function rect(x0, x1, z0, z1, y0, y1, kind, walkable = false) {
  return { minX: x0, maxX: x1, minY: G + y0, maxY: G + y1, minZ: z0, maxZ: z1, walkable, kind };
}

/** Muros alrededor de un rectángulo interior (por fuera), con huecos opcionales [x0, x1] en el muro de +z. */
function wallsAround(h, height, kind, out, gapsMaxZ = []) {
  const t = WALL_T;
  out.push(rect(h.minX - t, h.maxX + t, h.minZ - t, h.minZ, 0, height, kind));
  let x = h.minX - t;
  for (const [g0, g1] of [...gapsMaxZ, [h.maxX + t, h.maxX + t]]) {
    if (g0 > x) out.push(rect(x, g0, h.maxZ, h.maxZ + t, 0, height, kind));
    x = g1;
  }
  out.push(rect(h.minX - t, h.minX, h.minZ, h.maxZ, 0, height, kind));
  out.push(rect(h.maxX, h.maxX + t, h.minZ, h.maxZ, 0, height, kind));
}

let layoutCache = null;

/**
 * Lo fijo del campo (determinista, sin semilla): cajas con colisión (`boxes`, `cylinders`), adornos sin colisión
 * (`decor`), letreros, suelos de color, pedestales, estructuras y puntos de casas.
 * @returns {{ boxes: FieldBox[], cylinders: FieldCylinder[], decor: FieldBox[], labels: FieldLabel[], floors: FieldFloorTint[],
 *   pedestals: { x: number, z: number, y: number, size: number }[],
 *   structures: { key: string, x: number, y: number, z: number, rotY: number }[],
 *   housePois: Record<string, { name: string, x: number, z: number, radius: number }> }}
 */
export function testFieldLayout() {
  if (layoutCache) return layoutCache;
  /** @type {FieldBox[]} */
  const boxes = [];
  /** @type {FieldCylinder[]} */
  const cylinders = [];
  /** @type {FieldBox[]} */
  const decor = [];
  /** @type {FieldLabel[]} */
  const labels = [];
  /** @type {FieldFloorTint[]} */
  const floors = [];
  const Z = TEST_FIELD_ZONES;

  // ---- Plaza y torre ----
  wallsAround(PLAZA, PLAZA.wallH, 'plaza_wall', boxes);
  floors.push({ key: 'entrada', minX: PLAZA.minX, maxX: PLAZA.maxX, minZ: PLAZA.minZ, maxZ: PLAZA.maxZ, y: G + 0.006 });
  const lobby = Z.recepcion.hall;
  // Vestíbulo: muros con la puerta en +z, techo y, encima, la torre (sólida: no se sube)
  wallsAround(lobby, T.lobbyH, 'tower_wall', boxes, [[T.x - T.doorHalf, T.x + T.doorHalf]]);
  boxes.push(rect(lobby.minX - WALL_T, lobby.maxX + WALL_T, lobby.minZ - WALL_T, lobby.maxZ + WALL_T, T.lobbyH, T.height, 'tower'));
  // Franjas de ventanas de la torre (adorno) cada 4 m
  for (let y = T.lobbyH + 2; y < T.height - 2; y += 4) {
    decor.push(rect(lobby.minX - WALL_T - 0.08, lobby.maxX + WALL_T + 0.08, lobby.minZ - WALL_T - 0.08, lobby.maxZ + WALL_T + 0.08, y, y + 1.8, 'tower_glass'));
  }
  // Marquesina sobre la entrada y camino hasta ella
  decor.push(rect(T.x - 6, T.x + 6, lobby.maxZ + WALL_T, lobby.maxZ + WALL_T + 4, T.lobbyH - 2.2, T.lobbyH - 1.8, 'canopy'));
  floors.push({ key: 'camino', minX: T.x - 3.5, maxX: T.x + 3.5, minZ: lobby.maxZ + WALL_T, maxZ: TEST_FIELD_SPAWN.z + 6, y: G + 0.012 });
  labels.push({ text: 'TORRE DE PRUEBAS', x: T.x, y: G + T.lobbyH + 3.5, z: lobby.maxZ + WALL_T + 0.6, size: 3, sign: true });
  // Recepción: mostrador, sofás y plantas
  boxes.push(box(T.x, T.z + 1.6, 10, 1.2, 1.1, 'desk', false));
  boxes.push(box(T.x - 14, T.z + 9, 5, 2, 0.8, 'sofa', false));
  boxes.push(box(T.x + 14, T.z + 9, 5, 2, 0.8, 'sofa', false));
  for (const [dx, dz] of [[-19, 13], [19, 13], [-19, -13], [19, -13]]) {
    cylinders.push({ x: T.x + dx, z: T.z + dz, r: 0.6, minY: G, maxY: G + 1.7, kind: 'plant' });
  }
  labels.push({ text: 'RECEPCIÓN', x: T.x, y: G + 3.4, z: T.z + 1.6, size: 1.4, sign: true });
  // Luces del techo del vestíbulo
  for (let x = lobby.minX + 6; x < lobby.maxX - 2; x += 10) {
    for (let z = lobby.minZ + 5; z < lobby.maxZ - 2; z += 9) decor.push(rect(x - 1.5, x + 1.5, z - 0.5, z + 0.5, T.lobbyH - 0.12, T.lobbyH - 0.02, 'light'));
  }
  floors.push({ key: 'recepcion', minX: lobby.minX, maxX: lobby.maxX, minZ: lobby.minZ, maxZ: lobby.maxZ, y: G + 0.01 });

  // ---- Pisos: muros, techo, luces, suelo de color y letrero sobre el ascensor ----
  for (const key of TEST_FIELD_FLOORS) {
    const zone = Z[key];
    const h = zone.hall;
    const ceilingY = key === 'recepcion' ? T.lobbyH : FLOOR_HEIGHT;
    if (key !== 'recepcion') {
      wallsAround(h, FLOOR_HEIGHT, 'hall_wall', boxes);
      floors.push({ key, minX: h.minX, maxX: h.maxX, minZ: h.minZ, maxZ: h.maxZ, y: G + 0.01 });
      if (zone.roof) {
        boxes.push(rect(h.minX - WALL_T, h.maxX + WALL_T, h.minZ - WALL_T, h.maxZ + WALL_T, FLOOR_HEIGHT, FLOOR_HEIGHT + 0.6, 'ceiling'));
        for (let x = h.minX + 9; x < h.maxX - 4; x += 18) {
          for (let z = h.minZ + 9; z < h.maxZ - 4; z += 18) decor.push(rect(x - 2, x + 2, z - 0.6, z + 0.6, FLOOR_HEIGHT - 0.14, FLOOR_HEIGHT - 0.02, 'light'));
        }
      }
    }
    // Puertas del ascensor (adorno pegado al muro)
    const s = SIDES[zone.side];
    const ex = zone.elevator.x;
    const ez = zone.elevator.z;
    const slab = (along0, along1, in0, in1, y0, y1, kind) => {
      const ax = [ex + s.along[0] * along0 + s.in[0] * in0, ex + s.along[0] * along1 + s.in[0] * in1];
      const az = [ez + s.along[1] * along0 + s.in[1] * in0, ez + s.along[1] * along1 + s.in[1] * in1];
      decor.push(rect(Math.min(...ax), Math.max(...ax), Math.min(...az), Math.max(...az), y0, y1, kind));
    };
    slab(-1.9, 1.9, 0, 0.1, 0, 3.6, 'elevator_frame');
    slab(-1.5, -0.03, 0.1, 0.18, 0, 3.1, 'elevator_door');
    slab(0.03, 1.5, 0.1, 0.18, 0, 3.1, 'elevator_door');
    slab(-0.5, 0.5, 0.1, 0.2, 3.25, 3.5, 'screen_elevator');
    const signAt = { x: ex + s.in[0] * 0.4, z: ez + s.in[1] * 0.4 };
    const sign = zone.floor === 0 ? `PB · ${zone.name}` : `PISO ${zone.floor} · ${zone.name.toUpperCase()}`;
    labels.push({ text: sign, x: signAt.x, y: G + Math.min(ceilingY - 1.2, 5.6), z: signAt.z, size: 1.6, sign: true });
  }

  // ---- Consolas: mueble con colisión y pantalla de adorno ----
  for (const t of TEST_FIELD_TERMINALS) {
    const fx = Math.round(dsin(t.yaw)); // hacia dónde mira la pantalla (hacia dentro de la sala)
    const fz = Math.round(dcos(t.yaw));
    const wide = fz !== 0; // pantalla hacia ±z: el mueble es ancho en x
    const w = wide ? 1.1 : 0.6;
    const d = wide ? 0.6 : 1.1;
    boxes.push(box(t.x, t.z, w, d, 1.25, t.kind === 'elevator' ? 'terminal_elevator' : 'terminal', false));
    const half = (wide ? d : w) / 2 + 0.03;
    const screen = t.kind === 'elevator' ? 'screen_elevator' : t.kind === 'garage' ? 'screen_garage' : 'screen_console';
    decor.push(box(t.x + fx * half, t.z + fz * half, wide ? 0.85 : 0.05, wide ? 0.05 : 0.85, 0.5, screen, false, 0.65));
    labels.push({ text: t.kind === 'elevator' ? 'ASCENSOR' : t.label.toUpperCase(), x: t.x, y: G + 2.1, z: t.z, size: 0.55 });
  }

  // ---- Polígono de tiro: barra de la línea de tiro (con hueco al centro), postes de distancia y muro de fondo ----
  boxes.push(box(R.x - 11, R.z - 1.5, 14, 0.8, 1.05, 'bench', false));
  boxes.push(box(R.x + 11, R.z - 1.5, 14, 0.8, 1.05, 'bench', false));
  for (const d of RANGE_DISTANCES) {
    const z = R.z - d;
    for (const side of [-1, 1]) cylinders.push({ x: R.x + side * 22, z, r: 0.18, minY: G, maxY: G + 3, kind: 'post' });
    labels.push({ text: `${d} m`, x: R.x - 22, y: G + 4, z, size: 1.4 });
    labels.push({ text: `${d} m`, x: R.x + 22, y: G + 4, z, size: 1.4 });
  }
  boxes.push(box(R.x, R.z - RANGE_FAR - 12, 56, 2, 9, 'backstop', false));

  // ---- Circuito de obstáculos ----
  // Cajas para saltar y trepar: de 0,5 a 3 m (el salto sobre obstáculos de physics/vault.js tiene su límite)
  const vaultHeights = [0.5, 0.8, 1.0, 1.3, 1.6, 2.0, 2.5, 3.0];
  vaultHeights.forEach((h, i) => {
    const x = O.x - 30 + i * 8;
    boxes.push(box(x, O.z - 22, 2.4, 2.4, h, 'vault'));
    labels.push({ text: `${h} m`, x, y: G + h + 1.4, z: O.z - 22, size: 1 });
  });
  // Muros de cobertura: altos (de pie) y bajos (agachado)
  for (let i = 0; i < 5; i++) {
    boxes.push(box(O.x - 28 + i * 11, O.z - 8, 4, 0.5, 2.2, 'wall', false));
    boxes.push(box(O.x - 23 + i * 11, O.z - 1, 3, 0.5, 1.1, 'wall_low'));
  }
  // Escaleras hasta una plataforma de 3 m y de ahí a otra de 6 m (caídas y escalones)
  const stepRise = 0.25;
  const stepRun = 0.7;
  const sx = O.x + 4;
  const sz = O.z + 6;
  for (let i = 0; i < 12; i++) boxes.push(box(sx, sz + i * stepRun, 3, stepRun, (i + 1) * stepRise, 'stair'));
  boxes.push(box(sx, sz + 12 * stepRun + 3, 6, 6, 3, 'platform'));
  for (let i = 0; i < 12; i++) boxes.push(box(sx + 5.5 + i * stepRun, sz + 12 * stepRun + 3, stepRun, 3, 3 + (i + 1) * stepRise, 'stair'));
  boxes.push(box(sx + 5.5 + 12 * stepRun + 3, sz + 12 * stepRun + 3, 6, 6, 6, 'platform'));
  labels.push({ text: 'Caída 3 m / 6 m', x: sx + 10, y: G + 9, z: sz + 16, size: 1.2 });
  // Túnel bajo (agacharse / tumbarse): techo a 1,1 m
  const tx = O.x - 20;
  const tz = O.z + 14;
  boxes.push(box(tx, tz, 8, 3, 0.4, 'tunnel', true, 1.1));
  boxes.push(box(tx, tz - 1.7, 8, 0.4, 1.1, 'wall', false));
  boxes.push(box(tx, tz + 1.7, 8, 0.4, 1.1, 'wall', false));
  labels.push({ text: 'Túnel 1,1 m', x: tx, y: G + 3.4, z: tz, size: 1 });

  // ---- Hangar de vehículos: slalom de conos dentro del circuito, nombres de las plazas y letreros ----
  for (let i = 0; i < 9; i++) {
    const x = HANGAR.track.cx - 60 + i * 15;
    cylinders.push({ x, z: HANGAR.slalomZ + (i % 2 ? 6 : -6), r: 0.45, minY: G, maxY: G + 1.1, kind: 'cone' });
  }
  Object.keys(VEHICLE_TYPES).forEach((type, i) => {
    const { x, z } = vehicleBaySpot(i);
    labels.push({ text: VEHICLE_TYPES[type].name || type, x, y: G + 1.2, z: z + HANGAR.bay.d / 2 + 0.6, size: 0.7 });
  });
  labels.push({ text: 'ZONA TERRESTRE', x: HANGAR.ground.x, y: G + 4, z: HANGAR.ground.z + HANGAR.ground.d / 2, size: 1.6, sign: true });
  labels.push({ text: 'HELIPUERTO', x: (HANGAR.helipads[0].x + HANGAR.helipads[1].x) / 2, y: G + 4, z: HANGAR.helipads[0].z + HANGAR.helipadR, size: 1.6, sign: true });
  labels.push({ text: 'SALIDA / META', x: HANGAR.track.cx, y: G + 5, z: HANGAR.track.cz + HANGAR.track.r, size: 1.4, sign: true });
  labels.push({ text: 'Slalom', x: HANGAR.track.cx - 69, y: G + 2.5, z: HANGAR.slalomZ, size: 1 });

  // ---- Arena de bots y fauna: coberturas sueltas ----
  const arenaCover = [
    [-20, -14], [16, -18], [0, 7], [-22, 14], [20, 12], [-6, 22], [10, -6]
  ];
  for (const [dx, dz] of arenaCover) boxes.push(box(A.x + dx, A.z + dz, 5, 1, 2.2, 'wall', false));

  // ---- Vitrinas: pedestales bajos en tres filas ----
  const pedestals = [];
  for (let i = 0; i < SHOWCASE_COUNT; i++) {
    const row = Math.floor(i / 4);
    const col = i % 4;
    const p = { x: V.x - 19.5 + col * 13, z: V.z - 13 + row * 13, y: G + 0.3, size: 8 };
    pedestals.push(p);
    boxes.push(box(p.x, p.z, p.size, p.size, 0.3, 'pedestal'));
    labels.push({ text: `Vitrina ${i + 1}`, x: p.x, y: G + 1.2, z: p.z + p.size / 2 + 0.6, size: 0.8 });
  }

  // ---- Pasillo de estructuras: una de cada modelo, en filas ----
  const skip = new Set([...Object.keys(CASAS_3D), ...Object.keys(EVENTOS_3D)]); // casas: barrio; eventos: árbol de 100 m
  const keys = Object.keys(ERA_STRUCTURE_MODELS).filter((k) => !skip.has(k)).sort();
  const structures = [];
  // Filas de este a oeste, una fila nueva cuando no cabe (de 160 m de ancho)
  const rowStartX = E.x + 55;
  const rowEndX = E.x - 105;
  let x = rowStartX;
  let rowZ = E.z - 45;
  let rowDepth = 0;
  for (const key of keys) {
    const { w, d } = eraStructureSize(key);
    if (x - w < rowEndX) {
      x = rowStartX;
      rowZ += rowDepth + 12;
      rowDepth = 0;
    }
    const cx = x - w / 2;
    const cz = rowZ + d / 2;
    structures.push({ key, x: cx, y: G, z: cz, rotY: 0 });
    labels.push({ text: key, x: cx, y: G + 2.5, z: rowZ - 2, size: 0.9 });
    x -= w + 8;
    rowDepth = Math.max(rowDepth, d);
  }

  // ---- Barrio destructible: puntos de referencia de las casas (destructibleHouses.js las reparte alrededor) ----
  /** @type {Record<string, { name: string, x: number, z: number, radius: number }>} */
  const housePois = {};
  const poiKeys = ['salento', 'fincaOcaso', 'caserioEste', 'fincaPalma', 'bodegaRio', 'puestoNorte', 'puestoSur', 'lumberCamp'];
  poiKeys.forEach((key, i) => {
    housePois[key] = { name: key, x: B.x - 20 + (i % 2) * 40, z: B.z - 36 + Math.floor(i / 2) * 24, radius: 6 };
  });

  layoutCache = Object.freeze({ boxes, cylinders, decor, labels, floors, pedestals, structures, housePois });
  return layoutCache;
}

/** Contenedor de props del mapa normal, con todas sus listas vacías (foliage.js y los demás recorren estas claves). */
const PROP_KEYS = [
  'waxPalms', 'cloudTrees', 'stealthBushes', 'coffeeBushes', 'ferns', 'tallGrass', 'boulders', 'riverCobbles', 'riverFoam',
  'stoneWalls', 'coffeeSacks', 'barrels', 'woodenCarts', 'fences', 'fallenLogs', 'parkBenchesRustic', 'parkBenchesModern',
  'equestrianTrails', 'mossyPaths', 'stoneSteps', 'streetlightsMountain', 'streetlightsTwin', 'streetlightsLantern',
  'jungleTrees', 'junglePalms', 'guadua', 'plantains'
];
const INTERIOR_KEYS = [
  'beds', 'tables', 'chairs', 'cabinets', 'counters', 'benches', 'rugs', 'paintings', 'baskets', 'lamps', 'schoolDesks',
  'schoolChalkboards', 'restaurantTables', 'cafeBars', 'shopShelves', 'colonialSofas'
];

/**
 * Estado de generación del campo de pruebas, con la misma forma que el del Valle (shared/mapGen.js lo termina igual).
 * @param {number} seed
 * @returns {Generator<undefined, any, unknown>}
 */
export function* buildFlatTestMapSteps(seed) {
  const V = GRID_SIZE + 1;
  const heightGrid = new Float32Array(V * V).fill(FLAT_GROUND_Y);
  const surfaceGrid = new Uint8Array(V * V).fill(SURFACE.GRASS_VALLEY);
  const surfaceHeights = new Uint8Array(GRID_SIZE * GRID_SIZE).fill(FLAT_GROUND_Y);
  const colliders = new SpatialCollisionIndex(10);
  const exclusion = new SpatialExclusionGrid(8);
  const stealthBushGrid = new SpatialExclusionGrid(6);
  const getTerrainHeightAt = () => FLAT_GROUND_Y;
  const doors = [];
  const windows = [];
  const lootSpawns = [];
  const layout = testFieldLayout();

  for (const b of layout.boxes) {
    colliders.addBox(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, b.walkable, 'test_field', { kind: b.kind }, true);
  }
  for (const c of layout.cylinders) colliders.addCylinder(c.x, c.z, c.r, c.minY, c.maxY, 'test_field', { kind: c.kind });
  // Nada se coloca encima de lo fijo (los sorteos de sitio de las casas y del botín miran esta malla)
  for (const zone of [TEST_FIELD_ZONES.tiro, TEST_FIELD_ZONES.obstaculos, TEST_FIELD_ZONES.vitrinas, TEST_FIELD_ZONES.recepcion]) {
    exclusion.register(zone.x, zone.z, zone.radius);
  }
  yield;

  const base = {
    seed,
    V,
    heightGrid,
    surfaceGrid,
    colliders,
    exclusion,
    getTerrainHeightAt,
    // El terreno ya es plano: no hay nada que nivelar
    levelRectPlatform() {},
    doors,
    windows,
    addLootSpawn: (x, y, z, preferredType = null, onFlatStructure = false) => lootSpawns.push({ x, y, z, preferredType, onFlatStructure })
  };
  // Estructuras fijas: sin puntos de interés en el contexto, placeEraStructures solo pone las de la lista
  const eraStructures = placeEraStructures({ ...base, fixedEraStructures: layout.structures });
  yield;
  // Casas destructibles alrededor de los puntos del barrio (las mismas 5 casas del Valle)
  const destructibleHouses = placeDestructibleHouses({ ...base, ...layout.housePois });
  yield;

  const zones = Object.values(TEST_FIELD_ZONES);
  return {
    kind: 'flat',
    rng: () => 0.5,
    V,
    heightGrid,
    surfaceGrid,
    surfaceHeights,
    landmarks: zones.map((zone) => ({ name: zone.name, x: zone.x, z: zone.z, radius: zone.radius })),
    mountainPeaks: [],
    trailSegments: [],
    riverCrossings: [],
    buildings: [],
    eraStructures,
    destructibleHouses,
    ruinedHouses: [],
    caves: [],
    bridges: [],
    ruins: [],
    logPiles: [],
    doors,
    windows,
    interiorItems: Object.fromEntries(INTERIOR_KEYS.map((k) => [k, []])),
    cocoraMonument: null,
    helicopterWreck: null,
    christmasTree: null,
    blastCrater: null,
    props: Object.fromEntries(PROP_KEYS.map((k) => [k, []])),
    lootSpawns,
    wildlifeSpawns: [],
    colliders,
    exclusion,
    stealthBushGrid,
    getTerrainHeightAt,
    evaluateBridgeHeight: () => null
  };
}
