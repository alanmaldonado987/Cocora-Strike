// client/js/world/decals.js
// Marcas que quedan en el mundo: huecos de bala en paredes, suelo y estructuras, y manchas negras de quemado de las
// explosiones (en el suelo y en las paredes cercanas). Solo visuales (cada cliente las calcula con su propio raycast).
// - Cada tipo es un InstancedMesh (una sola llamada de dibujo) con un tope de marcas: al llenarse se reemplaza la
//   más vieja. Se borran al empezar otra partida.
// - Las marcas no se ponen sobre puertas (se abren o se rompen y la marca quedaría flotando).
// - En las cercas la marca va sobre la tabla dibujada, no sobre su caja de choque (fenceCrossing.js). Si la bala la
//   atraviesa (shared/bulletSim.js pierceRuleFor), queda el hueco de entrada y, por detrás, el de salida astillado.

import * as THREE from 'three';
import { raycastVoxels } from '/shared/mapData.js';
import { classifyFootstepSurface } from '/shared/footstepSurface.js';
import { boxExitDistance } from '/shared/bulletSim.js';
import { createFenceCrossing, findFenceCrossing } from './fenceCrossing.js';

const BULLET_CAPACITY = 500;
const EXIT_CAPACITY = 160;
const SCORCH_CAPACITY = 90;
const FOOTPRINT_CAPACITY = 260; // huellas en la arena: las más viejas se borran al pisar de nuevo
const SURFACE_OFFSET = 0.012; // separación de la superficie para que no parpadee contra ella
const MAX_DECAL_DISTANCE = 140; // disparos más lejanos que esto del jugador no dejan marca (no se verían)
/** Colisionadores de madera delgada que una bala atraviesa y que se dibujan con huecos: la marca va en su malla. */
const FENCE_TAGS = new Set(['fence', 'balcony_rail']);
const FENCE_SLACK = 0.7; // la caja de choque sobresale de las tablas: margen al buscar el cruce con la malla (m)

const _q = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _s = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Hueco de bala: centro oscuro, borde de material astillado y polvo alrededor. */
function bulletHoleTexture() {
  return canvasTexture(64, (g, S) => {
    const c = S / 2;
    let grad = g.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, 'rgba(40,36,32,0.55)');
    grad.addColorStop(0.45, 'rgba(70,64,58,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    // grietas cortas
    g.strokeStyle = 'rgba(25,22,20,0.55)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.random() * 0.5;
      const r0 = S * 0.1;
      const r1 = S * (0.2 + Math.random() * 0.16);
      g.beginPath();
      g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
      g.lineTo(c + Math.cos(a + 0.2) * r1, c + Math.sin(a + 0.2) * r1);
      g.stroke();
    }
    grad = g.createRadialGradient(c, c, 0, c, c, S * 0.13);
    grad.addColorStop(0, 'rgba(5,5,5,1)');
    grad.addColorStop(0.75, 'rgba(18,16,14,0.95)');
    grad.addColorStop(1, 'rgba(18,16,14,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(c, c, S * 0.13, 0, Math.PI * 2);
    g.fill();
  });
}

/** Salida de una bala por una tabla: madera clara arrancada en astillas alrededor del hueco. */
function exitHoleTexture() {
  return canvasTexture(64, (g, S) => {
    const c = S / 2;
    // Astillas claras (la madera de adentro), más largas a lo largo de la veta
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.random() * 0.4;
      const r1 = S * (0.2 + Math.random() * 0.2) * (0.65 + 0.35 * Math.abs(Math.cos(a)));
      const w = 0.16 + Math.random() * 0.14;
      g.fillStyle = `rgba(${196 + ((Math.random() * 30) | 0)},${160 + ((Math.random() * 26) | 0)},112,${0.75 + Math.random() * 0.2})`;
      g.beginPath();
      g.moveTo(c + Math.cos(a - w) * S * 0.09, c + Math.sin(a - w) * S * 0.09);
      g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
      g.lineTo(c + Math.cos(a + w) * S * 0.09, c + Math.sin(a + w) * S * 0.09);
      g.closePath();
      g.fill();
    }
    const grad = g.createRadialGradient(c, c, 0, c, c, S * 0.15);
    grad.addColorStop(0, 'rgba(6,5,4,1)');
    grad.addColorStop(0.7, 'rgba(30,20,12,0.95)');
    grad.addColorStop(1, 'rgba(60,40,22,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(c, c, S * 0.15, 0, Math.PI * 2);
    g.fill();
  });
}

