// tools/rust/huellaMalecon.mjs
// Huella de los sectores del Gran Malecón (shared/map/maleconMap.js), para compararlos con rust/cocora-map
// (docs/MIGRACION_RUST.md, «Fase 1d-2a»): sus datos horneados, las secciones del mapa de un sector y las respuestas de
// sus consultas. La huella misma es la de tools/rust/huellaValle.mjs.

import { createRNG } from '../../shared/math.js';
import { BLOCK, DEFAULT_MAP_SEED, GRID_SIZE, STORM_PHASES_LONG, SURFACE } from '../../shared/config.js';
import { MALECON_DATA } from '../../shared/map/maleconData.data.js';
import { MALECON_EXTRA_COLLIDERS } from '../../shared/map/maleconExtraColliders.data.js';
import { MALECON_RAILINGS } from '../../shared/map/maleconRailings.data.js';
import * as TRAZADO_SUR from '../../shared/map/maleconSouthLayout.js';
import * as UNIDO from '../../shared/map/maleconUnified.js';
import { SKATEPARK_DECK_Y } from '../../shared/map/skatepark.js';
import { SKATEPARK_HEIGHTS } from '../../shared/map/skateparkHeights.data.js';
import {
  commandBascule,
  corridorToWorldXZ,
  createBasculeControl,
  sampleRoadProfileCz,
  SOUTH_BANDS,
  SOUTH_BRIDGE,
  SOUTH_CANALS,
  worldToCorridorXZ
} from '../../shared/map/maleconSouthLayout.js';
import { bits, huella, shaLineas } from './huellaValle.mjs';
import { lineaEstado, PASOS_PUENTE } from './geometriaSur.mjs';

/** Los sectores con puerto en Rust (el mapa unido va aparte: seccionesUnido y consultasUnido). */
export const SECTORES = Object.freeze(['malecon_central', 'malecon_norte', 'malecon_sur']);

/**
 * Los datos horneados en rust/cocora-map/datos/malecon.bin, como los ve la huella.
 * @returns {Record<string, any>}
 */
export function datosMalecon() {
  return {
    data: MALECON_DATA,
    extra: MALECON_EXTRA_COLLIDERS,
    railings: MALECON_RAILINGS,
    config: { SURFACE, BLOCK, GRID_SIZE, DEFAULT_MAP_SEED, STORM_PHASES_LONG },
    // Las constantes exportadas de maleconSouthLayout.js (todas las que no son función): el trazado de la Zona Sur
    sur: Object.fromEntries(Object.entries(TRAZADO_SUR).filter(([, v]) => typeof v !== 'function')),
    // Las de maleconUnified.js (el mapa unido) y el piso del skatepark de la plaza del Sur
    unido: Object.fromEntries(Object.entries(UNIDO).filter(([, v]) => typeof v !== 'function')),
    skatepark: { SKATEPARK_DECK_Y, SKATEPARK_HEIGHTS }
  };
}

/**
 * Una línea `<ruta> <sha>` por pieza de los datos: cada clave de `data` (cada sector aparte), de `extra` y de
 * `railings`, `config` entera y cada constante de `sur`, `unido` y `skatepark`. La prueba de Rust la compara con lo
 * que lee de malecon.bin.
 * @returns {string[]}
 */
export function huellaDatosMalecon() {
  const d = datosMalecon();
  /** @type {Array<[string, any]>} */
  const piezas = [];
  for (const [k, v] of Object.entries(d.data)) {
    if (k === 'sectors') for (const [s, sv] of Object.entries(v)) piezas.push([`data.sectors.${s}`, sv]);
    else piezas.push([`data.${k}`, v]);
  }
  for (const k of ['extra', 'railings']) for (const [s, v] of Object.entries(d[k])) piezas.push([`${k}.${s}`, v]);
  piezas.push(['config', d.config]);
  for (const k of ['sur', 'unido', 'skatepark']) for (const [n, v] of Object.entries(d[k])) piezas.push([`${k}.${n}`, v]);
  return piezas.map(([ruta, v]) => `${ruta} ${shaLineas(huella(v, ruta))}`);
}

