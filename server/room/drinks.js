// server/room/drinks.js
// Bebidas (shared/drinks.js): recogerla, tomarla y su efecto mientras dura.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).
//  - p.drink: la que lleva ('' = ninguna); va a su dueño en SELF_STATE.
//  - p.drinkEffect / p.drinkUntil: la que le hace efecto y hasta cuándo (ms). La sala se entera por DRINK_USED.
// El daño lo cambia `drinkDamage` en damagePlayer (combat.js); aquí solo va la curación de la lulada.

import { PLAYER_STATE } from '../../shared/mapData.js';
import { S2C } from '../../shared/protocol.js';
import { DRINK_LOOT_TYPE, drinkOf, activeDrink } from '../../shared/drinks.js';

export const drinksMethods = {
  /**
   * Guarda la bebida del suelo. Con otra ya en la mano solo se cambia a mano (E): la que llevaba queda en el suelo.
   * @returns {boolean} si la recogió
   */
  takeDrinkItem(p, item, manual = false) {
    const drink = drinkOf(item.variant);
    if (!drink || p.isBot) return false; // los bots no las usan
    if (p.drink) {
      if (!manual || p.drink === drink.id) return false;
      const safe = this.map.findSafeLootPlacement(p.x, p.y, p.z);
      const old = this.createLootItem(DRINK_LOOT_TYPE, safe.x, safe.y, safe.z, safe.onFlatStructure, p.drink);
      old.droppedBy = p.id; // no se le vuelve a pegar sola
      this.io.emit(S2C.LOOT_SPAWNED, { items: [old] });
    }
    p.drink = drink.id;
    return true;
  },

  /** Toma la bebida que lleva: el efecto empieza ya y reemplaza al que tuviera. */
  handleDrink(socketId) {
    const p = this.players.get(socketId);
    if (!p || !p.alive || p.downed || p.state !== PLAYER_STATE.GROUND) return;
    const drink = drinkOf(p.drink);
    if (!drink) return;
    const now = Date.now();
    // Práctica: no se gasta, como las curas
    if (!(this.practice && !p.isBot)) p.drink = '';
    p.drinkEffect = drink.id;
    p.drinkUntil = now + drink.durationMs;
    p.drinkRegenAt = now + 1000;
    this.io.emit(S2C.DRINK_USED, { playerId: p.id, drink: drink.id, durationMs: drink.durationMs });
  },

  /** Cada tick, por jugador vivo: la lulada cura cada segundo y el efecto se apaga al acabar. */
  updateDrink(p, now) {
    if (!p.drinkEffect) return;
    const drink = activeDrink(p, now);
    if (!drink) {
      this.clearDrinkEffect(p);
      return;
    }
    if (drink.effect !== 'regen' || p.downed || now < p.drinkRegenAt) return;
    p.drinkRegenAt += 1000;
    if (p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + drink.hpPerSec);
  },

  /** Sin efecto (murió, reapareció o empezó otra ronda). `silent`: sin avisar (la sala entera se reinicia). */
  clearDrinkEffect(p, silent = false) {
    const had = Boolean(p.drinkEffect) && p.drinkUntil > Date.now();
    p.drinkEffect = '';
    p.drinkUntil = 0;
    if (had && !silent) this.io.emit(S2C.DRINK_USED, { playerId: p.id, drink: '', durationMs: 0 });
  }
};
