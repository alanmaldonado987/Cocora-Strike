// shared/physics/cover.js
// Cobertura táctica compartida por cliente (predicción) y servidor (autoridad):
//  - Cobertura baja: junto a un obstáculo de ~0.75-1.45 m (muro bajo, banca, carro, caja, jardinera) el jugador se
//    agacha pegado a él; al apuntar se asoma por encima (o por el lado si está en una esquina).
//  - Pared: pegado a algo alto (pared, columna) apoya el hombro; al apuntar junto a una esquina se inclina hacia fuera
//    sin exponer todo el cuerpo (solo la cabeza y el hombro salen del borde).
// La detección usa las colisiones del mapa (map.colliders.queryNear). El estado vive en el estado cinemático del
// jugador (coverMode, coverNx/Nz, coverTop, coverSide, coverPeek) y se resuelve tras cada paso de stepPlayer.
// @ts-check

import { PLAYER_RADIUS, PLAYER_HEIGHT, PLAYER_CROUCH_HEIGHT, PLAYER_CROUCH_EYE_HEIGHT, PLAYER_STATE, PLAYER_INPUT_BUTTONS } from '../config.js';
import { datan2, dcos, dsin } from '../detMath.js';

export const COVER_MODE = Object.freeze({ NONE: 0, LOW: 1, WALL: 2 });
export const COVER_PEEK = Object.freeze({ NONE: 0, OVER: 1, SIDE: 2 });

export const COVER_CONFIG = Object.freeze({
  /** Separación máxima (m) entre la cápsula del jugador y el obstáculo para engancharse / seguir cubierto. */
  reach: 0.42,
  keepReach: 0.6,
  /** Alto del obstáculo sobre los pies (m) para cada tipo. */
  lowMin: 0.72,
  lowMax: 1.48,
  wallMin: 1.75,
  /** Distancias laterales (m) donde se busca el final del obstáculo: si falta ahí, es una esquina. */
  cornerProbe: Object.freeze([0.75, 0.95]),
  /** Profundidades (m, hacia dentro del obstáculo) donde se busca: muros curvos hechos de bloques sueltos (Malecón). */
  cornerDepth: Object.freeze([0.1, 0.3, 0.5]),
  /** Holgura de cada bloque al buscar: los huecos entre bloques de un mismo muro no cuentan como esquina. */
  cornerGap: 0.14,
  /** Agachado tras la cobertura baja: alto de la caja (lo limita el obstáculo, nunca menos de esto). */
  hunkerMin: 0.92,
  /** Asomarse por encima: cuánto sobresale la caja de impacto sobre el obstáculo. */
  peekOverExtra: 0.42,
  /** Asomarse por un lado: hasta dónde sale la cabeza (m) y el tamaño de lo que asoma. */
  sideReach: 0.5,
  leanReach: 0.44,
  peekRadius: 0.24,
  peekPartHeight: 0.62,
  /** Velocidad horizontal máxima pegado a la cobertura (m/s): se avanza de lado, despacio. */
  maxSpeed: 2.6
});

/** Resultado reutilizable de detectCover (sin asignar memoria por paso). */
export function createCoverHit() {
  return { mode: /** @type {number} */ (COVER_MODE.NONE), nx: 0, nz: 0, top: 0, side: 0, dist: 0 };
}

function containsXZ(c, px, pz, m) {
  if (c.type === 'cylinder') return Math.hypot(px - c.x, pz - c.z) <= c.r + m;
  return px >= c.minX - m && px <= c.maxX + m && pz >= c.minZ - m && pz <= c.maxZ + m;
}

/** ¿Hay algo sólido en (px, pz) que cruce la franja de alturas [y0, y1]? */
function solidAt(near, px, pz, y0, y1, margin = 0.02) {
  for (let i = 0; i < near.length; i++) {
    const c = near[i];
    if (c.enabled === false || c.maxY <= y0 || c.minY >= y1) continue;
    if (containsXZ(c, px, pz, margin)) return true;
  }
  return false;
}

/**
 * ¿Se acaba el obstáculo hacia `side` (+1 derecha, -1 izquierda mirando hacia él) desde el punto de contacto (bx, bz)?
 * Nada sólido a lo largo del borde en varias distancias y profundidades (con holgura: un muro de bloques sueltos sigue).
 */
function edgeOpen(near, bx, bz, nx, nz, side, y0, y1) {
  const tx = nz * side;
  const tz = -nx * side;
  for (const s of COVER_CONFIG.cornerProbe) {
    for (const d of COVER_CONFIG.cornerDepth) {
      if (solidAt(near, bx + tx * s - nx * d, bz + tz * s - nz * d, y0, y1, COVER_CONFIG.cornerGap)) return false;
    }
  }
  return true;
}

