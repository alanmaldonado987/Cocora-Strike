// shared/bulletSim.js
// Balas con tiempo de vuelo (docs/DISENO_BALISTICA_Y_ARMAS.md, 2.3 y 2.4). Módulo puro: no sabe de salas ni de
// jugadores; quien lo usa (rust/cocora-sala/src/combate.rs) le da un "trazador" que prueba cada tramo contra el mundo y los blancos.
//
// - BulletPool: capacidad fija y arrays planos (Float32Array / Int32Array). Lanzar y soltar una bala no asigna memoria:
//   al soltar, la última ocupa su hueco (swap-remove, O(1)). Lo que no cabe en números (quién disparó, el arma) va en
//   `refs`, objetos creados una sola vez con el pool que se intercambian igual.
// - sweepBullet: avanza una bala `dt` segundos por la parábola exacta y prueba la cuerda entre P(t) y P(t + dt) (swept
//   segment): no atraviesa paredes ni cuerpos delgados aunque en un tick recorra 40 m.
// - Perforación de un salto (2.3): vidrio, contraventana, puerta y rejas de madera según penPower; nada más.
// @ts-check

import { bulletGravityOf, bulletLaunchVelocity } from './ballistics.js';

export const MAX_ACTIVE_BULLETS = 256;
/** Un tick del servidor (20 Hz): el primer tramo (CQB) se resuelve al disparar; el resto, tick a tick. */
export const BULLET_STEP_S = 0.05;
/** Perforaciones por bala (maxHits = 2: lo que atraviesa y donde se queda). */
export const MAX_BULLET_PIERCES = 1;

export const BULLET_FLYING = 0;
export const BULLET_STOPPED = 1;
export const BULLET_EXPIRED = 2;

/**
 * Regla de perforación de un material: penPower mínimo, daño con que sigue (de dmgLo con penPower 0 a dmgHi con 5) y
 * velocidad que le queda.
 * @typedef {{ minPen: number, dmgLo: number, dmgHi: number, speedMult: number }} PierceRule
 */
/** Vidrio: toda bala lo rompe y sigue. */
export const PIERCE_GLASS = Object.freeze({ minPen: 0, dmgLo: 0.85, dmgHi: 1, speedMult: 1 });
/** Contraventana de madera (40 PV). */
export const PIERCE_SHUTTER = Object.freeze({ minPen: 1, dmgLo: 0.65, dmgHi: 0.85, speedMult: 1 });
/** Puerta de madera (90 PV), baranda de balcón y cerca de madera: pierden un cuarto de la velocidad. */
export const PIERCE_WOOD = Object.freeze({ minPen: 2, dmgLo: 0.55, dmgHi: 0.85, speedMult: 0.75 });

/**
 * Regla del material de un colisionador, o null si para cualquier bala (terreno, roca, muros, casas, contenedores,
 * troncos, carrocerías...).
 * @param {string | undefined} tag
 * @param {boolean} [isShutter] la puerta es una contraventana
 * @returns {PierceRule | null}
 */
export function pierceRuleFor(tag, isShutter = false) {
  if (tag === 'window') return PIERCE_GLASS;
  if (tag === 'door') return isShutter ? PIERCE_SHUTTER : PIERCE_WOOD;
  if (tag === 'fence' || tag === 'balcony_rail') return PIERCE_WOOD;
  return null;
}

/**
 * Daño con que sigue la bala tras atravesar el material (más penPower, menos pierde).
 * @param {PierceRule} rule
 * @param {number} penPower
 */
export function pierceDamageMult(rule, penPower) {
  const k = Math.min(1, Math.max(0, (penPower || 0) / 5));
  return rule.dmgLo + (rule.dmgHi - rule.dmgLo) * k;
}

/**
 * Datos de cada bala que no son números. Se crean con el pool y se reutilizan.
 * @typedef {{ shooter: any, weaponId: string, spec: any, damageMult: number, penPower: number, evalOffsetMs: number,
 *   shotOx: number, shotOy: number, shotOz: number, predX: number, predY: number, predZ: number, predEntity: boolean,
 *   predicted: boolean }} BulletRef
 */

/**
 * @typedef {{ capacity: number, count: number,
 *   ox: Float32Array, oy: Float32Array, oz: Float32Array, vx: Float32Array, vy: Float32Array, vz: Float32Array,
 *   g: Float32Array, t: Float32Array, age: Float32Array, maxAge: Float32Array, travelled: Float32Array,
 *   dmgScale: Float32Array, speedNext: Float32Array, pierces: Int32Array, refs: BulletRef[] }} BulletPool
 */

/** @returns {BulletRef} */
function newRef() {
  return {
    shooter: null, weaponId: '', spec: null, damageMult: 1, penPower: 0, evalOffsetMs: 0,
    shotOx: 0, shotOy: 0, shotOz: 0, predX: 0, predY: 0, predZ: 0, predEntity: false, predicted: false
  };
}

/**
 * @param {number} [capacity]
 * @returns {BulletPool}
 */
