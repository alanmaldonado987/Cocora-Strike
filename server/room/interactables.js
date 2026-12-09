// server/room/interactables.js
// Puertas y ventanas del mapa: estado, interacción, daño y serialización.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { BOT_AI_CONFIG, GAME_PHASE, PLAYER_STATE } from '../../shared/mapData.js';
import { S2C } from '../../shared/protocol.js';
import {
  distanceToCell,
  findUnsupportedCells,
  markCellsDestroyed
} from '../../shared/map/destructibleHouses.js';

const _doorSpatialQueryBuf = [];

export const interactablesMethods = {
  /**
   * Abre puertas cerradas cercanas a una entidad consultando únicamente la grilla espacial
   * (filtrando colisionadores con tag === 'door') en lugar de iterar todas las puertas del mapa.
   */
  openNearbyClosedDoorsForEntity(
    entity,
    horizRadius = BOT_AI_CONFIG.doorSenseRadius,
    vertLimit = BOT_AI_CONFIG.doorSenseVertical
  ) {
    if (!this.map?.colliders) return 0;
    const nearby = this.map.colliders.queryNear(entity.x, entity.z, horizRadius, _doorSpatialQueryBuf);
    let opened = 0;
    for (let i = 0; i < nearby.length; i++) {
      const col = nearby[i];
      if (col.tag !== 'door' || col.enabled === false) continue;
      const doorId = col.meta?.doorId;
      if (!doorId) continue;
      const door = this.doorsById.get(doorId);
      // Las contraventanas no son paso: los bots no las abren al caminar
      if (!door || door.destroyed || door.isOpen || door.shutter) continue;
      if (Math.hypot(door.x - entity.x, door.z - entity.z) < horizRadius && Math.abs(door.y - entity.y) < vertLimit) {
        door.isOpen = true;
        if (door.collider) {
          door.collider.enabled = false;
          this.dropUnsupportedCharges?.([door.collider]);
        }
        opened++;
        this.io.emit(S2C.DOOR_STATE_CHANGED, {
          doorId: door.id,
          isOpen: true,
          hp: door.hp,
          destroyed: false,
          x: door.x,
          y: door.y,
          z: door.z
        });
      }
    }
    return opened;
  },

  syncMapInteractiveIndex() {
    this.doorsById.clear();
    this.windowsById.clear();
    for (const d of this.map.doors || []) {
      this.doorsById.set(d.id, d);
    }
    for (const w of this.map.windows || []) {
      this.windowsById.set(w.id, w);
    }
  },

  serializeDoors() {
    return (this.map.doors || []).map((d) => ({
      id: d.id,
      isOpen: Boolean(d.isOpen),
      hp: d.hp,
      destroyed: Boolean(d.destroyed)
    }));
  },

  /** Fragmentos ya destruidos de cada casa destructible: [[casa, [celdas...]], ...] */
  serializeHouseDamage() {
    const out = [];
    for (const h of this.map.destructibleHouses || []) {
      const cells = [];
      for (const cell of h.cells.values()) if (cell.destroyed) cells.push(cell.c);
      if (cells.length) out.push([h.id, cells]);
    }
    return out;
  },

  /**
   * Onda expansiva sobre las casas destructibles: daña los fragmentos cercanos (a su caja, no a su centro), los
   * que llegan a 0 se destruyen y los que quedan sin apoyo hasta el suelo se derrumban con ellos. Devuelve lo que cayó
   * (breakHouseCells) para que el C4 y la Claymore apoyados ahí caigan también (dropUnsupportedCharges).
   */
  damageHousesByBlast(x, y, z, cfg) {
    const reach = cfg.radius * 0.5;
    const gone = [];
    for (const h of this.map.destructibleHouses || []) {
      if (Math.hypot(h.x - x, h.z - z) > reach + 12) continue;
      const broken = [];
      for (const cell of h.cells.values()) {
        if (cell.destroyed) continue;
        const d = distanceToCell(cell, x, y, z);
        if (d > reach) continue;
        cell.hp -= Math.round(cfg.damage * 1.5 * (1 - 0.85 * (d / reach)));
        if (cell.hp <= 0) broken.push(cell.c);
      }
      for (const box of this.breakHouseCells(h, broken, x, y, z)) gone.push(box);
    }
    return gone;
  },

  /**
   * Destruye fragmentos, derrumba los que quedan sin apoyo y avisa a todos. Devuelve las cajas de lo que cayó: los
   * fragmentos ({ min, max }) y las cajas de colisión de las puertas y los vidrios que se fueron con ellos.
   */
  breakHouseCells(h, broken, x, y, z) {
    if (!broken.length) return [];
    markCellsDestroyed(h, broken);
    const fallen = findUnsupportedCells(h);
    markCellsDestroyed(h, fallen);
    // Lo que estaba en esos fragmentos (vidrios, puertas y contraventanas) se cae con ellos
    const gone = [...broken, ...fallen].map((c) => h.cells.get(c)).filter(Boolean);
    const inGone = (px, py, pz) => gone.some((cell) => distanceToCell(cell, px, py, pz) < 0.3);
    /** @type {any[]} */
    const boxes = [...gone];
    for (const id of h.windowIds || []) {
      const win = this.windowsById.get(id);
      if (win && !win.broken && inGone(win.x, win.y + win.height * 0.5, win.z)) {
        this.shatterWindow(win);
        if (win.collider) boxes.push(win.collider);
      }
    }
    for (const id of h.doorIds || []) {
      const door = this.doorsById.get(id);
      if (door && !door.destroyed && inGone(door.x, door.y + door.height * 0.5, door.z)) {
        this.damageDoor(door, door.hp);
        if (door.collider) boxes.push(door.collider);
      }
    }
    this.io.emit(S2C.HOUSE_CHUNKS_DESTROYED, {
      house: h.id,
      cells: broken,
      fallen,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      z: Math.round(z * 100) / 100
    });
    return boxes;
  },

  serializeBrokenWindows() {
    return (this.map.windows || []).filter((w) => w.broken).map((w) => w.id);
  },

  handleInteractDoor(socketId, doorId) {
    if (this.phase !== GAME_PHASE.PLAYING) return;
    const p = this.players.get(socketId);
    if (!p || !p.alive || p.state !== PLAYER_STATE.GROUND) return;
    const door = this.doorsById.get(doorId);
    if (!door || door.destroyed) return;
    if (Math.hypot(door.x - p.x, door.z - p.z) > 3.8 || Math.abs(door.y - p.y) > 2.4) return;

    door.isOpen = !door.isOpen;
    if (door.collider) door.collider.enabled = !door.isOpen;
    // Un C4 o una Claymore pegados a la hoja se quedan sin apoyo al abrirla: caen al piso
    if (door.isOpen && door.collider) this.dropUnsupportedCharges?.([door.collider]);
    this.io.emit(S2C.DOOR_STATE_CHANGED, {
      doorId: door.id,
      // Quién la movió (lo pone el servidor; los demás ven su mano en la puerta)
      playerId: p.id,
      isOpen: door.isOpen,
      hp: door.hp,
      destroyed: false,
      x: door.x,
      y: door.y,
      z: door.z
    });
  },

  handleBreakWindow(socketId, windowId) {
    if (this.phase !== GAME_PHASE.PLAYING) return;
    const p = this.players.get(socketId);
    if (!p || !p.alive) return;
    const win = this.windowsById.get(windowId);
    if (!win || win.broken) return;
    if (Math.hypot(win.x - p.x, win.z - p.z) > 4.2) return;
    this.shatterWindow(win);
  },

  shatterWindow(win) {
    if (!win || win.broken) return;
    win.broken = true;
    if (win.collider) win.collider.enabled = false;
    this.io.emit(S2C.WINDOW_BROKEN, {
      windowId: win.id,
      x: win.x,
      y: win.y + win.height * 0.5,
      z: win.z
    });
  },

  damageDoor(door, amount) {
    if (!door || door.destroyed) return;
    door.hp = Math.max(0, door.hp - amount);
    if (door.hp <= 0) {
      door.destroyed = true;
      door.isOpen = true;
      if (door.collider) door.collider.enabled = false;
    }
    this.io.emit(S2C.DOOR_STATE_CHANGED, {
      doorId: door.id,
      isOpen: door.isOpen,
      hp: door.hp,
      destroyed: door.destroyed,
      x: door.x,
      y: door.y + door.height * 0.5,
      z: door.z
    });
  }
};
