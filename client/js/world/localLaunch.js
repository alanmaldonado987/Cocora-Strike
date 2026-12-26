// client/js/world/localLaunch.js
// Proyectil propio en primera persona (lógica pura, sin three.js ni asignaciones por fotograma; test/localLaunch.test.js).
// El servidor decide la trayectoria y la manda en los ticks del mundo, pero ese proyectil llega a la pantalla un viaje
// de red y un retardo de interpolación después: la granada desaparecía de la mano y aparecía metros más allá. Aquí:
//  - en el fotograma en que la mano suelta (o el cohete sale del tubo) se calcula la salida que va a usar el servidor
//    (misma fórmula que rust/cocora-sala/src/explosivos.rs throwExplosive / launchHeavyProjectile: no cambia ninguna regla);
//  - un "fantasma" arranca de la mano (o del cohete del tubo) y en convergeS se pone sobre esa trayectoria;
//  - cuando llega el proyectil del servidor (mismo tipo, cerca de la trayectoria y a tiempo) se le entrega EN EL TIEMPO:
//    el del servidor se dibuja con retardo (interpolación + latencia), es decir más joven por la misma trayectoria; se
//    dibuja adelantado por la trayectoria prevista esa diferencia de edad (lead) y el adelanto se va a cero despacio
//    (como mucho a la mitad del ritmo del reloj): el proyectil siempre avanza, sin frenazos ni marcha atrás. Lo que la
//    física del servidor se separe de la prevista (rozamiento, velocidad del jugador) se funde a la vez.
// Sin rebotes ni rozamiento (el fantasma vive menos de un segundo; el desfase final los absorbe).
// El cohete del RPG-7 no va en parábola: sale lento y enciende el motor (shared/heavyFlight.js, la misma curva que vuela
// el servidor).

import { ROCKET_FLIGHT, rocketDistanceAt } from '../../../shared/heavyFlight.js';

/**
 * convergeS: el fantasma pasa de la mano a la trayectoria del servidor; blendS: duración mínima de la entrega (con más
 * adelanto dura 3 veces el adelanto, así el reloj mostrado nunca va a menos de la mitad del ritmo);
 * matchS: tiempo máximo para emparejar (después el fantasma se quita); tolM: distancia máxima a la trayectoria.
 */
export const LAUNCH_HANDOFF = Object.freeze({ convergeS: 0.12, blendS: 0.22, matchS: 1.2, tolM: 1.6 });

/**
 * @typedef {{ active: boolean, type: string, x: number, y: number, z: number, vx: number, vy: number, vz: number,
 *   g: number, fromX: number, fromY: number, fromZ: number, motor: import('../../../shared/heavyFlight.js').RocketProfile | null,
 *   dx: number, dy: number, dz: number }} Launch
 * x..vz, g: salida que usará el servidor (m, m/s, m/s²); from: de dónde se ve salir (mano o cohete del tubo); motor y
 * d: perfil del motor del cohete y su dirección (null: parábola).
 */
/** @returns {Launch} */
export const createLaunch = () => ({ active: false, type: '', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, fromX: 0, fromY: 0, fromZ: 0, motor: null, dx: 0, dy: 0, dz: 0 });

/**
 * Salida de un lanzable como en rust/cocora-sala/src/explosivos.rs throwExplosive (sin blanco: tiro de jugador).
 * @param {{x:number,y:number,z:number}} origin origen que se manda (ojo)
 * @param {{x:number,y:number,z:number}} dir dirección que se manda (unitaria)
 * @param {{ throwSpeed: number }} cfg EXPLOSIVES[tipo]
 * @param {number} pvx velocidad horizontal del jugador
 * @param {number} pvz
 * @param {number} gravity EXPLOSIVE_GRAVITY (la de spawnProjectile por defecto)
 * @param {Launch} out
 */
