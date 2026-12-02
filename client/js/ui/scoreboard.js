// client/js/ui/scoreboard.js
// Tabla de la partida (se mantiene abierta mientras se pulsa Tab): cuántos siguen vivos y las bajas de cada jugador.
// Orden: vivos primero y, dentro de cada grupo, más bajas arriba. Tu fila va resaltada.
import { PLAYER_STATE } from '../../../shared/config.js';

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Filas ordenadas para la tabla (función pura: la usan la vista y las pruebas).
 * @param {Record<string, {name?: string, alive?: boolean, kills?: number, isBot?: boolean, state?: string}>} players
 * @param {string|null} selfId
 */
export function scoreboardRows(players, selfId) {
  return Object.entries(players || {})
    .filter(([, p]) => p && p.state !== PLAYER_STATE.LOBBY && !p.isDummy)
    .map(([id, p]) => ({
      id,
      name: p.name || 'Jugador',
      alive: p.alive !== false,
      kills: Math.max(0, Number(p.kills) | 0),
      isBot: Boolean(p.isBot),
      isSelf: id === selfId
    }))
    .sort((a, b) => Number(b.alive) - Number(a.alive) || b.kills - a.kills || a.name.localeCompare(b.name));
}

export function createScoreboard() {
  const el = document.createElement('div');
  el.id = 'scoreboard';
  el.className = 'scoreboard hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Tabla de la partida');
  el.innerHTML = `
    <div class="sb-box">
      <header class="sb-head">
        <h2>Tabla de la partida</h2>
        <div class="sb-stats"><span class="sb-alive"></span><span class="sb-total"></span><span class="sb-mykills"></span></div>
      </header>
      <table class="sb-table">
        <thead><tr><th>#</th><th>Jugador</th><th>Bajas</th><th>Estado</th></tr></thead>
        <tbody></tbody>
      </table>
      <p class="sb-note">Suelta <kbd>Tab</kbd> para volver al juego</p>
    </div>`;
  document.body.appendChild(el);
  const tbody = el.querySelector('tbody');
  const aliveEl = el.querySelector('.sb-alive');
  const totalEl = el.querySelector('.sb-total');
  const myKillsEl = el.querySelector('.sb-mykills');
  let lastKey = '';

  /** Redibuja solo si algo cambió (se llama en cada tick mientras está abierta). */
  function update(players, selfId) {
    if (el.classList.contains('hidden')) return;
    const rows = scoreboardRows(players, selfId);
    const key = rows.map((r) => `${r.id}:${r.alive ? 1 : 0}:${r.kills}:${r.name}`).join('|');
    if (key === lastKey) return;
    lastKey = key;
    const alive = rows.filter((r) => r.alive).length;
    const me = rows.find((r) => r.isSelf);
    aliveEl.innerHTML = `🟢 Vivos <strong>${alive}</strong>`;
    totalEl.innerHTML = `👥 Jugadores <strong>${rows.length}</strong>`;
    myKillsEl.innerHTML = me ? `🎯 Tus bajas <strong>${me.kills}</strong>` : '';
    tbody.innerHTML = rows
      .map(
        (r, i) => `<tr class="${r.alive ? '' : 'sb-dead'} ${r.isSelf ? 'sb-self' : ''}">
          <td>${i + 1}</td>
          <td>${escapeHtml(r.name)}${r.isSelf ? ' <span class="sb-tag">TÚ</span>' : ''}${r.isBot ? ' <span class="sb-tag sb-bot">BOT</span>' : ''}</td>
          <td><strong>${r.kills}</strong></td>
          <td>${r.alive ? '<span class="sb-state-alive">Vivo</span>' : '<span class="sb-state-dead">Eliminado</span>'}</td>
        </tr>`
      )
      .join('');
  }

  return {
    show(players, selfId) {
      el.classList.remove('hidden');
      lastKey = '';
      update(players, selfId);
    },
    hide() {
      el.classList.add('hidden');
    },
    update,
    isOpen: () => !el.classList.contains('hidden')
  };
}
