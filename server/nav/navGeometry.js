// server/nav/navGeometry.js
// Geometría de entrada de la malla de navegación de los bots (Recast): la misma colisión que el mundo Rapier
// (shared/physics/rapierWorld.js) en forma de triángulos: terreno, mallas de las edificaciones de época y las
// cajas/cilindros del mapa.
// Puertas y ventanas NO entran: los bots abren puertas y rompen ventanas al pasar.

import { buildTerrainTriangles, getEraCollisionMesh, isMaleconMapId, SWIM_CONFIG } from '../../shared/mapData.js';

/** Paso (m) del muestreo del suelo del Gran Malecón para la malla (su rejilla de alturas es de 4,4 m). */
export const MALECON_NAV_STEP_M = 2;
const SQRT1_2 = Math.SQRT1_2;

/**
 * Suelo del Gran Malecón para Recast: se muestrea getTerrainHeightAt cada MALECON_NAV_STEP_M en el corredor del río
 * (cx a lo largo, cz de la orilla a la ciudad; el mapa va girado 45°) y se quitan las celdas con agua donde se nada
 * (el río y los caños; no bajo un puente o muelle): la malla solo cruza el agua por los puentes (sus tableros son
 * cajas pisables). Las celdas fuera del límite del lado ciudad o del mundo tampoco entran.
 * @param {any} map mapa unido (generateUnifiedMaleconMap) o un sector
 * @param {{ step?: number, cxRange?: [number, number], czRange?: [number, number] }} [opts] (rangos: para pruebas)
 * @returns {{ positions: Float32Array, indices: Uint32Array }}
 */
export function maleconTerrainTriangles(map, opts = {}) {
  const step = opts.step ?? MALECON_NAV_STEP_M;
  const b = map.maleconData?.boundary;
  const half = map.worldHalf;
  const waterY = map.waterLevel ?? 0;
  const [cx0, cx1] = opts.cxRange ?? (b ? [b.cx0, b.cx1] : [-half * 1.42, half * 1.42]);
  const czRiver = b?.riverCz ? Math.min(...b.riverCz) - 40 : -half * 1.42;
  const [cz0, cz1] = opts.czRange ?? [czRiver, b ? b.czCity : half * 1.42];
  const nx = Math.max(1, Math.ceil((cx1 - cx0) / step));
  const nz = Math.max(1, Math.ceil((cz1 - cz0) / step));
  const positions = new Float32Array((nx + 1) * (nz + 1) * 3);
  const ok = new Uint8Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) {
    const cz = Math.min(cz1, cz0 + j * step);
    for (let i = 0; i <= nx; i++) {
      const cx = Math.min(cx1, cx0 + i * step);
      const x = (cx - cz) * SQRT1_2;
      const z = (cx + cz) * SQRT1_2;
      const v = j * (nx + 1) + i;
      let y = map.getTerrainHeightAt(x, z);
      let deep = map.isInWater(x, waterY, z) && waterY - y > SWIM_CONFIG.swimDepth;
      if (deep) {
        // Bajo un puente o un muelle el suelo sube al tablero: quitado (o con el lecho del río, en rampa desde la orilla
        // por el muestreo de 2 m) dejaba entre la orilla y el tablero una franja que Recast no unía
        const top = map.getTopSolidY(x, z);
        if (top > waterY + 0.3) {
          y = top;
          deep = false;
        }
      }
      positions[v * 3] = x;
      positions[v * 3 + 1] = y;
      positions[v * 3 + 2] = z;
      const inside = Math.abs(x) <= half && Math.abs(z) <= half;
      ok[v] = inside && !deep ? 1 : 0;
    }
  }
  const idx = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const c = a + nx + 1;
      if (!(ok[a] && ok[a + 1] && ok[c] && ok[c + 1])) continue;
      idx.push(a, c, a + 1, c + 1, a + 1, c);
    }
  }
  return { positions, indices: Uint32Array.from(idx) };
}

const NO_TERRAIN = Object.freeze({ positions: new Float32Array(0), indices: new Uint32Array(0) });

