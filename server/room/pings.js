// server/room/pings.js
// Marcas (shared/pings.js): el servidor las reenvía a quien las hizo y a sus compañeros de equipo (en Battle Royale
// solo, nadie más las ve). Es un punto fijo del mundo: no sigue a nadie ni dice a quién se marcó (la marca roja de
// «enemigo» es solo un aviso en ese punto). Una por jugador: el cliente quita la anterior al llegar la nueva, y
// 'clear' quita la propia. Métodos mezclados en GameRoom.prototype.

import { S2C } from '../../shared/protocol.js';
import { GAME_PHASE, PLAYER_STATE } from '../../shared/config.js';
import { isAlly } from '../../shared/teamMode.js';
import { PING_KINDS, PING_CLEAR } from '../../shared/pings.js';

/** Distancia máxima (m) entre quien marca y la marca. */
const PING_MAX_DIST = 600;

export const pingsMethods = {
  /**
   * @param {string} socketId
   * @param {{ kind: string, x: number, y: number, z: number }} ping (ya saneado)
   */
  handlePing(socketId, ping) {
    if (this.phase !== GAME_PHASE.PLAYING || !ping) return false;
    const clear = ping.kind === PING_CLEAR;
    if (!clear && !PING_KINDS[ping.kind]) return false;
    const p = this.players.get(socketId);
    if (!p || p.isBot || p.spectating || p.state === PLAYER_STATE.LOBBY) return false;
    if (!clear && Math.hypot(ping.x - p.x, ping.z - p.z) > PING_MAX_DIST) return false;
    this._pingSeq = (this._pingSeq || 0) + 1;
    const msg = clear
      ? { id: this._pingSeq, from: p.id, kind: PING_CLEAR }
      : {
          id: this._pingSeq,
          from: p.id,
          name: p.name,
          kind: ping.kind,
          x: Math.round(ping.x * 100) / 100,
          y: Math.round(ping.y * 100) / 100,
          z: Math.round(ping.z * 100) / 100
        };
    for (const other of this.players.values()) {
      if (other.isBot) continue;
      if (other.id === p.id || isAlly(p, other)) this.io.to(other.id).emit(S2C.PING, msg);
    }
    return true;
  }
};