/** Claves de datos del mapa de un sector. Las que son función no se comparan como datos (van en consultasSector). */
export const CLAVES_SECTOR = Object.freeze([
  'mapId', 'sectorKey', 'worldHalf', 'seed', 'heightGrid', 'surfaceGrid', 'surfaceHeights', 'landmarks', 'mountainPeaks',
  'trailSegments', 'riverCrossings', 'buildings', 'eraStructures', 'destructibleHouses', 'ruinedHouses', 'caves',
  'bridges', 'ruins', 'logPiles', 'doors', 'windows', 'interiorItems', 'cocoraMonument', 'helicopterWreck', 'blastCrater',
  'props', 'lootSpawns', 'wildlifeSpawns', 'colliders', 'exclusion', 'waterLevel', 'riverFlowDir', 'riverCurrentSpeed',
  'playerSpawn', 'vehicleSpawns', 'southContext', 'basculeCabinWorld', 'movingColliders', 'maleconData',
  'maleconDestructibles', 'maleconTrees', 'attractions', 'BLOCK'
]);

/** Funciones del mapa de un sector: todas se comparan en consultasSector. */
export const FUNCIONES_SECTOR = Object.freeze([
  'getWaterFlowAt', 'getSafePromenadeRespawn', 'getRiverEdgeCz', 'getTerrainHeightAt', 'getGroundHeightAt',
  'getTerrainNormalAt', 'getSlopeAt', 'getSurfaceAt', 'getFloorBelowY', 'getTopSolidY', 'isInWater', 'isConcealedInBush',
  'findSafeLootPlacement', 'updateSouthClock'
]);

/**
 * Las piezas que mueve el reloj (`movingColliders`), sin sus funciones: los colisionadores de cada lista.
 * @param {any} map
 */
export const seccionMoviles = (map) => ({
  every: map.movingColliders.every.map((/** @type {any} */ m) => m.col),
  leaf: map.movingColliders.leaf.map((/** @type {any} */ m) => m.col)
});

/** Datos del contexto de la Zona Sur (`createSouthContext`), y sus funciones: se comparan en consultasSueloSur. */
export const CLAVES_CONTEXTO_SUR = Object.freeze(['profile', 'frame', 'aleta', 'clock', 'bascule']);
export const FUNCIONES_CONTEXTO_SUR = Object.freeze(['basculeState', 'basculePassable', 'aletaZone', 'canalWaterAt', 'canalUnderDeck']);
/** Funciones del marco de la Calle 72 (`calle72Frame`): se comparan en malecon_sur_geometria.txt. */
export const FUNCIONES_MARCO_C72 = Object.freeze(['toLocal', 'toCorridor']);

/**
 * `southContext` sin sus funciones: `null` en Central y Norte. Falla si el contexto o su marco traen una clave nueva.
 * @param {any} ctx
 */
export function seccionContextoSur(ctx) {
  if (ctx == null) return null;
  const revisar = (/** @type {any} */ o, /** @type {readonly string[]} */ datos, /** @type {readonly string[]} */ funciones, /** @type {string} */ nombre) => {
    const nuevas = Object.keys(o).filter((k) => !(typeof o[k] === 'function' ? funciones : datos).includes(k));
    if (nuevas.length) throw new Error(`${nombre} trae claves nuevas: ${nuevas.join(', ')} (agrégalas a huellaMalecon.mjs y a Rust)`);
    const faltan = [...datos, ...funciones].filter((k) => !(k in o));
    if (faltan.length) throw new Error(`${nombre} ya no trae: ${faltan.join(', ')}`);
  };
  revisar(ctx, CLAVES_CONTEXTO_SUR, FUNCIONES_CONTEXTO_SUR, 'southContext');
  revisar(ctx.frame, ['cx0', 'cz0', 'slope'], FUNCIONES_MARCO_C72, 'southContext.frame');
  return {
    profile: ctx.profile,
    frame: { cx0: ctx.frame.cx0, cz0: ctx.frame.cz0, slope: ctx.frame.slope },
    aleta: ctx.aleta,
    clock: ctx.clock,
    bascule: ctx.bascule
  };
}

