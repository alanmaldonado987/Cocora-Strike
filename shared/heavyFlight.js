// shared/heavyFlight.js
// Vuelo de los proyectiles de las armas pesadas (cliente y servidor; tarea 18). Lógica pura.
// - RPG-7: como el PG-7V de verdad, la carga de lanzamiento lo saca del tubo despacio (sin quemar al tirador) y unos
//   metros más allá enciende el motor, que lo acelera hasta su velocidad de crucero. La distancia recorrida es una
//   curva exacta por tramos (sin motor, acelerando, crucero) más la caída de la gravedad: el servidor la sigue a
//   cualquier paso y el cliente dibuja el fantasma propio por la misma curva (world/localLaunch.js).
// - Javelin: lanzamiento suave. El motor de expulsión lo saca del tubo a poca velocidad, cae un poco sin motor y a
//   ejectS enciende el motor de vuelo; desde ahí lo guía server/room/explosives.steerGuided (sube y cae desde arriba).
// - Mortero y tatuco: tiro de ángulo alto como en una tabla de tiro: cuanto más cerca el blanco, más vertical el tubo
//   (la granada sube más y tarda más); a la distancia máxima, el ángulo más bajo. Lo usan el servidor al lanzar, la
//   parábola que ve el artillero (deployAim.js) y el tubo del arma emplazada (deployProps.js).
// @ts-check

import { raycastVoxels } from './physics/raycast.js';
import { EXPLOSIVE_GRAVITY } from './config.js';

/**
 * Perfil del motor por tipo de proyectil (m/s, s, m/s²). ejectSpeed: salida del tubo; igniteS: cuándo enciende el
 * motor; accel: aceleración del motor hasta maxSpeed (crucero).
 * @typedef {{ ejectSpeed: number, igniteS: number, accel: number, maxSpeed: number }} RocketProfile
 */
/** @type {Readonly<Record<string, RocketProfile>>} */
export const ROCKET_FLIGHT = Object.freeze({
  // PG-7V: sale a ~117 m/s y el motor lo lleva a ~295 m/s; aquí a escala de juego (que se vea y se pueda esquivar)
  // (crucero 92 m/s: más cerca del PG-7V real sin volverse instantáneo; docs/DISENO_BALISTICA_Y_ARMAS.md)
  rocket: Object.freeze({ ejectSpeed: 30, igniteS: 0.1, accel: 160, maxSpeed: 92 })
});

/**
 * Javelin: salida suave por delante del tubo, algo por encima de la mira (ejectPitch rad: el tubo se apunta un poco
 * arriba y así el misil sin motor no toca el suelo de delante en una cuesta), caída sin motor y encendido a ejectS.
 */
export const JAVELIN_LAUNCH = Object.freeze({ ejectSpeed: 13, ejectPitch: 0.25, ejectS: 0.32, ejectGravity: 9.81 });

/** Mortero y tatuco: elevación del tubo (grados) en el alcance mínimo (maxDeg) y en el máximo (minDeg). */
export const LOB_ELEVATION = Object.freeze({
  // M224 / mortero de 60 mm: de 45° a 85° en la tabla de tiro
  mortar: Object.freeze({ maxDeg: 82, minDeg: 47 }),
  // Tatuco: tubo artesanal sobre un caballete, más tendido
  tatuco: Object.freeze({ maxDeg: 70, minDeg: 45 })
});

/**
 * Distancia (m) recorrida por el cohete a lo largo de la mira t segundos después de salir.
 * @param {RocketProfile} P
 * @param {number} t
 */
export function rocketDistanceAt(P, t) {
  if (t <= 0) return 0;
  if (t <= P.igniteS) return P.ejectSpeed * t;
  const s0 = P.ejectSpeed * P.igniteS;
  const burn = (P.maxSpeed - P.ejectSpeed) / P.accel;
  const tb = t - P.igniteS;
  if (tb <= burn) return s0 + P.ejectSpeed * tb + 0.5 * P.accel * tb * tb;
  return s0 + P.ejectSpeed * burn + 0.5 * P.accel * burn * burn + P.maxSpeed * (tb - burn);
}

/** Rapidez (m/s) a lo largo de la mira t segundos después de salir. */
export function rocketSpeedAt(P, t) {
  if (t < P.igniteS) return P.ejectSpeed;
  return Math.min(P.maxSpeed, P.ejectSpeed + P.accel * (t - P.igniteS));
}

/** ¿Motor encendido? (llama y estela de humo). */
export function rocketLit(P, t) {
  return t >= P.igniteS;
}

/** ¿Motor de vuelo del Javelin encendido? */
export function javelinLit(t) {
  return t >= JAVELIN_LAUNCH.ejectS;
}

