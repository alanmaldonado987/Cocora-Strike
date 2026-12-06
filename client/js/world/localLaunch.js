// client/js/world/localLaunch.js
// Proyectil propio en primera persona (lógica pura, sin three.js ni asignaciones por fotograma; test/localLaunch.test.js).
// El servidor decide la trayectoria y la manda en los ticks del mundo, pero ese proyectil llega a la pantalla un viaje
// de red y un retardo de interpolación después: la granada desaparecía de la mano y aparecía metros más allá. Aquí:
//  - en el fotograma en que la mano suelta (o el cohete sale del tubo) se calcula la salida que va a usar el servidor
//    (misma fórmula que server/room/explosives.js throwExplosive / launchHeavyProjectile: no cambia ninguna regla);
//  - un "fantasma" arranca de la mano (o del cohete del tubo) y en convergeS se pone sobre esa trayectoria;
//  - cuando llega el proyectil del servidor (mismo tipo, cerca de la trayectoria y a tiempo) se le entrega: el fantasma
//    se oculta y el del servidor se dibuja con el desfase de ese instante, que se va a cero en blendS.
// Sin rebotes ni rozamiento (el fantasma vive menos de un segundo; el desfase final los absorbe).

/**
 * convergeS: el fantasma pasa de la mano a la trayectoria del servidor; blendS: el desfase de la entrega se va a cero;
 * matchS: tiempo máximo para emparejar (después el fantasma se quita); tolM: distancia máxima a la trayectoria.
 */
export const LAUNCH_HANDOFF = Object.freeze({ convergeS: 0.12, blendS: 0.22, matchS: 1.2, tolM: 1.6 });

/**
 * @typedef {{ active: boolean, type: string, x: number, y: number, z: number, vx: number, vy: number, vz: number,
 *   g: number, fromX: number, fromY: number, fromZ: number }} Launch
 * x..vz, g: salida que usará el servidor (m, m/s, m/s²); from: de dónde se ve salir (mano o cohete del tubo).
 */
/** @returns {Launch} */
export const createLaunch = () => ({ active: false, type: '', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, fromX: 0, fromY: 0, fromZ: 0 });

/**
 * Salida de un lanzable como en server/room/explosives.js throwExplosive (sin blanco: tiro de jugador).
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
  return out;
}

/**
 * Salida del cohete como en launchHeavyProjectile (sin emplazar ni guiar: 0.9 m por delante del ojo, recto).
 * @param {{x:number,y:number,z:number}} origin
 * @param {{x:number,y:number,z:number}} dir
 * @param {{ speed?: number, gravity?: number }} cfg EXPLOSIVES.rocket
 * @param {number} defaultGravity EXPLOSIVE_GRAVITY
 * @param {Launch} out
 */
export function predictRocketLaunch(origin, dir, cfg, defaultGravity, out) {
  const s = cfg.speed || 50;
  out.x = origin.x + dir.x * 0.9;
  out.y = origin.y + dir.y * 0.9;
  out.z = origin.z + dir.z * 0.9;
  out.vx = dir.x * s;
  out.vy = dir.y * s;
  out.vz = dir.z * s;
  out.g = cfg.gravity ?? defaultGravity;
  return out;
}

/** Punto de la trayectoria del servidor t segundos después de salir. */
export function pathPoint(L, t, out) {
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

/** Desfase que queda t segundos después de la entrega (off0 = fantasma - servidor en ese instante). */
export function handoffOffset(off0, t, out) {
  const k = 1 - smooth01(t / LAUNCH_HANDOFF.blendS);
  out.x = off0.x * k;
  out.y = off0.y * k;
  out.z = off0.z * k;
  return out;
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
