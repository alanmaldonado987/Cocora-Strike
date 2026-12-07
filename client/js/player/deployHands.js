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

/**
 * Recarga de la M2 emplazada (fracciones de la recarga): la izquierda sube a la tapa del cajón y la abre, mete la cinta
 * nueva por el lado izquierdo (coverOpen..coverClose), cierra la tapa de un golpe y vuelve a su empuñadura; al final la
 * derecha tira dos veces de la palanca de montar (lado derecho del cajón) y vuelve a la suya.
 */
export const TRIPOD_RELOAD = Object.freeze({ coverOpen: 0.18, beltIn: 0.5, coverClose: 0.62, leftBack: 0.74, charge: 0.78, chargeEnd: 0.96 });

const _tA = { x: 0, y: 0, z: 0 };
const _tB = { x: 0, y: 0, z: 0 };
const _tC = { x: 0, y: 0, z: 0 };
const _beltFrom = { x: 0, y: 0, z: 0 };
const _beltTo = { x: 0, y: 0, z: 0 };
const _lever = { x: 0, y: 0, z: 0 };
const between = (a, b, p) => smooth((p - a) / (b - a));
/** Tapa del cajón (abierta k 0..1), relativa a la empuñadura derecha, en o. */
const coverAt = (gripR, k, o) => {
  o.x = gripR.x + 0.02;
  o.y = gripR.y + 0.13 + 0.09 * k;
  o.z = gripR.z + 0.2 - 0.05 * k;
  return o;
};
const set3 = (o, x, y, z) => {
  o.x = x;
  o.y = y;
  o.z = z;
  return o;
};

/**
 * Manos de la M2 emplazada durante la recarga, en el marco de la cuna (+Z hacia la boca, +Y arriba, +X a la izquierda
 * del tirador; m). Sin asignaciones.
 * @param {number} p progreso 0..1
 * @param {{x:number,y:number,z:number}} gripR empuñadura derecha
 * @param {{x:number,y:number,z:number}} gripL empuñadura izquierda
 * @param {{ right: {x:number,y:number,z:number}, left: {x:number,y:number,z:number}, cover: number, belt: boolean }} out
 *   belt: la cinta nueva se ve en la mano (la dibuja soldierAvatar); cover: cuánto está abierta la tapa 0..1 (reservado:
 *   la tapa del cajón no es pieza aparte en el GLB de la M2; lo cuentan la mano que sube y el golpe al cerrar)
 */
export function sampleTripodReload(p, gripR, gripL, out) {
  const R = TRIPOD_RELOAD;
  // Tapa encima del cajón, delante de las empuñaduras; la cinta entra por la izquierda; palanca a la derecha
  const beltFrom = set3(_beltFrom, gripR.x + 0.32, gripR.y - 0.12, gripR.z + 0.22);
  const beltTo = set3(_beltTo, gripR.x + 0.1, gripR.y + 0.1, gripR.z + 0.22);
  const lever = set3(_lever, gripR.x - 0.13, gripR.y + 0.06, gripR.z + 0.14);
  out.belt = false;
  // Tapa: se abre al subir la mano y se cierra de golpe
  out.cover = p <= 0 || p >= 1 ? 0 : between(R.coverOpen - 0.08, R.coverOpen, p) * (1 - between(R.coverClose - 0.03, R.coverClose, p));
  // Izquierda
  if (p < R.coverOpen - 0.08) lerp3(out.left, gripL, coverAt(gripR, 0, _tA), between(0.02, R.coverOpen - 0.08, p));
  else if (p < R.coverOpen) lerp3(out.left, coverAt(gripR, 0, _tA), coverAt(gripR, 1, _tB), between(R.coverOpen - 0.08, R.coverOpen, p));
  else if (p < R.beltIn) {
    // Baja por la cinta a la caja de munición y la sube hasta la bandeja
    const k = (p - R.coverOpen) / (R.beltIn - R.coverOpen);
    if (k < 0.4) lerp3(out.left, coverAt(gripR, 1, _tA), beltFrom, smooth(k / 0.4));
    else lerp3(out.left, beltFrom, beltTo, smooth((k - 0.4) / 0.6));
    out.belt = k > 0.3;
  } else if (p < R.coverClose) {
    lerp3(out.left, beltTo, coverAt(gripR, 1, _tA), between(R.beltIn, R.coverClose - 0.03, p));
    lerp3(_tB, out.left, coverAt(gripR, 0, _tC), between(R.coverClose - 0.03, R.coverClose, p));
    out.left.x = _tB.x;
    out.left.y = _tB.y;
    out.left.z = _tB.z;
    out.belt = p < R.beltIn + 0.04;
  } else lerp3(out.left, coverAt(gripR, 0, _tA), gripL, between(R.coverClose, R.leftBack, p));
  // Derecha: quieta en su empuñadura hasta montar
  if (p < R.charge || p >= 1) lerp3(out.right, gripR, gripR, 0);
  else {
    // A la palanca, dos tirones atrás (sin² de dos jorobas) y a la empuñadura
    const k = (p - R.charge) / (R.chargeEnd - R.charge);
    if (k < 0.22) lerp3(out.right, gripR, lever, smooth(k / 0.22));
    else if (k < 0.72) {
      const pull = Math.sin(((k - 0.22) / 0.5) * Math.PI * 2) ** 2;
      out.right.x = lever.x;
      out.right.y = lever.y;
      out.right.z = lever.z - 0.11 * pull;
    } else if (k < 1) lerp3(out.right, lever, gripR, smooth((k - 0.72) / 0.28));
    else lerp3(out.right, gripR, gripR, 0);
  }
  return out;
}
