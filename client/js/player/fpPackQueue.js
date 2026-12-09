// client/js/player/fpPackQueue.js
// Cola de construcción de los rigs de primera persona (packs animados, fpPackRig.js): qué rig se construye antes, cuándo
// puede empezar otro y qué rigs se guardan. Lógica pura (sin THREE): se prueba en Node (test/fpPackQueue.test.js) y la
// aplica viewmodel.js (ensurePack, pumpBuilds, syncPacks, prewarmPack).
//
// - Un rig a la vez, en tramos (bytes, interpretar, compilar, una textura por tramo) separados por fotogramas: sin
//   ráfaga de siete rigs al aparecer en la práctica ni un tirón largo en el hilo principal.
// - Orden: el arma en mano (la mano está vacía mientras tanto), después las del inventario de la más nueva a la más vieja
//   (son a las que se cambiará), después las de repuesto (armas del suelo cerca, aún sin recoger).
// - La del arma en mano no espera a una de fondo a medias: empieza ya y la otra se queda parada hasta que acabe.
// - Se guardan los rigs de las armas que se tienen, el de la mano y como mucho FP_SPARE_MAX de repuesto, que se liberan
//   FP_SPARE_KEEP_MS después de la última vez que el arma estuvo cerca.

/** Prioridad de construcción (menor = antes). */
export const BUILD_PRIO = Object.freeze({ CURRENT: 0, OWNED: 1, SPARE: 2 });
/** Rigs de repuesto (armas del suelo cercanas que no se tienen) construidos a la vez como mucho. */
export const FP_SPARE_MAX = 2;
/** Un repuesto se libera pasado este tiempo (ms) desde la última vez que su arma estuvo cerca. */
export const FP_SPARE_KEEP_MS = 8000;

/**
 * @param {boolean} current es el pack del arma en mano
 * @param {boolean} owned el arma está en el inventario (el arma blanca siempre)
 */
export function buildPriority(current, owned) {
  return current ? BUILD_PRIO.CURRENT : owned ? BUILD_PRIO.OWNED : BUILD_PRIO.SPARE;
}

/**
 * Índice del siguiente rig a construir: el de menor prioridad y, a igualdad, el pedido más reciente (`at` mayor: la
 * última recogida). Los liberados (`evicted`) no cuentan. -1 si no hay ninguno.
 * @template {{ at: number, evicted?: boolean }} T
 * @param {T[]} queue
 * @param {(e: T) => number} prio
 */
export function pickBuild(queue, prio) {
  let best = -1;
  let bp = Infinity;
  for (let i = 0; i < queue.length; i++) {
    const e = queue[i];
    if (e.evicted) continue;
    const p = prio(e);
    if (p < bp || (p === bp && e.at > queue[best].at)) {
      best = i;
      bp = p;
    }
  }
  return best;
}

/**
 * ¿Puede empezar a construirse uno de prioridad `prio`? Uno a la vez; el del arma en mano puede adelantarse a uno de
 * fondo (que espera a que acabe), pero nunca dos del arma en mano.
 * @param {number} prio
 * @param {number} inFlight construcciones en curso
 * @param {boolean} urgentInFlight alguna en curso es del arma en mano
 */
export function canStartBuild(prio, inFlight, urgentInFlight) {
  if (inFlight === 0) return true;
  return prio === BUILD_PRIO.CURRENT && inFlight === 1 && !urgentInFlight;
}

/**
 * ¿Se guarda el rig? El de las armas que se tienen (a ellas se cambiará), el de la mano y los repuestos sin caducar.
 * @param {boolean} owned
 * @param {boolean} current
 * @param {number} spareUntil ms (performance.now) hasta el que se guarda como repuesto (0 = no lo es)
 * @param {number} now
 */
export function keepPack(owned, current, spareUntil, now) {
  return owned || current || spareUntil > now;
}

/**
 * Con `max` repuestos o más, el que sobra para dejar sitio a uno nuevo: el que caduca antes. -1 si cabe.
 * @param {{ spareUntil: number }[]} spares
 * @param {number} max
 */
export function spareToEvict(spares, max) {
  if (spares.length < max) return -1;
  let k = -1;
  for (let i = 0; i < spares.length; i++) if (k < 0 || spares[i].spareUntil < spares[k].spareUntil) k = i;
  return k;
}

/**
 * ¿Hay que (volver a) pedir el pack? Sin entrada, o fallido y pasada su espera (también con la ranura en la mano).
 * @param {{ failed: boolean, retryAt: number } | null | undefined} entry
 * @param {number} now
 */
export function retryDue(entry, now) {
  return !entry || (entry.failed && now >= entry.retryAt);
}

/** Una construcción que pasa este tiempo (ms) en la misma fase sin avanzar se da por atascada (vigilante). */
export const FP_BUILD_PHASE_MAX_MS = 20000;
/** ...o este tiempo (ms) en total (sin contar lo que estuvo parada por la del arma en mano). */
export const FP_BUILD_TOTAL_MAX_MS = 60000;

/**
 * Vigilante de la cola: por qué una construcción en curso se da por atascada, o null si sigue a tiempo. Una atascada
 * cuenta como fallida (se ve el arma de siempre y se reintenta) y deja su hueco libre: nada deja la mano vacía ni la cola
 * parada para siempre.
 * @param {number} startAt ms en que empezó
 * @param {number} phaseAt ms en que entró en su fase actual
 * @param {number} now
 * @param {number} [phaseMax]
 * @param {number} [totalMax]
 * @returns {'fase' | 'total' | null}
 */
export function buildStuck(startAt, phaseAt, now, phaseMax = FP_BUILD_PHASE_MAX_MS, totalMax = FP_BUILD_TOTAL_MAX_MS) {
  if (now - phaseAt > phaseMax) return 'fase';
  if (now - startAt > totalMax) return 'total';
  return null;
}
