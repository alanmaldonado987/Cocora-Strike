// shared/melee.js
// Cuerpo a cuerpo: la cadena de tres golpes, los puños y el lanzamiento del arma blanca. Solo reglas y números: las
// usan el servidor (rust/cocora-sala/src/melee.rs: daño, cadencia y vuelo del arma lanzada) y el cliente (qué golpe animar en
// primera y tercera persona, cuándo deja dar el siguiente y por dónde vuela el arma que se ve).
//
// La ranura sigue siendo `fists` (WEAPONS.fists). Lo que hay en la mano va en weaponSkins.fists: una variante de
// WEAPON_VARIANTS.fists (machete, cuchillos) o MELEE_HANDS (sin arma: puños). MELEE_HANDS no está en el catálogo de
// variantes a propósito: no sale como botín, no se elige en la armería y los bots no lo sortean.
// @ts-check

import { WEAPONS } from './config.js';

/** Valor de weaponSkins.fists cuando se va a puños (el arma blanca guardada o lanzada). */
export const MELEE_HANDS = 'punos';

/** ¿Va a puños? @param {Record<string, string> | null | undefined} skins */
export const isUnarmed = (skins) => skins?.fists === MELEE_HANDS;

/**
 * Cadena: cada golpe dado antes de `windowMs` desde el anterior sube un paso; el tercero es el remate. Pasada la
 * ventana (o tras el remate) se vuelve al primero.
 */
export const MELEE_COMBO = Object.freeze({ steps: 3, windowMs: 1000 });

/**
 * @typedef {{ mult: number, recoverMs: number }} MeleeStep  mult: daño sobre el base; recoverMs: espera hasta el siguiente
 * @typedef {{ kind: 'blade' | 'hands', damage: number, range: number, headshotMult: number, knockback: number, steps: readonly MeleeStep[] }} MeleeProfile
 * knockback: velocidad (m/s) con que el remate empuja al golpeado; la fricción del suelo la frena (≈ velocidad / 8,5 m).
 */

/** @type {Readonly<Record<'blade' | 'hands', MeleeProfile>>} */
export const MELEE_PROFILES = Object.freeze({
  // Machete y cuchillos: tajo, tajo y estocada de remate (38, 42 y 61 al cuerpo)
  blade: Object.freeze({
    kind: 'blade',
    damage: WEAPONS.fists.damage,
    range: WEAPONS.fists.range,
    headshotMult: WEAPONS.fists.headshotMult,
    knockback: 11,
    steps: Object.freeze([
      Object.freeze({ mult: 1, recoverMs: WEAPONS.fists.fireRateMs }),
      Object.freeze({ mult: 1.1, recoverMs: WEAPONS.fists.fireRateMs }),
      Object.freeze({ mult: 1.6, recoverMs: 700 })
    ])
  }),
  // Puños: izquierda, derecha y derechazo de remate (14, 14 y 30): más rápidos y de menos alcance que la hoja
  hands: Object.freeze({
    kind: 'hands',
    damage: 14,
    range: 2.0,
    headshotMult: 1.3,
    knockback: 8,
    steps: Object.freeze([
      Object.freeze({ mult: 1, recoverMs: 290 }),
      Object.freeze({ mult: 1, recoverMs: 290 }),
      Object.freeze({ mult: 2.15, recoverMs: 640 })
    ])
  })
});

/** @param {string | null | undefined} variant weaponSkins.fists @returns {MeleeProfile} */
export function meleeProfileOf(variant) {
  return variant === MELEE_HANDS ? MELEE_PROFILES.hands : MELEE_PROFILES.blade;
}

/** Armas (como WEAPONS.fists) de cada perfil, una por paso anterior: `fireRateMs` es la espera que dejó ese golpe. */
const SPECS = Object.freeze(
  Object.fromEntries(
    Object.values(MELEE_PROFILES).map((pr) => [
      pr.kind,
      Object.freeze(
        [-1, 0, 1, 2].map((prev) =>
          Object.freeze({
            ...WEAPONS.fists,
            damage: pr.damage,
            range: pr.range,
            headshotMult: pr.headshotMult,
            fireRateMs: pr.steps[Math.max(0, prev)].recoverMs
          })
        )
      )
    ])
  )
);