/**
 * Secciones del mapa de un sector. Falla si sobra o falta un dato de CLAVES_SECTOR o una función de FUNCIONES_SECTOR.
 * @param {any} map
 */
export function seccionesSector(map) {
  const claves = Object.keys(map);
  const datosNuevos = claves.filter((k) => typeof map[k] !== 'function' && !CLAVES_SECTOR.includes(k));
  if (datosNuevos.length) throw new Error(`${map.mapId} trae datos nuevos: ${datosNuevos.join(', ')} (agrégalos a CLAVES_SECTOR y a Rust)`);
  const funcionesNuevas = claves.filter((k) => typeof map[k] === 'function' && !FUNCIONES_SECTOR.includes(k));
  if (funcionesNuevas.length) {
    throw new Error(`${map.mapId} trae funciones nuevas: ${funcionesNuevas.join(', ')} (agrégalas a FUNCIONES_SECTOR, a consultasSector y a Rust)`);
  }
  const faltan = [...CLAVES_SECTOR, ...FUNCIONES_SECTOR].filter((k) => !(k in map));
  if (faltan.length) throw new Error(`${map.mapId} ya no trae: ${faltan.join(', ')}`);
  /** @type {Record<string, any>} */
  const out = {};
  for (const k of CLAVES_SECTOR) out[k] = map[k];
  out.colliders = map.colliders.allColliders;
  out.exclusion = { buckets: map.exclusion.buckets, large: map.exclusion.large };
  out.movingColliders = seccionMoviles(map);
  out.southContext = seccionContextoSur(map.southContext);
  return out;
}

/** Puntos no finitos de las líneas `limite`. */
const LIMITES = Object.freeze([
  [NaN, 0, 0], [0, 0, NaN], [0, NaN, 0], [Infinity, 0, 0], [-Infinity, 0, 5], [0, 0, Infinity], [5, -Infinity, 5],
  [-0, -0, -0], [NaN, NaN, NaN]
]);

/** Tiempos fijos del reloj de atracciones en las consultas `reloj`. */
const RELOJES = Object.freeze([0, 0.05, 1, 2.5, 10, 33.3, 60, 125.75, 600, 3599.9, 86400]);

/**
 * Respuestas de las consultas de un sector (rust/cocora-map/src/malecon/sector.rs, `Sector::consultas`, genera los
 * mismos puntos): 50 en el centro exacto de colisionadores al azar, 2.950 cerca de colisionadores, en la franja del
 * paseo y en todo el marco, 9 en puntos no finitos, 200 de getSafePromenadeRespawn y 40 del reloj de atracciones. En la Zona
 * Sur sigue la secuencia `puente` del levadizo: tras cada paso, el sha de las piezas móviles y el de qué colisionadores están
 * encendidos. Mueve el reloj: después de ellas el mapa queda en el reloj 0 (y el levadizo con su mando nuevo).
 * @param {any} map
 * @returns {string[]}
 */
export function consultasSector(map) {
  return consultasDeMapa(map, {
    semilla: 20261226,
    corredor: [-235, 235, -45, 30],
    moviles: (m) => shaLineas(huella(seccionMoviles(m), 'movingColliders'))
  });
}

/**
 * Las consultas comunes a un sector y al mapa unido.
 * @param {any} map
 * @param {{ semilla: number, corredor: number[], moviles: (map: any) => string,
 *   extra?: (u: (a: number, b: number) => number, lineas: string[]) => void }} o
 *   corredor: [cx mínimo, cx máximo, cz mínimo, cz máximo] de los puntos del paseo; moviles: el sha de las piezas que mueve
 *   el reloj; extra: líneas propias del mapa, después de las de respawn
 * @returns {string[]}
 */
