// server/room/grenades.js
// Granadas autoritativas: lanzamiento (con mecha cocinada), vuelo con rebotes (shared/grenade.js, mismo paso fijo
// que el cliente), explosión con daño por distancia y cobertura, ventanas rotas y puertas dañadas cerca.
// En red solo viajan dos eventos por granada: GRENADE_THROWN (estado inicial) y GRENADE_EXPLODED (punto final).
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import { GAME_PHASE, PLAYER_STATE } from '../../shared/mapData.js';
import { S2C } from '../../shared/protocol.js';
import {
  GRENADE_CONFIG,
  launchGrenade,
  grenadeHandPoint,
  fuseLeftAfterCook,
  stepGrenade,
  grenadeDamageTo
} from '../../shared/grenade.js';

/** Radio (m) en el que la explosión rompe ventanas y daña puertas, y daño a las puertas. */
export const GRENADE_WINDOW_RADIUS = 4;
export const GRENADE_DOOR_RADIUS = 3.2;
export const GRENADE_DOOR_DAMAGE = 70;

export const grenadeMethods = {
  resetGrenades() {
    this.grenades = new Map();
    this.nextGrenadeId = 1;
  },

  handleThrowGrenade(socketId, payload) {
    if (this.phase !== GAME_PHASE.PLAYING) return;
    const p = this.players.get(socketId);
    if (!p || !payload) return;
    this.throwGrenadeFor(p, payload.dir, payload.cookMs);
  },

  /** Lanza una granada del inventario de `p` (humano o bot). Devuelve la granada o null. */
  throwGrenadeFor(p, dir, cookMs = 0, now = Date.now()) {
    if (!this.grenades) this.resetGrenades();
    if (!p.alive || p.state !== PLAYER_STATE.GROUND || p.isSwimming) return null;
    if (!(p.grenades > 0)) return null;
    if (now - (p.lastGrenadeAt || 0) < GRENADE_CONFIG.throwCooldownMs) return null;
    const len = Math.hypot(dir?.x, dir?.y, dir?.z);
    if (!(len > 1e-6)) return null;
    const d = { x: dir.x / len, y: dir.y / len, z: dir.z / len };
    if (p.healingUntil > 0) this.cancelHealForPlayer(p);

    p.grenades -= 1;
    p.lastGrenadeAt = now;
    const h = this.getParticipantHeight(p);
    const eye = { x: p.x, y: p.y + h * 0.92, z: p.z };
    const g = launchGrenade(grenadeHandPoint(eye, d), d, { x: p.vx || 0, y: p.vy || 0, z: p.vz || 0 });
    const fuseLeftMs = fuseLeftAfterCook(cookMs);
    Object.assign(g, { id: this.nextGrenadeId++, ownerId: p.id, thrownAt: now, explodeAt: now + fuseLeftMs, steps: 0 });
    this.grenades.set(g.id, g);
    this.io.emit(S2C.GRENADE_THROWN, {
      id: g.id,
      ownerId: p.id,
      x: g.x,
      y: g.y,
      z: g.z,
      vx: g.vx,
      vy: g.vy,
      vz: g.vz,
      fuseLeftMs,
      grenades: p.grenades
    });
    if (fuseLeftMs <= 0) this.explodeGrenade(g);
    return g;
  },

  /** Avanza cada granada los pasos fijos que corresponden al tiempo transcurrido y hace explotar las vencidas. */
  updateGrenades(now = Date.now()) {
    if (!this.grenades || this.grenades.size === 0) return;
    const stepMs = GRENADE_CONFIG.stepDt * 1000;
    for (const g of this.grenades.values()) {
      const target = Math.floor((Math.min(now, g.explodeAt) - g.thrownAt) / stepMs);
      while (g.steps < target && !g.resting) {
        stepGrenade(this.map, g);
        g.steps++;
      }
      if (now >= g.explodeAt) this.explodeGrenade(g);
    }
  },

  explodeGrenade(g) {
    if (!this.grenades?.delete(g.id)) return;
    this.io.emit(S2C.GRENADE_EXPLODED, { id: g.id, ownerId: g.ownerId, x: g.x, y: g.y, z: g.z });
    if (this.phase !== GAME_PHASE.PLAYING) return;

    const owner = this.players.get(g.ownerId) || null;
    for (const p of this.players.values()) {
      if (!p.alive || p.spectating) continue;
      if (p.state !== PLAYER_STATE.GROUND && p.state !== PLAYER_STATE.SWIMMING) continue;
      const dmg = grenadeDamageTo(this.map, g.x, g.y, g.z, p.x, p.y, p.z, this.getParticipantHeight(p));
      if (dmg > 0) this.damagePlayer(p, dmg, owner, 'grenade', false, { x: p.x, y: p.y + 1.0, z: p.z });
    }

    for (const win of this.windowsById.values()) {
      if (win.broken) continue;
      const wy = win.y + (win.height || 1) * 0.5;
      if (Math.hypot(win.x - g.x, wy - g.y, win.z - g.z) <= GRENADE_WINDOW_RADIUS) this.shatterWindow(win);
    }
    for (const door of this.doorsById.values()) {
      if (door.destroyed) continue;
      const dy = door.y + (door.height || 2) * 0.5;
      if (Math.hypot(door.x - g.x, dy - g.y, door.z - g.z) <= GRENADE_DOOR_RADIUS) this.damageDoor(door, GRENADE_DOOR_DAMAGE);
    }
  }
};
