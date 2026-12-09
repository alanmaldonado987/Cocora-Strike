// server/room/bridges.js
// Puentes destructibles: cada puente se divide en BRIDGE_SECTIONS tramos a lo largo (shared/map/bridges.js), cada uno
// con BRIDGE_SECTION_HP de vida. Las explosiones (granadas, cohetes, morteros, el Javelin, las armas del Halcón, el
// choque del Atlas...) les quitan vida según la distancia; un tramo sin vida cae: se apagan sus cajas de colisión, su
// malla de las balas y su piso, y quien esté encima cae al río.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { S2C } from '../../shared/protocol.js';
import { BRIDGE_SECTIONS, BRIDGE_SECTION_HP, bridgeSectionCuts, resetBridgeDamage, setBridgeSectionBroken } from '../../shared/map/bridges.js';

/** Alto (m) por encima y por debajo del tablero en que la onda alcanza el puente. */
const BRIDGE_REACH_Y = 4;

export const bridgesMethods = {
  /** Puentes enteros (al empezar la partida o la ronda). */
  resetBridges() {
    resetBridgeDamage(this.map);
    for (const br of this.map.bridges || []) br.sectionHp = new Array(BRIDGE_SECTIONS).fill(BRIDGE_SECTION_HP);
  },

  /**
   * Onda expansiva sobre los tramos de los puentes (applyBlast). Devuelve una caja ({ min, max }) por cada puente al
   * que se le cayó algún tramo, con holgura (todo el puente): el C4 y la Claymore puestos ahí se revisan
   * (dropUnsupportedCharges).
   */
  damageBridgesByBlast(x, y, z, cfg) {
    const reach = cfg.radius;
    const gone = [];
    (this.map.bridges || []).forEach((br, bi) => {
      if (Math.abs(z - br.z) > br.widthHalf + reach || Math.abs(x - br.x) > br.sectionLen / 2 + reach) return;
      if (y < br.deckY - BRIDGE_REACH_Y - reach || y > br.deckY + BRIDGE_REACH_Y + reach) return;
      br.sectionHp ??= new Array(BRIDGE_SECTIONS).fill(BRIDGE_SECTION_HP);
      const cuts = bridgeSectionCuts(br.x, br.sectionLen);
      const broken = [];
      for (let k = 0; k < BRIDGE_SECTIONS; k++) {
        if (br.broken?.[k]) continue;
        // Distancia de la explosión a la caja del tramo
        const dx = Math.max(cuts[k] - x, 0, x - cuts[k + 1]);
        const dz = Math.max(Math.abs(z - br.z) - br.widthHalf, 0);
        const dy = Math.max(Math.abs(y - br.deckY) - 1, 0);
        const d = Math.hypot(dx, dy, dz);
        if (d > reach) continue;
        br.sectionHp[k] -= cfg.damage * (1 - 0.7 * (d / reach));
        if (br.sectionHp[k] <= 0) broken.push(k);
      }
      if (!broken.length) return;
      for (const k of broken) setBridgeSectionBroken(this.map, bi, k, true);
      // Quien estaba sobre el tramo cae (el piso desapareció): se despierta su física
      for (const p of this.players.values()) if (p.alive && Math.abs(p.z - br.z) <= br.widthHalf + 1) p.onGround = false;
      this.io.emit(S2C.BRIDGE_DAMAGED, { bridge: bi, sections: broken, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, z: Math.round(z * 100) / 100 });
      // Todo el puente (a lo largo de X) con holgura: vigas y barandas de un tramo pasan del corte, el tablero se arquea
      const hx = br.sectionLen / 2 + 1;
      const hz = br.widthHalf + 1;
      gone.push({ min: [br.x - hx, br.deckY - BRIDGE_REACH_Y - 4, br.z - hz], max: [br.x + hx, br.deckY + BRIDGE_REACH_Y + 6, br.z + hz] });
    });
    return gone;
  },

  /** Tramos caídos de cada puente (para quien entra a la partida): [[puente, [tramos]], ...]. */
  serializeBridgeDamage() {
    const out = [];
    (this.map.bridges || []).forEach((br, bi) => {
      const down = [];
      for (let k = 0; k < BRIDGE_SECTIONS; k++) if (br.broken?.[k]) down.push(k);
      if (down.length) out.push([bi, down]);
    });
    return out;
  }
};
