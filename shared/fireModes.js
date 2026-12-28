// shared/fireModes.js
// Modos de disparo especiales de las armas (WEAPONS en shared/config.js). Lógica pura: la usan el cliente (cuándo sale
// cada bala) y el servidor (qué disparos acepta y hacia dónde van los perdigones).
//
// - Ráfaga (`burst`, `burstIntervalMs`): un clic suelta `burst` balas separadas `burstIntervalMs`; `fireRateMs` es la
//   pausa desde la última bala de una ráfaga hasta la siguiente ráfaga.
// - Disparo alterno en triángulo (`altFire: { kind: 'triangle', pellets, spreadRad, fireRateMs }`): el clic derecho no
//   apunta; suelta tres balas a la vez en un triángulo fijo (una arriba y dos abajo) de radio `spreadRad` (rad). Gasta
//   una bala del cargador por cada una.
// @ts-check

import { dcos, dsin, dtan } from './detMath.js';

/** Margen con el que el servidor acepta un disparo antes de tiempo (latencia y reloj del cliente). */
export const CADENCE_SLACK = 0.82;
/** Una bala sigue la ráfaga si llega antes de este múltiplo de `burstIntervalMs`; si no, empieza otra ráfaga. */
export const BURST_GRACE = 3;

/**
 * @typedef {{ burst?: number, burstIntervalMs?: number, fireRateMs: number,
 *   altFire?: { kind: 'triangle', pellets: number, spreadRad: number, fireRateMs: number } }} FireSpec
 * @typedef {{ lastShotAt?: number, burstLeft?: number }} ShotClock  estado del tirador en el servidor
 */

/** ¿Dispara en ráfagas? @param {FireSpec | undefined} spec */
export const isBurstWeapon = (spec) => (spec?.burst || 1) > 1 && (spec?.burstIntervalMs || 0) > 0;

/** ¿El clic derecho dispara (en vez de apuntar)? @param {FireSpec | undefined} spec */
export const hasAltFire = (spec) => spec?.altFire?.kind === 'triangle';

/** ¿Esta bala continúa una ráfaga empezada? */
function continuesBurst(spec, s, now, alt) {
  return !alt && isBurstWeapon(spec) && (s.burstLeft || 0) > 0 && now - (s.lastShotAt || 0) <= /** @type {number} */ (spec.burstIntervalMs) * BURST_GRACE;
}

/**
 * Servidor: ¿se acepta un disparo en `now` (ms)? No cambia nada; si se acepta, llamar a `noteShot`.
 * @param {FireSpec} spec
 * @param {ShotClock} s
 * @param {number} now
 * @param {boolean} [alt] disparo alterno (triángulo)
 */
export function shotCadenceOk(spec, s, now, alt = false) {
  const gap = now - (s.lastShotAt || 0);
  if (alt) return hasAltFire(spec) && gap >= /** @type {any} */ (spec.altFire).fireRateMs * CADENCE_SLACK;
  if (continuesBurst(spec, s, now, alt)) return gap >= /** @type {number} */ (spec.burstIntervalMs) * CADENCE_SLACK;
  return gap >= spec.fireRateMs * CADENCE_SLACK;
}

/**
 * Servidor: apunta un disparo aceptado (hora y balas que le quedan a la ráfaga).
 * @param {FireSpec} spec
 * @param {ShotClock} s
 * @param {number} now
 * @param {boolean} [alt]
 */
export function noteShot(spec, s, now, alt = false) {
  if (alt || !isBurstWeapon(spec)) s.burstLeft = 0;
  else s.burstLeft = continuesBurst(spec, s, now, alt) ? /** @type {number} */ (s.burstLeft) - 1 : /** @type {number} */ (spec.burst) - 1;
  s.lastShotAt = now;
}

