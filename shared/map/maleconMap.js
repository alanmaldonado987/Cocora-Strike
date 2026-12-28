// @ts-check
// shared/map/maleconMap.js
// Generador determinista compartido (cliente y servidor) para cada uno de los 3 mapas independientes
// del "Gran Malecón del Río" (Barranquilla):
//   - malecon_sur     (Sector Sur — Entrada Sur y Puente Campiña)
//   - malecon_central (Sector Central — Glorieta Calle 72, Skatepark y Estatua de Shakira)
//   - malecon_norte   (Sector Norte — Zona Gastronómica, Pabellón de Cristal, Luna del Río, Carrusel y Caimán del Río)
// Mantiene la misma interfaz que CocoraMap para que combate, explosivos, tormenta, botín y física compartida
// funcionen de forma transparente en todos los mapas.

import { BLOCK, DEFAULT_MAP_SEED, GRID_SIZE, SURFACE } from '../config.js';
import { createRNG } from '../math.js';
import { maleconSectorKey, sanitizeMapId } from '../maps.js';
import { SpatialCollisionIndex, SpatialExclusionGrid } from '../spatial.js';
import { resolveSlidingHorizontal } from '../physics/collision.js';
import { MALECON_DATA } from './maleconData.data.js';
import { MALECON_RAILINGS } from './maleconRailings.data.js';
import { RIVER_WALL, riverWallCz, riverWallPosts } from './maleconRiverWall.js';
import { FRUIT_TREE } from '../fruitTrees.js';
import { FERRIS_LIFT, FERRIS_PLATFORM, ferrisPlatformStrips, getFerrisCabinPose, rotatedSlabStrips } from './ferrisRide.js';
import { PAVILION_SLAB } from './maleconOpenings.js';
import { MALECON_EXTRA_COLLIDERS } from './maleconExtraColliders.data.js';
import {
  addBasculeLeafMovers,
  addCarouselMovers,
  addFerrisCabinMovers,
  addSouthParkMovers,
  carouselDeckStrips,
  createMovingColliders
} from './maleconMovingColliders.js';
import {
  aletaLegPosts,
  staggeredTreeFlat,
  ALETA,
  waterCurrentSpeed,
  CALLE72_ARM,
  CALLE72_CENTER_CX,
  SOUTH_BANDS,
  SOUTH_BRIDGE,
  SOUTH_CANALS,
  SOUTH_PROMENADE_END,
  southShoreEdgeOff,
  southShorePatchAt,
  southCanalCutSpan,
  southRiverRailAt,
  SOUTH_FURNITURE_SIZE,
  aletaDistance,
  aletaPlazaProps,
  basculeCabin,
  basculePortalLegPosts,
  calle72Frame,
  corridorToWorldXZ,
  createSouthContext,
  isSouthTreeHidden,
  relocateOffSouthFeatures,
  sampleRoadProfileCz,
  southCanalAt,
  southCanalInland,
  southIndustrialBlocked,
  southIndustrialColliders,
  southIndustrialLoot,
  southPlazaColliders,
  southParkingStallPose,
  southCityColliders,
  southSandField,
  groveTreeRadius,
  SOUTH_PLAZA,
  southPromenadeBands,
  southPromenadeFurniture,
  southRiverEdgeShift,
  southWestFenceSegments,
  southWestLamps,
  SOUTH_LAWN_CURB,
  southLawnCurbPoints,
  worldToCorridorXZ
} from './maleconSouthLayout.js';
import { dcos, dsin } from '../detMath.js';

const SQRT1_2 = Math.SQRT1_2;

/**
 * Postes de colisión de las barandas del GLB (Central y Norte): cada caja [minX, maxX, minY, maxY, minZ, maxZ] es el
 * envolvente de un tramo recto en diagonal. De sus dos diagonales se toma la que corre pegada a la orilla del río
 * (riverEdgeProfile: [cx, cz] de la orilla); los postes van cada 0.45 m sobre ella.
 * @param {number[][]} boxes
 * @param {number[][]} edgeProfile
 * @returns {Array<{ x: number, z: number, half: number, minY: number, maxY: number }>}
 */
export function railingBoxPosts(boxes, edgeProfile) {
  const S = Math.SQRT1_2;
  const edgeCz = (cx) => sampleRoadProfileCz(edgeProfile, cx);
  const offEdge = (x, z) => Math.abs((-x + z) * S - edgeCz((x + z) * S));
  /** @type {Array<{ x: number, z: number, half: number, minY: number, maxY: number }>} */
  const out = [];
  for (const b of boxes || []) {
    const [x0, x1, y0, y1, z0, z1] = b;
    // Tramo corto o delgado (no diagonal): postes a lo largo de su lado largo
    const thin = Math.min(x1 - x0, z1 - z0) < 0.8;
    const along = [[x0, z0, x1, z1], [x0, z1, x1, z0]];
    let seg = along[0];
    if (thin) {
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      seg = x1 - x0 >= z1 - z0 ? [x0, cz, x1, cz] : [cx, z0, cx, z1];
    } else {
      const score = (q) => offEdge(q[0], q[1]) + offEdge(q[2], q[3]);
      seg = score(along[0]) <= score(along[1]) ? along[0] : along[1];
    }
    const len = Math.hypot(seg[2] - seg[0], seg[3] - seg[1]);
    const n = Math.max(1, Math.ceil(len / 0.45));
    for (let i = 0; i <= n; i++) {
      out.push({ x: seg[0] + ((seg[2] - seg[0]) * i) / n, z: seg[1] + ((seg[3] - seg[1]) * i) / n, half: 0.2, minY: Math.min(y0, 0.24), maxY: y1 });
    }
  }
  return out;
}

/**
 * Vías de unión del mapa unido (UNIFIED_ROAD_LINKS de maleconUnified.js) en el marco de corredor de cada sector:
 * polilíneas [cx, cz] y medio ancho. Copia aquí para no importar maleconUnified.js (que importa este módulo); una prueba
 * comprueba que coinciden. Ningún árbol del modelo se planta sobre ellas.
 */
export const SECTOR_LINK_ROADS = Object.freeze({
  central: Object.freeze([
    // Entrada del Central: de la avenida a su calle de atrás (unido cx -554 → Central cx 100)
    Object.freeze({ points: Object.freeze([[100, 24.06], [100, 337.56]]), half: 3.5 }),
    // Calle de atrás del Central → la del Norte (tramo dentro de la ventana del Central)
    Object.freeze({ points: Object.freeze([[202, 336.96], [210, 338.06], [220, 345.06], [228, 353.06], [234, 358.86]]), half: 3.5 })
  ]),
  north: Object.freeze([
    Object.freeze({ points: Object.freeze([[-201, 334.07], [-193, 335.17], [-183, 342.17], [-175, 350.17], [-169, 355.97]]), half: 3.5 })
  ])
});

/** ¿El punto (x, z) del marco del sector queda sobre una vía de unión (más un margen)? */
function onSectorLinkRoad(sectorKey, x, z, margin) {
  const roads = /** @type {any} */ (SECTOR_LINK_ROADS)[sectorKey];
  if (!roads) return false;
  const cx = (x + z) * Math.SQRT1_2;
  const cz = (-x + z) * Math.SQRT1_2;
  for (const r of roads) {
    const lim = r.half + margin;
    for (let i = 0; i + 1 < r.points.length; i++) {
      const [ax, az] = r.points[i];
      const [bx, bz] = r.points[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(cx - ax - dx * t, cz - az - dz * t) < lim) return true;
    }
  }
  return false;
}

/** Estructuras del modelo donde no crece ningún árbol (comercios, bodegas, restaurantes, quioscos y pabellones). */
const TREE_FREE_RE = /commercial|warehouse|restaurant|kiosk|pavilion|pabellon/;