/** Techo de lo apilado en (px, pz) sobre los pies y: lo que hay que superar para ver por encima. */
function stackTopAt(near, px, pz, y) {
  let top = -Infinity;
  for (let i = 0; i < near.length; i++) {
    const c = near[i];
    if (c.enabled === false || c.maxY <= y + 0.3 || c.minY > y + 2.4) continue;
    if (containsXZ(c, px, pz, 0.03) && c.maxY > top) top = c.maxY;
  }
  return top - y;
}

/**
 * Busca cobertura junto al jugador (pies en x, y, z). `yaw` desempata hacia qué esquina asomarse cuando el obstáculo
 * se acaba por los dos lados (una columna): hacia donde mira.
 * @param {any} map
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} yaw
 * @param {ReturnType<typeof createCoverHit>} [out]
 * @param {number} [reach]
 */
export function detectCover(map, x, y, z, yaw, out = createCoverHit(), reach = COVER_CONFIG.reach) {
  out.mode = COVER_MODE.NONE;
  out.side = 0;
  if (!map?.colliders?.queryNear) return out;
  const near = map.colliders.queryNear(x, z, PLAYER_RADIUS + reach + 2.5);
  let best = Infinity;
  let bx = 0;
  let bz = 0;
  for (let i = 0; i < near.length; i++) {
    const c = near[i];
    if (c.enabled === false) continue;
    // Tiene que llegar al suelo donde está el jugador y sobresalir algo
    if (c.minY > y + 0.45 || c.maxY < y + COVER_CONFIG.lowMin - 0.02) continue;
    let cx;
    let cz;
    if (c.type === 'cylinder') {
      const dx = x - c.x;
      const dz = z - c.z;
      const d = Math.hypot(dx, dz) || 1e-4;
      cx = c.x + (dx / d) * c.r;
      cz = c.z + (dz / d) * c.r;
    } else {
      cx = Math.max(c.minX, Math.min(c.maxX, x));
      cz = Math.max(c.minZ, Math.min(c.maxZ, z));
    }
    const d = Math.hypot(x - cx, z - cz);
    if (d < 1e-3 || d - PLAYER_RADIUS > reach || d >= best) continue;
    best = d;
    bx = cx;
    bz = cz;
  }
  if (best === Infinity) return out;
  const nx = (x - bx) / best;
  const nz = (z - bz) / best;
  // Alto real en el punto de contacto (un poco dentro del obstáculo: cajas apiladas, muro + baranda...)
  const top = stackTopAt(near, bx - nx * 0.08, bz - nz * 0.08, y);
  let mode = /** @type {number} */ (COVER_MODE.NONE);
  if (top >= COVER_CONFIG.lowMin && top <= COVER_CONFIG.lowMax) mode = COVER_MODE.LOW;
  else if (top >= COVER_CONFIG.wallMin) mode = COVER_MODE.WALL;
  if (mode === COVER_MODE.NONE) return out;
  // Esquinas: se prueba a lo largo del obstáculo (lado derecho +1 / izquierdo -1 mirando hacia él), un poco por dentro
  const tx = nz; // derecha mirando hacia el obstáculo (adelante = -n): (sin, cos) => derecha = (-cos, sin)
  const tz = -nx;
  const probeY0 = y + (mode === COVER_MODE.LOW ? 0.35 : 0.9);
  const probeY1 = y + (mode === COVER_MODE.LOW ? Math.max(0.5, top - 0.1) : 1.6);
  const right = edgeOpen(near, bx, bz, nx, nz, 1, probeY0, probeY1);
  const left = edgeOpen(near, bx, bz, nx, nz, -1, probeY0, probeY1);
  let side = 0;
  if (right && left && mode === COVER_MODE.LOW) {
    // Caja o jardinera estrecha: se asoma por encima
    side = 0;
  } else if (right && left) {
    // Columna: hacia donde mira
    const lookRight = dsin(yaw) * tx + dcos(yaw) * tz;
    side = lookRight >= 0 ? 1 : -1;
  } else if (right) side = 1;
  else if (left) side = -1;
  out.mode = mode;
  out.nx = nx;
  out.nz = nz;
  out.top = top;
  out.side = side;
  out.dist = best;
  return out;
}

const _hit = createCoverHit();

function clearCover(state) {
  state.coverMode = COVER_MODE.NONE;
  state.coverPeek = COVER_PEEK.NONE;
  state.coverSide = 0;
}