export function predictThrowLaunch(origin, dir, cfg, pvx, pvz, gravity, out) {
  const len = Math.hypot(dir.x, dir.y + 0.16, dir.z) || 1;
  const s = cfg.throwSpeed;
  out.x = origin.x + dir.x * 0.45;
  out.y = origin.y + dir.y * 0.45 - 0.1;
  out.z = origin.z + dir.z * 0.45;
  out.vx = (dir.x / len) * s + (pvx || 0) * 0.5;
  out.vy = ((dir.y + 0.16) / len) * s;
  out.vz = (dir.z / len) * s + (pvz || 0) * 0.5;
  out.g = gravity;
  out.motor = null;
  return out;
}

/**
 * Salida del cohete como en launchHeavyProjectile (sin emplazar ni guiar: 0.9 m por delante del ojo, recto, con la
 * carga de lanzamiento y el motor de ROCKET_FLIGHT[tipo]).
 * @param {{x:number,y:number,z:number}} origin
 * @param {{x:number,y:number,z:number}} dir
 * @param {{ speed?: number, gravity?: number }} cfg EXPLOSIVES.rocket
 * @param {number} defaultGravity EXPLOSIVE_GRAVITY
 * @param {Launch} out
 * @param {string} [type] proyectil (EXPLOSIVES[...]): el perfil de su motor
 */
export function predictRocketLaunch(origin, dir, cfg, defaultGravity, out, type = 'rocket') {
  const motor = ROCKET_FLIGHT[type] || null;
  const s = motor ? motor.ejectSpeed : cfg.speed || 50;
  out.x = origin.x + dir.x * 0.9;
  out.y = origin.y + dir.y * 0.9;
  out.z = origin.z + dir.z * 0.9;
  out.vx = dir.x * s;
  out.vy = dir.y * s;
  out.vz = dir.z * s;
  out.g = cfg.gravity ?? defaultGravity;
  out.motor = motor;
  out.dx = dir.x;
  out.dy = dir.y;
  out.dz = dir.z;
  return out;
}

/** Edad (s) de un proyectil del servidor la primera vez que llega (sale en un tick y se manda al siguiente). */
export const FIRST_SEEN_AGE = 0.05;

/**
 * Edad (s) del proyectil del servidor en el instante que se dibuja: los del servidor se dibujan con retardo
 * (renderTime, reloj del servidor en ms), así que la llama y la estela encienden cuando el dibujado llega a esa edad.
 * @param {number} firstT hora del servidor (ms) del primer tick que lo trajo
 * @param {number} renderT hora del servidor (ms) que se dibuja
 */
export function renderedAge(firstT, renderT) {
  return FIRST_SEEN_AGE + (renderT - firstT) / 1000;
}

/** Punto de la trayectoria del servidor t segundos después de salir. */
export function pathPoint(L, t, out) {
  if (L.motor) {
    const d = rocketDistanceAt(L.motor, t);
    out.x = L.x + L.dx * d;
    out.y = L.y + L.dy * d - 0.5 * L.g * t * t;
    out.z = L.z + L.dz * d;
    return out;
  }
  out.x = L.x + L.vx * t;
  out.y = L.y + L.vy * t - 0.5 * L.g * t * t;
  out.z = L.z + L.vz * t;
  return out;
}

const smooth01 = (x) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};

/** Fantasma: la trayectoria más el desfase mano - salida, que se va a cero en convergeS. */
export function ghostPoint(L, t, out) {
  pathPoint(L, t, out);
  const k = 1 - smooth01(t / LAUNCH_HANDOFF.convergeS);
  out.x += (L.fromX - L.x) * k;
  out.y += (L.fromY - L.y) * k;
  out.z += (L.fromZ - L.z) * k;
  return out;
}

/**
 * @typedef {{ s0: number, lead0: number, T: number, t: number, x: number, y: number, z: number }} Handoff
 * s0: edad (s) sobre la trayectoria del dibujado del servidor al entregar; lead0: cuánto más viejo era el fantasma;
 * T: duración; t: tiempo desde la entrega; x, y, z: desvío residual (fantasma - servidor adelantado) que se funde.
 */
/** @returns {Handoff} */
export const createHandoff = () => ({ s0: 0, lead0: 0, T: 0, t: 0, x: 0, y: 0, z: 0 });