/**
 * ¿Se quita esta palmera o mangle del sector? Zona Sur: cauce, malecón, vías, Calle 72, Aleta, caños y zona industrial
 * (isSouthTreeHidden); en todos: dentro de un edificio del modelo. La misma regla en el servidor (colisión) y el cliente.
 * @param {any} sectorData MALECON_DATA.sectors[key] (sectorKey, roadProfile, destructibles)
 * @param {'palm' | 'mangrove'} kind
 * @param {number} x
 * @param {number} z
 * @param {any} [c72] marco de la Calle 72 (Sur), si ya está calculado
 */
export function maleconTreeHidden(sectorData, kind, x, z, c72) {
  const isSouth = sectorData?.sectorKey === 'south';
  if (isSouth && sectorData.roadProfile?.length && isSouthTreeHidden(kind, x, z, sectorData.roadProfile, c72 || undefined)) return true;
  if (onSectorLinkRoad(sectorData?.sectorKey, x, z, kind === 'mangrove' ? 1.8 : 0.9)) return true;
  for (const d of sectorData?.destructibles || []) {
    if (!TREE_FREE_RE.test(d.name) || (isSouth && /warehouse/.test(d.name))) continue;
    // (el edificio va girado con la avenida: su caja en el mundo es más grande que él; el círculo inscrito más la copa)
    const r = 0.36 * Math.max(d.size[0], d.size[2]) + (kind === 'mangrove' ? 1.5 : 0.8);
    if (Math.hypot(x - d.pivot[0], z - d.pivot[2]) < r) return true;
  }
  return false;
}

/**
 * Paredes de estructuras destructibles del GLB que no traen cajas: segmentos [x0, z0, x1, z1, alto, base] (marco del
 * sector; sin base, desde el piso), cortados del modelo a 1.2 m. Pabellón de Cristal (Norte): el arco de vidrio facetado,
 * con su puerta y el dintel (PAVILION_DOOR en maleconOpenings.js), y el muro de servicio, relleno por el medio.
 */
const EXTRA_DESTRUCTIBLE_WALLS = Object.freeze({
  destructible_pabellon_cristal: Object.freeze([
    [29.77, 17.18, 36.79, 10.17, 5.6], [36.79, 10.17, 37.96, 8.99, 5.6], [37.96, 8.99, 38.97, 9.65, 5.6], [38.97, 9.65, 44.68, 13.44, 5.6],
    [44.68, 13.44, 45.43, 14.21, 5.6], [45.43, 14.21, 46.45, 15.22, 5.6], [46.45, 15.22, 48.42, 17.19, 5.6, 2.5], [48.42, 17.19, 50.19, 18.96, 5.6], [50.19, 18.96, 50.99, 20.17, 5.6], [50.99, 20.17, 54.65, 25.68, 5.6],
    [54.65, 25.68, 53.47, 26.85, 5.6], [53.47, 26.85, 46.46, 33.87, 5.6],
    [29.2, 17.47, 46.17, 34.44, 4.9], [30.05, 16.62, 47.02, 33.59, 4.9], [29.2, 17.47, 30.05, 16.62, 4.9], [46.17, 34.44, 47.02, 33.59, 4.9],
    [29.63, 17.05, 46.6, 34.02, 4.9],
    [29.77, 17.18, 29.2, 17.47, 5.6], [46.46, 33.87, 46.17, 34.44, 5.6]
  ])
});
/** Losa de una estructura del GLB que se pisa (marco del corredor de su sector): se va con ella si la derriban. */
const DESTRUCTIBLE_SLABS = Object.freeze({ destructible_pabellon_cristal: PAVILION_SLAB });
/** Giro (rad) del corredor en el mundo. */
const CORRIDOR_ROT_Y = -Math.PI / 4;
/**
 * Huella real de las estructuras giradas 45° en el marco del sector: [cx0, cx1, cz0, cz1, alto, desde?] con
 * cx = (x + z)/√2 y cz = (z − x)/√2. Las cajas que trae el modelo (dos cuadrados sin girar) sobresalían hasta 9 m y
 * tapaban el paso: estas las reemplazan. Si cambia el edificio en el modelo, hay que volver a medirla.
 */
const DESTRUCTIBLE_FOOTPRINTS = Object.freeze({
  'central:destructible_commercial_03': [[-55, -37, 60.96, 70.96, 4.4]],
  'central:destructible_commercial_04': [[-33, -19, 60.96, 70.96, 4.4]],
  'central:destructible_commercial_05': [[9, 31, 60.46, 71.46, 4.4]],
  'central:destructible_warehouse_01': [[67, 93, 70.96, 86.96, 6.49]],
  'central:destructible_warehouse_02': [[98, 122, 72.46, 87.46, 6.49]],
  'central:destructible_warehouse_03': [[147, 169, 74.46, 89.46, 6.49]],
  'central:destructible_warehouse_04': [[174, 194, 74.96, 88.96, 6.49]],
  'north:destructible_restaurant_01': [[59.8, 72.2, -7.33, 0.27, 4.05]],
  'north:destructible_restaurant_02': [[77.8, 90.2, -7.33, 0.27, 4.05]],
  'north:destructible_restaurant_03': [[95.8, 108.2, -7.33, 0.27, 4.05]],
  'north:destructible_restaurant_04': [[113.8, 126.2, -7.33, 0.27, 4.05]],
  'north:destructible_restaurant_05': [[131.8, 144.2, -7.33, 0.27, 4.05]],
  'north:destructible_kiosk_01': [[-45.1, -38.9, -11.73, -8.03, 3.1]],
  'north:destructible_kiosk_02': [[-57.2, -50.8, -16.83, -12.83, 3.1]],
  'north:destructible_kiosk_03': [[-69.2, -62.8, -8.83, -4.83, 3.1]],
  'north:destructible_kiosk_04': [[-81.2, -74.8, -13.43, -9.63, 3.1]],
  'north:destructible_kiosk_05': [[-141.2, -134.8, -13.93, -9.73, 3.1]],
  'north:destructible_kiosk_06': [[-151.2, -144.8, -21.33, -17.43, 3.1]],
  'north:destructible_caiman_sculpture_01': [[-88, -85.2, -22.43, -20.13, 4.5], [-99.4, -82.4, -22.63, -18.03, 8.3, 3.6]],
  'north:destructible_caiman_sculpture_02': [[-132, -129.2, -22.23, -19.73, 4.5], [-134.6, -117.4, -21.83, -18.53, 8.3, 3.6]]
});

/**
 * Cajas de una huella (la séptima cifra: se pisa). En tierra, el contorno (una pared) y un techo pisable: sin él, quien
 * cae en paracaídas entra al edificio y queda encerrado. Si va en alto (desde), rellena, para que un disparo desde
 * abajo pegue.
 */
function footprintPosts([cx0, cx1, cz0, cz1, top, from]) {
  const half = 0.3;
  const inset = 0.3;
  const step = from === undefined ? 0.6 : 0.75;
  const nx = Math.max(1, Math.ceil((cx1 - cx0 - 2 * inset) / step));
  const nz = Math.max(1, Math.ceil((cz1 - cz0 - 2 * inset) / step));
  const out = [];
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= nz; j++) {
      if (from === undefined && i > 0 && i < nx && j > 0 && j < nz) continue;
      const cx = cx0 + inset + ((cx1 - cx0 - 2 * inset) * i) / nx;
      const cz = cz0 + inset + ((cz1 - cz0 - 2 * inset) * j) / nz;
      const x = (cx - cz) * Math.SQRT1_2;
      const z = (cx + cz) * Math.SQRT1_2;
      out.push([x - half, x + half, from ?? 0.08, top, z - half, z + half]);
    }
  }
  if (from === undefined) {
    const rx = Math.max(1, Math.ceil((cx1 - cx0 - 1.2) / 0.75));
    const rz = Math.max(1, Math.ceil((cz1 - cz0 - 1.2) / 0.75));
    for (let i = 0; i <= rx; i++) {
      for (let j = 0; j <= rz; j++) {
        const cx = cx0 + 0.6 + ((cx1 - cx0 - 1.2) * i) / rx;
        const cz = cz0 + 0.6 + ((cz1 - cz0 - 1.2) * j) / rz;
        const x = (cx - cz) * Math.SQRT1_2;
        const z = (cx + cz) * Math.SQRT1_2;
        out.push([x - 0.6, x + 0.6, top - 0.3, top, z - 0.6, z + 0.6, true]);
      }
    }
  }
  return out;
}

