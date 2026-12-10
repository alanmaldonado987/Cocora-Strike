// server/room/pings.js
// Marcas (shared/pings.js): el servidor las reenvía a quien las hizo y a sus compañeros de equipo (en Battle Royale
// solo, nadie más las ve). Una marca de enemigo solo vale si de verdad hay un enemigo vivo cerca de donde se marcó.
// Métodos mezclados en GameRoom.prototype.

import { S2C } from '../../shared/protocol.js';
import { GAME_PHASE, PLAYER_STATE } from '../../shared/config.js';
import { isAlly } from '../../shared/teamMode.js';
import { PING_KINDS } from '../../shared/pings.js';

/** Distancia máxima (m) entre quien marca y la marca. */
const PING_MAX_DIST = 600;
/** Una marca de enemigo tiene que caer a menos de esto (m) del enemigo marcado. */
const ENEMY_PING_SLACK_M = 6;

export const pingsMethods = {
  /**
   * @param {string} socketId
   * @param {{ kind: string, x: number, y: number, z: number, label?: string, targetId?: string }} ping (ya saneado)
   */
  handlePing(socketId, ping) {
    if (this.phase !== GAME_PHASE.PLAYING || !ping || !PING_KINDS[ping.kind]) return false;
    const p = this.players.get(socketId);
    if (!p || p.isBot || p.spectating || p.state === PLAYER_STATE.LOBBY) return false;
    if (Math.hypot(ping.x - p.x, ping.z - p.z) > PING_MAX_DIST) return false;
    let { kind, targetId } = ping;
    if (kind === 'enemy') {
      const t = targetId ? this.players.get(targetId) : null;
      const valid = t && t.alive && t.id !== p.id && !isAlly(p, t) && Math.hypot(t.x - ping.x, t.z - ping.z) < ENEMY_PING_SLACK_M;
      // Sin enemigo de verdad allí: queda como «Vamos aquí» (no se puede delatar a nadie que no esté)
      if (!valid) {
        kind = 'go';
        targetId = undefined;
      }
    } else {
      targetId = undefined;
    }
    this._pingSeq = (this._pingSeq || 0) + 1;
    const msg = {
      id: this._pingSeq,
      from: p.id,
      name: p.name,
      kind,
      x: Math.round(ping.x * 100) / 100,
      y: Math.round(ping.y * 100) / 100,
      z: Math.round(ping.z * 100) / 100,
      ...(ping.label && kind !== 'enemy' ? { label: ping.label } : {}),
      ...(targetId ? { targetId } : {})
    };
    for (const other of this.players.values()) {
      if (other.isBot) continue;
      if (other.id === p.id || isAlly(p, other)) this.io.to(other.id).emit(S2C.PING, msg);
    }
    return true;
  }
};