/**
 * Cliente: balas de una ráfaga que salen en este fotograma (0 o 1). `pressed`: clic nuevo (o guardado) del gatillo.
 * Una ráfaga empezada termina aunque se suelte el botón; `cancelBurst` la corta (sin balas, cambio de arma).
 * @param {{ left?: number, nextAt?: number, readyAt?: number }} st
 * @param {number} now ms
 * @param {boolean} pressed
 * @param {FireSpec} spec
 * @returns {number}
 */
export function stepBurstTrigger(st, now, pressed, spec) {
  const gap = /** @type {number} */ (spec.burstIntervalMs);
  if ((st.left || 0) > 0) {
    if (now < (st.nextAt || 0)) return 0;
    st.left = /** @type {number} */ (st.left) - 1;
    st.nextAt = now + gap;
    if (st.left === 0) st.readyAt = now + spec.fireRateMs;
    return 1;
  }
  if (!pressed || now < (st.readyAt || 0)) return 0;
  st.left = /** @type {number} */ (spec.burst) - 1;
  st.nextAt = now + gap;
  if (st.left === 0) st.readyAt = now + spec.fireRateMs;
  return 1;
}

/** Corta la ráfaga en curso (la siguiente empieza tras la pausa normal). */
export function cancelBurst(st, now, spec) {
  if ((st.left || 0) > 0) st.readyAt = now + (spec?.fireRateMs || 0);
  st.left = 0;
}

/** ¿Queda una ráfaga a medias (las balas salen solas)? */
export const burstInProgress = (st) => (st?.left || 0) > 0;

/** Ángulos (rad) de las tres balas del triángulo en el plano de la mira: arriba, abajo a la izquierda y a la derecha. */
const TRIANGLE_ANGLES = Object.freeze([Math.PI / 2, (7 * Math.PI) / 6, (11 * Math.PI) / 6]);

/**
 * Direcciones de las balas del disparo en triángulo alrededor de `dir` (unitaria): cada una se separa `spreadRad` del
 * centro. Sin asignar memoria si se pasa `out` (3 vectores).
 * @param {{x:number,y:number,z:number}} dir
 * @param {number} spreadRad
 * @param {{x:number,y:number,z:number}[]} [out]
 */
export function triangleDirs(dir, spreadRad, out = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }]) {
  // Base de la mira: derecha (horizontal) y arriba, perpendiculares a la dirección
  let rx = -dir.z;
  let rz = dir.x;
  let rl = Math.hypot(rx, rz);
  if (rl < 1e-6) {
    rx = 1;
    rz = 0;
    rl = 1;
  }
  rx /= rl;
  rz /= rl;
  // arriba = derecha × dir (con la derecha horizontal queda hacia arriba)
  const ux = 0 * dir.z - rz * dir.y;
  const uy = rz * dir.x - rx * dir.z;
  const uz = rx * dir.y - 0 * dir.x;
  const t = dtan(spreadRad);
  for (let i = 0; i < 3; i++) {
    const a = TRIANGLE_ANGLES[i];
    const c = dcos(a) * t;
    const s = dsin(a) * t;
    const x = dir.x + rx * c + ux * s;
    const y = dir.y + uy * s;
    const z = dir.z + rz * c + uz * s;
    const l = Math.hypot(x, y, z) || 1;
    out[i].x = x / l;
    out[i].y = y / l;
    out[i].z = z / l;
  }
  return out;
}

/**
 * Balas que gasta un disparo y perdigones que salen: el alterno gasta una por bala del triángulo (o las que queden).
 * @param {FireSpec & { pellets?: number }} spec
 * @param {boolean} alt
 * @param {number} mag balas en el cargador
 * @returns {{ rounds: number, pellets: number }}
 */
export function shotRounds(spec, alt, mag) {
  if (alt && hasAltFire(spec)) {
    const n = Math.max(0, Math.min(/** @type {any} */ (spec.altFire).pellets, mag));
    return { rounds: n, pellets: n };
  }
  return { rounds: 1, pellets: spec.pellets || 1 };
}
