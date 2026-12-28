// @ts-check
// shared/map/ferrisRide.js
// Luna del Río: subirse, ir adentro y bajarse (el mismo cálculo en el servidor y en el cliente).
//
// El pasajero se guarda en el marco de su cabina: lx a lo ancho de la rueda, lz hacia la puerta (0, 0 = el centro). Así
// camina dentro de la cabina sin temblar aunque los relojes difieran unos milisegundos. Subir y bajar son tramos cortos
// que dependen solo del reloj de atracciones (ride.since), como el puente levadizo. Sin dependencias: lo usa también el
// paso de física (playerController.js).

import { dcos, dsin } from '../detMath.js';

/** Cuánto (m) sube la rueda entera: con el GLB tal cual, las cabinas de abajo atravesaban la losa de embarque. */
export const FERRIS_LIFT = 0.8;
/** Altura (m) de los pies del pasajero sobre floorY: encima del marco del piso de la cabina. */
export const FERRIS_RIDER_FEET = 0.075;
/** Cuánto (m) puede estar el piso de una cabina por encima de su punto más bajo para subirse o bajarse (sobre la losa). */
export const FERRIS_BOARD_RISE = 0.3;
/** Losa de embarque (marco de la rueda): medio largo, medio fondo y altura de arriba. */
export const FERRIS_PLATFORM = Object.freeze({ halfX: 2.7, halfZ: 2.2, top: 0.62 });

