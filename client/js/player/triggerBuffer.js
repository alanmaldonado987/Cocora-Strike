// client/js/player/triggerBuffer.js
// Clic guardado de las armas semiautomáticas: si se aprieta el gatillo poco antes de que el arma esté lista (la espera
// entre disparos), el disparo sale en cuanto lo esté en vez de perderse. Solo cliente: el servidor ya valida la
// cadencia. Lógica pura, probada en test/gameFeel.test.js.

/** Ventana del clic guardado (ms): un clic que llega antes de esto, con más espera por delante, se pierde. */
export const TRIGGER_BUFFER_MS = 120;

/**
 * Gatillo efectivo de este fotograma.
 * @param {{ until?: number }} buf estado del arma (se reutiliza)
 * @param {number} nowMs
 * @param {boolean} pressed clic nuevo este fotograma
 * @param {number} cooldownSec espera que le queda al arma
 * @param {number} [windowMs]
 */
export function bufferedTrigger(buf, nowMs, pressed, cooldownSec, windowMs = TRIGGER_BUFFER_MS) {
  if (pressed && cooldownSec > 1e-7 && cooldownSec * 1000 <= windowMs) buf.until = nowMs + windowMs;
  return pressed || nowMs < (buf.until || 0);
}

/** El disparo salió (o se cambió de arma): el clic guardado ya no vale. */
export function clearTriggerBuffer(buf) {
  if (buf) buf.until = 0;
}