const _a = { x: 0, y: 0, z: 0 };
const _b = { x: 0, y: 0, z: 0 };
/** Desplazamiento por la trayectoria de la edad s a la s + lead, en out. */
function leadDelta(L, s, lead, out) {
  pathPoint(L, s + lead, _a);
  pathPoint(L, s, _b);
  out.x = _a.x - _b.x;
  out.y = _a.y - _b.y;
  out.z = _a.z - _b.z;
  return out;
}

/**
 * Edad (s, en [0, maxT]) del punto de la trayectoria más cercano a (x, y, z): muestreo y refinado por tercios.
 * @param {Launch} L
 */
export function pathAgeOf(L, x, y, z, maxT) {
  const d2 = (t) => {
    pathPoint(L, t, _a);
    return (_a.x - x) ** 2 + (_a.y - y) ** 2 + (_a.z - z) ** 2;
  };
  const n = 24;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i <= n; i++) {
    const d = d2((maxT * i) / n);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  let lo = (maxT * Math.max(0, best - 1)) / n;
  let hi = (maxT * Math.min(n, best + 1)) / n;
  for (let k = 0; k < 30; k++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    if (d2(m1) < d2(m2)) hi = m2;
    else lo = m1;
  }
  return (lo + hi) / 2;
}

/**
 * Fotograma de la entrega: el del servidor se dibuja en (rx, ry, rz) con el fantasma (ghostAge s) en ghostPos.
 * @param {Launch} L
 * @param {number} ghostAge
 * @param {{x:number,y:number,z:number}} ghostPos dónde se vio el fantasma este fotograma (se sigue desde ahí)
 * @param {Handoff} h
 */
export function startHandoff(L, ghostAge, ghostPos, rx, ry, rz, h) {
  h.s0 = pathAgeOf(L, rx, ry, rz, Math.max(ghostAge, 0.05));
  h.lead0 = Math.max(0, ghostAge - h.s0);
  h.T = Math.max(LAUNCH_HANDOFF.blendS, 3 * h.lead0);
  h.t = 0;
  leadDelta(L, h.s0, h.lead0, _b);
  h.x = ghostPos.x - (rx + _b.x);
  h.y = ghostPos.y - (ry + _b.y);
  h.z = ghostPos.z - (rz + _b.z);
  return h;
}

/**
 * Siguiente fotograma de la entrega: el del servidor (rx, ry, rz, ya interpolado) adelantado por la trayectoria lo que
 * quede de adelanto, más lo que quede del desvío. Devuelve false al acabar (desde entonces, el del servidor tal cual).
 * @param {Launch} L
 * @param {Handoff} h
 * @param {number} dt
 * @param {{x:number,y:number,z:number}} out
 */
export function stepHandoff(L, h, dt, rx, ry, rz, out) {
  h.t += dt;
  if (h.t >= h.T) {
    out.x = rx;
    out.y = ry;
    out.z = rz;
    return false;
  }
  const k = 1 - smooth01(h.t / h.T);
  leadDelta(L, h.s0 + h.t, h.lead0 * k, out);
  out.x += rx + h.x * k;
  out.y += ry + h.y * k;
  out.z += rz + h.z * k;
  return true;
}

const _p = { x: 0, y: 0, z: 0 };
/**
 * ¿Es este proyectil nuevo del servidor el que se lanzó? Mismo tipo, a tiempo y cerca de la trayectoria (el del
 * servidor sale un poco después: se mira el tramo recorrido hasta ahora).
 * @param {Launch} L
 * @param {string} type
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} ageS segundos desde el lanzamiento
 */
export function matchesLaunch(L, type, x, y, z, ageS) {
  if (!L.active || type !== L.type || !(ageS <= LAUNCH_HANDOFF.matchS)) return false;
  const n = 12;
  let best = Infinity;
  for (let i = 0; i <= n; i++) {
    pathPoint(L, (ageS * i) / n, _p);
    const d = Math.hypot(_p.x - x, _p.y - y, _p.z - z);
    if (d < best) best = d;
  }
  return best <= LAUNCH_HANDOFF.tolM;
}