/** Quemado de explosión: hollín negro continuo, con borde irregular y rayas que salen del centro, todo difuminado. */
function scorchTexture() {
  return canvasTexture(256, (g, S) => {
    const c = S / 2;
    // Borde irregular: el radio varía con el ángulo (ruido suave de varios armónicos)
    const k1 = Math.random() * 6;
    const k2 = Math.random() * 6;
    const radiusAt = (a) => c * (0.62 + 0.1 * Math.sin(a * 3 + k1) + 0.07 * Math.sin(a * 7 + k2) + 0.04 * Math.sin(a * 13));
    g.filter = 'blur(10px)';
    g.fillStyle = 'rgba(16,13,11,0.75)';
    g.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = radiusAt(a);
      if (i === 0) g.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
      else g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
    // Rayas de la onda expansiva
    g.filter = 'blur(4px)';
    g.strokeStyle = 'rgba(10,8,7,0.45)';
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const r1 = radiusAt(a) * (1.0 + Math.random() * 0.35);
      g.lineWidth = 2 + Math.random() * 5;
      g.beginPath();
      g.moveTo(c + Math.cos(a) * c * 0.2, c + Math.sin(a) * c * 0.2);
      g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
      g.stroke();
    }
    // Centro más negro y ceniza clara salpicada
    g.filter = 'blur(14px)';
    const core = g.createRadialGradient(c, c, 0, c, c, c * 0.45);
    core.addColorStop(0, 'rgba(4,4,4,0.95)');
    core.addColorStop(1, 'rgba(10,9,8,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, S, S);
    g.filter = 'blur(2px)';
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * c * 0.55;
      g.fillStyle = `rgba(70,64,58,${0.15 + Math.random() * 0.2})`;
      g.fillRect(c + Math.cos(a) * d, c + Math.sin(a) * d, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
    g.filter = 'none';
  });
}

/** Huella de zapato en la arena: suela hundida (más oscura) con el borde de arena levantada, punta hacia +v. */
function footprintTexture() {
  return canvasTexture(128, (g, S) => {
    const sole = (cy, ry, rx, grow = 0) => {
      g.beginPath();
      g.ellipse(S / 2, cy, rx + grow, ry + grow, 0, 0, Math.PI * 2);
      g.fill();
    };
    // Borde claro (arena empujada) y hundido oscuro: planta adelante (arriba en el lienzo) y talón atrás; la suela
    // ocupa casi todo el largo de la marca (~30 cm)
    g.filter = 'blur(3px)';
    g.fillStyle = 'rgba(250,238,208,0.7)';
    sole(S * 0.33, S * 0.22, S * 0.16, 4);
    sole(S * 0.76, S * 0.14, S * 0.12, 4);
    g.filter = 'blur(1.5px)';
    g.fillStyle = 'rgba(78,58,32,0.88)';
    sole(S * 0.34, S * 0.2, S * 0.14);
    sole(S * 0.76, S * 0.125, S * 0.105);
    // surcos de la suela
    g.filter = 'none';
    g.strokeStyle = 'rgba(46,34,18,0.6)';
    g.lineWidth = 2.5;
    for (let y = S * 0.18; y < S * 0.5; y += 7) {
      g.beginPath();
      g.moveTo(S * 0.39, y);
      g.lineTo(S * 0.61, y);
      g.stroke();
    }
    for (let y = S * 0.67; y < S * 0.86; y += 7) {
      g.beginPath();
      g.moveTo(S * 0.42, y);
      g.lineTo(S * 0.58, y);
      g.stroke();
    }
  });
}

function decalMaterial(map, opacity) {
  return new THREE.MeshLambertMaterial({
    map,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4
  });
}

/** Lote de marcas de un tipo: InstancedMesh con anillo (la marca nueva reemplaza a la más vieja). */
function createDecalBatch(scene, material, capacity) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const mesh = new THREE.InstancedMesh(geo, material, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false; // las marcas están repartidas por todo el mapa
  mesh.renderOrder = 1;
  mesh.name = 'decals';
  scene.add(mesh);
  let next = 0;
  return {
    mesh,
    add(point, normal, size, roll = Math.random() * Math.PI * 2) {
      _n.set(normal.x, normal.y, normal.z).normalize();
      _q.setFromUnitVectors(_z, _n);
      _qRoll.setFromAxisAngle(_z, roll);
      _q.multiply(_qRoll);
      _p.set(point.x + _n.x * SURFACE_OFFSET, point.y + _n.y * SURFACE_OFFSET, point.z + _n.z * SURFACE_OFFSET);
      _s.set(size, size, size);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(next, _m);
      next = (next + 1) % capacity;
      mesh.count = Math.min(capacity, mesh.count + 1);
      mesh.instanceMatrix.needsUpdate = true;
    },
    clear() {
      mesh.count = 0;
      next = 0;
    }
  };
}

/**
 * Raycast con la normal de la superficie. Con el mundo Rapier del mapa es exacto; sin él, la normal sale de la cara
 * de la caja tocada o de la pendiente del terreno. Devuelve null si no toca nada o si toca una puerta.
 */
function raycastSurface(map, origin, dir, maxDist, info = null) {
  const hit = raycastVoxels(map, origin, dir, maxDist);
  if (!hit.hit || hit.dist >= maxDist) return null;
  const col = hit.collider;
  if (info) info.collider = col || null; // qué se tocó (para el sonido del impacto)
  if (col && (col.tag === 'door' || col.meta?.doorId)) return null;
  const point = { x: origin.x + dir.x * hit.dist, y: origin.y + dir.y * hit.dist, z: origin.z + dir.z * hit.dist };
  const physics = map.physics;
  if (physics?.raycastNormal) {
    const h = physics.raycastNormal(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxDist);
    if (h) return { point, normal: { x: h.nx, y: h.ny, z: h.nz }, dist: hit.dist };
  }
  if (col && col.type === 'box') {
    // Cara de la caja más cercana al punto de impacto
    const faces = [
      [Math.abs(point.x - col.minX), -1, 0, 0],
      [Math.abs(point.x - col.maxX), 1, 0, 0],
      [Math.abs(point.y - col.minY), 0, -1, 0],
      [Math.abs(point.y - col.maxY), 0, 1, 0],
      [Math.abs(point.z - col.minZ), 0, 0, -1],
      [Math.abs(point.z - col.maxZ), 0, 0, 1]
    ];
    faces.sort((a, b) => a[0] - b[0]);
    return { point, normal: { x: faces[0][1], y: faces[0][2], z: faces[0][3] }, dist: hit.dist };
  }
  if (!col && map.getTerrainNormalAt) {
    const n = map.getTerrainNormalAt(point.x, point.z);
    return { point, normal: { x: n.x, y: n.y, z: n.z }, dist: hit.dist };
  }
  // Cilindro (árbol, poste): normal horizontal desde su eje
  if (col && col.type === 'cylinder' && Number.isFinite(col.x)) {
    const nx = point.x - col.x;
    const nz = point.z - col.z;
    const l = Math.hypot(nx, nz) || 1;
    return { point, normal: { x: nx / l, y: 0, z: nz / l }, dist: hit.dist };
  }
  return { point, normal: { x: -dir.x, y: -dir.y, z: -dir.z }, dist: hit.dist };
}

/**
 * @param {THREE.Scene} scene
 * @param {() => any} getMap mapa vigente (sus colisionadores / mundo Rapier)
 * @param {() => {x:number,y:number,z:number}} getViewer posición del jugador (para no gastar en marcas lejanas)
 * @param {(() => any) | null} [getFoliage] quien tiene las cercas dibujadas (`foliageTiles` y `prototypes.fences`)
 */
export function createDecals(scene, getMap, getViewer, getFoliage = null) {
  const bullets = createDecalBatch(scene, decalMaterial(bulletHoleTexture(), 0.95), BULLET_CAPACITY);
  const exits = createDecalBatch(scene, decalMaterial(exitHoleTexture(), 1), EXIT_CAPACITY);
  const _cross = createFenceCrossing();
  const _from = { x: 0, y: 0, z: 0 };

  /** Cruce del tiro con la cerca dibujada, buscando desde poco antes de `at` (donde tocó su caja de choque). */
  function fenceCrossing(origin, dir, at, far) {
    const f = getFoliage?.();
    return findFenceCrossing(f?.foliageTiles, f?.prototypes?.fences, origin, dir, Math.max(0, at - FENCE_SLACK), far, _cross);
  }
  const scorches = createDecalBatch(scene, decalMaterial(scorchTexture(), 0.92), SCORCH_CAPACITY);
  const footprints = createDecalBatch(scene, decalMaterial(footprintTexture(), 0.9), FOOTPRINT_CAPACITY);
  footprints.mesh.name = 'footprints';
  const _dir = { x: 0, y: 0, z: 0 };

  function nearViewer(p) {
    const v = getViewer();
    return !v || Math.hypot(p.x - v.x, p.y - v.y, p.z - v.z) < MAX_DECAL_DISTANCE;
  }

  const _hit = { collider: null };
  /**
   * Qué tocó la bala, para el sonido del impacto (client/js/audio/sfxRegistry.js impactMaterial): la etiqueta del
   * colisionador o, en el terreno, su material de pisada (pasto, piedra, arena, agua...).
   */
  function hitInfo(map, col, p) {
    // (los contenedores del Carguero son 'scenario_house' con meta.container: metal)
    if (col) return { tag: col.meta?.doorId ? 'door' : col.meta?.container !== undefined ? 'container' : col.tag || 'solid' };
    return { terrain: classifyFootstepSurface(map, p.x, p.y, p.z) };
  }

  /**
   * Marca de un disparo de `origin` a `end` si el rayo termina contra una superficie (no contra un jugador). Devuelve
   * qué tocó (hitInfo) o null.
   */
  function addBulletHole(origin, end) {
    const map = getMap();
    if (!map || !origin || !end || !nearViewer(end)) return null;
    const dx = end.x - origin.x;
    const dy = end.y - origin.y;
    const dz = end.z - origin.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return null;
    _dir.x = dx / len;
    _dir.y = dy / len;
    _dir.z = dz / len;
    // Lo que la bala atravesó por el camino (una cerca: addPierceMarks) se salta: el hueco va donde terminó
    _from.x = origin.x;
    _from.y = origin.y;
    _from.z = origin.z;
    let left = len;
    let s = null;
    for (let k = 0; k < 6; k++) {
      _hit.collider = null;
      s = raycastSurface(map, _from, _dir, left + 0.4, _hit);
      // Puertas: sin marca, pero suenan a madera
      if (!s) return _hit.collider ? hitInfo(map, _hit.collider, end) : null;
      if (s.dist >= left - 0.6) break;
      // Si la superficie está bastante antes del final, la bala terminó en otra cosa (un jugador, un animal)
      const col = /** @type {any} */ (_hit.collider);
      if (!col || !FENCE_TAGS.has(col.tag)) return null;
      const skip = s.dist + boxExitDistance(col, s.point.x, s.point.y, s.point.z, _dir.x, _dir.y, _dir.z) + 0.02;
      _from.x += _dir.x * skip;
      _from.y += _dir.y * skip;
      _from.z += _dir.z * skip;
      left -= skip;
      s = null;
      if (left < 0.05) return null;
    }
    if (!s) return null;
    const info = hitInfo(map, _hit.collider, s.point);
    // En el agua no queda hueco (salpica: gunFx.js)
    if (info.terrain === 'water') return info;
    if (FENCE_TAGS.has(info.tag)) {
      // Bala que se quedó en la cerca: el hueco, en la tabla (si pasó entre dos, no hay dónde)
      if (fenceCrossing(_from, _dir, s.dist, s.dist + FENCE_SLACK)) bullets.add(_cross.entry, _cross.entryNormal, 0.08 + Math.random() * 0.025);
      return info;
    }
    bullets.add(s.point, s.normal, 0.11 + Math.random() * 0.05);
    return info;
  }

  /**
   * Bala que atravesó una cerca camino de `end`: hueco en la cara por donde entró y salida astillada en la de atrás.
   * @param {{x:number,y:number,z:number}} origin
   * @param {{x:number,y:number,z:number}} end
   * @param {{ entry: {x:number,y:number,z:number}, exit: {x:number,y:number,z:number} }} out dónde entró y salió
   * @returns {boolean} dejó las marcas
   */
  function addPierceMarks(origin, end, out) {
    const map = getMap();
    if (!map || !origin || !end || !getFoliage) return false;
    const dx = end.x - origin.x;
    const dy = end.y - origin.y;
    const dz = end.z - origin.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return false;
    _dir.x = dx / len;
    _dir.y = dy / len;
    _dir.z = dz / len;
    const hit = raycastVoxels(map, origin, _dir, len);
    if (!hit.hit || hit.dist >= len - 0.6 || !FENCE_TAGS.has(hit.collider?.tag)) return false;
    if (!fenceCrossing(origin, _dir, hit.dist, Math.min(len, hit.dist + 2 + FENCE_SLACK)) || !_cross.hasExit) return false;
    if (!nearViewer(_cross.entry)) return false;
    bullets.add(_cross.entry, _cross.entryNormal, 0.08 + Math.random() * 0.025);
    exits.add(_cross.exit, _cross.exitNormal, 0.12 + Math.random() * 0.03);
    out.entry.x = _cross.entry.x;
    out.entry.y = _cross.entry.y;
    out.entry.z = _cross.entry.z;
    out.exit.x = _cross.exit.x;
    out.exit.y = _cross.exit.y;
    out.exit.z = _cross.exit.z;
    return true;
  }

  /** Quemado de una explosión: en el suelo bajo ella y en las paredes que tenga cerca. */
  function addScorch(x, y, z, radius) {
    const map = getMap();
    const center = { x, y: y + 0.4, z };
    if (!map || !nearViewer(center)) return;
    const size = Math.max(1.6, radius * 0.75);
    _dir.x = 0;
    _dir.y = -1;
    _dir.z = 0;
    const ground = raycastSurface(map, center, _dir, 3);
    if (ground) scorches.add(ground.point, ground.normal, size);
    // Paredes a menos de ~media onda: rayos horizontales en 8 direcciones
    const reach = Math.max(2.2, radius * 0.6);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      _dir.x = Math.cos(a);
      _dir.y = 0;
      _dir.z = Math.sin(a);
      const wall = raycastSurface(map, center, _dir, reach);
      if (!wall || Math.abs(wall.normal.y) > 0.6) continue;
      // Más grande y oscura cuanto más cerca de la pared estalló
      const k = 1 - wall.dist / reach;
      scorches.add(wall.point, wall.normal, Math.min(2.8, size * (0.4 + 0.45 * k)));
    }
  }

  /**
   * Huella de un pie en (x, z) mirando hacia yaw (pie izquierdo o derecho), si ahí el piso es arena. La normal sale de la
   * pendiente del piso (las montañas de arena son lomas).
   */
  function addFootprint(x, z, yaw, left) {
    const map = getMap();
    if (!map?.getSurfaceAt || !map.getGroundHeightAt) return false;
    const fx = x + Math.cos(yaw) * (left ? -0.13 : 0.13);
    const fz = z - Math.sin(yaw) * (left ? -0.13 : 0.13);
    if (classifyFootstepSurface(map, fx, map.getGroundHeightAt(fx, fz, 50), fz) !== 'sand') return false;
    const y = map.getGroundHeightAt(fx, fz, 50);
    const e = 0.25;
    const hx = map.getGroundHeightAt(fx + e, fz, 50) - map.getGroundHeightAt(fx - e, fz, 50);
    const hz = map.getGroundHeightAt(fx, fz + e, 50) - map.getGroundHeightAt(fx, fz - e, 50);
    const n = { x: -hx / (2 * e), y: 1, z: -hz / (2 * e) };
    footprints.add({ x: fx, y, z: fz }, n, 0.42, yaw + Math.PI);
    return true;
  }

  return {
    addBulletHole,
    addPierceMarks,
    addScorch,
    addFootprint,
    clear() {
      bullets.clear();
      exits.clear();
      scorches.clear();
      footprints.clear();
    }
  };
}
