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

const HANDGUNS = new Set(['pistol', 'revolver', 'sawed_off', 'burst_pistol', 'rapid_pistol']);
/**
 * Armas nuevas (Meshy): brocal del cargador (well), manija o cerrojo (charge) y hacia dónde se tira de ella (back, m en
 * z), en el espacio del arma (origen en la empuñadura), medidos sobre su vista lateral. El bullpup lleva el cargador
 * DETRÁS de la empuñadura; la .50, cerrojo a la derecha como la AWM.
 */
const MAG_POINTS = Object.freeze({
  burst_pistol: Object.freeze({ well: [0, -0.026, -0.0065], charge: [-0.052, 0.182, 0.065], back: 0.078 }),
  rapid_pistol: Object.freeze({ well: [0, -0.052, 0], charge: [0, 0.1235, -0.013], back: 0.078 }),
  burst_rifle: Object.freeze({ well: [0, -0.01, -0.17], charge: [-0.05, 0.11, 0.05], back: 0.07 }),
  battle_rifle: Object.freeze({ well: [0, -0.04, 0.13], charge: [-0.05, 0.09, 0.12], back: 0.07 }),
  drum_shotgun: Object.freeze({ well: [0, -0.06, 0.17], charge: [-0.05, 0.1, 0.12], back: 0.07 }),
  heavy_sniper: Object.freeze({ well: [0, -0.01, 0.135], charge: [0.06, 0.035, 0.045], back: 0.075 }),
  // Las cuatro clásicas, medidas en su GLB (nodo 'magazine'; la mano va bajo la base del cargador, como en el
  // guardamanos, con la palma arriba): Makarov, el cargador entra por abajo en la empuñadura y se tira de la corredera
  // por detrás; MP5, palanca arriba a la izquierda del tubo; M4, la manija en T detrás de la mira; AK, la manija a la
  // derecha del cajón de mecanismos
  pistol: Object.freeze({ well: [0, -0.07, 0.004], charge: [0, 0.055, 0.01], back: 0.05 }),
  smg: Object.freeze({ well: [-0.007, -0.135, 0.19], charge: [-0.035, 0.1, 0.17], back: 0.07 }),
  assault_rifle: Object.freeze({ well: [0.001, -0.13, 0.18], charge: [-0.01, 0.11, 0.0], back: 0.06 }),
  rifle: Object.freeze({ well: [0.005, -0.13, 0.27], charge: [0.04, 0.095, 0.2], back: 0.08 })
});

/**
 * Agarre de la mano izquierda (handGrip.GRIP_POSES) mientras la coreografía la tiene en el cargador o en la manija, o
 * null (el de siempre). Solo en las armas cuya mano va con la palma al cargador de verdad (PALM_RELOAD_WEAPONS).
 * @param {number} p progreso 0..1
 * @param {{ toMag: number, magIn: number, seat: number, charge: number } | undefined} ph fases (out.phases)
 * @param {boolean} [tactical] recarga táctica: no se toca la manija
 */