/** Bits de entrada leídos ANTES del paso (stepPlayer actualiza la memoria de los botones de agacharse). */
export const COVER_IN = Object.freeze({ TOGGLE: 1, CROUCH: 2, ADS: 4, BREAK: 8 });

/**
 * Lee lo que le importa a la cobertura de los botones de este paso (y avanza la memoria del botón COVER).
 * @param {Record<string, any>} state
 * @param {number} buttons
 * @param {number} wishX
 * @param {number} wishZ
 */
export function readCoverInput(state, buttons, wishX, wishZ) {
  const held = Boolean(buttons & PLAYER_INPUT_BUTTONS.COVER);
  let bits = 0;
  if (held && !state.prevCoverHeld) bits |= COVER_IN.TOGGLE;
  state.prevCoverHeld = held;
  if (buttons & PLAYER_INPUT_BUTTONS.CROUCH && !state.prevCrouchHeld) bits |= COVER_IN.CROUCH;
  if (buttons & PLAYER_INPUT_BUTTONS.ADS) bits |= COVER_IN.ADS;
  const moving = Math.hypot(wishX || 0, wishZ || 0) > 1e-3;
  if (buttons & (PLAYER_INPUT_BUTTONS.JUMP | PLAYER_INPUT_BUTTONS.PRONE | PLAYER_INPUT_BUTTONS.SLIDE)) bits |= COVER_IN.BREAK;
  if (buttons & PLAYER_INPUT_BUTTONS.SPRINT && moving) bits |= COVER_IN.BREAK;
  return bits;
}

/** ¿Puede cubrirse en este estado (de pie en el suelo, sin nadar, deslizar, saltar ni montar un arma)? */
function canCover(state) {
  return (
    state.state === PLAYER_STATE.GROUND &&
    state.onGround &&
    !state.isSwimming &&
    !state.isSliding &&
    !state.isVaulting &&
    !state.isProne &&
    !state.isDiving &&
    !(state.deployTimer > 0)
  );
}

/**
 * Resuelve la cobertura tras el paso de simulación: entrar/salir, seguir pegado, agacharse y asomarse.
 * @param {Record<string, any>} state
 * @param {number} bits de readCoverInput
 * @param {any} map
 */
export function stepCover(state, bits, map) {
  const inCover = state.coverMode > 0;
  if (!inCover && !(bits & COVER_IN.TOGGLE)) {
    if (state.coverPeek) clearCover(state);
    return;
  }
  if (!canCover(state) || (inCover && (bits & (COVER_IN.BREAK | COVER_IN.CROUCH | COVER_IN.TOGGLE)))) {
    if (inCover) {
      clearCover(state);
      // Salir de una cobertura baja: sigue agachado (como estaba), salvo si salta o corre
    }
    return;
  }
  const hit = detectCover(map, state.x, state.y, state.z, state.yaw || 0, _hit, inCover ? COVER_CONFIG.keepReach : COVER_CONFIG.reach);
  if (hit.mode === COVER_MODE.NONE) {
    if (inCover) clearCover(state);
    return;
  }
  // Se mantiene el lado de la esquina elegido mientras siga existiendo (no salta de lado al girar la cámara)
  const prevSide = state.coverSide || 0;
  state.coverMode = hit.mode;
  state.coverNx = Math.round(hit.nx * 1000) / 1000;
  state.coverNz = Math.round(hit.nz * 1000) / 1000;
  state.coverTop = Math.round(hit.top * 100) / 100;
  state.coverSide = hit.side !== 0 && prevSide !== 0 && inCover && cornerStillThere(map, state, prevSide) ? prevSide : hit.side;
  const aiming = Boolean(bits & COVER_IN.ADS);
  if (hit.mode === COVER_MODE.LOW) {
    state.coverPeek = aiming ? (state.coverSide !== 0 ? COVER_PEEK.SIDE : COVER_PEEK.OVER) : COVER_PEEK.NONE;
    state.isCrouching = true;
  } else {
    state.coverPeek = aiming && state.coverSide !== 0 ? COVER_PEEK.SIDE : COVER_PEEK.NONE;
  }
  // Pegado a la cobertura se avanza de lado y despacio
  const sp = Math.hypot(state.vx || 0, state.vz || 0);
  if (sp > COVER_CONFIG.maxSpeed) {
    const k = COVER_CONFIG.maxSpeed / sp;
    state.vx *= k;
    state.vz *= k;
  }
}

