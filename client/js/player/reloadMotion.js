// client/js/player/reloadMotion.js
// Coreografía de recarga compartida por la primera persona (viewmodel) y el avatar en tercera persona.
// Módulo puro (sin three.js): devuelve, para un progreso 0..1 de la recarga (sincronizado con WEAPONS[id].reloadMs),
// la inclinación del arma y la posición de la mano de apoyo EN COORDENADAS DEL ARMA (cañón hacia +Z, origen en la
// empuñadura), para que valga igual con cualquier modelo/variante. Todas las transiciones usan smoothstep (velocidad
// cero en cada cambio de fase): sin saltos al empezar ni al acabar.
//
// Armas con cargador (pistola, subfusil, fusiles, ametralladora, francotirador):
//   0.00-0.12 inclinar y bajar el arma       0.12-0.30 mano al cargador        0.30-0.46 sacar el cargador
//   0.46-0.62 insertar el cargador nuevo     0.62-0.68 golpe de asentado       0.68-0.86 cerrojo / manija de carga
//   0.86-1.00 volver al guardamanos y enderezar el arma
// Variantes: el revólver abre el tambor (se inclina de lado), expulsa los casquillos con la boca hacia arriba, mete
// el cargador rápido y cierra el tambor de un giro; la escopeta carga cartucho a cartucho (un ciclo de mano a la
// cartuchera y al portón de carga por cartucho) y termina bombeando la corredera si estaba vacía; el francotirador
// acciona el cerrojo lateral.
// Con plan (shared/reloadPlan.js): la recarga TÁCTICA no toca la manija (el cargador entra más tarde y la mano vuelve
// al guardamanos); la recarga EN VACÍO es más larga y suelta el cerrojo o tira de la manija después del cargador.

import { MAG_RELOAD_PHASES } from '../../../shared/reloadPlan.js';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp3 = (out, a, b, t) => {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  return out;
};

export const RELOAD_PHASES = MAG_RELOAD_PHASES.legacy;

/** Escopeta sin plan: ciclos visibles y tramo de carga (con plan salen de él: un ciclo por cartucho). */
const SHOTGUN_CYCLES = 4;
const SHOTGUN_LOAD_START = 0.12;
const SHOTGUN_LOAD_END = 0.8;

const HANDGUNS = new Set(['pistol', 'revolver']);

// Puntos clave reutilizables (sin asignar memoria por fotograma)
const _magWell = { x: 0, y: 0, z: 0 };
const _magDrop = { x: 0, y: 0, z: 0 };
const _charge = { x: 0, y: 0, z: 0 };
const _chargeBack = { x: 0, y: 0, z: 0 };
const _pouch = { x: 0, y: 0, z: 0 };
const _port = { x: 0, y: 0, z: 0 };
const _pumpBack = { x: 0, y: 0, z: 0 };
const set3 = (o, x, y, z) => {
  o.x = x;
  o.y = y;
  o.z = z;
  return o;
};

/**
 * @param {string} weaponId
 * @param {number} p progreso 0..1
 * @param {{ x: number, y: number, z: number }} forend apoyo normal de la mano izquierda (arma)
 * @param {{ x: number, y: number, z: number }} muzzle boca del cañón (arma), para escalar la coreografía
 * @param {{ hand: {x:number,y:number,z:number}, tiltZ: number, tiltX: number, drop: number, jolt: number, shellInHand: boolean, phases?: any }} out
 * @param {import('../../../shared/reloadPlan.js').ReloadPlan | null} [plan] plan de la recarga (táctica, en vacío...)
 */