/**
 * Paso (0..2) del golpe que se da en `now` tras uno de paso `prevStep` dado en `prevAt`.
 * @param {number | null | undefined} prevStep
 * @param {number | null | undefined} prevAt ms
 * @param {number} now ms
 */
export function nextComboStep(prevStep, prevAt, now) {
  if (!Number.isInteger(prevStep) || !Number.isFinite(prevAt)) return 0;
  const step = /** @type {number} */ (prevStep);
  if (step < 0 || step >= MELEE_COMBO.steps - 1) return 0;
  return now - /** @type {number} */ (prevAt) <= MELEE_COMBO.windowMs ? step + 1 : 0;
}

/**
 * El golpe que toca: su paso, cuánto daña y el arma con que se resuelve (alcance y daño del perfil; `fireRateMs` = la
 * espera que dejó el golpe anterior, para la cadencia de siempre).
 * @param {string | null | undefined} variant weaponSkins.fists
 * @param {{ comboStep?: number | null, comboAt?: number | null }} s reloj de la cadena de quien golpea
 * @param {number} now ms
 */
export function meleeSwing(variant, s, now) {
  const profile = meleeProfileOf(variant);
  const step = nextComboStep(s.comboStep, s.comboAt, now);
  const prev = Number.isInteger(s.comboStep) && Number.isFinite(s.comboAt) ? /** @type {number} */ (s.comboStep) : -1;
  return {
    profile,
    step,
    mult: profile.steps[step].mult,
    finisher: step === MELEE_COMBO.steps - 1,
    knockback: step === MELEE_COMBO.steps - 1 ? profile.knockback : 0,
    recoverMs: profile.steps[step].recoverMs,
    spec: SPECS[profile.kind][Math.min(2, Math.max(-1, prev)) + 1]
  };
}

/** Apunta el golpe dado (llamar al aceptarlo). */
export function noteMeleeSwing(s, step, now) {
  s.comboStep = step;
  s.comboAt = now;
}

/**
 * Lanzamiento del arma blanca (clic derecho mantenido y soltar). Vuela en parábola sin rozamiento: el servidor y los
 * clientes calculan lo mismo con thrownBladeAt.
 */
export const MELEE_THROW = Object.freeze({
  /** Tiempo mínimo apuntando (ms): un toque del clic derecho no la lanza. */
  minHoldMs: 220,
  speed: 27,
  gravity: 9.81,
  /** Elevación sobre la mira (como los explosivos, menos: va tendido). */
  lift: 0.05,
  /** Daño al cuerpo y multiplicador a la cabeza; el machete pesa más. */
  damage: 70,
  heavyDamage: 85,
  headshotMult: 1.6,
  /** Holgura (m) con que toca un cuerpo: el arma gira y mide más que un punto. */
  reach: 0.14,
  maxLifeMs: 4000,
  /** Espera (ms) tras lanzar antes de poder golpear a puños. */
  recoverMs: 450
});

/** Variantes que cuentan como arma pesada al lanzarlas. */
const HEAVY_THROWN = new Set(['cafetero']);

/** Daño al cuerpo del arma `variant` lanzada. */
export function thrownDamage(variant) {
  return HEAVY_THROWN.has(variant) ? MELEE_THROW.heavyDamage : MELEE_THROW.damage;
}

/**
 * Velocidad de salida para una mira `dir` (normalizada), más la mitad de la del que lanza.
 * @param {{ x: number, y: number, z: number }} dir
 * @param {number} [pvx] @param {number} [pvz]
 */
export function thrownBladeVelocity(dir, pvx = 0, pvz = 0) {
  const T = MELEE_THROW;
  const len = Math.hypot(dir.x, dir.y + T.lift, dir.z) || 1;
  return {
    x: (dir.x / len) * T.speed + pvx * 0.5,
    y: ((dir.y + T.lift) / len) * T.speed,
    z: (dir.z / len) * T.speed + pvz * 0.5
  };
}

/**
 * Dónde va el arma lanzada a los `t` segundos de salir.
 * @param {{ x: number, y: number, z: number, vx: number, vy: number, vz: number }} b salida
 * @param {number} t s
 * @param {{ x: number, y: number, z: number }} out
 */
export function thrownBladeAt(b, t, out) {
  out.x = b.x + b.vx * t;
  out.y = b.y + b.vy * t - 0.5 * MELEE_THROW.gravity * t * t;
  out.z = b.z + b.vz * t;
  return out;
}
