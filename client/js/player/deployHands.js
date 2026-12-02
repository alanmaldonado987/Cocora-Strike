// client/js/player/deployHands.js
// Coreografía de las manos del artillero con el mortero o el tatuco emplazado: sacar la granada de la caja, llevarla
// a la boca del tubo, soltarla y apartarse agachando la cabeza. Módulo puro (sin THREE): se prueba en Node.
// La ruta relativa a shared/ funciona en Node y en el navegador.

import { DEPLOY_CONFIG } from '../../../shared/config.js';

// Marco del artillero: metros, origen en sus pies, +Z al frente, -X su derecha.

/** Caja de granadas en el suelo, a la derecha del artillero. */
export const AMMO_POUCH = Object.freeze({ x: -0.36, y: 0.12, z: -0.26 });
/** Tras soltar la granada: manos fuera de la boca y cabeza agachada (s). */
export const FLINCH_SEC = 0.75;

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp3 = (out, a, b, t) => {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  return out;
};

/**
 * Dónde van las manos y la granada en este instante.
 * @param {object} s
 * @param {{x:number,y:number,z:number}} s.mouth boca del tubo
 * @param {{x:number,y:number,z:number}} s.axis dirección del tubo (de la culata a la boca)
 * @param {{x:number,y:number,z:number}} s.restR mano derecha en reposo (sobre el muslo)
 * @param {{x:number,y:number,z:number}} s.restL mano izquierda en reposo (sobre la rodilla)
 * @param {number} s.dropT segundos desde que soltó la granada (< 0: no la ha soltado)
 * @param {number} s.reloadP progreso de la recarga 0..1 (< 0: no recarga)
 * @param {boolean} s.loaded tiene granada en mano (cargador con munición)
 * @param {object} out { right, left, round, roundVisible, roundIn, flinch }
 */
export function sampleDeployHands(s, out) {
  const { mouth, axis } = s;
  // Sobre la boca, un poco hacia el artillero: las dos manos sostienen la granada lista para soltarla
  // Sobre la boca, siguiendo el tubo: las dos manos sostienen la granada lista para soltarla
  const above = { x: mouth.x + axis.x * 0.2 + 0.04, y: mouth.y + axis.y * 0.2 + 0.02, z: mouth.z + axis.z * 0.2 - 0.06 };
  const holdL = { x: above.x + 0.08, y: above.y - 0.02, z: above.z - 0.02 };
  out.roundIn = 0;
  out.flinch = 0;
  out.roundVisible = false;

  if (s.dropT >= 0 && s.dropT < DEPLOY_CONFIG.dropSec + FLINCH_SEC) {
    // Suelta la granada: entra por la boca y las manos se apartan hacia atrás y abajo; al salir, cabeza agachada
    const drop = Math.min(1, s.dropT / DEPLOY_CONFIG.dropSec);
    const away = smooth((s.dropT - DEPLOY_CONFIG.dropSec * 0.35) / 0.35);
    const back = { x: above.x + 0.06, y: above.y - 0.18, z: above.z - 0.3 };
    lerp3(out.right, above, back, away);
    lerp3(out.left, holdL, { x: back.x + 0.12, y: back.y, z: back.z }, away);
    out.roundVisible = drop < 1;
    out.roundIn = smooth(drop);
    lerp3(out.round, above, { x: mouth.x - axis.x * 0.3, y: mouth.y - axis.y * 0.3, z: mouth.z - axis.z * 0.3 }, out.roundIn);
    out.flinch = s.dropT < DEPLOY_CONFIG.dropSec ? 0 : Math.sin(Math.min(1, (s.dropT - DEPLOY_CONFIG.dropSec) / FLINCH_SEC) * Math.PI);
    return out;
  }
  if (s.reloadP >= 0) {
    // Recarga: la derecha baja a la caja, saca una granada y la sube a la boca; la izquierda se une al final
    const p = s.reloadP;
    if (p < 0.3) {
      lerp3(out.right, s.restR, AMMO_POUCH, smooth(p / 0.3));
      out.roundVisible = p > 0.24;
    } else {
      lerp3(out.right, AMMO_POUCH, above, smooth((p - 0.3) / 0.45));
      out.roundVisible = true;
    }
    lerp3(out.left, s.restL, holdL, smooth((p - 0.72) / 0.28));
    out.round.x = out.right.x;
    out.round.y = out.right.y;
    out.round.z = out.right.z;
    return out;
  }
  if (s.loaded) {
    out.right.x = above.x; out.right.y = above.y; out.right.z = above.z;
    out.left.x = holdL.x; out.left.y = holdL.y; out.left.z = holdL.z;
    out.round.x = above.x; out.round.y = above.y; out.round.z = above.z;
    out.roundVisible = true;
    return out;
  }
  // Sin granadas: manos en reposo
  out.right.x = s.restR.x; out.right.y = s.restR.y; out.right.z = s.restR.z;
  out.left.x = s.restL.x; out.left.y = s.restL.y; out.left.z = s.restL.z;
  return out;
}
