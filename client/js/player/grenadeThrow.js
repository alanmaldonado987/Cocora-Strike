// client/js/player/grenadeThrow.js
// Explosivos lanzables del jugador local (la ranura de la tecla 9), con atajo y cocinado:
// - [G] mantener: saca el explosivo en mano (desde cualquier arma) y, si es de mecha (granadas, bombas de tubo y
//   caseras), quita el seguro y empieza a contar ("cocinar"). Al soltar se lanza hacia la mira y se vuelve al arma
//   que se tenía.
// - Con el explosivo ya en mano, el clic izquierdo hace lo mismo: mantener cocina, soltar lanza.
// Si se mantiene más que la mecha, se suelta solo y explota en la mano: el servidor recibe el tiempo cocinado (cookMs)
// con el lanzamiento y adelanta la espoleta lo mismo. Métodos mezclados en LocalPlayerController.

import { PLAYER_STATE, EXPLOSIVES, WEAPONS, THROWABLE_WEAPON_ID } from '/shared/mapData.js';
import { canCookExplosive } from '/shared/grenade.js';

export const grenadeThrowMethods = {
  /** ¿Lleva algún explosivo lanzable? */
  hasThrowables() {
    for (const n of Object.values(this.throwables || {})) if (n > 0) return true;
    return false;
  },

  /** Total de explosivos que lleva (para el HUD). */
  throwableCount() {
    let total = 0;
    for (const n of Object.values(this.throwables || {})) total += n > 0 ? n : 0;
    return total;
  },

  canUseThrowable() {
    return this.active && this.alive && this.state === PLAYER_STATE.GROUND && !this.isSwimming && Boolean(this.currentMap);
  },

  /**
   * Empieza a preparar un lanzamiento. source: 'key' (G, vuelve al arma anterior al lanzar) o 'mouse' (clic con el
   * explosivo en mano).
   */
  startGrenadeCook(source = 'key', now = performance.now()) {
    if (this.grenadeCookStart != null || !this.canUseThrowable() || !this.hasThrowables()) return false;
    if (this.equipped !== THROWABLE_WEAPON_ID) {
      if (source !== 'key') return false;
      this.grenadeReturnWeapon = this.equipped;
      this.selectOrCycleThrowable(); // saca el explosivo en mano (el tipo elegido o el primero que quede)
      if (this.equipped !== THROWABLE_WEAPON_ID) {
        this.grenadeReturnWeapon = null;
        return false;
      }
    }
    const cfg = EXPLOSIVES[this.weaponSkins?.[THROWABLE_WEAPON_ID]];
    this.grenadeCookSource = source;
    this.grenadeCookStart = now;
    this.grenadeCookFuseMs = canCookExplosive(cfg) ? cfg.fuseMs : 0;
    if (this.grenadeCookFuseMs > 0) this.onGrenadePin?.();
    return true;
  },

  /** Suelta (G arriba, clic arriba o mecha agotada): lanza con el tiempo cocinado. */
  releaseGrenade(source = null, now = performance.now()) {
    if (this.grenadeCookStart == null) return false;
    if (source && source !== this.grenadeCookSource) return false;
    const fuse = this.grenadeCookFuseMs || 0;
    const cookMs = fuse > 0 ? Math.min(fuse, Math.max(0, now - this.grenadeCookStart)) : 0;
    this.grenadeCookStart = null;
    const thrown = this.canUseThrowable() && this.equipped === THROWABLE_WEAPON_ID && this.throwHeldExplosive(cookMs);
    this.returnFromThrowable();
    return thrown;
  },

  /** Lanza el explosivo en mano por el mismo camino que un disparo (el servidor lo recibe como PLAYER_SHOOT). */
  throwHeldExplosive(cookMs = 0) {
    const wState = this.weapons?.[THROWABLE_WEAPON_ID];
    if (!wState?.unlocked) return false;
    if (this.isHealing) this.cancelClientHeal?.(false);
    this.endSlide?.();
    this.pendingCookMs = cookMs;
    const ok = this.executeSinglePostCameraShot(this.currentMap, WEAPONS[THROWABLE_WEAPON_ID], wState);
    this.pendingCookMs = 0;
    if (ok) this.avatar?.triggerThrow?.(EXPLOSIVES[this.weaponSkins?.throwable]?.kind);
    return ok;
  },

  /** Tras un lanzamiento con G se vuelve al arma que se tenía en mano. */
  returnFromThrowable() {
    const back = this.grenadeReturnWeapon;
    this.grenadeReturnWeapon = null;
    if (!back || back === THROWABLE_WEAPON_ID || this.equipped !== THROWABLE_WEAPON_ID) return;
    if (back === 'fists' || this.weapons?.[back]?.unlocked) this.trySwitchWeapon(back);
  },

  /** Clic izquierdo con el explosivo en mano (lo llama processWeaponFireAfterCamera). */
  processThrowableMouse(pressed, now = performance.now()) {
    if (pressed) this.startGrenadeCook('mouse', now);
    else if (!this.mouseDownLeft) this.releaseGrenade('mouse', now);
  },

  /** Cada fotograma: si se cocina más que la mecha se suelta solo (explota en la mano); al morir se cancela. */
  updateGrenadeCook(now = performance.now()) {
    if (this.grenadeCookStart == null) return;
    if (!this.alive || this.state !== PLAYER_STATE.GROUND || this.equipped !== THROWABLE_WEAPON_ID) {
      this.grenadeCookStart = null;
      this.grenadeReturnWeapon = null;
      return;
    }
    const fuse = this.grenadeCookFuseMs || 0;
    if (fuse > 0 && now - this.grenadeCookStart >= fuse) this.releaseGrenade(null, now);
  },

  /** Mecha restante (ms) mientras se cocina, o -1 (sin cocinar o explosivo sin mecha). */
  grenadeCookLeftMs(now = performance.now()) {
    if (this.grenadeCookStart == null || !(this.grenadeCookFuseMs > 0)) return -1;
    return Math.max(0, this.grenadeCookFuseMs - (now - this.grenadeCookStart));
  }
};
