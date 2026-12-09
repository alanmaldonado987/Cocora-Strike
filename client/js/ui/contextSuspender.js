// client/js/ui/contextSuspender.js
// Soltar y recuperar a propósito el contexto WebGL de un lienzo secundario (el escaparate de la sala, auditoría A7):
//  - suspend(): se pierde el contexto (WEBGL_lose_context) para liberar todo lo subido a él. Si hay una compilación de
//    programas en curso (compileAsync), se espera a que acabe: con el contexto perdido, three la seguía sondeando cada
//    10 ms durante toda la partida (COMPLETION_STATUS no vuelve a ser true).
//  - resume(): se pide recuperarlo. restoreContext solo vale después de que haya llegado el evento webglcontextlost
//    (si no, el navegador lo rechaza): se espera a ese evento y, si aun así no vuelve, se reintenta fotograma a fotograma.
// Lógica sin DOM (se prueba en Node): el lienzo, el renderizador y requestAnimationFrame se inyectan.

/** Reintentos de restoreContext (uno por fotograma) antes de rendirse. */
export const MAX_RESTORE_TRIES = 60;
/** Espera máxima a una compilación en curso antes de soltar el contexto igualmente (ms). */
export const MAX_COMPILE_WAIT_MS = 3000;

/**
 * @param {{
 *   isLost: () => boolean,
 *   lose: () => void,
 *   restore: () => void,
 *   pendingCompile: () => Promise<unknown> | null,
 *   nextFrame: (fn: () => void) => void,
 *   wait?: (ms: number) => Promise<void>,
 *   onResumed: () => void
 * }} deps  onResumed: el contexto ya está (recuperado o nunca se perdió): compilar y volver a dibujar
 */
export function createContextSuspender({ isLost, lose, restore, pendingCompile, nextFrame, wait = null, onResumed }) {
  let suspended = false;
  let lossRequested = false; // lose() pedido y aún sin evento webglcontextlost
  let lostEventSeen = false;
  let wantRestore = false;
  let tries = 0;

  function loseNow() {
    if (!suspended || lossRequested || lostEventSeen) return;
    lossRequested = true;
    lose();
  }

  function tryRestore() {
    if (suspended || !wantRestore) return;
    if (!lostEventSeen) return; // se hace al llegar webglcontextlost
    if (!isLost()) {
      wantRestore = false;
      return;
    }
    restore();
    // El navegador puede rechazarlo (INVALID_OPERATION, sin excepción): si el contexto sigue perdido en el siguiente
    // fotograma y no llegó webglcontextrestored, otra vez
    nextFrame(() => {
      if (!wantRestore || suspended || !isLost()) return;
      if (++tries < MAX_RESTORE_TRIES) tryRestore();
    });
  }

  return {
    suspend() {
      if (suspended) return;
      suspended = true;
      wantRestore = false;
      const p = pendingCompile();
      if (!p) {
        loseNow();
        return;
      }
      const timeout = wait ? wait(MAX_COMPILE_WAIT_MS) : null;
      Promise.race(timeout ? [p, timeout] : [p]).then(loseNow, loseNow);
    },
    resume() {
      if (!suspended) return;
      suspended = false;
      if (!lossRequested && !lostEventSeen && !isLost()) {
        onResumed(); // nunca llegó a soltarse (compilaba): sigue igual
        return;
      }
      wantRestore = true;
      tries = 0;
      tryRestore();
    },
    /** webglcontextlost del lienzo. */
    onContextLost() {
      lossRequested = false;
      lostEventSeen = true;
      tryRestore();
    },
    /** webglcontextrestored del lienzo. @returns {boolean} si toca compilar y volver a dibujar */
    onContextRestored() {
      lostEventSeen = false;
      wantRestore = false;
      if (suspended) {
        loseNow(); // se volvió a suspender mientras se recuperaba: otra vez fuera
        return false;
      }
      onResumed();
      return true;
    },
    get suspended() {
      return suspended;
    }
  };
}