/**
 * Punto del cohete t segundos después de salir de `o` hacia `d` (unitaria), con la gravedad g.
 * @param {{x:number,y:number,z:number}} o
 * @param {{x:number,y:number,z:number}} d
 * @param {RocketProfile} P
 * @param {number} g
 * @param {number} t
 * @param {{x:number,y:number,z:number}} out
 */
export function rocketPointAt(o, d, P, g, t, out) {
  const s = rocketDistanceAt(P, t);
  out.x = o.x + d.x * s;
  out.y = o.y + d.y * s - 0.5 * g * t * t;
  out.z = o.z + d.z * s;
  return out;
}

/**
 * Elevación del tubo (grados) para un blanco a `dist` m (horizontal), o null si el proyectil no tiene tabla (ángulo fijo
 * de EXPLOSIVES[type].launchAngleDeg).
 * @param {string} type EXPLOSIVES[...] del proyectil
 * @param {number} dist
 * @param {{ minRange?: number, range: number }} wSpec arma (alcance mínimo y máximo)
 * @returns {number | null}
 */
export function lobElevationDeg(type, dist, wSpec) {
  const E = LOB_ELEVATION[type];
  if (!E) return null;
  const lo = wSpec.minRange || 0;
  const span = Math.max(1e-6, wSpec.range - lo);
  const k = Math.max(0, Math.min(1, (dist - lo) / span));
  return E.maxDeg + (E.minDeg - E.maxDeg) * k;
}

/**
 * @typedef {{ x: number, y: number, z: number, vx: number, vy: number, vz: number, gravity: number,
 *   motor?: RocketProfile | null, flightT?: number, dx?: number, dy?: number, dz?: number }} FlightBody
 * motor: perfil del cohete (con la dirección de salida d, unitaria); sin motor, parábola exacta.
 */
/**
 * Un paso de vuelo de dt segundos: desplazamiento en `out` (no mueve el cuerpo: el servidor mira antes si choca) y
 * velocidad y reloj de vuelo (flightT) actualizados. Parábola exacta sin motor; con motor, la curva del cohete.
 * @param {FlightBody} pr
 * @param {number} dt
 * @param {{x:number,y:number,z:number}} out
 */
export function stepFlight(pr, dt, out) {
  const t0 = pr.flightT || 0;
  const t1 = t0 + dt;
  pr.flightT = t1;
  if (pr.motor) {
    const ds = rocketDistanceAt(pr.motor, t1) - rocketDistanceAt(pr.motor, t0);
    const dx = pr.dx ?? 0;
    const dy = pr.dy ?? 0;
    const dz = pr.dz ?? 0;
    out.x = dx * ds;
    out.y = dy * ds - 0.5 * pr.gravity * (t1 * t1 - t0 * t0);
    out.z = dz * ds;
    const s = rocketSpeedAt(pr.motor, t1);
    pr.vx = dx * s;
    pr.vy = dy * s - pr.gravity * t1;
    pr.vz = dz * s;
    return out;
  }
  out.x = pr.vx * dt;
  out.y = pr.vy * dt - 0.5 * pr.gravity * dt * dt;
  out.z = pr.vz * dt;
  pr.vy -= pr.gravity * dt;
  return out;
}

const _clrDir = { x: 0, y: 0, z: 0 };
const _clrFrom = { x: 0, y: 0, z: 0 };
/**
 * ¿Están despejados los primeros metros de la parábola (hasta que la espoleta se arma, armM)? Si algo los corta (un
 * techo, una palma, la boca metida en algo), la granada sería fallida: el artillero ve "sin espacio" y no dispara
 * (deployAim.js). Tramos de 0,03 s desde la misma boca; sin asignaciones (el rayo devuelve su resultado).
 * @param {any} map
 * @param {{x:number,y:number,z:number}} from boca
 * @param {{x:number,y:number,z:number}} v velocidad de salida
 * @param {number} armM
 * @param {number} [gravity]
 */
export function lobArmClear(map, from, v, armM, gravity = EXPLOSIVE_GRAVITY) {
  let px = from.x;
  let py = from.y;
  let pz = from.z;
  const dir = _clrDir;
  const o = _clrFrom;
  for (let i = 1; i <= 200; i++) {
    const t = i * 0.03;
    const nx = from.x + v.x * t;
    const ny = from.y + v.y * t - 0.5 * gravity * t * t;
    const nz = from.z + v.z * t;
    const len = Math.hypot(nx - px, ny - py, nz - pz);
    if (len > 1e-6) {
      dir.x = (nx - px) / len;
      dir.y = (ny - py) / len;
      dir.z = (nz - pz) / len;
      o.x = px;
      o.y = py;
      o.z = pz;
      const h = raycastVoxels(map, o, dir, len);
      if (h.hit && h.dist <= len) return false;
    }
    if (Math.hypot(nx - from.x, ny - from.y, nz - from.z) >= armM) return true;
    px = nx;
    py = ny;
    pz = nz;
  }
  return true;
}