function consultasDeMapa(map, o) {
  const rng = createRNG(o.semilla);
  const u = (a, b) => a + (b - a) * rng();
  const flag = (b) => (b ? '1' : '0');
  const cols = map.colliders.allColliders;
  const half = map.worldHalf;
  const centro = (c) => (c.type === 'cylinder' ? [c.x, c.z] : [(c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2]);
  /** @type {string[]} */
  const lineas = [];
  const consulta = (wx, wy, wz) => {
    const g = map.getGroundHeightAt(wx, wz);
    const gr = map.getGroundHeightAt(wx, wz, wy);
    const f = map.getFloorBelowY(wx, wy, wz);
    const top = map.getTopSolidY(wx, wz);
    const agua = map.isInWater(wx, wy, wz);
    const sup = map.getSurfaceAt(wx, wz);
    const ter = map.getTerrainHeightAt(wx, wz);
    const pend = map.getSlopeAt(wx, wz);
    const n = map.getTerrainNormalAt(wx, wz);
    const [cx] = worldToCorridorXZ(wx, wz);
    const borde = map.getRiverEdgeCz(cx);
    const flujo = map.getWaterFlowAt(wx, wz, { x: 0, z: 0 });
    const s = map.findSafeLootPlacement(wx, wy, wz);
    lineas.push(
      `consulta ${[wx, wy, wz].map(bits).join(' ')} = ${[g, gr, f, top].map(bits).join(' ')} ${flag(agua)} ${sup} ` +
        `${[ter, pend, n.x, n.y, n.z, borde, flujo.x, flujo.z, s.x, s.y, s.z].map(bits).join(' ')} ${flag(s.onFlatStructure)}`
    );
  };
  for (let i = 0; i < 50; i++) {
    const c = cols[Math.floor(rng() * cols.length)];
    const [cx, cz] = centro(c);
    consulta(cx, c.maxY - 0.5, cz);
  }
  for (let i = 0; i < 2950; i++) {
    const t = rng();
    if (t < 0.4) {
      const c = cols[Math.floor(rng() * cols.length)];
      const [cx, cz] = centro(c);
      const x = cx + u(-2, 2);
      const y = c.maxY + u(-1.5, 0.5);
      const z = cz + u(-2, 2);
      consulta(x, y, z);
    } else if (t < 0.8) {
      const cx = u(o.corredor[0], o.corredor[1]);
      const cz = u(o.corredor[2], o.corredor[3]);
      const y = u(-3, 8);
      const [x, z] = corridorToWorldXZ(cx, cz);
      consulta(x, y, z);
    } else {
      const x = u(-half, half);
      const z = u(-half, half);
      const y = u(-5, 40);
      consulta(x, y, z);
    }
  }
  // Coordenadas que no son finitas (una posición rota que llega de otro error): `riverAt` e `isInWater` comparan con `>=` y
  // `>`, así que con NaN sí hay río. Solo las consultas que no recorren el índice (con Infinity, queryNear no termina)
  for (const [x, y, z] of LIMITES) {
    const flujo = map.getWaterFlowAt(x, z, { x: 0, z: 0 });
    const [cx] = worldToCorridorXZ(x, z);
    // (los bits de un NaN, su signo y su carga, cambian con la CPU y no se ven desde JS: todo NaN se escribe `nan`)
    const b = (/** @type {number} */ v) => (Number.isNaN(v) ? 'nan' : bits(v));
    lineas.push(
      `limite ${[x, y, z].map(b).join(' ')} = ${b(map.getTerrainHeightAt(x, z))} ${flag(map.isInWater(x, y, z))} ` +
        `${map.getSurfaceAt(x, z)} ${[map.getRiverEdgeCz(cx), flujo.x, flujo.z].map(b).join(' ')}`
    );
  }
  for (let i = 0; i < 200; i++) {
    const x = u(-half, half);
    const z = u(-half, half);
    const r = map.getSafePromenadeRespawn(x, z);
    lineas.push(`respawn ${bits(x)} ${bits(z)} = ${[r.x, r.y, r.z].map(bits).join(' ')}`);
  }
  o.extra?.(u, lineas);
  const tiempos = [...RELOJES];
  while (tiempos.length < 40) tiempos.push(u(0, 7200));
  for (const t of tiempos) {
    map.updateSouthClock(t);
    lineas.push(`reloj ${bits(t)} = ${o.moviles(map)}`);
  }
  const ctx = map.southContext;
  if (ctx) {
    for (const [t, orden] of PASOS_PUENTE) {
      const hizo = orden ? flag(commandBascule(ctx.bascule, t, orden)) : '-';
      map.updateSouthClock(t);
      const moviles = o.moviles(map);
      const encendidos = shaLineas([cols.map((c) => (c.enabled === false ? '0' : '1')).join('')]);
      lineas.push(`puente ${bits(t)} ${orden ?? '-'} = ${hizo} ${lineaEstado(ctx.basculeState())} ${moviles} ${encendidos}`);
    }
    ctx.bascule = createBasculeControl();
  }
  map.updateSouthClock(0);
  return lineas;
}

/** Claves de datos del mapa unido (`generateMap(seed, 'malecon_rio')`). Las que son función van en consultasUnido. */
export const CLAVES_UNIDO = Object.freeze([
  'mapId', 'sectorKey', 'worldHalf', 'seed', 'heightGrid', 'surfaceGrid', 'surfaceHeights', 'landmarks', 'mountainPeaks',
  'trailSegments', 'riverCrossings', 'buildings', 'eraStructures', 'destructibleHouses', 'ruinedHouses', 'caves',
  'bridges', 'ruins', 'logPiles', 'doors', 'windows', 'interiorItems', 'cocoraMonument', 'helicopterWreck', 'blastCrater',
  'props', 'lootSpawns', 'wildlifeSpawns', 'colliders', 'exclusion', 'waterLevel', 'riverFlowDir', 'riverCurrentSpeed',
  'playerSpawn', 'vehicleSpawns', 'stormPhases', 'stormStart', 'maleconData', 'maleconDestructibles', 'maleconTrees',
  'attractions', 'southContext', 'basculeCabinWorld', 'BLOCK'
]);

/** Funciones del mapa unido: todas se comparan en consultasUnido. */
export const FUNCIONES_UNIDO = Object.freeze([
  'getWaterFlowAt', 'getRiverEdgeCz', 'getSafePromenadeRespawn', 'clampStormCenter', 'limitPosition', 'updateSouthClock',
  'getTerrainHeightAt', 'getGroundHeightAt', 'getTerrainNormalAt', 'getSlopeAt', 'getSurfaceAt', 'getFloorBelowY',
  'getTopSolidY', 'isInWater', 'isConcealedInBush', 'findSafeLootPlacement'
]);

/**
 * Los colisionadores del mapa unido que mueve el reloj (`meta.moving`), en su orden.
 * @param {any} map
 */
export const movilesUnido = (map) => map.colliders.allColliders.filter((/** @type {any} */ c) => c.meta?.moving);

/**
 * Secciones del mapa unido. Falla si sobra o falta un dato de CLAVES_UNIDO o una función de FUNCIONES_UNIDO.
 * @param {any} map
 */
export function seccionesUnido(map) {
  const claves = Object.keys(map);
  const datosNuevos = claves.filter((k) => typeof map[k] !== 'function' && !CLAVES_UNIDO.includes(k));
  if (datosNuevos.length) throw new Error(`${map.mapId} trae datos nuevos: ${datosNuevos.join(', ')} (agrégalos a CLAVES_UNIDO y a Rust)`);
  const funcionesNuevas = claves.filter((k) => typeof map[k] === 'function' && !FUNCIONES_UNIDO.includes(k));
  if (funcionesNuevas.length) {
    throw new Error(`${map.mapId} trae funciones nuevas: ${funcionesNuevas.join(', ')} (agrégalas a FUNCIONES_UNIDO, a consultasUnido y a Rust)`);
  }
  const faltan = [...CLAVES_UNIDO, ...FUNCIONES_UNIDO].filter((k) => !(k in map));
  if (faltan.length) throw new Error(`${map.mapId} ya no trae: ${faltan.join(', ')}`);
  /** @type {Record<string, any>} */
  const out = {};
  for (const k of CLAVES_UNIDO) out[k] = map[k];
  out.colliders = map.colliders.allColliders;
  out.exclusion = { buckets: map.exclusion.buckets, large: map.exclusion.large };
  out.southContext = seccionContextoSur(map.southContext);
  return out;
}

/** Márgenes de `limitPosition` en las líneas `zona`. */
const MARGENES_ZONA = Object.freeze([0, 1.2, 5, 30]);

/**
 * Respuestas de las consultas del mapa unido (rust/cocora-map/src/malecon/unido/secciones.rs, `MapaUnido::consultas`, genera
 * los mismos puntos): las de consultasSector con el paseo de todo el malecón, y tras las de respawn 50 `centro`
 * (clampStormCenter) y 50 `zona` (limitPosition). Mueven el reloj: al final queda en 0 y el levadizo con su mando nuevo.
 * @param {any} map
 * @returns {string[]}
 */
export function consultasUnido(map) {
  const { cx0, cx1 } = UNIDO.unifiedBounds();
  return consultasDeMapa(map, {
    semilla: 20261235,
    corredor: [cx0, cx1, -60, 40],
    moviles: (m) => shaLineas(huella(movilesUnido(m), 'moviles')),
    extra: (u, lineas) => {
      for (let i = 0; i < 50; i++) {
        const x = u(-900, 900);
        const z = u(-900, 900);
        const radio = u(0, 1000);
        const c = map.clampStormCenter(x, z, radio);
        lineas.push(`centro ${[x, z, radio].map(bits).join(' ')} = ${bits(c.x)} ${bits(c.z)}`);
      }
      for (let i = 0; i < 50; i++) {
        const x = u(-900, 900);
        const z = u(-900, 900);
        const margen = MARGENES_ZONA[i % 4];
        const p = map.limitPosition(x, z, margen);
        lineas.push(`zona ${[x, z, margen].map(bits).join(' ')} = ${bits(p.x)} ${bits(p.z)}`);
      }
    }
  });
}

/**
 * Secciones de la Zona Sur que no dependen de colisionadores (fase 1d-2b-1; las demás son de la 1d-2b-2).
 */
export const SECCIONES_SUELO_SUR = Object.freeze([
  'mapId', 'sectorKey', 'worldHalf', 'seed', 'heightGrid', 'surfaceGrid', 'surfaceHeights', 'landmarks', 'lootSpawns',
  'vehicleSpawns', 'playerSpawn', 'waterLevel', 'riverFlowDir', 'riverCurrentSpeed', 'southContext', 'basculeCabinWorld'
]);

/**
 * Las secciones SECCIONES_SUELO_SUR del mapa de la Zona Sur (con las comprobaciones de seccionesSector).
 * @param {any} map
 */
export function seccionesSueloSur(map) {
  const todas = seccionesSector(map);
  return Object.fromEntries(SECCIONES_SUELO_SUR.map((k) => [k, todas[k]]));
}

/**
 * Respuestas del suelo de la Zona Sur, sin colisionadores (rust/cocora-map/src/malecon/sur/suelo.rs,
 * `SueloSur::consultas`, genera los mismos puntos): 3.000 `suelo` (40 % en el corredor, 30 % en los caños, 30 % en todo
 * el marco), las 9 `limite` y la secuencia `puente` del levadizo con 25 puntos sobre su tablero tras cada paso. Al
 * final el mando vuelve a `createBasculeControl()` y el reloj a 0.
 * @param {any} map
 * @returns {string[]}
 */
export function consultasSueloSur(map) {
  const rng = createRNG(20261229);
  const u = (/** @type {number} */ a, /** @type {number} */ b) => a + (b - a) * rng();
  const flag = (/** @type {boolean} */ b) => (b ? '1' : '0');
  const half = map.worldHalf;
  const perfil = map.maleconData.roadProfile;
  const ctx = map.southContext;
  /** @type {string[]} */
  const lineas = [];
  const enCorredor = (/** @type {number} */ cx, /** @type {number} */ off) => corridorToWorldXZ(cx, sampleRoadProfileCz(perfil, cx) + off);
  const suelo = (/** @type {number} */ wx, /** @type {number} */ wy, /** @type {number} */ wz) => {
    const [cx] = worldToCorridorXZ(wx, wz);
    const f = map.getWaterFlowAt(wx, wz, { x: 0, z: 0 });
    lineas.push(
      `suelo ${[wx, wy, wz].map(bits).join(' ')} = ${bits(map.getTerrainHeightAt(wx, wz))} ${map.getSurfaceAt(wx, wz)} ` +
        `${flag(map.isInWater(wx, wy, wz))} ${[map.getRiverEdgeCz(cx), f.x, f.z].map(bits).join(' ')}`
    );
  };
  for (let i = 0; i < 3000; i++) {
    const t = rng();
    let x;
    let z;
    if (t < 0.4) {
      const cx = u(-285, 585);
      [x, z] = enCorredor(cx, u(-70, 90));
    } else if (t < 0.7) {
      const c = SOUTH_CANALS[Math.floor(rng() * SOUTH_CANALS.length)];
      const cx = u(c.cx - (c.deckHalf + 10), c.cx + (c.deckHalf + 10));
      [x, z] = enCorredor(cx, u(-40, 520));
    } else {
      x = u(-half, half);
      z = u(-half, half);
    }
    suelo(x, u(-5, 5), z);
  }
  // (los bits de un NaN cambian con la CPU: todo NaN se escribe `nan`, como en consultasSector)
  const b = (/** @type {number} */ v) => (Number.isNaN(v) ? 'nan' : bits(v));
  for (const [x, y, z] of LIMITES) {
    const f = map.getWaterFlowAt(x, z, { x: 0, z: 0 });
    const [cx] = worldToCorridorXZ(x, z);
    lineas.push(
      `limite ${[x, y, z].map(b).join(' ')} = ${b(map.getTerrainHeightAt(x, z))} ${flag(map.isInWater(x, y, z))} ` +
        `${map.getSurfaceAt(x, z)} ${[map.getRiverEdgeCz(cx), f.x, f.z].map(b).join(' ')}`
    );
  }
  const c = SOUTH_CANALS.find((k) => k.bascule);
  for (const [t, orden] of PASOS_PUENTE) {
    const hizo = orden ? flag(commandBascule(ctx.bascule, t, orden)) : '-';
    map.updateSouthClock(t);
    lineas.push(`puente ${bits(t)} ${orden ?? '-'} = ${hizo} ${lineaEstado(ctx.basculeState())}`);
    for (let i = 0; i < 25; i++) {
      const cx = u(c.cx - c.deckHalf, c.cx + c.deckHalf);
      const [x, z] = enCorredor(cx, u(SOUTH_BRIDGE.parapetOuter - 1, SOUTH_BANDS.westWalkOuter + 1));
      suelo(x, u(-5, 5), z);
    }
  }
  ctx.bascule = createBasculeControl();
  map.updateSouthClock(0);
  return lineas;
}