export function reloadHandGrip(p, ph, tactical = false) {
  if (!ph || p < 0) return null;
  if (p >= ph.toMag - 0.04 && p < ph.seat + 0.02) return 'cup';
  if (!tactical && p >= ph.seat + 0.02 && p < ph.charge) return 'pinch';
  return null;
}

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
  out.breakOpen = 0;
  if (weaponId === 'sawed_off') return sampleBreakOpen(p, forend, out);
  const P = plan?.kind === 'tactical' || plan?.kind === 'empty' ? MAG_RELOAD_PHASES[plan.kind] : RELOAD_PHASES;
  const tactical = plan?.kind === 'tactical';
  out.phases = P;
  const revolver = weaponId === 'revolver';
  const handgun = HANDGUNS.has(weaponId);
  const pts = MAG_POINTS[weaponId];
  const len = Math.max(0.15, Math.abs(muzzle?.z ?? 0.5));
  out.shellInHand = false;
  // Brocal del cargador (espacio del arma): el cargador de verdad se desplaza lo que la mano se aleja de él
  // (magazinePart.js)
  out.well = _magWell;

  // Puntos clave en coordenadas del arma
  if (pts) {
    set3(_magWell, pts.well[0], pts.well[1], pts.well[2]);
    set3(_magDrop, -0.04, pts.well[1] - 0.3, pts.well[2] - 0.05);
    set3(_charge, pts.charge[0], pts.charge[1], pts.charge[2]);
    set3(_chargeBack, pts.charge[0], pts.charge[1] + 0.005, pts.charge[2] - pts.back);
  } else if (revolver) {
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

// ---- Recortada abatible ----

/**
 * Bisagra de la recortada (espacio del arma, m, con el arma ya a su escala de juego: cocoraAssets sawed_off) y giro de
 * los cañones abiertos: los cañones con el guardamanos (piezas 'barrels' y 'forend' del GLB) giran sobre ella con la boca
 * hacia abajo, así la parte de atrás de los cañones sube y deja las dos recámaras a la vista (magazinePart.js).
 */
export const BREAK_HINGE = Object.freeze({ y: 0.042, z: 0.169 });
export const BREAK_OPEN_RAD = 0.6;
/**
 * Fases de la recarga abatible (fracción): abrir, vainas fuera con la boca arriba, mano a la cartuchera, dos cartuchos
 * a las recámaras, empujarlos, mano al guardamanos y cerrar subiéndolo.
 */
export const BREAK_PHASES = Object.freeze({ open: 0.14, toPouch: 0.42, grab: 0.48, toChamber: 0.62, push: 0.68, toForend: 0.76, close: 0.86 });
const _brkChamber = { x: 0, y: 0.125, z: 0.16 }; // sobre las recámaras con los cañones abiertos
const _brkPouch = { x: -0.07, y: -0.14, z: 0.06 }; // cartuchera del cinturón, a la izquierda
const _brkForend = { x: 0, y: 0, z: 0 };
const _brkFrom = { x: 0, y: 0, z: 0 };

/** Punto del guardamanos girado a rad sobre la bisagra (boca abajo para a > 0). */
function rotateOnHinge(pt, a, out) {
  const ry = pt.y - BREAK_HINGE.y;
  const rz = pt.z - BREAK_HINGE.z;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return set3(out, pt.x, BREAK_HINGE.y + ry * c - rz * s, BREAK_HINGE.z + ry * s + rz * c);
}

/**
 * Recortada: abre girando los cañones (out.breakOpen 0..1), saca las vainas con la boca arriba, la izquierda trae dos
 * cartuchos de la cartuchera a las recámaras y cierra subiendo el guardamanos. El plan es el del revólver (los dos
 * cartuchos entran a la vez en MAG_RELOAD_PHASES.legacy.magIn).
 */
function sampleBreakOpen(p, forend, out) {
  const B = BREAK_PHASES;
  out.phases = RELOAD_PHASES;
  const open = smooth(0.03, B.open, p) * (1 - smooth(B.toForend, B.close, p));
  out.breakOpen = open;
  const a = open * BREAK_OPEN_RAD;
  // La mano en el guardamanos lo acompaña mientras abre y cierra
  rotateOnHinge(forend, a, _brkForend);
  const h = out.hand;
  if (p < B.open + 0.04) lerp3(h, _brkForend, _brkForend, 0);
  else if (p < B.toPouch) lerp3(h, rotateOnHinge(forend, BREAK_OPEN_RAD, _brkFrom), _brkPouch, smooth(B.open + 0.04, B.toPouch, p));
  else if (p < B.grab) lerp3(h, _brkPouch, _brkPouch, 0);
  else if (p < B.toChamber) lerp3(h, _brkPouch, _brkChamber, smooth(B.grab, B.toChamber, p));
  else if (p < B.push) set3(h, _brkChamber.x, _brkChamber.y - 0.02 * smooth(B.toChamber, B.push, p), _brkChamber.z);
  else if (p < B.toForend) lerp3(h, _brkChamber, rotateOnHinge(forend, BREAK_OPEN_RAD, _brkFrom), smooth(B.push, B.toForend, p));
  else lerp3(h, _brkForend, _brkForend, 0);
  out.shellInHand = p >= B.toPouch && p < B.toChamber + 0.03;
  const env = smooth(0, 0.1, p) * (1 - smooth(B.close, 1, p));
  out.tiltZ = env * 0.2;
  // Boca arriba para que caigan las vainas; luego algo abajo para cargar mirando las recámaras
  out.tiltX = env * 0.05 + (smooth(B.open, B.open + 0.06, p) - smooth(0.3, 0.38, p)) * 0.5 - (smooth(0.38, 0.46, p) - smooth(B.push, B.toForend, p)) * 0.15;
  out.drop = env * 0.05;
  // Golpe al cerrar los cañones y al empujar los cartuchos
  out.jolt = Math.sin(smooth(B.toForend, B.close, p) * Math.PI) * 0.012 + Math.sin(smooth(B.toChamber, B.push, p) * Math.PI) * 0.006;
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
