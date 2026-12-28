// shared/placedExplosives.js
// Explosivos que se colocan (tarea 17): la Claymore plantada con su sensor y el C4 que se pega y se detona a distancia.
// Lógica pura (sin three.js ni sala) que usan el servidor (rust/cocora-sala/src/colocados.rs) y el cliente
// (world/explosivesFx.js dibuja el mismo sensor y la misma orientación):
//   - plantSpot: dónde queda la Claymore delante del jugador (suelo firme, sin agua, sin cuesta fuerte ni pared en medio;
//     si no hay sitio, a los pies);
//   - sensorEnd / sensorCrossed: la línea del sensor (a ras de suelo hacia delante) y si el cuerpo de alguien la cruzó
//     entre dos ticks (cápsula vertical barrida contra el segmento);
//   - claymoreDamageFactor: el daño va sobre todo hacia delante (cono) y un poco alrededor y detrás (rebufo);
//   - plantedLimit: cuántas puede tener plantadas cada jugador (la más vieja se retira al pasarse);
//   - packPlaced / unpackPlaced: la entrada de la lista de colocados del world_tick (campo `xp` del códec).
// @ts-check

import { dcos, dsin } from './detMath.js';

/** Radio del cuerpo (m) para el sensor de la Claymore (la cápsula de colisión del jugador es algo más ancha). */
export const SENSOR_BODY_RADIUS = 0.3;
/** Distancias (m) a las que se prueba plantar la Claymore delante de los pies, de la preferida a la más cercana. */
export const PLANT_TRIES = Object.freeze([1.0, 0.8, 0.55]);
/** A los pies (m) cuando delante no hay sitio. */
export const PLANT_FALLBACK = 0.3;
/** Desnivel máximo (m) entre los pies y el punto (escalón o barranco) y entre dos puntos a 0.3 m (cuesta fuerte). */
const PLANT_MAX_STEP = 0.6;
const PLANT_MAX_SLOPE = 0.3;
/** Práctica: tope de colocados por jugador (no se acaban, pero tantos a la vez solo pesan). */
export const PRACTICE_PLANTED_CAP = 20;
/** C4 de un jugador muerto: sigue puesto (nadie más lo puede detonar) y desaparece pasado este tiempo. */
export const ORPHAN_C4_MS = 180_000;
/** Retardo de radio del detonador (ms) a la primera carga y entre cargas. */
export const DETONATOR_DELAY_MS = 120;
export const DETONATOR_STAGGER_MS = 110;
/** El detonador se pulsa con el C4 en mano al menos este tiempo (subirlo y quitar el seguro: fpThrow.stepDetonator). */
export const DETONATOR_MIN_EQUIP_MS = 250;

/**
 * Dónde se planta la Claymore: en el suelo delante (yaw del jugador), probando PLANT_TRIES. probe trae el mapa en
 * funciones: floorAt(x, yFrom, z) (suelo bajo yFrom), water(x, z) (¿agua?), clear(ax, ay, az, bx, by, bz) (¿línea libre?).
 * @param {{ x: number, y: number, z: number }} feet pies del jugador
 * @param {number} yaw guiñada (delante = (sin yaw, cos yaw))
 * @param {{ floorAt: (x: number, y: number, z: number) => number, water: (x: number, z: number) => boolean,
 *   clear: (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean }} probe
 * @returns {{ x: number, y: number, z: number, dist: number, fallback: boolean }}
 */
export function plantSpot(feet, yaw, probe) {
  const fx = dsin(yaw);
  const fz = dcos(yaw);
  for (const d of PLANT_TRIES) {
    const x = feet.x + fx * d;
    const z = feet.z + fz * d;
    const y = probe.floorAt(x, feet.y + 0.9, z);
    if (!Number.isFinite(y) || Math.abs(y - feet.y) > PLANT_MAX_STEP) continue;
    if (probe.water(x, z)) continue;
    // Cuesta: el suelo un poco delante y detrás del punto
    const ya = probe.floorAt(x + fx * 0.3, y + 0.6, z + fz * 0.3);
    const yb = probe.floorAt(x - fx * 0.3, y + 0.6, z - fz * 0.3);
    if (!Number.isFinite(ya) || !Number.isFinite(yb) || Math.abs(ya - y) > PLANT_MAX_SLOPE || Math.abs(yb - y) > PLANT_MAX_SLOPE) continue;
    // Sin pared (ni puerta) entre el pecho bajo del jugador y el punto
    if (!probe.clear(feet.x, feet.y + 0.5, feet.z, x, y + 0.25, z)) continue;
    return { x, y, z, dist: d, fallback: false };
  }
  return { x: feet.x + fx * PLANT_FALLBACK, y: feet.y, z: feet.z + fz * PLANT_FALLBACK, dist: PLANT_FALLBACK, fallback: true };
}

