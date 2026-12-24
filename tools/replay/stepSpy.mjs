// tools/replay/stepSpy.mjs
// shared/mapData.js con otro stepPlayer: si hay un observador, el paso lo da él. Lo pone en su sitio stepSpyLoader.mjs y
// lo usa tools/replay/replayWithRust.mjs.

import { stepPlayer as realStepPlayer } from '../../shared/mapData.js';

export * from '../../shared/mapData.js';

/** @type {((real: Function, state: any, input: any, dt: number, map: any, options: any) => any) | null} */
let stepObserver = null;

/**
 * El observador da el paso llamando a `real` y devuelve sus eventos; si devuelve null (sin haberlo llamado), lo da
 * stepPlayer. `null` quita el observador.
 * @param {typeof stepObserver} observer (real, state, input, dt, map, options) => eventos | null
 */
export function setStepObserver(observer) {
  stepObserver = observer;
}

/** Sustituye al stepPlayer reexportado arriba: el nombre propio del módulo gana al de `export *`. */
export function stepPlayer(state, input, dt, map, options) {
  return stepObserver?.(realStepPlayer, state, input, dt, map, options) ?? realStepPlayer(state, input, dt, map, options);
}