export const FERRIS_RIDE = Object.freeze({
  seats: 2,
  /** Hasta dónde (m, en planta) se puede estar del frente de la puerta para subir */
  reach: 2.4,
  /** Más allá (m desde la cabina) está la baranda de la fila */
  railZ: 2.5,
  /** Frente de la puerta: donde se agarra la hoja y hasta donde se echa atrás al abrirse */
  handZ: 1.25,
  backZ: 1.5,
  outZ: 1.75,
  /** Tramos (s): abrir, entrar y cerrar; abrir y salir */
  openSec: 0.65,
  inSec: 0.95,
  closeSec: 0.55,
  exitOpenSec: 0.5,
  exitOutSec: 0.95,
  /** Por dónde se anda de pie (centro del cuerpo); atrás queda la banca */
  limX: 0.45,
  minZ: -0.02,
  maxZ: 0.3,
  walkSpeed: 1.25,
  seatX: 0.37,
  seatZ: -0.3,
  sitSpeed: 1.6
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (u) => {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, u) => a + (b - a) * u;

/**
 * Posición mundial exacta de una cabina (1..24) de la noria Luna del Río en un tiempo dado (segundos).
 * @param {any} ferris
 * @param {number} cabinIndex 1..24
 * @param {number} elapsedSec
 */
export function getFerrisCabinPose(ferris, cabinIndex, elapsedSec) {
  const cabin = ferris.cabins[cabinIndex - 1] || ferris.cabins[0];
  const theta = cabin.angle0 + elapsedSec * ferris.angularSpeed;
  const lx = dcos(theta) * ferris.radius;
  const ly = dsin(theta) * ferris.radius;
  const lz = cabin.localZ || 0;
  const c = dcos(ferris.corridorRotY);
  const s = dsin(ferris.corridorRotY);
  const wy = ferris.pivotWorld[1] + ly;
  const floorY = wy + ferris.cabinFloorOffsetY;
  return {
    x: ferris.pivotWorld[0] + lx * c + lz * s,
    y: wy,
    z: ferris.pivotWorld[2] - lx * s + lz * c,
    floorY,
    /** Pies de quien va adentro */
    riderY: floorY + FERRIS_RIDER_FEET,
    angle: theta
  };
}

/**
 * ¿La cabina (1..24) de la Luna del Río está abajo, sobre la losa, para subirse o bajarse? Fuera de ahí se va en el aire:
 * el servidor no deja abordar ni bajar (nada de caídas desde lo alto).
 */
export function ferrisCabinBoardable(ferris, cabinIndex, elapsedSec) {
  const pose = getFerrisCabinPose(ferris, cabinIndex, elapsedSec);
  const lowest = ferris.pivotWorld[1] - ferris.radius + ferris.cabinFloorOffsetY;
  return pose.floorY - lowest <= FERRIS_BOARD_RISE;
}

/** Del marco de la cabina al mundo (x, z). */
export function ferrisLocalToWorld(ferris, pose, lx, lz) {
  const c = dcos(ferris.corridorRotY);
  const s = dsin(ferris.corridorRotY);
  return { x: pose.x + lx * c + lz * s, z: pose.z - lx * s + lz * c };
}

/** Del mundo (x, z) al marco de la cabina. */
export function ferrisWorldToLocal(ferris, pose, x, z) {
  const c = dcos(ferris.corridorRotY);
  const s = dsin(ferris.corridorRotY);
  const dx = x - pose.x;
  const dz = z - pose.z;
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

/** ¿Está del lado de la puerta y a su alcance? (por detrás solo hay vidrio) */
export function ferrisDoorInReach(ferris, pose, x, z) {
  const l = ferrisWorldToLocal(ferris, pose, x, z);
  return l.lz > 0.6 && l.lz < FERRIS_RIDE.railZ && Math.hypot(l.lx, l.lz - FERRIS_RIDE.handZ) <= FERRIS_RIDE.reach;
}

/**
 * Losa girada `rotY` y centrada en (px, pz), como franjas (minX, maxX, minZ, maxZ): las cajas de colisión no giran.
 * @param {number} px
 * @param {number} pz
 * @param {number} halfX media medida a lo largo de cx
 * @param {number} halfZ media medida a lo largo de cz
 * @param {number} rotY
 */
export function rotatedSlabStrips(px, pz, halfX, halfZ, rotY) {
  const c = dcos(rotY);
  const s = dsin(rotY);
  const corners = [[-halfX, -halfZ], [halfX, -halfZ], [halfX, halfZ], [-halfX, halfZ]].map(([a, b]) => [a * c + b * s, -a * s + b * c]);
  const zs = corners.map((k) => k[1]);
  const z0 = Math.min(...zs);
  const n = Math.ceil((Math.max(...zs) - z0) / 0.3);
  const step = (Math.max(...zs) - z0) / n;
  const out = [];
  for (let i = 0; i < n; i++) {
    const z = z0 + (i + 0.5) * step;
    let a = Infinity;
    let b = -Infinity;
    for (let k = 0; k < 4; k++) {
      const p = corners[k];
      const q = corners[(k + 1) % 4];
      if (p[1] > z === q[1] > z) continue;
      const x = mix(p[0], q[0], (z - p[1]) / (q[1] - p[1]));
      a = Math.min(a, x);
      b = Math.max(b, x);
    }
    if (b > a) out.push([px + a, px + b, pz + z - step / 2, pz + z + step / 2]);
  }
  return out;
}

/**
 * Losa de embarque en franjas: va a 45° del mundo.
 * @param {any} ferris
 */
export function ferrisPlatformStrips(ferris) {
  const [px, , pz] = ferris.pivotWorld;
  return rotatedSlabStrips(px, pz, FERRIS_PLATFORM.halfX, FERRIS_PLATFORM.halfZ, ferris.corridorRotY);
}

/**
 * Empieza a subir: de donde está, al frente de la puerta, y adentro.
 * @param {number} slot puesto (0 o 1): de qué lado va y en qué lado de la banca se sienta
 */
export function startFerrisEnter(cabinIndex, slot, from, frontY, clock, frontDist) {
  return {
    type: 'ferris',
    cabinIndex,
    slot,
    phase: 'enter',
    since: clock,
    walk: clamp(frontDist / 3, 0.3, 1.1),
    wx: from.x,
    wy: from.y,
    wz: from.z,
    gy: frontY,
    lx: slotSide(slot) * 0.28,
    lz: 0.1,
    seated: false
  };
}

/** Empieza a bajar hacia el punto del mundo (wx, gy, wz), en la losa. */
export function startFerrisExit(ride, clock, to) {
  ride.phase = 'exit';
  ride.since = clock;
  ride.wx = to.x;
  ride.wz = to.z;
  ride.gy = to.y;
  ride.seated = false;
}

const slotSide = (slot) => (slot ? 1 : -1);

/** Duración (s) del tramo de subir o bajar. */
export function ferrisPhaseSec(ride) {
  const R = FERRIS_RIDE;
  if (ride.phase === 'enter') return ride.walk + R.openSec + R.inSec + R.closeSec;
  return ride.phase === 'exit' ? R.exitOpenSec + R.exitOutSec : Infinity;
}

/** ¿Este pasajero tiene la puerta de su cabina abierta ahora? */
export function ferrisRideDoorOpen(ride, clock) {
  const t = clock - ride.since;
  if (ride.phase === 'enter') return t >= ride.walk && t < ride.walk + FERRIS_RIDE.openSec + FERRIS_RIDE.inSec;
  return ride.phase === 'exit' && t >= 0.12 && t < ferrisPhaseSec(ride) + 0.3;
}

/** Reloj en que la mano llega a la puerta (gesto de abrir). */
export function ferrisGestureAt(ride) {
  return ride.phase === 'enter' ? ride.since + Math.max(0, ride.walk - 0.2) : ride.since;
}

/** Rumbo (yaw) al que mira el cuerpo mientras sube o baja; null dentro (mira a donde quiera). */
export function ferrisFacingYaw(ferris, ride, clock) {
  const t = clock - ride.since;
  if (ride.phase === 'enter') return t < ride.walk + FERRIS_RIDE.openSec + FERRIS_RIDE.inSec * 0.6 ? ferris.corridorRotY + Math.PI : null;
  return ride.phase === 'exit' ? ferris.corridorRotY : null;
}

/**
 * Dónde va el pasajero en el reloj dado (mundo). Con la subida terminada pasa solo a 'in'.
 * @returns {{ x: number, y: number, z: number, done: boolean }} done: terminó de bajar
 */
export function ferrisRiderWorld(ferris, ride, clock) {
  const R = FERRIS_RIDE;
  const pose = getFerrisCabinPose(ferris, ride.cabinIndex, clock);
  if (ride.phase === 'enter' && clock - ride.since >= ferrisPhaseSec(ride)) ride.phase = 'in';
  if (ride.phase === 'enter') {
    const t = clock - ride.since;
    if (t < ride.walk) {
      const u = smooth(t / ride.walk);
      const f = ferrisLocalToWorld(ferris, pose, 0, R.handZ);
      return { x: mix(ride.wx, f.x, u), y: mix(ride.wy, ride.gy, u), z: mix(ride.wz, f.z, u), done: false };
    }
    const back = smooth((t - ride.walk) / (R.openSec * 0.8));
    const go = smooth((t - ride.walk - R.openSec) / R.inSec);
    const lz = mix(mix(R.handZ, R.backZ, back), ride.lz, go);
    const p = ferrisLocalToWorld(ferris, pose, ride.lx * smooth((go - 0.6) / 0.4), lz);
    // El escalón del piso de la cabina, justo en el umbral
    return { x: p.x, y: mix(ride.gy, pose.riderY, smooth((1 - lz) / 0.4)), z: p.z, done: false };
  }
  if (ride.phase === 'exit') {
    const t = clock - ride.since;
    const center = smooth(t / R.exitOpenSec);
    const go = smooth((t - R.exitOpenSec) / R.exitOutSec);
    const p = ferrisLocalToWorld(ferris, pose, ride.lx * (1 - center), mix(ride.lz, 0.1, center));
    return {
      x: mix(p.x, ride.wx, go),
      y: mix(pose.riderY, ride.gy, smooth((go - 0.3) / 0.4)),
      z: mix(p.z, ride.wz, go),
      done: t >= R.exitOpenSec + R.exitOutSec
    };
  }
  const p = ferrisLocalToWorld(ferris, pose, ride.lx, ride.lz);
  return { x: p.x, y: pose.riderY, z: p.z, done: false };
}

/**
 * Un paso de física dentro de la cabina: andar entre sus paredes, sentarse o levantarse (saltar). Mueve solo ride.lx/lz.
 * @param {any} ride
 * @param {number} wishX dirección deseada (mundo, módulo ≤ 1)
 * @param {number} wishZ
 * @param {boolean} toggleSeat
 * @param {number} dt
 * @param {number} rotY ferris.corridorRotY
 * @returns {{ vx: number, vz: number, speed: number }} velocidad respecto a la cabina (mundo)
 */
export function stepFerrisRider(ride, wishX, wishZ, toggleSeat, dt, rotY) {
  const R = FERRIS_RIDE;
  if (toggleSeat) ride.seated = !ride.seated;
  const c = dcos(rotY);
  const s = dsin(rotY);
  const x0 = ride.lx;
  const z0 = ride.lz;
  if (ride.seated) {
    const dx = slotSide(ride.slot) * R.seatX - x0;
    const dz = R.seatZ - z0;
    const d = Math.hypot(dx, dz);
    const k = d > 1e-6 ? Math.min(1, (R.sitSpeed * dt) / d) : 0;
    ride.lx += dx * k;
    ride.lz += dz * k;
    return { vx: 0, vz: 0, speed: 0 };
  }
  const m = R.walkSpeed * dt;
  ride.lx = clamp(x0 + (wishX * c - wishZ * s) * m, -R.limX, R.limX);
  const z = z0 + (wishX * s + wishZ * c) * m;
  // Recién levantado de la banca: sale de ella hacia el centro
  ride.lz = z0 < R.minZ ? Math.min(R.minZ, Math.max(z, z0 + m)) : clamp(z, R.minZ, R.maxZ);
  const dx = (ride.lx - x0) / dt;
  const dz = (ride.lz - z0) / dt;
  return { vx: dx * c + dz * s, vz: -dx * s + dz * c, speed: Math.hypot(dx, dz) };
}