/** Pendiente máxima del sensor (subida por metro): en cuestas más fuertes se corta contra el suelo. */
export const SENSOR_MAX_SLOPE = 0.45;

/**
 * Inicio y fin de la línea del sensor: desde el emisor (`height` sobre la mina) hacia delante `len` m en horizontal,
 * subiendo o bajando con la cuesta (mine.sensorSlope, m por m: así en una ladera no se corta contra el suelo).
 * @param {{ x: number, y: number, z: number, yaw: number, sensorSlope?: number }} mine
 * @param {number} len
 * @param {number} height
 * @param {{ ax: number, ay: number, az: number, bx: number, by: number, bz: number }} out
 */
export function sensorEnd(mine, len, height, out) {
  const fx = dsin(mine.yaw);
  const fz = dcos(mine.yaw);
  out.ax = mine.x + fx * 0.1;
  out.ay = mine.y + height;
  out.az = mine.z + fz * 0.1;
  out.bx = out.ax + fx * len;
  out.by = out.ay + (mine.sensorSlope || 0) * len;
  out.bz = out.az + fz * len;
  return out;
}

/** Distancia² entre los segmentos 2D p0-p1 y q0-q1 (plano XZ). */
export function segSegDist2(p0x, p0z, p1x, p1z, q0x, q0z, q1x, q1z) {
  const ux = p1x - p0x;
  const uz = p1z - p0z;
  const vx = q1x - q0x;
  const vz = q1z - q0z;
  const wx = p0x - q0x;
  const wz = p0z - q0z;
  const a = ux * ux + uz * uz;
  const b = ux * vx + uz * vz;
  const c = vx * vx + vz * vz;
  const d = ux * wx + uz * wz;
  const e = vx * wx + vz * wz;
  const D = a * c - b * b;
  let sN;
  let sD = D;
  let tN;
  let tD = D;
  if (a < 1e-12 && c < 1e-12) return wx * wx + wz * wz;
  if (a < 1e-12) {
    // p es un punto
    const t = Math.max(0, Math.min(1, e / c));
    const dx = p0x - (q0x + vx * t);
    const dz = p0z - (q0z + vz * t);
    return dx * dx + dz * dz;
  }
  if (c < 1e-12) {
    const s = Math.max(0, Math.min(1, -d / a));
    const dx = p0x + ux * s - q0x;
    const dz = p0z + uz * s - q0z;
    return dx * dx + dz * dz;
  }
  if (D < 1e-12) {
    sN = 0;
    sD = 1;
    tN = e;
    tD = c;
  } else {
    sN = b * e - c * d;
    tN = a * e - b * d;
    if (sN < 0) {
      sN = 0;
      tN = e;
      tD = c;
    } else if (sN > sD) {
      sN = sD;
      tN = e + b;
      tD = c;
    }
  }
  if (tN < 0) {
    tN = 0;
    if (-d < 0) sN = 0;
    else if (-d > a) sN = sD;
    else {
      sN = -d;
      sD = a;
    }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) sN = 0;
    else if (-d + b > a) sN = sD;
    else {
      sN = -d + b;
      sD = a;
    }
  }
  const sc = Math.abs(sN) < 1e-12 ? 0 : sN / sD;
  const tc = Math.abs(tN) < 1e-12 ? 0 : tN / tD;
  const dx = wx + sc * ux - tc * vx;
  const dz = wz + sc * uz - tc * vz;
  return dx * dx + dz * dz;
}

/**
 * ¿El cuerpo (cápsula vertical de radio SENSOR_BODY_RADIUS, de los pies a `height`) cruzó o toca la línea del sensor
 * al pasar de (x0, z0) a (x1, z1) en este tick?
 * @param {{ ax: number, ay: number, az: number, bx: number, by: number, bz: number }} s sensorEnd
 * @param {number} x0
 * @param {number} z0
 * @param {number} x1
 * @param {number} z1
 * @param {number} feetY pies (los más bajos de los dos instantes)
 * @param {number} height alto del cuerpo
 */