export function createBulletPool(capacity = MAX_ACTIVE_BULLETS) {
  const f = () => new Float32Array(capacity);
  const refs = [];
  for (let i = 0; i < capacity; i++) refs.push(newRef());
  return {
    capacity, count: 0,
    ox: f(), oy: f(), oz: f(), vx: f(), vy: f(), vz: f(), g: f(), t: f(), age: f(), maxAge: f(), travelled: f(),
    dmgScale: f(), speedNext: f(), pierces: new Int32Array(capacity), refs
  };
}

/**
 * Lanza una bala: posición, velocidad (m/s), gravedad y vida máxima (s). Devuelve su índice, o -1 si el pool está lleno.
 * @param {BulletPool} pool
 */
export function spawnBullet(pool, ox, oy, oz, vx, vy, vz, g, maxAge) {
  if (pool.count >= pool.capacity) return -1;
  const i = pool.count++;
  pool.ox[i] = ox;
  pool.oy[i] = oy;
  pool.oz[i] = oz;
  pool.vx[i] = vx;
  pool.vy[i] = vy;
  pool.vz[i] = vz;
  pool.g[i] = g;
  pool.t[i] = 0;
  pool.age[i] = 0;
  pool.maxAge[i] = maxAge;
  pool.travelled[i] = 0;
  pool.dmgScale[i] = 1;
  pool.speedNext[i] = 1;
  pool.pierces[i] = 0;
  return i;
}

const _v = { x: 0, y: 0, z: 0 };

/**
 * Lanza la bala de un arma desde (ox, oy, oz) hacia (dx, dy, dz) normalizada, con su velocidad de salida, gravedad y
 * puesta a cero; vive hasta recorrer `range` metros. Un arma sin velocidad (machete) cubre todo su alcance en el primer
 * tramo, en línea recta.
 * @param {BulletPool} pool
 * @param {{ range: number, muzzleVelocity?: number, bulletGravity?: number, zeroRange?: number }} spec
 * @param {number} [range]
 */
export function spawnWeaponBullet(pool, ox, oy, oz, dx, dy, dz, spec, range = spec.range) {
  if (!(spec.muzzleVelocity > 0)) {
    const v = range / BULLET_STEP_S;
    return spawnBullet(pool, ox, oy, oz, dx * v, dy * v, dz * v, 0, BULLET_STEP_S);
  }
  bulletLaunchVelocity(spec, dx, dy, dz, _v);
  const speed = Math.hypot(_v.x, _v.y, _v.z);
  return spawnBullet(pool, ox, oy, oz, _v.x, _v.y, _v.z, bulletGravityOf(spec), range / speed);
}

/**
 * Suelta una bala: la última ocupa su hueco (O(1)). Quien recorre el pool hacia atrás no se salta ninguna.
 * @param {BulletPool} pool
 * @param {number} i
 */
export function removeBullet(pool, i) {
  const last = --pool.count;
  if (i === last) return;
  copyBullet(pool, last, pool, i);
  const ref = pool.refs[i];
  pool.refs[i] = pool.refs[last];
  pool.refs[last] = ref;
}

/**
 * Copia el estado numérico de una bala (no sus refs) a otro hueco, del mismo pool o de otro.
 * @param {BulletPool} src
 * @param {number} i
 * @param {BulletPool} dst
 * @param {number} j
 */
export function copyBullet(src, i, dst, j) {
  dst.ox[j] = src.ox[i];
  dst.oy[j] = src.oy[i];
  dst.oz[j] = src.oz[i];
  dst.vx[j] = src.vx[i];
  dst.vy[j] = src.vy[i];
  dst.vz[j] = src.vz[i];
  dst.g[j] = src.g[i];
  dst.t[j] = src.t[i];
  dst.age[j] = src.age[i];
  dst.maxAge[j] = src.maxAge[i];
  dst.travelled[j] = src.travelled[i];
  dst.dmgScale[j] = src.dmgScale[i];
  dst.speedNext[j] = src.speedNext[i];
  dst.pierces[j] = src.pierces[i];
}

/**
 * Punto de la bala `t` segundos después de su último origen (el disparo o la salida del último material atravesado).
 * @param {BulletPool} pool
 * @param {number} i
 * @param {number} t
 * @param {{ x: number, y: number, z: number }} out
 */
export function bulletPointAt(pool, i, t, out) {
  out.x = pool.ox[i] + pool.vx[i] * t;
  out.y = pool.oy[i] + pool.vy[i] * t - 0.5 * pool.g[i] * t * t;
  out.z = pool.oz[i] + pool.vz[i] * t;
  return out;
}

/**
 * ¿Puede esta bala atravesar el material? (le queda el salto y tiene penPower para él)
 * @param {BulletPool} pool
 * @param {number} i
 * @param {PierceRule | null} rule
 * @param {number} penPower
 */
export function canPierce(pool, i, rule, penPower) {
  return Boolean(rule) && pool.pierces[i] < MAX_BULLET_PIERCES && (penPower || 0) >= /** @type {PierceRule} */ (rule).minPen;
}

