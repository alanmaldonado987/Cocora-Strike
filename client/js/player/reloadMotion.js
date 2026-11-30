// client/js/player/reloadMotion.js
// Coreografía de recarga compartida por la primera persona (viewmodel) y el avatar en tercera persona.
// Módulo puro (sin three.js): devuelve, para un progreso 0..1 de la recarga (sincronizado con WEAPONS[id].reloadMs),
// la inclinación del arma y la posición de la mano de apoyo EN COORDENADAS DEL ARMA (cañón hacia +Z, origen en la
// empuñadura), para que valga igual con cualquier modelo/variante.
//
// Fases (armas con cargador):
//   0.00-0.12 inclinar y bajar el arma       0.12-0.30 mano al cargador        0.30-0.46 sacar el cargador
//   0.46-0.62 insertar el cargador nuevo     0.62-0.68 golpe de asentado       0.68-0.86 cerrojo / corredera
//   0.86-1.00 volver al guardamanos y enderezar el arma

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

export const RELOAD_PHASES = Object.freeze({ tiltIn: 0.12, toMag: 0.3, magOut: 0.46, magIn: 0.62, seat: 0.68, charge: 0.86 });

const HANDGUNS = new Set(['pistol', 'revolver']);

/**
 * @param {string} weaponId
 * @param {number} p progreso 0..1
 * @param {{ x: number, y: number, z: number }} forend apoyo normal de la mano izquierda (arma)
 * @param {{ x: number, y: number, z: number }} muzzle boca del cañón (arma), para escalar la coreografía
 * @param {{ hand: {x:number,y:number,z:number}, tiltZ: number, tiltX: number, drop: number, jolt: number }} out
 */
export function sampleReloadMotion(weaponId, p, forend, muzzle, out) {
  const handgun = HANDGUNS.has(weaponId);
  const len = Math.max(0.15, Math.abs(muzzle?.z ?? 0.5));
  // Puntos clave en coordenadas del arma
  const magWell = handgun ? { x: 0, y: -0.11, z: -0.01 } : { x: 0, y: -0.1, z: Math.min(0.12, len * 0.16) };
  const magDrop = { x: magWell.x - 0.04, y: magWell.y - 0.3, z: magWell.z - 0.05 };
  const charge = handgun
    ? { x: 0, y: 0.05, z: -0.04 } // tirar de la corredera desde atrás
    : weaponId === 'shotgun'
      ? { x: forend.x, y: forend.y, z: forend.z - 0.12 } // bombeo de la corredera
      : { x: -0.055, y: 0.035, z: Math.min(0.1, len * 0.12) }; // manija de carga lateral
  const chargeBack = { x: charge.x, y: charge.y, z: charge.z - 0.07 };

  const h = out.hand;
  const P = RELOAD_PHASES;
  if (p < P.tiltIn) lerp3(h, forend, forend, 0);
  else if (p < P.toMag) lerp3(h, forend, magWell, smooth(P.tiltIn, P.toMag, p));
  else if (p < P.magOut) lerp3(h, magWell, magDrop, smooth(P.toMag, P.magOut, p));
  else if (p < P.magIn) lerp3(h, magDrop, magWell, smooth(P.magOut, P.magIn, p));
  else if (p < P.seat) lerp3(h, magWell, magWell, 0);
  else if (p < P.charge) {
    // Llevar la mano al cerrojo (primera mitad) y tirar hacia atrás (segunda mitad)
    const t = (p - P.seat) / (P.charge - P.seat);
    if (t < 0.55) lerp3(h, magWell, charge, smooth(0, 0.55, t));
    else lerp3(h, charge, chargeBack, smooth(0.55, 1, t));
  } else lerp3(h, chargeBack, forend, smooth(P.charge, 1, p));

  // Envolvente de la inclinación: entra al principio y sale al final
  const env = smooth(0, P.tiltIn, p) * (1 - smooth(P.charge, 1, p));
  out.tiltZ = env * (handgun ? 0.35 : 0.5);
  out.tiltX = env * 0.22;
  out.drop = env * 0.05;
  // Golpe de asentado del cargador y sacudida del cerrojo
  out.jolt = Math.sin(smooth(P.magIn, P.seat, p) * Math.PI) * 0.018 + Math.sin(smooth(P.seat + 0.1, P.charge, p) * Math.PI) * 0.01;
  return out;
}

export function createReloadSample() {
  return { hand: { x: 0, y: 0, z: 0 }, tiltZ: 0, tiltX: 0, drop: 0, jolt: 0 };
}