export function sensorCrossed(s, x0, z0, x1, z1, feetY, height) {
  // Altura de la línea donde está el cuerpo (la más cercana a su posición de ahora)
  const ux = s.bx - s.ax;
  const uz = s.bz - s.az;
  const l2 = ux * ux + uz * uz;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x1 - s.ax) * ux + (z1 - s.az) * uz) / l2)) : 0;
  const y = s.ay + (s.by - s.ay) * t;
  if (y < feetY - 0.15 || y > feetY + height) return false;
  return segSegDist2(x0, z0, x1, z1, s.ax, s.az, s.bx, s.bz) <= SENSOR_BODY_RADIUS * SENSOR_BODY_RADIUS;
}

/**
 * Fracción del daño máximo de la Claymore para algo a (dx, dz) del centro y a distancia 3D d: dentro del cono de
 * delante (coneDeg de abertura) cae del 100 % al 20 % hasta `radius`; fuera de él solo el rebufo cerca (backRadius,
 * backDamage del daño máximo, que baja a la mitad en su borde).
 * @param {{ radius: number, damage: number, coneDeg?: number, backRadius?: number, backDamage?: number }} cfg
 * @param {number} yaw hacia dónde mira la cara de la mina
 * @param {number} dx
 * @param {number} dz
 * @param {number} d
 */
export function claymoreDamageFactor(cfg, yaw, dx, dz, d) {
  const h = Math.hypot(dx, dz);
  const cos = h > 0.05 ? (dx * dsin(yaw) + dz * dcos(yaw)) / h : 1;
  const half = ((cfg.coneDeg || 60) / 2) * (Math.PI / 180);
  let k = 0;
  if (cos >= dcos(half) && d <= cfg.radius) k = 1 - 0.8 * (d / cfg.radius);
  const br = cfg.backRadius || 0;
  if (br > 0 && d <= br) k = Math.max(k, ((cfg.backDamage || 0) / cfg.damage) * (1 - 0.5 * (d / br)));
  return k;
}

/**
 * Cuántos colocados de un tipo puede tener a la vez un jugador.
 * @param {{ maxPlanted?: number }} cfg
 * @param {boolean} practice
 */
export function plantedLimit(cfg, practice) {
  const n = cfg.maxPlanted || 1;
  return practice ? Math.max(n, PRACTICE_PLANTED_CAP) : n;
}

const q2 = (v) => Math.round(v * 100) / 100 + 0;
const q3 = (v) => Math.round(v * 1000) / 1000 + 0;

/**
 * Entrada de la lista de colocados del world_tick (pocos, y solo se reenvía al cambiar: shared/snapshotCodec.js `xp`).
 * [id, tipo, x, y, z, nx, ny, nz, yaw, armada (0/1), largo del sensor, dueño, vehículo, lx, ly, lz, lnx, lny, lnz,
 *  pendiente del sensor]
 * Pegado a un vehículo, la posición y la normal van en ejes del vehículo (lx..lnz) y x, y, z quedan en 0 (el cliente lo
 * coloca sobre el vehículo dibujado; así no se reenvía en cada tick mientras se mueve).
 * @param {any} pr
 * @param {number} now
 */
export function packPlaced(pr, now) {
  const onVeh = Boolean(pr.vehicleId);
  return [
    pr.id,
    pr.type,
    onVeh ? 0 : q2(pr.x),
    onVeh ? 0 : q2(pr.y),
    onVeh ? 0 : q2(pr.z),
    q3(pr.nx ?? 0),
    q3(pr.ny ?? 1),
    q3(pr.nz ?? 0),
    q3(pr.yaw || 0),
    pr.mine ? (now >= pr.armedAt ? 1 : 0) : 1,
    q2(pr.sensorLen || 0),
    pr.owner || '',
    onVeh ? pr.vehicleId : '',
    onVeh ? q3(pr.lx) : 0,
    onVeh ? q3(pr.ly) : 0,
    onVeh ? q3(pr.lz) : 0,
    onVeh ? q3(pr.lnx) : 0,
    onVeh ? q3(pr.lny) : 0,
    onVeh ? q3(pr.lnz) : 0,
    q3(pr.sensorSlope || 0)
  ];
}

/**
 * Inverso de packPlaced (cliente).
 * @param {any[]} a
 */
export function unpackPlaced(a) {
  return {
    id: a[0],
    type: a[1],
    x: a[2],
    y: a[3],
    z: a[4],
    nx: a[5],
    ny: a[6],
    nz: a[7],
    yaw: a[8],
    armed: a[9] === 1,
    sensorLen: a[10],
    owner: a[11] || null,
    vehicleId: a[12] || null,
    lx: a[13],
    ly: a[14],
    lz: a[15],
    lnx: a[16],
    lny: a[17],
    lnz: a[18],
    sensorSlope: a[19] || 0
  };
}