export function sampleReloadMotion(weaponId, p, forend, muzzle, out, plan = null) {
  if (weaponId === 'shotgun') return sampleShotgun(p, forend, out, plan);
  const P = plan?.kind === 'tactical' || plan?.kind === 'empty' ? MAG_RELOAD_PHASES[plan.kind] : RELOAD_PHASES;
  const tactical = plan?.kind === 'tactical';
  out.phases = P;
  const revolver = weaponId === 'revolver';
  const handgun = HANDGUNS.has(weaponId);
  const len = Math.max(0.15, Math.abs(muzzle?.z ?? 0.5));
  out.shellInHand = false;

  // Puntos clave en coordenadas del arma
  if (revolver) {
    // Tambor: a la izquierda del arma, por encima de la empuñadura
    set3(_magWell, -0.055, 0.02, 0.02);
    set3(_magDrop, -0.075, -0.11, 0.03); // la mano baja con los casquillos / sube con el cargador rápido
    set3(_charge, -0.05, 0.02, 0.02); // mano sobre el tambor para cerrarlo
    set3(_chargeBack, -0.012, 0.025, 0.02); // giro: el tambor entra en el armazón
  } else if (handgun) {
    set3(_magWell, 0, -0.11, -0.01);
    set3(_magDrop, -0.04, -0.41, -0.06);
    set3(_charge, 0, 0.05, -0.04); // tirar de la corredera desde atrás
    set3(_chargeBack, 0, 0.05, -0.11);
  } else {
    set3(_magWell, 0, -0.1, Math.min(0.12, len * 0.16));
    set3(_magDrop, -0.04, -0.4, _magWell.z - 0.05);
    if (weaponId === 'sniper') {
      // Cerrojo en el lado derecho: la mano sube, tira hacia atrás y empuja de nuevo
      set3(_charge, 0.06, 0.045, 0.03);
      set3(_chargeBack, 0.06, 0.05, -0.04);
    } else {
      set3(_charge, -0.055, 0.035, Math.min(0.1, len * 0.12)); // manija de carga lateral
      set3(_chargeBack, _charge.x, _charge.y, _charge.z - 0.07);
    }
  }

  const h = out.hand;
  if (p < P.tiltIn) lerp3(h, forend, forend, 0);
  else if (p < P.toMag) lerp3(h, forend, _magWell, smooth(P.tiltIn, P.toMag, p));
  else if (p < P.magOut) lerp3(h, _magWell, _magDrop, smooth(P.toMag, P.magOut, p));
  else if (p < P.magIn) lerp3(h, _magDrop, _magWell, smooth(P.magOut, P.magIn, p));
  else if (p < P.seat) lerp3(h, _magWell, _magWell, 0);
  else if (tactical) lerp3(h, _magWell, forend, smooth(P.seat, 1, p)); // bala en la recámara: no se toca la manija
  else if (p < P.charge) {
    // Llevar la mano al cerrojo (primera mitad) y tirar hacia atrás (segunda mitad)
    const t = (p - P.seat) / (P.charge - P.seat);
    if (t < 0.55) lerp3(h, _magWell, _charge, smooth(0, 0.55, t));
    else lerp3(h, _charge, _chargeBack, smooth(0.55, 1, t));
  } else lerp3(h, _chargeBack, forend, smooth(P.charge, 1, p));

  // Envolvente de la inclinación: entra al principio y sale al final
  const env = smooth(0, P.tiltIn, p) * (1 - smooth(tactical ? P.seat : P.charge, 1, p));
  // Armas largas: se ladean ~17° (antes ~29°: con la boca hacia el centro de la pantalla el arma quedaba casi vertical
  // y el brazo de apoyo cruzaba por encima para llegar al cargador), y bajan un poco más
  out.tiltZ = env * (revolver ? 0.75 : handgun ? 0.35 : 0.3);
  out.tiltX = env * 0.22;
  if (revolver) {
    // Casquillos fuera: boca hacia arriba mientras la mano baja; luego el arma vuelve a nivel para el cargador rápido
    out.tiltX += (smooth(P.toMag, P.toMag + 0.06, p) - smooth(P.magOut - 0.04, P.magOut + 0.04, p)) * 0.55;
  }
  out.drop = env * (handgun ? 0.05 : 0.075);
  // Golpe de asentado del cargador y sacudida del cerrojo
  out.jolt = Math.sin(smooth(P.magIn, P.seat, p) * Math.PI) * 0.018 + (tactical ? 0 : Math.sin(smooth(P.seat + 0.1, P.charge, p) * Math.PI) * 0.01);
  return out;
}

