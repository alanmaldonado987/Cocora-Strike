// server/room/botNav.js
// Ayudas de la IA de bots: seguir una ruta de la malla de navegación (Recast).
// Módulo puro salvo computeNavPath (consulta WASM): se prueba en Node.

import { computeNavPath } from '../nav/navService.js';

/** Se recalcula la ruta si el objetivo se movió más que esto (m) o pasó este tiempo (ms). */
export const NAV_REPATH_GOAL_M = 4;
export const NAV_REPATH_MS = 1600;
/** Una esquina se da por alcanzada a esta distancia horizontal (m). Pequeña: con 1.1 m el bot cortaba en diagonal
 * y no entraba a escaleras de 1.9 m de ancho. */
export const NAV_CORNER_REACHED_M = 0.5;
/** Cerca de una esquina (m) el bot frena a esta velocidad (m/s) para girar sin pasarse. */
export const NAV_CORNER_SLOW_M = 2.2;
export const NAV_CORNER_SPEED = 3.6;
/** Rutas que se pueden calcular por tick entre todos los bots (cada una cuesta 0.3-7 ms). */
export const NAV_PATHS_PER_TICK = 3;

/**
 * Siguiente punto hacia el que caminar: la próxima esquina de la ruta al objetivo, o null si no hay malla/ruta
 * (el bot sigue entonces en línea recta con su esquiva de siempre).
 * @param {{ spend: () => boolean }} budget presupuesto de rutas del tick
 * @param {() => number} [random] azar en [0, 1) (la sala pasa room.random; sin él, el valor medio)
 */
export function nextNavWaypoint(ai, bot, goal, now, nav, groundY, budget, random = () => 0.5) {
  if (!nav) return null;
  const moved = !ai.navGoal || Math.hypot(goal.x - ai.navGoal.x, goal.z - ai.navGoal.z) > NAV_REPATH_GOAL_M;
  if ((moved || now >= (ai.navRepathAt || 0)) && budget.spend()) {
    const path = computeNavPath(nav, { x: bot.x, y: bot.y, z: bot.z }, { x: goal.x, y: groundY, z: goal.z }, ai.navPathBuf || (ai.navPathBuf = []));
    ai.navPath = path;
    ai.navIdx = 1; // el punto 0 es la posición de partida
    ai.navGoal = { x: goal.x, z: goal.z };
    ai.navRepathAt = now + NAV_REPATH_MS + random() * 500;
  }
  const path = ai.navPath;
  if (!path) return null;
  while (ai.navIdx < path.length && Math.hypot(path[ai.navIdx].x - bot.x, path[ai.navIdx].z - bot.z) < NAV_CORNER_REACHED_M) {
    ai.navIdx++;
  }
  return ai.navIdx < path.length ? path[ai.navIdx] : goal;
}

/**
 * ¿El bot va por el último tramo de su ruta hacia `goal`? Sin malla (waypoint null), el propio objetivo, o con la malla
 * el último punto de la ruta (nextNavWaypoint devuelve puntos de la ruta, nunca el objeto `goal`).
 * @param {any} ai
 * @param {{ x: number, z: number } | null} waypoint
 * @param {{ x: number, z: number }} goal
 */
export function isFinalNavLeg(ai, waypoint, goal) {
  if (!waypoint || waypoint === goal) return true;
  return Array.isArray(ai?.navPath) && ai.navPath.length > 0 && ai.navIdx >= ai.navPath.length - 1;
}
