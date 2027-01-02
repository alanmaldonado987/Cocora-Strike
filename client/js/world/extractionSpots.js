// client/js/world/extractionSpots.js
// Zonas despejadas de extracción para la cinemática de ganadores (CH-47F Chinook): elige el punto más cercano al
// ganador que esté en tierra firme, fuera del agua y sin edificios ni árboles en el volumen de descenso.
// Módulo puro (sin Three.js ni DOM) para poder probarlo en Node contra los cinco mapas reales.

import { WATER_LEVEL, WORLD_HALF } from '../../../shared/config.js';
import { isMaleconMapId, sanitizeMapId } from '../../../shared/maps.js';

/** Radio horizontal libre que necesita la zona de aterrizaje en mapas abiertos (m). */
export const EXTRACTION_CLEAR_RADIUS_M = 8.0;
/** Radio mínimo en escenarios estrechos como la cubierta del Carguero (m). */
export const EXTRACTION_TIGHT_RADIUS_M = 4.2;
/** Altura vertical despejada sobre el suelo para el descenso del Chinook (m). */
export const EXTRACTION_CEILING_M = 16.0;
/** Desnivel máximo permitido alrededor del punto de extracción (m). */
const MAX_SLOPE_SPAN_M = 2.6;

/**
 * Etiquetas de colisionadores que son suelo o límites del escenario y no estorban al helicóptero.
 */
const IGNORED_TAGS = new Set(['bounds', 'floor', 'ground', 'ramp', 'bridge_deck', 'sidewalk', 'road']);

/**
 * Zonas candidatas por mapa (x, z, heading en rad hacia donde apunta el morro del Chinook; la rampa queda hacia atrás).
 * Si el mapa es procedural (Valle), también se consulta su plaza/monumento y se busca alrededor si algo cayó encima.
 */
export const EXTRACTION_CANDIDATES = Object.freeze({
  cocora: Object.freeze([
    { x: 0, z: 0, heading: 0.4, label: 'Valle del Cocora' },
    { x: -170, z: -86, heading: 0.8, label: 'Pradera oeste' },
    { x: 168, z: 36, heading: -0.6, label: 'Claro este' },
    { x: -150, z: 108, heading: 1.2, label: 'Ladera norte' }
  ]),
  malecon_rio: Object.freeze([
    { x: 0, z: 0, heading: Math.PI * 0.25, label: 'Gran Malecón' },
    { x: -120, z: -120, heading: Math.PI * 0.25, label: 'Sector Norte' },
    { x: 120, z: 120, heading: -Math.PI * 0.75, label: 'Sector Sur' },
    { x: 260, z: 260, heading: Math.PI * 0.25, label: 'Muelle Sur' }
  ]),
  pueblo_atomico: Object.freeze([
    { x: 0, z: -66, heading: 0, label: 'Avenida Norte' },
    { x: 0, z: 66, heading: Math.PI, label: 'Avenida Sur' },
    { x: -34, z: -22, heading: Math.PI * 0.5, label: 'Cruce Oeste' },
    { x: 62, z: -22, heading: -Math.PI * 0.5, label: 'Cruce Este' }
  ]),
  carguero: Object.freeze([
    { x: 4, z: 50, heading: Math.PI, label: 'Cubierta de popa', tight: true, hoverClearance: 0.6 },
    { x: 4.2, z: -43.4, heading: 0, label: 'Cubierta de proa', tight: true, hoverClearance: 0.6 },
    { x: 0, z: 0, heading: 0, label: 'Cubierta central', tight: true, hoverClearance: 0.8 }
  ]),
  castillo_san_felipe: Object.freeze([
    { x: 12, z: -98, heading: 0, label: 'Explanada Norte' },
    { x: -4, z: 128, heading: Math.PI, label: 'Explanada Sur' },
    { x: -92, z: 0, heading: Math.PI * 0.5, label: 'Flanco Oeste' },
    { x: 92, z: 0, heading: -Math.PI * 0.5, label: 'Flanco Este' }
  ])
});

