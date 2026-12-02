// client/js/ui/gameMenu.js
// Menú de partida (Esc). La partida NO se pausa (es multijugador): solo se suelta el ratón y se ofrecen opciones.
//   Vivo:      Continuar · Ajustes · Controles · Abandonar partida (pide confirmación) · Terminar para todos (anfitrión)
//   Eliminado: Seguir mirando · Ajustes · Salir al lobby · Terminar para todos (anfitrión)
// "Abandonar" y "Salir al lobby" son solo de este jugador: la partida sigue para los demás y él entra en la
// siguiente (el servidor devuelve a todos a la sala al terminar).

/**
 * @param {{
 *   isHost: () => boolean,
 *   isAlive: () => boolean,
 *   onResume: () => void,
 *   onSettings: (tab?: string) => void,
 *   onForfeit: () => void,
 *   onLeave: () => void,
 *   onEndForAll: () => void
 * }} deps
 */
export function createGameMenu({ isHost, isAlive, onResume, onSettings, onForfeit, onLeave, onEndForAll }) {
  const el = document.createElement('div');
  el.id = 'game-menu';
  el.className = 'spec-menu hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Menú de partida');
  el.innerHTML = `
    <div class="spec-menu-box">
      <div class="spec-menu-kicker"></div>
      <h2></h2>
      <button type="button" class="spec-btn spec-btn-primary" data-act="resume"></button>
      <button type="button" class="spec-btn" data-act="settings">⚙ Ajustes</button>
      <button type="button" class="spec-btn" data-act="controls">🎮 Controles</button>
      <button type="button" class="spec-btn spec-btn-danger" data-act="forfeit">🏳 Abandonar partida</button>
      <button type="button" class="spec-btn" data-act="leave">🏠 Salir al lobby</button>
      <button type="button" class="spec-btn spec-btn-danger" data-act="end">⏹ Terminar la partida para todos</button>
      <p class="spec-menu-note"></p>
    </div>`;
  document.body.appendChild(el);
  const $ = (sel) => el.querySelector(sel);
  const kicker = $('.spec-menu-kicker');
  const title = $('h2');
  const note = $('.spec-menu-note');
  const btn = (act) => $(`[data-act="${act}"]`);
  let confirmForfeit = false;

  function open() {
    const alive = isAlive();
    const host = isHost();
    confirmForfeit = false;
    kicker.textContent = alive ? 'Partida en curso' : 'Eliminado';
    kicker.classList.toggle('alive', alive);
    title.textContent = alive ? 'Menú' : '¿Qué quieres hacer?';
    btn('resume').textContent = alive ? '▶ Continuar' : '👁 Seguir mirando';
    btn('forfeit').textContent = '🏳 Abandonar partida';
    btn('controls').classList.toggle('hidden', !alive);
    btn('forfeit').classList.toggle('hidden', !alive);
    btn('leave').classList.toggle('hidden', alive);
    btn('end').classList.toggle('hidden', !host);
    note.textContent = alive
      ? 'El juego no se detiene: los demás siguen jugando mientras estás en este menú.'
      : host
      ? 'Saliendo al lobby, la partida sigue para los demás; al terminarla, todos vuelven a la sala.'
      : 'La partida sigue para los demás. Entrarás en la siguiente cuando termine.';
    el.classList.remove('hidden');
  }
  function close() {
    el.classList.add('hidden');
  }
  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'forfeit' && !confirmForfeit) {
      // Segundo clic para confirmar: abandonar no tiene vuelta atrás
      confirmForfeit = true;
      btn('forfeit').textContent = '⚠ ¿Seguro? Pulsa otra vez para abandonar';
      return;
    }
    if (act === 'settings' || act === 'controls') {
      onSettings(act === 'controls' ? 'controles' : 'general');
      return; // el menú sigue abierto debajo de Ajustes
    }
    close();
    if (act === 'resume') onResume();
    else if (act === 'forfeit') onForfeit();
    else if (act === 'leave') onLeave();
    else if (act === 'end') onEndForAll();
  });

  return { open, close, isOpen: () => !el.classList.contains('hidden') };
}
