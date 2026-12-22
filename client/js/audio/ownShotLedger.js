// client/js/audio/ownShotLedger.js
// El disparo propio suena en el fotograma del clic (weapons.js -> onShotFx), no con el eco del servidor, que llega un
// RTT después. Este registro anota cada disparo que ya sonó para que su eco no lo repita. Lógica pura (sin Web Audio),
// probada en test/gameFeel.test.js.

/** Un eco que no llegó en este tiempo (el servidor rechazó el disparo) deja de esperarse (ms). */
export const OWN_SHOT_ECHO_MAX_MS = 1500;

export function createOwnShotLedger(maxAgeMs = OWN_SHOT_ECHO_MAX_MS) {
  /** arma -> instantes (ms) de los disparos que ya sonaron y cuyo eco no ha llegado */
  const pending = new Map();
  const prune = (list, nowMs) => {
    while (list.length && nowMs - list[0] > maxAgeMs) list.shift();
  };
  return {
    /** Sonó un disparo propio de esta arma. */
    note(weaponId, nowMs) {
      let list = pending.get(weaponId);
      if (!list) pending.set(weaponId, (list = []));
      prune(list, nowMs);
      list.push(nowMs);
    },
    /** Llegó el eco de un disparo propio: true si ya sonó (no hay que repetirlo). */
    consume(weaponId, nowMs) {
      const list = pending.get(weaponId);
      if (!list) return false;
      prune(list, nowMs);
      if (!list.length) return false;
      list.shift();
      return true;
    },
    clear() {
      pending.clear();
    }
  };
}
