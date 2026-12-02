// client/js/core/browserShortcuts.js
// Que los atajos del navegador no estropeen la partida (p. ej. Ctrl+W, que cierra la pestaña: Ctrl es deslizarse y
// W avanzar). Tres capas, solo mientras se juega:
//   1. Pantalla completa + Keyboard Lock (Chrome y Edge): con el teclado bloqueado, Ctrl+W, Ctrl+T, Ctrl+N, Alt+F4…
//      llegan al juego y no al navegador. Es la única forma de frenar esos atajos: el navegador no deja cancelarlos
//      desde la página. Se pide al hacer clic para jugar (hace falta un gesto del usuario); Esc corto abre el menú
//      del juego y mantener Esc sale de la pantalla completa. Se desactiva en Ajustes → General.
//   2. preventDefault de los atajos que sí se pueden cancelar (Ctrl+R/F5 recargar, Ctrl+S/P/F/D/H/J/U, F3…).
//   3. Si aun así se intenta cerrar o recargar la página, el navegador pregunta antes de salir de la partida.

/** Teclas que no se tocan nunca: pantalla completa y herramientas de desarrollo. */
const ALWAYS_ALLOWED = new Set(['F11', 'F12']);

/**
 * ¿Este evento de teclado es un atajo del navegador que conviene cancelar durante la partida?
 * Ctrl/⌘/Alt + cualquier tecla (salvo las permitidas y Ctrl+Shift+I/J/C de las herramientas), o F1–F10.
 * @param {{ code: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, shiftKey?: boolean }} e
 */
export function isBrowserShortcut(e) {
  if (ALWAYS_ALLOWED.has(e.code)) return false;
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && ['KeyI', 'KeyJ', 'KeyC'].includes(e.code)) return false;
  if (/^F([1-9]|10)$/.test(e.code)) return true;
  if (e.ctrlKey || e.metaKey || e.altKey) {
    // La tecla modificadora sola (Ctrl para deslizarse) no es un atajo
    return !/^(Control|Alt|Meta|Shift)(Left|Right)$/.test(e.code);
  }
  return false;
}

const isTyping = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable);

/**
 * @param {{ isInMatch: () => boolean, isEnabled: () => boolean, canvas: HTMLElement }} deps
 *   isInMatch: se está jugando (HUD a la vista); isEnabled: ajuste "pantalla completa en partida"
 */
export function installBrowserShortcutGuard({ isInMatch, isEnabled, canvas }) {
  const kb = /** @type {any} */ (navigator).keyboard;
  let locked = false;

  async function enterLockedFullscreen() {
    if (!isEnabled() || !isInMatch()) return;
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
      if (kb?.lock && document.fullscreenElement) {
        await kb.lock();
        locked = true;
      }
    } catch {
      // Sin permiso o sin soporte (Firefox, Safari): quedan las capas 2 y 3
    }
  }

  function release() {
    if (locked) kb?.unlock?.();
    locked = false;
  }

  // Clic en el juego (el mismo que captura el ratón): es el gesto que permite la pantalla completa
  canvas.addEventListener('mousedown', () => {
    if (!locked || !document.fullscreenElement) enterLockedFullscreen();
  });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) release();
  });

  window.addEventListener(
    'keydown',
    (e) => {
      if (!isInMatch()) {
        if (locked) release(); // en el lobby, los atajos del navegador vuelven a funcionar
        return;
      }
      // Con el teclado bloqueado, Esc ya no suelta el ratón: lo hacemos aquí para que se abra el menú del juego
      if (locked && e.code === 'Escape' && document.pointerLockElement) {
        document.exitPointerLock?.();
        return;
      }
      if (!isTyping(document.activeElement) && isBrowserShortcut(e)) e.preventDefault();
    },
    true
  );

  window.addEventListener('beforeunload', (e) => {
    if (!isInMatch()) return;
    e.preventDefault();
    e.returnValue = ''; // navegadores antiguos: hace falta para que pregunten
  });

  return { release, isLocked: () => locked };
}
