// client/js/ui/spectatorMenu.js
// Menú del espectador (Esc estando eliminado): seguir mirando, salir al lobby o, si eres el anfitrión, terminar la
// partida para todos. "Salir al lobby" es solo de este jugador: la partida sigue para los demás y él entra en la
// siguiente (el servidor devuelve a todos a la sala al terminar).

/**
 * @param {{ isHost: () => boolean, onResume: () => void, onLeave: () => void, onEndForAll: () => void }} deps
 */
export function createSpectatorMenu({ isHost, onResume, onLeave, onEndForAll }) {
  const el = document.createElement('div');
  el.id = 'spectator-menu';
  el.className = 'spec-menu hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Menú del espectador');
  el.innerHTML = `
    <div class="spec-menu-box">
      <div class="spec-menu-kicker">Eliminado</div>
      <h2>¿Qué quieres hacer?</h2>
      <button type="button" class="spec-btn spec-btn-primary" data-act="resume">👁 Seguir mirando</button>
      <button type="button" class="spec-btn" data-act="leave">🏠 Salir al lobby</button>
      <button type="button" class="spec-btn spec-btn-danger" data-act="end">⏹ Terminar la partida para todos</button>
      <p class="spec-menu-note"></p>
    </div>`;
  document.body.appendChild(el);
  const note = el.querySelector('.spec-menu-note');
  const endBtn = el.querySelector('[data-act="end"]');

  function open() {
    const host = isHost();
    endBtn.classList.toggle('hidden', !host);
    note.textContent = host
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
    close();
    if (act === 'resume') onResume();
    else if (act === 'leave') onLeave();
    else if (act === 'end') onEndForAll();
  });

  return { open, close, isOpen: () => !el.classList.contains('hidden') };
}
