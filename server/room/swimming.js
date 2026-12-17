// server/room/swimming.js
// Nado y ahogamiento (autoritativo en el servidor).
// Con la cabeza bajo el agua se gasta el aliento; con la cabeza fuera (también nadando: se flota con ella fuera) se
// recupera. Con el aliento agotado el participante se ahoga y pierde vida cada segundo hasta sacar la cabeza.
// Métodos mezclados en GameRoom.prototype (usan `this` como la sala).

import {
  SWIM_CONFIG,
  isSwimmingAt,
  isHeadUnderwater,
  getSwimFloatY,
  MOVE_MODE,
  isMaleconMapId,
  PLAYER_STATE
} from '../../shared/mapData.js';

export const swimmingMethods = {
  // Llamar una vez por tick para cada participante vivo
  updateSwimmingAndBreath(p, dt) {
    if (p.state !== PLAYER_STATE.GROUND) {
      p.isSwimming = false;
    } else if (p.isBot) {
      // Los humanos informan su posición y el servidor la valida en handlePlayerInput;
      // los bots se mueven aquí, así que se los hace flotar al entrar en agua profunda.
      p.isSwimming = isSwimmingAt(this.map, p.x, p.y, p.z);
      if (p.isSwimming) {
        p.y = getSwimFloatY(this.map, p.x, p.z);
        p.vy = 0;
        p.onGround = true;
        p.fallPeakY = p.y;
        p.isCrouching = false;
        p.isProne = false;
        p.isSliding = false;
        const moving = p.moveMode === MOVE_MODE.WALK || p.moveMode === MOVE_MODE.SPRINT || p.moveMode === MOVE_MODE.SWIM || p.moveMode === MOVE_MODE.SWIM_FAST;
        p.moveMode = moving ? (p.moveMode === MOVE_MODE.SPRINT ? MOVE_MODE.SWIM_FAST : MOVE_MODE.SWIM) : MOVE_MODE.SWIM_IDLE;
      }
    }

    const underwater = p.state === PLAYER_STATE.GROUND && isHeadUnderwater(this.map, p);
    // Río Magdalena: la corriente solo empuja (shared/physics/playerController.js). Nadar en él ya no hace daño ni gasta
    // aliento con la cabeza fuera: como en cualquier agua, solo se ahoga quien sigue sumergido sin aliento
    const isMaleconRiver = isMaleconMapId(this.map?.mapId) && p.isSwimming;
    if (underwater) {
      const drain = p.moveMode === MOVE_MODE.SWIM_FAST ? SWIM_CONFIG.sprintDrainPerSec : SWIM_CONFIG.drainPerSec;
      p.breath = Math.max(0, p.breath - drain * dt);
    } else {
      p.breath = Math.min(SWIM_CONFIG.maxBreath, p.breath + SWIM_CONFIG.regenPerSec * dt);
      p.drownDamageAccum = 0;
    }

    if (underwater && p.breath <= 0) {
      p.drownDamageAccum += SWIM_CONFIG.drownDps * dt;
      const dmg = Math.floor(p.drownDamageAccum);
      if (dmg >= 1) {
        p.drownDamageAccum -= dmg;
        // En el Gran Malecón, al morir en el río el jugador reaparece automáticamente en el paseo peatonal (Y = 0.5 m)
        if (isMaleconRiver && p.hp - dmg <= 0 && typeof this.map.getSafePromenadeRespawn === 'function') {
          const spot = this.map.getSafePromenadeRespawn(p.x, p.z);
          p.x = spot.x;
          p.y = spot.y;
          p.z = spot.z;
          p.vx = 0;
          p.vy = 0;
          p.vz = 0;
          p.hp = 100;
          p.breath = SWIM_CONFIG.maxBreath;
          p.isSwimming = false;
          p.onGround = true;
          p.drownDamageAccum = 0;
          p.fallPeakY = spot.y;
          if (!p.isBot && p.socket) {
            p.socket.emit('server_notice', { text: 'Rescatado del Río Magdalena — reapareciste en el paseo peatonal.' });
          }
          return;
        }
        this.damagePlayer(p, dmg, null, 'drown', false);
      }
    }
  }
};