/**
 * Gasta el salto de la bala en el material: pierde daño y, en la madera, velocidad (al seguir).
 * @param {BulletPool} pool
 * @param {number} i
 * @param {PierceRule} rule
 * @param {number} penPower
 */
export function pierceBullet(pool, i, rule, penPower) {
  pool.pierces[i]++;
  pool.dmgScale[i] *= pierceDamageMult(rule, penPower);
  pool.speedNext[i] = rule.speedMult;
}

/**
 * Lo que la bala prueba en cada tramo. `cast` da la distancia al primer impacto en el tramo (o -1); `hit` decide qué
 * pasa ahí: un número >= 0 es lo que mide el material atravesado (la bala sigue al otro lado, tras pierceBullet); < 0, la
 * bala se queda.
 * @typedef {{ cast: (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, len: number, i: number) => number,
 *   hit: (i: number, x: number, y: number, z: number, dx: number, dy: number, dz: number) => number }} BulletTracer
 */

/**
 * Avanza la bala `dt` segundos probando la cuerda de cada tramo. Devuelve BULLET_FLYING, BULLET_STOPPED (dio en algo) o
 * BULLET_EXPIRED (llegó al final de su alcance).
 * @param {BulletPool} pool
 * @param {number} i
 * @param {number} dt
 * @param {BulletTracer} tracer
 */
export function sweepBullet(pool, i, dt, tracer) {
  let left = dt;
  for (let guard = 0; guard <= MAX_BULLET_PIERCES + 1; guard++) {
    const step = Math.min(left, pool.maxAge[i] - pool.age[i]);
    if (!(step > 1e-6)) return BULLET_EXPIRED;
    const t0 = pool.t[i];
    const t1 = t0 + step;
    const g = pool.g[i];
    const ax = pool.ox[i] + pool.vx[i] * t0;
    const ay = pool.oy[i] + pool.vy[i] * t0 - 0.5 * g * t0 * t0;
    const az = pool.oz[i] + pool.vz[i] * t0;
    const dx = pool.ox[i] + pool.vx[i] * t1 - ax;
    const dy = pool.oy[i] + pool.vy[i] * t1 - 0.5 * g * t1 * t1 - ay;
    const dz = pool.oz[i] + pool.vz[i] * t1 - az;
    const len = Math.hypot(dx, dy, dz);
    const ux = len > 1e-9 ? dx / len : 0;
    const uy = len > 1e-9 ? dy / len : 0;
    const uz = len > 1e-9 ? dz / len : 1;
    const d = len > 1e-9 ? tracer.cast(ax, ay, az, ux, uy, uz, len, i) : -1;
    if (!(d >= 0 && d <= len)) {
      pool.t[i] = t1;
      pool.age[i] += step;
      pool.travelled[i] += len;
      return pool.age[i] >= pool.maxAge[i] - 1e-6 ? BULLET_EXPIRED : BULLET_FLYING;
    }
    const used = (step * d) / len;
    const th = t0 + used;
    const hx = ax + ux * d;
    const hy = ay + uy * d;
    const hz = az + uz * d;
    pool.travelled[i] += d;
    pool.age[i] += used;
    const exit = tracer.hit(i, hx, hy, hz, ux, uy, uz);
    if (!(exit >= 0)) return BULLET_STOPPED;
    // Sigue al otro lado del material, con la velocidad que tenía al tocarlo (menos lo que le quitó)
    const k = pool.speedNext[i];
    const skip = exit + 0.02;
    pool.vy[i] = (pool.vy[i] - g * th) * k;
    pool.vx[i] *= k;
    pool.vz[i] *= k;
    pool.ox[i] = hx + ux * skip;
    pool.oy[i] = hy + uy * skip;
    pool.oz[i] = hz + uz * skip;
    pool.t[i] = 0;
    pool.speedNext[i] = 1;
    pool.travelled[i] += skip;
    left -= used;
  }
  return BULLET_STOPPED;
}

/**
 * Distancia que recorre un rayo dentro de una caja (colisionador 'box' de shared/spatial.js) desde un punto de su
 * superficie: lo que hay que saltar para seguir al otro lado. Sin caja conocida, 0,3 m.
 * @param {any} col
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} dx
 * @param {number} dy
 * @param {number} dz
 */
export function boxExitDistance(col, x, y, z, dx, dy, dz) {
  if (!col || col.type !== 'box') return 0.3;
  let tExit = Infinity;
  if (dx > 1e-9) tExit = Math.min(tExit, (col.maxX - x) / dx);
  else if (dx < -1e-9) tExit = Math.min(tExit, (col.minX - x) / dx);
  if (dy > 1e-9) tExit = Math.min(tExit, (col.maxY - y) / dy);
  else if (dy < -1e-9) tExit = Math.min(tExit, (col.minY - y) / dy);
  if (dz > 1e-9) tExit = Math.min(tExit, (col.maxZ - z) / dz);
  else if (dz < -1e-9) tExit = Math.min(tExit, (col.minZ - z) / dz);
  return Number.isFinite(tExit) ? Math.max(0, Math.min(2, tExit)) : 0.3;
}