function cornerStillThere(map, state, side) {
  const near = map.colliders.queryNear(state.x, state.z, PLAYER_RADIUS + 1.6);
  const nx = state.coverNx;
  const nz = state.coverNz;
  const bx = state.x - nx * PLAYER_RADIUS;
  const bz = state.z - nz * PLAYER_RADIUS;
  const low = state.coverMode === COVER_MODE.LOW;
  const y0 = state.y + (low ? 0.35 : 0.9);
  const y1 = state.y + (low ? Math.max(0.5, (state.coverTop || 1) - 0.1) : 1.6);
  return edgeOpen(near, bx, bz, nx, nz, side, y0, y1);
}

/**
 * Alto de la caja de impacto con cobertura (null = sin cobertura: la de siempre).
 * @param {Record<string, any>} p
 * @returns {number | null}
 */
export function coverHitHeight(p) {
  if (!(p.coverMode > 0)) return null;
  if (p.coverMode === COVER_MODE.LOW) {
    const top = p.coverTop || 1;
    if (p.coverPeek === COVER_PEEK.OVER) return Math.min(PLAYER_HEIGHT, Math.max(PLAYER_CROUCH_HEIGHT, top + COVER_CONFIG.peekOverExtra));
    // Agachado detrás: la cabeza queda a ras del obstáculo
    return Math.max(COVER_CONFIG.hunkerMin, Math.min(PLAYER_CROUCH_HEIGHT, top - 0.06));
  }
  // Recostado en la pared: la caja de siempre (de pie o agachado); lo que asoma por la esquina va aparte (coverPeekPart)
  return null;
}

/**
 * Alto de los ojos con cobertura (null = sin cobertura).
 * @param {Record<string, any>} p
 * @returns {number | null}
 */
export function coverEyeHeight(p) {
  const h = coverHitHeight(p);
  if (h === null) return null;
  if (p.coverPeek === COVER_PEEK.SIDE) return PLAYER_CROUCH_EYE_HEIGHT;
  return h - 0.14;
}

/**
 * Lo que asoma por el lado de una esquina (cabeza y hombro): cilindro desplazado fuera del borde. null si no se asoma
 * por un lado. Desplazamiento (dx, dz) respecto a los pies, de minY a maxY sobre los pies.
 * @param {Record<string, any>} p
 * @param {{dx:number,dz:number,minY:number,maxY:number,r:number}} [out]
 */
export function coverPeekPart(p, out = { dx: 0, dz: 0, minY: 0, maxY: 0, r: 0 }) {
  if (!(p.coverMode > 0) || p.coverPeek !== COVER_PEEK.SIDE || !p.coverSide) return null;
  const low = p.coverMode === COVER_MODE.LOW;
  const reach = low ? COVER_CONFIG.sideReach : COVER_CONFIG.leanReach;
  const tx = (p.coverNz || 0) * p.coverSide;
  const tz = -(p.coverNx || 0) * p.coverSide;
  const top = low || p.isCrouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
  out.dx = tx * reach;
  out.dz = tz * reach;
  out.maxY = top;
  out.minY = top - COVER_CONFIG.peekPartHeight;
  out.r = COVER_CONFIG.peekRadius;
  return out;
}

/**
 * Empaqueta la cobertura en un entero para el snapshot (u16): modo (2 bits), asomarse (2), lado (2: 1 der, 2 izq) y
 * el ángulo de la normal del obstáculo (8 bits).
 * @param {Record<string, any>} p
 */
export function packCover(p) {
  if (!(p.coverMode > 0)) return 0;
  const ang = datan2(p.coverNx || 0, p.coverNz || 0);
  const a8 = Math.round(((ang + Math.PI) / (2 * Math.PI)) * 256) & 255;
  const side = p.coverSide > 0 ? 1 : p.coverSide < 0 ? 2 : 0;
  return (p.coverMode & 3) | ((p.coverPeek & 3) << 2) | (side << 4) | (a8 << 6);
}

/**
 * @param {number} v
 * @param {{mode:number,peek:number,side:number,nx:number,nz:number}} [out]
 */
export function unpackCover(v, out = { mode: 0, peek: 0, side: 0, nx: 0, nz: 1 }) {
  v = v | 0;
  out.mode = v & 3;
  out.peek = (v >> 2) & 3;
  const s = (v >> 4) & 3;
  out.side = s === 1 ? 1 : s === 2 ? -1 : 0;
  const ang = (((v >> 6) & 255) / 256) * 2 * Math.PI - Math.PI;
  out.nx = dsin(ang);
  out.nz = dcos(ang);
  return out;
}