/** Cajas fijas [minX, maxX, minY, maxY, minZ, maxZ] por sector: casetas de control de la rueda de la fortuna (Norte). */
const EXTRA_STATIC_BOXES = Object.freeze({
  north: Object.freeze([
    [8.27, 12.09, 0.25, 2.94, 4.31, 8.13],
    [17.32, 21.14, 0.25, 2.94, 13.36, 17.18]
  ])
});
/** Cilindros fijos [x, z, r, minY, maxY] por sector: columna central del carrusel (Norte). */
const EXTRA_STATIC_CYLINDERS = Object.freeze({
  north: Object.freeze([[4.95, -19.09, 0.75, 0.45, 3.85]])
});

/**
 * Convierte coordenadas de mundo (wx, wz) a coordenadas locales del corredor del Malecón (cx, cz):
 * - cx: distancia a lo largo del río (eje diagonal -45°)
 * - cz: distancia transversal (< borde muro = Río Magdalena, paseo peatonal, avenida, zona verde)
 */
export function worldToMaleconCorridor(wx, wz) {
  return {
    cx: (wx + wz) * SQRT1_2,
    cz: (-wx + wz) * SQRT1_2
  };
}

// Luna del Río: pose de las cabinas y reglas para subirse, ir adentro y bajarse (ferrisRide.js)
export * from './ferrisRide.js';

/**
 * Calcula la nueva posición y giro de un jugador subido a la plataforma giratoria del Carrusel Veneciano.
 * @param {any} carousel
 * @param {number} px
 * @param {number} pz
 * @param {number} dt
 */
export function stepCarouselRider(carousel, px, pz, dt) {
  const cx = carousel.centerWorld[0];
  const cz = carousel.centerWorld[2];
  const dx = px - cx;
  const dz = pz - cz;
  const dAngle = carousel.angularSpeed * dt;
  const cosA = dcos(dAngle);
  const sinA = dsin(dAngle);
  return {
    x: cx + dx * cosA + dz * sinA,
    z: cz - dx * sinA + dz * cosA,
    dYaw: dAngle
  };
}

/**
 * Genera uno de los 3 mapas independientes del Gran Malecón del Río (misma interfaz que generateCocoraMap).
 * @param {number} [seed]
 * @param {string} [mapId] 'malecon_sur' | 'malecon_central' | 'malecon_norte'
 */
