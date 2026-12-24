// server/room/containers.js
// Contenedores destructibles del Carguero (shared/map/containers.js). Las explosiones les quitan vida según la distancia;
// al destruirse uno, los de arriba caen un piso: aplastan a quien estuviera dentro, y quien iba encima cae con ellos.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { S2C } from '../../shared/protocol.js';
import { destroyContainers, destroyedContainerIds, distanceToContainer, resetContainers } from '../../shared/map/containers.js';
import { dsin, dcos } from '../../shared/detMath.js';

/** La onda alcanza a los contenedores en esta parte de su radio y les hace este múltiplo del daño. */
const REACH = 0.5;
const DAMAGE_MULT = 1.5;
/** Daño a quien queda debajo de un contenedor que cae. */
const CRUSH_DAMAGE = 200;

const inFoot = (f, p, margin = 0) => p.x > f.minX - margin && p.x < f.maxX + margin && p.z > f.minZ - margin && p.z < f.maxZ + margin;

export const containersMethods = {
  /** Contenedores enteros y en su sitio (al empezar la partida o la ronda). */
  resetContainers() {
    resetContainers(this.map);
  },

  serializeContainers() {
    return destroyedContainerIds(this.map);
  },

  /**
   * Onda expansiva (applyBlast). Devuelve la caja de cada pila que cambió: el C4 y las Claymore puestos ahí se revisan
   * (dropUnsupportedCharges).
   */
  damageContainersByBlast(x, y, z, cfg, owner = null) {
    const list = this.map?.containers;
    if (!list?.length) return [];
    if (y < this.map.containerBaseY - 0.3) return []; // bajo cubierta: la losa los protege
    const reach = cfg.radius * REACH;
    const ids = [];
    for (const c of list) {
      if (c.destroyed) continue;
      const d = distanceToContainer(c, x, y, z);
      if (d > reach) continue;
      c.hp -= cfg.damage * DAMAGE_MULT * (1 - 0.85 * (d / reach));
      if (c.hp <= 0) ids.push(c.id);
    }
    if (!ids.length) return [];
    const { destroyed, fallen } = destroyContainers(this.map, ids);
    const feet = new Map(destroyed.map((c) => [c.stack, c]));
    const loot = this.settleContainerLoot([...feet.values()]);
    this.io.emit(S2C.CONTAINERS_DESTROYED, {
      ids,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      z: Math.round(z * 100) / 100,
      ...(loot.length ? { loot } : {})
    });
    for (const p of [...this.players.values()]) {
      if (!p.alive || p.spectating) continue;
      const c = [...feet.values()].find((k) => inFoot(k.foot, p, 0.3));
      if (!c) continue;
      p.onGround = false; // el piso pudo cambiar: se despierta su física
      // Debajo de uno que cayó: su cuerpo quedó dentro de la caja
      const crushed = fallen.some((f) => f.c.stack === c.stack && inFoot(f.c.foot, p) && p.y < f.toY + 2.3 && p.y + 1 > f.toY && p.y < f.fromY - 0.5);
      if (crushed) this.damagePlayer(p, CRUSH_DAMAGE, owner && owner.id !== p.id ? owner : null, 'explosion', false, null, { x, y, z });
    }
    return [...feet.values()].map((c) => ({
      min: [c.foot.minX - 1.2, this.map.containerBaseY - 1, c.foot.minZ - 1.2],
      max: [c.foot.maxX + 1.2, this.map.containerBaseY + 10, c.foot.maxZ + 1.2]
    }));
  },

  /**
   * Botín sobre o dentro de las pilas que cambiaron: baja al piso nuevo o, si ahora quedaría dentro de un contenedor, sale
   * delante de las puertas. Devuelve lo que se movió.
   * @param {any[]} changed un contenedor destruido por pila
   */
  settleContainerLoot(changed) {
    const moved = [];
    for (const item of this.loot.values()) {
      const c = changed.find((k) => inFoot(k.foot, item, 0.1));
      if (!c) continue;
      let y = this.map.getFloorBelowY(item.x, item.y, item.z);
      const inside = this.map.containers.some((k) => k.stack === c.stack && !k.destroyed && !k.open && inFoot(k.foot, item) && y > k.y - 0.1 && y < k.y + 2);
      if (inside) {
        const half = Math.max(c.foot.maxX - c.foot.minX, c.foot.maxZ - c.foot.minZ) / 2;
        item.x = Math.round((c.x + dsin(c.yaw) * (half + 1)) * 100) / 100;
        item.z = Math.round((c.z + dcos(c.yaw) * (half + 1)) * 100) / 100;
        y = this.map.getFloorBelowY(item.x, this.map.containerBaseY + 0.2, item.z);
      }
      if (!inside && Math.abs(y - item.y) < 0.05) continue;
      item.y = Math.round(y * 100) / 100;
      moved.push(item);
    }
    return moved;
  }
};
