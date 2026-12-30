// client/js/ui/gunGameText.js
// Textos del modo Carrera de armas (shared/gunGameMode.js): el arma que llevas y la que sigue (teamHud.js) y el
// resumen de la pantalla final.

import { WEAPONS } from '../../../shared/config.js';
import { GUN_GAME_FINAL_WEAPON, gunGameWeaponAt } from '../../../shared/gunGameMode.js';

/** Nombre del arma de un nivel. El último es el machete: el nombre largo del arma blanca no dice nada aquí. */
export function gunGameWeaponName(id) {
  if (id === GUN_GAME_FINAL_WEAPON) return 'Machete';
  return WEAPONS[id]?.name || id;
}

/**
 * Lo que se ve arriba durante la carrera: en qué arma vas, cuál es y la que toca después de la próxima baja. Los ids
 * eligen la silueta de cada una (WEAPON_SVG_PATHS de hud.js).
 * @param {string[]} order orden de la partida (con el machete al final)
 * @param {number} level nivel propio (0 = la primera)
 * @returns {{ level: number, total: number, step: string, currentId: string, current: string,
 *   nextId: string | null, next: string, final: boolean } | null}
 */
export function gunGameLadderText(order, level) {
  if (!Array.isArray(order) || !order.length) return null;
  const lvl = Math.max(0, Math.min(order.length - 1, level | 0));
  const final = lvl >= order.length - 1;
  const currentId = gunGameWeaponAt(order, lvl);
  const nextId = final ? null : gunGameWeaponAt(order, lvl + 1);
  return {
    level: lvl,
    total: order.length,
    step: `${lvl + 1} / ${order.length}`,
    currentId,
    current: gunGameWeaponName(currentId),
    nextId,
    next: nextId ? gunGameWeaponName(nextId) : 'Una baja y ganas',
    final
  };
}

/**
 * Título y línea de la pantalla final.
 * (Sin el número de arma de cada uno: el modo no muestra cuántas hay ni en cuál va nadie.)
 * @param {{ reason: 'knife'|'time', standings: { id: string, name: string, kills: number }[] }} gg
 * @param {string|null} winnerId
 * @param {string|null} selfId
 */
export function gunGameGameOverText(gg, winnerId, selfId) {
  const top = gg.standings || [];
  const winner = top.find((r) => r.id === winnerId) || top[0] || null;
  const iWon = Boolean(winner) && winner.id === selfId;
  const meIdx = top.findIndex((r) => r.id === selfId);
  const how = gg.reason === 'knife' ? 'con la baja del machete' : 'al acabar el tiempo';
  const title = iWon ? '¡GANASTE LA CARRERA!' : meIdx >= 0 ? `QUEDASTE #${meIdx + 1}` : 'FIN DE LA CARRERA';
  const podium = top
    .slice(0, 3)
    .map((r, i) => `${i + 1}. ${r.name} (${r.kills} ${r.kills === 1 ? 'baja' : 'bajas'})`)
    .join(' · ');
  const line = winner ? `${iWon ? 'Ganaste' : `Ganó ${winner.name}`} ${how} — ${podium}` : podium;
  return { title, line };
}
