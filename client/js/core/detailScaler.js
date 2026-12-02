// client/js/core/detailScaler.js
// Detalle dinámico: segundo escalón después de la resolución dinámica (resolution.js). Si con la resolución ya en
// su mínimo los fotogramas siguen tardando más de lo que da la pantalla (p. ej. el contador se queda en ~30 FPS en
// una gráfica integrada), baja el detalle por pasos: antialiasing (msaaSamplesFor), radio del pasto, alcance de la
// vegetación pequeña y distancia a la que los soldados proyectan sombra (world.setDetailScale). Cuando sobra rendimiento y la resolución
// ya volvió a su máximo, prueba a subirlo; si al subir vuelve a faltar, espera el doble antes del siguiente intento.
// Lógica pura (sin DOM ni THREE).

/** Escalones de detalle (1 = completo). */
export const DETAIL_LEVELS = Object.freeze([1, 0.75, 0.5, 0.25]);

/**
 * Antialiasing (MSAA) para un escalón de detalle: es el primer recorte (el que más ahorra en gráficas integradas:
 * con 4× el fotograma tardaba más del doble en la medición), luego el pasto y las sombras lejanas.
 * @param {number} detail escalón (DETAIL_LEVELS)
 * @param {number} presetSamples muestras del preset de calidad
 */
export function msaaSamplesFor(detail, presetSamples) {
  if (detail >= 1) return presetSamples;
  if (detail >= 0.75) return Math.min(2, presetSamples);
  return 0;
}

/**
 * @param {{ windowMs?: number, slowMs?: number, fastMs?: number, probeEveryMs?: number }} [opts]
 */
export function createDetailScaler({ windowMs = 2500, slowMs = 20, fastMs = 15.5, probeEveryMs = 20000 } = {}) {
  let index = 0;
  let windowStart = null;
  let sum = 0;
  let frames = 0;
  let lastChange = 0;
  let probeWait = probeEveryMs;
  let lastWasProbe = false;

  return {
    /** Detalle actual (1 = completo). */
    get scale() {
      return DETAIL_LEVELS[index];
    },

    /**
     * @param {number} frameMs duración real del fotograma
     * @param {number} nowMs reloj (performance.now())
     * @param {{ resolutionAtMin: boolean, resolutionAtMax: boolean }} res estado de la resolución dinámica
     * @returns {number | null} nuevo detalle si hay que cambiarlo, o null
     */
    sample(frameMs, nowMs, { resolutionAtMin, resolutionAtMax }) {
      if (windowStart === null) {
        windowStart = nowMs;
        lastChange = nowMs;
      }
      if (frameMs > 0 && frameMs < 250) {
        sum += frameMs;
        frames++;
      }
      if (nowMs - windowStart < windowMs || frames === 0) return null;
      const avg = sum / frames;
      windowStart = nowMs;
      sum = 0;
      frames = 0;

      let next = index;
      if (avg > slowMs && resolutionAtMin) {
        next = index + 1;
        if (lastWasProbe) probeWait = Math.min(probeWait * 2, 240000);
        lastWasProbe = false;
      } else if (avg < fastMs && resolutionAtMax && index > 0 && nowMs - lastChange >= probeWait) {
        next = index - 1;
        lastWasProbe = true;
      }
      next = Math.max(0, Math.min(DETAIL_LEVELS.length - 1, next));
      if (next === index) return null;
      index = next;
      lastChange = nowMs;
      return DETAIL_LEVELS[index];
    }
  };
}
