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
