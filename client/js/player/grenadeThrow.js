// client/js/player/grenadeThrow.js
// Granada del jugador local: mantener [G] quita el seguro y empieza la mecha ("cocinar"); al soltar se lanza hacia
// donde mira la cámara. Si se mantiene más que la mecha, explota en la mano (lo decide el servidor con el mismo
// tiempo). Métodos mezclados en LocalPlayerController.

import * as THREE from 'three';
import { PLAYER_STATE } from '/shared/mapData.js';
import { GRENADE_CONFIG } from '/shared/grenade.js';

const _dir = new THREE.Vector3();

export const grenadeThrowMethods = {
  canThrowGrenade(now = performance.now()) {
    return (
      this.active &&
      this.alive &&
      this.state === PLAYER_STATE.GROUND &&
      !this.isSwimming &&
      (this.grenades || 0) > 0 &&
      now - (this.lastGrenadeThrowAt || 0) >= GRENADE_CONFIG.throwCooldownMs
    );
  },

  /** Tecla G abajo: quita el seguro (empieza la mecha). */
  startGrenadeCook(now = performance.now()) {
    if (this.grenadeCookStart != null || !this.canThrowGrenade(now)) return false;
    this.grenadeCookStart = now;
    this.onGrenadePin?.();
    return true;
  },

  /** Tecla G arriba: lanza con el tiempo cocinado. */
  releaseGrenade(now = performance.now()) {
    if (this.grenadeCookStart == null) return false;
    const cookMs = Math.min(GRENADE_CONFIG.fuseMs, Math.max(0, now - this.grenadeCookStart));
    this.grenadeCookStart = null;
    if (!this.alive || this.state !== PLAYER_STATE.GROUND || this.isSwimming) return false;
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(_dir);
    if (this.isHealing) this.cancelClientHeal?.(false); // el servidor cancela la curación al lanzar
    this.endSlide?.();
    this.lastGrenadeThrowAt = now;
    this.grenades = Math.max(0, (this.grenades || 0) - 1); // el servidor confirma el número en GRENADE_THROWN
    this.avatar?.triggerThrow?.();
    this.onGrenadeThrow?.({ dir: { x: _dir.x, y: _dir.y, z: _dir.z }, cookMs });
    return true;
  },

  /** Cada fotograma: si se cocina más que la mecha se suelta sola (explota en la mano); al morir se cancela. */
  updateGrenadeCook(now = performance.now()) {
    if (this.grenadeCookStart == null) return;
    if (!this.alive || this.state !== PLAYER_STATE.GROUND) {
      this.grenadeCookStart = null;
      return;
    }
    if (now - this.grenadeCookStart >= GRENADE_CONFIG.fuseMs) this.releaseGrenade(now);
  },

  /** Mecha restante (ms) mientras se cocina, o -1. */
  grenadeCookLeftMs(now = performance.now()) {
    if (this.grenadeCookStart == null) return -1;
    return Math.max(0, GRENADE_CONFIG.fuseMs - (now - this.grenadeCookStart));
  }
};