/** Terreno más el suelo en malla del mapa (map.collisionMesh: el castillo), si lo trae. */
function withGroundMesh(terrain, mesh) {
  if (!mesh) return terrain;
  // Dentro de la zona de la malla el terreno de 2 m sobra: debajo de las plataformas dejaba suelo «caminable»
  if (mesh.area) {
    const { minX, maxX, minZ, maxZ } = mesh.area, P = terrain.positions, keep = [];
    for (let t = 0; t < terrain.indices.length; t += 3) {
      const a = terrain.indices[t] * 3, b = terrain.indices[t + 1] * 3, c = terrain.indices[t + 2] * 3;
      const x = (P[a] + P[b] + P[c]) / 3, z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
      if (!(x > minX && x < maxX && z > minZ && z < maxZ)) keep.push(terrain.indices[t], terrain.indices[t + 1], terrain.indices[t + 2]);
    }
    terrain = { positions: P, indices: Uint32Array.from(keep) };
  }
  const base = terrain.positions.length / 3;
  const positions = new Float32Array(terrain.positions.length + mesh.positions.length);
  positions.set(terrain.positions, 0);
  positions.set(mesh.positions, terrain.positions.length);
  const indices = new Uint32Array(terrain.indices.length + mesh.indices.length);
  indices.set(terrain.indices, 0);
  for (let k = 0; k < mesh.indices.length; k++) indices[terrain.indices.length + k] = base + mesh.indices[k];
  return { positions, indices };
}

/** Configuración de Recast (metros convertidos a celdas en buildNavConfig). */
export const NAV_AGENT = Object.freeze({
  radius: 0.4,
  height: 1.75,
  maxClimb: 0.55,
  maxSlopeDeg: 48,
  cellSize: 0.4,
  cellHeight: 0.2,
  tileSize: 64
});

/** Agente del mapa: el barco trae celdas más finas (map.navAgent) para que quepan sus puertas y escaleras. */
export const navAgentFor = (map) => ({ ...NAV_AGENT, ...map.navAgent });

export function buildNavConfig(agent = NAV_AGENT) {
  const cs = agent.cellSize;
  const ch = agent.cellHeight;
  return {
    cs,
    ch,
    tileSize: agent.tileSize,
    walkableSlopeAngle: agent.maxSlopeDeg,
    walkableHeight: Math.ceil(agent.height / ch),
    // Hacia arriba: con 0.4 m Recast descartaba las escaleras de 34° (en una rampa los vecinos difieren ~0.54 m)
    walkableClimb: Math.ceil(agent.maxClimb / ch),
    walkableRadius: Math.ceil(agent.radius / cs),
    maxEdgeLen: Math.round(12 / cs),
    maxSimplificationError: 1.3,
    minRegionArea: 8,
    mergeRegionArea: 20,
    maxVertsPerPoly: 6,
    detailSampleDist: 6,
    detailSampleMaxError: 1
  };
}

/**
 * Por defecto las edificaciones de época entran con sus CAJAS de colisión (las que usa el movimiento), no con la
 * malla de triángulos de Rapier (la de los disparos): si la navegación y el movimiento usan geometrías distintas,
 * la ruta lleva por donde el bot no puede pasar (se atascaban encima de techos y balcones).
 */
const NO_ERA_MESH = () => null;
export { getEraCollisionMesh as eraTriangleMesh };

// Caja como 10 triángulos (sin la cara de abajo), normales hacia fuera
const BOX_TRIS = [4, 7, 6, 4, 6, 5, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];

/**
 * @param {any} map mapa generado (generateCocoraMap o el del Gran Malecón)
 * @param {(key: string) => {positions: ArrayLike<number>, indices: ArrayLike<number>} | null} [eraMesh]
 * @param {{ maleconRegion?: { cx: [number, number], cz: [number, number] } }} [opts] maleconRegion: solo un trozo del
 *   corredor del Gran Malecón (pruebas: la malla entera tarda ~35 s)
 * @returns {{ positions: Float32Array, indices: Uint32Array, stats: { terrainTris: number, eraTris: number, boxes: number } }}
 */
