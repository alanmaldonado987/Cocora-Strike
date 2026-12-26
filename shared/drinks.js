// shared/drinks.js
// Bebidas: se lleva una sola, se toma al instante (tecla L) y da una ventaja por unos segundos. Todo lo decide el
// servidor (server/room/drinks.js); el cliente solo la muestra. En el botín van como tipo 'drink' con la bebida en
// `variant`, igual que los explosivos.

/** Tipo de botín de todas las bebidas. */
export const DRINK_LOOT_TYPE = 'drink';

/**
 * effect: 'storm' (la zona no quita vida), 'resist' (el daño recibido se multiplica por damageMult) o 'regen'
 * (hpPerSec de vida por segundo, también peleando).
 */
export const DRINKS = Object.freeze({
  aguapanela: Object.freeze({
    id: 'aguapanela', label: 'Agua de panela', effect: 'storm', durationMs: 20000, color: '#f59e0b',
    hint: 'La zona no te quita vida'
  }),
  chicha: Object.freeze({
    id: 'chicha', label: 'Chicha', effect: 'resist', durationMs: 15000, damageMult: 0.65, color: '#a78bfa',
    hint: 'Recibes 35 % menos daño'
  }),
  lulada: Object.freeze({
    id: 'lulada', label: 'Lulada', effect: 'regen', durationMs: 12000, hpPerSec: 5, color: '#4ade80',
    hint: 'Te cura poco a poco'
  })
});

export const DRINK_IDS = Object.freeze(Object.keys(DRINKS));

/** @param {unknown} id @returns {typeof DRINKS[keyof typeof DRINKS] | null} */
export function drinkOf(id) {
  return typeof id === 'string' && Object.hasOwn(DRINKS, id) ? DRINKS[/** @type {keyof typeof DRINKS} */ (id)] : null;
}

/** Bebida al azar. @param {() => number} rng */
export function pickDrink(rng) {
  return DRINK_IDS[Math.min(DRINK_IDS.length - 1, Math.floor(rng() * DRINK_IDS.length))];
}

/**
 * La bebida que le hace efecto al jugador ahora mismo (null si ninguna o ya pasó).
 * @param {{ drinkEffect?: string | null, drinkUntil?: number } | null | undefined} p
 * @param {number} now
 */
export function activeDrink(p, now) {
  if (!p || !p.drinkEffect || !(p.drinkUntil > now)) return null;
  return drinkOf(p.drinkEffect);
}

/**
 * Daño que queda tras la bebida de quien lo recibe: la zona no le quita con agua de panela y todo lo demás le quita
 * menos con chicha (nunca menos de 1). Abandonar y ahogarse no cambian.
 * @param {number} amount
 * @param {string} sourceName
 * @param {ReturnType<typeof activeDrink>} drink
 */
export function drinkDamage(amount, sourceName, drink) {
  if (!drink || sourceName === 'quit' || sourceName === 'drown') return amount;
  if (drink.effect === 'storm') return sourceName === 'storm' ? 0 : amount;
  if (drink.effect === 'resist' && sourceName !== 'storm') return Math.max(1, Math.round(amount * drink.damageMult));
  return amount;
}