/** ¿El colisionador `c` invade un círculo horizontal `(x, z, r)` entre `[minY, maxY]`? */
function colliderHitsCylinder(c, x, z, r, minY, maxY) {
  if (!c || c.disabled) return false;
  if (c.tag && IGNORED_TAGS.has(c.tag)) return false;
  const cMinY = c.minY ?? c.y ?? -1e6;
  const cMaxY = c.maxY ?? (c.y != null && c.height != null ? c.y + c.height : 1e6);
  if (cMaxY <= minY || cMinY >= maxY) return false;

  if (c.type === 'cylinder' || (c.radius != null && c.x != null && c.z != null)) {
    const dx = x - c.x;
    const dz = z - c.z;
    const sum = r + (c.radius || 0);
    return dx * dx + dz * dz < sum * sum;
  }
  if (c.minX != null && c.maxX != null && c.minZ != null && c.maxZ != null) {
    const cx = Math.max(c.minX, Math.min(c.maxX, x));
    const cz = Math.max(c.minZ, Math.min(c.maxZ, z));
    const dx = x - cx;
    const dz = z - cz;
    return dx * dx + dz * dz < r * r;
  }
  return false;
}

/** ¿Está el punto `(x, z)` dentro del área jugable del mapa con margen? */
function insideBounds(map, x, z, margin) {
  const b = map?.playBounds;
  if (b) {
    return x >= b.minX + margin && x <= b.maxX - margin && z >= b.minZ + margin && z <= b.maxZ - margin;
  }
  const half = (map?.worldHalf ?? WORLD_HALF) - Math.max(16, margin);
  return Math.abs(x) <= half && Math.abs(z) <= half;
}

/** Altura del suelo transitable en `(x, z)` (usa `getGroundHeightAt` si existe, o `getTerrainHeightAt`). */
function groundAt(map, x, z) {
  if (typeof map?.getGroundHeightAt === 'function') return map.getGroundHeightAt(x, z);
  if (typeof map?.getTerrainHeightAt === 'function') return map.getTerrainHeightAt(x, z);
  return 0;
}

/**
 * Evalúa si `(x, z)` sirve para bajar el CH-47F: en tierra firme, plano y sin obstáculos altos alrededor.
 * @param {any} map
 * @param {number} x
 * @param {number} z
 * @param {number} [radius]
 * @returns {{ ok: boolean, y: number }}
 */
export function evaluateExtractionSpot(map, x, z, radius = EXTRACTION_CLEAR_RADIUS_M) {
  if (!map || !Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, y: 0 };
  const margin = Math.min(radius, 4);
  if (!insideBounds(map, x, z, margin)) return { ok: false, y: 0 };
  const y = groundAt(map, x, z);
  const waterLevel = map.waterLevel ?? WATER_LEVEL;
  if (!Number.isFinite(y) || y < waterLevel + 0.45) return { ok: false, y: 0 };
  if (typeof map.isInWater === 'function' && map.isInWater(x, z)) return { ok: false, y: 0 };

  // Verifica que el terreno alrededor sea razonablemente plano para que el helicóptero y los ganadores no queden enterrados
  const probe = Math.min(5, radius * 0.75);
  let minY = y;
  let maxY = y;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const py = groundAt(map, x + Math.cos(a) * probe, z + Math.sin(a) * probe);
    if (!Number.isFinite(py) || py < waterLevel + 0.25) return { ok: false, y: 0 };
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  if (maxY - minY > MAX_SLOPE_SPAN_M) return { ok: false, y: 0 };

  if (map.colliders?.queryNear) {
    const near = map.colliders.queryNear(x, z, radius + 2);
    for (let i = 0; i < near.length; i++) {
      if (colliderHitsCylinder(near[i], x, z, radius, y + 1.15, y + EXTRACTION_CEILING_M)) {
        return { ok: false, y: 0 };
      }
    }
  }
  return { ok: true, y };
}

/**
 * Busca en espiral un claro válido alrededor de `(originX, originZ)` si ninguno de los puntos fijos sirvió.
 */
function searchSpiral(map, originX, originZ, radius, maxDist = 140, step = 10) {
  const base = evaluateExtractionSpot(map, originX, originZ, radius);
  if (base.ok) return { x: originX, y: base.y, z: originZ };
  for (let r = step; r <= maxDist; r += step) {
    const count = Math.max(8, Math.round((2 * Math.PI * r) / step));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const x = originX + Math.cos(a) * r;
      const z = originZ + Math.sin(a) * r;
      const res = evaluateExtractionSpot(map, x, z, radius);
      if (res.ok) return { x, y: res.y, z };
    }
  }
  return null;
}

