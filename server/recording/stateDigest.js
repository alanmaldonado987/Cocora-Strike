// server/recording/stateDigest.js
// Resumen del estado de la sala en un tick (fase 0 de la migración a Rust): el grabador lo guarda y el reproductor lo
// compara. Si dos ejecuciones dan el mismo resumen en cada tick, jugaron la misma partida.

import { createHash } from 'node:crypto';

/**
 * @param {any} room sala (GameRoom)
 * @returns {string} 16 cifras hexadecimales
 */
export function stateDigest(room) {
  const rows = [];
  for (const p of room.players.values()) {
    rows.push([p.id, p.x, p.y, p.z, p.yaw, p.hp, p.armor, p.alive, Boolean(p.downed), p.equipped ?? null]);
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const state = { ph: room.phase, p: rows, l: room.loot?.size ?? 0, a: room.getAliveCount?.() ?? 0 };
  return createHash('sha1').update(JSON.stringify(state)).digest('hex').slice(0, 16);
}
