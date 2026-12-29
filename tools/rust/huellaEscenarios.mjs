// tools/rust/huellaEscenarios.mjs
// Huella de los escenarios del modo Resurgimiento (shared/map/scenarios/), para compararlos con rust/cocora-map
// (docs/MIGRACION_RUST.md, «Fase 1d-1»): sus datos horneados, las secciones del mapa armado y las respuestas de sus
// consultas. La huella misma es la de tools/rust/huellaValle.mjs.

import { createRNG } from '../../shared/math.js';
import { PUEBLO_ATOMICO_MODELS } from '../../shared/map/scenarios/puebloAtomico.data.js';
import { CARGUERO_MODELS, CONTAINER_FLOOR_Y } from '../../shared/map/scenarios/carguero.data.js';
import * as BARCO from '../../shared/map/scenarios/barco.data.js';
import { CASTILLO_RINGS } from '../../shared/map/scenarios/castillo.data.js';
import { bits, CLAVES_MAPA, LISTAS_PROPS } from './huellaValle.mjs';

/** Los ids de los escenarios. */
export const ESCENARIOS = Object.freeze(['pueblo_atomico', 'carguero', 'castillo_san_felipe']);

/** Constantes del barco que se hornean (barco.data.js), en el orden en que van a escenarios/datos.rs. */
const CONSTANTES_BARCO = Object.freeze([
  'SHIP_DECK', 'SHIP_PROFILE', 'SHIP_HATCHES', 'SHIP_STAIRS', 'SHIP_FUNNEL', 'SHIP_DOORS', 'SHIP_WINDOWS',
  'SHIP_CYLINDERS', 'SHIP_BOXES'
]);

/**
 * Los datos horneados en rust/cocora-map/src/escenarios/datos.rs, como los ve la huella. De cada modelo solo cuentan
 * `dims` y `boxes`: `file` y `node` son del dibujo. Falla si barco.data.js trae una constante nueva.
 * @returns {Record<string, any>}
 */
export function datosEscenarios() {
  const extra = Object.keys(BARCO).filter((k) => !CONSTANTES_BARCO.includes(k));
  if (extra.length) throw new Error(`barco.data.js trae datos nuevos: ${extra.join(', ')} (agrégalos a CONSTANTES_BARCO y a Rust)`);
  const modelos = (/** @type {Record<string, any>} */ m) =>
    Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { dims: v.dims, boxes: v.boxes }]));
  return {
    PUEBLO_ATOMICO_MODELS: modelos(PUEBLO_ATOMICO_MODELS),
    CARGUERO_MODELS: modelos(CARGUERO_MODELS),
    CONTAINER_FLOOR_Y,
    CASTILLO_RINGS,
    ...Object.fromEntries(CONSTANTES_BARCO.map((k) => [k, /** @type {any} */ (BARCO)[k]]))
  };
}

/** Claves de datos comunes a los dos escenarios (las del Valle y las de scenarioBase.js). */
const COMUNES = Object.freeze([
  ...CLAVES_MAPA,
  'playBounds', 'stormStart', 'stormPhases', 'groundHalf', 'drawGround', 'biome', 'spawnPoints', 'teamBases',
  'scenarioPieces'
]);

/** Claves de datos de cada escenario. Las que son función no se comparan como datos (van en consultasEscenario). */
export const CLAVES_ESCENARIO = Object.freeze({
  pueblo_atomico: Object.freeze([...COMUNES, 'groundStyle', 'scenarioProps']),
  carguero: Object.freeze([
    ...COMUNES, 'multiLevel', 'navRamps', 'navAgent', 'seaLevel', 'fenceStyle', 'boundsWarning', 'ship', 'teamSlots',
    'containers', 'containerBaseY'
  ]),
  castillo_san_felipe: Object.freeze([
    ...COMUNES, 'physicsHeightGrid', 'collisionMesh', 'groundStyle', 'groundCover', 'plantProps', 'seaLevel',
    'fenceStyle', 'teamSlots'
  ])
});

/**
 * Secciones de un escenario armado: como seccionesMapa del Valle, con la lista de claves del escenario. Falla si falta
 * una clave de la lista, si sobra un dato que no está en ella o si `props` trae una lista nueva.
 * @param {any} map
 */