/**
 * Elige el mejor punto de extracción en `map`, priorizando el candidato válido más cercano a `anchor`.
 * Nunca devuelve `null`: si el escenario es muy estrecho relaja el radio y, en último caso, usa la base o el centro.
 * @param {any} map
 * @param {{ x?: number, z?: number } | null} [anchor] posición aproximada del ganador
 * @returns {{ x: number, y: number, z: number, heading: number, hoverClearance: number, label: string }}
 */
export function pickExtractionSpot(map, anchor = null) {
  const rawId = map?.mapId || 'cocora';
  const catalogId = isMaleconMapId(rawId) ? 'malecon_rio' : sanitizeMapId(rawId);
  const ax = Number.isFinite(anchor?.x) ? anchor.x : 0;
  const az = Number.isFinite(anchor?.z) ? anchor.z : 0;

  const list = [...(EXTRACTION_CANDIDATES[catalogId] || [])];
  // En mapas con bases de equipo o monumento, las sumamos como opciones adicionales
  if (map?.teamBases?.A) list.push({ x: map.teamBases.A.x, z: map.teamBases.A.z, heading: 0, label: 'Base Alfa', tight: catalogId === 'carguero', hoverClearance: catalogId === 'carguero' ? 0.6 : 0 });
  if (map?.teamBases?.B) list.push({ x: map.teamBases.B.x, z: map.teamBases.B.z, heading: Math.PI, label: 'Base Bravo', tight: catalogId === 'carguero', hoverClearance: catalogId === 'carguero' ? 0.6 : 0 });
  if (map?.salentoTown) list.push({ x: map.salentoTown.x, z: map.salentoTown.z, heading: 0.4, label: 'Plaza de Salento' });

  // Ordenar candidatos por distancia al ganador
  list.sort((a, b) => Math.hypot(a.x - ax, a.z - az) - Math.hypot(b.x - ax, b.z - az));

  for (const c of list) {
    const r = c.tight ? EXTRACTION_TIGHT_RADIUS_M : EXTRACTION_CLEAR_RADIUS_M;
    const res = evaluateExtractionSpot(map, c.x, c.z, r);
    if (res.ok) {
      return { x: c.x, y: res.y, z: c.z, heading: c.heading || 0, hoverClearance: c.hoverClearance || 0, label: c.label || 'Zona de extracción' };
    }
  }

  // Búsqueda en espiral alrededor del ganador y luego alrededor del centro o primer candidato
  const tight = catalogId === 'carguero';
  const radius = tight ? EXTRACTION_TIGHT_RADIUS_M : EXTRACTION_CLEAR_RADIUS_M;
  const maxDist = map?.playBounds ? Math.max(40, (map.playBounds.maxZ - map.playBounds.minZ) * 0.5) : 180;
  const nearAnchor = searchSpiral(map, ax, az, radius, maxDist, tight ? 4 : 10);
  if (nearAnchor) {
    return { ...nearAnchor, heading: 0.35, hoverClearance: tight ? 0.6 : 0, label: 'Zona de extracción' };
  }
  const nearOrigin = searchSpiral(map, 0, 0, EXTRACTION_TIGHT_RADIUS_M, maxDist, tight ? 4 : 10);
  if (nearOrigin) {
    return { ...nearOrigin, heading: 0.35, hoverClearance: tight ? 0.8 : 0.4, label: 'Zona de extracción' };
  }

  // Respaldo absoluto (p. ej. escenario diminuto o mapa plano de pruebas)
  const fallback = list[0] || { x: 0, z: 0, heading: 0, label: 'Zona de extracción' };
  const fy = groundAt(map, fallback.x, fallback.z);
  return {
    x: fallback.x,
    y: Number.isFinite(fy) ? fy : 0,
    z: fallback.z,
    heading: fallback.heading || 0,
    hoverClearance: fallback.hoverClearance || 1.2,
    label: fallback.label || 'Zona de extracción'
  };
}