export function buildNavGeometry(map, eraMesh = NO_ERA_MESH, opts = {}) {
  // El Gran Malecón mide 1400 m con la misma rejilla de alturas (celdas de 4,4 m, no de 2 m) y tiene río hondo
  const region = isMaleconMapId(map.mapId) ? opts.maleconRegion : null;
  const terrain = isMaleconMapId(map.mapId)
    ? maleconTerrainTriangles(map, region ? { cxRange: region.cx, czRange: region.cz } : {})
    : map.multiLevel
      ? NO_TERRAIN // el barco: todos sus pisos son cajas, y debajo solo hay mar
      : withGroundMesh(buildTerrainTriangles(map.physicsHeightGrid ?? map.heightGrid), map.collisionMesh);
  // Caja del trozo en coordenadas del mundo (el corredor va girado 45°)
  let clip = null;
  if (region) {
    const xs = [];
    const zs = [];
    for (const cx of region.cx) for (const cz of region.cz) { xs.push((cx - cz) * SQRT1_2); zs.push((cx + cz) * SQRT1_2); }
    clip = [Math.min(...xs) - 2, Math.max(...xs) + 2, Math.min(...zs) - 2, Math.max(...zs) + 2];
  }
  const eras = map.eraStructures || [];
  const cols = map.colliders.allColliders;

  // Primero se cuenta para reservar una sola vez
  const meshes = [];
  let vCount = terrain.positions.length / 3;
  let iCount = terrain.indices.length;
  const meshed = new Set();
  for (let i = 0; i < eras.length; i++) {
    const m = eraMesh(eras[i].key);
    if (!m) continue;
    meshed.add(i);
    meshes.push([eras[i], m]);
    vCount += m.positions.length / 3;
    iCount += m.indices.length;
  }
  const boxes = [];
  for (const col of cols) {
    if (col.tag === 'door' || col.tag === 'window' || col.meta?.noNav) continue;
    if (col.tag === 'era_structure' && meshed.has(col.meta?.era)) continue;
    if (clip) {
      const cyl = col.type === 'cylinder';
      const x0 = cyl ? col.x - col.r : col.minX;
      const x1 = cyl ? col.x + col.r : col.maxX;
      const z0 = cyl ? col.z - col.r : col.minZ;
      const z1 = cyl ? col.z + col.r : col.maxZ;
      if (x1 < clip[0] || x0 > clip[1] || z1 < clip[2] || z0 > clip[3]) continue;
    }
    if (col.type === 'box') {
      if (col.maxX > col.minX && col.maxY > col.minY && col.maxZ > col.minZ) boxes.push([col.minX, col.minY, col.minZ, col.maxX, col.maxY, col.maxZ]);
    } else if (col.r > 0 && col.maxY > col.minY) {
      boxes.push([col.x - col.r, col.minY, col.z - col.r, col.x + col.r, col.maxY, col.z + col.r]);
    }
  }
  // Escaleras angostas como rampas (el barco): con los peldaños sueltos quedaban cortadas
  const ramps = map.navRamps || [];
  vCount += boxes.length * 8 + ramps.length * 4;
  iCount += boxes.length * BOX_TRIS.length + ramps.length * 6;
  const positions = new Float32Array(vCount * 3);
  const indices = new Uint32Array(iCount);
  positions.set(terrain.positions, 0);
  indices.set(terrain.indices, 0);
  let vp = terrain.positions.length;
  let ip = terrain.indices.length;
  let eraTris = 0;

  for (const [e, m] of meshes) {
    const base = vp / 3;
    const c = Math.cos(e.rotY);
    const s = Math.sin(e.rotY);
    for (let k = 0; k < m.positions.length; k += 3) {
      const x = m.positions[k];
      const z = m.positions[k + 2];
      // Misma rotación que el colisionador Rapier (cuaternión de yaw rotY)
      positions[vp++] = e.x + x * c + z * s;
      positions[vp++] = e.y + m.positions[k + 1];
      positions[vp++] = e.z - x * s + z * c;
    }
    for (let k = 0; k < m.indices.length; k++) indices[ip++] = base + m.indices[k];
    eraTris += m.indices.length / 3;
  }

  for (const [x0, y0, z0, x1, y1, z1] of boxes) {
    const base = vp / 3;
    for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]) {
      positions[vp++] = x;
      positions[vp++] = y;
      positions[vp++] = z;
    }
    for (let k = 0; k < BOX_TRIS.length; k++) indices[ip++] = base + BOX_TRIS[k];
  }

  for (const quad of ramps) {
    const base = vp / 3;
    for (const p of quad) for (const v of p) positions[vp++] = v;
    // Con la cara hacia arriba
    const [a, b, c] = quad;
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0;
    for (const k of up ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) indices[ip++] = base + k;
  }

  return { positions, indices, stats: { terrainTris: terrain.indices.length / 3, eraTris, boxes: boxes.length } };
}