export function seccionesEscenario(map) {
  const claves = /** @type {readonly string[] | undefined} */ (/** @type {any} */ (CLAVES_ESCENARIO)[map.mapId]);
  if (!claves) throw new Error(`no es un escenario: ${map.mapId}`);
  const extra = Object.keys(map).filter((k) => typeof map[k] !== 'function' && !claves.includes(k));
  if (extra.length) throw new Error(`${map.mapId} trae datos nuevos: ${extra.join(', ')} (agrégalos a CLAVES_ESCENARIO y a Rust)`);
  const faltan = claves.filter((k) => !(k in map));
  if (faltan.length) throw new Error(`${map.mapId} ya no trae: ${faltan.join(', ')}`);
  const listas = Object.keys(map.props).filter((k) => !LISTAS_PROPS.includes(k));
  if (listas.length) throw new Error(`props trae listas nuevas: ${listas.join(', ')} (agrégalas a LISTAS_PROPS y a Rust)`);
  /** @type {Record<string, any>} */
  const out = {};
  for (const k of claves) if (k !== 'props') out[k] = map[k];
  out.colliders = map.colliders.allColliders;
  out.exclusion = { buckets: map.exclusion.buckets, large: map.exclusion.large };
  for (const k of LISTAS_PROPS) out[`props.${k}`] = map.props[k];
  return out;
}

/**
 * Respuestas de las consultas de un escenario (rust/cocora-map/src/escenarios/mod.rs, `Escenario::consultas`, genera
 * los mismos puntos): 50 en el centro exacto de colisionadores al azar, 2.950 cerca de colisionadores, en el área
 * jugable (con 3 m de más) y en todo el marco, 100 de clampStormCenter y 500 de getBlock.
 * @param {any} map
 * @returns {string[]}
 */
export function consultasEscenario(map) {
  const rng = createRNG(20261225);
  const u = (a, b) => a + (b - a) * rng();
  const flag = (b) => (b ? '1' : '0');
  const cols = map.colliders.allColliders;
  const b = map.playBounds;
  const centro = (c) => (c.type === 'cylinder' ? [c.x, c.z] : [(c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2]);
  /** @type {string[]} */
  const lineas = [];
  // La línea `consulta` del Valle y, al final: suelo sin refY, terreno, superficie, pendiente y normal del terreno
  const consulta = (wx, wy, wz) => {
    const f = map.getFloorBelowY(wx, wy, wz);
    const t = map.getTopSolidY(wx, wz);
    const a = map.isInWater(wx, wy, wz);
    const m = map.isConcealedInBush(wx, wz);
    const s = map.findSafeLootPlacement(wx, wy, wz);
    const g = map.getGroundHeightAt(wx, wz);
    const h = map.getTerrainHeightAt(wx, wz);
    const sup = map.getSurfaceAt(wx, wz);
    const pend = map.getSlopeAt(wx, wz);
    const n = map.getTerrainNormalAt(wx, wz);
    lineas.push(
      `consulta ${[wx, wy, wz].map(bits).join(' ')} = ${[f, t].map(bits).join(' ')} ${flag(a)} ${flag(m)} ` +
        `${[s.x, s.y, s.z].map(bits).join(' ')} ${flag(s.onFlatStructure)} ${[g, h].map(bits).join(' ')} ${sup} ` +
        `${[pend, n.x, n.y, n.z].map(bits).join(' ')}`
    );
  };
  for (let i = 0; i < 50; i++) {
    const c = cols[Math.floor(rng() * cols.length)];
    const [cx, cz] = centro(c);
    consulta(cx, c.maxY - 0.5, cz);
  }
  for (let i = 0; i < 2950; i++) {
    const t = rng();
    if (t < 0.5) {
      const c = cols[Math.floor(rng() * cols.length)];
      const [cx, cz] = centro(c);
      const x = cx + u(-2, 2);
      const y = c.maxY + u(-1.5, 0.5);
      const z = cz + u(-2, 2);
      consulta(x, y, z);
    } else if (t < 0.85) {
      const x = u(b.minX - 3, b.maxX + 3);
      const y = u(0, 40);
      const z = u(b.minZ - 3, b.maxZ + 3);
      consulta(x, y, z);
    } else {
      const x = u(-330, 330);
      const y = u(-5, 80);
      const z = u(-330, 330);
      consulta(x, y, z);
    }
  }
  for (let i = 0; i < 100; i++) {
    const x = u(-120, 120);
    const z = u(-120, 120);
    const s = map.clampStormCenter(x, z);
    lineas.push(`tormenta ${bits(x)} ${bits(z)} = ${bits(s.x)} ${bits(s.z)}`);
  }
  for (let i = 0; i < 500; i++) {
    const gx = Math.floor(rng() * 322) - 1;
    const gy = Math.floor(rng() * 4);
    const gz = Math.floor(rng() * 322) - 1;
    lineas.push(`bloque ${gx} ${gy} ${gz} = ${map.getBlock(gx, gy, gz)}`);
  }
  return lineas;
}
