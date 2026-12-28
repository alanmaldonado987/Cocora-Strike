// client/js/ui/gunGameText.js
// Textos del modo Carrera de armas (shared/gunGameMode.js): resumen de la pantalla final.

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