/**
 * Escopeta: cartucho a cartucho. La mano baja a la cartuchera (a la izquierda y abajo), sube al portón de carga bajo la
 * recámara, mete el cartucho (sacudida) y vuelve; al final bombea la corredera.
 */
function sampleShotgun(p, forend, out, plan) {
  const h = out.hand;
  out.phases = RELOAD_PHASES;
  // Con plan: un ciclo por cartucho entre la preparación y el final; sin bombeo si quedaba cartucho en la recámara
  const cycles = plan?.kind === 'shells' ? plan.shells : SHOTGUN_CYCLES;
  const loadStart = plan?.kind === 'shells' ? plan.startFrac : SHOTGUN_LOAD_START;
  const loadEnd = plan?.kind === 'shells' ? plan.endFrac : SHOTGUN_LOAD_END;
  const pump = plan?.kind === 'shells' ? plan.pump : true;
  const pumpEnd = loadEnd + (1 - loadEnd) * 0.8;
  set3(_pouch, forend.x - 0.07, forend.y - 0.2, forend.z - 0.02);
  set3(_port, 0, forend.y - 0.075, 0.03);
  set3(_charge, forend.x, forend.y, forend.z); // guardamanos (corredera adelantada)
  set3(_pumpBack, forend.x, forend.y, forend.z - 0.13); // corredera atrás
  out.shellInHand = false;
  out.jolt = 0;

  if (p < loadStart) {
    lerp3(h, forend, _pouch, smooth(0, loadStart, p));
  } else if (p < loadEnd) {
    const span = (loadEnd - loadStart) / cycles;
    const u = ((p - loadStart) % span) / span; // 0..1 dentro del ciclo
    if (u < 0.15) {
      lerp3(h, _pouch, _pouch, 0); // coger cartucho
      out.shellInHand = u > 0.06;
    } else if (u < 0.5) {
      lerp3(h, _pouch, _port, smooth(0.15, 0.5, u)); // subir al portón con el cartucho
      out.shellInHand = true;
    } else if (u < 0.62) {
      lerp3(h, _port, _port, 0); // meterlo: empujón
      out.shellInHand = u < 0.56;
      out.jolt = Math.sin(smooth(0.5, 0.62, u) * Math.PI) * 0.016;
    } else {
      lerp3(h, _port, _pouch, smooth(0.62, 1, u)); // volver a la cartuchera
    }
  } else if (!pump) {
    // Quedaba cartucho en la recámara: la mano vuelve al guardamanos sin bombear
    lerp3(h, _pouch, forend, smooth(loadEnd, 1, p));
  } else if (p < pumpEnd) {
    // Al guardamanos y bombeo: atrás y adelante
    const t = (p - loadEnd) / (pumpEnd - loadEnd);
    if (t < 0.35) lerp3(h, _pouch, _charge, smooth(0, 0.35, t));
    else if (t < 0.7) lerp3(h, _charge, _pumpBack, smooth(0.35, 0.7, t));
    else lerp3(h, _pumpBack, _charge, smooth(0.7, 1, t));
    out.jolt = Math.sin(smooth(0.7, 1, t) * Math.PI) * 0.012;
  } else {
    lerp3(h, _charge, forend, smooth(pumpEnd, 1, p));
  }

  const env = smooth(0, loadStart, p) * (1 - smooth(pump ? pumpEnd : loadEnd, 1, p));
  out.tiltZ = env * 0.55; // el portón de carga queda a la vista
  out.tiltX = env * 0.12;
  out.drop = env * 0.05;
  return out;
}

export function createReloadSample() {
  return { hand: { x: 0, y: 0, z: 0 }, tiltZ: 0, tiltX: 0, drop: 0, jolt: 0, shellInHand: false };
}