export function generateMaleconMap(seed = DEFAULT_MAP_SEED, mapId = 'malecon_central') {
  const cleanId = sanitizeMapId(mapId);
  const sectorKey = maleconSectorKey(cleanId);
  const sectorData = /** @type {any} */ (MALECON_DATA.sectors)[sectorKey] || MALECON_DATA.sectors.central;

  const salt = sectorKey === 'south' ? 0x534f5554 : sectorKey === 'north' ? 0x4e4f5254 : 0x43454e54;
  const rng = createRNG(((seed || DEFAULT_MAP_SEED) ^ salt) >>> 0);
  const colliders = new SpatialCollisionIndex();
  const exclusion = new SpatialExclusionGrid();

  const isSouth = sectorKey === 'south';
  const southProfile = sectorData.roadProfile;
  const c72 = isSouth ? calle72Frame(southProfile) : null;
  // Zona Sur: caños, puentes (Campiña fijo y batiente que se levanta), rotonda de la Aleta y su reloj compartido
  const south = isSouth ? createSouthContext(southProfile) : null;
  const sand = isSouth ? southSandField(southProfile) : null;
  /** Colisiones que solo existen con el batiente abajo (baranda del tablero) */
  const basculeColliders = [];

  // 1. Colisionadores de barandas reales (EXT_mesh_gpu_instancing) del sector. En la Zona Sur el malecón ensanchado
  // corre la baranda hacia el río: la ponen addSouthPromenadeColliders
  if (!isSouth) {
    // Cada caja del GLB envuelve un tramo de baranda en diagonal (la orilla va a 45° en el mundo): una caja así se come
    // 2 m del andén y empuja al río a quien entra en ella. Se cambia por postes a lo largo del tramo, en la diagonal que
    // sigue la orilla del río
    // Piezas del GLB que se ven sólidas y no traían colisión (tools/maleconExtraColliders.mjs): muros-banca y bancas
    // (bordes bajos que se pisan) y muros perimetrales; las de piezas mudadas a la plaza del Sur las pone el mapa unido
    for (const g of Object.values(MALECON_EXTRA_COLLIDERS[sectorKey] || {})) {
      if (g.piece) continue;
      for (let i = 0; i + 3 < g.cells.length; i += 4) {
        const x = g.cells[i];
        const z = g.cells[i + 1];
        colliders.addBox(x - 0.2, x + 0.2, Math.min(g.cells[i + 2], 0.2), g.cells[i + 3], z - 0.2, z + 0.2, g.walkable, 'malecon_static');
      }
    }
    const railPts = MALECON_RAILINGS[sectorKey];
    if (railPts?.length) {
      // Barrotes reales del modelo (tools/maleconRailings.mjs): un poste delgado en cada punto
      for (let i = 0; i + 1 < railPts.length; i += 2) {
        const x = railPts[i];
        const z = railPts[i + 1];
        colliders.addBox(x - 0.2, x + 0.2, 0.24, 1.47, z - 0.2, z + 0.2, false, 'railing');
      }
      // Miradores: donde la baranda sale hacia el río, su piso (que se ve) es firme hasta la baranda
      const walkY = sectorData.walkableY ?? 0.24;
      const deckCells = new Set();
      for (let i = 0; i + 1 < railPts.length; i += 2) {
        const [pcx, pcz] = worldToCorridorXZ(railPts[i], railPts[i + 1]);
        const edge = sampleRoadProfileCz(sectorData.riverEdgeProfile, pcx);
        if (pcz > edge - 0.3) continue;
        for (let cz = pcz + 0.2; cz <= edge + 0.6; cz += 0.6) {
          const key = `${Math.round(pcx / 0.6)},${Math.round(cz / 0.6)}`;
          if (deckCells.has(key)) continue;
          deckCells.add(key);
          const [x, z] = corridorToWorldXZ(Math.round(pcx / 0.6) * 0.6, Math.round(cz / 0.6) * 0.6);
          colliders.addBox(x - 0.55, x + 0.55, walkY - 0.35, walkY, z - 0.55, z + 0.55, true, 'bridge_deck');
        }
      }
    } else {
      for (const p of railingBoxPosts(sectorData.railingBoxes, sectorData.riverEdgeProfile)) {
        colliders.addBox(p.x - p.half, p.x + p.half, p.minY, p.maxY, p.z - p.half, p.z + p.half, false, 'railing');
      }
    }
  }

  // 1a. Muro de concreto en la orilla del río, por fuera de la baranda (maleconRiverWall.js): no se pasa caminando; quien
  // nada sale trepando por encima
  if (!isSouth) {
    const [from, to] = sectorKey === 'north' ? [-175, 175] : [-230, 228];
    for (const p of riverWallPosts(sectorKey, from, to)) {
      colliders.addCylinder(p.x, p.z, p.r, RIVER_WALL.bottom, RIVER_WALL.top, 'malecon_static', { riverWall: true });
    }
  }

  // 1b. Colisionadores fijos del sector (muros perimetrales, cerchas laterales del puente, glorieta y farolas). En la
  // Zona Sur la cerca y las farolas del GLB (ocultas) se reemplazan por las que se dibujan (southWestFenceSegments,
  // southWestLamps), y nada queda sobre los caños ni sobre la rotonda de la Aleta
  for (const b of sectorData.staticBoxes || []) {
    if (south) {
      const [cx, cz] = worldToCorridorXZ((b[0] + b[1]) * 0.5, (b[4] + b[5]) * 0.5);
      const isFence = Math.abs(b[2] - 0.24) < 0.02 && Math.abs(b[3] - 2.05) < 0.02;
      const isLamp = b[1] - b[0] < 0.8 && b[5] - b[4] < 0.8 && b[3] > 4;
      if (isFence || isLamp) continue;
      if (aletaDistance(southProfile, cx, cz) <= ALETA.walkOuterR + 3) continue;
      const off = cz - sampleRoadProfileCz(southProfile, cx);
      if (southCanalAt(cx, 2) && off < 14) continue;
      if (southCanalInland(cx, off, 2) || southIndustrialBlocked(southProfile, cx, off, 1)) continue;
      // Patio viejo de bodegas del GLB junto a la Aleta (ahí ahora pasa el caño del levadizo y hay bosque)
      if (cx > -262 && cx < -60 && off > 12) continue;
    }
    // (la cerca de malla del GLB, 0,24-2,05 m, se trepa: shared/physics/vault.js)
    const glbFence = Math.abs(b[2] - 0.24) < 0.02 && Math.abs(b[3] - 2.05) < 0.02;
    colliders.addBox(b[0], b[1], b[2], b[3], b[4], b[5], false, glbFence ? 'tall_fence' : 'malecon_static');
  }
  if (isSouth) addSouthPromenadeColliders(colliders, southProfile, c72, basculeColliders);

  // 1b-2. Tablero transitable del puente del GLB (centro/norte). En la Zona Sur los tableros de los puentes son suelo
  // del propio corredor (getTerrainHeightAt) y el puente viejo del GLB, que no cruzaba ningún caño, ya no se usa
  const bridgeItem = isSouth ? null : (sectorData.destructibles || []).find((d) => /bridge_campina/i.test(d.name));
  if (bridgeItem) {
    const [bx, , bz] = bridgeItem.pivot;
    colliders.addBox(bx - 16, bx + 16, -0.2, 0.34, bz - 16, bz + 16, true, 'bridge_deck');
  }

  // 1c. Árboles y mangles destructibles con hitbox cilíndrica en física compartida (machete, balas y explosivos)
  /** @type {Array<{ id: number, kind: 'palm' | 'mangrove', variant: number, instIndex: number, x: number, y: number, z: number, scale: number, hp: number, maxHp: number, destroyed: boolean, collider: any, fruits?: number, fruitRegrowAt?: number }>} */
  const maleconTrees = [];
  // (en zigzag, no en fila recta: staggeredTreeFlat, la misma copia que dibuja el cliente)
  const palmFlat = staggeredTreeFlat(sectorData.palmsFlat);
  for (let i = 0; i < Math.floor(palmFlat.length / 4); i++) {
    const x = palmFlat[i * 4];
    const y = palmFlat[i * 4 + 1];
    const z = palmFlat[i * 4 + 2];
    const scale = palmFlat[i * 4 + 3] || 1;
    const id = maleconTrees.length;
    const col = colliders.addCylinder(x, z, 0.34 * scale, y, y + 6.5 * scale, 'malecon_tree', { treeId: id });
    // Palmeras que el cliente no planta (río, malecón ensanchado o Calle 72): sin colisión invisible
    const hidden = maleconTreeHidden(sectorData, 'palm', x, z, c72);
    if (hidden) col.enabled = false;
    maleconTrees.push({ id, kind: 'palm', variant: 0, instIndex: i, x, y, z, scale, hp: 100, maxHp: 100, destroyed: hidden, collider: col });
  }
  const manFlat = staggeredTreeFlat(sectorData.mangrovesFlat);
  for (let i = 0; i < Math.floor(manFlat.length / 4); i++) {
    const x = manFlat[i * 4];
    const y = manFlat[i * 4 + 1];
    const z = manFlat[i * 4 + 2];
    const scale = manFlat[i * 4 + 3] || 1;
    const id = maleconTrees.length;
    const variant = i % 3;
    // (el radio del modelo que se dibuja: el mangle de ribera es ancho por sus raíces)
    const col = colliders.addCylinder(x, z, groveTreeRadius(variant, Math.max(0.75, Math.min(1.55, scale)), 5.4), y, y + 3.6 * scale, 'malecon_tree', { treeId: id });
    const hidden = maleconTreeHidden(sectorData, 'mangrove', x, z, c72);
    if (hidden) col.enabled = false;
    // Uva de playa (variante 2): da racimos que se comen (shared/fruitTrees.js)
    const fruits = variant === 2 && !hidden ? FRUIT_TREE.maxFruits : 0;
    maleconTrees.push({ id, kind: 'mangrove', variant, instIndex: i, x, y, z, scale, hp: 100, maxHp: 100, destroyed: hidden, collider: col, fruits, fruitRegrowAt: 0 });
  }

  // 2. Plataforma transitable del Carrusel Veneciano (presente en Sector Norte)
  // Piezas fijas del GLB que no traían colisión (medidas sobre el modelo, marco del sector): casetas de control de la
  // rueda de la fortuna (cajas) y la columna central del carrusel (cilindro)
  for (const b of EXTRA_STATIC_BOXES[sectorKey] || []) colliders.addBox(b[0], b[1], b[2], b[3], b[4], b[5], false, 'malecon_static');
  for (const c of EXTRA_STATIC_CYLINDERS[sectorKey] || []) colliders.addCylinder(c[0], c[1], c[2], c[3], c[4], 'malecon_static');

  // Luna del Río: la rueda va más alta que en el GLB (las cabinas atravesaban la losa) y la losa de embarque es piso
  const ferris = sectorData.ferris
    ? { ...sectorData.ferris, pivotWorld: [sectorData.ferris.pivotWorld[0], sectorData.ferris.pivotWorld[1] + FERRIS_LIFT, sectorData.ferris.pivotWorld[2]] }
    : null;
  if (ferris) {
    for (const [x0, x1, z0, z1] of ferrisPlatformStrips(ferris)) colliders.addBox(x0, x1, 0.2, FERRIS_PLATFORM.top, z0, z1, true, 'ferris_platform');
  }

  const car = sectorData.carousel;
  if (car) {
    // Redonda: en franjas (una caja del ancho del disco dejaba sus esquinas como piso en el aire)
    for (const [x0, x1, z0, z1] of carouselDeckStrips(car)) colliders.addBox(x0, x1, car.centerWorld[1], car.deckY, z0, z1, true, 'carousel_deck');
  }

  // 3. Estructuras destructibles propias del sector (extras.destructible === true)
  /** @type {Array<{ id: string, sector: string, name: string, structureType: string, pivot: number[], size: number[], hp: number, maxHp: number, destroyed: boolean, colliders: any[] }>} */
  const maleconDestructibles = [];
  for (const item of sectorData.destructibles) {
    if (isSouth && /bridge_campina|warehouse/i.test(item.name)) continue;
    // El skatepark, la estatua de Shakira, las canchas y los juegos del Central se mudaron a la plaza de la Zona Sur
    if (sectorKey === 'central' && /skatepark|shakira|soccer|volleyball|playground/i.test(item.name)) continue;
    const itemCols = [];
    const footprint = DESTRUCTIBLE_FOOTPRINTS[`${sectorKey}:${item.name}`];
    for (const b of footprint ? footprint.flatMap(footprintPosts) : item.boxes) {
      const col = colliders.addBox(b[0], b[1], b[2], b[3], b[4], b[5], Boolean(b[6]), 'malecon_destructible', {
        destructibleId: item.id
      });
      itemCols.push(col);
    }
    // Estructuras del GLB sin cajas de colisión: sus paredes (cortes del modelo a la altura del cuerpo), encadenadas en
    // postes; se apagan con la estructura si la derriban
    for (const [x0, z0, x1, z1, top, base = 0.08] of EXTRA_DESTRUCTIBLE_WALLS[item.name] || []) {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.5));
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n;
        const z = z0 + ((z1 - z0) * i) / n;
        itemCols.push(colliders.addBox(x - 0.3, x + 0.3, base, top, z - 0.3, z + 0.3, false, 'malecon_destructible', { destructibleId: item.id }));
      }
    }
    const slab = DESTRUCTIBLE_SLABS[item.name];
    if (slab) {
      const midCx = (slab.cx0 + slab.cx1) / 2;
      const midCz = (slab.cz0 + slab.cz1) / 2;
      const strips = rotatedSlabStrips((midCx - midCz) * SQRT1_2, (midCx + midCz) * SQRT1_2, (slab.cx1 - slab.cx0) / 2, (slab.cz1 - slab.cz0) / 2, CORRIDOR_ROT_Y);
      for (const [x0, x1, z0, z1] of strips) {
        itemCols.push(colliders.addBox(x0, x1, slab.bottom, slab.top, z0, z1, true, 'malecon_destructible', { destructibleId: item.id }));
      }
    }
    maleconDestructibles.push({
      id: item.id,
      sector: item.sector,
      name: item.name,
      structureType: item.structureType,
      pivot: [...item.pivot],
      size: [...item.size],
      hp: item.hp,
      maxHp: item.hp,
      destroyed: false,
      colliders: itemCols
    });
  }

  // 4. Estado interactivo de atracciones (presentes en Sector Norte)
  const attractions = {
    ferris: ferris
      ? {
          ...ferris,
          cabinDoorsOpen: new Array(ferris.cabins.length).fill(false)
        }
      : null,
    carousel: sectorData.carousel ? { ...sectorData.carousel } : null
  };

  // 4b. Piezas que se mueven con el reloj de atracciones (maleconMovingColliders.js): carros chocones, sillas voladoras y
  // barco del parque y tablero levantado del puente levadizo (Sur); cabinas de la rueda y caballos del carrusel (Norte)
  const movers = createMovingColliders(colliders);
  if (isSouth) {
    addSouthParkMovers(movers, southProfile);
    addBasculeLeafMovers(movers, southProfile);
  }
  addFerrisCabinMovers(movers, ferris, getFerrisCabinPose);
  addCarouselMovers(movers, sectorData.carousel);
  movers.update(0, 0);

  // 5. Landmarks propios del sector
  // Zona Sur: los lugares del trazado propio (el puente viejo del GLB ya no existe)
  const landmarks = isSouth
    ? [
        ['Glorieta Calle 72', CALLE72_CENTER_CX, 0, 24],
        ['Puente Caño La Campiña', SOUTH_CANALS[0].cx, 0, 22],
        ['Puente Levadizo', SOUTH_CANALS[1].cx, 0, 22],
        ['Aleta del Tiburón', ALETA.cx, ALETA.czOff, 34],
        ...SOUTH_PLAZA.moved.map((m) => [m.name, m.to[0], m.to[1], Math.max(m.half[0], m.half[1])]),
        ['Locales del Malecón', (SOUTH_PLAZA.kiosks[0].cx0 + SOUTH_PLAZA.kiosks[3].cx1) / 2, -44, 18]
      ].map(([name, cx, off, radius]) => {
        const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(southProfile, cx) + off);
        return { name, x: Number(x.toFixed(2)), z: Number(z.toFixed(2)), radius };
      })
    : (sectorData.landmarks || [])
        // El skatepark y la estatua de Shakira se mudaron a la plaza de la Zona Sur
        .filter((l) => !(sectorKey === 'central' && /skatepark|shakira/i.test(l.name)))
        .map((l) => ({ ...l }));

  // 6. Puntos de botín distribuidos determinísticamente a lo largo del paseo peatonal del sector
  const lootHints = ['rifle', 'smg', 'shotgun', 'sniper', 'pistol', 'medkit', 'bandage', 'ammo', 'grenade', 'armor'];
  const lootSpawns = [];
  const spanCx = sectorKey === 'north' ? 145 : sectorKey === 'central' ? 195 : 210;
  for (let i = 0; i < 64; i++) {
    const cx = -spanCx + (i / 63) * (spanCx * 2) + (rng() - 0.5) * 8;
    const cz = (sectorKey === 'south' ? -22 : -18) + rng() * 26;
    const wx = Number(((cx - cz) * SQRT1_2).toFixed(2));
    const wz = Number(((cx + cz) * SQRT1_2).toFixed(2));
    const hint = lootHints[Math.floor(rng() * lootHints.length)];
    // Zona Sur: nada de botín en el agua de los caños, en el tablero del batiente ni en la plaza de la Aleta
    const [lx, lz] = isSouth ? relocateOffSouthFeatures(southProfile, wx, wz) : [wx, wz];
    // Norte: el que cae en el pabellón va sobre su losa, no debajo
    const o = PAVILION_SLAB;
    const onSlab = sectorKey === 'north' && cx > o.cx0 && cx < o.cx1 && cz > o.cz0 && cz < o.cz1;
    lootSpawns.push({ x: Number(lx.toFixed(2)), y: (onSlab ? o.top : sectorData.walkableY) + 0.04, z: Number(lz.toFixed(2)), hint, isHighTier: i % 5 === 0 });
  }
  // Zona Sur: botín dentro de las bodegas de la zona industrial
  if (isSouth) {
    southIndustrialLoot(southProfile).forEach((p, i) => {
      const hint = lootHints[Math.floor(rng() * lootHints.length)];
      lootSpawns.push({ x: Number(p.x.toFixed(2)), y: 0.32, z: Number(p.z.toFixed(2)), hint, isHighTier: i % 3 === 0 });
    });
  }

  // 7. Rejillas ligeras compatibles con minimapa y Rapier cubriendo exactamente ±worldHalf del sector
  const worldHalf = sectorData.worldHalf || 290;
  const gridSpan = worldHalf * 2;
  const V = GRID_SIZE + 1;
  const heightGrid = new Float32Array(V * V);
  const surfaceGrid = new Uint8Array(V * V);
  const waterY = sectorData.waterY;
  const riverBedY = waterY - 2.6;
  const edgeProfile = sectorData.riverEdgeProfile || [[-250, -28], [0, -26], [250, -26]];
  const roadProfile = sectorData.roadProfile || [[-280, -11.8], [280, 11.8]];
  // Zona Sur: el arroyo, la salida del caño y la laguna del GLB no se dibujan (los caños de verdad salen del trazado)
  const waterBoxes = isSouth ? [] : sectorData.waterBoxes || [];

  function getRoadCenterCz(cx) {
    if (cx <= roadProfile[0][0]) return roadProfile[0][1];
    const last = roadProfile[roadProfile.length - 1];
    if (cx >= last[0]) return last[1];
    for (let i = 0; i < roadProfile.length - 1; i++) {
      const a = roadProfile[i];
      const b = roadProfile[i + 1];
      if (cx >= a[0] && cx <= b[0]) {
        const t = (cx - a[0]) / Math.max(1e-4, b[0] - a[0]);
        return a[1] + (b[1] - a[1]) * t;
      }
    }
    return 0;
  }

  /** Indica si (wx, wz) cae dentro de alguno de los cuerpos de agua secundarios (caño, arroyo o laguna). */
  function isInsideWaterBox(wx, wz) {
    for (let i = 0; i < waterBoxes.length; i++) {
      const b = waterBoxes[i];
      if (wx >= b[0] && wx <= b[1] && wz >= b[2] && wz <= b[3]) return true;
    }
    return false;
  }
  const surfaceHeights = {
    [SURFACE.GRASS]: 0.24,
    [SURFACE.TOWN_COBBLESTONE]: 0.24,
    [SURFACE.DIRT_TRAIL]: 0.25,
    [SURFACE.WATER_BED]: waterY
  };

  function getRiverEdgeCz(cx) {
    // Zona Sur: orillas reales del lado río (la tierra entre los puentes y la del sur de la Aleta)
    if (isSouth) {
      const shore = southShoreEdgeOff(cx);
      if (shore !== null) return getRoadCenterCz(cx) + shore;
    }
    // Central y Norte: el muro de la orilla (el mismo que se dibuja y choca)
    const wallCz = riverWallCz(sectorKey, cx);
    if (wallCz !== null) return wallCz + 0.1;
    // Zona Sur: después del puente el malecón ensanchado le gana espacio al cauce
    const shift = isSouth ? southRiverEdgeShift(cx) : 0;
    if (cx <= edgeProfile[0][0]) return edgeProfile[0][1] - shift;
    const last = edgeProfile[edgeProfile.length - 1];
    if (cx >= last[0]) return last[1] - shift;
    for (let i = 0; i < edgeProfile.length - 1; i++) {
      const a = edgeProfile[i];
      const b = edgeProfile[i + 1];
      if (cx >= a[0] && cx <= b[0]) {
        const t = (cx - a[0]) / Math.max(1e-4, b[0] - a[0]);
        return a[1] + (b[1] - a[1]) * t - shift;
      }
    }
    return -26 - shift;
  }

  function getSafePromenadeRespawn(wx, wz) {
    const { cx } = worldToMaleconCorridor(wx, wz);
    const clampedCx = Math.max(-spanCx, Math.min(spanCx, cx));
    // Zona Sur: sobre el malecón (el borde del agua puede quedar lejos, más allá del césped)
    const safeCz = isSouth ? getRoadCenterCz(clampedCx) + southPromenadeBands(clampedCx).railCenter + 4 : getRiverEdgeCz(clampedCx) + 9.0;
    const rx = Number(((clampedCx - safeCz) * SQRT1_2).toFixed(2));
    const rz = Number(((clampedCx + safeCz) * SQRT1_2).toFixed(2));
    const pushed = resolveSlidingHorizontal({ colliders, worldHalf }, rx, 0.5, rz, 0.55, 1.8);
    return { x: pushed.x, y: 0.5, z: pushed.z };
  }

  /** ¿Río en (cx, cz)? Más allá del borde, salvo el parche de césped rodeado de río (Zona Sur). */
  function riverAt(cx, cz, pad) {
    if (cz >= getRiverEdgeCz(cx) - pad) return false;
    return !(isSouth && southShorePatchAt(cx, cz - getRoadCenterCz(cx)));
  }

  function getTerrainHeightAt(wx, wz) {
    const { cx, cz } = worldToMaleconCorridor(wx, wz);
    if (riverAt(cx, cz, 0.25) || isInsideWaterBox(wx, wz)) return riverBedY;
    if (south) {
      // Caños bajo la avenida (y el hueco del batiente cuando está levantado); bajo el tablero de los puentes también hay
      // agua y fondo: el tablero es una losa transitable (colisiones 'bridge_deck'), no tierra maciza
      if (south.canalWaterAt(cx, cz) || south.canalUnderDeck(cx, cz)) return riverBedY;
      // Rotonda de la Aleta del Tiburón: plaza peatonal elevada, anillo vial y andén
      // Montañas de arena: lomas que se suben caminando
      const pile = sand.pileTop(wx, wz);
      if (pile !== null) return pile;
      const zone = south.aletaZone(cx, cz);
      if (zone === 'plaza') return ALETA.plazaTop;
      if (zone === 'ring') return ALETA.ringTop;
      if (zone === 'walk') return ALETA.walkTop;
      const rCz = getRoadCenterCz(cx);
      // Paseo peatonal de adoquines y ciclorruta terracota (al sur de la Aleta, más allá del malecón: tierra nueva)
      if (cz < rCz - 7.0) {
        if (cx < SOUTH_PROMENADE_END) return 0.08; // tierra al sur del final del malecón
        return cz < rCz + southPromenadeBands(cx).railCenter - 0.4 ? 0.08 : 0.32; // más allá de la baranda: tierra
      }
      // Glorieta Calle 72 y ramal oeste de doble sentido (en el marco girado del ramal, el mismo que dibuja el cliente)
      if (c72 && cz > rCz + 7.0) {
        const [lx, lz] = c72.toLocal(cx, cz);
        if (lz <= CALLE72_ARM.roadEndLz) {
          if (Math.abs(lx) <= CALLE72_ARM.roadHalf) return 0.25; // calzada Calle 72 oeste
          if (Math.abs(lx) <= CALLE72_ARM.roadHalf + CALLE72_ARM.walkWidth) return 0.31; // andenes laterales Calle 72
        }
      }
      // Calzada de 4 carriles de Avenida del Río
      if (cz <= rCz + 7.1) return 0.25;
      // Andén oeste de adoquines bicolor
      if (cz <= rCz + 10.3) return 0.31;
      // Potreros planos oeste
      return 0.08;
    }
    return sectorData.walkableY;
  }

  for (let vz = 0; vz < V; vz++) {
    const wz = (vz - GRID_SIZE / 2) * (gridSpan / GRID_SIZE);
    for (let vx = 0; vx < V; vx++) {
      const wx = (vx - GRID_SIZE / 2) * (gridSpan / GRID_SIZE);
      const { cx, cz } = worldToMaleconCorridor(wx, wz);
      const idx = vz * V + vx;
      if (riverAt(cx, cz, 0.35) || (south && (south.canalWaterAt(cx, cz) || south.canalUnderDeck(cx, cz)))) {
        heightGrid[idx] = riverBedY;
        surfaceGrid[idx] = SURFACE.WATER_BED;
      } else if (cz < 10) {
        heightGrid[idx] = sectorData.walkableY;
        surfaceGrid[idx] = SURFACE.TOWN_COBBLESTONE;
      } else if (cz < 24) {
        heightGrid[idx] = 0.25;
        surfaceGrid[idx] = SURFACE.DIRT_TRAIL;
      } else {
        heightGrid[idx] = 0.2;
        surfaceGrid[idx] = SURFACE.GRASS;
      }
    }
  }

  function getGroundHeightAt(wx, wz, refY = null) {
    let bestY = getTerrainHeightAt(wx, wz);
    const near = colliders.queryNear(wx, wz, 0.9);
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      if (c.enabled === false || !c.walkableTop) continue;
      if (wx >= c.minX - 0.12 && wx <= c.maxX + 0.12 && wz >= c.minZ - 0.12 && wz <= c.maxZ + 0.12) {
        if ((refY == null || c.maxY <= refY + 1.05) && c.maxY > bestY) {
          bestY = c.maxY;
        }
      }
    }
    return bestY;
  }

  function getFloorBelowY(wx, wy, wz) {
    return getGroundHeightAt(wx, wz, wy);
  }

  function getTopSolidY(wx, wz) {
    return getGroundHeightAt(wx, wz, 260);
  }

  function isInWater(wx, wy, wz) {
    if (wy > waterY + 0.5) return false;
    const { cx, cz } = worldToMaleconCorridor(wx, wz);
    return riverAt(cx, cz, 0.35) || isInsideWaterBox(wx, wz) || Boolean(south?.canalWaterAt(cx, cz) || south?.canalUnderDeck(cx, cz));
  }

  function getSurfaceAt(wx, wz) {
    const { cx, cz } = worldToMaleconCorridor(wx, wz);
    if (riverAt(cx, cz, 0.35) || isInsideWaterBox(wx, wz) || south?.canalWaterAt(cx, cz)) return SURFACE.WATER_BED;
    if (sand?.isSand(wx, wz)) return SURFACE.RIVER_SAND;
    if (cz < 10) return SURFACE.TOWN_COBBLESTONE;
    if (cz < 24) return SURFACE.DIRT_TRAIL;
    return SURFACE.GRASS;
  }

  function getTerrainNormalAt() {
    return { x: 0, y: 1, z: 0 };
  }

  function getSlopeAt() {
    return 0;
  }

  function isConcealedInBush() {
    return false;
  }

  function findSafeLootPlacement(wx, wyHint, wz) {
    const pushed = resolveSlidingHorizontal({ colliders, worldHalf }, wx, wyHint, wz, 0.55, 1.0);
    const surfY = getFloorBelowY(pushed.x, wyHint + 0.9, pushed.z);
    return {
      x: pushed.x,
      y: surfY,
      z: pushed.z,
      onFlatStructure: true
    };
  }

  return {
    mapId: cleanId,
    sectorKey,
    worldHalf,
    seed,
    heightGrid,
    surfaceGrid,
    surfaceHeights,
    landmarks,
    mountainPeaks: [],
    trailSegments: [],
    riverCrossings: [],
    buildings: [],
    eraStructures: [],
    destructibleHouses: [],
    ruinedHouses: [],
    caves: [],
    bridges: [],
    ruins: [],
    logPiles: [],
    doors: [],
    windows: [],
    interiorItems: {
      tables: [], chairs: [], shelves: [], counters: [], beds: [], rugs: [], paintings: [], lamps: [],
      schoolDesks: [], schoolChalkboards: [], restaurantTables: [], cafeBars: [], shopShelves: [],
      churchPews: [], churchAltars: [], sofas: [], coffeeBags: []
    },
    cocoraMonument: null,
    helicopterWreck: null,
    blastCrater: null,
    props: [],
    lootSpawns,
    wildlifeSpawns: [],
    colliders,
    exclusion,
    // Datos exclusivos del sector independiente del Gran Malecón
    waterLevel: waterY,
    riverFlowDir: sectorData.riverFlowDir || [-SQRT1_2, 0, -SQRT1_2],
    riverCurrentSpeed: 3.5,
    /** Corriente en (wx, wz) → out.x, out.z (m/s): ver waterCurrentSpeed. */
    getWaterFlowAt(wx, wz, out) {
      const { cx, cz } = worldToMaleconCorridor(wx, wz);
      const fd = sectorData.riverFlowDir || [-SQRT1_2, 0, -SQRT1_2];
      if (riverAt(cx, cz, 0.35) || isInsideWaterBox(wx, wz)) {
        const v = waterCurrentSpeed(getRiverEdgeCz(cx) - cz);
        out.x = fd[0] * v;
        out.z = fd[2] * v;
      } else {
        // caño: hacia el río (-cz del corredor)
        const v = waterCurrentSpeed(NaN);
        out.x = SQRT1_2 * v;
        out.z = -SQRT1_2 * v;
      }
      return out;
    },
    playerSpawn: { ...sectorData.playerSpawn },
    vehicleSpawns: [
      ...(sectorData.vehicleSpawns || []).map((v) => {
        if (!isSouth) return { ...v };
        const [x, z] = relocateOffSouthFeatures(southProfile, v.x, v.z);
        return { ...v, x: Number(x.toFixed(2)), z: Number(z.toFixed(2)) };
      }),
      // Zona Sur: dos carros estacionados en diagonal (espina de pescado) en la bahía del parqueadero al sureste de la Aleta
      ...(isSouth
        ? /** @type {Array<[string, number]>} */ ([
            ['taxi_co', 2],
            ['spark_gt', 8]
          ]).map(([type, stall]) => {
            const pose = southParkingStallPose(southProfile, stall);
            return { type, x: Number(pose.x.toFixed(2)), z: Number(pose.z.toFixed(2)), heading: Number(pose.heading.toFixed(4)) };
          })
        : [])
    ],
    southContext: south,
    /** Caseta del puente levadizo (mundo): desde ahí se sube y baja (C2S.PLAYER_INTERACT_ATTRACTION 'bascule') */
    basculeCabinWorld: isSouth ? basculeCabin(southProfile) : null,
    /**
     * Reloj de atracciones (s) en la Zona Sur: mueve el batiente. El servidor lo llama cada tick y el cliente al animar;
     * la baranda del tablero solo choca con el puente abajo.
     */
    updateSouthClock(sec) {
      if (south) {
        south.clock = sec;
        const passable = south.basculePassable();
        for (const c of basculeColliders) c.enabled = passable;
      }
      // Piezas que se mueven (parque, tablero levantado, rueda y carrusel): mismo reloj en servidor y cliente
      movers.update(sec, south ? (south.basculeState?.().angle ?? 0) : 0);
    },
    /** Piezas que se mueven con el reloj (maleconMovingColliders.js); el mapa unido les da su lugar en el mundo */
    movingColliders: movers,
    getRiverEdgeCz,
    getSafePromenadeRespawn,
    maleconData: sectorData,
    maleconDestructibles,
    maleconTrees,
    attractions,
    getTerrainHeightAt,
    getGroundHeightAt,
    getTerrainNormalAt,
    getSlopeAt,
    getSurfaceAt,
    getFloorBelowY,
    getTopSolidY,
    isInWater,
    isConcealedInBush,
    findSafeLootPlacement,
    BLOCK
  };
}

