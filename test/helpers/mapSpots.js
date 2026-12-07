// test/helpers/mapSpots.js
// Sitios del mapa real para las pruebas, buscados en vez de fijados a mano: las únicas casas del mapa son las fincas
// destructibles (shared/map/destructibleHouses.js) y cambian de sitio con la semilla y con el diseño del mapa.
import { SpatialCollisionIndex } from '../../shared/spatial.js';

/** ¿Algún colisionador alto (más de `clearance` sobre el suelo) en el rectángulo [x0,x1]×[z0,z1]? */
function blocked(map, x0, x1, z0, z1, clearance = 0.5, ignore = null) {
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const r = Math.hypot(x1 - x0, z1 - z0) / 2 + 1;
  for (const c of map.colliders.queryNear(cx, cz, r)) {
    if (c.enabled === false || (ignore && ignore(c))) continue;
    const minX = c.minX ?? c.x - c.r;
    const maxX = c.maxX ?? c.x + c.r;
    const minZ = c.minZ ?? c.z - c.r;
    const maxZ = c.maxZ ?? c.z + c.r;
    if (maxX < x0 || minX > x1 || maxZ < z0 || minZ > z1) continue;
    const g = map.getTerrainHeightAt(Math.min(Math.max(cx, minX), maxX), Math.min(Math.max(cz, minZ), maxZ));
    if (c.maxY > g + clearance) return true;
  }
  return false;
}

/** ¿Terreno parejo, seco, poco inclinado y casi a la misma altura (±maxRise m) a lo largo del segmento? */
function flatLane(map, ax, az, bx, bz, maxSlope = 0.18, maxRise = 0.6) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
  const h0 = map.getTerrainHeightAt(ax, az);
  for (let i = 0; i <= n; i++) {
    const x = ax + ((bx - ax) * i) / n;
    const z = az + ((bz - az) * i) / n;
    const h = map.getTerrainHeightAt(x, z);
    if (map.getSlopeAt(x, z) > maxSlope || Math.abs(h - h0) > maxRise || map.isInWater(x, h + 0.2, z)) return false;
  }
  return true;
}

/**
 * Campo abierto: un rectángulo de `halfW` a cada lado y `len` m hacia +Z desde (x, z), sin nada alto, parejo y seco.
 * @returns {{ x: number, z: number }}
 */
export function findOpenField(map, { len = 12, halfW = 4, near = { x: 100, z: -150 } } = {}) {
  for (let ring = 0; ring < 60; ring++) {
    const steps = Math.max(1, ring * 6);
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const x = near.x + Math.cos(a) * ring * 6;
      const z = near.z + Math.sin(a) * ring * 6;
      if (Math.abs(x) > 240 || Math.abs(z + len) > 240 || Math.abs(z) > 240) continue;
      if (!flatLane(map, x, z, x, z + len, 0.25, 1.5)) continue;
      if (blocked(map, x - halfW, x + halfW, z - 2, z + len + 1)) continue;
      return { x, z };
    }
  }
  throw new Error('no hay campo abierto');
}

