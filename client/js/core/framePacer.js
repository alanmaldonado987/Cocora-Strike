// client/js/core/framePacer.js
// Ritmo del tope de FPS (Ajustes > Límite de FPS) sobre requestAnimationFrame, con cualquier frecuencia de pantalla.
// Lógica pura: se prueba con node:test.
//
// Antes se saltaba un rAF si no habían pasado `tope - 2 ms` desde el último dibujo. En una pantalla de 60 Hz, un tope de
// 45 (22.2 ms) solo dejaba dibujar cada 33.3 ms (30 FPS); en 144 Hz, uno de 60 daba 48. Aquí se lleva una hora límite que
// avanza exactamente el tope en cada dibujo (next += tope) y se dibuja el primer rAF que llega a ella con media vsync de
// margen: la media sale clavada en el tope (en 60 Hz, 45 alterna fotogramas de 16.7 y 33.3 ms). Si se queda muy atrás
// (pestaña en segundo plano, un tirón) se vuelve a sincronizar en vez de dibujar de golpe los atrasados.

export function createFramePacer() {
  let next = null;
  let last = null;
  let vsync = 1000 / 60;
  return {
    /** Intervalo de refresco estimado (ms). */
    get vsyncMs() {
      return vsync;
    },
    /**
     * ¿Toca dibujar en este requestAnimationFrame?
     * @param {number} now marca de tiempo del rAF (ms)
     * @param {number} capMs duración del tope (1000 / FPS); 0 = sin tope
     */
    due(now, capMs) {
      // Intervalo de la pantalla: el rAF más corto reciente (suavizado; los saltados por carga no cuentan)
      if (last !== null) {
        const d = now - last;
        if (d > 2 && d < vsync * 1.5) vsync += (d - vsync) * 0.2;
      }
      last = now;
      if (!(capMs > 0)) {
        next = null;
        return true;
      }
      if (next === null || now - next > capMs) {
        next = now + capMs;
        return true;
      }
      if (now >= next - vsync / 2) {
        next += capMs;
        return true;
      }
      return false;
    },
    reset() {
      next = null;
    }
  };
}