/**
 * Colisiones del malecón ensanchado de la Zona Sur y del ramal de la Calle 72 (mismas medidas que dibuja el cliente):
 * baranda del río corrida hacia el agua, bancas, árboles bajos y farolas del paseo, y la cerca a los lados del ramal.
 * @param {SpatialCollisionIndex} colliders
 * @param {number[][]} profile
 * @param {ReturnType<typeof calle72Frame>} c72
 */
function addSouthPromenadeColliders(colliders, profile, c72, basculeColliders) {
  const F = SOUTH_FURNITURE_SIZE;
  const STEP = 0.7;
  const HALF = 0.26;
  const post = (x, z, top, tag = 'malecon_static') => colliders.addBox(x - HALF, x + HALF, 0.24, top, z - HALF, z + HALF, false, tag);
  // Baranda del río de punta a punta (sobre el batiente sube con el tablero: solo choca con el puente abajo)
  // Baranda del río de punta a punta, salvo en las bocas de los caños (el malecón se corta) y en la tierra nueva
  for (let cx = -280; cx <= 580; cx += STEP) {
    if (!southRiverRailAt(cx)) continue;
    const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + southPromenadeBands(cx).railCenter);
    post(x, z, F.railTop, 'railing');
  }
  // Tableros de los puentes: losas transitables de 35 cm (por debajo pasa el agua del caño). Cuadros que se solapan (las
  // cajas de colisión no giran y el puente va en diagonal en el mundo); sobre el batiente solo con el tablero abajo
  for (const canal of SOUTH_CANALS) {
    for (let cx = canal.cx - canal.deckHalf + 0.5; cx <= canal.cx + canal.deckHalf - 0.5; cx += 1) {
      for (let off = SOUTH_BRIDGE.parapetOuter; off <= SOUTH_BANDS.westWalkOuter; off += 1) {
        const rCz = sampleRoadProfileCz(profile, cx);
        const top = off <= 7.1 && off >= -7.0 ? 0.25 : off > 7.1 ? 0.31 : 0.32;
        const [x, z] = corridorToWorldXZ(cx, rCz + off);
        const col = colliders.addBox(x - 0.72, x + 0.72, top - 0.35, top, z - 0.72, z + 0.72, true, 'bridge_deck');
        if (canal.bascule && Math.abs(cx - canal.cx) <= canal.deckHalf - canal.frame) basculeColliders.push(col);
      }
    }
  }
  for (const canal of SOUTH_CANALS) {
    // Puentes: el marco rojo hace de pretil a ambos lados (no se cae al agua desde los andenes); sobre el batiente
    // sube con el tablero
    for (let cx = canal.cx - canal.deckHalf; cx <= canal.cx + canal.deckHalf; cx += STEP) {
      for (const off of [SOUTH_BANDS.westWalkOuter + 0.15, (SOUTH_BRIDGE.walkEdge + SOUTH_BRIDGE.parapetOuter) / 2]) {
        const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
        const col = post(x, z, 1.35);
        if (canal.bascule && Math.abs(cx - canal.cx) <= canal.deckHalf - canal.frame) basculeColliders.push(col);
      }
    }
    // El malecón termina en cada orilla de la boca del caño: baranda de cierre de los andenes al río
    for (const edgeCx of southCanalCutSpan(canal)) {
      const cx = edgeCx + (edgeCx < canal.cx ? -0.15 : 0.15);
      const rail = southPromenadeBands(cx).railCenter;
      for (let off = SOUTH_BRIDGE.parapetOuter; off >= rail; off -= STEP) {
        const [x, z] = corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx) + off);
        post(x, z, F.railTop, 'railing');
      }
    }
  }
  // Cerca del lado ciudad y farolas del andén oeste (las mismas que dibuja el cliente)
  for (const seg of southWestFenceSegments(profile)) {
    const len = Math.hypot(seg.x1 - seg.x0, seg.z1 - seg.z0);
    const n = Math.max(1, Math.ceil(len / STEP));
    for (let i = 0; i <= n; i++) post(seg.x0 + ((seg.x1 - seg.x0) * i) / n, seg.z0 + ((seg.z1 - seg.z0) * i) / n, 2.05, 'tall_fence'); // (se trepa: physics/vault.js)
  }
  for (const l of southWestLamps(profile)) colliders.addCylinder(l.x, l.z, F.lampRadius, 0.24, F.lampTop, 'malecon_static');
  // Caseta roja de control del puente levadizo
  const cab = basculeCabin(profile);
  // (larga a lo largo de la avenida, que va en diagonal en el mundo: postes por su eje)
  if (cab) {
    const cz = sampleRoadProfileCz(profile, cab.cx) + cab.off;
    const n = Math.ceil((2 * (cab.hl - 1.2)) / 0.8);
    for (let i = 0; i <= n; i++) {
      const cx = cab.cx - cab.hl + 1.2 + ((2 * (cab.hl - 1.2)) * i) / n;
      const [x, z] = corridorToWorldXZ(cx, cz);
      colliders.addBox(x - 1.25, x + 1.25, 0.08, cab.h, z - 1.25, z + 1.25, true, 'malecon_static');
    }
  }
  // Estribos del puente levadizo (los muros de concreto bajo los extremos del tablero que asoman sobre el agua): quien
  // nada bajo el puente choca con ellos. Huella medida sobre el modelo (puente-levadizo.glb): van rectos, girados como el
  // puente (la tangente de la avenida en el centro del caño, ver maleconBasculeGlb.js), no siguiendo la curva
  {
    const bc = SOUTH_CANALS.find((k) => k.bascule);
    if (bc) {
      const at = (cx) => corridorToWorldXZ(cx, sampleRoadProfileCz(profile, cx));
      const [wx, wz] = at(bc.cx);
      const [x0, z0] = at(bc.cx - 1);
      const [x1, z1] = at(bc.cx + 1);
      const len = Math.hypot(x1 - x0, z1 - z0);
      const tx = (x1 - x0) / len;
      const tz = (z1 - z0) / len;
      const leafHalf = bc.deckHalf - bc.frame;
      for (const end of [-1, 1]) {
        for (const d of [leafHalf - 1, leafHalf - 0.45, leafHalf - 0.15]) {
          for (let w = -10; w <= 10; w += 0.625) {
            const x = wx + tx * end * d - tz * w;
            const z = wz + tz * end * d + tx * w;
            colliders.addBox(x - 0.4, x + 0.4, -5.9, -0.82, z - 0.4, z + 0.4, false, 'malecon_static');
          }
        }
      }
    }
  }
  // Patas del pórtico rojo del puente levadizo (desde el agua hasta arriba)
  for (const p of basculePortalLegPosts(profile)) colliders.addBox(p.x - p.half, p.x + p.half, -2.5, p.top, p.z - p.half, p.z + p.half, false, 'malecon_static');
  // Patas del arco de la Aleta del Tiburón: su huella entera (la base del vidrio, ALETA.legFootprints) rellena de postes,
  // girada con la avenida como el dibujo (maleconSouthFeatures.js: el arco sigue la dirección de la vía en ese punto)
  for (const p of aletaLegPosts(profile)) colliders.addBox(p.x - p.half, p.x + p.half, ALETA.plazaTop - 0.1, p.top, p.z - p.half, p.z + p.half, false, 'malecon_static');
  const plaza = aletaPlazaProps(profile);
  for (const t of plaza.trees) colliders.addCylinder(t.x, t.z, F.treeRadius, ALETA.plazaTop, 4.5 * t.scale, 'malecon_static');
  for (const b of plaza.benches) {
    colliders.addBox(b.x - F.benchHalf, b.x + F.benchHalf, ALETA.plazaTop, ALETA.plazaTop + 0.46, b.z - F.benchHalf, b.z + F.benchHalf, true, 'malecon_bench');
  }
  const furniture = southPromenadeFurniture(profile);
  for (const t of furniture.lotTrees) colliders.addCylinder(t.x, t.z, groveTreeRadius(t.kind, t.scale), 0.08, F.lotTreeTop * t.scale, 'malecon_static');
  for (const b of furniture.benches) {
    colliders.addBox(b.x - F.benchHalf, b.x + F.benchHalf, 0.24, F.benchTop, b.z - F.benchHalf, b.z + F.benchHalf, true, 'malecon_bench');
  }
  for (const t of furniture.trees) colliders.addCylinder(t.x, t.z, F.treeRadius, 0.24, F.treeTop * t.scale, 'malecon_static');
  for (const l of furniture.lamps) colliders.addCylinder(l.x, l.z, F.lampRadius, 0.24, F.lampTop, 'malecon_static');
  // Bordillo bajo alrededor del césped del malecón (se pisa: sube 12 cm sobre el adoquín; el cliente lo dibuja igual)
  {
    const H = SOUTH_LAWN_CURB.half + 0.02;
    for (const p of southLawnCurbPoints(profile)) colliders.addBox(p.x - H, p.x + H, 0.2, SOUTH_LAWN_CURB.top, p.z - H, p.z + H, true, 'malecon_static');
  }
  // Zona industrial entre los caños: paredes de las bodegas (con sus puertas abiertas), estanterías, cargas, contenedores,
  // tanques de la planta y montañas de arena
  const ind = southIndustrialColliders(profile);
  for (const p of ind.posts) colliders.addBox(p.x - p.half, p.x + p.half, 0.08, p.top, p.z - p.half, p.z + p.half, false, 'malecon_static');
  for (const b of ind.boxes) colliders.addBox(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, b.walkable, 'malecon_static');
  for (const c of ind.cylinders) colliders.addCylinder(c.x, c.z, c.r, 0.08, c.top, 'malecon_static');
  // Plaza entre la Campiña y la Calle 72: kioscos, mesas, pedestal de Shakira y baranda de la orilla nueva
  const plazaCols = southPlazaColliders(profile);
  for (const p of plazaCols.posts) colliders.addBox(p.x - p.half, p.x + p.half, 0.08, p.top, p.z - p.half, p.z + p.half, false, p.tag);
  for (const b of plazaCols.boxes) colliders.addBox(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, b.walkable, 'malecon_static');
  // Lado ciudad entre la Calle 69 y la 72: construcción, muro, contenedores y parque de diversiones
  const city = southCityColliders(profile);
  for (const p of city.posts) colliders.addBox(p.x - p.half, p.x + p.half, p.minY ?? 0.08, p.top, p.z - p.half, p.z + p.half, Boolean(p.walkable), p.tag || 'malecon_static');
  for (const c of city.cylinders) colliders.addCylinder(c.x, c.z, c.r, 0.08, c.top, 'malecon_static');
  // Cerca a ambos lados del ramal oeste de la Calle 72, en su borde real (detrás del andén)
  const A = CALLE72_ARM;
  for (const side of [1, -1]) {
    for (let lz = A.roadStartLz + A.cornerRadius; lz <= A.fenceEndLz; lz += STEP) {
      const [cx, cz] = c72.toCorridor(side * (A.roadHalf + A.walkWidth + 0.05), lz);
      const [x, z] = corridorToWorldXZ(cx, cz);
      colliders.addBox(x - HALF, x + HALF, 0.24, 2.05, z - HALF, z + HALF, false, 'tall_fence'); // (se trepa: physics/vault.js)
    }
  }
}

/**
 * Versión generador de generateMaleconMap compatible con generateMapSteps.
 * @param {number} [seed]
 * @param {string} [mapId]
 */
export function* generateMaleconMapSteps(seed = DEFAULT_MAP_SEED, mapId = 'malecon_central') {
  yield;
  return generateMaleconMap(seed, mapId);
}
