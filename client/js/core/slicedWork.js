// client/js/core/slicedWork.js
// Trabajo largo repartido en tramos de tiempo: procesa los elementos en orden y cede el hilo (nextFrame) cada vez que
// el tramo pasa de `budgetMs` (hasta el fotograma siguiente: como mucho un tramo por fotograma), así la página se sigue
// pintando. Lo usa el botín al empezar la partida
// (world/loot.js syncLootSliced): crearlo todo de una vez congelaba ~0.6 s el clic de práctica en la Iris Xe (tarea 14b).
/**
 * Cede hasta después del siguiente fotograma (si no hay fotogramas, p. ej. pestaña oculta, a los 100 ms). yieldToMain
 * solo cede a la cola de tareas: varios tramos seguidos caían en el mismo fotograma (medido: 350-520 ms al empezar).
 * @returns {Promise<void>}
 */
export function nextFrame() {
  return new Promise((resolve) => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      setTimeout(resolve, 0);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
    setTimeout(go, 100);
  });
}

/**
 * @template T
 * @param {readonly T[]} items
 * @param {(item: T) => void} fn
 * @param {{ budgetMs?: number, now?: () => number, yieldFn?: () => Promise<void>, cancelled?: () => boolean,
 *   skip?: (item: T) => boolean }} [opts] cancelled: se deja a medias (devuelve false); skip: elementos que ya no hacen
 *   falta (p. ej. botín recogido mientras tanto)
 * @returns {Promise<boolean>} true si se procesaron todos
 */
export async function runSliced(items, fn, opts = {}) {
  const { budgetMs = 6, now = () => performance.now(), yieldFn = nextFrame, cancelled = () => false, skip = null } = opts;
  let start = now();
  for (const item of items) {
    if (cancelled()) return false;
    if (skip && skip(item)) continue;
    fn(item);
    if (now() - start > budgetMs) {
      await yieldFn();
      start = now();
    }
  }
  return !cancelled();
}