/** Caja de mundo [minX, maxX, minZ, maxZ] de una finca (sus fragmentos). */
export function fincaBounds(h) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const cell of h.cells.values()) {
    minX = Math.min(minX, cell.min[0]);
    maxX = Math.max(maxX, cell.max[0]);
    minZ = Math.min(minZ, cell.min[2]);
    maxZ = Math.max(maxZ, cell.max[2]);
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * Carril libre y parejo hacia una finca: se sale a `dist` m de su cara por un eje del mundo y se avanza hacia ella.
 * maxRise: cuánto puede subir o bajar el terreno a lo largo del carril (el helicóptero vuela a altura fija).
 * maxBaseStep: alto máximo de la base de la casa delante de la cara elegida (lo que un vehículo sube).
 * @returns {{ house: any, x: number, z: number, heading: number, axis: 'x' | 'z', sign: number, face: number,
 *   center: number, depthFromFace: (x: number, z: number) => number }}
 *   heading: rumbo (sin, cos) hacia la casa; depthFromFace: cuánto se metió un punto más allá de la cara (m).
 */
export function fincaApproach(map, { dist = 45, halfW = 2.2, maxRise = 3, maxBaseStep = 0.45 } = {}) {
  for (const h of map.destructibleHouses) {
    const b = fincaBounds(h);
    const own = (c) => c.meta?.house === h.id || c.tag === 'door';
    for (const [axis, sign] of [['z', -1], ['z', 1], ['x', -1], ['x', 1]]) {
      const face = axis === 'z' ? (sign > 0 ? b.maxZ : b.minZ) : sign > 0 ? b.maxX : b.minX;
      const lo = axis === 'z' ? b.minX : b.minZ;
      const hi = axis === 'z' ? b.maxX : b.maxZ;
      for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.35, 0.65, 0.2, 0.8]) {
        const c = lo + (hi - lo) * t;
        const s0 = face + sign * 1.5;
        const s1 = face + sign * dist;
        const [a0, a1] = [Math.min(s0, s1), Math.max(s0, s1)];
        const lane = axis === 'z' ? [c - halfW, c + halfW, a0, a1] : [a0, a1, c - halfW, c + halfW];
        if (blocked(map, lane[0], lane[1], lane[2], lane[3], 0.5, own)) continue;
        // Sin base o corredor "transitable" más alto que el escalón que sube un vehículo justo delante de la cara: los
        // vehículos no los toman como pared (shared/physics/vehicleController.js) y se meterían en ellos
        const g0 = map.getTerrainHeightAt(axis === 'z' ? c : s0, axis === 'z' ? s0 : c);
        const near = axis === 'z' ? [c - halfW, c + halfW, Math.min(face, s0) - 2, Math.max(face, s0) + 2] : [Math.min(face, s0) - 2, Math.max(face, s0) + 2, c - halfW, c + halfW];
        const step = map.colliders.queryNear((near[0] + near[1]) / 2, (near[2] + near[3]) / 2, 6).some(
          (k) => own(k) && k.walkableTop && k.maxY - g0 > maxBaseStep && k.maxY - g0 < 0.9 && k.maxX > near[0] && k.minX < near[1] && k.maxZ > near[2] && k.minZ < near[3]
        );
        if (step) continue;
        // Frente al carril (en su centro y a 1,2 m a cada lado) hay pared atravesada, delgada a lo largo del carril: no
        // una esquina ni la punta de un muro paralelo, por donde el vehículo se desliza y pasa por el costado de la casa.
        // A 0,9 m del suelo: por debajo de los vanos de las ventanas
        const gy = g0 + 0.9;
        const [f0, f1] = [Math.min(face, face - sign * 1.5), Math.max(face, face - sign * 1.5)];
        const wallAt = (p) => {
          const w = axis === 'z' ? [p - 0.4, p + 0.4, f0, f1] : [f0, f1, p - 0.4, p + 0.4];
          return map.colliders.queryNear((w[0] + w[1]) / 2, (w[2] + w[3]) / 2, 3).some(
            (k) => k.tag === 'house_chunk' && own(k) && !k.walkableTop && k.minY < gy && k.maxY > gy && k.maxX > w[0] && k.minX < w[1] && k.maxZ > w[2] && k.minZ < w[3] &&
              (axis === 'z' ? k.maxZ - k.minZ : k.maxX - k.minX) < 1.0
          );
        };
        if (!wallAt(c - 1.2) || !wallAt(c) || !wallAt(c + 1.2)) continue;
        const x = axis === 'z' ? c : s1;
        const z = axis === 'z' ? s1 : c;
        if (!flatLane(map, x, z, axis === 'z' ? c : s0, axis === 'z' ? s0 : c, 0.18, maxRise)) continue;
        // Rumbo hacia la casa: adelante = (sin, cos)
        const heading = axis === 'z' ? (sign > 0 ? Math.PI : 0) : sign > 0 ? -Math.PI / 2 : Math.PI / 2;
        const center = axis === 'z' ? (b.minZ + b.maxZ) / 2 : (b.minX + b.maxX) / 2;
        const depthFromFace = (px, pz) => ((axis === 'z' ? pz : px) - face) * -sign;
        return { house: h, x, z, heading, axis, sign, face, center, depthFromFace };
      }
    }
  }
  throw new Error('ninguna finca con un carril libre');
}

/**
 * Muro de una finca: un fragmento de colisión delgado en `thinAxis`, largo en el otro eje y alto desde cerca del suelo.
 * @param {'x' | 'z'} thinAxis eje en que el muro es delgado
 */
export function findFincaWall(map, thinAxis = 'z', { minLen = 1.4, minH = 1.8 } = {}) {
  const ok = (c) => {
    if (c.tag !== 'house_chunk' || c.type !== 'box') return false;
    const t = thinAxis === 'z' ? c.maxZ - c.minZ : c.maxX - c.minX;
    const l = thinAxis === 'z' ? c.maxX - c.minX : c.maxZ - c.minZ;
    if (!(t > 0.12 && t < 0.6 && l >= minLen && c.maxY - c.minY >= minH)) return false;
    const cx = (c.minX + c.maxX) / 2;
    const cz = (c.minZ + c.maxZ) / 2;
    if (c.minY >= map.getTerrainHeightAt(cx, cz) + 1.0) return false;
    // Un muro liso: sin puertas, ventanas ni contraventanas a menos de 1,5 m
    return !map.colliders.queryNear(cx, cz, 2.5).some((k) => (k.tag === 'door' || k.tag === 'window') && Math.hypot((k.minX + k.maxX) / 2 - cx, (k.minZ + k.maxZ) / 2 - cz) < 1.5 + Math.max(c.maxX - c.minX, c.maxZ - c.minZ) / 2);
  };
  return map.colliders.allColliders.find(ok) || null;
}

/**
 * Mapa falso plano (y = `ground`) con colisionadores de caja reales: para la física contra un muro sin depender del
 * mapa generado. walls: [minX, maxX, minY, maxY, minZ, maxZ].
 */
export function wallArena(walls, ground = 20) {
  const colliders = new SpatialCollisionIndex(8);
  for (const w of walls) colliders.addBox(w[0], w[1], w[2], w[3], w[4], w[5], false, 'wall');
  return {
    colliders,
    getGroundHeightAt: () => ground,
    getTerrainHeightAt: () => ground,
    getFloorBelowY: () => ground,
    getTopSolidY: () => ground,
    getSlopeAt: () => 0,
    getTerrainNormalAt: () => ({ x: 0, y: 1, z: 0 }),
    getSurfaceAt: () => 0,
    isInWater: () => false
  };
}

/** fincaApproach con la primera de varias exigencias que encuentre carril (de la más estricta a la más suelta). */
export function fincaApproachAny(map, optionsList) {
  for (const opts of optionsList) {
    try {
      return fincaApproach(map, opts);
    } catch {
      /* siguiente */
    }
  }
  throw new Error('ninguna finca con un carril libre');
}
