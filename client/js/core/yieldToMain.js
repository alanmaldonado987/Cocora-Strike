// client/js/core/yieldToMain.js
// Ceder el hilo principal entre partes de un trabajo largo (cargar el mapa, compilar shaders) para que la página
// se pinte y responda. setTimeout(0) tarda al menos 4 ms anidado y en una pestaña de fondo se frena hasta 1 s;
// scheduler.yield() y MessageChannel no. En Node (pruebas, herramientas) basta setImmediate.

const inBrowser = typeof window !== 'undefined' && typeof MessageChannel === 'function';
const channel = inBrowser ? new MessageChannel() : null;
const waiting = [];
if (channel) {
  channel.port1.onmessage = () => {
    const resolve = waiting.shift();
    if (resolve) resolve();
  };
  /** @type {any} */ (channel.port1).unref?.();
}

/** @returns {Promise<void>} */
export function yieldToMain() {
  const sched = /** @type {any} */ (globalThis).scheduler;
  if (inBrowser && sched && typeof sched.yield === 'function') return sched.yield();
  if (channel) {
    return new Promise((resolve) => {
      waiting.push(resolve);
      channel.port2.postMessage(0);
    });
  }
  const immediate = /** @type {any} */ (globalThis).setImmediate;
  return new Promise((resolve) => (typeof immediate === 'function' ? immediate(resolve) : setTimeout(resolve, 0)));
}

/**
 * Cede a la cola normal de tareas (MessageChannel), nunca con scheduler.yield(). La continuación de scheduler.yield()
 * tiene prioridad sobre el resto de tareas: encadenando una tras otra, el navegador no pinta ni atiende temporizadores
 * hasta que la cadena se corta. Armando el mapa eso daba fotogramas de cerca de 1 s (medido en Edge y en Chromium con
 * «long-animation-frame»: entradas de 900-1100 ms cuyo origen era Scheduler.yield.then) y el aviso de «congelado» de
 * errorLog.js, cuyo latido de 1 s no llegaba a correr. Con una tarea normal el navegador pinta entre tramo y tramo.
 * @returns {Promise<void>}
 */
export function yieldForPaint() {
  if (channel) {
    return new Promise((resolve) => {
      waiting.push(resolve);
      channel.port2.postMessage(0);
    });
  }
  const immediate = /** @type {any} */ (globalThis).setImmediate;
  return new Promise((resolve) => (typeof immediate === 'function' ? immediate(resolve) : setTimeout(resolve, 0)));
}

/**
 * Reparte un trabajo de muchos pasos en tramos de `budgetMs`: tras cada paso se llama a `tick()`, que solo cede
 * (yieldForPaint) cuando el tramo ya gastó su tiempo. Ceder en cada paso, por corto que fuera, no ayudaba a pintar y
 * sumaba esperas; así hay un fotograma cada `budgetMs` más lo que dure el paso que lo pasa.
 * @param {number} [budgetMs]
 * @param {() => number} [now]
 * @returns {{ tick: () => Promise<boolean> }} tick devuelve si cedió
 */
export function createSlicer(budgetMs = 12, now = () => performance.now()) {
  let start = now();
  return {
    async tick() {
      if (now() - start < budgetMs) return false;
      await yieldForPaint();
      start = now();
      return true;
    }
  };
}
