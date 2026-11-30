// server/room/botNav.js
// Ayudas de la IA de bots: seguir una ruta de la malla de navegación (Recast) y apuntar una granada.
// Módulo puro salvo computeNavPath (consulta WASM): se prueba en Node.

import { GRENADE_CONFIG } from '../../shared/grenade.js';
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
 */
export function nextNavWaypoint(ai, bot, goal, now, nav, groundY, budget) {
  if (!nav) return null;
  const moved = !ai.navGoal || Math.hypot(goal.x - ai.navGoal.x, goal.z - ai.navGoal.z) > NAV_REPATH_GOAL_M;
  if ((moved || now >= (ai.navRepathAt || 0)) && budget.spend()) {
    const path = computeNavPath(nav, { x: bot.x, y: bot.y, z: bot.z }, { x: goal.x, y: groundY, z: goal.z }, ai.navPathBuf || (ai.navPathBuf = []));
    ai.navPath = path;
    ai.navIdx = 1; // el punto 0 es la posición de partida
    ai.navGoal = { x: goal.x, z: goal.z };
    ai.navRepathAt = now + NAV_REPATH_MS + Math.random() * 500;
  }
  const path = ai.navPath;
  if (!path) return null;
  while (ai.navIdx < path.length && Math.hypot(path[ai.navIdx].x - bot.x, path[ai.navIdx].z - bot.z) < NAV_CORNER_REACHED_M) {
    ai.navIdx++;
  }
  return ai.navIdx < path.length ? path[ai.navIdx] : goal;
}

/**
 * Dirección y tiempo de cocinado para que una granada caiga cerca de `target` desde `eye`.
 * Tiro parabólico de ángulo bajo (rapidez fija) apuntando ~3 m antes por lo que rueda tras caer; la dirección
 * descuenta la elevación extra (lobUp) que añade el lanzamiento. Devuelve null si está fuera de alcance.
 */
export function botGrenadeAim(eye, target) {
  const C = GRENADE_CONFIG;
  const dx = target.x - eye.x;
  const dz = target.z - eye.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1) return null;
  const d = Math.max(4, dist - 3);
  const dy = target.y - eye.y;
  const v2 = C.throwSpeed * C.throwSpeed;
  const g = C.gravity;
  const disc = v2 * v2 - g * (g * d * d + 2 * dy * v2);
  if (disc < 0) return null;
  const theta = Math.atan((v2 - Math.sqrt(disc)) / (g * d));
  const hx = dx / dist;
  const hz = dz / dist;
  const dir = { x: hx * Math.cos(theta), y: Math.sin(theta) - C.lobUp, z: hz * Math.cos(theta) };
  const flightMs = (d / (C.throwSpeed * Math.cos(theta))) * 1000;
  const cookMs = Math.max(0, Math.min(1500, C.fuseMs - flightMs - 900));
  return { dir, cookMs, theta };
}
